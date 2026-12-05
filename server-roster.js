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
//
// Chat-Liga (Twitch-Zuschauer): eigene Wertung NEBEN den Kandidaten, gleiche Seasons.
//   chatters[{ id:<Twitch-User-ID>, login, name, color, firstSeen, lastSeen, msgs, banned, bot }]
//   players[].twitchId / twitchLogin  → ein Mensch = eine Twitch-ID (Kandidaten-Profil + Chat-Punkte gehören zusammen)
//   results[] mit league:'chat' und entries[{ twitchId, name, points, place }]  (Kandidaten-Ergebnisse: league fehlt / 'show')
// Chat-Punkte werden von den Spielen über addChatResult() gebucht (Quiz/Spy ab Chat 2/3), Bonus über CHAT_POINTS.

const fs = require('fs');
const CATALOG = require('./public/creator/catalog.js'); // Charakter-Baukasten: Items/Formen (gleiche Datei wie im Browser)
const path = require('path');
const crypto = require('crypto');

let DIR = '', FILE = '', AVATAR_DIR = '', APP_DIR = '', persistent = false;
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
const cleanInventory = v => (Array.isArray(v) ? [...new Set(v.filter(id => CATALOG.ITEM[id] && CATALOG.ITEM[id].source !== 'start'))] : []);
const isTwitchId = v => /^\d{1,20}$/.test(String(v == null ? '' : v));
// „@Name“, „twitch.tv/name“ oder „Name“ → „name“ (Twitch-Logins: a–z, 0–9, _)
function cleanLogin(v) {
  let s = String(v == null ? '' : v).trim().toLowerCase();
  s = s.replace(/^https?:\/\//, '').replace(/^(www\.|m\.)?twitch\.tv\//, '').replace(/^[@#]/, '').split(/[/?#\s]/)[0];
  return /^[a-z0-9_]{2,25}$/.test(s) ? s : '';
}
// Bekannte Chat-Bots: werden beim ersten Auftauchen automatisch gesperrt (im Admin wieder freigebbar)
const KNOWN_BOTS = new Set(['nightbot', 'streamelements', 'streamlabs', 'moobot', 'fossabot', 'wizebot', 'soundalerts', 'sery_bot',
  'kofistreambot', 'botrixoficial', 'commanderroot', 'pokemoncommunitygame', 'streamstickers', 'blerp', 'own3d', 'lumiastream', 'tangiabot']);

function defaultDb() {
  const now = Date.now();
  return {
    version: 1,
    seasons: [{ id: 's0', name: 'Season 0', startedAt: now, endedAt: 0 }],
    currentSeasonId: 's0',
    players: [],  // { id, name, color, avatarExt, avatarVer, createdAt, archived, twitchId, twitchLogin }
    chatters: [], // { id (Twitch-User-ID), login, name, color, firstSeen, lastSeen, msgs, banned, bot }
    applications: [], // Bewerbungen von /mitmachen: { id, ts, twitch, twitchLogin, discord, text, character, status:'new'|'accepted'|'rejected', playerId? }
    creator: { unlockAll: false }, // Testmodus: alle Items im Baukasten frei
    results: [],  // { id, ts, seasonId, game, label, showName, league?, entries:[{ rosterId | twitchId, name, points, place }], void }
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
    chatters: Array.isArray(d.chatters) ? d.chatters : [],
    applications: Array.isArray(d.applications) ? d.applications : [],
    creator: { unlockAll: !!(d.creator && d.creator.unlockAll) },
    results: Array.isArray(d.results) ? d.results : [],
    active: d.active && typeof d.active === 'object' ? d.active : {}
  };
  out.seasons = out.seasons.filter(x => x && x.id).map(x => ({ id: String(x.id), name: str(x.name, 40) || 'Season', startedAt: Number(x.startedAt) || 0, endedAt: Number(x.endedAt) || 0 }));
  if (!out.seasons.some(x => x.id === out.currentSeasonId)) out.currentSeasonId = out.seasons[out.seasons.length - 1].id;
  out.players = out.players.filter(p => p && p.id).map(p => ({
    id: String(p.id), name: str(p.name, 40) || 'Spieler', color: isColor(p.color) ? p.color : '#95a5a6',
    avatarExt: EXT_MIME[p.avatarExt] ? p.avatarExt : '', avatarVer: Number(p.avatarVer) || 0,
    createdAt: Number(p.createdAt) || Date.now(), archived: !!p.archived,
    twitchId: isTwitchId(p.twitchId) ? String(p.twitchId) : '', twitchLogin: cleanLogin(p.twitchLogin),
    inventory: cleanInventory(p.inventory),
    character: p.character && typeof p.character === 'object' ? CATALOG.sanitize(p.character, cleanInventory(p.inventory), !!(d.creator && d.creator.unlockAll)) : null
  }));
  out.applications = out.applications.filter(a => a && a.id).map(a => ({
    id: String(a.id), ts: Number(a.ts) || Date.now(), twitch: str(a.twitch, 25), twitchLogin: cleanLogin(a.twitchLogin || a.twitch), discord: str(a.discord, 40),
    text: str(a.text, 600), character: CATALOG.sanitize(a.character, [], true), status: ['new', 'accepted', 'rejected'].includes(a.status) ? a.status : 'new',
    playerId: a.playerId ? String(a.playerId) : '', hasPng: !!a.hasPng
  }));
  const seenTw = new Set(); // eine Twitch-ID gehört höchstens zu einem Profil
  out.players.forEach(p => { if (p.twitchId) { if (seenTw.has(p.twitchId)) { p.twitchId = ''; p.twitchLogin = ''; } else seenTw.add(p.twitchId); } });
  const seenCh = new Set();
  out.chatters = out.chatters.filter(c => c && isTwitchId(c.id) && !seenCh.has(String(c.id)) && seenCh.add(String(c.id))).map(c => ({
    id: String(c.id), login: cleanLogin(c.login), name: str(c.name, 40) || cleanLogin(c.login) || 'chatter',
    color: isColor(c.color) ? c.color : '', firstSeen: Number(c.firstSeen) || Date.now(), lastSeen: Number(c.lastSeen) || Date.now(),
    msgs: Number(c.msgs) || 0, banned: !!c.banned, bot: !!c.bot
  }));
  out.results = out.results.filter(r => r && r.id && Array.isArray(r.entries));
  return out;
}

function init(dataDir) {
  DIR = path.join(dataDir, 'roster');
  FILE = path.join(DIR, 'roster.json');
  AVATAR_DIR = path.join(DIR, 'avatars');
  APP_DIR = path.join(DIR, 'applications');
  persistent = !!process.env.DATA_DIR;
  fs.mkdirSync(AVATAR_DIR, { recursive: true });
  fs.mkdirSync(APP_DIR, { recursive: true });
  try { db = normalize(JSON.parse(fs.readFileSync(FILE, 'utf8'))); }
  catch (e) { db = defaultDb(); }
  if (!persistent) console.log('⚠️  Spieler-Datenbank ohne DATA_DIR: liegt in ' + DIR + ' (auf Render ohne Disk nach Neustart weg).');
}

let saveTimer = 0;
function save() {
  clearTimeout(saveTimer); saveTimer = 0;
  const tmp = FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db));
  fs.renameSync(tmp, FILE); // atomar: nie eine halb geschriebene Datei
}
// Chat-Nachrichten kommen sehr oft → gesammelt speichern (max. alle 5 s)
function saveSoon() { if (!saveTimer) saveTimer = setTimeout(save, 5000); }
function flush() { if (saveTimer) save(); }

// ---------- Hilfen ----------
const playerById = id => db.players.find(p => p.id === id) || null;
const chatterById = id => db.chatters.find(c => c.id === String(id)) || null;
const playerByTwitch = tid => (tid ? db.players.find(p => p.twitchId === String(tid)) || null : null);
const isChat = r => r.league === 'chat';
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
    if (r.void || isChat(r) || (seasonId && r.seasonId !== seasonId)) return;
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
  if (isChat(r)) {
    return {
      id: r.id, ts: r.ts, seasonId: r.seasonId, game: r.game, label: r.label, showName: r.showName, league: 'chat',
      entries: r.entries.filter(e => !isBannedId(e.twitchId)).map(e => {
        const p = playerByTwitch(e.twitchId);
        return { twitchId: e.twitchId, rosterId: p ? p.id : null, name: p ? p.name : e.name, points: e.points, place: e.place };
      })
    };
  }
  return {
    id: r.id, ts: r.ts, seasonId: r.seasonId, game: r.game, label: r.label, showName: r.showName,
    entries: r.entries.map(e => ({ rosterId: e.rosterId && playerById(e.rosterId) ? e.rosterId : null, name: e.name, points: e.points, place: e.place }))
  };
}

function publicSeasons() {
  return db.seasons.map(x => ({ id: x.id, name: x.name, startedAt: x.startedAt, endedAt: x.endedAt, current: x.id === db.currentSeasonId }));
}

function leaderboard(seasonId, league) {
  const season = seasonById(seasonId) || seasonById(db.currentSeasonId);
  const chat = league === 'chat';
  const mine = r => !r.void && r.seasonId === season.id && isChat(r) === chat;
  const recent = db.results.filter(mine).sort((a, b) => b.ts - a.ts).map(publicResult).filter(r => r.entries.length).slice(0, 12);
  const total = db.results.filter(r => mine(r) && r.game !== 'manual').length;
  return { ok: true, league: chat ? 'chat' : 'show', seasons: publicSeasons(), season: { id: season.id, name: season.name, current: season.id === db.currentSeasonId }, games: total, rows: chat ? chatRows(season.id) : rankRows(season.id), recent };
}

// ---------- Chat-Liga ----------
const isBannedId = tid => { const c = chatterById(tid); return !!(c && c.banned); };

function chatStats(seasonId) {
  const map = new Map();
  db.results.forEach(r => {
    if (r.void || !isChat(r) || (seasonId && r.seasonId !== seasonId)) return;
    r.entries.forEach(e => {
      if (!e.twitchId || isBannedId(e.twitchId)) return;
      if (!map.has(e.twitchId)) map.set(e.twitchId, { points: 0, games: 0, wins: 0, best: null, lastTs: 0, name: e.name });
      const x = map.get(e.twitchId);
      x.points += e.points;
      if (r.game !== 'manual') {
        x.games += 1;
        if (e.place === 1 && e.points > 0) x.wins += 1;
        if (x.best === null || e.points > x.best) x.best = e.points;
      }
      if (r.ts >= x.lastTs) { x.lastTs = r.ts; x.name = e.name || x.name; }
    });
  });
  return map;
}

// Anzeige-Daten eines Chatters: hat er ein Kandidaten-Profil, gewinnt das Profil (Name, Farbe, Avatar)
function chatIdentity(tid, fallbackName) {
  const p = playerByTwitch(tid), c = chatterById(tid);
  return {
    twitchId: String(tid), rosterId: p ? p.id : null,
    name: p ? p.name : (c ? c.name : fallbackName || 'Zuschauer'),
    login: c ? c.login : (p ? p.twitchLogin : ''),
    color: p ? p.color : (c && c.color) || colorFor(tid),
    avatar: p ? avatarUrl(p) : ''
  };
}
const CHAT_COLORS = ['#ff4d8d', '#6d5bff', '#19d3c5', '#ffb020', '#3aa0ff', '#2ecc71', '#e67e22', '#c86bff', '#ff6b6b'];
function colorFor(tid) { let h = 0; String(tid).split('').forEach(ch => { h = (h * 31 + ch.charCodeAt(0)) >>> 0; }); return CHAT_COLORS[h % CHAT_COLORS.length]; }

function chatRows(seasonId) {
  const st = chatStats(seasonId);
  const rows = [...st.entries()].map(([tid, x]) => ({ id: tid, ...chatIdentity(tid, x.name), points: x.points, games: x.games, wins: x.wins, best: x.best, lastTs: x.lastTs }))
    .filter(r => r.points || r.games)
    .sort((a, b) => b.points - a.points || b.wins - a.wins || b.games - a.games || a.name.localeCompare(b.name, 'de'));
  rows.forEach(r => { r.rank = 1 + rows.filter(x => x.points > r.points).length; });
  return rows;
}

// Chat-Teil eines Profils (für Kandidaten-Profil mit Twitch-ID und für reine Chatter)
function chatProfile(tid) {
  if (!tid) return null;
  const all = chatStats(null).get(String(tid)) || { points: 0, games: 0, wins: 0, best: null };
  const seasons = db.seasons.map(x => {
    const r = chatRows(x.id).find(row => row.twitchId === String(tid));
    return { id: x.id, name: x.name, current: x.id === db.currentSeasonId, points: r ? r.points : 0, games: r ? r.games : 0, wins: r ? r.wins : 0, rank: r ? r.rank : null };
  });
  const history = db.results.filter(r => !r.void && isChat(r) && r.entries.some(e => e.twitchId === String(tid))).sort((a, b) => b.ts - a.ts).slice(0, 60).map(r => {
    const e = r.entries.find(x => x.twitchId === String(tid));
    return { id: r.id, ts: r.ts, seasonId: r.seasonId, game: r.game, label: r.label, note: r.note || '', points: e.points, place: e.place, of: r.entries.length };
  });
  return { total: { points: all.points, games: all.games, wins: all.wins, best: all.best }, seasons, history };
}

function chatterProfile(tid) {
  const p = playerByTwitch(tid);
  if (p) return profile(p.id); // ein Mensch = ein Profil
  const c = chatterById(tid);
  if (!c || c.banned) return null;
  const chat = chatProfile(tid);
  return { ok: true, kind: 'chatter', player: { id: c.id, name: c.name, login: c.login, color: c.color || colorFor(c.id), avatar: '', createdAt: c.firstSeen }, total: null, seasons: [], history: [], chat };
}

function profile(id) {
  const p = playerById(id);
  if (!p) return null;
  const seasons = db.seasons.map(x => {
    const r = rankRows(x.id).find(row => row.id === id);
    return { id: x.id, name: x.name, current: x.id === db.currentSeasonId, points: r ? r.points : 0, games: r ? r.games : 0, wins: r ? r.wins : 0, rank: r && (r.games || r.points) ? r.rank : null };
  });
  const all = stats(null).get(id) || { points: 0, games: 0, wins: 0, best: null };
  const history = db.results.filter(r => !r.void && !isChat(r) && r.entries.some(e => e.rosterId === id)).sort((a, b) => b.ts - a.ts).slice(0, 60).map(r => {
    const e = r.entries.find(x => x.rosterId === id);
    return { id: r.id, ts: r.ts, seasonId: r.seasonId, game: r.game, label: r.label, note: r.note || '', points: e.points, place: e.place, of: r.entries.length };
  });
  const chat = p.twitchId && !isBannedId(p.twitchId) ? chatProfile(p.twitchId) : null;
  return { ok: true, kind: 'player', player: { id: p.id, name: p.name, color: p.color, avatar: avatarUrl(p), createdAt: p.createdAt, login: p.twitchId ? p.twitchLogin : '' }, total: all, seasons, history, chat: chat && (chat.total.games || chat.total.points) ? chat : null };
}

// Vollansicht für den Admin
function adminView(state) {
  return {
    ok: true, persistent,
    seasons: publicSeasons(), currentSeasonId: db.currentSeasonId,
    players: db.players.map(p => ({ ...p, avatar: avatarUrl(p), inShow: state.players.some(sp => sp.rosterId === p.id) })),
    showPlayers: state.players.map(sp => ({ id: sp.id, name: sp.name, color: sp.color, rosterId: sp.rosterId && playerById(sp.rosterId) ? sp.rosterId : null, hasDataAvatar: /^data:image\//.test(sp.avatar || '') })),
    results: db.results.slice().sort((a, b) => b.ts - a.ts).slice(0, 200).map(r => ({ ...publicResult(r), void: !!r.void, note: r.note || '', active: Object.values(db.active).includes(r.id) })),
    rows: rankRows(db.currentSeasonId),
    creator: db.creator,
    applications: db.applications.slice().sort((a, b) => (a.status === 'new' ? 0 : 1) - (b.status === 'new' ? 0 : 1) || b.ts - a.ts)
      .map(a => ({ ...a, playerName: a.playerId && playerById(a.playerId) ? playerById(a.playerId).name : '' }))
  };
}

// Chatter-Liste für den Admin (Tab „Twitch-Chat“)
function chatterView() {
  const season = chatStats(db.currentSeasonId), all = chatStats(null);
  return {
    ok: true, persistent, currentSeasonId: db.currentSeasonId,
    seasonName: (seasonById(db.currentSeasonId) || {}).name || '',
    players: db.players.filter(p => !p.archived || p.twitchId).map(p => ({ id: p.id, name: p.name, color: p.color, avatar: avatarUrl(p), twitchId: p.twitchId, twitchLogin: p.twitchLogin, archived: p.archived })),
    chatters: db.chatters.map(c => {
      const p = playerByTwitch(c.id), s = season.get(c.id), a = all.get(c.id);
      return { ...c, rosterId: p ? p.id : null, rosterName: p ? p.name : '', seasonPoints: s ? s.points : 0, totalPoints: a ? a.points : 0, games: a ? a.games : 0 };
    }).sort((a, b) => b.lastSeen - a.lastSeen)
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
      db.applications.forEach(a => { try { fs.unlinkSync(path.join(APP_DIR, a.id + '.png')); } catch (e) { /* egal */ } });
      next.applications.forEach(a => {
        const src = (d.applications || []).find(x => x && x.id === a.id);
        const mm = src && /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(src.pngData || '');
        if (mm) fs.writeFileSync(path.join(APP_DIR, a.id + '.png'), Buffer.from(mm[1], 'base64'));
      });
      db = next; save();
      let changed = false;
      db.players.forEach(pl => { if (syncShowPlayers(state, pl)) changed = true; });
      return { ok: true, stateChanged: changed };
    }
    // ---------- Charakter-Baukasten / Bewerbungen ----------
    case 'PLAYER_CHARACTER': { // Charakter eines Profils speichern (Admin-Baukasten) – PNG wird der Avatar
      const pl = playerById(p.id);
      if (!pl) return { ok: false, error: 'Spieler nicht gefunden' };
      pl.character = CATALOG.sanitize(p.character, pl.inventory, true); // Admin darf alles anziehen
      if (p.png && !writeAvatar(pl, p.png)) return { ok: false, error: 'Bild ungültig oder zu groß' };
      save();
      return { ok: true, stateChanged: syncShowPlayers(state, pl) };
    }
    case 'CREATOR_SETTINGS': db.creator.unlockAll = !!p.unlockAll; save(); return { ok: true };
    case 'APP_ACCEPT': { // Bewerbung annehmen → Profil anlegen (oder vorhandenes mit gleichem Twitch-Namen aktualisieren)
      const a = db.applications.find(x => x.id === p.id);
      if (!a) return { ok: false, error: 'Bewerbung nicht gefunden' };
      let pl = a.twitchLogin ? db.players.find(x => x.twitchLogin === a.twitchLogin) : null;
      const created = !pl;
      if (!pl) {
        const c = a.twitchLogin ? db.chatters.find(x => x.login === a.twitchLogin) : null;
        pl = { id: uid(), name: a.twitch || a.twitchLogin || 'Kandidat', color: colorFor(a.id), avatarExt: '', avatarVer: 0, createdAt: Date.now(), archived: false,
          twitchId: c && !playerByTwitch(c.id) ? c.id : '', twitchLogin: a.twitchLogin, inventory: [], character: null };
        db.players.push(pl);
      }
      pl.archived = false;
      pl.character = CATALOG.sanitize(a.character, pl.inventory, db.creator.unlockAll);
      const png = readAppPng(a);
      if (png) writeAvatar(pl, png);
      a.status = 'accepted'; a.playerId = pl.id;
      save();
      return { ok: true, id: pl.id, created, stateChanged: syncShowPlayers(state, pl) };
    }
    case 'APP_REJECT': { const a = db.applications.find(x => x.id === p.id); if (!a) return { ok: false, error: 'Bewerbung nicht gefunden' }; a.status = p.undo ? 'new' : 'rejected'; save(); return { ok: true }; }
    case 'APP_DELETE': {
      const a = db.applications.find(x => x.id === p.id);
      if (!a) return { ok: false, error: 'Bewerbung nicht gefunden' };
      try { fs.unlinkSync(path.join(APP_DIR, a.id + '.png')); } catch (e) { /* schon weg */ }
      db.applications = db.applications.filter(x => x !== a); save();
      return { ok: true };
    }

    // ---------- Twitch / Chat-Liga ----------
    case 'PLAYER_TWITCH': { // Profil mit Twitch-Namen verknüpfen ({ login: '' } = lösen)
      const pl = playerById(p.id);
      if (!pl) return { ok: false, error: 'Spieler nicht gefunden' };
      if (!str(p.login, 60)) { pl.twitchId = ''; pl.twitchLogin = ''; save(); return { ok: true }; }
      const login = cleanLogin(p.login);
      if (!login) return { ok: false, error: 'Ungültiger Twitch-Name (nur Buchstaben, Zahlen, _)' };
      const c = db.chatters.find(x => x.login === login);
      const other = db.players.find(x => x.id !== pl.id && (x.twitchLogin === login || (c && x.twitchId === c.id)));
      if (other) return { ok: false, error: `„${login}“ ist schon mit „${other.name}“ verknüpft.` };
      pl.twitchLogin = c ? c.login : login;
      pl.twitchId = c ? c.id : ''; // noch nie im Chat gesehen → ID wird beim ersten Chatten ergänzt
      save();
      return { ok: true, pending: !c };
    }
    case 'CHATTER_LINK': { // Chatter → Profil verknüpfen ({ rosterId: null } = lösen)
      const c = chatterById(p.twitchId);
      if (!c) return { ok: false, error: 'Chatter nicht gefunden' };
      db.players.forEach(x => { if (x.twitchId === c.id || (!x.twitchId && x.twitchLogin === c.login)) { x.twitchId = ''; x.twitchLogin = ''; } });
      if (p.rosterId) {
        const pl = playerById(p.rosterId);
        if (!pl) return { ok: false, error: 'Profil nicht gefunden' };
        pl.twitchId = c.id; pl.twitchLogin = c.login;
      }
      save();
      return { ok: true };
    }
    case 'CHATTER_TO_PROFILE': { // aus einem Chatter ein Kandidaten-Profil machen
      const c = chatterById(p.twitchId);
      if (!c) return { ok: false, error: 'Chatter nicht gefunden' };
      if (playerByTwitch(c.id)) return { ok: false, error: 'Hat schon ein Profil' };
      const pl = { id: uid(), name: c.name, color: c.color || colorFor(c.id), avatarExt: '', avatarVer: 0, createdAt: Date.now(), archived: false, twitchId: c.id, twitchLogin: c.login };
      db.players.push(pl); save();
      return { ok: true, id: pl.id };
    }
    case 'CHATTER_BAN': {
      const c = chatterById(p.twitchId);
      if (!c) return { ok: false, error: 'Chatter nicht gefunden' };
      c.banned = !!p.banned; save();
      return { ok: true, hideChatter: c.banned ? c.id : '' };
    }
    case 'CHATTER_DELETE': { // Chatter + alle seine Chat-Punkte entfernen (Profil-Verknüpfung bleibt)
      const tid = String(p.twitchId || '');
      if (!chatterById(tid)) return { ok: false, error: 'Chatter nicht gefunden' };
      db.chatters = db.chatters.filter(c => c.id !== tid);
      db.results.forEach(r => { if (isChat(r)) r.entries = withPlaces(r.entries.filter(e => e.twitchId !== tid)); });
      db.results = db.results.filter(r => !isChat(r) || r.entries.length);
      save();
      return { ok: true };
    }
    case 'CHAT_POINTS': { // Bonus/Abzug in der Chat-Liga
      const c = chatterById(p.twitchId);
      const pts = Math.round(Number(p.points));
      if (!c || !Number.isFinite(pts) || !pts) return { ok: false, error: 'Chatter und Punkte (≠ 0) angeben' };
      db.results.push({ id: uid(), ts: Date.now(), seasonId: db.currentSeasonId, game: 'manual', league: 'chat', label: 'Chat-Bonus', note: str(p.note, 80), showName: '', entries: [{ twitchId: c.id, name: c.name, points: pts, place: 1 }], void: false });
      save();
      return { ok: true };
    }
    default:
      return { ok: false, error: 'Unbekannte Aktion: ' + type };
  }
}

// ---------- Bewerbungen (öffentlich über /api/apply) ----------
function readAppPng(a) {
  try { return 'data:image/png;base64,' + fs.readFileSync(path.join(APP_DIR, a.id + '.png')).toString('base64'); } catch (e) { return ''; }
}
const applyHits = new Map(); // IP → Zeitstempel (Spamschutz)
function submitApplication(body, ip) {
  body = body || {};
  if (body.website) return { ok: true }; // Honeypot ausgefüllt → Bot; still „ok“, aber nichts speichern
  const now = Date.now();
  const hits = (applyHits.get(ip) || []).filter(t => now - t < 3600e3);
  if (hits.length >= 5) return { ok: false, code: 429, error: 'Zu viele Bewerbungen von hier – bitte später nochmal.' };
  const twitch = String(body.twitch || '').trim().replace(/^@/, '');
  const login = cleanLogin(twitch);
  if (!login || login.length < 3) return { ok: false, error: 'Bitte einen gültigen Twitch-Namen angeben.' };
  const text = str(body.text, 600);
  if (text.length < 10) return { ok: false, error: 'Bitte schreib ein paar Sätze, warum du mitmachen willst.' };
  if (body.consent !== true) return { ok: false, error: 'Bitte der Speicherung zustimmen.' };
  const png = typeof body.png === 'string' ? body.png : '';
  const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(png);
  if (!m || png.length > 600000) return { ok: false, error: 'Charakterbild fehlt oder ist zu groß.' };
  if (db.applications.filter(a => a.status === 'new').length >= 300) return { ok: false, error: 'Gerade sind sehr viele Bewerbungen offen – bitte später nochmal.' };
  // gleiche Person bewirbt sich erneut → alte offene Bewerbung ersetzen
  const old = db.applications.find(a => a.status === 'new' && a.twitchLogin === login);
  const a = old || { id: uid(), status: 'new', playerId: '' };
  Object.assign(a, { ts: now, twitch: str(twitch, 25), twitchLogin: login, discord: str(body.discord, 40), text, character: CATALOG.sanitize(body.character, [], db.creator.unlockAll), hasPng: true });
  fs.writeFileSync(path.join(APP_DIR, a.id + '.png'), Buffer.from(m[1], 'base64'));
  if (!old) db.applications.push(a);
  hits.push(now); applyHits.set(ip, hits);
  save();
  console.log(`📝 Neue Bewerbung: ${a.twitch}`);
  return { ok: true };
}
// Body mit Größenlimit lesen (öffentliche Route)
function readLimited(req, max) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => { size += c.length; if (size > max) { reject(new Error('zu groß')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch (e) { reject(e); } });
    req.on('error', reject);
  });
}

// ---------- Schnittstelle für den Twitch-Chat (server-twitch.js) und die Spiele ----------
// Jede Chat-Nachricht: Chatter anlegen/aktualisieren. Rückgabe { banned } – gesperrte Chatter sieht niemand.
function touchChatter(u) {
  if (!u || !isTwitchId(u.id)) return { banned: false };
  const id = String(u.id), now = Date.now();
  let c = chatterById(id);
  const login = cleanLogin(u.login);
  if (!c) {
    const bot = KNOWN_BOTS.has(login);
    c = { id, login, name: str(u.name, 40) || login || 'chatter', color: isColor(u.color) ? u.color : '', firstSeen: now, lastSeen: now, msgs: 0, banned: bot, bot };
    db.chatters.push(c);
    if (bot) console.log('🤖 Chat-Bot automatisch gesperrt: ' + login);
  }
  if (login) c.login = login;
  if (u.name) c.name = str(u.name, 40);
  if (isColor(u.color)) c.color = u.color;
  c.lastSeen = now; c.msgs += 1;
  // Profil, das nur mit dem Twitch-Namen verknüpft wurde → jetzt die echte ID eintragen
  if (login && !playerByTwitch(id)) {
    const pl = db.players.find(p => !p.twitchId && p.twitchLogin === login);
    if (pl) { pl.twitchId = id; console.log(`🔗 Profil „${pl.name}“ mit Twitch-ID von ${login} verbunden.`); }
  }
  saveSoon();
  return { banned: c.banned };
}
function isBanned(twitchId) { return isBannedId(twitchId); }

// Chat-Ergebnis eines Spiels buchen. entries: [{ twitchId, name, points }] → Plätze werden berechnet.
function addChatResult(o) {
  o = o || {};
  const entries = withPlaces((o.entries || []).filter(e => e && isTwitchId(e.twitchId) && !isBannedId(e.twitchId))
    .map(e => ({ twitchId: String(e.twitchId), name: str(e.name, 40) || (chatterById(e.twitchId) || {}).name || 'Zuschauer', points: Math.round(Number(e.points)) || 0 })));
  if (!entries.length) return null;
  const r = { id: uid(), ts: Date.now(), seasonId: db.currentSeasonId, game: str(o.game, 20) || 'chat', league: 'chat', label: str(o.label, 40) || 'Chat', note: str(o.note, 80), showName: str(o.showName, 60), entries, void: false };
  db.results.push(r); save();
  return r.id;
}

// Laufendes Chat-Ergebnis eines Spiels anlegen oder aktualisieren (z. B. Quiz: nach jeder Frage neu).
// Rückgabe: Ergebnis-ID (bei leerer Liste wird ein vorhandenes Ergebnis gelöscht → null)
function upsertChatResult(id, o) {
  o = o || {};
  const entries = withPlaces((o.entries || []).filter(e => e && isTwitchId(e.twitchId) && !isBannedId(e.twitchId))
    .map(e => ({ twitchId: String(e.twitchId), name: str(e.name, 40) || (chatterById(e.twitchId) || {}).name || 'Zuschauer', points: Math.round(Number(e.points)) || 0 })));
  let r = id ? db.results.find(x => x.id === id && isChat(x)) : null;
  if (!entries.length) { if (r) { db.results = db.results.filter(x => x !== r); save(); } return null; }
  if (!r) {
    r = { id: uid(), ts: Date.now(), seasonId: db.currentSeasonId, game: str(o.game, 20) || 'chat', league: 'chat', label: str(o.label, 40) || 'Chat', note: '', showName: str(o.showName, 60), entries, void: false };
    db.results.push(r);
  } else { r.entries = entries; r.ts = Date.now(); if (o.label) r.label = str(o.label, 40); }
  save();
  return r.id;
}
function chatResultExists(id) { return !!(id && db.results.some(x => x.id === id && isChat(x))); }

function exportData() {
  return { ...db, active: {}, exportedAt: Date.now(), kind: 'jackpot-roster', players: db.players.map(p => ({ ...p, avatarData: readAvatarDataUrl(p) })),
    applications: db.applications.map(a => ({ ...a, pngData: readAppPng(a) })) };
}

// ---------- HTTP ----------
// ctx = { getState, isAuthed, readBody, sendJson, onStateChange }
function handleRequest(req, res, ctx) {
  const [pathname, qs = ''] = req.url.split('?');
  const q = new URLSearchParams(qs);

  if (req.method === 'GET' && pathname === '/api/leaderboard') {
    ctx.sendJson(res, 200, leaderboard(q.get('season'), q.get('league')));
    return true;
  }
  if (req.method === 'GET' && pathname === '/api/creator') { ctx.sendJson(res, 200, { ok: true, unlockAll: !!db.creator.unlockAll }); return true; }
  if (req.method === 'POST' && pathname === '/api/apply') {
    const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
    readLimited(req, 700000).then(body => {
      let out;
      try { out = submitApplication(body, ip); } catch (e) { out = { ok: false, error: 'Fehler beim Speichern' }; console.error(e); }
      ctx.sendJson(res, out.ok ? 200 : (out.code || 400), out);
    }).catch(() => ctx.sendJson(res, 413, { ok: false, error: 'Anfrage zu groß oder ungültig' }));
    return true;
  }
  const apm = pathname.match(/^\/media\/app\/([A-Za-z0-9-]+)$/); // Bewerbungsbild – nur mit Login (?t=<token>)
  if (req.method === 'GET' && apm) {
    if (!ctx.isAuthed(req) && !(ctx.verifyToken && ctx.verifyToken(q.get('t')))) { ctx.sendJson(res, 401, { ok: false }); return true; }
    fs.readFile(path.join(APP_DIR, apm[1] + '.png'), (err, buf) => {
      if (err) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': buf.length, 'Cache-Control': 'private, max-age=600' });
      res.end(buf);
    });
    return true;
  }
  const cm = pathname.match(/^\/api\/leaderboard\/chatter\/(\d{1,20})$/);
  if (req.method === 'GET' && cm) {
    const out = chatterProfile(cm[1]);
    ctx.sendJson(res, out ? 200 : 404, out || { ok: false, error: 'Zuschauer nicht gefunden' });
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
  if (req.method === 'GET' && pathname === '/api/roster/chatters') { ctx.sendJson(res, 200, chatterView()); return true; }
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
      if (out.hideChatter && ctx.onHideChatter) ctx.onHideChatter(out.hideChatter);
      ctx.sendJson(res, out.ok ? 200 : 400, out);
    }).catch(e => ctx.sendJson(res, 400, { ok: false, error: String(e) }));
    return true;
  }
  ctx.sendJson(res, 404, { ok: false, error: 'Unbekannt' });
  return true;
}

module.exports = { init, snapshot, afterAction, clearActive, handleRequest, GAMES, touchChatter, isBanned, addChatResult, upsertChatResult, chatResultExists, flush };
