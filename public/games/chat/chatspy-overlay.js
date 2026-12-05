// Jackpot — Spy Master: Chat-Voting im Overlay (Modul)
//   #csPanel  Mitte unten (über der Facecam): „🗳 Chat-Voting · Schreib !1–!6“ + Stimmenzahl; nach der Auflösung: richtig/gesamt + Top 3
//   .cs-pct   unter jeder Karte (nach der Auflösung): Prozent der Stimmen, Lügen rot
//   #csEnd    Endstand: Chat-Champions + „Bester Lügen-Detektor“
// Daten: SSE „chatspy“ (server-chatspy.js). Karten-Nummern 1–6 kommen aus spy-overlay.js.
const ChatSpyOverlay = (() => {
  let panel = null, end = null, data = null, state = null, stage = null;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const sec = ms => (ms / 1000).toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' s';
  const MEDALS = ['🥇', '🥈', '🥉'];
  function readable(hex) {
    const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex || '');
    if (!m) return '#fff';
    let [r, g, b] = [1, 2, 3].map(i => parseInt(m[i], 16));
    const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    if (lum < 0.45) { const k = (0.45 - lum) / 0.45 * 0.75 + 0.2; r += (255 - r) * k; g += (255 - g) * k; b += (255 - b) * k; }
    return `rgb(${Math.round(r)},${Math.round(g)},${Math.round(b)})`;
  }

  function mount(stageEl) {
    stage = stageEl;
    panel = document.createElement('div'); panel.id = 'csPanel';
    end = document.createElement('div'); end.id = 'csEnd';
    stageEl.append(panel, end);
  }
  function attach(es) {
    if (!es || !es.addEventListener) return;
    es.addEventListener('chatspy', e => { try { data = JSON.parse(e.data); draw(); } catch (err) { /* ignorieren */ } });
  }
  function render(s) { state = s; draw(); }

  function cardsEls() {
    const out = [];
    ['left', 'right'].forEach(side => document.querySelectorAll(`#spy #side-${side} .card`).forEach(c => out.push(c)));
    return out;
  }

  function draw() {
    if (!panel || !state) return;
    const g = state.games && state.games.seduction;
    const spyOn = state.activeGame === 'spy' && g && g.version === 2;
    const r = data && data.round;
    const show = !!(spyOn && r && !r.void && r.round === g.round && ['play', 'roundEnd'].includes(g.phase));
    panel.classList.toggle('is-on', show);
    if (show) {
      let html;
      if (r.phase === 'open') html = `<div class="cs-k"><span class="cs-live"></span>CHAT-VOTING</div><div class="cs-big">Welche Karte lügt? <code>!1</code>–<code>!6</code></div><div class="cs-sub">${r.count} ${r.count === 1 ? 'Stimme' : 'Stimmen'}</div>`;
      else if (r.phase === 'closed') html = `<div class="cs-k">CHAT-VOTING</div><div class="cs-big">Voting geschlossen</div><div class="cs-sub">${r.count} ${r.count === 1 ? 'Stimme' : 'Stimmen'} – Auflösung folgt</div>`;
      else html = `<div class="cs-k">CHAT-VOTING</div><div class="cs-big">${r.correct} von ${r.count} richtig</div>
        ${r.top && r.top.length ? `<ol class="cs-top">${r.top.map((x, i) => `<li style="--uc:${readable(x.color)}"><span>${MEDALS[i]}</span><span>${esc(x.name)}</span><span>+${x.points}</span></li>`).join('')}</ol>` : `<div class="cs-sub">${r.count ? 'Niemand hat die Lüge erkannt.' : 'Keine Stimmen.'}</div>`}`;
      if (panel._h !== html) { panel.innerHTML = html; panel._h = html; }
    }
    // Prozente unter den Karten
    const done = show && r.phase === 'done' && Array.isArray(r.pct);
    cardsEls().forEach((c, i) => {
      let b = c.querySelector('.cs-pct');
      if (!b) { b = document.createElement('div'); b.className = 'cs-pct'; c.appendChild(b); }
      if (done) {
        const lie = (r.lies || []).includes(i), html = `<i style="--p:${r.pct[i]}"></i><span>${r.pct[i]} %</span><small>${r.dist[i]}</small>`;
        if (b._h !== html) { b.innerHTML = html; b._h = html; }
        b.classList.toggle('lie', lie);
      }
      b.classList.toggle('is-on', !!done);
    });
    // Endstand
    const gm = data && data.game;
    const endOn = !!(spyOn && g.phase === 'final' && gm && gm.participants);
    if (endOn) {
      const html = `
        <div class="cqe-card cqe-left"><h3>💬 Chat-Champions</h3>
          <ol>${gm.top5.map((x, i) => `<li style="--uc:${readable(x.color)}"><span class="r">${MEDALS[i] || i + 1 + '.'}</span><span class="n">${esc(x.name)}</span><span class="p">${x.points} <small>Pkt</small></span></li>`).join('')}</ol></div>
        <div class="cqe-card cqe-right"><h3>🕵️ Lügen-Detektoren</h3><div class="cqe-stats">
          ${gm.best ? `<div class="cqe-stat"><span class="i">🔍</span><span class="t"><span>Bester Lügen-Detektor · ${gm.best.correct} von ${gm.best.of} Runden</span><b style="color:${readable(gm.best.color)}">${esc(gm.best.name)}</b></span></div>` : ''}
          ${gm.fastest ? `<div class="cqe-stat"><span class="i">⚡</span><span class="t"><span>Schnellste richtige Stimme · ${sec(gm.fastest.ms)}</span><b style="color:${readable(gm.fastest.color)}">${esc(gm.fastest.name)}</b></span></div>` : ''}
          <div class="cqe-stat"><span class="i">👥</span><span class="t"><span>Haben mitgestimmt</span><b>${gm.participants} Zuschauer</b></span></div>
        </div></div>`;
      if (end._h !== html) { end.innerHTML = html; end._h = html; }
    }
    end.classList.toggle('is-on', endOn);
    if (stage) stage.classList.toggle('cs-final', endOn); // Chat-Box macht beim Endstand Platz
  }
  return { mount, attach, render };
})();
if (typeof window !== 'undefined') window.ChatSpyOverlay = ChatSpyOverlay;
