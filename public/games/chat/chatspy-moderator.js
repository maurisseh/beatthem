// Jackpot — Spy Master Live-Steuerung: kleines Feld „Chat-Voting“ (unten rechts eingeblendet).
// Zeigt Status + Stimmen, Knöpfe: Voting schließen, Runde nicht werten, Chat-Voting an/aus, neues Chat-Spiel.
// Daten: SSE „chatspy“ + „twitch“, POST /api/chatspy, POST /api/twitch (CONFIG). Server: server-chatspy.js
(function () {
  'use strict';
  const token = () => localStorage.getItem('modToken') || '';
  const H = () => ({ 'Content-Type': 'application/json', 'x-auth-token': token() });
  let data = null, tw = null, box = null, collapsed = localStorage.getItem('csModCollapsed') === '1';

  function el() {
    if (box) return box;
    box = document.createElement('div'); box.id = 'csMod';
    box.innerHTML = '<style>#csMod{position:fixed;right:14px;bottom:14px;z-index:90;width:300px;padding:12px 14px;border-radius:18px;color:#fff;font:14px Inter,system-ui,sans-serif;background:linear-gradient(160deg,rgba(40,30,90,.96),rgba(14,12,34,.96));box-shadow:0 0 0 1px rgba(145,70,255,.5),0 18px 40px -14px #000}#csMod b.t{display:flex;justify-content:space-between;align-items:center;cursor:pointer}#csMod .row{display:flex;gap:6px;flex-wrap:wrap;margin-top:8px}#csMod button{border:0;border-radius:999px;padding:6px 10px;font:inherit;font-size:12px;font-weight:700;cursor:pointer;background:rgba(255,255,255,.14);color:#fff}#csMod button.p{background:#ff4d8d}#csMod .s{margin-top:6px;color:rgba(235,238,255,.8);line-height:1.4}#csMod .ok{color:#7ff0a0}#csMod .warn{color:#ffc874}#csMod.c .body{display:none}#csMod .pct{display:grid;grid-template-columns:repeat(6,1fr);gap:4px;margin-top:6px;text-align:center;font-size:11px}#csMod .pct span{padding:3px 0;border-radius:6px;background:rgba(255,255,255,.08)}#csMod .pct span.l{background:rgba(255,90,79,.45)}</style><div class="in"></div>';
    document.body.appendChild(box);
    box.addEventListener('click', async e => {
      const b = e.target.closest('[data-a]'); if (!b) return;
      const a = b.dataset.a;
      if (a === 'toggle') { collapsed = !collapsed; localStorage.setItem('csModCollapsed', collapsed ? '1' : '0'); paint(); return; }
      if (a === 'on' || a === 'off') { await fetch('/api/twitch', { method: 'POST', headers: H(), body: JSON.stringify({ type: 'CONFIG', payload: { games: { spy: { enabled: a === 'on' } } } }) }); return; }
      if (a === 'NEW_GAME' && !confirm('Neues Chat-Voting-Spiel beginnen? Bisherige Punkte bleiben in der Chat-Liga.')) return;
      const payload = a === 'VOID' ? { void: !(data.round && data.round.void) } : {};
      const r = await fetch('/api/chatspy', { method: 'POST', headers: H(), body: JSON.stringify({ type: a === 'VOID' ? 'VOID_ROUND' : a, payload }) });
      const out = await r.json().catch(() => ({})); if (!out.ok && out.error) alert(out.error);
    });
    return box;
  }

  function paint() {
    const b = el(), r = data && data.round, on = data && data.on, conn = tw && tw.status && tw.status.state === 'connected';
    b.classList.toggle('c', collapsed);
    let st = '';
    if (!on) st = 'Chat-Voting ist <b>aus</b>.';
    else if (!r) st = 'Startet automatisch, sobald alle 6 Karten aufgedeckt sind. Chat stimmt mit <b>!1–!6</b> ab.';
    else if (r.phase === 'open') st = `<span style="color:#ff5c7a">●</span> läuft – <b>${r.count}</b> Stimmen. Schließt beim ersten Buzzer.`;
    else if (r.phase === 'closed') st = `Geschlossen – <b>${r.count}</b> Stimmen. Auswertung nach der Auflösung.`;
    else st = `Runde ${r.round + 1}: <b>${r.correct}</b> von <b>${r.count}</b> richtig${r.void ? ' · <span class="warn">wird nicht gewertet</span>' : ''}`
      + (r.pct ? `<div class="pct">${r.pct.map((p, i) => `<span class="${(r.lies || []).includes(i) ? 'l' : ''}">!${i + 1}<br>${p}%</span>`).join('')}</div>` : '');
    const g = data && data.game;
    b.querySelector('.in').innerHTML = `<b class="t" data-a="toggle">🗳 Chat-Voting <span>${collapsed ? '▸' : '▾'}</span></b>
      <div class="body">
        <div class="s">${on ? (conn ? '<span class="ok">● Chat verbunden</span>' : '<span class="warn">● Chat nicht verbunden</span> – <a href="/admin.html#twitch" target="_blank" style="color:inherit">Admin</a>') : ''}</div>
        <div class="s">${st}</div>
        ${g && g.participants ? `<div class="s">Dieses Spiel: ${g.participants} Zuschauer · ${g.rounds} Runden</div>` : ''}
        <div class="row">
          ${on && r && r.phase === 'open' ? '<button class="p" data-a="CLOSE">⏹ Voting schließen</button>' : ''}
          ${on && r && r.phase === 'done' && r.count ? `<button data-a="VOID">${r.void ? '✓ Wieder werten' : '🚫 Nicht werten'}</button>` : ''}
          <button data-a="${on ? 'off' : 'on'}">${on ? 'Ausschalten' : 'Einschalten'}</button>
          ${g ? '<button data-a="NEW_GAME">Neues Chat-Spiel</button>' : ''}
        </div>
      </div>`;
  }

  function start() {
    if (!token()) return setTimeout(start, 2000); // erst nach dem Login
    const es = new EventSource('/api/events?t=' + encodeURIComponent(token()));
    es.addEventListener('chatspy', e => { try { data = JSON.parse(e.data); paint(); } catch (x) { /* egal */ } });
    es.addEventListener('twitch', e => { try { tw = JSON.parse(e.data); paint(); } catch (x) { /* egal */ } });
  }
  if (document.documentElement.classList.contains('embedded')) return; // nicht im Admin-iframe
  start();
})();
