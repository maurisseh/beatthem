// Spy Master — Stream-Overlay (1920×1080). Liest nur den öffentlichen State (ohne Lösung), kein Login nötig.
let lastState = null;
const els = { left: {}, right: {} };
const seen = { buzzTs: null, lastTs: null, scores: {}, init: false };
let msgTimer = null;

const EMBLEM = `<svg class="emblem" viewBox="0 0 100 100" fill="none" stroke="currentColor" stroke-width="4"><circle cx="50" cy="50" r="40" stroke="var(--pc)"/><circle cx="50" cy="50" r="24" stroke="var(--pc)" opacity=".7"/><circle cx="50" cy="50" r="7" fill="var(--pc)" stroke="none"/><path d="M50 4v18M50 78v18M4 50h18M78 50h18" stroke="var(--pc)"/></svg>`;

(function init() {
  const stageEl = document.getElementById('stage');
  Stage.init(stageEl); // Logo + deine Facecam (Spieler-Avatare unten blenden wir hier nicht ein)
  stageEl.querySelectorAll('.stage-content').forEach(c => (c.style.display = 'none'));

  const root = document.createElement('div');
  root.id = 'spy';
  root.innerHTML = `
    <div class="vignette" id="vig"></div>
    ${['left', 'right'].map(side => `
    <div class="side ${side}" id="side-${side}">
      <div class="head">
        <div class="avatar"><img alt="" class="hidden"><span class="ph">?</span></div>
        <div class="info">
          <div class="agent-no">AGENT 000</div>
          <div class="pname"></div>
          <div class="stats"><div class="score">0</div><div class="worth">MÖGLICH<b>10</b></div></div>
        </div>
      </div>
      <div class="cards">
        ${[0, 1, 2].map(i => `
        <div class="card">
          <div class="inner">
            <div class="face back"><div class="panel">${EMBLEM}<div class="lbl">WAHRHEIT</div><div class="num">${i + 1}</div><div class="stamp">TOP SECRET</div></div></div>
            <div class="face front"><div class="panel">
              <div class="bar"><span>WAHRHEIT</span><b>#${i + 1}</b></div>
              <div class="body"></div>
              <div class="foot">AKTE ${side === 'left' ? 'A' : 'B'}-${i + 1}</div>
              <div class="verdict-stamp"></div>
            </div></div>
          </div>
        </div>`).join('')}
      </div>
      <div class="buzzer"><i></i></div>
    </div>`).join('')}
    <div class="mid" id="mid"></div>
    <div class="overlay-msg" id="msg"></div>
    <div class="final" id="final"></div>`;
  stageEl.appendChild(root);

  ['left', 'right'].forEach(side => {
    const el = root.querySelector('#side-' + side);
    els[side] = {
      root: el, img: el.querySelector('.avatar img'), ph: el.querySelector('.ph'), no: el.querySelector('.agent-no'),
      name: el.querySelector('.pname'), score: el.querySelector('.score'), worth: el.querySelector('.worth b'),
      cards: el.querySelector('.cards'), card: [...el.querySelectorAll('.card')], buzzer: el.querySelector('.buzzer')
    };
  });

  function fit() {
    const scale = Math.min(window.innerWidth / 1920, window.innerHeight / 1080);
    stageEl.style.transform = `translate(${(window.innerWidth - 1920 * scale) / 2}px, ${(window.innerHeight - 1080 * scale) / 2}px) scale(${scale})`;
  }
  window.addEventListener('resize', fit); fit();
  connectLiveState(render);
})();

const esc = (t) => { const d = document.createElement('div'); d.textContent = t == null ? '' : String(t); return d.innerHTML; };
const COLOR = { left: 'var(--c1)', right: 'var(--c2)' };

// Schriftgröße passend zur Textlänge
function fontFor(len) { return len <= 28 ? 34 : len <= 55 ? 29 : len <= 90 ? 25 : len <= 130 ? 22 : len <= 175 ? 19 : 17; }

// ---------- kleine Sounds (WebAudio, ohne Dateien) ----------
let ac = null;
function tone(freq, dur, type, vol, at) {
  try {
    ac = ac || new (window.AudioContext || window.webkitAudioContext)();
    const t0 = ac.currentTime + (at || 0), o = ac.createOscillator(), g = ac.createGain();
    o.type = type || 'square'; o.frequency.setValueAtTime(freq, t0);
    g.gain.setValueAtTime(vol || 0.15, t0); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(ac.destination); o.start(t0); o.stop(t0 + dur);
  } catch (e) { /* Audio evtl. gesperrt */ }
}
function sndBuzz() { [0, .18, .36].forEach(d => { tone(880, .16, 'square', .18, d); tone(660, .16, 'square', .12, d + .08); }); }
function sndRight() { tone(660, .15, 'triangle', .22, 0); tone(880, .15, 'triangle', .22, .13); tone(1320, .35, 'triangle', .22, .26); }
function sndWrong() { tone(200, .5, 'sawtooth', .22, 0); tone(150, .6, 'sawtooth', .22, .25); }

function render(state) {
  lastState = state;
  applyThemeColors(state.settings);
  applyGlowSettings(state.settings);
  Stage.update({ ...state, players: [] }); // Logo + Facecam-Rahmen
  const g = state.games.seduction;
  if (!g || g.version !== 2) return;

  const inGame = g.phase !== 'lobby';
  const showCards = ['flip', 'play', 'roundEnd'].includes(g.phase);
  const final = g.phase === 'final';

  ['left', 'right'].forEach(side => {
    const e = els[side], id = side === 'left' ? g.leftId : g.rightId, p = state.players.find(x => x.id === id);
    e.root.style.display = p ? '' : 'none';
    if (!p) return;
    e.root.classList.toggle('turn', g.phase === 'play' && g.turn === side && !g.buzz);
    e.root.classList.toggle('dim', (g.phase === 'play' && g.buzz && g.buzz.side !== side) || (final && winner(g, state) && winner(g, state).side !== side));
    if (p.avatar) { if (e.img.getAttribute('src') !== p.avatar) e.img.src = p.avatar; e.img.classList.remove('hidden'); e.ph.classList.add('hidden'); }
    else { e.img.classList.add('hidden'); e.ph.classList.remove('hidden'); }
    e.no.textContent = 'AGENT ' + ((g.numbers || {})[id] || '000');
    e.name.textContent = p.name;
    const sc = (g.scores || {})[id] || 0;
    if (seen.init && seen.scores[id] !== undefined && seen.scores[id] !== sc) { e.score.classList.remove('pop'); void e.score.offsetWidth; e.score.classList.add('pop'); }
    seen.scores[id] = sc; e.score.textContent = sc;
    e.worth.textContent = Math.max(1, g.settings.maxPoints - (g.asked || {})[side] || 0);
    e.worth.parentElement.style.visibility = g.phase === 'play' ? 'visible' : 'hidden';

    e.cards.classList.toggle('show', showCards);
    e.card.forEach((c, i) => {
      const flipped = !!g.flipped[side][i], v = g.verdict[side][i];
      c.classList.toggle('flipped', flipped);
      c.classList.toggle('v-truth', v === 'truth'); c.classList.toggle('v-lie', v === 'lie');
      const body = c.querySelector('.body'), txt = (g.cards[side][i] || {}).text || '';
      if (txt || flipped) { body.textContent = txt; body.style.fontSize = fontFor(txt.length) + 'px'; }
      const st = c.querySelector('.verdict-stamp'); st.textContent = v === 'truth' ? 'WAHR' : v === 'lie' ? 'LÜGE' : '';
      // Karte, die der Buzzernde antippen darf
      c.classList.toggle('target', false);
    });
    e.buzzer.classList.toggle('pressed', !!g.buzz && g.buzz.side === side);
    e.buzzer.classList.toggle('off', g.phase !== 'play' || (!!g.buzz && g.buzz.side !== side));
    e.cards.style.visibility = final ? 'hidden' : '';
    e.buzzer.style.visibility = inGame && !final ? '' : 'hidden';
  });

  renderMid(state, g);
  renderMsgs(state, g);
  document.getElementById('vig').classList.toggle('on', !!g.buzz);
  seen.init = true;
}

function nameOf(state, g, side) { const p = state.players.find(x => x.id === (side === 'left' ? g.leftId : g.rightId)); return p ? p.name : (side === 'left' ? 'Spieler 1' : 'Spieler 2'); }
function winner(g, state) {
  if (g.phase !== 'final') return null;
  const a = (g.scores || {})[g.leftId] || 0, b = (g.scores || {})[g.rightId] || 0;
  if (a === b) return { side: null, tie: true, a, b };
  return { side: a > b ? 'left' : 'right', a, b };
}

function renderMid(state, g) {
  const mid = document.getElementById('mid'); let h = `<div class="title">${esc(g.title || 'SPY MASTER')}</div>`;
  const Q = g.settings.questionsPerPlayer;
  if (g.phase === 'lobby') h += `<div class="tag">TOP SECRET</div><div class="tag" style="color:var(--c1)">AGENT 1</div><div class="tag">VS</div><div class="tag" style="color:var(--c2)">AGENT 2</div>`;
  else if (g.phase === 'final') h = '';
  else {
    h += `<div class="roundno"><small>RUNDE</small>${g.round + 1} / 3</div>`;
    if (g.phase === 'flip') h += `<div class="tag">KARTEN AUFDECKEN</div>`;
    if (g.phase === 'play') {
      const tc = COLOR[g.turn];
      h += `<div class="turnbox" style="--tc:${tc}">${g.buzz ? 'SPIEL PAUSIERT' : 'FRAGT: ' + esc(nameOf(state, g, g.turn).toUpperCase())}</div>
        <div class="qcount"><span style="--pc:var(--c1)">${g.asked.left}/${Q}</span><span style="--pc:var(--c2)">${g.asked.right}/${Q}</span></div>`;
      if (g.asked.left >= Q && g.asked.right >= Q) h += `<div class="exhausted">KEINE FRAGEN MEHR<br>LETZTE CHANCE: BUZZER!</div>`;
    }
    if (g.phase === 'roundEnd') h += `<div class="tag">AUFLÖSUNG</div>`;
  }
  mid.innerHTML = h;

  const f = document.getElementById('final'), w = winner(g, state);
  f.classList.toggle('show', !!w);
  if (w) {
    f.style.setProperty('--wc', w.tie ? '#fff' : COLOR[w.side]);
    f.innerHTML = `<div class="f1">${esc((g.title || 'SPY MASTER').toUpperCase())} — MISSION BEENDET</div>
      <div class="f2">${w.tie ? 'UNENTSCHIEDEN' : esc(nameOf(state, g, w.side).toUpperCase())}</div>
      <div class="f3">${w.tie ? '' : 'IST DER SPY MASTER · '}${w.a} : ${w.b}</div>`;
  }
}

function renderMsgs(state, g) {
  const msg = document.getElementById('msg');
  const now = Date.now() + clockOffset;
  // Buzzer gedrückt?
  if (g.buzz) {
    clearTimeout(msgTimer);
    msg.innerHTML = `<div class="buzz-big">BUZZER!</div><div class="buzz-who" style="--wc:${COLOR[g.buzz.side]}">${esc(nameOf(state, g, g.buzz.side))}<small>KENNT DIE LÜGE!</small></div>`;
    msg.classList.add('show');
    if (seen.init && seen.buzzTs !== g.buzz.ts) sndBuzz();
    seen.buzzTs = g.buzz.ts;
    return;
  }
  seen.buzzTs = null;
  // Ergebnis des letzten Tipps (4,5 Sekunden sichtbar)
  const L = g.last;
  if (L && now - L.ts < 4500) {
    const pts = L.correct ? `+${L.points} PUNKTE` : (L.points < 0 ? `${L.points} PUNKTE` : 'KEINE PUNKTE');
    msg.innerHTML = `<div class="res ${L.correct ? 'ok' : 'no'}">${L.correct ? '✔ RICHTIG!' : '✘ FALSCH!'}<small>${esc(nameOf(state, g, L.guesser).toUpperCase())} · ${pts}</small></div>`;
    msg.classList.add('show');
    if (seen.init && seen.lastTs !== L.ts) (L.correct ? sndRight : sndWrong)();
    seen.lastTs = L.ts;
    clearTimeout(msgTimer);
    msgTimer = setTimeout(() => msg.classList.remove('show'), Math.max(200, 4500 - (now - L.ts)));
  } else {
    msg.classList.remove('show');
  }
}
