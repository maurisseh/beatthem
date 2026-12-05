// Jackpot — Impressum / Datenschutz: füllt die Felder aus Admin → Website (GET /api/site) in die Seite.
(function () {
  'use strict';
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  JackpotSite.get().then(d => {
    const s = d.site || {}, I = s.impressum || {};
    const missing = !I.name || !I.street || !I.city || !I.email;
    document.querySelectorAll('[data-f]').forEach(el => {
      const k = el.dataset.f;
      const v = k === 'address' ? [I.name, I.street, I.city, I.country].filter(Boolean).map(esc).join('<br>')
        : k === 'contact' ? [I.email && `E-Mail: <a href="mailto:${esc(I.email)}">${esc(I.email)}</a>`, I.phone && `Telefon: ${esc(I.phone)}`].filter(Boolean).join('<br>')
        : k === 'privacy' ? esc(s.privacyContact || I.email || '')
        : k === 'title' ? esc(s.showTitle || 'Jackpot')
        : k === 'extra' ? esc(I.extra || '').replace(/\n/g, '<br>')
        : esc(I[k] || '');
      el.innerHTML = v;
    });
    const w = document.getElementById('legalMissing');
    if (w) w.classList.toggle('hidden', !missing);
  });
})();
