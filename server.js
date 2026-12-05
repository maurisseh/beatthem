// Beat the M — modulare Gameshow-Plattform
// Läuft komplett ohne externe Pakete (nur Node-Bordmittel).
// Startet mit: node server.js

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const home = require('./server-home'); // Startseite / Spielauswahl
const roster = require('./server-roster'); // Spieler-Datenbank, Seasons, Leaderboard (eigene Datei in DATA_DIR/roster)
const twitch = require('./server-twitch');
const site = require('./server-site'); // öffentliche Zuschauerseite: nächste Show, Links, Impressum (DATA_DIR/site.json)
const chatspy = require('./server-chatspy'); // Spy Master: Chat-Voting !1–!6
const chatquiz = require('./server-chatquiz'); // Quiz: Zuschauer antworten im Chat (Fenster, Punkte, Chat-Liga) // Twitch-Chat anonym mitlesen (IRC), Chat-Box im Overlay (Einstellungen in DATA_DIR/twitch)

const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');
// Mit einer persistenten Disk (z. B. Render) hier den Mount-Pfad setzen: DATA_DIR=/var/data
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(__dirname, 'data');
const SHOWS_DIR = path.join(DATA_DIR, 'shows');
const STATE_FILE = path.join(DATA_DIR, 'state.json');

const MOD_PASSWORD = process.env.MOD_PASSWORD || 'admin123';
if (!process.env.MOD_PASSWORD) {
  console.log('⚠️  Kein MOD_PASSWORD gesetzt — verwende Standardpasswort "admin123".');
  console.log('   Für den Online-Betrieb unbedingt die Umgebungsvariable MOD_PASSWORD setzen!');
}

// Tokens sind signiert (HMAC mit einem aus MOD_PASSWORD abgeleiteten Schlüssel) und 30 Tage gültig.
// Dadurch bleibt man auch nach einem Server-Neustart angemeldet (kein Arbeitsspeicher nötig).
const TOKEN_SECRET = crypto.createHash('sha256').update('beat-the-m|' + MOD_PASSWORD).digest();
const TOKEN_TTL_MS = 30 * 24 * 3600 * 1000;
function signPayload(payload) { return crypto.createHmac('sha256', TOKEN_SECRET).update(payload).digest('base64url'); }
function makeToken() {
  const payload = Buffer.from(JSON.stringify({ exp: Date.now() + TOKEN_TTL_MS, n: crypto.randomBytes(6).toString('hex') })).toString('base64url');
  return payload + '.' + signPayload(payload);
}
function verifyToken(token) {
  if (typeof token !== 'string') return false;
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return false;
  const a = Buffer.from(sig), b = Buffer.from(signPayload(payload));
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
  try { return Date.now() < JSON.parse(Buffer.from(payload, 'base64url').toString()).exp; } catch (e) { return false; }
}
function isAuthed(req) { return verifyToken(req.headers['x-auth-token']); }

if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
if (!fs.existsSync(SHOWS_DIR)) fs.mkdirSync(SHOWS_DIR, { recursive: true });
roster.init(DATA_DIR);
site.init(DATA_DIR);

// ============================================================
// Default-State (modular: jedes Spiel lebt unter state.games.<id>)
// ============================================================

function uid() { return crypto.randomUUID(); }

function makeQuestion(value) {
  return {
    id: uid(),
    value,
    question: '',
    answer: '',
    answered: false,
    mediaType: 'none', // 'none' | 'image' | 'audio' (Sound-Frage, kurze Audiodatei)
    mediaData: '',     // dataURL (wird NICHT über SSE/state verschickt, sondern über /media/q/<id>)
    mediaName: '',     // Dateiname des Bildes (für Text-Export/Import)
    mediaVer: 0        // Zeitstempel der letzten Bildänderung (Cache-Busting)
  };
}

function makeCategory(name, values) {
  return { id: uid(), name, questions: values.map(v => makeQuestion(v)) };
}

function makeBoard(name, values, categoryCount) {
  const cats = [];
  for (let i = 1; i <= categoryCount; i++) cats.push(makeCategory('Kategorie ' + i, values));
  return { id: uid(), name, values: values.slice(), categories: cats };
}

// ---- SPY MASTER (Social-Seduction-Game: 2 Wahrheiten + 1 Lüge, Best of 3) ----
// Aus Sicherheitsgründen steht die Lösung (welche Karte die Lüge ist) NUR im Server-State.
// Overlay/öffentlicher State bekommen über publicSpy() nur das, was schon aufgedeckt wurde.
const SPY_ROUNDS = 3;
// Jede Runde hat genau 3 Karten: 2 Wahrheiten + 1 Lüge. Die Position der Lüge wird zufällig gewählt, damit sie nicht erratbar ist.
function emptySpyCards() { const li = Math.floor(Math.random() * 3); return [0, 1, 2].map(i => ({ text: '', lie: i === li })); }
// Sorgt dafür, dass genau eine Karte als Lüge markiert ist
function normalizeSpyCards(cards) {
  const lies = cards.map((c, i) => (c.lie ? i : -1)).filter(i => i >= 0);
  if (lies.length === 1) return;
  const keep = lies.length ? lies[0] : Math.floor(Math.random() * 3);
  cards.forEach((c, i) => (c.lie = i === keep));
}
function defaultSpy() {
  return {
    version: 2,
    title: 'SPY MASTER',
    leftId: null, rightId: null,          // Spieler links (Orange) / rechts (Teal) – IDs aus state.players
    numbers: {},                          // playerId -> Agentennummer, z. B. "456"
    facts: {},                            // playerId -> [Runde1[3 Karten], Runde2[3], Runde3[3]], Karte = { text, lie }
    settings: { questionsPerPlayer: 5, maxPoints: 10, wrongPenalty: 0 },
    phase: 'lobby',                       // lobby | flip | play | roundEnd | final
    round: 0,                             // 0-basiert: aktuelle Runde
    flipped: { left: [false, false, false], right: [false, false, false] },
    verdict: { left: [null, null, null], right: [null, null, null] }, // null | 'truth' | 'lie' (nur wenn aufgedeckt)
    starter: 'left', turn: 'left',        // wer die Runde beginnt / wer gerade fragen darf
    asked: { left: 0, right: 0 },         // gestellte Fragen in dieser Runde
    found: { left: false, right: false }, // Lüge auf der Seite X wurde gefunden/aufgelöst
    scores: {},                           // playerId -> Punkte (gesamtes Spiel)
    buzz: null,                           // { side, ts } – wer hat gebuzzert (Spiel pausiert)
    last: null                            // { ts, guesser, cardSide, index, correct, points } – letztes Ergebnis (Einblendung)
  };
}

function defaultJeopardy() {
  const boards = [
    makeBoard('Runde 1', [100, 200, 300, 400, 500], 6),
    makeBoard('Runde 2', [200, 400, 600, 800, 1000], 6)
  ];
  return {
    boards,                       // beliebig viele Bretter
    activeBoardId: boards[0].id,  // welches Brett gerade im Overlay live ist
    activeQuestion: null,         // { boardId, catId, qId }
    showAnswer: false,
    winnerShown: false,           // Gewinner-Animation im Overlay aktiv?
    winnerTs: 0,                  // Zeitstempel, damit die Animation bei erneutem Start neu läuft
    triedIds: [],                 // Spieler, die bei der offenen Frage schon falsch geantwortet haben
    timer: { duration: 30, remainingMs: 30000, startedAt: 0, running: false, visible: false },
    sound: { qId: null, ts: 0, playing: false } // Sound-Frage: Abspiel-Signal ans Overlay (ts = Startzeitpunkt)
  };
}

function defaultBeichtenCards(count) {
  const cards = [];
  for (let i = 1; i <= count; i++) {
    cards.push({ id: uid(), index: i, text: '' });
  }
  return cards;
}

function defaultEmojiPuzzles() {
  return [
    { id: uid(), emoji: '🦁👑🌍', solution: 'Der König der Löwen' },
    { id: uid(), emoji: '🕷️👨', solution: 'Spider-Man' },
    { id: uid(), emoji: '🧊👸❄️', solution: 'Die Eiskönigin' }
  ];
}

function defaultState() {
  return {
    meta: { name: 'Jackpot', updatedAt: Date.now(), fresh: false },
    settings: {
      primaryColor: '#6D5BFF',  // Brett-Farbe (Violett)
      secondaryColor: '#FF4D8D',// Akzent (Pink)
      boardTextColor: '#ffffff',
      backgroundImage: '',
      logoText: 'JACKPOT',
      logoImage: '',            // dataURL eines hochgeladenen PNG-Logos (ersetzt den Text, falls gesetzt)
      showFacecams: true,
      showModeratorCam: true,   // Facecam-Fenster oben links für den Moderator
      glowEnabled: true,
      glowColor: '#FF4D8D',
      paletteV: 2,              // Farbpalette v2 (Violett/Pink) – steuert die einmalige Migration alter Standardfarben
      glowBlur: 18,
      glowIntensity: 70,
      autoWinner: true,         // Gewinner-Animation automatisch nach der letzten Frage
      categoryColor: '',        // Hintergrundfarbe der Kategorie-Kopfzeilen ('' = wie primaryColor)
      camFrameColor: '',        // Farbe der Facecam-Kontur ('' = wie secondaryColor)
      wrongPenalty: true,       // Falsche Antwort zieht Punkte ab
      camFrameWidth: 16         // Dicke der Facecam-Kontur in px (wächst nach außen, Kamera-Innenfläche bleibt gleich)
    },
    activePlayerId: null, // welcher Spieler gerade "dran" ist (Glow-Highlight)
    activeGame: 'jeopardy',
    games: {
      jeopardy: defaultJeopardy(),
      emoji: {
        puzzles: defaultEmojiPuzzles(),
        activeId: null,
        revealed: false
      },
      beichten: {
        cards: defaultBeichtenCards(50), // { id, index, text }
        activeIndex: 0,   // 0-basiert: welche Beichte gerade im Viewer offen ist
        revealed: false   // ob der Text der aktuellen Beichte aufgedeckt ist
      },
      seduction: defaultSpy()
    },
    players: [
      { id: uid(), name: 'Spieler 1', score: 0, color: '#e74c3c', side: 'left', avatar: '' },
      { id: uid(), name: 'Spieler 2', score: 0, color: '#3498db', side: 'right', avatar: '' },
      { id: uid(), name: 'Spieler 3', score: 0, color: '#2ecc71', side: 'left', avatar: '' }
    ],
    soundboard: { sounds: [] }, // { id, name, dataUrl }
    home: home.defaultHome(),   // Startseite: Kachelbilder/-titel (Bilder nur über /media/home/<id>)
    lobby: home.defaultLobby(), // Show-Regie: Intro/Spielauswahl im Overlay (activeGame === 'lobby')
    soundTrigger: null // { id, ts } — transientes Signal ans Overlay: "spiel diesen Sound ab"
  };
}

// ---- Migration von altem, nicht-modularem State-Format ----
function migrateOldState(parsed) {
  if (!parsed) return null;
  if (parsed.games) return parsed; // schon neues Format
  if (!parsed.round1) return parsed; // unbekanntes Format, unverändert lassen (wird später gemerged)

  console.log('ℹ️  Migriere altes State-Format auf das neue modulare Format …');
  return {
    meta: { name: 'Show (migriert)', updatedAt: Date.now() },
    settings: parsed.settings || {},
    activeGame: 'jeopardy',
    games: {
      jeopardy: {
        round: parsed.round || 1,
        round1: parsed.round1,
        round2: parsed.round2,
        activeQuestion: parsed.activeQuestion || null,
        showAnswer: !!parsed.showAnswer
      },
      emoji: { puzzles: defaultEmojiPuzzles(), activeId: null, revealed: false }
    },
    players: parsed.players || [],
    soundboard: { sounds: [] },
    soundTrigger: null
  };
}

// Altes Format (round1/round2) -> neues Format (boards[]). Bestehende Fragen bleiben erhalten.
function migrateJeopardy(old) {
  if (!old || Array.isArray(old.boards)) return old;
  if (!old.round1 && !old.round2) return old; // nichts zu migrieren -> Defaults greifen
  console.log('ℹ️  Migriere Jeopardy-Runden auf das Mehrfach-Brett-Format …');
  const toBoard = (cats, name, fallbackValues) => {
    cats = Array.isArray(cats) ? cats : [];
    const values = (cats[0] && cats[0].questions && cats[0].questions.map(q => q.value)) || fallbackValues;
    if (!cats.length) cats = [makeCategory('Kategorie 1', values)];
    return { id: uid(), name, values, categories: cats };
  };
  const b1 = toBoard(old.round1, 'Runde 1', [100, 200, 300, 400, 500]);
  const b2 = toBoard(old.round2, 'Runde 2', [200, 400, 600, 800, 1000]);
  let aq = null;
  if (old.activeQuestion) {
    const bd = old.activeQuestion.round === 2 ? b2 : b1;
    aq = { boardId: bd.id, catId: old.activeQuestion.catId, qId: old.activeQuestion.qId };
  }
  return {
    boards: [b1, b2],
    activeBoardId: (old.round === 2 ? b2 : b1).id,
    activeQuestion: aq,
    showAnswer: !!old.showAnswer,
    winnerShown: !!old.winnerShown,
    winnerTs: old.winnerTs || 0
  };
}

function deepMergeDefaults(loaded) {
  const def = defaultState();
  const loadedJeopardy = migrateJeopardy((loaded.games || {}).jeopardy);
  const merged = {
    ...def,
    ...loaded,
    meta: { ...def.meta, ...(loaded.meta || {}) },
    settings: { ...def.settings, ...(loaded.settings || {}) },
    games: {
      jeopardy: { ...def.games.jeopardy, ...(loadedJeopardy || {}) },
      emoji: { ...def.games.emoji, ...((loaded.games || {}).emoji || {}) },
      beichten: { ...def.games.beichten, ...((loaded.games || {}).beichten || {}) },
      seduction: { ...def.games.seduction, ...((loaded.games || {}).seduction || {}) }
    },
    soundboard: { ...def.soundboard, ...(loaded.soundboard || {}) }
  };
  // Beichten-Karten absichern: muss ein Array mit fortlaufendem index sein
  if (!Array.isArray(merged.games.beichten.cards) || merged.games.beichten.cards.length === 0) {
    merged.games.beichten.cards = defaultBeichtenCards(50);
  } else {
    merged.games.beichten.cards.forEach((c, i) => {
      if (c.index === undefined) c.index = i + 1;
      if (c.text === undefined) c.text = '';
      if (!c.id) c.id = uid();
    });
  }
  if (typeof merged.games.beichten.activeIndex !== 'number') merged.games.beichten.activeIndex = 0;
  merged.games.beichten.activeIndex = Math.max(0, Math.min(merged.games.beichten.activeIndex, merged.games.beichten.cards.length - 1));
  // Spy Master absichern (alte Formate -> neues Schema; Spielerauswahl + Nummern bleiben erhalten)
  {
    const old = (loaded.games || {}).seduction || {}; // Original (nicht die mit Defaults aufgefüllte Kopie)
    const fresh = defaultSpy();
    if (old.version !== 2) {
      fresh.leftId = old.leftId || null; fresh.rightId = old.rightId || null;
      Object.entries(old.data || {}).forEach(([id, d]) => { if (d && d.number) fresh.numbers[id] = String(d.number).slice(0, 4); });
      merged.games.seduction = fresh;
    } else {
      const m = { ...fresh, ...old };
      m.settings = { ...fresh.settings, ...(old.settings || {}) };
      ['flipped', 'verdict', 'asked', 'found'].forEach(k => { m[k] = { ...fresh[k], ...(old[k] || {}) }; });
      Object.values(m.facts || {}).forEach(rounds => (rounds || []).forEach(cards => Array.isArray(cards) && cards.length === 3 && normalizeSpyCards(cards)));
      merged.games.seduction = m;
    }
  }
  // Jeopardy-Bretter absichern (fehlende Felder ergänzen, Altlasten entfernen)
  const J = merged.games.jeopardy;
  delete J.round; delete J.round1; delete J.round2;
  if (!Array.isArray(J.triedIds)) J.triedIds = [];
  J.timer = { ...defaultJeopardy().timer, ...(J.timer || {}) };
  J.sound = { ...defaultJeopardy().sound, ...(J.sound || {}) };
  if (!Array.isArray(J.boards) || J.boards.length === 0) J.boards = defaultJeopardy().boards;
  J.boards.forEach((bd, i) => {
    if (!bd.id) bd.id = uid();
    if (!bd.name) bd.name = 'Brett ' + (i + 1);
    if (!Array.isArray(bd.categories) || bd.categories.length === 0) bd.categories = [makeCategory('Kategorie 1', bd.values || [100, 200, 300, 400, 500])];
    if (!Array.isArray(bd.values) || bd.values.length === 0) bd.values = bd.categories[0].questions.map(q => q.value);
    bd.categories.forEach(cat => {
      (cat.questions || []).forEach(q => {
        if (q.mediaType === undefined) q.mediaType = 'none';
        if (q.mediaData === undefined) q.mediaData = '';
        if (q.mediaName === undefined) q.mediaName = '';
        if (q.mediaVer === undefined) q.mediaVer = 0;
      });
    });
  });
  if (!J.boards.some(b => b.id === J.activeBoardId)) J.activeBoardId = J.boards[0].id;
  home.ensureHome(merged); // Startseiten-Kacheln absichern
  // Farbpalette v2 (Jackpot): wer noch die alten Blau/Gold-Standardfarben hat, bekommt einmalig die neuen.
  // Selbst gewählte Farben bleiben unangetastet; danach merkt sich paletteV, dass migriert wurde.
  {
    const st = merged.settings; const lc = v => String(v || '').toLowerCase();
    if (!((loaded.settings || {}).paletteV)) { // Original prüfen – die Defaults bringen paletteV schon mit
      if (lc(st.primaryColor) === '#0b1f6b') st.primaryColor = '#6D5BFF';
      if (lc(st.secondaryColor) === '#f5c518') st.secondaryColor = '#FF4D8D';
      if (lc(st.glowColor) === '#f5c518') st.glowColor = '#FF4D8D';
      if (lc(st.categoryColor) === '#0b1f6b') st.categoryColor = '';
      st.paletteV = 2;
    }
  }
  return merged;
}

let state = loadState();

function loadState() {
  try {
    const raw = fs.readFileSync(STATE_FILE, 'utf8');
    let parsed = JSON.parse(raw);
    parsed = migrateOldState(parsed);
    return deepMergeDefaults(parsed);
  } catch (e) {
    // Kein (lesbarer) Spielstand auf der Festplatte, z. B. nach einem Neustart auf dem kostenlosen Render-Tarif.
    // "fresh" = der Server startet bei null; der Moderator-Browser spielt dann automatisch seinen Backup ein.
    const fresh = defaultState();
    fresh.meta.fresh = true;
    return fresh;
  }
}

function saveState() {
  state.meta.fresh = false;
  state.meta.updatedAt = Date.now();
  fs.writeFile(STATE_FILE, JSON.stringify(state), () => {});
}

function slugify(name) {
  return (name || 'show')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 60) || 'show';
}

// ============================================================
// Reducer
// ============================================================

function jp() { return state.games.jeopardy; }
function em() { return state.games.emoji; }
function bt() { return state.games.beichten; }
function sd() { return state.games.seduction; }
const otherSide = (side) => (side === 'left' ? 'right' : 'left');
const sdPlayerId = (side) => (side === 'left' ? sd().leftId : sd().rightId);
function sdHasPlayer(id) { return !!id && state.players.some(p => p.id === id); }
function sdSide(v) { return v === 'left' || v === 'right' ? v : null; }
function clampInt(v, lo, hi, dflt) { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : dflt; }

// Karten (Texte + Lüge-Markierung) eines Spielers für eine Runde – wird bei Bedarf angelegt
function sdCards(id, round) {
  const f = sd().facts;
  if (!Array.isArray(f[id])) f[id] = [];
  for (let r = 0; r < SPY_ROUNDS; r++) {
    if (!Array.isArray(f[id][r])) f[id][r] = emptySpyCards();
    for (let i = 0; i < 3; i++) if (!f[id][r][i]) f[id][r][i] = { text: '', lie: false };
    normalizeSpyCards(f[id][r]);
  }
  return f[id][round];
}
// Wie viele Punkte ein Tipp JETZT wert ist: Höchstpunkte minus bereits gestellte eigene Fragen
function sdPointsFor(side) { return Math.max(1, sd().settings.maxPoints - sd().asked[side]); }
function sdAddScore(side, delta) {
  const id = sdPlayerId(side); if (!id) return;
  sd().scores[id] = (sd().scores[id] || 0) + delta;
}
function sdResetRound() {
  const g = sd();
  g.flipped = { left: [false, false, false], right: [false, false, false] };
  g.verdict = { left: [null, null, null], right: [null, null, null] };
  g.asked = { left: 0, right: 0 };
  g.found = { left: false, right: false };
  g.starter = g.round % 2 === 0 ? 'left' : 'right'; // Runde 1: Spieler 1 beginnt, Runde 2: Spieler 2, Runde 3: wieder Spieler 1
  g.turn = g.starter;
  g.buzz = null; g.last = null;
}
// Alle Karten der Runde aufdecken (inkl. Wahrheit/Lüge)
function sdRevealAll() {
  const g = sd();
  ['left', 'right'].forEach(side => {
    const id = sdPlayerId(side); const cards = id ? sdCards(id, g.round) : emptySpyCards();
    cards.forEach((c, i) => { g.flipped[side][i] = true; g.verdict[side][i] = c.lie ? 'lie' : 'truth'; });
    g.found[side] = true;
  });
  g.buzz = null;
}

// Öffentliche Sicht (Overlay / GET /api/state / SSE): ohne Lösung. Karteninhalt nur, wenn die Karte aufgedeckt ist.
function publicSpy(g) {
  if (!g || g.version !== 2) return g;
  const cards = { left: [], right: [] };
  ['left', 'right'].forEach(side => {
    const id = side === 'left' ? g.leftId : g.rightId;
    const real = id && Array.isArray(g.facts[id]) && Array.isArray(g.facts[id][g.round]) ? g.facts[id][g.round] : [];
    for (let i = 0; i < 3; i++) cards[side].push({ text: g.flipped[side][i] && real[i] ? real[i].text : '' });
  });
  const { facts, ...rest } = g;
  return { ...rest, cards };
}
// Vollständige Sicht für den eingeloggten Moderator/Admin
function spyFullFor(g) { return g; }

const MAX_CATEGORIES = 8;
const MAX_ROWS = 8;

function boardById(id) { return jp().boards.find(b => b.id === id) || null; }
function activeBoard() { return boardById(jp().activeBoardId) || jp().boards[0]; }

function sanitizeValues(arr) {
  if (!Array.isArray(arr)) return [];
  return arr.map(Number).filter(n => Number.isFinite(n) && n >= 0).map(Math.round).slice(0, MAX_ROWS);
}

function findQuestion(boardId, catId, qId) {
  const board = boardById(boardId);
  if (!board) return null;
  const cat = board.categories.find(c => c.id === catId);
  if (!cat) return null;
  const q = cat.questions.find(q => q.id === qId);
  if (!q) return null;
  return { board, cat, q };
}

function findQuestionById(qId) {
  for (const board of jp().boards)
    for (const cat of board.categories)
      for (const q of cat.questions) if (q.id === qId) return q;
  return null;
}

// schließt die offene Frage, falls es sie (z. B. nach dem Löschen) nicht mehr gibt
function closeActiveIfMissing() {
  const aq = jp().activeQuestion;
  if (aq && !findQuestion(aq.boardId, aq.catId, aq.qId)) {
    jp().activeQuestion = null;
    jp().showAnswer = false;
    jp().triedIds = [];
    if (jp().timer) { jp().timer.running = false; jp().timer.visible = false; jp().timer.remainingMs = jp().timer.duration * 1000; }
  }
}

// Medientyp aus der dataURL ableiten: data:audio/... = Sound-Frage, sonst Bild
const MAX_SOUND_DATAURL = 3 * 1024 * 1024; // ca. 2,2 MB Audiodatei (5–10 s mp3 sind meist < 300 KB)
function mediaTypeOf(dataUrl) { return /^data:audio\//i.test(dataUrl || '') ? 'audio' : 'image'; }
function mediaAllowed(dataUrl) { return mediaTypeOf(dataUrl) !== 'audio' || dataUrl.length <= MAX_SOUND_DATAURL; }
function soundStop() { const s = jp().sound; if (s) { s.playing = false; s.ts = Date.now(); } }

function resetQuestion(q) {
  q.question = ''; q.answer = ''; q.answered = false;
  q.mediaType = 'none'; q.mediaData = ''; q.mediaName = ''; q.mediaVer = 0;
}

// true, wenn jede BEFÜLLTE Frage (Text oder Bild) auf ALLEN Brettern abgehakt ist.
// Leere Fragen/Bretter zählen nicht mit -> Reserve-Bretter blockieren das Spielende nicht.
function allQuestionsAnswered() {
  let relevant = 0;
  for (const board of jp().boards) {
    for (const cat of board.categories) {
      for (const q of cat.questions) {
        const filled = !!(q.question && q.question.trim()) || q.mediaType === 'image' || q.mediaType === 'audio';
        if (!filled) continue;
        relevant++;
        if (!q.answered) return false;
      }
    }
  }
  return relevant > 0;
}

// Startet automatisch die Gewinner-Animation, sobald die letzte Frage abgeschlossen ist
function maybeAutoWinner() {
  if (state.settings.autoWinner === false) return;
  if (jp().activeQuestion || jp().winnerShown) return;
  if (state.players.length > 0 && allQuestionsAnswered()) {
    jp().winnerShown = true;
    jp().winnerTs = Date.now();
  }
}

// ---- Timer / Spielerrotation ----
function timerReset() {
  const t = jp().timer;
  t.running = false; t.visible = false; t.startedAt = 0; t.remainingMs = t.duration * 1000;
}
function clearQuestionRound() { jp().triedIds = []; timerReset(); if (jp().sound && jp().sound.playing) soundStop(); }

// nächster Spieler in der Reihenfolge der Spielerliste ist dran
function advanceTurn() {
  const ps = state.players;
  if (!ps.length) { state.activePlayerId = null; return; }
  const idx = ps.findIndex(p => p.id === state.activePlayerId);
  state.activePlayerId = ps[(idx + 1) % ps.length].id;
}

// Frage ist erledigt: schließen, abhaken, nächster Spieler, ggf. Gewinner-Animation
function finishQuestion(found) {
  if (found) found.q.answered = true;
  jp().activeQuestion = null;
  jp().showAnswer = false;
  clearQuestionRound();
  advanceTurn();
  maybeAutoWinner();
}

function currentQuestion() {
  const aq = jp().activeQuestion;
  return aq ? findQuestion(aq.boardId, aq.catId, aq.qId) : null;
}

function applyAction(action) {
  if (home.applyHomeAction(state, action)) return; // HOME_SET_TILE_IMAGE / HOME_SET_TILE
  const { type, payload } = action;
  switch (type) {

    // ---------- Global ----------
    case 'SET_SETTINGS':
      state.settings = { ...state.settings, ...payload };
      break;

    case 'SET_ACTIVE_GAME':
      if (payload.game === 'lobby') { home.applyHomeAction(state, { type: 'SHOW_LOBBY' }); break; } // Spielauswahl mit Einflug
      state.activeGame = payload.game;
      break;

    case 'SET_SHOW_NAME':
      state.meta.name = payload.name;
      break;

    // ---------- Spieler ----------
    case 'ADD_PLAYER':
      state.players.push({
        id: uid(),
        name: payload.name || 'Neuer Spieler',
        score: 0,
        color: payload.color || '#95a5a6',
        side: payload.side || (state.players.length % 2 === 0 ? 'left' : 'right'),
        avatar: payload.avatar || '' // PNG als dataURL oder URL
      }); // Spieler aus der Datenbank haben zusätzlich rosterId (wird über /api/roster angelegt)
      break;

    case 'REMOVE_PLAYER':
      state.players = state.players.filter(p => p.id !== payload.id);
      if (state.activePlayerId === payload.id) state.activePlayerId = null;
      jp().triedIds = jp().triedIds.filter(id => id !== payload.id);
      if (sd().leftId === payload.id) sd().leftId = null;
      if (sd().rightId === payload.id) sd().rightId = null;
      delete sd().facts[payload.id]; delete sd().numbers[payload.id]; delete sd().scores[payload.id];
      break;

    case 'SET_ACTIVE_PLAYER': // { id } — { id: null } = niemand dran
      state.activePlayerId = (payload && payload.id && state.players.some(p => p.id === payload.id)) ? payload.id : null;
      break;

    case 'UPDATE_PLAYER': {
      const p = state.players.find(p => p.id === payload.id);
      if (p) {
        if (payload.name !== undefined) p.name = payload.name;
        if (payload.color !== undefined) p.color = payload.color;
        if (payload.side !== undefined) p.side = payload.side;
        if (payload.avatar !== undefined) p.avatar = payload.avatar;
      }
      break;
    }

    case 'ADJUST_SCORE': {
      const p = state.players.find(p => p.id === payload.id);
      if (p) p.score += payload.delta;
      break;
    }

    case 'SET_SCORE': {
      const p = state.players.find(p => p.id === payload.id);
      if (p) p.score = payload.value;
      break;
    }

    case 'RESET_SCORES':
      state.players.forEach(p => (p.score = 0));
      break;

    // ---------- Jeopardy (mehrere Bretter) ----------
    case 'SET_ACTIVE_BOARD': // { boardId } — welches Brett ist live im Overlay
      if (boardById(payload.boardId)) {
        jp().activeBoardId = payload.boardId;
        jp().activeQuestion = null;
        jp().showAnswer = false;
        clearQuestionRound();
        jp().winnerShown = false;
      }
      break;

    case 'ADD_BOARD': { // { id?, name?, values? } — neues Brett (wird NICHT automatisch live geschaltet)
      const cur = activeBoard();
      const wanted = sanitizeValues(payload.values);
      const values = wanted.length ? wanted : cur.values.slice();
      const board = makeBoard(String(payload.name || ('Brett ' + (jp().boards.length + 1))).slice(0, 60), values, 6);
      if (typeof payload.id === 'string' && /^[A-Za-z0-9-]{8,64}$/.test(payload.id) && !boardById(payload.id)) board.id = payload.id;
      jp().boards.push(board);
      break;
    }

    case 'DELETE_BOARD': { // { boardId } — mindestens ein Brett bleibt
      if (jp().boards.length <= 1) break;
      const idx = jp().boards.findIndex(b => b.id === payload.boardId);
      if (idx === -1) break;
      const [removed] = jp().boards.splice(idx, 1);
      if (jp().activeBoardId === removed.id) {
        jp().activeBoardId = jp().boards[Math.min(idx, jp().boards.length - 1)].id;
        jp().winnerShown = false;
      }
      closeActiveIfMissing();
      break;
    }

    case 'RENAME_BOARD': { // { boardId, name }
      const board = boardById(payload.boardId);
      const name = String(payload.name || '').trim().slice(0, 60);
      if (board && name) board.name = name;
      break;
    }

    case 'SET_BOARD_VALUES': { // { boardId, values:[100,200,...] } — Punktwerte = Zeilen (1–8)
      const board = boardById(payload.boardId);
      const values = sanitizeValues(payload.values);
      if (!board || !values.length) break;
      board.values = values;
      board.categories.forEach(cat => {
        while (cat.questions.length > values.length) cat.questions.pop();
        while (cat.questions.length < values.length) cat.questions.push(makeQuestion(values[cat.questions.length]));
        cat.questions.forEach((q, i) => { q.value = values[i]; });
      });
      closeActiveIfMissing();
      break;
    }

    case 'ADD_CATEGORY': { // { boardId }
      const board = boardById(payload.boardId);
      if (!board || board.categories.length >= MAX_CATEGORIES) break;
      board.categories.push(makeCategory('Kategorie ' + (board.categories.length + 1), board.values));
      break;
    }

    case 'REMOVE_CATEGORY': { // { boardId, catId }
      const board = boardById(payload.boardId);
      if (!board || board.categories.length <= 1) break;
      const idx = board.categories.findIndex(c => c.id === payload.catId);
      if (idx === -1) break;
      board.categories.splice(idx, 1);
      closeActiveIfMissing();
      break;
    }

    case 'SHOW_WINNER':
      jp().winnerShown = true;
      jp().winnerTs = Date.now();
      break;

    case 'HIDE_WINNER':
      jp().winnerShown = false;
      break;

    case 'EDIT_CATEGORY_NAME': {
      const board = boardById(payload.boardId);
      const cat = board && board.categories.find(c => c.id === payload.catId);
      if (cat) cat.name = payload.name;
      break;
    }

    case 'EDIT_QUESTION': {
      const found = findQuestion(payload.boardId, payload.catId, payload.qId);
      if (found) {
        if (payload.question !== undefined) found.q.question = payload.question;
        if (payload.answer !== undefined) found.q.answer = payload.answer;
      }
      break;
    }

    case 'EDIT_QUESTION_MEDIA': { // { boardId, catId, qId, mediaType, mediaData, mediaName }
      const found = findQuestion(payload.boardId, payload.catId, payload.qId);
      if (found) {
        if (payload.mediaData && !mediaAllowed(payload.mediaData)) break; // Sound zu groß
        found.q.mediaType = payload.mediaData ? mediaTypeOf(payload.mediaData) : 'none';
        found.q.mediaData = payload.mediaData || '';
        found.q.mediaName = payload.mediaData ? String(payload.mediaName || '').slice(0, 120) : '';
        found.q.mediaVer = Date.now();
      }
      break;
    }

    // Text-Import: { boardId, replace, boardName?, categories:{ "1":"Name" }, questions:[{ k, f, question?, answer?, media?:{ name, dataUrl } }] }
    case 'IMPORT_BOARD': {
      const board = boardById(payload.boardId);
      if (!board) break;
      const cats = (payload.categories && typeof payload.categories === 'object') ? payload.categories : {};
      const qs = Array.isArray(payload.questions) ? payload.questions : [];
      const ks = [...Object.keys(cats).map(Number), ...qs.map(x => Number(x.k))].filter(n => Number.isInteger(n) && n > 0);
      const maxK = Math.min(MAX_CATEGORIES, Math.max(1, ...ks));

      // Ein noch leeres Brett (keine Fragen, Standardnamen) wird automatisch auf die genutzten Kategorien zugeschnitten
      const untouched = board.categories.every(c =>
        /^Kategorie \d+$/.test(c.name) && c.questions.every(q => !q.question && !q.answer && (q.mediaType || 'none') === 'none'));

      if (payload.replace) {
        board.categories.forEach((cat, i) => {
          cat.name = 'Kategorie ' + (i + 1);
          cat.questions.forEach(resetQuestion);
        });
        jp().activeQuestion = null;
        jp().showAnswer = false;
      }
      if (payload.replace || untouched) {
        while (board.categories.length > maxK) board.categories.pop();
      }
      while (board.categories.length < maxK) {
        board.categories.push(makeCategory('Kategorie ' + (board.categories.length + 1), board.values));
      }
      if (payload.boardName) board.name = String(payload.boardName).trim().slice(0, 60) || board.name;

      Object.keys(cats).forEach(k => {
        const cat = board.categories[Number(k) - 1];
        if (cat) cat.name = String(cats[k]).slice(0, 60);
      });
      qs.forEach(it => {
        const cat = board.categories[Number(it.k) - 1];
        const q = cat && cat.questions[Number(it.f) - 1];
        if (!q) return;
        if (typeof it.question === 'string') q.question = it.question;
        if (typeof it.answer === 'string') q.answer = it.answer;
        if (it.media && typeof it.media.dataUrl === 'string' && it.media.dataUrl.startsWith('data:') && mediaAllowed(it.media.dataUrl)) {
          q.mediaType = mediaTypeOf(it.media.dataUrl);
          q.mediaData = it.media.dataUrl;
          q.mediaName = String(it.media.name || '').slice(0, 120);
          q.mediaVer = Date.now();
        }
        q.answered = false;
      });
      closeActiveIfMissing();
      break;
    }

    case 'OPEN_QUESTION': // { boardId, catId, qId }
      if (findQuestion(payload.boardId, payload.catId, payload.qId)) {
        jp().activeQuestion = { boardId: payload.boardId, catId: payload.catId, qId: payload.qId };
        jp().showAnswer = false;
        clearQuestionRound();
        // Erste Frage der Show: erster Spieler beginnt automatisch
        if (!state.players.some(p => p.id === state.activePlayerId) && state.players.length) {
          state.activePlayerId = state.players[0].id;
        }
      }
      break;

    case 'CLOSE_QUESTION': // schließt nur (Frage bleibt offen auf dem Brett, Spieler bleibt dran)
      jp().activeQuestion = null;
      jp().showAnswer = false;
      clearQuestionRound();
      maybeAutoWinner();
      break;

    // ---- Antwort richtig / falsch (Punkte gehen an den Spieler, der gerade dran ist) ----
    case 'ANSWER_CORRECT': {
      const found = currentQuestion();
      const p = state.players.find(p => p.id === state.activePlayerId);
      if (!found || !p || jp().triedIds.includes(p.id)) break;
      p.score += found.q.value;
      finishQuestion(found);
      break;
    }

    case 'ANSWER_WRONG': {
      const found = currentQuestion();
      const p = state.players.find(p => p.id === state.activePlayerId);
      if (!found || !p || jp().triedIds.includes(p.id)) break;
      // Falsch = halbe Punktzahl abziehen (z. B. 200er-Frage → −100); abschaltbar in den Einstellungen
      if (state.settings.wrongPenalty !== false) p.score -= Math.round(found.q.value / 2);
      jp().triedIds.push(p.id);
      timerReset(); // der nächste Spieler bekommt einen frischen Timer
      break;
    }

    case 'NEXT_ANSWERER': { // { id? } — nach "falsch": anderen Spieler drannehmen (Klau)
      if (!currentQuestion()) break;
      const ps = state.players;
      const candidates = ps.filter(p => !jp().triedIds.includes(p.id));
      let next = payload && payload.id ? candidates.find(p => p.id === payload.id) : null;
      if (!next) {
        const idx = ps.findIndex(p => p.id === state.activePlayerId);
        for (let i = 1; i <= ps.length && !next; i++) {
          const c = ps[(idx + i + ps.length) % ps.length];
          if (candidates.includes(c)) next = c;
        }
      }
      if (next) { state.activePlayerId = next.id; timerReset(); }
      break;
    }

    case 'END_QUESTION': { // niemand (mehr) antwortet: abhaken, schließen, nächster Spieler
      const found = currentQuestion();
      if (!found) break;
      finishQuestion(found);
      break;
    }

    // ---- Timer ----
    case 'TIMER_SET_DURATION': {
      const t = jp().timer, sec = Math.round(Number(payload && payload.seconds));
      if (Number.isFinite(sec) && sec >= 1 && sec <= 3600) {
        t.duration = sec;
        if (!t.running && !t.visible) t.remainingMs = sec * 1000;
      }
      break;
    }

    case 'TIMER_START': { // { seconds? }
      const t = jp().timer, sec = Math.round(Number(payload && payload.seconds));
      if (Number.isFinite(sec) && sec >= 1 && sec <= 3600) t.duration = sec;
      t.remainingMs = t.duration * 1000;
      t.startedAt = Date.now();
      t.running = true;
      t.visible = true;
      break;
    }

    case 'TIMER_PAUSE': {
      const t = jp().timer;
      if (t.running) { t.remainingMs = Math.max(0, t.remainingMs - (Date.now() - t.startedAt)); t.running = false; }
      break;
    }

    case 'TIMER_RESUME': {
      const t = jp().timer;
      if (!t.running && t.visible && t.remainingMs > 0) { t.startedAt = Date.now(); t.running = true; }
      break;
    }

    case 'TIMER_RESET':
      timerReset();
      break;

    // ---- Sound-Frage: Abspielen im Overlay (OBS) ----
    case 'SOUND_PLAY': { // { qId? } – ohne qId: offene Frage; spielt immer von vorn
      const qId = (payload && payload.qId) || (jp().activeQuestion && jp().activeQuestion.qId);
      const q = qId && findQuestionById(qId);
      if (q && q.mediaType === 'audio') jp().sound = { qId, ts: Date.now(), playing: true };
      break;
    }

    case 'SOUND_STOP':
      soundStop();
      break;

    case 'TOGGLE_ANSWER':
      jp().showAnswer = !jp().showAnswer;
      break;

    case 'MARK_ANSWERED': {
      const found = findQuestion(payload.boardId, payload.catId, payload.qId);
      if (found) found.q.answered = payload.answered;
      if (payload.answered) maybeAutoWinner(); // greift nur, wenn gerade keine Frage offen ist
      break;
    }

    case 'RESET_BOARD': { // { boardId? } — ohne boardId werden ALLE Bretter zurückgesetzt
      const targets = payload && payload.boardId ? [boardById(payload.boardId)].filter(Boolean) : jp().boards;
      targets.forEach(board => board.categories.forEach(cat => cat.questions.forEach(q => (q.answered = false))));
      jp().activeQuestion = null;
      jp().showAnswer = false;
      clearQuestionRound();
      jp().winnerShown = false;
      break;
    }

    // ---------- Emoji-Rätsel ----------
    case 'ADD_PUZZLE':
      em().puzzles.push({ id: uid(), emoji: payload.emoji || '❓', solution: payload.solution || '' });
      break;

    case 'EDIT_PUZZLE': {
      const p = em().puzzles.find(p => p.id === payload.id);
      if (p) {
        if (payload.emoji !== undefined) p.emoji = payload.emoji;
        if (payload.solution !== undefined) p.solution = payload.solution;
      }
      break;
    }

    case 'DELETE_PUZZLE':
      em().puzzles = em().puzzles.filter(p => p.id !== payload.id);
      if (em().activeId === payload.id) { em().activeId = null; em().revealed = false; }
      break;

    case 'OPEN_PUZZLE':
      em().activeId = payload.id;
      em().revealed = false;
      break;

    case 'CLOSE_PUZZLE':
      em().activeId = null;
      em().revealed = false;
      break;

    case 'REVEAL_PUZZLE':
      em().revealed = !em().revealed;
      break;

    // ---------- Beichten ----------
    case 'SET_BEICHTE_TEXT': {
      const card = bt().cards.find(c => c.index === payload.index);
      if (card) card.text = payload.text || '';
      break;
    }

    case 'BEICHTE_SET_INDEX': {
      const zeroBased = Math.max(0, Math.min(payload.index - 1, bt().cards.length - 1));
      bt().activeIndex = zeroBased;
      bt().revealed = false;
      break;
    }

    case 'BEICHTE_NEXT':
      bt().activeIndex = Math.min(bt().activeIndex + 1, bt().cards.length - 1);
      bt().revealed = false;
      break;

    case 'BEICHTE_PREV':
      bt().activeIndex = Math.max(bt().activeIndex - 1, 0);
      bt().revealed = false;
      break;

    case 'BEICHTE_REVEAL':
      bt().revealed = !bt().revealed;
      break;

    case 'BEICHTE_RESET':
      bt().activeIndex = 0;
      bt().revealed = false;
      break;

    // ---------- SPY MASTER ----------
    case 'SPY_SET_TITLE':
      sd().title = String(payload.title || '').slice(0, 40) || 'SPY MASTER';
      break;

    case 'SPY_SET_PLAYERS': { // { leftId, rightId }
      const l = sdHasPlayer(payload.leftId) ? payload.leftId : null;
      let r = sdHasPlayer(payload.rightId) ? payload.rightId : null;
      if (l && r && l === r) r = null;
      sd().leftId = l; sd().rightId = r;
      if (l) sdCards(l, 0); if (r) sdCards(r, 0); // legt alle 3 Runden an
      break;
    }

    case 'SPY_SET_NUMBER': // { id, number }
      if (sdHasPlayer(payload.id)) sd().numbers[payload.id] = String(payload.number || '').slice(0, 4);
      break;

    case 'SPY_SET_CARD': { // { id, round, index, text }
      const r = clampInt(payload.round, 0, SPY_ROUNDS - 1, -1), i = clampInt(payload.index, 0, 2, -1);
      if (sdHasPlayer(payload.id) && r >= 0 && i >= 0) sdCards(payload.id, r)[i].text = String(payload.text || '').slice(0, 220);
      break;
    }

    case 'SPY_SET_LIE': { // { id, round, index } – genau EINE Karte pro Runde ist die Lüge
      const r = clampInt(payload.round, 0, SPY_ROUNDS - 1, -1), i = clampInt(payload.index, 0, 2, -1);
      if (sdHasPlayer(payload.id) && r >= 0 && i >= 0) sdCards(payload.id, r).forEach((c, k) => (c.lie = k === i));
      break;
    }

    // Einfache Eingabe: Art der Aussage (t1 / t2 = Wahrheit 1/2, lie = Lüge). Die Karten-Position ergibt sich automatisch.
    case 'SPY_SET_ENTRY': { // { id, round, kind, text }
      const r = clampInt(payload.round, 0, SPY_ROUNDS - 1, -1);
      if (!sdHasPlayer(payload.id) || r < 0) break;
      const cards = sdCards(payload.id, r), text = String(payload.text || '').slice(0, 220);
      const lieIdx = cards.findIndex(c => c.lie), truths = [0, 1, 2].filter(i => i !== lieIdx);
      if (payload.kind === 'lie') cards[lieIdx].text = text;
      else if (payload.kind === 't1') cards[truths[0]].text = text;
      else if (payload.kind === 't2') cards[truths[1]].text = text;
      break;
    }

    case 'SPY_SHUFFLE': { // { id, round } Lüge an eine andere Position legen (Inhalte tauschen)
      const r = clampInt(payload.round, 0, SPY_ROUNDS - 1, -1);
      if (!sdHasPlayer(payload.id) || r < 0) break;
      const cards = sdCards(payload.id, r), from = cards.findIndex(c => c.lie);
      const to = [0, 1, 2].filter(i => i !== from)[Math.floor(Math.random() * 2)];
      const [lie] = cards.splice(from, 1); cards.splice(to, 0, lie); // Lüge wandert, die Reihenfolge der Wahrheiten bleibt
      break;
    }

    case 'SPY_SET_SETTINGS': { // { questionsPerPlayer?, maxPoints?, wrongPenalty? }
      const st = sd().settings;
      if (payload.questionsPerPlayer !== undefined) st.questionsPerPlayer = clampInt(payload.questionsPerPlayer, 1, 12, st.questionsPerPlayer);
      if (payload.maxPoints !== undefined) st.maxPoints = clampInt(payload.maxPoints, 1, 100, st.maxPoints);
      if (payload.wrongPenalty !== undefined) st.wrongPenalty = clampInt(payload.wrongPenalty, 0, 100, st.wrongPenalty);
      break;
    }

    case 'SPY_START_ROUND': // Karten erscheinen verdeckt; jetzt müssen alle 6 aufgedeckt werden
      if (sd().phase === 'lobby') { sd().round = 0; sdResetRound(); sd().phase = 'flip'; }
      state.activeGame = 'spy'; // Haupt-Overlay wechselt automatisch zu Spy Master
      break;

    case 'SPY_FLIP': { // { side, index } – Karte aufdecken (Text sichtbar, noch ohne Wahr/Lüge)
      const side = sdSide(payload.side), i = clampInt(payload.index, 0, 2, -1);
      if (sd().phase !== 'flip' || !side || i < 0) break;
      sd().flipped[side][i] = true;
      if (sd().flipped.left.every(Boolean) && sd().flipped.right.every(Boolean)) sd().phase = 'play'; // alle 6 offen -> Spiel läuft
      break;
    }

    case 'SPY_NEXT_TURN': { // Frage wurde gestellt -> nächster Spieler
      const g = sd(), Q = g.settings.questionsPerPlayer;
      if (g.phase !== 'play' || g.buzz) break;
      if (g.asked[g.turn] < Q) g.asked[g.turn] += 1;
      const o = otherSide(g.turn);
      if (g.asked[o] < Q) g.turn = o;
      break;
    }

    case 'SPY_SET_TURN': // { side } manuell korrigieren
      if (sdSide(payload.side) && sd().phase === 'play') sd().turn = payload.side;
      break;

    case 'SPY_ADJUST_ASKED': { // { side, delta } Fragenzähler korrigieren
      const side = sdSide(payload.side);
      if (side && sd().phase === 'play') sd().asked[side] = clampInt(sd().asked[side] + Number(payload.delta || 0), 0, sd().settings.questionsPerPlayer, sd().asked[side]);
      break;
    }

    case 'SPY_BUZZ': { // { side } – Spiel pausiert, Spieler will die Lüge des Gegners nennen
      const g = sd(), side = sdSide(payload.side);
      if (g.phase !== 'play' || !side || g.buzz) break;
      if (g.found[otherSide(side)]) break; // Lüge des Gegners ist schon aufgelöst
      g.buzz = { side, ts: Date.now() };
      break;
    }

    case 'SPY_CANCEL_BUZZ':
      sd().buzz = null;
      break;

    case 'SPY_GUESS': { // { index } – der Buzzernde nennt Karte [index] des Gegners als Lüge
      const g = sd(), i = clampInt(payload.index, 0, 2, -1);
      if (g.phase !== 'play' || !g.buzz || i < 0) break;
      const guesser = g.buzz.side, target = otherSide(guesser), targetId = sdPlayerId(target);
      if (!targetId || g.verdict[target][i] || g.found[target]) break;
      const cards = sdCards(targetId, g.round);
      let points = 0, correct = false;
      g.flipped[target][i] = true;
      if (cards[i].lie) {
        correct = true; points = sdPointsFor(guesser);
        sdAddScore(guesser, points);
        cards.forEach((c, k) => { g.flipped[target][k] = true; g.verdict[target][k] = c.lie ? 'lie' : 'truth'; });
        g.found[target] = true;
      } else {
        g.verdict[target][i] = 'truth';
        if (g.settings.wrongPenalty) { points = -g.settings.wrongPenalty; sdAddScore(guesser, points); }
        // Zwei Wahrheiten entlarvt -> die letzte Karte ist zwangsläufig die Lüge (ohne Punkte)
        if (g.verdict[target].filter(v => v === 'truth').length >= 2) {
          cards.forEach((c, k) => { g.flipped[target][k] = true; g.verdict[target][k] = c.lie ? 'lie' : 'truth'; });
          g.found[target] = true;
        }
      }
      g.last = { ts: Date.now(), guesser, cardSide: target, index: i, correct, points };
      g.buzz = null;
      if (g.found.left && g.found.right) g.phase = 'roundEnd';
      break;
    }

    case 'SPY_END_ROUND': // Runde auflösen: alle Karten aufdecken
      if (sd().phase === 'play' || sd().phase === 'flip') { sdRevealAll(); sd().phase = 'roundEnd'; }
      break;

    case 'SPY_NEXT_ROUND': // nach der Auflösung: nächste Runde oder Endstand
      if (sd().phase !== 'roundEnd') break;
      if (sd().round >= SPY_ROUNDS - 1) { sd().phase = 'final'; sd().buzz = null; }
      else { sd().round += 1; sdResetRound(); sd().phase = 'flip'; }
      break;

    case 'SPY_ADJUST_SCORE': { // { side, delta } Notkorrektur
      const side = sdSide(payload.side);
      if (side) sdAddScore(side, clampInt(payload.delta, -100, 100, 0));
      break;
    }

    case 'SPY_RESET': { // neues Spiel – Karten/Texte bleiben erhalten
      const g = sd(); g.phase = 'lobby'; g.round = 0; g.scores = {}; sdResetRound();
      break;
    }

    // ---------- Soundboard ----------
    case 'ADD_SOUND':
      state.soundboard.sounds.push({ id: uid(), name: payload.name || 'Sound', dataUrl: payload.dataUrl });
      break;

    case 'RENAME_SOUND': {
      const s = state.soundboard.sounds.find(s => s.id === payload.id);
      if (s) s.name = payload.name;
      break;
    }

    case 'DELETE_SOUND':
      state.soundboard.sounds = state.soundboard.sounds.filter(s => s.id !== payload.id);
      break;

    case 'PLAY_SOUND':
      state.soundTrigger = { id: payload.id, ts: Date.now() };
      break;

    // ---------- Reset ----------
    case 'FULL_RESET':
      state = defaultState();
      break;

    case 'IMPORT_STATE':
      if (payload && payload.games && payload.players && payload.settings) {
        state = deepMergeDefaults(payload);
        delete state.serverNow;
        state.meta.fresh = false;
      }
      break;

    default:
      console.warn('Unbekannte Aktion:', type);
  }
}

// ============================================================
// SSE
// ============================================================

let sseClients = [];
// Fragen-Bilder (mediaData) werden NICHT mitgeschickt — das Overlay lädt sie einzeln über
// /media/q/<id> (und der Browser cached sie). So bleibt jedes Live-Update klein.
const slimReplacer = (key, value) => (key === 'mediaData' ? '' : key === 'seduction' ? publicSpy(value) : key === 'home' ? home.publicHome(value) : value);
// Öffentlich (Overlay in OBS, Zuschauer, die /api/state aufrufen): Fragen + Antworten erst, wenn sie im Stream zu sehen sind.
// Sonst könnte der Chat beim Chat-Quiz die Lösungen einfach aus /api/state ablesen. Moderator/Admin (mit Login) bekommen alles.
function publicJeopardy(jp) {
  const act = jp.activeQuestion && jp.activeQuestion.qId;
  return {
    ...jp,
    boards: jp.boards.map(b => ({
      ...b,
      categories: b.categories.map(c => ({
        ...c,
        questions: c.questions.map(q => (q.id === act
          ? { ...q, mediaName: '', answer: jp.showAnswer ? q.answer : '' }
          : { ...q, question: '', answer: '', mediaName: '' }))
      }))
    }))
  };
}
const publicReplacer = (key, value) => (key === 'jeopardy' && value && Array.isArray(value.boards) ? publicJeopardy(value) : slimReplacer(key, value));
// mod = true: mit Login (alle Fragen/Antworten), sonst öffentliche Fassung
const slimJson = (mod) => JSON.stringify({ ...state, serverNow: Date.now() }, mod ? slimReplacer : publicReplacer); // serverNow: Uhr-Abgleich für den Timer

function broadcastState() {
  let pub = null, mod = null;
  sseClients.forEach(res => {
    if (res._mod) res.write(mod || (mod = `data: ${slimJson(true)}\n\n`));
    else res.write(pub || (pub = `data: ${slimJson(false)}\n\n`));
  });
}

// Eigene SSE-Ereignisse neben dem State (z. B. „chat“, „twitch“). Alte Seiten hören nur auf onmessage → stört sie nicht.
function broadcastEvent(name, data) {
  const payload = `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`;
  sseClients.forEach(res => { try { res.write(payload); } catch (e) { /* Verbindung bereits zu */ } });
}

// ============================================================
// HTTP-Server
// ============================================================

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.ico': 'image/x-icon'
};

function serveStatic(req, res) {
  let filePath = req.url.split('?')[0];
  // Öffentliche Zuschauerseite: / (Start), /leaderboard, /spiele, /mitmachen, /impressum, /datenschutz
  // Regie (früher /) liegt jetzt unter /studio – alte Links auf /index.html landen auch dort.
  const ALIAS = { '/': '/start.html', '/studio': '/studio.html', '/studio/': '/studio.html', '/index.html': '/studio.html', '/leaderboard': '/leaderboard.html',
    '/spiele': '/spiele.html', '/impressum': '/impressum.html', '/datenschutz': '/datenschutz.html' };
  if (ALIAS[filePath]) filePath = ALIAS[filePath];
  if (filePath === '/mitmachen' || filePath === '/mitmachen/') filePath = '/mitmachen.html'; // Bewerbung + Charakter-Baukasten
  const fullPath = path.join(PUBLIC_DIR, filePath);
  if (!fullPath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  fs.readFile(fullPath, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Nicht gefunden: ' + filePath);
      return;
    }
    const ext = path.extname(fullPath);
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    res.end(data);
  });
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', chunk => (body += chunk));
    req.on('end', () => {
      try { resolve(JSON.parse(body || '{}')); } catch (e) { reject(e); }
    });
  });
}

function sendJson(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(obj));
}

// Heartbeat: hält die Live-Verbindungen (OBS-Overlay, Moderator) offen, auch hinter Proxys
setInterval(() => { sseClients.forEach(res => { try { res.write(': ping\n\n'); } catch (e) { /* Verbindung bereits zu */ } }); }, 25000);

const server = http.createServer(async (req, res) => {
  // ---- öffentlich (Overlay braucht keinen Login) ----
  const [pathname, queryString = ''] = req.url.split('?');

  // Ping-Adresse für einen Uptime-Dienst (hält den kostenlosen Render-Server wach)
  if (pathname === '/api/health') return sendJson(res, 200, { ok: true, t: Date.now() });

  // ?full=1 liefert den kompletten State inkl. Bilder (wird für das Backup/den Export gebraucht)
  if (pathname === '/api/state' && req.method === 'GET') {
    const wantFull = queryString.split('&').includes('full=1');
    if (wantFull && !isAuthed(req)) return sendJson(res, 401, { ok: false, error: 'Nicht angemeldet' });
    const body = wantFull ? JSON.stringify(state) : slimJson(isAuthed(req));
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    return res.end(body);
  }

  // Spy Master: kompletter Spielstand INKLUSIVE Lösung (nur für Moderator/Admin)
  if (pathname === '/api/spy' && req.method === 'GET') {
    if (!isAuthed(req)) return sendJson(res, 401, { ok: false, error: 'Nicht angemeldet' });
    return sendJson(res, 200, { ok: true, spy: sd(), players: state.players.map(p => ({ id: p.id, name: p.name, color: p.color, avatar: p.avatar })), updatedAt: state.meta.updatedAt });
  }

  // Spieler-Datenbank / Leaderboard: /api/leaderboard (öffentlich), /media/roster/<id>, /api/roster* (Login)
  if (roster.handleRequest(req, res, {
    getState: () => state, isAuthed, verifyToken, readBody, sendJson,
    onStateChange: () => { saveState(); broadcastState(); },
    onHideChatter: (id) => twitch.hideUser(id)
  })) return;

  // Chat-Quiz (Moderator): GET /api/chatquiz, POST /api/chatquiz { type: RESTART|STOP|VOID_ROUND|NEW_GAME }
  if (chatquiz.handleRequest(req, res, { isAuthed, readBody, sendJson })) return;
  // Spy-Master-Chat-Voting (Moderator): GET /api/chatspy, POST /api/chatspy { type: CLOSE|VOID_ROUND|NEW_GAME }
  if (chatspy.handleRequest(req, res, { isAuthed, readBody, sendJson })) return;

  // Website-Einstellungen: GET /api/site (öffentlich), POST /api/site (Login)
  if (site.handleRequest(req, res, { isAuthed, readBody, sendJson })) return;

  // Twitch-Chat: GET /api/twitch (öffentlich), POST /api/twitch (Login) – Kanal, Overlay-Box, Testnachricht
  if (twitch.handleRequest(req, res, { isAuthed, readBody, sendJson })) return;

  // Kachelbild der Startseite: /media/home/<quiz|beichten|spy>?v=<imageVer>
  if (home.handleHomeMedia(req, res, state)) return;

  // Bild einer Frage (liegt als dataURL im State) als normale Bilddatei ausliefern
  const mediaMatch = pathname.match(/^\/media\/q\/([A-Za-z0-9-]+)$/);
  if (mediaMatch && req.method === 'GET') {
    const q = findQuestionById(mediaMatch[1]);
    // Bild/Sound öffentlich nur für die gerade offene Frage – sonst Login (Header oder ?t=<token>, z. B. im Moderator)
    const act = state.games.jeopardy.activeQuestion;
    const qTok = new URLSearchParams(queryString).get('t');
    if (q && !(act && act.qId === q.id) && !isAuthed(req) && !verifyToken(qTok)) { res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Noch nicht freigegeben'); }
    const m = q && q.mediaData ? /^data:([^;,]+)(;base64)?,([\s\S]*)$/.exec(q.mediaData) : null;
    if (!m) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Kein Bild'); }
    const buf = m[2] ? Buffer.from(m[3], 'base64') : Buffer.from(decodeURIComponent(m[3]));
    res.writeHead(200, {
      'Content-Type': m[1],
      'Content-Length': buf.length,
      'Cache-Control': 'public, max-age=31536000, immutable' // URL enthält ?v=<mediaVer>
    });
    return res.end(buf);
  }

  if (pathname === '/api/events' && req.method === 'GET') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'Access-Control-Allow-Origin': '*'
    });
    res._mod = verifyToken(new URLSearchParams(queryString).get('t')); // Moderator-Seiten hängen ?t=<token> an → volle Fragen/Antworten
    res.write(`data: ${slimJson(res._mod)}\n\n`);
    res.write(`event: chatquiz\ndata: ${JSON.stringify(chatquiz.publicView())}\n\n`); // Chat-Quiz: Fenster, Zähler, Top 3
    res.write(`event: chatspy\ndata: ${JSON.stringify(chatspy.publicView())}\n\n`);   // Spy-Master-Voting
    res.write(`event: twitch\ndata: ${JSON.stringify(twitch.publicInfo(true))}\n\n`); // Chat-Box: Einstellungen + letzte Nachrichten
    sseClients.push(res);
    req.on('close', () => { sseClients = sseClients.filter(c => c !== res); });
    return;
  }

  // ---- Login ----
  if (req.url === '/api/login' && req.method === 'POST') {
    try {
      const { password } = await readBody(req);
      if (password === MOD_PASSWORD) {
        const token = makeToken();
        return sendJson(res, 200, { ok: true, token });
      }
      return sendJson(res, 401, { ok: false, error: 'Falsches Passwort' });
    } catch (e) {
      return sendJson(res, 400, { ok: false, error: String(e) });
    }
  }

  if (req.url === '/api/validate' && req.method === 'GET') {
    return sendJson(res, 200, { ok: isAuthed(req) });
  }

  // ---- Ab hier: Login erforderlich ----
  const needsAuth = req.url === '/api/action'
    || req.url === '/api/shows' && req.method !== 'GET'
    || req.url.startsWith('/api/shows/');

  if (needsAuth && !isAuthed(req)) {
    return sendJson(res, 401, { ok: false, error: 'Nicht angemeldet' });
  }

  if (req.url === '/api/action' && req.method === 'POST') {
    try {
      const action = await readBody(req);
      const endedBefore = roster.snapshot(state);
      const winnerBefore = !!state.games.jeopardy.winnerShown;
      const sdg = state.games.seduction || {}, spyBefore = { phase: sdg.phase, round: sdg.round };
      applyAction(action);
      try { chatquiz.onAction(action, state, winnerBefore); } catch (e) { console.error('Chat-Quiz-Fehler:', e); }
      try { chatspy.onAction(action, state, spyBefore); } catch (e) { console.error('Chat-Voting-Fehler:', e); }
      try { roster.afterAction(state, endedBefore, action); } catch (e) { console.error('Leaderboard-Wertung fehlgeschlagen:', e); }
      saveState();
      broadcastState();
      // Show-Regie: nach der Auswahl-Animation automatisch ins gewählte Spiel wechseln
      const sw = home.takePendingSwitch();
      if (sw) setTimeout(() => { if (sw.run(state)) { saveState(); broadcastState(); } }, sw.ms);
      return sendJson(res, 200, { ok: true });
    } catch (e) {
      return sendJson(res, 400, { ok: false, error: String(e) });
    }
  }

  // ---- Shows verwalten (mehrere Shows speichern/laden) ----
  if (req.url === '/api/shows' && req.method === 'GET') {
    if (!isAuthed(req)) return sendJson(res, 401, { ok: false, error: 'Nicht angemeldet' });
    try {
      const files = fs.readdirSync(SHOWS_DIR).filter(f => f.endsWith('.json'));
      const list = files.map(f => {
        try {
          const raw = JSON.parse(fs.readFileSync(path.join(SHOWS_DIR, f), 'utf8'));
          return { id: f.replace(/\.json$/, ''), name: (raw.meta && raw.meta.name) || f, updatedAt: (raw.meta && raw.meta.updatedAt) || 0 };
        } catch (e) { return null; }
      }).filter(Boolean).sort((a, b) => b.updatedAt - a.updatedAt);
      return sendJson(res, 200, { ok: true, shows: list });
    } catch (e) {
      return sendJson(res, 200, { ok: true, shows: [] });
    }
  }

  if (req.url === '/api/shows/save' && req.method === 'POST') {
    try {
      const { name } = await readBody(req);
      if (name) state.meta.name = name;
      state.meta.updatedAt = Date.now();
      const id = slugify(state.meta.name) + '-' + Date.now().toString(36);
      fs.writeFileSync(path.join(SHOWS_DIR, id + '.json'), JSON.stringify(state));
      return sendJson(res, 200, { ok: true, id });
    } catch (e) {
      return sendJson(res, 400, { ok: false, error: String(e) });
    }
  }

  if (req.url === '/api/shows/load' && req.method === 'POST') {
    try {
      const { id } = await readBody(req);
      const file = path.join(SHOWS_DIR, id + '.json');
      const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
      state = deepMergeDefaults(migrateOldState(raw));
      roster.clearActive(); chatquiz.resetGame(); chatspy.resetGame(); // neue/geladene Show = neue Chat-Spiele
      saveState();
      broadcastState();
      return sendJson(res, 200, { ok: true });
    } catch (e) {
      return sendJson(res, 400, { ok: false, error: String(e) });
    }
  }

  if (req.url === '/api/shows/delete' && req.method === 'POST') {
    try {
      const { id } = await readBody(req);
      const file = path.join(SHOWS_DIR, id + '.json');
      if (fs.existsSync(file)) fs.unlinkSync(file);
      return sendJson(res, 200, { ok: true });
    } catch (e) {
      return sendJson(res, 400, { ok: false, error: String(e) });
    }
  }

  if (req.url === '/api/shows/new' && req.method === 'POST') {
    try {
      const { name } = await readBody(req);
      state = defaultState();
      roster.clearActive(); chatquiz.resetGame(); chatspy.resetGame(); // neue/geladene Show = neue Chat-Spiele
      if (name) state.meta.name = name;
      saveState();
      broadcastState();
      return sendJson(res, 200, { ok: true });
    } catch (e) {
      return sendJson(res, 400, { ok: false, error: String(e) });
    }
  }

  serveStatic(req, res);
});

// Twitch-Chat starten (verbindet automatisch, sobald im Admin ein Kanal eingetragen ist)
twitch.init(DATA_DIR, {
  broadcast: broadcastEvent,
  // jede Nachricht: Chatter in der Spieler-Datenbank merken (über die Twitch-ID); gesperrte fallen hier raus
  accept: (msg) => !msg.userId || !roster.touchChatter({ id: msg.userId, login: msg.login, name: msg.name, color: msg.color }).banned
});
// Chat-Quiz hört auf die Chat-Nachrichten (twitch.subscribe) und bucht in die Chat-Liga
chatquiz.init(DATA_DIR, { twitch, roster, getState: () => state, broadcast: broadcastEvent });
chatspy.init(DATA_DIR, { twitch, roster, getState: () => state, broadcast: broadcastEvent });
// Chatter werden gesammelt gespeichert → beim Beenden noch schnell schreiben
['SIGTERM', 'SIGINT'].forEach(sig => process.once(sig, () => { try { roster.flush(); } catch (e) { /* egal */ } process.exit(0); }));

server.listen(PORT, () => {
  console.log('==========================================');
  console.log(' Jackpot (Beat the M) — Gameshow-Plattform läuft!');
  console.log(` Zuschauer:  http://localhost:${PORT}/            (öffentliche Startseite)`);
  console.log(` Regie:      http://localhost:${PORT}/studio`);
  console.log(` Moderator:  http://localhost:${PORT}/moderator.html`);
  console.log(` Overlay:    http://localhost:${PORT}/overlay.html`);
  console.log(` Leaderboard: http://localhost:${PORT}/leaderboard.html`);
  console.log(` Admin:      http://localhost:${PORT}/admin.html  (Tab „💬 Twitch-Chat“)`);
  console.log(` Moderator-Passwort: ${MOD_PASSWORD}`);
  console.log('==========================================');
});
