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
  fetch('/api/state').then(r => r.json()).then(onState);

  const es = new EventSource('/api/events');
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
  return '/media/q/' + q.id + '?v=' + (q.mediaVer || 0);
}
