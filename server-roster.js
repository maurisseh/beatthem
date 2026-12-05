// Beat the M — Spieler-Datenbank, Profile, Seasons & Leaderboard (Server-Teil)
//
// Die Datenbank liegt bewusst NICHT im Show-State, sondern in einer eigenen Datei:
//   <DATA_DIR>/roster/roster.json      Spieler, Seasons, Spielergebnisse
//   <DATA_DIR>/roster/avatars/<id>.png Avatare (als Datei, damit roster.json klein bleibt)
// Dadurch wird sie nie von „Neue Show“, „Show laden“ oder einem Backup-Import der Show überschrieben.
// Auf Render: Disk unter /var/data einhängen und DATA_DIR=/var/data setzen – sonst ist sie nach einem Neustart weg.
//
// Automatisches Werten: Ein Spiel gilt als beendet, wenn GAMES[x].ended() von false auf true springt
// (Quiz: Gewinner-Animation startet, Spy Master: Endstand). Dann wird EIN Ergebnis angelegt.
// Solange das Spiel beendet bleibt, werden Korrekturen (z. B. Punkte nachträglich angepasst) in dasselbe
// Ergebnis übernommen. Ein neues Spiel beginnt, sobald GAMES[x].fresh() gilt (Punkte auf 0 / Spy-Reset).
// Neues Spiel anbinden = einen Eintrag in GAMES ergänzen, sonst nichts.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

let DIR = '', FILE = '', AVATAR_DIR = '', persistent = false;
let db = null;

const MAX_AVATAR_CHARS = 3 * 1024 * 1024; // ~2 MB Bild als dataURL
const AVATAR_TYPES = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };
const EXT_MIME = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' };

// ---------- Spiele, die ins Leaderboard zählen ----------
const GAMES = {
  quiz: {
    label: 'Quiz',
    ended: s => !!(s.games && s.games.jeopardy && s.games.jeopardy.winnerShown) && s.players.length > 0,
    fresh: s => !s.players.length || s.players.every(p => !Number(p.score)),
    newGame: a => a.type === 'RESET_BOARD' && !(a.payload && a.payload.boardId), // „Alle Bretter zurücksetzen“
    scores: s => s.players.map(p => ({ showId: p.id, rosterId: p.rosterId || null, name: p.name, points: Number(p.score) || 0 }))
  },
  spy: {
    label: 'Spy Master',
    ended: s => !!(s.games && s.games.seduction && s.games.seduction.phase === 'final'),
    fresh: s => !(s.games && s.games.seduction) || s.games.seduction.phase === 'lobby',
    newGame: a => a.type === 'SPY_RESET',
    scores: s => {
      const g = s.games.seduction;
      return [g.leftId, g.rightId].filter(Boolean).map(id => {
        const p = s.players.find(x => x.id === id);
        return p ? { showId: p.id, rosterId: p.rosterId || null, name: p.name, points: Number(g.scores[id]) || 0 } : null;
      }).filter(Boolean);
    }
  }
};

// ---------- Laden / Speichern ----------
const uid = () => crypto.randomUUID();
const str = (v, max) => String(v == null ? '' : v).trim().slice(0, max);
const isColor = v => /^#[0-9a-f]{6}$/i.test(v || '');

function defaultDb() {
  const now = Date.now();
  return {
    version: 1,
    seasons: [{ id: 's0', name: 'Season 0', startedAt: now, endedAt: 0 }],
    currentSeasonId: 's0',
    players: [],  // { id, name, color, avatarExt, avatarVer, createdAt, archived }
    results: [],  // { id, ts, seasonId, game, label, showName, entries:[{ rosterId, name, points, place }], void }
    active: {}    // gameId -> resultId des laufenden/zuletzt beendeten Spiels (für Korrekturen)
  };
}

function normalize(d) {
  const def = defaultDb();
  d = d && typeof d === 'object' ? d : {};
  const out = {
    version: 1,
    seasons: Array.isArray(d.seasons) && d.seasons.length ? d.seasons : def.seasons,
    currentSeasonId: d.currentSeasonId,
    players: Array.isArray(d.players) ? d.players : [],
    results: Array.isArray(d.results) ? d.results : [],
    active: d.active && typeof d.active === 'object' ? d.active : {}
  };
  out.seasons = out.seasons.filter(x => x && x.id).map(x => ({ id: String(x.id), name: str(x.name, 40) || 'Season', startedAt: Number(x.startedAt) || 0, endedAt: Number(x.endedAt) || 0 }));
  if (!out.seasons.some(x => x.id === out.currentSeasonId)) out.currentSeasonId = out.seasons[out.seasons.length - 1].id;
  out.players = out.players.filter(p => p && p.id).map(p => ({
    id: String(p.id), name: str(p.name, 40) || 'Spieler', color: isColor(p.color) ? p.color : '#95a5a6',
    avatarExt: EXT_MIME[p.avatarExt] ? p.avatarExt : '', avatarVer: Number(p.avatarVer) || 0,
    createdAt: Number(p.createdAt) || Date.now(), archived: !!p.archived
  }));
  out.results = out.results.filter(r => r && r.id && Array.isArray(r.entries));
  return out;
}

function init(dataDir) {
  DIR = path.join(dataDir, 'roster');
  FILE = path.join(DIR, 'roster.json');
  AVATAR_DIR = path.join(DIR, 'avatars');
  persistent = !!process.env.DATA_DIR;
  fs.mkdirSync(AVATAR_DIR, { recursive: true });
  try { db = normalize(JSON.parse(fs.readFileSync(FILE, 'utf8'))); }
  catch (e) { db = defaultDb(); }
  if (!persistent) console.log('⚠️  Spieler-Datenbank ohne DATA_DIR: liegt in ' + DIR + ' (auf Render ohne Disk nach Neustart weg).');
}

function save() {
  const tmp = FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db));
  fs.renameSync(tmp, FILE); // atomar: nie eine halb geschriebene Datei
}

// ---------- Hilfen ----------
const playerById = id => db.players.find(p => p.id === id) || null;
const seasonById = id => db.seasons.find(x => x.id === id) || null;
const avatarUrl = p => (p && p.avatarExt && p.avatarVer ? `/media/roster/${p.id}?v=${p.avatarVer}` : '');

function writeAvatar(p, dataUrl) {
  const old = p.avatarExt ? path.join(AVATAR_DIR, p.id + '.' + p.avatarExt) : '';
  if (!dataUrl) {
    if (old) { try { fs.unlinkSync(old); } catch (e) { /* schon weg */ } }
    p.avatarExt = ''; p.avatarVer = 0;
    return true;
  }
  if (typeof dataUrl !== 'string' || dataUrl.length > MAX_AVATAR_CHARS) return false;
  const m = /^data:([^;,]+);base64,([\s\S]+)$/.exec(dataUrl);
  const ext = m && AVATAR_TYPES[m[1].toLowerCase()];
  if (!ext) return false;
  if (old) { try { fs.unlinkSync(old); } catch (e) { /* egal */ } }
  fs.writeFileSync(path.join(AVATAR_DIR, p.id + '.' + ext), Buffer.from(m[2], 'base64'));
  p.avatarExt = ext; p.avatarVer = Date.now();
  return true;
}

function readAvatarDataUrl(p) {
  if (!p.avatarExt) return '';
  try { return `data:${EXT_MIME[p.avatarExt]};base64,` + fs.readFileSync(path.join(AVATAR_DIR, p.id + '.' + p.avatarExt)).toString('base64'); }
  catch (e) { return ''; }
}

// Profil -> verknüpfte Show-Spieler angleichen (Name, Farbe, Avatar)
function syncShowPlayers(state, p) {
  let changed = false;
  state.players.forEach(sp => {
    if (sp.rosterId !== p.id) return;
    sp.name = p.name; sp.color = p.color; sp.avatar = avatarUrl(p);
    changed = true;
  });
  return changed;
}

// Plätze vergeben (Gleichstand = gleicher Platz)
function withPlaces(entries) {
  const sorted = entries.slice().sort((a, b) => b.points - a.points);
  return entries.map(e => ({ ...e, place: 1 + sorted.filter(x => x.points > e.points).length }));
}

function sameEntries(a, b) {
  return JSON.stringify(a.map(e => [e.rosterId, e.name, e.points])) === JSON.stringify(b.map(e => [e.rosterId, e.name, e.points]));
}

// ---------- Automatisches Werten nach jeder Show-Action ----------
function snapshot(state) {
  const s = {};
  Object.keys(GAMES).forEach(k => { try { s[k] = GAMES[k].ended(state); } catch (e) { s[k] = false; } });
  return s;
}

// Rückgabe: true, wenn ein Ergebnis angelegt/geändert wurde
function afterAction(state, before, action) {
  let dirty = false;
  const type = action && action.type;
  if (type === 'IMPORT_STATE' || type === 'FULL_RESET') { // Show ersetzt -> nie aus einem Backup heraus doppelt werten
    if (Object.keys(db.active).length) { db.active = {}; save(); }
    return false;
  }
  Object.keys(GAMES).forEach(k => {
    const G = GAMES[k];
    let ended = false, fresh = false;
    try { ended = G.ended(state); fresh = G.fresh(state); } catch (e) { return; }
    const act = db.active[k] ? db.results.find(r => r.id === db.active[k]) : null;
    if (G.newGame && G.newGame(action) && db.active[k]) { delete db.active[k]; dirty = true; return; }
    // Neues Spiel (Punkte wieder bei 0 / Spy zurück in der Lobby): altes Ergebnis bleibt, wie es ist
    if (fresh) { if (db.active[k]) { delete db.active[k]; dirty = true; } return; }
    if (!ended) return;
    const entries = withPlaces(G.scores(state).map(e => ({ rosterId: e.rosterId && playerById(e.rosterId) ? e.rosterId : null, name: str(e.name, 40), points: e.points })));
    if (act) { // gleiches Spiel: Korrekturen übernehmen
      if (!act.void && !sameEntries(act.entries, entries)) { act.entries = entries; act.ts = Date.now(); dirty = true; }
      return;
    }
    if (before[k]) return; // nur beim Übergang „läuft“ → „beendet“ neu anlegen
    if (!entries.some(e => e.rosterId)) return; // niemand aus der Datenbank dabei -> nichts zu werten
    const r = { id: uid(), ts: Date.now(), seasonId: db.currentSeasonId, game: k, label: G.label, showName: str(state.meta && state.meta.name, 60), entries, void: false };
    db.results.push(r);
    db.active[k] = r.id;
    dirty = true;
    console.log(`🏆 ${G.label} gewertet (${db.currentSeasonId}): ` + entries.map(e => `${e.name} ${e.points}`).join(', '));
  });
  if (dirty) save();
  return dirty;
}

function clearActive() { if (Object.keys(db.active).length) { db.active = {}; save(); } }

// ---------- Leaderboard ----------
function stats(seasonId) {
  const map = new Map();
  const row = id => {
    if (!map.has(id)) map.set(id, { points: 0, games: 0, wins: 0, best: null, lastTs: 0 });
    return map.get(id);
  };
  db.results.forEach(r => {
    if (r.void || (seasonId && r.seasonId !== seasonId)) return;
    const competitive = r.game !== 'manual' && r.entries.length > 1;
    r.entries.forEach(e => {
      if (!e.rosterId || !playerById(e.rosterId)) return;
      const x = row(e.rosterId);
      x.points += e.points;
      if (r.game !== 'manual') {
        x.games += 1;
        if (competitive && e.place === 1) x.wins += 1;
        if (x.best === null || e.points > x.best) x.best = e.points;
      }
      x.lastTs = Math.max(x.lastTs, r.ts);
    });
  });
  return map;
}

function rankRows(seasonId) {
  const st = stats(seasonId);
  const rows = db.players
    .filter(p => !p.archived || st.has(p.id))
    .map(p => ({ id: p.id, name: p.name, color: p.color, avatar: avatarUrl(p), ...(st.get(p.id) || { points: 0, games: 0, wins: 0, best: null, lastTs: 0 }) }))
    .sort((a, b) => b.points - a.points || b.wins - a.wins || b.games - a.games || a.name.localeCompare(b.name, 'de'));
  rows.forEach(r => { r.rank = 1 + rows.filter(x => x.points > r.points).length; });
  return rows;
}

function publicResult(r) {
  return {
    id: r.id, ts: r.ts, seasonId: r.seasonId, game: r.game, label: r.label, showName: r.showName,
    entries: r.entries.map(e => ({ rosterId: e.rosterId && playerById(e.rosterId) ? e.rosterId : null, name: e.name, points: e.points, place: e.place }))
  };
}

function publicSeasons() {
  return db.seasons.map(x => ({ id: x.id, name: x.name, startedAt: x.startedAt, endedAt: x.endedAt, current: x.id === db.currentSeasonId }));
}

function leaderboard(seasonId) {
  const season = seasonById(seasonId) || seasonById(db.currentSeasonId);
  const recent = db.results.filter(r => !r.void && r.seasonId === season.id).sort((a, b) => b.ts - a.ts).slice(0, 12).map(publicResult);
  const total = db.results.filter(r => !r.void && r.seasonId === season.id && r.game !== 'manual').length;
  return { ok: true, seasons: publicSeasons(), season: { id: season.id, name: season.name, current: season.id === db.currentSeasonId }, games: total, rows: rankRows(season.id), recent };
}

function profile(id) {
  const p = playerById(id);
  if (!p) return null;
  const seasons = db.seasons.map(x => {
    const r = rankRows(x.id).find(row => row.id === id);
    return { id: x.id, name: x.name, current: x.id === db.currentSeasonId, points: r ? r.points : 0, games: r ? r.games : 0, wins: r ? r.wins : 0, rank: r && (r.games || r.points) ? r.rank : null };
  });
  const all = stats(null).get(id) || { points: 0, games: 0, wins: 0, best: null };
  const history = db.results.filter(r => !r.void && r.entries.some(e => e.rosterId === id)).sort((a, b) => b.ts - a.ts).slice(0, 60).map(r => {
    const e = r.entries.find(x => x.rosterId === id);
    return { id: r.id, ts: r.ts, seasonId: r.seasonId, game: r.game, label: r.label, note: r.note || '', points: e.points, place: e.place, of: r.entries.length };
  });
  return { ok: true, player: { id: p.id, name: p.name, color: p.color, avatar: avatarUrl(p), createdAt: p.createdAt }, total: all, seasons, history };
}

// Vollansicht für den Admin
function adminView(state) {
  return {
    ok: true, persistent,
    seasons: publicSeasons(), currentSeasonId: db.currentSeasonId,
    players: db.players.map(p => ({ ...p, avatar: avatarUrl(p), inShow: state.players.some(sp => sp.rosterId === p.id) })),
    showPlayers: state.players.map(sp => ({ id: sp.id, name: sp.name, color: sp.color, rosterId: sp.rosterId && playerById(sp.rosterId) ? sp.rosterId : null, hasDataAvatar: /^data:image\//.test(sp.avatar || '') })),
    results: db.results.slice().sort((a, b) => b.ts - a.ts).slice(0, 200).map(r => ({ ...publicResult(r), void: !!r.void, note: r.note || '', active: Object.values(db.active).includes(r.id) })),
    rows: rankRows(db.currentSeasonId)
  };
}

// ---------- Admin-Aktionen ----------
// Rückgabe: { ok, error?, stateChanged?, id? }
function apply(state, type, p) {
  p = p || {};
  switch (type) {
    case 'PLAYER_ADD': {
      const pl = { id: uid(), name: str(p.name, 40) || 'Neuer Spieler', color: isColor(p.color) ? p.color : '#95a5a6', avatarExt: '', avatarVer: 0, createdAt: Date.now(), archived: false };
      if (p.avatar && !writeAvatar(pl, p.avatar)) return { ok: false, error: 'Bild ungültig oder zu groß (max. 2 MB, PNG/JPG/WebP).' };
      db.players.push(pl);
      save();
      return { ok: true, id: pl.id };
    }
    case 'PLAYER_UPDATE': {
      const pl = playerById(p.id);
      if (!pl) return { ok: false, error: 'Spieler nicht gefunden' };
      if (p.name !== undefined) pl.name = str(p.name, 40) || pl.name;
      if (p.color !== undefined && isColor(p.color)) pl.color = p.color;
      if (p.avatar !== undefined && !writeAvatar(pl, p.avatar)) return { ok: false, error: 'Bild ungültig oder zu groß (max. 2 MB, PNG/JPG/WebP).' };
      save();
      return { ok: true, stateChanged: syncShowPlayers(state, pl) };
    }
    case 'PLAYER_ARCHIVE': {
      const pl = playerById(p.id);
      if (!pl) return { ok: false, error: 'Spieler nicht gefunden' };
      pl.archived = !!p.archived; save();
      return { ok: true };
    }
    case 'PLAYER_DELETE': { // Ergebnisse bleiben (mit Namen), zählen aber für niemanden mehr
      const pl = playerById(p.id);
      if (!pl) return { ok: false, error: 'Spieler nicht gefunden' };
      writeAvatar(pl, '');
      db.players = db.players.filter(x => x.id !== pl.id);
      let changed = false;
      state.players.forEach(sp => { if (sp.rosterId === pl.id) { delete sp.rosterId; changed = true; } });
      save();
      return { ok: true, stateChanged: changed };
    }
    case 'ADD_TO_SHOW': { // Profil als Spieler in die aktuelle Show holen
      const pl = playerById(p.id);
      if (!pl) return { ok: false, error: 'Spieler nicht gefunden' };
      if (state.players.some(sp => sp.rosterId === pl.id)) return { ok: true };
      state.players.push({ id: uid(), name: pl.name, score: 0, color: pl.color, side: state.players.length % 2 === 0 ? 'left' : 'right', avatar: avatarUrl(pl), rosterId: pl.id });
      return { ok: true, stateChanged: true };
    }
    case 'REMOVE_FROM_SHOW': {
      const before = state.players.length;
      const ids = state.players.filter(sp => sp.rosterId === p.id).map(sp => sp.id);
      state.players = state.players.filter(sp => sp.rosterId !== p.id);
      if (ids.includes(state.activePlayerId)) state.activePlayerId = null;
      const sd = state.games && state.games.seduction;
      if (sd) { if (ids.includes(sd.leftId)) sd.leftId = null; if (ids.includes(sd.rightId)) sd.rightId = null; }
      return { ok: true, stateChanged: state.players.length !== before };
    }
    case 'LINK_SHOW_PLAYER': { // vorhandenen Show-Spieler mit einem Profil verknüpfen ({ rosterId: null } = lösen)
      const sp = state.players.find(x => x.id === p.showId);
      if (!sp) return { ok: false, error: 'Show-Spieler nicht gefunden' };
      if (!p.rosterId) { delete sp.rosterId; return { ok: true, stateChanged: true }; }
      const pl = playerById(p.rosterId);
      if (!pl) return { ok: false, error: 'Profil nicht gefunden' };
      state.players.forEach(x => { if (x.rosterId === pl.id && x.id !== sp.id) delete x.rosterId; }); // ein Profil = ein Show-Platz
      sp.rosterId = pl.id;
      if (!pl.avatarExt && /^data:image\//.test(sp.avatar || '')) { writeAvatar(pl, sp.avatar); save(); } // Avatar aus der Show übernehmen
      syncShowPlayers(state, pl);
      return { ok: true, stateChanged: true };
    }
    case 'CREATE_FROM_SHOW': { // Show-Spieler ohne Profil -> neues Profil anlegen + verknüpfen
      const list = p.showId ? state.players.filter(x => x.id === p.showId) : state.players.filter(x => !x.rosterId || !playerById(x.rosterId));
      let n = 0;
      list.forEach(sp => {
        if (sp.rosterId && playerById(sp.rosterId)) return;
        const pl = { id: uid(), name: str(sp.name, 40) || 'Spieler', color: isColor(sp.color) ? sp.color : '#95a5a6', avatarExt: '', avatarVer: 0, createdAt: Date.now(), archived: false };
        if (/^data:image\//.test(sp.avatar || '')) writeAvatar(pl, sp.avatar);
        db.players.push(pl);
        sp.rosterId = pl.id; sp.avatar = avatarUrl(pl) || sp.avatar;
        n++;
      });
      if (n) save();
      return { ok: true, stateChanged: n > 0, count: n };
    }
    case 'RESULT_VOID': { // Ergebnis zurücknehmen / wieder zählen lassen
      const r = db.results.find(x => x.id === p.id);
      if (!r) return { ok: false, error: 'Ergebnis nicht gefunden' };
      r.void = !!p.void; save();
      return { ok: true };
    }
    case 'RESULT_DELETE': {
      db.results = db.results.filter(x => x.id !== p.id);
      Object.keys(db.active).forEach(k => { if (db.active[k] === p.id) delete db.active[k]; });
      save();
      return { ok: true };
    }
    case 'MANUAL_POINTS': { // Bonus/Abzug außerhalb eines Spiels
      const pl = playerById(p.rosterId);
      const pts = Math.round(Number(p.points));
      if (!pl || !Number.isFinite(pts) || !pts) return { ok: false, error: 'Spieler und Punkte (≠ 0) angeben' };
      db.results.push({ id: uid(), ts: Date.now(), seasonId: db.currentSeasonId, game: 'manual', label: 'Bonus/Korrektur', note: str(p.note, 80), showName: '', entries: [{ rosterId: pl.id, name: pl.name, points: pts, place: 1 }], void: false });
      save();
      return { ok: true };
    }
    case 'SEASON_NEW': {
      const now = Date.now();
      const cur = seasonById(db.currentSeasonId);
      if (cur) cur.endedAt = now;
      const nums = db.seasons.map(x => Number((/^s(\d+)$/.exec(x.id) || [])[1])).filter(Number.isFinite);
      const next = nums.length ? Math.max(...nums) + 1 : db.seasons.length;
      const s = { id: 's' + next, name: str(p.name, 40) || 'Season ' + next, startedAt: now, endedAt: 0 };
      db.seasons.push(s);
      db.currentSeasonId = s.id;
      db.active = {}; // laufende Spiele nicht in die neue Season ziehen
      save();
      return { ok: true, id: s.id };
    }
    case 'SEASON_RENAME': {
      const s = seasonById(p.id);
      if (!s || !str(p.name, 40)) return { ok: false, error: 'Name fehlt' };
      s.name = str(p.name, 40); save();
      return { ok: true };
    }
    case 'IMPORT': { // komplette Datenbank aus einer Export-Datei (ersetzt alles)
      const d = p.data;
      if (!d || !Array.isArray(d.players) || !Array.isArray(d.seasons)) return { ok: false, error: 'Keine gültige Spieler-Datenbank-Datei' };
      db.players.forEach(pl => writeAvatar(pl, ''));
      const next = normalize(d);
      next.active = {};
      next.players.forEach(pl => {
        const src = d.players.find(x => x && x.id === pl.id);
        pl.avatarExt = ''; pl.avatarVer = 0;
        if (src && src.avatarData) writeAvatar(pl, src.avatarData);
      });
      db = next; save();
      let changed = false;
      db.players.forEach(pl => { if (syncShowPlayers(state, pl)) changed = true; });
      return { ok: true, stateChanged: changed };
    }
    default:
      return { ok: false, error: 'Unbekannte Aktion: ' + type };
  }
}

function exportData() {
  return { ...db, active: {}, exportedAt: Date.now(), kind: 'jackpot-roster', players: db.players.map(p => ({ ...p, avatarData: readAvatarDataUrl(p) })) };
}

// ---------- HTTP ----------
// ctx = { getState, isAuthed, readBody, sendJson, onStateChange }
function handleRequest(req, res, ctx) {
  const [pathname, qs = ''] = req.url.split('?');
  const q = new URLSearchParams(qs);

  if (req.method === 'GET' && pathname === '/api/leaderboard') {
    ctx.sendJson(res, 200, leaderboard(q.get('season')));
    return true;
  }
  const pm = pathname.match(/^\/api\/leaderboard\/player\/([A-Za-z0-9-]+)$/);
  if (req.method === 'GET' && pm) {
    const out = profile(pm[1]);
    ctx.sendJson(res, out ? 200 : 404, out || { ok: false, error: 'Spieler nicht gefunden' });
    return true;
  }
  const am = pathname.match(/^\/media\/roster\/([A-Za-z0-9-]+)$/);
  if (req.method === 'GET' && am) {
    const p = playerById(am[1]);
    const file = p && p.avatarExt ? path.join(AVATAR_DIR, p.id + '.' + p.avatarExt) : '';
    fs.readFile(file || '/nonexistent', (err, buf) => {
      if (err) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Kein Avatar'); }
      res.writeHead(200, { 'Content-Type': EXT_MIME[p.avatarExt], 'Content-Length': buf.length, 'Cache-Control': 'public, max-age=31536000, immutable' });
      res.end(buf);
    });
    return true;
  }

  if (!pathname.startsWith('/api/roster')) return false;
  if (!ctx.isAuthed(req)) { ctx.sendJson(res, 401, { ok: false, error: 'Nicht angemeldet' }); return true; }

  if (req.method === 'GET' && pathname === '/api/roster') { ctx.sendJson(res, 200, adminView(ctx.getState())); return true; }
  if (req.method === 'GET' && pathname === '/api/roster/export') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Disposition': 'attachment; filename="jackpot-spieler-datenbank.json"' });
    res.end(JSON.stringify(exportData()));
    return true;
  }
  if (req.method === 'POST' && pathname === '/api/roster') {
    ctx.readBody(req).then(body => {
      let out;
      try { out = apply(ctx.getState(), body.type, body.payload); }
      catch (e) { out = { ok: false, error: String(e && e.message || e) }; }
      if (out.stateChanged) ctx.onStateChange();
      ctx.sendJson(res, out.ok ? 200 : 400, out);
    }).catch(e => ctx.sendJson(res, 400, { ok: false, error: String(e) }));
    return true;
  }
  ctx.sendJson(res, 404, { ok: false, error: 'Unbekannt' });
  return true;
}

module.exports = { init, snapshot, afterAction, clearActive, handleRequest, GAMES };
