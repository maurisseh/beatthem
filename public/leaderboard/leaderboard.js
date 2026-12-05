// Jackpot — öffentliches Leaderboard (/leaderboard.html), ohne Login.
// Daten: GET /api/leaderboard?season=<id>, GET /api/leaderboard/player/<id>  (server-roster.js)
// Adresse merkt sich Season + Profil: /leaderboard.html#s0  bzw.  #s0/p/<spielerId>
(function () {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (n) => Number(n || 0).toLocaleString('de-DE');
  const day = (ts) => new Date(ts).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
  const medal = (r) => (r === 1 ? '🥇' : r === 2 ? '🥈' : r === 3 ? '🥉' : '');
  let seasonId = '', data = null, openId = '', lastJson = '', animated = '';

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
      if (set.logoImage) { $('#lbLogo').src = set.logoImage; $('#lbLogo').classList.remove('hidden'); $('#lbTitle').classList.add('hidden'); }
      if (s.meta && s.meta.name) { $('#lbTitle').textContent = s.meta.name; document.title = s.meta.name + ' — Leaderboard'; }
    } catch (e) { /* Standardfarben */ }
  }

  function avatar(p, cls) {
    return `<span class="lb-av ${cls || ''}" style="--pc:${esc(p.color)}">${p.avatar ? `<img src="${esc(p.avatar)}" alt="">` : `<b>${esc((p.name || '?').slice(0, 1).toUpperCase())}</b>`}</span>`;
  }

  async function load() {
    try {
      const r = await fetch('/api/leaderboard' + (seasonId ? '?season=' + encodeURIComponent(seasonId) : ''), { cache: 'no-store' });
      const txt = await r.text();
      const d = JSON.parse(txt);
      if (!d.ok) return;
      if (txt === lastJson) return; // nichts geändert -> nicht neu zeichnen (Podest-Animation bleibt ruhig)
      lastJson = txt; data = d;
      seasonId = data.season.id;
      render();
    } catch (e) { $('#lbMeta').textContent = 'Server nicht erreichbar.'; }
  }

  function render() {
    $('#lbSeasons').innerHTML = data.seasons.slice().reverse().map(s =>
      `<button type="button" class="lb-season${s.id === seasonId ? ' is-active' : ''}" data-season="${esc(s.id)}">${esc(s.name)}${s.current ? ' <i>live</i>' : ''}</button>`).join('');
    const cur = data.seasons.find(s => s.id === seasonId) || {};
    $('#lbMeta').textContent = `${data.games} ${data.games === 1 ? 'Spiel' : 'Spiele'} · seit ${cur.startedAt ? day(cur.startedAt) : '–'}${cur.endedAt ? ' bis ' + day(cur.endedAt) : ''}`;

    const rows = data.rows.filter(r => r.games || r.points);
    $('#lbEmpty').classList.toggle('hidden', rows.length > 0);
    const top = rows.slice(0, 3);
    const order = [top[1], top[0], top[2]]; // Podest: 2 – 1 – 3
    // Einflug-Animation nur beim ersten Anzeigen einer Season, nicht bei jedem Live-Update
    $('#lbPodium').classList.toggle('lb-anim', animated !== seasonId);
    animated = seasonId;
    $('#lbPodium').innerHTML = top.length ? order.map((r, i) => r ? `
      <button type="button" class="lb-pod p${r.rank}" data-player="${esc(r.id)}" style="--pc:${esc(r.color)}; --d:${[1, 0, 2][i] * 0.12}s">
        <span class="lb-medal">${medal(r.rank) || '#' + r.rank}</span>
        ${avatar(r, 'xl')}
        <span class="lb-pname">${esc(r.name)}</span>
        <span class="lb-ppts">${num(r.points)}<small> Pkt</small></span>
        <span class="lb-pstep"><span>${r.rank}</span></span>
      </button>` : '<span class="lb-pod-empty"></span>').join('') : '';

    $('#lbList').innerHTML = rows.slice(3).map(r => `
      <li><button type="button" class="lb-row" data-player="${esc(r.id)}" style="--pc:${esc(r.color)}">
        <span class="lb-rank">${r.rank}</span>
        ${avatar(r)}
        <span class="lb-name">${esc(r.name)}</span>
        <span class="lb-small">${r.games} ${r.games === 1 ? 'Spiel' : 'Spiele'}${r.wins ? ' · ' + r.wins + ' 🏆' : ''}</span>
        <span class="lb-pts">${num(r.points)}</span>
      </button></li>`).join('');

    $('#lbRecent').innerHTML = data.recent.length ? data.recent.map(g => {
      const es = g.entries.slice().sort((a, b) => a.place - b.place);
      return `<li>
        <div class="lb-rh"><span class="lb-game g-${esc(g.game)}">${esc(g.label)}</span><span class="lb-date">${day(g.ts)}</span></div>
        <div class="lb-re">${es.map(e => `<span class="${e.place === 1 && g.game !== 'manual' ? 'win' : ''}">${e.place === 1 && g.game !== 'manual' && es.length > 1 ? '👑 ' : ''}${esc(e.name)} <b>${e.points > 0 && g.game === 'manual' ? '+' : ''}${num(e.points)}</b></span>`).join('')}</div>
      </li>`;
    }).join('') : '<li class="lb-none">Noch keine Spiele.</li>';
  }

  // ---------- Profil ----------
  async function openProfile(id) {
    openId = id;
    setHash();
    $('#lbProfile').innerHTML = '<p class="lb-loading">Lädt …</p>';
    $('#lbDlg').classList.remove('hidden');
    try {
      const d = await (await fetch('/api/leaderboard/player/' + encodeURIComponent(id), { cache: 'no-store' })).json();
      if (!d.ok) { $('#lbProfile').innerHTML = '<p>Spieler nicht gefunden.</p>'; return; }
      const p = d.player;
      $('#lbProfile').innerHTML = `
        <div class="lbp-top" style="--pc:${esc(p.color)}">
          ${avatar(p, 'xl')}
          <div><h2 id="lbpName">${esc(p.name)}</h2><p>dabei seit ${day(p.createdAt)}</p></div>
        </div>
        <div class="lbp-stats">
          <div><b>${num(d.total.points)}</b><span>Punkte gesamt</span></div>
          <div><b>${d.total.games}</b><span>Spiele</span></div>
          <div><b>${d.total.wins}</b><span>Siege</span></div>
          <div><b>${d.total.best == null ? '–' : num(d.total.best)}</b><span>Bestes Spiel</span></div>
        </div>
        <h3>Seasons</h3>
        <ul class="lbp-seasons">${d.seasons.slice().reverse().map(s => `
          <li><span>${esc(s.name)}${s.current ? ' <i>live</i>' : ''}</span><span>${s.rank ? '#' + s.rank : '–'}</span><span>${num(s.points)} Pkt</span><span>${s.games} Sp.</span></li>`).join('')}
        </ul>
        <h3>Verlauf</h3>
        ${d.history.length ? `<ul class="lbp-hist">${d.history.map(h => `
          <li><span class="lb-game g-${esc(h.game)}">${esc(h.label)}</span><span class="lb-date">${day(h.ts)}</span>
          <span class="lbp-place">${h.game === 'manual' ? esc(h.note || '') : h.place + '. von ' + h.of}</span><b>${h.points > 0 && h.game === 'manual' ? '+' : ''}${num(h.points)}</b></li>`).join('')}</ul>`
          : '<p class="lb-none">Noch keine Spiele.</p>'}`;
    } catch (e) { $('#lbProfile').innerHTML = '<p>Server nicht erreichbar.</p>'; }
  }
  function closeProfile() { openId = ''; $('#lbDlg').classList.add('hidden'); setHash(); }

  function setHash() {
    const h = '#' + seasonId + (openId ? '/p/' + openId : '');
    if (location.hash !== h && history.replaceState) history.replaceState(null, '', h);
  }

  // ---------- Bedienung ----------
  document.addEventListener('click', (e) => {
    const s = e.target.closest('[data-season]');
    if (s) { seasonId = s.dataset.season; setHash(); load(); return; }
    const p = e.target.closest('[data-player]');
    if (p) openProfile(p.dataset.player);
  });
  $('#lbClose').addEventListener('click', closeProfile);
  $('#lbDlg').addEventListener('click', (e) => { if (e.target.id === 'lbDlg') closeProfile(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && openId) closeProfile(); });

  // Live: nach einem Spiel (oder einer Änderung im Admin) automatisch aktualisieren
  let t = 0;
  function live() {
    const es = new EventSource('/api/events');
    es.onmessage = () => { clearTimeout(t); t = setTimeout(load, 1500); };
  }
  setInterval(load, 60000); // falls Änderungen nur im Admin passieren (ohne Show-Update)

  // ---------- Start ----------
  const m = /^#([A-Za-z0-9-]+)(?:\/p\/([A-Za-z0-9-]+))?/.exec(location.hash);
  if (m) { seasonId = m[1]; if (m[2]) openProfile(m[2]); }
  loadTheme();
  load();
  live();
})();
