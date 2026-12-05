// Jackpot — Admin-Tab „💬 Twitch-Chat“ (eigener Bereich, kein iframe)
// Kanal + Verbindungsstatus, Chat-Box im Overlay (Ecke, an/aus, Größe), Live-Vorschau, Chatter-Liste
// (sperren, löschen, mit Profil verknüpfen, Chat-Bonus). Nutzt die Optik von roster.css (.rs-*).
// Server: GET/POST /api/twitch (server-twitch.js), GET /api/roster/chatters + POST /api/roster (server-roster.js)
(function () {
  'use strict';
  const TOKEN_KEY = 'modToken';
  const STATE_TXT = {
    off: ['Aus', 'off'], connecting: ['Verbinde …', 'wait'], joining: ['Betrete Kanal …', 'wait'],
    connected: ['Verbunden', 'ok'], waiting: ['Getrennt – neuer Versuch läuft', 'warn'], error: ['Fehler', 'err']
  };
  // [Wert, Tooltip, kurze Beschriftung in der Mini-Bühne]
  const CORNERS = [['tl', 'oben links', 'oben'], ['tr', 'oben rechts', 'oben'], ['bl', 'links über den Avataren', 'über Avataren'], ['br', 'rechts über den Avataren', 'über Avataren'], ['blb', 'ganz unten links', 'ganz unten'], ['brb', 'ganz unten rechts', 'ganz unten']];
  const EMOTE_URL = id => `https://static-cdn.jtvnw.net/emoticons/v2/${encodeURIComponent(id)}/default/dark/1.0`;

  let root = null, info = null, chat = null, live = [], es = null, chatTimer = 0, tickTimer = 0;
  let filter = '', show = 'all', bound = false;
  // Optionen der eigenen OBS-Chat-Quelle (/chat.html) – nur in diesem Browser gemerkt, landen in der Adresse
  let obs = { style: 'box', size: 'm', max: 15, fade: 0 };
  try { obs = { ...obs, ...JSON.parse(localStorage.getItem('jackpotObsChat') || '{}') }; } catch (e) { /* Standard */ }
  function obsUrl() {
    return `${location.origin}/chat.html?style=${encodeURIComponent(obs.style)}&size=${encodeURIComponent(obs.size)}&max=${Number(obs.max) || 15}&fade=${Number(obs.fade) || 0}`;
  }

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (n) => Number(n || 0).toLocaleString('de-DE');
  function ago(ts) {
    if (!ts) return '–';
    const s = Math.round((Date.now() - ts) / 1000);
    if (s < 60) return 'gerade eben';
    if (s < 3600) return `vor ${Math.round(s / 60)} Min.`;
    if (s < 86400) return `vor ${Math.round(s / 3600)} Std.`;
    return new Date(ts).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit' });
  }
  // Dunkle Twitch-Farben auf dunklem Hintergrund lesbar machen
  function readable(hex) {
    const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex || '');
    if (!m) return '#c9c3ff';
    let [r, g, b] = [1, 2, 3].map(i => parseInt(m[i], 16));
    const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    if (lum < 0.45) { const k = (0.45 - lum) / 0.45 * 0.75 + 0.2; r += (255 - r) * k; g += (255 - g) * k; b += (255 - b) * k; }
    return `rgb(${Math.round(r)},${Math.round(g)},${Math.round(b)})`;
  }
  function headers() { return { 'Content-Type': 'application/json', 'x-auth-token': localStorage.getItem(TOKEN_KEY) || '' }; }
  function authLost() { if (typeof window.JackpotAdminAuthLost === 'function') window.JackpotAdminAuthLost(); }
  function toast(msg, err) {
    let t = document.getElementById('rsToast');
    if (!t) { t = document.createElement('div'); t.id = 'rsToast'; t.className = 'toast'; document.body.appendChild(t); }
    t.textContent = msg; t.classList.toggle('is-err', !!err); t.classList.remove('hidden');
    clearTimeout(t._h); t._h = setTimeout(() => t.classList.add('hidden'), 2600);
  }
  const typing = () => { const a = document.activeElement; return root && root.contains(a) && (a.tagName === 'INPUT' || a.tagName === 'SELECT'); };

  // ---------- Laden ----------
  async function loadInfo() {
    try {
      const d = await (await fetch('/api/twitch', { cache: 'no-store' })).json();
      info = { config: d.config, status: d.status };
      live = (d.recent || []).slice(-30);
    } catch (e) { toast('Server nicht erreichbar', true); }
  }
  async function loadChatters() {
    try {
      const r = await fetch('/api/roster/chatters', { headers: headers(), cache: 'no-store' });
      if (r.status === 401) return authLost();
      chat = await r.json();
    } catch (e) { toast('Server nicht erreichbar', true); }
  }
  async function loadAll() { await Promise.all([loadInfo(), loadChatters()]); render(); }

  async function twitchAct(type, payload, okMsg) {
    try {
      const r = await fetch('/api/twitch', { method: 'POST', headers: headers(), body: JSON.stringify({ type, payload }) });
      if (r.status === 401) { authLost(); return null; }
      const out = await r.json();
      if (!out.ok) { toast(out.error || 'Fehler', true); return null; }
      info = { config: out.config, status: out.status };
      if (okMsg) toast(okMsg);
      render();
      return out;
    } catch (e) { toast('Server nicht erreichbar', true); return null; }
  }
  async function rosterAct(type, payload, okMsg) {
    try {
      const r = await fetch('/api/roster', { method: 'POST', headers: headers(), body: JSON.stringify({ type, payload }) });
      if (r.status === 401) { authLost(); return null; }
      const out = await r.json();
      if (!out.ok) { toast(out.error || 'Fehler', true); return null; }
      if (okMsg) toast(okMsg);
      await loadChatters(); render();
      return out;
    } catch (e) { toast('Server nicht erreichbar', true); return null; }
  }

  // ---------- Rendering ----------
  function statusHtml() {
    const st = info.status || {}, c = info.config || {};
    const [txt, cls] = STATE_TXT[st.state] || [st.state, 'wait'];
    const detail = st.state === 'connected' ? `#${esc(c.channel)} · ${num(st.msgCount)} Nachrichten seit Start${st.lastMsgAt ? ' · letzte ' + ago(st.lastMsgAt) : ''}`
      : !c.channel ? 'Trag oben deinen Kanalnamen ein.'
      : !c.enabled ? 'Mitlesen ist ausgeschaltet.'
      : esc(st.error || '');
    return `<div class="tw-status tw-${cls}"><span class="tw-dot"></span><b>${txt}</b><span>${detail}</span></div>`;
  }

  function cornerPicker(o) {
    // Mini-Bühne 16:9 mit Facecam-Platz (unten Mitte) – zeigt, wo die Box sitzt
    return `<div class="tw-stage" aria-label="Ecke wählen">
      ${CORNERS.map(([k, label, short]) => `<button type="button" class="tw-corner tw-c-${k}${o.corner === k ? ' is-on' : ''}" data-do="corner" data-v="${k}" title="${label}" aria-label="${label}" aria-pressed="${o.corner === k}"><span>${short}</span></button>`).join('')}
      <span class="tw-cam" title="Deine Facecam – hier liegt die Chat-Box nie">Facecam</span>
    </div>`;
  }

  function liveHtml() {
    if (!live.length) return '<p class="rs-sub">Noch keine Nachrichten. Schreib selbst etwas in deinen Chat oder sende eine Testnachricht.</p>';
    return `<ul class="tw-live">${live.slice().reverse().map(m => `
      <li${m.test ? ' class="is-test"' : ''}>
        <span class="tw-lname" style="color:${readable(m.color)}">${esc(m.name)}</span>
        <span class="tw-ltext">${(m.parts && m.parts.length ? m.parts : [{ t: m.text }]).map(p => p.e ? `<img src="${EMOTE_URL(p.e)}" alt="${esc(p.n)}" title="${esc(p.n)}" onerror="this.replaceWith(this.alt)">` : esc(p.t)).join('')}</span>
        ${m.userId ? `<button class="rs-link danger" data-do="ban" data-id="${esc(m.userId)}" data-v="1" type="button" title="Chatter sperren (Bot/Cheater)">sperren</button>` : ''}
      </li>`).join('')}</ul>`;
  }

  function chattersHtml() {
    if (!chat) return '<p class="rs-sub">Lädt …</p>';
    const q = filter.trim().toLowerCase();
    const rows = chat.chatters.filter(c =>
      (show === 'all' || (show === 'banned' && c.banned) || (show === 'linked' && c.rosterId) || (show === 'points' && c.totalPoints)) &&
      (!q || c.name.toLowerCase().includes(q) || c.login.includes(q) || (c.rosterName || '').toLowerCase().includes(q)));
    const players = chat.players.filter(p => !p.archived);
    const counts = { all: chat.chatters.length, banned: chat.chatters.filter(c => c.banned).length, linked: chat.chatters.filter(c => c.rosterId).length };
    return `
      <div class="rs-head">
        <h2>Chatter <span class="rs-count">${counts.all}</span></h2>
        <select class="rs-input tw-show" data-do="show" aria-label="Filter">
          <option value="all"${show === 'all' ? ' selected' : ''}>Alle</option>
          <option value="points"${show === 'points' ? ' selected' : ''}>Mit Chat-Punkten</option>
          <option value="linked"${show === 'linked' ? ' selected' : ''}>Mit Profil (${counts.linked})</option>
          <option value="banned"${show === 'banned' ? ' selected' : ''}>Gesperrt (${counts.banned})</option>
        </select>
        <input id="twFilter" class="rs-input rs-search" placeholder="Suchen …" value="${esc(filter)}" aria-label="Chatter suchen">
      </div>
      <p class="rs-sub">Jeder, der im Chat schreibt, landet hier – gespeichert über seine <b>Twitch-ID</b> (Namensänderungen auf Twitch machen nichts kaputt).
        Bekannte Bots (Nightbot, StreamElements …) werden automatisch gesperrt. Gesperrte erscheinen nicht im Overlay und bekommen keine Chat-Punkte.</p>
      ${rows.length ? `<div class="tw-table" role="table">
        <div class="tw-tr tw-th" role="row"><span>Zuschauer</span><span>Nachr.</span><span>Zuletzt</span><span title="Chat-Liga: aktuelle Season / gesamt">Chat-Pkt.</span><span>Kandidaten-Profil</span><span></span></div>
        ${rows.slice(0, 300).map(c => `
        <div class="tw-tr${c.banned ? ' is-banned' : ''}" role="row">
          <span class="tw-who"><b style="color:${readable(c.color)}">${esc(c.name)}</b>${c.name.toLowerCase() !== c.login ? `<small>${esc(c.login)}</small>` : ''}
            ${c.banned ? `<span class="rs-tag warn">${c.bot ? 'Bot · gesperrt' : 'gesperrt'}</span>` : ''}</span>
          <span>${num(c.msgs)}</span>
          <span>${ago(c.lastSeen)}</span>
          <span><b>${num(c.seasonPoints)}</b>${c.totalPoints !== c.seasonPoints ? ` <small>/ ${num(c.totalPoints)}</small>` : ''}</span>
          <span><select class="rs-input rs-sel" data-do="link" data-id="${esc(c.id)}" aria-label="Mit Profil verknüpfen">
            <option value="">${c.rosterId ? '– Verknüpfung lösen –' : 'kein Profil'}</option>
            ${players.map(p => `<option value="${esc(p.id)}"${p.id === c.rosterId ? ' selected' : ''}${p.twitchId && p.twitchId !== c.id ? ' disabled' : ''}>${esc(p.name)}${p.twitchId && p.twitchId !== c.id ? ' (schon verknüpft)' : ''}</option>`).join('')}
          </select>${c.rosterId ? '' : ` <button class="rs-link" data-do="mkprofile" data-id="${esc(c.id)}" type="button" title="Als Kandidaten-Profil anlegen">＋ Profil</button>`}</span>
          <span class="tw-acts">
            <button class="rs-link" data-do="points" data-id="${esc(c.id)}" type="button" title="Chat-Bonus/Abzug">± Pkt.</button>
            <button class="rs-link${c.banned ? '' : ' danger'}" data-do="ban" data-id="${esc(c.id)}" data-v="${c.banned ? '' : '1'}" type="button">${c.banned ? 'entsperren' : 'sperren'}</button>
            <button class="rs-link danger" data-do="delete" data-id="${esc(c.id)}" type="button">löschen</button>
          </span>
        </div>`).join('')}
      </div>${rows.length > 300 ? `<p class="rs-sub">… und ${rows.length - 300} weitere (Suche benutzen).</p>` : ''}`
      : `<p class="rs-sub">${q || show !== 'all' ? 'Niemand gefunden.' : 'Noch niemand im Chat gesehen.'}</p>`}`;
  }

  function render() {
    if (!root || !info) return;
    const c = info.config, o = c.overlay;
    // Fokus/Cursor in Textfeldern behalten
    const a = document.activeElement, focusId = root.contains(a) ? a.id : '', pos = focusId && a.selectionStart;
    root.innerHTML = `
      ${chat && !chat.persistent ? `<div class="rs-warn">⚠️ <b>Keine dauerhafte Speicherung:</b> <code>DATA_DIR</code> ist nicht gesetzt – Chatter und Chat-Liga sind nach einem Render-Neustart weg (siehe Tab „Spieler &amp; Seasons“).</div>` : ''}
      <div class="rs-grid">
        <section class="rs-card">
          <div class="rs-kicker">Twitch-Kanal</div>
          <form id="twChannel" class="tw-chan">
            <span class="tw-prefix">twitch.tv/</span>
            <input id="twChanInput" class="rs-input" name="channel" value="${esc(c.channel)}" placeholder="deinkanal" autocomplete="off" spellcheck="false" aria-label="Kanalname">
            <button class="glass-btn primary" type="submit">Speichern</button>
          </form>
          ${statusHtml()}
          <div class="rs-row">
            <label class="rs-check"><input type="checkbox" data-do="enabled" ${c.enabled ? 'checked' : ''}> Chat mitlesen</label>
            <button class="glass-btn" data-do="reconnect" type="button" ${c.channel && c.enabled ? '' : 'disabled'}>↻ Neu verbinden</button>
          </div>
          <p class="rs-sub">Anonym und nur lesend – <b>kein Twitch-Login, kein API-Key</b>. Der Server verbindet sich nach einem Neustart oder
            Verbindungsabbruch automatisch wieder (1 s, 2 s, 4 s … max. 30 s).</p>
        </section>

        <section class="rs-card">
          <div class="rs-head"><h2>Chat im Overlay</h2>
            <label class="tw-switch"><input type="checkbox" data-do="ov-show" ${o.show ? 'checked' : ''}><span></span>${o.show ? 'an' : 'aus'}</label>
          </div>
          <div class="tw-ovgrid">
            ${cornerPicker(o)}
            <div class="tw-ovset">
              <label>Darstellung
                <select class="rs-input" data-do="ov-style">
                  <option value="bubbles"${o.style !== 'box' ? ' selected' : ''}>Einzelne Blasen</option>
                  <option value="box"${o.style === 'box' ? ' selected' : ''}>Ein Kasten</option>
                </select></label>
              <label>Größe
                <select class="rs-input" data-do="ov-size">
                  <option value="s"${o.size === 's' ? ' selected' : ''}>Klein</option>
                  <option value="m"${o.size === 'm' ? ' selected' : ''}>Mittel</option>
                  <option value="l"${o.size === 'l' ? ' selected' : ''}>Groß</option>
                </select></label>
              <label>Nachrichten: <b id="twMaxVal">${o.max}</b>
                <input type="range" min="3" max="12" step="1" value="${o.max}" data-do="ov-max"></label>
              <label>Ausblenden nach
                <select class="rs-input" data-do="ov-fade">
                  ${[[0, 'nie'], [20, '20 s'], [30, '30 s'], [60, '1 Min.'], [120, '2 Min.'], [300, '5 Min.']].map(([v, t]) => `<option value="${v}"${Number(o.fadeSec) === v ? ' selected' : ''}>${t}</option>`).join('')}
                </select></label>
            </div>
          </div>
          <div class="rs-row">
            <button class="glass-btn" data-do="test" type="button">💬 Testnachricht</button>
            <button class="glass-btn" data-do="clear" type="button">Box leeren</button>
            <a class="glass-btn" href="/overlay.html" target="_blank" rel="noopener">📺 Overlay ↗</a>
          </div>
          <p class="rs-sub">Die Box sitzt in der gewählten Ecke – <b>nie über deiner Facecam</b> (unten Mitte). „Über Avataren“ endet oberhalb der Spieler-Avatare,
            „ganz unten“ sitzt direkt in der Ecke (deckt bei 3–4 Spielern den äußeren Avatar teilweise ab). Während der Gewinner-Animation wird sie ausgeblendet.
            Gelöschte Nachrichten und Timeouts deiner Mods verschwinden auch im Overlay.</p>
        </section>

        <section class="rs-card">
          <div class="rs-head"><h2>Chat als eigene OBS-Quelle</h2></div>
          <p class="rs-sub">Nur der Chat, unabhängig vom Spiel-Overlay – z. B. für deine Just-Chatting-Szene oder als zweite Quelle, die du in OBS frei platzierst
            und skalierst. Größe in OBS z. B. <b>450 × 700</b>, Hintergrund ist durchsichtig.</p>
          <div class="tw-nums">
            <label>Darstellung <span><select class="rs-input tw-obs" data-k="style"><option value="box"${obs.style === 'box' ? ' selected' : ''}>Ein Kasten</option><option value="bubbles"${obs.style === 'bubbles' ? ' selected' : ''}>Einzelne Blasen</option></select></span></label>
            <label>Größe <span><select class="rs-input tw-obs" data-k="size"><option value="s"${obs.size === 's' ? ' selected' : ''}>Klein</option><option value="m"${obs.size === 'm' ? ' selected' : ''}>Mittel</option><option value="l"${obs.size === 'l' ? ' selected' : ''}>Groß</option></select></span></label>
            <label>Nachrichten <span><input class="rs-input tw-obs" data-k="max" type="number" min="3" max="30" value="${obs.max}"></span></label>
            <label>Ausblenden (s) <span><input class="rs-input tw-obs" data-k="fade" type="number" min="0" max="600" value="${obs.fade}"></span></label>
          </div>
          <div class="tw-url"><code id="twObsUrl">${esc(obsUrl())}</code></div>
          <div class="rs-row">
            <button class="glass-btn primary" data-do="obs-copy" type="button">📋 Adresse kopieren</button>
            <a class="glass-btn" href="${esc(obsUrl())}" target="_blank" rel="noopener">👁 Ansehen ↗</a>
          </div>
        </section>
      </div>

      <div class="rs-grid tw-grid2">
        <section class="rs-card">
          <div class="rs-head"><h2>Live-Chat</h2><span class="rs-sub">die letzten ${live.length} Nachrichten</span></div>
          ${liveHtml()}
        </section>
        <section class="rs-card tw-games">
          <div class="rs-head"><h2>Chat-Spiele</h2></div>
          <label class="tw-gamerow"><span><b>🎯 Quiz: Antworten im Chat</b><small>Zuschauer schreiben die Antwort in den Chat – 10 / 7 / 5 Punkte für die ersten drei richtigen, jede weitere richtige 3.</small></span>
            <span class="tw-switch"><input type="checkbox" data-do="g-quiz" ${c.games && c.games.quiz.enabled ? 'checked' : ''}><span></span></span></label>
          <div class="tw-nums">
            <label>Antwortfenster <span><input class="rs-input" type="number" min="5" max="120" step="1" value="${c.games ? c.games.quiz.windowSec : 15}" data-do="g-window"> s</span></label>
            <label>Stream-Verzögerung <span><input class="rs-input" type="number" min="0" max="30" step="0.5" value="${c.delaySec}" data-do="g-delay"> s</span></label>
          </div>
          <p class="rs-sub">Das Fenster startet erst, wenn die Frage im Stream bei den Zuschauern angekommen ist (Verzögerung). Richtwert: mit „Niedriger Latenz“
            in deinen Twitch-Stream-Einstellungen meist 2–4 s, sonst eher 5–10 s – am besten einmal selbst messen (Uhr ins Bild halten, im Stream vergleichen).
            Pro Zuschauer zählt nur die <b>erste</b> Nachricht. Kleine Tippfehler, Groß/Klein, Umlaute, Satzzeichen und Artikel sind egal;
            mehrere richtige Antworten trennst du bei der Frage mit <code>/</code> (z. B. <code>Rom / Roma</code>).</p>
          <label class="tw-gamerow"><span><b>🕵️ Spy Master: Chat-Voting</b><small>Karten sind 1–6 nummeriert (links 1–3, rechts 4–6). Der Chat schreibt <code>!1</code>…<code>!6</code> = „diese Karte lügt“.
            Offen ab dem Aufdecken bis zum ersten Buzzer. Richtig = 5 Punkte, die ersten drei richtigen +3/+2/+1.</small></span>
            <span class="tw-switch"><input type="checkbox" data-do="g-spy" ${c.games && c.games.spy && c.games.spy.enabled ? 'checked' : ''}><span></span></span></label>
        </section>
        <section class="rs-card tw-league">
          <div class="rs-kicker">Chat-Liga · ${esc(chat ? chat.seasonName : '')}</div>
          <p class="rs-sub">Zuschauer sammeln eigene Punkte – getrennt von den Kandidaten, pro Season. Punkte kommen aus den Chat-Spielen
            (Quiz-Antworten im Chat, Spy-Master-Voting) oder hier per <b>± Pkt.</b> in der Chatter-Liste.</p>
          <p class="rs-sub"><b>Ein Mensch = eine Twitch-ID:</b> Verknüpfst du einen Chatter mit einem Kandidaten-Profil, gehören seine Chat-Punkte zu diesem Profil
            (eigene Spalte „Chat-Liga“). Den Twitch-Namen kannst du auch direkt im Tab „Spieler &amp; Seasons“ beim Profil eintragen – noch bevor die Person chattet.</p>
          <div class="rs-row"><a class="glass-btn" href="/leaderboard.html#chat" target="_blank" rel="noopener">🏆 Chat-Liga ansehen ↗</a></div>
        </section>
      </div>

      <section class="rs-card">${chattersHtml()}</section>`;
    if (focusId) { const el = root.querySelector('#' + focusId); if (el) { el.focus(); try { el.setSelectionRange(pos, pos); } catch (e) { /* kein Textfeld */ } } }
  }

  // bei viel Chat nicht bei jeder Nachricht neu zeichnen
  let soon = 0;
  function renderSoon() { if (soon) return; soon = setTimeout(() => { soon = 0; if (!typing()) render(); }, 700); }

  // ---------- Bedienung ----------
  function setOverlay(patch) { return twitchAct('CONFIG', { overlay: patch }); }

  function onClick(e) {
    const el = e.target.closest('[data-do]');
    if (!el || el.tagName === 'INPUT' || el.tagName === 'SELECT') return;
    const d = el.dataset.do, id = el.dataset.id;
    const c = chat && chat.chatters.find(x => x.id === id);
    switch (d) {
      case 'corner': setOverlay({ corner: el.dataset.v }); break;
      case 'reconnect': twitchAct('RECONNECT', {}, 'Verbinde neu …'); break;
      case 'test': twitchAct('TEST', {}, 'Testnachricht im Overlay'); break;
      case 'clear': twitchAct('CLEAR', {}, 'Box geleert'); break;
      case 'obs-copy': {
        const url = obsUrl();
        (navigator.clipboard ? navigator.clipboard.writeText(url) : Promise.reject()).then(() => toast('Adresse kopiert – in OBS als Browserquelle einfügen'))
          .catch(() => { prompt('Adresse kopieren:', url); });
        break;
      }
      case 'ban': rosterAct('CHATTER_BAN', { twitchId: id, banned: !!el.dataset.v }, el.dataset.v ? 'Gesperrt' : 'Entsperrt').then(() => { if (el.dataset.v) { live = live.filter(m => m.userId !== id); render(); } }); break;
      case 'delete':
        if (confirm(`„${c ? c.name : id}“ löschen?\nAlle Chat-Punkte dieser Person werden entfernt. Schreibt sie wieder im Chat, taucht sie neu auf.\n(Für Bots/Cheater besser „sperren“.)`)) rosterAct('CHATTER_DELETE', { twitchId: id }, 'Gelöscht');
        break;
      case 'mkprofile': rosterAct('CHATTER_TO_PROFILE', { twitchId: id }, 'Profil angelegt – zu finden unter „Spieler & Seasons“'); break;
      case 'points': {
        const v = prompt(`Chat-Punkte für „${c ? c.name : id}“ buchen (aktuelle Season).\nZahl eingeben, z. B. 10 oder -5:`, '10');
        if (v === null) break;
        const pts = Math.round(Number(String(v).replace(',', '.')));
        if (!pts) { toast('Bitte eine Zahl ≠ 0 eingeben', true); break; }
        const note = prompt('Grund (optional):', '') || '';
        rosterAct('CHAT_POINTS', { twitchId: id, points: pts, note }, 'Gebucht');
        break;
      }
    }
  }

  function onChange(e) {
    const el = e.target, d = el.dataset.do;
    if (d === 'enabled') twitchAct('CONFIG', { enabled: el.checked }, el.checked ? 'Mitlesen an' : 'Mitlesen aus');
    else if (d === 'ov-show') setOverlay({ show: el.checked });
    else if (d === 'ov-size') setOverlay({ size: el.value });
    else if (d === 'ov-max') setOverlay({ max: Number(el.value) });
    else if (d === 'ov-fade') setOverlay({ fadeSec: Number(el.value) });
    else if (d === 'show') { show = el.value; render(); }
    else if (d === 'ov-style') setOverlay({ style: el.value });
    else if (el.classList.contains('tw-obs')) { obs[el.dataset.k] = el.value; try { localStorage.setItem('jackpotObsChat', JSON.stringify(obs)); } catch (e) { /* egal */ } render(); }
    else if (d === 'g-quiz') twitchAct('CONFIG', { games: { quiz: { enabled: el.checked } } }, el.checked ? 'Chat-Quiz an' : 'Chat-Quiz aus');
    else if (d === 'g-spy') twitchAct('CONFIG', { games: { spy: { enabled: el.checked } } }, el.checked ? 'Chat-Voting an' : 'Chat-Voting aus');
    else if (d === 'g-window') twitchAct('CONFIG', { games: { quiz: { windowSec: Number(el.value) } } }, 'Gespeichert');
    else if (d === 'g-delay') twitchAct('CONFIG', { delaySec: Number(String(el.value).replace(',', '.')) }, 'Gespeichert');
    else if (d === 'link') rosterAct('CHATTER_LINK', { twitchId: el.dataset.id, rosterId: el.value || null }, el.value ? 'Verknüpft' : 'Verknüpfung gelöst');
  }

  function bind() {
    if (bound) return; bound = true;
    root.addEventListener('click', onClick);
    root.addEventListener('change', onChange);
    root.addEventListener('input', (e) => {
      if (e.target.dataset.do === 'ov-max') { const v = root.querySelector('#twMaxVal'); if (v) v.textContent = e.target.value; }
      if (e.target.id !== 'twFilter') return;
      filter = e.target.value; render();
    });
    root.addEventListener('submit', (e) => {
      if (e.target.id !== 'twChannel') return;
      e.preventDefault();
      const v = new FormData(e.target).get('channel');
      twitchAct('CONFIG', { channel: v }, String(v).trim() ? 'Kanal gespeichert – verbinde …' : 'Kanal entfernt').then(out => { if (out) document.activeElement.blur(); });
    });
  }

  // Live: Status + neue Nachrichten über dieselbe SSE-Leitung wie alles andere
  function listen() {
    if (es) return;
    es = new EventSource('/api/events');
    es.addEventListener('twitch', (e) => {
      try {
        const d = JSON.parse(e.data);
        info = { config: d.config, status: d.status };
        if (Array.isArray(d.recent)) live = d.recent.slice(-30);
        if (!typing()) render();
      } catch (err) { /* ignorieren */ }
    });
    es.addEventListener('chat', (e) => {
      try {
        const d = JSON.parse(e.data);
        if (d.op === 'add') { live.push(d.msg); live = live.slice(-30); }
        else if (d.op === 'del') live = live.filter(m => !(d.ids || []).includes(m.id));
        else if (d.op === 'clear') live = d.userId ? live.filter(m => m.userId !== d.userId) : [];
        // Chatter-Liste gebündelt nachladen (neue Chatter, Nachrichtenzähler)
        clearTimeout(chatTimer);
        chatTimer = setTimeout(async () => { if (typing()) return; await loadChatters(); render(); }, 2500);
        renderSoon();
      } catch (err) { /* ignorieren */ }
    });
  }

  window.JackpotTwitch = {
    open(el) {
      root = el; bind();
      loadAll(); listen();
      clearInterval(tickTimer);
      tickTimer = setInterval(() => { if (!typing()) render(); }, 30000); // „vor x Min.“ aktuell halten
    },
    close() { if (es) { es.close(); es = null; } clearInterval(tickTimer); clearTimeout(chatTimer); }
  };
})();
