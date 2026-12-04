// Show-Regie im Haupt-Overlay: Intro + Spielauswahl (activeGame === 'lobby').
// Gesteuert über die Startseite (Regie) bzw. „Zur Spielauswahl“ im Moderator.
(function () {
  'use strict';

  const TILES = [
    { id: 'quiz',     title: 'Quiz',       sub: 'Das Quizbrett',        icon: '❓', game: 'jeopardy' },
    { id: 'beichten', title: 'Beichten',   sub: 'Karten aufdecken',     icon: '🤫', game: null },
    { id: 'spy',      title: 'Spy Master', sub: '2 Wahrheiten, 1 Lüge', icon: '🕵️', game: 'spy' }
  ];
  const TILE_W = 350, GAP = 62;
  const X0 = (1920 - (3 * TILE_W + 2 * GAP)) / 2;
  // Wie lange nach dem Start eine Animation noch abgespielt wird (danach: direkt Endzustand, z. B. nach OBS-Neuladen)
  const REPLAY_MS = { intro: 4800, select: 1800, picked: 2600 };

  let root = null, stageEl = null, logoBox = null, tileEls = {};
  let lastKey = '';

  function mount(stage) {
    stageEl = stage;
    root = document.createElement('div');
    root.id = 'lobby';
    root.className = 'hidden';
    root.innerHTML = `
      <div class="lb-bg"></div>
      <div class="lb-aurora"></div>
      <div class="lb-burst"></div>
      <div class="lb-logo"></div>
      <div class="lb-kicker"><span>Willkommen zur Spielshow</span></div>
      <div class="lb-tiles"></div>
      <div class="lb-flash"></div>`;
    // Facecam bleibt frei: Hintergrund mit Loch
    const hole = (window.Stage && Stage.holeClip) ? Stage.holeClip() : '';
    root.querySelector('.lb-bg').style.clipPath = hole;
    root.querySelector('.lb-aurora').style.clipPath = hole;
    logoBox = root.querySelector('.lb-logo');

    const tilesEl = root.querySelector('.lb-tiles');
    TILES.forEach((t, i) => {
      const el = document.createElement('div');
      el.className = 'lb-tile t-' + t.id;
      const x = X0 + i * (TILE_W + GAP);
      el.style.left = x + 'px';
      el.style.setProperty('--i', i);
      el.style.setProperty('--dx', (960 - (x + TILE_W / 2)) + 'px'); // Weg zur Bildmitte
      el.style.setProperty('--rot', (i === 0 ? -14 : i === 2 ? 14 : 0) + 'deg');
      el.innerHTML = `
        <div class="lb-float">
          <div class="lb-art"><span>${t.icon}</span></div>
          <img class="lb-img" alt="" hidden>
          <div class="lb-shade"></div>
          <div class="lb-glint"></div>
          <div class="lb-sheen"></div>
          <div class="lb-label">
            <div class="lb-no">${String(i + 1).padStart(2, '0')}</div>
            <div class="lb-title"></div>
            <div class="lb-sub">${t.sub}</div>
          </div>
          <div class="lb-done">✓ Gespielt</div>
        </div>`;
      tilesEl.appendChild(el);
      tileEls[t.id] = el;
    });
    stage.appendChild(root);
  }

  function setVisible(on) {
    if (!root) return;
    root.classList.toggle('hidden', !on);
    if (stageEl) stageEl.classList.toggle('lobby-on', !!on);
    if (!on) lastKey = ''; // beim nächsten Einblenden wieder animieren
  }

  function render(state) {
    if (!root) return;
    const s = state.settings || {};
    const lobby = state.lobby || { phase: 'select', ts: 0, played: [] };
    const tiles = (state.home && state.home.tiles) || [];

    root.style.setProperty('--lb-a', hexToRgbTriplet(s.primaryColor || '#6D5BFF'));
    root.style.setProperty('--lb-b', hexToRgbTriplet(s.secondaryColor || '#FF4D8D'));

    // Logo (PNG aus den Einstellungen) oder Schriftzug
    const logoKey = s.logoImage ? 'img:' + s.logoImage.length + ':' + s.logoImage.slice(-24) : 'word:' + (s.logoText || '');
    if (logoBox.dataset.key !== logoKey) {
      logoBox.dataset.key = logoKey;
      logoBox.innerHTML = '';
      if (s.logoImage) { const img = document.createElement('img'); img.src = s.logoImage; img.alt = ''; logoBox.appendChild(img); }
      else { const w = document.createElement('div'); w.className = 'lb-word'; w.textContent = wordmark(s.logoText); logoBox.appendChild(w); }
    }

    // Kacheln: Bild, Titel, „gespielt“
    TILES.forEach(t => {
      const el = tileEls[t.id];
      const ht = tiles.find(x => x.id === t.id) || {};
      const spyTitle = t.id === 'spy' && state.games && state.games.seduction && state.games.seduction.title;
      el.querySelector('.lb-title').textContent = ht.title || (spyTitle && spyTitle !== 'SPY MASTER' ? spyTitle : '') || t.title;
      const img = el.querySelector('.lb-img');
      if (ht.imageVer && ht.hasImage !== false) {
        const url = `/media/home/${t.id}?v=${ht.imageVer}`;
        if (img.dataset.src !== url) { img.dataset.src = url; img.src = url; }
        img.hidden = false;
        img.style.objectPosition = `50% ${Number.isFinite(ht.focusY) ? ht.focusY : 50}%`;
      } else { img.hidden = true; img.removeAttribute('src'); delete img.dataset.src; }
      el.classList.toggle('is-played', (lobby.played || []).includes(t.id) && lobby.pick !== t.id);
      el.classList.toggle('is-pick', lobby.phase === 'picked' && lobby.pick === t.id);
    });

    // Ablauf nur neu starten, wenn sich Phase/Zeitpunkt geändert hat
    const key = lobby.phase + ':' + lobby.ts + ':' + (lobby.pick || '');
    if (key === lastKey) return;
    lastKey = key;
    const now = Date.now() + (typeof clockOffset === 'number' ? clockOffset : 0);
    const age = lobby.ts ? now - lobby.ts : Infinity;
    const pickTile = TILES.find(t => t.id === lobby.pick);

    root.classList.remove('is-intro', 'is-select', 'is-picked', 'skip-anim', 'no-switch');
    void root.offsetWidth; // Animationen sauber neu starten
    root.classList.add('is-' + lobby.phase);
    if (lobby.phase === 'picked' && pickTile && !pickTile.game) root.classList.add('no-switch');
    if (!(age < (REPLAY_MS[lobby.phase] || 0))) root.classList.add('skip-anim');
  }

  function wordmark(t) {
    const txt = String(t || 'Jackpot').trim();
    // „JACKPOT“ → „Jackpot“ (Groß/Klein wirkt edler); gemischte Schreibweise bleibt wie eingegeben
    return txt === txt.toUpperCase() ? txt.charAt(0) + txt.slice(1).toLowerCase() : txt;
  }

  window.LobbyOverlay = { mount, render, setVisible };
})();
