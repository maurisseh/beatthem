// Jackpot — zentrale Admin-Seite: Vorbereitung der Show VOR dem Stream.
// Bindet die bestehenden Editoren ein (kein Neubau):
//   Show     → /moderator.html            (innere Tabs „Spieler“ + „Einstellungen“: Spieler, Logo, Farben, Backup)
//   Quiz     → /moderator.html            (gleiche Seite/Instanz, nur „Fragen & Kategorien“)
//   Beichten → /games/beichten/moderator.html   (nur die Texte, ohne Live-Knöpfe)
//   Spy      → /games/seduction/admin.html      (Spieler + Aussagen, ohne Link zur Live-Steuerung)
// Die eingebetteten Seiten laufen mit ?embed=… (siehe /admin/embed.js + embed.css).
// Show und Quiz teilen sich EINEN eingebetteten Moderator, damit Auto-Backup/Wiederherstellung nur einmal läuft.
(function () {
  'use strict';
  const TOKEN_KEY = 'modToken';                 // derselbe Login wie überall
  const BEICHTEN_KEY = 'beichten_auth_token';   // Beichten-Seiten nutzen einen eigenen Schlüssel (gleicher Token)

  const TABS = {
    show: {
      frame: 'mod', url: '/moderator.html?embed=show',
      hint: 'Gemeinsam für alle Spiele: Spieler, Logo, Farben, Hintergrund, Backup. Wird nur hier gepflegt.'
    },
    spieler: {
      panel: 'roster',
      hint: 'Spieler-Datenbank: feste Profile, die du in jede Show holst. Punkte werden am Spielende automatisch gutgeschrieben. Öffentlich: <a href="/leaderboard.html" target="_blank" rel="noopener">Leaderboard ↗</a>'
    },
    twitch: {
      panel: 'twitch',
      hint: 'Twitch-Chat anonym mitlesen (ohne Login/API-Key), Chat-Box im Overlay, Chatter sperren, Chat-Liga. Öffentlich: <a href="/leaderboard.html#chat" target="_blank" rel="noopener">Chat-Liga ↗</a>'
    },
    site: {
      panel: 'site',
      hint: 'Öffentliche Zuschauerseite: nächste Show (Countdown), Links, Impressum & Datenschutz. Ansehen: <a href="/" target="_blank" rel="noopener">Startseite ↗</a>'
    },
    quiz: {
      frame: 'mod', url: '/moderator.html?embed=quiz',
      hint: 'Bretter, Kategorien und Fragen vorbereiten. Live-Steuerung in der Show: <a href="/moderator.html">Quiz-Moderator ↗</a>'
    },
    beichten: {
      frame: 'beichten', url: '/games/beichten/moderator.html?embed=beichten',
      hint: 'Beichten-Texte eintragen. Live-Steuerung in der Show: <a href="/games/beichten/moderator.html">Beichten-Moderator ↗</a>'
    },
    spy: {
      frame: 'spy', url: '/games/seduction/admin.html?embed=spy',
      hint: 'Spieler und Aussagen (2 Wahrheiten + 1 Lüge) vorbereiten. Live-Steuerung in der Show: <a href="/games/seduction/moderator.html">Spy-Live-Steuerung ↗</a>'
    }
  };

  const $ = (s) => document.querySelector(s);
  // Eigene Bereiche (kein iframe): Tab-Name → Element + Modul (window.<mod>.open(el) / .close())
  const PANELS = {
    roster: { el: '#admRoster', mod: 'JackpotRoster' },
    twitch: { el: '#admTwitch', mod: 'JackpotTwitch' },
    site: { el: '#admSite', mod: 'JackpotSiteAdmin' }
  };
  const frames = {};        // name → iframe
  const ready = {};         // name → true, sobald die eingebettete Seite geladen ist
  let current = null;
  let loggedIn = false;

  // ---------- Farben + Logo aus der Show übernehmen ----------
  function hexToRgb(hex) {
    const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex || '');
    return m ? [1, 2, 3].map(i => parseInt(m[i], 16)).join(',') : null;
  }
  async function loadTheme() {
    try {
      const s = await (await fetch('/api/state', { cache: 'no-store' })).json();
      const set = s.settings || {}, root = document.documentElement.style;
      if (set.primaryColor) { root.setProperty('--brand', set.primaryColor); const t = hexToRgb(set.primaryColor); if (t) root.setProperty('--brand-rgb', t); }
      if (set.secondaryColor) { root.setProperty('--accent', set.secondaryColor); const t = hexToRgb(set.secondaryColor); if (t) root.setProperty('--accent-rgb', t); }
      const logo = $('#admLogo');
      if (set.logoImage) { logo.src = set.logoImage; logo.classList.remove('hidden'); $('#admName').classList.add('hidden'); }
      else { logo.classList.add('hidden'); $('#admName').classList.remove('hidden'); }
      if (s.meta && s.meta.name) $('#admName').textContent = s.meta.name;
    } catch (e) { /* Standardfarben bleiben */ }
  }

  // ---------- Tabs ----------
  function frameFor(name, url) {
    if (frames[name]) return frames[name];
    const f = document.createElement('iframe');
    f.className = 'adm-frame';
    f.title = 'Editor';
    f.src = url;
    f.addEventListener('load', () => { ready[name] = true; applySection(); });
    $('#admFrames').appendChild(f);
    frames[name] = f;
    return f;
  }

  // Show/Quiz: Bereich im gemeinsamen Moderator umschalten
  function applySection() {
    if (!current) return;
    const t = TABS[current];
    if (!t || t.frame !== 'mod' || !ready.mod) return;
    try {
      const w = frames.mod.contentWindow;
      if (typeof w.embedSection === 'function') w.embedSection(current);
    } catch (e) { /* noch nicht bereit */ }
  }

  function showTab(name) {
    if (!TABS[name]) name = 'show';
    current = name;
    document.querySelectorAll('.adm-tab').forEach(b => {
      const on = b.dataset.tab === name;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    $('#admHint').innerHTML = TABS[name].hint;
    if (history.replaceState) history.replaceState(null, '', '#' + name);
    if (!loggedIn) return;
    $('#admEmpty').classList.add('hidden');
    const t = TABS[name];
    Object.keys(PANELS).forEach(k => {
      const el = $(PANELS[k].el), mod = window[PANELS[k].mod];
      el.classList.toggle('is-active', t.panel === k);
      if (t.panel !== k && mod) mod.close();
    });
    if (t.panel) { // eigener Bereich statt iframe
      Object.values(frames).forEach(x => x.classList.remove('is-active'));
      const mod = window[PANELS[t.panel].mod];
      if (mod) mod.open($(PANELS[t.panel].el));
      return;
    }
    const f = frameFor(t.frame, t.url);
    Object.values(frames).forEach(x => x.classList.toggle('is-active', x === f));
    applySection();
    if (name === 'show') loadTheme();
  }

  // ---------- Login ----------
  function token() { return localStorage.getItem(TOKEN_KEY) || ''; }
  async function validate() {
    if (!token()) return false;
    try { return !!(await (await fetch('/api/validate', { headers: { 'x-auth-token': token() } })).json()).ok; }
    catch (e) { return false; }
  }
  function onLoggedIn() {
    loggedIn = true;
    localStorage.setItem(BEICHTEN_KEY, token()); // Beichten-Seite gleich mit anmelden
    $('#loginDlg').classList.add('hidden');
    $('#admLogout').classList.remove('hidden');
    showTab(current || 'show');
  }
  function showLogin(msg) {
    loggedIn = false;
    $('#loginErr').textContent = msg || 'Falsches Passwort.';
    $('#loginErr').classList.toggle('hidden', !msg);
    $('#loginDlg').classList.remove('hidden');
    setTimeout(() => $('#loginPw').focus(), 50);
  }
  window.JackpotAdminAuthLost = () => { if (loggedIn) { resetFrames(); showLogin('Sitzung abgelaufen – bitte erneut anmelden.'); } };
  function resetFrames() {
    Object.values(PANELS).forEach(p => { if (window[p.mod]) window[p.mod].close(); $(p.el).classList.remove('is-active'); });
    Object.keys(frames).forEach(k => { frames[k].remove(); delete frames[k]; delete ready[k]; });
    $('#admEmpty').classList.remove('hidden');
  }

  $('#loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const data = await (await fetch('/api/login', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: $('#loginPw').value })
      })).json();
      if (!data.ok) { showLogin(data.error || 'Falsches Passwort.'); return; }
      localStorage.setItem(TOKEN_KEY, data.token);
      $('#loginPw').value = '';
      resetFrames(); // eingebettete Seiten mit dem neuen Login frisch laden
      onLoggedIn();
    } catch (err) { showLogin('Server nicht erreichbar.'); }
  });

  $('#admLogout').addEventListener('click', () => {
    if (!confirm('Abmelden? (Gilt für alle Moderator-Seiten in diesem Browser.)')) return;
    localStorage.removeItem(TOKEN_KEY); localStorage.removeItem(BEICHTEN_KEY);
    resetFrames(); $('#admLogout').classList.add('hidden'); showLogin('');
  });

  // Eingebettete Seite meldet: Login abgelaufen
  window.addEventListener('message', (e) => {
    if (e.origin !== location.origin || !e.data) return;
    if (e.data.type === 'jackpot-auth-lost' && loggedIn) { resetFrames(); showLogin('Sitzung abgelaufen – bitte erneut anmelden.'); }
    if (e.data.type === 'jackpot-embed-ready') applySection();
  });

  document.querySelectorAll('.adm-tab').forEach(b => b.addEventListener('click', () => showTab(b.dataset.tab)));
  window.addEventListener('hashchange', () => { const h = location.hash.slice(1); if (h !== current) showTab(h); });

  // ---------- Start ----------
  current = TABS[location.hash.slice(1)] ? location.hash.slice(1) : 'show';
  showTab(current);
  loadTheme();
  validate().then(ok => (ok ? onLoggedIn() : showLogin('')));
})();
