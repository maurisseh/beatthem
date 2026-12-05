// Beat the M — Twitch-Chat anonym mitlesen (Server-Teil)
//
// Kein Login, kein API-Key, keine Abhängigkeiten: Twitch erlaubt anonymes Lesen über IRC
// (irc.chat.twitch.tv:6697, TLS) mit dem Nick „justinfan<Zahl>“. Mit `CAP REQ :twitch.tv/tags twitch.tv/commands`
// liefert Twitch pro Nachricht die User-ID, den Anzeigenamen, die Farbe und Emotes – und meldet gelöschte
// Nachrichten / Timeouts (CLEARMSG / CLEARCHAT), die wir dann auch im Overlay entfernen.
//
// Einstellungen liegen in einer eigenen Datei <DATA_DIR>/twitch/twitch.json (nicht im Show-State → „Neue Show“
// oder Backup-Import ändern daran nichts):
//   { channel, enabled, overlay: { show, corner:'tl'|'tr'|'bl'|'br'|'blb'|'brb', style:'bubbles'|'box', max, fadeSec, size:'s'|'m'|'l' } }
//   (bl/br = unten über den Avataren, blb/brb = ganz unten in der Ecke)
//
// Weitergabe:
//   - ins Overlay per SSE: Event „twitch“ (Einstellungen + Status) und „chat“ ({ op:'add', msg } | { op:'del', ids } | { op:'clear', userId? })
//   - an Spiele (ab Chat 2/3): twitch.subscribe(fn) → fn(msg) für jede Nachricht eines nicht gesperrten Chatters
//     msg = { id, ts, userId, login, name, color, text, me, parts[], badges[], mod, sub, vip, broadcaster }
//
// Zum Testen ohne Twitch: TWITCH_IRC_HOST / TWITCH_IRC_PORT / TWITCH_IRC_TLS=0 zeigen auf einen eigenen IRC-Server.

const fs = require('fs');
const path = require('path');
const tls = require('tls');
const net = require('net');

const HOST = process.env.TWITCH_IRC_HOST || 'irc.chat.twitch.tv';
const PORT = Number(process.env.TWITCH_IRC_PORT) || 6697;
const USE_TLS = process.env.TWITCH_IRC_TLS !== '0';
const RECENT_MAX = 50;          // so viele Nachrichten merkt sich der Server (für frisch geladene Overlays)
const PING_EVERY = 120 * 1000;  // eigener PING, um tote Verbindungen zu erkennen
const PONG_WAIT = 20 * 1000;
const CORNERS = ['tl', 'tr', 'bl', 'br', 'blb', 'brb'];
const STYLES = ['bubbles', 'box'];
const SIZES = ['s', 'm', 'l'];

let FILE = '';
let cfg = null;
let hooks = { broadcast: () => {}, accept: () => true, deleted: () => {} };
const subscribers = new Set();
const recent = [];

let sock = null, buf = '', retry = 0, retryTimer = 0, pingTimer = 0, pongTimer = 0, connId = 0;
const status = { state: 'off', channel: '', since: 0, error: '', lastMsgAt: 0, msgCount: 0, reconnects: 0 };

// ---------- Einstellungen ----------
function cleanChannel(v) {
  let s = String(v == null ? '' : v).trim().toLowerCase();
  s = s.replace(/^https?:\/\//, '').replace(/^(www\.|m\.)?twitch\.tv\//, '').replace(/^[#@]/, '').split(/[/?#\s]/)[0];
  return /^[a-z0-9_]{2,25}$/.test(s) ? s : '';
}
function defaults() {
  return {
    channel: cleanChannel(process.env.TWITCH_CHANNEL), enabled: true,
    overlay: { show: true, corner: 'tl', style: 'bubbles', max: 8, fadeSec: 0, size: 'm' },
    delaySec: 3,                                // Stream-Verzögerung: so lange, bis eine Frage beim Zuschauer ankommt
    games: { quiz: { enabled: true, windowSec: 15 }, spy: { enabled: true } } // Chat-Interaktion je Spiel
  };
}
function normalize(c) {
  const d = defaults();
  c = c && typeof c === 'object' ? c : {};
  const o = c.overlay && typeof c.overlay === 'object' ? c.overlay : {};
  const gq = c.games && c.games.quiz && typeof c.games.quiz === 'object' ? c.games.quiz : {};
  const gs = c.games && c.games.spy && typeof c.games.spy === 'object' ? c.games.spy : {};
  const int = (v, min, max, def) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : def; };
  return {
    channel: c.channel !== undefined ? cleanChannel(c.channel) : d.channel,
    enabled: c.enabled !== undefined ? !!c.enabled : d.enabled,
    overlay: {
      show: o.show !== undefined ? !!o.show : d.overlay.show,
      corner: CORNERS.includes(o.corner) ? o.corner : d.overlay.corner,
      style: STYLES.includes(o.style) ? o.style : d.overlay.style,
      max: int(o.max, 3, 12, d.overlay.max),
      fadeSec: int(o.fadeSec, 0, 600, d.overlay.fadeSec),
      size: SIZES.includes(o.size) ? o.size : d.overlay.size
    },
    delaySec: c.delaySec !== undefined ? Math.max(0, Math.min(30, Math.round(Number(c.delaySec) * 2) / 2 || 0)) : d.delaySec,
    games: {
      quiz: { enabled: gq.enabled !== undefined ? !!gq.enabled : d.games.quiz.enabled, windowSec: int(gq.windowSec, 5, 120, d.games.quiz.windowSec) },
      spy: { enabled: gs.enabled !== undefined ? !!gs.enabled : d.games.spy.enabled }
    }
  };
}
function saveCfg() {
  const tmp = FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(cfg, null, 2));
  fs.renameSync(tmp, FILE);
}

// ---------- öffentliche Sicht (Overlay, Admin) ----------
function publicStatus() { return { ...status, channel: cfg.channel, enabled: cfg.enabled }; }
function publicInfo(withRecent) {
  const out = { config: cfg, status: publicStatus() };
  if (withRecent) out.recent = recent.slice(-RECENT_MAX);
  return out;
}
function pushInfo() { hooks.broadcast('twitch', publicInfo(false)); }
function setStatus(state, error) {
  if (status.state !== state || (error || '') !== status.error) {
    status.state = state; status.error = error || ''; status.since = Date.now();
    pushInfo();
  }
}

// ---------- IRC ----------
function unescapeTag(v) {
  return String(v || '').replace(/\\(.)/g, (m, c) => (c === 's' ? ' ' : c === ':' ? ';' : c === 'r' ? '\r' : c === 'n' ? '\n' : c === '\\' ? '\\' : c));
}
function parseLine(line) {
  const m = { tags: {}, prefix: '', command: '', params: [] };
  let rest = line;
  if (rest[0] === '@') {
    const i = rest.indexOf(' ');
    rest.slice(1, i).split(';').forEach(kv => { const j = kv.indexOf('='); m.tags[j < 0 ? kv : kv.slice(0, j)] = j < 0 ? '' : unescapeTag(kv.slice(j + 1)); });
    rest = rest.slice(i + 1);
  }
  if (rest[0] === ':') { const i = rest.indexOf(' '); m.prefix = rest.slice(1, i); rest = rest.slice(i + 1); }
  const t = rest.indexOf(' :');
  const trailing = t >= 0 ? rest.slice(t + 2) : null;
  const head = (t >= 0 ? rest.slice(0, t) : rest).split(' ').filter(Boolean);
  m.command = head.shift() || '';
  m.params = head;
  if (trailing !== null) m.params.push(trailing);
  return m;
}

// Text + Emote-Positionen (Twitch zählt in Unicode-Zeichen) → Teile [{ t:'Text' } | { e:'<emoteId>', n:'Kappa' }]
function splitEmotes(text, emotesTag) {
  const chars = Array.from(text);
  const ranges = [];
  String(emotesTag || '').split('/').filter(Boolean).forEach(def => {
    const [id, pos] = def.split(':');
    if (!/^[A-Za-z0-9_]+$/.test(id || '')) return;
    String(pos || '').split(',').forEach(r => { const [a, b] = r.split('-').map(Number); if (Number.isFinite(a) && Number.isFinite(b) && b >= a && b < chars.length) ranges.push({ a, b, id }); });
  });
  if (!ranges.length) return [{ t: text }];
  ranges.sort((x, y) => x.a - y.a);
  const parts = []; let i = 0;
  ranges.forEach(r => {
    if (r.a < i) return; // überlappend → ignorieren
    if (r.a > i) parts.push({ t: chars.slice(i, r.a).join('') });
    parts.push({ e: r.id, n: chars.slice(r.a, r.b + 1).join('') });
    i = r.b + 1;
  });
  if (i < chars.length) parts.push({ t: chars.slice(i).join('') });
  return parts;
}

function onPrivmsg(m) {
  const tags = m.tags;
  let text = m.params[1] || '';
  let me = false;
  const am = /^\u0001ACTION (.*)\u0001$/.exec(text);
  if (am) { text = am[1]; me = true; }
  const login = (m.prefix.split('!')[0] || '').toLowerCase();
  const badges = String(tags.badges || '').split(',').filter(Boolean).map(b => b.split('/')[0]);
  const msg = {
    id: tags.id || String(Date.now()) + Math.random().toString(36).slice(2, 6),
    ts: Number(tags['tmi-sent-ts']) || Date.now(),
    userId: tags['user-id'] || '',
    login,
    name: tags['display-name'] || login,
    color: /^#[0-9a-f]{6}$/i.test(tags.color || '') ? tags.color : '',
    text: text.slice(0, 500), me,
    parts: splitEmotes(text.slice(0, 500), tags.emotes),
    badges: badges.slice(0, 6),
    mod: tags.mod === '1', sub: tags.subscriber === '1', vip: badges.includes('vip'), broadcaster: badges.includes('broadcaster')
  };
  status.lastMsgAt = Date.now(); status.msgCount += 1;
  let ok = true;
  try { ok = hooks.accept(msg) !== false; } catch (e) { console.error('Chat-Hook-Fehler:', e); }
  if (!ok) return; // gesperrter Chatter: nicht anzeigen, nicht an Spiele weitergeben
  deliver(msg);
}

function deliver(msg) {
  recent.push(msg);
  if (recent.length > RECENT_MAX) recent.splice(0, recent.length - RECENT_MAX);
  hooks.broadcast('chat', { op: 'add', msg });
  subscribers.forEach(fn => { try { fn(msg); } catch (e) { console.error('Chat-Abonnent-Fehler:', e); } });
}

function removeWhere(pred, event) {
  const ids = recent.filter(pred).map(x => x.id);
  for (let i = recent.length - 1; i >= 0; i--) if (pred(recent[i])) recent.splice(i, 1);
  hooks.broadcast('chat', event || { op: 'del', ids });
}

function handleLine(line, id) {
  if (id !== connId || !line) return;
  const m = parseLine(line);
  switch (m.command) {
    case 'PING': write('PONG :' + (m.params[0] || 'tmi.twitch.tv')); break;
    case 'PONG': clearTimeout(pongTimer); break;
    case '001': setStatus('joining'); write('JOIN #' + cfg.channel); break;
    case 'ROOMSTATE': // erst damit ist der Kanal wirklich betreten
      if (status.state !== 'connected') { retry = 0; setStatus('connected'); console.log('💬 Twitch-Chat verbunden: #' + cfg.channel); }
      break;
    case 'PRIVMSG': if (status.state !== 'connected') setStatus('connected'); onPrivmsg(m); break;
    case 'CLEARMSG': { const tid = m.tags['target-msg-id']; if (tid) removeWhere(x => x.id === tid, { op: 'del', ids: [tid] }); break; }
    case 'CLEARCHAT': {
      const uidT = m.tags['target-user-id'];
      if (uidT) removeWhere(x => x.userId === uidT, { op: 'clear', userId: uidT });
      else removeWhere(() => true, { op: 'clear' });
      break;
    }
    case 'NOTICE': {
      const t = m.params[m.params.length - 1] || '';
      if (/login authentication failed|improperly formatted auth/i.test(t)) setStatus('error', 'Twitch hat die Anmeldung abgelehnt');
      else if (m.tags['msg-id'] === 'msg_channel_suspended' || /suspended|does not exist/i.test(t)) setStatus('error', 'Kanal gesperrt oder nicht gefunden');
      break;
    }
    case 'RECONNECT': // Twitch startet einen Server neu → sauber neu verbinden
      reconnect('Twitch bittet um Neuverbindung', 500);
      break;
    default: break;
  }
}

function write(line) { if (sock && !sock.destroyed) sock.write(line + '\r\n'); }

function teardown() {
  clearTimeout(retryTimer); clearInterval(pingTimer); clearTimeout(pongTimer);
  retryTimer = 0; pingTimer = 0; pongTimer = 0;
  if (sock) { const s = sock; sock = null; s.removeAllListeners(); s.on('error', () => {}); s.destroy(); }
  buf = '';
}

function connect() {
  teardown();
  if (!cfg.enabled || !cfg.channel) { setStatus('off', cfg.channel ? '' : 'Kein Kanal eingestellt'); return; }
  const id = ++connId;
  setStatus('connecting');
  const nick = 'justinfan' + (10000 + Math.floor(Math.random() * 80000));
  const opts = { host: HOST, port: PORT };
  const s = USE_TLS ? tls.connect({ ...opts, servername: HOST }) : net.connect(opts);
  sock = s;
  s.setEncoding('utf8');
  s.setKeepAlive(true, 30000);
  s.setTimeout(30000, () => { if (status.state !== 'connected') s.destroy(new Error('Zeitüberschreitung beim Verbinden')); });
  s.once(USE_TLS ? 'secureConnect' : 'connect', () => {
    if (id !== connId) return;
    s.setTimeout(0);
    write('CAP REQ :twitch.tv/tags twitch.tv/commands');
    write('PASS SCHMOOPIIE'); // beliebiges Passwort – bei justinfan-Nicks ignoriert Twitch es
    write('NICK ' + nick);
    pingTimer = setInterval(() => {
      write('PING :jackpot');
      clearTimeout(pongTimer);
      pongTimer = setTimeout(() => reconnect('Keine Antwort von Twitch', 0), PONG_WAIT);
    }, PING_EVERY);
  });
  s.on('data', chunk => {
    if (id !== connId) return;
    buf += chunk;
    let i;
    while ((i = buf.indexOf('\r\n')) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 2); handleLine(line, id); }
    if (buf.length > 1e6) buf = ''; // Schutz vor Müll
  });
  s.on('error', e => { if (id === connId) status.error = String(e && e.message || e); });
  s.on('close', () => { if (id === connId) scheduleRetry(); });
}

function scheduleRetry() {
  teardown();
  if (!cfg.enabled || !cfg.channel) { setStatus('off'); return; }
  const wait = Math.min(30000, 1000 * Math.pow(2, retry)); // 1 s, 2 s, 4 s … max. 30 s
  retry = Math.min(retry + 1, 6);
  status.reconnects += 1;
  setStatus('waiting', status.error || 'Verbindung getrennt');
  console.log(`💬 Twitch-Chat getrennt – neuer Versuch in ${Math.round(wait / 1000)} s`);
  retryTimer = setTimeout(connect, wait);
}

function reconnect(reason, wait) {
  teardown();
  status.error = reason || '';
  retry = 0;
  retryTimer = setTimeout(connect, wait || 0);
}

// ---------- Start / Admin ----------
function init(dataDir, h) {
  hooks = { ...hooks, ...(h || {}) };
  const dir = path.join(dataDir, 'twitch');
  fs.mkdirSync(dir, { recursive: true });
  FILE = path.join(dir, 'twitch.json');
  try { cfg = normalize(JSON.parse(fs.readFileSync(FILE, 'utf8'))); } catch (e) { cfg = defaults(); }
  connect();
}

function stop() { cfg = { ...cfg, enabled: false }; teardown(); }

function subscribe(fn) { subscribers.add(fn); return () => subscribers.delete(fn); }

// Admin: { type, payload } → { ok, error? }
function apply(type, p) {
  p = p || {};
  switch (type) {
    case 'CONFIG': {
      const before = JSON.stringify([cfg.channel, cfg.enabled]);
      if (p.channel !== undefined && String(p.channel).trim() && !cleanChannel(p.channel)) return { ok: false, error: 'Ungültiger Kanalname (nur Buchstaben, Zahlen, _)' };
      const games = { ...cfg.games };
      if (p.games && p.games.quiz) games.quiz = { ...cfg.games.quiz, ...p.games.quiz };
      if (p.games && p.games.spy) games.spy = { ...cfg.games.spy, ...p.games.spy };
      cfg = normalize({ ...cfg, ...p, overlay: { ...cfg.overlay, ...(p.overlay || {}) }, games });
      saveCfg();
      if (JSON.stringify([cfg.channel, cfg.enabled]) !== before) { recent.length = 0; hooks.broadcast('chat', { op: 'clear' }); retry = 0; connect(); }
      pushInfo();
      return { ok: true };
    }
    case 'RECONNECT': retry = 0; connect(); return { ok: true };
    case 'TEST': { // Testnachricht nur fürs Overlay (wird nicht gespeichert, zählt nirgends)
      const text = String(p.text || 'Hallo aus dem Chat! 👋 Das ist eine Testnachricht.').slice(0, 200);
      deliverTest({ id: 'test-' + Date.now(), ts: Date.now(), userId: '', login: 'jackpot', name: 'Jackpot-Test', color: '#ff4d8d', text, me: false, parts: [{ t: text }], badges: ['broadcaster'], mod: false, sub: false, vip: false, broadcaster: true, test: true });
      return { ok: true };
    }
    case 'CLEAR': recent.length = 0; hooks.broadcast('chat', { op: 'clear' }); return { ok: true };
    default: return { ok: false, error: 'Unbekannte Aktion: ' + type };
  }
}
// Testnachrichten gehen nur ins Overlay, NICHT an Spiele
function deliverTest(msg) {
  recent.push(msg);
  if (recent.length > RECENT_MAX) recent.splice(0, recent.length - RECENT_MAX);
  hooks.broadcast('chat', { op: 'add', msg });
}

// Gesperrten Chatter sofort aus der Overlay-Box nehmen
function hideUser(userId) { if (userId) removeWhere(x => x.userId === String(userId), { op: 'clear', userId: String(userId) }); }

// ---------- HTTP ----------
// GET /api/twitch (öffentlich: Einstellungen, Status, letzte Nachrichten) · POST /api/twitch { type, payload } (Login)
function handleRequest(req, res, ctx) {
  const pathname = req.url.split('?')[0];
  if (pathname !== '/api/twitch') return false;
  if (req.method === 'GET') { ctx.sendJson(res, 200, { ok: true, ...publicInfo(true) }); return true; }
  if (req.method === 'POST') {
    if (!ctx.isAuthed(req)) { ctx.sendJson(res, 401, { ok: false, error: 'Nicht angemeldet' }); return true; }
    ctx.readBody(req).then(body => {
      let out;
      try { out = apply(body.type, body.payload); } catch (e) { out = { ok: false, error: String(e && e.message || e) }; }
      ctx.sendJson(res, out.ok ? 200 : 400, { ...out, ...publicInfo(false) });
    }).catch(e => ctx.sendJson(res, 400, { ok: false, error: String(e) }));
    return true;
  }
  ctx.sendJson(res, 405, { ok: false, error: 'Methode nicht erlaubt' });
  return true;
}

function getConfig() { return cfg; }
function isConnected() { return status.state === 'connected'; }

module.exports = { getConfig, isConnected, init, stop, subscribe, handleRequest, publicInfo, hideUser, cleanChannel, _parseLine: parseLine, _splitEmotes: splitEmotes };
