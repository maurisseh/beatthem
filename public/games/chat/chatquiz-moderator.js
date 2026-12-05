// Jackpot — Chat-Quiz im Quiz-Moderator (Tab „Spielbrett“)
// Zeigt bei offener Frage: Countdown des Chat-Fensters, Anzahl Antworten, danach alle Antworten (mit Text, Zeit, Punkten).
// Knöpfe: Fenster neu starten / schließen, Runde nicht werten, Chat-Quiz an/aus, neues Chat-Spiel.
// Daten: SSE „chatquiz“ (öffentlich) + GET /api/chatquiz (Login, mit Antworttexten). Server: server-chatquiz.js
const ChatQuizMod = (() => {
  let pub = null, detail = null, detailFor = '', tick = 0, twitchCfg = null, twitchStatus = null;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const now = () => Date.now() + (typeof clockOffset === 'number' ? clockOffset : 0);
  const sec = ms => (ms / 1000).toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' s';
  const headers = () => ({ 'Content-Type': 'application/json', 'x-auth-token': localStorage.getItem('modToken') || '' });

  function attach(es) {
    if (!es || !es.addEventListener) return;
    es.addEventListener('chatquiz', e => {
      try { pub = JSON.parse(e.data); } catch (err) { return; }
      const r = pub.round;
      if (r && r.phase === 'done' && detailFor !== r.id + '|' + r.count + '|' + r.void) loadDetail(); else paint();
    });
    es.addEventListener('twitch', e => { try { const d = JSON.parse(e.data); twitchCfg = d.config; twitchStatus = d.status; paint(); } catch (err) { /* egal */ } });
  }

  async function loadDetail() {
    try {
      const r = await fetch('/api/chatquiz', { headers: headers(), cache: 'no-store' });
      if (!r.ok) return;
      detail = await r.json();
      detailFor = detail.round ? detail.round.id + '|' + detail.round.count + '|' + detail.round.void : '';
    } catch (e) { /* offline */ }
    paint();
  }
  async function act(type, payload) {
    try {
      const r = await fetch('/api/chatquiz', { method: 'POST', headers: headers(), body: JSON.stringify({ type, payload: payload || {} }) });
      const out = await r.json();
      if (!out.ok) { alert(out.error || 'Fehler'); return; }
      detail = out; paint();
    } catch (e) { alert('Server nicht erreichbar'); }
  }
  async function setEnabled(on) {
    try {
      await fetch('/api/twitch', { method: 'POST', headers: headers(), body: JSON.stringify({ type: 'CONFIG', payload: { games: { quiz: { enabled: on } } } }) });
    } catch (e) { alert('Server nicht erreichbar'); }
  }

  // Zeile über dem Brett
  function toolsHtml() {
    const on = pub && pub.on;
    const conn = twitchStatus && twitchStatus.state === 'connected';
    const g = pub && pub.game;
    return `<span class="cqm-tools">💬 Chat-Quiz:
      <label class="cqm-switch"><input type="checkbox" ${on ? 'checked' : ''} onchange="ChatQuizMod.setEnabled(this.checked)"> ${on ? 'an' : 'aus'}</label>
      ${on ? (conn ? `<span class="cqm-ok">● Chat verbunden</span>` : `<span class="cqm-warn">● Chat nicht verbunden – <a href="/admin.html#twitch" target="_blank">Admin ↗</a></span>`) : ''}
      ${g && g.participants ? `<span>${g.participants} Zuschauer · ${g.rounds} ${g.rounds === 1 ? 'Runde' : 'Runden'}</span>` : ''}
      ${g ? `<button class="cqm-link" type="button" onclick="if(confirm('Neues Chat-Spiel beginnen? Die bisherigen Chat-Punkte bleiben in der Chat-Liga, gezählt wird ab jetzt neu.')) ChatQuizMod.act('NEW_GAME')">neues Chat-Spiel</button>` : ''}
    </span>`;
  }

  // Bereich in der offenen Frage
  function paint() {
    const tools = document.querySelector('#board-tools .cqm-tools');
    if (tools && !tools.contains(document.activeElement)) tools.outerHTML = toolsHtml();
    const el = document.getElementById('mod-cq');
    clearInterval(tick); tick = 0;
    if (!el) return;
    const r = pub && pub.round;
    const q = typeof lastState !== 'undefined' && lastState && lastState.games.jeopardy.activeQuestion;
    if (!pub || !pub.on) { el.innerHTML = `<div class="cqm"><b>💬 Chat-Quiz ist aus.</b> <button class="btn-secondary cqm-btn" onclick="ChatQuizMod.setEnabled(true)">Einschalten</button> <span class="hint">(gilt ab der nächsten geöffneten Frage)</span></div>`; return; }
    if (!r || !q || r.qId !== q.qId) { el.innerHTML = `<div class="cqm"><b>💬 Chat-Quiz</b> <span class="hint">Für diese Frage läuft kein Chat-Fenster.</span> <button class="btn-secondary cqm-btn" onclick="ChatQuizMod.act('RESTART')">▶ Chat-Fenster starten</button></div>`; return; }
    if (r.phase === 'off') { el.innerHTML = `<div class="cqm cqm-warnbox"><b>💬 Kein Chat-Fenster:</b> Für diese Frage ist keine Antwort hinterlegt – der Chat kann nicht ausgewertet werden.</div>`; return; }
    const draw = () => {
      let head;
      if (r.phase === 'open') {
        const startIn = r.openedAt + r.delayMs - now();
        const left = r.cutAt ? 0 : Math.max(0, r.openedAt + r.delayMs + r.windowMs - now());
        head = startIn > 0 ? `⏳ Zuschauer sehen die Frage in ${Math.ceil(startIn / 1000)} s (Stream-Verzögerung)`
          : left > 0 ? `<span class="cqm-live">● läuft</span> noch <b>${Math.ceil(left / 1000)} s</b>`
          : '⏳ Auswertung …';
        head += ` · <b>${r.count}</b> ${r.count === 1 ? 'Antwort' : 'Antworten'}`;
      } else head = `✔ ausgewertet · <b>${r.count}</b> ${r.count === 1 ? 'Antwort' : 'Antworten'}, <b>${r.correct}</b> richtig${r.void ? ' · <span class="cqm-warn">wird nicht gewertet</span>' : ''}`;
      const d = detail && detail.round && detail.round.id === r.id ? detail : null;
      el.innerHTML = `<div class="cqm${r.void ? ' is-void' : ''}">
        <div class="cqm-head"><b>💬 Chat</b> ${head}</div>
        ${d && d.solution ? `<div class="hint">Gewertete Lösung(en): ${d.solution.map(esc).join(' · ')}</div>` : ''}
        ${r.phase === 'done' && d && d.answers ? (d.answers.length ? `<ol class="cqm-list">${d.answers.map(a => `
          <li class="${a.correct ? 'ok' : 'no'}"><span class="n" style="color:${esc(a.color || '#fff')}">${esc(a.name)}</span><span class="t">${esc(a.text)}</span><span class="ms">${sec(a.ms)}</span><span class="p">${a.correct ? '+' + a.points : '✘'}</span></li>`).join('')}</ol>` : '<div class="hint">Keine Antworten im Fenster.</div>') : ''}
        <div class="cqm-btns">
          ${r.phase === 'open' ? `<button class="btn-secondary cqm-btn" onclick="ChatQuizMod.act('STOP')">⏹ Fenster jetzt schließen</button>` : ''}
          <button class="btn-secondary cqm-btn" onclick="if(confirm('Chat-Fenster für diese Frage neu starten? Bisherige Chat-Antworten dieser Frage verfallen.')) ChatQuizMod.act('RESTART')">↻ Neu starten</button>
          ${r.phase === 'done' && r.count ? `<button class="btn-secondary cqm-btn" onclick="ChatQuizMod.act('VOID_ROUND',{void:${!r.void}})">${r.void ? '✓ Wieder werten' : '🚫 Nicht werten'}</button>` : ''}
        </div>
      </div>`;
    };
    draw();
    if (r.phase === 'open') tick = setInterval(draw, 250);
  }

  return { attach, paint, toolsHtml, act, setEnabled, loadDetail };
})();
if (typeof window !== 'undefined') window.ChatQuizMod = ChatQuizMod;
