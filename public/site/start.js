// Jackpot — öffentliche Startseite (/): nächste Show mit Countdown, Charakter-Parade, Top 3 beider Ligen.
// Daten: /api/site (site.js), /api/state (Farben/Logo), /api/leaderboard (+ ?league=chat)
(function () {
  'use strict';
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = n => Number(n || 0).toLocaleString('de-DE');
  const MED = ['🥇', '🥈', '🥉'];
  let offset = 0, next = 0, timer = 0;

  function hexToRgb(h) { const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(h || ''); return m ? [1, 2, 3].map(i => parseInt(m[i], 16)).join(',') : null; }
  fetch('/api/state', { cache: 'no-store' }).then(r => r.json()).then(s => {
    const set = s.settings || {}, root = document.documentElement.style;
    if (set.primaryColor) { root.setProperty('--brand', set.primaryColor); const t = hexToRgb(set.primaryColor); if (t) root.setProperty('--brand-rgb', t); }
    if (set.secondaryColor) { root.setProperty('--accent', set.secondaryColor); const t = hexToRgb(set.secondaryColor); if (t) root.setProperty('--accent-rgb', t); }
    if (set.logoImage) { $('#stLogo').src = set.logoImage; $('#stLogo').classList.remove('hidden'); $('#stTitle').classList.add('hidden'); }
  }).catch(() => {});

  JackpotSite.get().then(d => {
    const s = d.site || {};
    offset = (d.now || Date.now()) - Date.now();
    $('#stTitle').textContent = s.showTitle || 'Jackpot';
    document.title = (s.showTitle || 'Jackpot') + ' — Die interaktive Gameshow auf Twitch';
    $('#stTag').textContent = s.tagline || '';
    $('#stSched').textContent = s.schedule || '';
    if (s.links && s.links.twitch) { $('#stTwitch').href = s.links.twitch; $('#stTwitch').classList.remove('hidden'); }
    next = s.nextShow ? Date.parse(s.nextShow) : 0;
    tick(); clearInterval(timer); timer = setInterval(tick, 1000);
  });

  function tick() {
    const now = Date.now() + offset;
    if (!next) { $('#stWhen').textContent = 'Wird bald angekündigt'; $('#stCount').innerHTML = ''; return; }
    const d = new Date(next);
    $('#stWhen').textContent = d.toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' }) + ' · ' + d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) + ' Uhr';
    const left = next - now;
    if (left <= 0) {
      $('#stCount').innerHTML = left > -4 * 3600e3 ? `<div class="st-live"><i></i>Die Show läuft gerade!</div>` : '';
      if (left <= -4 * 3600e3) $('#stWhen').textContent = 'Nächster Termin wird bald angekündigt';
      return;
    }
    const s = Math.floor(left / 1000), parts = [[Math.floor(s / 86400), 'Tage'], [Math.floor(s % 86400 / 3600), 'Std'], [Math.floor(s % 3600 / 60), 'Min'], [s % 60, 'Sek']];
    $('#stCount').innerHTML = parts.map(([v, l]) => `<div><b>${String(v).padStart(2, '0')}</b><span>${l}</span></div>`).join('');
  }

  // Charakter-Parade: zufällige Figuren im Start-Outfit
  const parade = $('#stParade');
  for (let i = 0; i < 6; i++) {
    const c = document.createElement('canvas'); c.width = 128; c.height = 128; c.style.setProperty('--d', (i * 0.35) + 's');
    JackpotRender.draw(c, JackpotCatalog.randomCharacter([], false)); parade.appendChild(c);
  }
  parade.addEventListener('click', () => parade.querySelectorAll('canvas').forEach(c => JackpotRender.draw(c, JackpotCatalog.randomCharacter([], false))));

  function top(el, rows, chat) {
    rows = rows.filter(r => r.points || r.games).slice(0, 3);
    el.innerHTML = rows.length ? rows.map((r, i) => `<li><span class="m">${MED[i]}</span><span class="av" style="--pc:${esc(r.color)}">${r.avatar ? `<img src="${esc(r.avatar)}" alt="">` : `<b>${esc((r.name || '?')[0].toUpperCase())}</b>`}</span><span class="n">${esc(r.name)}</span><span class="p">${num(r.points)}</span></li>`).join('')
      : `<li class="empty">${chat ? 'Noch keine Chat-Punkte in dieser Season – spiel beim nächsten Stream mit!' : 'Noch keine Spiele in dieser Season.'}</li>`;
  }
  Promise.all([fetch('/api/leaderboard').then(r => r.json()), fetch('/api/leaderboard?league=chat').then(r => r.json())]).then(([a, b]) => {
    top($('#stTopShow'), a.rows || [], false); top($('#stTopChat'), b.rows || [], true);
    $('#stSeason1').textContent = $('#stSeason2').textContent = a.season ? '· ' + a.season.name : '';
  }).catch(() => {});
})();
