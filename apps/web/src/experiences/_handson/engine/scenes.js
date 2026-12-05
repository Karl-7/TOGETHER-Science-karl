/* The experiment, drawn in full on the page.
 *
 * The board in the student's hands is one piece of apparatus (a small beaker, a
 * magnet, a pendulum bob); this canvas shows the whole bench around it. Each effect
 * in engine.js says what to draw with O.show(kind, state); each `kind` has a drawer
 * here or in scenes-*.js:
 *
 *     LabScenes.kinds.pour = function (g, W, H, s, t, O) { ... }
 *
 * An effect that does not call O.show() gets a scene named after itself, so a drawer
 * keyed by an effect id receives s = {kind: id, p: its parameters, st: its state,
 * I: the inputs, on: its gate, items: [{id, p, st, on}] for every effect running}.
 *
 * g is a 2D canvas context, W x H the logical size (720 x 400), s the scene state,
 * t the time in seconds (for animation), O the whole output frame. Drawers only
 * read; all the physics and chemistry lives in the engine.
 *
 * Plain script, no DOM access, and only the common canvas calls (paths, arcs,
 * curves, rects, text, transforms, alpha), so tools/preview.py can render a scene
 * to a PNG without a browser.
 */
(function (root) {
  'use strict';

  var INK = '#e8ecf1', DIM = '#8b95a3', LINE = '#3a4250', GLASS = '#9fb0c4', ACCENT = '#ffb300';
  var FONT = 'system-ui, sans-serif';

  function clamp(x, a, b) { return x < a ? a : x > b ? b : x; }
  function lerp(a, b, k) { return a + (b - a) * k; }
  function rgb(c, a) {
    if (!c) return 'rgba(0,0,0,0)';
    if (typeof c === 'string') return c;
    var s = Math.round(clamp(c[0], 0, 255)) + ',' + Math.round(clamp(c[1], 0, 255)) + ',' + Math.round(clamp(c[2], 0, 255));
    return a == null ? 'rgb(' + s + ')' : 'rgba(' + s + ',' + a + ')';
  }
  function mix(a, b, k) { k = clamp(k, 0, 1); return [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)]; }
  // Repeatable noise: the same n always gives the same value in 0..1 (bubbles, crystals).
  function rnd(n) { var x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }

  function text(g, s, x, y, size, color, align, bold) {
    g.font = (bold ? '700 ' : '') + (size || 14) + 'px ' + FONT;
    g.textAlign = align || 'left';
    g.textBaseline = 'middle';
    g.fillStyle = color || INK;
    g.fillText(String(s), x, y);
  }
  function line(g, x1, y1, x2, y2, color, width) {
    g.strokeStyle = color || LINE; g.lineWidth = width || 2;
    g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
  }
  function arrow(g, x1, y1, x2, y2, color, width) {
    var a = Math.atan2(y2 - y1, x2 - x1), w = width || 3, h = 5 + w * 2;
    if (Math.abs(x2 - x1) + Math.abs(y2 - y1) < 2) return;
    line(g, x1, y1, x2 - Math.cos(a) * h * 0.6, y2 - Math.sin(a) * h * 0.6, color, w);
    g.fillStyle = color || LINE;
    g.beginPath();
    g.moveTo(x2, y2);
    g.lineTo(x2 - Math.cos(a - 0.45) * h, y2 - Math.sin(a - 0.45) * h);
    g.lineTo(x2 - Math.cos(a + 0.45) * h, y2 - Math.sin(a + 0.45) * h);
    g.closePath(); g.fill();
  }
  function spring(g, x1, y1, x2, y2, coils, color, amp) {
    var n = (coils || 8) * 2, dx = x2 - x1, dy = y2 - y1, len = Math.sqrt(dx * dx + dy * dy) || 1;
    var nx = -dy / len, ny = dx / len, a = amp || 10;
    g.strokeStyle = color || GLASS; g.lineWidth = 2.5;
    g.beginPath(); g.moveTo(x1, y1);
    for (var i = 1; i < n; i++) {
      var k = i / n, s = i % 2 ? a : -a;
      g.lineTo(x1 + dx * k + nx * s, y1 + dy * k + ny * s);
    }
    g.lineTo(x2, y2); g.stroke();
  }
  function wall(g, x, y, h, side) {                    // hatched wall; side -1 = hatching to the left
    var d = side < 0 ? -12 : 12;
    line(g, x, y, x, y + h, GLASS, 3);
    for (var yy = y + 6; yy < y + h; yy += 14) line(g, x, yy, x + d, yy + 10, LINE, 2);
  }
  function ground(g, x, y, w) {
    line(g, x, y, x + w, y, GLASS, 3);
    for (var xx = x + 6; xx < x + w; xx += 16) line(g, xx, y, xx - 9, y + 10, LINE, 2);
  }
  // A needle gauge: frac in -1..1, zero at the top.
  function gauge(g, x, y, r, frac, label, color) {
    g.strokeStyle = LINE; g.lineWidth = 3;
    g.beginPath(); g.arc(x, y, r, Math.PI, 2 * Math.PI); g.stroke();
    for (var i = -2; i <= 2; i++) {
      var a = -Math.PI / 2 + i * Math.PI / 5;
      line(g, x + Math.cos(a) * r * 0.82, y + Math.sin(a) * r * 0.82, x + Math.cos(a) * r, y + Math.sin(a) * r, DIM, 2);
    }
    var n = -Math.PI / 2 + clamp(frac, -1, 1) * Math.PI * 0.42;
    line(g, x, y, x + Math.cos(n) * r * 0.9, y + Math.sin(n) * r * 0.9, color || ACCENT, 3);
    g.fillStyle = color || ACCENT; g.beginPath(); g.arc(x, y, 4, 0, 2 * Math.PI); g.fill();
    if (label) text(g, label, x, y + 16, 12, DIM, 'center');
  }
  // The board the student holds, seen from above: a rounded card with its 3 x 3 lights.
  function board(g, x, y, size, angle, O, label) {
    var s = size || 60, c = s / 3.6;
    g.save();
    g.translate(x, y); g.rotate(angle || 0);
    g.fillStyle = '#1d2530'; g.strokeStyle = GLASS; g.lineWidth = 2;
    g.beginPath(); g.rect(-s / 2, -s / 2, s, s); g.fill(); g.stroke();
    for (var i = 0; i < 9; i++) {
      var p = O && O.px ? O.px[i] : [0, 0, 0], lit = Math.max(p[0], p[1], p[2]) > 4;
      g.fillStyle = lit ? rgb(mix([40, 46, 56], p, 0.9)) : '#0b0d10';
      g.fillRect(-c * 1.5 + (i % 3) * c + 1.5, -c * 1.5 + Math.floor(i / 3) * c + 1.5, c - 3, c - 3);
    }
    g.restore();
    if (label) text(g, label, x, y + s / 2 + 14, 12, DIM, 'center');
  }
  // A glass vessel with liquid. o: {color, level 0..1, bubbles 0..1, t, crystals 0..1,
  // sediment: {color, amount 0..1}, glow 0..1, smoke 0..1, flash 0..1}
  function beaker(g, x, y, w, h, o) {
    o = o || {};
    var lv = clamp(o.level == null ? 0.6 : o.level, 0, 1), top = y + h - (h - 8) * lv, i;
    if (lv > 0.005 && o.color) {
      g.fillStyle = rgb(o.color, 0.88);
      g.fillRect(x + 3, top, w - 6, y + h - 3 - top);
      g.fillStyle = rgb(mix(o.color, [255, 255, 255], 0.35), 0.9);
      g.fillRect(x + 3, top, w - 6, 3);
    }
    if (o.glow > 0 && o.color) {
      g.fillStyle = rgb(mix(o.color, [255, 255, 255], 0.6), 0.25 * o.glow);
      g.fillRect(x - 10, top - 10, w + 20, y + h - top + 16);
    }
    if (o.sediment && o.sediment.amount > 0) {
      g.fillStyle = rgb(o.sediment.color, 0.95);
      g.fillRect(x + 3, y + h - 3 - (h * 0.22) * clamp(o.sediment.amount, 0, 1), w - 6, (h * 0.22) * clamp(o.sediment.amount, 0, 1));
    }
    if (o.crystals > 0 && o.color) {                   // undissolved crystals on the bottom
      g.fillStyle = rgb(mix(o.color, [0, 0, 0], 0.35));
      for (i = 0; i < Math.round(14 * o.crystals); i++) {
        g.fillRect(x + 6 + rnd(i + 1) * (w - 16), y + h - 8 - rnd(i + 31) * 6, 4, 4);
      }
    }
    if (o.bubbles > 0 && lv > 0.05) {
      g.strokeStyle = 'rgba(255,255,255,0.8)'; g.lineWidth = 1.5;
      var n = Math.round(4 + 16 * clamp(o.bubbles, 0, 1)), span = y + h - 6 - top;
      for (i = 0; i < n; i++) {
        var ph = (rnd(i + 7) + (o.t || 0) * (0.35 + 0.5 * rnd(i + 3))) % 1;
        g.beginPath();
        g.arc(x + 8 + rnd(i + 11) * (w - 16), y + h - 6 - ph * span, 2 + 2.5 * rnd(i + 5), 0, 2 * Math.PI);
        g.stroke();
      }
    }
    g.strokeStyle = GLASS; g.lineWidth = 3;
    g.beginPath(); g.moveTo(x - 4, y); g.lineTo(x, y + 4); g.lineTo(x, y + h); g.lineTo(x + w, y + h);
    g.lineTo(x + w, y + 4); g.lineTo(x + w + 4, y); g.stroke();
    if (o.smoke > 0) {
      for (i = 0; i < 6; i++) {
        var up = ((o.t || 0) * 0.4 + rnd(i + 2)) % 1;
        g.fillStyle = 'rgba(150,150,150,' + (0.35 * o.smoke * (1 - up)).toFixed(3) + ')';
        g.beginPath(); g.arc(x + w * (0.25 + 0.5 * rnd(i + 9)), y - up * 70, 10 + 16 * up, 0, 2 * Math.PI); g.fill();
      }
    }
    if (o.flash > 0) {
      g.fillStyle = 'rgba(255,255,255,' + (0.85 * clamp(o.flash, 0, 1)).toFixed(3) + ')';
      g.beginPath(); g.arc(x + w / 2, y + h / 2, Math.max(w, h) * (0.5 + 0.6 * o.flash), 0, 2 * Math.PI); g.fill();
    }
  }
  function hint(g, W, H, s) { if (s) text(g, s, W / 2, H - 14, 14, DIM, 'center'); }

  var kinds = {};

  // Fallback when no drawer exists for the scene's kind: the board itself, large, and its readings.
  kinds.board = function (g, W, H, s, t, O) {
    board(g, W / 2, H / 2 - 30, 170, 0, O);
    var reads = (O && O.reads) || [];
    for (var i = 0; i < Math.min(reads.length, 3); i++) {
      var r = reads[i], v = typeof r.value === 'number' ? (isFinite(r.value) ? r.value.toFixed(r.digits) : '—') : String(r.value);
      text(g, r.label + ': ' + v + ' ' + (r.unit || ''), W / 2, H - 92 + i * 22, 15, i ? DIM : INK, 'center');
    }
    hint(g, W, H, s && s.hint);
  };

  // Chemistry bench: the reagent shelf, the small beaker in your hand, the big beaker.
  // s: {shelf: [{button, name, color, form, used}], hand: {button, name, color, level,
  //     mixed, form} | null, tilt (deg), pouring 0..1, shaking 0..1,
  //     beaker: {color, level, fx, age}, note, hint}
  kinds.pour = function (g, W, H, s, t) {
    var shelf = s.shelf || [], hand = s.hand, bk = s.beaker || {}, i;
    var KEY = { 1: 'Button 1', 2: 'Button 2', 3: 'Knob press' };

    // shelf of reagent bottles on the left
    text(g, 'REAGENTS', 24, 28, 12, DIM, 'left', true);
    for (i = 0; i < shelf.length; i++) {
      var r = shelf[i], by = 52 + i * 88, held = hand && hand.button === r.button;
      g.fillStyle = held ? 'rgba(255,179,0,0.12)' : 'rgba(255,255,255,0.03)';
      g.fillRect(16, by - 6, 200, 78);
      if (held) { g.strokeStyle = ACCENT; g.lineWidth = 2; g.strokeRect(16, by - 6, 200, 78); }
      g.fillStyle = rgb(r.color, 0.9); g.fillRect(30, by + 18, 34, 42);            // bottle
      g.strokeStyle = GLASS; g.lineWidth = 2; g.strokeRect(30, by + 6, 34, 54);
      g.fillStyle = GLASS; g.fillRect(38, by - 2, 18, 8);
      text(g, r.name, 76, by + 16, 15, INK, 'left', true);
      text(g, KEY[r.button] || '', 76, by + 38, 13, held ? ACCENT : DIM);
      text(g, r.form === 'powder' ? 'crystals: shake to dissolve' : r.form === 'lumps' ? 'solid pieces' :
             r.form === 'flame' ? 'press to use' : 'liquid', 76, by + 56, 12, DIM);
    }

    // the big beaker
    var bx = 470, bw = 190, bh = 190, byTop = 130, fx = bk.fx, age = bk.age || 0;
    beaker(g, bx, byTop, bw, bh, {
      color: bk.color, level: bk.level, t: t,
      bubbles: fx === 'fizz' ? (age < 6 ? 1 : 0.3) : fx === 'heat' ? 0.25 : 0,
      sediment: fx === 'precipitate' ? { color: mix(bk.color || [200, 200, 200], [255, 255, 255], 0.5), amount: clamp(age / 4, 0, 1) } : null,
      glow: fx === 'glow' ? 0.6 + 0.4 * Math.sin(age * 2.5) : fx === 'heat' ? 0.5 * clamp(1 - age / 10, 0.2, 1) : 0,
      smoke: fx === 'smoke' ? clamp(1 - age / 5, 0, 1) : fx === 'explode' && age > 1 ? clamp(1 - (age - 1) / 4, 0, 1) : 0,
      flash: fx === 'flash' ? clamp(1 - age / 0.5, 0, 1) : fx === 'explode' ? clamp(1 - age / 1.2, 0, 1) : 0
    });
    for (i = 1; i <= 4; i++) line(g, bx + bw - 22, byTop + bh - i * bh / 5, bx + bw - 6, byTop + bh - i * bh / 5, DIM, 1.5);
    text(g, 'BIG BEAKER', bx + bw / 2, byTop + bh + 16, 12, DIM, 'center', true);
    if (fx === 'heat') text(g, 'warm', bx + bw + 28, byTop + bh / 2, 13, '#ff8a65', 'center');
    if (fx === 'cool') text(g, 'cold', bx + bw + 28, byTop + bh / 2, 13, '#64b5f6', 'center');

    // the small beaker in your hand, tipping toward the big one
    var hx = 350, hy = 96, hw = 64, hh = 82, tilt = clamp(s.tilt || 0, 0, 115) * Math.PI / 180;
    var wob = (s.shaking || 0) * 5 * Math.sin(t * 38);
    var lipX = hx + hw / 2, lipY = hy - hh / 2;                 // the pouring lip, before rotation
    var px = hx + wob + (lipX - hx) * Math.cos(tilt) - (lipY - hy) * Math.sin(tilt);
    var py = hy + (lipX - hx) * Math.sin(tilt) + (lipY - hy) * Math.cos(tilt);
    if (hand && s.pouring > 0.02) {                             // the stream
      var sw = 3 + 7 * s.pouring, surf = byTop + bh - (bh - 8) * clamp(bk.level || 0, 0, 1);
      if (hand.form === 'lumps') {
        g.fillStyle = rgb(hand.color);
        for (i = 0; i < 5; i++) {
          var fall = (t * 1.6 + i / 5) % 1;
          g.fillRect(px - 5 + 8 * rnd(i + 4), py + fall * (surf - py), 8, 8);
        }
      } else {
        g.strokeStyle = rgb(hand.color, 0.9); g.lineWidth = sw;
        g.beginPath(); g.moveTo(px, py);
        g.quadraticCurveTo(px + 30, py + 10, Math.max(px + 34, bx + 40), surf); g.stroke();
      }
    }
    g.save();
    g.translate(hx + wob, hy); g.rotate(tilt);
    beaker(g, -hw / 2, -hh / 2, hw, hh, hand ? {
      color: hand.form === 'powder' ? mix([190, 215, 235], hand.color, 0.15 + 0.85 * hand.mixed) : hand.color,
      level: hand.form === 'lumps' ? 0 : hand.level * 0.85,
      crystals: hand.form === 'powder' ? (1 - hand.mixed) * (hand.level > 0.02 ? 1 : 0) : 0, t: t
    } : { level: 0 });
    if (hand && hand.form === 'lumps' && hand.level > 0.02) {
      g.fillStyle = rgb(hand.color);
      for (i = 0; i < Math.ceil(6 * hand.level); i++) g.fillRect(-hw / 2 + 8 + (i % 3) * 16, hh / 2 - 14 - Math.floor(i / 3) * 12, 11, 9);
    }
    g.restore();
    text(g, 'IN YOUR HAND', hx, 22, 12, DIM, 'center', true);
    text(g, hand ? hand.name : 'empty', hx, hy + hh / 2 + 34, 15, hand ? INK : DIM, 'center', true);
    if (s.shaking > 0.1) {
      for (i = -1; i <= 1; i += 2) {
        g.strokeStyle = ACCENT; g.lineWidth = 2;
        g.beginPath(); g.arc(hx + i * (hw / 2 + 14), hy, 10, i < 0 ? 2.2 : -0.9, i < 0 ? 4.1 : 0.9); g.stroke();
      }
    }

    if (s.note) text(g, s.note, 480, H - 42, 15, ACCENT, 'center', true);
    hint(g, W, H, s.hint);
  };

  root.LabScenes = {
    kinds: kinds,
    util: { clamp: clamp, lerp: lerp, rgb: rgb, mix: mix, rnd: rnd, text: text, line: line, arrow: arrow, spring: spring,
            wall: wall, ground: ground, gauge: gauge, board: board, beaker: beaker, hint: hint,
            INK: INK, DIM: DIM, LINE: LINE, GLASS: GLASS, ACCENT: ACCENT },
    draw: function (g, W, H, O, t) {
      var s = (O && O.scene) || { kind: 'board' }, fn = kinds[s.kind] || kinds.board;
      if (fn === kinds.board && s.kind !== 'board') s = { kind: 'board', hint: '' };
      g.clearRect(0, 0, W, H);
      g.fillStyle = '#10141a'; g.fillRect(0, 0, W, H);
      g.save();
      try { fn(g, W, H, s, t || 0, O || {}); } finally { g.restore(); }
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
