// Jackpot — öffentliche Zuschauerseite: setzt Navigation oben + Fußzeile (Impressum/Datenschutz) auf jede öffentliche Seite
// und stellt die Website-Einstellungen bereit: JackpotSite.get() → Promise<{ site, now }>  (GET /api/site)
(function () {
  'use strict';
  const NAV = [['/', 'Start'], ['/leaderboard', 'Leaderboard'], ['/spiele', 'Spiele'], ['/mitmachen', 'Mitmachen', 'cta']];
  let cache = null;
  function get() { return cache || (cache = fetch('/api/site', { cache: 'no-store' }).then(r => r.json()).catch(() => ({ site: null, now: Date.now() }))); }
  window.JackpotSite = { get };

  const here = location.pathname.replace(/\.html$/, '').replace(/\/$/, '') || '/';
  const nav = document.createElement('nav');
  nav.className = 'site-nav';
  nav.innerHTML = `<a class="site-brand" href="/"><img class="hidden" alt=""><span>Jackpot</span></a>` +
    NAV.map(([href, label, cls]) => `<a class="nl${cls ? ' ' + cls : ''}${(href === '/' ? here === '/' || here === '/start' : here.startsWith(href)) ? ' is-on' : ''}" href="${href}">${label}</a>`).join('');
  document.body.insertBefore(nav, document.body.firstChild);
  const foot = document.createElement('footer');
  foot.className = 'site-foot';
  foot.innerHTML = '<span>© <span class="sf-y"></span> <span class="sf-n">Jackpot</span></span><a href="/impressum">Impressum</a><a href="/datenschutz">Datenschutz</a><span class="sf-links"></span>';
  document.body.appendChild(foot);
  foot.querySelector('.sf-y').textContent = new Date().getFullYear();

  get().then(d => {
    const s = d && d.site; if (!s) return;
    nav.querySelector('.site-brand span').textContent = s.showTitle || 'Jackpot';
    foot.querySelector('.sf-n').textContent = s.showTitle || 'Jackpot';
    const L = s.links || {}, names = { twitch: 'Twitch', tiktok: 'TikTok', youtube: 'YouTube', instagram: 'Instagram', discord: 'Discord' };
    foot.querySelector('.sf-links').innerHTML = Object.keys(names).filter(k => L[k]).map(k => `<a href="${L[k]}" target="_blank" rel="noopener">${names[k]}</a>`).join(' · ');
  });
  // Logo aus der Show
  fetch('/api/state', { cache: 'no-store' }).then(r => r.json()).then(st => {
    const logo = st && st.settings && st.settings.logoImage;
    if (logo) { const img = nav.querySelector('.site-brand img'); img.src = logo; img.classList.remove('hidden'); nav.querySelector('.site-brand span').classList.add('hidden'); }
  }).catch(() => {});
})();
