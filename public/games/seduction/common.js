// Spy Master — gemeinsamer Code für Admin- und Live-Seite (Login wie in der Hauptansicht: localStorage "modToken")
const $ = (id) => document.getElementById(id);
const esc = (t) => { const d = document.createElement('div'); d.textContent = t == null ? '' : String(t); return d.innerHTML; };
window.onAuthLost = () => { $('app').classList.add('hidden'); $('loginRoot').classList.remove('hidden'); };
const act = (type, payload) => sendAction(type, payload || {});

async function doLogin() {
  $('loginErr').textContent = '';
  try {
    const res = await fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: $('pw').value }) });
    const data = await res.json();
    if (data.ok) { localStorage.setItem('modToken', data.token); boot(); }
    else $('loginErr').textContent = data.error || 'Falsches Passwort.';
  } catch (e) { $('loginErr').textContent = 'Server nicht erreichbar.'; }
}

// Lädt den kompletten Spielstand inkl. Lösung (nur mit Login möglich)
async function fetchSpy() {
  const res = await fetch('/api/spy', { headers: { 'x-auth-token': localStorage.getItem('modToken') || '' } });
  if (res.status === 401) { localStorage.removeItem('modToken'); window.onAuthLost(); return null; }
  const data = await res.json();
  return data.ok ? data : null;
}

let spyStarted = false, lastUpdated = 0, fetching = false, refetch = false;
// Sobald sich der öffentliche State ändert (SSE), holen wir die Vollversion neu
async function refreshSpy(onData) {
  if (fetching) { refetch = true; return; }
  fetching = true;
  try { const d = await fetchSpy(); if (d) { lastUpdated = d.updatedAt; onData(d); } }
  finally { fetching = false; if (refetch) { refetch = false; refreshSpy(onData); } }
}
function startSpy(onData) {
  $('loginRoot').classList.add('hidden'); $('app').classList.remove('hidden');
  if (spyStarted) return; spyStarted = true;
  refreshSpy(onData);
  connectLiveState((pub) => {
    applyThemeColors(pub.settings);
    window.PUB = pub; if (window.onPub) window.onPub(pub); // z. B. für den Overlay-Umschalter
    if (pub.meta.updatedAt !== lastUpdated) refreshSpy(onData);
  });
}
async function bootCommon(onData) {
  const token = localStorage.getItem('modToken');
  if (token) {
    try {
      const r = await fetch('/api/validate', { headers: { 'x-auth-token': token } });
      if ((await r.json()).ok) return startSpy(onData);
    } catch (e) { /* Login zeigen */ }
  }
  $('loginRoot').classList.remove('hidden');
}
$('pw').addEventListener('keydown', e => { if (e.key === 'Enter') doLogin(); });

// Bild verkleinern (max. 512 px, Transparenz bleibt) und am Spieler speichern
function uploadAvatar(id, input) {
  const file = input.files[0]; if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, 512 / Math.max(img.width, img.height));
      const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      const ctx = c.getContext('2d'); ctx.imageSmoothingEnabled = k < 1;
      ctx.drawImage(img, 0, 0, c.width, c.height);
      act('UPDATE_PLAYER', { id, avatar: c.toDataURL('image/png') });
    };
    img.src = reader.result;
  };
  reader.readAsDataURL(file);
  input.value = '';
}

const SPY_CSS = `
  :root { --c1:#ff8a1f; --c2:#17c3b2; }
  body { padding: 22px 28px 70px; max-width: 1320px; margin: 0 auto; }
  .topbar { display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:12px; margin-bottom:16px; }
  .topbar h1 { font-size: 34px; background: linear-gradient(90deg,var(--c1),var(--c2)); -webkit-background-clip:text; background-clip:text; color:transparent; }
  .sub { color:#a9adcf; font-size:13px; }
  .panel { background:#14173a; border:1px solid #3b3f66; border-radius:14px; padding:16px 18px; margin-bottom:16px; }
  .panel h2 { font-size:22px; margin-bottom:10px; color:#fff; }
  .row { display:flex; gap:10px; align-items:center; flex-wrap:wrap; }
  .cols { display:grid; grid-template-columns:1fr 1fr; gap:16px; }
  @media (max-width: 980px) { .cols { grid-template-columns:1fr; } }
  .login { max-width:360px; margin:15vh auto; text-align:center; }
  .login input { width:100%; margin:10px 0; }
  a.back { color:#a9adcf; font-size:13px; }
  .pill { font-size:11px; padding:2px 9px; border-radius:10px; background:#262a4d; color:#a9adcf; }
  .pill.ok { background:#1f9d55; color:#fff; } .pill.bad { background:#b8501a; color:#fff; }
  .left { --pc: var(--c1); } .right { --pc: var(--c2); }
`;
document.head.insertAdjacentHTML('beforeend', `<style>${SPY_CSS}</style>`);
