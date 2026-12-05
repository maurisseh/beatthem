// Jackpot — Charakter-Baukasten: Katalog (Farben, Formen, Items) + Prüfen/Bereinigen eines Charakters.
// Wird im Browser (window.JackpotCatalog) UND im Server (require('./public/creator/catalog.js')) benutzt,
// damit niemand per Hand gesperrte Items in seine Bewerbung schreiben kann.
//
// Charakter (JSON, so gespeichert):
//   { v:1, skin, hair, hairColor, eyes, eyeColor, brows, mouth, extras:[…], number:'001'–'999',
//     items:{ head, top, bottom, shoes, charm } }
// Items: source 'start' = hat jeder; 'shop' / 'reward' = später kaufen/gewinnen (jetzt 🔒, Admin kann zum Testen alles freischalten).
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.JackpotCatalog = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const SKINS = [
    { id: 's1', name: 'Hell', c: '#ffe0c7' }, { id: 's2', name: 'Pfirsich', c: '#f6c7a1' }, { id: 's3', name: 'Warm', c: '#e9b083' },
    { id: 's4', name: 'Oliv', c: '#d39b6c' }, { id: 's5', name: 'Gebräunt', c: '#b97d4f' }, { id: 's6', name: 'Braun', c: '#97603a' },
    { id: 's7', name: 'Dunkel', c: '#744628' }, { id: 's8', name: 'Tief', c: '#53311c' }
  ];
  const HAIR_COLORS = [
    { id: 'h1', name: 'Schwarz', c: '#22202a' }, { id: 'h2', name: 'Dunkelbraun', c: '#4a2f22' }, { id: 'h3', name: 'Braun', c: '#7a4b2c' },
    { id: 'h4', name: 'Hellbraun', c: '#a8743f' }, { id: 'h5', name: 'Blond', c: '#e5c16a' }, { id: 'h6', name: 'Platin', c: '#efe7d2' },
    { id: 'h7', name: 'Rot', c: '#b8462b' }, { id: 'h8', name: 'Grau', c: '#9a9aa5' }, { id: 'h9', name: 'Pink', c: '#ff6fb0' },
    { id: 'h10', name: 'Blau', c: '#4f7dff' }, { id: 'h11', name: 'Lila', c: '#9b5cff' }, { id: 'h12', name: 'Grün', c: '#3fcf8e' }
  ];
  const EYE_COLORS = [
    { id: 'e1', name: 'Dunkel', c: '#2a1d1a' }, { id: 'e2', name: 'Braun', c: '#6b3e1f' }, { id: 'e3', name: 'Blau', c: '#3a78d8' },
    { id: 'e4', name: 'Grün', c: '#2f9e5b' }, { id: 'e5', name: 'Grau', c: '#7c8595' }, { id: 'e6', name: 'Bernstein', c: '#d08a1d' },
    { id: 'e7', name: 'Lila', c: '#8b4bd8' }
  ];
  const HAIR = [
    { id: 'kurz', name: 'Kurz' }, { id: 'scheitel', name: 'Seitenscheitel' }, { id: 'buzz', name: 'Buzzcut' }, { id: 'glatze', name: 'Glatze' },
    { id: 'locken', name: 'Locken' }, { id: 'afro', name: 'Afro' }, { id: 'lang', name: 'Lang' }, { id: 'bob', name: 'Bob' },
    { id: 'zopf', name: 'Pferdeschwanz' }, { id: 'dutt', name: 'Dutt' }, { id: 'irokese', name: 'Irokese' }, { id: 'stachel', name: 'Stacheln' }
  ];
  const EYES = [
    { id: 'rund', name: 'Rund' }, { id: 'gross', name: 'Groß' }, { id: 'schmal', name: 'Schmal' }, { id: 'muede', name: 'Müde' },
    { id: 'zwinker', name: 'Zwinkern' }, { id: 'sterne', name: 'Sterne' }
  ];
  const BROWS = [{ id: 'normal', name: 'Normal' }, { id: 'dick', name: 'Dick' }, { id: 'boese', name: 'Böse' }, { id: 'besorgt', name: 'Besorgt' }, { id: 'keine', name: 'Keine' }];
  const MOUTHS = [
    { id: 'laecheln', name: 'Lächeln' }, { id: 'grinsen', name: 'Grinsen' }, { id: 'neutral', name: 'Neutral' }, { id: 'offen', name: 'Staunen' },
    { id: 'zunge', name: 'Zunge' }, { id: 'schief', name: 'Schief' }
  ];
  const EXTRAS = [
    { id: 'rouge', name: 'Rote Wangen' }, { id: 'sommersprossen', name: 'Sommersprossen' }, { id: 'bart', name: 'Bart' },
    { id: 'schnurrbart', name: 'Schnurrbart' }, { id: 'pflaster', name: 'Pflaster' }, { id: 'narbe', name: 'Narbe' }
  ];

  const SLOTS = [
    { id: 'head', name: 'Kopfbedeckung' }, { id: 'top', name: 'Oberteil' }, { id: 'bottom', name: 'Unterteil' },
    { id: 'shoes', name: 'Schuhe' }, { id: 'charm', name: 'Charm' }
  ];
  const RARITY = { start: 'Start', common: 'Gewöhnlich', rare: 'Selten', epic: 'Episch', legendary: 'Legendär' };
  // price = Platzhalter für den späteren Shop
  const ITEMS = [
    { id: 'head_none', slot: 'head', name: 'Nichts', rarity: 'start', source: 'start', price: 0 },
    { id: 'head_cap', slot: 'head', name: 'Cap', rarity: 'common', source: 'shop', price: 150 },
    { id: 'head_beanie', slot: 'head', name: 'Beanie', rarity: 'common', source: 'shop', price: 150 },
    { id: 'head_stirnband', slot: 'head', name: 'Stirnband', rarity: 'common', source: 'shop', price: 100 },
    { id: 'head_hut', slot: 'head', name: 'Fedora', rarity: 'rare', source: 'shop', price: 400 },
    { id: 'head_kopfhoerer', slot: 'head', name: 'Kopfhörer', rarity: 'rare', source: 'shop', price: 450 },
    { id: 'head_krone', slot: 'head', name: 'Jackpot-Krone', rarity: 'legendary', source: 'reward', price: 0 },

    { id: 'top_trainingsjacke', slot: 'top', name: 'Trainingsjacke', rarity: 'start', source: 'start', price: 0 },
    { id: 'top_tshirt', slot: 'top', name: 'T-Shirt', rarity: 'common', source: 'shop', price: 200 },
    { id: 'top_hoodie', slot: 'top', name: 'Hoodie', rarity: 'common', source: 'shop', price: 300 },
    { id: 'top_lederjacke', slot: 'top', name: 'Lederjacke', rarity: 'rare', source: 'shop', price: 600 },
    { id: 'top_anzug', slot: 'top', name: 'Anzug', rarity: 'epic', source: 'shop', price: 1000 },
    { id: 'top_jackpot', slot: 'top', name: 'Jackpot-Shirt', rarity: 'epic', source: 'reward', price: 0 },

    { id: 'bottom_trainingshose', slot: 'bottom', name: 'Trainingshose', rarity: 'start', source: 'start', price: 0 },
    { id: 'bottom_jeans', slot: 'bottom', name: 'Jeans', rarity: 'common', source: 'shop', price: 200 },
    { id: 'bottom_shorts', slot: 'bottom', name: 'Shorts', rarity: 'common', source: 'shop', price: 150 },
    { id: 'bottom_cargo', slot: 'bottom', name: 'Cargohose', rarity: 'rare', source: 'shop', price: 350 },
    { id: 'bottom_rock', slot: 'bottom', name: 'Rock', rarity: 'common', source: 'shop', price: 200 },

    { id: 'shoes_slipper', slot: 'shoes', name: 'Weiße Slipper', rarity: 'start', source: 'start', price: 0 },
    { id: 'shoes_sneaker', slot: 'shoes', name: 'Sneaker', rarity: 'common', source: 'shop', price: 200 },
    { id: 'shoes_boots', slot: 'shoes', name: 'Boots', rarity: 'rare', source: 'shop', price: 350 },
    { id: 'shoes_gold', slot: 'shoes', name: 'Goldene Sneaker', rarity: 'legendary', source: 'reward', price: 0 },

    { id: 'charm_none', slot: 'charm', name: 'Nichts', rarity: 'start', source: 'start', price: 0 },
    { id: 'charm_sonnenbrille', slot: 'charm', name: 'Sonnenbrille', rarity: 'common', source: 'shop', price: 250 },
    { id: 'charm_brille', slot: 'charm', name: 'Brille', rarity: 'common', source: 'shop', price: 150 },
    { id: 'charm_kette', slot: 'charm', name: 'Goldkette', rarity: 'rare', source: 'shop', price: 500 },
    { id: 'charm_katze', slot: 'charm', name: 'Katze', rarity: 'epic', source: 'shop', price: 900 },
    { id: 'charm_aura', slot: 'charm', name: 'Gewinner-Aura', rarity: 'legendary', source: 'reward', price: 0 }
  ];
  const ITEM = {}; ITEMS.forEach(i => (ITEM[i.id] = i));
  const START_ITEMS = ITEMS.filter(i => i.source === 'start').map(i => i.id);
  const DEFAULT_ITEMS = { head: 'head_none', top: 'top_trainingsjacke', bottom: 'bottom_trainingshose', shoes: 'shoes_slipper', charm: 'charm_none' };

  const ids = list => list.map(x => x.id);
  const has = (list, v) => list.some(x => x.id === v);
  const pick = list => list[Math.floor(Math.random() * list.length)].id;
  const padNum = n => String(Math.max(1, Math.min(999, Math.round(Number(n)) || 1))).padStart(3, '0');

  function defaultCharacter() {
    return { v: 1, skin: 's2', hair: 'kurz', hairColor: 'h2', eyes: 'rund', eyeColor: 'e2', brows: 'normal', mouth: 'laecheln', extras: [], number: padNum(1 + Math.floor(Math.random() * 456)), items: { ...DEFAULT_ITEMS } };
  }

  // owned: Liste freigeschalteter Item-IDs (Start-Items immer dabei); unlockAll: Testmodus
  function sanitize(c, owned, unlockAll) {
    const d = defaultCharacter();
    c = c && typeof c === 'object' ? c : {};
    const mine = new Set([...START_ITEMS, ...(Array.isArray(owned) ? owned : [])]);
    const items = {};
    SLOTS.forEach(s => {
      const want = c.items && c.items[s.id];
      const it = ITEM[want];
      items[s.id] = it && it.slot === s.id && (unlockAll || mine.has(it.id)) ? it.id : DEFAULT_ITEMS[s.id];
    });
    return {
      v: 1,
      skin: has(SKINS, c.skin) ? c.skin : d.skin,
      hair: has(HAIR, c.hair) ? c.hair : d.hair,
      hairColor: has(HAIR_COLORS, c.hairColor) ? c.hairColor : d.hairColor,
      eyes: has(EYES, c.eyes) ? c.eyes : d.eyes,
      eyeColor: has(EYE_COLORS, c.eyeColor) ? c.eyeColor : d.eyeColor,
      brows: has(BROWS, c.brows) ? c.brows : d.brows,
      mouth: has(MOUTHS, c.mouth) ? c.mouth : d.mouth,
      extras: Array.isArray(c.extras) ? [...new Set(c.extras.filter(x => has(EXTRAS, x)))].slice(0, 4) : [],
      number: /^\d{1,3}$/.test(String(c.number || '')) && Number(c.number) > 0 ? padNum(c.number) : d.number,
      items
    };
  }

  function randomCharacter(owned, unlockAll) {
    const mine = new Set([...START_ITEMS, ...(owned || [])]);
    const items = {};
    SLOTS.forEach(s => {
      const pool = ITEMS.filter(i => i.slot === s.id && (unlockAll || mine.has(i.id)));
      items[s.id] = pool[Math.floor(Math.random() * pool.length)].id;
    });
    const extras = EXTRAS.filter(() => Math.random() < 0.18).map(x => x.id).slice(0, 2);
    return { v: 1, skin: pick(SKINS), hair: pick(HAIR), hairColor: pick(HAIR_COLORS.slice(0, Math.random() < 0.8 ? 8 : 12)), eyes: pick(EYES), eyeColor: pick(EYE_COLORS), brows: pick(BROWS.slice(0, 4)), mouth: pick(MOUTHS), extras, number: padNum(1 + Math.floor(Math.random() * 456)), items };
  }

  return { SKINS, HAIR_COLORS, EYE_COLORS, HAIR, EYES, BROWS, MOUTHS, EXTRAS, SLOTS, RARITY, ITEMS, ITEM, START_ITEMS, DEFAULT_ITEMS, defaultCharacter, sanitize, randomCharacter, ids };
});
