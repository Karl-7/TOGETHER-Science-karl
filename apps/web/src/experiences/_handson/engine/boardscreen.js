/* The board's small screen, 160 x 80, on the page.
 *
 * 1. The drawer, written to be mirrored line by line in plain C between `// lab_draw begin` and
 *    `// lab_draw end` in firmware/project.yaml: integers only (a sine table in steps of 1/16384, floor
 *    and truncating division spelled out), so for the same tokens, accelerometer samples and clock both
 *    give the same list of drawing operations. tests/test_lab.py compiles the C block with g++ and
 *    compares the two lists exactly. Change both together.
 * 2. The wire: the one encoder of the page's picture (g) and event (e) tokens, and its fixed-point
 *    formatter.
 * 3. The pixels: Adafruit GFX's line, triangle, circle, round-rect and classic-font text, ported so the
 *    page's copy of the screen is pixel for pixel what the board's canvas holds.
 *
 * Plain script (no modules) so tests can load it into a bare JS context.
 */
(function (root) {
  'use strict';

  // ------------------------------------------------------------ 1. the drawer (mirror of the C block)
  var LAB_W = 160, LAB_H = 80, LAB_KV = 24, LAB_VLEN = 12, LAB_TEXT = 26, LAB_WIN = 16, LAB_WINS = 8;
  var LAB_NUM_MAX = 2147483647;            // a number is held in thousandths in 32 bits: beyond, it saturates
  // Which accelerometer axis runs along the screen's long side, and its sign: the same pair as in
  // firmware/project.yaml. NOT CHECKED ON A BOARD (README, "not yet tried").
  var LAB_LONG_AXIS = 1, LAB_LONG_SIGN = 1;
  var LAB_MEASURED = 0x6F34, LAB_CALC = 0x8DDF, LAB_SIM = 0xFE09, LAB_SET = 0xC65A;
  var LAB_GLASS = 0x9DB9, LAB_SHINE = 0xE75E, LAB_WHITE = 0xFFFF;
  var LAB_SIN = [
    0, 286, 572, 857, 1143, 1428, 1713, 1997, 2280, 2563, 2845, 3126, 3406, 3686, 3964, 4240, 4516, 4790, 5063, 5334,
    5604, 5872, 6138, 6402, 6664, 6924, 7182, 7438, 7692, 7943, 8192, 8438, 8682, 8923, 9162, 9397, 9630, 9860, 10087,
    10311, 10531, 10749, 10963, 11174, 11381, 11585, 11786, 11982, 12176, 12365, 12551, 12733, 12911, 13085, 13255,
    13421, 13583, 13741, 13894, 14044, 14189, 14330, 14466, 14598, 14726, 14849, 14968, 15082, 15191, 15296, 15396,
    15491, 15582, 15668, 15749, 15826, 15897, 15964, 16026, 16083, 16135, 16182, 16225, 16262, 16294, 16322, 16344,
    16362, 16374, 16382, 16384];

  // Integer arithmetic as C does it. Every value stays below 2^53, so a JS division is exact before it is
  // rounded; C needs 64 bits where a comment says so.
  function lab_idiv(a, b) { var q = a / b; return q < 0 ? Math.ceil(q) : Math.floor(q); }   // C's a / b
  function lab_fdiv(a, b) { return Math.floor(a / b); }                                       // floor
  function lab_rdiv(a, b) { return lab_fdiv(2 * a + b, 2 * b); }                              // nearest
  function lab_clamp(x, a, b) { return x < a ? a : x > b ? b : x; }
  function lab_sin(d) {
    d %= 360; if (d < 0) d += 360;
    if (d <= 90) return LAB_SIN[d];
    if (d <= 180) return LAB_SIN[180 - d];
    if (d <= 270) return -LAB_SIN[d - 180];
    return -LAB_SIN[360 - d];
  }
  function lab_cos(d) { return lab_sin(d + 90); }
  function lab_isqrt(n) {
    if (n <= 0) return 0;
    var x = 1, y;
    while (x * x < n) x *= 2;                    // a power of two at or above the root: Newton then only falls
    y = lab_fdiv(x + lab_fdiv(n, x), 2);
    while (y < x) { x = y; y = lab_fdiv(x + lab_fdiv(n, x), 2); }
    return x;
  }
  function lab_hash(i) { return Math.imul(i, -1640531535) >>> 0; }   // C: (uint32_t)i * 2654435761u
  function lab_g(d, h, z) { return lab_sin(d) * z - lab_cos(d) * h; }
  function lab_angle(h, z) {
    var lo = 0, hi = 180;
    while (lo < hi) { var mid = (lo + hi + 1) >> 1; if (lab_g(mid, h, z) <= 0) lo = mid; else hi = mid - 1; }
    if (lo < 180 && -lab_g(lo, h, z) > lab_g(lo + 1, h, z)) lo++;
    return lo;
  }
  function lab_hex1(c) {
    var k = c.charCodeAt(0);
    if (k >= 48 && k <= 57) return k - 48;
    if (k >= 97 && k <= 102) return k - 87;
    if (k >= 65 && k <= 70) return k - 55;
    return -1;
  }
  function lab_rgb565(rgb) {
    var r = (rgb >> 16) & 255, g = (rgb >> 8) & 255, b = rgb & 255;
    return ((r & 0xF8) << 8) | ((g & 0xFC) << 3) | (b >> 3);
  }
  // The one way a liquid's colour (the page's colour, as the engine gives it) becomes a fill on the screen,
  // for every vessel: its tint over the black screen, the colour with its grey part taken out (each
  // channel times chroma / max). A colourless liquid has no tint, so it is drawn as the glass outline and
  // the surface's highlight, not as a grey fill. Solids (lumps, grains) keep their own colour.
  function lab_tint(rgb) {
    var r = (rgb >> 16) & 255, g = (rgb >> 8) & 255, b = rgb & 255;
    var mx = r > g ? r : g, mn = r < g ? r : g;
    if (b > mx) mx = b;
    if (b < mn) mn = b;
    if (mx === 0) return 0;
    var s = mx - mn;
    return lab_rgb565((lab_idiv(r * s, mx) << 16) | (lab_idiv(g * s, mx) << 8) | lab_idiv(b * s, mx));
  }

  // The values of a picture or an event: up to LAB_KV keys of 2 letters, values of up to LAB_VLEN characters.
  function lab_kvnew() { return { key: [], val: [], nkv: 0 }; }
  function lab_find(kv, k) {
    for (var i = 0; i < kv.nkv; i++) if (kv.key[i] === k) return i;
    return -1;
  }
  // A decimal value in thousandths (3 decimals kept, the rest dropped), or def if it is not a number.
  function lab_num(kv, k, def) {
    var i = lab_find(kv, k);
    if (i < 0) return def;
    var s = kv.val[i], p = 0, neg = 0, any = 0, dec = -1, v = 0;
    if (s.charAt(0) === '-') { neg = 1; p = 1; }
    for (; p < s.length; p++) {
      var c = s.charCodeAt(p);
      if (c === 46 && dec < 0) { dec = 0; continue; }
      if (c < 48 || c > 57) return def;
      any = 1;
      if (dec < 0) v = v * 10 + (c - 48);
      else if (dec < 3) { v = v * 10 + (c - 48); dec++; }
    }
    if (!any) return def;
    if (dec < 0) dec = 0;
    while (dec < 3) { v *= 10; dec++; }
    if (v > LAB_NUM_MAX) v = LAB_NUM_MAX;
    return neg ? 0 - v : v;
  }
  function lab_col(kv, k) {
    var i = lab_find(kv, k);
    if (i < 0 || kv.val[i].length !== 6) return -1;
    var v = 0;
    for (var j = 0; j < 6; j++) { var h = lab_hex1(kv.val[i].charAt(j)); if (h < 0) return -1; v = v * 16 + h; }
    return v;
  }
  function lab_is(kv, k, want) { var i = lab_find(kv, k); return i >= 0 && kv.val[i] === want; }
  // n characters of s from `from`, at most max (C: into a buffer of max + 1).
  function lab_copy(s, from, n, max) { if (n > max) n = max; if (n < 0) n = 0; return s.substr(from, n); }

  function lab_text(st, r, g, b, level, l1, l2, l3) {
    st.dcol = lab_rgb565(((r & 255) << 16) | ((g & 255) << 8) | (b & 255));
    st.dlevel = lab_clamp(level, 0, 99);
    st.d1 = lab_copy(l1, 0, l1.length, 20);
    st.d2 = lab_copy(l2, 0, l2.length, 10);
    st.d3 = lab_copy(l3, 0, l3.length, 20);
    if (!st.kind) st.dirty = 1;
  }
  function lab_new() {
    return { kind: '', kv: lab_kvnew(), text: ['', ''], ntext: 0, dcol: 0, dlevel: 0, d1: '', d2: '', d3: '',
             tilt: 0, side: 1, prev: 0, havePrev: 0, ss: 0, nss: 0, wins: [0, 0, 0, 0, 0, 0, 0, 0], nwins: 0, wi: 0,
             gbuf: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], gsum: 0, gn: 0, gi: 0,
             fx: '', fxAt: 0, burst: 0, burstRate: 0, burstAt: 0, dirty: 1, anim: 0, mm: -1, frameUs: 0,
             gasOn: 0, gasN: 0, gasAt: 0, gasHits: 0, gx: [], gy: [], gvx: [], gvy: [] };
  }
  // How often the drawer draws while a picture moves, in microseconds (0: not known yet). The board sets it
  // from its tick and its measured drawing time (lab_drawn), the page's copy from its own frames.
  function lab_pace(st, us) { st.frameUs = us >>> 0; }
  // Whether things that come every `rate` (a second, in thousandths) can be seen apart: only with at least
  // two frames between them (sampling). Fewer, and a run of drops is drawn as a stream.
  function lab_blur(st, rate) { return st.frameUs > 0 && lab_fdiv(1000000000, rate) < 2 * st.frameUs; }   // C: 64 bits
  // How many drops of the burst have left the tap by now: drop j leaves at burstAt + j / rate.
  function lab_released(st, now) {
    if (st.burst <= 0) return 0;
    var e = (now - st.burstAt) | 0;               // C: (int32_t)(now - burstAt), the clock wraps
    if (e < 0) return 0;
    if (e >= lab_fdiv((st.burst - 1) * 1000000, st.burstRate)) return st.burst;   // C: 64 bits
    return lab_fdiv((e + 1) * st.burstRate + 1000000 - 1, 1000000);   // the j with j * 1e6 < (e + 1) * rate; C: 64 bits
  }
  function lab_kv(s, i, n, into, stop) {         // (,<key>=<val>)* from s[i]; returns where it stopped
    while (i < n && s.charAt(i) === ',' && into.nkv < LAB_KV) {
      var a = ++i, eq = -1;
      while (i < n && s.charAt(i) !== ',' && !(stop && s.charAt(i) === '|')) { if (s.charAt(i) === '=' && eq < 0) eq = i; i++; }
      if (eq < 0) continue;
      into.key[into.nkv] = lab_copy(s, a, eq - a, 2);
      into.val[into.nkv] = lab_copy(s, eq + 1, i - eq - 1, LAB_VLEN);
      into.nkv++;
    }
    return i;
  }
  // One token of the fx line, its letter apart: s is the rest, n characters (C: not 0-terminated).
  function lab_take(st, letter, s, now) {
    var n = s.length, i, k;
    if (letter === 'd') {
      var p = [0, 0, 0], np = 0, rgb = [0, 0, 0], c;
      if (n < 9) return;
      for (i = 8; i < n && np < 3; i++) if (s.charAt(i) === '|') p[np++] = i;
      if (np < 3) return;
      for (c = 0; c < 3; c++) {
        var hi = lab_hex1(s.charAt(2 * c)), lo = lab_hex1(s.charAt(2 * c + 1));
        rgb[c] = (hi < 0 ? 0 : hi) * 16 + (lo < 0 ? 0 : lo);
      }
      var d6 = s.charCodeAt(6), d7 = s.charCodeAt(7);
      var level = (d6 >= 48 && d6 <= 57 ? d6 - 48 : 0) * 10 + (d7 >= 48 && d7 <= 57 ? d7 - 48 : 0);
      lab_text(st, rgb[0], rgb[1], rgb[2], level, lab_copy(s, p[0] + 1, p[1] - p[0] - 1, 20),
               lab_copy(s, p[1] + 1, p[2] - p[1] - 1, 10), lab_copy(s, p[2] + 1, n - p[2] - 1, 20));
      return;
    }
    if (letter === 'e') {
      var ev = lab_kvnew();
      i = 0;
      while (i < n && s.charAt(i) !== ',') i++;
      lab_kv(s, i, n, ev, 0);
      if (n >= 4 && s.substr(0, 4) === 'drop' && (n === 4 || s.charAt(4) === ',')) {
        var nd = lab_idiv(lab_num(ev, 'n', 0), 1000), rate = lab_num(ev, 'r', 0);
        // A burst that comes while one is still running adds to the drops still to leave the tap: their sum
        // leaves from now, at the new rate (at most as many as a number on the wire can count).
        if (nd > 0 && rate > 0) {
          var sum = st.burst - lab_released(st, now) + nd, most = lab_idiv(LAB_NUM_MAX, 1000);
          st.burst = sum > most ? most : sum;
          st.burstRate = rate;
          st.burstAt = now;
          st.dirty = 1;
        }
      }
      return;
    }
    if (letter !== 'g' || n < 1) return;
    var was = st.kind;
    st.dirty = 1;
    if (s.charAt(0) === '0') { st.kind = ''; st.kv.nkv = 0; st.ntext = 0; st.fx = ''; return; }
    st.kind = s.charAt(0);
    if (was !== st.kind) st.gasOn = 0;             // a new picture: the gas starts again from its seed
    st.kv.nkv = 0; st.ntext = 0;
    i = lab_kv(s, 1, n, st.kv, 1);
    while (i < n && s.charAt(i) !== '|') i++;
    while (i < n && s.charAt(i) === '|' && st.ntext < 2) {
      var a = ++i;
      while (i < n && s.charAt(i) !== '|') i++;
      st.text[st.ntext] = lab_copy(s, a, i - a, LAB_TEXT + 1);
      st.ntext++;
    }
    k = lab_find(st.kv, 'fx');
    var fx = k < 0 ? '' : st.kv.val[k];
    if (was !== st.kind || fx !== st.fx) { st.fx = lab_copy(fx, 0, fx.length, LAB_VLEN); st.fxAt = now; }
  }
  // The board's own tilt (whole degrees, the engine's acos(az/|a|), none below 0.05 g as there) and the
  // side the vessel tips to: the sign of gravity along the screen's long axis, held until the mean of that
  // component over its last n (up to LAB_WIN) samples is further from 0 than 3 standard errors of such a
  // mean, 3 sigma / sqrt(n) (3: the usual convention). sigma, the accelerometer's own scatter, is
  // estimated from the data: the variance of one sample to the next is twice the noise variance, summed
  // over windows of LAB_WIN samples, and the median of the last LAB_WINS windows is taken (the stillest
  // would be too small, and the tilt is then sure too soon). It is never taken below the quantisation of
  // a 1 mg step (variance 1/12 mg^2). Everything is multiplied by 12 to stay in integers:
  // rest = 12 * sum = 12 * 2 * LAB_WIN * variance, floor 2 * LAB_WIN; the test (S/n)^2 > 9 sigma^2 / n
  // for the sum S of the n samples is then S^2 * 2 * LAB_WIN * 12 > 9 * n * rest.
  // C mirror: ss, wins, gsum and the products need 64 bits (4000^2 * 384 > 2^31).
  function lab_sense(st, ax, ay, az) {
    ax = lab_clamp(ax, -4000, 4000); ay = lab_clamp(ay, -4000, 4000); az = lab_clamp(az, -4000, 4000);
    var a = [ax, ay, az], tilt = 0, i;
    if (ax * ax + ay * ay + az * az >= 2500) tilt = lab_angle(lab_isqrt(ax * ax + ay * ay), az);
    var gl = LAB_LONG_SIGN * a[LAB_LONG_AXIS];
    if (st.havePrev) {
      var d = gl - st.prev;
      st.ss += d * d; st.nss++;
      if (st.nss === LAB_WIN) {
        st.wins[st.wi] = st.ss; st.wi = (st.wi + 1) % LAB_WINS;
        if (st.nwins < LAB_WINS) st.nwins++;
        st.ss = 0; st.nss = 0;
      }
    }
    st.prev = gl; st.havePrev = 1;
    if (st.gn === LAB_WIN) st.gsum -= st.gbuf[st.gi]; else st.gn++;
    st.gbuf[st.gi] = gl; st.gsum += gl; st.gi = (st.gi + 1) % LAB_WIN;
    var side = st.side;
    if (st.nwins > 0) {
      var w = [], j;                              // the windows in order (insertion), for their median
      for (i = 0; i < st.nwins; i++) {
        for (j = i; j > 0 && w[j - 1] > st.wins[i]; j--) w[j] = w[j - 1];
        w[j] = st.wins[i];
      }
      var rest = w[(st.nwins - 1) >> 1] * 12;
      if (rest < 2 * LAB_WIN) rest = 2 * LAB_WIN;
      if (st.gsum * st.gsum * 2 * LAB_WIN * 12 > 9 * st.gn * rest) side = st.gsum > 0 ? 1 : -1;
    }
    if (tilt !== st.tilt || side !== st.side) st.dirty = 1;
    st.tilt = tilt; st.side = side;
  }

  function lab_mx(m, x) { return m > 0 ? x : LAB_W - 1 - x; }
  function lab_mline(g, m, x0, y0, x1, y1, c) { g.line(lab_mx(m, x0), y0, lab_mx(m, x1), y1, c); }
  function lab_mfill(g, m, x, y, w, h, c) { if (w <= 0 || h <= 0) return; g.fill(m > 0 ? x : LAB_W - x - w, y, w, h, c); }
  function lab_kind_color(k) { return k === 'm' ? LAB_MEASURED : k === 'c' ? LAB_CALC : k === 's' ? LAB_SIM : LAB_SET; }
  function lab_draw_lines(st, g) {
    for (var i = 0; i < st.ntext; i++) {
      if (!st.text[i]) continue;
      g.text(0, i === 0 ? 0 : LAB_H - 8, 1, lab_kind_color(st.text[i].charAt(0)), st.text[i].slice(1));
    }
  }
  // The measured tilt, in the measured colour with its number (the font is ASCII: no degree sign).
  function lab_draw_tilt(g, x, y, tilt) { g.text(x, y, 1, LAB_MEASURED, 'tilt ' + String(tilt) + ' deg'); }

  // The small beaker in the hand: drawn LAB_HANDH px high, pivoting about its pouring lip (top right corner
  // when upright), its width from the aspect the page sends (ha = width / height of the engine's beaker),
  // at most the screen's width. The big beaker stands to the right, under the lip. Layout only: no engine
  // number lives here.
  var LAB_LIPX = 96, LAB_LIPY = 34, LAB_HANDH = 36, LAB_BX0 = 108, LAB_BX1 = 155, LAB_BTOP = 46, LAB_BBOT = 71;
  function lab_pt(f, m, bx, by, out) {             // a point of the beaker's frame (1/16 px) on the screen
    var dx = bx - f.W16, dy = by - f.H16;
    var rx = lab_rdiv(dx * f.C + dy * f.S, 16384), ry = lab_rdiv(-dx * f.S + dy * f.C, 16384);
    out[0] = lab_mx(m, lab_rdiv(f.x0 * 16 + rx, 16)); out[1] = lab_rdiv(f.y0 * 16 - ry, 16);
  }
  function lab_push(poly, x, y) { poly.x[poly.n] = x; poly.y[poly.n] = y; poly.n++; }   // at most 5
  function lab_draw_fx(st, g, m, now, bl, bc) {
    var age = (now - st.fxAt) >>> 0, top = LAB_BBOT - bl, i, h, hot, o, x;
    if (lab_is(st.kv, 'fx', 'fizz') || lab_is(st.kv, 'fx', 'explode')) {
      var nb = lab_is(st.kv, 'fx', 'explode') ? 10 : age < 6000 ? 8 : 3;
      if (bl >= 3) {
        for (i = 0; i < nb; i++) {
          h = lab_hash(i + 1);
          var period = 900 + (h >>> 8) % 600, ph = ((age + (h >>> 4)) >>> 0) % period;
          var y = LAB_BBOT - 2 - lab_fdiv(ph * (bl - 2), period);
          g.ring(lab_mx(m, LAB_BX0 + 3 + h % 42), y, 1, LAB_WHITE);
        }
      }
      st.anim = 1;
    }
    if (lab_is(st.kv, 'fx', 'explode')) {
      if (age < 1200) {
        var r = 2 + lab_fdiv(age, 100);
        g.disc(lab_mx(m, (LAB_BX0 + LAB_BX1) >> 1), LAB_BTOP - 6, r, 0xFC60);
        g.disc(lab_mx(m, (LAB_BX0 + LAB_BX1) >> 1), LAB_BTOP - 6, r >> 1, LAB_WHITE);
      } else if (age < 4200) {
        for (i = 0; i < 6; i++) {
          h = lab_hash(i + 7);
          var rise = lab_fdiv(age - 1200, 100);
          g.disc(lab_mx(m, LAB_BX0 + 6 + h % 36), LAB_BTOP - 4 - rise - (h >>> 8) % 6, 2, 0x8452);
        }
      }
    } else if (lab_is(st.kv, 'fx', 'precipitate')) {
      var k = age < 4000 ? age : 4000;
      for (i = 0; i < 14 && bl > 1; i++) {
        h = lab_hash(i + 3);
        var y0 = top + (h >>> 8) % bl, yy = y0 + lab_fdiv((LAB_BBOT - 1 - y0) * k, 4000);
        lab_mfill(g, m, LAB_BX0 + 2 + h % 44, yy, 1, 1, lab_rgb565(bc < 0 ? 0xFFFFFF : bc));
      }
      if (age < 4000) st.anim = 1;
    } else if (lab_is(st.kv, 'fx', 'flash')) {
      if (age < 500) {
        lab_mline(g, m, LAB_BX0 - 2, LAB_BTOP - 2, LAB_BX1 + 2, LAB_BTOP - 2, LAB_WHITE);
        lab_mline(g, m, LAB_BX0 - 2, LAB_BTOP - 2, LAB_BX0 - 2, LAB_BBOT, LAB_WHITE);
        lab_mline(g, m, LAB_BX1 + 2, LAB_BTOP - 2, LAB_BX1 + 2, LAB_BBOT, LAB_WHITE);
        st.anim = 1;
      }
    } else if (lab_is(st.kv, 'fx', 'heat') || lab_is(st.kv, 'fx', 'cool')) {
      hot = lab_is(st.kv, 'fx', 'heat');
      for (i = 0; i < 3; i++) {
        o = (lab_fdiv(age, 150) + i) % 4; x = LAB_BX0 + 10 + i * 14;
        if (hot) lab_mline(g, m, x, LAB_BTOP - 3 - o, x + 3, LAB_BTOP - 6 - o, 0xF986);
        else if (bl >= 4) g.ring(lab_mx(m, x), top + 2 + o % 2, 1, 0x341F);
      }
      st.anim = 1;
    } else if (lab_is(st.kv, 'fx', 'smoke')) {
      if (age < 4000) {
        for (i = 0; i < 5; i++) {
          h = lab_hash(i + 11);
          g.disc(lab_mx(m, LAB_BX0 + 6 + h % 36), LAB_BTOP - 4 - lab_fdiv(age, 120) % 20, 2, 0x8452);
        }
        st.anim = 1;
      }
    } else if (lab_is(st.kv, 'fx', 'glow')) {
      if (lab_fdiv(age, 400) % 2 === 0 && bl > 0) lab_mline(g, m, LAB_BX0 + 1, top, LAB_BX1 - 1, top, lab_rgb565(bc < 0 ? 0xFFFFFF : bc));
      st.anim = 1;
    }
  }
  // The hand's beaker in its own frame, in 1/16 px: x across from the far wall to the lip wall, y up from
  // the base. The liquid's area is conserved as it tips (the engine's pour rule, D3): while the surface
  // meets both walls it passes through the middle at the upright height LH; once it meets the base the
  // liquid is a right triangle of area LH * W. `head` is how far the surface stands above the lip, so
  // there is a stream exactly when the engine's rule says the surface is over the lip.
  function lab_draw_reagents(st, g, now) {
    var m = st.side, th = st.tilt > 90 ? 90 : st.tilt, i, P = [0, 0], Q = [0, 0];
    var W16 = lab_clamp(lab_rdiv(LAB_HANDH * 16 * lab_num(st.kv, 'ha', 0), 1000), 0, LAB_W * 16), W = W16 >> 4;
    var f = { x0: LAB_LIPX, y0: LAB_LIPY, S: lab_sin(th), C: lab_cos(th), W16: W16, H16: LAB_HANDH * 16 };
    var bc = lab_col(st.kv, 'bc');
    var bl = lab_rdiv(lab_clamp(lab_num(st.kv, 'bl', 0), 0, 1000) * (LAB_BBOT - LAB_BTOP - 1), 1000);
    lab_mline(g, m, LAB_BX0, LAB_BTOP, LAB_BX0, LAB_BBOT, LAB_GLASS);
    lab_mline(g, m, LAB_BX0, LAB_BBOT, LAB_BX1, LAB_BBOT, LAB_GLASS);
    lab_mline(g, m, LAB_BX1, LAB_BBOT, LAB_BX1, LAB_BTOP, LAB_GLASS);
    if (bl > 0) {
      lab_mfill(g, m, LAB_BX0 + 1, LAB_BBOT - bl, LAB_BX1 - LAB_BX0 - 1, bl, bc < 0 ? 0 : lab_tint(bc));
      lab_mline(g, m, LAB_BX0 + 1, LAB_BBOT - bl, LAB_BX1 - 1, LAB_BBOT - bl, LAB_SHINE);
    }
    lab_draw_fx(st, g, m, now, bl, bc);
    if (W < 4) return;
    var A = [0, 0], B = [0, 0], C = [0, 0], D = [0, 0];
    lab_pt(f, m, 0, f.H16, A); lab_pt(f, m, 0, 0, B); lab_pt(f, m, f.W16, 0, C); lab_pt(f, m, f.W16, f.H16, D);
    var l = lab_clamp(lab_num(st.kv, 'hl', 0), 0, 1000), LH = lab_fdiv(l * f.H16, 1000);
    var poly = { x: [0, 0, 0, 0, 0], y: [0, 0, 0, 0, 0], n: 0 }, s0x = 0, s0y = 0, s1x = 0, s1y = 0, head = 0;
    if (l > 0) {
      if (f.C === 0) head = LH;
      else {
        var half = lab_fdiv(f.W16 * f.S, 2 * f.C), yL = LH - half, yR = LH + half;
        if (yL >= 0) {
          lab_push(poly, 0, 0); lab_push(poly, f.W16, 0);
          s0x = 0; s0y = yL;
          if (yR <= f.H16) { lab_push(poly, f.W16, yR); s1x = f.W16; s1y = yR; }
          else {
            var xc = (f.W16 >> 1) + lab_fdiv((f.H16 - LH) * f.C, f.S);
            lab_push(poly, f.W16, f.H16); lab_push(poly, xc, f.H16);
            s1x = xc; s1y = f.H16; head = yR - f.H16;
          }
          lab_push(poly, 0, yL);
        } else {
          // C mirror: 2 * LH * W16 * C reaches about 1.1e10: 64 bits.
          var a = lab_isqrt(lab_fdiv(2 * LH * f.W16 * f.C, f.S));
          if (a > f.W16) a = f.W16;
          var b = lab_fdiv(a * f.S, f.C);
          lab_push(poly, f.W16 - a, 0); lab_push(poly, f.W16, 0);
          s0x = f.W16 - a; s0y = 0;
          if (b <= f.H16) { lab_push(poly, f.W16, b); s1x = f.W16; s1y = b; }
          else {
            var xh = f.W16 - a + lab_fdiv(f.H16 * f.C, f.S);
            lab_push(poly, f.W16, f.H16); lab_push(poly, xh, f.H16);
            s1x = xh; s1y = f.H16; head = b - f.H16;
          }
        }
      }
    }
    var hc = lab_col(st.kv, 'hc'), lumps = lab_is(st.kv, 'hm', 'lumps');
    var liquid = hc < 0 ? 0 : lumps ? lab_rgb565(hc) : lab_tint(hc);
    if (!lumps && poly.n >= 3) {
      var p0 = [0, 0];
      lab_pt(f, m, poly.x[0], poly.y[0], p0);
      for (i = 1; i + 1 < poly.n; i++) {
        lab_pt(f, m, poly.x[i], poly.y[i], P); lab_pt(f, m, poly.x[i + 1], poly.y[i + 1], Q);
        g.tri(p0[0], p0[1], P[0], P[1], Q[0], Q[1], liquid);
      }
      lab_pt(f, m, s0x, s0y, P); lab_pt(f, m, s1x, s1y, Q);
      g.line(P[0], P[1], Q[0], Q[1], LAB_SHINE);
    }
    if (lumps) {
      var nk = lab_idiv(lab_num(st.kv, 'hn', 0), 1000);
      for (i = 0; i < nk && i < 9; i++) {
        lab_pt(f, m, f.W16 - 48 - (i % 3) * 80, 48 + lab_fdiv(i, 3) * 80, P);
        g.disc(P[0], P[1], 2, liquid);
      }
    }
    var grains = lab_rdiv(lab_clamp(lab_num(st.kv, 'hg', 0), 0, 1000) * 12, 1000), gc = lab_col(st.kv, 'gc');
    for (i = 0; i < grains && W > 4; i++) {
      var hh = lab_hash(i + 5);
      lab_pt(f, m, 32 + hh % ((W - 4) * 16), 16 + (hh >>> 8) % 32, P);
      g.fill(P[0], P[1], 2, 2, gc < 0 ? LAB_WHITE : lab_rgb565(gc));
    }
    g.line(A[0], A[1], B[0], B[1], LAB_GLASS);
    g.line(B[0], B[1], C[0], C[1], LAB_GLASS);
    g.line(C[0], C[1], D[0], D[1], LAB_GLASS);
    // The stream: only while the page's gate is open (sg: something pourable in hand, not being shaken)
    // and the surface is over the lip. The sheet of liquid over a lip is 2/3 of the head deep (critical
    // depth over a broad-crested weir), drawn 1 to 3 px; its top edge is the highlight, so a colourless
    // stream shows as a highlight line as the colourless liquid does.
    if (lab_num(st.kv, 'sg', 0) > 0 && head > 0) {
      var tx = 120, ty = LAB_BBOT - 1 - bl, thick = lab_clamp(lab_rdiv(2 * head, 3 * 16), 1, 3);
      var lx = LAB_LIPX, ly = LAB_LIPY;
      for (var j = 0; j < 8; j++) {
        var xa = lx + lab_idiv((tx - lx) * j, 8), ya = ly + lab_idiv((ty - ly) * j * j, 64);
        var xb = lx + lab_idiv((tx - lx) * (j + 1), 8), yb = ly + lab_idiv((ty - ly) * (j + 1) * (j + 1), 64);
        lab_mline(g, m, xa, ya, xb, yb, LAB_SHINE);
        for (var t = 1; t <= thick; t++) lab_mline(g, m, xa + t, ya, xb + t, yb, liquid);
      }
      st.anim = 1;
    }
    lab_draw_tilt(g, 0, LAB_H - 18, st.tilt);
  }

  // Titration: the burette above a conical flask. Drops fall under gravity on the board's own clock, at
  // the drawing's scale: the flask is drawn LAB_FLASK_PX high for a 250 mL narrow-neck conical flask's
  // 145 mm (a typical 250 mL conical flask, not checked). g = 9.807 m/s^2 (standard gravity).
  var LAB_TX = 77, LAB_TIP = 47, LAB_FNECK = 54, LAB_FBOT = 71, LAB_FLASK_PX = 23, LAB_FLASK_MM = 145, LAB_G_MM = 9807;
  function lab_fall(t) {                           // px fallen after t ms; C: 64 bits (about 2.3e13)
    if (t > 10000) return 1 << 20;
    return lab_fdiv(LAB_G_MM * LAB_FLASK_PX * t * t, 2 * LAB_FLASK_MM * 1000000);
  }
  function lab_fx_l(y) { return LAB_TX - 4 - lab_idiv((y - LAB_FNECK) * 14, LAB_FBOT - LAB_FNECK); }
  function lab_fx_r(y) { return LAB_TX + 4 + lab_idiv((y - LAB_FNECK) * 14, LAB_FBOT - LAB_FNECK); }
  function lab_draw_titration(st, g, now) {
    var tc = lab_col(st.kv, 'tc'), bc = lab_col(st.kv, 'bc'), cc = lab_col(st.kv, 'cc'), i, j, y;
    // A falling drop of clear titrant is seen by the light it catches: drawn in the highlight colour.
    var tcol = tc < 0 ? 0 : lab_tint(tc), drop = LAB_SHINE;
    var bh = lab_rdiv(lab_clamp(lab_num(st.kv, 'bu', 0), 0, 1000) * 29, 1000);
    g.line(LAB_TX - 3, 10, LAB_TX - 3, 40, LAB_GLASS);
    g.line(LAB_TX + 3, 10, LAB_TX + 3, 40, LAB_GLASS);
    if (bh > 0) {
      g.fill(LAB_TX - 2, 40 - bh, 5, bh, tcol);
      g.line(LAB_TX - 2, 40 - bh, LAB_TX + 2, 40 - bh, LAB_SHINE);
    }
    for (i = 0; i <= 5; i++) g.line(LAB_TX - 5, 11 + lab_idiv(i * 28, 5), LAB_TX - 4, 11 + lab_idiv(i * 28, 5), LAB_GLASS);
    var ta = lab_num(st.kv, 'ta', 0), tb = lab_num(st.kv, 'tb', 1000);
    // C mirror: (tilt * 1000 - ta) * 1000 needs 64 bits.
    var k = tb > 0 ? lab_clamp(lab_fdiv((st.tilt * 1000 - ta) * 1000, tb), 0, 1000) : 0;
    var ang = lab_idiv(k * 90, 1000);
    var hx = lab_rdiv(6 * lab_cos(ang), 16384), hy = lab_rdiv(6 * lab_sin(ang), 16384);
    g.fill(LAB_TX - 2, 41, 5, 3, LAB_GLASS);
    g.line(LAB_TX - hx, 42 + hy, LAB_TX + hx, 42 - hy, LAB_MEASURED);
    g.line(LAB_TX, 44, LAB_TX, LAB_TIP - 1, LAB_GLASS);
    lab_draw_tilt(g, 88, 38, st.tilt);
    var lh = lab_rdiv(lab_clamp(lab_num(st.kv, 'fl', 0), 0, 1000) * (LAB_FBOT - LAB_FNECK - 1), 1000);
    var top = LAB_FBOT - 1 - lh;
    if (lh > 0) {
      var c = bc < 0 ? 0 : lab_tint(bc);
      var xl = lab_fx_l(top) + 1, xr = lab_fx_r(top) - 1, bl = lab_fx_l(LAB_FBOT - 1) + 1, br = lab_fx_r(LAB_FBOT - 1) - 1;
      g.tri(xl, top, xr, top, br, LAB_FBOT - 1, c);
      g.tri(xl, top, br, LAB_FBOT - 1, bl, LAB_FBOT - 1, c);
      g.line(xl, top, xr, top, LAB_SHINE);
      var cs = lab_clamp(lab_num(st.kv, 'cs', 0), 0, 1000);
      if (cs > 0 && lh >= 4 && cc >= 0) g.disc(LAB_TX, top + 2, 1 + lab_idiv(cs * 3, 1000), lab_tint(cc));
    }
    g.line(LAB_TX - 4, 48, LAB_TX - 4, LAB_FNECK, LAB_GLASS);
    g.line(LAB_TX + 4, 48, LAB_TX + 4, LAB_FNECK, LAB_GLASS);
    g.line(LAB_TX - 4, LAB_FNECK, lab_fx_l(LAB_FBOT), LAB_FBOT, LAB_GLASS);
    g.line(LAB_TX + 4, LAB_FNECK, lab_fx_r(LAB_FBOT), LAB_FBOT, LAB_GLASS);
    g.line(lab_fx_l(LAB_FBOT), LAB_FBOT, lab_fx_r(LAB_FBOT), LAB_FBOT, LAB_GLASS);
    var dr = lab_num(st.kv, 'dr', 0), fallPx = top - LAB_TIP;
    if (lab_num(st.kv, 'sw', 0) > 0 || (dr > 0 && lab_blur(st, dr))) g.line(LAB_TX, LAB_TIP, LAB_TX, top, drop);
    else if (dr > 0 && fallPx > 0) {
      var P = lab_fdiv(1000000, dr);             // ms between drops (dr is drops a second, in thousandths)
      if (P < 1) P = 1;
      var born = (now - now % P) >>> 0;
      for (i = 0; i < 16; i++) {
        y = lab_fall((now - born) >>> 0);
        if (y >= fallPx) break;
        g.fill(LAB_TX, LAB_TIP + y, 1, 2, drop);
        if (born < P) break;
        born = (born - P) >>> 0;
      }
      st.anim = 1;
    }
    if (st.burst > 0 && fallPx > 0) {
      // The drops out of the tap, newest first: each older one is further down, so the first to have
      // landed ends the run. Seen apart they are drops; too close in time (lab_blur), one stream.
      var out = lab_released(st, now), blur = lab_blur(st, st.burstRate), y0 = -1, y1 = -1;
      for (j = out - 1; j >= 0; j--) {
        // C mirror: j * 1000000 needs 64 bits; the sum wraps as the 32-bit clock does.
        var at = (st.burstAt + lab_fdiv(j * 1000000, st.burstRate)) >>> 0;
        y = lab_fall((now - at) >>> 0);
        if (y >= fallPx) break;
        if (y0 < 0) y0 = y;
        y1 = y;
        if (!blur) g.fill(LAB_TX, LAB_TIP + y, 1, 2, drop);
      }
      if (blur && y0 >= 0) g.line(LAB_TX, LAB_TIP + y0, LAB_TX, LAB_TIP + (y1 + 1 < fallPx ? y1 + 1 : fallPx), drop);
      if (out < st.burst || y0 >= 0) st.anim = 1;
    }
    if (lab_num(st.kv, 'en', 0) > 0) g.text(136, 10, 1, LAB_WHITE, 'END');
  }
  // ---- the board's own distance, for the gap, the coil and the piston (D10)
  // In mm as the engine takes it: below 20 mm (a covered sensor) or from 4000 mm (nothing in view) there is
  // no reading, -1 (the VL53L5CX's published range, engine.js DIST_MIN_MM / DIST_MAX_MM).
  var LAB_DMIN = 20, LAB_DMAX = 4000;
  function lab_range(st, mm) {
    var d = mm >= LAB_DMIN && mm < LAB_DMAX ? mm : -1;
    if (d !== st.mm && (st.kind === 'P' || st.kind === 'F')) st.dirty = 1;
    st.mm = d;
  }
  // A measured distance with its number, in the measured colour, on a black patch (lines may run under it).
  function lab_draw_mm(g, x, y, label, mm) {
    var s = mm < 0 ? label + 'no reading' : label + String(mm) + ' mm';
    g.fill(x, y - 1, 6 * s.length + 1, 10, 0);
    g.text(x + 1, y, 1, LAB_MEASURED, s);
  }
  // An arrowhead at (x, y) px pointing along (sx, sy) (any length, 1/16 px): two 3 px strokes 30 degrees off.
  function lab_head(g, x, y, sx, sy, c) {
    var n = lab_isqrt(sx * sx + sy * sy), k;
    if (n <= 0) return;
    for (k = -1; k <= 1; k += 2) {
      var bx = lab_rdiv(-sx * 48, n), by = lab_rdiv(-sy * 48, n);           // 3 px back, in 1/16 px
      var rx = lab_rdiv(bx * lab_cos(30) - k * by * lab_sin(30), 16384), ry = lab_rdiv(k * bx * lab_sin(30) + by * lab_cos(30), 16384);
      g.line(x, y, x + lab_rdiv(rx, 16), y + lab_rdiv(ry, 16), c);
    }
  }
  function lab_arrow(g, x, y, len, dir, c) {      // a horizontal arrow from x, len px long, dir +1 right / -1 left
    g.line(x, y, x + dir * len, y, c);
    lab_head(g, x + dir * len, y, dir * 16, 0, c);
  }
  // Where an arrow from x, len px long that way, starts so that all of it (tip and head) is on the screen.
  function lab_arrow_x(x, len, dir) { return dir < 0 ? (x < len ? len : x) : (x > LAB_W - 1 - len ? LAB_W - 1 - len : x); }
  var LAB_POLE_N = 0xF904, LAB_POLE_S = 0xC618, LAB_FIELD = 0x7BEF, LAB_YELLOW = 0xFFE0, LAB_COPPER = 0xDBA6;
  // A bar magnet seen from the side: its S half from x0, its N half to x1 (either way round), letters on.
  function lab_bar(g, xs, xn, y, h) {
    var lo = xs < xn ? xs : xn, hi = xs < xn ? xn : xs, mid = (lo + hi) >> 1;
    g.fill(lo, y - h, mid - lo, 2 * h, xs < xn ? LAB_POLE_S : LAB_POLE_N);
    g.fill(mid, y - h, hi - mid, 2 * h, xs < xn ? LAB_POLE_N : LAB_POLE_S);
    if (mid - lo >= 6) {
      g.text(lo + ((mid - lo - 5) >> 1), y - 3, 1, 0, xs < xn ? 'S' : 'N');
      g.text(mid + ((hi - mid - 5) >> 1), y - 3, 1, 0, xs < xn ? 'N' : 'S');
    }
  }

  // ---- F pair: two bar magnets in the pole model (D6). Each magnet is a pole at each end, ml apart; the
  // field is the sum of the four poles' 1/r^2 fields, its lines traced from the north poles in 2 px steps
  // until they reach a south pole, turn back (a neutral point), or leave the picture. The scale fits two
  // magnets and the gap up to far_mm across the screen (the experiment's own numbers). The gap is the
  // board's own distance (measured, green); the other magnet and the force arrows are the model.
  var LAB_PX0 = 4, LAB_PW = 152, LAB_PAXY = 34, LAB_FSTEP = 32, LAB_FSTEPS = 100, LAB_FLINES = 8, LAB_FK = 1125899906842624;   // 2^50
  // The field at (x, y) (1/16 px) of n poles at px[i], py[i] with signs q[i]: out = [bx, by], scaled by 2^50.
  // Returns the index of a south pole within 1.5 px (the line ends there), or -1.
  // C mirror: every product here needs 64 bits; none passes 2^53 (|dx| * K / r^3 <= K / r^2, r >= 24).
  function lab_field(P, x, y, out) {
    var bx = 0, by = 0, i;
    for (i = 0; i < P.n; i++) {
      var dx = x - P.x[i], dy = y - P.y[i], r2 = dx * dx + dy * dy;
      if (r2 < 576) { if (P.q[i] < 0) return i; r2 = 576; }
      var r3 = r2 * lab_isqrt(r2), inv = lab_fdiv(LAB_FK, r3);
      bx += P.q[i] * dx * inv; by += P.q[i] * dy * inv;
    }
    out[0] = bx; out[1] = by;
    return -1;
  }
  function lab_trace(g, P, x, y) {
    var B = [0, 0], psx = 0, psy = 0, s;
    for (s = 0; s < LAB_FSTEPS; s++) {
      var end = lab_field(P, x, y, B), bx = B[0], by = B[1];
      if (end >= 0) { g.line(lab_rdiv(x, 16), lab_rdiv(y, 16), lab_rdiv(P.x[end], 16), lab_rdiv(P.y[end], 16), LAB_FIELD); return; }
      var m = bx < 0 ? -bx : bx, my = by < 0 ? -by : by, sc = 1;
      if (my > m) m = my;
      while (m >= 32768 * sc) sc *= 2;
      bx = lab_fdiv(bx, sc); by = lab_fdiv(by, sc);
      var mag = lab_isqrt(bx * bx + by * by);
      if (mag === 0) return;
      var sx = lab_rdiv(bx * LAB_FSTEP, mag), sy = lab_rdiv(by * LAB_FSTEP, mag);
      if (s > 0 && sx * psx + sy * psy < 0) return;              // it turned back: a neutral point
      var nx = x + sx, ny = y + sy;
      g.line(lab_rdiv(x, 16), lab_rdiv(y, 16), lab_rdiv(nx, 16), lab_rdiv(ny, 16), LAB_FIELD);
      if (s === 6) lab_head(g, lab_rdiv(nx, 16), lab_rdiv(ny, 16), sx, sy, LAB_FIELD);
      x = nx; y = ny; psx = sx; psy = sy;
      if (x < -128 || x > 2688 || y < 144 || y > 1136) return;  // outside the picture's band (y 9 to 71 px)
    }
  }
  function lab_draw_pair(st, g) {
    var ml = lab_num(st.kv, 'ml', 0), fr = lab_num(st.kv, 'fr', 0), D = 2 * ml + fr, i, j;
    if (ml <= 0 || fr <= 0) return;
    var like = lab_num(st.kv, 'lk', 0) > 0, f = lab_clamp(lab_num(st.kv, 'f', 0), 0, 1000);
    var len = lab_rdiv(16 * LAB_PW * ml, D), y = LAB_PAXY * 16;
    var P = { x: [LAB_PX0 * 16, LAB_PX0 * 16 + len, 0, 0], y: [y, y, y, y], q: [-1, 1, 0, 0], n: 2 };
    if (st.mm >= 0) {
      P.x[2] = P.x[1] + lab_rdiv(16 * LAB_PW * st.mm * 1000, D); P.x[3] = P.x[2] + len;   // C: 64 bits
      P.q[2] = like ? 1 : -1; P.q[3] = -P.q[2]; P.n = 4;
    }
    for (i = 0; i < P.n; i++) {
      if (P.q[i] < 0 || P.x[i] > LAB_W * 16) continue;
      var into = i === 1 || i === 3 ? 180 : 0;                 // the pole's own bar runs that way from it
      for (j = 0; j < LAB_FLINES; j++) {
        var a = lab_idiv(360 * (2 * j + 1), 2 * LAB_FLINES), off = (a - into + 360) % 360;
        if (off <= 30 || off >= 330) continue;                 // into its own bar: hidden under it
        lab_trace(g, P, P.x[i] + lab_rdiv(24 * lab_cos(a), 16384), y - lab_rdiv(24 * lab_sin(a), 16384));
      }
    }
    g.fill(0, 0, LAB_W, 9, 0); g.fill(0, LAB_H - 9, LAB_W, 9, 0);
    var x1 = lab_rdiv(P.x[1], 16);
    lab_bar(g, LAB_PX0, x1, LAB_PAXY, 4);
    if (P.n === 4) {
      var x2 = lab_rdiv(P.x[2], 16), x3 = lab_rdiv(P.x[3], 16);
      lab_bar(g, like ? x3 : x2, like ? x2 : x3, LAB_PAXY, 4);
      g.line(x1, LAB_PAXY + 8, x2, LAB_PAXY + 8, LAB_MEASURED);  // the gap, measured
      g.line(x1, LAB_PAXY + 6, x1, LAB_PAXY + 10, LAB_MEASURED);
      g.line(x2, LAB_PAXY + 6, x2, LAB_PAXY + 10, LAB_MEASURED);
      // The force on each magnet, from the model, as a fraction of the force at near_mm: apart when like
      // poles face, together when unlike ones do. From each magnet's middle, at two heights so they never
      // run over each other. Each is moved in to stay whole on the screen; the other magnet's only while
      // its middle is on the screen.
      var al = 2 + lab_rdiv(f * 20, 1000);
      var ma = (LAB_PX0 + x1) >> 1, mb = (x2 + x3) >> 1, da = like ? -1 : 1;
      lab_arrow(g, lab_arrow_x(ma, al, da), LAB_PAXY - 8, al, da, LAB_WHITE);
      if (mb < LAB_W) lab_arrow(g, lab_arrow_x(mb, al, -da), LAB_PAXY - 12, al, -da, LAB_WHITE);
    }
    lab_draw_mm(g, 0, 62, 'gap ', st.mm);
  }

  // ---- F coil: the board as a bar magnet facing a coil (D7). The magnet is a point dipole as in the
  // engine's flux, a^3 / (d^2 + a^2)^1.5 per turn (engine.js fluxPerTurn): its field lines are
  // r = L sin^2(theta), and the flux inside a line is a / L of the flux at the magnet. Lines are drawn at
  // equal steps of flux, (2k + 1) / (2 LAB_FLUXK) for k < LAB_FLUXK above and below the axis, so the number
  // that passes through a coil of radius a at distance d is 2 LAB_FLUXK times that flux, rounded: lit
  // yellow. As the magnet turns, only its component along the axis puts flux through the coil, so the lines
  // shrink with cos(angle). The coil radius is drawn LAB_CRAD px: the scale is LAB_CRAD / a px per mm.
  var LAB_MXC = 24, LAB_CAXY = 39, LAB_CRAD = 10, LAB_FLUXK = 6;
  // The flux per turn through the coil, times 2^20, at the board's own distance (mm) for radius a (mm/1000).
  function lab_flux20(mm, a) {                     // C: 64 bits
    var a2 = lab_fdiv(a * a, 1000000);
    if (a2 <= 0) return 0;
    var q = lab_fdiv(a2 * 1048576, mm * mm + a2);
    return lab_fdiv(q * lab_isqrt(q * 1048576), 1048576);
  }
  function lab_draw_coil(st, g) {
    var a = lab_num(st.kv, 'ca', 0), an = lab_idiv(lab_num(st.kv, 'an', 0), 1000), c = lab_cos(an), k, t, h;
    var ac = c < 0 ? -c : c, phi = st.mm >= 0 && a > 0 ? lab_flux20(st.mm, a) : 0;
    for (k = 0; k < LAB_FLUXK; k++) {
      var L16 = lab_rdiv(16 * LAB_CRAD * ac * 2 * LAB_FLUXK, 16384 * (2 * k + 1));
      // C mirror: (2k + 1) * 2^34 and 2K * |c| * phi need 64 bits.
      var col = (2 * k + 1) * 16384 * 1048576 < 2 * LAB_FLUXK * ac * phi ? LAB_YELLOW : LAB_FIELD;
      for (h = -1; h <= 1; h += 2) {
        var px = LAB_MXC, py = LAB_CAXY;
        for (t = 6; t <= 180; t += 6) {
          var s = lab_sin(t), r16 = lab_rdiv(L16 * s * s, 268435456);
          var x = LAB_MXC + lab_rdiv(lab_rdiv(r16 * lab_cos(t), 16384), 16), y = LAB_CAXY + h * lab_rdiv(lab_rdiv(r16 * s, 16384), 16);
          g.line(px, py, x, y, col);
          px = x; py = y;
        }
        // At the top of its loop a line runs back toward the S end: an arrowhead there.
        var ty = LAB_CAXY + h * lab_rdiv(L16, 16);
        if (L16 > 0 && ty > 9 && ty < LAB_H - 9) lab_head(g, LAB_MXC, ty, c > 0 ? -16 : 16, 0, col);
      }
    }
    g.fill(0, 0, LAB_W, 9, 0); g.fill(0, LAB_H - 9, LAB_W, 9, 0);
    // The magnet, turned to its angle: the N half from the centre along (cos an, -sin an), the S half back.
    var ux = lab_cos(an), uy = -lab_sin(an), W = [0, 0, 0, 0, 0, 0, 0, 0], e, side;
    for (side = -1; side <= 1; side += 2) {
      for (e = 0; e < 4; e++) {
        var tt = side * ((e === 1 || e === 2) ? 7 : 0), ww = e < 2 ? -3 : 3;
        W[2 * e] = LAB_MXC + lab_rdiv(tt * ux - ww * uy, 16384); W[2 * e + 1] = LAB_CAXY + lab_rdiv(tt * uy + ww * ux, 16384);
      }
      var pc = side > 0 ? LAB_POLE_N : LAB_POLE_S;
      g.tri(W[0], W[1], W[2], W[3], W[4], W[5], pc);
      g.tri(W[0], W[1], W[4], W[5], W[6], W[7], pc);
    }
    if (an === 0 || an === 180) {
      g.text(an === 0 ? LAB_MXC + 1 : LAB_MXC - 6, LAB_CAXY - 3, 1, 0, 'N');
      g.text(an === 0 ? LAB_MXC - 6 : LAB_MXC + 1, LAB_CAXY - 3, 1, 0, 'S');
    }
    if (st.mm >= 0 && a > 0) {
      var cx = LAB_MXC + lab_rdiv(st.mm * 1000 * LAB_CRAD, a), fc = lab_num(st.kv, 'fc', 0);   // C: 64 bits
      g.rrect(cx - 3, LAB_CAXY - LAB_CRAD - 1, 7, 2 * LAB_CRAD + 3, 2, LAB_COPPER);
      // The pole the coil's near face becomes (Lenz), from the engine's current.
      if (fc !== 0) {
        g.fill(cx - 3, LAB_CAXY - LAB_CRAD - 11, 7, 9, 0);
        g.text(cx - 2, LAB_CAXY - LAB_CRAD - 10, 1, fc > 0 ? LAB_POLE_N : LAB_POLE_S, fc > 0 ? 'N' : 'S');
      }
    }
    // The meter: the engine's current with its sign, on the lights' square-root scale, full at 60 degrees.
    var nd = lab_clamp(lab_num(st.kv, 'nd', 0), -1000, 1000), na = 90 - lab_idiv(nd * 60, 1000);
    g.disc(146, 28, 11, 0);
    for (k = 30; k <= 150; k += 60) g.line(146 + lab_rdiv(8 * lab_cos(k), 16384), 28 - lab_rdiv(8 * lab_sin(k), 16384),
                                          146 + lab_rdiv(10 * lab_cos(k), 16384), 28 - lab_rdiv(10 * lab_sin(k), 16384), LAB_GLASS);
    g.line(140, 29, 152, 29, LAB_GLASS);
    g.line(146, 28, 146 + lab_rdiv(9 * lab_cos(na), 16384), 28 - lab_rdiv(9 * lab_sin(na), 16384), LAB_WHITE);
    lab_draw_mm(g, 0, 62, 'to coil ', st.mm);
  }

  // ---- P gas: Boyle's cylinder (D5). The piston's face is where the board's own distance puts it,
  // V = d / far_mm of the full LAB_GL px (at least near_mm / far_mm), or at the volume sent when the knob is
  // the piston. The dots are points, all at one speed (u cylinder lengths a second at full volume), in
  // directions (2i + 1) 180 / n degrees, from places hashed from their number: moved in fixed steps of
  // LAB_GAS_DT ms on the board's clock, they bounce off the walls and the piston, so the piston is hit
  // 1 / V times as often in V of the space, by themselves. Each hit flashes on the piston. 1/256 px.
  var LAB_GX0 = 4, LAB_GY0 = 11, LAB_GY1 = 59, LAB_GL = 120, LAB_GAS_MAX = 24, LAB_GAS_DT = 10, LAB_GAS_CATCH = 50;
  function lab_gas_face(st) {
    var fr = lab_num(st.kv, 'fr', 0), nr = lab_num(st.kv, 'nr', 0), i = lab_find(st.kv, 'v');
    if (i >= 0) return LAB_GX0 * 256 + lab_rdiv(LAB_GL * 256 * lab_clamp(lab_num(st.kv, 'v', 1000), 0, 1000), 1000);
    if (fr <= 0) return (LAB_GX0 + LAB_GL) * 256;
    var d = (st.mm < 0 ? LAB_DMAX : st.mm) * 1000;              // the engine counts no reading as 4000 mm
    d = lab_clamp(d, nr < fr ? nr : fr, fr);
    return LAB_GX0 * 256 + lab_rdiv(LAB_GL * 256 * d, fr);     // C: 64 bits
  }
  function lab_gas_init(st, face, n, now) {
    var spd = lab_rdiv(lab_num(st.kv, 'u', 0) * LAB_GL * 256 * LAB_GAS_DT, 1000000), i;
    for (i = 0; i < n; i++) {
      var h = lab_hash(i + 31), ang = lab_idiv(360 * (2 * i + 1), 2 * n);
      st.gx[i] = LAB_GX0 * 256 + h % (face - LAB_GX0 * 256 + 1);
      st.gy[i] = LAB_GY0 * 256 + (h >>> 8) % ((LAB_GY1 - LAB_GY0) * 256 + 1);
      st.gvx[i] = lab_rdiv(spd * lab_cos(ang), 16384); st.gvy[i] = -lab_rdiv(spd * lab_sin(ang), 16384);
    }
    st.gasN = n; st.gasAt = now; st.gasOn = 1;
  }
  function lab_gas_step(st, face, H) {
    var lo = LAB_GX0 * 256, top = LAB_GY0 * 256, bot = LAB_GY1 * 256, i;
    for (i = 0; i < st.gasN; i++) {
      var x = st.gx[i] + st.gvx[i], y = st.gy[i] + st.gvy[i];
      if (x > face) {
        x = 2 * face - x;
        if (st.gvx[i] > 0) st.gvx[i] = -st.gvx[i];
        st.gasHits = (st.gasHits + 1) >>> 0;
        if (H.n < 8) H.y[H.n++] = y;
      }
      if (x < lo) { x = 2 * lo - x; if (st.gvx[i] < 0) st.gvx[i] = -st.gvx[i]; }
      if (x > face) x = face;
      if (y < top) { y = 2 * top - y; st.gvy[i] = -st.gvy[i]; }
      if (y > bot) { y = 2 * bot - y; st.gvy[i] = -st.gvy[i]; }
      st.gx[i] = x; st.gy[i] = lab_clamp(y, top, bot);
    }
  }
  function lab_draw_gas(st, g, now) {
    var n = lab_clamp(lab_idiv(lab_num(st.kv, 'n', 0), 1000), 0, LAB_GAS_MAX), face = lab_gas_face(st), i, k;
    var knob = lab_find(st.kv, 'v') >= 0, pc = knob ? LAB_SET : LAB_MEASURED, dc = lab_col(st.kv, 'c');
    if (!st.gasOn || n !== st.gasN) lab_gas_init(st, face, n, now);
    var steps = lab_fdiv((now - st.gasAt) >>> 0, LAB_GAS_DT), H = { y: [0, 0, 0, 0, 0, 0, 0, 0], n: 0 };
    if (steps > LAB_GAS_CATCH) { st.gasAt = (st.gasAt + (steps - LAB_GAS_CATCH) * LAB_GAS_DT) >>> 0; steps = LAB_GAS_CATCH; }
    for (k = 0; k < steps; k++) lab_gas_step(st, face, H);
    st.gasAt = (st.gasAt + steps * LAB_GAS_DT) >>> 0;
    var xp = face >> 8;
    g.line(LAB_GX0, LAB_GY0, LAB_GX0 + LAB_GL + 4, LAB_GY0, LAB_GLASS);
    g.line(LAB_GX0, LAB_GY1, LAB_GX0 + LAB_GL + 4, LAB_GY1, LAB_GLASS);
    g.line(LAB_GX0, LAB_GY0, LAB_GX0, LAB_GY1, LAB_GLASS);
    for (i = 0; i < st.gasN; i++)
      g.fill(lab_clamp(st.gx[i] >> 8, LAB_GX0 + 1, xp - 2), lab_clamp(st.gy[i] >> 8, LAB_GY0 + 1, LAB_GY1 - 2), 2, 2,
             dc < 0 ? LAB_WHITE : lab_rgb565(dc));
    g.fill(xp, LAB_GY0 + 1, 2, LAB_GY1 - LAB_GY0 - 1, pc);
    g.line(xp + 2, (LAB_GY0 + LAB_GY1) >> 1, LAB_W - 1, (LAB_GY0 + LAB_GY1) >> 1, pc);
    for (i = 0; i < H.n; i++) g.fill(xp - 1, lab_clamp(H.y[i] >> 8, LAB_GY0 + 1, LAB_GY1 - 2), 1, 2, LAB_WHITE);
    if (!knob) lab_draw_mm(g, 0, 62, 'hand ', st.mm);
    if (st.gasN > 0) st.anim = 1;
  }

  function lab_draw_text(st, g) {
    g.rrect(4, 5, 26, 70, 3, LAB_WHITE);
    var fill = lab_idiv(st.dlevel * 66, 99);
    if (fill > 0) g.fill(6, 73 - fill, 22, fill, st.dcol);
    g.text(36, 6, 1, LAB_WHITE, st.d1);
    if (st.d2.length <= 6) g.text(36, 26, 3, 0xFFE0, st.d2);
    else g.text(36, 30, 2, 0xFFE0, st.d2);
    g.text(36, 64, 1, 0x07FF, st.d3);
  }
  // One whole frame. A new kind of picture is one more case here (and in the C block).
  function lab_frame(st, now, g) {
    st.anim = 0;
    g.fill(0, 0, LAB_W, LAB_H, 0);
    if (st.kind === 'V') {
      if (lab_is(st.kv, 'm', 't')) lab_draw_titration(st, g, now);
      else lab_draw_reagents(st, g, now);
      lab_draw_lines(st, g);
    } else if (st.kind === 'F') {
      if (lab_is(st.kv, 'm', 'pair')) lab_draw_pair(st, g);
      else if (lab_is(st.kv, 'm', 'coil')) lab_draw_coil(st, g);
      lab_draw_lines(st, g);
    } else if (st.kind === 'P') {
      lab_draw_gas(st, g, now);
      lab_draw_lines(st, g);
    } else {
      lab_draw_text(st, g);
    }
    st.dirty = 0;
  }

  // Draws one frame for the tests: the display list, as the C block's recording LabGfx prints it.
  function Recorder() { this.ops = []; }
  Recorder.prototype.fill = function (x, y, w, h, c) { this.ops.push(['fill', x, y, w, h, c]); };
  Recorder.prototype.line = function (x0, y0, x1, y1, c) { this.ops.push(['line', x0, y0, x1, y1, c]); };
  Recorder.prototype.tri = function (x0, y0, x1, y1, x2, y2, c) { this.ops.push(['tri', x0, y0, x1, y1, x2, y2, c]); };
  Recorder.prototype.disc = function (x, y, r, c) { this.ops.push(['disc', x, y, r, c]); };
  Recorder.prototype.ring = function (x, y, r, c) { this.ops.push(['ring', x, y, r, c]); };
  Recorder.prototype.rrect = function (x, y, w, h, r, c) { this.ops.push(['rrect', x, y, w, h, r, c]); };
  Recorder.prototype.text = function (x, y, size, c, s) { this.ops.push(['text', x, y, size, c, s]); };

  // ------------------------------------------------------------ 2. the wire
  // How finely each value is drawn: steps per unit. A value is rounded to this before it is sent, so a
  // change too small to move a pixel is no change and sends nothing. hl drives the small beaker's surface,
  // which the drawer works out to 1/16 px of its 36 px height; the others are fills over that many px.
  // dr, the drops a second, is drawn through its period: a relative step s in it moves the k-th drop back,
  // of age a = phase + k / dr, by about 2 y(a) s px (y = g a^2 / 2), so a drop that has fallen the whole
  // way, LAB_FALL_PX, moves under 1 px when s < 1 / (2 LAB_FALL_PX). It is sent on that ratio's grid.
  // (The drawer times the drops from the clock's zero, so a value that does change re-times them.)
  var LAB_FALL_PX = LAB_FBOT - 1 - LAB_TIP;          // the longest fall: tap to the bottom of an empty flask
  var RES = {
    V: { hl: 36 * 16, bl: 24, hg: 12, fl: 16, bu: 29, cs: 3, dr: { ratio: 1 + 1 / (2 * LAB_FALL_PX) } },
    F: { f: 20, an: 1, nd: 60 },                  // force arrow up to 20 px; magnet angle in degrees; needle 60 degrees
    P: { v: LAB_GL }                              // the piston's place over the cylinder's px
  };
  // The one fixed-point formatter of the wire: up to 3 decimals, no exponent, never NaN or infinite, and
  // never more than the board holds (thousandths in 32 bits, LAB_NUM_MAX).
  function fixed(x) {
    if (typeof x !== 'number' || !isFinite(x)) throw new Error('board screen: not a finite number: ' + x);
    if (Math.abs(x) > LAB_NUM_MAX / 1000) throw new Error('board screen: beyond what the board holds: ' + x);
    var s = x.toFixed(3).replace(/\.?0+$/, '');
    return s === '-0' ? '0' : s;
  }
  // A colour at the screen's own resolution (RGB565), written back as RRGGBB.
  function hex565(c) {
    function q(v, bits) {
      var top = (1 << bits) - 1, k = Math.round(Math.min(255, Math.max(0, v)) * top / 255);
      return bits === 5 ? (k << 3) | (k >> 2) : (k << 2) | (k >> 4);
    }
    function h2(v) { return (v < 16 ? '0' : '') + v.toString(16); }
    return h2(q(c[0], 5)) + h2(q(c[1], 6)) + h2(q(c[2], 5));
  }
  function wireValue(kind, key, v) {
    var s = wireText(kind, key, v);
    if (s.length > LAB_VLEN) throw new Error('board screen: longer than the board keeps (' + LAB_VLEN + '): ' + key + '=' + s);
    return s;
  }
  function wireText(kind, key, v) {
    if (Array.isArray(v)) return hex565(v);
    if (typeof v === 'boolean') return v ? '1' : '0';
    if (typeof v === 'string') {
      if (!/^[a-z]+$/.test(v)) throw new Error('board screen: a word value must be a-z: ' + key + '=' + v);
      return v;
    }
    var res = (RES[kind] || {})[key];
    if (res && res.ratio) {                       // on a geometric grid (a step relative to the value)
      if (typeof v !== 'number' || !isFinite(v) || v <= 0) return fixed(v);
      var lr = Math.log(res.ratio);
      return fixed(Math.exp(Math.round(Math.log(v) / lr) * lr));
    }
    return fixed(res ? Math.round(v * res) / res : v);
  }
  // Text for the screen: its font is ASCII, and ; and | are the wire's separators.
  function ascii(s) {
    var out = '';
    String(s == null ? '' : s).split('').forEach(function (ch) {
      if (ch >= ' ' && ch <= '~' && ch !== ';' && ch !== '|' && ch !== '"' && ch !== '\\') out += ch;
    });
    return out;
  }
  // g<K>(,<key>=<val>)*(|<k><text>){0,2} from O.pic = {kind, fields, lines: [{kind, text}]}; g0 for none.
  // `plain` turns the page's text into the screen's ASCII (app.js has the table); ascii() guards the rest.
  function encode(pic, plain) {
    if (!pic) return 'g0';
    var s = 'g' + pic.kind;
    Object.keys(pic.fields || {}).forEach(function (k) {
      var v = pic.fields[k];
      if (v == null) return;
      if (!/^[a-z]{1,2}$/.test(k)) throw new Error('board screen: bad key ' + k);
      s += ',' + k + '=' + wireValue(pic.kind, k, v);
    });
    (pic.lines || []).slice(0, 2).forEach(function (ln) {
      s += '|' + (/^[mcsu]$/.test(ln.kind) ? ln.kind : 's') + ascii(plain ? plain(ln.text) : ln.text).slice(0, LAB_TEXT);
    });
    return s;
  }
  function encodeEvent(ev) {
    if (!/^[a-z]+$/.test(ev.name)) throw new Error('board screen: bad event name ' + ev.name);
    var s = 'e' + ev.name;
    Object.keys(ev.fields || {}).forEach(function (k) {
      if (!/^[a-z]{1,2}$/.test(k)) throw new Error('board screen: bad key ' + k);
      s += ',' + k + '=' + wireValue('', k, ev.fields[k]);
    });
    return s;
  }

  // ------------------------------------------------------------ 3. the pixels
  // Adafruit GFX Library, Copyright (c) 2012 Adafruit Industries. All rights reserved. BSD licence:
  // Redistribution and use in source and binary forms, with or without modification, are permitted
  // provided that the following conditions are met: - Redistributions of source code must retain the
  // above copyright notice, this list of conditions and the following disclaimer. - Redistributions in
  // binary form must reproduce the above copyright notice, this list of conditions and the following
  // disclaimer in the documentation and/or other materials provided with the distribution.
  // THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY EXPRESS OR
  // IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND
  // FITNESS FOR A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR
  // CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
  // DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE,
  // DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER
  // IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF
  // THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
  // The 'classic' 5 x 7 font (glcdfont.c), 5 bytes a character, one column a byte, bit 0 at the top.
  var FONT = [
    0,0,0,0,0,62,91,79,91,62,62,107,79,107,62,28,62,124,62,28,
    24,60,126,60,24,28,87,125,87,28,28,94,127,94,28,0,24,60,24,0,
    255,231,195,231,255,0,24,36,24,0,255,231,219,231,255,48,72,58,6,14,
    38,41,121,41,38,64,127,5,5,7,64,127,5,37,63,90,60,231,60,90,
    127,62,28,28,8,8,28,28,62,127,20,34,127,34,20,95,95,0,95,95,
    6,9,127,1,127,0,102,137,149,106,96,96,96,96,96,148,162,255,162,148,
    8,4,126,4,8,16,32,126,32,16,8,8,42,28,8,8,28,42,8,8,
    30,16,16,16,16,12,30,12,30,12,48,56,62,56,48,6,14,62,14,6,
    0,0,0,0,0,0,0,95,0,0,0,7,0,7,0,20,127,20,127,20,
    36,42,127,42,18,35,19,8,100,98,54,73,86,32,80,0,8,7,3,0,
    0,28,34,65,0,0,65,34,28,0,42,28,127,28,42,8,8,62,8,8,
    0,128,112,48,0,8,8,8,8,8,0,0,96,96,0,32,16,8,4,2,
    62,81,73,69,62,0,66,127,64,0,114,73,73,73,70,33,65,73,77,51,
    24,20,18,127,16,39,69,69,69,57,60,74,73,73,49,65,33,17,9,7,
    54,73,73,73,54,70,73,73,41,30,0,0,20,0,0,0,64,52,0,0,
    0,8,20,34,65,20,20,20,20,20,0,65,34,20,8,2,1,89,9,6,
    62,65,93,89,78,124,18,17,18,124,127,73,73,73,54,62,65,65,65,34,
    127,65,65,65,62,127,73,73,73,65,127,9,9,9,1,62,65,65,81,115,
    127,8,8,8,127,0,65,127,65,0,32,64,65,63,1,127,8,20,34,65,
    127,64,64,64,64,127,2,28,2,127,127,4,8,16,127,62,65,65,65,62,
    127,9,9,9,6,62,65,81,33,94,127,9,25,41,70,38,73,73,73,50,
    3,1,127,1,3,63,64,64,64,63,31,32,64,32,31,63,64,56,64,63,
    99,20,8,20,99,3,4,120,4,3,97,89,73,77,67,0,127,65,65,65,
    2,4,8,16,32,0,65,65,65,127,4,2,1,2,4,64,64,64,64,64,
    0,3,7,8,0,32,84,84,120,64,127,40,68,68,56,56,68,68,68,40,
    56,68,68,40,127,56,84,84,84,24,0,8,126,9,2,24,164,164,156,120,
    127,8,4,4,120,0,68,125,64,0,32,64,64,61,0,127,16,40,68,0,
    0,65,127,64,0,124,4,120,4,120,124,8,4,4,120,56,68,68,68,56,
    252,24,36,36,24,24,36,36,24,252,124,8,4,4,8,72,84,84,84,36,
    4,4,63,68,36,60,64,64,32,124,28,32,64,32,28,60,64,48,64,60,
    68,40,16,40,68,76,144,144,144,124,68,100,84,76,68,0,8,54,65,0,
    0,0,119,0,0,0,65,54,8,0,2,1,2,4,2,60,38,35,38,60,
    30,161,161,97,18,58,64,64,32,122,56,84,84,85,89,33,85,85,121,65,
    34,84,84,120,66,33,85,84,120,64,32,84,85,121,64,12,30,82,114,18,
    57,85,85,85,89,57,84,84,84,89,57,85,84,84,88,0,0,69,124,65,
    0,2,69,125,66,0,1,69,124,64,125,18,17,18,125,240,40,37,40,240,
    124,84,85,69,0,32,84,84,124,84,124,10,9,127,73,50,73,73,73,50,
    58,68,68,68,58,50,74,72,72,48,58,65,65,33,122,58,66,64,32,120,
    0,157,160,160,125,61,66,66,66,61,61,64,64,64,61,60,36,255,36,36,
    72,126,73,67,102,43,47,252,47,43,255,9,41,246,32,192,136,126,9,3,
    32,84,84,121,65,0,0,68,125,65,48,72,72,74,50,56,64,64,34,122,
    0,122,10,10,114,125,13,25,49,125,38,41,41,47,40,38,41,41,41,38,
    48,72,77,64,32,56,8,8,8,8,8,8,8,8,56,47,16,200,172,186,
    47,16,40,52,250,0,0,123,0,0,8,20,42,20,34,34,20,42,20,8,
    85,0,85,0,85,170,85,170,85,170,255,85,255,85,255,0,0,0,255,0,
    16,16,16,255,0,20,20,20,255,0,16,16,255,0,255,16,16,240,16,240,
    20,20,20,252,0,20,20,247,0,255,0,0,255,0,255,20,20,244,4,252,
    20,20,23,16,31,16,16,31,16,31,20,20,20,31,0,16,16,16,240,0,
    0,0,0,31,16,16,16,16,31,16,16,16,16,240,16,0,0,0,255,16,
    16,16,16,16,16,16,16,16,255,16,0,0,0,255,20,0,0,255,0,255,
    0,0,31,16,23,0,0,252,4,244,20,20,23,16,23,20,20,244,4,244,
    0,0,255,0,247,20,20,20,20,20,20,20,247,0,247,20,20,20,23,20,
    16,16,31,16,31,20,20,20,244,20,16,16,240,16,240,0,0,31,16,31,
    0,0,0,31,20,0,0,0,252,20,0,0,240,16,240,16,16,255,16,255,
    20,20,20,255,20,16,16,16,31,0,0,0,0,240,16,255,255,255,255,255,
    240,240,240,240,240,255,255,255,0,0,0,0,0,255,255,15,15,15,15,15,
    56,68,68,56,68,252,74,74,74,52,126,2,2,6,6,2,126,2,126,2,
    99,85,73,65,99,56,68,68,60,4,64,126,32,30,32,6,2,126,2,2,
    153,165,231,165,153,28,42,73,42,28,76,114,1,114,76,48,74,77,77,48,
    48,72,120,72,48,188,98,90,70,61,62,73,73,73,0,126,1,1,1,126,
    42,42,42,42,42,68,68,95,68,68,64,81,74,68,64,64,68,74,81,64,
    0,0,255,1,3,224,128,255,0,0,8,8,107,107,8,54,18,54,36,54,
    6,15,9,15,6,0,0,24,24,0,0,0,16,16,0,48,64,255,1,1,
    0,31,1,1,30,0,25,29,23,18,0,60,60,60,60,0,0,0,0,0
  ];

  // A 160 x 80 RGB565 canvas that draws as GFXcanvas16 does (the board's ST7735 driver draws into one).
  function Raster() { this.buf = new Uint16Array(LAB_W * LAB_H); }
  Raster.prototype.pixel = function (x, y, c) {
    if (x < 0 || y < 0 || x >= LAB_W || y >= LAB_H) return;
    this.buf[y * LAB_W + x] = c;
  };
  Raster.prototype.vline = function (x, y, h, c) {
    if (h < 0) { h = -h; y -= h - 1; if (y < 0) { h += y; y = 0; } }
    if (x < 0 || x >= LAB_W || y >= LAB_H || y + h - 1 < 0) return;
    if (y < 0) { h += y; y = 0; }
    if (y + h > LAB_H) h = LAB_H - y;
    for (var k = 0; k < h; k++) this.buf[(y + k) * LAB_W + x] = c;
  };
  Raster.prototype.hline = function (x, y, w, c) {
    if (w < 0) { w = -w; x -= w - 1; if (x < 0) { w += x; x = 0; } }
    if (y < 0 || y >= LAB_H || x >= LAB_W || x + w - 1 < 0) return;
    if (x < 0) { w += x; x = 0; }
    if (x + w > LAB_W) w = LAB_W - x;
    for (var k = 0; k < w; k++) this.buf[y * LAB_W + x + k] = c;
  };
  Raster.prototype.fill = function (x, y, w, h, c) { for (var i = x; i < x + w; i++) this.vline(i, y, h, c); };
  Raster.prototype.line = function (x0, y0, x1, y1, c) {
    var t;
    if (x0 === x1) { if (y0 > y1) { t = y0; y0 = y1; y1 = t; } this.vline(x0, y0, y1 - y0 + 1, c); return; }
    if (y0 === y1) { if (x0 > x1) { t = x0; x0 = x1; x1 = t; } this.hline(x0, y0, x1 - x0 + 1, c); return; }
    var steep = Math.abs(y1 - y0) > Math.abs(x1 - x0);
    if (steep) { t = x0; x0 = y0; y0 = t; t = x1; x1 = y1; y1 = t; }
    if (x0 > x1) { t = x0; x0 = x1; x1 = t; t = y0; y0 = y1; y1 = t; }
    var dx = x1 - x0, dy = Math.abs(y1 - y0), err = lab_idiv(dx, 2), ystep = y0 < y1 ? 1 : -1;
    for (; x0 <= x1; x0++) {
      if (steep) this.pixel(y0, x0, c); else this.pixel(x0, y0, c);
      err -= dy;
      if (err < 0) { y0 += ystep; err += dx; }
    }
  };
  Raster.prototype.tri = function (x0, y0, x1, y1, x2, y2, c) {
    var a, b, y, last, t;
    if (y0 > y1) { t = y0; y0 = y1; y1 = t; t = x0; x0 = x1; x1 = t; }
    if (y1 > y2) { t = y2; y2 = y1; y1 = t; t = x2; x2 = x1; x1 = t; }
    if (y0 > y1) { t = y0; y0 = y1; y1 = t; t = x0; x0 = x1; x1 = t; }
    if (y0 === y2) {
      a = b = x0;
      if (x1 < a) a = x1; else if (x1 > b) b = x1;
      if (x2 < a) a = x2; else if (x2 > b) b = x2;
      this.hline(a, y0, b - a + 1, c);
      return;
    }
    var dx01 = x1 - x0, dy01 = y1 - y0, dx02 = x2 - x0, dy02 = y2 - y0, dx12 = x2 - x1, dy12 = y2 - y1, sa = 0, sb = 0;
    last = y1 === y2 ? y1 : y1 - 1;
    for (y = y0; y <= last; y++) {
      a = x0 + lab_idiv(sa, dy01); b = x0 + lab_idiv(sb, dy02);
      sa += dx01; sb += dx02;
      if (a > b) { t = a; a = b; b = t; }
      this.hline(a, y, b - a + 1, c);
    }
    sa = dx12 * (y - y1); sb = dx02 * (y - y0);
    for (; y <= y2; y++) {
      a = x1 + lab_idiv(sa, dy12); b = x0 + lab_idiv(sb, dy02);
      sa += dx12; sb += dx02;
      if (a > b) { t = a; a = b; b = t; }
      this.hline(a, y, b - a + 1, c);
    }
  };
  Raster.prototype.ring = function (x0, y0, r, c) {
    var f = 1 - r, ddx = 1, ddy = -2 * r, x = 0, y = r;
    this.pixel(x0, y0 + r, c); this.pixel(x0, y0 - r, c); this.pixel(x0 + r, y0, c); this.pixel(x0 - r, y0, c);
    while (x < y) {
      if (f >= 0) { y--; ddy += 2; f += ddy; }
      x++; ddx += 2; f += ddx;
      this.pixel(x0 + x, y0 + y, c); this.pixel(x0 - x, y0 + y, c); this.pixel(x0 + x, y0 - y, c); this.pixel(x0 - x, y0 - y, c);
      this.pixel(x0 + y, y0 + x, c); this.pixel(x0 - y, y0 + x, c); this.pixel(x0 + y, y0 - x, c); this.pixel(x0 - y, y0 - x, c);
    }
  };
  Raster.prototype.corner = function (x0, y0, r, corner, c) {     // drawCircleHelper
    var f = 1 - r, ddx = 1, ddy = -2 * r, x = 0, y = r;
    while (x < y) {
      if (f >= 0) { y--; ddy += 2; f += ddy; }
      x++; ddx += 2; f += ddx;
      if (corner & 4) { this.pixel(x0 + x, y0 + y, c); this.pixel(x0 + y, y0 + x, c); }
      if (corner & 2) { this.pixel(x0 + x, y0 - y, c); this.pixel(x0 + y, y0 - x, c); }
      if (corner & 8) { this.pixel(x0 - y, y0 + x, c); this.pixel(x0 - x, y0 + y, c); }
      if (corner & 1) { this.pixel(x0 - y, y0 - x, c); this.pixel(x0 - x, y0 - y, c); }
    }
  };
  Raster.prototype.disc = function (x0, y0, r, c) {             // fillCircle + fillCircleHelper(3, 0)
    this.vline(x0, y0 - r, 2 * r + 1, c);
    var f = 1 - r, ddx = 1, ddy = -2 * r, x = 0, y = r, px = x, py = y, delta = 1;
    while (x < y) {
      if (f >= 0) { y--; ddy += 2; f += ddy; }
      x++; ddx += 2; f += ddx;
      if (x < y + 1) { this.vline(x0 + x, y0 - y, 2 * y + delta, c); this.vline(x0 - x, y0 - y, 2 * y + delta, c); }
      if (y !== py) { this.vline(x0 + py, y0 - px, 2 * px + delta, c); this.vline(x0 - py, y0 - px, 2 * px + delta, c); py = y; }
      px = x;
    }
  };
  Raster.prototype.rrect = function (x, y, w, h, r, c) {
    var mr = lab_idiv(w < h ? w : h, 2);
    if (r > mr) r = mr;
    this.hline(x + r, y, w - 2 * r, c); this.hline(x + r, y + h - 1, w - 2 * r, c);
    this.vline(x, y + r, h - 2 * r, c); this.vline(x + w - 1, y + r, h - 2 * r, c);
    this.corner(x + r, y + r, r, 1, c); this.corner(x + w - r - 1, y + r, r, 2, c);
    this.corner(x + w - r - 1, y + h - r - 1, r, 4, c); this.corner(x + r, y + h - r - 1, r, 8, c);
  };
  // displayText: the cursor at (x, y), the classic font, wrapping at the right edge as Adafruit's does.
  Raster.prototype.text = function (x, y, size, c, s) {
    var cx = x, cy = y;
    for (var n = 0; n < s.length; n++) {
      var ch = s.charCodeAt(n) & 255;
      if (ch === 10) { cx = 0; cy += size * 8; continue; }
      if (ch === 13) continue;
      if (cx + size * 6 > LAB_W) { cx = 0; cy += size * 8; }
      if (!(cx >= LAB_W || cy >= LAB_H || cx + 6 * size - 1 < 0 || cy + 8 * size - 1 < 0)) {
        if (ch >= 176) ch++;                                    // the classic charset's quirk
        for (var i = 0; i < 5; i++) {
          var bits = FONT[ch * 5 + i];
          for (var j = 0; j < 8; j++, bits >>= 1) {
            if (bits & 1) {
              if (size === 1) this.pixel(cx + i, cy + j, c);
              else this.fill(cx + i * size, cy + j * size, size, size, c);
            }
          }
        }
      }
      cx += size * 6;
    }
  };
  Raster.prototype.rgb = function (x, y) {                      // a pixel as [r, g, b], 8 bits each
    var v = this.buf[y * LAB_W + x], r = v >> 11, g = (v >> 5) & 63, b = v & 31;
    return [(r << 3) | (r >> 2), (g << 2) | (g >> 4), (b << 3) | (b >> 2)];
  };

  // The page's copy of the board: the same tokens the board is sent (or would be), the page's own inputs
  // for what the board works out by itself (from telemetry, or the simulator with no board).
  function Mock() { this.st = lab_new(); this.ras = new Raster(); this.g = ''; this.d = ''; this.at = -1; this.gaps = []; }
  // tokens: g and d strings (taken only when they change, as the board is sent them) and e events.
  Mock.prototype.update = function (g, d, events, input, now) {
    now = Math.max(0, Math.round(now)) >>> 0;
    // How often this copy draws a new moment (frames on the same clock reading draw the same picture):
    // the median of its last LAB_WIN gaps, so a pause (a hidden tab) or one late frame does not count.
    if (this.at >= 0 && now !== this.at) {
      this.gaps.push(((now - this.at) >>> 0) * 1000);
      if (this.gaps.length > LAB_WIN) this.gaps.shift();
      var sorted = this.gaps.slice().sort(function (a, b) { return a - b; });
      lab_pace(this.st, sorted[sorted.length >> 1]);
    }
    this.at = now;
    if (d && d !== this.d) { this.d = d; lab_take(this.st, 'd', d.slice(1), now); }
    if (g && g !== this.g) { this.g = g; lab_take(this.st, 'g', g.slice(1), now); }
    (events || []).forEach(function (e) { lab_take(this.st, 'e', e.slice(1), now); }, this);
    lab_sense(this.st, Math.round(input.ax * 1000), Math.round(input.ay * 1000), Math.round(input.az * 1000));
    lab_range(this.st, input.dist == null ? -1 : Math.round(input.dist));
    lab_frame(this.st, now, this.ras);
  };
  // Onto a 160 x 80 canvas (the page scales it 2x with pixelated rendering).
  Mock.prototype.blit = function (ctx) {
    var img = ctx && ctx.createImageData ? ctx.createImageData(LAB_W, LAB_H) : null;
    if (!img || !img.data) return;
    for (var y = 0; y < LAB_H; y++) for (var x = 0; x < LAB_W; x++) {
      var p = this.ras.rgb(x, y), k = (y * LAB_W + x) * 4;
      img.data[k] = p[0]; img.data[k + 1] = p[1]; img.data[k + 2] = p[2]; img.data[k + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
  };

  root.LabBoardScreen = {
    W: LAB_W, H: LAB_H, RES: RES, fixed: fixed, hex565: hex565, encode: encode, encodeEvent: encodeEvent,
    newState: lab_new, take: lab_take, pace: lab_pace, sense: lab_sense, range: lab_range, frame: lab_frame, tint: lab_tint, rgb565: lab_rgb565,
    Recorder: Recorder, Raster: Raster, Mock: Mock,
    // the drawer's geometry, for tests that look at its pixels
    geometry: { lipX: LAB_LIPX, lipY: LAB_LIPY, handH: LAB_HANDH, bx0: LAB_BX0, bx1: LAB_BX1, btop: LAB_BTOP, bbot: LAB_BBOT,
                tx: LAB_TX, tip: LAB_TIP, fbot: LAB_FBOT, fallPx: LAB_FALL_PX, longAxis: LAB_LONG_AXIS, longSign: LAB_LONG_SIGN,
                glass: LAB_GLASS, shine: LAB_SHINE,
                mxc: LAB_MXC, caxy: LAB_CAXY, crad: LAB_CRAD, fluxK: LAB_FLUXK, field: LAB_FIELD, yellow: LAB_YELLOW,
                gx0: LAB_GX0, gy0: LAB_GY0, gy1: LAB_GY1, gl: LAB_GL, measured: LAB_MEASURED, white: LAB_WHITE }
  };
})(typeof window !== 'undefined' ? window : globalThis);
