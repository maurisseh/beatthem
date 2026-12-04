// Spy Master — Admin: Spieler wählen, pro Runde 2 Wahrheiten + 1 Lüge je Spieler eintragen (automatisch gespeichert)
let D = null;                      // { spy, players }
let curRound = Number(sessionStorage.getItem('spyRound') || 0) || 0;
const pending = new Map();         // Eingaben, die noch nicht gespeichert sind
const pl = (id) => D.players.find(p => p.id === id);
function boot() { bootCommon(onData); }

// Karten einer Runde -> { t1, t2, lie } (Position der Lüge ergibt sich aus dem Server-Flag)
function entriesOf(g, id, r) {
  const cards = (g.facts && g.facts[id] && g.facts[id][r]) || [];
  const lieIdx = cards.findIndex(c => c && c.lie);
  const truths = [0, 1, 2].filter(i => i !== lieIdx);
  const txt = (i) => (cards[i] && cards[i].text) || '';
  return { t1: lieIdx < 0 ? txt(0) : txt(truths[0]), t2: lieIdx < 0 ? txt(1) : txt(truths[1]), lie: lieIdx < 0 ? txt(2) : txt(lieIdx) };
}
const roundDone = (g, id, r) => { const e = entriesOf(g, id, r); return !!(e.t1.trim() && e.t2.trim() && e.lie.trim()); };

function onData(d) {
  D = d;
  const g = d.spy;
  $('h1').textContent = (g.title || 'SPY MASTER') + ' — ADMIN';
  const f = document.activeElement;
  const typing = f && f.tagName === 'INPUT' && f.type === 'text' && f.closest('#round, #players');
  if (pending.size || typing) { updateStatus(); return; } // nichts überschreiben, solange getippt wird
  $('title').value = g.title; $('qpp').value = g.settings.questionsPerPlayer; $('maxp').value = g.settings.maxPoints; $('pen').value = g.settings.wrongPenalty;
  renderPlayers(); renderRound();
}

function updateStatus() {
  const g = D.spy, miss = [];
  [['left', g.leftId], ['right', g.rightId]].forEach(([side, id]) => {
    if (!id) { miss.push(`${side === 'left' ? 'Linker' : 'Rechter'} Spieler fehlt`); return; }
    for (let r = 0; r < 3; r++) if (!roundDone(g, id, r)) miss.push(`${pl(id).name}: Runde ${r + 1}`);
  });
  $('ready').innerHTML = miss.length ? `<span class="pill bad">⚠ noch offen: ${miss.length}</span>` : '<span class="pill ok">✔ Alles fertig – bereit!</span>';
  $('missing').textContent = miss.length ? 'Noch offen: ' + miss.join(' · ') : '';
  document.querySelectorAll('.tab2').forEach((t, r) => {
    const ok = ['left', 'right'].every(s => { const id = s === 'left' ? g.leftId : g.rightId; return id && roundDone(g, id, r); });
    t.querySelector('.ck').textContent = ok ? '✔' : '';
  });
}

function renderPlayers() {
  const g = D.spy;
  const opts = (sel, other) => '<option value="">– Spieler wählen –</option>' + D.players.filter(p => p.id !== other).map(p => `<option value="${p.id}"${p.id === sel ? ' selected' : ''}>${esc(p.name)}</option>`).join('');
  $('players').innerHTML = ['left', 'right'].map(side => {
    const id = side === 'left' ? g.leftId : g.rightId, p = id && pl(id), other = side === 'left' ? g.rightId : g.leftId;
    return `<div class="pcard ${side}">
      <div class="lbl">${side === 'left' ? 'LINKS · ORANGE' : 'RECHTS · TEAL'}</div>
      <select onchange="setPlayer('${side}', this.value)">${opts(id, other)}</select>
      ${p ? `<div class="row" style="margin-top:10px;"><div style="flex:1"><label>Name</label><input type="text" maxlength="24" value="${esc(p.name)}" onchange="act('UPDATE_PLAYER',{id:'${id}',name:this.value})"></div>
        <div style="width:90px"><label>Nummer</label><input type="text" maxlength="4" placeholder="456" value="${esc((g.numbers || {})[id] || '')}" onchange="act('SPY_SET_NUMBER',{id:'${id}',number:this.value})"></div></div>
        <div class="avbox">${p.avatar ? `<img class="av" src="${esc(p.avatar)}" alt="">` : '<div class="av">kein Bild</div>'}
          <label class="filebtn">🖼 Squid-Game-Charakter wählen<input type="file" accept="image/*" onchange="uploadAvatar('${id}', this)"></label></div>` : '<p class="note" style="margin-top:10px">Wähle oben einen Spieler aus.</p>'}
    </div>`;
  }).join('');
}

function setPlayer(side, id) {
  const g = D.spy;
  act('SPY_SET_PLAYERS', { leftId: side === 'left' ? (id || null) : g.leftId, rightId: side === 'right' ? (id || null) : g.rightId });
}
function addPlayer() {
  const inp = $('newName'), name = inp.value.trim(); if (!name) return;
  act('ADD_PLAYER', { name }); inp.value = '';
}

function renderRound() {
  const g = D.spy;
  $('tabs').innerHTML = [0, 1, 2].map(r => `<button class="tab2${r === curRound ? ' active' : ''}" onclick="setRound(${r})">Runde ${r + 1}<span class="ck"></span></button>`).join('');
  $('round').innerHTML = ['left', 'right'].map(side => {
    const id = side === 'left' ? g.leftId : g.rightId, p = id && pl(id);
    if (!p) return `<div class="pcard ${side}"><div class="lbl">${side === 'left' ? 'LINKS' : 'RECHTS'}</div><p class="note">Wähle oben zuerst einen Spieler aus.</p></div>`;
    const e = entriesOf(g, id, curRound);
    const f = (kind, cls, label, ph, val) => `<div class="field ${cls}"><label>${label}<span class="cnt">${val.length}/220</span></label>
      <input type="text" maxlength="220" placeholder="${ph}" value="${esc(val)}" data-id="${id}" data-kind="${kind}" oninput="typed(this)" onblur="flush(this)"></div>`;
    return `<div class="pcard ${side}"><div class="lbl">${esc(p.name.toUpperCase())}</div>
      ${f('t1', 't', '✔ Wahrheit 1', 'z. B. Ich war schon mal in Japan', e.t1)}
      ${f('t2', 't', '✔ Wahrheit 2', 'z. B. Ich kann Klavier spielen', e.t2)}
      ${f('lie', 'l', '✘ Lüge', 'Etwas, das nicht stimmt, aber glaubwürdig klingt', e.lie)}
      <button class="btn-secondary" style="padding:6px 12px;font-size:12px" title="Legt die Lüge auf eine andere Karte" onclick="act('SPY_SHUFFLE',{id:'${id}',round:${curRound}})">🔀 Reihenfolge neu mischen</button>
    </div>`;
  }).join('');
  updateStatus();
}
function setRound(r) { curRound = r; sessionStorage.setItem('spyRound', r); renderRound(); }

// Automatisch speichern (kurz nach dem Tippen und beim Verlassen des Feldes)
function typed(inp) {
  const key = inp.dataset.id + inp.dataset.kind + curRound;
  const cnt = inp.parentElement.querySelector('.cnt'); if (cnt) cnt.textContent = inp.value.length + '/220';
  clearTimeout((pending.get(key) || {}).t);
  const t = setTimeout(() => save(key), 600);
  pending.set(key, { t, inp, round: curRound });
}
function flush(inp) { const key = inp.dataset.id + inp.dataset.kind + curRound; if (pending.has(key)) { clearTimeout(pending.get(key).t); save(key); } }
async function save(key) {
  const item = pending.get(key); if (!item) return;
  const { inp, round } = item;
  await act('SPY_SET_ENTRY', { id: inp.dataset.id, round, kind: inp.dataset.kind, text: inp.value });
  pending.delete(key);
  const s = $('saved'); s.classList.add('on'); clearTimeout(s._t); s._t = setTimeout(() => s.classList.remove('on'), 1400);
  if (!pending.size) refreshSpy(onData);
}

boot();
