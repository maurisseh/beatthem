let lastState = null;
let activeTab = 'board';

// ---------------- Login ----------------

window.onAuthLost = function () {
  document.getElementById('app-root').classList.add('hidden');
  document.getElementById('login-screen').classList.remove('hidden');
  document.getElementById('login-error').textContent = 'Sitzung abgelaufen — bitte erneut anmelden.';
};

async function doLogin() {
  const pw = document.getElementById('login-password').value;
  const errEl = document.getElementById('login-error');
  errEl.textContent = '';
  try {
    const res = await fetch('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: pw })
    });
    const data = await res.json();
    if (data.ok) {
      localStorage.setItem('modToken', data.token);
      startApp();
    } else {
      errEl.textContent = data.error || 'Anmeldung fehlgeschlagen.';
    }
  } catch (e) {
    errEl.textContent = 'Verbindung zum Server fehlgeschlagen.';
  }
}

async function checkExistingLogin() {
  const token = localStorage.getItem('modToken');
  if (!token) return;
  try {
    const res = await fetch('/api/validate', { headers: { 'x-auth-token': token } });
    const data = await res.json();
    if (data.ok) startApp();
  } catch (e) {
    // Server evtl. noch nicht erreichbar — Login-Screen bleibt sichtbar
  }
}

function startApp() {
  document.getElementById('login-screen').classList.add('hidden');
  document.getElementById('app-root').classList.remove('hidden');
  const liveEs = connectLiveState((state) => {
    lastState = state;
    autoBackupTick(state);
    const gs = document.getElementById('game-select'); if (gs && document.activeElement !== gs) gs.value = ['spy', 'lobby'].includes(state.activeGame) ? state.activeGame : 'jeopardy';
    applyThemeColors(state.settings);
    applyGlowSettings(state.settings);
    renderBoardSelect(state);
    if (activeTab === 'board') renderBoardTab(state);
    if (activeTab === 'setup') renderSetupTab(state);
    if (activeTab === 'players') renderPlayersTab(state);
    if (activeTab === 'settings') renderSettingsTab(state);
  });
  ChatQuizMod.attach(liveEs); // Chat-Quiz: Fenster, Antworten aus dem Twitch-Chat
}

checkExistingLogin();

// ---------------- Automatisches Backup im Browser (gegen Render-Neustarts) ----------------
// Der Moderator-Browser legt alle paar Sekunden nach einer Änderung eine Kopie des Spielstands
// (inkl. Bilder) in IndexedDB ab. Startet der Server leer (Render hat ihn schlafen gelegt und die
// Dateien gelöscht), spielt dieser Browser die Kopie automatisch zurück.
const BACKUP_DB = 'beat-the-m-backup';
function idb() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(BACKUP_DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
async function idbGet(key) {
  const db = await idb();
  return new Promise((res, rej) => { const q = db.transaction('kv').objectStore('kv').get(key); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
}
async function idbSet(key, val) {
  const db = await idb();
  return new Promise((res, rej) => { const t = db.transaction('kv', 'readwrite'); t.objectStore('kv').put(val, key); t.oncomplete = () => res(); t.onerror = () => rej(t.error); });
}

let backupTimer = null, restoring = false, lastBackupAt = 0;
function showBanner(text, color) {
  let b = document.getElementById('mod-banner');
  if (!b) {
    b = document.createElement('div');
    b.id = 'mod-banner';
    b.style.cssText = 'position:fixed;left:50%;top:12px;transform:translateX(-50%);z-index:9999;padding:10px 18px;border-radius:10px;font-weight:700;font-size:14px;box-shadow:0 6px 24px rgba(0,0,0,.5);max-width:90vw;';
    document.body.appendChild(b);
  }
  b.style.background = color || '#1f8a4c'; b.style.color = '#fff';
  b.textContent = text;
  clearTimeout(b._t); b._t = setTimeout(() => b.remove(), 9000);
}

async function autoBackupTick(state) {
  try {
    if (state.meta && state.meta.fresh) {
      if (restoring) return;
      const saved = await idbGet('latest');
      if (saved && saved.data) {
        restoring = true;
        showBanner('Server war leer (neu gestartet) – stelle deinen Spielstand aus dem Browser-Backup wieder her …', '#c27c0e');
        await sendAction('IMPORT_STATE', saved.data);
        showBanner('✓ Spielstand wiederhergestellt (Backup vom ' + new Date(saved.at).toLocaleString('de-DE') + ')');
        restoring = false;
      } else {
        showBanner('Der Server hat keinen gespeicherten Spielstand. Tipp: Backup-Datei im Tab Einstellungen einspielen.', '#c0392b');
      }
      return;
    }
    // Sicherung 8 s nach der letzten Änderung (höchstens alle 8 s)
    clearTimeout(backupTimer);
    backupTimer = setTimeout(async () => {
      try {
        const res = await fetch('/api/state?full=1', { headers: { 'x-auth-token': localStorage.getItem('modToken') || '' } });
        if (!res.ok) return;
        const full = await res.json();
        if (!full.meta || full.meta.fresh) return;
        delete full.serverNow;
        await idbSet('latest', { at: Date.now(), data: full });
        lastBackupAt = Date.now();
        const el = document.getElementById('backup-info');
        if (el) el.textContent = 'Browser-Backup: ' + new Date(lastBackupAt).toLocaleTimeString('de-DE');
      } catch (e) { /* IndexedDB evtl. gesperrt (privates Fenster) */ }
    }, 8000);
  } catch (e) { restoring = false; }
}

// ---------------- Backup Export/Import ----------------

async function exportState() {
  const res = await fetch('/api/state?full=1', { headers: { 'x-auth-token': localStorage.getItem('modToken') || '' } }); // inkl. Bilder (nur mit Login)
  const state = await res.json();
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `beat-the-m-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

function importState(event) {
  const file = event.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async () => {
    try {
      const data = JSON.parse(reader.result);
      if (!confirm('Aktuellen Spielstand mit dieser Backup-Datei überschreiben?')) return;
      await sendAction('IMPORT_STATE', data);
    } catch (e) {
      alert('Datei konnte nicht gelesen werden — ist es eine gültige Backup-JSON-Datei?');
    }
  };
  reader.readAsText(file);
  event.target.value = '';
}

// ---------------- Tabs ----------------

function switchTab(tab) {
  activeTab = tab;
  document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
  document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
  document.getElementById('panel-' + tab).classList.add('active');
  if (lastState) {
    if (tab === 'board') renderBoardTab(lastState);
    if (tab === 'setup') renderSetupTab(lastState);
    if (tab === 'players') renderPlayersTab(lastState);
    if (tab === 'settings') renderSettingsTab(lastState);
  }
}

// ---------------- Bretter ----------------

let editBoardId = null;      // Brett, das im Tab "Fragen & Kategorien" bearbeitet wird (unabhängig vom Live-Brett)
let pendingEditBoardId = null;

function renderBoardSelect(state) {
  const jp = state.games.jeopardy;
  const sel = document.getElementById('board-select');
  sel.innerHTML = '';
  jp.boards.forEach(b => {
    const opt = document.createElement('option');
    opt.value = b.id;
    opt.textContent = b.name;
    opt.selected = b.id === jp.activeBoardId;
    sel.appendChild(opt);
  });
}

function setActiveBoard(boardId) {
  sendAction('SET_ACTIVE_BOARD', { boardId });
}

function resetBoard(boardId) {
  if (confirm('Dieses Brett zurücksetzen (alle Fragen wieder offen)?')) sendAction('RESET_BOARD', { boardId });
}

function newId() {
  if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
  return 'b-' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}

// ---------------- Board-Tab ----------------

function renderBoardTab(state) {
  const jp = state.games.jeopardy;
  const board = currentBoard(state);
  const area = document.getElementById('mod-board-area');
  area.innerHTML = '';
  renderTurnBar(state);

  // Werkzeugzeile: Brettname, Fortschritt, Zurücksetzen
  let total = 0, done = 0;
  board.categories.forEach(c => c.questions.forEach(q => { total++; if (q.answered) done++; }));
  const tools = document.getElementById('board-tools');
  tools.innerHTML = `<span>Brett: <b>${escapeHtml(board.name)}</b> · ${done}/${total} abgehakt</span>
    <button class="btn-secondary" style="padding:5px 12px;font-size:12px;" onclick="resetBoard('${board.id}')">↺ Dieses Brett zurücksetzen</button>${ChatQuizMod.toolsHtml()}`;

  if (jp.activeQuestion) {
    const ref = jp.activeQuestion;
    const refBoard = jp.boards.find(b => b.id === ref.boardId);
    const cat = refBoard ? refBoard.categories.find(c => c.id === ref.catId) : null;
    const q = cat ? cat.questions.find(q => q.id === ref.qId) : null;
    if (!q) { area.innerHTML = '<p>Frage nicht gefunden.</p>'; return; }

    const panel = document.createElement('div');
    panel.className = 'question-panel';
    panel.innerHTML = `
      <div class="question-card">
        <div class="question-value">${escapeHtml(cat.name)} — ${q.value} Punkte</div>
        <div class="question-text">${escapeHtml(q.question || (q.mediaType === 'image' || q.mediaType === 'audio' ? '' : '(Keine Frage hinterlegt — im Tab "Fragen & Kategorien" ausfüllen)'))}</div>
        ${q.mediaType === 'image' ? `<img class="mod-q-img" src="${questionImageUrl(q)}" alt="">` : ''}
        ${q.mediaType === 'audio' ? soundControlsHtml(jp, q) : ''}
        ${jp.showAnswer ? `<div class="answer-text">${escapeHtml(q.answer || '(Keine Antwort hinterlegt)')}</div>` : ''}
      </div>
      <div class="controls-row">
        <button class="btn-primary" onclick="sendAction('TOGGLE_ANSWER')">${jp.showAnswer ? 'Antwort verbergen' : 'Antwort anzeigen'}</button>
        <button class="btn-secondary" onclick="markAnsweredAndClose('${ref.boardId}','${ref.catId}','${ref.qId}')">Als beantwortet markieren &amp; schließen</button>
        <button class="btn-secondary" onclick="sendAction('CLOSE_QUESTION')">Nur schließen (offen lassen)</button>
      </div>
      <div id="mod-cq"></div>
      <div class="assign-points" id="assign-points"></div>
    `;
    area.appendChild(panel);
    ChatQuizMod.paint();
    renderAnswerControls(state, q);
    return;
  }

  const wrap = document.createElement('div');
  wrap.className = 'board-wrap';
  const grid = document.createElement('div');
  grid.className = 'board-grid';
  const cats = board.categories;
  const rows = Math.max(1, ...cats.map(c => c.questions.length));
  grid.style.gridTemplateColumns = `repeat(${cats.length}, 1fr)`;

  cats.forEach(cat => {
    const header = document.createElement('div');
    header.className = 'cat-header';
    header.textContent = cat.name;
    grid.appendChild(header);
  });

  for (let row = 0; row < rows; row++) {
    cats.forEach(cat => {
      const q = cat.questions[row];
      const cell = document.createElement('div');
      if (!q) { cell.className = 'cell answered'; grid.appendChild(cell); return; }
      cell.className = 'cell' + (q.answered ? ' answered' : ' clickable');
      cell.textContent = q.value;
      if (!q.answered) {
        cell.onclick = () => sendAction('OPEN_QUESTION', { boardId: board.id, catId: cat.id, qId: q.id });
      }
      grid.appendChild(cell);
    });
  }

  wrap.appendChild(grid);
  area.appendChild(wrap);
}

function renderAnswerControls(state, q) {
  const jp = state.games.jeopardy;
  const el = document.getElementById('assign-points');
  const tried = jp.triedIds || [];
  const active = state.players.find(p => p.id === state.activePlayerId);
  const left = state.players.filter(p => !tried.includes(p.id));
  const penalty = state.settings.wrongPenalty !== false;
  let html = '';

  // ---- Timer ----
  const t = jp.timer || {};
  html += `<div class="timer-box">
    <span class="timer-display" id="mod-timer">${formatTimer(timerSecondsLeft(t))}</span>
    <label style="margin:0;">Sekunden</label>
    <input type="number" id="timer-secs" min="1" max="3600" value="${t.duration || 30}" style="width:80px;" onchange="sendAction('TIMER_SET_DURATION',{seconds:this.value})">
    <button class="btn-primary" onclick="sendAction('TIMER_START',{seconds:document.getElementById('timer-secs').value})">▶ Start</button>
    ${t.running ? `<button class="btn-secondary" onclick="sendAction('TIMER_PAUSE')">⏸ Pause</button>`
      : (t.visible && t.remainingMs > 0 ? `<button class="btn-secondary" onclick="sendAction('TIMER_RESUME')">⏵ Weiter</button>` : '')}
    ${t.visible ? `<button class="btn-secondary" onclick="sendAction('TIMER_RESET')">✕ Ausblenden</button>` : ''}
  </div>`;

  if (!state.players.length) {
    html += '<p class="hint">Keine Spieler angelegt (Tab „Spieler“).</p>';
  } else if (active && !tried.includes(active.id)) {
    // ---- Richtig / Falsch für den Spieler, der dran ist ----
    html += `<h3>Dran: <span style="color:${active.color}">${escapeHtml(active.name)}</span></h3>
      <div class="answer-btns">
        <button class="btn-right" onclick="sendAction('ANSWER_CORRECT')">✔ ANTWORT RICHTIG <small>+${q.value}</small></button>
        <button class="btn-wrong" onclick="sendAction('ANSWER_WRONG')">✘ ANTWORT FALSCH <small>${penalty ? '−' + Math.round(q.value / 2) : '±0'}</small></button>
      </div>`;
  } else {
    // ---- Nach "falsch": weitergeben (Klau) oder beenden ----
    html += `<h3>${tried.length ? 'Falsch beantwortet – weitergeben?' : 'Niemand ist dran'}</h3><div class="answer-btns">`;
    left.forEach(p => {
      html += `<button class="turn-btn" style="--pc:${p.color}" onclick="sendAction('NEXT_ANSWERER',{id:'${p.id}'})">→ ${escapeHtml(p.name)}</button>`;
    });
    html += `<button class="btn-secondary" onclick="sendAction('END_QUESTION')">Niemand – Frage beenden</button></div>`;
  }
  html += `<div class="answer-btns" style="margin-top:10px;">
    ${tried.length && active && !tried.includes(active.id) ? '' : ''}
    ${tried.length || !active ? '' : `<button class="btn-secondary" onclick="sendAction('NEXT_ANSWERER')">Anderen Spieler drannehmen</button>`}
  </div>`;
  html += '<div class="scorerow">' + state.players.map(p => `<span class="score-chip" style="--player-color:${p.color}"><span class="score-name">${escapeHtml(p.name)}</span> <span class="score-value">${p.score}</span>${tried.includes(p.id) ? ' ✘' : ''}</span>`).join('') + '</div>';
  el.innerHTML = html;
}

// Timer-Anzeige im Moderator läuft lokal weiter (Server schickt nur Start-Zeitpunkt)
setInterval(() => {
  const el = document.getElementById('mod-timer');
  if (el && lastState) {
    const sec = timerSecondsLeft(lastState.games.jeopardy.timer);
    el.textContent = formatTimer(sec);
    el.classList.toggle('low', sec <= 5 && lastState.games.jeopardy.timer.visible);
  }
}, 250);

async function markAnsweredAndClose(boardId, catId, qId) {
  await sendAction('MARK_ANSWERED', { boardId, catId, qId, answered: true });
  await sendAction('CLOSE_QUESTION'); // löst ggf. automatisch die Gewinner-Animation aus
}

// ---------------- Setup-Tab ----------------

const MAX_CATEGORIES = 8;

function editedBoard(state) {
  const jp = state.games.jeopardy;
  if (pendingEditBoardId && jp.boards.some(b => b.id === pendingEditBoardId)) {
    editBoardId = pendingEditBoardId;
    pendingEditBoardId = null;
  }
  if (!jp.boards.some(b => b.id === editBoardId)) editBoardId = jp.activeBoardId;
  return jp.boards.find(b => b.id === editBoardId);
}

function renderSetupTab(state) {
  const jp = state.games.jeopardy;
  const board = editedBoard(state);

  // ----- Werkzeugleiste: Brett wählen / benennen / Punktwerte / neu / löschen -----
  const tb = document.getElementById('board-toolbar');
  tb.innerHTML = `
    <div class="tb-group" style="flex:1 1 200px;">
      <label>Brett bearbeiten</label>
      <select id="edit-board-select">
        ${jp.boards.map(b => `<option value="${b.id}" ${b.id === board.id ? 'selected' : ''}>${escapeHtml(b.name)}${b.id === jp.activeBoardId ? ' (live)' : ''}</option>`).join('')}
      </select>
    </div>
    <div class="tb-group" style="flex:1 1 180px;">
      <label>Name des Bretts</label>
      <input type="text" id="board-name" value="${escapeAttr(board.name)}">
    </div>
    <div class="tb-group" style="flex:1 1 220px;">
      <label>Punktwerte (= Zeilen, 1–8)</label>
      <input type="text" id="board-values" value="${board.values.join(', ')}" title="z. B. 100, 200, 300, 400, 500">
    </div>
    <div class="tb-group tb-actions">
      <button class="btn-primary" id="board-live-btn" ${board.id === jp.activeBoardId ? 'disabled style="opacity:.4;cursor:default"' : ''}>▶ Live schalten</button>
      <button class="btn-secondary" id="board-new-btn">＋ Neues Brett</button>
      <button class="btn-danger" id="board-del-btn" ${jp.boards.length <= 1 ? 'disabled style="opacity:.4;cursor:default"' : ''}>Löschen</button>
    </div>`;

  document.getElementById('edit-board-select').onchange = (e) => { editBoardId = e.target.value; renderSetupTab(lastState); };
  document.getElementById('board-name').onchange = (e) => sendAction('RENAME_BOARD', { boardId: board.id, name: e.target.value });
  document.getElementById('board-values').onchange = (e) => {
    const values = e.target.value.split(/[,;\s]+/).map(Number).filter(n => Number.isFinite(n) && n >= 0);
    if (!values.length || values.length > 8) { alert('Bitte 1 bis 8 Punktwerte angeben, z. B. 100, 200, 300, 400, 500'); renderSetupTab(lastState); return; }
    if (values.length < board.values.length) {
      const lost = board.categories.some(c => c.questions.slice(values.length).some(q => q.question || q.answer || (q.mediaType || 'none') !== 'none'));
      if (lost && !confirm('Es gibt dann weniger Zeilen — befüllte Fragen in den letzten Zeilen gehen verloren. Fortfahren?')) { renderSetupTab(lastState); return; }
    }
    sendAction('SET_BOARD_VALUES', { boardId: board.id, values });
  };
  document.getElementById('board-live-btn').onclick = () => sendAction('SET_ACTIVE_BOARD', { boardId: board.id });
  document.getElementById('board-new-btn').onclick = () => {
    const name = prompt('Name des neuen Bretts:', 'Brett ' + (jp.boards.length + 1));
    if (name === null) return;
    const id = newId();
    pendingEditBoardId = id;
    sendAction('ADD_BOARD', { id, name: name.trim() || undefined, values: board.values });
  };
  document.getElementById('board-del-btn').onclick = () => {
    if (jp.boards.length <= 1) return;
    if (confirm(`Brett „${board.name}“ mit allen Fragen wirklich löschen?`)) sendAction('DELETE_BOARD', { boardId: board.id });
  };

  // ----- Kategorienanzahl -----
  const stepper = document.getElementById('cat-stepper');
  stepper.innerHTML = `
    <span style="font-weight:700;">Kategorien (${escapeHtml(board.name)}):</span>
    <button class="btn-icon" id="cat-minus" title="Letzte Kategorie entfernen" ${board.categories.length <= 1 ? 'disabled' : ''}>−</button>
    <span class="count">${board.categories.length}</span>
    <button class="btn-icon" id="cat-plus" title="Kategorie hinzufügen" ${board.categories.length >= MAX_CATEGORIES ? 'disabled' : ''}>+</button>
    <span class="hint" style="margin:0;">min. 1, max. ${MAX_CATEGORIES}</span>
  `;
  document.getElementById('cat-plus').onclick = () => sendAction('ADD_CATEGORY', { boardId: board.id });
  document.getElementById('cat-minus').onclick = () => {
    const last = board.categories[board.categories.length - 1];
    const hasContent = last.questions.some(q => q.question || q.answer || (q.mediaType || 'none') !== 'none');
    if (hasContent && !confirm(`Kategorie „${last.name}“ enthält Fragen. Wirklich entfernen?`)) return;
    sendAction('REMOVE_CATEGORY', { boardId: board.id, catId: last.id });
  };

  // ----- Kategorie-Karten -----
  const grid = document.getElementById('setup-grid');
  grid.innerHTML = '';

  board.categories.forEach((cat, ci) => {
    const card = document.createElement('div');
    card.className = 'setup-cat';

    const head = document.createElement('div');
    head.className = 'cat-head';
    const nameInput = document.createElement('input');
    nameInput.type = 'text';
    nameInput.className = 'cat-name';
    nameInput.value = cat.name;
    nameInput.placeholder = 'Kategoriename';
    nameInput.onchange = () => sendAction('EDIT_CATEGORY_NAME', { boardId: board.id, catId: cat.id, name: nameInput.value });
    head.appendChild(nameInput);

    // Bilder-Stapel: mehrere Bilder wählen -> füllen die Fragen der Kategorie der Reihe nach
    const stackLabel = document.createElement('label');
    stackLabel.className = 'btn-secondary avatar-btn';
    stackLabel.title = 'Mehrere Bilder wählen: jedes Bild wird eine Frage (Antwort = Dateiname)';
    stackLabel.style.cssText = 'padding:4px 10px;font-size:12px;white-space:nowrap;';
    stackLabel.textContent = '🖼 Bilder-Stapel';
    const stackInput = document.createElement('input');
    stackInput.type = 'file'; stackInput.multiple = true; stackInput.accept = 'image/*'; stackInput.className = 'hidden';
    stackInput.onchange = () => fillCategoryWithImages(board, ci, [...stackInput.files]).finally(() => { stackInput.value = ''; });
    stackLabel.appendChild(stackInput);
    head.appendChild(stackLabel);
    // Sound-Stapel: mehrere Sounds wählen -> jede Datei wird eine Frage (z. B. reine Sound-Kategorie)
    const sStackLabel = document.createElement('label');
    sStackLabel.className = 'btn-secondary avatar-btn';
    sStackLabel.title = 'Mehrere Sounds wählen: jeder Sound wird eine Frage (Antwort = Dateiname)';
    sStackLabel.style.cssText = 'padding:4px 10px;font-size:12px;white-space:nowrap;';
    sStackLabel.textContent = '🔊 Sound-Stapel';
    const sStackInput = document.createElement('input');
    sStackInput.type = 'file'; sStackInput.multiple = true; sStackInput.accept = 'audio/*,.mp3,.m4a,.wav,.ogg,.aac'; sStackInput.className = 'hidden';
    sStackInput.onchange = () => fillCategoryWithSounds(board, ci, [...sStackInput.files]).finally(() => { sStackInput.value = ''; });
    sStackLabel.appendChild(sStackInput);
    head.appendChild(sStackLabel);
    card.appendChild(head);

    cat.questions.forEach(q => {
      const qWrap = document.createElement('div');
      qWrap.className = 'setup-q';

      const valueLabel = document.createElement('div');
      valueLabel.className = 'q-value';
      valueLabel.textContent = q.value + ' Punkte';
      qWrap.appendChild(valueLabel);

      const qInput = document.createElement('textarea');
      qInput.placeholder = 'Frage...';
      qInput.value = q.question;
      qInput.onchange = () => sendAction('EDIT_QUESTION', { boardId: board.id, catId: cat.id, qId: q.id, question: qInput.value });
      qWrap.appendChild(qInput);

      const aInput = document.createElement('textarea');
      aInput.placeholder = 'Antwort...';
      aInput.value = q.answer;
      aInput.style.minHeight = '32px';
      aInput.onchange = () => sendAction('EDIT_QUESTION', { boardId: board.id, catId: cat.id, qId: q.id, answer: aInput.value });
      qWrap.appendChild(aInput);

      // Bild ODER Sound zur Frage
      const media = document.createElement('div');
      media.className = 'q-media';
      if (q.mediaType === 'audio') {
        const play = document.createElement('button');
        play.className = 'btn-icon';
        play.style.cssText = 'width:30px;height:30px;font-size:13px;';
        play.title = 'Vorhören (nur hier, nicht im Stream)';
        play.textContent = '▶';
        play.onclick = () => previewSound(q, play);
        const nm = document.createElement('span');
        nm.className = 'mname';
        nm.textContent = '🔊 ' + (q.mediaName || 'Sound');
        const rm = document.createElement('button');
        rm.className = 'btn-icon';
        rm.style.cssText = 'width:24px;height:24px;font-size:12px;';
        rm.title = 'Sound entfernen';
        rm.textContent = '✕';
        rm.onclick = () => sendAction('EDIT_QUESTION_MEDIA', { boardId: board.id, catId: cat.id, qId: q.id, mediaType: 'none', mediaData: '' });
        media.append(play, nm, rm);
      }
      if (q.mediaType === 'image') {
        const im = document.createElement('img');
        im.src = questionImageUrl(q);
        im.alt = '';
        const nm = document.createElement('span');
        nm.className = 'mname';
        nm.textContent = q.mediaName || 'Bild';
        const rm = document.createElement('button');
        rm.className = 'btn-icon';
        rm.style.cssText = 'width:24px;height:24px;font-size:12px;';
        rm.title = 'Bild entfernen';
        rm.textContent = '✕';
        rm.onclick = () => sendAction('EDIT_QUESTION_MEDIA', { boardId: board.id, catId: cat.id, qId: q.id, mediaType: 'none', mediaData: '' });
        media.append(im, nm, rm);
      }
      const upLabel = document.createElement('label');
      upLabel.className = 'btn-secondary avatar-btn';
      upLabel.style.cssText = 'padding:3px 9px;font-size:12px;';
      upLabel.textContent = q.mediaType === 'image' ? '🖼 ändern' : '🖼 Bild';
      const upInput = document.createElement('input');
      upInput.type = 'file'; upInput.accept = 'image/*'; upInput.className = 'hidden';
      upInput.onchange = async () => {
        const f = upInput.files[0];
        if (!f) return;
        try {
          const img = await readQuestionImage(f);
          sendAction('EDIT_QUESTION_MEDIA', { boardId: board.id, catId: cat.id, qId: q.id, mediaType: 'image', mediaData: img.dataUrl, mediaName: img.name });
        } catch (e) { alert('Bild konnte nicht gelesen werden.'); }
        upInput.value = '';
      };
      upLabel.appendChild(upInput);
      if (q.mediaType !== 'audio') media.appendChild(upLabel);
      // Sound hochladen (ersetzt ein Bild – eine Frage hat entweder Bild oder Sound)
      const sndLabel = document.createElement('label');
      sndLabel.className = 'btn-secondary avatar-btn';
      sndLabel.style.cssText = 'padding:3px 9px;font-size:12px;';
      sndLabel.textContent = q.mediaType === 'audio' ? '🔊 ändern' : '🔊 Sound';
      sndLabel.title = 'Kurze Audiodatei (mp3, m4a, wav, ogg), ideal 5–10 Sekunden';
      const sndInput = document.createElement('input');
      sndInput.type = 'file'; sndInput.accept = 'audio/*,.mp3,.m4a,.wav,.ogg,.aac'; sndInput.className = 'hidden';
      sndInput.onchange = async () => {
        const f = sndInput.files[0];
        sndInput.value = '';
        if (!f) return;
        try {
          const snd = await readQuestionSound(f);
          if (snd) sendAction('EDIT_QUESTION_MEDIA', { boardId: board.id, catId: cat.id, qId: q.id, mediaType: 'audio', mediaData: snd.dataUrl, mediaName: snd.name });
        } catch (e) { alert('Sound konnte nicht gelesen werden: ' + (e && e.message ? e.message : f.name)); }
      };
      sndLabel.appendChild(sndInput);
      if (q.mediaType !== 'image') media.appendChild(sndLabel);
      qWrap.appendChild(media);

      card.appendChild(qWrap);
    });

    grid.appendChild(card);
  });
}

// ---------------- Bilder für Fragen ----------------

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onerror = reject;
    r.onload = () => resolve(r.result);
    r.readAsDataURL(file);
  });
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onerror = reject;
    img.onload = () => resolve(img);
    img.src = src;
  });
}

// Verkleinert auf max. 800 × 600 und hält die Datei klein (Flaggen/Logos bleiben PNG mit Transparenz,
// Fotos werden JPEG). Das Bild liegt später einzeln auf dem Server, nicht im Live-State.
async function readQuestionImage(file) {
  const img = await loadImage(await fileToDataUrl(file));
  let w = img.naturalWidth || 800, h = img.naturalHeight || 533;
  const scale = Math.min(1, 800 / w, 600 / h);
  w = Math.max(1, Math.round(w * scale));
  h = Math.max(1, Math.round(h * scale));
  const draw = (white) => {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d');
    if (white) { ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, w, h); }
    ctx.drawImage(img, 0, 0, w, h);
    return c;
  };
  const pngLike = /png|svg|gif|webp/i.test(file.type);
  let out = pngLike ? draw(false).toDataURL('image/png') : draw(true).toDataURL('image/jpeg', 0.85);
  if (pngLike && out.length > 400000) out = draw(true).toDataURL('image/jpeg', 0.85); // zu groß -> JPEG
  return { name: file.name, dataUrl: out };
}

// "south_africa.png" -> "South Africa"
function prettyName(filename) {
  let n = filename.replace(/\.[^.]+$/, '').replace(/[_\-]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (n === n.toLowerCase()) n = n.replace(/\b\p{L}/gu, c => c.toUpperCase());
  return n;
}

function naturalSort(files) {
  return files.slice().sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
}

// Bilder-Stapel: jedes Bild -> eine Frage der Kategorie (Antwort = Dateiname, Fragetext frei wählbar)
async function fillCategoryWithImages(board, catIndex, files) {
  if (!files.length) return;
  const cat = board.categories[catIndex];
  const rows = cat.questions.length;
  const existing = (cat.questions.find(q => q.question) || {}).question;
  const text = prompt(`Fragetext für alle ${Math.min(files.length, rows)} Bilder der Kategorie „${cat.name}“\n(Die Antwort wird aus dem Dateinamen gebildet, z. B. deutschland.png → „Deutschland“):`, existing || 'Was ist das?');
  if (text === null) return;
  document.body.style.cursor = 'progress';
  try {
    const sorted = naturalSort(files).slice(0, rows);
    const questions = [];
    for (let i = 0; i < sorted.length; i++) {
      const img = await readQuestionImage(sorted[i]);
      questions.push({ k: catIndex + 1, f: i + 1, question: text, answer: prettyName(sorted[i].name), media: { name: img.name, dataUrl: img.dataUrl } });
    }
    await sendAction('IMPORT_BOARD', { boardId: board.id, replace: false, questions });
    if (files.length > rows) alert(`Die Kategorie hat nur ${rows} Fragen — ${files.length - rows} Bild(er) wurden nicht verwendet.\nTipp: Punktwerte oben um weitere Zeilen ergänzen.`);
  } catch (e) {
    alert('Bilder konnten nicht verarbeitet werden.');
  } finally {
    document.body.style.cursor = '';
  }
}

// ---------------- Sounds für Fragen ----------------

const SOUND_MAX_BYTES = 2 * 1024 * 1024; // 2 MB – reicht für 10–20 s mp3; wav bitte vorher kürzen/umwandeln
function isSoundFile(file) { return /^audio\//i.test(file.type) || /\.(mp3|m4a|aac|wav|ogg|oga|opus|webm)$/i.test(file.name); }

// Länge einer Audiodatei in Sekunden (0, wenn der Browser sie nicht lesen kann)
function soundDuration(dataUrl) {
  return new Promise((resolve) => {
    const a = new Audio();
    const done = (v) => { a.src = ''; resolve(v); };
    a.preload = 'metadata';
    a.onloadedmetadata = () => done(isFinite(a.duration) ? a.duration : 0);
    a.onerror = () => done(-1);
    setTimeout(() => done(0), 4000);
    a.src = dataUrl;
  });
}

// Liest eine kurze Audiodatei ein (wird NICHT umgewandelt). Gibt null zurück, wenn abgebrochen.
async function readQuestionSound(file) {
  if (!isSoundFile(file)) throw new Error('keine Audiodatei');
  if (file.size > SOUND_MAX_BYTES) throw new Error(`zu groß (${(file.size / 1048576).toFixed(1)} MB, max. 2 MB) – bitte kürzen oder als mp3 speichern`);
  let dataUrl = await fileToDataUrl(file);
  if (!/^data:audio\//i.test(dataUrl)) { // manche Systeme liefern keinen Typ -> aus der Endung ergänzen
    const ext = (file.name.split('.').pop() || 'mp3').toLowerCase();
    const mime = { mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', webm: 'audio/webm' }[ext] || 'audio/mpeg';
    dataUrl = 'data:' + mime + ';base64,' + dataUrl.split(',')[1];
  }
  const sec = await soundDuration(dataUrl);
  if (sec < 0) throw new Error('Format wird vom Browser nicht unterstützt (am besten mp3)');
  if (sec > 20 && !confirm(`„${file.name}“ ist ${Math.round(sec)} Sekunden lang. Trotzdem verwenden? (Empfohlen: 5–10 s)`)) return null;
  return { name: file.name, dataUrl };
}

// Sound-Stapel: jeder Sound -> eine Frage der Kategorie (Antwort = Dateiname)
async function fillCategoryWithSounds(board, catIndex, files) {
  files = files.filter(isSoundFile);
  if (!files.length) { alert('Keine Audiodateien gewählt (mp3, m4a, wav, ogg).'); return; }
  const cat = board.categories[catIndex];
  const rows = cat.questions.length;
  const existing = (cat.questions.find(q => q.question) || {}).question;
  const text = prompt(`Fragetext für alle ${Math.min(files.length, rows)} Sounds der Kategorie „${cat.name}“\n(Die Antwort wird aus dem Dateinamen gebildet, z. B. mario_coin.mp3 → „Mario Coin“):`, existing || 'Was hörst du?');
  if (text === null) return;
  document.body.style.cursor = 'progress';
  try {
    const sorted = naturalSort(files).slice(0, rows);
    const questions = [], skipped = [];
    for (let i = 0; i < sorted.length; i++) {
      try {
        const snd = await readQuestionSound(sorted[i]);
        if (!snd) { skipped.push(sorted[i].name); continue; }
        questions.push({ k: catIndex + 1, f: i + 1, question: text, answer: prettyName(sorted[i].name), media: { name: snd.name, dataUrl: snd.dataUrl } });
      } catch (e) { skipped.push(sorted[i].name + ' (' + e.message + ')'); }
    }
    if (questions.length) await sendAction('IMPORT_BOARD', { boardId: board.id, replace: false, questions });
    const notes = [];
    if (skipped.length) notes.push('Nicht übernommen:\n• ' + skipped.join('\n• '));
    if (files.length > rows) notes.push(`Die Kategorie hat nur ${rows} Fragen — ${files.length - rows} Sound(s) wurden nicht verwendet.`);
    if (notes.length) alert(notes.join('\n\n'));
  } finally {
    document.body.style.cursor = '';
  }
}

// Vorhören im Moderator-Browser (geht NICHT in den Stream)
let previewAudio = null;
function previewSound(q, btn) {
  if (previewAudio) { previewAudio.pause(); const was = previewAudio._q === q.id; previewAudio = null; document.querySelectorAll('.preview-on').forEach(b => { b.classList.remove('preview-on'); b.textContent = b.dataset.label || '▶'; }); if (was) return; }
  previewAudio = new Audio(questionSoundUrl(q));
  previewAudio._q = q.id;
  if (btn) { btn.dataset.label = btn.textContent; btn.textContent = '⏹'; btn.classList.add('preview-on'); }
  const reset = () => { if (btn) { btn.textContent = btn.dataset.label || '▶'; btn.classList.remove('preview-on'); } if (previewAudio && previewAudio._q === q.id) previewAudio = null; };
  previewAudio.onended = reset;
  previewAudio.play().catch(reset);
}

// Live-Steuerung einer Sound-Frage (Tab „Spielbrett“)
function soundControlsHtml(jp, q) {
  const s = jp.sound || {};
  const live = s.playing && s.qId === q.id;
  return `<div class="sound-ctrl">
    ${soundVisualHtml(live)}
    <div class="sound-btns">
      <button class="btn-primary" onclick="sendAction('SOUND_PLAY',{qId:'${q.id}'})">${live ? '↻ Nochmal abspielen' : '▶ Im Stream abspielen'}</button>
      <button class="btn-secondary" onclick="sendAction('SOUND_STOP')" ${live ? '' : 'disabled'}>⏹ Stopp</button>
      <button class="btn-secondary" onclick="previewSound({id:'${q.id}',mediaVer:${Number(q.mediaVer) || 0}}, this)" title="Nur in diesem Browser hören, nicht im Stream">🎧 Vorhören</button>
    </div>
    <div class="hint" style="margin:0">${escapeHtml(q.mediaName || 'Sound')} · Ton läuft über die OBS-Browserquelle (Overlay).</div>
  </div>`;
}

// ---------------- Text-Import ----------------

const importPool = new Map(); // normalisierter Name -> { name, dataUrl }

function normName(s) {
  return String(s).toLowerCase().replace(/\.[^.]+$/, '').replace(/[^\p{L}\p{N}]+/gu, '');
}

function updatePoolInfo() {
  const el = document.getElementById('import-pool-info');
  if (!importPool.size) { el.textContent = 'Pool: leer'; return; }
  const names = [...importPool.values()].map(v => v.name);
  el.textContent = `Pool: ${names.length} Datei(en) — ${names.slice(0, 8).join(', ')}${names.length > 8 ? ' …' : ''}`;
}

async function onImportImages(event) {
  const files = [...event.target.files];
  if (!files.length) return;
  document.body.style.cursor = 'progress';
  for (const f of files) {
    try {
      const m = isSoundFile(f) ? await readQuestionSound(f) : await readQuestionImage(f);
      if (m) importPool.set(normName(f.name), { name: f.name, dataUrl: m.dataUrl });
    } catch (e) {
      alert('„' + f.name + '“ konnte nicht gelesen werden' + (e && e.message ? ': ' + e.message : '.'));
    }
  }
  document.body.style.cursor = '';
  event.target.value = '';
  updatePoolInfo();
}

function clearImportPool() {
  importPool.clear();
  updatePoolInfo();
}

// Anführungszeichen-Paare, die als Feldbeginn erkannt werden (auch typografische)
const QUOTE_CLOSERS = {
  '"': ['"'], '„': ['“', '”', '"'], '“': ['”', '"'], '”': ['”', '"'],
  '«': ['»'], '»': ['«'], "'": ["'", '’'], '‘': ['’', "'"], '’': ['’', "'"]
};

// Zerlegt  "Frage" , "Antwort" , "bild.png"  in Felder. Kommas in Anführungszeichen sind erlaubt,
// "" ergibt ein Anführungszeichen, \n einen Zeilenumbruch.
function parseFields(str) {
  const fields = [];
  const n = str.length;
  let i = 0;
  while (i < n) {
    while (i < n && /\s/.test(str[i])) i++;
    if (i >= n) break;
    let val = '';
    const ch = str[i];
    if (QUOTE_CLOSERS[ch]) {
      const closers = QUOTE_CLOSERS[ch];
      i++;
      while (i < n) {
        if (ch === '"' && str[i] === '"' && str[i + 1] === '"') { val += '"'; i += 2; continue; } // "" -> "
        if (str[i] === '\\' && QUOTE_CLOSERS[str[i + 1]]) { val += str[i + 1]; i += 2; continue; }  // \" -> "
        if (closers.includes(str[i])) {
          let j = i + 1;
          while (j < n && /\s/.test(str[j])) j++;
          if (j >= n || str[j] === ',') { i = j; break; } // echtes Ende des Feldes
        }
        val += str[i];
        i++;
      }
      if (str[i] === ',') i++;
    } else {
      let j = str.indexOf(',', i);
      if (j === -1) j = n;
      val = str.slice(i, j).trim();
      i = j + 1;
    }
    fields.push(val.replace(/\\n/g, '\n'));
  }
  return fields;
}

function stripQuotes(s) {
  const f = parseFields(s.trim());
  return (f.length ? f[0] : s).trim();
}

function parseImportText(text, board) {
  const out = { boardName: null, categories: {}, questions: [], warnings: [], images: 0, usedPool: new Set() };
  const rows = Math.max(1, ...board.categories.map(c => c.questions.length));

  text.split(/\r?\n/).forEach((raw, idx) => {
    const line = raw.trim();
    const no = idx + 1;
    if (!line || line.startsWith('#') || line.startsWith('//')) return;
    let m;

    if ((m = /^(?:BRETT|BOARD)\s*[:=]\s*(.+)$/i.exec(line))) { out.boardName = stripQuotes(m[1]); return; }

    if ((m = /^K\s*(\d+)\s*[:.\-]?\s*F\s*(\d+)\s*[:=\-]?\s*(.*)$/i.exec(line))) {
      const k = Number(m[1]), f = Number(m[2]);
      if (k < 1 || k > MAX_CATEGORIES) { out.warnings.push(`Zeile ${no}: Kategorie K${k} ist ungültig (erlaubt: 1–${MAX_CATEGORIES}).`); return; }
      if (f < 1 || f > rows) { out.warnings.push(`Zeile ${no}: F${f} gibt es nicht — das Brett hat ${rows} Fragen pro Kategorie (Punktwerte oben ändern).`); return; }
      const fields = parseFields(m[3]);
      if (!fields.length || (fields.length === 1 && !fields[0])) { out.warnings.push(`Zeile ${no}: K${k}:F${f} enthält keine Frage.`); return; }
      const item = { k, f, question: fields[0], answer: fields.length > 1 ? fields[1] : undefined };
      const ref = fields.length > 2 ? fields[2].trim() : '';
      if (ref) {
        const hit = importPool.get(normName(ref));
        const existing = (((board.categories[k - 1] || {}).questions || [])[f - 1]) || null;
        if (hit) {
          item.media = { name: hit.name, dataUrl: hit.dataUrl };
          out.usedPool.add(normName(ref));
          out.images++;
        } else if (existing && (existing.mediaType === 'image' || existing.mediaType === 'audio') &&
                   (normName(existing.mediaName || '') === normName(ref) || /^(bild|sound)-?k\d+f\d+$/i.test(ref.replace(/\.[^.]+$/, '')))) {
          // Bild/Sound ist schon am Brett (z. B. nach „Als Text laden“) -> behalten
        } else {
          out.warnings.push(`Zeile ${no}: Datei „${ref}“ ist nicht im Pool (oben „Bilder/Sounds hinzufügen“).`);
        }
      }
      out.questions.push(item);
      return;
    }

    if ((m = /^K\s*(\d+)\s*[:=\-]\s*(.+)$/i.exec(line))) {
      const k = Number(m[1]);
      if (k < 1 || k > MAX_CATEGORIES) { out.warnings.push(`Zeile ${no}: Kategorie K${k} ist ungültig (erlaubt: 1–${MAX_CATEGORIES}).`); return; }
      out.categories[k] = stripQuotes(m[2]);
      return;
    }

    out.warnings.push(`Zeile ${no}: nicht erkannt — „${line.slice(0, 60)}${line.length > 60 ? '…' : ''}“`);
  });
  return out;
}

async function runImport() {
  const board = editedBoard(lastState);
  const text = document.getElementById('import-text').value;
  const replace = document.getElementById('import-replace').checked;
  const resultEl = document.getElementById('import-result');

  if (!text.trim()) { resultEl.innerHTML = '<span class="warn">Bitte erst Text einfügen.</span>'; return; }
  const parsed = parseImportText(text, board);
  if (!parsed.questions.length && !Object.keys(parsed.categories).length && !parsed.boardName) {
    resultEl.innerHTML = '<span class="warn">Keine gültigen Zeilen erkannt.</span>' + renderWarnings(parsed.warnings);
    return;
  }
  if (replace && !confirm(`Brett „${board.name}“ wirklich komplett leeren und neu befüllen?`)) return;

  await sendAction('IMPORT_BOARD', {
    boardId: board.id,
    replace,
    boardName: parsed.boardName || undefined,
    categories: parsed.categories,
    questions: parsed.questions
  });

  const unused = [...importPool.keys()].filter(k => !parsed.usedPool.has(k)).length;
  resultEl.innerHTML =
    `<span class="ok">✓ ${parsed.questions.length} Frage(n) übernommen</span>` +
    ` · ${Object.keys(parsed.categories).length} Kategorienname(n)` +
    (parsed.images ? ` · ${parsed.images} Bild(er)/Sound(s)` : '') +
    (unused ? ` · <span class="warn">${unused} Datei(en) im Pool nicht verwendet</span>` : '') +
    renderWarnings(parsed.warnings);
}

function renderWarnings(list) {
  if (!list.length) return '';
  return `<div class="warn" style="margin-top:6px;">⚠ ${list.length} Hinweis(e):</div><ul class="warn">${list.map(w => `<li>${escapeHtml(w)}</li>`).join('')}</ul>`;
}

const quoteField = (s) => '"' + String(s).replace(/"/g, '""').replace(/\r?\n/g, '\\n') + '"';

function boardToText(board) {
  const lines = [`BRETT: ${board.name}`, ''];
  board.categories.forEach((cat, ci) => {
    lines.push(`K${ci + 1}: ${cat.name}`);
    cat.questions.forEach((q, qi) => {
      if (!q.question && !q.answer && (q.mediaType || 'none') === 'none') return;
      const fields = [q.question, q.answer];
      if (q.mediaType === 'image') fields.push(q.mediaName || `bild-K${ci + 1}F${qi + 1}`);
      if (q.mediaType === 'audio') fields.push(q.mediaName || `sound-K${ci + 1}F${qi + 1}`);
      lines.push(`K${ci + 1}:F${qi + 1}: ` + fields.map(quoteField).join(' , '));
    });
    lines.push('');
  });
  return lines.join('\n').trim() + '\n';
}

function loadBoardAsText() {
  const board = editedBoard(lastState);
  document.getElementById('import-text').value = boardToText(board);
  document.getElementById('import-result').innerHTML = '<span class="ok">Aktuelles Brett als Text geladen</span> — Bilder und Sounds bleiben beim erneuten Import erhalten.';
}

function insertImportExample() {
  document.getElementById('import-text').value =
`BRETT: Mein erstes Brett

K1: Geografie
K1:F1: "Hauptstadt von Frankreich?" , "Paris"
K1:F2: "Längster Fluss der Erde?" , "Nil"
K1:F3: "Wie viele Kontinente gibt es?" , "7"

K2: Flaggen
K2:F1: "Welches Land ist das?" , "Deutschland" , "deutschland.png"
K2:F2: "Welches Land ist das?" , "Frankreich" , "frankreich.png"

# Zeilen mit # sind Kommentare. Kategorien, die es noch nicht gibt, werden automatisch angelegt.`;
}

// ---------------- Players-Tab ----------------

function renderPlayersTab(state) {
  const list = document.getElementById('players-list');
  list.innerHTML = '';
  state.players.forEach(p => {
    const card = document.createElement('div');
    card.className = 'player-card' + (p.rosterId ? ' is-linked' : '');
    const thumb = p.avatar
      ? `<img src="${escapeAttr(p.avatar)}" alt="">`
      : '<span>?</span>';
    card.innerHTML = `
      <div class="avatar-thumb" style="--pc:${p.color}">${thumb}</div>
      <input type="color" value="${p.color}" onchange="sendAction('UPDATE_PLAYER',{id:'${p.id}',color:this.value})">
      <input type="text" value="${escapeAttr(p.name)}" onchange="sendAction('UPDATE_PLAYER',{id:'${p.id}',name:this.value})">
      ${p.rosterId
        ? `<a class="roster-badge" href="/admin.html#spieler" target="_top" title="Profil aus der Spieler-Datenbank – zählt fürs Leaderboard. Name/Avatar dauerhaft im Admin ändern.">✓ Profil</a>`
        : `<span class="roster-badge guest" title="Gast: zählt nicht fürs Leaderboard. Im Admin → Spieler &amp; Seasons verknüpfen.">Gast</span>`}
      <label class="btn-secondary avatar-btn" title="Avatar hochladen">🖼 Avatar
        <input type="file" accept="image/*" class="hidden" onchange="onAvatarFile(event,'${p.id}')">
      </label>
      ${p.avatar ? `<button class="btn-icon" title="Avatar entfernen" onclick="sendAction('UPDATE_PLAYER',{id:'${p.id}',avatar:''})">✕</button>` : ''}
      <div class="player-score-controls">
        <button class="btn-icon" onclick="sendAction('ADJUST_SCORE',{id:'${p.id}',delta:-100})">−100</button>
        <button class="btn-icon" onclick="sendAction('ADJUST_SCORE',{id:'${p.id}',delta:-10})">−10</button>
        <span>${p.score}</span>
        <button class="btn-icon" onclick="sendAction('ADJUST_SCORE',{id:'${p.id}',delta:10})">+10</button>
        <button class="btn-icon" onclick="sendAction('ADJUST_SCORE',{id:'${p.id}',delta:100})">+100</button>
      </div>
      <button class="btn-danger" onclick="if(confirm('Spieler entfernen?')) sendAction('REMOVE_PLAYER',{id:'${p.id}'})">✕</button>
    `;
    list.appendChild(card);
  });
}

// ---- Spieler-Datenbank: Profil in die Show holen ----
let rosterPickLoaded = 0;
async function loadRosterPick(force) {
  if (!force && Date.now() - rosterPickLoaded < 5000) return;
  rosterPickLoaded = Date.now();
  const sel = document.getElementById('rosterPick');
  try {
    const r = await fetch('/api/roster', { headers: { 'x-auth-token': localStorage.getItem('modToken') || '' }, cache: 'no-store' });
    if (!r.ok) return;
    const d = await r.json();
    const free = d.players.filter(p => !p.archived && !p.inShow).sort((a, b) => a.name.localeCompare(b.name, 'de'));
    sel.innerHTML = `<option value="">🏆 Aus Spieler-Datenbank holen … (${free.length})</option>` +
      free.map(p => `<option value="${escapeAttr(p.id)}">${escapeHtml(p.name)}</option>`).join('') +
      (free.length ? '' : '<option value="" disabled>– alle schon in der Show / noch keine Profile –</option>');
  } catch (e) { /* offline */ }
}
async function pickRosterPlayer(sel) {
  const id = sel.value;
  sel.value = '';
  if (!id) return;
  await fetch('/api/roster', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-auth-token': localStorage.getItem('modToken') || '' },
    body: JSON.stringify({ type: 'ADD_TO_SHOW', payload: { id } })
  });
  loadRosterPick(true);
}

function addPlayer() {
  const colors = ['#e74c3c', '#3498db', '#2ecc71', '#f1c40f', '#9b59b6', '#1abc9c', '#e67e22'];
  const color = colors[Math.floor(Math.random() * colors.length)];
  sendAction('ADD_PLAYER', { name: 'Neuer Spieler', color });
}

// ---------------- Settings-Tab ----------------

function renderSettingsTab(state) {
  const s = state.settings;
  document.getElementById('primaryColor').value = s.primaryColor;
  document.getElementById('secondaryColor').value = s.secondaryColor;
  document.getElementById('boardTextColor').value = s.boardTextColor;
  document.getElementById('showModeratorCam').checked = s.showModeratorCam !== false;
  document.getElementById('categoryColor').value = s.categoryColor || s.primaryColor;
  document.getElementById('camFrameColor').value = s.camFrameColor || s.secondaryColor;
  document.getElementById('camFrameWidth').value = s.camFrameWidth || 16;
  document.getElementById('camFrameWidthVal').textContent = s.camFrameWidth || 16;
  document.getElementById('autoWinner').checked = s.autoWinner !== false;
  document.getElementById('wrongPenalty').checked = s.wrongPenalty !== false;
  const logoPrev = document.getElementById('logo-preview');
  logoPrev.innerHTML = s.logoImage
    ? `<img src="${escapeAttr(s.logoImage)}" alt="">`
    : '<span class="hint">kein Logo</span>';

  document.getElementById('glowEnabled').checked = s.glowEnabled !== false;
  document.getElementById('glowColor').value = s.glowColor || '#FF4D8D';
  document.getElementById('glowBlur').value = s.glowBlur ?? 18;
  document.getElementById('glowBlurVal').textContent = s.glowBlur ?? 18;
  document.getElementById('glowIntensity').value = s.glowIntensity ?? 70;
  document.getElementById('glowIntensityVal').textContent = s.glowIntensity ?? 70;

  const preview = document.getElementById('bg-preview');
  preview.style.backgroundImage = s.backgroundImage ? `url("${s.backgroundImage}")` : 'none';
  preview.style.background = s.backgroundImage ? preview.style.backgroundImage : '#0d0f26';
  if (s.backgroundImage) {
    preview.style.backgroundSize = 'cover';
    preview.style.backgroundPosition = 'center';
  }

  const link = document.getElementById('overlay-link');
  const url = window.location.origin + '/overlay.html';
  link.innerHTML = `<a href="${url}" target="_blank">${url}</a>`;
  const mUrl = window.location.origin + '/overlay-mobile.html';
  document.getElementById('overlay-mobile-link').innerHTML = `<a href="${mUrl}" target="_blank">${mUrl}</a>`;
}

function updateSetting(key, value) {
  sendAction('SET_SETTINGS', { [key]: value });
}

function onBgFile(event) {
  const file = event.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    updateSetting('backgroundImage', reader.result);
  };
  reader.readAsDataURL(file);
}

// ---------------- Wer ist dran? ----------------

function renderTurnBar(state) {
  const bar = document.getElementById('turn-bar');
  bar.innerHTML = '<span class="turn-label">Dran (wechselt automatisch):</span>';
  state.players.forEach(p => {
    const btn = document.createElement('button');
    const isActive = state.activePlayerId === p.id;
    btn.className = 'turn-btn' + (isActive ? ' active' : '');
    btn.style.setProperty('--pc', p.color);
    btn.textContent = p.name;
    btn.onclick = () => sendAction('SET_ACTIVE_PLAYER', { id: isActive ? null : p.id });
    bar.appendChild(btn);
  });
  const none = document.createElement('button');
  none.className = 'btn-secondary';
  none.style.padding = '7px 14px';
  none.textContent = 'Niemand';
  none.onclick = () => sendAction('SET_ACTIVE_PLAYER', { id: null });
  bar.appendChild(none);

  // Gewinner-Animation manuell starten / beenden
  const shown = !!state.games.jeopardy.winnerShown;
  const win = document.createElement('button');
  win.className = (shown ? 'btn-danger' : 'btn-primary') + ' winner-btn';
  win.textContent = shown ? 'Gewinner ausblenden' : '🏆 Gewinner anzeigen';
  win.onclick = () => sendAction(shown ? 'HIDE_WINNER' : 'SHOW_WINNER');
  bar.appendChild(win);
}

// ---------------- Logo & Avatare (Bild einlesen + verkleinern) ----------------

// Transparenz (PNG) bleibt erhalten. Pixel-Art wird beim Verkleinern nicht weichgezeichnet.
function readImage(file, maxW, maxH, pixelArt) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = reject;
    reader.onload = () => {
      const img = new Image();
      img.onerror = reject;
      img.onload = () => {
        const scale = Math.min(1, maxW / img.width, maxH / img.height);
        if (scale === 1 && file.type === 'image/png') return resolve(reader.result);
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.width * scale));
        c.height = Math.max(1, Math.round(img.height * scale));
        const ctx = c.getContext('2d');
        ctx.imageSmoothingEnabled = !pixelArt;
        ctx.drawImage(img, 0, 0, c.width, c.height);
        resolve(c.toDataURL('image/png'));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

async function onLogoFile(event) {
  const file = event.target.files[0];
  if (!file) return;
  try {
    updateSetting('logoImage', await readImage(file, 1200, 300, false));
  } catch (e) {
    alert('Bild konnte nicht gelesen werden.');
  }
  event.target.value = '';
}

async function onAvatarFile(event, playerId) {
  const file = event.target.files[0];
  if (!file) return;
  try {
    const data = await readImage(file, 512, 512, true);
    sendAction('UPDATE_PLAYER', { id: playerId, avatar: data });
  } catch (e) {
    alert('Bild konnte nicht gelesen werden.');
  }
  event.target.value = '';
}

// ---------------- Utils ----------------

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}
function escapeAttr(str) {
  return String(str).replace(/"/g, '&quot;');
}
