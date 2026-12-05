/* Drawers for web/scenes.js: see the comment at the top of that file. */
(function (root) {
  'use strict';
  var S = root.LabScenes, K = S.kinds, U = S.util;
  var INK = U.INK, DIM = U.DIM, LINE = U.LINE, GLASS = U.GLASS, ACCENT = U.ACCENT;
  var TAU = 2 * Math.PI, WIRE = '#5b6676', HOT = '#ffb300';

  function num(x, d) { return typeof x === 'number' && isFinite(x) ? x : (d == null ? 0 : d); }
  function fmt(x, d) { return typeof x === 'number' && isFinite(x) ? x.toFixed(d) : '-'; }
  function rd(O, label) {
    var r = (O && O.reads) || [], i;
    for (i = 0; i < r.length; i++) if (r[i].label.indexOf(label) === 0) return r[i];
    return null;
  }
  function rdv(O, label, d) { var r = rd(O, label); return r ? num(r.value, d) : d; }
  function circle(g, x, y, r, fill, stroke, w) {
    g.beginPath(); g.arc(x, y, r, 0, TAU);
    if (fill) { g.fillStyle = fill; g.fill(); }
    if (stroke) { g.strokeStyle = stroke; g.lineWidth = w || 2; g.stroke(); }
  }
  function box(g, x, y, w, h, fill, stroke, lw) {
    if (fill) { g.fillStyle = fill; g.fillRect(x, y, w, h); }
    if (stroke) { g.strokeStyle = stroke; g.lineWidth = lw || 2; g.strokeRect(x, y, w, h); }
  }
  function avg(O) {                                   // mean colour of the light grid, 0..255, and its brightness 0..1
    var px = (O && O.px) || [], r = 0, gg = 0, b = 0, i, top = 0;
    for (i = 0; i < px.length; i++) {
      r += px[i][0]; gg += px[i][1]; b += px[i][2];
      top = Math.max(top, px[i][0], px[i][1], px[i][2]);
    }
    var n = px.length || 1;
    return { c: [r / n, gg / n, b / n], k: top / 255 };
  }
  function lit(O) { return avg(O).k > 0.02; }
  function srcValue(I, name) {                        // the same sources as engine.js
    switch (name) {
      case 'knob': return I.knob;
      case 'distance': return I.dist == null ? 4000 : I.dist;
      case 'tilt': return I.tilt;
      case 'mic': return I.mic * 100;
      case 'shake': return I.adev;
      case 'spin': return I.gyro;
      default: return null;
    }
  }
  var SRCNAME = { knob: 'Knob (clicks)', distance: 'Distance (mm)', tilt: 'Tilt (deg)', mic: 'Sound (%)',
                  shake: 'Shaking (g)', spin: 'Spin (deg/s)', time: 'Time (s)' };
  var SRCRANGE = { knob: [0, 20], distance: [30, 500], tilt: [0, 90], mic: [0, 100], shake: [0, 1], spin: [0, 360], time: [0, 10] };

  // ---- circuit parts
  function sw(g, x, y, closed, label, on) {          // a knife switch centred on (x, y)
    var col = closed ? HOT : DIM;
    U.line(g, x - 24, y, x - 12, y, WIRE, 3);
    U.line(g, x + 12, y, x + 24, y, WIRE, 3);
    circle(g, x - 12, y, 4, INK); circle(g, x + 12, y, 4, INK);
    if (closed) U.line(g, x - 12, y, x + 12, y, col, 4);
    else U.line(g, x - 12, y, x + 10, y - 16, col, 4);
    U.text(g, label, x, y + 24, 12, closed ? HOT : DIM, 'center', true);
    U.text(g, closed ? 'closed' : 'open', x, y + 38, 11, closed ? HOT : DIM, 'center');
  }
  function bulb(g, x, y, k, t) {
    var a = U.clamp(k, 0, 1);
    if (a > 0.02) {
      circle(g, x, y, 34 + 18 * a, 'rgba(255,214,120,' + (0.28 * a).toFixed(3) + ')');
      circle(g, x, y, 26 + 8 * a, 'rgba(255,214,120,' + (0.25 * a).toFixed(3) + ')');
    }
    circle(g, x, y, 22, 'rgba(' + Math.round(70 + 185 * a) + ',' + Math.round(70 + 144 * a) + ',' + Math.round(60 + 60 * a) + ',0.95)', GLASS, 3);
    g.strokeStyle = a > 0.05 ? '#fff3c4' : DIM; g.lineWidth = 2;
    g.beginPath(); g.moveTo(x - 8, y + 14); g.lineTo(x - 6, y - 2); g.lineTo(x - 2, y + 6); g.lineTo(x + 2, y - 4); g.lineTo(x + 6, y + 6); g.lineTo(x + 8, y + 14); g.stroke();
    U.line(g, x - 8, y + 22, x - 8, y + 30, WIRE, 3); U.line(g, x + 8, y + 22, x + 8, y + 30, WIRE, 3);
  }
  function fan(g, x, y, r, ang, blur) {
    var i;
    if (blur > 0) circle(g, x, y, r, 'rgba(159,176,196,' + (0.25 * blur).toFixed(3) + ')');
    g.save(); g.translate(x, y); g.rotate(ang);
    for (i = 0; i < 4; i++) {
      g.rotate(Math.PI / 2);
      g.fillStyle = GLASS; g.globalAlpha = blur > 0.6 ? 0.55 : 0.95;
      g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(r * 0.55, -r * 0.35, r, -r * 0.1);
      g.quadraticCurveTo(r * 0.8, r * 0.3, 0, 0); g.fill();
    }
    g.restore(); g.globalAlpha = 1;
    circle(g, x, y, r * 0.14, INK);
  }
  function motorBody(g, x, y, w, h) {
    box(g, x, y - h / 2, w, h, '#2a3340', GLASS, 3);
    box(g, x + w, y - 5, 18, 10, '#aab4c0', null);
    var i; for (i = 1; i < 4; i++) U.line(g, x + i * w / 4, y - h / 2 + 4, x + i * w / 4, y + h / 2 - 4, LINE, 2);
    U.text(g, 'M', x + w / 2, y, 20, INK, 'center', true);
  }

  // ------------------------------------------------------------------ circuit
  K.circuit = function (g, W, H, s, t, O) {
    var p = s.p, st = s.st || {}, I = s.I, i, S = st.sw || [false, false];
    var mode = p.mode, closed = mode === 'series' ? S[0] && S[1] : mode === 'parallel' ? S[0] || S[1] : S[0];
    var R = num(p.r_bulb, 10) + Math.max(0, num(I.knob, 0)) * num(p.r_per_click, 0);
    var V = num(p.voltage, 3), cur = closed ? V / R : 0, k = cur / (V / num(p.r_bulb, 10));
    var x0 = 70, x1 = 640, yT = 70, yB = 250, col = closed ? HOT : WIRE, load = p.load;
    var mA = cur * 1000;
    // wires (the loop)
    var swx = mode === 'series' ? [180, 280] : [250, 250];
    U.line(g, x0, yT, x1, yT, WIRE, 3);                 // top wire; coloured parts drawn after
    U.line(g, x0, yB, x1, yB, WIRE, 3);
    U.line(g, x0, yT, x0, yB, WIRE, 3);
    U.line(g, x1, yT, x1, yB, WIRE, 3);
    if (mode === 'parallel') {
      U.line(g, 190, yT, 190, yT + 48, WIRE, 3); U.line(g, 320, yT, 320, yT + 48, WIRE, 3);
      U.line(g, 190, yT + 48, 320, yT + 48, WIRE, 3);
      box(g, 200, yT - 2, 110, 6, '#10141a', null);       // gap in the main wire between the junctions
    }
    // current flows (dots) around the loop when closed
    var path = [[x0, yB], [x0, yT], [x1, yT], [x1, yB], [x0, yB]], len = 0, seg = [], j;
    for (j = 0; j < 4; j++) { seg.push(Math.abs(path[j + 1][0] - path[j][0]) + Math.abs(path[j + 1][1] - path[j][1])); len += seg[j]; }
    if (closed) {
      var phase = (t * (20 + 120 * U.clamp(k, 0, 1))) % 28, n = Math.floor(len / 28);
      for (i = 0; i < n; i++) {
        var d = (i * 28 + phase) % len, q = 0;
        while (q < 3 && d > seg[q]) { d -= seg[q]; q++; }
        var px = path[q][0] + (path[q + 1][0] - path[q][0]) * d / seg[q], py = path[q][1] + (path[q + 1][1] - path[q][1]) * d / seg[q];
        var onTop = py === yT && px > 160 && px < 340;
        if (onTop && (mode !== 'single' || true)) {
          if (mode === 'parallel') continue;            // dots on the branches instead
          if (px > swx[0] - 28 && px < swx[1] + 28) continue;
        }
        if (px > 560 && px < 720 && py > yT && py < yB && false) continue;
        circle(g, px, py, 3, HOT);
      }
      if (mode === 'parallel') {
        for (i = 0; i < 2; i++) {
          if (!S[i]) continue;
          var by = i === 0 ? yT : yT + 48;
          for (j = 0; j < 3; j++) {
            var xx = 200 + ((j * 40 + t * (20 + 120 * k)) % 120);
            if (xx < 235 || xx > 285 || true) if (xx < 226 || xx > 274) circle(g, Math.min(310, xx), by, 3, HOT);
          }
        }
      }
    }
    // battery (left side)
    box(g, x0 - 22, 140, 44, 40, '#10141a', null);
    U.line(g, x0 - 20, 150, x0 + 20, 150, INK, 3); U.line(g, x0 - 11, 166, x0 + 11, 166, INK, 6);
    U.text(g, '+', x0 + 30, 150, 14, INK, 'left', true);
    U.text(g, 'Battery', x0 + 30, 188, 12, DIM, 'left', true);
    U.text(g, fmt(V, 1) + ' V', x0 + 30, 170, 13, ACCENT, 'left', true);
    // switches
    if (mode === 'parallel') {
      box(g, 226, yT - 14, 48, 28, '#10141a', null); sw(g, 250, yT, S[0], 'S1 (button 1)');
      box(g, 226, yT + 48 - 14, 48, 28, '#10141a', null); sw(g, 250, yT + 48, S[1], 'S2 (button 2)');
    } else {
      box(g, swx[0] - 28, yT - 14, 56, 28, '#10141a', null); sw(g, swx[0], yT, S[0], 'S1 (button 1)');
      if (mode === 'series') { box(g, swx[1] - 28, yT - 14, 56, 28, '#10141a', null); sw(g, swx[1], yT, S[1], 'S2 (button 2)'); }
    }
    // ammeter
    var ax = 460;
    box(g, ax - 28, yT - 16, 56, 32, '#10141a', null);
    circle(g, ax, yT, 24, '#1d2530', GLASS, 3);
    U.text(g, 'A', ax, yT - 7, 14, INK, 'center', true);
    U.text(g, fmt(mA, 0), ax, yT + 8, 13, closed ? HOT : DIM, 'center', true);
    U.text(g, 'Ammeter (mA)', ax, yT - 34, 12, DIM, 'center', true);
    // rheostat on the bottom wire
    var rx = 330, rw = 150, fr = U.clamp(num(I.knob, 0) / 20, 0, 1);
    box(g, rx - rw / 2 - 6, yB - 16, rw + 12, 32, '#10141a', null);
    box(g, rx - rw / 2, yB - 10, rw, 20, '#2a3340', GLASS, 2);
    for (i = 0; i < 10; i++) U.line(g, rx - rw / 2 + 8 + i * (rw - 16) / 9, yB - 8, rx - rw / 2 + 8 + i * (rw - 16) / 9, yB + 8, WIRE, 2);
    var sx = rx - rw / 2 + 8 + fr * (rw - 16);
    U.arrow(g, sx, yB - 38, sx, yB - 14, ACCENT, 3);
    U.text(g, 'Rheostat (knob): ' + fmt(R - num(p.r_bulb, 10), 0) + ' ohm', rx, yB + 30, 12, DIM, 'center', true);
    // the load(s) on the right wire
    var loads = load === 'both' ? [yT + 55, yT + 125] : [(yT + yB) / 2];
    box(g, x1 - 30, yT + 20, 60, yB - yT - 40, '#10141a', null);
    var li = 0;
    if (load !== 'motor') {
      bulb(g, x1, loads[li], k * k, t);
      U.text(g, 'Bulb ' + fmt(p.r_bulb, 0) + ' ohm', x1 - 40, loads[li], 12, DIM, 'right', true); li++;
    }
    if (load !== 'bulb') {
      var my = loads[li];
      circle(g, x1, my, 22, '#2a3340', GLASS, 3); U.text(g, 'M', x1, my, 16, INK, 'center', true);
      g.save(); g.translate(x1 - 52, my); fan(g, 0, 0, 14, t * 16 * U.clamp(k, 0, 1), k); g.restore();
      U.text(g, 'Motor', x1 - 40, my + 22, 12, DIM, 'right', true);
    }
    // formula
    U.text(g, 'I = V / R = ' + fmt(V, 1) + ' / ' + fmt(R, 0) + ' = ' + fmt(mA, 0) + ' mA', 410, 170, 17, closed ? HOT : DIM, 'center', true);
    U.text(g, closed ? 'Circuit closed: current flows' : 'Circuit open: no current', 410, 194, 13, closed ? INK : DIM, 'center');
    U.board(g, 90, 335, 56, 0, O);
    U.text(g, mode === 'series' ? 'Both switches must be closed' : mode === 'parallel' ? 'Either switch closes it' : 'One switch', 130, 305, 12, DIM, 'left');
    U.text(g, 'Bulb power ' + fmt(cur * cur * num(p.r_bulb, 10), 2) + ' W', 130, 335, 13, INK, 'left', true);
    U.text(g, 'Turn the knob: more resistance, less current', 130, 355, 12, DIM, 'left');
    U.hint(g, W, H, mode === 'single' ? 'Press button 1 to close the switch, turn the knob to change the resistance' :
      'Press buttons 1 and 2 to open and close the switches, turn the knob for resistance');
  };

  // ---------------------------------------------------------------- induction
  // The board is a bar magnet beside a coil (the book). Colours: yellow = magnetic field and flux,
  // green = current, red = N, blue = S, orange = the coil's force on the magnet.
  // The field is that of a small magnet at the board's centre. A line of it is r = (a / c) sin^2(angle
  // from the magnet's axis), where c is the flux of one turn of radius a that the line encloses, so the
  // lines through the coil are exactly those with c below the engine's flux per turn,
  // (a^2 / (d^2 + a^2))^1.5, a = 4 cm. Moved toward and away, that flux spans a thousandfold over the
  // distance sensor's range, so the twelve lines a side are spaced evenly in log c, from the flux per
  // turn at the far end of the range up to 1 (touching): the count changes at every distance taught.
  // Spun, the flux per turn goes as cos(angle), so eight lines a side spaced evenly in c: the count is the flux.
  var IND_N = '#ff4d4d', IND_S = '#4d8dff', IND_CUR = '#5ee08a', IND_FORCE = '#ff9f43', IND_CU = '#d98f4e';
  var IND_LINES = 12, IND_SPIN_LINES = 8;
  var IND_FAR = SRCRANGE.distance[1] / 10, IND_LO = Math.pow(16 / (IND_FAR * IND_FAR + 16), 1.5);

  function indTag(g, str, x, y, size, color, align, bold) {      // text on a dark patch, readable over field lines
    var w = String(str).length * size * (bold ? 0.56 : 0.52) + 10;
    var x0 = align === 'center' ? x - w / 2 : align === 'right' ? x - w + 5 : x - 5;
    g.fillStyle = 'rgba(16,20,26,0.82)'; g.fillRect(x0, y - size * 0.75, w, size * 1.5);
    U.text(g, str, x, y, size, color, align, bold);
  }
  function indHead(g, x, y, ang, size, color) {
    g.fillStyle = color; g.beginPath();
    g.moveTo(x + Math.cos(ang) * size, y + Math.sin(ang) * size);
    g.lineTo(x + Math.cos(ang + 2.5) * size, y + Math.sin(ang + 2.5) * size);
    g.lineTo(x + Math.cos(ang - 2.5) * size, y + Math.sin(ang - 2.5) * size);
    g.closePath(); g.fill();
  }
  // One field line: [x, y, along, across] points, from the N end (angle 0) round to the S end (angle pi).
  function indLine(xm, ym, aN, L, half) {
    var pts = [], n = 280, ca = Math.cos(aN), sa = Math.sin(aN), i;
    for (i = 1; i < n; i++) {
      var th = Math.PI * i / n, sn = Math.sin(th), r = L * sn * sn, al = r * Math.cos(th), pe = half * r * sn;
      pts.push([xm + al * ca - pe * sa, ym + al * sa + pe * ca, al, pe]);
    }
    return pts;
  }
  function indStroke(g, pts, color, w, ok) {
    var pen = false, i;
    g.strokeStyle = color; g.lineWidth = w; g.beginPath();
    for (i = 0; i < pts.length; i++) {
      if (!ok(pts[i])) { pen = false; continue; }
      if (pen) g.lineTo(pts[i][0], pts[i][1]); else { g.moveTo(pts[i][0], pts[i][1]); pen = true; }
    }
    g.stroke();
  }
  // An arrowhead on a line where it crosses x = xa near the axis, pointing the way the field goes.
  function indHeadAt(g, pts, xa, ym, near, ok, color, size) {
    for (var i = 1; i < pts.length; i++) {
      var a = pts[i - 1], b = pts[i];
      if ((a[0] - xa) * (b[0] - xa) <= 0 && a[0] !== b[0] && Math.abs(b[1] - ym) < near && ok(b)) {
        indHead(g, b[0], b[1], Math.atan2(b[1] - a[1], b[0] - a[0]), size, color);
        return;
      }
    }
  }
  // The magnet: N half red, S half blue, the board's live lights in the middle; letters stay upright.
  function indMagnet(g, x, y, aN, hl, hw, O, alpha) {
    g.save();
    g.globalAlpha = alpha;
    g.translate(x, y); g.rotate(aN);
    g.fillStyle = '#1d2530'; g.fillRect(-hl, -hw, 2 * hl, 2 * hw);
    g.fillStyle = IND_N; g.fillRect(hw, -hw, hl - hw, 2 * hw);
    g.fillStyle = IND_S; g.fillRect(-hl, -hw, hl - hw, 2 * hw);
    g.strokeStyle = '#e8ecf1'; g.lineWidth = 2; g.strokeRect(-hl, -hw, 2 * hl, 2 * hw);
    U.board(g, 0, 0, 2 * hw - 4, 0, O);
    g.restore();
    g.save(); g.globalAlpha = alpha;
    var m = (hl + hw) / 2;
    U.text(g, 'N', x + Math.cos(aN) * m, y + Math.sin(aN) * m, 17, '#ffffff', 'center', true);
    U.text(g, 'S', x - Math.cos(aN) * m, y - Math.sin(aN) * m, 17, '#ffffff', 'center', true);
    g.restore();
  }
  // Half of each loop of the coil: the back halves go behind the magnet, the front halves over it.
  function indLoops(g, xs, y, rx, ry, front) {
    g.strokeStyle = IND_CU; g.lineWidth = 3;
    for (var i = 0; i < xs.length; i++) {
      g.beginPath();
      g.ellipse(xs[i], y, rx, ry, 0, front ? -Math.PI / 2 : Math.PI / 2, front ? Math.PI / 2 : 1.5 * Math.PI);
      g.stroke();
    }
  }
  function indGalvanometer(g, x0, y0, w, h, cur, unsigned) {
    var cx = x0 + w / 2, cy = y0 + h - 34, r = 84, span = 1.2, i;
    var frac = cur === 0 ? 0 : (cur > 0 ? 1 : -1) * U.clamp(Math.sqrt(Math.abs(cur) / 200), 0, 1);
    box(g, x0, y0, w, h, '#1a2029', GLASS, 2);
    U.text(g, 'GALVANOMETER', x0 + 10, y0 + 13, 11, DIM, 'left', true);
    g.strokeStyle = GLASS; g.lineWidth = 3;
    g.beginPath(); g.arc(cx, cy, r, -Math.PI / 2 - span, -Math.PI / 2 + span); g.stroke();
    for (i = -4; i <= 4; i++) {
      var a = -Math.PI / 2 + span * i / 4, in1 = i === 0 ? 0.72 : i % 2 ? 0.9 : 0.82;
      U.line(g, cx + Math.cos(a) * r * in1, cy + Math.sin(a) * r * in1, cx + Math.cos(a) * r, cy + Math.sin(a) * r, i === 0 ? INK : DIM, i === 0 ? 3 : 2);
    }
    U.text(g, '−', cx + Math.cos(-Math.PI / 2 - span) * (r + 14), cy + Math.sin(-Math.PI / 2 - span) * (r + 14), 22, INK, 'center', true);
    U.text(g, '+', cx + Math.cos(-Math.PI / 2 + span) * (r + 14), cy + Math.sin(-Math.PI / 2 + span) * (r + 14), 22, INK, 'center', true);
    var n = -Math.PI / 2 + frac * span, col = cur === 0 ? DIM : IND_CUR;
    U.line(g, cx, cy, cx + Math.cos(n) * r * 0.93, cy + Math.sin(n) * r * 0.93, col, 4);
    circle(g, cx, cy, 7, col, null);
    var mA = Math.abs(cur) < 10 ? fmt(cur, 1) : fmt(cur, 0);
    U.text(g, (cur > 0 && !unsigned ? '+' : '') + mA + ' mA', cx, y0 + h - 13, 17, cur === 0 ? DIM : IND_CUR, 'center', true);   // shaking: a size, no direction
  }
  // Flux and current against the same time axis, last 8 s: the current is the slope of the flux.
  // The flux is scaled to its largest size in the window, its zero line in the middle only when both
  // poles' flux is there, at the top when only S's. Shaking has no flux: only the size of the current.
  function indGraph(g, x0, y0, x1, y1, hist, flux) {
    var lx = x0, px0 = x0 + 66, pw = x1 - px0, SPAN = 8, i;
    var tNow = hist.length ? num(hist[hist.length - 1][0], 0) : 0;
    var fmax = 0, cmax = 20, pos = false, neg = false;
    for (i = 0; i < hist.length; i++) {
      var fv = num(hist[i][1], 0);
      fmax = Math.max(fmax, Math.abs(fv));
      cmax = Math.max(cmax, Math.abs(num(hist[i][2], 0)));
      if (fv > 0) pos = true; else if (fv < 0) neg = true;
    }
    U.text(g, flux ? 'current = how fast the flux changes' : 'size of the current (shaking has no direction)', lx, y0 + 7, 14, INK, 'left', true);
    var fy0 = y0 + 22, fh = 50, cy0 = fy0 + fh + 10, ch = y1 - cy0;
    if (flux) {
      box(g, px0, fy0, pw, fh, '#161b23', null);
      U.text(g, 'flux', lx, fy0 + fh / 2, 16, ACCENT, 'left', true);
    }
    box(g, px0, cy0, pw, ch, '#161b23', null);
    U.text(g, 'current', lx, cy0 + ch / 2, 16, IND_CUR, 'left', true);
    var fz = pos && neg ? fy0 + fh / 2 : neg ? fy0 + 3 : fy0 + fh - 3, fs = pos && neg ? fh / 2 - 4 : fh - 7;
    var cz = cy0 + ch / 2, cs = ch / 2 - 4;
    if (flux) U.line(g, px0, fz, x1, fz, LINE, 1.5);
    U.line(g, px0, cz, x1, cz, LINE, 1.5);
    U.text(g, '0', px0 - 6, cz, 11, DIM, 'right');
    function plot(col, zero, scale, idx, color) {
      g.strokeStyle = color; g.lineWidth = 3; g.beginPath();
      var pen = false;
      for (var j = 0; j < hist.length; j++) {
        var age = tNow - num(hist[j][0], 0);
        if (age > SPAN || age < 0) continue;
        var x = x1 - age / SPAN * pw, y = zero - U.clamp(num(hist[j][idx], 0) / scale, -1, 1) * col;
        if (pen) g.lineTo(x, y); else { g.moveTo(x, y); pen = true; }
      }
      g.stroke();
    }
    if (flux && fmax > 0) plot(fs, fz, fmax, 1, ACCENT);          // no flux at all: the zero line is the trace
    plot(cs, cz, cmax, 2, IND_CUR);
    U.text(g, 'now', x1, y1 + 8, 11, DIM, 'right');
    U.text(g, '8 s ago', px0, y1 + 8, 11, DIM, 'left');
  }

  K.induction = function (g, W, H, s, t, O) {
    var p = s.p || {}, st = s.st || {}, i, k, h;
    var mode = p.motion === 'spin' ? 'spin' : p.motion === 'shake' ? 'shake' : 'distance';
    var turns = Math.max(0, num(st.turns, num(p.turns, 100)));
    var pole = st.pole === -1 ? -1 : 1, cur = num(st.cur, 0), speed = num(st.speed, 0);
    var rate = num(st.rate, 0), hist = st.hist || [], flip = U.clamp(num(st.flip, 1), 0, 1), flipping = flip < 1;
    // The pole the coil's near face becomes (Lenz), as the engine works it out: +1 N, -1 S, 0 none.
    var face = st.face === 1 ? 1 : st.face === -1 ? -1 : 0;
    var dmm = typeof st.d === 'number' && isFinite(st.d) ? st.d : null;
    var mag = U.clamp(Math.sqrt(Math.abs(cur) / 200), 0, 1);       // as on the board: lights, buzz
    var AX = 120, XC = 190, R = 44, PXCM = R / 4, HL = 42, HW = 15, TOP = 4, BOT = 232;

    // where the magnet is, and which way its N end points (half a turn behind while it is being turned round)
    var xm, aN = (pole > 0 ? Math.PI : 0) + Math.PI * (1 - flip), fade = 1, dcm = null;
    if (mode === 'distance') {
      dcm = dmm == null ? null : dmm / 10;
      xm = dcm == null ? W - HL - 10 : U.clamp(XC + dcm * PXCM, XC, W - HL - 10);
      if (dcm == null) fade = 0.35;
    } else if (mode === 'spin') {
      xm = XC + 70;
      aN += num(st.ang, 0) * Math.PI / 180;
    } else xm = XC + 150 + 7 * mag * Math.sin(t * 40);
    var perTurn = turns > 0 ? Math.abs(num(st.phi, 0)) / turns : 0;    // the engine's flux through one turn

    // the coil: more loops for more turns
    var nl = U.clamp(Math.round(turns / 25), 2, 16), sp = 6, xs = [];
    for (i = 0; i < nl; i++) xs.push(XC - i * sp);
    var xl = xs[nl - 1];

    // field lines, and which of them pass through the coil
    var inMag = function (q) { return Math.abs(q[2]) < HL + 1 && Math.abs(q[3]) < HW + 1; };
    var vis = function (q) { return !inMag(q) && q[0] >= 0 && q[0] <= W && q[1] >= TOP && q[1] <= BOT; };
    // Spinning, the engine's flux per turn goes up to 1 (as if touching), so the lines are drawn larger to
    // match: all of them go through when the N end points at the coil. Two small loops are only for looks.
    var lines = [], through = 0, scale = mode === 'spin' ? Math.pow(Math.pow(xm - XC, 2) + R * R, 1.5) / (R * R) : R;
    var cs = [];
    if (mode === 'spin') {
      for (k = 0; k < IND_SPIN_LINES; k++) cs.push((k + 0.5) / IND_SPIN_LINES);
      cs.push(scale / 54, scale / 66);
    } else for (k = 0; k < IND_LINES; k++) cs.push(Math.pow(IND_LO, 1 - (k + 0.5) / IND_LINES));
    for (k = 0; k < cs.length; k++) {
      for (h = -1; h <= 1; h += 2) {
        var thr = cs[k] < perTurn;
        if (thr) through++;
        lines.push({ pts: indLine(xm, AX, aN, scale / cs[k], h), thr: thr });
      }
    }
    g.save(); g.globalAlpha = fade;
    for (i = 0; i < lines.length; i++) {
      if (lines[i].thr) continue;
      indStroke(g, lines[i].pts, '#46505f', 1.5, vis);
      var mid = lines[i].pts[Math.floor(lines[i].pts.length / 2)];
      if (vis(mid)) {
        var nx = lines[i].pts[Math.floor(lines[i].pts.length / 2) + 1];
        indHead(g, mid[0], mid[1], Math.atan2(nx[1] - mid[1], nx[0] - mid[0]), 6, '#5d6878');
      }
    }
    g.restore();

    // the leads to the galvanometer, then the coil's back halves, the lines through it, the magnet, the front halves
    var GX = 14, GY = 240, GW = 226, GH = 138;
    g.strokeStyle = WIRE; g.lineWidth = 3;
    g.beginPath(); g.moveTo(xl, AX + R); g.lineTo(xl, GY); g.stroke();
    g.beginPath(); g.moveTo(xl, AX - R); g.lineTo(xl - 22, AX - R); g.lineTo(xl - 22, GY); g.stroke();
    indLoops(g, xs, AX, 10, R, false);
    for (i = 0; i < lines.length; i++) {
      if (!lines[i].thr) continue;
      indStroke(g, lines[i].pts, ACCENT, 3, vis);
      indHeadAt(g, lines[i].pts, xl - 30, AX, R + 40, vis, ACCENT, 9);
    }
    indMagnet(g, xm, AX, aN, HL, HW, O, fade);
    indLoops(g, xs, AX, 10, R, true);

    // current round the coil: arrows running along the front of the loops (down when the near face is N)
    if (face !== 0 && cur !== 0) {
      var ph = (t * (0.4 + 1.2 * mag)) % 1, dn = face > 0 ? 1 : -1;
      for (i = 0; i < nl; i += 3) {
        for (var q = 0; q < 2; q++) {
          var f = 0.15 + 0.7 * ((ph + q / 2) % 1), fi = -Math.PI / 2 + Math.PI * (dn > 0 ? f : 1 - f);
          var ax = xs[i] + 10 * Math.cos(fi), ay = AX + R * Math.sin(fi);
          indHead(g, ax, ay, Math.atan2(dn * R * Math.cos(fi), -dn * 10 * Math.sin(fi)), 9, IND_CUR);
        }
      }
    }

    // the pole the coil's near face becomes, with the way the current goes round as seen from the magnet
    var bx = XC + 4, by = AX - R - 20, fcol = face > 0 ? IND_N : face < 0 ? IND_S : DIM;
    circle(g, bx, by, 15, face ? fcol : '#1d2530', face ? null : LINE, 2);
    if (face) U.text(g, face > 0 ? 'N' : 'S', bx, by + 1, 18, '#ffffff', 'center', true);
    if (face) {                                                    // anticlockwise seen from the magnet = N
      var r2 = 22, a1 = face > 0 ? 0.15 * Math.PI : -1.15 * Math.PI, a2 = face > 0 ? -1.15 * Math.PI : 0.15 * Math.PI;
      g.strokeStyle = IND_CUR; g.lineWidth = 3; g.beginPath();
      g.arc(bx, by, r2, a1, a2, face > 0); g.stroke();
      indHead(g, bx + r2 * Math.cos(a2), by + r2 * Math.sin(a2), a2 + (face > 0 ? -Math.PI / 2 : Math.PI / 2), 8, IND_CUR);
    }
    indTag(g, fmt(turns, 0) + ' turns', XC - 32, by + 5, 14, INK, 'right', true);

    // counts and verdict
    if (mode !== 'shake') {                                        // shaking has no flux to count
      indTag(g, 'lines through the coil: ' + through, 12, 20, 17, ACCENT, 'left', true);
      var phiNow = num(st.phi, 0);
      indTag(g, 'flux ' + fmt(phiNow, Math.abs(phiNow) < 10 ? 1 : 0) + ' units', 12, 41, 13, DIM, 'left');
    }
    var verdict, vcol = cur === 0 ? INK : IND_CUR;
    if (mode === 'distance') {
      verdict = dcm == null ? 'No reading: point the board at the coil' : flipping ? 'Turning round: the flux reverses, current flows' :
        face && pole * rate > 0 ? 'More flux: current flows' :
        face && pole * rate < 0 ? 'Less flux: current reverses' : perTurn > 0.12 ? 'Still: lots of flux, NO current' : 'Still: no change, no current';
      if (dcm == null) vcol = DIM;
    } else if (mode === 'spin') verdict = cur !== 0 ? 'Turning: the current reverses twice a turn' : speed > 0 ? 'Turning' : 'Not turning: no current';
    else verdict = cur !== 0 ? 'Shaking: current flows' : 'Still: no current';
    indTag(g, verdict, W - 12, 20, 18, vcol, 'right', true);

    if (mode === 'distance' && dcm != null) {
      // how far, the way it moves, and the coil's push or pull on it (Lenz)
      var dy = AX + R + 26;
      U.line(g, XC, dy - 8, XC, dy + 8, DIM, 2); U.line(g, xm, dy - 8, xm, dy + 8, DIM, 2);
      if (xm - XC > 16) { U.arrow(g, (XC + xm) / 2, dy, XC + 1, dy, DIM, 2); U.arrow(g, (XC + xm) / 2, dy, xm - 1, dy, DIM, 2); }
      indTag(g, fmt(dcm, dcm < 10 ? 1 : 0) + ' cm', U.clamp((XC + xm) / 2, XC + 30, W - 40), dy + 16, 15, INK, 'center', true);
      var lx = U.clamp(xm, XC + 90, W - 70);
      if (speed !== 0) {
        var len = U.clamp(Math.abs(speed) * 2.5, 24, 70), sx = speed > 0 ? -1 : 1;
        U.arrow(g, xm - sx * len / 2, AX - HW - 16, xm + sx * len / 2, AX - HW - 16, INK, 4);
        indTag(g, speed > 0 ? 'moving in' : 'moving out', lx, AX - HW - 34, 14, INK, 'center', true);
      }
      if (cur !== 0 && face !== 0 && !flipping) {
        var rep = face === pole, fl = 30 + 40 * mag, fx = rep ? 1 : -1;
        U.arrow(g, xm - fx * fl / 2, AX + HW + 16, xm + fx * fl / 2, AX + HW + 16, IND_FORCE, 5);
        indTag(g, rep ? 'coil pushes back' : 'coil pulls back', lx, AX + HW + 34, 14, IND_FORCE, 'center', true);
      }
    } else if (mode === 'distance') {
      indTag(g, 'out of range', xm, AX + HW + 20, 14, DIM, 'center', true);
    } else if (mode === 'spin') {
      // the way it turns, and how fast
      U.text(g, fmt(speed, 1) + ' turns/s', 560, 92, 24, speed > 0 ? INK : DIM, 'center', true);
      if (speed > 0) {
        g.strokeStyle = INK; g.lineWidth = 3; g.beginPath(); g.arc(xm, AX, HL + 12, -0.35 * Math.PI, 0.25 * Math.PI); g.stroke();
        indHead(g, xm + (HL + 12) * Math.cos(0.25 * Math.PI), AX + (HL + 12) * Math.sin(0.25 * Math.PI), 0.75 * Math.PI, 9, INK);
        U.text(g, 'flux up, down, up...', 560, 124, 14, ACCENT, 'center', true);
        U.text(g, 'current +, −, +...', 560, 146, 14, IND_CUR, 'center', true);
      }
    } else {
      U.text(g, 'shaking ' + fmt(speed, 2) + ' g', 590, 100, 20, INK, 'center', true);
    }

    indGalvanometer(g, GX, GY, GW, GH, cur, mode === 'shake');
    indGraph(g, 256, GY, W - 12, GY + 126, hist, mode !== 'shake');

    var hint;
    if (mode === 'distance') {
      hint = dcm == null ? 'Point the board\'s distance sensor at the book: the book is the coil' :
        flipping ? 'Turning the magnet round reverses the flux: that makes current too' :
        face && pole * rate > 0 ? 'Now pull it out: watch the needle and the coil\'s pole flip' :
        face && pole * rate < 0 ? 'Press button 1 to turn the magnet round, push in again. Knob: more turns' :
        perTurn > 0.12 ? 'Held still: no current, however close. Now pull it out quickly' :
        'Push the magnet toward the coil: slowly, then quickly';
    } else if (mode === 'spin') {
      hint = speed > 0 ? 'Spin faster: bigger, closer peaks. Knob: more turns' : 'Lay the board flat and spin it, about one turn a second';
    } else hint = cur !== 0 ? 'Shake harder or add turns with the knob: more current' : 'Shake the board: a moving magnet makes current';
    U.hint(g, W, H, hint);
  };

  // ------------------------------------------------------------- electromagnet
  K.electromagnet = function (g, W, H, s, t, O) {
    var p = s.p, st = s.st || {}, I = s.I, i;
    var turns = num(st.turns, num(p.start_turns, 20)), core = !!st.core, n = U.clamp(num(st.n, 0), 0, 9);
    var amps = Math.max(0, num(I.knob, 0) * num(p.amps_per_click, 0.2));
    var str = turns * amps * (core ? num(p.core_factor, 5) : 1);
    var nx = 340, c0 = 80, c1 = 190, tip = core ? 250 : 206;
    // the nail, vertical through the coil with its point down; out of the coil it stands to the side
    var kx = core ? nx : nx + 110, ktop = core ? 62 : 90, kbot = core ? tip : 255;
    box(g, kx - 7, ktop, 14, kbot - ktop, core ? '#aab4c0' : '#5f6975', core ? '#e0e6ee' : GLASS, 2);
    g.fillStyle = core ? '#aab4c0' : '#5f6975'; g.beginPath(); g.moveTo(kx - 7, kbot); g.lineTo(kx, kbot + 20); g.lineTo(kx + 7, kbot); g.closePath(); g.fill();
    box(g, kx - 16, ktop - 6, 32, 8, core ? '#aab4c0' : '#5f6975', null);
    U.text(g, core ? 'iron nail (the core)' : 'iron nail, out', kx, ktop - 18, 12, DIM, 'center', true);
    // the coil
    var nw = U.clamp(Math.round(turns / 4), 0, 40);
    for (i = 0; i < nw; i++) {
      var yy = c0 + (nw > 1 ? i * (c1 - c0) / (nw - 1) : 0);
      g.strokeStyle = '#d98f4e'; g.lineWidth = 2.5;
      g.beginPath(); g.ellipse(nx, yy, 20, 5, 0, 0, TAU); g.stroke();
    }
    if (nw === 0) U.text(g, 'no turns', nx, 135, 12, DIM, 'center');
    U.text(g, 'coil: ' + fmt(turns, 0) + ' turns', nx - 34, 135, 14, INK, 'right', true);
    // battery and wires
    g.strokeStyle = WIRE; g.lineWidth = 3;
    g.beginPath(); g.moveTo(nx - 20, c0); g.lineTo(150, c0); g.lineTo(150, 125); g.stroke();
    g.beginPath(); g.moveTo(nx - 20, c1); g.lineTo(150, c1); g.lineTo(150, 150); g.stroke();
    U.line(g, 135, 125, 165, 125, INK, 3); U.line(g, 142, 138, 158, 138, INK, 6);
    U.text(g, 'I = ' + fmt(amps, 2) + ' A', 150, 220, 15, ACCENT, 'center', true);
    U.text(g, 'set by the knob', 150, 240, 12, DIM, 'center');
    // paper clips stuck to the lower end of the magnet
    var cys = (core ? tip + 28 : c1 + 18);
    for (i = 0; i < n; i++) {
      var col = i % 3, row = Math.floor(i / 3), px = nx - 24 + col * 24 + (row % 2) * 7, py = cys + row * 22;
      g.strokeStyle = '#cfd6e0'; g.lineWidth = 2;
      g.save(); g.translate(px, py); g.rotate(i % 2 ? 0.3 : -0.25);
      g.beginPath(); g.ellipse(0, 0, 7, 11, 0, 0, TAU); g.stroke();
      g.beginPath(); g.ellipse(0, 2, 4, 7, 0, 0, TAU); g.stroke();
      g.restore();
    }
    U.line(g, 250, 345, 430, 345, GLASS, 3);
    U.text(g, 'table', 340, 362, 11, DIM, 'center');
    U.text(g, 'Paper clips picked up: ' + fmt(n, 0), 560, 140, 18, n ? ACCENT : DIM, 'center', true);
    U.text(g, 'Strength = N x I' + (core ? ' x ' + fmt(p.core_factor, 0) : '') + ' = ' + fmt(str, 1), 560, 168, 14, INK, 'center');
    U.text(g, core ? 'Iron core IN: much stronger' : 'Iron core OUT: weak', 560, 192, 13, core ? '#bcc6ff' : DIM, 'center', true);
    U.board(g, 560, 270, 58, 0, O);
    U.text(g, 'one pixel per clip', 560, 316, 12, DIM, 'center');
    U.hint(g, W, H, 'Turn the knob for current, button 1 / 2 for more / fewer turns, press the knob for the iron core');
  };

  // -------------------------------------------------------------- reaction time
  var RT = { mode: null, t0: 0 };
  K.reaction_time = function (g, W, H, s, t, O) {
    var st = s.st || {}, mode = st.mode || 'idle', i, PX = 6, fingerY = 230, rx = 300;
    if (RT.mode !== mode) { RT.mode = mode; RT.t0 = t; }
    var last = st.last != null ? num(st.last, 0) : null;
    var fall = 0;
    if (mode === 'go') fall = Math.min(0.5 * 9.81 * Math.pow(t - RT.t0, 2) * 100, 24);
    else if (mode === 'idle' && last != null) fall = Math.min(0.5 * 9.81 * Math.pow(last / 1000, 2) * 100, 24);
    var bottom = fingerY + fall * PX, len = 30 * PX;
    // hand holding from above (a clamp), fingers below
    box(g, rx - 34, 30, 68, 18, '#3a4250', GLASS, 2);
    U.text(g, 'held here', rx + 50, 39, 11, DIM, 'left');
    box(g, rx - 18, bottom - len, 36, len, '#d8b55f', '#8a6d1e', 2);
    for (i = 0; i <= 30; i++) {
      var yy = bottom - i * PX, major = i % 5 === 0;
      U.line(g, rx - 18, yy, rx - 18 + (major ? 14 : 7), yy, '#5a4410', major ? 2 : 1);
      if (i % 5 === 0 && i < 30) U.text(g, i, rx + 8, yy, 11, '#3a2c06', 'center', true);
    }
    // fingers (thumb and finger around the zero end)
    box(g, rx - 54, fingerY - 6, 36, 12, '#e0a98a', null); box(g, rx + 18, fingerY - 6, 36, 12, '#e0a98a', null);
    U.text(g, 'fingers', rx - 70, fingerY, 12, DIM, 'right');
    U.line(g, rx - 60, fingerY, rx + 60, fingerY, 'rgba(255,255,255,0.35)', 1);
    // readout of how far
    var cm = fall;
    if (mode === 'wait') U.text(g, 'ruler not yet released', rx, 345, 12, DIM, 'center');
    else {
      U.arrow(g, rx + 100, fingerY, rx + 100, fingerY + 0.01 + (cm > 0.5 ? 0 : 0), DIM, 1);
      if (cm > 0.5) {
        U.arrow(g, rx + 90, bottom, rx + 90, fingerY, ACCENT, 2);
        U.text(g, 'fell ' + fmt(cm, 1) + ' cm', rx + 100, (bottom + fingerY) / 2, 14, ACCENT, 'left', true);
      }
    }
    // board and times
    var pill = mode === 'go' ? [0, 255, 60] : mode === 'wait' ? [160, 0, 0] : [60, 60, 130];
    U.board(g, 560, 110, 90, 0, O);
    U.text(g, mode === 'idle' ? 'Press button 1 to start' : mode === 'wait' ? 'Wait for green...' : 'GO! Catch it, press button 1', 560, 178, 14, U.rgb(U.mix([200, 200, 200], pill, 0.6)), 'center', true);
    if (last != null) {
      U.text(g, fmt(last, 0) + ' ms', 560, 225, 30, INK, 'center', true);
      U.text(g, 'your reaction time', 560, 252, 12, DIM, 'center');
      U.text(g, 'best ' + fmt(num(st.best, last), 0) + ' ms', 560, 276, 14, DIM, 'center', true);
      U.text(g, 'd = 1/2 g t^2 = ' + fmt(0.5 * 9.81 * Math.pow(last / 1000, 2) * 100, 1) + ' cm', 560, 306, 13, DIM, 'center');
    } else U.text(g, 'No try yet', 560, 225, 18, DIM, 'center', true);
    U.hint(g, W, H, mode === 'idle' ? 'Press button 1, then be ready to catch the ruler' : mode === 'wait' ? 'Hold still and wait for the green light' : 'Press button 1 as fast as you can');
  };

  // ------------------------------------------------------------------ stopwatch
  K.stopwatch = function (g, W, H, s, t, O) {
    var st = s.st || {}, p = s.p, i, run = st.t0 != null;
    var tt = Math.max(0, rdv(O, 'Stopwatch', num(st.acc, 0)));
    var cx = 360, cy = 185, r = 135;
    box(g, cx - 12, cy - r - 30, 24, 16, '#3a4250', GLASS, 2);
    circle(g, cx, cy, r + 8, '#1d2530', run ? '#37d67a' : GLASS, 5);
    circle(g, cx, cy, r, '#0f1318', LINE, 2);
    for (i = 0; i < 60; i++) {
      var a = i / 60 * TAU - Math.PI / 2, big = i % 5 === 0;
      U.line(g, cx + Math.cos(a) * (r - (big ? 16 : 8)), cy + Math.sin(a) * (r - (big ? 16 : 8)), cx + Math.cos(a) * (r - 2), cy + Math.sin(a) * (r - 2), big ? INK : DIM, big ? 3 : 1.5);
      if (big) U.text(g, i, cx + Math.cos(a) * (r - 32), cy + Math.sin(a) * (r - 32), 14, INK, 'center', true);
    }
    var sa = (tt % 60) / 60 * TAU - Math.PI / 2;
    U.line(g, cx - Math.cos(sa) * 22, cy - Math.sin(sa) * 22, cx + Math.cos(sa) * (r - 20), cy + Math.sin(sa) * (r - 20), ACCENT, 4);
    circle(g, cx, cy, 7, ACCENT);
    var m = Math.floor(tt / 60), secs = tt - m * 60;
    U.text(g, (m < 10 ? '0' : '') + m + ':' + (secs < 10 ? '0' : '') + secs.toFixed(2), cx, cy + 55, 26, INK, 'center', true);
    U.text(g, run ? 'RUNNING' : tt > 0 ? 'STOPPED' : 'READY', cx, cy - 50, 14, run ? '#37d67a' : DIM, 'center', true);
    U.board(g, 600, 120, 80, 0, O);
    U.text(g, 'button ' + fmt(num(p.button, 1), 0) + ': start / stop', 600, 180, 13, INK, 'center', true);
    U.text(g, 'knob press: reset', 600, 200, 13, DIM, 'center');
    U.text(g, fmt(tt, 2) + ' s', 120, 185, 32, run ? '#37d67a' : INK, 'center', true);
    U.hint(g, W, H, run ? 'Press button ' + fmt(num(p.button, 1), 0) + ' to stop. Press the knob to reset.' : 'Press button ' + fmt(num(p.button, 1), 0) + ' to start. Press the knob to reset.');
  };

  // ---------------------------------------------------------------- motor_drive
  K.motor_drive = function (g, W, H, s, t, O) {
    var k = U.clamp(num(O && O.spin, 0), 0, 1), pc = rdv(O, 'Motor power', k * 100), src = s.p.source;
    var on = !!s.on;
    motorBody(g, 150, 190, 150, 90);
    U.text(g, 'MOTOR', 225, 258, 12, DIM, 'center', true);
    box(g, 300, 185, 100, 10, '#aab4c0', null);
    fan(g, 425, 190, 72, t * 22 * k, k);
    U.text(g, 'FAN', 425, 285, 12, DIM, 'center', true);
    // speed bar
    box(g, 520, 90, 28, 200, '#1d2530', GLASS, 2);
    box(g, 522, 290 - 196 * k, 24, 196 * k, k > 0 ? ACCENT : null, null);
    U.text(g, 'Power', 534, 74, 12, DIM, 'center', true);
    U.text(g, fmt(pc, 0) + ' %', 534, 308, 18, k > 0 ? ACCENT : DIM, 'center', true);
    U.board(g, 630, 190, 56, 0, O);
    U.text(g, on ? 'Motor on' : 'Motor off', 360, 60, 18, on ? INK : DIM, 'center', true);
    U.text(g, src === 'fixed' ? 'Fixed speed' : 'Speed follows: ' + (SRCNAME[src] || src), 360, 86, 13, DIM, 'center');
    U.hint(g, W, H, on ? (src === 'fixed' ? 'The motor is running' : 'Change the ' + String(src) + ' to change the speed') : 'Switch it on with its button');
  };

  // ------------------------------------------------------------------------ map
  var TARGET = { led_brightness: 'LED brightness', led_hue: 'LED colour', led_bar: 'LED bar', vibration: 'Vibration', motor: 'Motor speed', tone: 'Tone pitch' };
  K.map = function (g, W, H, s, t, O) {
    var p = s.p, I = s.I, i, lo = num(p.in_min, 0), hi = num(p.in_max, 100);
    var r0 = rd(O, p.label || p.source), v = r0 ? num(r0.value, lo) : srcValue(I, p.source);
    if (v == null) v = lo;
    var k = hi === lo ? 0 : U.clamp((v - lo) / (hi - lo), 0, 1);
    if (!s.on) k = 0;
    var x0 = 70, x1 = 330, y = 130, name = p.label || SRCNAME[p.source] || p.source;
    U.text(g, 'INPUT: ' + name, x0, 60, 14, INK, 'left', true);
    box(g, x0, y - 8, x1 - x0, 16, '#1d2530', GLASS, 2);
    box(g, x0, y - 8, (x1 - x0) * k, 16, ACCENT, null);
    var mx = x0 + (x1 - x0) * k;
    U.arrow(g, mx, y - 38, mx, y - 12, INK, 3);
    U.text(g, fmt(v, 1) + ' ' + (p.unit || ''), mx, y - 50, 15, ACCENT, 'center', true);
    U.text(g, fmt(lo, 0) + ' gives 0 %', x0, y + 28, 12, DIM, 'left'); U.text(g, fmt(hi, 0) + ' gives 100 %', x1, y + 28, 12, DIM, 'right');
    // arrow to the output
    U.arrow(g, 345, y, 410, y, DIM, 3);
    U.text(g, 'map', 378, y - 16, 12, DIM, 'center');
    U.text(g, 'OUTPUT: ' + (TARGET[p.target] || p.target), 420, 60, 14, INK, 'left', true);
    var T = p.target, ox = 420;
    U.board(g, ox + 70, 150, 100, 0, O);
    if (T === 'vibration' || T === 'motor' || T === 'tone') {
      var amt = T === 'vibration' ? num(O && O.vib, 0) : T === 'motor' ? U.clamp(num(O && O.spin, 0), 0, 1) : (O && O.tone ? 1 : 0);
      if (T === 'vibration') for (i = 1; i <= 2; i++) { g.strokeStyle = ACCENT; g.lineWidth = 2; g.globalAlpha = amt; g.beginPath(); g.arc(ox + 70 + (i * 62) * 1, 150, 8 + i * 4, -0.7, 0.7); g.stroke(); g.beginPath(); g.arc(ox + 70 - i * 62, 150, 8 + i * 4, Math.PI - 0.7, Math.PI + 0.7); g.stroke(); g.globalAlpha = 1; }
      if (T === 'motor') fan(g, ox + 200, 150, 28, t * 20 * amt, amt);
      if (T === 'tone') for (i = 1; i <= 3; i++) { g.strokeStyle = ACCENT; g.lineWidth = 2; g.globalAlpha = amt * (1 - i * 0.2); g.beginPath(); g.arc(ox + 140, 150, 14 * i, -0.8, 0.8); g.stroke(); g.globalAlpha = 1; }
    }
    // output level bar
    box(g, ox, 240, 280, 16, '#1d2530', GLASS, 2);
    box(g, ox, 240, 280 * k, 16, ACCENT, null);
    U.text(g, fmt(k * 100, 0) + ' % of full', ox + 140, 272, 14, INK, 'center', true);
    if (T === 'tone' && O && O.tone) U.text(g, fmt(O.tone.f, 0) + ' Hz', ox + 140, 295, 13, DIM, 'center');
    // the line that does the mapping
    var gx = 100, gy = 282, gw = 200, gh = 52;
    U.line(g, gx, gy, gx, gy + gh, LINE, 2); U.line(g, gx, gy + gh, gx + gw, gy + gh, LINE, 2);
    U.line(g, gx, hi >= lo ? gy + gh : gy, gx + gw, hi >= lo ? gy : gy + gh, GLASS, 2);
    circle(g, gx + gw * k * (hi >= lo ? 1 : 1), gy + gh - gh * k, 5, ACCENT);
    U.text(g, 'input', gx + gw / 2, gy + gh + 14, 11, DIM, 'center'); U.text(g, 'output', gx - 6, gy + gh / 2, 11, DIM, 'right');
    U.hint(g, W, H, s.on ? 'Change ' + String(p.source) + ' and watch the output follow' : 'The mapping is off');
  };

  // ---------------------------------------------------------------------- alarm
  K.alarm = function (g, W, H, s, t, O) {
    var p = s.p, I = s.I, src = p.source, v = srcValue(I, src), rg = SRCRANGE[src] || [0, 100];
    var hit = v != null && s.on && (p.direction === 'below' ? v < p.threshold : v > p.threshold);
    var flash = lit(O), vib = num(O && O.vib, 0) > 0.05, snd = !!(O && O.tone);
    // the meter
    var x0 = 70, x1 = 350, y = 150, lo = Math.min(rg[0], p.threshold), hi = Math.max(rg[1], p.threshold);
    var fr = function (a) { return U.clamp((a - lo) / ((hi - lo) || 1), 0, 1); };
    U.text(g, (SRCNAME[src] || src), x0, 80, 14, INK, 'left', true);
    box(g, x0, y - 10, x1 - x0, 20, '#1d2530', GLASS, 2);
    if (v != null) box(g, x0, y - 10, (x1 - x0) * fr(v), 20, hit ? '#ff5252' : ACCENT, null);
    var tx = x0 + (x1 - x0) * fr(p.threshold);
    U.line(g, tx, y - 30, tx, y + 30, INK, 3);
    U.text(g, 'limit ' + fmt(p.threshold, 0), tx, y - 42, 13, INK, 'center', true);
    U.text(g, p.direction === 'below' ? 'alarm when BELOW the limit' : 'alarm when ABOVE the limit', (x0 + x1) / 2, y + 50, 12, DIM, 'center');
    if (v != null) {
      var vx = x0 + (x1 - x0) * fr(v);
      U.arrow(g, vx, y + 90, vx, y + 16, hit ? '#ff5252' : DIM, 3);
      U.text(g, fmt(v, 1), vx, y + 104, 15, hit ? '#ff5252' : INK, 'center', true);
    } else U.text(g, 'time-based: starts counting when switched on', (x0 + x1) / 2, y + 90, 12, DIM, 'center');
    // the siren
    var sx = 520, sy = 190, col = U.rgb(p.color && flash ? avg(O).c : [90, 20, 30]);
    if (flash) {
      var rays = 12, i;
      for (i = 0; i < rays; i++) {
        var a = i / rays * TAU + t * 0.5;
        U.line(g, sx + Math.cos(a) * 62, sy - 20 + Math.sin(a) * 62, sx + Math.cos(a) * 88, sy - 20 + Math.sin(a) * 88, col, 4);
      }
    }
    g.fillStyle = flash ? col : '#3a1c22'; g.beginPath(); g.arc(sx, sy - 20, 44, Math.PI, TAU); g.lineTo(sx + 44, sy - 20); g.closePath(); g.fill();
    g.strokeStyle = GLASS; g.lineWidth = 3; g.stroke();
    box(g, sx - 58, sy - 20, 116, 18, '#3a4250', GLASS, 2);
    box(g, sx - 70, sy - 2, 140, 12, '#2a3340', GLASS, 2);
    U.text(g, hit ? (p.label || 'ALARM!') : 'quiet', sx, sy + 40, hit ? 20 : 14, hit ? '#ff5252' : DIM, 'center', true);
    if (snd) { U.text(g, 'BEEP', sx + 100, sy - 60, 14, ACCENT, 'center', true); }
    if (vib) U.text(g, 'buzz', sx - 100, sy - 60, 14, ACCENT, 'center', true);
    U.board(g, sx, 320, 52, 0, O);
    U.hint(g, W, H, p.direction === 'below' ? 'Bring the ' + src + ' below the limit to set the alarm off' : 'Push the ' + src + ' over the limit to set the alarm off');
  };

  // ---------------------------------------------------------------------- light
  K.light = function (g, W, H, s, t, O) {
    var p = s.p, a = avg(O), cx = 360, cy = 185, i;
    var c = a.k > 0.02 ? a.c : [60, 64, 72];
    if (a.k > 0.02) {
      for (i = 0; i < 16; i++) {
        var an = i / 16 * TAU + 0.2, r0 = 90, r1 = 100 + 30 * a.k + 12 * Math.sin(t * 3 + i);
        U.line(g, cx + Math.cos(an) * r0, cy + Math.sin(an) * r0, cx + Math.cos(an) * r1, cy + Math.sin(an) * r1, U.rgb(c, 0.4 + 0.6 * a.k), 4);
      }
      circle(g, cx, cy, 105, U.rgb(c, 0.12 * Math.min(1, a.k * 2)));
    }
    U.board(g, cx, cy, 130, 0, O);
    var modes = { solid: 'Solid light', blink: 'Blinking', pulse: 'Pulsing (fading in and out)', rainbow: 'Rainbow, colours moving', sparkle: 'Sparkling' };
    U.text(g, modes[p.mode] || String(p.mode), cx, 28, 18, INK, 'center', true);
    if (p.mode === 'blink' || p.mode === 'pulse') U.text(g, fmt(p.hz, 1) + ' times a second', cx, 52, 13, DIM, 'center');
    // brightness bar
    box(g, 190, 340, 340, 14, '#1d2530', GLASS, 2);
    box(g, 190, 340, 340 * U.clamp(a.k, 0, 1), 14, U.rgb(c), null);
    U.text(g, 'brightness', 360, 366, 12, DIM, 'center');
    U.hint(g, W, H, s.on ? 'Watch the lights on the board' : 'The light is off');
  };

  // ---------------------------------------------------------------------- sound
  var SND = { t: -99, f: 0 };
  K.sound = function (g, W, H, s, t, O) {
    var p = s.p, i, f = O && O.tone ? num(O.tone.f, 0) : 0, bp = O && O.beeps && O.beeps.length ? O.beeps[0] : null;
    if (bp) f = num(bp.f, 0);
    if (f > 0) { SND.t = t; SND.f = f; }
    if (t < SND.t) SND.t = -99;
    var age = t - SND.t, act = age < 0.5 ? 1 - age / 0.5 : 0, ff = SND.f > 0 ? SND.f : num(p.hz, 660);
    var sx = 190, sy = 190;
    // speaker
    box(g, sx - 40, sy - 24, 36, 48, '#2a3340', GLASS, 3);
    g.fillStyle = '#3a4250'; g.strokeStyle = GLASS; g.lineWidth = 3;
    g.beginPath(); g.moveTo(sx - 4, sy - 24); g.lineTo(sx + 36, sy - 66); g.lineTo(sx + 36, sy + 66); g.lineTo(sx - 4, sy + 24); g.closePath(); g.fill(); g.stroke();
    // waves
    var wl = U.clamp(14000 / Math.max(80, ff) , 12, 70);
    if (act > 0) {
      for (i = 0; i < 7; i++) {
        var rr = ((i * wl + t * 160) % (wl * 7)) + 20;
        g.strokeStyle = 'rgba(255,179,0,' + (act * (1 - rr / (wl * 7 + 20))).toFixed(3) + ')'; g.lineWidth = 3;
        g.beginPath(); g.arc(sx + 36, sy, rr, -0.9, 0.9); g.stroke();
      }
    }
    var modes = { beep: 'Beep', rising: 'Rising sound', falling: 'Falling sound', buzz: 'Buzz (low, with vibration)', alarm: 'Alarm (two tones)' };
    U.text(g, modes[p.mode] || String(p.mode), 360, 40, 18, INK, 'center', true);
    U.text(g, act > 0 ? fmt(ff, 0) + ' Hz' : 'silent', 360, 66, 15, act > 0 ? ACCENT : DIM, 'center', true);
    // a wave picture: higher pitch = shorter wavelength
    var wy = 320, wx0 = 80, wx1 = 640;
    g.strokeStyle = act > 0 ? ACCENT : LINE; g.lineWidth = 2; g.beginPath();
    var per = U.clamp(30000 / Math.max(80, ff), 8, 160);
    for (i = 0; i <= 280; i++) { var x = wx0 + i * (wx1 - wx0) / 280, y = wy - (act > 0 ? 30 * act : 2) * Math.sin((x - wx0) / per * TAU - t * 10); if (i) g.lineTo(x, y); else g.moveTo(x, y); }
    g.stroke();
    U.text(g, 'high pitch = waves close together', 360, 366, 12, DIM, 'center');
    U.board(g, 560, 160, 90, 0, O);
    U.text(g, 'speaker in the board', 560, 220, 12, DIM, 'center');
    U.hint(g, W, H, s.on ? 'Listen to the board' : 'Switch it on with its button to play the sound');
  };
  // Seeing with 64 pixels: the distance sensor's 8 x 8 zones, each coloured by its distance
  // (nearer = brighter, the colours of the light grid) with the mm written in it. A zone with
  // no reading is grey with a cross: neither near nor far. Zones in front of the wall are
  // outlined. s: {zones: [64 mm or null] | null, lo, hi, none, near: [zone], wall, sim}
  K.depth_image = function (g, W, H, s, t, O) {
    var Z = s.zones, color = root.LabEngine.depthColor, CELL = 40, x0 = 40, y0 = 44, i;
    var lo = s.lo, hi = s.hi, near = {};
    (s.near || []).forEach(function (z) { near[z] = true; });
    function k(d) { return hi > lo ? (hi - d) / (hi - lo) : 1; }
    function noReading(x, y, w) {
      g.fillStyle = '#2b3038'; g.fillRect(x, y, w, w);
      U.line(g, x + 7, y + 7, x + w - 7, y + w - 7, DIM, 2);
      U.line(g, x + w - 7, y + 7, x + 7, y + w - 7, DIM, 2);
    }
    U.text(g, 'WHAT THE SENSOR SEES', x0, 24, 12, DIM, 'left', true);
    if (s.sim) U.text(g, 'SIMULATED', x0 + 8 * CELL, 24, 12, ACCENT, 'right', true);
    for (i = 0; i < 64; i++) {
      var x = x0 + (i % 8) * CELL, y = y0 + Math.floor(i / 8) * CELL, d = Z ? Z[i] : null;
      if (!Z) { g.strokeStyle = LINE; g.lineWidth = 1; g.strokeRect(x + 1, y + 1, CELL - 2, CELL - 2); continue; }
      if (d == null) { noReading(x + 1, y + 1, CELL - 2); continue; }
      var kk = k(d);
      g.fillStyle = U.rgb(color(kk)); g.fillRect(x + 1, y + 1, CELL - 2, CELL - 2);
      U.text(g, Math.round(d), x + CELL / 2, y + CELL / 2, d >= 1000 ? 11 : 12, kk > 0.55 ? '#10141a' : INK, 'center', true);
    }
    if (Z) {                                             // outline what stands in front of the wall
      g.strokeStyle = '#ffffff'; g.lineWidth = 2;
      for (i = 0; i < 64; i++) if (near[i]) g.strokeRect(x0 + (i % 8) * CELL + 3, y0 + Math.floor(i / 8) * CELL + 3, CELL - 6, CELL - 6);
    } else {
      U.text(g, 'Waiting for the depth picture', x0 + 4 * CELL, y0 + 4 * CELL - 10, 15, INK, 'center', true);
      U.text(g, 'from the board…', x0 + 4 * CELL, y0 + 4 * CELL + 12, 15, INK, 'center', true);
    }

    // the legend: the colour scale of this picture in mm, then the two marks
    var lx = 400, ly = 60, lh = 200, n = 24;
    U.text(g, 'DISTANCE', lx, 24, 12, DIM, 'left', true);
    if (Z && lo != null) {
      for (i = 0; i < n; i++) { g.fillStyle = U.rgb(color(1 - i / (n - 1))); g.fillRect(lx, ly + i * lh / n, 22, lh / n + 1); }
      U.text(g, Math.round(lo) + ' mm', lx + 30, ly + 4, 13, INK, 'left', true);
      U.text(g, 'nearer, brighter', lx + 30, ly + 22, 11, DIM);
      if (hi > lo) {
        U.text(g, Math.round((lo + hi) / 2) + ' mm', lx + 30, ly + lh / 2, 13, INK, 'left', true);
        U.text(g, Math.round(hi) + ' mm', lx + 30, ly + lh - 4, 13, INK, 'left', true);
        U.text(g, 'farther, darker', lx + 30, ly + lh - 22, 11, DIM);
      }
    } else {
      g.strokeStyle = LINE; g.lineWidth = 1; g.strokeRect(lx, ly, 22, lh);
      U.text(g, 'no distances', lx + 30, ly + 4, 13, DIM);
    }
    noReading(lx, 282, 22);
    U.text(g, 'no reading: too near, too far,', lx + 30, 287, 12, INK);
    U.text(g, 'too dark or shiny', lx + 30, 302, 12, INK);
    g.fillStyle = U.rgb(color(1)); g.fillRect(lx, 320, 22, 22);
    g.strokeStyle = '#ffffff'; g.lineWidth = 2; g.strokeRect(lx + 3, 323, 16, 16);
    U.text(g, s.wall != null && (s.near || []).length ? 'in front of the wall (' + Math.round(s.wall) + ' mm)' : 'in front of the wall',
           lx + 30, 331, 12, INK);

    // what the readouts say, large
    var rx = W - 16;                                   // right-aligned: the labels fit whatever their length
    U.text(g, 'Nearest zone', rx, 70, 13, DIM, 'right', true);
    U.text(g, !Z ? '--' : lo != null ? Math.round(lo) + ' mm' : 'none', rx, 96, 24, ACCENT, 'right', true);
    U.text(g, 'In front of the wall', rx, 140, 13, DIM, 'right', true);
    U.text(g, Z ? (s.near || []).length + ' zones' : '--', rx, 166, 24, INK, 'right', true);
    U.text(g, 'No reading', rx, 210, 13, DIM, 'right', true);
    U.text(g, Z ? s.none + ' zones' : '--', rx, 236, 24, INK, 'right', true);

    U.hint(g, W, H, !Z ? 'No picture from the board yet. If none comes, its firmware is older than this page: atech upload firmware' :
      s.sim ? 'Simulated: the Distance slider moves the wall, the two Tilt sliders move a ball in front of it' :
      'Each square is one zone: the distance to the nearest surface in that direction');
  };
})(typeof window !== 'undefined' ? window : globalThis);
