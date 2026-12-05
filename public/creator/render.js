// Jackpot — Charakter-Baukasten: Pixel-Renderer (Browser).
// Zeichnet einen Charakter (siehe catalog.js) auf ein 64×64-Raster: Figur 48×64 (großer Kopf, Ganzkörper),
// Platz rechts für Begleiter (Katze). Alles wird Pixel für Pixel in einen Puffer gemalt, danach bekommt die
// ganze Silhouette automatisch eine dunkle Kontur (typischer Pixel-Look). Export als scharfes PNG (nearest neighbor).
//
//   JackpotRender.draw(canvas, character)            → zeichnet in ein beliebig großes Canvas (scharf skaliert)
//   JackpotRender.toDataURL(character, scale = 8)    → PNG 512×512 (transparent) – wird als Avatar gespeichert
//   JackpotRender.drawCrop(canvas, character, crop)  → Ausschnitt (z. B. nur Kopf) für Vorschaubilder
(function (root) {
  'use strict';
  const C = root.JackpotCatalog;
  const W = 64, H = 64, OX = 8, OY = 0;     // Figur-Koordinaten 0..47 → Raster x 8..55
  const OUTLINE = '#1c1426';
  const WHITE = '#f6f5f0', MOUTH = '#5a2330', TEETH = '#ffffff', TONGUE = '#ef6f88';

  // ---------- Farben ----------
  function hexRgb(h) { const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(h); return m ? [1, 2, 3].map(i => parseInt(m[i], 16)) : [255, 0, 255]; }
  function rgbHex(r, g, b) { return '#' + [r, g, b].map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join(''); }
  // amt < 0 dunkler, > 0 heller
  function shade(h, amt) { const [r, g, b] = hexRgb(h); const t = amt < 0 ? 0 : 255, k = Math.abs(amt); return rgbHex(r + (t - r) * k, g + (t - g) * k, b + (t - b) * k); }
  const colorOf = (list, id) => (list.find(x => x.id === id) || list[0]).c;

  // ---------- Puffer + Zeichenhilfen (Figur-Koordinaten) ----------
  function Canvas() {
    const px = new Array(W * H).fill(null);
    const P = (x, y, c) => { x += OX; y += OY; if (x >= 0 && y >= 0 && x < W && y < H && c) px[y * W + x] = c; };
    const R = (x, y, w, h, c) => { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) P(x + i, y + j, c); };
    const S = (y, x0, x1, c) => { for (let x = x0; x <= x1; x++) P(x, y, c); };
    const get = (x, y) => { x += OX; y += OY; return x >= 0 && y >= 0 && x < W && y < H ? px[y * W + x] : null; };
    const clear = (x, y) => { x += OX; y += OY; if (x >= 0 && y >= 0 && x < W && y < H) px[y * W + x] = null; };
    return { px, P, R, S, get, clear };
  }

  // Kopfform (Zeile → [von, bis])
  const HEAD = { 6: [17, 30], 7: [15, 32], 8: [14, 33], 26: [14, 33], 27: [15, 32], 28: [17, 30] };
  for (let y = 9; y <= 25; y++) HEAD[y] = [13, 34];

  // ---------- Körper ----------
  function body(g, skin) {
    const s = skin, sd = shade(skin, -0.16), sl = shade(skin, 0.14);
    Object.keys(HEAD).forEach(y => { const [a, b] = HEAD[y]; g.S(+y, a, b, s); });
    for (let y = 9; y <= 25; y++) { g.P(34, y, sd); g.P(33, y, y > 20 ? sd : s); }
    g.S(26, 31, 33, sd); g.S(27, 29, 32, sd); g.S(28, 27, 30, sd);
    g.P(14, 9, sl); g.P(15, 8, sl); g.P(14, 10, sl);
    g.R(12, 16, 1, 4, s); g.R(35, 16, 1, 4, sd);            // Ohren
    g.P(12, 17, sd); g.P(35, 18, shade(skin, -0.28));
    g.R(20, 29, 8, 3, sd);                                   // Hals
    g.R(15, 32, 18, 15, s);                                  // Oberkörper
    g.P(13, 32, s); g.P(14, 32, s); g.P(33, 32, s); g.P(34, 32, s);
    g.R(11, 33, 4, 13, s); g.R(33, 33, 4, 13, s);            // Arme
    g.R(11, 46, 4, 3, s); g.R(33, 46, 4, 3, s);              // Hände
    g.R(14, 46, 1, 3, sd); g.R(36, 46, 1, 3, sd); g.P(12, 48, sd); g.P(34, 48, sd);
    g.R(16, 47, 7, 11, s); g.R(25, 47, 7, 11, s);            // Beine
    g.R(22, 47, 1, 11, sd); g.R(31, 47, 1, 11, sd);
    g.R(16, 58, 7, 3, s); g.R(25, 58, 7, 3, s);              // Füße (unter den Schuhen)
  }

  // ---------- Kleidung ----------
  const DIGITS = { 0: '111101101101111', 1: '010110010010111', 2: '111001111100111', 3: '111001111001111', 4: '101101111001001', 5: '111100111001111', 6: '111100111101111', 7: '111001010010010', 8: '111101111101111', 9: '111101111001111' };
  function number(g, x, y, num, c) {
    String(num).split('').forEach((d, k) => { const m = DIGITS[d] || DIGITS[0]; for (let i = 0; i < 15; i++) if (m[i] === '1') g.P(x + k * 4 + (i % 3), y + Math.floor(i / 3), c); });
  }
  // Grundform Oberteil mit langen/kurzen Ärmeln
  function topBase(g, c, opt) {
    const d = shade(c, -0.22), l = shade(c, 0.14);
    g.R(15, 32, 18, 15, c);
    g.P(13, 32, c); g.P(14, 32, c); g.P(33, 32, c); g.P(34, 32, c);
    const sleeve = opt && opt.short ? 5 : 12;
    g.R(11, 33, 4, sleeve, c); g.R(33, 33, 4, sleeve, c);
    g.R(14, 33, 1, sleeve, d); g.R(33, 33, 1, sleeve, d);    // Arm/Körper trennen
    g.R(29, 33, 4, 13, d);                                    // Schatten rechts
    g.R(15, 33, 1, 12, l); g.R(11, 33, 1, sleeve, l);
    g.R(36, 33, 1, sleeve, d);
    g.R(15, 46, 18, 1, d);                                    // Saum
    if (!(opt && opt.short)) { g.R(11, 45, 4, 1, d); g.R(33, 45, 4, 1, d); }
    else { g.R(11, 37, 4, 1, d); g.R(33, 37, 4, 1, d); }
    return { d, l };
  }
  function legsBase(g, c, opt) {
    const d = shade(c, -0.22), l = shade(c, 0.12);
    const to = opt && opt.short ? 51 : 57;
    g.R(15, 47, 18, 2, c);
    g.R(16, 49, 7, to - 49 + 1, c); g.R(25, 49, 7, to - 49 + 1, c);
    g.R(22, 49, 1, to - 49 + 1, d); g.R(25, 49, 1, to - 49 + 1, d); g.R(31, 49, 1, to - 49 + 1, d);
    g.R(16, 49, 1, to - 49 + 1, l);
    g.R(16, to, 7, 1, d); g.R(25, to, 7, 1, d);
    g.S(47, 15, 32, d);
    return { d, l };
  }

  const TOPS = {
    top_trainingsjacke(g, ch) {
      const green = '#1f9c7a';
      const { d } = topBase(g, green);
      g.R(19, 31, 10, 2, d); g.S(31, 21, 26, shade(green, -0.35));         // Kragen
      g.R(11, 33, 1, 12, WHITE); g.R(36, 33, 1, 12, WHITE);                // Streifen
      g.R(15, 33, 1, 13, shade(WHITE, -0.05)); g.R(32, 33, 1, 13, shade(WHITE, -0.12));
      g.R(18, 35, 13, 7, WHITE); g.S(41, 18, 30, shade(WHITE, -0.12));      // Nummer
      number(g, 19, 36, ch.number, '#1d1b24');
    },
    top_tshirt(g) {
      const c = '#f2f2f2'; const { d } = topBase(g, c, { short: true });
      g.R(21, 32, 6, 1, shade('#f2f2f2', -0.2));
      [[23, 37], [24, 37], [22, 38], [23, 38], [24, 38], [25, 38], [23, 39], [24, 39]].forEach(([x, y]) => g.P(x, y, '#ff4d8d'));
      g.R(29, 33, 4, 13, d);
    },
    top_hoodie(g) {
      const c = '#6d5bff'; const { d } = topBase(g, c);
      g.R(16, 30, 16, 3, d); g.R(19, 31, 10, 1, shade(c, -0.4));            // Kapuze am Hals
      g.R(21, 33, 1, 4, WHITE); g.R(26, 33, 1, 4, WHITE);                  // Kordeln
      g.R(18, 40, 12, 5, shade(c, -0.12)); g.S(40, 18, 29, d);            // Bauchtasche
    },
    top_lederjacke(g) {
      const c = '#2b2a33'; topBase(g, c);
      g.R(21, 32, 6, 15, '#efefef'); g.R(21, 32, 6, 1, '#cfcfcf');          // Shirt drunter
      g.R(19, 32, 2, 7, shade(c, 0.18)); g.R(27, 32, 2, 7, shade(c, 0.18)); // Revers
      g.R(20, 39, 1, 7, '#b9bcc8'); g.R(27, 39, 1, 7, '#b9bcc8');          // Reißverschlüsse
      g.P(17, 42, '#b9bcc8'); g.P(30, 42, '#b9bcc8');
    },
    top_anzug(g) {
      const c = '#273a6b'; topBase(g, c);
      g.R(21, 32, 6, 9, WHITE); g.S(41, 22, 25, WHITE); g.S(42, 23, 24, WHITE);
      g.R(23, 33, 2, 7, '#d6283e'); g.P(23, 40, '#a81f30'); g.R(23, 32, 2, 1, '#a81f30');
      g.P(24, 43, '#d9b44a'); g.P(24, 45, '#d9b44a');                       // Knöpfe
      g.R(19, 32, 2, 6, shade(c, 0.2)); g.R(27, 32, 2, 6, shade(c, 0.2));
    },
    top_jackpot(g) {
      const c = '#17142a'; topBase(g, c);
      g.R(15, 32, 18, 1, '#ff4d8d'); g.R(11, 44, 4, 1, '#ff4d8d'); g.R(33, 44, 4, 1, '#ff4d8d');
      const J = ['0111110', '0000100', '0000100', '0000100', '1000100', '1000100', '0111000'];
      J.forEach((row, j) => row.split('').forEach((b, i) => { if (b === '1') g.P(20 + i, 35 + j, j < 2 ? '#ffe27a' : '#f5c518'); }));
    }
  };
  const BOTTOMS = {
    bottom_trainingshose(g) {
      const green = '#1f9c7a';
      legsBase(g, green);
      g.R(16, 47, 1, 10, WHITE); g.R(31, 47, 1, 10, WHITE);
    },
    bottom_jeans(g) {
      const c = '#3b5c9c'; const { d } = legsBase(g, c);
      g.S(47, 15, 32, '#5a4128'); g.P(23, 47, '#d9b44a'); g.P(24, 47, '#d9b44a');
      g.P(19, 52, d); g.P(28, 54, d);
    },
    bottom_shorts(g) {
      const c = '#e0913c'; legsBase(g, c, { short: true });
      g.S(47, 15, 32, shade(c, -0.3));
    },
    bottom_cargo(g) {
      const c = '#6f6b48'; const { d } = legsBase(g, c);
      g.R(17, 51, 4, 3, d); g.R(26, 51, 4, 3, d); g.S(51, 17, 20, shade(c, 0.15)); g.S(51, 26, 29, shade(c, 0.15));
    },
    bottom_rock(g) {
      const c = '#d81b60', d = shade(c, -0.25);
      g.R(15, 47, 18, 3, c); g.R(14, 50, 20, 3, c); g.S(52, 13, 34, d); g.R(30, 47, 3, 5, d);
      g.R(18, 47, 1, 5, shade(c, 0.2)); g.R(24, 48, 1, 4, d);
    }
  };
  const SHOES = {
    shoes_slipper(g) {
      g.R(15, 58, 8, 3, WHITE); g.R(25, 58, 8, 3, WHITE);
      g.R(15, 61, 8, 1, '#b9b9c2'); g.R(25, 61, 8, 1, '#b9b9c2');
      g.S(58, 17, 21, '#dcdce2'); g.S(58, 27, 31, '#dcdce2');
    },
    shoes_sneaker(g) {
      g.R(15, 58, 8, 3, '#fbfbfb'); g.R(25, 58, 8, 3, '#fbfbfb');
      g.S(59, 16, 20, '#ff4d8d'); g.S(59, 26, 30, '#ff4d8d');
      g.R(15, 61, 8, 1, '#6d5bff'); g.R(25, 61, 8, 1, '#6d5bff');
    },
    shoes_boots(g) {
      const c = '#6a4429';
      g.R(16, 54, 7, 4, c); g.R(25, 54, 7, 4, c); g.R(15, 58, 8, 3, c); g.R(25, 58, 8, 3, c);
      g.R(15, 61, 8, 1, '#2c1d12'); g.R(25, 61, 8, 1, '#2c1d12');
      g.S(54, 16, 22, shade(c, 0.2)); g.S(54, 25, 31, shade(c, 0.2)); g.P(18, 56, '#c9a46a'); g.P(27, 56, '#c9a46a');
    },
    shoes_gold(g) {
      g.R(15, 58, 8, 3, '#f5c518'); g.R(25, 58, 8, 3, '#f5c518');
      g.S(58, 16, 19, '#fff2a8'); g.S(58, 26, 29, '#fff2a8');
      g.R(15, 61, 8, 1, '#b8860b'); g.R(25, 61, 8, 1, '#b8860b');
    }
  };

  // ---------- Haare ----------
  // Struktur (Locken/Afro): nur auf Pixeln in Haarfarbe `base`, damit das Gesicht frei bleibt
  function texture(g, x0, y0, x1, y1, c, every, base) { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (g.get(x, y) === base && (x * 3 + y * 5) % every === 0) g.P(x, y, c); }
  function cap(g, c, d, l) { // Grund-Haarkappe über der Stirn
    g.S(3, 18, 29, c); g.S(4, 16, 31, c); g.S(5, 14, 33, c); g.S(6, 13, 34, c); g.S(7, 12, 35, c); g.R(12, 8, 24, 4, c);
    g.R(31, 5, 5, 7, d); g.S(4, 28, 31, d);
    g.P(17, 5, l); g.P(18, 5, l); g.P(19, 4, l); g.P(20, 4, l); g.P(16, 6, l);
  }
  const HAIR_BACK = {
    lang(g, c, d) { for (let y = 6; y <= 40; y++) { const a = y > 36 ? 13 : 11, b = y > 36 ? 34 : 36; g.S(y, a, b, y > 30 ? d : c); } },
    bob(g, c, d) { for (let y = 6; y <= 28; y++) g.S(y, 11, 36, y > 25 ? d : c); },
    afro(g, c, d) {
      for (let y = 0; y <= 23; y++) for (let x = 5; x <= 42; x++) { const dx = (x - 23.5) / 17.5, dy = (y - 11) / 12.5; if (dx * dx + dy * dy <= 1) g.P(x, y, c); }
      texture(g, 5, 0, 42, 23, d, 9, c);
    },
    zopf(g, c, d) { g.R(35, 9, 3, 4, c); g.R(36, 13, 3, 11, c); g.R(35, 24, 3, 4, d); g.R(38, 14, 1, 9, d); },
    locken(g, c, d) { for (let y = 6; y <= 22; y++) { g.S(y, 10, 12, c); g.S(y, 35, 37, c); } texture(g, 10, 6, 37, 22, d, 7, c); }
  };
  const HAIR_FRONT = {
    kurz(g, c, d, l) {
      cap(g, c, d, l);
      [[13, 16], [19, 21], [25, 27], [31, 34]].forEach(([a, b]) => g.S(12, a, b, c));
      g.S(13, 13, 14, c); g.S(13, 33, 34, d);
      g.R(13, 12, 1, 6, c); g.R(34, 12, 1, 6, d);
    },
    scheitel(g, c, d, l) {
      cap(g, c, d, l);
      g.S(12, 13, 25, c); g.S(13, 13, 20, c); g.S(14, 13, 16, c); g.S(12, 30, 34, d);
      g.R(26, 5, 1, 5, d); g.R(13, 12, 1, 6, c); g.R(34, 12, 1, 6, d);
    },
    buzz(g, c, d) {
      const s = shade(c, -0.1);
      g.S(6, 17, 30, s); g.S(7, 15, 32, s); g.S(8, 14, 33, s); g.R(13, 9, 22, 2, s); g.R(13, 11, 1, 3, s); g.R(34, 11, 1, 3, s);
      texture(g, 13, 6, 34, 10, d, 3, s);
    },
    glatze(g, c, d, l, skin) { g.P(17, 8, shade(skin, 0.4)); g.P(18, 8, shade(skin, 0.4)); g.P(17, 9, shade(skin, 0.3)); },
    locken(g, c, d, l) {
      g.S(2, 17, 18, c); g.S(2, 22, 25, c); g.S(2, 29, 30, c);
      g.S(3, 15, 32, c); g.S(4, 13, 34, c); for (let y = 5; y <= 11; y++) g.S(y, 11, 36, c);
      [[13, 15], [17, 19], [22, 25], [28, 30], [32, 34]].forEach(([a, b]) => g.S(12, a, b, c));
      g.R(12, 12, 2, 6, c); g.R(34, 12, 2, 6, c);
      texture(g, 11, 2, 36, 17, d, 7, c); g.P(18, 4, l); g.P(19, 4, l); g.P(17, 5, l);
    },
    afro(g, c, d, l) { g.R(12, 6, 24, 6, c); g.S(12, 13, 34, c); g.R(12, 12, 2, 6, c); g.R(34, 12, 2, 6, c); texture(g, 12, 6, 35, 17, d, 9, c); g.P(16, 4, l); g.P(17, 3, l); },
    lang(g, c, d, l) {
      cap(g, c, d, l);
      g.S(12, 13, 21, c); g.S(13, 13, 18, c); g.S(12, 26, 34, c); g.S(13, 29, 34, c);
      g.R(23, 4, 2, 8, d);
      g.R(12, 12, 3, 24, c); g.R(33, 12, 3, 24, d); g.R(12, 33, 2, 4, d);   // Strähnen über den Schultern
    },
    bob(g, c, d, l) {
      cap(g, c, d, l);
      g.R(13, 12, 22, 2, c); g.S(14, 13, 15, c); g.S(14, 32, 34, d);
      g.R(11, 12, 3, 16, c); g.R(34, 12, 3, 16, d);
    },
    zopf(g, c, d, l) {
      cap(g, c, d, l);
      g.S(12, 13, 22, c); g.S(13, 13, 17, c); g.S(12, 29, 34, d); g.R(13, 12, 1, 5, c); g.R(34, 12, 1, 5, d);
      g.R(35, 12, 3, 2, '#ff4d8d');
    },
    dutt(g, c, d, l) {
      g.S(0, 21, 26, c); for (let y = 1; y <= 4; y++) g.S(y, 20, 27, c); g.S(5, 21, 26, d); g.P(21, 1, l); g.P(22, 1, l);
      g.S(5, 15, 32, c); g.S(6, 13, 34, c); g.S(7, 12, 35, c); g.R(12, 8, 24, 3, c); g.S(11, 13, 34, c);
      g.R(30, 6, 5, 5, d); g.R(13, 11, 1, 5, c); g.R(34, 11, 1, 5, d); g.P(17, 7, l); g.P(18, 6, l);
    },
    irokese(g, c, d, l, skin) {
      const s = shade(skin, -0.25);
      g.S(6, 17, 30, s); g.S(7, 15, 32, s); g.S(8, 14, 33, s); g.R(13, 9, 22, 2, s);
      g.S(0, 22, 25, c); g.S(1, 21, 26, c); g.R(20, 2, 8, 9, c); g.R(26, 2, 2, 9, d); g.P(21, 2, l); g.P(22, 1, l);
    },
    stachel(g, c, d, l) {
      cap(g, c, d, l);
      [[14, 1], [19, 0], [24, 0], [29, 1]].forEach(([x, y]) => { g.R(x + 1, y, 1, 1, c); g.R(x, y + 1, 3, 1, c); g.R(x - 1, y + 2, 5, 2, c); });
      g.P(20, 0, l); g.P(25, 1, d);
      [[13, 16], [18, 21], [25, 28], [31, 34]].forEach(([a, b]) => g.S(12, a, b, c));
      g.P(14, 13, c); g.P(19, 13, c); g.P(26, 13, c); g.P(33, 13, d);
      g.R(13, 12, 1, 5, c); g.R(34, 12, 1, 5, d);
    }
  };

  // ---------- Gesicht ----------
  const EYE_X = { L: 17, R: 28 };
  function eyes(g, style, ec, skin) {
    const dk = shade(ec, -0.45), lid = shade(skin, -0.25);
    ['L', 'R'].forEach(side => {
      const x = EYE_X[side], out = side === 'L' ? -1 : 3; // Spalte außen neben dem Auge
      const st = style === 'zwinker' && side === 'R' ? 'zu' : style;
      switch (st) {
        case 'gross': {
          const gx = side === 'L' ? x - 1 : x;
          g.R(gx, 16, 4, 5, dk); g.R(gx, 18, 4, 3, ec); g.R(gx + 1, 20, 2, 1, shade(ec, 0.25));
          g.P(gx, 16, '#fff'); g.P(gx + 1, 16, '#fff'); g.P(gx, 17, '#fff'); g.P(gx + 3, 19, '#fff');
          break;
        }
        case 'schmal': g.R(x, 19, 3, 1, dk); g.P(x + 1, 18, dk); g.P(x + out, 18, dk); break;
        case 'muede': g.R(x, 18, 3, 1, lid); g.R(x, 19, 3, 2, dk); g.P(x + 1, 20, ec); g.P(x, 20, ec); break;
        case 'zu': g.P(x, 19, dk); g.P(x + 1, 18, dk); g.P(x + 2, 19, dk); break;
        case 'sterne':
          g.P(x + 1, 16, ec); g.R(x, 17, 3, 3, ec); g.P(x + 1, 20, ec); g.P(x + out, 18, ec);
          g.P(x + (side === 'L' ? 3 : -1), 18, ec); g.P(x + 1, 18, '#fff'); break;
        default: // rund
          g.R(x, 17, 3, 4, dk); g.R(x, 19, 3, 2, ec); g.P(x, 17, '#fff'); g.P(x + 2, 20, shade(ec, 0.3));
      }
    });
  }
  function brows(g, style, c) {
    if (style === 'keine') return;
    const L = EYE_X.L, Rr = EYE_X.R;
    switch (style) {
      case 'dick': g.R(L - 1, 14, 4, 2, c); g.R(Rr, 14, 4, 2, c); break;
      case 'boese': g.P(L - 1, 13, c); g.P(L, 14, c); g.P(L + 1, 14, c); g.P(L + 2, 15, c); g.P(Rr, 15, c); g.P(Rr + 1, 14, c); g.P(Rr + 2, 14, c); g.P(Rr + 3, 13, c); break;
      case 'besorgt': g.P(L, 15, c); g.P(L + 1, 14, c); g.P(L + 2, 14, c); g.P(L + 3, 13, c); g.P(Rr - 1, 13, c); g.P(Rr, 14, c); g.P(Rr + 1, 14, c); g.P(Rr + 2, 15, c); break;
      default: g.R(L, 15, 3, 1, c); g.R(Rr, 15, 3, 1, c); g.P(L - 1, 16, c); g.P(Rr + 3, 16, c);
    }
  }
  function mouth(g, style) {
    switch (style) {
      case 'grinsen': g.R(21, 23, 6, 2, MOUTH); g.R(22, 23, 4, 1, TEETH); g.P(20, 22, MOUTH); g.P(27, 22, MOUTH); break;
      case 'neutral': g.R(22, 24, 4, 1, MOUTH); break;
      case 'offen': g.R(22, 23, 4, 3, MOUTH); g.R(23, 25, 2, 1, TONGUE); g.R(22, 23, 4, 1, shade(MOUTH, -0.3)); break;
      case 'zunge': g.P(21, 23, MOUTH); g.R(22, 24, 4, 1, MOUTH); g.P(26, 23, MOUTH); g.R(23, 25, 2, 2, TONGUE); g.P(24, 26, shade(TONGUE, -0.2)); break;
      case 'schief': g.P(21, 24, MOUTH); g.P(22, 24, MOUTH); g.P(23, 24, MOUTH); g.P(24, 23, MOUTH); g.P(25, 23, MOUTH); g.P(26, 22, MOUTH); break;
      default: g.P(21, 23, MOUTH); g.R(22, 24, 4, 1, MOUTH); g.P(26, 23, MOUTH); // lächeln
    }
  }
  function extrasBefore(g, ex, hc) { // vor dem Mund (Bart)
    if (ex.includes('bart')) {
      g.R(13, 20, 2, 6, hc); g.R(33, 20, 2, 6, hc);
      g.S(25, 13, 34, hc); g.S(26, 14, 33, hc); g.S(27, 15, 32, hc); g.S(28, 17, 30, hc); g.S(22, 20, 27, hc);
    }
  }
  function extrasAfter(g, ex, skin, hc) {
    if (ex.includes('rouge')) { g.R(15, 21, 2, 1, '#f08a96'); g.R(31, 21, 2, 1, '#f08a96'); }
    if (ex.includes('sommersprossen')) { const f = shade(skin, -0.32); [[16, 21], [18, 22], [16, 23], [31, 21], [29, 22], [31, 23]].forEach(([x, y]) => g.P(x, y, f)); }
    if (ex.includes('schnurrbart')) { g.S(22, 20, 27, hc); g.P(19, 23, hc); g.P(28, 23, hc); }
    if (ex.includes('pflaster')) { g.R(28, 21, 4, 2, '#f1d3a1'); g.P(29, 21, '#d9b27a'); g.P(30, 22, '#d9b27a'); }
    if (ex.includes('narbe')) { const n = shade(skin, -0.35); g.P(19, 13, n); g.P(18, 14, n); g.P(19, 15, n); g.P(18, 16, n); }
  }

  // ---------- Kopfbedeckung + Charms ----------
  const HEADWEAR = {
    head_cap(g) {
      const c = '#e23c5a', d = shade(c, -0.3);
      g.S(3, 17, 30, c); g.S(4, 15, 32, c); g.S(5, 14, 33, c); g.R(13, 6, 22, 5, c); g.R(30, 4, 5, 7, d);
      g.R(8, 11, 24, 2, d); g.S(11, 8, 31, shade(c, -0.15));
      g.R(22, 6, 3, 2, WHITE); g.P(23, 3, d);
    },
    head_beanie(g) {
      const c = '#3b5bdb', d = shade(c, -0.3);
      g.S(1, 21, 26, WHITE); g.S(0, 22, 25, WHITE); g.S(2, 21, 26, '#dcdcdc');
      g.S(3, 17, 30, c); g.S(4, 15, 32, c); g.S(5, 14, 33, c); g.R(13, 6, 22, 4, c);
      g.R(12, 10, 24, 3, d); for (let x = 13; x <= 34; x += 2) g.R(x, 10, 1, 3, shade(c, -0.15));
    },
    head_stirnband(g) { g.R(12, 10, 24, 2, '#ff4d8d'); g.S(11, 12, 35, '#d63a74'); g.R(35, 11, 2, 3, '#ff4d8d'); },
    head_hut(g) {
      const c = '#3a2f2a';
      g.R(15, 2, 18, 7, c); g.S(1, 17, 30, c); g.R(15, 6, 18, 2, '#c0392b'); g.R(8, 9, 32, 2, shade(c, -0.2)); g.S(9, 9, 38, c);
      g.P(18, 3, shade(c, 0.25)); g.P(19, 2, shade(c, 0.25));
    },
    head_kopfhoerer(g) {
      const c = '#25252f';
      g.S(3, 17, 30, c); g.S(2, 19, 28, c); g.R(13, 4, 2, 4, c); g.R(33, 4, 2, 4, c); g.R(12, 8, 2, 4, c); g.R(34, 8, 2, 4, c);
      g.R(9, 12, 4, 9, c); g.R(35, 12, 4, 9, c); g.R(10, 13, 2, 7, '#ff4d8d'); g.R(36, 13, 2, 7, '#ff4d8d');
    },
    head_krone(g) {
      const c = '#f5c518', d = '#b8860b';
      g.R(15, 5, 18, 4, c); g.S(8, 15, 32, d);
      [15, 20, 25, 30].forEach(x => { g.R(x, 2, 3, 3, c); g.P(x + 1, 1, c); });
      g.P(16, 0, '#ffe27a'); g.R(18, 6, 2, 2, '#e23c5a'); g.R(23, 6, 2, 2, '#3b82f6'); g.R(28, 6, 2, 2, '#22c55e'); g.P(16, 5, '#fff6c2');
    }
  };
  const CHARM_BODY = { // über Oberteil (Kette)
    charm_kette(g) { const c = '#f5c518'; g.S(32, 19, 28, c); g.P(19, 33, c); g.P(28, 33, c); g.P(20, 34, c); g.P(27, 34, c); g.S(35, 21, 26, c); g.R(23, 36, 2, 2, '#ffe27a'); }
  };
  const CHARM_FACE = {
    charm_sonnenbrille(g) { const c = '#111018'; g.R(15, 17, 7, 4, c); g.R(26, 17, 7, 4, c); g.R(22, 17, 4, 1, c); g.R(13, 17, 2, 1, c); g.R(33, 17, 2, 1, c); g.P(16, 18, '#5b6b8c'); g.P(27, 18, '#5b6b8c'); g.P(17, 18, '#3c4660'); },
    charm_brille(g) {
      const c = '#2b2b35';
      [[15, 16], [26, 16]].forEach(([x, y]) => { g.R(x, y, 7, 1, c); g.R(x, y + 5, 7, 1, c); g.R(x, y, 1, 6, c); g.R(x + 6, y, 1, 6, c); });
      g.R(22, 17, 4, 1, c); g.R(13, 17, 2, 1, c); g.R(33, 17, 2, 1, c);
    }
  };
  const CHARM_PET = {
    charm_katze(g) {
      const c = '#f0a24a', d = shade(c, -0.25), l = shade(c, 0.25);
      g.P(40, 49, c); g.P(46, 49, c); g.R(40, 50, 7, 5, c); g.R(41, 51, 5, 3, l);
      g.P(42, 51, '#1d1b24'); g.P(44, 51, '#1d1b24'); g.P(43, 53, '#e8758a');
      g.R(39, 55, 10, 5, c); g.R(39, 55, 10, 1, d); g.R(40, 60, 2, 1, d); g.R(46, 60, 2, 1, d);
      g.R(49, 52, 1, 6, c); g.P(50, 51, c);
      g.P(41, 57, d); g.P(44, 56, d); g.P(47, 58, d);
    }
  };
  // nach der Kontur (leuchtet, ohne Rand)
  const CHARM_POST = {
    charm_aura(g) {
      const y = '#ffe066', w = '#fffbe0';
      [[4, 8], [41, 6], [6, 30], [43, 26], [3, 48], [44, 44], [9, 18], [38, 14]].forEach(([x, yy], i) => {
        g.P(x, yy, w); if (i % 2 === 0) { g.P(x - 1, yy, y); g.P(x + 1, yy, y); g.P(x, yy - 1, y); g.P(x, yy + 1, y); }
      });
    }
  };

  // ---------- Zusammensetzen ----------
  function build(ch) {
    ch = C.sanitize(ch, C.ITEMS.map(i => i.id), true); // Darstellung: alles erlaubt (Prüfung passiert beim Speichern)
    const g = Canvas();
    const skin = colorOf(C.SKINS, ch.skin);
    const hc = colorOf(C.HAIR_COLORS, ch.hairColor), hd = shade(hc, -0.28), hl = shade(hc, 0.22);
    const ec = colorOf(C.EYE_COLORS, ch.eyeColor);
    const it = ch.items;
    if (HAIR_BACK[ch.hair]) HAIR_BACK[ch.hair](g, hc, hd, hl);
    body(g, skin);
    (BOTTOMS[it.bottom] || BOTTOMS.bottom_trainingshose)(g, ch);
    (SHOES[it.shoes] || SHOES.shoes_slipper)(g, ch);
    (TOPS[it.top] || TOPS.top_trainingsjacke)(g, ch);
    if (CHARM_BODY[it.charm]) CHARM_BODY[it.charm](g);
    extrasBefore(g, ch.extras, hd);
    eyes(g, ch.eyes, ec, skin);
    brows(g, ch.brows, ch.hair === 'glatze' || ch.hair === 'buzz' ? shade(hc, -0.15) : hd);
    mouth(g, ch.mouth);
    extrasAfter(g, ch.extras, skin, hd);
    if (CHARM_FACE[it.charm]) CHARM_FACE[it.charm](g);
    (HAIR_FRONT[ch.hair] || HAIR_FRONT.kurz)(g, hc, hd, hl, skin);
    if (HEADWEAR[it.head]) HEADWEAR[it.head](g);
    if (CHARM_PET[it.charm]) CHARM_PET[it.charm](g);
    // Kontur um die ganze Silhouette
    const src = g.px.slice();
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (src[y * W + x]) continue;
      const n = (xx, yy) => xx >= 0 && yy >= 0 && xx < W && yy < H && src[yy * W + xx];
      if (n(x - 1, y) || n(x + 1, y) || n(x, y - 1) || n(x, y + 1)) g.px[y * W + x] = OUTLINE;
    }
    if (CHARM_POST[it.charm]) CHARM_POST[it.charm](g);
    return g.px;
  }

  function paint(ctx, px, sx, sy, sw, sh, dw, dh) {
    const kx = dw / sw, ky = dh / sh;
    ctx.clearRect(0, 0, dw, dh);
    for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
      const c = px[(y + sy) * W + (x + sx)];
      if (!c) continue;
      ctx.fillStyle = c;
      ctx.fillRect(Math.floor(x * kx), Math.floor(y * ky), Math.ceil(kx), Math.ceil(ky));
    }
  }
  function draw(canvas, ch) { const px = build(ch); paint(canvas.getContext('2d'), px, 0, 0, W, H, canvas.width, canvas.height); return px; }
  // crop in Raster-Koordinaten { x, y, w, h }
  function drawCrop(canvas, ch, crop) { const px = build(ch); paint(canvas.getContext('2d'), px, crop.x, crop.y, crop.w, crop.h, canvas.width, canvas.height); }
  function toDataURL(ch, scale) {
    const c = document.createElement('canvas'); c.width = W * (scale || 8); c.height = H * (scale || 8);
    draw(c, ch); return c.toDataURL('image/png');
  }
  const CROPS = { head: { x: OX + 8, y: 0, w: 32, h: 32 }, body: { x: OX + 6, y: 28, w: 36, h: 36 }, feet: { x: OX + 10, y: 46, w: 28, h: 18 }, full: { x: 0, y: 0, w: W, h: H } };

  root.JackpotRender = { draw, drawCrop, toDataURL, CROPS, W, H };
})(typeof self !== 'undefined' ? self : this);
