// Spy Master — Admin: Spieler, Charakter, 3 Runden × (2 Wahrheiten + 1 Lüge) pro Spieler
let D = null; // { spy, players }
const pl = (id) => D.players.find(p => p.id === id);
function boot() { bootCommon(onData); }

function onData(d) {
  D = d;
  const g = d.spy;
  $('h1').textContent = (g.title || 'SPY MASTER') + ' — ADMIN';
  const focused = document.activeElement && document.activeElement.closest && document.activeElement.closest('#app');
  if (!(focused && ['INPUT', 'SELECT'].includes(document.activeElement.tagName))) {
    $('title').value = g.title; $('qpp').value = g.settings.questionsPerPlayer; $('maxp').value = g.settings.maxPoints; $('pen').value = g.settings.wrongPenalty;
    const opts = (sel) => '<option value="">– niemand –</option>' + d.players.map(p => `<option value="${p.id}"${p.id === sel ? ' selected' : ''}>${esc(p.name)}</option>`).join('');
    $('selLeft').innerHTML = opts(g.leftId); $('selRight').innerHTML = opts(g.rightId);
    renderSetup();
  } else {
    // beim Tippen nichts überschreiben, nur Status und Tags aktualisieren
    updateStatus();
  }
}

// Vollständigkeit prüfen: pro Spieler & Runde 3 Texte + genau 1 Lüge
function missing(g) {
  const out = [];
  [['left', g.leftId], ['right', g.rightId]].forEach(([side, id]) => {
    if (!id) { out.push(`${side === 'left' ? 'Links' : 'Rechts'}: kein Spieler gewählt`); return; }
    for (let r = 0; r < 3; r++) {
      const cards = ((g.facts || {})[id] || [])[r] || [];
      const filled = [0, 1, 2].every(i => cards[i] && cards[i].text.trim());
      const lies = cards.filter(c => c && c.lie).length;
      if (!filled) out.push(`${pl(id).name}, Runde ${r + 1}: Texte fehlen`);
      else if (lies !== 1) out.push(`${pl(id).name}, Runde ${r + 1}: Lüge markieren`);
    }
  });
  return out;
}
function updateStatus() {
  const m = missing(D.spy);
  $('ready').innerHTML = m.length ? `<span class="pill bad" title="${esc(m.join('\n'))}">⚠ ${m.length} Angabe(n) offen</span>` : '<span class="pill ok">✔ Alles vollständig – bereit!</span>';
}

function renderSetup() {
  const g = D.spy;
  updateStatus();
  $('setup').innerHTML = ['left', 'right'].map(side => {
    const id = side === 'left' ? g.leftId : g.rightId; const p = id && pl(id);
    const label = side === 'left' ? 'Links · Orange' : 'Rechts · Teal';
    if (!p) return `<div class="pcol ${side}"><h3>${label}</h3><p class="sub">Noch kein Spieler gewählt.</p></div>`;
    let rounds = '';
    for (let r = 0; r < 3; r++) {
      const cards = ((g.facts || {})[id] || [])[r] || [];
      const lies = cards.filter(c => c && c.lie).length;
      let rows = '';
      for (let i = 0; i < 3; i++) {
        const c = cards[i] || { text: '', lie: false };
        const isLie = !!c.lie, noneSet = lies === 0;
        rows += `<div class="cardrow">
          <div class="tag ${isLie ? 'lie' : (noneSet ? '' : 'truth')}" title="Klick = diese Karte ist die Lüge" onclick="act('SPY_SET_LIE',{id:'${id}',round:${r},index:${i}})">${isLie ? '🔴 LÜGE' : (noneSet ? 'Karte ' + (i + 1) : '✔ Wahr')}</div>
          <input type="text" maxlength="220" placeholder="${isLie ? 'Die Lüge …' : 'Aussage ' + (i + 1) + ' …'}" value="${esc(c.text)}" onchange="act('SPY_SET_CARD',{id:'${id}',round:${r},index:${i},text:this.value})">
        </div>`;
      }
      rounds += `<div class="roundbox"><h4>RUNDE ${r + 1} ${lies === 1 && cards.every(c => c && c.text.trim()) ? '<span class="pill ok">✔</span>' : '<span class="pill bad">offen</span>'}</h4>${rows}</div>`;
    }
    return `<div class="pcol ${side}">
      <h3>${label}: ${esc(p.name)}</h3>
      <div class="row">
        ${p.avatar ? `<img class="av" src="${esc(p.avatar)}" alt="">` : '<div class="av"></div>'}
        <div><label>Agenten-Charakter (PNG)</label><input type="file" accept="image/*" onchange="uploadAvatar('${id}', this)"></div>
        <div><label>Nummer</label><input type="text" maxlength="4" style="width:80px" placeholder="456" value="${esc((g.numbers || {})[id] || '')}" onchange="act('SPY_SET_NUMBER',{id:'${id}',number:this.value})"></div>
      </div>
      ${rounds}
    </div>`;
  }).join('');
}
function setPlayers() { act('SPY_SET_PLAYERS', { leftId: $('selLeft').value || null, rightId: $('selRight').value || null }); }

boot();
