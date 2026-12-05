// Gemeinsamer Client-Code für Moderator- und Overlay-Ansicht

async function sendAction(type, payload = {}) {
  const token = localStorage.getItem('modToken') || '';
  const res = await fetch('/api/action', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-auth-token': token },
    body: JSON.stringify({ type, payload })
  });
  if (res.status === 401) {
    localStorage.removeItem('modToken');
    if (typeof window.onAuthLost === 'function') window.onAuthLost();
  }
  return res;
}

function applyThemeColors(settings) {
  const root = document.documentElement;
  root.style.setProperty('--color-primary', settings.primaryColor);
  root.style.setProperty('--color-secondary', settings.secondaryColor);
  root.style.setProperty('--color-text', settings.boardTextColor);
  // Kategorie-Kopfzeilen: eigene Farbe, sonst wie das Brett
  root.style.setProperty('--color-category', settings.categoryColor || settings.primaryColor);
  // RGB-Tripel für halbtransparente Glas-Flächen (rgba(var(--primary-rgb), .6)); funktioniert auch in älteren OBS-Browsern
  root.style.setProperty('--primary-rgb', hexToRgbTriplet(settings.primaryColor));
  root.style.setProperty('--secondary-rgb', hexToRgbTriplet(settings.secondaryColor));
  root.style.setProperty('--category-rgb', hexToRgbTriplet(settings.categoryColor || settings.primaryColor));
  // Zweite Verlaufsfarbe (Quizbrett): gleiche Farbe, Farbton etwas weitergedreht → Apple-artiger Verlauf
  root.style.setProperty('--category2-rgb', hueShiftTriplet(settings.categoryColor || settings.primaryColor, 42));
  root.style.setProperty('--primary2-rgb', hueShiftTriplet(settings.primaryColor, 60));
}

// Dreht den Farbton einer Hex-Farbe um deg Grad und gibt ein RGB-Tripel zurück (für Verläufe ohne color-mix)
function hueShiftTriplet(hex, deg) {
  const [r, g, b] = hexToRgbTriplet(hex).split(',').map(n => Number(n) / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
  let h = 0, s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > .5 ? d / (2 - max - min) : d / (max + min);
    h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h *= 60;
  }
  h = (h + deg + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = l - c / 2;
  const [r1, g1, b1] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return [r1, g1, b1].map(v => Math.round((v + m) * 255)).join(',');
}

function applyGlowSettings(settings) {
  const root = document.documentElement;
  root.style.setProperty('--glow-color', hexToRgbTriplet(settings.glowColor || '#FF4D8D'));
  root.style.setProperty('--glow-blur', (settings.glowBlur ?? 18) + 'px');
  root.style.setProperty('--glow-alpha', (settings.glowIntensity ?? 70) / 100);
  document.body.classList.toggle('no-glow', settings.glowEnabled === false);
}

function hexToRgbTriplet(hex) {
  const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex || '');
  if (!m) return '255,77,141';
  return [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)].join(',');
}

// Abweichung zwischen Server- und Browser-Uhr (damit der Timer überall gleich läuft)
let clockOffset = 0;
function trackClock(state) { if (state && state.serverNow) clockOffset = state.serverNow - Date.now(); return state; }

// verbleibende Sekunden (aufgerundet) des Fragen-Timers
function timerSecondsLeft(timer) {
  if (!timer) return 0;
  let ms = timer.remainingMs;
  if (timer.running) ms = Math.max(0, timer.remainingMs - (Date.now() + clockOffset - timer.startedAt));
  return Math.ceil(ms / 1000);
}
// Anteil der Restzeit (0..1) für den Timer-Ring
function timerFraction(timer) {
  if (!timer || !timer.duration) return 0;
  let ms = timer.remainingMs;
  if (timer.running) ms = Math.max(0, timer.remainingMs - (Date.now() + clockOffset - timer.startedAt));
  return Math.max(0, Math.min(1, ms / (timer.duration * 1000)));
}
// Timer-Element aktualisieren (Text, Ring, Warnfarbe)
function paintTimer(el, timer) {
  const sec = timerSecondsLeft(timer);
  el.textContent = formatTimer(sec);
  el.style.setProperty('--p', timerFraction(timer).toFixed(3));
  el.classList.toggle('low', sec <= 5);
  el.classList.toggle('zero', sec === 0);
}
// Text automatisch so groß wie möglich (max) bis lesbar (min), damit er in die Box passt
function fitText(el, maxPx, minPx) {
  if (!el) return;
  let fs = maxPx;
  el.style.fontSize = fs + 'px';
  let guard = 60;
  while (guard-- > 0 && fs > minPx && (el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1)) {
    fs -= 2; el.style.fontSize = fs + 'px';
  }
}
function formatTimer(sec) { return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0'); }

function connectLiveState(rawOnState) {
  const onState = (s) => rawOnState(trackClock(s));
  // initial fetch, dann SSE-Stream für Live-Updates
  // Mit Login (Moderator/Admin) liefert der Server alle Fragen + Antworten, ohne Login (Overlay) nur das, was im Stream zu sehen ist
  const token = localStorage.getItem('modToken') || '';
  fetch('/api/state', { headers: token ? { 'x-auth-token': token } : {} }).then(r => r.json()).then(onState);

  const es = new EventSource('/api/events' + (token ? '?t=' + encodeURIComponent(token) : ''));
  es.onmessage = (e) => {
    try {
      const state = JSON.parse(e.data);
      onState(state);
    } catch (err) {
      console.error('State-Parse-Fehler', err);
    }
  };
  es.onerror = () => {
    // EventSource versucht automatisch neu zu verbinden
  };
  return es;
}

// Das Brett, das gerade live im Overlay ist (Objekt mit { id, name, values, categories })
function currentBoard(state) {
  const jeopardy = state.games.jeopardy;
  return jeopardy.boards.find(b => b.id === jeopardy.activeBoardId) || jeopardy.boards[0];
}

// URL des Bildes einer Frage (wird vom Server einzeln ausgeliefert und vom Browser gecached)
function questionImageUrl(q) {
  // ungeöffnete Fragen gibt der Server nur mit Login heraus (Moderator) – das Overlay lädt nur die offene Frage
  const token = localStorage.getItem('modToken') || '';
  return '/media/q/' + q.id + '?v=' + (q.mediaVer || 0) + (token ? '&t=' + encodeURIComponent(token) : '');
}

// URL einer Sound-Frage (gleiche Route wie Bilder; Server liefert den richtigen Audio-Typ)
function questionSoundUrl(q) { return questionImageUrl(q); }

// Sound-Fragen im Overlay abspielen. Der Server setzt games.jeopardy.sound = { qId, ts, playing }.
// Gespielt wird nur ein NEUER Start (ts ändert sich) – OBS-Neuladen spielt nichts doppelt ab
// (Starts, die älter als 4 s sind, werden ignoriert). Stopp/Frage schließen hält den Ton sofort an.
const SoundPlayer = (function () {
  let audio = null, lastKey = null, curQ = null;
  function stop() { if (audio) { try { audio.pause(); } catch (e) { /* egal */ } } audio = null; curQ = null; paint(); }
  // Lautsprecher-Animation an den tatsächlich laufenden Ton koppeln
  function paint() { const on = isPlaying(); document.querySelectorAll('.q-sound').forEach(el => el.classList.toggle('is-playing', on)); }
  function findQ(state, qId) {
    for (const b of state.games.jeopardy.boards) for (const c of b.categories) for (const q of c.questions) if (q.id === qId) return q;
    return null;
  }
  function sync(state, enabled) {
    const jp = state.games.jeopardy, s = jp.sound || {};
    const key = s.qId + '|' + s.ts + '|' + s.playing;
    const openId = jp.activeQuestion && jp.activeQuestion.qId;
    if (!enabled || !s.playing || s.qId !== openId || state.activeGame !== 'jeopardy') { if (key !== lastKey || !s.playing || s.qId !== openId) stop(); lastKey = key; return; }
    if (key === lastKey) return;
    lastKey = key;
    const now = state.serverNow || Date.now();
    if (now - s.ts > 4000) return; // alter Start (z. B. nach Neuladen) → nicht nachspielen
    const q = findQ(state, s.qId);
    if (!q || q.mediaType !== 'audio') return;
    stop();
    audio = new Audio(questionSoundUrl(q));
    curQ = q.id;
    ['playing', 'pause', 'ended'].forEach(ev => audio.addEventListener(ev, paint));
    audio.play().catch(() => { /* Browser blockiert Autoplay (OBS erlaubt es) */ });
  }
  function isPlaying() { return !!(audio && !audio.paused && !audio.ended); }
  return { sync, stop, isPlaying, paint };
})();

// Animierter Lautsprecher für Sound-Fragen (Overlay + Moderator)
function soundVisualHtml(playing) {
  return `<div class="q-sound${playing ? ' is-playing' : ''}"><div class="q-sound-ico"><svg viewBox="0 0 48 48" width="64" height="64"><path d="M8 18h8l11-9v30l-11-9H8z" fill="currentColor"/><path d="M32 17a10 10 0 0 1 0 14M36 12a16 16 0 0 1 0 24" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round"/></svg></div><div class="q-sound-bars">${'<i></i>'.repeat(9)}</div></div>`;
}
