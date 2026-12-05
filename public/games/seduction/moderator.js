// Spy Master — Live-Steuerung (Moderator)
let D = null; // { spy, players }
const pl = (id) => D.players.find(p => p.id === id);
const sideId = (g, side) => (side === 'left' ? g.leftId : g.rightId);
const nameOf = (g, side) => { const p = pl(sideId(g, side)); return p ? p.name : (side === 'left' ? 'Spieler 1' : 'Spieler 2'); };
const other = (s) => (s === 'left' ? 'right' : 'left');
function boot() { bootCommon(onData); }

// Umschalter: Was zeigt das Haupt-Overlay (/overlay.html) gerade?
window.onPub = (pub) => {
  const g = pub.activeGame === 'spy' ? 'spy' : pub.activeGame === 'lobby' ? 'lobby' : 'jeopardy';
  $('gameSwitch').innerHTML = `<span class="sub" style="margin-right:6px">Overlay zeigt:</span><div class="gs" style="display:inline-flex">
    <button class="${g === 'jeopardy' ? 'on' : ''}" onclick="act('SET_ACTIVE_GAME',{game:'jeopardy'})">Quizbrett</button>
    <button class="${g === 'spy' ? 'on' : ''}" onclick="act('SET_ACTIVE_GAME',{game:'spy'})">Spy Master</button>
    <button class="${g === 'lobby' ? 'on' : ''}" onclick="act('SHOW_LOBBY',{})" title="Overlay zeigt wieder die 3 Spiele">🎰 Spielauswahl</button></div>
    <a href="/studio" style="margin-left:8px;color:#fff;font-weight:700;font-size:13px">Regie ↗</a>`;
};

function cardsOf(g, side) {
  const id = sideId(g, side);
  const r = id && g.facts && g.facts[id] && g.facts[id][g.round];
  return [0, 1, 2].map(i => (r && r[i]) || { text: '', lie: false });
}
// Vollständigkeit aller 3 Runden prüfen (für die Warnung vor dem Start)
function missingCount(g) {
  let n = 0;
  ['left', 'right'].forEach(side => {
    const id = sideId(g, side); if (!id) { n += 1; return; }
    for (let r = 0; r < 3; r++) {
      const cs = (g.facts && g.facts[id] && g.facts[id][r]) || [];
      if (![0, 1, 2].every(i => cs[i] && cs[i].text.trim()) || cs.filter(c => c && c.lie).length !== 1) n++;
    }
  });
  return n;
}

function onData(d) {
  D = d; const g = d.spy;
  $('h1').textContent = (g.title || 'SPY MASTER') + ' — LIVE';
  const phase = { lobby: 'Aufstellung', flip: 'Karten aufdecken', play: 'Fragerunde', roundEnd: 'Auflösung', final: 'Endstand' }[g.phase];
  $('status').innerHTML = `<span class="pill">Runde ${g.round + 1}/3</span> <span class="pill ok">${phase}</span>`;
  renderControls(g); renderSides(g);
}

function renderControls(g) {
  const Q = g.settings.questionsPerPlayer;
  let h = '';
  if (g.phase === 'lobby') {
    const m = missingCount(g);
    h = `<div class="ctl"><button class="btn-primary bigbtn" onclick="startGame()">▶ Spiel starten (Runde 1)</button>
      ${m ? `<span class="pill bad">⚠ ${m} Angabe(n) im Admin noch offen</span>` : '<span class="pill ok">✔ Alle Karten vollständig</span>'}</div>
      <p class="sub" style="margin:10px 0 0">Die Karten erscheinen dann verdeckt („Wahrheit 1/2/3“). Danach klickst du sie unten an, um sie aufzudecken.</p>`;
  } else if (g.phase === 'flip') {
    const n = g.flipped.left.filter(Boolean).length + g.flipped.right.filter(Boolean).length;
    h = `<div class="ctl"><div class="banner info">Klicke unten die Karten an, um sie aufzudecken (<b>${n}/6</b>). Sind alle 6 offen, startet das Spiel automatisch – ${esc(nameOf(g, g.starter))} fragt zuerst.</div>
      <button class="btn-secondary" onclick="flipAll()">Alle restlichen aufdecken</button>
      <button class="btn-secondary" onclick="act('SPY_END_ROUND')">Runde überspringen/auflösen</button></div>`;
  } else if (g.phase === 'play') {
    const exhausted = g.asked.left >= Q && g.asked.right >= Q;
    const canL = !g.buzz && !g.found.right, canR = !g.buzz && !g.found.left; // buzzern darf, wer noch eine Lüge des Gegners finden kann
    h = `<div class="ctl" style="justify-content:space-between;align-items:center;">
      <div class="center">
        <button class="buzz-btn" style="--pc:var(--c1);" ${canL ? '' : 'disabled'} onclick="act('SPY_BUZZ',{side:'left'})">BUZZER<br>${esc(nameOf(g, 'left'))}</button>
      </div>
      <div class="center" style="flex:1;min-width:300px;">
        ${g.buzz
          ? `<div class="banner buzz">🔴 BUZZER: ${esc(nameOf(g, g.buzz.side))} kennt die Lüge!<br><span style="font-weight:600;font-size:14px">Klicke unten die Karte von ${esc(nameOf(g, other(g.buzz.side)))}, die er/sie nennt.</span></div>
             <button class="btn-secondary" onclick="act('SPY_CANCEL_BUZZ')">✕ Buzzer abbrechen (Esc)</button>`
          : `<div class="turnbig" style="color:var(${g.turn === 'left' ? '--c1' : '--c2'})">Fragt: ${esc(nameOf(g, g.turn))}</div>
             <button class="btn-primary bigbtn" onclick="act('SPY_NEXT_TURN')">✔ Frage gestellt → nächster (Leertaste)</button>
             ${exhausted ? '<div class="banner info">Alle Fragen gestellt – letzte Chance für Buzzer, dann „Runde auflösen“.</div>' : ''}`}
        <div class="ctl">
          <button class="btn-secondary mini" onclick="act('SPY_SET_TURN',{side:'${other(g.turn)}'})">⇄ Fragenden wechseln</button>
          <button class="btn-secondary" onclick="if(confirm('Runde jetzt auflösen? Alle Karten werden aufgedeckt.')) act('SPY_END_ROUND')">Runde auflösen</button>
        </div>
      </div>
      <div class="center">
        <button class="buzz-btn" style="--pc:var(--c2);" ${canR ? '' : 'disabled'} onclick="act('SPY_BUZZ',{side:'right'})">BUZZER<br>${esc(nameOf(g, 'right'))}</button>
      </div></div>`;
  } else if (g.phase === 'roundEnd') {
    h = `<div class="ctl"><div class="banner info">Runde ${g.round + 1} aufgelöst.</div>
      <button class="btn-primary bigbtn" onclick="act('SPY_NEXT_ROUND')">${g.round >= 2 ? '🏆 Endergebnis zeigen' : '▶ Nächste Runde ' + (g.round + 2)}</button></div>`;
  } else {
    h = `<div class="ctl"><div class="banner info">Spiel beendet.</div>
      <button class="btn-danger" onclick="if(confirm('Neues Spiel? Punkte werden zurückgesetzt, die Karten bleiben.')) act('SPY_RESET')">↺ Neues Spiel</button>
      </div>`;
  }
  if (g.last && g.phase !== 'lobby') {
    const L = g.last;
    h += `<p class="sub" style="margin:10px 0 0">Letzter Tipp: <b>${esc(nameOf(g, L.guesser))}</b> → Karte ${L.cardSide === 'left' ? L.index + 1 : L.index + 4} von ${esc(nameOf(g, L.cardSide))}: <b style="color:${L.correct ? '#2ee06d' : '#ff6b6b'}">${L.correct ? 'richtig (+' + L.points + ')' : 'falsch' + (L.points < 0 ? ' (' + L.points + ')' : '')}</b></p>`;
  }
  $('controls').innerHTML = h;
}

function renderSides(g) {
  const Q = g.settings.questionsPerPlayer;
  $('sides').innerHTML = ['left', 'right'].map(side => {
    const id = sideId(g, side), p = id && pl(id);
    if (!p) return `<div class="pcol ${side}"><div class="phead"><div class="nm">${side === 'left' ? 'Links' : 'Rechts'}: kein Spieler gewählt (→ Admin)</div></div></div>`;
    const sc = (g.scores || {})[id] || 0;
    const cards = cardsOf(g, side), opp = other(side);
    const guessing = g.phase === 'play' && g.buzz && g.buzz.side === opp && !g.found[side];
    const showCards = g.phase !== 'lobby' && g.phase !== 'final';
    const worth = Math.max(1, g.settings.maxPoints - g.asked[side]);
    let cardHtml = '';
    if (showCards) cardHtml = cards.map((c, i) => {
      const flipped = g.flipped[side][i], v = g.verdict[side][i];
      const canFlip = g.phase === 'flip' && !flipped;
      const canGuess = guessing && !v;
      const click = canFlip ? `act('SPY_FLIP',{side:'${side}',index:${i}})` : canGuess ? `act('SPY_GUESS',{index:${i}})` : '';
      return `<div class="mc ${flipped ? '' : 'down'} ${v ? 'v-' + v : ''} ${click ? 'clickable' : ''} ${canGuess ? 'guess' : ''}" ${click ? `onclick="${click}"` : ''}>
        <div class="in">${flipped ? `<div class="t">WAHRHEIT #${side === 'left' ? i + 1 : i + 4}</div><div>${esc(c.text)}</div>` : `<div class="t">WAHRHEIT</div><div class="big">${side === 'left' ? i + 1 : i + 4}</div><div style="font-size:11px;font-weight:600;opacity:.75;margin-top:4px">${esc(c.text.slice(0, 60))}</div>`}</div>
        ${v ? `<div class="stamp ${v === 'truth' ? 't' : 'l'}">${v === 'truth' ? 'WAHR' : 'LÜGE'}</div>` : ''}
        <div class="secret ${c.lie ? 'lie' : 'truth'}">${c.lie ? '🔴 LÜGE' : '✔ wahr'}</div></div>`;
    }).join('');
    return `<div class="pcol ${side} ${g.phase === 'play' && g.turn === side && !g.buzz ? 'turn' : ''}">
      <div class="phead">${p.avatar ? `<img class="av" src="${esc(p.avatar)}" alt="">` : '<div class="av"></div>'}
        <div class="nm">${esc(p.name)}<div class="sub" style="font-weight:400;color:#a9adcf">Tipp jetzt wert: <b style="color:#fff">${worth}</b> Pkt · Fragen ${g.asked[side]}/${Q}</div></div>
        <div style="text-align:center"><div class="sc">${sc}</div>
          <button class="btn-secondary mini" onclick="act('SPY_ADJUST_SCORE',{side:'${side}',delta:-1})">−1</button>
          <button class="btn-secondary mini" onclick="act('SPY_ADJUST_SCORE',{side:'${side}',delta:1})">+1</button></div>
      </div>
      ${showCards ? `<div class="cards3" style="margin-bottom:14px;">${cardHtml}</div>
        <div class="sub">${guessing ? '👆 Wähle die Karte, die ' + esc(nameOf(g, opp)) + ' für die Lüge hält.' : g.phase === 'play' ? 'Fragen korrigieren: <button class="btn-secondary mini" onclick="act(\'SPY_ADJUST_ASKED\',{side:\'' + side + '\',delta:-1})">−</button> <button class="btn-secondary mini" onclick="act(\'SPY_ADJUST_ASKED\',{side:\'' + side + '\',delta:1})">+</button>' : ''}</div>`
        : `<div class="sub">${g.phase === 'final' ? 'Endstand: ' + sc + ' Punkte' : 'Spiel noch nicht gestartet.'}</div>`}
    </div>`;
  }).join('');
}

async function startGame() {
  const m = missingCount(D.spy);
  if (m && !confirm(`Im Admin sind noch ${m} Angabe(n) offen. Trotzdem starten?`)) return;
  await act('SPY_START_ROUND');
}
async function flipAll() {
  const g = D.spy;
  for (const side of ['left', 'right']) for (let i = 0; i < 3; i++) if (!g.flipped[side][i]) await act('SPY_FLIP', { side, index: i });
}

document.addEventListener('keyup', (e) => { if (e.key === ' ' && D && D.spy.phase === 'play') e.preventDefault(); });
document.addEventListener('keydown', (e) => {
  if (!D || /INPUT|TEXTAREA|SELECT/.test((document.activeElement || {}).tagName || '')) return;
  const g = D.spy;
  if (g.phase !== 'play') return;
  if (document.activeElement && document.activeElement.tagName === 'BUTTON') document.activeElement.blur(); // sonst löst Leertaste den fokussierten Knopf zusätzlich aus
  if (e.key === 'ArrowLeft') { e.preventDefault(); act('SPY_BUZZ', { side: 'left' }); }
  else if (e.key === 'ArrowRight') { e.preventDefault(); act('SPY_BUZZ', { side: 'right' }); }
  else if (e.key === ' ') { e.preventDefault(); act('SPY_NEXT_TURN'); }
  else if (e.key === 'Escape') act('SPY_CANCEL_BUZZ');
});

boot();
