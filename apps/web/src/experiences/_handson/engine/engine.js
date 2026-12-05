/* Lab effect engine.
 *
 * Pure logic, no DOM: tick(inputs, time) -> one output frame. The page feeds it
 * from the board (or the on-screen simulator) and sends the frame back out.
 * Every effect id in catalog.py has an entry in `impl` below.
 *
 * Plain script (no modules) so tests can load it into a bare JS context.
 */
(function (root) {
  'use strict';

  var G = 9.81, VSOUND = 343;
  var BAR = [6, 7, 8, 3, 4, 5, 0, 1, 2];           // bar fills bottom row first
  var WHITE = [255, 255, 255];

  function clamp(x, a, b) { return x < a ? a : x > b ? b : x; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function over(x, top) { return top > 0 ? clamp(x / top, 0, 1) : 0; }       // x as a share of a scale's top; nothing if the scale has none
  function hex(s) {
    if (Array.isArray(s)) return s;
    var m = /^#?([0-9a-f]{6})$/i.exec(String(s == null ? '' : s).trim());
    if (!m) return [255, 255, 255];
    var n = parseInt(m[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function mix(a, b, t) {
    t = clamp(t, 0, 1);
    return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
  }
  function scale(c, k) { return [c[0] * k, c[1] * k, c[2] * k]; }
  function hsv(h, s, v) {
    h = ((h % 360) + 360) % 360;
    var c = v * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = v - c, r = 0, g = 0, b = 0;
    if (h < 60) { r = c; g = x; } else if (h < 120) { r = x; g = c; }
    else if (h < 180) { g = c; b = x; } else if (h < 240) { g = x; b = c; }
    else if (h < 300) { r = x; b = c; } else { r = c; b = x; }
    return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
  }
  function heatColor(t) { return hsv(240 - 240 * clamp(t, 0, 1), 1, 1); }   // blue .. red
  function stops(table, x) {                         // [[x, '#hex'], ...] piecewise
    if (x <= table[0][0]) return hex(table[0][1]);
    for (var i = 1; i < table.length; i++) {
      if (x <= table[i][0]) {
        var a = table[i - 1], b = table[i];
        return mix(hex(a[1]), hex(b[1]), (x - a[0]) / (b[0] - a[0]));
      }
    }
    return hex(table[table.length - 1][1]);
  }
  function poisson(lambda) {
    if (!(lambda > 0)) return 0;
    if (lambda > 30) return Math.round(lambda);
    var l = Math.exp(-lambda), k = 0, p = 1;
    do { k++; p *= Math.random(); } while (p > l && k < 60);
    return k - 1;
  }

  var ELEMENTS = {
    Na: ['#ffc400', '#ff9100'], K: ['#c58cff', '#f0c2ff'], Cu: ['#1de9b6', '#00e676'],
    Li: ['#ff1744', '#ff5a7a'], Ca: ['#ff6d00', '#ff3d00'], Sr: ['#ff0000', '#ff4d4d'],
    Ba: ['#b2ff59', '#eeff41'], B: ['#69f0ae', '#00e676']
  };
  var CLEAR = '#55606a';                             // "colourless" on an LED: dim grey
  var IND = {
    universal: [[0, '#d50000'], [2, '#ff3d00'], [4, '#ff9100'], [6, '#ffea00'], [7, '#00c853'],
                [8, '#00bfa5'], [10, '#2962ff'], [12, '#304ffe'], [14, '#6200ea']],
    litmus: [[4.5, '#e53935'], [6.4, '#8e24aa'], [8.3, '#1e40ff']],
    phenolphthalein: [[8.2, CLEAR], [10, '#ff2d95']],
    methyl_orange: [[3.1, '#ff1744'], [4.4, '#ffd600']],
    bromothymol_blue: [[6, '#ffd600'], [6.8, '#00c853'], [7.6, '#2962ff']],
    red_cabbage: [[1, '#e53935'], [4, '#d81b60'], [7, '#7b1fa2'], [9, '#1e40ff'], [11, '#00c853'], [13, '#ffd600']]
  };
  function indicatorColor(name, ph) { return stops(IND[name] || IND.universal, ph); }

  // ------------------------------------------------------------ output frame
  function Out() {
    this.px = [];
    for (var i = 0; i < 9; i++) this.px.push([0, 0, 0]);
    this.vib = 0;            // 0..1, buzz
    this.spin = 0;           // -1..1, plain rotation
    this.tone = null;        // {f, vol}: sustained this frame
    this.tone2 = null;       // second tone, laptop only
    this.clicks = 0;
    this.noise = 0;          // 0..1
    this.beeps = [];         // one-shots: {f, ms}
    this.sfx = [];           // sound effects: {name, level, size} (lab.ts LabSound); a one-shot each time it plays
    this.reads = [];         // {label, value, unit, digits}
    this.plots = {};
    this.ring = null;
    this.btn = [null, null, null];   // lights of button 1, 2 and 3 (3 = the knob's ring)
    this.scene = null;               // {kind, ...}: what web/scenes.js draws; the first effect to ask wins
    this.lcd = null;                 // {title, big, note, color, level}: the board's small screen as text
    this.pic = null;                 // {kind, fields, lines}: a picture for the board's small screen (web/boardscreen.js)
    this.events = [];                // [{name, fields}]: one-shot events the board's picture animates
    this.msg = null;
    this.errors = [];
  }
  Out.prototype.add = function (i, c, k) {
    if (i < 0 || i > 8) return;
    if (k == null) k = 1;
    var p = this.px[i];
    p[0] += c[0] * k; p[1] += c[1] * k; p[2] += c[2] * k;
  };
  Out.prototype.fill = function (c, k) { for (var i = 0; i < 9; i++) this.add(i, c, k); };
  Out.prototype.bar = function (frac, c, k) {
    var n = clamp(frac, 0, 1) * 9;
    for (var i = 0; i < 9; i++) {
      var a = clamp(n - i, 0, 1);
      if (a > 0) this.add(BAR[i], c, a * (k == null ? 1 : k));
    }
  };
  Out.prototype.sing = function (f, vol) {
    if (vol == null) vol = 0.5;
    if (!this.tone || vol >= this.tone.vol) this.tone = { f: clamp(f, 30, 6000), vol: clamp(vol, 0, 1) };
  };
  Out.prototype.beep = function (f, ms) { if (this.beeps.length < 4) this.beeps.push({ f: f, ms: ms || 80 }); };
  Out.prototype.buzz = function (x) { if (x > this.vib) this.vib = clamp(x, 0, 1); };
  Out.prototype.hiss = function (x) { if (x > this.noise) this.noise = clamp(x, 0, 1); };
  // A sound effect of the board's speaker (firmware/labbase `s` token): level and size 0..1, by default 1 and 0.5.
  // drip, splash, pop, clink, thud and whoosh play once per call; the others sound while they are called each frame.
  Out.prototype.sound = function (name, level, size) {
    if (this.sfx.length < 8) this.sfx.push({ name: name, level: clamp(level == null ? 1 : level, 0, 1), size: clamp(size == null ? 0.5 : size, 0, 1) });
  };
  // Where a readout's number comes from: measured (a sensor or the microphone), calculated (a formula of
  // measured or chosen values and true constants), simulated (a model of a virtual object) or set (chosen
  // by the student or the plan). A missing or unknown kind is kept as given so the tests can catch it.
  Out.prototype.read = function (label, value, unit, digits, kind) {
    this.reads.push({ label: label, value: value, unit: unit || '', digits: digits == null ? 1 : digits, kind: kind });
  };
  // The kind of a value taken from a 'source' parameter: the knob and a fixed value are chosen, a sensor measures.
  function srcKind(name, sensorKind) { return name === 'knob' || name === 'fixed' ? 'set' : sensorKind; }
  // A readout with an uncertainty: the uncertainty is rounded to one significant figure and the value
  // is written to the same decimal, so the digits shown are the digits known.
  Out.prototype.readSpread = function (label, value, unit, err, kind) {
    var e = Number(err.toPrecision(1)), digits = Math.max(0, -Math.floor(Math.log10(e)));
    this.reads.push({ label: label, value: value, unit: unit || '', digits: digits, kind: kind, err: e });
  };
  // One word instead of a number for a reading at the end of the sensor's scale (kind stays what the sensor is).
  Out.prototype.readClipped = function (label, limitText, kind) {
    this.reads.push({ label: label, value: 'clipped: off the sensor\'s ' + limitText + ' scale', unit: '', digits: null, kind: kind });
  };
  Out.prototype.plot = function (name, value) { if (isFinite(value)) this.plots[name] = value; };
  // The whole experiment as the page draws it. One picture at a time: the first effect wins.
  Out.prototype.show = function (kind, state) {
    if (this.scene) return;
    state = state || {}; state.kind = kind; this.scene = state;
  };
  // The board's small screen: a vessel (colour, level 0..1) and three short lines.
  Out.prototype.screen = function (title, big, note, color, level) {
    if (this.lcd) return;
    this.lcd = { title: title || '', big: big == null ? '' : String(big), note: note || '', color: color || [0, 0, 0],
                 level: clamp(level == null ? 0 : level, 0, 1) };
  };

  // A picture on the board's small screen instead of the text: kind is a letter (V = vessel), fields the
  // state its drawer reads (numbers, booleans, [r, g, b] colours, a-z words; every engine constant the
  // picture needs travels here), lines up to two {kind: 'm'|'c'|'s'|'u', text}. The first effect wins.
  Out.prototype.picture = function (kind, fields, lines) {
    if (this.pic) return;
    this.pic = { kind: kind, fields: fields || {}, lines: lines || [] };
  };
  // A one-shot event for the board's picture (drops from a knob click...). Kept in order.
  Out.prototype.event = function (name, fields) { this.events.push({ name: name, fields: fields || {} }); };

  // -------------------------------------------------------------- helpers
  // The motion sensor's published scale (Atech SDK docs for the ICM-40608 module: accelerometer saturates at
  // +/-2 g, gyroscope at +/-250 deg/s; documented, not measured here). A reading is "at the rail" when it is
  // within one step of the firmware's printed telemetry (%.3f g, %.1f deg/s) of the limit.
  var IMU = { ACCEL_G: 2, GYRO_DPS: 250, ACCEL_STEP: 0.001, GYRO_STEP: 0.1 };
  // The distance sensor's published range, mm (the VL53L5CX; catalog.py HARDWARE). The full scale of any LED bar of a distance.
  var DIST_MIN_MM = 20, DIST_MAX_MM = 4000;
  var DOPPLER_MAX_MS = 150;                          // the speed the Doppler effect clamps at, m/s
  function median(a) {
    var b = a.slice().sort(function (x, y) { return x - y; }), n = b.length;
    return n % 2 ? b[(n - 1) / 2] : (b[n / 2 - 1] + b[n / 2]) / 2;
  }
  // Mean period with its uncertainty from a list of cycle times. A cycle far from the others is dropped:
  // far = more than 3 robust standard deviations (1.4826 x the median absolute deviation, the Hampel rule)
  // from the median. The robust spread is never taken smaller than the timing step `res` allows: a cycle
  // is two crossings, each known only to one step, so its length is uncertain by res / sqrt(6) at least.
  // No result until three cycles remain: that is the fewest from which a spread and an outlier can be told.
  // The uncertainty of the mean is the standard error, sd / sqrt(n), and at least the same step limit on the
  // mean of n cycles (res / (n sqrt(6))).
  function periodStat(Ts, res) {
    if (!Ts || Ts.length < 3) return null;
    var m = median(Ts), mad = median(Ts.map(function (x) { return Math.abs(x - m); }));
    var scale = Math.max(1.4826 * mad, res / Math.sqrt(6));
    var keep = Ts.filter(function (x) { return Math.abs(x - m) <= 3 * scale; }), n = keep.length;
    if (n < 3) return null;
    var mean = keep.reduce(function (a, x) { return a + x; }, 0) / n;
    var ss = keep.reduce(function (a, x) { return a + (x - mean) * (x - mean); }, 0);
    return { mean: mean, err: Math.max(Math.sqrt(ss / (n - 1) / n), res / (n * Math.sqrt(6))), n: n };
  }
  var RANGES = {
    knob: [0, 20], distance: [30, 500], tilt: [0, 90], mic: [0, 100],
    shake: [0, 1], spin: [0, 360], time: [0, 10]
  };
  function sourceValue(F, name) {
    var I = F.I;
    switch (name) {
      case 'knob': return I.knob;
      case 'distance': return I.dist == null ? 4000 : I.dist;
      case 'tilt': return I.tilt;
      case 'mic': return I.mic * 100;
      case 'shake': return I.adev;
      case 'spin': return I.gyro;
      case 'time': return F.g.since;
      default: return 1;
    }
  }
  function norm(F, name, lo, hi) {
    if (name === 'fixed' || !RANGES[name]) return 1;
    if (lo == null) { lo = RANGES[name][0]; hi = RANGES[name][1]; }
    if (hi === lo) return 0;
    return clamp((sourceValue(F, name) - lo) / (hi - lo), 0, 1);
  }
  // Temperature from a "knob | fixed" parameter: the knob is the burner.
  function tempFrom(F, src, base, step) {
    return src === 'knob' ? base + F.I.knob * step : base;
  }
  // n random pixels light up and fade. `cells`: where (default all 9).
  function flashPixels(F, n, c, cells) {
    var st = F.st, i;
    if (!st.sp) { st.sp = []; for (i = 0; i < 9; i++) st.sp.push(0); }
    for (i = 0; i < n; i++) st.sp[cells ? cells[Math.floor(Math.random() * cells.length)] : Math.floor(Math.random() * 9)] = 1;
    for (i = 0; i < 9; i++) {
      if (st.sp[i] > 0.01) F.O.add(i, c, st.sp[i]);
      st.sp[i] *= Math.exp(-F.dt * 7);
    }
  }
  // Random bright pixels that fade: returns how many were born this frame. `cells`: where (default all 9).
  function sparkle(F, rate, c, cells) {
    var n = poisson(rate * F.dt);
    flashPixels(F, n, c, cells);
    return n;
  }
  // Each new bubble bursts at the surface: a small pop (at most three a frame, as the clicks were).
  function pops(O, n) { for (var i = 0; i < Math.min(n, 3); i++) O.sound('pop', 1, 0); }
  function flicker(F, period) {
    var st = F.st;
    if (!st.fl || F.t - st.flT > period) {
      st.flT = F.t; st.fl = []; st.fw = [];
      for (var i = 0; i < 9; i++) { st.fl.push(Math.random()); st.fw.push(Math.random()); }
    }
  }
  function renderFx(F, type, age, col) {
    var O = F.O, a, s, i, k;
    switch (type) {
      case 'fizz':
        O.fill(col, 0.6);
        pops(O, sparkle(F, age < 6 ? 14 : 3, WHITE));
        break;
      case 'precipitate':
        k = clamp(age / 4, 0, 1);
        for (i = 0; i < 9; i++) {
          var row = Math.floor(i / 3);
          O.add(i, col, row === 2 ? 1 : row === 1 ? 1 - 0.6 * k : 1 - 0.92 * k);
        }
        break;
      case 'flash':
        O.fill(col, 1);
        O.fill(WHITE, clamp(1 - age / 0.5, 0, 1));
        break;
      case 'explode':
        if (age < 1.2) {
          a = 1 - age / 1.2;
          O.fill(WHITE, a); O.fill([255, 110, 0], a * 0.8); O.hiss(a); O.buzz(a);
        } else {
          s = clamp(1 - (age - 1.2) / 3, 0, 1);
          O.fill([70, 70, 70], s * (0.5 + 0.5 * Math.random()));
          O.fill(col, 1 - s);
        }
        break;
      case 'heat':
        O.fill(col, 0.8);
        O.fill([255, 40, 0], 0.35 * (0.5 + 0.5 * Math.sin(age * 6)) * clamp(1 - age / 10, 0.2, 1));
        O.buzz(0.15 * clamp(1 - age / 8, 0, 1));
        break;
      case 'cool':
        O.fill(col, 0.8);
        O.fill([0, 90, 255], 0.35 * (0.5 + 0.5 * Math.sin(age * 3)));
        break;
      case 'smoke':
        s = clamp(1 - age / 4, 0, 1);
        O.fill(col, 1 - s * 0.7);
        O.fill([80, 80, 80], s * (0.4 + 0.6 * Math.random()));
        break;
      case 'glow':
        O.fill(col, 0.55 + 0.45 * Math.sin(age * 2.5));
        break;
      default:
        O.fill(col, 1);
    }
  }

  // --------------------------------------------------------------- effects
  var impl = {};

  impl.flame = function (F) {
    var p = F.p, st = F.st, I = F.I, O = F.O, i;
    if (!F.g.on) { st.out = false; return; }
    var pair = ELEMENTS[p.element];
    var c1 = pair ? hex(pair[0]) : hex(p.color1), c2 = pair ? hex(pair[1]) : hex(p.color2);
    if (F.lab.flame && F.t < F.lab.flame.until) { c1 = F.lab.flame.c; c2 = mix(c1, WHITE, 0.35); }
    var k = p.intensity_source === 'fixed' ? 1 : clamp(0.15 + 0.85 * norm(F, p.intensity_source), 0, 1);
    if (p.blow_out) {
      if (!st.out && I.mic > 0.6) { st.out = true; st.outAt = F.t; F.say('The flame was blown out', 3); }
      else if (st.out && (I.press[1] || I.press[2] || I.press[3])) st.out = false;
    }
    if (st.out) {
      O.fill([60, 60, 60], clamp(1 - (F.t - st.outAt) / 3, 0, 1) * Math.random());
      O.read('Flame', 'out', '', null, 'simulated');
      return;
    }
    flicker(F, 0.07);
    for (i = 0; i < 9; i++) {
      var base = [0.35, 0.7, 1][Math.floor(i / 3)];
      O.add(i, mix(c1, c2, st.fw[i]), k * base * (0.45 + 0.55 * st.fl[i]));
    }
    if (p.crackle) O.sound('crackle', k);
    O.read('Flame size', k * 100, '%', 0, 'simulated');
    if (pair) O.read('Element', p.element, '', null, 'simulated');
  };

  // The board is a small beaker. A button fills it with that button's reagent; shaking
  // dissolves crystals; tilting pours it into the big beaker drawn on the page, where
  // the plan's reactions happen. Shaking hard with nothing in hand washes the big beaker out.
  // The small beaker is a real one: a 100 mL low-form (Griffin) beaker, 50 mm across and 70 mm high
  // (ISO 3819 / DIN 12331, outer sizes; the glass's thickness is not taken off). Full means its 100 mL,
  // so the liquid stands HAND.full of the way up.
  var HAND = { w: 50, h: 70, ml: 100 };
  HAND.full = HAND.ml * 1000 / (Math.PI * HAND.w * HAND.w / 4 * HAND.h);
  // The most a straight-walled vessel w wide and h high keeps when tipped by `deg` degrees, as a share of
  // its height filled upright. Seen from the side (as the board draws it) the liquid's area is conserved.
  // While the surface meets both walls it passes through the middle at the upright height, so it reaches
  // the lip when tan(deg) = 2 h (1 - l) / w; once it meets the base the liquid is a triangle of legs h and
  // h / tan(deg), area h^2 / (2 tan(deg)) = l h w, so tan(deg) = h / (2 l w) (slab approximation below
  // half full; a round beaker differs). The two meet at l = 1/2, tan(deg) = h / w. Tipped past level
  // everything is over the lip.
  function keptFill(w, h, deg) {
    if (deg >= 90) return 0;
    var t = Math.tan(deg * Math.PI / 180);
    if (!(t > 0)) return 1;
    return t * w <= h ? 1 - t * w / (2 * h) : h / (2 * w * t);
  }
  // Pouring over the lip is flow over a weir: the flow goes as the head, the height of the surface above
  // the lip, to the power 1.5 (the weir equation of hydraulics, Q = C b h^(3/2)). The head is taken as
  // proportional to the share of a full beaker that stands over the lip (a thin layer over the lip whose
  // width does not change with it). Past level (90 degrees and more) nothing holds the liquid back and no
  // weir describes it: it falls out at the full rate. POUR_SECS sets that rate, a model value (not
  // measured): a full beaker all over the lip pours at a rate that would empty it in POUR_SECS.
  var POUR_SECS = 2.5;
  function pourShare(level, deg) {                    // the stream, as a share of the full rate
    var above = Math.max(0, level - keptFill(HAND.w, HAND.h, deg) / HAND.full);
    if (!(above > 0)) return 0;
    return deg >= 90 ? 1 : Math.pow(above, 1.5);
  }
  var IS_IN = 0.25;                                   // share of a small beaker that counts as "added"
  impl.reagents = function (F) {
    var lab = F.lab, st = F.st, O = F.O, I = F.I, p = F.p;
    var rs = F.plan.reagents || [], rx = F.plan.reactions || [], base = hex(p.base_color);
    if (!st.init) { st.init = true; st.col = base; st.match = -1; st.fx = null; st.idle = 0; st.wash = 0; }
    function reset() {
      lab.added = []; lab.poured = {}; lab.hand = null; lab.resetReq = false;
      st.match = -1; st.fx = null; st.wash = 0;
    }
    if (lab.resetReq) { reset(); F.say('Big beaker washed out', 2); }
    // A shake swings through rest twice a cycle, so hold the level for a moment.
    st.shk = Math.max(clamp((I.adev - 0.15) / 0.6, 0, 1), (st.shk || 0) * Math.exp(-F.dt * 5));
    var hand = lab.hand, shaking = st.shk;

    // 1. a button picks a reagent up (a flame is applied at once)
    rs.forEach(function (r) {
      if (!I.press[r.button]) return;
      if (r.form === 'flame') {
        if (lab.added.indexOf(r.button) < 0) lab.added.push(r.button);
        F.say(r.name + '!', 2); O.beep(990, 60);
        return;
      }
      hand = lab.hand = { button: r.button, name: r.name, color: hex(r.color), form: r.form || 'liquid',
                          level: 1, mixed: r.form === 'powder' ? 0 : 1 };
      F.say(r.form === 'powder' ? r.name + ': shake to dissolve' : r.name + ': tilt to pour', 3);
      O.beep(660, 60);
    });

    // 2. shaking dissolves crystals
    var ready = hand && (hand.form !== 'powder' || hand.mixed >= 1);
    if (hand && hand.form === 'powder' && hand.mixed < 1 && shaking > 0.1) {
      hand.mixed = Math.min(1, hand.mixed + F.dt * (0.4 + shaking));
      if (Math.random() < 0.5) O.sound('clink', clamp(shaking, 0, 1), 0);   // crystals rattling in the glass
      if (hand.mixed >= 1) { F.say(hand.name + ' dissolved: tilt to pour', 3); O.beep(880, 80); }
    }

    // 3. tilting pours what stands over the lip (in full small beakers: `kept` is what stays in at this tilt),
    // at the weir's rate (pourShare).
    var rate = 0, kept = keptFill(HAND.w, HAND.h, I.tilt) / HAND.full;
    if (hand && hand.level > 0 && ready) {
      // the tilt is only meaningful while the board is not being shaken
      var above = Math.max(0, hand.level - kept);
      rate = shaking > 0.05 ? 0 : pourShare(hand.level, I.tilt);
      if (rate > 0) {
        var out = Math.min(above, rate * F.dt / POUR_SECS);
        hand.level -= out;
        lab.poured[hand.button] = (lab.poured[hand.button] || 0) + out;
        if (lab.poured[hand.button] >= IS_IN && lab.added.indexOf(hand.button) < 0) {
          lab.added.push(hand.button);
          F.say('Added: ' + hand.name, 2.5);
        }
        O.sound('pour', rate);
        if (hand.level <= 0.001) { hand.level = 0; O.beep(520, 60); }
      }
    } else if (hand && hand.level > 0 && !ready && shaking < 0.05 && hand.level > kept) {
      F.say('Crystals do not pour: shake to dissolve first', 1.5);
    }
    if (hand && hand.level <= 0) { st.idle += F.dt; if (st.idle > 1.5) { lab.hand = hand = null; st.idle = 0; } } else st.idle = 0;

    // 4. hard shaking with an empty hand washes the big beaker out
    var total = 0;
    Object.keys(lab.poured).forEach(function (k) { total += lab.poured[k]; });
    if (p.reset_by === 'shake' && !hand && (total > 0 || lab.added.length) && shaking > 0.6) {
      st.wash += F.dt;
      if (st.wash > 0.4) { reset(); total = 0; F.say('Big beaker washed out', 2); O.beep(330, 120); }
    } else st.wash = Math.max(0, st.wash - F.dt);

    // 5. what the big beaker holds, and which reaction that is
    var best = -1, size = 0;
    rx.forEach(function (q, i) {
      if (q.needs.length > 0 && q.needs.length >= size &&
          q.needs.every(function (n) { return lab.added.indexOf(n) >= 0; })) { best = i; size = q.needs.length; }
    });
    var target = base;
    if (best >= 0) target = hex(rx[best].color);
    else if (total > 0) {
      var sum = [0, 0, 0], n = 0;
      rs.forEach(function (r) {
        var q = lab.poured[r.button] || 0, c = hex(r.color);
        sum[0] += c[0] * q; sum[1] += c[1] * q; sum[2] += c[2] * q; n += q;
      });
      if (n) target = mix(base, scale(sum, 1 / n), clamp(n * 1.5, 0, 0.85));
    }
    if (best !== st.match) {
      st.match = best;
      st.fx = best >= 0 ? { type: rx[best].fx, t0: F.t } : null;
      if (best >= 0 && rx[best].note) F.say(rx[best].note, 7);
      if (best >= 0 && rx[best].fx === 'flash') O.beep(1200, 80);
      if (best >= 0 && rx[best].fx === 'explode') O.sound('whoosh');
    }
    st.col = mix(st.col, target, 1 - Math.exp(-F.dt * 3 / Math.max(0.05, p.mix_time_s)));
    var fxType = st.fx ? st.fx.type : 'none', fxAge = st.fx ? F.t - st.fx.t0 : 0;

    // 6. feedback on the board: while the small beaker holds something, the bottom two rows of lights
    // are its level and the top row is the big beaker; otherwise all nine are the big beaker's reaction
    // (an explosion takes all nine at once either way).
    var boom = fxType === 'explode' && fxAge < 4.2;
    if (hand && hand.level > 0 && !boom) {
      var hc = hand.form === 'powder' ? mix([120, 150, 170], hand.color, 0.15 + 0.85 * hand.mixed) : hand.color;
      var nb = clamp(hand.level, 0, 1) * 6;
      for (var b = 0; b < 6; b++) { var part = clamp(nb - b, 0, 1); if (part > 0) O.add(BAR[b], hc, part * 0.9); }
      for (b = 0; b < 3; b++) O.add(b, st.col);
      if (hand.form === 'powder' && hand.mixed < 1) sparkle(F, 2 + 10 * shaking, WHITE);
      else if (fxType === 'fizz') sparkle(F, fxAge < 6 ? 14 : 3, WHITE, [0, 1, 2]);
      if (shaking > 0.1) O.buzz(0.15 + 0.25 * shaking);
      if (rate > 0) O.buzz(0.12);
      O.screen(hand.name, rate > 0 ? 'POUR' : !ready ? 'SHAKE' : Math.round(hand.level * 100) + '%',
               rate > 0 ? 'pouring into beaker' : !ready ? 'dissolve the crystals' : 'tilt to pour', hc, hand.level);
    } else {
      renderFx(F, fxType, fxAge, st.col);
      O.screen('Big beaker', lab.added.length ? lab.added.length + ' in' : 'EMPTY',
               best >= 0 && rx[best].note ? rx[best].note : 'press a button to pick', st.col, clamp(0.15 + total * 0.25, 0, 0.95));
    }
    rs.forEach(function (r) {
      O.btn[r.button - 1] = scale(hex(r.color), hand && hand.button === r.button ? 1 : 0.3);
    });
    var names = rs.filter(function (r) { return lab.added.indexOf(r.button) >= 0; }).map(function (r) { return r.name; });
    O.read('In your hand', hand ? hand.name : '(nothing)', '', null, 'set');
    O.read('In the big beaker', names.length ? names.join(' + ') : '(empty)', '', null, 'simulated');
    O.show('pour', {
      shelf: rs.map(function (r) { return { button: r.button, name: r.name, color: hex(r.color), form: r.form || 'liquid' }; }),
      hand: hand ? { button: hand.button, name: hand.name, color: hand.color, form: hand.form, level: hand.level, mixed: hand.mixed } : null,
      tilt: I.tilt, pouring: rate, shaking: shaking,
      beaker: { color: st.col, level: clamp(0.15 + total * 0.25, 0, 0.95), fx: fxType, age: fxAge },
      note: best >= 0 ? rx[best].note : '',
      hint: !hand ? 'Press a button to pick a reagent up' : !ready ? 'Shake the board to dissolve the crystals'
          : hand.level > 0 ? 'Tilt the board to pour into the big beaker' : ''
    });
    // The board's screen: the beaker in the hand (tipped by the board's own tilt, its liquid level by the
    // area rule above) over the big beaker, in the page's colours. The board draws the stream only while
    // sg is set and its own tilt puts the surface over the lip; the amounts poured are the engine's.
    var powder = hand && hand.form === 'powder';
    O.picture('V', {
      m: 'r', ha: HAND.w / HAND.h,
      hl: hand ? clamp(hand.level, 0, 1) * HAND.full : 0,
      hc: !hand ? null : powder ? mix([190, 215, 235], hand.color, 0.15 + 0.85 * hand.mixed) : hand.color,
      hm: hand ? hand.form : null,
      hn: hand && hand.form === 'lumps' ? Math.ceil(6 * hand.level) : null,
      hg: powder ? 1 - hand.mixed : null,
      gc: powder ? mix(hand.color, [0, 0, 0], 0.35) : null,
      sg: !!(hand && ready && hand.level > 0 && shaking <= 0.05),
      bc: st.col, bl: clamp(0.15 + total * 0.25, 0, 0.95), fx: fxType
    }, [hand ? { kind: 'u', text: hand.name } : { kind: 'u', text: 'press a button to pick' }]);
  };

  impl.ph_indicator = function (F) {
    var p = F.p, st = F.st, I = F.I, O = F.O;
    if (st.ph == null) st.ph = p.start_ph;
    if (p.source === 'knob') st.ph = p.start_ph + I.knob * p.step;
    else {
      if (I.press[1]) st.ph -= p.step;
      if (I.press[2]) st.ph += p.step;
      if (I.press[3]) st.ph = p.start_ph;
      O.btn[0] = [255, 40, 40]; O.btn[1] = [40, 80, 255]; O.btn[2] = [120, 120, 120];
    }
    st.ph = clamp(st.ph, 0, 14);
    var c = indicatorColor(p.indicator, st.ph);
    O.fill(c, 1);
    O.read('pH', st.ph, '', 1, 'simulated');
    O.read('Solution is', st.ph < 6.5 ? 'acidic' : st.ph > 7.5 ? 'basic' : 'neutral', '', null, 'simulated');
    O.plot('pH', st.ph);
  };

  // The board is the burette. Tilting opens the tap (a little: drop by drop; more: a stream),
  // and each knob click adds a measured amount. Titrant lands in one spot, where the indicator
  // flashes its colour until a swirl (a shake) mixes it in; near the endpoint that colour stays.
  var DROP_ML = 0.05;                                 // one drop from a burette
  var BURETTE_ML = 50;
  // Your tilt turns the tap: a set mapping, not physics. No flow up to TAP_FROM degrees, fully open
  // TAP_SPAN degrees further, the flow going as the square so a slight tilt gives single drops.
  var TAP_FROM = 20, TAP_SPAN = 60;
  // Drops or a stream at the burette's tip: the dripping-to-jetting transition of Clanet & Lasheras,
  // "Transition from dripping to jetting", J. Fluid Mech. 383 (1999) 307-326. Water leaving a tube of inner
  // diameter Di at the mean speed v = Q / (pi Di^2 / 4) jets once the Weber number We = rho v^2 Di / sigma
  // passes We_c = 4 (Bo_o / Bo) [1 + K Bo Bo_o - ((1 + K Bo Bo_o)^2 - 1)^(1/2)]^2, with the Bond numbers
  // Bo = (rho g Di^2 / (2 sigma))^(1/2) of the inner and Bo_o of the outer diameter, K = 0.37 for water into
  // air. The formula is as later papers quote it; the paper itself was not read here, so the exact form
  // is not checked. Going back from a jet to drops happens at a lower flow (hysteresis): not modelled.
  // Water's density and surface tension at 20 C: 998 kg/m^3 and 0.0728 N/m (published tables).
  var WATER_RHO = 998, WATER_SIGMA = 0.0728, JET_K = 0.37;
  function jetFlow(p) {                               // mL/s at which the tip stops dripping and jets
    var di = p.tip_inner_mm / 1000, d0 = Math.max(p.tip_outer_mm, p.tip_inner_mm) / 1000;
    var cap = Math.sqrt(WATER_RHO * G / (2 * WATER_SIGMA)), bo = di * cap, boo = d0 * cap, x = JET_K * bo * boo;
    var wec = 4 * boo / bo * Math.pow(1 + x - Math.sqrt((1 + x) * (1 + x) - 1), 2);
    return Math.sqrt(wec * WATER_SIGMA / (WATER_RHO * di)) * Math.PI * di * di / 4 * 1e6;
  }
  function titrationPh(p, v) {
    var nA = p.analyte_molar * p.analyte_ml, nT = p.titrant_molar * v, total = p.analyte_ml + v;
    var excess = (nA - nT) / total, ph;               // mol/L of analyte left (negative: titrant in excess)
    if (Math.abs(excess) < 1e-7) ph = 7;
    else if (excess > 0) ph = -Math.log(excess) / Math.LN10;
    else ph = 14 + Math.log(-excess) / Math.LN10;
    if (p.analyte === 'base') ph = 14 - ph;
    return clamp(ph, 0, 14);
  }
  function sameColor(a, b) { return a[0] === b[0] && a[1] === b[1] && a[2] === b[2]; }
  // The colour change a pupil stops at, from the indicator's own stops. An indicator marks the endpoint
  // when its whole change spans fewer pH units than the jump one drop either side of equivalence makes,
  // and the flask starts on a flat side of it. Then the endpoint is: from colourless, the first tint; to
  // colourless, the colour gone; from one colour to another, the middle of the change, where the two
  // colours are equal (pH = pKIn). Otherwise (universal: it changes all the way) the endpoint is the
  // first titrant past equivalence.
  function titrationEnd(p, veq) {
    var T = IND[p.indicator] || IND.universal, up = p.analyte !== 'base', ph0 = titrationPh(p, 0);
    var near = up ? T[0] : T[T.length - 1], far = up ? T[T.length - 1] : T[0];
    var jump = Math.abs(titrationPh(p, veq + DROP_ML) - titrationPh(p, Math.max(0, veq - DROP_ML)));
    var changed = 'the colour has changed for good';
    if (Math.abs(far[0] - near[0]) >= jump || (up ? ph0 >= near[0] : ph0 <= near[0])) {
      return { reached: function (c, ph, v) { return v > veq; }, said: changed };
    }
    var from = hex(near[1]), to = hex(far[1]), clear = hex(CLEAR), mid = (near[0] + far[0]) / 2;
    if (sameColor(from, clear)) return { reached: function (c) { return !sameColor(c, from); }, said: 'the colour stays' };
    if (sameColor(to, clear)) return { reached: function (c) { return sameColor(c, to); }, said: 'the colour is gone for good' };
    return { reached: function (c, ph) { return up ? ph > mid : ph < mid; }, said: changed };
  }
  impl.titration = function (F) {
    var p = F.p, st = F.st, I = F.I, O = F.O;
    if (st.zero == null || I.press[3]) {
      st.zero = I.knob; st.max = 0; st.tilted = 0; st.drops = 0; st.dropAcc = 0; st.local = 0;
      st.done = false; st.lastAdd = -1e9; st.judged = false; st.verdict = null;
    }
    // a swirl: hold the shake level for a moment, it passes through rest twice a cycle
    st.swirl = Math.max(clamp((I.adev - 0.15) / 0.6, 0, 1), (st.swirl || 0) * Math.exp(-F.dt * 5));
    var flow = 0, before = st.max * p.ml_per_click + st.tilted;
    if (p.tilt_ml_per_s > 0 && st.swirl < 0.05) {
      var k = clamp((I.tilt - TAP_FROM) / TAP_SPAN, 0, 1);
      flow = p.tilt_ml_per_s * k * k;                 // square: a slight tilt gives single drops
      flow = Math.min(flow, Math.max(0, BURETTE_ML - before) / F.dt);
      st.tilted += flow * F.dt;
    }
    // a burette cannot take titrant back, and holds 50 mL
    var clicked = st.max;
    st.max = clamp(I.knob - st.zero, st.max, Math.max(st.max, Math.floor((BURETTE_ML - st.tilted) / p.ml_per_click)));
    clicked = (st.max - clicked) * p.ml_per_click;
    // a knob click lets its measured amount out at once: a burst of drops, as fast as the tip still drips
    var jet = jetFlow(p);
    if (clicked > 0) O.event('drop', { n: Math.round(clicked / DROP_ML), r: jet / DROP_ML });
    var v = st.max * p.ml_per_click + st.tilted, added = v - before;
    if (v >= BURETTE_ML - 1e-9 && I.tilt > TAP_FROM) F.say('The burette is empty: press the knob to refill', 2);
    if (added > 0) {
      st.lastAdd = F.t;
      if (st.judged) { st.judged = false; st.verdict = null; }   // more titrant: judge the new volume
      st.dropAcc += added;
      var n = Math.floor(st.dropAcc / DROP_ML);
      if (n > 0) { st.dropAcc -= n * DROP_ML; st.drops += n; for (var dn = 0; dn < Math.min(n, 3); dn++) O.sound('drip'); O.buzz(0.12); }
      st.local = clamp(st.local + added / 0.4, 0, 1); // 0.4 mL makes a full coloured patch
    }
    // the patch fades on its own in a few seconds, at once with a swirl
    st.local *= Math.exp(-F.dt * (0.35 + 4 * st.swirl));
    var ph = titrationPh(p, v), veq = p.analyte_molar * p.analyte_ml / p.titrant_molar;
    // Where the titrant lands, the indicator shows the titrant's own pH: a strong base of c mol/L has
    // pH 14 + log10(c), a strong acid -log10(c).
    var spotPh = clamp(p.analyte === 'acid' ? 14 + Math.log10(p.titrant_molar) : -Math.log10(p.titrant_molar), 0, 14);
    var bulk = indicatorColor(p.indicator, ph), spot = indicatorColor(p.indicator, spotPh);
    var c = mix(bulk, spot, st.local * 0.9), cloud = mix(bulk, spot, st.local);
    // the lights: the flask all round, the spot where the drops land in the middle
    for (var i = 0; i < 9; i++) O.add(i, i === 4 ? cloud : bulk, 1);
    if (added > 0) O.add(1, WHITE, 0.6);              // the drop falling in at the top
    var end = titrationEnd(p, veq);
    if (!st.done && end.reached(bulk, ph, v)) {
      st.done = true; st.endSaid = end.said;
      O.beep(880, 150); O.beep(1320, 200);
      F.say('Endpoint reached at ' + v.toFixed(2) + ' mL: ' + st.endSaid, 6);
    }
    // stopped for 4 s after the endpoint: how close was it?
    if (st.done && !st.judged && F.t - st.lastAdd > 4) {
      st.judged = true;
      var over = v - veq, d = Math.abs(over), where = ' mL ' + (over < 0 ? 'before' : 'past') + ' the equivalence point';
      st.verdict = d <= 0.1 ? 'Excellent: stopped ' + d.toFixed(2) + where
        : d <= 1 ? 'Good: ' + d.toFixed(2) + where
        : over > 0 ? 'Overshot by ' + over.toFixed(1) + ' mL: start again (knob press) and slow down near the end'
        : 'Early by ' + d.toFixed(1) + ' mL: this indicator changes colour before the equivalence point';
      F.say(st.verdict, 10);
    }
    st.v = v; st.ph = ph; st.veq = veq; st.flow = flow;
    st.phDrop = v >= DROP_ML ? titrationPh(p, v - DROP_ML) : null;          // the pH one drop earlier
    st.tap = flow >= jet ? 'stream' : flow > 0 ? 'drop by drop' : 'closed';
    var nA = p.analyte_molar * p.analyte_ml, nT = p.titrant_molar * v;      // mmol
    st.ions = { left: Math.max(0, nA - nT) / nA, excess: Math.max(0, nT - nA) / nA, water: Math.min(nA, nT) / nA };
    O.read('Titrant added', v, 'mL', 2, 'simulated');
    O.read('pH', ph, '', 2, 'simulated');
    if (st.done) O.read('Expected endpoint', veq, 'mL', 1, 'simulated');
    O.read('Tap', st.tap, '', null, 'simulated');
    if (st.verdict) O.read('Result', st.verdict, '', null, 'simulated');
    O.plot('pH', ph);
    O.screen('Burette', v.toFixed(2) + 'mL', st.local > 0.3 && !st.done ? 'swirl to mix (shake)' : 'pH ' + ph.toFixed(1),
             c, clamp(1 - v / 50, 0, 1));
    // The board's screen: the burette (its column in the titrant's colour: strong acids and bases are
    // colourless), its tap turned by the board's own tilt through the same mapping, drops or a stream into
    // the flask, and the coloured spot where they land.
    O.picture('V', {
      m: 't', tc: hex(CLEAR), bc: bulk, cc: spot, cs: st.local,
      fl: (p.analyte_ml + v) / (p.analyte_ml + BURETTE_ML), bu: 1 - v / BURETTE_ML,
      ta: TAP_FROM, tb: TAP_SPAN, dr: flow / DROP_ML, sw: st.tap === 'stream', en: st.done
    }, [{ kind: 's', text: v.toFixed(2) + ' mL  pH ' + ph.toFixed(1) }, { kind: 'u', text: 'your tilt turns the tap' }]);
  };

  impl.thermo_reaction = function (F) {
    var p = F.p, O = F.O, T = p.start_c;
    if (F.g.on) {
      var s = F.g.since;
      T = p.start_c + p.delta_c * (1 - Math.exp(-s / p.rise_s)) * Math.exp(-s / p.decay_s);
    }
    var k = clamp(Math.abs(T - p.start_c) / Math.max(1, Math.abs(p.delta_c)), 0, 1);
    O.fill(p.delta_c >= 0 ? mix([40, 60, 120], [255, 40, 0], k) : mix([120, 60, 40], [0, 120, 255], k), 0.35 + 0.65 * k);
    if (p.delta_c > 0) O.buzz(0.12 * k);
    O.read('Temperature (simulated)', T, '°C', 1, 'simulated');
    O.read('Reaction', p.delta_c >= 0 ? 'exothermic' : 'endothermic', '', null, 'simulated');
    O.plot('Temperature °C', T);
  };

  impl.reaction_rate = function (F) {
    var p = F.p, st = F.st, I = F.I, O = F.O;
    if (p.catalyst_button >= 1 && I.press[p.catalyst_button]) {
      st.cat = !st.cat;
      F.say(st.cat ? 'Catalyst added' : 'Catalyst removed', 2.5);
    }
    var T = tempFrom(F, p.temp_source, p.base_temp_c, 5);
    var rate = clamp(p.base_rate * Math.pow(2, (T - 25) / 10) * (st.cat ? p.catalyst_factor : 1), 0, 400);
    O.fill(hex(p.color), 0.45);
    pops(O, sparkle(F, Math.min(rate, 80), WHITE));
    if (p.catalyst_button >= 1) O.btn[p.catalyst_button - 1] = st.cat ? [255, 200, 0] : [60, 50, 0];
    O.read('Temperature', T, '°C', 0, 'simulated');
    O.read('Reaction rate', rate, 'bubbles/s', 1, 'simulated');
    O.read('Catalyst', st.cat ? 'yes' : 'none', '', null, 'set');
    O.plot('Rate', rate);
  };

  impl.explosion = function (F) {
    var p = F.p, st = F.st, O = F.O;
    if (F.g.edge) { st.t0 = F.t; O.sound('whoosh', p.power); }
    if (st.t0 == null) return;
    var age = F.t - st.t0, a;
    if (age < 1.2) {
      a = (1 - age / 1.2) * p.power;
      O.fill(WHITE, age < 0.15 ? 1 : a * 0.6);
      O.fill(hex(p.color), a);
      O.hiss(a); O.buzz(a);
    } else if (p.smoke && age < 4.5) {
      O.fill([75, 75, 75], (1 - (age - 1.2) / 3.3) * (0.4 + 0.6 * Math.random()));
    } else st.t0 = null;
  };

  impl.fizz = function (F) {
    if (!F.g.on) return;
    F.O.fill(hex(F.p.color), 0.5);
    pops(F.O, sparkle(F, F.p.rate, WHITE));
  };

  impl.color_change = function (F) {
    var p = F.p, O = F.O, a = hex(p.color_from), b = hex(p.color_to), k = 0;
    if (F.g.on) k = p.mode === 'sudden' ? (F.g.since >= p.delay_s ? 1 : 0) : clamp(F.g.since / p.seconds, 0, 1);
    if (p.mode === 'sudden' && F.g.on && F.g.since >= p.delay_s && F.g.since - F.dt < p.delay_s) {
      O.beep(990, 120); F.say('Sudden colour change!', 3);
    }
    var c = mix(a, b, k);
    O.fill(c, 1);
    if (F.g.on) O.read('Reaction time', F.g.since, 's', 1, 'simulated');
  };

  impl.equilibrium = function (F) {
    var p = F.p, O = F.O, T = tempFrom(F, 'knob', 25, 5);
    var k = clamp((T - p.t_low) / ((p.t_high - p.t_low) || 1), 0, 1);
    var c = mix(hex(p.color_cold), hex(p.color_hot), k);
    O.fill(c, 1);
    O.read('Temperature', T, '°C', 0, 'simulated');
    O.read('Equilibrium position', k * 100, '% toward the endothermic side', 0, 'simulated');
  };

  impl.state_of_matter = function (F) {
    var p = F.p, st = F.st, O = F.O, c = hex(p.color), i;
    var T = tempFrom(F, 'knob', p.start_c, p.step_c);
    var phase = T < p.melt_c ? 0 : T < p.boil_c ? 1 : 2;
    // The LEDs are a thermometer over what the knob can reach (RANGES.knob clicks): the bulb is always lit, and each LED
    // looks like the state of matter at the temperature it stands for: steady = solid, flowing = liquid, flickering = gas.
    var lo = p.start_c, hi = p.start_c + RANGES.knob[1] * p.step_c, share = clamp((T - lo) / (hi - lo), 0, 1);
    for (i = 0; i < 9; i++) {
      var Ti = lo + (i + 0.5) / 9 * (hi - lo), on = i === 0 ? 1 : clamp(share * 9 - i, 0, 1), k;
      if (on <= 0) continue;
      if (Ti < p.melt_c) k = 0.8;
      else if (Ti < p.boil_c) k = 0.45 + 0.4 * Math.sin(F.t * 2.2 + (i % 3) * 1.1 + Math.floor(i / 3) * 0.7);
      else k = Math.random() < 0.5 ? 1 : 0.15;                 // gas: the particles jump about
      O.add(BAR[i], c, k * on);
    }
    if (st.phase != null && st.phase !== phase) {
      O.beep(phase > st.phase ? 880 : 440, 120);
      F.say(['Freezing', phase > st.phase ? 'Melting' : 'Condensing', 'Boiling'][phase], 3);
    }
    st.phase = phase;
    O.read('Temperature', T, '°C', 0, 'simulated');
    O.read('State', ['solid', 'liquid', 'gas'][phase], '', null, 'simulated');
    O.plot('Temperature °C', T);
  };

  impl.diffusion = function (F) {
    var p = F.p, st = F.st, O = F.O, c = hex(p.color), i;
    if (!F.g.on) { st.x = 0; return; }
    var T = p.temp_source === 'fixed' ? 25 : tempFrom(F, p.temp_source, 25, 5);
    st.x = (st.x || 0) + F.dt * Math.sqrt(Math.max(1, T + 273) / 298) / p.seconds * (p.temp_source === 'fixed' ? 1 : Math.pow(1.5, (T - 25) / 10));
    for (i = 0; i < 9; i++) {
      var d = (Math.floor(i / 3) + (i % 3)) / 4;       // 0 at the corner, 1 at the far one
      O.add(i, c, clamp((st.x * 1.6 - d) * 2.5, 0, 1) * (0.85 + 0.15 * Math.random()));
    }
    O.read('Spread', clamp(st.x, 0, 1) * 100, '%', 0, 'simulated');
    if (p.temp_source !== 'fixed') O.read('Temperature', T, '°C', 0, 'simulated');
  };

  // Boyle's law. The hand is the piston of a cylinder whose length is the distance to it, so the volume is
  // V = d / far_mm of the volume at far_mm, and the smallest is near_mm / far_mm: both the experiment's
  // own numbers. At one temperature P V stays the same, so P = 1 / V atm with 1 atm at far_mm.
  // The board's screen draws the gas as GAS_DOTS dots, all at one speed (the average: the temperature does
  // not change), bouncing off the walls and off the piston (web/boardscreen.js lab_draw_gas). A dot moving
  // at angle a crosses the cylinder and back in 2 L / (v |cos a|), so the piston is hit
  // v / (2 L) * sum |cos a| times a second: in a cylinder V times as long, 1 / V times as often. The clicks
  // come at that rate, from the same dots and the same geometry the screen draws.
  var GAS_DOTS = 12;                                   // a display choice: enough to see, few enough to follow one
  var GAS_CROSS = 1;                                   // dot speed in cylinder lengths (at far_mm) a second: the real
                                                       // average speed of air, about 460 m/s, slowed for the eye
  function gasAngle(i, n) { return Math.trunc(360 * (2 * i + 1) / (2 * n)); }   // whole degrees, as the drawer has them
  function gasHitRate(v) {
    for (var i = 0, s = 0; i < GAS_DOTS; i++) s += Math.abs(Math.cos(gasAngle(i, GAS_DOTS) * Math.PI / 180));
    return GAS_CROSS * s / (2 * v);
  }
  impl.gas_pressure = function (F) {
    var p = F.p, O = F.O, c = hex(p.color);
    var vmin = Math.min(1, p.near_mm / p.far_mm), knob = p.volume_source === 'knob';
    var v = knob ? clamp(1 - F.I.knob * 0.05, vmin, 1) : clamp(sourceValue(F, 'distance') / p.far_mm, vmin, 1);
    var P = 1 / v;                                     // atm, with 1 atm at full volume
    O.clicks += poisson(gasHitRate(v) * F.dt);
    // The lights: a bar from 1 atm (empty) to the highest pressure the piston can make, 1 / vmin (full).
    var k = clamp((P - 1) / ((1 / vmin - 1) || 1), 0, 1);
    O.bar(k, c);
    if (p.sound) O.sing(120 * P, 0.25);
    O.buzz(0.5 * k);
    O.read('Volume', v * 100, '%', 0, 'simulated');
    O.read('Pressure', P, 'atm', 2, 'simulated');
    O.read('P × V', P * v, '', 2, 'simulated');
    O.plot('Pressure atm', P);
    // The board's screen: the cylinder, its piston where the board's own distance puts it (the same rule,
    // near_mm and far_mm sent), or at the engine's volume when the knob is the piston.
    O.picture('P', { m: 'gas', n: GAS_DOTS, u: GAS_CROSS, nr: p.near_mm, fr: p.far_mm, v: knob ? v : null, c: c },
              [{ kind: 's', text: 'P ' + P.toFixed(2) + ' atm  V ' + Math.round(v * 100) + '%' },
               { kind: 's', text: 'dots at the average speed' }]);
  };

  impl.half_life = function (F) {
    var p = F.p, st = F.st, O = F.O, c = hex(p.color), i, n = 0;
    if (!st.alive || F.I.press[p.restart_button]) {
      st.alive = [1, 1, 1, 1, 1, 1, 1, 1, 1]; st.t0 = F.t;
    }
    var prob = 1 - Math.pow(0.5, F.dt / p.half_life_s);
    for (i = 0; i < 9; i++) {
      if (st.alive[i] && Math.random() < prob) { st.alive[i] = 0; O.clicks++; O.add(i, WHITE, 1); }
      if (st.alive[i]) { n++; O.add(i, c, 1); } else O.add(i, [30, 30, 30], 1);
    }
    O.read('Nuclei left', n, '/ 9', 0, 'simulated');
    O.read('Time', F.t - st.t0, 's', 1, 'simulated');
    O.read('Half-life', p.half_life_s, 's', 1, 'set');
    O.plot('N left', n);
  };

  var FORCE_LABEL = { magnet_repel: 'Magnetic repulsion', magnet_attract: 'Magnetic attraction', gravity: 'Gravity', electric: 'Electric force', generic: 'Force' };
  // Two magnets in the pole model (the board's screen draws it, web/boardscreen.js lab_draw_pair): each bar
  // magnet is a pole at each end, magnet_mm apart. The force between the two facing poles goes as
  // 1 / d^2 (law inverse_square), as a fraction of its value at near_mm, never above 1. It has no end:
  // far_mm is only where a linear law reaches nothing (and the far end of the screen's picture).
  var POLE_N = [255, 0, 0];                            // the north pole's light: the firmware's own magnet red
  impl.force_field = function (F) {
    var p = F.p, I = F.I, O = F.O, f = 0, magnet = p.kind === 'magnet_repel' || p.kind === 'magnet_attract';
    if (I.dist != null) {
      var d = Math.max(I.dist, p.near_mm);
      if (p.law === 'linear') f = Math.max(0, 1 - (d - p.near_mm) / ((p.far_mm - p.near_mm) || 1));
      else if (p.law === 'inverse') f = p.near_mm / d;
      else f = Math.pow(p.near_mm / d, 2);
    }
    if (!F.g.on) f = 0;
    // The lights: this board is a magnet, its facing pole north, so the grid glows in the north pole's red.
    O.fill(magnet ? POLE_N : hex(p.color), 0.06 + 0.94 * f);
    if (p.vibrate) O.buzz(f);
    if (p.sound && f > 0.02) O.sing(150 + 650 * f, 0.15 + 0.35 * f);
    O.read('Distance', I.dist == null ? 'out of range' : I.dist / 10, I.dist == null ? '' : 'cm', 1, 'measured');
    O.read(FORCE_LABEL[p.kind] || 'Force', f * 100, '%', 0, 'simulated');
    O.plot('Force %', f * 100);
    // The board's screen: the gap from its own distance sensor, the other magnet and the force from the model.
    if (magnet) O.picture('F', { m: 'pair', lk: p.kind === 'magnet_repel', ml: p.magnet_mm, fr: p.far_mm, f: f },
                          [{ kind: 's', text: 'pole model  force ' + Math.round(f * 100) + '%' },
                           { kind: 'u', text: '100% = force at ' + Math.round(p.near_mm / 10 * 10) / 10 + ' cm' }]);
  };

  impl.reaction_force = function (F) {
    var p = F.p, st = F.st, I = F.I, O = F.O;
    st.kick = (st.kick || 0) * Math.exp(-F.dt * 6);
    var near = I.dist != null && I.dist < p.contact_mm;
    if (near && !st.near && I.dv > 40) {               // just reached the wall, moving in
      st.kick = clamp(I.dv / 600 * p.sensitivity, 0.2, 1);
      st.last = I.dv;
      O.beep(180, 90);
    }
    st.near = near;
    var push = near ? clamp(1 - I.dist / p.contact_mm, 0, 1) * 0.5 : 0;   // leaning on it
    var f = Math.max(st.kick, push);
    O.fill(hex(p.color), f);
    O.buzz(f);
    O.read('Distance', I.dist == null ? 'out of range' : I.dist / 10, I.dist == null ? '' : 'cm', 1, 'measured');
    O.read('Approach speed', I.dv / 10, 'cm/s', 0, 'measured');
    O.read('Reaction force', f * 100, '%', 0, 'simulated');
    if (st.last) O.read('Last impact speed', st.last / 10, 'cm/s', 0, 'measured');
    O.plot('Reaction force %', f * 100);
  };

  impl.spring = function (F) {
    var p = F.p, I = F.I, O = F.O;
    var x = I.dist == null ? 0 : clamp(p.rest_mm - I.dist, -p.max_mm, p.max_mm) / 1000;   // m, + = compressed
    var force = p.k_n_per_m * x, k = Math.abs(x) / (p.max_mm / 1000);
    O.bar(k, x >= 0 ? [255, 40, 40] : [40, 90, 255]);
    O.buzz(k * 0.8);
    if (k > 0.03) O.sing(220 + 440 * k, 0.2 + 0.2 * k);
    O.read('Stretch x', x * 100, 'cm', 1, 'calculated');
    O.read('Force F = kx', force, 'N', 2, 'simulated');
    O.read('Elastic energy', 0.5 * p.k_n_per_m * x * x, 'J', 3, 'simulated');
    O.plot('F (N)', force);
  };

  impl.geiger = function (F) {
    var p = F.p, st = F.st, I = F.I, O = F.O;
    var rate = I.dist == null ? 0 : Math.min(p.strength * Math.pow(100 / Math.max(I.dist, 20), 2), 300);
    var shield = 'none';
    if (p.shields) {
      O.btn[0] = [70, 70, 60]; O.btn[1] = [40, 60, 90]; O.btn[2] = [50, 50, 50];
      if (I.down[3]) { rate *= 0.03; shield = 'lead'; }
      else if (I.down[2]) { rate *= 0.35; shield = 'aluminium'; }
      else if (I.down[1]) { rate *= 0.85; shield = 'paper'; }
    }
    rate += p.background;
    var n = poisson(rate * F.dt);
    if (n) { O.clicks += Math.min(n, 4); st.flash = 1; }              // st.flash: the page's drawing of the detector reads it
    st.flash = (st.flash || 0) * Math.exp(-F.dt * 14);
    flashPixels(F, n, [40, 255, 80]);                                  // the LEDs: one random pixel per count
    st.cps = st.cps == null ? rate : lerp(st.cps, n / F.dt, 0.05);
    O.read('Count rate', st.cps, 'counts/s', 1, 'simulated');
    O.read('Distance', I.dist == null ? 'out of range' : I.dist / 10, I.dist == null ? '' : 'cm', 1, 'measured');
    if (p.shields) O.read('Shield', shield, '', null, 'set');
    O.plot('Count rate', st.cps);
  };

  impl.doppler = function (F) {
    var p = F.p, I = F.I, O = F.O;
    var v = clamp(I.dv / 1000 * p.exaggeration, -DOPPLER_MAX_MS, DOPPLER_MAX_MS);          // m/s toward the wall, exaggerated
    var f = p.base_hz * VSOUND / (VSOUND - v);
    O.sing(f, 0.4);
    var k = v / DOPPLER_MAX_MS;
    O.fill(k >= 0 ? mix([120, 120, 120], [40, 80, 255], k) : mix([120, 120, 120], [255, 50, 30], -k), 0.8);
    O.read('Real speed', I.dv / 10, 'cm/s', 0, 'measured');
    O.read('Pitch heard', f, 'Hz', 0, 'simulated');
    O.read('Motion', v > 2 ? 'approaching → pitch rises' : v < -2 ? 'moving away → pitch falls' : 'still', '', null, 'simulated');
    O.plot('Frequency Hz', f);
  };

  impl.sonar = function (F) {
    var p = F.p, st = F.st, I = F.I, O = F.O;
    if (I.dist == null || I.dist > p.max_mm) {
      O.read('Distance', 'no target', '', null, 'measured');
      return;
    }
    var k = clamp(I.dist / p.max_mm, 0, 1), gap = 0.07 + 0.9 * k;
    if (st.next == null || F.t >= st.next) { st.next = F.t + gap; O.beep(1400 - 800 * k, 45); st.ping = 1; }
    st.ping = (st.ping || 0) * Math.exp(-F.dt * 10);
    O.bar(1 - k, mix([0, 255, 90], [255, 40, 0], 1 - k), 0.4 + 0.6 * st.ping);
    O.read('Distance', I.dist / 10, 'cm', 1, 'measured');
    O.read('Echo time (sound)', 2 * I.dist / 1000 / VSOUND * 1000, 'ms', 2, 'calculated');
    O.plot('Distance cm', I.dist / 10);
  };

  impl.motion_graph = function (F) {
    var p = F.p, I = F.I, O = F.O;
    if (I.dist == null) { O.read('Distance', 'out of range', '', null, 'measured'); return; }
    // Over the sensor's whole range, nearer = more LEDs. Blue = coming nearer, red = going away (as the Doppler picture).
    O.bar(1 - clamp(I.dist / DIST_MAX_MM, 0, 1), I.dv > 0 ? [40, 80, 255] : I.dv < 0 ? [255, 50, 30] : [0, 200, 255]);
    O.read('Distance', I.dist / 10, 'cm', 1, 'measured');
    O.read('Speed', -I.dv / 10, 'cm/s', 0, 'measured');            // + = moving away, as in a textbook x-t graph
    if (p.show !== 'velocity') O.plot('Distance cm', I.dist / 10);
    if (p.show !== 'distance') O.plot('Speed cm/s', -I.dv / 10);
  };

  // ---------------------------------------------------------- depth picture
  // Colour of a zone from how near it is: k = 0 the farthest of the picture, 1 the nearest.
  // Nearer is brighter, on the light grid and on the page.
  var DEPTH = [[0, '#17245a'], [0.35, '#5b3a9e'], [0.6, '#d0407a'], [0.8, '#ff8a3d'], [1, '#ffe066']];
  function depthColor(k) { return stops(DEPTH, clamp(k, 0, 1)); }
  // What stands in front of the wall, from the zones' own distances: sort the readings and
  // take the widest gap between neighbours. It separates a near group from the wall behind only
  // if it is wider than the spread of each group; a flat wall's readings spread a little and
  // leave no such gap. With several things at several distances the widest gap may fall
  // between two of them, and then no group is clean: nothing is counted.
  // Returns {near: [zone indexes nearer than the wall], wall: nearest wall reading (mm) or null}.
  function depthSplit(Z) {
    var idx = [], i, n, best = -1, gap = 0;
    for (i = 0; i < Z.length; i++) if (Z[i] != null) idx.push(i);
    idx.sort(function (a, b) { return Z[a] - Z[b]; });
    n = idx.length;
    for (i = 0; i + 1 < n; i++) {
      if (Z[idx[i + 1]] - Z[idx[i]] > gap) { gap = Z[idx[i + 1]] - Z[idx[i]]; best = i; }
    }
    if (best < 0) return { near: [], wall: n ? Z[idx[0]] : null };
    var nearSpread = Z[idx[best]] - Z[idx[0]], wallSpread = Z[idx[n - 1]] - Z[idx[best + 1]];
    if (!(gap > nearSpread && gap > wallSpread)) return { near: [], wall: Z[idx[0]] };
    return { near: idx.slice(0, best + 1), wall: Z[idx[best + 1]] };
  }

  impl.depth_image = function (F) {
    var I = F.I, O = F.O, Z = I.zones, i;
    if (!Z) {
      O.read('Nearest zone', 'no depth picture yet', '', null, 'measured');
      O.screen('Depth picture', '--', 'waiting for the board');
      O.show('depth_image', { zones: null });
      return;
    }
    var lo = null, hi = null, none = 0;
    for (i = 0; i < 64; i++) {
      if (Z[i] == null) { none++; continue; }
      if (lo == null || Z[i] < lo) lo = Z[i];
      if (hi == null || Z[i] > hi) hi = Z[i];
    }
    var split = depthSplit(Z);
    function k(d) { return hi > lo ? (hi - d) / (hi - lo) : 1; }
    // The light grid: the picture shrunk to 3 x 3, each pixel the nearest zone of its block
    // (8 zones a side do not split evenly in 3: blocks of 3, 3 and 2 zones).
    for (var cell = 0; cell < 9; cell++) {
      var best = null;
      for (i = 0; i < 64; i++) {
        if (Z[i] == null || Math.floor(Math.floor(i / 8) * 3 / 8) * 3 + Math.floor((i % 8) * 3 / 8) !== cell) continue;
        if (best == null || Z[i] < best) best = Z[i];
      }
      O.add(cell, best == null ? [50, 50, 50] : depthColor(k(best)), 1);   // grey: no reading in the block
    }
    O.read('Nearest zone', lo == null ? 'no reading' : lo, lo == null ? '' : 'mm', 0, 'measured');
    O.read('Zones with no reading', none, '/ 64', 0, 'measured');
    O.read('Zones nearer than the wall', split.near.length, '/ 64', 0, 'calculated');
    if (lo != null) O.plot('Nearest zone mm', lo);
    O.screen('Nearest zone', lo == null ? '--' : Math.round(lo) + 'mm',
             lo == null ? 'no reading anywhere' : split.near.length + ' zones in front', depthColor(1), split.near.length / 64);
    O.show('depth_image', { zones: Z, lo: lo, hi: hi, none: none, near: split.near, wall: split.wall, sim: I.zonesSim });
  };

  var SLOPE_GAIN = 14, SLOPE_DAMP = 3;               // the ball's model: acceleration per unit sin(angle), and drag per unit friction
  impl.tilt_ball = function (F) {
    var p = F.p, st = F.st, I = F.I, O = F.O, c = hex(p.color);
    if (st.x == null) { st.x = 1; st.y = 1; st.vx = 0; st.vy = 0; }
    var ax = Math.sin(I.roll * Math.PI / 180), ay = Math.sin(I.pitch * Math.PI / 180);
    st.vx += (ax * SLOPE_GAIN - st.vx * p.friction * SLOPE_DAMP) * F.dt;
    st.vy += (ay * SLOPE_GAIN - st.vy * p.friction * SLOPE_DAMP) * F.dt;
    st.x += st.vx * F.dt; st.y += st.vy * F.dt;
    // A wall hit buzzes in proportion to the speed over the model's own top speed: the speed it approaches on a vertical
    // slope, gain / (damping * friction) (a friction of 0 has no top speed: nothing to scale by, no buzz).
    function hit(v) { st.hit = Math.max(st.hit || 0, over(Math.abs(v) * SLOPE_DAMP * p.friction, SLOPE_GAIN)); }
    st.hit = (st.hit || 0) * Math.exp(-F.dt * 8);
    // The ball knocks on the wall as loud as the buzz is strong (a friction of 0 has no scale: full loudness).
    function knock(v) { if (Math.abs(v) > 0.8) O.sound('thud', over(Math.abs(v) * SLOPE_DAMP * p.friction, SLOPE_GAIN) || 1); }
    if (st.x < 0 || st.x > 2) { knock(st.vx); hit(st.vx); st.x = clamp(st.x, 0, 2); st.vx *= -0.45; }
    if (st.y < 0 || st.y > 2) { knock(st.vy); hit(st.vy); st.y = clamp(st.y, 0, 2); st.vy *= -0.45; }
    O.buzz(st.hit);
    for (var i = 0; i < 9; i++) {
      var d = Math.hypot((i % 3) - st.x, Math.floor(i / 3) - st.y);
      O.add(i, c, clamp(1 - d, 0, 1));
      O.add(i, [0, 20, 60], 0.3);
    }
    O.read('Tilt', I.tilt, '°', 1, 'measured');
    O.read('Acceleration down the slope g·sinθ', G * Math.sin(I.tilt * Math.PI / 180), 'm/s²', 2, 'calculated');
  };

  impl.inclinometer = function (F) {
    var p = F.p, st = F.st, I = F.I, O = F.O, th = I.tilt * Math.PI / 180;
    // The bar is the angle over 0..90 degrees; once the slide is recorded, over the recorded angle (full = it slides).
    var top = st.at > 0 ? st.at : RANGES.tilt[1], share = clamp(I.tilt / top, 0, 1);
    O.bar(share, heatColor(share));
    O.btn[p.record_button - 1] = st.mu != null ? [255, 255, 255] : [90, 90, 90];
    if (I.press[p.record_button]) {
      st.mu = Math.tan(th); st.at = I.tilt;
      O.beep(880, 100); F.say('Recorded: θ = ' + I.tilt.toFixed(1) + '°, μ = ' + st.mu.toFixed(2), 6);
    }
    O.read('Angle θ', I.tilt, '°', 1, 'measured');
    O.read('g·sinθ', G * Math.sin(th), 'm/s²', 2, 'calculated');
    O.read('tanθ', Math.tan(clamp(th, 0, 1.5)), '', 2, 'calculated');
    if (st.mu != null) O.read('Recorded μ', st.mu, '(θ=' + st.at.toFixed(1) + '°)', 2, 'calculated');
    O.plot('Angle °', I.tilt);
  };

  impl.free_fall = function (F) {
    var p = F.p, st = F.st, I = F.I, O = F.O;
    var falling = I.amag < 0.35;
    if (I.clockBreak) st.t0 = null;
    if (falling && st.t0 == null) st.t0 = I.clock;
    if (falling) {
      O.fill(WHITE, 1); O.sing(1200, 0.3); O.msg = 'Weightless…';
    } else if (st.t0 != null) {
      var t = I.clock - st.t0; st.t0 = null;
      if (t * 1000 >= p.min_ms) {
        st.last = t; st.h = 0.5 * G * t * t;
        O.beep(660, 120);
        F.say('Fell for ' + (t * 1000).toFixed(0) + ' ms → about ' + (st.h * 100).toFixed(0) + ' cm', 8);
      }
    }
    if (!falling) O.fill([0, 40, 120], 0.4);
    // The last drop's height as a bar over the distance sensor's whole range (4 m), the same scale as the motion bar.
    if (!falling && st.h != null) O.bar(st.h * 1000 / DIST_MAX_MM, [0, 160, 255]);
    if (I.clipA) O.readClipped('Total acceleration', '±' + IMU.ACCEL_G + ' g', 'measured');
    else O.read('Total acceleration', I.amag, 'g', 2, 'measured');
    if (st.last != null) {
      O.read('Fall time t', st.last * 1000, 'ms', 0, 'measured');
      O.read('h = ½gt²', st.h * 100, 'cm', 0, 'calculated');
      O.read('Landing speed gt', G * st.last, 'm/s', 2, 'calculated');
    }
    O.read('Bar full scale', DIST_MAX_MM / 1000, 'm', 0, 'set');
    O.plot('Acceleration g', I.amag);
  };

  impl.impact = function (F) {
    var p = F.p, st = F.st, I = F.I, O = F.O;
    st.lv = (st.lv || 0) * Math.exp(-F.dt * 5);
    if (I.adev > 0.5 && I.adev > st.lv) {
      st.lv = I.adev;
      st.peak = I.adev; st.peakClipped = I.clipA;
      O.sound('thud', over(I.adev, IMU.ACCEL_G));
    }
    // The last peak is held as a bar over the accelerometer's range; a peak at the rail is only a lower bound, so it is red.
    // No buzz: the motor would shake the sensor that is measuring the knock.
    if (st.peak != null) O.bar(st.peak / IMU.ACCEL_G, st.peakClipped ? [255, 40, 0] : hex(p.color));
    if (I.clipA) O.readClipped('Acceleration now', '±' + IMU.ACCEL_G + ' g', 'measured');
    else O.read('Acceleration now', I.amag, 'g', 2, 'measured');
    if (st.peak != null) {
      // A peak that hit the rail is only a lower bound: no number, and no force worked out from it.
      if (st.peakClipped) O.readClipped('Last impact peak', '±' + IMU.ACCEL_G + ' g', 'measured');
      else {
        O.read('Last impact peak', st.peak, 'g', 2, 'measured');
        O.read('Impact force F = ma', p.mass_kg * st.peak * G, 'N', 2, 'calculated');
      }
    }
    O.plot('Acceleration g', I.amag);
  };

  impl.pendulum = function (F) {
    var p = F.p, st = F.st, I = F.I, O = F.O;
    // Swing signal: the rotation rate about whichever axis moves most.
    if (!st.pw) st.pw = [0, 0, 0];
    var gs = [I.gx, I.gy, I.gz], ax = 0, i;
    for (i = 0; i < 3; i++) { st.pw[i] = lerp(st.pw[i], gs[i] * gs[i], 0.02); if (st.pw[i] > st.pw[ax]) ax = i; }
    var s = gs[ax], amp = Math.sqrt(st.pw[ax]);
    if (I.clockBreak) { st.cross = null; st.Ts = null; st.prev = null; }
    if (st.prev != null && st.prev <= 0 && s > 0 && amp > 8) {       // upward zero crossing
      if (st.cross != null) {
        var T = I.clock - st.cross;
        if (T > 0.25 && T < 8) {
          if (!st.Ts) st.Ts = [];
          st.Ts.push(T); if (st.Ts.length > 5) st.Ts.shift();
          O.clicks++;
        }
      }
      st.cross = I.clock;
    }
    st.prev = s;
    if (amp < 4) st.Ts = null;
    // The bob's column from the swing signal: a sinusoid peaks at sqrt(2) times its rms (amp), so s / (sqrt(2) amp) runs -1..1.
    var x = amp > 0 ? clamp(1 + s / (Math.SQRT2 * amp), 0, 2) : 1;
    for (i = 0; i < 9; i++) O.add(i, [255, 190, 0], clamp(1 - Math.abs((i % 3) - x), 0, 1) * (amp > 4 ? 1 : 0.15));
    var ps = periodStat(st.Ts, I.res);
    if (ps) {
      var Tm = ps.mean, rel = ps.err / Tm;                           // relative uncertainty of T
      O.readSpread('Period T', Tm, 's', ps.err, 'measured');
      O.readSpread('Frequency', 1 / Tm, 'Hz', rel / Tm, 'calculated');
      if (p.length_cm > 0) {
        var gv = 4 * Math.PI * Math.PI * (p.length_cm / 100) / (Tm * Tm);
        O.readSpread('g = 4π²L/T²', gv, 'm/s²', 2 * rel * gv, 'calculated');
      } else {
        var Lv = G * Tm * Tm / (4 * Math.PI * Math.PI) * 100;
        O.readSpread('Equivalent length L', Lv, 'cm', 2 * rel * Lv, 'calculated');
      }
      O.plot('Period s', Tm);
    } else O.read('Period T', 'let it swing a few times…', '', null, 'measured');
    O.plot('Rotation °/s', s);
  };

  impl.centripetal = function (F) {
    var p = F.p, st = F.st, I = F.I, O = F.O;
    var w = I.gyro * Math.PI / 180, a = w * w * p.radius_cm / 100;
    st.ph = ((st.ph || 0) + w * F.dt) % (2 * Math.PI);
    var ring = [0, 1, 2, 5, 8, 7, 6, 3], at = Math.floor(st.ph / (2 * Math.PI) * 8) % 8;
    O.add(ring[at], [0, 220, 255], 1); O.add(ring[(at + 7) % 8], [0, 220, 255], 0.35);
    // The centre is a / a_lim: the most the gyroscope can show at this radius, (its rail in rad/s)^2 * r. Red = at the rail.
    var aLim = Math.pow(IMU.GYRO_DPS * Math.PI / 180, 2) * p.radius_cm / 100;
    O.add(4, I.clipG ? [255, 0, 0] : WHITE, clamp(a / aLim, 0, 1));
    if (w > 0.5) O.sing(150 + w * 40, 0.2);
    var lim = '±' + IMU.GYRO_DPS + ' °/s';
    if (I.clipG) {
      O.readClipped('Angular speed ω', lim, 'measured'); O.readClipped('Spin', lim, 'measured');
      O.readClipped('Centripetal acceleration ω²r', lim, 'calculated'); O.readClipped('That is', lim, 'calculated');
    } else {
      O.read('Angular speed ω', w, 'rad/s', 2, 'measured');
      O.read('Spin', I.gyro / 6, 'rpm', 0, 'measured');
      O.read('Centripetal acceleration ω²r', a, 'm/s²', 2, 'calculated');
      O.read('That is', a / G, 'g', 2, 'calculated');
    }
    O.plot('a (m/s²)', a);
  };

  impl.seismograph = function (F) {
    var p = F.p, st = F.st, I = F.I, O = F.O;
    var decayed = (st.peak || 0) * Math.exp(-F.dt * 0.3);
    if (I.adev >= decayed) st.peakClipped = I.clipA;
    st.peak = Math.max(decayed, I.adev);
    // Logarithmic between the telemetry step (smallest change the board prints) and the accelerometer's rail (largest it reads).
    var k = I.adev > IMU.ACCEL_STEP ? clamp(Math.log(I.adev / IMU.ACCEL_STEP) / Math.log(IMU.ACCEL_G / IMU.ACCEL_STEP), 0, 1) : 0;
    O.bar(k, heatColor(k));
    if (I.adev > p.threshold_g) { O.sing(880, 0.4); O.msg = 'Tremor detected!'; }
    if (I.clipA) O.readClipped('Vibration', '±' + IMU.ACCEL_G + ' g', 'measured');
    else O.read('Vibration', I.adev, 'g', 3, 'measured');
    if (st.peakClipped) O.readClipped('Recent peak', '±' + IMU.ACCEL_G + ' g', 'measured');
    else O.read('Recent peak', st.peak, 'g', 3, 'measured');
    O.read('Bar scale (log)', IMU.ACCEL_STEP + ' g to ' + IMU.ACCEL_G + ' g', '', null, 'set');
    O.plot('Vibration g', I.adev);
  };

  impl.energy = function (F) {
    var p = F.p, I = F.I, O = F.O;
    if (I.dist == null) { O.read('Height', 'out of range', '', null, 'measured'); return; }
    var h = I.dist / 1000, v = I.dv / 1000, pe = p.mass_kg * G * h, ke = 0.5 * p.mass_kg * v * v;
    var full = p.mass_kg * G * p.max_height_cm / 100;
    var nP = clamp(pe / full, 0, 1) * 9, nK = clamp(ke / full, 0, 1) * 9;
    for (var i = 0; i < 9; i++) {
      O.add(BAR[i], [40, 90, 255], clamp(nP - i, 0, 1));
      O.add(BAR[8 - i], [255, 40, 30], clamp(nK - i, 0, 1));
    }
    O.read('Height h', h * 100, 'cm', 1, 'measured');
    O.read('Speed v', Math.abs(v), 'm/s', 2, 'measured');
    O.read('Potential mgh', pe, 'J', 3, 'calculated');
    O.read('Kinetic ½mv²', ke, 'J', 3, 'calculated');
    O.plot('Potential J', pe); O.plot('Kinetic J', ke);
  };

  impl.sound_meter = function (F) {
    var p = F.p, I = F.I, O = F.O, lv = I.mic * 100;
    O.bar(I.mic, mix([0, 230, 90], [255, 30, 0], I.mic));
    if (lv > p.threshold) { O.msg = 'Too loud!'; O.buzz(0.4); }
    O.read('Loudness', lv, '%', 0, 'measured');
    O.read('Relative level', I.mic > 0.001 ? 20 * Math.log(I.mic) / Math.LN10 : -60, 'dB', 0, 'calculated');
    O.plot('Loudness %', lv);
  };

  var NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  impl.tone_generator = function (F) {
    var p = F.p, I = F.I, O = F.O, f;
    if (p.step === '10hz') f = p.base_hz + I.knob * 10;
    else if (p.step === 'octave') f = p.base_hz * Math.pow(2, I.knob);
    else f = p.base_hz * Math.pow(2, I.knob / 12);
    f = clamp(f, 40, 5000);
    if (F.g.on) O.sing(f, 0.45);                                 // the grid is left to the loudness bar of the sound meter
    var semis = 12 * Math.log(f / 440) / Math.LN2 + 57;          // 0 = C0
    O.ring = hsv(((semis % 12) + 12) % 12 * 30, 1, 1);           // the note's hue is on the knob's ring
    O.read('Frequency f', f, 'Hz', 0, 'set');
    O.read('Period T', 1000 / f, 'ms', 2, 'calculated');
    O.read('Wavelength λ = v/f', VSOUND / f * 100, 'cm', 1, 'calculated');
    var n = Math.round(semis);
    O.read('Nearest note', NOTES[((n % 12) + 12) % 12] + Math.floor(n / 12), '', null, 'calculated');
  };

  impl.resonance = function (F) {
    var p = F.p, I = F.I, O = F.O;
    var f = clamp(p.start_hz + I.knob * p.hz_per_click, 10, 5000), r = f / p.natural_hz;
    var a = 1 / Math.sqrt(Math.pow(1 - r * r, 2) + Math.pow(r / p.q, 2)) / p.q;   // 1 at resonance
    a = clamp(a, 0, 1);
    O.bar(a, mix([0, 60, 255], [255, 30, 0], a));
    O.buzz(a); O.sing(f, 0.15 + 0.35 * a);
    if (a > 0.9) O.msg = 'Resonance!';
    O.read('Driving frequency', f, 'Hz', 0, 'set');
    O.read('Natural frequency', p.natural_hz, 'Hz', 0, 'set');
    O.read('Amplitude', a * 100, '%', 0, 'simulated');
    O.plot('Amplitude %', a * 100);
  };

  impl.beats = function (F) {
    var p = F.p, I = F.I, O = F.O;
    var f2 = p.f1_hz + p.start_diff_hz + I.knob, fb = Math.abs(f2 - p.f1_hz);
    var env = Math.abs(Math.cos(Math.PI * fb * F.t));
    O.sing(p.f1_hz, 0.35); O.tone2 = { f: f2, vol: 0.35 };
    O.fill([255, 200, 0], fb < 0.05 ? 1 : env);
    O.read('f₁', p.f1_hz, 'Hz', 0, 'set');
    O.read('f₂', f2, 'Hz', 0, 'set');
    O.read('Beat frequency |f₁ − f₂|', fb, 'Hz', 0, 'calculated');
  };

  impl.wave = function (F) {
    var p = F.p, st = F.st, I = F.I, O = F.O, c = hex(p.color);
    var f = clamp(p.start_hz + I.knob * 0.25, 0.2, 6);
    st.ph = (st.ph || 0) + 2 * Math.PI * f * F.dt;
    for (var i = 0; i < 9; i++) {
      var y = Math.sin(st.ph - (i % 3) * 2.1);            // wavelength = 3 columns
      O.add(i, c, clamp(1 - Math.abs((1 - Math.floor(i / 3)) - y) * 0.9, 0, 1));
    }
    O.read('Frequency f', f, 'Hz', 2, 'set');
    O.read('Wavelength λ', 3, 'pixels', 0, 'set');
    O.read('Wave speed v = fλ', f * 3, 'pixels/s', 1, 'calculated');
  };

  impl.color_mixing = function (F) {
    var p = F.p, st = F.st, I = F.I, O = F.O, i;
    if (!st.on) st.on = [false, false, false];
    for (i = 0; i < 3; i++) if (I.press[i + 1]) st.on[i] = !st.on[i];
    var c, prim;
    if (p.mode === 'subtractive') {
      c = [st.on[0] ? 0 : 255, st.on[1] ? 0 : 255, st.on[2] ? 0 : 255];   // C, M, Y filters
      prim = [[0, 255, 255], [255, 0, 255], [255, 255, 0]];
    } else {
      c = [st.on[0] ? 255 : 0, st.on[1] ? 255 : 0, st.on[2] ? 255 : 0];
      prim = [[255, 0, 0], [0, 255, 0], [0, 0, 255]];
    }
    for (i = 0; i < 3; i++) O.btn[i] = scale(prim[i], st.on[i] ? 1 : 0.2);
    O.fill(c, 1);
    var key = (c[0] ? 'R' : '') + (c[1] ? 'G' : '') + (c[2] ? 'B' : '');
    var names = { '': 'black', R: 'red', G: 'green', B: 'blue', RG: 'yellow', RB: 'magenta', GB: 'cyan', RGB: 'white' };
    O.read('Result', names[key], '', null, 'calculated');
    O.read('Mode', p.mode === 'subtractive' ? 'subtractive (pigment / filters)' : 'additive (light)', '', null, 'set');
  };

  impl.circuit = function (F) {
    var p = F.p, st = F.st, I = F.I, O = F.O, i;
    if (!st.sw) st.sw = [false, false];
    for (i = 0; i < 2; i++) if (I.press[i + 1]) { st.sw[i] = !st.sw[i]; O.clicks++; }
    var closed = p.mode === 'series' ? st.sw[0] && st.sw[1] : p.mode === 'parallel' ? st.sw[0] || st.sw[1] : st.sw[0];
    var R = p.r_bulb + Math.max(0, I.knob) * p.r_per_click;
    var cur = closed ? p.voltage / R : 0, k = cur / (p.voltage / p.r_bulb);
    if (p.load !== 'motor') O.fill([255, 214, 120], k * k);                   // bulb power goes as I²
    if (p.load !== 'bulb') O.spin = Math.max(O.spin, k);
    O.btn[0] = st.sw[0] ? [0, 255, 60] : [90, 0, 0];
    if (p.mode !== 'single') O.btn[1] = st.sw[1] ? [0, 255, 60] : [90, 0, 0];
    O.read('Circuit', closed ? 'closed' : 'open', '', null, 'set');
    O.read('Voltage V', p.voltage, 'V', 1, 'set');
    O.read('Total resistance R', R, 'Ω', 0, 'set');
    O.read('Current I = V/R', cur * 1000, 'mA', 0, 'simulated');
    O.read('Bulb power', cur * cur * p.r_bulb, 'W', 2, 'simulated');
    O.plot('Current mA', cur * 1000);
  };

  impl.reaction_time = function (F) {
    var st = F.st, I = F.I, O = F.O;
    if (!st.mode) st.mode = 'idle';
    if (st.mode === 'idle') {
      O.fill([20, 20, 60], 1); O.msg = 'Press button 1 to start';
      if (I.press[1]) { st.mode = 'wait'; st.go = F.t + 1.5 + Math.random() * 2.5; }
    } else if (st.mode === 'wait') {
      O.fill([120, 0, 0], 1); O.msg = 'Wait for green…';
      if (I.press[1]) { st.mode = 'idle'; O.beep(200, 300); F.say('Too early!', 2); }
      else if (F.t >= st.go) { st.mode = 'go'; st.t0 = F.t; O.beep(1000, 80); }
    } else {
      O.fill([0, 255, 60], 1);
      if (I.press[1]) {
        var ms = (F.t - st.t0) * 1000;
        st.last = ms; st.best = st.best == null ? ms : Math.min(st.best, ms);
        st.mode = 'idle';
        F.say('Reaction time ' + ms.toFixed(0) + ' ms', 4);
      } else if (F.t - st.t0 > 3) st.mode = 'idle';
    }
    O.btn[0] = st.mode === 'wait' ? [255, 0, 0] : st.mode === 'go' ? [0, 255, 60] : [255, 255, 255];   // red = wait, green = go
    if (st.last != null) {
      O.read('Reaction time', st.last, 'ms', 0, 'measured');
      O.read('Best', st.best, 'ms', 0, 'measured');
      O.read('A ruler would fall', 0.5 * G * Math.pow(st.last / 1000, 2) * 100, 'cm', 1, 'calculated');
    }
  };

  impl.lightning = function (F) {
    var p = F.p, st = F.st, I = F.I, O = F.O;
    var km = Math.max(0.1, p.start_km + I.knob * p.km_per_click), delay = km * 1000 / VSOUND;
    if (F.g.edge) { st.t0 = F.t; st.heard = false; }
    if (st.t0 != null) {
      var age = F.t - st.t0;
      if (age < 0.35) O.fill(WHITE, Math.random() > 0.3 ? 1 : 0.2);
      if (age >= delay && age < delay + 2) {
        var a = 1 - (age - delay) / 2;
        O.hiss(a * clamp(1.2 / km, 0.25, 1)); O.buzz(a * 0.6);
        st.heard = true;
      }
      if (age < delay) O.read('Since the flash', age, 's', 1, 'measured');
      if (age > delay + 2) st.t0 = null;
    } else O.fill([10, 10, 40], 1);
    O.read('Storm distance', km, 'km', 1, 'set');
    O.read('Thunder delay = distance / speed of sound', delay, 's', 1, 'calculated');
  };

  impl.lever = function (F) {
    var p = F.p, st = F.st, I = F.I, O = F.O;
    if (!st.n || I.press[3]) st.n = [0, 0];
    if (I.press[1]) { st.n[0]++; O.clicks++; }
    if (I.press[2]) { st.n[1]++; O.clicks++; }
    var l1 = p.left_arm_cm, l2 = clamp(p.right_arm_cm + I.knob * p.cm_per_click, 5, 50);
    var f1 = st.n[0] * p.weight_n, f2 = st.n[1] * p.weight_n, m1 = f1 * l1, m2 = f2 * l2;   // moments, N·cm
    var bal = m1 > 0 && Math.abs(m1 - m2) <= 0.005 * Math.max(m1, m2);
    var tip = bal || m1 === m2 ? 0 : m1 > m2 ? -1 : 1;                 // -1 = the left end goes down
    if (bal && !st.bal) { O.beep(880, 150); F.say('Balanced: F₁L₁ = F₂L₂', 5); }
    st.bal = bal;
    // The beam: level along the middle row, or one end down and the other up, on its pivot.
    var c = bal ? [0, 255, 60] : [255, 190, 0], k = m1 > 0 || m2 > 0 ? 1 : 0.25;
    O.add(3 - 3 * tip, c, k); O.add(4, c, k); O.add(5 + 3 * tip, c, k);
    O.add(7, WHITE, 0.2);
    O.btn[0] = [255, 190, 0]; O.btn[1] = [255, 190, 0]; O.btn[2] = bal ? [0, 255, 60] : [255, 190, 0];   // the ring: balanced or not
    O.read('Left force F₁', f1, 'N', 2, 'set');
    O.read('Left arm L₁', l1, 'cm', 1, 'set');
    O.read('Left moment F₁L₁', m1, 'N·cm', 1, 'simulated');
    O.read('Right force F₂', f2, 'N', 2, 'set');
    O.read('Right arm L₂', l2, 'cm', 1, 'set');
    O.read('Right moment F₂L₂', m2, 'N·cm', 1, 'simulated');
    O.read('Beam', bal ? 'balanced' : tip < 0 ? 'tips left' : tip > 0 ? 'tips right' : 'empty', '', null, 'simulated');
  };

  var LIQUIDS = { water: ['water', 1000], salt_water: ['salt water', 1030], oil: ['oil', 900], alcohol: ['alcohol', 790] };   // kg/m³
  impl.buoyancy = function (F) {
    var p = F.p, st = F.st, I = F.I, O = F.O, liq = LIQUIDS[p.liquid] || LIQUIDS.water, i;
    // How far the underside of the block is below the surface, cm.
    var depth = p.depth_source === 'knob' ? I.knob : I.dist == null ? 0 : (p.surface_mm - I.dist) / 10;
    var full = liq[1] * G * p.block_volume_cm3 / 1e6;                  // buoyant force when fully under, N
    var frac = clamp(depth / p.block_height_cm, 0, 1);
    var floats = full >= p.block_weight_n && frac >= p.block_weight_n / full;
    if (floats) frac = p.block_weight_n / full;                        // carried by the liquid: it sinks no further
    var fb = floats ? p.block_weight_n : full * frac, reading = Math.max(0, p.block_weight_n - fb);
    if (floats && !st.floats) O.beep(660, 120);
    st.floats = floats;
    if (floats) O.msg = 'The block floats: buoyant force = weight';
    O.btn[2] = floats ? [0, 255, 60] : [0, 0, 0];                     // the ring is green while it floats
    for (i = 0; i < 9; i++) {
      var a = clamp(frac * 9 - i, 0, 1);
      O.add(BAR[i], [20, 90, 255], a);
      O.add(BAR[i], [120, 90, 50], 0.3 * (1 - a));
    }
    O.read('Depth of the block', frac * p.block_height_cm, 'cm', 1, 'calculated');
    O.read('Immersed volume V', frac * p.block_volume_cm3, 'cm³', 0, 'simulated');
    O.read('Buoyant force F = ρgV', fb, 'N', 2, 'simulated');
    O.read('Balance reading', reading, 'N', 2, 'simulated');
    O.read('Block', floats ? 'floating' : frac >= 1 ? 'fully under' : frac > 0 ? 'partly under' : 'in air', '', null, 'simulated');
    O.read('Density of ' + liq[0], liq[1], 'kg/m³', 0, 'set');
    O.plot('Balance reading N', reading);
  };

  // The board is a bar magnet; the coil is whatever the distance sensor sees. Flux through one
  // turn of a coil of radius a, from a magnet d away on its axis, goes as a^3 / (d^2 + a^2)^(3/2)
  // (1 when touching). Current = turns x the rate of change of flux: it needs a CHANGE.
  var COIL_CM = 4;                                     // coil radius
  var RING = [0, 1, 2, 5, 8, 7, 6, 3];                 // the grid's edge, clockwise
  function fluxPerTurn(dcm) { var a2 = COIL_CM * COIL_CM; return Math.pow(a2 / (dcm * dcm + a2), 1.5); }
  var FLIP_S = 0.5;                                    // how long turning the magnet round takes (animation)
  var SPEED_S = 0.5;                                   // the speed is the slope of the readings over this long
  // The slope of distance against time over the readings in win ([t, mm]), in mm/s, with its standard
  // error from the scatter about the line; null with too few readings to tell the scatter from a line.
  function slope(win) {
    var n = win.length, tm = 0, dm = 0, stt = 0, std = 0, res = 0, i;
    if (n < 3) return null;
    for (i = 0; i < n; i++) { tm += win[i][0] / n; dm += win[i][1] / n; }
    for (i = 0; i < n; i++) { stt += Math.pow(win[i][0] - tm, 2); std += (win[i][0] - tm) * (win[i][1] - dm); }
    if (!(stt > 0)) return null;
    var b = std / stt;
    for (i = 0; i < n; i++) res += Math.pow(win[i][1] - dm - b * (win[i][0] - tm), 2);
    return { b: b, se: Math.sqrt(res / (n - 2) / stt) };
  }
  // Student's t: the value a slope estimated from `dof` degrees of freedom exceeds, in units of its
  // standard error, with two-sided probability `p` when there is no real slope. Exact, from the
  // regularized incomplete beta function (Numerical Recipes 6.4), solved by bisection.
  function lgamma(x) {
    var c = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
    var y = x, t = x + 5.5, ser = 1.000000000190015;
    t -= (x + 0.5) * Math.log(t);
    for (var j = 0; j < 6; j++) ser += c[j] / ++y;
    return -t + Math.log(2.5066282746310005 * ser / x);
  }
  function betacf(a, b, x) {
    var qab = a + b, qap = a + 1, qam = a - 1, c = 1, d = 1 - qab * x / qap, m, h, aa, del;
    d = 1 / (Math.abs(d) < 1e-300 ? 1e-300 : d); h = d;
    for (m = 1; m <= 300; m++) {
      var m2 = 2 * m;
      aa = m * (b - m) * x / ((qam + m2) * (a + m2));
      d = 1 + aa * d; d = 1 / (Math.abs(d) < 1e-300 ? 1e-300 : d); c = 1 + aa / c; if (Math.abs(c) < 1e-300) c = 1e-300; h *= d * c;
      aa = -(a + m) * (qab + m) * x / ((a + m2) * (qap + m2));
      d = 1 + aa * d; d = 1 / (Math.abs(d) < 1e-300 ? 1e-300 : d); c = 1 + aa / c; if (Math.abs(c) < 1e-300) c = 1e-300;
      del = d * c; h *= del;
      if (Math.abs(del - 1) < 1e-12) break;
    }
    return h;
  }
  function ibeta(a, b, x) {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    var bt = Math.exp(lgamma(a + b) - lgamma(a) - lgamma(b) + a * Math.log(x) + b * Math.log(1 - x));
    return x < (a + 1) / (a + b + 2) ? bt * betacf(a, b, x) / a : 1 - bt * betacf(b, a, 1 - x) / b;
  }
  var tCache = {};
  function tCritical(dof, p) {
    var key = dof + ':' + p;
    if (tCache[key]) return tCache[key];
    var lo = 0, hi = 1e6;                              // two-sided tail of t is I_{dof/(dof+t^2)}(dof/2, 1/2)
    for (var k = 0; k < 200; k++) {
      var mid = (lo + hi) / 2;
      if (ibeta(dof / 2, 0.5, dof / (dof + mid * mid)) > p) lo = mid; else hi = mid;
    }
    return (tCache[key] = (lo + hi) / 2);
  }
  // The chance that noise alone lies beyond three standard deviations of a normal distribution.
  var THREE_SIGMA_P = 0.0026997960632601866;

  impl.induction = function (F) {
    var p = F.p, st = F.st, I = F.I, O = F.O, i;
    var turns = Math.max(F.spec.turns.min, p.turns + I.knob * p.turns_per_click);
    if (st.pole == null) { st.pole = 1; st.ang = 0; st.chase = 0; st.hist = []; st.win = []; st.flip = 1; }
    if (p.flip_button && I.press[p.flip_button]) {
      // Turned round over FLIP_S; pressed again half way, it turns back from where it is.
      st.flipT = F.t - (1 - st.flip) * FLIP_S;
      st.pole = -st.pole;
      F.say('Magnet turned round: ' + (st.pole > 0 ? 'N' : 'S') + ' pole toward the coil', 3);
    }
    st.flip = st.flipT == null ? 1 : clamp((F.t - st.flipT) / FLIP_S, 0, 1);
    var flipping = st.flip < 1;
    // The pole toward the coil as the magnet turns: the component of its N end along the axis, -1 to +1.
    var pe = -st.pole * Math.cos(Math.PI * st.flip), dpe = flipping ? st.pole * Math.PI / FLIP_S * Math.sin(Math.PI * st.flip) : 0;
    var phi = 0, rate = 0, gain = 0, speed = 0;      // flux per turn of the facing pole; its rate of change per second
    if (p.motion === 'distance') {
      // A reading that appears or jumps (a hand entering the beam) is not motion: start the slope afresh.
      if (I.dist == null || st.d == null || Math.abs(I.dist - st.d) > 300) st.win = [];
      st.d = I.dist;
      var dcm = I.dist == null ? null : I.dist / 10;
      if (dcm != null) phi = fluxPerTurn(dcm);
      // One point per new reading: a reading the page sees on several frames is still one sample.
      if (dcm != null && I.dist !== st.lastD) st.win.push([F.t, I.dist]);
      st.lastD = I.dist;
      while (st.win.length && st.win[0][0] < F.t - SPEED_S) st.win.shift();
      // Moving, when the slope stands out from the sensor's own scatter as rarely as three standard
      // deviations would by chance, for the few readings there are (Student's t, n - 2 degrees of freedom).
      var fit = slope(st.win);
      speed = fit && Math.abs(fit.b) > tCritical(st.win.length - 2, THREE_SIGMA_P) * fit.se ? -fit.b / 10 : 0;   // cm/s, + = approaching
      if (speed) {
        var a2 = COIL_CM * COIL_CM;
        rate = 3 * dcm * a2 * Math.sqrt(a2) / Math.pow(dcm * dcm + a2, 2.5) * speed;   // d(phi)/dt
      }
      gain = 10;                                        // mA per (turn x flux/s)
    } else if (p.motion === 'spin') {
      // A generator: the magnet turns beside the coil; the flux goes as cos(angle), the current as sin.
      var w = I.gyro < 3 ? 0 : I.gyro;                  // deg/s, either way round
      st.ang = (st.ang + w * F.dt) % 360;
      var th = st.ang * Math.PI / 180;
      phi = Math.cos(th);
      rate = -Math.sin(th) * w * Math.PI / 180;
      gain = 0.1;
      speed = w / 360;
    } else {
      st.v = lerp(st.v || 0, I.adev, 0.3);
      speed = st.v < 0.03 ? 0 : st.v;
    }
    // Current = turns x d(signed flux)/dt: moving the magnet changes phi, turning it round changes pe.
    var dflux = pe * rate + phi * dpe;
    var cur = p.motion === 'shake' ? turns * speed * p.sensitivity   // no direction and no flux: just "how much"
      : gain * turns * dflux * p.sensitivity;           // mA; + = the coil's near face becomes N
    // Square root: the current spans a hundredfold between far and near, and both must be felt.
    var k = clamp(Math.sqrt(Math.abs(cur) / 200), 0, 1);
    // Lenz: while the flux of the magnet's facing pole grows, the coil's near face becomes that pole
    // (it repels); while it shrinks, the opposite pole (it attracts). +1 N, -1 S, 0 none.
    // The light runs round the edge the way the current goes; red when the near face is N.
    var face = p.motion === 'shake' || cur === 0 ? 0 : (cur > 0 ? 1 : -1);
    var col = p.motion === 'shake' ? [255, 200, 0] : face > 0 ? [255, 40, 40] : [40, 90, 255];
    if (cur !== 0) {
      st.chase += (cur > 0 ? 1 : -1) * F.dt * (1 + 10 * k);
      var head = ((Math.floor(st.chase * 4) % 8) + 8) % 8;
      for (i = 0; i < 8; i++) {
        var behind = (cur > 0 ? head - i : i - head + 16) % 8;
        O.add(RING[i], col, (0.1 + 0.9 * k) * Math.pow(0.45, (behind + 8) % 8));
      }
    }
    O.add(4, st.pole > 0 ? [120, 0, 0] : [0, 20, 120], 0.6);   // the magnet's pole, always
    if (k > 0.02) O.buzz(0.15 + 0.75 * k);              // Lenz: the coil pushes back, either way
    if (p.sound && k > 0.02) O.sing(200 + 600 * k, 0.15 + 0.3 * k);
    // signed: flux of N toward the coil counts +
    st.turns = turns; st.phi = pe * phi * turns; st.rate = dflux * turns;
    st.cur = cur; st.face = face; st.speed = speed;
    st.hist.push([F.t, st.phi, cur]);
    while (st.hist.length && st.hist[0][0] < F.t - 8) st.hist.shift();
    var faceTxt = face > 0 ? 'N' : face < 0 ? 'S' : 'none';
    O.read('Coil turns', turns, '', 0, 'set');
    O.read('Magnet pole toward the coil', st.pole > 0 ? 'N' : 'S', '', null, 'set');
    if (p.motion === 'distance') {
      O.read('Distance to the coil', I.dist == null ? 'out of range' : I.dist / 10, I.dist == null ? '' : 'cm', 1, 'measured');
      O.read('Approach speed', speed, 'cm/s', 0, 'measured');
    } else if (p.motion === 'spin') O.read('Rotation', speed, 'turns/s', 2, 'measured');
    else O.read('Shaking', speed, 'g', 2, 'measured');
    if (p.motion !== 'shake') O.read('Flux through the coil', st.phi, 'units', 1, 'simulated');
    O.read('Induced current (simulated)', cur, 'mA', 1, 'simulated');
    if (p.motion === 'distance') {
      O.read('Motion', I.dist == null ? 'no reading' : speed > 0 ? 'approaching' : speed < 0 ? 'moving away → current reverses'
             : flipping ? 'turning round' : 'still → no current', '', null, 'measured');
      O.read("Coil's near face", faceTxt + (!face ? '' : flipping ? ': resists the turn'
             : face === st.pole ? ': pushes the magnet away' : ': pulls the magnet back'), '', null, 'simulated');
    }
    if (p.motion !== 'shake') O.plot('Flux', st.phi);
    O.plot('Induced current mA', cur);
    O.screen('Coil current', (cur > 0 ? '+' : '') + cur.toFixed(0) + 'mA',
             p.motion !== 'distance' ? 'spin or shake the magnet'
             : cur === 0 ? 'move the magnet' : flipping ? 'coil resists the turn' : face === st.pole ? 'coil pushes back' : 'coil pulls back',
             col, k);
    // The board's screen, for a magnet moved to and from the coil (the generator's and the shaker's flux are
    // not drawn): the magnet turned as the engine turns it, its field lines spaced at equal flux so the
    // number through the coil follows fluxPerTurn at the board's own distance (coil radius sent), and the
    // needle at the engine's current, with its sign, on the same square-root scale as the lights.
    if (p.motion === 'distance') {
      var ci = Math.round(cur);
      O.picture('F', { m: 'coil', an: Math.round((st.pole > 0 ? 1 - st.flip : st.flip) * 180), ca: COIL_CM * 10,
                       nd: (cur > 0 ? 1 : cur < 0 ? -1 : 0) * k, fc: face },
                [{ kind: 's', text: 'current ' + (ci > 0 ? '+' : '') + ci + ' mA' }, { kind: 'u', text: 'turns ' + turns }]);
    }
    // The button that turns the magnet round shows the pole toward the coil.
    if (p.flip_button) O.btn[p.flip_button - 1] = st.pole > 0 ? [255, 40, 40] : [40, 90, 255];
  };

  impl.lens = function (F) {
    var p = F.p, st = F.st, I = F.I, O = F.O, f = p.focal_cm, u, i;
    st.u = st.v = st.m = null; st.sharp = 0; st.blur = null; st.isSharp = false;
    if (p.u_source === 'knob') u = Math.max(1, p.start_cm + I.knob);
    else if (I.dist == null) { O.read('Object distance u', 'out of range', '', null, 'measured'); O.screen('Lens', '--', 'point at the candle'); return; }
    else u = I.dist / 10;
    st.u = u;
    var S = p.screen_cm;
    // At 2f, to within what a hand can hold (3 % of f), the image is the same size; reaching or passing it beeps.
    var sameSize = Math.max(0.05, 0.03 * f);                          // within this of 2f the image counts as the same size
    var side = Math.abs(u - 2 * f) < sameSize ? 0 : u < 2 * f ? -1 : 1;
    if (!S && st.side != null && side !== st.side && (side === 0 || st.side !== 0) && !(F.t - st.beepT < 1)) {
      O.beep(880, 120); st.beepT = F.t;
    }
    st.side = side;
    O.read('Object distance u', u, 'cm', 1, p.u_source === 'knob' ? 'set' : 'measured');
    O.read('Focal length f', f, 'cm', 1, 'set');
    if (Math.abs(u - f) < 0.05) {
      O.msg = 'u = f: no image, the rays leave parallel';
      O.read('Image', 'none (u = f)', '', null, 'simulated');
      O.screen('No image', 'u = f', 'rays leave parallel');
      return;
    }
    var v = u * f / (u - f), m = Math.abs(v) / u, real = v > 0;        // 1/u + 1/v = 1/f; v < 0 = virtual
    st.v = v; st.m = m;
    var kind = real ? 'real, inverted, ' + (side === 0 ? 'same size' : m > 1 ? 'enlarged' : 'reduced')
      : 'virtual, upright, enlarged';
    var note = (real ? 'inverted, ' : 'upright, ') + (side === 0 ? 'same size' : m > 1 ? 'bigger' : 'smaller');   // fits the small screen whole
    O.read('Image distance v', v, real ? 'cm' : 'cm (virtual: on the candle\'s side)', 1, 'simulated');
    O.read('Magnification', m, '×', 2, 'simulated');
    O.read('Image', kind, '', null, 'simulated');
    if (!S) {
      var n = clamp(m * 3, 0.5, 9), c = real ? [255, 150, 30] : [50, 110, 255];
      for (i = 0; i < 9; i++) O.add(real ? BAR[8 - i] : BAR[i], c, clamp(n - i, 0, 1));   // inverted hangs from the top
      O.screen('Image', 'x' + m.toFixed(2), note, c, clamp(m / 3, 0, 1));
      return;
    }
    // With a screen: light from one point of the candle spreads over a circle on the screen
    // unless the screen is where the image forms. Blur circle = aperture x |gap| / v.
    var A = p.aperture_cm, BLUR0 = 1.2, SHARP_MIN = 0.85, tol = BLUR0 * (1 - SHARP_MIN);   // sharp > 85 % = blur under tol
    function blurAt(x) {                                             // blur circle with the lens x cm from the candle
      var gap = S - x, w;
      if (gap <= 0) return Infinity;                                 // the lens is past the screen
      if (x === f) return A;                                         // the limit: the rays leave parallel
      w = x * f / (x - f);
      return w > 0 ? A * Math.abs(gap - w) / w : A * (1 + gap / -w); // diverging: never sharp
    }
    function edge(inside, outside) {                                 // where the blur first reaches tol between the two lens positions
      for (var k = 0; k < 60; k++) {
        var mid = (inside + outside) / 2;
        if (blurAt(mid) < tol) inside = mid; else outside = mid;
      }
      return inside;
    }
    var lensToScreen = S - u, blur = blurAt(u);
    var sharp = isFinite(blur) ? clamp(1 - blur / BLUR0, 0, 1) : 0;
    st.blur = blur; st.sharp = sharp; st.screenGap = lensToScreen;
    st.canFocus = S >= 4 * f;
    st.merged = false; st.windows = null;
    if (st.canFocus) {                                               // the two sharp places: u + v = S
      var r = Math.sqrt(S * S - 4 * S * f), lo = edge((S - r) / 2, f), hi = edge((S + r) / 2, S);
      st.focusAt = [(S - r) / 2, (S + r) / 2];
      // They are one place only when both are the same-size place: u = v = S/2 within the tolerance that
      // names an image "same size". Two places that are sharp all the way between still differ in size.
      st.merged = r / 2 < sameSize;
      var between = blurAt(S / 2) < tol;                              // sharp all the way between: the windows meet at S/2
      st.windows = st.merged ? [[lo, hi], [lo, hi]]
        : between ? [[lo, S / 2], [S / 2, hi]] : [[lo, edge(st.focusAt[0], S / 2)], [edge(st.focusAt[1], S / 2), hi]];
    } else st.focusAt = null;
    var isSharp = st.canFocus && sharp > SHARP_MIN;
    st.isSharp = isSharp;
    // One beep per visit to a sharp place: it sounds again only after the lens has left that place's sharp window
    // by the window's own width, so a hand at the window's edge (and its reading noise) does not rattle.
    if (!st.beeped) st.beeped = [false, false];
    if (st.windows) {
      for (i = 0; i < 2; i++) {
        var win = st.windows[i], wide = win[1] - win[0];
        if (u < win[0] - wide || u > win[1] + wide) st.beeped[i] = false;
      }
      var near = st.merged || Math.abs(u - st.focusAt[0]) <= Math.abs(u - st.focusAt[1]) ? 0 : 1;
      if (isSharp && !st.beeped[near]) {
        st.beeped[near] = true; st.sharpT = F.t;
        O.beep(1100, 90); F.say('Sharp! ' + kind + ', ×' + m.toFixed(1), 4);
      }
    }
    if (isSharp && F.t - st.sharpT < 0.4) O.buzz(0.6);
    O.btn[2] = isSharp ? [0, 255, 60] : [0, 0, 0];                   // the ring is green while the image is sharp
    // The grid is the screen: a sharp candle (flame and stem, upside down for a real image),
    // or a dim smear when out of focus.
    var flame = [255, 170, 40], stem = [230, 230, 220], b = 0.15 + 0.85 * sharp;
    var stemAt = real ? 1 : 7, flameAt = real ? 7 : 1;               // inverted: the flame hangs at the bottom
    O.fill(mix(flame, stem, 0.5), 0.2 * (1 - sharp));
    O.add(stemAt, stem, b * sharp);
    O.add(4, stem, b * sharp);
    O.add(flameAt, flame, b);
    O.read('Lens to screen', lensToScreen, 'cm', 1, 'simulated');
    O.read('Image on the screen', isSharp ? 'sharp' : lensToScreen <= 0 ? 'none: the lens is past the screen'
      : !real ? 'none: a virtual image cannot reach a screen' : 'blurred: move the lens', '', null, 'simulated');
    if (!st.canFocus) O.msg = 'The screen is nearer than 4f: no lens position gives a sharp image';
    O.plot('Sharpness %', sharp * 100);
    O.screen(isSharp ? 'SHARP' : 'Blurred', isSharp ? 'x' + m.toFixed(1) : Math.round(sharp * 100) + '%',
             isSharp ? note : 'move the lens', flame, sharp);
  };

  var MEDIA = {                                                        // name, refractive index, colour of the surface
    water: ['water', 1.33, [40, 110, 255]], glass: ['glass', 1.5, [90, 200, 170]],
    diamond: ['diamond', 2.42, [210, 210, 255]], mirror: ['mirror', 0, [150, 150, 150]]
  };
  impl.refraction = function (F) {
    var p = F.p, st = F.st, I = F.I, O = F.O, med = MEDIA[p.medium] || MEDIA.water, n = med[1], i;
    var mirror = p.medium === 'mirror', out = p.direction === 'out_of';
    var a = clamp(p.angle_source === 'knob' ? I.knob * 5 : I.tilt, 0, 89), si = Math.sin(a * Math.PI / 180);
    var so = mirror ? si : out ? si * n : si / n;                      // sine of the outgoing angle (Snell)
    var tir = so > 1;
    if (tir) so = si;                                                  // reflected at the same angle
    var b = Math.asin(clamp(so, 0, 1)) * 180 / Math.PI;
    if (tir && !st.tir) O.beep(990, 150);
    st.tir = tir;
    if (tir) O.msg = 'Total internal reflection';
    var c = tir ? [255, 30, 0] : mirror ? [255, 220, 120] : [0, 220, 255];
    for (i = 0; i < 3; i++) {                                          // each ray's offset from the normal goes as its sine
      O.add(i, WHITE, clamp(1 - Math.abs(i - (1 - si)), 0, 1));
      O.add(3 + i, med[2], 0.2);
      O.add(6 + i, c, clamp(1 - Math.abs(i - (1 + so)), 0, 1));
    }
    if (!mirror) O.read('Refractive index of ' + med[0], n, '', 2, 'set');
    O.read('Angle of incidence', a, '°', 1, p.angle_source === 'knob' ? 'set' : 'measured');
    O.read(tir || mirror ? 'Angle of reflection' : 'Angle of refraction', b, '°', 1, 'simulated');
    if (!mirror && out) O.read('Critical angle', Math.asin(1 / n) * 180 / Math.PI, '°', 1, 'simulated');
    O.read('Ray', mirror ? 'reflected' : tir ? 'totally reflected' : a === 0 ? 'straight through'
      : out ? med[0] + ' → air: bends away from the normal' : 'air → ' + med[0] + ': bends toward the normal', '', null, 'simulated');
    O.plot('Incidence °', a);
    O.plot(tir || mirror ? 'Reflection °' : 'Refraction °', b);
  };

  impl.projectile = function (F) {
    var p = F.p, st = F.st, I = F.I, O = F.O, c = [255, 200, 60], i, s;
    var deg = p.angle_source === 'fixed' ? p.angle_deg : clamp(I.tilt, 0, 90), th = deg * Math.PI / 180;
    var v = Math.max(0, p.start_speed + I.knob * p.speed_per_click);
    function dot(x, y, k) {                                            // x: columns from the left, y: rows up from the ground
      for (i = 0; i < 9; i++) O.add(i, c, k * clamp(1 - Math.hypot((i % 3) - x, 2 - Math.floor(i / 3) - y), 0, 1));
    }
    if (I.press[p.fire_button]) {
      var sn = Math.sin(th);
      st.shot = { t0: F.t, deg: deg, v: v, T: 2 * v * sn / p.g, R: v * v * Math.sin(2 * th) / p.g, H: v * v * sn * sn / (2 * p.g),
                  w: Math.sin(2 * th), h: sn * sn };                   // share of the longest range and of the greatest height
      st.fly = true; st.last = null;
      O.beep(520, 60);
    }
    s = st.shot;
    if (st.fly) {
      var k = s.T > 0 ? (F.t - s.t0) / Math.min(s.T, 4) : 1;           // a long flight is shown in 4 s
      if (k >= 1) {
        st.fly = false; st.last = s; O.sound('thud');
        F.say('Landed ' + s.R.toFixed(2) + ' m away after ' + s.T.toFixed(2) + ' s', 6);
      } else {
        dot(2 * s.w * k, 2 * s.h * 4 * k * (1 - k), 1);                // the grid is the longest range wide, the greatest height tall
        O.read('In flight', k * s.T, 's', 2, 'simulated');
        O.plot('Height m', s.H * 4 * k * (1 - k));
      }
    }
    if (!st.fly) {                                                     // the aim: a dim line from the launcher
      var q = Math.max(Math.cos(th), Math.sin(th));
      dot(0, 0, 0.35); dot(Math.cos(th) / q, Math.sin(th) / q, 0.35); dot(2 * Math.cos(th) / q, 2 * Math.sin(th) / q, 0.35);
      if (!s) O.msg = (p.angle_source === 'fixed' ? 'Press button ' : 'Tilt to aim, then press button ') + p.fire_button + ' to fire';
    }
    O.btn[p.fire_button - 1] = [255, 255, 255];
    O.btn[2] = scale(c, over(st.fly ? s.v : v, p.start_speed + RANGES.knob[1] * p.speed_per_click));   // the ring: v over its value at the knob's last click
    O.read('Launch angle θ', st.fly ? s.deg : deg, '°', 1, p.angle_source === 'fixed' ? 'set' : 'measured');
    O.read('Launch speed v', st.fly ? s.v : v, 'm/s', 1, 'set');
    if (st.last) {
      O.read('Range R', st.last.R, 'm (at ' + st.last.deg.toFixed(0) + '°, ' + st.last.v.toFixed(1) + ' m/s)', 2, 'simulated');
      O.read('Greatest height H', st.last.H, 'm', 2, 'simulated');
      O.read('Time of flight T', st.last.T, 's', 2, 'simulated');
    }
  };

  impl.newton2 = function (F) {
    var p = F.p, st = F.st, I = F.I, O = F.O, i, x = 0;
    if (st.n == null) st.n = 0;
    if (I.press[1]) { st.n++; O.clicks++; }
    if (I.press[2] && st.n > 0) { st.n--; O.clicks++; }                // never lighter than the empty cart
    var force = Math.max(0, p.start_force_n + I.knob * p.force_per_click), m = p.cart_kg + st.n * p.add_kg, a = force / m;
    if (I.press[3]) {
      if (a > 0) { st.run = { t0: F.t, f: force, m: m, a: a, T: Math.sqrt(2 * p.track_m / a) }; O.beep(660, 60); }
      else F.say('No force: the cart stays where it is', 3);
    }
    if (st.run) {
      var r = st.run, t = F.t - r.t0;
      if (t >= r.T) {
        st.last = r; st.run = null; st.end = F.t + 1.5;
        O.beep(990, 100);
        F.say('The cart covered ' + p.track_m + ' m in ' + r.T.toFixed(2) + ' s', 6);
      } else {
        x = 2 * (t / r.T) * (t / r.T);                                 // from rest: s = ½ a t²
        O.plot('Cart speed m/s', r.a * t);
      }
    }
    if (!st.run && F.t < st.end) x = 2;                                // it waits at the end of the track
    for (i = 0; i < 3; i++) {
      O.add(3 + i, [50, 50, 50], 0.4);
      O.add(3 + i, [0, 220, 255], clamp(1 - Math.abs(i - x), 0, 1));
    }
    if (!st.run && !st.last) O.msg = 'Press the knob to let the cart go';
    O.btn[0] = [255, 160, 0]; O.btn[1] = [90, 60, 0];
    O.btn[2] = scale([0, 255, 60], over(force, p.start_force_n + RANGES.knob[1] * p.force_per_click));   // the ring: F over F at the knob's last click
    O.read('Force F', force, 'N', 2, 'set');
    O.read('Mass m', m, 'kg', 2, 'set');
    O.read('Acceleration a = F/m', a, 'm/s²', 2, 'simulated');
    if (st.last) O.read('Time for the track', st.last.T, 's (F = ' + st.last.f.toFixed(1) + ' N, m = ' + st.last.m.toFixed(2) + ' kg)', 2, 'simulated');
  };

  impl.oscillation = function (F) {
    var p = F.p, st = F.st, I = F.I, O = F.O, s = I.amag - 1, i;      // vertical acceleration without gravity, g
    st.pw = lerp(st.pw || 0, s * s, 0.02);
    var amp = Math.sqrt(st.pw), h = Math.max(0.03, amp * 0.3);
    if (I.clockBreak) { st.cross = null; st.Ts = null; st.low = false; }
    if (s < -h) st.low = true;
    else if (s > h && st.low) {                                        // upward crossing; the gap ±h keeps noise out
      st.low = false;
      if (st.cross != null) {
        var T = I.clock - st.cross;
        if (T > 0.15 && T < 5) {
          if (!st.Ts) st.Ts = [];
          st.Ts.push(T); if (st.Ts.length > 5) st.Ts.shift();
          O.clicks++;
        }
      }
      st.cross = I.clock;
    }
    if (amp < 0.02 || (st.cross != null && I.clock - st.cross > 5)) { st.Ts = null; st.cross = null; }
    // Button 1 blinks at each upward crossing, for an eighth of the cycle just measured (the blink is one beat of the bounce).
    if (st.Ts && st.cross != null && I.clock - st.cross < st.Ts[st.Ts.length - 1] / 8) O.btn[0] = [0, 220, 255];
    // The mass is lowest when the spring pulls up hardest.
    var row = amp < 0.02 ? 1 : s > amp * 0.4 ? 2 : s < -amp * 0.4 ? 0 : 1;
    for (i = 0; i < 3; i++) O.add(row * 3 + i, [0, 220, 255], amp < 0.02 ? 0.15 : 1);
    var ps = periodStat(st.Ts, I.res);
    if (ps) {
      var Tm = ps.mean, rel = ps.err / Tm, kv = 4 * Math.PI * Math.PI * p.mass_kg / (Tm * Tm);
      O.readSpread('Period T', Tm, 's', ps.err, 'measured');
      O.readSpread('Frequency f', 1 / Tm, 'Hz', rel / Tm, 'calculated');
      O.readSpread('Spring constant k = 4π²m/T²', kv, 'N/m', 2 * rel * kv, 'calculated');
      O.plot('Period s', Tm);
    } else O.read('Period T', 'waiting for a steady bounce…', '', null, 'measured');
    O.plot('Bounce acceleration g', s);
  };

  impl.electromagnet = function (F) {
    var p = F.p, st = F.st, I = F.I, O = F.O;
    if (st.turns == null) { st.turns = p.start_turns; st.core = false; st.n = 0; }
    if (I.press[1]) { st.turns += 10; O.clicks++; }
    if (I.press[2]) { st.turns = Math.max(0, st.turns - 10); O.clicks++; }
    if (I.press[3]) { st.core = !st.core; F.say(st.core ? 'Iron core in' : 'Iron core out', 2.5); }
    var amps = Math.max(0, I.knob * p.amps_per_click);
    var s = st.turns * amps * (st.core ? p.core_factor : 1);          // ampere-turns, times the core
    var n = clamp(Math.floor(s / 20 + 1e-9), 0, 9);                    // one paper clip for every 20
    if (n > st.n) O.clicks++;
    st.n = n;
    O.bar(n / 9, [190, 200, 255]);
    O.buzz(clamp(s / 180, 0, 1) * 0.8);
    O.btn[0] = [255, 140, 0]; O.btn[1] = st.turns > 0 ? [255, 140, 0] : null; O.btn[2] = st.core ? [190, 200, 255] : [40, 40, 55];   // button 2 takes turns off: lit while there are some
    O.read('Turns N', st.turns, '', 0, 'set');
    O.read('Current I', amps, 'A', 2, 'set');
    O.read('Iron core', st.core ? 'in' : 'out', '', null, 'set');
    O.read('Strength', s, st.core ? '(N × I × ' + p.core_factor + ')' : '(N × I)', 1, 'simulated');
    O.read('Paper clips picked up', n, '', 0, 'simulated');
    O.plot('Strength', s);
  };

  var HEAT = {                                                         // name, c in J/(kg·K), highest temperature °C (boiling point if under 300)
    water: ['Water', 4200, 100], oil: ['Oil', 2000, 300], sand: ['Sand', 800, 300],
    alcohol: ['Alcohol', 2400, 78], iron: ['Iron', 450, 300], copper: ['Copper', 390, 300]
  };
  impl.specific_heat = function (F) {
    var p = F.p, st = F.st, I = F.I, O = F.O, i, j;
    var sub = [HEAT[p.substance_a] || HEAT.water, HEAT[p.substance_b] || HEAT.oil], names = [sub[0][0], sub[1][0]];
    if (names[0] === names[1]) { names[0] += ' A'; names[1] += ' B'; }
    if (!st.T || I.press[p.reset_button]) {
      st.T = [Math.min(p.start_c, sub[0][2]), Math.min(p.start_c, sub[1][2])]; st.secs = 0; st.boil = [false, false];
    }
    if (F.g.on) st.secs += F.dt;
    // Both columns are bars on one temperature scale, the starting temperature up to the hotter of the two tops, so
    // the same height is the same temperature in both beakers.
    var hiT = Math.max(sub[0][2], sub[1][2]);
    for (j = 0; j < 2; j++) {
      var top = sub[j][2];
      if (F.g.on) st.T[j] = Math.min(top, st.T[j] + p.power_w / (p.mass_g / 1000 * sub[j][1]) * F.dt);   // dT = P dt / (m c)
      var boiling = F.g.on && top < 300 && st.T[j] >= top;
      if (boiling && !st.boil[j]) { O.beep(880, 120); F.say(names[j] + ' boils: it stays at ' + top + ' °C', 5); }
      st.boil[j] = boiling;
      if (boiling) O.sound('bubble');
      var share = hiT > p.start_c ? clamp((st.T[j] - p.start_c) / (hiT - p.start_c), 0, 1) : 1;
      var c = heatColor(share), k = boiling ? 0.6 + 0.4 * Math.random() : 1;
      for (i = 0; i < 3; i++) O.add((2 - i) * 3 + j * 2, c, k * clamp(share * 3 - i, 0, 1));
      O.read(names[j], st.T[j], boiling ? '°C (boiling)' : '°C', 1, 'simulated');
      O.plot(names[j] + ' °C', st.T[j]);
    }
    if (F.g.on) O.add(7, [255, 80, 0], 0.5);                           // the heaters are on
    if (F.g.button && F.g.on) O.btn[F.g.button - 1] = [255, 80, 0];    // and the button that switches them shows it
    O.btn[p.reset_button - 1] = [120, 120, 120];
    O.read('Heating time', st.secs, 's', 1, 'measured');
    O.read('Heat given to each Q = Pt', p.power_w * st.secs, 'J', 0, 'calculated');
    O.read('Heaters', F.g.on ? 'on' : 'off', '', null, 'set');
  };

  impl.stopwatch = function (F) {
    var p = F.p, st = F.st, I = F.I, O = F.O;
    if (st.acc == null) st.acc = 0;
    if (I.press[p.button]) {
      if (st.t0 == null) st.t0 = F.t; else { st.acc += F.t - st.t0; st.t0 = null; }
      O.beep(880, 50);
    }
    if (I.press[3]) { st.acc = 0; st.t0 = null; }
    var t = st.acc + (st.t0 != null ? F.t - st.t0 : 0);
    O.add(4, st.t0 != null ? [0, 255, 60] : [255, 160, 0], st.t0 != null && (t % 1) > 0.5 ? 0.2 : 1);
    O.read('Stopwatch', t, 's', 2, 'measured');
  };

  impl.motor_drive = function (F) {
    if (!F.g.on) return;
    var k = clamp(norm(F, F.p.source) * F.p.max, 0, 1);
    F.O.spin = Math.max(F.O.spin, k);
    F.O.read('Motor power', k * 100, '%', 0, srcKind(F.p.source, 'calculated'));
  };

  impl.map = function (F) {
    var p = F.p, O = F.O, c = hex(p.color);
    if (!F.g.on) return;
    var v = sourceValue(F, p.source);
    var k = p.in_max === p.in_min ? 0 : clamp((v - p.in_min) / (p.in_max - p.in_min), 0, 1);
    switch (p.target) {
      case 'led_brightness': O.fill(c, k); break;
      case 'led_hue': O.fill(heatColor(k), 0.9); break;
      case 'vibration': O.buzz(k); break;
      case 'motor': O.spin = Math.max(O.spin, k); break;
      case 'tone': if (k > 0.01) O.sing(150 + 900 * k, 0.4); break;
      default: O.bar(k, c);
    }
    O.read(p.label || p.source, v, p.unit, 1, srcKind(p.source, 'measured'));
    O.plot(p.label || p.source, v);
  };

  impl.alarm = function (F) {
    var p = F.p, O = F.O;
    if (!F.g.on) return;
    var v = sourceValue(F, p.source);
    var hit = p.direction === 'below' ? v < p.threshold : v > p.threshold;
    if (!hit) return;
    var blink = (F.t * 4) % 1 < 0.5;
    if (blink) O.fill(hex(p.color), 1);
    if (p.sound && blink) O.sing(1000, 0.4);
    if (p.vibrate) O.buzz(0.7);
    if (p.label) O.msg = p.label;
  };

  impl.light = function (F) {
    var p = F.p, O = F.O, c = hex(p.color), i;
    if (!F.g.on) return;
    switch (p.mode) {
      case 'blink': if ((F.t * p.hz) % 1 < 0.5) O.fill(c, 1); break;
      case 'pulse': O.fill(c, 0.5 + 0.5 * Math.sin(F.t * p.hz * 2 * Math.PI)); break;
      case 'rainbow': for (i = 0; i < 9; i++) O.add(i, hsv(F.t * p.hz * 60 + i * 40, 1, 1), 1); break;
      case 'sparkle': sparkle(F, 10 * p.hz, c); break;
      default: O.fill(c, 1);
    }
  };

  impl.sound = function (F) {
    var p = F.p, st = F.st, O = F.O;
    if (F.g.edge) st.t0 = F.t;
    if (st.t0 == null) return;
    var age = F.t - st.t0;
    if (p.mode === 'beep') { O.beep(p.hz, 150); st.t0 = null; }
    else if (p.mode === 'rising' || p.mode === 'falling') {
      if (age > 0.6) { st.t0 = null; return; }
      O.sing(p.hz * Math.pow(2, (p.mode === 'rising' ? 1 : -1) * age / 0.6), 0.45);
    } else if (p.mode === 'buzz') {
      if (age > 0.5) { st.t0 = null; return; }
      O.sing(110, 0.5); O.buzz(0.5);
    } else {
      if (age > 1.5) { st.t0 = null; return; }
      O.sing((age * 4) % 1 < 0.5 ? p.hz : p.hz * 1.5, 0.5);
    }
  };

  // ------------------------------------------------------------------ engine
  function parseGate(s) {
    var m = /^(hold|toggle|latch|pulse):([1-3])(?::([0-9.]+))?$/.exec(String(s || ''));
    if (!m) return { kind: 'always' };
    return { kind: m[1], btn: Number(m[2]), secs: m[3] ? Number(m[3]) : 3 };
  }

  function create(catalog) {
    var defs = {};
    ((catalog && catalog.effects) || []).forEach(function (e) { defs[e.id] = e; });
    var eng = { plan: null, items: [], lab: null, t: null, prev: null, say: null, brk: false, steps: [], lastClock: null };

    function coerce(spec, v) {
      if (v == null) return spec.def;
      if (spec.type === 'num') { v = Number(v); return isFinite(v) ? clamp(v, spec.min, spec.max) : spec.def; }
      if (spec.type === 'bool') return v === true || v === 'true';
      if (spec.type === 'enum') return spec.options.indexOf(v) >= 0 ? v : spec.def;
      return String(v);
    }

    eng.load = function (plan) {
      eng.plan = plan || { effects: [] };
      eng.lab = { added: [], poured: {}, hand: null, flame: null, resetReq: false };
      eng.say = null; eng.prev = null; eng.t = null;
      eng.items = (eng.plan.effects || []).filter(function (e) { return impl[e.effect]; }).map(function (e) {
        var p = {}, spec = (defs[e.effect] || {}).params || {}, given = e.params || {};
        Object.keys(spec).forEach(function (k) { p[k] = coerce(spec[k], given[k]); });
        return { id: e.effect, p: p, st: {}, gate: parseGate(e.gate), on: false, since: 0, until: 0 };
      });
    };

    // Ask for the big beaker to be washed out (the page's "Start again" button).
    // The clock jumped (a board connected, disconnected, restarted or lost lines): timings that were
    // in progress are not comparable with new ones, so the effects that time things start over.
    eng.restartTiming = function () { eng.brk = true; eng.steps = []; eng.lastClock = null; };

    eng.resetLab = function () { if (eng.lab) eng.lab.resetReq = true; };

    var STEP_HISTORY = 64;                              // clock steps kept to find the usual one
    // Outside the sensor's range (catalog.py HARDWARE) a reading is not a distance: a covered
    // sensor reports a few mm, nothing in view reports 32767 (the board sends 0 for a zone).
    function mm(d) { return (d == null || !(d >= DIST_MIN_MM) || d >= DIST_MAX_MM) ? null : +d; }
    function inputs(raw, dt, now) {
      var prev = eng.prev || {}, I = {};
      I.dist = mm(raw.dist);
      // The depth picture: 64 zones (row * 8 + col), each a distance or null, by the same rule;
      // null when there is no picture. zones_sim: the page made it up (no board).
      I.zones = null;
      if (raw.zones && raw.zones.length === 64) I.zones = Array.prototype.map.call(raw.zones, mm);
      I.zonesSim = !!(I.zones && raw.zones_sim);
      if (I.dist != null && prev.dist != null) {
        var v = -(I.dist - prev.dist) / dt;              // + = approaching
        I.dv = lerp(prev.dv || 0, clamp(v, -5000, 5000), 0.35);
      } else I.dv = 0;
      if (Math.abs(I.dv) < 3) I.dv = 0;
      // The sensor cannot report beyond its scale (IMU above); a reading at the end of it is only "at least".
      var ac = [+raw.ax || 0, +raw.ay || 0, raw.az == null ? 1 : +raw.az], gy = [+raw.gx || 0, +raw.gy || 0, +raw.gz || 0];
      I.clipA = ac.some(function (x) { return Math.abs(x) >= IMU.ACCEL_G - IMU.ACCEL_STEP; });
      I.clipG = gy.some(function (x) { return Math.abs(x) >= IMU.GYRO_DPS - IMU.GYRO_STEP; });
      I.ax = clamp(ac[0], -IMU.ACCEL_G, IMU.ACCEL_G); I.ay = clamp(ac[1], -IMU.ACCEL_G, IMU.ACCEL_G); I.az = clamp(ac[2], -IMU.ACCEL_G, IMU.ACCEL_G);
      I.gx = clamp(gy[0], -IMU.GYRO_DPS, IMU.GYRO_DPS); I.gy = clamp(gy[1], -IMU.GYRO_DPS, IMU.GYRO_DPS); I.gz = clamp(gy[2], -IMU.GYRO_DPS, IMU.GYRO_DPS);
      // Timing: the board's own clock (raw.dev, seconds) when a board is connected, else the page's.
      I.clock = raw.dev != null ? raw.dev : now;
      if (eng.lastClock != null && I.clock > eng.lastClock) { eng.steps.push(I.clock - eng.lastClock); if (eng.steps.length > STEP_HISTORY) eng.steps.shift(); }
      eng.lastClock = I.clock;
      I.res = eng.steps.length ? median(eng.steps) : dt;           // how finely a crossing time is known
      I.clockBreak = eng.brk; eng.brk = false;
      I.amag = Math.sqrt(I.ax * I.ax + I.ay * I.ay + I.az * I.az);
      I.adev = Math.abs(I.amag - 1);
      I.gyro = Math.sqrt(I.gx * I.gx + I.gy * I.gy + I.gz * I.gz);
      I.pitch = Math.atan2(I.ax, Math.sqrt(I.ay * I.ay + I.az * I.az)) * 180 / Math.PI;
      I.roll = Math.atan2(I.ay, I.az) * 180 / Math.PI;
      I.tilt = I.amag > 0.05 ? Math.acos(clamp(I.az / I.amag, -1, 1)) * 180 / Math.PI : 0;
      I.mic = clamp(+raw.mic || 0, 0, 1);
      I.knob = Math.round(+raw.knob || 0);
      I.down = [false]; I.press = [false];
      var counts = raw.presses || [0, 0, 0];
      for (var i = 0; i < 3; i++) {
        I.down.push(!!(raw.down && raw.down[i]));
        I.press.push(prev.counts ? counts[i] !== prev.counts[i] : false);
      }
      eng.prev = { dist: I.dist, dv: I.dv, counts: counts.slice() };
      return I;
    }

    eng.tick = function (raw, now) {
      var dt = eng.t == null ? 0.033 : clamp(now - eng.t, 0.001, 0.25);
      eng.t = now;
      var I = inputs(raw || {}, dt, now), O = new Out();
      function say(text, secs) { eng.say = { text: text, until: now + (secs || 3) }; }
      // A reagent with a flame colour recolours any flame for 8 s, with or without a beaker.
      (eng.plan.reagents || []).forEach(function (r) {
        if (!r.flame_color) return;
        O.btn[r.button - 1] = scale(hex(r.flame_color), 0.4);
        if (I.press[r.button]) {
          eng.lab.flame = { c: hex(r.flame_color), until: now + 8 };
          say('Into the flame: ' + r.name, 3);
        }
      });
      eng.items.forEach(function (it) {
        var g = it.gate, was = it.on, hit = g.btn ? I.press[g.btn] : false;
        if (g.kind === 'always') it.on = true;
        else if (g.kind === 'hold') it.on = I.down[g.btn];
        else if (g.kind === 'toggle') { if (hit) it.on = !it.on; }
        else if (g.kind === 'latch') { if (hit) it.on = true; }
        else if (g.kind === 'pulse') {
          if (hit) { it.until = now + g.secs; was = false; it.t0 = now; }
          it.on = now < it.until;
        }
        if (it.on && !was) it.t0 = now;
        var F = {
          I: I, O: O, p: it.p, spec: (defs[it.id] || {}).params || {}, st: it.st, t: now, dt: dt, lab: eng.lab, plan: eng.plan, say: say,
          g: { on: it.on, edge: it.on && !was, since: it.on ? now - (it.t0 == null ? now : it.t0) : 0, button: g.btn }
        };
        try { impl[it.id](F); } catch (e) { O.errors.push(it.id + ': ' + (e && e.message ? e.message : e)); }
      });
      for (var i = 0; i < 9; i++) {
        for (var c = 0; c < 3; c++) {
          var v = O.px[i][c];
          O.px[i][c] = isFinite(v) ? Math.round(clamp(v, 0, 255)) : 0;
        }
      }
      O.vib = isFinite(O.vib) ? clamp(O.vib, 0, 1) : 0;
      O.spin = isFinite(O.spin) ? clamp(O.spin, -1, 1) : 0;
      if (!O.ring && O.btn[2]) O.ring = O.btn[2];            // button 3's light is the knob ring
      if (!O.msg && eng.say && now < eng.say.until) O.msg = eng.say.text;
      if (!O.scene && eng.items.length) {                    // no effect drew a picture: name it after the first
        var it0 = eng.items[0];
        O.show(it0.id, { p: it0.p, st: it0.st, I: I, on: it0.on,
                         items: eng.items.map(function (it) { return { id: it.id, p: it.p, st: it.st, on: it.on }; }) });
      }
      if (!O.lcd) {                                          // no effect drew the small screen: main reading
        var r0 = O.reads[0], sum = [0, 0, 0], top = 0;
        for (i = 0; i < 9; i++) { sum[0] += O.px[i][0]; sum[1] += O.px[i][1]; sum[2] += O.px[i][2]; top = Math.max(top, O.px[i][0], O.px[i][1], O.px[i][2]); }
        var big = !r0 ? '' : typeof r0.value === 'number' ? (isFinite(r0.value) ? r0.value.toFixed(r0.digits) + (r0.err != null ? ' ± ' + r0.err.toFixed(r0.digits) : '') + ' ' + r0.unit : '-') : String(r0.value);
        O.screen(r0 ? r0.label : (eng.plan.title || ''), big, O.msg || (O.reads[1] ? O.reads[1].label : ''),
                 [sum[0] / 9, sum[1] / 9, sum[2] / 9], Math.max(O.vib, top / 255));
      }
      O.inputs = I;
      return O;
    };

    eng.load(null);
    return eng;
  }

  root.LabEngine = { create: create, IMU: IMU, HAND: HAND, keptFill: keptFill, pourShare: pourShare, POUR_SECS: POUR_SECS, DROP_ML: DROP_ML, jetFlow: jetFlow, median: median, periodStat: periodStat, impl: impl, hex: hex, indicatorColor: indicatorColor, depthColor: depthColor, depthSplit: depthSplit, titrationPh: titrationPh, tCritical: tCritical, ELEMENTS: ELEMENTS };
})(typeof window !== 'undefined' ? window : globalThis);
