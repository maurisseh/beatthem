// Jackpot — Admin-Tab „Spieler & Seasons“ (eigener Bereich, kein iframe)
// Spieler-Datenbank (feste Profile), Show-Spieler verknüpfen, Seasons, gewertete Spiele, Bonus/Korrektur, Export/Import.
// Server: /api/roster (GET Ansicht, POST { type, payload }), /api/roster/export – siehe server-roster.js
(function () {
  'use strict';
  const TOKEN_KEY = 'modToken';
  let root = null, data = null, es = null, reloadTimer = 0, filter = '', showAllResults = false, showOldApps = false;

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtDate = (ts) => ts ? new Date(ts).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '–';
  const fmtPts = (n) => (n > 0 ? '' : '') + Number(n || 0).toLocaleString('de-DE');
  const COLORS = ['#e74c3c', '#3498db', '#2ecc71', '#f1c40f', '#9b59b6', '#1abc9c', '#e67e22', '#ff4d8d', '#6d5bff'];

  function headers() { return { 'Content-Type': 'application/json', 'x-auth-token': localStorage.getItem(TOKEN_KEY) || '' }; }
  function authLost() { if (typeof window.JackpotAdminAuthLost === 'function') window.JackpotAdminAuthLost(); }

  async function load() {
    try {
      const r = await fetch('/api/roster', { headers: headers(), cache: 'no-store' });
      if (r.status === 401) return authLost();
      data = await r.json();
      render();
    } catch (e) { toast('Server nicht erreichbar', true); }
  }

  async function act(type, payload, okMsg) {
    try {
      const r = await fetch('/api/roster', { method: 'POST', headers: headers(), body: JSON.stringify({ type, payload }) });
      if (r.status === 401) { authLost(); return null; }
      const out = await r.json();
      if (!out.ok) { toast(out.error || 'Fehler', true); return null; }
      if (okMsg) toast(okMsg);
      await load();
      return out;
    } catch (e) { toast('Server nicht erreichbar', true); return null; }
  }

  function toast(msg, err) {
    let t = document.getElementById('rsToast');
    if (!t) { t = document.createElement('div'); t.id = 'rsToast'; t.className = 'toast'; document.body.appendChild(t); }
    t.textContent = msg; t.classList.toggle('is-err', !!err); t.classList.remove('hidden');
    clearTimeout(t._h); t._h = setTimeout(() => t.classList.add('hidden'), 2600);
  }

  // Bild verkleinern (max. 512 × 512, Pixel-Art bleibt scharf) → PNG-dataURL
  function readImage(file, max) {
    return new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onerror = reject;
      fr.onload = () => {
        const img = new Image();
        img.onerror = reject;
        img.onload = () => {
          const sc = Math.min(1, max / img.width, max / img.height);
          if (sc === 1 && file.type === 'image/png' && file.size < 1.5e6) return resolve(fr.result);
          const c = document.createElement('canvas');
          c.width = Math.max(1, Math.round(img.width * sc)); c.height = Math.max(1, Math.round(img.height * sc));
          const ctx = c.getContext('2d'); ctx.imageSmoothingEnabled = false;
          ctx.drawImage(img, 0, 0, c.width, c.height);
          resolve(c.toDataURL('image/png'));
        };
        img.src = fr.result;
      };
      fr.readAsDataURL(file);
    });
  }

  // ---------- Rendering ----------
  function avatarHtml(p, cls) {
    return `<span class="rs-av ${cls || ''}" style="--pc:${esc(p.color)}">${p.avatar ? `<img src="${esc(p.avatar)}" alt="">` : `<b>${esc((p.name || '?').slice(0, 1).toUpperCase())}</b>`}</span>`;
  }

  function render() {
    if (!root || !data) return;
    const season = data.seasons.find(s => s.id === data.currentSeasonId) || data.seasons[0];
    const rowById = {}; data.rows.forEach(r => (rowById[r.id] = r));
    const byId = {}; data.players.forEach(p => (byId[p.id] = p));
    const unlinked = data.showPlayers.filter(sp => !sp.rosterId);
    const q = filter.trim().toLowerCase();
    const players = data.players
      .filter(p => !q || p.name.toLowerCase().includes(q))
      .sort((a, b) => (a.archived - b.archived) || (b.inShow - a.inShow) || ((rowById[b.id] || {}).points || 0) - ((rowById[a.id] || {}).points || 0) || a.name.localeCompare(b.name, 'de'));
    const results = data.results.filter(r => showAllResults || r.seasonId === data.currentSeasonId);
    const seasonName = id => (data.seasons.find(s => s.id === id) || {}).name || id;

    root.innerHTML = `
      ${data.persistent ? '' : `<div class="rs-warn">⚠️ <b>Keine dauerhafte Speicherung:</b> <code>DATA_DIR</code> ist nicht gesetzt. Auf Render ist die Datenbank nach einem Neustart weg.
        Render-Disk unter <code>/var/data</code> einhängen und <code>DATA_DIR=/var/data</code> setzen. Bis dahin regelmäßig <b>Exportieren</b>.</div>`}

      ${appsHtml()}
      <div class="rs-grid">
        <section class="rs-card rs-season">
          <div class="rs-kicker">Aktuelle Season</div>
          <div class="rs-season-row">
            <input id="rsSeasonName" class="rs-input rs-season-name" value="${esc(season.name)}" maxlength="40" aria-label="Name der Season">
            <span class="rs-pill">seit ${fmtDate(season.startedAt).split(',')[0]}</span>
          </div>
          <p class="rs-sub">${results.filter(r => r.game !== 'manual' && r.league !== 'chat' && r.seasonId === season.id).length} gewertete Spiele · ${data.rows.filter(r => r.games).length} Spieler mit Punkten</p>
          <div class="rs-row">
            <a class="glass-btn" href="/leaderboard.html" target="_blank" rel="noopener">🏆 Leaderboard ansehen ↗</a>
            <button class="glass-btn" data-do="season-new" type="button">＋ Neue Season starten</button>
          </div>
          <div class="rs-row rs-row-sm">
            <button class="glass-btn" data-do="export" type="button">⬇ Datenbank exportieren</button>
            <label class="glass-btn">⬆ Importieren<input type="file" accept=".json,application/json" class="hidden" data-do="import"></label>
          </div>
        </section>

        <section class="rs-card rs-show">
          <div class="rs-kicker">In der aktuellen Show</div>
          ${data.showPlayers.length ? `<ul class="rs-showlist">${data.showPlayers.map(sp => {
            const linked = sp.rosterId && byId[sp.rosterId];
            return `<li>
              <span class="rs-dot" style="background:${esc(sp.color)}"></span>
              <span class="rs-showname">${esc(sp.name)}</span>
              ${linked ? `<span class="rs-tag ok">✓ Profil</span><button class="rs-link" data-do="unlink" data-id="${esc(sp.id)}" type="button">lösen</button>`
                : `<span class="rs-tag warn">Gast – zählt nicht</span>
                   <select class="rs-input rs-sel" data-do="link" data-id="${esc(sp.id)}" aria-label="Mit Profil verknüpfen">
                     <option value="">Mit Profil verknüpfen …</option>
                     ${data.players.filter(p => !p.archived && !p.inShow).map(p => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('')}
                   </select>
                   <button class="rs-link" data-do="create-one" data-id="${esc(sp.id)}" type="button">als neues Profil</button>`}
            </li>`;
          }).join('')}</ul>` : '<p class="rs-sub">Noch keine Spieler in der Show. Unten bei einem Profil „In Show holen“ klicken.</p>'}
          ${unlinked.length ? `<button class="glass-btn" data-do="create-all" type="button">Alle ${unlinked.length} Gäste als Profile anlegen</button>` : ''}
          <p class="rs-sub">Nur Spieler mit Profil bekommen Punkte ins Leaderboard. Gewertet wird automatisch: Quiz bei der Gewinner-Animation, Spy Master beim Endstand.</p>
        </section>
      </div>

      <section class="rs-card">
        <div class="rs-head">
          <h2>Spieler-Datenbank <span class="rs-count">${data.players.filter(p => !p.archived).length}</span></h2>
          <input id="rsFilter" class="rs-input rs-search" placeholder="Suchen …" value="${esc(filter)}" aria-label="Spieler suchen">
          <button class="glass-btn primary" data-do="add" type="button">＋ Neuer Spieler</button>
        </div>
        ${players.length ? `<div class="rs-players">${players.map(p => {
          const r = rowById[p.id] || { points: 0, games: 0, wins: 0 };
          return `<article class="rs-player${p.archived ? ' is-archived' : ''}${p.inShow ? ' is-inshow' : ''}" data-id="${esc(p.id)}">
            <label class="rs-avbox" title="Avatar hochladen (PNG, z. B. aus der Quiz Arena)">
              ${avatarHtml(p, 'big')}
              <input type="file" accept="image/*" class="hidden" data-do="avatar" data-id="${esc(p.id)}">
              <span class="rs-avedit">🖼</span>
            </label>
            <div class="rs-pmain">
              <div class="rs-prow">
                <input class="rs-input rs-pname" value="${esc(p.name)}" maxlength="40" data-do="name" data-id="${esc(p.id)}" aria-label="Name">
                <input type="color" class="rs-color" value="${esc(p.color)}" data-do="color" data-id="${esc(p.id)}" aria-label="Farbe">
              </div>
              <div class="rs-stats">
                <span><b>${fmtPts(r.points)}</b> Pkt</span>
                <span><b>${r.games}</b> Spiele</span>
                <span><b>${r.wins}</b> 🏆</span>
                ${r.games || r.points ? `<span class="rs-rank">#${r.rank}</span>` : ''}
              </div>
              <div class="rs-prow rs-tw" title="Twitch-Name: verbindet das Profil mit dem Chat (Chat-Liga-Punkte gehören dann zu diesem Profil)">
                <span class="rs-twicon">💬</span>
                <input class="rs-input rs-twin" value="${esc(p.twitchLogin || '')}" maxlength="40" placeholder="Twitch-Name" data-do="twitch" data-id="${esc(p.id)}" autocomplete="off" spellcheck="false" aria-label="Twitch-Name">
                ${p.twitchId ? '<span class="rs-tag ok" title="Twitch-ID bekannt">✓ verbunden</span>' : p.twitchLogin ? '<span class="rs-tag warn" title="Die Twitch-ID wird ergänzt, sobald die Person zum ersten Mal im Chat schreibt">⏳ wartet auf Chat</span>' : ''}
              </div>
              <div class="rs-prow rs-actions">
                ${p.archived ? '' : p.inShow
                  ? `<button class="rs-btn on" data-do="unshow" data-id="${esc(p.id)}" type="button">✓ In der Show</button>`
                  : `<button class="rs-btn" data-do="show" data-id="${esc(p.id)}" type="button">＋ In Show holen</button>`}
                <button class="rs-link" data-do="character" data-id="${esc(p.id)}" type="button" title="Pixel-Charakter bauen – wird als Avatar übernommen">🎨 Charakter</button>
                ${p.avatar ? `<button class="rs-link" data-do="avatar-del" data-id="${esc(p.id)}" type="button">Avatar weg</button>` : ''}
                <button class="rs-link" data-do="archive" data-id="${esc(p.id)}" data-v="${p.archived ? '' : '1'}" type="button">${p.archived ? 'Reaktivieren' : 'Archivieren'}</button>
                <button class="rs-link danger" data-do="delete" data-id="${esc(p.id)}" type="button">Löschen</button>
              </div>
            </div>
          </article>`;
        }).join('')}</div>` : `<p class="rs-sub">${q ? 'Niemand gefunden.' : 'Noch keine Spieler. Leg die Stammspieler einmal an – danach holst du sie mit einem Klick in jede Show.'}</p>`}
      </section>

      <div class="rs-grid">
        <section class="rs-card">
          <div class="rs-head">
            <h2>Gewertete Spiele</h2>
            <label class="rs-check"><input type="checkbox" data-do="all-results" ${showAllResults ? 'checked' : ''}> alle Seasons</label>
          </div>
          ${results.length ? `<ul class="rs-results">${results.map(r => `
            <li class="${r.void ? 'is-void' : ''}">
              <div class="rs-rhead">
                <span class="rs-game g-${esc(r.game)}">${esc(r.label)}</span>${r.league === 'chat' ? '<span class="rs-tag chat">💬 Chat-Liga</span>' : ''}
                <span class="rs-when">${fmtDate(r.ts)}${showAllResults ? ' · ' + esc(seasonName(r.seasonId)) : ''}</span>
                ${r.active ? '<span class="rs-tag ok" title="Punktkorrekturen im Spiel werden noch übernommen">läuft mit</span>' : ''}
                ${r.void ? '<span class="rs-tag warn">zählt nicht</span>' : ''}
              </div>
              ${r.note ? `<div class="rs-note">${esc(r.note)}</div>` : ''}
              <div class="rs-entries">${r.entries.slice().sort((a, b) => a.place - b.place).map(e => `
                <span class="rs-entry${e.rosterId || e.twitchId ? '' : ' guest'}"><i>${e.place}.</i> ${esc(e.name)} <b>${fmtPts(e.points)}</b></span>`).join('')}
              </div>
              <div class="rs-ractions">
                <button class="rs-link" data-do="void" data-id="${esc(r.id)}" data-v="${r.void ? '' : '1'}" type="button">${r.void ? 'Wieder werten' : 'Nicht werten'}</button>
                <button class="rs-link danger" data-do="rdel" data-id="${esc(r.id)}" type="button">Löschen</button>
              </div>
            </li>`).join('')}</ul>` : '<p class="rs-sub">Noch keine Spiele in dieser Season gewertet.</p>'}
        </section>

        <section class="rs-card rs-bonus">
          <h2>Bonus / Korrektur</h2>
          <p class="rs-sub">Punkte außerhalb eines Spiels gutschreiben oder abziehen (z. B. Zuschauer-Challenge). Zählt in der aktuellen Season.</p>
          <form id="rsBonus" class="rs-form">
            <select class="rs-input" name="rosterId" required>
              <option value="">Spieler wählen …</option>
              ${data.players.filter(p => !p.archived).map(p => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('')}
            </select>
            <input class="rs-input" name="points" type="number" step="1" placeholder="Punkte, z. B. 200 oder -100" required>
            <input class="rs-input" name="note" maxlength="80" placeholder="Grund (optional)">
            <button class="glass-btn primary" type="submit">Buchen</button>
          </form>
        </section>
      </div>`;
  }

  // ---------- Bewerbungen (/mitmachen) ----------
  function appsHtml() {
    const apps = data.applications || [];
    const open = apps.filter(a => a.status === 'new');
    const list = showOldApps ? apps : open;
    const tok = encodeURIComponent(localStorage.getItem(TOKEN_KEY) || '');
    const link = location.origin + '/mitmachen';
    return `<section class="rs-card rs-apps">
      <div class="rs-head">
        <h2>📝 Bewerbungen ${open.length ? `<span class="rs-count rs-count-new">${open.length} neu</span>` : ''}</h2>
        <label class="rs-check"><input type="checkbox" data-do="old-apps" ${showOldApps ? 'checked' : ''}> auch erledigte</label>
        <label class="rs-check" title="Testmodus: im Baukasten sind alle Outfits frei wählbar (sonst nur der Trainingsanzug)"><input type="checkbox" data-do="unlock-all" ${data.creator && data.creator.unlockAll ? 'checked' : ''}> alle Items freischalten (Test)</label>
        <a class="glass-btn" href="/mitmachen" target="_blank" rel="noopener">Seite ansehen ↗</a>
        <button class="glass-btn" data-do="copy-apply" data-v="${esc(link)}" type="button">📋 Link kopieren</button>
      </div>
      <p class="rs-sub">Zuschauer bauen auf <b>${esc(link)}</b> ihren Charakter und bewerben sich (ohne Login). „Annehmen“ legt ein Profil mit Charakter + Twitch-Namen an
        (oder aktualisiert das Profil mit gleichem Twitch-Namen).</p>
      ${list.length ? `<div class="rs-applist">${list.map(a => `
        <article class="rs-app is-${a.status}">
          <img src="/media/app/${esc(a.id)}?t=${tok}&v=${a.ts}" alt="" loading="lazy">
          <div class="rs-appmain">
            <div class="rs-apphead"><b>${esc(a.twitch)}</b>
              <a href="https://twitch.tv/${esc(a.twitchLogin)}" target="_blank" rel="noopener" class="rs-link">twitch ↗</a>
              ${a.discord ? `<span class="rs-pill">Discord: ${esc(a.discord)}</span>` : ''}
              <span class="rs-when">${fmtDate(a.ts)}</span>
              ${a.status === 'accepted' ? `<span class="rs-tag ok">✓ angenommen${a.playerName ? ' → ' + esc(a.playerName) : ''}</span>` : a.status === 'rejected' ? '<span class="rs-tag warn">abgelehnt</span>' : '<span class="rs-tag chat">neu</span>'}
            </div>
            <p class="rs-apptext">${esc(a.text)}</p>
            <div class="rs-ractions">
              ${a.status !== 'accepted' ? `<button class="rs-btn on" data-do="app-accept" data-id="${esc(a.id)}" type="button">✓ Annehmen</button>` : ''}
              ${a.status === 'new' ? `<button class="rs-btn" data-do="app-reject" data-id="${esc(a.id)}" type="button">Ablehnen</button>` : ''}
              ${a.status === 'rejected' ? `<button class="rs-link" data-do="app-undo" data-id="${esc(a.id)}" type="button">wieder öffnen</button>` : ''}
              <button class="rs-link danger" data-do="app-delete" data-id="${esc(a.id)}" type="button">Löschen</button>
            </div>
          </div>
        </article>`).join('')}</div>` : `<p class="rs-sub">${showOldApps ? 'Noch keine Bewerbungen.' : 'Keine offenen Bewerbungen.'}</p>`}
    </section>`;
  }

  // ---------- Charakter-Baukasten für ein Profil (Dialog) ----------
  function openCharacter(p) {
    if (!window.JackpotCreator) return toast('Baukasten nicht geladen', true);
    let dlg = document.getElementById('rsCharDlg');
    if (!dlg) {
      dlg = document.createElement('div'); dlg.id = 'rsCharDlg'; dlg.className = 'dlg';
      dlg.innerHTML = `<div class="dlg-card rs-chardlg"><h2 id="rsCharTitle"></h2><div id="rsCharBox"></div>
        <div class="dlg-row"><button class="glass-btn" type="button" data-x="cancel">Abbrechen</button><button class="glass-btn primary" type="button" data-x="save">💾 Als Avatar speichern</button></div></div>`;
      document.body.appendChild(dlg);
    }
    dlg.querySelector('#rsCharTitle').textContent = '🎨 Charakter: ' + p.name;
    const cr = JackpotCreator.mount(dlg.querySelector('#rsCharBox'), { character: p.character || JackpotCatalog.defaultCharacter(), owned: p.inventory || [], unlockAll: true });
    dlg.classList.remove('hidden');
    dlg.onclick = async (e) => {
      const x = e.target.closest('[data-x]');
      if (e.target === dlg || (x && x.dataset.x === 'cancel')) { dlg.classList.add('hidden'); return; }
      if (x && x.dataset.x === 'save') {
        x.disabled = true;
        const out = await act('PLAYER_CHARACTER', { id: p.id, character: cr.get(), png: cr.png() }, 'Charakter gespeichert');
        x.disabled = false;
        if (out) dlg.classList.add('hidden');
      }
    };
  }

  // ---------- Bedienung ----------
  function onClick(e) {
    const el = e.target.closest('[data-do]');
    if (!el || el.tagName === 'INPUT' || el.tagName === 'SELECT') return;
    const id = el.dataset.id, d = el.dataset.do;
    const p = data && data.players.find(x => x.id === id);
    switch (d) {
      case 'add': act('PLAYER_ADD', { name: 'Neuer Spieler', color: COLORS[Math.floor(Math.random() * COLORS.length)] }).then(out => {
        if (!out) return;
        filter = ''; render();
        const inp = root.querySelector(`.rs-pname[data-id="${out.id}"]`);
        if (inp) { inp.focus(); inp.select(); inp.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
      }); break;
      case 'show': act('ADD_TO_SHOW', { id }, 'In die Show geholt'); break;
      case 'unshow': act('REMOVE_FROM_SHOW', { id }, 'Aus der Show genommen'); break;
      case 'avatar-del': act('PLAYER_UPDATE', { id, avatar: '' }); break;
      case 'archive': act('PLAYER_ARCHIVE', { id, archived: !!el.dataset.v }); break;
      case 'delete':
        if (p && confirm(`„${p.name}“ endgültig löschen?\nSeine bisherigen Ergebnisse bleiben in der Liste, zählen aber nicht mehr im Leaderboard.\n(Tipp: „Archivieren“ blendet ihn nur aus.)`)) act('PLAYER_DELETE', { id }, 'Gelöscht');
        break;
      case 'unlink': act('LINK_SHOW_PLAYER', { showId: id, rosterId: null }); break;
      case 'create-one': act('CREATE_FROM_SHOW', { showId: id }, 'Profil angelegt'); break;
      case 'create-all': act('CREATE_FROM_SHOW', {}, 'Profile angelegt'); break;
      case 'void': act('RESULT_VOID', { id, void: !!el.dataset.v }); break;
      case 'rdel': if (confirm('Dieses Ergebnis endgültig löschen? (Die Punkte verschwinden aus dem Leaderboard.)')) act('RESULT_DELETE', { id }); break;
      case 'season-new': {
        const cur = data.seasons.find(s => s.id === data.currentSeasonId);
        const nextNum = data.seasons.length;
        const name = prompt(`„${cur ? cur.name : 'Season'}“ abschließen und eine neue Season starten?\nDie alte bleibt im Leaderboard abrufbar.\n\nName der neuen Season:`, 'Season ' + nextNum);
        if (name !== null) act('SEASON_NEW', { name }, 'Neue Season gestartet');
        break;
      }
      case 'export': exportDb(); break;
      case 'character': if (p) openCharacter(p); break;
      case 'app-accept': act('APP_ACCEPT', { id }).then(out => { if (out) toast(out.created ? 'Angenommen – Profil angelegt' : 'Angenommen – Profil aktualisiert'); }); break;
      case 'app-reject': act('APP_REJECT', { id }, 'Abgelehnt'); break;
      case 'app-undo': act('APP_REJECT', { id, undo: true }); break;
      case 'app-delete': if (confirm('Bewerbung endgültig löschen?')) act('APP_DELETE', { id }, 'Gelöscht'); break;
      case 'copy-apply': {
        const url = el.dataset.v;
        (navigator.clipboard ? navigator.clipboard.writeText(url) : Promise.reject()).then(() => toast('Link kopiert')).catch(() => prompt('Link kopieren:', url));
        break;
      }
    }
  }

  async function onChange(e) {
    const el = e.target, d = el.dataset.do, id = el.dataset.id;
    if (d === 'name') act('PLAYER_UPDATE', { id, name: el.value });
    else if (d === 'twitch') act('PLAYER_TWITCH', { id, login: el.value }, el.value.trim() ? 'Twitch-Name gespeichert' : 'Twitch-Verknüpfung gelöst');
    else if (d === 'color') act('PLAYER_UPDATE', { id, color: el.value });
    else if (d === 'link' && el.value) act('LINK_SHOW_PLAYER', { showId: id, rosterId: el.value }, 'Verknüpft');
    else if (d === 'all-results') { showAllResults = el.checked; render(); }
    else if (d === 'old-apps') { showOldApps = el.checked; render(); }
    else if (d === 'unlock-all') act('CREATOR_SETTINGS', { unlockAll: el.checked }, el.checked ? 'Alle Items frei (Test)' : 'Nur Start-Outfit');
    else if (d === 'avatar' && el.files[0]) {
      try { act('PLAYER_UPDATE', { id, avatar: await readImage(el.files[0], 512) }, 'Avatar gespeichert'); }
      catch (err) { toast('Bild konnte nicht gelesen werden', true); }
    } else if (d === 'import' && el.files[0]) {
      try {
        const json = JSON.parse(await el.files[0].text());
        if (confirm(`Datenbank importieren?\n${(json.players || []).length} Spieler, ${(json.results || []).length} Ergebnisse.\nDie aktuelle Datenbank wird dabei ERSETZT.`)) act('IMPORT', { data: json }, 'Datenbank importiert');
      } catch (err) { toast('Keine gültige Datei', true); }
      el.value = '';
    }
    if (el.id === 'rsSeasonName' && el.value.trim()) act('SEASON_RENAME', { id: data.currentSeasonId, name: el.value });
  }

  async function exportDb() {
    try {
      const r = await fetch('/api/roster/export', { headers: headers() });
      if (r.status === 401) return authLost();
      const blob = await r.blob();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'jackpot-spieler-datenbank-' + new Date().toISOString().slice(0, 10) + '.json';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    } catch (e) { toast('Export fehlgeschlagen', true); }
  }

  function bind() {
    root.addEventListener('click', onClick);
    root.addEventListener('change', onChange);
    root.addEventListener('input', (e) => {
      if (e.target.id !== 'rsFilter') return;
      filter = e.target.value;
      const pos = e.target.selectionStart;
      render();
      const f = root.querySelector('#rsFilter'); f.focus(); f.setSelectionRange(pos, pos);
    });
    root.addEventListener('submit', (e) => {
      if (e.target.id !== 'rsBonus') return;
      e.preventDefault();
      const f = new FormData(e.target);
      act('MANUAL_POINTS', { rosterId: f.get('rosterId'), points: Number(f.get('points')), note: f.get('note') }, 'Gebucht');
    });
  }

  // Live: wenn sich die Show ändert (Spieler, Spielende), Ansicht nachladen – aber nicht, während man tippt
  function listen() {
    if (es) return;
    es = new EventSource('/api/events');
    es.onmessage = () => {
      clearTimeout(reloadTimer);
      reloadTimer = setTimeout(() => {
        const a = document.activeElement;
        if (root && root.contains(a) && (a.tagName === 'INPUT' || a.tagName === 'SELECT')) return;
        load();
      }, 600);
    };
  }

  window.JackpotRoster = {
    open(el) {
      if (root !== el) { root = el; bind(); }
      load(); listen();
    },
    close() { if (es) { es.close(); es = null; } }
  };
})();
