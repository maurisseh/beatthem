// Beat the M — öffentliche Zuschauerseite: Einstellungen (nächste Show, Links, Impressum, Datenschutz-Kontakt)
// Datei <DATA_DIR>/site.json · GET /api/site (öffentlich) · POST /api/site { payload } (Login)
const fs = require('fs');
const path = require('path');

let FILE = '';
let cfg = null;
const str = (v, max) => String(v == null ? '' : v).trim().slice(0, max);
const url = v => { const s = str(v, 300); return /^https?:\/\/[^\s"'<>]+$/i.test(s) ? s : ''; };

function defaults() {
  return {
    nextShow: '',            // ISO-Zeit der nächsten Show (leer = „wird angekündigt“)
    showTitle: 'Jackpot',     // Name der Show auf der Startseite
    tagline: 'Die interaktive Gameshow auf Twitch – spiel im Chat mit oder werde selbst Kandidat.',
    schedule: '',             // z. B. „Jeden Freitag ab 20 Uhr“
    links: { twitch: '', tiktok: '', youtube: '', instagram: '', discord: '' },
    impressum: { name: '', street: '', city: '', country: 'Deutschland', email: '', phone: '', extra: '' },
    privacyContact: ''        // E-Mail für Datenschutz-Anfragen (leer = Impressum-E-Mail)
  };
}
function normalize(c) {
  const d = defaults(); c = c && typeof c === 'object' ? c : {};
  const L = c.links || {}, I = c.impressum || {};
  const t = Date.parse(c.nextShow);
  return {
    nextShow: Number.isFinite(t) ? new Date(t).toISOString() : '',
    showTitle: str(c.showTitle, 40) || d.showTitle,
    tagline: str(c.tagline !== undefined ? c.tagline : d.tagline, 200),
    schedule: str(c.schedule, 80),
    links: { twitch: url(L.twitch), tiktok: url(L.tiktok), youtube: url(L.youtube), instagram: url(L.instagram), discord: url(L.discord) },
    impressum: { name: str(I.name, 80), street: str(I.street, 80), city: str(I.city, 80), country: str(I.country !== undefined ? I.country : d.impressum.country, 40), email: str(I.email, 80), phone: str(I.phone, 40), extra: str(I.extra, 400) },
    privacyContact: str(c.privacyContact, 80)
  };
}
function save() { const tmp = FILE + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(cfg, null, 2)); fs.renameSync(tmp, FILE); }
function init(dataDir) { FILE = path.join(dataDir, 'site.json'); try { cfg = normalize(JSON.parse(fs.readFileSync(FILE, 'utf8'))); } catch (e) { cfg = defaults(); } }

function handleRequest(req, res, ctx) {
  if (req.url.split('?')[0] !== '/api/site') return false;
  if (req.method === 'GET') { ctx.sendJson(res, 200, { ok: true, site: cfg, now: Date.now() }); return true; }
  if (!ctx.isAuthed(req)) { ctx.sendJson(res, 401, { ok: false, error: 'Nicht angemeldet' }); return true; }
  ctx.readBody(req).then(body => {
    const p = body.payload || {};
    cfg = normalize({ ...cfg, ...p, links: { ...cfg.links, ...(p.links || {}) }, impressum: { ...cfg.impressum, ...(p.impressum || {}) } });
    save();
    ctx.sendJson(res, 200, { ok: true, site: cfg });
  }).catch(e => ctx.sendJson(res, 400, { ok: false, error: String(e) }));
  return true;
}
module.exports = { init, handleRequest };
