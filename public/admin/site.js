// Jackpot — Admin-Tab „🌐 Website“: Einstellungen der öffentlichen Zuschauerseite (GET/POST /api/site, server-site.js)
(function () {
  'use strict';
  let root = null, site = null;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const H = () => ({ 'Content-Type': 'application/json', 'x-auth-token': localStorage.getItem('modToken') || '' });
  function toast(msg, err) {
    let t = document.getElementById('rsToast');
    if (!t) { t = document.createElement('div'); t.id = 'rsToast'; t.className = 'toast'; document.body.appendChild(t); }
    t.textContent = msg; t.classList.toggle('is-err', !!err); t.classList.remove('hidden');
    clearTimeout(t._h); t._h = setTimeout(() => t.classList.add('hidden'), 2600);
  }
  // ISO → Wert für <input type="datetime-local"> (lokale Zeit)
  function toLocal(iso) { if (!iso) return ''; const d = new Date(iso); const p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; }

  async function load() {
    try { site = (await (await fetch('/api/site', { cache: 'no-store' })).json()).site; render(); } catch (e) { toast('Server nicht erreichbar', true); }
  }
  async function save(patch, msg) {
    try {
      const r = await fetch('/api/site', { method: 'POST', headers: H(), body: JSON.stringify({ payload: patch }) });
      if (r.status === 401) { if (window.JackpotAdminAuthLost) window.JackpotAdminAuthLost(); return; }
      const out = await r.json(); if (!out.ok) return toast(out.error || 'Fehler', true);
      site = out.site; toast(msg || 'Gespeichert'); render();
    } catch (e) { toast('Server nicht erreichbar', true); }
  }
  const f = (label, key, val, opts) => `<label class="ws-f">${label}${opts && opts.area ? `<textarea class="rs-input" data-k="${key}" rows="3" maxlength="${opts.max || 400}">${esc(val)}</textarea>`
    : `<input class="rs-input" data-k="${key}" value="${esc(val)}" type="${(opts && opts.type) || 'text'}" ${opts && opts.ph ? `placeholder="${esc(opts.ph)}"` : ''}>`}</label>`;

  function render() {
    if (!root || !site) return;
    const I = site.impressum, L = site.links;
    const okImp = I.name && I.street && I.city && I.email;
    root.innerHTML = `
      <div class="rs-grid">
        <section class="rs-card">
          <div class="rs-head"><h2>📅 Nächste Show</h2><a class="glass-btn" href="/" target="_blank" rel="noopener">Startseite ansehen ↗</a></div>
          <label class="ws-f">Datum & Uhrzeit<input class="rs-input" type="datetime-local" data-k="nextShow" value="${toLocal(site.nextShow)}"></label>
          <div class="rs-row"><button class="glass-btn" type="button" data-do="clear-next">Termin entfernen („wird angekündigt“)</button></div>
          ${f('Wiederkehrend (Text unter dem Countdown)', 'schedule', site.schedule, { ph: 'z. B. Jeden Freitag ab 20 Uhr' })}
          ${f('Name der Show', 'showTitle', site.showTitle)}
          ${f('Untertitel', 'tagline', site.tagline, { area: true, max: 200 })}
          <p class="rs-sub">Die Startseite zeigt einen Countdown bis zum Termin und bis 4 Stunden danach „Die Show läuft gerade!“.</p>
        </section>
        <section class="rs-card">
          <h2>🔗 Links</h2>
          ${f('Twitch', 'links.twitch', L.twitch, { ph: 'https://twitch.tv/deinkanal' })}
          ${f('TikTok', 'links.tiktok', L.tiktok, { ph: 'https://www.tiktok.com/@…' })}
          ${f('YouTube', 'links.youtube', L.youtube, { ph: 'https://youtube.com/@…' })}
          ${f('Instagram', 'links.instagram', L.instagram, { ph: 'https://instagram.com/…' })}
          ${f('Discord-Einladung', 'links.discord', L.discord, { ph: 'https://discord.gg/…' })}
          <p class="rs-sub">Erscheinen in der Fußzeile; Twitch zusätzlich als großer Knopf auf der Startseite. Nur vollständige Adressen mit https://.</p>
        </section>
      </div>
      <section class="rs-card">
        <div class="rs-head"><h2>⚖️ Impressum & Datenschutz</h2>
          ${okImp ? '<span class="rs-tag ok">✓ vollständig</span>' : '<span class="rs-tag warn">Pflichtangaben fehlen</span>'}
          <a class="glass-btn" href="/impressum" target="_blank" rel="noopener">Impressum ↗</a><a class="glass-btn" href="/datenschutz" target="_blank" rel="noopener">Datenschutz ↗</a></div>
        <div class="ws-grid">
          ${f('Vor- und Nachname *', 'impressum.name', I.name)}
          ${f('Straße + Hausnummer *', 'impressum.street', I.street)}
          ${f('PLZ + Ort *', 'impressum.city', I.city)}
          ${f('Land', 'impressum.country', I.country)}
          ${f('E-Mail *', 'impressum.email', I.email, { type: 'email' })}
          ${f('Telefon (optional)', 'impressum.phone', I.phone)}
          ${f('E-Mail für Datenschutz-Anfragen (leer = obige)', 'privacyContact', site.privacyContact)}
          ${f('Zusatz (optional, z. B. „Kein Gewerbe“)', 'impressum.extra', I.extra, { area: true })}
        </div>
        <p class="rs-sub">Wer in Deutschland eine Website mit regelmäßigem Inhalt betreibt, braucht ein Impressum mit <b>ladungsfähiger Anschrift</b> (kein Postfach).
          Statt der Privatadresse geht auch ein Impressums-/Anschriftenservice. Die Datenschutzerklärung ist auf das zugeschnitten, was Jackpot tatsächlich macht
          (Chat-Liga, Bewerbungen, keine Tracker, Schriften lokal) – lass sie im Zweifel kurz prüfen, das hier ist keine Rechtsberatung.</p>
      </section>`;
  }

  function onChange(e) {
    const k = e.target.dataset.k; if (!k) return;
    let v = e.target.value;
    if (k === 'nextShow') v = v ? new Date(v).toISOString() : '';
    const [a, b] = k.split('.');
    save(b ? { [a]: { [b]: v } } : { [a]: v });
  }

  window.JackpotSiteAdmin = {
    open(el) {
      if (root !== el) { root = el; root.addEventListener('change', onChange); root.addEventListener('click', e => { if (e.target.closest('[data-do=clear-next]')) save({ nextShow: '' }, 'Termin entfernt'); }); }
      load();
    },
    close() {}
  };
})();
