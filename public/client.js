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
}

function applyGlowSettings(settings) {
  const root = document.documentElement;
  root.style.setProperty('--glow-color', hexToRgbTriplet(settings.glowColor || '#f5c518'));
  root.style.setProperty('--glow-blur', (settings.glowBlur ?? 18) + 'px');
  root.style.setProperty('--glow-alpha', (settings.glowIntensity ?? 70) / 100);
  document.body.classList.toggle('no-glow', settings.glowEnabled === false);
}

function hexToRgbTriplet(hex) {
  const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex || '');
  if (!m) return '245,197,24';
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
