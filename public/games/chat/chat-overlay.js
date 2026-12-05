// Jackpot — Twitch-Chat-Box im Overlay (Modul, alles unter #chatbox)
// Daten kommen über dieselbe Live-Verbindung wie der State (/api/events), als eigene SSE-Ereignisse:
//   „twitch“ → { config:{ channel, enabled, overlay:{ show, corner, max, fadeSec, size } }, status, recent? }
//   „chat“   → { op:'add', msg } | { op:'del', ids } | { op:'clear', userId? }
// Einstellungen: Admin → Tab „💬 Twitch-Chat“. Server: server-twitch.js
// Zwei Einsätze: im Haupt-Overlay (Ecke aus den Einstellungen) und als eigene OBS-Quelle /chat.html
// (mount(el, { standalone:true, style, size, max, fadeSec }) – füllt die ganze Quelle, Werte aus der Adresse).
// Darstellung: style 'bubbles' = jede Nachricht eine Blase, 'box' = ein gemeinsamer Kasten.
const ChatOverlay = (() => {
  const SIZES = { s: { w: 340, fs: 19 }, m: { w: 400, fs: 22 }, l: { w: 460, fs: 25 } };
  const EMOTE_URL = id => `https://static-cdn.jtvnw.net/emoticons/v2/${encodeURIComponent(id)}/default/dark/2.0`;
  let box = null, list = null, head = null;
  let cfg = { channel: '', enabled: true, overlay: { show: true, corner: 'tl', max: 8, fadeSec: 0, size: 'm' } };
  let msgs = []; // { msg, el, timer }
  let solo = null; // eigene OBS-Quelle: { style, size, max, fadeSec } (überschreibt die Overlay-Einstellungen)
  const CORNER_LIST = ['tl', 'tr', 'bl', 'br', 'blb', 'brb'];
  const ov = () => (solo ? { ...(cfg.overlay || {}), show: true, ...solo } : (cfg.overlay || {}));

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // Dunkle Twitch-Farben auf dunklem Glas aufhellen (gut lesbar im Stream)
  function readable(hex) {
    const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex || '');
    if (!m) return '';
    let [r, g, b] = [1, 2, 3].map(i => parseInt(m[i], 16));
    const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    if (lum < 0.45) { const k = (0.45 - lum) / 0.45 * 0.75 + 0.2; r += (255 - r) * k; g += (255 - g) * k; b += (255 - b) * k; }
    return `rgb(${Math.round(r)},${Math.round(g)},${Math.round(b)})`;
  }
  const FALLBACK = ['#ff7eb0', '#a99bff', '#5ee6d8', '#ffc65c', '#7cc0ff', '#7ee49b', '#ffab6b'];
  function colorOf(m) {
    if (m.color) return readable(m.color);
    let h = 0; String(m.userId || m.login).split('').forEach(c => { h = (h * 31 + c.charCodeAt(0)) >>> 0; });
    return FALLBACK[h % FALLBACK.length];
  }

  function mount(stageEl, opts) {
    if (opts && opts.standalone) { // nur gesetzte Werte übernehmen, der Rest kommt aus den Admin-Einstellungen
      solo = {};
      ['style', 'size', 'max', 'fadeSec'].forEach(k => { if (opts[k] !== undefined && opts[k] !== null && opts[k] !== '') solo[k] = opts[k]; });
    }
    box = document.createElement('div');
    box.id = 'chatbox';
    box.className = 'cb-tl cb-hidden';
    head = document.createElement('div');
    head.className = 'cb-head';
    list = document.createElement('div');
    list.className = 'cb-list';
    box.append(head, list);
    stageEl.appendChild(box);
    layout();
  }

  // Verbindung zur Live-Leitung (EventSource aus connectLiveState)
  function attach(es) {
    if (!es || !es.addEventListener) return;
    es.addEventListener('twitch', e => { try { onInfo(JSON.parse(e.data)); } catch (err) { /* kaputtes Paket ignorieren */ } });
    es.addEventListener('chat', e => { try { onChat(JSON.parse(e.data)); } catch (err) { /* ignorieren */ } });
  }

  function onInfo(d) {
    if (d.config) cfg = d.config;
    if (Array.isArray(d.recent)) { // frisch verbunden: Liste neu aufbauen (ohne Einflug-Animation)
      clearAll();
      d.recent.slice(-(ov().max || 8)).forEach(m => add(m, true));
    }
    layout();
  }

  function onChat(d) {
    if (d.op === 'add' && d.msg) add(d.msg, false);
    else if (d.op === 'del') remove(x => (d.ids || []).includes(x.msg.id));
    else if (d.op === 'clear') remove(x => !d.userId || x.msg.userId === d.userId);
  }

  function layout() {
    if (!box) return;
    const o = ov();
    const size = SIZES[o.size] || SIZES.m;
    const style = o.style === 'box' ? ' cb-box' : ' cb-bubbles';
    if (solo) box.className = 'cb-solo' + style;
    else {
      box.className = 'cb-' + (CORNER_LIST.includes(o.corner) ? o.corner : 'tl') + style;
      box.style.setProperty('--cb-w', avoidCam(o.corner, size.w) + 'px');
    }
    box.style.setProperty('--cb-fs', size.fs + 'px');
    head.innerHTML = `<i></i>Chat${cfg.channel ? ' · ' + esc(cfg.channel) : ''}`;
    while (msgs.length > (o.max || 8)) drop(msgs[0], true);
    visibility();
  }

  // Sicherheitsnetz: Box darf nie in den Facecam-Bereich (unten Mitte, inkl. Rahmen) ragen
  function avoidCam(corner, w) {
    if (!window.Stage || !Stage.HOST_INNER) return w;
    const cam = Stage.HOST_INNER, pad = 60; // Rahmen (max. 40 px) + Abstand
    const free = corner === 'tr' || corner === 'br' || corner === 'brb' ? (1920 - 24) - (cam.x + cam.w + pad) : (cam.x - pad) - 24;
    return Math.max(220, Math.min(w, free));
  }

  function visibility() {
    const o = ov();
    box.classList.toggle('cb-hidden', !o.show || !msgs.length);
  }

  function partsHtml(m) {
    const parts = Array.isArray(m.parts) && m.parts.length ? m.parts : [{ t: m.text || '' }];
    return parts.map(p => (p.e ? `<img class="cb-emote" src="${EMOTE_URL(p.e)}" alt="${esc(p.n)}" onerror="this.replaceWith(this.alt)">` : esc(p.t))).join('');
  }

  function add(m, quiet) {
    if (!box || !m || msgs.some(x => x.msg.id === m.id)) return;
    const el = document.createElement('div');
    el.className = 'cb-msg' + (m.me ? ' cb-me' : '') + (m.test ? ' cb-test' : '');
    if (quiet) el.style.animation = 'none';
    el.style.setProperty('--uc', colorOf(m));
    const badge = m.broadcaster ? '🎙' : m.mod ? '🛡' : m.vip ? '💎' : '';
    el.innerHTML = `<div class="cb-inner">${badge ? `<span class="cb-badge">${badge}</span>` : ''}<span class="cb-name">${esc(m.name || m.login)}</span><span class="cb-text">${partsHtml(m)}</span></div>`;
    list.appendChild(el);
    const item = { msg: m, el, timer: 0 };
    msgs.push(item);
    const fade = Number(ov().fadeSec) || 0;
    if (fade > 0) {
      const left = fade * 1000 - Math.max(0, Date.now() - (m.ts || Date.now()));
      if (left <= 0 && quiet) { drop(item, true); return; }
      item.timer = setTimeout(() => drop(item, false), Math.max(1000, left));
    }
    while (msgs.length > (ov().max || 8)) drop(msgs[0], true);
    visibility();
  }

  function drop(item, instant) {
    clearTimeout(item.timer);
    msgs = msgs.filter(x => x !== item);
    if (instant) item.el.remove();
    else { item.el.classList.add('cb-out'); setTimeout(() => item.el.remove(), 520); }
    visibility();
  }
  function remove(pred) { msgs.filter(pred).forEach(x => drop(x, true)); }
  function clearAll() { msgs.slice().forEach(x => drop(x, true)); }

  return { mount, attach };
})();

if (typeof window !== 'undefined') window.ChatOverlay = ChatOverlay;
