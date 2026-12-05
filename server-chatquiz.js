// Beat the M — Quiz: Zuschauer antworten im Twitch-Chat (Server-Teil)
//
// Ablauf pro Frage (nur wenn Admin → Twitch-Chat → „Quiz: Antworten im Chat“ an ist):
//   Moderator öffnet eine Frage (OPEN_QUESTION) um T. Im Stream sehen die Zuschauer sie erst um T + Verzögerung (delaySec, Standard 3 s).
//   → Antworten zählen von T + delay bis T + delay + Fenster (windowSec, Standard 15 s).
//   Wird die Antwort vorher aufgedeckt oder die Frage geschlossen (Zeitpunkt C), endet das Fenster bei C + delay
//   (so lange sehen die Zuschauer die Frage ja noch ohne Lösung).
//   Pro Zuschauer zählt nur seine ERSTE Nachricht im Fenster. Ignoriert: Befehle („!…“), der Streamer selbst, gesperrte Chatter.
//   Punkte: 1. richtige = 10, 2. = 7, 3. = 5, jede weitere richtige = 3, falsch = 0.
//
// Overlay: der Countdown läuft im Overlay ab T (Overlay und Frage kommen ja gemeinsam verzögert beim Zuschauer an).
//
// Wertung: Alle Chat-Runden eines Quiz-Spiels landen in EINEM Chat-Liga-Ergebnis („Quiz · Chat“), das nach jeder Runde
// aktualisiert wird (roster.upsertChatResult) → nichts geht verloren, auch wenn die Gewinner-Animation nie kommt.
// Neues Chat-Spiel: „Alle Bretter zurücksetzen“, Neue Show / Show laden / Backup-Import, Knopf im Moderator –
// oder automatisch bei der ersten Frage nach einer Gewinner-Animation.
//
// Zustand: <DATA_DIR>/twitch/chatquiz.json (übersteht Neustarts). SSE-Ereignis „chatquiz“ (öffentlich, ohne Antworttexte).

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const POINTS = [10, 7, 5];
const POINTS_REST = 3;
const GRACE_MS = 400; // Puffer, bevor ausgewertet wird (Netzwerk)

let FILE = '';
let deps = null;     // { twitch, roster, getState, broadcast }
let game = null;     // { id, resultId, startedAt, ended, showName, history:[{ qId, label, ts, void, res:[{ tid, name, color, ms, correct, points }] }] }
let round = null;    // laufende/letzte Runde (nur im Speicher)
let finTimer = 0, pushTimer = 0;

// ---------- Antwortprüfung (tolerant) ----------
const ARTICLES = new Set(['der', 'die', 'das', 'den', 'dem', 'des', 'ein', 'eine', 'einen', 'einem', 'einer', 'eines', 'the', 'a', 'an', 'le', 'la', 'les', 'el', 'il']);
function baseNorm(s, umlaut) {
  let t = String(s || '').toLowerCase();
  t = umlaut === 'ae' ? t.replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue') : t.replace(/ä/g, 'a').replace(/ö/g, 'o').replace(/ü/g, 'u');
  t = t.replace(/ß/g, 'ss').replace(/&/g, ' und ').replace(/\+/g, ' plus ');
  t = t.normalize('NFD').replace(/[̀-ͯ]/g, '');        // é → e
  t = t.replace(/[^a-z0-9]+/g, ' ').trim();
  const words = t.split(' ').filter(Boolean);
  while (words.length > 1 && ARTICLES.has(words[0])) words.shift(); // „Der Pate“ = „Pate“
  return words.join(' ');
}
// alle Schreibweisen, die als gleich gelten (Umlaut als ae oder a, mit/ohne Leerzeichen)
function variants(s) {
  const out = new Set();
  ['ae', 'a'].forEach(u => { const n = baseNorm(s, u); if (n) { out.add(n); out.add(n.replace(/ /g, '')); } });
  return [...out];
}
// Lösung „Paris / Lutetia (alt)“ → Alternativen: „Paris“, „Lutetia (alt)“, „Lutetia“
function answerAlternatives(answer) {
  const alts = new Set();
  String(answer || '').split('/').map(x => x.trim()).filter(Boolean).forEach(a => {
    alts.add(a);
    const noParen = a.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
    if (noParen) alts.add(noParen);
  });
  return [...alts].map(a => ({ raw: a, vars: variants(a), numeric: /^\s*-?\d+([.,]\d+)?\s*$/.test(a) })).filter(a => a.vars.length);
}
// Tippfehler-Abstand (Damerau-Levenshtein, vertauschte Nachbarbuchstaben zählen als 1 Fehler)
function lev(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    let best = Infinity;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, d[i - 2][j - 2] + 1);
      d[i][j] = v;
      if (v < best) best = v;
    }
    if (best > max) return max + 1;
  }
  return d[a.length][b.length];
}
// kleine Tippfehler je nach Länge: bis 3 Zeichen keiner, bis 5 einer, bis 10 zwei, darüber drei
const tolerance = len => (len <= 3 ? 0 : len <= 5 ? 1 : len <= 10 ? 2 : 3);
function isCorrect(guess, alts) {
  const g = variants(guess);
  if (!g.length) return false;
  return alts.some(a => a.vars.some(av => g.some(gv => {
    if (gv === av) return true;
    if (a.numeric) return false; // Zahlen müssen stimmen
    return lev(gv, av, tolerance(av.length)) <= tolerance(av.length);
  })));
}

// ---------- Speichern ----------
function load() { try { game = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch (e) { game = null; } if (game && !Array.isArray(game.history)) game = null; }
function save() {
  if (!game) { try { fs.unlinkSync(FILE); } catch (e) { /* schon weg */ } return; }
  const tmp = FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(game));
  fs.renameSync(tmp, FILE);
}

// ---------- Auswertung eines Spiels ----------
function totals() {
  const map = new Map();
  let fastest = null;
  (game ? game.history : []).forEach(h => {
    if (h.void) return;
    h.res.forEach(r => {
      if (!map.has(r.tid)) map.set(r.tid, { tid: r.tid, name: r.name, color: r.color, points: 0, correct: 0, answers: 0, bestMs: null });
      const x = map.get(r.tid);
      x.name = r.name || x.name; x.color = r.color || x.color;
      x.points += r.points; x.answers += 1;
      if (r.correct) {
        x.correct += 1;
        if (x.bestMs === null || r.ms < x.bestMs) x.bestMs = r.ms;
        if (!fastest || r.ms < fastest.ms) fastest = { name: r.name, color: r.color, ms: r.ms, label: h.label };
      }
    });
  });
  const list = [...map.values()].sort((a, b) => b.points - a.points || b.correct - a.correct || (a.bestMs ?? 1e9) - (b.bestMs ?? 1e9) || a.name.localeCompare(b.name, 'de'));
  return { list, fastest };
}

function gameSummary() {
  if (!game) return null;
  const { list, fastest } = totals();
  const most = list.filter(x => x.correct).sort((a, b) => b.correct - a.correct || b.points - a.points)[0] || null;
  return {
    id: game.id, ended: !!game.ended,
    rounds: game.history.filter(h => !h.void).length,
    participants: list.length,
    top5: list.slice(0, 5).map(x => ({ name: x.name, color: x.color, points: x.points, correct: x.correct })),
    fastest: fastest ? { name: fastest.name, color: fastest.color, ms: fastest.ms } : null,
    mostCorrect: most ? { name: most.name, color: most.color, correct: most.correct } : null
  };
}

function bookResult() {
  if (!game) return;
  const { list } = totals();
  const entries = list.map(x => ({ twitchId: x.tid, name: x.name, points: x.points }));
  try { game.resultId = deps.roster.upsertChatResult(deps.roster.chatResultExists(game.resultId) ? game.resultId : null, { game: 'quiz', label: 'Quiz · Chat', showName: game.showName, entries }); }
  catch (e) { console.error('Chat-Liga-Buchung fehlgeschlagen:', e); }
  save();
}

function newGame(state) {
  game = { id: crypto.randomUUID(), resultId: null, startedAt: Date.now(), ended: false, showName: String((state && state.meta && state.meta.name) || '').slice(0, 60), history: [] };
  save();
}

// ---------- Runden ----------
function cfg() { const c = deps.twitch.getConfig(); return { on: !!(c.games && c.games.quiz && c.games.quiz.enabled), windowMs: ((c.games && c.games.quiz && c.games.quiz.windowSec) || 15) * 1000, delayMs: (Number(c.delaySec) || 0) * 1000 }; }

function findQuestion(state, ref) {
  if (!ref) return null;
  const jp = state.games && state.games.jeopardy;
  const b = jp && jp.boards.find(x => x.id === ref.boardId);
  const c = b && b.categories.find(x => x.id === ref.catId);
  const q = c && c.questions.find(x => x.id === ref.qId);
  return q ? { q, cat: c } : null;
}

function startRound(state, ref, force) {
  const c = cfg();
  if (!c.on && !force) return;
  const found = findQuestion(state, ref);
  if (!found) return;
  const alts = answerAlternatives(found.q.answer);
  if (game && game.ended) newGame(state);           // erste Frage nach einer Gewinner-Animation = neues Spiel
  if (!game) newGame(state);
  if (!force && game.history.some(h => h.qId === found.q.id && !h.void)) return; // schon gewertet (Frage erneut geöffnet)
  game.history = game.history.filter(h => h.qId !== found.q.id); // bei „neu starten“ alte Runde dieser Frage ersetzen
  clearTimeout(finTimer);
  const now = Date.now();
  round = {
    id: crypto.randomUUID(), qId: found.q.id, label: `${found.cat.name} · ${found.q.value}`.slice(0, 60),
    alts, noAnswer: !alts.length,
    openedAt: now, windowMs: c.windowMs, delayMs: c.delayMs,
    startAt: now + c.delayMs, endAt: now + c.delayMs + c.windowMs, cutAt: 0,
    phase: alts.length ? 'open' : 'off', answers: new Map(), results: [], void: false
  };
  if (round.phase === 'open') scheduleFinish();
  push(true);
}

function acceptUntil() { return round.cutAt ? Math.min(round.endAt, round.cutAt + round.delayMs) : round.endAt; }
function scheduleFinish() {
  clearTimeout(finTimer);
  finTimer = setTimeout(finish, Math.max(0, acceptUntil() - Date.now()) + GRACE_MS);
}

// Aufdecken/Schließen: Fenster endet, sobald die Zuschauer es sehen
function cut() {
  if (!round || round.phase !== 'open' || round.cutAt) return;
  round.cutAt = Date.now();
  scheduleFinish();
  push(true);
}

function finish() {
  clearTimeout(finTimer);
  if (!round || round.phase !== 'open') return;
  const answers = [...round.answers.values()].sort((a, b) => a.ms - b.ms);
  let n = 0;
  round.results = answers.map(a => ({ ...a, points: a.correct ? (POINTS[n++] !== undefined ? POINTS[n - 1] : POINTS_REST) : 0 }));
  round.phase = 'done';
  if (round.results.length) {
    game.history.push({ qId: round.qId, label: round.label, ts: Date.now(), void: false, res: round.results.map(r => ({ tid: r.tid, name: r.name, color: r.color, ms: r.ms, correct: r.correct, points: r.points })) });
    bookResult();
  }
  const right = round.results.filter(r => r.correct).length;
  console.log(`💬 Chat-Runde „${round.label}“: ${round.results.length} Antworten, ${right} richtig`);
  push(true);
}

// Jede Chat-Nachricht
function onMessage(msg) {
  if (!round || round.phase !== 'open' || !msg.userId || msg.test || msg.broadcaster) return;
  const now = Date.now();
  if (now < round.startAt || now > acceptUntil()) return; // vor dem Ankommen der Frage / nach dem Fenster
  const text = String(msg.text || '').trim();
  if (!text || text[0] === '!') return;
  if (round.answers.has(msg.userId)) return;               // nur die erste Antwort zählt
  round.answers.set(msg.userId, { tid: msg.userId, name: msg.name, color: msg.color || '', text: text.slice(0, 120), ms: now - round.startAt, correct: isCorrect(text, round.alts) });
  push(false);
}

// ---------- Reaktion auf Show-Aktionen (aus server.js nach applyAction) ----------
function onAction(action, state, wasWinner) {
  const type = action && action.type;
  const jp = state.games && state.games.jeopardy;
  if (type === 'OPEN_QUESTION') { startRound(state, jp.activeQuestion, false); return; }
  if (type === 'TOGGLE_ANSWER' && jp.showAnswer) { cut(); return; }
  if (['CLOSE_QUESTION', 'ANSWER_CORRECT', 'END_QUESTION'].includes(type) && !jp.activeQuestion) { cut(); }
  if ((type === 'RESET_BOARD' && !(action.payload && action.payload.boardId)) || type === 'FULL_RESET' || type === 'IMPORT_STATE') { resetGame(); return; }
  if (!wasWinner && jp.winnerShown && game && !game.ended) { game.ended = true; save(); push(true); } // Spielende → Stats zeigen
  if (wasWinner && !jp.winnerShown) push(true);
}
function resetGame() { clearTimeout(finTimer); round = null; game = null; save(); push(true); }

// ---------- Moderator ----------
function apply(type, p, state) {
  switch (type) {
    case 'RESTART': { // Fenster für die offene Frage neu starten (z. B. nach technischem Problem)
      const ref = state.games.jeopardy.activeQuestion;
      if (!ref) return { ok: false, error: 'Keine Frage offen' };
      startRound(state, ref, true);
      return { ok: true };
    }
    case 'STOP': if (round && round.phase === 'open') { round.cutAt = Date.now() - round.delayMs; finish(); } return { ok: true };
    case 'VOID_ROUND': { // Chat-Runde (Standard: letzte) nicht werten / wieder werten
      if (!game) return { ok: false, error: 'Keine Chat-Runde' };
      const qId = p.qId || (round && round.qId);
      const h = game.history.find(x => x.qId === qId);
      if (!h) return { ok: false, error: 'Runde nicht gefunden' };
      h.void = p.void !== false;
      if (round && round.qId === qId) round.void = h.void;
      bookResult(); push(true);
      return { ok: true };
    }
    case 'NEW_GAME': resetGame(); return { ok: true };
    default: return { ok: false, error: 'Unbekannte Aktion: ' + type };
  }
}

// ---------- Öffentliche Sicht (Overlay) ----------
function publicView() {
  const c = cfg();
  let r = null;
  if (round) {
    const right = round.phase === 'done' ? round.results.filter(x => x.correct) : [];
    r = {
      id: round.id, qId: round.qId, phase: round.phase, noAnswer: round.noAnswer, void: !!round.void,
      openedAt: round.openedAt, windowMs: round.windowMs, delayMs: round.delayMs, cutAt: round.cutAt,
      count: round.phase === 'done' ? round.results.length : round.answers.size,
      correct: right.length,
      top: right.slice(0, 3).map(x => ({ name: x.name, color: x.color, ms: x.ms, points: x.points }))
    };
  }
  return { on: c.on, now: Date.now(), round: r, game: gameSummary() };
}
function push(now) {
  if (now) { clearTimeout(pushTimer); pushTimer = 0; deps.broadcast('chatquiz', publicView()); return; }
  if (pushTimer) return;
  pushTimer = setTimeout(() => { pushTimer = 0; deps.broadcast('chatquiz', publicView()); }, 400); // Zähler gebündelt
}

// Moderator-Ansicht mit allen Antworten (Login)
function modView() {
  const out = publicView();
  if (round) {
    const list = round.phase === 'done' ? round.results : [...round.answers.values()].sort((a, b) => a.ms - b.ms);
    out.answers = list.map(a => ({ name: a.name, color: a.color, text: a.text, ms: a.ms, correct: a.correct, points: a.points || 0 }));
    out.solution = round.alts.map(a => a.raw);
  }
  if (game) out.history = game.history.map(h => ({ qId: h.qId, label: h.label, void: h.void, count: h.res.length, correct: h.res.filter(x => x.correct).length }));
  return out;
}

// ---------- HTTP ----------
// GET /api/chatquiz (Login: inkl. Antworttexte) · POST /api/chatquiz { type, payload } (Login)
function handleRequest(req, res, ctx) {
  if (req.url.split('?')[0] !== '/api/chatquiz') return false;
  if (!ctx.isAuthed(req)) { ctx.sendJson(res, 401, { ok: false, error: 'Nicht angemeldet' }); return true; }
  if (req.method === 'GET') { ctx.sendJson(res, 200, { ok: true, ...modView() }); return true; }
  ctx.readBody(req).then(body => {
    let out;
    try { out = apply(body.type, body.payload || {}, deps.getState()); } catch (e) { out = { ok: false, error: String(e && e.message || e) }; }
    ctx.sendJson(res, out.ok ? 200 : 400, { ...out, ...modView() });
  }).catch(e => ctx.sendJson(res, 400, { ok: false, error: String(e) }));
  return true;
}

function init(dataDir, d) {
  deps = d;
  FILE = path.join(dataDir, 'twitch', 'chatquiz.json');
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  load();
  deps.twitch.subscribe(onMessage);
}

module.exports = { init, onAction, resetGame, publicView, handleRequest, _isCorrect: (g, a) => isCorrect(g, answerAlternatives(a)) };
