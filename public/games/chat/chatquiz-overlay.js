// Jackpot — Chat-Quiz im Overlay (Modul)
//   #cqPanel  oben rechts: „💬 Chat · noch 12 s“ + Balken + Anzahl Antworten; nach dem Fenster die 3 schnellsten richtigen (mit Zeit)
//   #cqEnd    während der Gewinner-Animation: Chat-Champions (Top 5 der Show) + Rekorde (schnellste Antwort, meiste richtige, Teilnehmer)
// Daten: SSE-Ereignis „chatquiz“ (server-chatquiz.js) auf derselben Leitung wie der State. Uhr: clockOffset aus client.js.
const ChatQuizOverlay = (() => {
  let panel = null, end = null, stageEl = null, data = null, state = null, tick = 0;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const now = () => Date.now() + (typeof clockOffset === 'number' ? clockOffset : 0);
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

  function mount(el) {
    stageEl = el;
    panel = document.createElement('div'); panel.id = 'cqPanel';
    end = document.createElement('div'); end.id = 'cqEnd';
    el.append(panel, end);
  }
  function attach(es) {
    if (!es || !es.addEventListener) return;
    es.addEventListener('chatquiz', e => { try { data = JSON.parse(e.data); draw(); } catch (err) { /* ignorieren */ } });
  }
  // bei jedem neuen State (aus overlay.js)
  function render(s) { state = s; draw(); }

  function visibleRound() {
    if (!data || !data.round || !state) return null;
    const jp = state.games && state.games.jeopardy;
    const r = data.round;
    if (state.activeGame === 'lobby' || state.activeGame === 'spy') return null;
    if (!jp || !jp.activeQuestion || jp.activeQuestion.qId !== r.qId || r.phase === 'off' || r.void) return null;
    return r;
  }

  function draw() {
    if (!panel) return;
    const r = visibleRound();
    panel.classList.toggle('is-on', !!r);
    stageEl.classList.toggle('cq-on', !!r);
    clearInterval(tick); tick = 0;
    if (r) {
      if (r.phase === 'open') { paintOpen(r); tick = setInterval(() => paintOpen(r), 200); }
      else paintDone(r);
    }
    drawEnd();
  }

  function paintOpen(r) {
    const left = r.cutAt ? 0 : Math.max(0, r.openedAt + r.windowMs - now());
    const p = r.windowMs ? left / r.windowMs : 0;
    const n = r.count;
    panel.classList.toggle('is-low', left > 0 && left <= 5000);
    const html = `<div class="cq-head"><span class="cq-ico">💬</span>Chat${left > 0 ? `<span class="cq-state">noch ${Math.ceil(left / 1000)} s</span>` : '<span class="cq-state">⏳ Auswertung …</span>'}</div>
      <div class="cq-bar"><i style="--p:${p.toFixed(3)}"></i></div>
      <div class="cq-sub">${left > 0 ? 'Schreib deine Antwort in den Chat! · ' : ''}${n} ${n === 1 ? 'Antwort' : 'Antworten'}</div>`;
    if (panel._h !== html) { panel.innerHTML = html; panel._h = html; }
  }

  function paintDone(r) {
    panel.classList.remove('is-low');
    const html = `<div class="cq-head"><span class="cq-ico">💬</span>Chat<span class="cq-state">${r.count} ${r.count === 1 ? 'Antwort' : 'Antworten'}</span></div>
      ${r.top.length ? `<ol class="cq-top">${r.top.map((x, i) => `<li style="--i:${i}; --uc:${readable(x.color)}"><span class="cq-medal">${MEDALS[i]}</span><span class="cq-name">${esc(x.name)}</span><span class="cq-ms">${sec(x.ms)}</span><span class="cq-pts">+${x.points}</span></li>`).join('')}</ol>
        ${r.correct > 3 ? `<div class="cq-sub">+ ${r.correct - 3} weitere richtig</div>` : ''}`
      : `<div class="cq-none">${r.count ? 'Niemand im Chat lag richtig.' : 'Keine Antworten aus dem Chat.'}</div>`}`;
    if (panel._h !== html) { panel.innerHTML = html; panel._h = html; }
  }

  // Spielende: nur während der Gewinner-Animation des Quiz, wenn der Chat mitgespielt hat
  function drawEnd() {
    const g = data && data.game;
    const jp = state && state.games && state.games.jeopardy;
    const on = !!(g && g.participants && jp && jp.winnerShown && state.activeGame !== 'lobby' && state.activeGame !== 'spy');
    if (on) {
      const html = `
        <div class="cqe-card cqe-left">
          <h3>💬 Chat-Champions</h3>
          <ol>${g.top5.map((x, i) => `<li style="--uc:${readable(x.color)}"><span class="r">${MEDALS[i] || i + 1 + '.'}</span><span class="n">${esc(x.name)}</span><span class="p">${x.points} <small>Pkt</small></span></li>`).join('')}</ol>
        </div>
        <div class="cqe-card cqe-right"><h3>📊 Chat-Rekorde</h3><div class="cqe-stats">
          ${g.fastest ? `<div class="cqe-stat"><span class="i">⚡</span><span class="t"><span>Schnellste Antwort · ${sec(g.fastest.ms)}</span><b style="color:${readable(g.fastest.color)}">${esc(g.fastest.name)}</b></span></div>` : ''}
          ${g.mostCorrect ? `<div class="cqe-stat"><span class="i">🎯</span><span class="t"><span>Meiste richtige · ${g.mostCorrect.correct} von ${g.rounds}</span><b style="color:${readable(g.mostCorrect.color)}">${esc(g.mostCorrect.name)}</b></span></div>` : ''}
          <div class="cqe-stat"><span class="i">👥</span><span class="t"><span>Haben mitgespielt</span><b>${g.participants} ${g.participants === 1 ? 'Zuschauer' : 'Zuschauer'}</b></span></div>
        </div></div>`;
      if (end._h !== html) { end.innerHTML = html; end._h = html; }
    }
    end.classList.toggle('is-on', on);
  }

  return { mount, attach, render };
})();

if (typeof window !== 'undefined') window.ChatQuizOverlay = ChatQuizOverlay;
