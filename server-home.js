// Beat the M — Startseite / Spielauswahl (Server-Teil)
// Eigenes Modul, damit server.js nur an 5 Stellen je eine Zeile braucht.
// Bilder liegen als dataURL im State (state.home.tiles[].image), werden aber
// NIE per SSE / GET /api/state verschickt — nur einzeln über /media/home/<id>.

const HOME_TILES = [
  { id: 'quiz',    title: 'Quiz',       subtitle: 'Das Quizbrett',          href: '/moderator.html' },
  { id: 'beichten', title: 'Beichten',  subtitle: 'Karten aufdecken',       href: '/games/beichten/moderator.html' },
  { id: 'spy',     title: 'Spy Master', subtitle: '2 Wahrheiten, 1 Lüge',   href: '/games/seduction/moderator.html' }
];

const MAX_IMAGE_CHARS = 4 * 1024 * 1024; // ~3 MB Bild als dataURL — reicht dicke für 900×1350 JPEG

// ---- Show-Regie (Overlay-Modus „Spielauswahl“) ----
// activeGame === 'lobby' → Overlay zeigt Intro/Spielauswahl. state.lobby = { phase, ts, pick, played }
//   phase: 'intro' (Logo fliegt rein, dann Kacheln) | 'select' (nur Kacheln) | 'picked' (Auswahl-Animation)
// Nach SHOW_PICK wechselt der Server nach PICK_MS automatisch ins gewählte Spiel.
const PICK_MS = 2900;
const GAME_FOR_TILE = { quiz: 'jeopardy', spy: 'spy', beichten: null }; // Beichten hat noch keinen Platz im Haupt-Overlay
let pending = null; // { id, ts } – wartender automatischer Spielwechsel

function defaultLobby() { return { phase: 'select', ts: 0, pick: null, played: [] }; }

function defaultHome() {
  return {
    tiles: HOME_TILES.map(t => ({ id: t.id, title: '', image: '', imageVer: 0, focusY: 50 }))
  };
}

// Nach jedem Laden/Import/Reset aufrufen: ergänzt fehlende Felder, wirft Unbekanntes raus.
function ensureHome(state) {
  const loaded = (state.home && Array.isArray(state.home.tiles)) ? state.home.tiles : [];
  state.home = {
    tiles: HOME_TILES.map(def => {
      const t = loaded.find(x => x && x.id === def.id) || {};
      return {
        id: def.id,
        title: typeof t.title === 'string' ? t.title : '',
        image: typeof t.image === 'string' ? t.image : '',
        imageVer: Number(t.imageVer) || 0,
        focusY: clamp(Number(t.focusY), 0, 100, 50)
      };
    })
  };
  const l = state.lobby || {};
  state.lobby = {
    phase: ['intro', 'select', 'picked'].includes(l.phase) ? l.phase : 'select',
    ts: Number(l.ts) || 0,
    pick: HOME_TILES.some(t => t.id === l.pick) ? l.pick : null,
    played: Array.isArray(l.played) ? l.played.filter(id => HOME_TILES.some(t => t.id === id)) : []
  };
  return state;
}

function clamp(n, min, max, fallback) {
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

// Gibt true zurück, wenn die Action hierher gehört (dann speichern + broadcasten wie üblich).
function applyHomeAction(state, action) {
  const { type, payload = {} } = action || {};
  if (type === 'SHOW_INTRO' || type === 'SHOW_LOBBY' || type === 'SHOW_PICK') {
    ensureHome(state);
    const now = Date.now();
    if (type === 'SHOW_INTRO') {           // Show beginnt: Logo-Intro, „gespielt“-Haken zurücksetzen
      state.lobby = { phase: 'intro', ts: now, pick: null, played: [] };
    } else if (type === 'SHOW_LOBBY') {    // zurück zur Spielauswahl (ohne Intro)
      state.lobby = { ...state.lobby, phase: 'select', ts: now, pick: null };
    } else {                               // Spiel auswählen → Animation → automatischer Wechsel
      if (!HOME_TILES.some(t => t.id === payload.id)) return true;
      const played = state.lobby.played.includes(payload.id) ? state.lobby.played : [...state.lobby.played, payload.id];
      state.lobby = { phase: 'picked', ts: now, pick: payload.id, played };
      pending = GAME_FOR_TILE[payload.id] ? { id: payload.id, ts: now } : null;
    }
    if (type !== 'SHOW_PICK') pending = null;
    state.activeGame = 'lobby';
    return true;
  }
  if (type !== 'HOME_SET_TILE_IMAGE' && type !== 'HOME_SET_TILE') return false;
  ensureHome(state);
  const tile = state.home.tiles.find(t => t.id === payload.id);
  if (!tile) return true;

  if (type === 'HOME_SET_TILE_IMAGE') {
    const img = typeof payload.image === 'string' ? payload.image : '';
    if (img && (!/^data:image\/(png|jpe?g|webp|gif);base64,/i.test(img) || img.length > MAX_IMAGE_CHARS)) return true;
    tile.image = img;                 // '' = Bild entfernen
    tile.imageVer = img ? Date.now() : 0;
    tile.focusY = 50;
  }
  if (type === 'HOME_SET_TILE') {
    if (payload.title !== undefined) tile.title = String(payload.title).slice(0, 40);
    if (payload.focusY !== undefined) tile.focusY = clamp(Number(payload.focusY), 0, 100, tile.focusY);
  }
  return true;
}

// Nach jeder Action aufrufen: gibt { ms, run(state) } zurück, wenn ein automatischer Spielwechsel ansteht.
// run() liefert true, wenn sich der State geändert hat (dann speichern + broadcasten).
function takePendingSwitch() {
  if (!pending) return null;
  const p = pending; pending = null;
  return {
    ms: PICK_MS,
    run(state) {
      const l = state.lobby;
      if (state.activeGame !== 'lobby' || !l || l.phase !== 'picked' || l.pick !== p.id || l.ts !== p.ts) return false; // inzwischen umentschieden
      state.activeGame = GAME_FOR_TILE[p.id];
      return true;
    }
  };
}

// Für GET /api/state und SSE: Bilddaten entfernen (nur imageVer bleibt).
// publicHome() ist für den JSON-Replacer in server.js (key === 'home').
function publicHome(h) {
  if (!h || !Array.isArray(h.tiles)) return h;
  return { tiles: h.tiles.map(t => ({ ...t, image: '', hasImage: !!t.image })) };
}
function stripHomeMedia(publicState) {
  if (publicState && publicState.home && Array.isArray(publicState.home.tiles)) {
    publicState.home = {
      tiles: publicState.home.tiles.map(t => ({ ...t, image: '', hasImage: !!t.image }))
    };
  }
  return publicState;
}

// GET /media/home/<tileId> — gibt true zurück, wenn die Anfrage beantwortet wurde.
function handleHomeMedia(req, res, state) {
  const m = /^\/media\/home\/([a-z0-9_-]+)(?:\?.*)?$/i.exec(req.url || '');
  if (!m || req.method !== 'GET') return false;
  const tile = state.home && state.home.tiles.find(t => t.id === m[1]);
  const parsed = tile && /^data:(image\/[a-z+.-]+);base64,(.*)$/i.exec(tile.image || '');
  if (!parsed) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Kein Bild');
    return true;
  }
  res.writeHead(200, {
    'Content-Type': parsed[1],
    'Cache-Control': 'public, max-age=31536000, immutable' // URL enthält ?v=imageVer
  });
  res.end(Buffer.from(parsed[2], 'base64'));
  return true;
}

module.exports = { HOME_TILES, PICK_MS, defaultHome, defaultLobby, takePendingSwitch, ensureHome, applyHomeAction, publicHome, stripHomeMedia, handleHomeMedia };
