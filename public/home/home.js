// Beat the M — Startseite / Spielauswahl
// Eigenständig: braucht nur /api/state, /api/events, /api/login, /api/action und /media/home/<id>.
(function () {
  'use strict';

  // Feste Spiel-Liste (muss zu HOME_TILES in server-home.js passen)
  const GAMES = [
    { id: 'quiz',     title: 'Quiz',       subtitle: 'Das Quizbrett',        href: '/moderator.html',                  icon: '❓', hue: 'gold' },
    { id: 'beichten', title: 'Beichten',   subtitle: 'Karten aufdecken',     href: '/games/beichten/moderator.html',   icon: '🤫', hue: 'rose' },
    { id: 'spy',      title: 'Spy Master', subtitle: '2 Wahrheiten, 1 Lüge', href: '/games/seduction/moderator.html',  icon: '🕵️', hue: 'spy' }
  ];

  const TOKEN_KEY = 'modToken'; // derselbe Login wie Moderator & Spy Master
  const IMG_MAX_W = 900, IMG_MAX_H = 1350; // 2:3 Hochkant, reicht auch für Retina

  const $ = (s, r = document) => r.querySelector(s);
  const tilesEl = $('#tiles');
  const fileInput = $('#fileInput');
  let state = null;
  let editMode = false;
  let pendingTileId = null;
  let pendingLogin = null;

  // ---------- Kacheln aufbauen (einmalig), danach nur aktualisieren ----------
  GAMES.forEach((g, i) => {
    const a = document.createElement('a');
    a.className = 'tile tile--' + g.hue;
    a.href = g.href;
    a.dataset.id = g.id;
    a.style.setProperty('--i', i);
    a.innerHTML = `
      <div class="tile-media">
        <img class="tile-img" alt="" draggable="false">
        <div class="tile-art" aria-hidden="true"><span>${g.icon}</span></div>
      </div>
      <div class="tile-shade" aria-hidden="true"></div>
      <div class="tile-sheen" aria-hidden="true"></div>
      <div class="tile-label">
        <span class="tile-kicker">${String(i + 1).padStart(2, '0')}</span>
        <h2 class="tile-title"></h2>
        <p class="tile-sub">${g.subtitle}</p>
        <span class="tile-go">Im Overlay starten <b>→</b></span>
      </div>
      <a class="tile-cfg" href="${g.href}" title="Nur Steuerung öffnen (Overlay bleibt, wie es ist)">⚙</a>
      <span class="tile-badge"></span>
      <div class="tile-edit" aria-label="Kachel bearbeiten">
        <button type="button" class="glass-btn primary" data-act="pick">📁 Bild wählen</button>
        <button type="button" class="glass-btn" data-act="remove">Bild entfernen</button>
        <label class="edit-row">Ausschnitt
          <input type="range" min="0" max="100" step="1" data-act="focus">
        </label>
        <label class="edit-row">Titel
          <input type="text" maxlength="40" data-act="title" placeholder="${g.title}">
        </label>
        <p class="edit-hint">Bild auch per Drag &amp; Drop · Format 2:3 (z. B. 900 × 1350)</p>
      </div>`;
    tilesEl.appendChild(a);

    // Klick: Spiel im Overlay auswählen (Animation) und danach die Steuerung öffnen.
    // Im Bearbeiten-Modus passiert nichts; ⚙ öffnet nur die Steuerung.
    a.addEventListener('click', async e => {
      if (e.target.closest('.tile-cfg')) { if (editMode) e.preventDefault(); return; }
      e.preventDefault();
      if (editMode || a.classList.contains('is-starting')) return;
      a.classList.add('is-starting');
      const ok = await send('SHOW_PICK', { id: g.id });
      if (!ok) { a.classList.remove('is-starting'); return; }
      toast(g.id === 'beichten' ? 'Beichten ausgewählt' : 'Overlay wechselt gleich ins Spiel …');
      setTimeout(() => { location.href = g.href; }, 900);
    });

    // Leichte 3D-Neigung + Lichtpunkt folgt der Maus
    a.addEventListener('pointermove', e => {
      if (editMode || e.pointerType !== 'mouse') return;
      const r = a.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
      a.style.setProperty('--rx', ((0.5 - y) * 7).toFixed(2) + 'deg');
      a.style.setProperty('--ry', ((x - 0.5) * 9).toFixed(2) + 'deg');
      a.style.setProperty('--mx', (x * 100).toFixed(1) + '%');
      a.style.setProperty('--my', (y * 100).toFixed(1) + '%');
    });
    a.addEventListener('pointerleave', () => {
      a.style.removeProperty('--rx'); a.style.removeProperty('--ry');
    });

    // Bearbeiten-Steuerung
    const edit = a.querySelector('.tile-edit');
    edit.addEventListener('click', e => {
      e.preventDefault(); e.stopPropagation();
      const act = e.target.closest('[data-act]');
      if (!act) return;
      if (act.dataset.act === 'pick') { pendingTileId = g.id; fileInput.value = ''; fileInput.click(); }
      if (act.dataset.act === 'remove') send('HOME_SET_TILE_IMAGE', { id: g.id, image: '' }, 'Bild entfernt');
    });
    const range = edit.querySelector('[data-act=focus]');
    range.addEventListener('input', () => { a.querySelector('.tile-img').style.objectPosition = `50% ${range.value}%`; });
    range.addEventListener('change', () => send('HOME_SET_TILE', { id: g.id, focusY: Number(range.value) }));
    const title = edit.querySelector('[data-act=title]');
    title.addEventListener('click', e => e.stopPropagation());
    title.addEventListener('change', () => send('HOME_SET_TILE', { id: g.id, title: title.value.trim() }, 'Titel gespeichert'));

    // Drag & Drop
    ['dragenter', 'dragover'].forEach(ev => a.addEventListener(ev, e => {
      if (!editMode) return; e.preventDefault(); a.classList.add('is-drop');
    }));
    ['dragleave', 'drop'].forEach(ev => a.addEventListener(ev, () => a.classList.remove('is-drop')));
    a.addEventListener('drop', e => {
      if (!editMode) return;
      e.preventDefault();
      const f = e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) uploadFor(g.id, f);
    });
  });

  fileInput.addEventListener('change', () => {
    const f = fileInput.files && fileInput.files[0];
    if (f && pendingTileId) uploadFor(pendingTileId, f);
  });

  // ---------- Render aus State ----------
  const LIVE_NAMES = { lobby: 'Spielauswahl', jeopardy: 'Quizbrett', spy: 'Spy Master' };
  function render() {
    const s = state || {};
    const lobby = s.lobby || {};
    const live = s.activeGame || 'jeopardy';
    let liveTxt = LIVE_NAMES[live] || live;
    if (live === 'lobby' && lobby.phase === 'intro') liveTxt = 'Intro / Spielauswahl';
    if (live === 'lobby' && lobby.phase === 'picked' && lobby.pick) liveTxt = 'Auswahl: ' + (GAMES.find(g => g.id === lobby.pick) || {}).title;
    $('#liveNow').textContent = liveTxt;
    const liveTile = live === 'jeopardy' ? 'quiz' : live === 'spy' ? 'spy' : (live === 'lobby' && lobby.phase === 'picked' && lobby.pick === 'beichten' ? 'beichten' : null);
    const settings = s.settings || {};
    const tiles = (s.home && s.home.tiles) || [];

    // Akzentfarben aus den Moderator-Einstellungen übernehmen
    const root = document.documentElement.style;
    if (settings.secondaryColor) root.setProperty('--accent', settings.secondaryColor);
    if (settings.primaryColor) root.setProperty('--brand', settings.primaryColor);

    // Logo (falls im öffentlichen State vorhanden), sonst Text
    const logo = $('#homeLogo');
    const logoSrc = typeof settings.logoImage === 'string' && settings.logoImage.startsWith('data:image') ? settings.logoImage : '';
    if (logoSrc) {
      if (logo.src !== logoSrc) logo.src = logoSrc;
      logo.classList.remove('hidden'); $('#homeTitle').classList.add('sr-only');
    } else {
      logo.classList.add('hidden'); $('#homeTitle').classList.remove('sr-only');
    }

    GAMES.forEach(g => {
      const el = tilesEl.querySelector(`[data-id="${g.id}"]`);
      const t = tiles.find(x => x.id === g.id) || {};
      // Spy Master: im Admin änderbarer Spielname, falls kein eigener Kacheltitel gesetzt
      const rawSpy = g.id === 'spy' && s.games && s.games.seduction && s.games.seduction.title;
      const spyTitle = rawSpy && rawSpy !== 'SPY MASTER' ? rawSpy : ''; // nur eigener Name aus dem Spy-Admin
      el.querySelector('.tile-title').textContent = t.title || spyTitle || g.title;
      el.setAttribute('aria-label', (t.title || spyTitle || g.title) + ' öffnen');

      const img = el.querySelector('.tile-img');
      const has = !!(t.imageVer && (t.hasImage !== false));
      el.classList.toggle('has-img', has);
      if (has) {
        const url = `/media/home/${g.id}?v=${t.imageVer}`;
        if (img.dataset.src !== url) {
          img.dataset.src = url;
          img.classList.remove('is-loaded');
          img.onload = () => img.classList.add('is-loaded');
          img.src = url;
        }
      } else {
        img.removeAttribute('src'); delete img.dataset.src; img.classList.remove('is-loaded');
      }
      // Badge: läuft gerade im Overlay / schon gespielt
      const badge = el.querySelector('.tile-badge');
      const played = (lobby.played || []).includes(g.id);
      badge.textContent = liveTile === g.id ? '● Live' : played ? '✓ Gespielt' : '';
      badge.className = 'tile-badge' + (liveTile === g.id ? ' is-live' : played ? ' is-played' : '');
      el.classList.remove('is-starting');

      const fy = Number.isFinite(t.focusY) ? t.focusY : 50;
      img.style.objectPosition = `50% ${fy}%`;

      const range = el.querySelector('[data-act=focus]');
      if (document.activeElement !== range) range.value = fy;
      range.disabled = !has;
      el.querySelector('[data-act=remove]').disabled = !has;
      const title = el.querySelector('[data-act=title]');
      if (document.activeElement !== title) title.value = t.title || '';
    });
  }

  // ---------- Live-State ----------
  function loadState() {
    fetch('/api/state', { cache: 'no-store' })
      .then(r => r.json()).then(s => { state = s; render(); })
      .catch(() => render());
  }
  function connect() {
    loadState();
    if (!window.EventSource) return;
    const es = new EventSource('/api/events');
    es.onmessage = e => {
      try { const s = JSON.parse(e.data); if (s && s.settings) { state = s; render(); } } catch (_) { /* Heartbeat o. Ä. */ }
    };
    es.onerror = () => { es.close(); setTimeout(connect, 3000); };
  }

  // ---------- Auth + Actions ----------
  function token() { try { return localStorage.getItem(TOKEN_KEY) || ''; } catch (_) { return ''; } }
  function setToken(t) { try { t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY); } catch (_) {} }

  async function send(type, payload, okMsg) {
    if (!token()) { await askLogin(); if (!token()) return false; }
    let r = await post(type, payload);
    if (r.status === 401) {
      setToken('');
      await askLogin();
      if (!token()) return false;
      r = await post(type, payload);
    }
    if (!r.ok) { toast('Speichern fehlgeschlagen (' + r.status + ')', true); return false; }
    if (okMsg) toast(okMsg);
    return true;
  }
  function post(type, payload) {
    return fetch('/api/action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-auth-token': token() },
      body: JSON.stringify({ type, payload })
    }).catch(() => ({ ok: false, status: 0 }));
  }

  function askLogin() {
    const dlg = $('#loginDlg');
    dlg.classList.remove('hidden');
    $('#loginErr').classList.add('hidden');
    const pw = $('#loginPw'); pw.value = ''; setTimeout(() => pw.focus(), 30);
    return new Promise(resolve => { pendingLogin = resolve; });
  }
  function closeLogin() {
    $('#loginDlg').classList.add('hidden');
    if (pendingLogin) { const r = pendingLogin; pendingLogin = null; r(); }
  }
  $('#loginForm').addEventListener('submit', async e => {
    e.preventDefault();
    try {
      const r = await fetch('/api/login', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: $('#loginPw').value })
      });
      const j = await r.json().catch(() => ({}));
      if (r.ok && j.token) { setToken(j.token); closeLogin(); }
      else $('#loginErr').classList.remove('hidden');
    } catch (_) { $('#loginErr').classList.remove('hidden'); }
  });
  $('#loginDlg').addEventListener('click', e => {
    if (e.target.id === 'loginDlg' || e.target.hasAttribute('data-close')) closeLogin();
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !$('#loginDlg').classList.contains('hidden')) closeLogin();
  });

  // ---------- Bild verkleinern + hochladen ----------
  async function uploadFor(id, file) {
    if (!/^image\//.test(file.type)) { toast('Bitte eine Bilddatei wählen', true); return; }
    const el = tilesEl.querySelector(`[data-id="${id}"]`);
    el.classList.add('is-busy');
    try {
      const dataUrl = await shrink(file);
      await send('HOME_SET_TILE_IMAGE', { id, image: dataUrl }, 'Bild gespeichert');
    } catch (err) {
      toast('Bild konnte nicht gelesen werden', true);
    } finally {
      el.classList.remove('is-busy');
    }
  }

  function shrink(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        const scale = Math.min(1, IMG_MAX_W / img.naturalWidth, IMG_MAX_H / img.naturalHeight);
        const w = Math.max(1, Math.round(img.naturalWidth * scale));
        const h = Math.max(1, Math.round(img.naturalHeight * scale));
        const c = document.createElement('canvas');
        c.width = w; c.height = h;
        c.getContext('2d').drawImage(img, 0, 0, w, h);
        // PNG mit Transparenz bleibt PNG, sonst JPEG (deutlich kleiner)
        const keepPng = file.type === 'image/png' && hasAlpha(c);
        resolve(c.toDataURL(keepPng ? 'image/png' : 'image/jpeg', 0.86));
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('load')); };
      img.src = url;
    });
  }
  function hasAlpha(c) {
    try {
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      for (let i = 3; i < d.length; i += 4 * 16) if (d[i] < 250) return true;
    } catch (_) {}
    return false;
  }

  // ---------- Regie-Knöpfe ----------
  $('#btnIntro').addEventListener('click', () => send('SHOW_INTRO', {}, 'Intro läuft im Overlay'));
  $('#btnLobby').addEventListener('click', () => send('SHOW_LOBBY', {}, 'Spielauswahl im Overlay'));

  // ---------- Bearbeiten-Modus ----------
  $('#editToggle').addEventListener('click', () => {
    editMode = !editMode;
    document.body.classList.toggle('is-editing', editMode);
    $('#editToggle').textContent = editMode ? '✓ Fertig' : '🖼 Bilder bearbeiten';
    $('#editToggle').classList.toggle('primary', editMode);
    tilesEl.querySelectorAll('.tile').forEach(t => {
      t.style.removeProperty('--rx'); t.style.removeProperty('--ry');
      // im Bearbeiten-Modus nicht per Tab als Link erreichbar
      t.setAttribute('tabindex', editMode ? '-1' : '0');
    });
  });

  // ---------- Toast ----------
  let toastTimer;
  function toast(msg, isErr) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.toggle('is-err', !!isErr);
    t.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.add('hidden'), 2200);
  }

  connect();
})();
