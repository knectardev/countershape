// Second expansion: a system that subdivides a territory from the inside.
import { TAU, dist, lerp, loops, makeField, middle, noise, resample, rowsOf, sample, signedArea, slope } from './field.js';
import { HATCH } from './color.js';

export const TISSUES = {
  solid: { label: 'Solid', noun: 'a solid color', experimental: true },
  contour: { label: 'Contours', noun: 'contours' },
  ribs: { label: 'Ribs', noun: 'ribs' },
  weave: { label: 'Weave', noun: 'a weave' },
  windows: { label: 'Windows', noun: 'open windows', experimental: true },
  cells: { label: 'Cells', noun: 'cells' },
  shatter: { label: 'Shatter', noun: 'splinters' },
  whorl: { label: 'Whorl', noun: 'a whorl' },
  maze: { label: 'Maze', noun: 'a maze' },
  // From the sketchbook. They are drawn in sketchbook.js.
  bones: { label: 'Bones', noun: 'bones' },
  tangle: { label: 'Tangle', noun: 'a tangle' },
  mosaic: { label: 'Mosaic', noun: 'a mosaic' },
  zebra: { label: 'Zebra', noun: 'zebra stripes' },
  thorns: { label: 'Thorns', noun: 'thorns' },
  confetti: { label: 'Confetti', noun: 'confetti' },
  quilt: { label: 'Quilt', noun: 'a quilt' },
  warp: { label: 'Warp', noun: 'a warped check' },
  geodes: { label: 'Geodes', noun: 'geodes' },
  canyon: { label: 'Canyon', noun: 'a canyon' },
};

export const everyday = Object.keys(TISSUES).filter(key => !TISSUES[key].experimental);

const radius = (p, c = middle(p)) => p.reduce((sum, q) => sum + dist(q, c), 0) / p.length;

// Cuts a convex polygon down to the side of a line that the normal points away from.
export function cut(poly, nx, ny, c) {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], da = a[0] * nx + a[1] * ny - c, db = b[0] * nx + b[1] * ny - c;
    if (da <= 0) out.push(a);
    if (da <= 0 !== db <= 0) { const t = da / (da - db); out.push([lerp(a[0], b[0], t), lerp(a[1], b[1], t)]); }
  }
  return out;
}
export function inset(poly, by) {
  let out = poly;
  const s = signedArea(poly) > 0 ? 1 : -1;
  for (let i = 0; i < poly.length && out.length > 2; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], m = dist(a, b);
    if (m < 0.01) continue;
    const nx = (s * (b[1] - a[1])) / m, ny = (-s * (b[0] - a[0])) / m;
    out = cut(out, nx, ny, a[0] * nx + a[1] * ny - by);
  }
  return out.length > 2 && Math.abs(signedArea(out)) > 8 ? out : null;
}

// Points that keep their distance, spread over the area where D > low.
export function scatter(D, gap, low, rnd, box, limit = 700) {
  const pts = [], cell = gap / 1.42, grid = new Map(), tries = Math.min(9000, Math.round((((box[2] - box[0]) * (box[3] - box[1])) / gap ** 2) * 14));
  for (let k = 0; k < tries && pts.length < limit; k++) {
    const p = [rnd.between(box[0], box[2]), rnd.between(box[1], box[3])];
    if (sample(D, ...p) <= low) continue;
    const i = Math.floor(p[0] / cell), j = Math.floor(p[1] / cell);
    let clear = true;
    for (let a = -2; a <= 2 && clear; a++) for (let b = -2; b <= 2 && clear; b++) { const q = grid.get(`${i + a},${j + b}`); if (q && dist(p, q) < gap) clear = false; }
    if (clear) { pts.push(p); grid.set(`${i},${j}`, p); }
  }
  return pts;
}

export function voronoi(pts, reach) {
  return pts.map((p) => {
    let poly = Array.from({ length: 10 }, (_, i) => [p[0] + reach * Math.cos((i / 10) * TAU), p[1] + reach * Math.sin((i / 10) * TAU)]);
    for (const q of pts) {
      const d = dist(p, q);
      if (q === p || d > reach * 2.1) continue;
      const nx = (q[0] - p[0]) / d, ny = (q[1] - p[1]) / d;
      poly = cut(poly, nx, ny, p[0] * nx + p[1] * ny + d / 2);
    }
    return poly;
  });
}

function triangles(pts) {
  const all = [...pts, [-9e3, -9e3], [11e3, -9e3], [500, 14e3]], n = pts.length;
  const circle = (a, b, c) => {
    const [ax, ay] = all[a], bx = all[b][0] - ax, by = all[b][1] - ay, cx = all[c][0] - ax, cy = all[c][1] - ay, d = 2 * (bx * cy - by * cx) || 1e-9;
    const ux = (cy * (bx * bx + by * by) - by * (cx * cx + cy * cy)) / d, uy = (bx * (cx * cx + cy * cy) - cx * (bx * bx + by * by)) / d;
    return { a, b, c, x: ax + ux, y: ay + uy, r: ux * ux + uy * uy };
  };
  let list = [circle(n, n + 1, n + 2)];
  for (let i = 0; i < n; i++) {
    const edges = new Map(), keep = [], [x, y] = all[i];
    for (const t of list) {
      if ((x - t.x) ** 2 + (y - t.y) ** 2 >= t.r) { keep.push(t); continue; }
      for (const [p, q] of [[t.a, t.b], [t.b, t.c], [t.c, t.a]]) { const key = p < q ? p * 4096 + q : q * 4096 + p; edges.set(key, edges.has(key) ? null : [p, q]); }
    }
    for (const e of edges.values()) if (e) keep.push(circle(...e, i));
    list = keep;
  }
  return list.filter((t) => t.a < n && t.b < n && t.c < n).map((t) => [all[t.a], all[t.b], all[t.c]]);
}

// Lines that run inward from the rim, always uphill, until they meet the middle.
function strands(D, rim, gap, stop) {
  return loops(D, rim, 60).map((loop) => {
    const starts = resample(loop, gap, true);
    return starts.map((p) => {
      const path = [p];
      let q = p, depth = sample(D, ...p);
      for (let k = 0; k < 90; k++) {
        const g = slope(D, ...q, 6);
        if (!g || g[2] < 0.32) break;
        const to = [q[0] + g[0] * 3, q[1] + g[1] * 3], d = sample(D, ...to);
        if (d < depth + 0.7) break;
        q = to; depth = d;
        path.push(q);
        if (depth > stop) break;
      }
      return path;
    });
  });
}

// `out` collects shapes: fill(points or loops, color, {round, line}) and line(points, width, color).
export const tissues = {
  // Rounded panes, some solid and some open all the way to the layers below.
  windows({ D, deep, rim, s, color, out, rnd, box, peak }) {
    const gap = Math.max(18, s * 2.3, Math.sqrt((box[2]-box[0]) * (box[3]-box[1]) / 620));
    const pts = scatter(D, gap, rim, rnd, box, 850);
    if (!pts.length && deep > rim) pts.push(peak);
    voronoi(pts, gap * 1.35).forEach((cell, i) => {
      const pane = inset(cell, 1.1);
      if (!pane) return;
      const [x, y] = middle(pane), r = radius(pane), depth = sample(D, ...pts[i]) / deep;
      const c = color({ x, y, r, depth, parity: i });
      if (c === color.paper) return;
      const scale = i % 4 === 3 ? 0 : rnd.between(0.45, 0.73);
      const hole = scale ? pane.map(([a,b]) => [lerp(x,a,scale), lerp(y,b,scale)]) : null;
      out.window(pane, hole, c);
    });
  },
  contour({ D, deep, rim, s, color, out }) {
    let k = 0;
    const wobbly = makeField((x, y, i) => (D[i] > 0 ? D[i] + noise(x / 26, y / 26, 3) * s * 0.3 * Math.min(1, D[i] / 30) : -5), undefined, rowsOf(D));
    for (let level = rim; level < deep + s; level += s * (k % 3 === 1 ? 0.7 : 1), k++) {
      for (const loop of loops(k ? wobbly : D, level, 14)) {
        if (loop.area < 0 && k) continue;
        const [x, y] = middle(loop);
        out.ring(loop, color({ x: x + k * 200, y, r: 60, parity: k, depth: (level - rim) / (deep - rim) }), k);
      }
      const holes = loops(k ? wobbly : D, level, 14).filter((l) => l.area < 0);
      if (holes.length && k) out.holes(holes, k);
    }
  },

  ribs({ D, deep, rim, s, color, out, rnd }) {
    const stop = rnd() < 0.5 ? 1e4 : rim + (deep - rim) * 0.55;
    out.ground(color.ground);
    for (const loop of strands(D, rim, s * 0.95, stop)) loop.forEach((a, i) => {
      const b = loop[(i + 1) % loop.length], poly = [...a, ...[...b].reverse()], [x, y] = middle(poly);
      if (dist(a[0], b[0]) < s * 3) out.fill(thin(poly), color({ x, y, r: s * 0.9, parity: i, depth: (i % 12) / 12 }));
    });
    if (stop < 1e3) heart(D, stop, deep, s, color, out);
  },

  weave({ D, deep, rim, s, color, out, form, box }) {
    out.ground(color.ground);
    if (form.axes) return blocks({ D, deep, s, color, out, form, box });
    const row = s * 1.05;
    heart(D, rim + s, deep, s, color, out); // shows wherever the strands leave a gap
    for (const loop of strands(D, rim, s * 1.25, 1e4)) {
      const cuts = loop.map((path) => {
        const marks = [path[0]];
        for (const p of path.slice(1)) if (sample(D, ...p) >= rim + marks.length * row) marks.push(p);
        if (dist(marks.at(-1), path.at(-1)) > 2) marks.push(path.at(-1));
        return marks;
      });
      cuts.forEach((a, i) => {
        const b = cuts[(i + 1) % cuts.length];
        if (dist(a[0], b[0]) > s * 4) return;
        for (let k = 0; k < Math.max(a.length, b.length) - 1; k++) {
          const g = (list, j) => list[Math.min(j, list.length - 1)], poly = [g(a, k), g(b, k), g(b, k + 1), g(a, k + 1)], [x, y] = middle(poly);
          if (Math.max(dist(poly[0], poly[1]), dist(poly[2], poly[3])) > s * 2.6) break; // neighbors that parted ways
          if (Math.abs(signedArea(poly)) > 5) out.fill(poly, color({ x, y, r: s * 0.7, parity: i + k, depth: (k * row) / (deep - rim) }));
        }
      });
    }
  },

  cells({ D, deep, rim, s, color, out, rnd, box }) {
    out.ground(color.ground);
    const gap = s * 2.1, pts = scatter(D, gap, rim + s * 0.35, rnd, box, 420);
    voronoi(pts, gap * 1.15).forEach((cell, i) => {
      const room = sample(D, ...pts[i]) - rim - 1.5, c = pts[i];
      const poly = inset(cell, s * 0.17)?.map((p) => { const d = dist(p, c), m = Math.min(1, (room + s * 0.12) / d); return [lerp(c[0], p[0], m), lerp(c[1], p[1], m)]; });
      if (!poly || poly.length < 3) return;
      const [x, y] = middle(poly), r = radius(poly), depth = (room + rim) / deep;
      const skin = color({ x, y, r: r * 1.2, parity: i, depth, avoid: color.ground });
      out.fill(poly, skin, { round: true });
      const two = r > s * 0.85 && rnd() < 0.3, a = rnd() * TAU;
      for (const side of two ? [1, -1] : [0]) {
        const m = [x + Math.cos(a) * r * 0.36 * side, y + Math.sin(a) * r * 0.36 * side], q = two ? 0.27 : rnd.between(0.36, 0.56);
        const core = poly.map((p) => [m[0] + (p[0] - x) * q, m[1] + (p[1] - y) * q]);
        const inner = color({ x: m[0], y: m[1], r: 1, parity: i + 1, depth: depth + 0.4, avoid: skin });
        if (r > 5) out.fill(core, inner, { round: true });
        if (r > 13 && !two) out.fill(core.map((p) => [lerp(m[0], p[0], 0.42), lerp(m[1], p[1], 0.42)]), color({ x: m[0], y: m[1], r: 1, parity: i, depth: 0, avoid: inner }), { round: true });
      }
    });
  },

  shatter({ D, deep, rim, s, color, out, rnd, box }) {
    out.ground(color.paper);
    const pts = scatter(D, s * 2.5, 0.1, rnd, box, 420), edge = loops(D, rim, 60).flatMap((l) => resample(l, s * 2.9, true));
    const all = [...pts.filter((p) => sample(D, ...p) > rim + s * 0.9), ...edge];
    triangles(all).forEach((t, i) => {
      const [x, y] = middle(t);
      if (sample(D, x, y) < rim) return;
      const outer = inset(t, 1.7), r = radius(t) * 0.8, depth = sample(D, x, y) / deep;
      if (!outer) return;
      const skin = color({ x, y, r, parity: i, depth });
      out.fill(outer, skin);
      const mid = inset(t, s * 0.27 + 1.7);
      if (!mid || skin === HATCH || rnd() < 0.3) return;
      const second = color({ x: x + 500, y, r: 4, parity: i + 1, depth: depth + 0.25, avoid: skin });
      out.fill(mid, second);
      const core = inset(t, s * 0.52 + 1.7);
      if (core && rnd() < 0.7) out.fill(core, color({ x: x + 900, y, r: 4, parity: i, depth: depth + 0.5, avoid: second }));
    });
  },

  // Rings of round-cornered tiles around one point. Each ring overlaps the next, and every overlap is its own piece.
  whorl({ D, rim, s, color, out, rnd, form, box, peak }) {
    out.ground(color.ground);
    const hub = form.hub ?? peak, far = Math.max(...[[0, 1], [2, 1], [0, 3], [2, 3]].map(([i, j]) => dist(hub, [box[i], box[j]])));
    const h = s * 1.25, rings = [];
    for (let k = 0; k * h < far; k++) {
      const r0 = k ? k * h : 0, r1 = r0 + h * 1.5, count = k ? Math.max(5, Math.round((TAU * (r0 + h)) / (s * 2))) : 3, off = rnd() * TAU, tiles = [];
      let a = 0;
      for (let i = 0; i < count; i++) { const w = (TAU / count) * (i === count - 1 ? 0 : rnd.between(0.7, 1.3)); const b = i === count - 1 ? TAU : Math.min(a + w, TAU - (TAU / count) * 0.4 * (count - 1 - i)); tiles.push([a + off, b + off]); a = b; }
      rings.push({ r0, r1, tiles });
    }
    const p = (r, a) => [hub[0] + r * Math.cos(a), hub[1] + r * Math.sin(a)];
    const seen = (a, b, r0, r1) => [0, 0.5, 1].some((u) => [0, 0.5, 1].some((v) => sample(D, ...p(lerp(r0, r1, v), lerp(a, b, u))) > Math.max(0, rim - 4)));
    const sector = (a, b, r0, r1, ca, cb) => {
      const pts = [], n = Math.max(1, Math.ceil(((b - a) * r1) / 14)), c = Math.min((r1 - r0) * 0.45, ((b - a) * r1) / 2.4, 8), da = c / r1;
      for (let i = 0; i <= n; i++) pts.push(p(r0, lerp(b, a, i / n)));
      if (ca) pts.push(p(r1 - c, a), p(r1 - c * 0.3, a + da * 0.3)); else pts.push(p(r1, a));
      const [u, v] = [ca ? a + da : a, cb ? b - da : b];
      for (let i = ca ? 0 : 1; i <= n - (cb ? 0 : 1); i++) pts.push(p(r1, lerp(u, v, i / n)));
      if (cb) pts.push(p(r1 - c * 0.3, b - da * 0.3), p(r1 - c, b)); else pts.push(p(r1, b));
      return pts;
    };
    for (let k = rings.length - 1; k >= 0; k--) rings[k].tiles.forEach(([a, b], i) => {
      const { r0, r1 } = rings[k];
      if (seen(a, b, r0, r1)) { const [x, y] = p(r0 + h, (a + b) / 2); out.fill(sector(a, b, r0, r1, true, true), color({ x, y, r: s * 0.8, parity: i + k, depth: 1 - r0 / far }), { base: true }); }
    });
    for (let k = 0; k < rings.length - 1; k++) for (const [a, b] of rings[k].tiles) for (const [c0, d0] of rings[k + 1].tiles) for (const turn of [-TAU, 0, TAU]) {
      const c = c0 + turn, d = d0 + turn, lo = Math.max(a, c), hi = Math.min(b, d), r0 = rings[k + 1].r0, r1 = rings[k].r1;
      if ((hi - lo) * r1 < 2.5 || !seen(lo, hi, r0, r1)) continue;
      const [x, y] = p((r0 + r1) / 2, (lo + hi) / 2);
      out.fill(sector(lo, hi, r0, r1, a >= c, b <= d), color({ x, y, r: s * 0.55, parity: k + 1 + Math.round(lo * 10), depth: 1 - r0 / far }), { late: true });
    }
  },

  maze({ D, deep, rim, s, color, out, rnd, salt }) {
    const waves = Array.from({ length: 26 }, () => { const a = rnd() * TAU, f = (TAU / (s * 3.4)) * rnd.between(0.88, 1.12); return [Math.cos(a) * f, Math.sin(a) * f, rnd() * TAU]; });
    const f = makeField((x, y, i) => {
      if (D[i] <= 0) return -9;
      let v = 0;
      for (const [u, w, q] of waves) v += Math.cos(x * u + y * w + q);
      return v / 3.6 + 0.35 * Math.cos((D[i] - rim) * (TAU / (s * 3.4)));
    }, undefined, rowsOf(D));
    // Large soft patches change the ground color along the channels.
    const patch = (lo, hi) => makeField((x, y, i) => { const v = noise(x / (s * 5), y / (s * 5), salt) + noise(x / (s * 2.2), y / (s * 2.2), salt + 9) * 0.3; return Math.min(v - lo, hi - v) * 40; }, undefined, rowsOf(D));
    const cut3 = [[-9, -0.3], [-0.3, 0.02], [0.02, 0.32], [0.32, 9]];
    const base = cut3.map((_, i) => color({ x: i * 40, y: 0, r: 30, parity: i, depth: i / 4 }));
    out.ground(base[0]);
    cut3.slice(1).forEach(([lo, hi], i) => { for (const l of loops(patch(lo, hi), 0, 80)) out.ring(l, base[i + 1], 1); });
    const tide = makeField((x, y, i) => (D[i] <= 0 ? -9 : Math.min(f[i], (D[i] - rim - 3) / 6)), undefined, rowsOf(D));
    const all = loops(tide, 0, 40).sort((a, b) => Math.abs(b.area) - Math.abs(a.area));
    for (const l of all) {
      const c = middle(l), r = Math.min(60, Math.sqrt(Math.abs(l.area)) * 0.7);
      out.ring(l, l.area > 0 ? color({ x: c[0], y: c[1], r, parity: 1, depth: sample(D, ...c) / deep, avoid: base[0] }) : color({ x: c[0], y: c[1], r: r * 0.7, parity: 0, depth: 0.2 }), 1);
    }
    for (const [level, sign] of [[0.95, 1], [1.05, -1]]) {
      const g = makeField((x, y, i) => (D[i] <= rim + s * 0.3 ? -9 : f[i] * sign), undefined, rowsOf(D));
      for (const l of loops(g, level, 10)) if (l.area > 0) { const c = middle(l); out.ring(l, color({ x: c[0], y: c[1], r: 7, parity: sign > 0 ? 0 : 1, depth: 0.7 }), 2); }
    }
  },
};

const thin = (poly) => poly.filter((_, i) => i % 3 === 0 || i === poly.length - 1);

function heart(D, level, deep, s, color, out) {
  for (let l = level - 1, k = 0; l < deep; l += s * 0.75, k++) for (const loop of loops(D, l, 20)) {
    const [x, y] = middle(loop);
    out.ring(loop, color({ x: x + k * 200, y, r: 60, parity: k, depth: l / deep }), k);
  }
}

// Slanted tiles that line up with a lattice's own bars.
function blocks({ D, deep, s, color, out, form, box }) {
  const [a, b] = form.axes, u = [Math.cos(a), Math.sin(a)], v = [Math.cos(b), Math.sin(b)], o = form.line[0], w = form.unit / Math.max(1, Math.round(form.unit / (s * 1.7)));
  const reach = Math.ceil((dist([box[0], box[1]], [box[2], box[3]]) * 1.3) / w), p = (i, j) => [o[0] + u[0] * i * w + v[0] * j * w, o[1] + u[1] * i * w + v[1] * j * w];
  for (let i = -reach; i < reach; i++) for (let j = -reach; j < reach; j++) {
    const poly = [p(i, j), p(i + 1, j), p(i + 1, j + 1), p(i, j + 1)], [x, y] = middle(poly);
    if (x < box[0] - w || x > box[2] + w || y < box[1] - w || y > box[3] + w || !poly.some((q) => sample(D, ...q) > 0)) continue;
    out.fill(poly, color({ x, y, r: w * 0.55, parity: i + j, depth: sample(D, x, y) / deep }));
  }
}
