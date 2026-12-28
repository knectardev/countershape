// A line drawn with the pen stays a line. Only when it closes a loop does what lies inside take the filling.
import { N, PAD, STEP, clamp, curve, dist, distance, loops, rowsFor } from './field.js';

const WALL = 3; // half the width of line that a flood on this grid cannot slip through
const MARGIN = 12; // how far beyond the line the distance to it is known. More than half of the widest line
const NEAR = 48, CATCH = 24; // how close an end has to come to the start, or to another part of the line, to count as closed
const LEAST = 400; // a smaller loop is a wobble of the hand. In square page units, about 20 by 20

export const penWidth = (reach) => clamp(reach / 14, 3.6, 9.5);
export const CASING = 1.5; // a thin rim in the other color keeps a line visible on anything

// Closes the gap that a finger leaves. Each bridge is a point to add before the line or after it.
function bridged(path) {
  const sums = [0];
  for (let i = 1; i < path.length; i++) sums.push(sums[i - 1] + dist(path[i], path[i - 1]));
  const all = sums.at(-1), a = path[0], b = path.at(-1), gap = dist(a, b);
  if (all < 90) return null;
  if (gap <= Math.min(NEAR, all / 5)) return gap ? [...path, a] : null;
  const caught = (from, at) => {
    let best = null;
    path.forEach((p, i) => { const d = dist(p, from); if (d <= Math.min(CATCH, all / 8) && Math.abs(sums[i] - at) >= Math.max(80, 4 * d) && !(best?.d <= d)) best = { p, d }; });
    return best?.d ? [best.p] : [];
  };
  const before = caught(a, 0), after = caught(b, all);
  return before.length + after.length ? [...before, ...path, ...after] : null;
}

// The distance to a line on a small grid around it, and the spots that it closes in.
function survey(path) {
  const xs = path.map((p) => p[0]), ys = path.map((p) => p[1]), low = (list) => Math.floor((Math.min(...list) - MARGIN + PAD) / STEP) - 1, top = (list) => Math.ceil((Math.max(...list) + MARGIN + PAD) / STEP) + 1;
  const i0 = low(xs), j0 = low(ys), w = top(xs) - i0 + 1, h = top(ys) - j0 + 1, near = new Float32Array(w * h).fill(MARGIN);
  for (let s = 1; s < path.length; s++) {
    const [ax, ay] = path[s - 1], [bx, by] = path[s], dx = bx - ax, dy = by - ay, m = dx * dx + dy * dy || 1;
    const cell = (v, start) => (v + PAD) / STEP - start;
    for (let j = Math.ceil(cell(Math.min(ay, by) - MARGIN, j0)); j <= cell(Math.max(ay, by) + MARGIN, j0); j++) for (let i = Math.ceil(cell(Math.min(ax, bx) - MARGIN, i0)); i <= cell(Math.max(ax, bx) + MARGIN, i0); i++) {
      const x = (i + i0) * STEP - PAD, y = (j + j0) * STEP - PAD, t = clamp(((x - ax) * dx + (y - ay) * dy) / m, 0, 1), d = dist([x, y], [ax + dx * t, ay + dy * t]);
      if (d < near[j * w + i]) near[j * w + i] = d;
    }
  }
  const seen = new Uint8Array(w * h); // 1 is outside
  const pour = (start, mark) => {
    const cells = [start];
    seen[start] = mark;
    for (let c = 0; c < cells.length; c++) {
      const k = cells[c], i = k % w;
      for (const [ok, q] of [[i > 0, k - 1], [i < w - 1, k + 1], [k >= w, k - w], [k < w * (h - 1), k + w]]) if (ok && !seen[q] && near[q] > WALL) { seen[q] = mark; cells.push(q); }
    }
    return cells.length;
  };
  pour(0, 1);
  let most = 0, area = 0;
  for (let k = 0; k < seen.length; k++) if (!seen[k] && near[k] > WALL) { const cells = pour(k, 2); area += cells; most = Math.max(most, cells); }
  return { path, i0, j0, w, h, near, seen, closed: most * STEP * STEP >= LEAST, area: area * STEP * STEP };
}

// What a line with these points makes: its path, and whether it closes. The same points always give the same answer.
const traced = new WeakMap();
export function trace(points) {
  if (!traced.has(points)) {
    const path = curve(points), plain = survey(path), joined = bridged(path), more = joined && survey(joined);
    traced.set(points, more?.closed && more.area >= plain.area + LEAST ? more : plain);
  }
  return traced.get(points);
}
export const closes = ({ points }) => trace(points).closed;

// The shape of a line, together with all it closes in. It covers what it crosses, so it needs no room.
export function ink(body, line, seed, height) {
  const { path, i0, j0, w, h, near, seen, closed, area } = trace(line.points), width = penWidth(line.reach), r = width / 2 + CASING, rows = rowsFor(height);
  const rough = new Float32Array(N * rows).fill(MARGIN);
  for (let j = Math.max(0, -j0); j < h && j + j0 < rows; j++) for (let i = Math.max(0, -i0); i < w && i + i0 < N; i++) {
    const k = j * w + i;
    rough[(j + j0) * N + i + i0] = closed && seen[k] === 2 ? -r - near[k] : near[k] - r;
  }
  const deep = distance(rough), phi = rough.map((v, k) => (v < 0 ? -deep[k] : v));
  // A large loop takes a larger pattern, as a large empty space does.
  return { habit: 'pen', pen: 1, closed, width, scale: clamp(Math.sqrt(area / 250_000), 1, 2.4), over: Boolean(line.over), line: path, pts: path, ink: path, phi, seed, body: body ? body.map((v, k) => Math.min(v, phi[k])) : phi };
}

// The outline of what a line closes in, for a look at it while it is drawn.
export function caught(points, height) {
  const { i0, j0, w, h, near, seen, closed } = trace(points), rows = rowsFor(height);
  if (!closed) return [];
  const field = new Float32Array(N * rows).fill(-MARGIN);
  for (let j = Math.max(0, -j0); j < h && j + j0 < rows; j++) for (let i = Math.max(0, -i0); i < w && i + i0 < N; i++) { const k = j * w + i; field[(j + j0) * N + i + i0] = seen[k] === 2 ? near[k] : -near[k]; }
  return loops(field, 0, 60);
}
