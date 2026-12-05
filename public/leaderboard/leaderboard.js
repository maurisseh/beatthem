// Jackpot — öffentliches Leaderboard (/leaderboard.html), ohne Login.
// Zwei Wertungen pro Season: „Kandidaten“ (Spieler in der Show) und „Chat-Liga“ (Twitch-Zuschauer).
// Daten: GET /api/leaderboard?season=<id>&league=show|chat, GET /api/leaderboard/player/<id>, GET /api/leaderboard/chatter/<twitchId>
// Adresse merkt sich alles: #s0 · #s0/chat · #s0/p/<spielerId> · #s0/chat/c/<twitchId> · #chat (= Chat-Liga, aktuelle Season)
(function () {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (n) => Number(n || 0).toLocaleString('de-DE');
  const day = (ts) => new Date(ts).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
  const medal = (r) => (r === 1 ? '🥇' : r === 2 ? '🥈' : r === 3 ? '🥉' : '');
  let seasonId = '', league = 'show', data = null, open = null, lastJson = '', animated = '';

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
  // Klick-Ziel einer Zeile: Kandidat → Profil; Chatter → Profil, falls verknüpft, sonst Zuschauer-Ansicht
  function target(r) {
    if (league !== 'chat') return `data-open="p" data-id="${esc(r.id)}"`;
    return r.rosterId ? `data-open="p" data-id="${esc(r.rosterId)}"` : `data-open="c" data-id="${esc(r.twitchId)}"`;
  }
  const gamesTxt = (n) => `${n} ${n === 1 ? 'Spiel' : 'Spiele'}`;

  async function load() {
    try {
      const q = new URLSearchParams();
      if (seasonId) q.set('season', seasonId);
      if (league === 'chat') q.set('league', 'chat');
      const r = await fetch('/api/leaderboard' + (q.toString() ? '?' + q : ''), { cache: 'no-store' });
      const txt = await r.text();
      const d = JSON.parse(txt);
      if (!d.ok) return;
      if (txt === lastJson) return; // nichts geändert -> nicht neu zeichnen (Podest-Animation bleibt ruhig)
      lastJson = txt; data = d;
      seasonId = data.season.id;
      setHash();
      render();
    } catch (e) { $('#lbMeta').textContent = 'Server nicht erreichbar.'; }
  }

  function render() {
    const chat = league === 'chat';
    document.body.classList.toggle('lb-chat', chat);
    document.querySelectorAll('[data-league]').forEach(b => b.classList.toggle('is-active', b.dataset.league === league));
    $('#lbSeasons').innerHTML = data.seasons.slice().reverse().map(s =>
      `<button type="button" class="lb-season${s.id === seasonId ? ' is-active' : ''}" data-season="${esc(s.id)}">${esc(s.name)}${s.current ? ' <i>live</i>' : ''}</button>`).join('');
    const cur = data.seasons.find(s => s.id === seasonId) || {};
    const rows = data.rows.filter(r => r.games || r.points);
    $('#lbMeta').textContent = chat
      ? `${rows.length} ${rows.length === 1 ? 'Zuschauer' : 'Zuschauer'} mit Punkten · ${gamesTxt(data.games)} · seit ${cur.startedAt ? day(cur.startedAt) : '–'}${cur.endedAt ? ' bis ' + day(cur.endedAt) : ''}`
      : `${gamesTxt(data.games)} · seit ${cur.startedAt ? day(cur.startedAt) : '–'}${cur.endedAt ? ' bis ' + day(cur.endedAt) : ''}`;

    $('#lbEmpty').textContent = chat ? 'In dieser Season hat der Chat noch keine Punkte gesammelt.' : 'In dieser Season wurde noch nichts gespielt.';
    $('#lbEmpty').classList.toggle('hidden', rows.length > 0);
    $('#lbChatInfo').classList.toggle('hidden', !chat);
    const top = rows.slice(0, 3);
    const order = [top[1], top[0], top[2]]; // Podest: 2 – 1 – 3
    // Einflug-Animation nur beim ersten Anzeigen einer Season/Wertung, nicht bei jedem Live-Update
    const animKey = seasonId + '|' + league;
    $('#lbPodium').classList.toggle('lb-anim', animated !== animKey);
    animated = animKey;
    $('#lbPodium').innerHTML = top.length ? order.map((r, i) => r ? `
      <button type="button" class="lb-pod p${r.rank}" ${target(r)} style="--pc:${esc(r.color)}; --d:${[1, 0, 2][i] * 0.12}s">
        <span class="lb-medal">${medal(r.rank) || '#' + r.rank}</span>
        ${avatar(r, 'xl')}
        <span class="lb-pname">${esc(r.name)}</span>
        <span class="lb-ppts">${num(r.points)}<small> Pkt</small></span>
        <span class="lb-pstep"><span>${r.rank}</span></span>
      </button>` : '<span class="lb-pod-empty"></span>').join('') : '';

    $('#lbList').innerHTML = rows.slice(3).map(r => `
      <li><button type="button" class="lb-row" ${target(r)} style="--pc:${esc(r.color)}">
        <span class="lb-rank">${r.rank}</span>
        ${avatar(r)}
        <span class="lb-name">${esc(r.name)}${chat && r.rosterId ? ' <i class="lb-cand" title="Auch Kandidat">🎤</i>' : ''}</span>
        <span class="lb-small">${gamesTxt(r.games)}${r.wins ? ' · ' + r.wins + ' 🏆' : ''}</span>
        <span class="lb-pts">${num(r.points)}</span>
      </button></li>`).join('');

    $('#lbRecent').innerHTML = data.recent.length ? data.recent.map(g => {
      const es = g.entries.slice().sort((a, b) => a.place - b.place);
      const shown = es.slice(0, 6), more = es.length - shown.length;
      const manual = g.game === 'manual';
      return `<li>
        <div class="lb-rh"><span class="lb-game g-${esc(g.game)}">${esc(g.label)}</span><span class="lb-date">${day(g.ts)}</span></div>
        <div class="lb-re">${shown.map(e => `<span class="${e.place === 1 && !manual ? 'win' : ''}">${e.place === 1 && !manual && es.length > 1 ? '👑 ' : ''}${esc(e.name)} <b>${e.points > 0 && manual ? '+' : ''}${num(e.points)}</b></span>`).join('')}${more > 0 ? `<span class="lb-more">+${more} weitere</span>` : ''}</div>
      </li>`;
    }).join('') : '<li class="lb-none">Noch keine Spiele.</li>';
  }

  // ---------- Profil (Kandidat und/oder Zuschauer) ----------
  function block(total, seasons, history, labels) {
    return `
      <div class="lbp-stats">
        <div><b>${num(total.points)}</b><span>Punkte gesamt</span></div>
        <div><b>${total.games}</b><span>${labels.games}</span></div>
        <div><b>${total.wins}</b><span>${labels.wins}</span></div>
        <div><b>${total.best == null ? '–' : num(total.best)}</b><span>${labels.best}</span></div>
      </div>
      <h3>Seasons</h3>
      <ul class="lbp-seasons">${seasons.slice().reverse().map(s => `
        <li><span>${esc(s.name)}${s.current ? ' <i>live</i>' : ''}</span><span>${s.rank ? '#' + s.rank : '–'}</span><span>${num(s.points)} Pkt</span><span>${s.games} Sp.</span></li>`).join('')}
      </ul>
      <h3>Verlauf</h3>
      ${history.length ? `<ul class="lbp-hist">${history.map(h => `
        <li><span class="lb-game g-${esc(h.game)}">${esc(h.label)}</span><span class="lb-date">${day(h.ts)}</span>
        <span class="lbp-place">${h.game === 'manual' ? esc(h.note || '') : h.place + '. von ' + h.of}</span><b>${h.points > 0 && h.game === 'manual' ? '+' : ''}${num(h.points)}</b></li>`).join('')}</ul>`
        : '<p class="lb-none">Noch keine Spiele.</p>'}`;
  }

  async function openProfile(kind, id) {
    open = { kind, id };
    setHash();
    $('#lbProfile').innerHTML = '<p class="lb-loading">Lädt …</p>';
    $('#lbDlg').classList.remove('hidden');
    try {
      const url = kind === 'c' ? '/api/leaderboard/chatter/' : '/api/leaderboard/player/';
      const d = await (await fetch(url + encodeURIComponent(id), { cache: 'no-store' })).json();
      if (!d.ok) { $('#lbProfile').innerHTML = '<p>Nicht gefunden.</p>'; return; }
      const p = d.player;
      const isChatter = d.kind === 'chatter';
      const tw = p.login ? `<a class="lbp-tw" href="https://twitch.tv/${esc(p.login)}" target="_blank" rel="noopener">💬 ${esc(p.login)}</a>` : '';
      const chatLabels = { games: 'Chat-Spiele', wins: 'Runden-Siege', best: 'Beste Runde' };
      $('#lbProfile').innerHTML = `
        <div class="lbp-top" style="--pc:${esc(p.color)}">
          ${avatar(p, 'xl')}
          <div><h2 id="lbpName">${esc(p.name)}</h2>
            <p>${isChatter ? 'Zuschauer · im Chat seit ' + day(p.createdAt) : 'dabei seit ' + day(p.createdAt)}${tw ? ' · ' + tw : ''}</p></div>
        </div>
        ${isChatter ? '' : `${d.chat ? '<h3 class="lbp-sec">🎤 Als Kandidat</h3>' : ''}${block(d.total, d.seasons, d.history, { games: 'Spiele', wins: 'Siege', best: 'Bestes Spiel' })}`}
        ${d.chat ? `<h3 class="lbp-sec">💬 Chat-Liga</h3>${block(d.chat.total, d.chat.seasons, d.chat.history, chatLabels)}` : ''}`;
    } catch (e) { $('#lbProfile').innerHTML = '<p>Server nicht erreichbar.</p>'; }
  }
  function closeProfile() { open = null; $('#lbDlg').classList.add('hidden'); setHash(); }

  function setHash() {
    const h = '#' + seasonId + (league === 'chat' ? '/chat' : '') + (open ? `/${open.kind}/${open.id}` : '');
    if (location.hash !== h && history.replaceState) history.replaceState(null, '', h);
  }
  function readHash() {
    const parts = location.hash.replace(/^#/, '').split('/').filter(Boolean);
    let i = 0;
    if (parts[i] && parts[i] !== 'chat' && /^[A-Za-z0-9-]+$/.test(parts[i])) seasonId = parts[i++];
    if (parts[i] === 'chat') { league = 'chat'; i++; }
    if ((parts[i] === 'p' || parts[i] === 'c') && /^[A-Za-z0-9-]+$/.test(parts[i + 1] || '')) openProfile(parts[i], parts[i + 1]);
  }

  // ---------- Bedienung ----------
  document.addEventListener('click', (e) => {
    const s = e.target.closest('[data-season]');
    if (s) { seasonId = s.dataset.season; setHash(); load(); return; }
    const l = e.target.closest('[data-league]');
    if (l) { if (league !== l.dataset.league) { league = l.dataset.league; lastJson = ''; setHash(); load(); } return; }
    const p = e.target.closest('[data-open]');
    if (p) openProfile(p.dataset.open, p.dataset.id);
  });
  $('#lbClose').addEventListener('click', closeProfile);
  $('#lbDlg').addEventListener('click', (e) => { if (e.target.id === 'lbDlg') closeProfile(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && open) closeProfile(); });

  // Live: nach einem Spiel (oder einer Änderung im Admin) automatisch aktualisieren
  let t = 0;
  function live() {
    const es = new EventSource('/api/events');
    es.onmessage = () => { clearTimeout(t); t = setTimeout(load, 1500); };
  }
  setInterval(load, 60000); // falls Änderungen nur im Admin passieren (ohne Show-Update)

  // ---------- Start ----------
  readHash();
  loadTheme();
  load();
  live();
})();
