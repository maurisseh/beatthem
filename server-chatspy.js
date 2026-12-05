// Beat the M — Spy Master: Zuschauer stimmen im Twitch-Chat ab, welche Karte gelogen ist (Server-Teil)
//
// Karten sind von 1–6 nummeriert (links 1–3, rechts 4–6). Der Chat schreibt !1 … !6 = „diese Karte ist eine Lüge“.
// Pro Runde zählt nur die ERSTE Stimme eines Zuschauers.
// Zeitfenster: ab dem Moment, in dem alle 6 Karten aufgedeckt sind (Phase „play“, Zeitpunkt T) + Stream-Verzögerung,
// bis zum ersten Buzzer eines Kandidaten (oder „Runde auflösen“ / Knopf „Voting schließen“) + Stream-Verzögerung.
// Ausgewertet wird erst, wenn die Runde aufgelöst ist (Phase „roundEnd“) – vorher sieht niemand, wie abgestimmt wurde.
// Punkte: richtig (die gewählte Karte ist eine der beiden Lügen) = 5, die ersten drei richtigen zusätzlich +3 / +2 / +1.
// Wertung: alle Runden eines Spy-Master-Spiels = EIN Chat-Liga-Ergebnis „Spy Master · Chat“ (nach jeder Runde aktualisiert).
// Zustand: <DATA_DIR>/twitch/chatspy.json · SSE-Ereignis „chatspy“ (öffentlich) · /api/chatspy (Login).

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const POINTS_RIGHT = 5;
const BONUS = [3, 2, 1];
const GRACE_MS = 400;

let FILE = '';
let deps = null;   // { twitch, roster, getState, broadcast }
let game = null;   // { id, resultId, showName, ended, history:[{ round, void, dist:[6], lies:[], res:[{ tid, name, color, ms, card, correct, points }] }] }
let round = null;  // { id, round, openedAt, startAt, delayMs, cutAt, ended, phase:'open'|'closed'|'done', votes:Map, void }
let finTimer = 0, pushTimer = 0;

function load() { try { game = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch (e) { game = null; } if (game && !Array.isArray(game.history)) game = null; }
function save() {
  if (!game) { try { fs.unlinkSync(FILE); } catch (e) { /* weg */ } return; }
  const tmp = FILE + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(game)); fs.renameSync(tmp, FILE);
}
function cfg() { const c = deps.twitch.getConfig(); return { on: !!(c.games && c.games.spy && c.games.spy.enabled), delayMs: (Number(c.delaySec) || 0) * 1000 }; }
const spy = state => state.games && state.games.seduction;

function newGame(state) { game = { id: crypto.randomUUID(), resultId: null, showName: String((state.meta && state.meta.name) || '').slice(0, 60), ended: false, history: [] }; save(); }
function resetGame() { clearTimeout(finTimer); game = null; round = null; save(); push(true); }

// Lügen der aktuellen Runde als Kartennummern 0–5 (links 0–2, rechts 3–5)
function liesOf(state, r) {
  const g = spy(state), out = [];
  [['left', g.leftId, 0], ['right', g.rightId, 3]].forEach(([, id, off]) => {
    const cards = id && g.facts && g.facts[id] && g.facts[id][r];
    if (Array.isArray(cards)) cards.forEach((c, i) => { if (c && c.lie) out.push(off + i); });
  });
  return out;
}

function startRound(state) {
  const c = cfg();
  if (!c.on) return;
  const g = spy(state);
  if (!game || game.ended) newGame(state);
  clearTimeout(finTimer);
  const now = Date.now();
  game.history = game.history.filter(h => h.round !== g.round); // Runde wird neu gespielt → alte Stimmen weg
  round = { id: crypto.randomUUID(), round: g.round, openedAt: now, startAt: now + c.delayMs, delayMs: c.delayMs, cutAt: 0, ended: false, phase: 'open', votes: new Map(), void: false, dist: null, lies: null, results: [] };
  push(true);
}
const acceptUntil = () => (round.cutAt ? round.cutAt + round.delayMs : Infinity);

function cut() {
  if (!round || round.phase !== 'open' || round.cutAt) return;
  round.cutAt = Date.now();
  clearTimeout(finTimer);
  finTimer = setTimeout(closeWindow, round.delayMs + GRACE_MS);
  push(true);
}
function closeWindow() { if (round && round.phase === 'open') { round.phase = 'closed'; push(true); } maybeFinish(); }

// Auswerten, sobald die Runde aufgelöst ist UND das Fenster zu ist
function maybeFinish() {
  if (!round || round.phase === 'done' || !round.ended) return;
  if (round.phase === 'open') { // Runde aufgelöst, ohne dass vorher gebuzzert wurde → Fenster jetzt schließen
    if (!round.cutAt) round.cutAt = Date.now();
    clearTimeout(finTimer);
    const id = round.id;
    finTimer = setTimeout(() => { if (round && round.id === id) { round.phase = 'closed'; maybeFinish(); } }, Math.max(0, acceptUntil() - Date.now()) + GRACE_MS);
    push(true);
    return;
  }
  const state = deps.getState();
  const lies = liesOf(state, round.round);
  const votes = [...round.votes.values()].sort((a, b) => a.ms - b.ms);
  const dist = [0, 0, 0, 0, 0, 0];
  votes.forEach(v => { dist[v.card] += 1; });
  let n = 0;
  round.results = votes.map(v => {
    const correct = lies.includes(v.card);
    const points = correct ? POINTS_RIGHT + (BONUS[n++] || 0) : 0;
    return { tid: v.tid, name: v.name, color: v.color, ms: v.ms, card: v.card, correct, points };
  });
  round.dist = dist; round.lies = lies; round.phase = 'done';
  if (round.results.length) {
    game.history.push({ round: round.round, void: false, dist, lies, res: round.results });
    book();
  }
  console.log(`🕵️ Chat-Voting Runde ${round.round + 1}: ${votes.length} Stimmen, ${round.results.filter(r => r.correct).length} richtig`);
  push(true);
}

function totals() {
  const map = new Map();
  let fastest = null;
  (game ? game.history : []).forEach(h => {
    if (h.void) return;
    h.res.forEach(r => {
      if (!map.has(r.tid)) map.set(r.tid, { tid: r.tid, name: r.name, color: r.color, points: 0, correct: 0, votes: 0 });
      const x = map.get(r.tid); x.name = r.name || x.name; x.color = r.color || x.color;
      x.points += r.points; x.votes += 1; if (r.correct) { x.correct += 1; if (!fastest || r.ms < fastest.ms) fastest = { name: r.name, color: r.color, ms: r.ms }; }
    });
  });
  return { list: [...map.values()].sort((a, b) => b.points - a.points || b.correct - a.correct || a.name.localeCompare(b.name, 'de')), fastest };
}
function book() {
  const { list } = totals();
  try { game.resultId = deps.roster.upsertChatResult(deps.roster.chatResultExists(game.resultId) ? game.resultId : null, { game: 'spy', label: 'Spy Master · Chat', showName: game.showName, entries: list.map(x => ({ twitchId: x.tid, name: x.name, points: x.points })) }); }
  catch (e) { console.error('Chat-Liga-Buchung (Spy) fehlgeschlagen:', e); }
  save();
}

function onMessage(msg) {
  if (!round || round.phase !== 'open' || !msg.userId || msg.test || msg.broadcaster) return;
  const now = Date.now();
  if (now < round.startAt || now > acceptUntil()) return;
  const m = /^!\s*([1-6])(?!\d)/.exec(String(msg.text || '').trim());
  if (!m || round.votes.has(msg.userId)) return; // nur die erste Stimme zählt
  round.votes.set(msg.userId, { tid: msg.userId, name: msg.name, color: msg.color || '', card: Number(m[1]) - 1, ms: now - round.startAt });
  push(false);
}

// nach jeder Show-Aktion (server.js): before = { phase, round } vor der Aktion
function onAction(action, state, before) {
  const type = action && action.type, g = spy(state);
  if (!g || g.version !== 2) return;
  if (type === 'IMPORT_STATE' || type === 'FULL_RESET') { resetGame(); return; }
  if (type === 'SPY_RESET' || (type === 'SPY_START_ROUND' && before.phase === 'lobby')) { clearTimeout(finTimer); round = null; if (game && game.history.length) game.ended = true; push(true); }
  if (before.phase !== 'play' && g.phase === 'play') { startRound(state); return; }
  if (type === 'SPY_BUZZ' && g.buzz) cut();
  if (round && round.round === g.round && before.phase !== 'roundEnd' && g.phase === 'roundEnd') { round.ended = true; maybeFinish(); }
  if (g.phase === 'final' && before.phase !== 'final' && game) { game.ended = true; save(); push(true); }
}

function apply(type, p) {
  switch (type) {
    case 'CLOSE': cut(); return { ok: true };
    case 'VOID_ROUND': {
      if (!game) return { ok: false, error: 'Kein Chat-Voting' };
      const r = p.round !== undefined ? Number(p.round) : round && round.round;
      const h = game.history.find(x => x.round === r);
      if (!h) return { ok: false, error: 'Runde nicht gefunden' };
      h.void = p.void !== false; if (round && round.round === r) round.void = h.void;
      book(); push(true);
      return { ok: true };
    }
    case 'NEW_GAME': resetGame(); return { ok: true };
    default: return { ok: false, error: 'Unbekannte Aktion: ' + type };
  }
}

function summary() {
  if (!game) return null;
  const { list, fastest } = totals();
  const rounds = game.history.filter(h => !h.void).length;
  const best = list.filter(x => x.correct).sort((a, b) => b.correct - a.correct || b.points - a.points)[0] || null;
  return { ended: !!game.ended, rounds, participants: list.length, top5: list.slice(0, 5).map(x => ({ name: x.name, color: x.color, points: x.points, correct: x.correct })),
    best: best ? { name: best.name, color: best.color, correct: best.correct, of: rounds } : null, fastest };
}
function publicView() {
  let r = null;
  if (round) {
    const done = round.phase === 'done', total = done ? round.results.length : round.votes.size;
    r = { id: round.id, round: round.round, phase: round.phase, void: !!round.void, openedAt: round.openedAt, delayMs: round.delayMs, cutAt: round.cutAt, count: total };
    if (done) {
      r.dist = round.dist; r.lies = round.lies;
      r.pct = round.dist.map(n => (total ? Math.round(n * 100 / total) : 0));
      r.correct = round.results.filter(x => x.correct).length;
      r.top = round.results.filter(x => x.correct).slice(0, 3).map(x => ({ name: x.name, color: x.color, ms: x.ms, points: x.points }));
    }
  }
  return { on: cfg().on, now: Date.now(), round: r, game: summary() };
}
function push(now) {
  if (now) { clearTimeout(pushTimer); pushTimer = 0; deps.broadcast('chatspy', publicView()); return; }
  if (pushTimer) return;
  pushTimer = setTimeout(() => { pushTimer = 0; deps.broadcast('chatspy', publicView()); }, 400);
}

function handleRequest(req, res, ctx) {
  if (req.url.split('?')[0] !== '/api/chatspy') return false;
  if (!ctx.isAuthed(req)) { ctx.sendJson(res, 401, { ok: false, error: 'Nicht angemeldet' }); return true; }
  if (req.method === 'GET') {
    const out = publicView();
    if (game) out.history = game.history.map(h => ({ round: h.round, void: h.void, count: h.res.length, correct: h.res.filter(x => x.correct).length }));
    ctx.sendJson(res, 200, { ok: true, ...out }); return true;
  }
  ctx.readBody(req).then(body => {
    let out; try { out = apply(body.type, body.payload || {}); } catch (e) { out = { ok: false, error: String(e && e.message || e) }; }
    ctx.sendJson(res, out.ok ? 200 : 400, { ...out, ...publicView() });
  }).catch(e => ctx.sendJson(res, 400, { ok: false, error: String(e) }));
  return true;
}

function init(dataDir, d) {
  deps = d;
  FILE = path.join(dataDir, 'twitch', 'chatspy.json');
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  load();
  deps.twitch.subscribe(onMessage);
}

module.exports = { init, onAction, resetGame, publicView, handleRequest };
