// First expansion: a drawn line swells into a territory. Each habit returns a field that is
// negative inside, plus whatever marks belong to the line itself.
import { SIZE, TAU, clamp, curve, dist, length, makeField, noise, random, rowsFor } from './field.js';

export const HABITS = {
  swell: { label: 'Swell', noun: 'swelling' },
  tendril: { label: 'Tendril', noun: 'tendril' },
  crag: { label: 'Crag', noun: 'crag' },
  fan: { label: 'Fan', noun: 'fan' },
  lattice: { label: 'Lattice', noun: 'lattice' },
  stair: { label: 'Stair', noun: 'stair', over: true },
};

// Keep the full registry for replay and deterministic Auto turns.
export const PATTERNS = { swell: HABITS.swell, tendril: HABITS.tendril, crag: HABITS.crag };

const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
const boxOf = (pts, pad) => [
  Math.min(...pts.map((p) => p[0])) - pad, Math.min(...pts.map((p) => p[1])) - pad,
  Math.max(...pts.map((p) => p[0])) + pad, Math.max(...pts.map((p) => p[1])) + pad,
];
const step = (p, a, d) => [p[0] + Math.cos(a) * d, p[1] + Math.sin(a) * d];

// Measures only the parts that can matter near a point. The page is split into tiles, and each tile
// keeps the parts that may come within `margin` of being the nearest one there.
const TILE = 32;
function nearby(parts, away, margin) {
  const tiles = new Map();
  return (x, y) => {
    const i = Math.floor(x / TILE), j = Math.floor(y / TILE), key = i * 4096 + j;
    let list = tiles.get(key);
    if (!list) {
      const found = parts.map((p) => away(p, (i + 0.5) * TILE, (j + 0.5) * TILE)), limit = found.reduce((m, v) => Math.min(m, v), 1e4) + margin + TILE * 1.6;
      tiles.set(key, list = parts.filter((_, n) => found[n] <= limit));
    }
    return list;
  };
}
const toCapsule = ([ax, ay, bx, by, ra, rb], x, y) => {
  const dx = bx - ax, dy = by - ay, t = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1), 0, 1);
  const ex = x - ax - dx * t, ey = y - ay - dy * t;
  return Math.sqrt(ex * ex + ey * ey) - ra - (rb - ra) * t;
};
function capsules(list, k, grit = 0) {
  const near = nearby(list, toCapsule, k * 2);
  return (x, y) => {
    let d = 1e4;
    for (const part of near(x, y)) { const v = toCapsule(part, x, y); if (v < d + k) d = smin(d, v, k); }
    return grit ? d + noise(x / 34, y / 34, 5) * grit : d;
  };
}
const chain = (pts, radius) => pts.slice(1).map((p, i) => [...pts[i], ...p, radius(i / (pts.length - 1)), radius((i + 1) / (pts.length - 1))]);

const grow = {
  swell(line, R, rnd) {
    const parts = [], total = length(line);
    for (let s = 0; s <= total + 1; s += R * 0.62) {
      const p = line[Math.min(line.length - 1, Math.round((s / (total || 1)) * (line.length - 1)))], a = rnd() * TAU, r = R * rnd.between(0.5, 0.92);
      const q = step(p, a, R * rnd.between(0.1, 0.45));
      parts.push([...q, ...step(q, a + 1, 1), r, r]);
      if (rnd() < 0.55) { const b = rnd() * TAU, far = step(p, b, R * rnd.between(0.9, 1.25)); parts.push([...q, ...far, R * 0.3, R * rnd.between(0.28, 0.45)]); }
    }
    return { fn: capsules([...parts, ...chain(line, () => R * 0.42)], R * 0.5, 2), pts: line, pad: R * 2 };
  },

  tendril(line, R, rnd) {
    const parts = chain(line, (t) => R * (0.36 - 0.12 * t)), pts = [...line], total = length(line);
    parts.push([...line.at(-1), ...line.at(-1), R * 0.42, R * 0.42]);
    let side = rnd() < 0.5 ? 1 : -1;
    for (let s = R * 0.5; s < total + R * 0.3; s += R * rnd.between(0.42, 0.66), side = -side) {
      const i = clamp(Math.round((s / total) * (line.length - 1)), 1, line.length - 1);
      let a = Math.atan2(line[i][1] - line[i - 1][1], line[i][0] - line[i - 1][0]) + side * rnd.between(0.8, 1.35);
      let p = line[i], bend = side * rnd.between(-0.16, 0.24), limb = [p];
      const steps = Math.round(rnd.between(5, 11));
      for (let k = 0; k < steps; k++) { p = step(p, a, R * 0.17); a += bend; bend += rnd.between(-0.07, 0.07); limb.push(p); }
      parts.push(...chain(limb, (t) => R * (0.24 - 0.07 * t)));
      const tip = R * rnd.between(0.22, 0.36);
      parts.push([...p, ...p, tip, tip]);
      pts.push(...limb);
    }
    return { fn: capsules(parts, R * 0.2, 1), pts, pad: R };
  },

  crag(line, R, rnd) {
    const total = length(line), stars = [];
    for (let s = 0; s <= total + 1; s += R * 0.7) {
      const c = line[Math.round((s / (total || 1)) * (line.length - 1))] ?? line.at(-1), n = 14 + Math.floor(rnd() * 8), r = R * rnd.between(0.75, 1.05);
      const corners = Array.from({ length: n }, (_, i) => [((i + rnd.between(-0.3, 0.3)) / n) * TAU, r * (rnd() < 0.36 ? rnd.between(1.05, 1.5) : rnd.between(0.62, 0.92))]);
      stars.push(corners.map(([a, d]) => step(c, a, d)));
    }
    const inside = (p, x, y) => {
      let d = 1e8, odd = false;
      for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
        const [ax, ay] = p[j], [bx, by] = p[i], ex = bx - ax, ey = by - ay, wx = x - ax, wy = y - ay, t = clamp((wx * ex + wy * ey) / (ex * ex + ey * ey), 0, 1);
        d = Math.min(d, (wx - ex * t) ** 2 + (wy - ey * t) ** 2);
        if (ay > y !== by > y && x < (ex * (y - ay)) / ey + ax) odd = !odd;
      }
      return odd ? -Math.sqrt(d) : Math.sqrt(d);
    };
    const near = nearby(stars, inside, 0);
    return { fn: (x, y) => near(x, y).reduce((d, p) => Math.min(d, inside(p, x, y)), 1e4), pts: line, pad: R * 1.7 };
  },

  // Rows of round-cornered tiles that spread from a point behind the start of the line.
  fan(line, R, rnd) {
    const start = line[0], end = line.at(-1), reach = Math.max(R * 1.1, dist(start, end)), a = Math.atan2(end[1] - start[1], end[0] - start[0]);
    const back = reach * 0.3, hub = step(start, a, -back), L = reach + back, half = clamp((R * 1.5) / reach + 0.35, 0.45, 1.5);
    const count = Math.max(5, Math.round((2 * half * L) / (R * 0.36))), w = (2 * half) / count;
    const rims = Array.from({ length: count }, (_, i) => L * (1 - 0.3 * Math.abs((i + 0.5) / count - 0.5) * rnd.between(0.6, 1.8) - rnd.between(0, 0.13)));
    const fn = (x, y) => {
      const dx = x - hub[0], dy = y - hub[1], r = Math.sqrt(dx * dx + dy * dy);
      let t = Math.atan2(dy, dx) - a;
      t -= Math.round(t / TAU) * TAU;
      const j = Math.floor((t + half) / w);
      let d = 1e4;
      for (let i = j - 1; i <= j + 1; i++) {
        if (i < 0 || i >= count) continue;
        const u = Math.abs(t + half - (i + 0.5) * w) * r - (w * r) / 2 + 7, v = r - rims[i] + 7;
        d = Math.min(d, Math.min(Math.max(u, v), 0) + Math.sqrt(Math.max(u, 0) ** 2 + Math.max(v, 0) ** 2) - 7);
      }
      return d < 1e4 ? d : Math.max(4, Math.abs(t) * r - half * r);
    };
    return { fn, pts: [hub, step(hub, a, L), step(hub, a - half, L), step(hub, a + half, L)], pad: L * 0.25, hub };
  },

  // Bars that follow the line but may only run in two directions, with a node on every loose end.
  lattice(line, R, rnd) {
    const tilt = rnd.between(-0.12, 0.12), axes = [tilt, tilt + 1.05], unit = R * 0.62, bars = [], nodes = [], total = length(line);
    const stub = (p, a) => { const q = step(p, a, unit * rnd.between(0.75, 1.7)); bars.push([p, q]); nodes.push([...q, R * rnd.between(0.09, 0.22)]); };
    let p = line[0], lastAxis = 0;
    const count = Math.max(2, Math.round((total / unit) * 1.15));
    for (let i = 1; i <= count; i++) {
      const goal = line[Math.min(line.length - 1, Math.round((i / count) * (line.length - 1)))];
      let best = null;
      for (const axis of [0, 1]) for (const turn of [0, Math.PI]) {
        const q = step(p, axes[axis] + turn, unit), score = dist(q, goal) + (axis === lastAxis ? unit * 0.25 : 0);
        if (!best || score < best.score) best = { q, score, axis, a: axes[axis] + turn };
      }
      bars.push([p, best.q]);
      if (rnd() < 0.85) stub(p, axes[1 - best.axis] + (rnd() < 0.5 ? Math.PI : 0));
      if (rnd() < 0.5) stub(best.q, axes[1 - best.axis] + (rnd() < 0.5 ? Math.PI : 0));
      p = best.q;
      lastAxis = best.axis;
    }
    stub(p, axes[0] + (line.at(-1)[0] < line[0][0] ? Math.PI : 0));
    stub(p, axes[1] + (line.at(-1)[1] < line[0][1] ? Math.PI : 0));
    return { fn: capsules(bars.map(([a, b]) => [...a, ...b, R * 0.34, R * 0.3]), R * 0.7, 7), pts: bars.flat(), pad: R, bars, nodes, axes, unit };
  },

  // A ribbon of uneven steps that climbs over whatever is already there.
  stair(line, R, rnd) {
    const run = R * 0.3, path = curve([line[0], ...line.slice(1)], run), boxes = [];
    let shift = 0;
    path.forEach((p, i) => {
      const q = path[i + 1] ?? p, o = path[i - 1] ?? p, a = Math.atan2(q[1] - o[1], q[0] - o[0]);
      shift = clamp(shift + rnd.between(-0.16, 0.16) * R, -0.2 * R, 0.2 * R);
      boxes.push([...step(p, a + Math.PI / 2, shift), a + rnd.between(-0.06, 0.06), run * 0.62, R * rnd.between(0.42, 0.62)]);
    });
    const fn = (x, y) => {
      let d = 1e4;
      for (const [cx, cy, a, u, v] of boxes) {
        const c = Math.cos(a), s = Math.sin(a), px = Math.abs((x - cx) * c + (y - cy) * s) - u, py = Math.abs((y - cy) * c - (x - cx) * s) - v;
        d = Math.min(d, Math.min(Math.max(px, py), 0) + Math.sqrt(Math.max(px, 0) ** 2 + Math.max(py, 0) ** 2));
      }
      return d;
    };
    return { fn, pts: path, pad: R, boxes };
  },
};

export function expandLine({ habit, reach, points }, seed, height = SIZE) {
  const line = curve(points), form = grow[habit](line, reach, random(`${seed}:${habit}`));
  return { ...form, line, field: makeField(form.fn, boxOf(form.pts, form.pad + reach * 0.6), rowsFor(height)) };
}
