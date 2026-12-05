// Jackpot — öffentliche Seite /mitmachen: Charakter bauen + als Kandidat bewerben (ohne Login).
// Server: GET /api/creator (Testmodus „alle Items frei“?), POST /api/apply { twitch, discord, text, consent, website, character, png }
(function () {
  'use strict';
  const $ = s => document.querySelector(s);
  const DRAFT = 'jackpotCharacterDraft';
  let creator = null;

  function hexToRgb(hex) { const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex || ''); return m ? [1, 2, 3].map(i => parseInt(m[i], 16)).join(',') : null; }
  async function loadTheme() {
    try {
      const s = await (await fetch('/api/state', { cache: 'no-store' })).json();
      const set = s.settings || {}, root = document.documentElement.style;
      if (set.primaryColor) { root.setProperty('--brand', set.primaryColor); const t = hexToRgb(set.primaryColor); if (t) root.setProperty('--brand-rgb', t); }
      if (set.secondaryColor) { root.setProperty('--accent', set.secondaryColor); const t = hexToRgb(set.secondaryColor); if (t) root.setProperty('--accent-rgb', t); }
      if (set.logoImage) { $('#mmLogo').src = set.logoImage; $('#mmLogo').classList.remove('hidden'); $('#mmTitle').classList.add('hidden'); }
      if (s.meta && s.meta.name) { $('#mmTitle').textContent = s.meta.name; document.title = s.meta.name + ' — Mitmachen'; }
    } catch (e) { /* Standardfarben */ }
  }

  function step(n) {
    [1, 2, 3].forEach(i => $('#mmStep' + i).classList.toggle('hidden', i !== n));
    document.querySelectorAll('.mm-steps li').forEach(li => { const s = +li.dataset.step; li.classList.toggle('is-on', s === n); li.classList.toggle('is-done', s < n); });
    if (n === 2) JackpotRender.draw($('#mmMini'), creator.get());
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function start() {
    let unlockAll = false;
    try { unlockAll = !!(await (await fetch('/api/creator', { cache: 'no-store' })).json()).unlockAll; } catch (e) { /* Standard */ }
    let draft = null;
    try { draft = JSON.parse(localStorage.getItem(DRAFT) || 'null'); } catch (e) { /* kein Entwurf */ }
    creator = JackpotCreator.mount($('#mmCreator'), {
      character: draft || JackpotCatalog.randomCharacter([], false),
      unlockAll,
      onChange: ch => { try { localStorage.setItem(DRAFT, JSON.stringify(ch)); } catch (e) { /* egal */ } }
    });
  }

  $('#mmNext').addEventListener('click', () => step(2));
  $('#mmBack').addEventListener('click', () => step(1));
  $('#mmAgain').addEventListener('click', () => { $('#mmForm').reset(); $('#mmCount').textContent = '0'; step(1); });
  $('#mmForm').text.addEventListener('input', e => { $('#mmCount').textContent = e.target.value.length; });

  $('#mmForm').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target, err = $('#mmErr');
    const show = msg => { err.textContent = msg; err.classList.remove('hidden'); };
    err.classList.add('hidden');
    const twitch = f.twitch.value.trim().replace(/^@/, '');
    if (!/^[A-Za-z0-9_]{3,25}$/.test(twitch)) return show('Bitte gib deinen Twitch-Namen an (nur Buchstaben, Zahlen und _).');
    if (f.text.value.trim().length < 10) return show('Schreib bitte ein paar Sätze, warum du mitmachen willst (mind. 10 Zeichen).');
    if (!f.consent.checked) return show('Bitte bestätige, dass wir deine Angaben speichern dürfen.');
    const btn = $('#mmSend'); btn.disabled = true; btn.textContent = 'Wird gesendet …';
    try {
      const ch = creator.get();
      const r = await fetch('/api/apply', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ twitch, discord: f.discord.value.trim(), text: f.text.value.trim(), consent: true, website: f.website.value, character: ch, png: creator.png() })
      });
      const out = await r.json().catch(() => ({}));
      if (!r.ok || !out.ok) { show(out.error || 'Das hat nicht geklappt – bitte später nochmal versuchen.'); return; }
      $('#mmName').textContent = twitch;
      JackpotRender.draw($('#mmDone'), ch);
      step(3);
    } catch (x) { show('Server nicht erreichbar – bitte später nochmal versuchen.'); }
    finally { btn.disabled = false; btn.textContent = '🎰 Bewerbung abschicken'; }
  });

  loadTheme();
  start();
})();
