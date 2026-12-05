// Jackpot — Charakter-Baukasten (Bedienoberfläche). Wird auf /mitmachen und im Admin („🎨 Charakter“) benutzt.
//   const cr = JackpotCreator.mount(el, { character, owned:[itemIds], unlockAll, onChange(ch) })
//   cr.get() → Charakter-JSON · cr.png() → PNG-dataURL (512×512) · cr.set(ch)
// Braucht catalog.js + render.js + creator.css.
(function (root) {
  'use strict';
  const C = root.JackpotCatalog, R = root.JackpotRender;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const SRC = { start: 'Start', shop: 'bald im Shop', reward: 'nur als Gewinn' };
  const TABS = [['look', '🙂 Gesicht'], ['hair', '💇 Haare'], ['outfit', '👕 Outfit']];

  function mount(el, opts) {
    opts = opts || {};
    let owned = opts.owned || [], unlockAll = !!opts.unlockAll;
    let ch = C.sanitize(opts.character || C.defaultCharacter(), owned, unlockAll);
    let tab = 'look';
    const isOwned = id => unlockAll || C.START_ITEMS.includes(id) || owned.includes(id);

    el.classList.add('jc');
    el.innerHTML = `
      <div class="jc-stage">
        <div class="jc-spot"><canvas class="jc-big" width="512" height="512" aria-label="Vorschau deines Charakters"></canvas></div>
        <div class="jc-under">
          <label class="jc-num" title="Deine Spielernummer auf der Jacke">Nr. <input type="text" inputmode="numeric" maxlength="3" class="jc-numin" aria-label="Spielernummer"></label>
          <button type="button" class="jc-btn" data-act="random">🎲 Zufall</button>
          <button type="button" class="jc-btn ghost" data-act="reset">↺ Zurück</button>
        </div>
      </div>
      <div class="jc-panel">
        <div class="jc-tabs" role="tablist">${TABS.map(([k, t]) => `<button type="button" class="jc-tab" data-tab="${k}" role="tab">${t}</button>`).join('')}</div>
        <div class="jc-body"></div>
      </div>`;
    const big = el.querySelector('.jc-big'), body = el.querySelector('.jc-body'), numIn = el.querySelector('.jc-numin');

    // ---------- Vorschaubilder ----------
    function thumb(variant, crop, size) {
      const c = document.createElement('canvas');
      c.width = size || 72; c.height = size || 72;
      R.drawCrop(c, variant, R.CROPS[crop] || R.CROPS.head);
      return c;
    }
    const v = patch => ({ ...ch, ...patch, items: { ...ch.items, ...(patch.items || {}) } });

    function swatches(title, list, key) {
      return `<section class="jc-sec"><h4>${title}</h4><div class="jc-swatches">${list.map(o => `
        <button type="button" class="jc-sw${ch[key] === o.id ? ' is-on' : ''}" data-set="${key}" data-v="${o.id}" title="${esc(o.name)}" aria-label="${esc(o.name)}" style="--c:${o.c}"></button>`).join('')}</div></section>`;
    }
    function tiles(title, list, key, crop, multi) {
      return `<section class="jc-sec"><h4>${title}</h4><div class="jc-tiles" data-key="${key}" data-crop="${crop}">${list.map(o => {
        const on = multi ? ch[key].includes(o.id) : ch[key] === o.id;
        return `<button type="button" class="jc-tile${on ? ' is-on' : ''}" data-${multi ? 'toggle' : 'set'}="${key}" data-v="${o.id}" title="${esc(o.name)}"><span class="jc-th" data-v="${o.id}"></span><span class="jc-tn">${esc(o.name)}</span></button>`;
      }).join('')}</div></section>`;
    }
    function itemTiles(slot) {
      const list = C.ITEMS.filter(i => i.slot === slot.id);
      const crop = slot.id === 'head' ? 'head' : slot.id === 'shoes' ? 'feet' : slot.id === 'charm' ? 'full' : 'body';
      return `<section class="jc-sec"><h4>${slot.name}</h4><div class="jc-tiles" data-slot="${slot.id}" data-crop="${crop}">${list.map(i => {
        const ok = isOwned(i.id), on = ch.items[slot.id] === i.id;
        return `<button type="button" class="jc-tile r-${i.rarity}${on ? ' is-on' : ''}${ok ? '' : ' is-locked'}" data-item="${i.id}" title="${esc(i.name)} · ${C.RARITY[i.rarity]}${ok ? '' : ' · ' + SRC[i.source]}">
          <span class="jc-th" data-item="${i.id}"></span><span class="jc-tn">${esc(i.name)}</span>
          ${ok ? '' : `<span class="jc-lock">🔒 ${SRC[i.source]}</span>`}<i class="jc-rar">${C.RARITY[i.rarity]}</i></button>`;
      }).join('')}</div></section>`;
    }

    function renderBody() {
      el.querySelectorAll('.jc-tab').forEach(b => { const on = b.dataset.tab === tab; b.classList.toggle('is-on', on); b.setAttribute('aria-selected', on); });
      if (tab === 'look') {
        body.innerHTML = swatches('Hautton', C.SKINS, 'skin') + tiles('Augen', C.EYES, 'eyes', 'head') + swatches('Augenfarbe', C.EYE_COLORS, 'eyeColor')
          + tiles('Augenbrauen', C.BROWS, 'brows', 'head') + tiles('Mund', C.MOUTHS, 'mouth', 'head') + tiles('Extras (mehrere möglich)', C.EXTRAS, 'extras', 'head', true);
      } else if (tab === 'hair') {
        body.innerHTML = tiles('Frisur', C.HAIR, 'hair', 'head') + swatches('Haarfarbe', C.HAIR_COLORS, 'hairColor');
      } else {
        body.innerHTML = `<p class="jc-note">Am Anfang trägt jeder den <b>Jackpot-Trainingsanzug</b>. Weitere Outfits kannst du dir später mit Punkten holen oder gewinnen.</p>`
          + C.SLOTS.map(itemTiles).join('');
      }
      // Vorschaubilder einsetzen (je Option die aktuelle Figur mit dieser Änderung)
      body.querySelectorAll('.jc-th').forEach(span => {
        const box = span.closest('.jc-tiles'), crop = box.dataset.crop;
        let variant;
        if (span.dataset.item) { const it = C.ITEM[span.dataset.item]; variant = v({ items: { [it.slot]: it.id } }); }
        else {
          const key = box.dataset.key, val = span.dataset.v;
          if (key === 'extras') { const ex = ch.extras.includes(val) ? ch.extras : [...ch.extras, val]; variant = v({ extras: ex }); }
          else variant = v({ [key]: val });
        }
        span.appendChild(thumb(variant, crop, 72));
      });
    }

    function paint() { R.draw(big, ch); if (document.activeElement !== numIn) numIn.value = ch.number; }
    function changed(full) { ch = C.sanitize(ch, owned, unlockAll); paint(); if (full !== false) renderBody(); if (opts.onChange) opts.onChange(ch); }

    el.addEventListener('click', e => {
      const t = e.target.closest('button');
      if (!t || !el.contains(t)) return;
      if (t.dataset.tab) { tab = t.dataset.tab; renderBody(); return; }
      if (t.dataset.act === 'random') { ch = C.randomCharacter(owned, unlockAll); big.classList.remove('jc-pop'); void big.offsetWidth; big.classList.add('jc-pop'); changed(); return; }
      if (t.dataset.act === 'reset') { ch = { ...C.defaultCharacter(), number: ch.number }; changed(); return; }
      if (t.dataset.set) { ch = v({ [t.dataset.set]: t.dataset.v }); changed(); return; }
      if (t.dataset.toggle) { const k = t.dataset.toggle, val = t.dataset.v; ch = v({ [k]: ch[k].includes(val) ? ch[k].filter(x => x !== val) : [...ch[k], val] }); changed(); return; }
      if (t.dataset.item) {
        const it = C.ITEM[t.dataset.item];
        if (!isOwned(it.id)) { t.classList.remove('jc-shake'); void t.offsetWidth; t.classList.add('jc-shake'); return; }
        ch = v({ items: { [it.slot]: it.id } }); changed();
      }
    });
    numIn.addEventListener('input', () => { const d = numIn.value.replace(/\D/g, '').slice(0, 3); numIn.value = d; if (d && Number(d) > 0) { ch = v({ number: d }); ch = C.sanitize(ch, owned, unlockAll); R.draw(big, ch); if (opts.onChange) opts.onChange(ch); } });
    numIn.addEventListener('blur', () => { numIn.value = ch.number; renderBody(); });

    paint(); renderBody();
    return {
      get: () => JSON.parse(JSON.stringify(ch)),
      set(c) { ch = C.sanitize(c, owned, unlockAll); paint(); renderBody(); },
      setUnlock(all, own) { unlockAll = !!all; if (own) owned = own; ch = C.sanitize(ch, owned, unlockAll); paint(); renderBody(); },
      png: () => R.toDataURL(ch, 8)
    };
  }

  root.JackpotCreator = { mount };
})(typeof self !== 'undefined' ? self : this);
