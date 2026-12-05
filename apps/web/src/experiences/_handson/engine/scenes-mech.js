/* Drawers for web/scenes.js: see the comment at the top of that file. */
(function (root) {
  'use strict';
  var S = root.LabScenes, K = S.kinds, U = S.util;
  var INK = U.INK, DIM = U.DIM, LINE = U.LINE, GLASS = U.GLASS, ACCENT = U.ACCENT;
  var BLUE = '#64b5f6', RED = '#ff5252', GREEN = '#69f0ae', G = 9.81;
  var clamp = U.clamp, text = U.text, line = U.line, arrow = U.arrow;
  var M = {};                                           // little memories: time-based animation and graph history

  function num(v, d) { return typeof v === 'number' && isFinite(v) ? v.toFixed(d) : '-'; }
  function rd(O, prefix) {
    var r = (O && O.reads) || [];
    for (var i = 0; i < r.length; i++) if (r[i].label.indexOf(prefix) === 0) return typeof r[i].value === 'number' && isFinite(r[i].value) ? r[i].value : null;
    return null;
  }
  function rdt(O, prefix) {                              // a readout as the engine wrote it: value ± uncertainty
    var r = (O && O.reads) || [];
    for (var i = 0; i < r.length; i++) if (r[i].label.indexOf(prefix) === 0 && typeof r[i].value === 'number' && isFinite(r[i].value))
      return r[i].value.toFixed(r[i].digits) + (r[i].err != null ? ' ± ' + r[i].err.toFixed(r[i].digits) : '');
    return null;
  }
  function title(g, s) { text(g, s, 20, 24, 12, DIM, 'left', true); }
  function mem(key, t) {                                // per-drawer memory with the time step since the last frame
    var m = M[key] || (M[key] = { last: null, dt: 0 });
    var dt = m.last == null ? 0 : t - m.last;
    if (dt < 0 || dt > 0.5) { dt = 0; m.fresh = true; } else m.fresh = false;
    m.last = t; m.dt = dt;
    return m;
  }
  function dimh(g, x1, x2, y, label, color, above) {    // horizontal dimension line with a label
    color = color || DIM;
    line(g, x1, y, x2, y, color, 1.5);
    line(g, x1, y - 6, x1, y + 6, color, 1.5); line(g, x2, y - 6, x2, y + 6, color, 1.5);
    text(g, label, (x1 + x2) / 2, y + (above ? -12 : 14), 13, color, 'center');
  }
  function dimv(g, x, y1, y2, label, color, right) {
    color = color || DIM;
    line(g, x, y1, x, y2, color, 1.5);
    line(g, x - 6, y1, x + 6, y1, color, 1.5); line(g, x - 6, y2, x + 6, y2, color, 1.5);
    text(g, label, x + (right ? 10 : -10), (y1 + y2) / 2, 13, color, right ? 'left' : 'right');
  }
  function arcAt(g, x, y, r, a0, a1, color, w) {
    g.strokeStyle = color || ACCENT; g.lineWidth = w || 2;
    g.beginPath(); g.arc(x, y, r, a0, a1, false); g.stroke();
  }
  function dot(g, x, y, r, color) { g.fillStyle = color; g.beginPath(); g.arc(x, y, r, 0, 2 * Math.PI); g.fill(); }
  function rect(g, x, y, w, h, fill, stroke, lw) {
    g.fillStyle = fill; g.fillRect(x, y, w, h);
    if (stroke) { g.strokeStyle = stroke; g.lineWidth = lw || 2; g.strokeRect(x, y, w, h); }
  }
  function mix(c, k) { return U.rgb(c, k); }
  function parseHex(s, a) {
    var m = /^#?([0-9a-f]{6})$/i.exec(String(s || '')), n = m ? parseInt(m[1], 16) : 0xffffff;
    return U.rgb([(n >> 16) & 255, (n >> 8) & 255, n & 255], a);
  }
  function stick(g, x, y, swing) {                     // a student seen from the side, body at x, feet at y
    g.strokeStyle = '#b0bec5'; g.lineWidth = 3;
    g.beginPath(); g.arc(x, y - 70, 9, 0, 2 * Math.PI); g.stroke();
    line(g, x, y - 61, x, y - 28, '#b0bec5', 3);
    line(g, x, y - 28, x + swing * 9, y, '#b0bec5', 3);
    line(g, x, y - 28, x - swing * 9, y, '#b0bec5', 3);
  }

  // ------------------------------------------------------------------ force_field
  K.force_field = function (g, W, H, s, t, O) {
    var p = s.p, I = s.I, f = 0, d, rep = p.kind !== 'magnet_attract' && p.kind !== 'gravity' && p.kind !== 'electric';
    if (I.dist != null) {
      d = Math.max(I.dist, p.near_mm);                  // the engine's rule (engine.js force_field): no end at far_mm
      if (p.law === 'linear') f = 1 - (d - p.near_mm) / ((p.far_mm - p.near_mm) || 1);
      else if (p.law === 'inverse') f = p.near_mm / d;
      else f = Math.pow(p.near_mm / d, 2);
    }
    if (!s.on) f = 0;
    f = clamp(f, 0, 1);
    var col = parseHex(p.color), colA = function (a) { return parseHex(p.color, a); };
    var magnet = p.kind === 'magnet_repel' || p.kind === 'magnet_attract';
    var cy = 200, faceX = 580, gap = I.dist == null ? 372 : 14 + clamp(I.dist, 0, 520) * 0.7;
    var bx = faceX - gap;                                // the right face of the student's magnet
    title(g, { magnet_repel: 'TWO MAGNETS, SAME POLES FACING', magnet_attract: 'TWO MAGNETS, OPPOSITE POLES FACING',
               gravity: 'TWO MASSES', electric: 'TWO CHARGES', generic: 'TWO BODIES' }[p.kind] || 'TWO BODIES');
    U.ground(g, 20, 300, 680);
    // the other body (a wall magnet or another board's magnet)
    rect(g, faceX, cy - 55, 50, 110, '#263040', GLASS, 2);
    // the student's board, with its magnet on its right side
    U.board(g, bx - 16 - 40, cy, 80, 0, O);
    var pol1 = magnet ? (p.kind === 'magnet_repel' ? 'N' : 'S') : p.kind === 'electric' ? '+' : p.kind === 'gravity' ? 'm' : '',
        pol2 = magnet ? 'N' : p.kind === 'electric' ? '-' : p.kind === 'gravity' ? 'M' : '';
    rect(g, bx - 16, cy - 28, 16, 56, magnet ? '#b71c1c' : '#37474f', GLASS, 2);
    text(g, pol1, bx - 8, cy, 13, INK, 'center', true);
    text(g, pol2, faceX + 25, cy, 22, INK, 'center', true);
    if (magnet) { g.fillStyle = '#1565c0'; g.fillRect(faceX + 3, cy - 52, 44, 104); text(g, pol2, faceX + 25, cy, 22, INK, 'center', true); }
    // field lines between the faces
    for (var i = -2; i <= 2; i++) {
      g.strokeStyle = colA(0.1 + 0.55 * f); g.lineWidth = 2;
      g.beginPath(); g.moveTo(bx, cy + i * 18);
      g.quadraticCurveTo((bx + faceX) / 2, cy + i * (rep ? 18 + 14 * f : 12) + (rep ? 0 : 0), faceX, cy + i * 18); g.stroke();
    }
    // the gap
    if (gap > 28) dimh(g, bx, faceX, cy + 72, I.dist == null ? 'nothing in range' : 'gap ' + num(I.dist / 10, 1) + ' cm', DIM);
    // forces: equal and opposite on the two bodies
    var len = 16 + 120 * f;
    if (f > 0.02) {
      var dir = rep ? -1 : 1;
      arrow(g, bx - 70, cy - 76, bx - 70 + dir * len, cy - 76, col, 5);
      arrow(g, faceX + 25, cy - 76, faceX + 25 - dir * len, cy - 76, col, 5);
      text(g, 'F = ' + num(f * 100, 0) + ' %', bx - 70 + dir * len / 2, cy - 94, 14, INK, 'center', true);
      text(g, 'F = ' + num(f * 100, 0) + ' %', faceX + 25 - dir * len / 2, cy - 94, 14, INK, 'center', true);
    } else text(g, 'no force: too far apart', 360, cy - 76, 14, DIM, 'center');
    text(g, 'Force law: ' + (p.law === 'inverse_square' ? '1 / distance squared' : p.law === 'inverse' ? '1 / distance' : 'linear') +
      '.  Force ' + (rep ? 'pushes them apart' : 'pulls them together'), 360, 340, 13, DIM, 'center');
    U.hint(g, W, H, I.dist == null ? 'Bring the board slowly toward the wall or the other magnet.' :
      f > 0.5 ? 'Feel it? Now pull back slowly and watch the force fall.' : 'Move the board closer: the force grows as the gap shrinks.');
  };

  // ------------------------------------------------------------------ reaction_force
  K.reaction_force = function (g, W, H, s, t, O) {
    var p = s.p, I = s.I, st = s.st, wallX = 640, cy = 190, size = 64;
    var near = I.dist != null && I.dist < p.contact_mm;
    var push = near ? clamp(1 - I.dist / p.contact_mm, 0, 1) * 0.5 : 0;
    var f = clamp(Math.max(st.kick || 0, push), 0, 1);
    var cx = I.dist == null ? 130 : wallX - size / 2 - 4 - clamp(I.dist, 0, 600) * 0.7;
    title(g, 'THE WALL PUSHES BACK');
    U.ground(g, 20, 300, 640);
    U.wall(g, wallX, 80, 220, 1);
    U.board(g, cx, cy, size, 0, O);
    var face = cx + size / 2;
    if (I.dist == null) text(g, 'no wall in front of the sensor', 360, 120, 14, DIM, 'center');
    else if (wallX - face > 70) dimh(g, face, wallX, 250, 'distance ' + num(I.dist / 10, 1) + ' cm', DIM);
    else text(g, 'distance ' + num(I.dist / 10, 1) + ' cm', wallX - 8, 250, 13, DIM, 'right');
    if (I.dv > 10) { arrow(g, cx - 30, cy - 92, cx - 30 + clamp(I.dv * 0.25, 14, 140), cy - 92, BLUE, 4);
      text(g, 'moving in at ' + num(I.dv / 10, 0) + ' cm/s', cx - 30, cy - 108, 13, BLUE, 'left'); }
    if (f > 0.03) {
      var L = 20 + 150 * f;
      arrow(g, Math.min(face + 2, wallX - 2), cy + 18, Math.min(face + 2, wallX - 2) - L, cy + 18, ACCENT, 6);
      text(g, 'wall pushes board back: ' + num(f * 100, 0) + ' %', wallX - 6, cy - 50, 14, ACCENT, 'right', true);
      if ((st.kick || 0) > 0.25) {                      // the knock itself
        g.strokeStyle = 'rgba(255,179,0,' + clamp(st.kick, 0, 1).toFixed(2) + ')'; g.lineWidth = 3;
        for (var i = -2; i <= 2; i++) line(g, wallX - 4, cy + i * 24, wallX - 4 - 22 * st.kick, cy + i * 34, g.strokeStyle, 3);
      }
    }
    if (st.last) text(g, 'last knock: ' + num(st.last / 10, 0) + ' cm/s in', 360, 330, 13, DIM, 'center');
    text(g, 'Newton 3: the harder you push the wall, the harder it pushes you', 360, 352, 13, DIM, 'center');
    U.hint(g, W, H, I.dist == null ? 'Stand in front of a wall and walk the board toward it.' : near ? 'Lean on the wall, then pull back and try a faster hit.' : 'Move the board quickly into the wall: a fast hit pushes back harder.');
  };

  // ------------------------------------------------------------------ spring
  K.spring = function (g, W, H, s, t, O) {
    var p = s.p, I = s.I, wallX = 660, cy = 190, size = 70;
    var xmm = I.dist == null ? 0 : clamp(p.rest_mm - I.dist, -p.max_mm, p.max_mm);
    var x = xmm / 1000, force = p.k_n_per_m * x, k = Math.abs(x) / ((p.max_mm / 1000) || 1);
    var sc = 0.9, restX = wallX - p.rest_mm * sc, faceX = wallX - (p.rest_mm - xmm) * sc;   // faceX: the board's right face
    title(g, 'SPRING:  F = k x');
    U.ground(g, 20, 300, 640);
    U.wall(g, wallX, 90, 210, 1);
    // rest mark
    line(g, restX, 110, restX, 300, '#4a5566', 2);
    text(g, 'rest length', restX, 100, 12, DIM, 'center');
    U.spring(g, faceX, cy, wallX, cy, 11, x >= 0 ? '#ff8a80' : '#82b1ff', 9 + 5 * (1 - Math.min(1, (wallX - faceX) / 300)));
    U.board(g, faceX - size / 2, cy, size, 0, O);
    if (I.dist == null) text(g, 'no wall in range: spring at rest', 360, 60, 14, DIM, 'center');
    // extension
    if (Math.abs(xmm) > 3) dimh(g, Math.min(faceX, restX), Math.max(faceX, restX), 262, 'x = ' + num(Math.abs(x) * 100, 1) + ' cm ' + (x >= 0 ? 'squeezed' : 'stretched'), x >= 0 ? '#ff8a80' : '#82b1ff');
    // force on the board
    if (Math.abs(force) > 0.02) {
      var L = 12 + 130 * k, dir = x >= 0 ? -1 : 1, ax = faceX - size / 2;
      arrow(g, ax, cy - 52, ax + dir * L, cy - 52, ACCENT, 6);
      text(g, 'F = ' + num(Math.abs(force), 2) + ' N', ax + dir * L / 2, cy - 70, 15, ACCENT, 'center', true);
      text(g, x >= 0 ? 'spring pushes the board back' : 'spring pulls the board back', 360, 330, 13, DIM, 'center');
    }
    text(g, 'k = ' + num(p.k_n_per_m, 0) + ' N/m      F = k x = ' + num(p.k_n_per_m, 0) + ' x ' + num(Math.abs(x), 3) + ' = ' + num(Math.abs(force), 2) + ' N      energy = ' + num(0.5 * p.k_n_per_m * x * x, 3) + ' J', 360, 354, 13, INK, 'center');
    U.hint(g, W, H, I.dist == null ? 'Face the wall with the board: your distance is the spring length.' : 'Push toward the wall to squeeze the spring, pull away to stretch it.');
  };

  // ------------------------------------------------------------------ motion_graph
  function graph(g, x, y, w, h, hist, key, label, unit, t, lo0, hi0, zero) {
    var i, lo = lo0, hi = hi0, v;
    for (i = 0; i < hist.length; i++) { v = hist[i][key]; if (v != null) { if (v < lo) lo = v; if (v > hi) hi = v; } }
    if (hi - lo < 1e-6) hi = lo + 1;
    var span = hi - lo, win = 10;
    rect(g, x, y, w, h, 'rgba(255,255,255,0.03)', LINE, 1.5);
    if (zero && lo < 0 && hi > 0) line(g, x, y + h - (0 - lo) / span * h, x + w, y + h - (0 - lo) / span * h, '#4a5566', 1.5);
    text(g, label, x + 6, y + 12, 12, INK, 'left', true);
    text(g, num(hi, 0), x - 4, y + 6, 11, DIM, 'right'); text(g, num(lo, 0), x - 4, y + h - 4, 11, DIM, 'right');
    text(g, '-10 s', x, y + h + 12, 11, DIM, 'left'); text(g, 'now', x + w, y + h + 12, 11, DIM, 'right');
    text(g, unit, x + w - 6, y + 12, 11, DIM, 'right');
    g.strokeStyle = BLUE; g.lineWidth = 2.5; g.beginPath();
    var pen = false;
    for (i = 0; i < hist.length; i++) {
      v = hist[i][key];
      if (v == null) { pen = false; continue; }
      var px = x + w - (t - hist[i].t) / win * w, py = y + h - (v - lo) / span * h;
      if (!pen) { g.moveTo(px, py); pen = true; } else g.lineTo(px, py);
    }
    g.stroke();
    var last = hist.length ? hist[hist.length - 1] : null;
    if (last && last[key] != null) dot(g, x + w - (t - last.t) / win * w, y + h - (last[key] - lo) / span * h, 4, ACCENT);
  }
  K.motion_graph = function (g, W, H, s, t, O) {
    var p = s.p, I = s.I, m = mem('motion', t);
    if (m.fresh || !m.hist) m.hist = [];
    var d = I.dist == null ? null : I.dist / 10, v = I.dist == null ? null : -I.dv / 10;
    if (!m.hist.length || t - m.hist[m.hist.length - 1].t >= 0.05) m.hist.push({ t: t, d: d, v: v });
    while (m.hist.length && t - m.hist[0].t > 10) m.hist.shift();
    var wallX = 660, gy = 128, size = 40;
    title(g, 'WALK TOWARD THE WALL');
    U.ground(g, 20, gy, 630);
    U.wall(g, wallX, 40, gy - 40, 1);
    var bx = I.dist == null ? 120 : wallX - 16 - size / 2 - clamp(I.dist, 0, 1500) * 0.34;
    var moving = Math.abs(I.dv) > 20;
    stick(g, bx - 30, gy, moving ? Math.sin(t * 8) : 0);
    line(g, bx - 30, gy - 52, bx - 10, gy - 44, '#b0bec5', 3);
    U.board(g, bx + 2, gy - 44, size, 0, O);
    if (I.dist != null) {
      dimh(g, bx + size / 2 + 2, wallX, gy + 16 - 40, 'd = ' + num(d, 0) + ' cm', DIM, true);
      if (moving) text(g, (v < 0 ? 'toward the wall ' : 'away from the wall ') + num(Math.abs(v), 0) + ' cm/s', 360, 40, 13, BLUE, 'center');
    } else text(g, 'nothing in front of the sensor', 360, 60, 13, DIM, 'center');
    var both = p.show !== 'distance' && p.show !== 'velocity';
    if (p.show === 'velocity') graph(g, 70, 190, 600, 150, m.hist, 'v', 'speed-time graph', 'cm/s (+ = away)', t, -20, 20, true);
    else if (p.show === 'distance') graph(g, 70, 190, 600, 150, m.hist, 'd', 'distance-time graph', 'cm', t, 0, 100, false);
    else {
      graph(g, 50, 190, 300, 150, m.hist, 'd', 'distance-time graph', 'cm', t, 0, 100, false);
      graph(g, 410, 190, 270, 150, m.hist, 'v', 'speed-time graph', 'cm/s (+ = away)', t, -20, 20, true);
    }
    U.hint(g, W, H, 'Walk slowly, then fast, then stop: slope of the left graph is the height of the right one.');
  };

  // ------------------------------------------------------------------ tilt_ball
  function polar(cx, cy, ang, x, y) {                   // a point (x, y) in a frame rotated by ang about (cx, cy)
    return [cx + x * Math.cos(ang) - y * Math.sin(ang), cy + x * Math.sin(ang) + y * Math.cos(ang)];
  }
  K.tilt_ball = function (g, W, H, s, t, O) {
    var I = s.I, st = s.st, roll = clamp(I.roll, -60, 60) * Math.PI / 180, cx = 190, cy = 240, half = 120;
    var x = st.x == null ? 1 : st.x, y = st.y == null ? 1 : st.y;
    title(g, 'SIDE VIEW');
    text(g, 'TOP VIEW: THE BOARD', 520, 24, 12, DIM, 'left', true);
    U.ground(g, 60, 300, 260);
    g.fillStyle = '#37474f'; g.beginPath(); g.moveTo(cx - 24, 300); g.lineTo(cx + 24, 300); g.lineTo(cx, cy + 4); g.closePath(); g.fill();
    g.save(); g.translate(cx, cy); g.rotate(roll);
    rect(g, -half, -5, half * 2, 10, '#1d2530', GLASS, 2);
    g.restore();
    var u = (x - 1) * (half - 16), bp = polar(cx, cy, roll, u, -5 - 12);
    dot(g, bp[0], bp[1], 12, '#eceff1');
    var asl = Math.sin(roll);
    if (Math.abs(asl) > 0.03) {
      var dir = polar(0, 0, roll, 1, 0);
      arrow(g, bp[0], bp[1] - 24, bp[0] + dir[0] * asl * 90 / Math.max(Math.abs(dir[0]), 0.3) * 0.9, bp[1] - 24 + dir[1] * asl * 90 * 0.9, ACCENT, 4);
    }
    arcAt(g, cx, cy, 60, Math.min(0, roll), Math.max(0, roll), ACCENT, 2.5);
    text(g, num(I.roll, 0) + '°', cx + (roll >= 0 ? 76 : -76), cy + (roll >= 0 ? 16 : 16), 14, ACCENT, 'center', true);
    text(g, 'tilt ' + num(I.tilt, 1) + '°  ->  a = g sinθ = ' + num(G * Math.sin(I.tilt * Math.PI / 180), 2) + ' m/s²', 190, 340, 13, INK, 'center');
    // top view: the board with the ball on its light grid
    var bs = 190, bcx = 540, bcy = 190, c = bs / 3.6;
    U.board(g, bcx, bcy, bs, 0, O);
    var bx = bcx + (x - 1) * c, by = bcy + (y - 1) * c;
    g.strokeStyle = '#ffffff'; g.lineWidth = 3; g.beginPath(); g.arc(bx, by, 14, 0, 2 * Math.PI); g.stroke();
    var ax = Math.sin(I.roll * Math.PI / 180), ay = Math.sin(I.pitch * Math.PI / 180);
    arrow(g, bx, by, bx + ax * 70, by + ay * 70, ACCENT, 3);
    text(g, 'the ball rolls to the low corner', 540, 310, 13, DIM, 'center');
    U.hint(g, W, H, 'Tilt the board slowly: the ball rolls downhill. Tilt more and it speeds up.');
  };

  // ------------------------------------------------------------------ inclinometer
  K.inclinometer = function (g, W, H, s, t, O) {
    var I = s.I, st = s.st, th = clamp(I.tilt, 0, 85) * Math.PI / 180, px = 120, py = 320, L = 330;
    title(g, 'TILT THE BOOK UNTIL THE ERASER SLIPS');
    line(g, 60, py, 520, py, GLASS, 3);
    var ex = px + L * Math.cos(th), ey = py - L * Math.sin(th);
    // the right triangle: rise over run
    line(g, px, py, ex, py, '#4a5566', 2); line(g, ex, py, ex, ey, '#4a5566', 2);
    dimv(g, ex + 12, ey, py, 'rise', DIM, true);
    text(g, 'run', (px + ex) / 2, py + 14, 13, DIM, 'center');
    // recorded slip angle
    if (st.mu != null) {
      var ra = clamp(st.at, 0, 85) * Math.PI / 180;
      line(g, px, py, px + 300 * Math.cos(ra), py - 300 * Math.sin(ra), 'rgba(105,240,174,0.5)', 2);
    }
    g.save(); g.translate(px, py); g.rotate(-th);
    rect(g, 0, -16, L, 16, '#5d4037', '#a1887f', 2);              // the book
    rect(g, 50, -34, 52, 18, '#f48fb1', '#fce4ec', 2);            // the eraser
    g.restore();
    var bp = polar(px, py, -th, 235, -36);
    U.board(g, bp[0], bp[1], 40, -th, O);
    arcAt(g, px, py, 80, -th, 0, ACCENT, 2.5);
    text(g, 'θ = ' + num(I.tilt, 1) + '°', px + 98, py - 14 - 20 * Math.sin(th), 14, ACCENT, 'left', true);
    // slope component on the eraser
    var ep = polar(px, py, -th, 76, -42);
    if (th > 0.05) arrow(g, ep[0], ep[1], ep[0] - Math.cos(th) * (10 + 70 * Math.sin(th)), ep[1] + Math.sin(th) * (10 + 70 * Math.sin(th)), RED, 3);
    // panel
    var x0 = 545;
    text(g, 'angle θ', x0, 100, 13, DIM); text(g, num(I.tilt, 1) + '°', x0, 120, 20, INK, 'left', true);
    text(g, 'tan θ = rise / run', x0, 160, 13, DIM);
    text(g, num(Math.tan(clamp(th, 0, 1.5)), 2), x0, 180, 20, INK, 'left', true);
    text(g, 'g sinθ (down the slope)', x0 - 10, 220, 12, DIM);
    text(g, num(G * Math.sin(th), 2) + ' m/s²', x0, 240, 15, RED, 'left', true);
    if (st.mu != null) {
      text(g, 'recorded: slipped at ' + num(st.at, 1) + '°', x0 - 10, 278, 12, GREEN);
      text(g, 'friction μ = tan θ = ' + num(st.mu, 2), x0 - 10, 298, 14, GREEN, 'left', true);
    } else text(g, 'μ = tan θ when it slips', x0 - 10, 285, 13, DIM);
    U.hint(g, W, H, st.mu != null ? 'Recorded. Try another surface: a rough book, then a smooth one.' : 'Raise the book slowly. The moment the eraser slips, press button ' + (s.p.record_button || 1) + '.');
  };

  // ------------------------------------------------------------------ free_fall
  K.free_fall = function (g, W, H, s, t, O) {
    var I = s.I, st = s.st, m = mem('fall', t), falling = I.amag < 0.35, floorY = 330, bs = 54;
    if (falling && m.start == null) m.start = t;
    if (!falling) m.start = null;
    var h = st.h != null ? st.h : null, sc = h != null ? Math.min(200, 250 / Math.max(h, 0.1)) : 200;
    var topY = floorY - 16 - bs / 2 - (h != null ? h * sc : 1 * sc);
    var cx = 280, by;
    title(g, 'DROP THE BOARD ONTO THE PILLOW');
    U.ground(g, 60, floorY, 460);
    g.fillStyle = '#5c6bc0'; g.beginPath(); g.moveTo(cx - 70, floorY); g.lineTo(cx - 62, floorY - 16); g.lineTo(cx + 62, floorY - 16); g.lineTo(cx + 70, floorY); g.closePath(); g.fill();
    text(g, 'pillow', cx, floorY - 6, 11, INK, 'center');
    var restY = floorY - 16 - bs / 2;
    if (falling) {
      var tau = t - (m.start == null ? t : m.start);
      by = Math.min(restY, topY + 0.5 * G * tau * tau * sc);
      for (var i = 1; i <= 3; i++) line(g, cx - 14 + i * 14, by - bs / 2 - 8 * i, cx - 14 + i * 14, by - bs / 2 - 8 * i - 14, 'rgba(255,255,255,0.35)', 2);
      text(g, 'weightless: falling', cx + 50, by, 14, ACCENT, 'left', true);
    } else by = h != null ? restY : topY;
    if (h != null && !falling) {                                         // the drop just measured
      g.globalAlpha = 0.35; U.board(g, cx, topY, bs, 0, { px: [[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0]] }); g.globalAlpha = 1;
      dimv(g, cx + 54, topY, restY, 'h = ' + num(h * 100, 0) + ' cm', BLUE, true);
    }
    U.board(g, cx, by, bs, 0, O);
    // the measurement
    var x0 = 560;
    text(g, 'acceleration now', x0, 90, 12, DIM); text(g, num(I.amag, 2) + ' g', x0, 112, 20, falling ? ACCENT : INK, 'left', true);
    if (st.last != null) {
      text(g, 'fall time t', x0, 160, 12, DIM); text(g, num(st.last * 1000, 0) + ' ms', x0, 182, 20, INK, 'left', true);
      text(g, 'h = ½ g t²', x0, 220, 12, DIM); text(g, num(st.h * 100, 0) + ' cm', x0, 242, 20, BLUE, 'left', true);
      text(g, 'landing speed g t', x0, 280, 12, DIM); text(g, num(G * st.last, 2) + ' m/s', x0, 302, 16, INK, 'left', true);
    } else text(g, 'no drop measured yet', x0, 170, 13, DIM);
    U.hint(g, W, H, falling ? 'Falling!' : 'Hold the board up high, let go, and catch it on the pillow.');
  };

  // ------------------------------------------------------------------ impact
  K.impact = function (g, W, H, s, t, O) {
    var p = s.p, I = s.I, st = s.st, lv = st.lv || 0, k = clamp(lv / 3, 0, 1), tableY = 300, bs = 60, hit = lv > 0.06;
    title(g, 'SLIDE THE BOARD INTO THE BOOK');
    rect(g, 40, tableY, 640, 14, '#4e342e', '#8d6e63', 2);
    var bookX = 470, squash = hit ? 26 * k : 0;
    rect(g, bookX, tableY - 120, 70, 120, '#1565c0', '#90caf9', 2);          // the book
    for (var i = 1; i < 6; i++) line(g, bookX + 8, tableY - 120 + i * 20, bookX + 62, tableY - 120 + i * 20, '#0d47a1', 2);
    var cx = hit ? bookX - bs / 2 - 1 + squash * 0 : 170 + 14 * Math.sin(t * 2);
    if (!hit) for (var j = 1; j <= 3; j++) line(g, cx - bs / 2 - 20 * j, tableY - 20 - j * 8, cx - bs / 2 - 20 * j - 18, tableY - 20 - j * 8, 'rgba(255,255,255,0.3)', 2);
    var fy = tableY - bs / 2;
    U.board(g, cx, fy, bs, 0, O);
    if (hit) {
      var L = 20 + 150 * k;
      arrow(g, cx, fy - 50, cx - L, fy - 50, RED, 6);
      text(g, 'stopping force', cx - L / 2, fy - 68, 14, RED, 'center', true);
      g.strokeStyle = 'rgba(255,82,82,' + k.toFixed(2) + ')'; g.lineWidth = 3;
      for (var q = -2; q <= 2; q++) line(g, bookX - 2, fy + q * 14, bookX - 14 - 14 * k, fy + q * 20, g.strokeStyle, 3);
    }
    // numbers
    var x0 = 570, peak = st.peak;
    text(g, 'board mass ' + num(p.mass_kg * 1000, 0) + ' g', x0, 70, 12, DIM);
    text(g, 'acceleration now', x0, 108, 12, DIM); text(g, num(I.amag, 2) + ' g', x0, 128, 18, INK, 'left', true);
    if (peak != null) {
      text(g, 'peak of last hit', x0, 168, 12, DIM); text(g, num(peak, 2) + ' g', x0, 188, 20, RED, 'left', true);
      text(g, 'F = m a', x0, 226, 12, DIM); text(g, num(p.mass_kg * peak * G, 2) + ' N', x0, 246, 20, RED, 'left', true);
    } else text(g, 'no hit yet', x0, 180, 13, DIM);
    text(g, 'a soft jumper spreads the hit over a longer time: smaller peak', 330, 350, 13, DIM, 'center');
    U.hint(g, W, H, hit ? 'Try again with a soft jumper in front of the book.' : 'Slide the board into the book, then into a folded jumper, and compare.');
  };

  // ------------------------------------------------------------------ pendulum
  K.pendulum = function (g, W, H, s, t, O) {
    var p = s.p, I = s.I, st = s.st, m = mem('pend', t), px = 360, py = 60, Lp = 240, bs = 48, i;
    var pw = st.pw || [0, 0, 0], ax = 0, gs = [I.gx, I.gy, I.gz];
    for (i = 1; i < 3; i++) if (pw[i] > pw[ax]) ax = i;
    var amp = Math.sqrt(pw[ax] || 0);
    if (m.th == null || m.fresh) m.th = 0;
    var dt = clamp(m.dt, 0, 0.1);
    if (amp < 4) m.th *= Math.exp(-3 * dt);
    else m.th += (gs[ax] * dt - m.th * 0.5 * dt * 0) * Math.PI / 180 - m.th * 0.4 * dt;
    m.th = clamp(m.th, -1.4, 1.4);
    var th = m.th;
    title(g, 'PENDULUM');
    line(g, 300, py - 6, 420, py - 6, GLASS, 4);
    for (i = 0; i < 7; i++) line(g, 304 + i * 18, py - 6, 312 + i * 18, py - 16, LINE, 2);
    line(g, px, py, px, py + Lp + 20, '#3f4a5a', 1.5);                 // the vertical
    var bx = px + Lp * Math.sin(th), by = py + Lp * Math.cos(th);
    line(g, px, py, bx, by, '#cfd8dc', 2);
    dot(g, px, py, 5, GLASS);
    U.board(g, bx + Math.sin(th) * bs / 2, by + Math.cos(th) * bs / 2, bs, -th, O);
    if (Math.abs(th) > 0.04) {
      arcAt(g, px, py, 70, Math.PI / 2 - Math.max(th, 0), Math.PI / 2 - Math.min(th, 0), ACCENT, 2.5);
      // (angles measured from straight down)
      var la = th + (th < 0 ? -0.2 : 0.2); text(g, num(Math.abs(th) * 180 / Math.PI, 0) + '°', px + 92 * Math.sin(la), py + 92 * Math.cos(la), 14, ACCENT, 'center', true);
    }
    dimv(g, px - 80, py, py + Lp, p.length_cm > 0 ? 'L = ' + num(p.length_cm, 0) + ' cm' : 'L = ?', DIM, false);
    var T = rdt(O, 'Period'), x0 = 520;
    text(g, 'period T', x0, 110, 12, DIM);
    text(g, T != null ? T + ' s' : 'swing it a few times', x0, 132, T != null ? 20 : 13, T != null ? INK : DIM, 'left', true);
    if (T != null) {
      text(g, 'frequency', x0, 170, 12, DIM); text(g, rdt(O, 'Frequency') + ' Hz', x0, 192, 18, INK, 'left', true);
      var gg = rdt(O, 'g = '), Le = rdt(O, 'Equivalent length');
      if (gg != null) { text(g, 'g = 4π²L / T²', x0, 230, 12, DIM); text(g, gg + ' m/s²', x0, 252, 18, GREEN, 'left', true); }
      else if (Le != null) { text(g, 'length for this T', x0, 230, 12, DIM); text(g, Le + ' cm', x0, 252, 18, GREEN, 'left', true); }
    }
    U.hint(g, W, H, amp < 4 ? 'Hang the board on a string and give it a small push.' : 'Keep swinging in a straight line: the period needs a few swings.');
  };

  // ------------------------------------------------------------------ centripetal
  K.centripetal = function (g, W, H, s, t, O) {
    var p = s.p, I = s.I, st = s.st, cx = 330, cy = 200, R = clamp(p.radius_cm * 6, 80, 140), w = I.gyro * Math.PI / 180;
    var a = w * w * p.radius_cm / 100, ph = st.ph || 0;
    title(g, 'SPIN IT ON A STRING, SEEN FROM ABOVE');
    g.strokeStyle = '#3a4250'; g.lineWidth = 2; g.beginPath(); g.arc(cx, cy, R, 0, 2 * Math.PI); g.stroke();
    var bx = cx + R * Math.cos(ph), by = cy + R * Math.sin(ph);
    line(g, cx, cy, bx, by, '#cfd8dc', 2);
    dot(g, cx, cy, 7, GLASS);
    U.board(g, bx, by, 46, ph, O);
    var inx = -Math.cos(ph), iny = -Math.sin(ph), L = clamp(14 + a * 3, 14, 110);
    arrow(g, bx + inx * 30, by + iny * 30, bx + inx * (30 + L), by + iny * (30 + L), RED, 5);
    if (w > 0.5) { var tx = -Math.sin(ph), ty = Math.cos(ph); arrow(g, bx, by, bx + tx * 44, by + ty * 44, BLUE, 3); }
    var x0 = 520;
    text(g, 'spin speed ω', x0, 80, 12, DIM); text(g, num(w, 1) + ' rad/s  (' + num(I.gyro / 6, 0) + ' rpm)', x0, 100, 15, INK, 'left', true);
    text(g, 'a = ω² r', x0, 150, 12, DIM); text(g, num(a, 1) + ' m/s²', x0, 172, 20, RED, 'left', true);
    text(g, 'that is ' + num(a / G, 2) + ' g', x0, 200, 13, DIM);
    text(g, 'radius r = ' + num(p.radius_cm, 0) + ' cm', x0, 226, 13, DIM); text(g, 'grey dot: the axis, your hand', x0, 300, 13, DIM);
    text(g, 'red: pull toward the centre', x0, 250, 13, RED); text(g, 'blue: where it wants to fly', x0, 272, 13, BLUE);
    U.hint(g, W, H, w < 0.5 ? 'Hold the board flat and spin around yourself, or swing it in a circle.' : 'Spin faster: the pull to the centre grows with the square of the speed.');
  };

  // ------------------------------------------------------------------ energy
  K.energy = function (g, W, H, s, t, O) {
    var p = s.p, I = s.I, floorY = 340, topY = 60, span = floorY - topY, bs = 56;
    title(g, 'HEIGHT, POTENTIAL AND KINETIC ENERGY');
    U.ground(g, 40, floorY, 400);
    var maxh = p.max_height_cm || 100, i;
    for (i = 0; i <= 4; i++) {
      var yy = floorY - span * i / 4;
      line(g, 60, yy, 72, yy, DIM, 2);
      text(g, num(maxh * i / 4, 0), 54, yy, 11, DIM, 'right');
    }
    text(g, 'cm', 60, topY - 14, 11, DIM, 'center');
    var h = I.dist == null ? null : I.dist / 1000, v = I.dist == null ? 0 : I.dv / 1000;
    var pe = h == null ? 0 : p.mass_kg * G * h, ke = 0.5 * p.mass_kg * v * v, full = p.mass_kg * G * maxh / 100;
    if (h == null) { text(g, 'no reading: hold the board above the floor, sensor down', 260, 160, 14, DIM, 'center'); U.board(g, 240, topY + 30, bs, 0, O); }
    else {
      var yb = floorY - clamp(h * 100 / maxh, 0, 1.05) * span - bs / 2;
      U.board(g, 240, yb, bs, 0, O);
      line(g, 240, yb + bs / 2, 240, floorY, '#4a5566', 1.5);
      dimv(g, 310, yb + bs / 2, floorY, 'h = ' + num(h * 100, 0) + ' cm', BLUE, true);
      if (Math.abs(v) > 0.02) arrow(g, 240 + 50, yb, 240 + 50, yb + (v > 0 ? 1 : -1) * clamp(Math.abs(v) * 40, 12, 70), RED, 4);
    }
    var bx0 = 500, bw = 54, base = 300, bh = 210;
    line(g, bx0 - 20, base, bx0 + 2 * bw + 50, base, GLASS, 2);
    var hp = clamp(pe / (full || 1), 0, 1) * bh, hk = clamp(ke / (full || 1), 0, 1) * bh;
    rect(g, bx0, base - hp, bw, hp, '#2962ff'); rect(g, bx0 + bw + 24, base - hk, bw, hk, '#ff3d00');
    text(g, 'potential', bx0 + bw / 2, base + 14, 12, DIM, 'center'); text(g, 'kinetic', bx0 + bw * 1.5 + 24, base + 14, 12, DIM, 'center');
    text(g, 'm g h', bx0 + bw / 2, base + 30, 12, BLUE, 'center', true); text(g, '½ m v²', bx0 + bw * 1.5 + 24, base + 30, 12, '#ff8a65', 'center', true);
    text(g, num(pe, 3) + ' J', bx0 + bw / 2, base - hp - 12, 14, INK, 'center', true);
    text(g, num(ke, 3) + ' J', bx0 + bw * 1.5 + 24, base - hk - 12, 14, INK, 'center', true);
    text(g, 'total ' + num(pe + ke, 3) + ' J   (mass ' + num(p.mass_kg * 1000, 0) + ' g, speed ' + num(Math.abs(v), 2) + ' m/s)', 560, 70, 12, DIM, 'center');
    U.hint(g, W, H, 'Lift the board and drop it toward the floor: the blue bar turns into the red one.');
  };

  // ------------------------------------------------------------------ projectile
  K.projectile = function (g, W, H, s, t, O) {
    var p = s.p, I = s.I, st = s.st, m = mem('proj', t), gy = 318, x0 = 80, i;
    var deg = p.angle_source === 'fixed' ? p.angle_deg : clamp(I.tilt, 0, 90), v = Math.max(0, p.start_speed + I.knob * p.speed_per_click);
    var shot = st.fly || st.last ? st.shot : null;
    var d = shot ? shot.deg : deg, vv = shot ? shot.v : v, th = d * Math.PI / 180, gg = p.g || 9.8;
    var T = 2 * vv * Math.sin(th) / gg, R = vv * vv * Math.sin(2 * th) / gg, Hm = Math.pow(vv * Math.sin(th), 2) / (2 * gg);
    var sc = clamp(Math.min(560 / Math.max(R, 0.05), 230 / Math.max(Hm, 0.05)), 8, 120);
    if (st.fly && !m.flying) m.t0 = t;
    m.flying = !!st.fly;
    title(g, 'LAUNCH');
    U.ground(g, 30, gy, 660);
    function at(tau) { return [x0 + sc * vv * Math.cos(th) * tau, gy - sc * (vv * Math.sin(th) * tau - gg * tau * tau / 2)]; }
    for (i = 0; i <= 28; i++) {                                         // the path, as dots
      var pt = at(T * i / 28);
      dot(g, pt[0], pt[1], 2.2, shot ? 'rgba(255,200,60,0.85)' : 'rgba(255,200,60,0.35)');
    }
    // the launcher at the aim angle
    var aim = (st.fly ? deg : deg) * Math.PI / 180;
    rect(g, x0 - 22, gy - 12, 44, 12, '#455a64', GLASS, 2);
    g.strokeStyle = '#cfd8dc'; g.lineWidth = 8;
    g.beginPath(); g.moveTo(x0, gy - 8); g.lineTo(x0 + 44 * Math.cos(aim), gy - 8 - 44 * Math.sin(aim)); g.stroke();
    arcAt(g, x0, gy - 8, 64, -aim, 0, ACCENT, 2);
    text(g, 'θ = ' + num(deg, 0) + '°', x0 + 74, gy - 24, 14, ACCENT, 'left', true);
    // the ball
    if (st.fly && shot) {
      var tau = clamp((t - m.t0) / Math.min(shot.T, 4), 0, 1) * shot.T, bp = at(tau);
      dot(g, bp[0], bp[1], 8, '#ffd54f');
    } else if (st.last) {
      var lp = at(T); dot(g, lp[0], gy - 8, 8, '#ffd54f');
      dimh(g, x0, lp[0], gy + 22, 'range R = ' + num(st.last.R, 2) + ' m', GREEN);
    } else dot(g, x0 + 30 * Math.cos(aim), gy - 8 - 30 * Math.sin(aim), 8, '#ffd54f');
    if (shot && Hm > 0.01) {
      var ap = at(T / 2);
      dimv(g, ap[0], ap[1], gy, 'H = ' + num(Hm, 2) + ' m', BLUE, true);
    }
    var xt = 500;
    text(g, 'speed v = ' + num(shot ? shot.v : v, 1) + ' m/s', xt, 60, 14, INK, 'left', true);
    if (st.last) text(g, 'flight time ' + num(st.last.T, 2) + ' s', xt, 84, 13, DIM);
    else if (!shot) text(g, 'it would fly ' + num(R, 1) + ' m', xt, 84, 13, DIM);
    if (!shot && R > 0) text(g, '(dots: the path from this aim)', xt, 104, 12, DIM);
    var fb = p.fire_button || 1;
    U.hint(g, W, H, st.fly ? 'In the air...' : (p.angle_source === 'fixed' ? '' : 'Tilt the board to aim. ') + 'Turn the knob for speed, press button ' + fb + ' to fire. Try 45 degrees.');
  };

  // ------------------------------------------------------------------ newton2
  K.newton2 = function (g, W, H, s, t, O) {
    var p = s.p, I = s.I, st = s.st, m = mem('n2', t), trackY = 270, x0 = 70, x1 = 600, cw = 100, ch = 30;
    var n = st.n || 0, force = Math.max(0, p.start_force_n + I.knob * p.force_per_click), mass = p.cart_kg + n * p.add_kg, a = mass > 0 ? force / mass : 0;
    var frac = 0;
    if (st.run) {
      if (m.run !== st.run) { m.run = st.run; m.t0 = t; }
      frac = clamp((t - m.t0) / st.run.T, 0, 1); frac = frac * frac;
      m.hold = null;
    } else {
      if (m.run) { m.run = null; m.hold = t; }
      if (m.hold != null && t - m.hold < 1.5) frac = 1; else m.hold = null;
    }
    title(g, 'PULL THE CART');
    line(g, x0 - 10, trackY + 14, x1 + 80, trackY + 14, GLASS, 4);
    for (var i = 0; i <= 4; i++) { line(g, x0 + cw / 2 + (x1 - x0 - cw) * i / 4, trackY + 14, x0 + cw / 2 + (x1 - x0 - cw) * i / 4, trackY + 24, DIM, 2); }
    text(g, '0', x0 + cw / 2, trackY + 38, 12, DIM, 'center'); text(g, num(p.track_m, 1) + ' m', x1 - cw / 2 + 4, trackY + 38, 12, DIM, 'center');
    var cx = x0 + cw / 2 + (x1 - x0 - cw) * frac;
    rect(g, cx - cw / 2, trackY - ch, cw, ch, '#37474f', GLASS, 2);
    dot(g, cx - 28, trackY + 6, 8, '#90a4ae'); dot(g, cx + 28, trackY + 6, 8, '#90a4ae');
    var top = trackY - ch;
    for (i = 0; i < Math.min(n, 8); i++) {                               // the masses stacked on it
      var bx = cx - 40 + (i % 2) * 46, by = top - 20 - Math.floor(i / 2) * 20;
      rect(g, bx, by, 40, 18, '#8d6e63', '#d7ccc8', 2);
      text(g, num(p.add_kg * 1000, 0) + ' g', bx + 20, by + 9, 10, INK, 'center');
    }
    var bsz = 44, bt = top - Math.ceil(Math.min(n, 8) / 2) * 20 - bsz / 2 - 2;
    U.board(g, cx, bt, bsz, 0, O);
    if (n > 8) text(g, '+' + (n - 8) + ' more', cx + 60, top - 30, 12, DIM, 'left');
    var L = clamp(20 + force * 30, 20, 110);
    arrow(g, cx + cw / 2, trackY - ch / 2, cx + cw / 2 + L, trackY - ch / 2, ACCENT, 6);
    text(g, 'pull F = ' + num(force, 2) + ' N', Math.min(cx + cw / 2 + 6, 590), trackY - ch / 2 - 22, 15, ACCENT, 'left', true);
    var x = 40;
    text(g, 'mass m = ' + num(mass, 2) + ' kg', x, 70, 14, INK, 'left', true);
    text(g, 'a = F / m = ' + num(a, 2) + ' m/s²', x, 94, 14, GREEN, 'left', true);
    if (st.last) text(g, 'last run: ' + num(st.last.T, 2) + ' s  (F ' + num(st.last.f, 1) + ' N, m ' + num(st.last.m, 2) + ' kg)', 700, 70, 13, DIM, 'right');
    U.hint(g, W, H, 'Button 1 adds a mass, button 2 removes one, the knob sets the pull. Press the knob to let go.');
  };

  // ------------------------------------------------------------------ oscillation
  K.oscillation = function (g, W, H, s, t, O) {
    var p = s.p, I = s.I, st = s.st, ax = 360, topY = 50, eqY = 220, bs = 56;
    var a = I.amag - 1, disp = clamp(-a * 90, -75, 75);                 // spring: the displacement is opposite to the acceleration
    title(g, 'MASS ON A SPRING');
    line(g, ax - 70, topY, ax + 70, topY, GLASS, 4);
    for (var i = 0; i < 8; i++) line(g, ax - 66 + i * 18, topY, ax - 56 + i * 18, topY - 10, LINE, 2);
    var by = eqY + disp;
    line(g, ax - 80, eqY, ax + 80, eqY, '#4a5566', 1.5);
    text(g, 'rest', ax - 90, eqY, 12, DIM, 'right');
    U.spring(g, ax, topY, ax, by - bs / 2, 11, GLASS, 12);
    U.board(g, ax, by, bs, 0, O);
    var T = rdt(O, 'Period'), x0 = 520;
    text(g, 'mass m = ' + num(p.mass_kg * 1000, 0) + ' g', x0, 90, 14, INK, 'left', true);
    text(g, 'period T', x0, 130, 12, DIM);
    text(g, T != null ? T + ' s' : 'bounce it steadily', x0, 152, T != null ? 20 : 13, T != null ? INK : DIM, 'left', true);
    if (T != null) {
      text(g, 'frequency', x0, 190, 12, DIM); text(g, rdt(O, 'Frequency') + ' Hz', x0, 212, 18, INK, 'left', true);
      var kk = rdt(O, 'Spring constant');
      if (kk != null) { text(g, 'k = 4π² m / T²', x0, 250, 12, DIM); text(g, kk + ' N/m', x0, 272, 18, GREEN, 'left', true); }
    }
    text(g, 'acceleration ' + num(a, 2) + ' g', 150, 340, 13, DIM, 'center');
    U.hint(g, W, H, 'Hold the board on a rubber band or spring and bounce it gently up and down.');
  };

  // ------------------------------------------------------------------ lever
  K.lever = function (g, W, H, s, t, O) {
    var p = s.p, I = s.I, st = s.st, m = mem('lever', t), cx = 360, py = 170, i;
    var n = st.n || [0, 0], l1 = p.left_arm_cm, l2 = clamp(p.right_arm_cm + I.knob * p.cm_per_click, 5, 50);
    var f1 = n[0] * p.weight_n, f2 = n[1] * p.weight_n, m1 = f1 * l1, m2 = f2 * l2;
    var bal = m1 > 0 && Math.abs(m1 - m2) <= 0.005 * Math.max(m1, m2);
    var tip = bal || m1 === m2 ? 0 : m1 > m2 ? -1 : 1, target = tip * 7 * Math.PI / 180;
    if (m.ang == null || m.fresh) m.ang = target;
    m.ang += (target - m.ang) * (1 - Math.exp(-clamp(m.dt, 0, 0.2) * 6));
    var r = m.ang, sc = Math.min(5.6, 300 / (Math.max(l1, 50) + 4));
    title(g, 'LEVER:  F1 x L1 = F2 x L2');
    g.fillStyle = '#546e7a'; g.beginPath(); g.moveTo(cx - 22, py + 70); g.lineTo(cx + 22, py + 70); g.lineTo(cx, py + 6); g.closePath(); g.fill();
    rect(g, cx - 50, py + 70, 100, 8, '#37474f', GLASS, 2);
    g.save(); g.translate(cx, py); g.rotate(r);
    rect(g, -(l1 + 4) * sc, -6, (l1 + 4 + 53) * sc, 12, bal ? '#2e7d32' : '#6d4c41', '#d7ccc8', 2);
    for (i = -Math.floor(l1 / 5); i <= 10; i++) {
      var tx = i * 5 * sc; line(g, tx, 6, tx, i % 2 ? 11 : 14, '#d7ccc8', 1.5);
    }
    g.restore();
    dot(g, cx, py, 5, INK);
    var sides = [{ x: -l1 * sc, n: n[0], f: f1, l: l1, mm: m1, nm: '1' }, { x: l2 * sc, n: n[1], f: f2, l: l2, mm: m2, nm: '2' }];
    for (i = 0; i < 2; i++) {
      var sd = sides[i], axp = cx + sd.x * Math.cos(r), ayp = py + sd.x * Math.sin(r);
      line(g, axp, ayp, axp, ayp + 26, '#cfd8dc', 2);
      for (var j = 0; j < Math.min(sd.n, 6); j++) rect(g, axp - 15, ayp + 26 + j * 14, 30, 13, i ? '#ffb300' : '#4fc3f7', '#10141a', 1.5);
      if (sd.n > 6) text(g, '+' + (sd.n - 6), axp + 24, ayp + 40, 11, DIM, 'left');
      var ly = py + 142;
      text(g, 'F' + sd.nm + ' = ' + num(sd.f, 2) + ' N', axp, ly, 13, INK, 'center', true);
      text(g, 'L' + sd.nm + ' = ' + num(sd.l, 0) + ' cm', axp, ly + 17, 13, DIM, 'center');
      text(g, 'F x L = ' + num(sd.mm, 1), axp, ly + 34, 13, i ? '#ffd54f' : '#4fc3f7', 'center', true);
    }
    text(g, bal ? 'BALANCED: F1 L1 = F2 L2' : tip < 0 ? 'the left side is heavier' : tip > 0 ? 'the right side is heavier' : 'add weights with the buttons', cx, 60, 15, bal ? GREEN : ACCENT, 'center', true);
    U.board(g, 676, 52, 36, 0, O);
    U.hint(g, W, H, 'Button 1: weight on the left. Button 2: weight on the right. Knob: slide the right weight. Find the balance.');
  };

  // ------------------------------------------------------------------ buoyancy
  K.buoyancy = function (g, W, H, s, t, O) {
    var p = s.p, I = s.I, st = s.st, cx = 270, surfaceY = 240, sc = 7, tankT = 190, tankB = 360, tw = 190;
    var LIQ = { water: ['water', 1000, [41, 121, 255]], salt_water: ['salt water', 1030, [38, 166, 154]], oil: ['oil', 900, [255, 202, 40]], alcohol: ['alcohol', 790, [186, 104, 200]] };
    var liq = LIQ[p.liquid] || LIQ.water;
    var depth = p.depth_source === 'knob' ? I.knob : I.dist == null ? 0 : (p.surface_mm - I.dist) / 10;
    var full = liq[1] * G * p.block_volume_cm3 / 1e6, frac = clamp(depth / p.block_height_cm, 0, 1);
    var floats = full >= p.block_weight_n && frac >= p.block_weight_n / full;
    if (floats) frac = p.block_weight_n / full;
    var fb = floats ? p.block_weight_n : full * frac, reading = Math.max(0, p.block_weight_n - fb);
    var bh = clamp(p.block_height_cm, 3, 14) * sc, bw = 64;
    var dr = floats ? frac * p.block_height_cm : clamp(depth, -4, 14);
    var bottom = surfaceY + dr * sc, top = bottom - bh, mid = (top + bottom) / 2;
    title(g, 'SPRING BALANCE AND BLOCK');
    // the tank and the liquid
    g.fillStyle = U.rgb(liq[2], 0.35); g.fillRect(cx - tw / 2 + 3, surfaceY, tw - 6, tankB - surfaceY - 3);
    line(g, cx - tw / 2 + 3, surfaceY, cx + tw / 2 - 3, surfaceY, U.rgb(liq[2], 0.9), 3);
    // the block, with its wet part tinted
    rect(g, cx - bw / 2, top, bw, bh, '#8d6e63', '#d7ccc8', 2);
    if (bottom > surfaceY) { g.fillStyle = U.rgb(liq[2], 0.4); g.fillRect(cx - bw / 2 + 1, Math.max(top, surfaceY), bw - 2, bottom - Math.max(top, surfaceY) - 1); }
    g.strokeStyle = GLASS; g.lineWidth = 3;
    g.beginPath(); g.moveTo(cx - tw / 2 - 4, tankT); g.lineTo(cx - tw / 2, tankT + 4); g.lineTo(cx - tw / 2, tankB); g.lineTo(cx + tw / 2, tankB);
    g.lineTo(cx + tw / 2, tankT + 4); g.lineTo(cx + tw / 2 + 4, tankT); g.stroke();
    // the spring balance
    line(g, cx - 50, 36, cx + 50, 36, GLASS, 4);
    line(g, cx, 36, cx, 44, GLASS, 3);
    rect(g, cx - 32, 44, 64, 66, '#1d2530', GLASS, 2);
    var py2 = 54 + clamp(reading / (p.block_weight_n || 1), 0, 1) * 34;
    for (var i = 0; i <= 4; i++) line(g, cx + 12, 54 + i * 8.5, cx + 26, 54 + i * 8.5, DIM, 1.5);
    line(g, cx - 28, py2, cx + 28, py2, ACCENT, 3);
    text(g, num(reading, 2) + ' N', cx - 10, 100, 13, INK, 'center', true);
    line(g, cx, 110, cx, top, '#cfd8dc', 2);
    // forces on the block
    arrow(g, cx - 14, mid, cx - 14, mid + 10 + p.block_weight_n * 8, RED, 4);
    if (fb > 0.02) arrow(g, cx + 14, mid, cx + 14, mid - 10 - fb * 8, BLUE, 4);
    // the distance sensor (the board) looking down at the block
    U.board(g, 70, 80, 50, 0, O);
    text(g, 'sensor', 70, 118, 12, DIM, 'center');
    line(g, 98, 90, cx - 40, top - 3, '#3a4250', 1.5);
    if (p.depth_source === 'knob') text(g, 'knob: ' + num(depth, 0) + ' cm down', 70, 140, 12, DIM, 'center');
    else if (I.dist != null) text(g, num(I.dist / 10, 0) + ' cm', 70, 140, 12, DIM, 'center');
    // numbers
    var x0 = 440;
    text(g, 'weight W', x0, 70, 12, RED); text(g, num(p.block_weight_n, 2) + ' N', x0 + 200, 70, 14, RED, 'right', true);
    text(g, 'buoyant force', x0, 100, 12, BLUE); text(g, num(fb, 2) + ' N', x0 + 200, 100, 14, BLUE, 'right', true);
    text(g, 'balance reads', x0, 130, 12, DIM); text(g, num(reading, 2) + ' N', x0 + 200, 130, 14, INK, 'right', true);
    text(g, 'under the liquid: ' + num(frac * p.block_volume_cm3, 0) + ' cm³', x0, 170, 12, DIM);
    text(g, liq[0] + ' ' + num(liq[1], 0) + ' kg/m³', x0, 192, 12, DIM);
    if (floats) text(g, 'it floats: F = W, reading 0', x0, 232, 14, GREEN, 'left', true);
    U.hint(g, W, H, p.depth_source === 'knob' ? 'Turn the knob to lower the block into the liquid and watch the balance reading drop.' : 'Move the board toward the tank to lower the block into the liquid.');
  };
})(typeof window !== 'undefined' ? window : globalThis);
