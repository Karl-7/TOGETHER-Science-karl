/* Drawers for web/scenes.js: see the comment at the top of that file. */
(function (root) {
  'use strict';
  var S = root.LabScenes, K = S.kinds, U = S.util;
  var INK = U.INK, DIM = U.DIM, LINE = U.LINE, GLASS = U.GLASS, ACCENT = U.ACCENT;
  var clamp = U.clamp, mix = U.mix, rgb = U.rgb, rnd = U.rnd, text = U.text, line = U.line;
  var WHITE = [255, 255, 255];

  // ---------------------------------------------------------------- helpers
  function hx(s) {
    if (s && typeof s === 'object') return s;
    var m = /^#?([0-9a-f]{6})$/i.exec(String(s == null ? '' : s).trim());
    if (!m) return [255, 255, 255];
    var v = parseInt(m[1], 16);
    return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
  }
  function num(x, d) { return typeof x === 'number' && isFinite(x) ? x : d; }
  function fx(x, d) { return typeof x === 'number' && isFinite(x) ? x.toFixed(d) : '-'; }
  function rd(O, label) {                              // a readout's value, or null
    var r = (O && O.reads) || [];
    for (var i = 0; i < r.length; i++) if (r[i].label === label) return r[i].value;
    return null;
  }
  function readouts(g, O, x, y, align, max) {
    var r = (O && O.reads) || [], n = Math.min(r.length, max || 3), i;
    for (i = 0; i < n; i++) {
      var v = typeof r[i].value === 'number' ? fx(r[i].value, r[i].digits) : String(r[i].value);
      text(g, r[i].label + ': ' + v + (r[i].unit ? ' ' + r[i].unit : ''), x, y + i * 20, 13, i ? DIM : INK, align || 'left', i === 0);
    }
  }
  function heatCol(t) {                                // blue .. red, as the engine
    t = clamp(t, 0, 1);
    var h = 240 - 240 * t, c = 1, x = c * (1 - Math.abs((h / 60) % 2 - 1)), r = 0, gg = 0, b = 0;
    if (h < 60) { r = c; gg = x; } else if (h < 120) { r = x; gg = c; } else if (h < 180) { gg = c; b = x; }
    else if (h < 240) { gg = x; b = c; } else { r = x; b = c; }
    return [r * 255, gg * 255, b * 255];
  }
  function tint(c) { return c ? c : [90, 100, 112]; }
  function thermometer(g, x, top, h, frac, col, lo, hi, unit) {
    frac = clamp(frac, 0, 1);
    var bot = top + h;
    g.fillStyle = '#0b0d10'; g.fillRect(x - 5, top, 10, h);
    g.fillStyle = rgb(col || [255, 60, 40]);
    g.fillRect(x - 3, bot - h * frac, 6, h * frac + 4);
    g.beginPath(); g.arc(x, bot + 6, 9, 0, 2 * Math.PI); g.fill();
    g.strokeStyle = GLASS; g.lineWidth = 2; g.strokeRect(x - 5, top, 10, h);
    g.beginPath(); g.arc(x, bot + 6, 9, 0, 2 * Math.PI); g.stroke();
    if (lo != null) text(g, fx(lo, 0), x + 12, bot, 10, DIM, 'left');
    if (hi != null) text(g, fx(hi, 0) + (unit || ''), x + 12, top, 10, DIM, 'left');
  }
  // A flame blob: outer shape with a point at the top.
  function blob(g, cx, y, w, h, col, a, sway) {
    g.fillStyle = rgb(col, a);
    g.beginPath();
    g.moveTo(cx - w / 2, y);
    g.quadraticCurveTo(cx - w * 0.62, y - h * 0.45, cx + sway, y - h);
    g.quadraticCurveTo(cx + w * 0.62, y - h * 0.45, cx + w / 2, y);
    g.closePath(); g.fill();
  }
  // A burner (Bunsen or spirit heater): body with its top at yTop, flame k 0..1.
  function burner(g, cx, baseY, k, t, col1, col2, bw) {
    var w = bw || 16, top = baseY - 64;
    g.fillStyle = '#2a323d';
    g.beginPath(); g.ellipse(cx, baseY - 4, 44, 9, 0, 0, 2 * Math.PI); g.fill();
    g.strokeStyle = GLASS; g.lineWidth = 2; g.stroke();
    g.fillStyle = '#3a4350'; g.fillRect(cx - w / 2, top, w, baseY - 8 - top);
    g.strokeStyle = GLASS; g.strokeRect(cx - w / 2, top, w, baseY - 8 - top);
    g.fillStyle = '#10141a'; g.fillRect(cx - w / 2 + 3, baseY - 36, w - 6, 7);
    if (k > 0.02) {
      var sw = 3 * Math.sin(t * 9 + cx), h = 20 + 70 * k;
      blob(g, cx, top, w + 6, h, col1 || [255, 90, 20], 0.9, sw);
      blob(g, cx, top, w - 2, h * 0.62, col2 || [255, 200, 60], 0.95, sw * 0.6);
    }
  }
  function axes(g, x, y, w, h, xmax, ymax, xl, yl, xs, ys) {
    var i;
    g.fillStyle = 'rgba(255,255,255,0.03)'; g.fillRect(x, y, w, h);
    for (i = 0; i <= ys; i++) {
      var yy = y + h - h * i / ys;
      line(g, x, yy, x + w, yy, i ? '#232a34' : GLASS, i ? 1 : 2);
      text(g, fx(ymax * i / ys, (ymax / ys) % 1 ? 1 : 0), x - 6, yy, 10, DIM, 'right');
    }
    for (i = 0; i <= xs; i++) {
      var xx = x + w * i / xs;
      line(g, xx, y, xx, y + h, i ? '#232a34' : GLASS, i ? 1 : 2);
      text(g, fx(xmax * i / xs, (xmax / xs) % 1 ? 1 : 0), xx, y + h + 11, 10, DIM, 'center');
    }
    text(g, xl, x + w / 2, y + h + 26, 11, DIM, 'center');
    text(g, yl, x, y - 10, 11, DIM, 'left');
  }
  function bubblesAt(g, x, y0, w, span, n, speed, t, seed) {
    g.strokeStyle = 'rgba(255,255,255,0.8)'; g.lineWidth = 1.5;
    for (var i = 0; i < n; i++) {
      var ph = (rnd(i + seed) + t * speed * (0.6 + 0.6 * rnd(i + seed + 40))) % 1;
      g.beginPath(); g.arc(x + 6 + rnd(i + seed + 11) * (w - 12) + 3 * Math.sin(t * 3 + i), y0 - ph * span, 2 + 2.5 * rnd(i + seed + 5), 0, 2 * Math.PI);
      g.stroke();
    }
  }
  function swatch(g, x, y, c, label) {
    g.fillStyle = rgb(c); g.fillRect(x, y - 8, 16, 16);
    g.strokeStyle = GLASS; g.lineWidth = 1.5; g.strokeRect(x, y - 8, 16, 16);
    text(g, label, x + 22, y, 12, DIM, 'left');
  }

  // Indicator colours, as in the engine (for drawing the pH scale).
  var CLEAR = [85, 96, 106];
  var IND = {
    universal: [[0, '#d50000'], [2, '#ff3d00'], [4, '#ff9100'], [6, '#ffea00'], [7, '#00c853'],
                [8, '#00bfa5'], [10, '#2962ff'], [12, '#304ffe'], [14, '#6200ea']],
    litmus: [[4.5, '#e53935'], [6.4, '#8e24aa'], [8.3, '#1e40ff']],
    phenolphthalein: [[8.2, CLEAR], [10, '#ff2d95']],
    methyl_orange: [[3.1, '#ff1744'], [4.4, '#ffd600']],
    bromothymol_blue: [[6, '#ffd600'], [6.8, '#00c853'], [7.6, '#2962ff']],
    red_cabbage: [[1, '#e53935'], [4, '#d81b60'], [7, '#7b1fa2'], [9, '#1e40ff'], [11, '#00c853'], [13, '#ffd600']]
  };
  function indCol(name, ph) {
    var tb = IND[name] || IND.universal, i;
    if (ph <= tb[0][0]) return hx(tb[0][1]);
    for (i = 1; i < tb.length; i++) {
      if (ph <= tb[i][0]) return mix(hx(tb[i - 1][1]), hx(tb[i][1]), (ph - tb[i - 1][0]) / (tb[i][0] - tb[i - 1][0]));
    }
    return hx(tb[tb.length - 1][1]);
  }
  var IND_NAME = { universal: 'Universal indicator', litmus: 'Litmus', phenolphthalein: 'Phenolphthalein',
                   methyl_orange: 'Methyl orange', bromothymol_blue: 'Bromothymol blue', red_cabbage: 'Red cabbage juice' };

  // ------------------------------------------------------------------ flame
  // Row colours of the live light grid: the board's pixels are the flame.
  function rowCol(O, r) {
    var px = (O && O.px) || [], sum = [0, 0, 0], i, m;
    for (i = r * 3; i < r * 3 + 3; i++) { var p = px[i] || [0, 0, 0]; sum[0] += p[0]; sum[1] += p[1]; sum[2] += p[2]; }
    sum = [sum[0] / 3, sum[1] / 3, sum[2] / 3];
    m = Math.max(sum[0], sum[1], sum[2]);
    if (m < 6) return null;
    return { c: [sum[0] / m * 255, sum[1] / m * 255, sum[2] / m * 255], a: clamp(m / 170, 0.25, 1) };
  }
  K.flame = function (g, W, H, s, t, O) {
    var cx = 250, baseY = 346, top = baseY - 64, out = rd(O, 'Flame') === 'out';
    var top3 = rowCol(O, 0), mid = rowCol(O, 1), bot = rowCol(O, 2);
    var k = clamp(num(rd(O, 'Flame size'), 0) / 100, 0, 1), el = rd(O, 'Element'), i;
    text(g, 'BUNSEN BURNER', cx, 30, 12, DIM, 'center', true);
    // gas tube and burner
    line(g, cx + 44, baseY - 4, cx + 110, baseY - 4, GLASS, 4);
    text(g, 'gas', cx + 110, baseY - 18, 11, DIM, 'center');
    burner(g, cx, baseY, 0, t, null, null, 18);
    if (!out && bot) {
      var h = 40 + 140 * k, sw = 5 * Math.sin(t * 8) + 2 * Math.sin(t * 13);
      blob(g, cx, top, 40, h, (top3 || mid || bot).c, 0.55 * (top3 || mid || bot).a + 0.25, sw);
      blob(g, cx, top, 30, h * 0.75, (mid || bot).c, 0.8 * (mid || bot).a + 0.2, sw * 0.7);
      blob(g, cx, top, 18, h * 0.42, mix(bot.c, WHITE, 0.45), 0.95, sw * 0.4);
      // a wire loop with a salt sample held in the flame
      if (el && el !== 'none') {
        line(g, cx + 70, top - 30, cx + 12, top - h * 0.3, '#b0b8c4', 2);
        g.fillStyle = '#e8ecf1'; g.beginPath(); g.arc(cx + 12, top - h * 0.3, 4, 0, 2 * Math.PI); g.fill();
        text(g, el + ' salt on a wire', cx + 74, top - 40, 12, DIM, 'left');
      }
    } else if (out) {
      for (i = 0; i < 5; i++) {
        var up = ((t * 0.5 + rnd(i + 2)) % 1);
        g.fillStyle = 'rgba(150,150,150,' + (0.35 * (1 - up)).toFixed(3) + ')';
        g.beginPath(); g.arc(cx + 8 * Math.sin(t * 2 + i) * up + (rnd(i) - 0.5) * 8, top - up * 110, 6 + 12 * up, 0, 2 * Math.PI); g.fill();
      }
      text(g, 'Blown out', cx, top - 40, 15, '#ff8a65', 'center', true);
    }
    // the board: its nine lights are the flame, tall flame at the top rows
    U.board(g, 540, 140, 120, 0, O, 'the board lights show the flame');
    readouts(g, O, 540, 250, 'center', 2);
    if (bot && !out) {
      swatch(g, 470, 300, mix(bot.c, WHITE, 0.45), 'inner');
      swatch(g, 535, 300, (mid || bot).c, 'middle');
      swatch(g, 612, 300, (top3 || mid || bot).c, 'outer');
    }
    U.hint(g, W, H, out ? 'Press any button to relight the flame' :
      el && el !== 'none' ? 'Watch the colour of the flame: ' + el + ' gives its own colour' :
      'Press a button to dip a salt in the flame; blow at the microphone to put it out');
  };

  // ------------------------------------------------------------- ph_indicator
  K.ph_indicator = function (g, W, H, s, t, O) {
    var p = s.p || {}, ph = clamp(num(s.st && s.st.ph, num(p.start_ph, 7)), 0, 14), ind = p.indicator || 'universal';
    var col = indCol(ind, ph), i;
    text(g, (IND_NAME[ind] || 'Indicator').toUpperCase(), 170, 30, 12, DIM, 'center', true);
    U.beaker(g, 120, 70, 100, 170, { color: col, level: 0.7, t: t });
    text(g, ph < 6.5 ? 'acidic' : ph > 7.5 ? 'basic' : 'neutral', 170, 262, 16, INK, 'center', true);
    // the pH scale in this indicator's colours
    var sx = 60, sw = 600, sy = 312;
    for (i = 0; i < 150; i++) {
      g.fillStyle = rgb(indCol(ind, i / 150 * 14));
      g.fillRect(sx + i * sw / 150, sy, sw / 150 + 1, 22);
    }
    g.strokeStyle = GLASS; g.lineWidth = 2; g.strokeRect(sx, sy, sw, 22);
    for (i = 0; i <= 14; i++) text(g, i, sx + sw * i / 14, sy + 36, 11, DIM, 'center');
    text(g, 'acid', sx, sy - 34, 11, '#ff8a65', 'left'); text(g, 'base', sx + sw, sy - 34, 11, '#82b1ff', 'right');
    var px = sx + sw * ph / 14;
    g.fillStyle = INK; g.beginPath(); g.moveTo(px, sy - 2); g.lineTo(px - 8, sy - 16); g.lineTo(px + 8, sy - 16); g.closePath(); g.fill();
    text(g, 'pH ' + fx(ph, 1), px, sy - 28, 14, ACCENT, 'center', true);
    // board and instructions
    U.board(g, 520, 120, 110, 0, O);
    if (p.source === 'buttons') {
      text(g, 'Button 1: add acid', 520, 200, 13, '#ff8a65', 'center');
      text(g, 'Button 2: add base', 520, 220, 13, '#82b1ff', 'center');
      text(g, 'Knob press: start again', 520, 240, 13, DIM, 'center');
    } else {
      text(g, 'Turn the knob to change the pH', 520, 205, 13, INK, 'center');
      text(g, fx(num(p.step, 0.5), 1) + ' pH per click', 520, 225, 12, DIM, 'center');
    }
    U.hint(g, W, H, p.source === 'buttons' ? 'Press button 1 to add acid, button 2 to add base: watch the colour' :
                                              'Turn the knob and watch the colour follow the pH');
  };

  // --------------------------------------------------------------- titration
  // Left: the board as the burette, tipped by the real angle, over the conical flask.
  // Middle: a magnified circle of the flask, ions as dots. Right: the pH curve.
  // Bottom: the burette reading, the pH, and the verdict once the student stops.
  var TI_BAND = { phenolphthalein: [8.2, 10], methyl_orange: [3.1, 4.4], bromothymol_blue: [6, 7.6], litmus: [4.5, 8.3] };
  var TI_COL = { 'H+': '#ff5252', 'OH-': '#448aff', 'H2O': '#cfe8ff', 'Na+': '#ffd54f', 'Cl-': '#69f0ae' };
  var TI = { st: null, t: -1, drops: 0, falling: [], phase: 0, conv: [], extra: [], nLeft: -1, nEx: -1 };
  // The magnified circle. A big ion is the size its label needs; every particle, water included, fits
  // inside that radius and jiggles at most TI_JIG from its slot, so slots two reaches apart never let
  // two particles touch. How many slots fit in the circle sets how many particles are drawn.
  var TI_R = 104, TI_RIM = 3, TI_ION = 10, TI_JIG = TI_ION / 4, TI_REACH = TI_ION + TI_JIG;
  var TI_WATER = (function () {                         // O and two H, scaled to fit inside TI_ION
    var parts = [[0, -0.15, 0.8], [-0.6, 0.45, 0.35], [0.6, 0.45, 0.35]], ext = 0, i;
    for (i = 0; i < parts.length; i++) ext = Math.max(ext, Math.sqrt(parts[i][0] * parts[i][0] + parts[i][1] * parts[i][1]) + parts[i][2]);
    return parts.map(function (q) { return [q[0] * TI_ION / ext, q[1] * TI_ION / ext, q[2] * TI_ION / ext]; });
  })();
  var TI_SLOTS = (function () {                         // a fixed scatter of places in the magnified circle
    var out = [], d = 2 * TI_REACH, r = TI_R - TI_RIM / 2 - TI_REACH, row = 0, x, y, i, j, k;
    for (y = -r; y <= r; y += d * Math.sqrt(3) / 2, row++) {
      for (x = -r + (row % 2 ? d / 2 : 0); x <= r; x += d) if (x * x + y * y <= r * r) out.push([x, y]);
    }
    for (i = out.length - 1; i > 0; i--) {              // repeatable shuffle, so species interleave
      j = Math.floor(rnd(i * 7 + 3) * (i + 1)); k = out[i]; out[i] = out[j]; out[j] = k;
    }
    return out;
  })();
  // particles of the original acid (or base): each brings a spectator ion, and at most two of the
  // titrant's spectators, its own H+ (or OH-, later water) and one of titrant in excess come with it
  var TI_N = Math.floor(TI_SLOTS.length / 5);
  function tiColor(ind, ph) {
    var E = root.LabEngine;
    return E && E.indicatorColor ? E.indicatorColor(ind, ph) : indCol(ind, ph);
  }
  function tiDash(g, x1, y1, x2, y2, col, w, on, off) {
    var dx = x2 - x1, dy = y2 - y1, len = Math.sqrt(dx * dx + dy * dy) || 1, s;
    for (s = 0; s < len; s += on + off) {
      var e = Math.min(len, s + on);
      line(g, x1 + dx * s / len, y1 + dy * s / len, x1 + dx * e / len, y1 + dy * e / len, col, w);
    }
  }
  function tiIon(g, x, y, name, big, a) {
    var r = big ? TI_ION : TI_ION * 0.75, i;
    g.globalAlpha = clamp(a == null ? 1 : a, 0, 1);
    if (name === 'H2O') {                               // a water molecule: O with two H
      g.fillStyle = TI_COL['H2O'];
      for (i = TI_WATER.length - 1; i >= 0; i--) {
        g.beginPath(); g.arc(x + TI_WATER[i][0], y + TI_WATER[i][1], TI_WATER[i][2], 0, 2 * Math.PI); g.fill();
      }
      text(g, 'H2O', x, y + TI_WATER[0][1], TI_ION * 0.9, '#10141a', 'center', true);
    } else {
      g.fillStyle = TI_COL[name] || INK;
      g.beginPath(); g.arc(x, y, r, 0, 2 * Math.PI); g.fill();
      text(g, name, x, y, big ? TI_ION : TI_ION * 0.8, '#10141a', 'center', true);
    }
    g.globalAlpha = 1;
  }
  K.titration = function (g, W, H, s, t, O) {
    var p = s.p || {}, st = s.st || {}, I = s.I || {}, i, k;
    var acid = p.analyte !== 'base', ind = p.indicator || 'universal';
    var v = Math.max(0, num(st.v, 0)), ph = clamp(num(st.ph, acid ? 1 : 13), 0, 14);
    var veq = num(st.veq, num(p.analyte_molar, 0.1) * num(p.analyte_ml, 25) / Math.max(1e-6, num(p.titrant_molar, 0.1)));
    var local = clamp(num(st.local, 0), 0, 1), swirl = clamp(num(st.swirl, 0), 0, 1), flow = Math.max(0, num(st.flow, 0));
    var tap = st.tap || 'closed';                       // the engine's one reading of the tap
    var ions = st.ions || {}, left = clamp(num(ions.left, 1), 0, 1), excess = Math.max(0, num(ions.excess, 0));
    var tiltDeg = clamp(num(I.tilt, 0), 0, 90), drops = num(st.drops, 0);
    var tName = acid ? 'NaOH' : 'HCl', aName = acid ? 'HCl' : 'NaOH';
    var hot = acid ? 'H+' : 'OH-', inn = acid ? 'OH-' : 'H+', spect = acid ? 'Cl-' : 'Na+', tSpect = acid ? 'Na+' : 'Cl-';
    var bulk = tiColor(ind, ph), spot = tiColor(ind, acid ? 12.5 : 1.5);

    // ---- history kept here, for the animation only
    var nLeft = left > 0 ? Math.min(TI_N, Math.ceil(TI_N * left - 1e-9)) : 0;
    var nEx = excess > 0 ? Math.min(TI_N, Math.ceil(TI_N * excess - 1e-9)) : 0;
    if (TI.st !== st || t < TI.t || drops < TI.drops || nLeft > TI.nLeft && TI.nLeft >= 0) {
      TI.st = st; TI.drops = drops; TI.falling = []; TI.phase = 0; TI.conv = []; TI.extra = [];
      TI.nLeft = nLeft; TI.nEx = nEx; TI.t = t;
    }
    var dt = clamp(t - TI.t, 0, 0.2);
    TI.phase += dt * swirl * 9;
    if (drops > TI.drops) {
      var nd = Math.min(drops - TI.drops, 3);
      for (i = 0; i < nd; i++) TI.falling.push(t + i * 0.06);
      TI.drops = drops;
    }
    for (k = nLeft; k < TI.nLeft; k++) TI.conv[k] = t;  // these H+ (OH-) just met a drop's OH- (H+)
    for (k = TI.nEx; k < nEx; k++) TI.extra[k] = t;
    if (nEx < TI.nEx) TI.extra.length = nEx;
    TI.nLeft = nLeft; TI.nEx = nEx; TI.t = t;

    // ---- burette: the board, tipped by the real angle; the tap at the pivot
    var PX = 172, PY = 176, L = 140, a = tiltDeg * Math.PI / 180, open = clamp((tiltDeg - 20) / 60, 0, 1);
    text(g, 'BURETTE', PX + 18, 84, 12, DIM, 'left', true);
    text(g, tName, PX + 18, 103, 16, INK, 'left', true);
    text(g, fx(num(p.titrant_molar, 0.1), 2) + ' mol/L', PX + 18, 121, 11, DIM, 'left');
    text(g, '= the board', PX + 18, 139, 11, DIM, 'left');
    tiDash(g, PX, PY - 14, PX, PY - 120, '#4a5462', 2, 6, 6);                   // the upright, for the angle
    if (tiltDeg > 2) {
      g.strokeStyle = ACCENT; g.lineWidth = 2;
      g.beginPath(); g.arc(PX, PY, 60, -Math.PI / 2 - a, -Math.PI / 2); g.stroke();
    }
    text(g, 'tilt ' + fx(tiltDeg, 0) + '°', PX + 18, 40, 16, tiltDeg > 20 ? ACCENT : DIM, 'left', true);
    g.save();
    g.translate(PX, PY); g.rotate(-a);
    var top = -12 - L, surf = top + L * clamp(v / 50, 0, 1);
    g.fillStyle = '#1b2129'; g.fillRect(-11, top, 22, L);
    g.fillStyle = rgb(acid ? [190, 220, 255] : [255, 225, 190], 0.6); g.fillRect(-10, surf, 20, -12 - surf);
    g.fillStyle = rgb(WHITE, 0.8); g.fillRect(-10, surf, 20, 2);
    g.strokeStyle = GLASS; g.lineWidth = 3; g.strokeRect(-11, top, 22, L);
    for (i = 0; i <= 10; i++) {
      var ty = top + L * i / 10;
      line(g, -11, ty, i % 2 ? -4 : 0, ty, i % 2 ? DIM : INK, 1.5);
      if (i % 2 === 0) text(g, i * 5, -16, ty, 10, DIM, 'right');
    }
    g.save(); g.translate(0, -12); g.rotate(open * Math.PI / 2);                  // the tap handle turns open
    g.fillStyle = tap !== 'closed' ? ACCENT : '#8b95a3'; g.fillRect(-15, -3, 30, 6);
    g.restore();
    g.fillStyle = GLASS; g.beginPath(); g.arc(0, -12, 5, 0, 2 * Math.PI); g.fill();
    g.restore();
    line(g, PX, PY - 6, PX, PY + 24, GLASS, 4);                                // the jet
    text(g, tap === 'closed' ? 'tap closed' : tap, PX - 14, PY + 36, 13, tap !== 'closed' ? ACCENT : DIM, 'right', true);

    // ---- flask, liquid level rising a little with v
    var FX = 172, NT = 226, NB = 250, BB = 368, NW = 13, BW = 68;
    var hw = function (y) { return NW + (BW - NW) * clamp((y - NB) / (BB - NB), 0, 1); };
    var ys = 304 - 0.6 * Math.min(v, 50);
    var wob = swirl * 3 * Math.sin(t * 11);
    g.save(); g.translate(wob, 0);
    g.fillStyle = rgb(bulk, 0.92);
    g.beginPath(); g.moveTo(FX - hw(ys) + 2, ys); g.lineTo(FX + hw(ys) - 2, ys); g.lineTo(FX + BW - 4, BB - 3);
    g.lineTo(FX - BW + 4, BB - 3); g.closePath(); g.fill();
    // the coloured cloud where the drops land; a swirl smears it round the flask and it fades
    if (local > 0.02) {
      var cy = ys + 16, rx = hw(cy) * 0.62;
      for (i = 0; i < 6; i++) {
        var ang = TI.phase - i * 0.55 * clamp(swirl * 2, 0, 1) - Math.PI / 2, ca = local * (0.85 - i * 0.1);
        var bxx = FX + rx * Math.cos(ang) * clamp(swirl * 3, 0, 1), byy = cy + 5 + 7 * Math.sin(ang) * clamp(swirl * 3, 0, 1);
        g.fillStyle = rgb(spot, clamp(ca, 0, 1));
        g.beginPath(); g.ellipse(bxx, byy, 13 + 9 * (1 - local) + 6 * swirl, 8 + 3 * local, 0, 0, 2 * Math.PI); g.fill();
      }
    }
    if (swirl > 0.04) {                                 // the liquid turning
      g.strokeStyle = rgb(WHITE, 0.25 + 0.5 * swirl); g.lineWidth = 2.5;
      for (k = 0; k < 2; k++) {
        var ey = ys + 22 + k * 24, erx = hw(ey) - 10;
        for (i = 0; i < 3; i++) {
          var a0 = TI.phase * (k ? 0.8 : 1) + i * 2 * Math.PI / 3;
          g.beginPath(); g.ellipse(FX, ey, erx, 6 + k * 2, 0, a0, a0 + 1.1); g.stroke();
        }
      }
    }
    g.fillStyle = rgb(WHITE, 0.5); g.fillRect(FX - hw(ys) + 3, ys, 2 * hw(ys) - 6, 2);
    g.strokeStyle = GLASS; g.lineWidth = 3;
    g.beginPath(); g.moveTo(FX - NW - 3, NT); g.lineTo(FX - NW, NT + 3); g.lineTo(FX - NW, NB); g.lineTo(FX - BW, BB);
    g.lineTo(FX + BW, BB); g.lineTo(FX + NW, NB); g.lineTo(FX + NW, NT + 3); g.lineTo(FX + NW + 3, NT); g.stroke();
    g.restore();
    if (swirl > 0.1) text(g, 'swirling', FX + BW + 6, BB - 8, 13, ACCENT, 'left', true);
    text(g, 'FLASK', 8, 262, 12, DIM, 'left', true);
    text(g, fx(num(p.analyte_ml, 25), 0) + ' mL ' + aName, 8, 280, 13, INK, 'left', true);
    text(g, fx(num(p.analyte_molar, 0.1), 2) + ' mol/L', 8, 298, 12, DIM, 'left');
    text(g, String(IND_NAME[ind] || ind).toLowerCase(), 8, 316, 12, rgb(mix(tiColor(ind, acid ? 13 : 1), WHITE, 0.2)), 'left');

    // ---- drops at the real rate; a thin stream when the tap is wide open
    var jet = PY + 25, land = ys;
    if (tap === 'stream') {
      g.strokeStyle = rgb(acid ? [200, 228, 255] : [255, 230, 200], 0.9); g.lineWidth = 1.5 + 1.5 * clamp(flow, 0, 2);
      g.beginPath(); g.moveTo(FX, jet); g.lineTo(FX + wob * 0.3, land); g.stroke();
    }
    var keep = [];
    for (i = 0; i < TI.falling.length; i++) {
      var age = t - TI.falling[i], fall = 0.32;
      if (age < 0) { keep.push(TI.falling[i]); continue; }
      if (age < fall) {
        var q = age / fall, dy = jet + (land - jet) * q * q;
        if (tap !== 'stream') {
          g.fillStyle = rgb(acid ? [210, 235, 255] : [255, 235, 210], 0.95);
          g.beginPath(); g.moveTo(FX, dy - 7); g.quadraticCurveTo(FX + 5, dy, FX, dy + 4); g.quadraticCurveTo(FX - 5, dy, FX, dy - 7); g.fill();
        }
        keep.push(TI.falling[i]);
      } else if (age < fall + 0.35) {                   // the splash ring
        var sr = (age - fall) / 0.35;
        g.strokeStyle = rgb(WHITE, 0.7 * (1 - sr)); g.lineWidth = 2;
        g.beginPath(); g.ellipse(FX, land + 2, 4 + 14 * sr, 2 + 3 * sr, 0, 0, 2 * Math.PI); g.stroke();
        keep.push(TI.falling[i]);
      }
    }
    TI.falling = keep;

    // ---- the magnified view
    var CX = 362, CY = 150, R = TI_R, mx = FX + 26 + wob, my = BB - 30;
    g.strokeStyle = '#5a6576'; g.lineWidth = 1.5;
    g.beginPath(); g.arc(mx, my, 11, 0, 2 * Math.PI); g.stroke();
    line(g, mx + 8, my - 8, CX - R * 0.80, CY + R * 0.60, '#5a6576', 1.5);
    line(g, mx + 11, my + 1, CX - R * 0.55, CY + R * 0.84, '#5a6576', 1.5);
    g.fillStyle = '#0c1016'; g.beginPath(); g.arc(CX, CY, R, 0, 2 * Math.PI); g.fill();
    g.fillStyle = rgb(bulk, 0.10); g.beginPath(); g.arc(CX, CY, R, 0, 2 * Math.PI); g.fill();
    text(g, 'INSIDE THE FLASK', CX, 22, 13, DIM, 'center', true);
    text(g, 'magnified', CX, 39, 11, DIM, 'center');
    var nWater = TI_N - nLeft, nT = Math.min(2 * TI_N, nWater + nEx), cur;
    function at(j) {                                    // slot j, jiggling no further than TI_JIG
      var q = TI_SLOTS[j], a = t * (1.3 + rnd(j) * 1.4) + j, m = TI_JIG * (0.6 + 0.4 * Math.sin(t * (1.1 + rnd(j + 50)) + 2 * j));
      return [CX + q[0] + m * Math.cos(a), CY + q[1] + m * Math.sin(a)];
    }
    var entry = [CX, CY - R + 8];
    for (k = 0; k < TI_N; k++) {                        // spectator ions of the flask
      cur = at(TI_N + k); tiIon(g, cur[0], cur[1], spect, false, 0.6);
    }
    for (k = 0; k < nT; k++) {                          // spectator ions that came with the titrant
      cur = at(2 * TI_N + k); tiIon(g, cur[0], cur[1], tSpect, false, 0.6);
    }
    for (k = 0; k < TI_N; k++) {                        // H+ (OH-) of the flask, or the water they made
      cur = at(k);
      var ct = TI.conv[k], ag = ct == null ? 99 : t - ct;
      if (k < nLeft) { tiIon(g, cur[0], cur[1], hot, true); continue; }
      if (ag < 0.5) {                                   // the incoming ion flies to its partner
        var f = ag / 0.5;
        tiIon(g, cur[0], cur[1], hot, true);
        tiIon(g, entry[0] + (cur[0] - entry[0]) * f, entry[1] + (cur[1] - entry[1]) * f, inn, true);
      } else {
        if (ag < 1.1) {
          g.strokeStyle = rgb(WHITE, 1.1 - ag); g.lineWidth = 2;
          g.beginPath(); g.arc(cur[0], cur[1], 12 + 14 * (ag - 0.5), 0, 2 * Math.PI); g.stroke();
        }
        tiIon(g, cur[0], cur[1], 'H2O', true);
      }
    }
    for (k = 0; k < nEx; k++) {                         // titrant in excess: nothing left to meet
      cur = at(4 * TI_N + k);
      var ea = TI.extra[k] == null ? 99 : t - TI.extra[k], ef = clamp(ea / 0.5, 0, 1);
      tiIon(g, entry[0] + (cur[0] - entry[0]) * ef, entry[1] + (cur[1] - entry[1]) * ef, inn, true);
    }
    g.strokeStyle = GLASS; g.lineWidth = TI_RIM; g.beginPath(); g.arc(CX, CY, R, 0, 2 * Math.PI); g.stroke();
    // counts, and what they mean (the solvent water is not drawn: only the water the reaction made)
    var parts = [[hot + ' ' + nLeft, TI_COL[hot]], [inn + ' ' + nEx, TI_COL[inn]], ['H2O made ' + nWater, TI_COL['H2O']]];
    for (i = 0; i < parts.length; i++) text(g, parts[i][0], CX + (i - 1) * 78, 263, 15, parts[i][1], 'center', true);
    var msg = nLeft === TI_N ? inn + ' + ' + hot + ' → H2O' :
      nLeft > 1 ? 'each ' + inn + ' meets an ' + hot + ' → H2O' :
      nLeft > 0 ? 'almost no ' + hot + ' left!' :
      nEx > 0 ? 'no ' + hot + ' left: extra ' + inn : 'all ' + hot + ' gone: neutral';
    text(g, msg, CX, 280, 13, nLeft === 1 ? ACCENT : DIM, 'center', true);

    // ---- the pH curve, 0 to 50 mL
    var gx = 530, gy = 42, gw = 176, gh = 192, XM = 50;
    function X(vv) { return gx + gw * clamp(vv / XM, 0, 1); }
    function Y(pp) { return gy + gh - gh * clamp(pp / 14, 0, 1); }
    text(g, 'pH CURVE', gx - 36, 14, 12, DIM, 'left', true);
    g.fillStyle = 'rgba(255,255,255,0.03)'; g.fillRect(gx, gy, gw, gh);
    var band = TI_BAND[ind];
    if (band) {
      g.fillStyle = rgb(tiColor(ind, (band[0] + band[1]) / 2 + 0.6), 0.28);
      g.fillRect(gx, Y(band[1]), gw, Y(band[0]) - Y(band[1]));
      text(g, 'colour change', gx + gw - 4, (Y(band[0]) + Y(band[1])) / 2, 10, INK, 'right');
    }
    for (i = 0; i < 28; i++) {                          // the pH scale in the indicator's colours
      g.fillStyle = rgb(tiColor(ind, (i + 0.5) / 2));
      g.fillRect(gx - 9, Y((i + 1) / 2), 6, gh / 28 + 0.5);
    }
    for (i = 0; i <= 14; i += 2) {
      line(g, gx, Y(i), gx + gw, Y(i), i ? '#232a34' : GLASS, i ? 1 : 2);
      text(g, i, gx - 13, Y(i), 11, i === 7 ? INK : DIM, 'right');
    }
    for (i = 0; i <= XM; i += 10) {
      line(g, X(i), gy, X(i), gy + gh, i ? '#232a34' : GLASS, i ? 1 : 2);
      text(g, i, X(i), gy + gh + 11, 11, DIM, 'center');
    }
    text(g, 'mL of ' + tName + ' added', gx + gw / 2, gy + gh + 27, 12, DIM, 'center');
    if (st.done && veq <= XM) {                         // not before: the pupil predicts it, then finds it
      tiDash(g, X(veq), gy, X(veq), gy + gh, '#c9d2dd', 1.5, 5, 4);
      text(g, 'equivalence ' + fx(veq, 2) + ' mL', clamp(X(veq), gx + 52, gx + gw - 60), gy - 10, 11, INK, 'center');
    }
    var model = root.LabEngine.titrationPh, n = Math.max(1, Math.ceil(X(v) - gx));   // one sample a pixel
    g.strokeStyle = ACCENT; g.lineWidth = 3; g.beginPath(); g.moveTo(X(0), Y(model(p, 0)));
    for (i = 1; i <= n; i++) g.lineTo(X(v * i / n), Y(model(p, v * i / n)));
    g.stroke();
    g.fillStyle = rgb(bulk); g.beginPath(); g.arc(X(v), Y(ph), 7, 0, 2 * Math.PI); g.fill();
    g.strokeStyle = INK; g.lineWidth = 2; g.stroke();

    // ---- the readings: volume large, pH, what one drop does
    text(g, 'burette reading', 262, 298, 11, DIM, 'left');
    text(g, fx(v, 2) + ' mL', 262, 318, 30, INK, 'left', true);
    text(g, 'pH ' + fx(ph, 2), 420, 318, 24, rgb(mix(bulk, WHITE, 0.45)), 'left', true);
    if (typeof st.phDrop === 'number') {                // the engine's pH one drop earlier
      var dp = ph - st.phDrop;
      text(g, 'last drop:', 572, 298, 11, DIM, 'left');
      text(g, 'pH ' + (dp >= 0 ? '+' : '') + fx(dp, 2), 572, 318, 18, Math.abs(dp) > 1 ? ACCENT : INK, 'left', true);
    }
    // verdict (or what is happening) in a strip across the bottom
    var vd = st.done && typeof st.verdict === 'string' ? st.verdict : '', msg2 = '', mcol = ACCENT;
    if (vd) {
      var cut = vd.indexOf(': '), head = cut > 0 ? vd.slice(0, cut) : vd, rest = cut > 0 ? vd.slice(cut + 2) : '';
      var vc = /^Excellent/.test(vd) ? '#69f0ae' : /^Good/.test(vd) ? ACCENT : '#ff6e6e';
      g.fillStyle = rgb(hx(vc), 0.16); g.fillRect(258, 336, 454, 40);
      g.strokeStyle = vc; g.lineWidth = 2; g.strokeRect(258, 336, 454, 40);
      text(g, head, 485, rest ? 348 : 356, rest ? 17 : 19, vc, 'center', true);
      if (rest) text(g, rest, 485, 366, 12, INK, 'center');
    } else {
      var said = String(st.endSaid || '');
      msg2 = st.done ? said.charAt(0).toUpperCase() + said.slice(1) + ': endpoint. Hold still' :
        local > 0.3 ? 'Colour where the drops land: swirl it away' : '';
      if (msg2) text(g, msg2, 485, 356, 15, mcol, 'center', true);
    }
    U.hint(g, W, H,
      vd ? 'Press the knob to refill the burette and try to get closer' :
      st.done ? 'Hold the board level and still: the result comes in a few seconds' :
      swirl > 0.05 ? 'Swirling: the tap stays shut while you shake' :
      tap === 'stream' && v > veq - 4 ? 'Slow down! Tip back toward level for single drops' :
      local > 0.3 ? 'Shake the board gently to swirl the flask' :
      tap !== 'closed' ? 'Drops are going in: swirl after each one near the end' :
      v < 0.01 ? 'Tip the board to open the tap: a little for drops, more for a stream' :
                 'Tip the board to add more, shake it to swirl');
  };

  // ---------------------------------------------------------- thermo_reaction
  K.thermo_reaction = function (g, W, H, s, t, O) {
    var p = s.p || {}, d = num(p.delta_c, 25), T = num(rd(O, 'Temperature (simulated)'), num(p.start_c, 25));
    var lo = Math.min(num(p.start_c, 25), num(p.start_c, 25) + d) - 10, hi = Math.max(num(p.start_c, 25), num(p.start_c, 25) + d) + 10;
    var k = clamp(Math.abs(T - num(p.start_c, 25)) / Math.max(1, Math.abs(d)), 0, 1), exo = d >= 0, i;
    var base = exo ? mix([70, 100, 150], [255, 80, 20], k) : mix([140, 110, 90], [60, 150, 255], k);
    text(g, exo ? 'EXOTHERMIC REACTION' : 'ENDOTHERMIC REACTION', 250, 30, 12, DIM, 'center', true);
    var bx = 170, by = 80, bw = 160, bh = 200;
    U.beaker(g, bx, by, bw, bh, { color: base, level: 0.62, t: t, bubbles: s.on ? 0.15 + 0.5 * k : 0 });
    if (!exo && k > 0.2) {                              // frost on the glass
      g.fillStyle = 'rgba(220,240,255,' + (0.5 * k).toFixed(2) + ')';
      for (i = 0; i < 14; i++) g.fillRect(bx + (i % 2 ? bw - 6 : 0) + 1, by + 30 + i * 11, 5, 5);
    }
    // heat arrows: out of the beaker (exo) or into it (endo)
    for (i = 0; i < 3; i++) {
      var ay = by + 60 + i * 50, len = 14 + 34 * k, a = 0.4 + 0.6 * k;
      var c = exo ? 'rgba(255,138,101,' + a.toFixed(2) + ')' : 'rgba(100,181,246,' + a.toFixed(2) + ')';
      if (exo) U.arrow(g, bx + bw + 8, ay, bx + bw + 8 + len, ay, c, 3);
      else U.arrow(g, bx + bw + 8 + len, ay, bx + bw + 8, ay, c, 3);
    }
    text(g, exo ? 'heat out' : 'heat in', bx + bw + 52, by + 20, 13, exo ? '#ff8a65' : '#64b5f6', 'center');
    // thermometer in the beaker
    var th = 190, tx = bx + bw / 2;
    thermometer(g, tx, by - 20, th, (T - lo) / (hi - lo), heatCol(0.5 + (T - num(p.start_c, 25)) / (2 * Math.max(1, Math.abs(d))) * (exo ? 1 : 1)), lo, hi, '');
    text(g, fx(T, 1) + ' °C', tx, by + bh + 22, 18, INK, 'center', true);
    text(g, 'temperature (simulated)', tx, by + bh + 42, 11, DIM, 'center');
    U.board(g, 580, 130, 110, 0, O);
    text(g, 'start ' + fx(num(p.start_c, 25), 0) + ' °C, peak ' + fx(num(p.start_c, 25) + d, 0) + ' °C', 580, 205, 12, DIM, 'center');
    text(g, s.on ? 'reaction running' : 'waiting', 580, 228, 14, s.on ? ACCENT : DIM, 'center', true);
    U.hint(g, W, H, s.on ? (exo ? 'The mixture warms up: the reaction gives out heat' : 'The mixture gets colder: the reaction takes in heat') :
                           'Start the reaction (turn the gate on) and watch the thermometer');
  };

  // ----------------------------------------------------------- reaction_rate
  K.reaction_rate = function (g, W, H, s, t, O) {
    var p = s.p || {}, st = s.st || {}, T = num(rd(O, 'Temperature'), num(p.base_temp_c, 25));
    var rate = num(rd(O, 'Reaction rate'), 0), cat = !!st.cat, col = hx(p.color), i;
    text(g, 'REACTION RATE', 250, 30, 12, DIM, 'center', true);
    var bx = 170, bw = 160, bh = 170, by = 70;
    burner(g, 250, 372, clamp(T / 100, 0.05, 1) * 0.45, t, [255, 90, 20], [255, 200, 60], 16);
    line(g, 190, by + bh + 12, 310, by + bh + 12, GLASS, 3);                 // gauze
    U.beaker(g, bx, by, bw, bh, { color: col, level: 0.65, t: t });
    bubblesAt(g, bx + 3, by + bh - 8, bw - 6, bh * 0.62, Math.round(clamp(rate / 2, 0, 40)), 0.5 + 0.03 * Math.min(rate, 60), t, 3);
    if (cat) {
      g.fillStyle = '#ffd54f';
      for (i = 0; i < 9; i++) g.fillRect(bx + 20 + rnd(i + 90) * (bw - 40), by + bh - 12 - rnd(i + 70) * 5, 4, 3);
      text(g, 'catalyst added', bx + bw + 14, by + 40, 13, '#ffd54f', 'left', true);
    }
    thermometer(g, bx + bw + 40, by + 70, 90, clamp(T / 100, 0, 1), [255, 60, 40], 0, 100, '');
    text(g, fx(T, 0) + ' °C', bx + bw + 40, by + bh + 22, 16, INK, 'center', true);
    // rate bar
    var rx = 450, ry = 240, rw = 220, frac = clamp(rate / 100, 0, 1);
    text(g, 'bubbles per second', rx, ry - 14, 12, DIM, 'left');
    g.fillStyle = '#0b0d10'; g.fillRect(rx, ry, rw, 18);
    g.fillStyle = cat ? '#ffd54f' : '#80d8ff'; g.fillRect(rx, ry, rw * frac, 18);
    g.strokeStyle = GLASS; g.lineWidth = 2; g.strokeRect(rx, ry, rw, 18);
    text(g, fx(rate, 1) + ' /s', rx + rw + 8, ry + 9, 14, INK, 'left', true);
    text(g, 'doubles every 10 °C', rx, ry + 38, 12, DIM, 'left');
    U.board(g, 540, 120, 100, 0, O);
    U.hint(g, W, H, (p.temp_source === 'fixed' ? '' : 'Turn the knob to heat the flask: more bubbles. ') +
                    (p.catalyst_button >= 1 ? 'Press button ' + p.catalyst_button + ' to add or remove the catalyst' : 'Watch the bubble rate'));
  };

  // --------------------------------------------------------------- explosion
  K.explosion = function (g, W, H, s, t, O) {
    var p = s.p || {}, st = s.st || {}, col = hx(p.color), pw = clamp(num(p.power, 1), 0.1, 1), i;
    var age = st.t0 != null ? t - st.t0 : -1;
    if (!(age >= 0 && age < 5)) age = -1;
    var gx = 250, gy = 330;
    U.ground(g, 40, gy, 420);
    // a flask on the ground
    var intact = age < 0 || age < 0.12;
    if (intact) {
      g.strokeStyle = GLASS; g.lineWidth = 3;
      g.beginPath(); g.moveTo(gx - 12, gy - 90); g.lineTo(gx - 12, gy - 66); g.lineTo(gx - 44, gy - 6); g.lineTo(gx + 44, gy - 6);
      g.lineTo(gx + 12, gy - 66); g.lineTo(gx + 12, gy - 90); g.stroke();
      g.fillStyle = 'rgba(200,225,255,0.5)';
      g.beginPath(); g.moveTo(gx - 28, gy - 36); g.lineTo(gx + 28, gy - 36); g.lineTo(gx + 43, gy - 8); g.lineTo(gx - 43, gy - 8); g.closePath(); g.fill();
      text(g, 'mixture', gx, gy + 24, 12, DIM, 'center');
    }
    if (age >= 0 && age < 1.2) {
      var a = (1 - age / 1.2) * pw, r = (25 + 90 * pw) * (0.25 + 0.75 * Math.min(1, age / 0.5));
      if (age < 0.15) { g.fillStyle = 'rgba(255,255,255,0.95)'; g.beginPath(); g.arc(gx, gy - 60, r * 0.8, 0, 2 * Math.PI); g.fill(); }
      g.fillStyle = rgb(col, 0.8 * a); g.beginPath(); g.arc(gx, gy - 60, r, 0, 2 * Math.PI); g.fill();
      g.fillStyle = rgb(mix(col, WHITE, 0.6), 0.9 * a); g.beginPath(); g.arc(gx, gy - 60, r * 0.55, 0, 2 * Math.PI); g.fill();
      g.strokeStyle = rgb(mix(col, WHITE, 0.4), a); g.lineWidth = 3;
      for (i = 0; i < 14; i++) {
        var an = i * 2 * Math.PI / 14 + rnd(i) * 0.3;
        line(g, gx + Math.cos(an) * r, gy - 60 + Math.sin(an) * r, gx + Math.cos(an) * r * 1.35, gy - 60 + Math.sin(an) * r * 1.35, rgb(col, a), 3);
      }
      text(g, 'BANG!', gx, 60, 30, ACCENT, 'center', true);
    } else if (age >= 1.2 && p.smoke !== false) {
      var f = clamp(1 - (age - 1.2) / 3.3, 0, 1);
      for (i = 0; i < 8; i++) {
        var up = clamp((age - 1.2) * 0.25 + rnd(i + 2) * 0.15, 0, 1);
        g.fillStyle = 'rgba(140,140,140,' + (0.4 * f).toFixed(3) + ')';
        g.beginPath(); g.arc(gx + (rnd(i + 9) - 0.5) * 70 + 14 * Math.sin(t + i), gy - 40 - up * 200, 18 + 26 * up, 0, 2 * Math.PI); g.fill();
      }
      text(g, 'smoke', gx + 90, 120, 12, DIM, 'left');
    }
    U.board(g, 580, 140, 110, 0, O);
    text(g, age < 0 ? 'ready' : age < 1.2 ? 'bang, buzz, flash' : 'smoke clears', 580, 215, 14, age < 0 ? DIM : ACCENT, 'center', true);
    text(g, 'power ' + fx(pw * 100, 0) + ' %', 580, 238, 12, DIM, 'center');
    U.hint(g, W, H, age < 0 ? 'Set it off (pulse the gate) and hold the board: it buzzes with the bang' : 'The board flashes and buzzes with the explosion');
  };

  // -------------------------------------------------------------------- fizz
  K.fizz = function (g, W, H, s, t, O) {
    var p = s.p || {}, rate = clamp(num(p.rate, 12), 1, 60), on = !!s.on, col = hx(p.color), i;
    var bx = 190, by = 80, bw = 170, bh = 210;
    text(g, 'GAS BEING PRODUCED', 275, 30, 12, DIM, 'center', true);
    U.beaker(g, bx, by, bw, bh, { color: col, level: 0.66, t: t });
    if (on) {
      bubblesAt(g, bx + 3, by + bh - 8, bw - 6, bh * 0.66, Math.round(4 + rate * 0.6), 0.5 + rate / 50, t, 5);
      for (i = 0; i < 7; i++) {                          // bubbles popping at the surface
        var ph = (t * 2.5 + rnd(i + 20)) % 1;
        g.strokeStyle = 'rgba(255,255,255,' + (0.8 * (1 - ph)).toFixed(2) + ')'; g.lineWidth = 1.5;
        g.beginPath(); g.arc(bx + 14 + rnd(i + 30) * (bw - 28), by + bh - (bh - 8) * 0.66 - 4, 3 + 5 * ph, Math.PI, 2 * Math.PI); g.stroke();
      }
    }
    text(g, on ? fx(rate, 0) + ' bubbles per second' : 'no reaction yet', bx + bw / 2, by + bh + 24, 15, on ? INK : DIM, 'center', true);
    U.board(g, 560, 130, 110, 0, O);
    text(g, on ? 'sparkles and clicks' : 'dark', 560, 205, 13, on ? ACCENT : DIM, 'center');
    U.hint(g, W, H, on ? 'The liquid fizzes: feel the clicks and the sparkle on the board' : 'Start the reaction (turn the gate on) to make it fizz');
  };

  // ------------------------------------------------------------ color_change
  K.color_change = function (g, W, H, s, t, O) {
    var p = s.p || {}, on = !!s.on, sudden = p.mode === 'sudden', from = hx(p.color_from), to = hx(p.color_to);
    var tm = num(rd(O, 'Reaction time'), 0);
    var total = sudden ? num(p.delay_s, 5) : num(p.seconds, 6), k = on ? clamp(tm / Math.max(0.1, total), 0, 1) : 0, i;
    var col = sudden ? (k >= 1 ? to : from) : mix(from, to, k);
    var bx = 170, by = 80, bw = 150, bh = 200;
    text(g, sudden ? 'CLOCK REACTION' : 'GRADUAL COLOUR CHANGE', bx + bw / 2, 30, 12, DIM, 'center', true);
    U.beaker(g, bx, by, bw, bh, { color: col, level: 0.68, t: t });
    if (on) {                                           // gentle swirl
      g.strokeStyle = 'rgba(255,255,255,0.25)'; g.lineWidth = 2;
      for (i = 0; i < 3; i++) {
        g.beginPath(); g.arc(bx + bw / 2, by + bh * 0.62, 20 + i * 14, t * 2 + i, t * 2 + i + 2); g.stroke();
      }
    }
    if (sudden && on && k >= 1) text(g, 'SUDDEN!', bx + bw / 2, 56, 18, ACCENT, 'center', true);
    swatch(g, 400, 100, from, 'start');
    swatch(g, 400, 126, to, 'end');
    // progress toward the change
    var px = 400, py = 190, pw = 260;
    text(g, sudden ? 'waiting for the colour to flip' : 'how far the change has gone', px, py - 14, 12, DIM, 'left');
    g.fillStyle = '#0b0d10'; g.fillRect(px, py, pw, 16);
    g.fillStyle = rgb(col); g.fillRect(px, py, pw * k, 16);
    g.strokeStyle = GLASS; g.lineWidth = 2; g.strokeRect(px, py, pw, 16);
    text(g, on ? fx(tm, 1) + ' s of ' + fx(total, 1) + ' s' : 'gate is off: colour reset', px, py + 34, 14, on ? INK : DIM, 'left', true);
    U.board(g, 530, 290, 70, 0, O);
    U.hint(g, W, H, on ? (sudden ? 'Watch the clock: nothing happens, then the colour flips at once' : 'Watch the colour slowly change') :
                         'Start the reaction (turn the gate on) and watch the colour');
  };

  // ------------------------------------------------------------- equilibrium
  K.equilibrium = function (g, W, H, s, t, O) {
    var p = s.p || {}, T = num(rd(O, 'Temperature'), 25), pos = clamp(num(rd(O, 'Equilibrium position'), 0), 0, 100) / 100;
    var col = mix(hx(p.color_cold), hx(p.color_hot), pos), i;
    var bathCol = mix([60, 130, 220], [255, 110, 40], pos);
    text(g, 'WATER BATH', 215, 30, 12, DIM, 'center', true);
    U.beaker(g, 90, 80, 250, 210, { color: bathCol, level: 0.6, t: t, bubbles: pos > 0.7 ? 0.4 : 0 });
    // sealed tube in the bath
    var tx = 180, ty = 60, tw = 70, th = 190;
    g.fillStyle = rgb(col, 0.95); g.fillRect(tx + 2, ty + 20, tw - 4, th - 22);
    g.strokeStyle = GLASS; g.lineWidth = 3;
    g.beginPath(); g.moveTo(tx, ty); g.lineTo(tx, ty + th - 20); g.quadraticCurveTo(tx, ty + th, tx + tw / 2, ty + th);
    g.quadraticCurveTo(tx + tw, ty + th, tx + tw, ty + th - 20); g.lineTo(tx + tw, ty); g.stroke();
    thermometer(g, 305, 70, 130, clamp((T - num(p.t_low, 0) + 20) / ((num(p.t_high, 60) - num(p.t_low, 0)) + 40), 0, 1), [255, 60, 40], null, null);
    text(g, fx(T, 0) + ' °C', 215, 318, 18, INK, 'center', true);
    // molecules: pairs on the cold side, singles on the hot side
    var N = 10, nHot = Math.round(pos * N), mx = 450, my = 90, mw = 220, mh = 150;
    g.fillStyle = 'rgba(255,255,255,0.03)'; g.fillRect(mx, my, mw, mh);
    g.strokeStyle = LINE; g.lineWidth = 1.5; g.strokeRect(mx, my, mw, mh);
    for (i = 0; i < N; i++) {
      var cx = mx + 25 + (i % 5) * 42 + 6 * Math.sin(t * 2 + i), cy = my + 38 + Math.floor(i / 5) * 70 + 6 * Math.cos(t * 2.3 + i);
      if (i < nHot) {
        g.fillStyle = rgb(hx(p.color_hot)); g.beginPath(); g.arc(cx - 7, cy, 8, 0, 2 * Math.PI); g.fill();
        g.beginPath(); g.arc(cx + 9, cy + 5, 8, 0, 2 * Math.PI); g.fill();
      } else {
        g.fillStyle = rgb(hx(p.color_cold)); g.beginPath(); g.arc(cx - 6, cy, 8, 0, 2 * Math.PI); g.fill();
        g.beginPath(); g.arc(cx + 6, cy, 8, 0, 2 * Math.PI); g.fill();
        line(g, cx - 6, cy, cx + 6, cy, '#10141a', 3);
      }
    }
    swatch(g, mx, my + mh + 22, hx(p.color_cold), 'cold form (joined)');
    swatch(g, mx + 130, my + mh + 22, hx(p.color_hot), 'hot form (split)');
    text(g, fx(pos * 100, 0) + '% toward the hot form', mx + mw / 2, my + mh + 52, 14, INK, 'center', true);
    U.board(g, 560, 340, 56, 0, O);
    U.hint(g, W, H, 'Turn the knob: hotter shifts the colour toward the hot form, colder shifts it back');
  };

  // --------------------------------------------------------- state_of_matter
  K.state_of_matter = function (g, W, H, s, t, O) {
    var p = s.p || {}, T = num(rd(O, 'Temperature'), num(p.start_c, -20)), phase = rd(O, 'State') || 'solid';
    var col = hx(p.color), i;
    var lo = Math.min(num(p.start_c, -20), num(p.melt_c, 0) - 30), hi = Math.max(num(p.boil_c, 100) + 40, lo + 50);
    var bx = 130, by = 66, bw = 190, bh = 186, ph = phase === 'solid' ? 0 : phase === 'liquid' ? 1 : 2;
    text(g, 'PARTICLES IN THE BEAKER', bx + bw / 2, 30, 12, DIM, 'center', true);
    burner(g, bx + bw / 2, 372, clamp((T - lo) / (hi - lo), 0.04, 1) * 0.35, t, [255, 90, 20], [255, 200, 60], 16);
    line(g, bx - 10, by + bh + 12, bx + bw + 10, by + bh + 12, GLASS, 3);
    U.beaker(g, bx, by, bw, bh, { color: ph === 1 ? mix([20, 30, 45], col, 0.18) : null, level: 0.62, t: t, glow: 0 });
    var n = 30, heat = clamp((T - lo) / (hi - lo), 0, 1);
    g.fillStyle = rgb(col);
    for (i = 0; i < n; i++) {
      var x, y;
      if (ph === 0) {                                   // lattice, vibrating in place
        x = bx + 30 + (i % 6) * 26 + 2.5 * heat * Math.sin(t * 20 + i * 2); y = by + bh - 24 - Math.floor(i / 6) * 24 + 2.5 * heat * Math.cos(t * 17 + i);
      } else if (ph === 1) {                            // close together, sliding past
        x = bx + 30 + (i % 6) * 26 + 10 * Math.sin(t * 2.2 + i * 1.7) + 6 * Math.sin(t * 5 + i);
        y = by + bh - 20 - Math.floor(i / 6) * 22 - 4 * Math.abs(Math.sin(t * 1.5 + i)) + 4 * Math.cos(t * 3 + i * 2);
      } else {                                          // far apart, fast, bouncing off the walls
        var sx = 1.4 + rnd(i) * 1.2, sy = 1.2 + rnd(i + 50) * 1.4;
        var u = (rnd(i + 9) * 2 + t * sx * 0.55) % 2, v = (rnd(i + 19) * 2 + t * sy * 0.5) % 2;
        x = bx + 10 + (u > 1 ? 2 - u : u) * (bw - 20); y = by + 14 + (v > 1 ? 2 - v : v) * (bh - 28);
      }
      g.beginPath(); g.arc(x, y, 7, 0, 2 * Math.PI); g.fill();
    }
    text(g, phase.toUpperCase(), bx + bw / 2, 48, 20, ACCENT, 'center', true);
    // thermometer with the melting and boiling points
    var tx = 400, tt = 60, thh = 230;
    thermometer(g, tx, tt, thh, (T - lo) / (hi - lo), [255, 60, 40], null, null);
    function mark(v, label) {
      var yy = tt + thh - thh * clamp((v - lo) / (hi - lo), 0, 1);
      line(g, tx - 14, yy, tx + 14, yy, DIM, 2);
      text(g, label + ' ' + fx(v, 0) + ' °C', tx + 20, yy, 12, DIM, 'left');
    }
    mark(num(p.melt_c, 0), 'melts'); mark(num(p.boil_c, 100), 'boils');
    var ty = tt + thh - thh * clamp((T - lo) / (hi - lo), 0, 1);
    g.fillStyle = ACCENT; g.beginPath(); g.moveTo(tx - 8, ty); g.lineTo(tx - 22, ty - 7); g.lineTo(tx - 22, ty + 7); g.closePath(); g.fill();
    text(g, fx(T, 0) + ' °C', tx, tt + thh + 36, 18, INK, 'center', true);
    U.board(g, 600, 120, 100, 0, O);
    text(g, ph === 0 ? 'fixed in place' : ph === 1 ? 'sliding past each other' : 'flying apart', 600, 190, 13, DIM, 'center');
    U.hint(g, W, H, 'Turn the knob to turn the burner up or down: watch the particles change state');
  };

  // --------------------------------------------------------------- diffusion
  K.diffusion = function (g, W, H, s, t, O) {
    var p = s.p || {}, st = s.st || {}, x = clamp(num(st.x, 0), 0, 1.6), on = !!s.on, col = hx(p.color), i;
    var bx = 70, by = 70, bw = 330, bh = 230, pct = clamp(num(rd(O, 'Spread'), x * 100), 0, 100);
    text(g, 'DIFFUSION IN WATER', bx + bw / 2, 30, 12, DIM, 'center', true);
    U.beaker(g, bx, by, bw, bh, { color: [150, 200, 235], level: 0.92, t: t });
    var ox = bx + 14, oy = by + bh - 14, reach = x * 1.6 * Math.sqrt(bw * bw + bh * bh) * 0.5 + 3;
    if (on || x > 0) {
      for (i = 0; i < 70; i++) {                         // particles scattered within the reach
        var rr = Math.sqrt(rnd(i + 1)) * reach, an = rnd(i + 80) * Math.PI / 2;
        var px = ox + Math.cos(an) * rr + 4 * Math.sin(t * 3 + i), py = oy - Math.sin(an) * rr + 4 * Math.cos(t * 2.6 + i * 1.3);
        px = clamp(px, bx + 6, bx + bw - 6); py = clamp(py, by + 20, by + bh - 6);
        g.fillStyle = rgb(col, 0.55); g.beginPath(); g.arc(px, py, 8, 0, 2 * Math.PI); g.fill();
      }
    }
    g.fillStyle = rgb(col); g.fillRect(ox - 8, oy - 8, 16, 16);                       // the crystal
    text(g, 'crystal', ox + 14, oy - 22, 11, INK, 'left');
    text(g, 'spread ' + fx(pct, 0) + ' %', bx + bw / 2, by + bh + 28, 18, INK, 'center', true);
    g.fillStyle = '#0b0d10'; g.fillRect(bx, by + bh + 42, bw, 10);
    g.fillStyle = rgb(col); g.fillRect(bx, by + bh + 42, bw * pct / 100, 10);
    U.board(g, 560, 120, 110, 0, O);
    text(g, 'colour spreads from one corner', 560, 190, 12, DIM, 'center');
    if (p.temp_source === 'knob') text(g, fx(num(rd(O, 'Temperature'), 25), 0) + ' °C: hotter spreads faster', 560, 210, 12, INK, 'center');
    U.hint(g, W, H, !on ? 'Start the diffusion (turn the gate on)' : p.temp_source === 'knob' ? 'Turn the knob to warm the water: it spreads faster' : 'Watch the particles spread out from the crystal');
  };

  // ------------------------------------------------------------ gas_pressure
  K.gas_pressure = function (g, W, H, s, t, O) {
    var p = s.p || {}, v = clamp(num(rd(O, 'Volume'), 100) / 100, 0.2, 1), P = num(rd(O, 'Pressure'), 1 / v), i;
    var cx0 = 70, cy = 150, ch = 110, cl = 360, col = hx(p.color);
    var px = cx0 + cl * v;                               // the piston
    text(g, 'CYLINDER AND PISTON', cx0 + cl / 2, 30, 12, DIM, 'center', true);
    g.fillStyle = 'rgba(255,255,255,0.04)'; g.fillRect(cx0, cy, cl, ch);
    g.strokeStyle = GLASS; g.lineWidth = 4;
    g.beginPath(); g.moveTo(cx0 + cl + 20, cy); g.lineTo(cx0, cy); g.lineTo(cx0, cy + ch); g.lineTo(cx0 + cl + 20, cy + ch); g.stroke();
    g.fillStyle = '#556070'; g.fillRect(px - 8, cy + 3, 12, ch - 6);
    line(g, px + 4, cy + ch / 2, px + 70, cy + ch / 2, GLASS, 5);
    g.fillStyle = '#3a4350'; g.fillRect(px + 70, cy + 20, 14, ch - 40);                // the hand or book
    text(g, 'hand', px + 77, cy + ch + 12, 11, DIM, 'center');
    // particles bouncing inside the volume; faster hits as it shrinks
    var n = 18, hit = 0;
    for (i = 0; i < n; i++) {
      var sx = 1.1 + rnd(i) * 1.0, sy = 0.9 + rnd(i + 40) * 1.2, width = px - 8 - cx0 - 14, hh = ch - 20;
      var u = (rnd(i + 9) * 2 + t * sx * 0.9) % 2, w = (rnd(i + 19) * 2 + t * sy * 0.8) % 2;
      var xx = cx0 + 8 + (u > 1 ? 2 - u : u) * width, yy = cy + 10 + (w > 1 ? 2 - w : w) * hh;
      g.fillStyle = rgb(col); g.beginPath(); g.arc(xx, yy, 5, 0, 2 * Math.PI); g.fill();
      if (xx > px - 8 - 16) hit++;
    }
    // volume dimension line
    var dy = cy + ch + 34;
    line(g, cx0, dy, px - 8, dy, DIM, 2); line(g, cx0, dy - 6, cx0, dy + 6, DIM, 2); line(g, px - 8, dy - 6, px - 8, dy + 6, DIM, 2);
    text(g, 'volume V = ' + fx(v * 100, 0) + ' %', (cx0 + px - 8) / 2, dy + 16, 13, INK, 'center', true);
    // pressure gauge on the end wall
    U.gauge(g, 160, 100, 36, clamp((P - 3) / 2, -1, 1), 'P = ' + fx(P, 2) + ' atm', ACCENT);
    line(g, 160, 100, 160, cy, GLASS, 3);
    // the board looks at the hand through the distance sensor
    U.board(g, 560, 200, 100, 0, O);
    var dm = I_dist(s);
    text(g, dm == null ? 'nothing in front' : 'hand ' + fx(dm / 10, 0) + ' cm away', 560, 268, 13, dm == null ? DIM : INK, 'center');
    if (p.volume_source !== 'knob') U.arrow(g, 500, 200, px + 90, 200, 'rgba(255,179,0,0.5)', 2);
    text(g, 'P x V = ' + fx(num(rd(O, 'P x V'), P * v), 2), 560, 100, 14, INK, 'center', true);
    text(g, 'smaller volume: more hits, higher pressure', 560, 124, 11, DIM, 'center');
    U.hint(g, W, H, p.volume_source === 'knob' ? 'Turn the knob to push the piston in' : 'Move your hand toward the board to push the piston in; pull away to let it out');
  };
  function I_dist(s) { return s && s.I && s.I.dist != null && isFinite(s.I.dist) ? s.I.dist : null; }

  // ---------------------------------------------------------------- half_life
  var HIST = { st: null, pts: [], last: -1 };
  K.half_life = function (g, W, H, s, t, O) {
    var p = s.p || {}, st = s.st || {}, alive = st.alive || [1, 1, 1, 1, 1, 1, 1, 1, 1], col = hx(p.color), i;
    var T = Math.max(0.5, num(p.half_life_s, 5)), tm = num(rd(O, 'Time'), 0), n = num(rd(O, 'Nuclei left'), 9);
    if (HIST.st !== st || tm < HIST.last) { HIST.st = st; HIST.pts = []; HIST.last = -1; }
    if (tm - HIST.last >= 0.1 || HIST.last < 0) { HIST.pts.push([tm, n]); HIST.last = tm; if (HIST.pts.length > 1500) HIST.pts.shift(); }
    text(g, 'NINE NUCLEI', 140, 30, 12, DIM, 'center', true);
    for (i = 0; i < 9; i++) {
      var cx = 60 + (i % 3) * 80, cy = 80 + Math.floor(i / 3) * 70, on = alive[i];
      if (on) {
        g.fillStyle = rgb(col, 0.2 + 0.1 * Math.sin(t * 4 + i)); g.beginPath(); g.arc(cx, cy, 30, 0, 2 * Math.PI); g.fill();
        g.fillStyle = rgb(col); g.beginPath(); g.arc(cx, cy, 22, 0, 2 * Math.PI); g.fill();
        text(g, '+', cx, cy, 20, '#10141a', 'center', true);
      } else {
        g.fillStyle = '#242a33'; g.beginPath(); g.arc(cx, cy, 22, 0, 2 * Math.PI); g.fill();
        g.strokeStyle = LINE; g.lineWidth = 2; g.stroke();
        text(g, 'x', cx, cy, 16, LINE, 'center', true);
      }
    }
    U.board(g, 140, 322, 56, 0, O);
    text(g, 'same nine on the board', 230, 322, 11, DIM, 'left');
    // N against time
    var gx = 360, gy = 56, gw = 320, gh = 220, tmax = Math.max(4 * T, tm * 1.1, 4);
    axes(g, gx, gy, gw, gh, tmax, 9, 'time (s)', 'nuclei left, N', 4, 9);
    g.strokeStyle = 'rgba(255,179,0,0.5)'; g.lineWidth = 2; g.beginPath();                    // the expected curve
    for (i = 0; i <= 60; i++) {
      var tt = tmax * i / 60, xx = gx + gw * i / 60, yy = gy + gh - gh * 9 * Math.pow(0.5, tt / T) / 9;
      if (i === 0) g.moveTo(xx, yy); else g.lineTo(xx, yy);
    }
    g.stroke();
    g.strokeStyle = rgb(col); g.lineWidth = 3; g.beginPath();
    var pts = HIST.pts;
    for (i = 0; i < pts.length; i++) {
      var px = gx + gw * clamp(pts[i][0] / tmax, 0, 1), py = gy + gh - gh * pts[i][1] / 9;
      if (i === 0) g.moveTo(px, py); else g.lineTo(px, py);
    }
    g.stroke();
    if (pts.length) { var lp = pts[pts.length - 1]; g.fillStyle = INK; g.beginPath(); g.arc(gx + gw * clamp(lp[0] / tmax, 0, 1), gy + gh - gh * lp[1] / 9, 5, 0, 2 * Math.PI); g.fill(); }
    var hx2 = gx + gw * clamp(T / tmax, 0, 1);
    line(g, hx2, gy + gh, hx2, gy + gh - gh * 4.5 / 9, DIM, 1.5);
    text(g, 'half-life ' + fx(T, 1) + ' s', hx2 + 6, gy + gh - 12, 11, DIM, 'left');
    text(g, 'N = ' + fx(n, 0) + ' of 9     t = ' + fx(tm, 1) + ' s', gx + gw / 2, gy + gh + 46, 15, INK, 'center', true);
    text(g, 'orange line: expected 9 x (1/2)^(t / half-life)', gx + gw / 2, gy + gh + 66, 11, DIM, 'center');
    U.hint(g, W, H, n <= 0 ? 'All decayed: press button ' + num(p.restart_button, 1) + ' to start again' : 'Listen for the clicks: each one is a nucleus decaying. Button ' + num(p.restart_button, 1) + ' restarts');
  };

  // ------------------------------------------------------------ specific_heat
  var HEAT = {
    water: ['Water', 4200, 100, [90, 160, 230]], oil: ['Oil', 2000, 300, [215, 175, 60]], sand: ['Sand', 800, 300, [215, 185, 115]],
    alcohol: ['Alcohol', 2400, 78, [190, 215, 225]], iron: ['Iron', 450, 300, [140, 146, 156]], copper: ['Copper', 390, 300, [205, 125, 75]]
  };
  K.specific_heat = function (g, W, H, s, t, O) {
    var p = s.p || {}, st = s.st || {}, on = !!s.on, i, j;
    var sub = [HEAT[p.substance_a] || HEAT.water, HEAT[p.substance_b] || HEAT.oil], names = [sub[0][0], sub[1][0]];
    if (names[0] === names[1]) { names[0] += ' A'; names[1] += ' B'; }
    var T = st.T || [num(p.start_c, 20), num(p.start_c, 20)], boil = st.boil || [false, false];
    var cxs = [130, 330], by = 90, bw = 120, bh = 150, lo = 0, hi = 110;
    text(g, 'TWO IDENTICAL HEATERS', 230, 28, 12, DIM, 'center', true);
    for (j = 0; j < 2; j++) {
      var cx = cxs[j], base = sub[j][3], tc = mix(base, heatCol(T[j] / 100), 0.35);
      burner(g, cx, 372, on ? 0.35 : 0, t, [255, 90, 20], [255, 200, 60], 16);
      line(g, cx - 70, by + bh + 12, cx + 70, by + bh + 12, GLASS, 3);
      U.beaker(g, cx - bw / 2, by, bw, bh, { color: tc, level: 0.6, t: t, bubbles: boil[j] ? 1 : 0 });
      text(g, names[j], cx, by - 18, 15, INK, 'center', true);
      text(g, 'c = ' + sub[j][1] + ' J/(kg K)', cx, by - 2, 11, DIM, 'center');
      thermometer(g, cx + bw / 2 + 28, by + 20, 120, (T[j] - lo) / (hi - lo), heatCol(T[j] / 100), null, null);
      text(g, fx(T[j], 1) + ' °C', cx + bw / 2 + 28, by + bh + 36, 14, INK, 'center', true);
      if (boil[j]) text(g, 'boiling: stays at ' + sub[j][2] + ' °C', cx, by + bh + 58, 12, '#ff8a65', 'center');
    }
    // the board's left and right columns show the two temperatures
    U.board(g, 580, 120, 100, 0, O);
    text(g, 'left column: ' + names[0], 580, 186, 11, DIM, 'center');
    text(g, 'right column: ' + names[1], 580, 202, 11, DIM, 'center');
    text(g, 'heaters ' + (on ? 'on' : 'off'), 580, 236, 15, on ? ACCENT : DIM, 'center', true);
    text(g, fx(num(rd(O, 'Heating time'), 0), 1) + ' s', 580, 262, 14, INK, 'center');
    text(g, 'Q = Pt = ' + fx(num(rd(O, 'Heat given to each Q = Pt'), 0), 0) + ' J each', 580, 284, 12, DIM, 'center');
    text(g, fx(num(p.mass_g, 100), 0) + ' g each, ' + fx(num(p.power_w, 100), 0) + ' W', 580, 304, 12, DIM, 'center');
    U.hint(g, W, H, on ? 'Same heat, same mass: the smaller specific heat warms faster. Press button ' + num(p.reset_button, 3) + ' to cool both' :
                         'Press button 1 to switch the heaters on');
  };
})(typeof window !== 'undefined' ? window : globalThis);
