// A line drawn with the pen stays a line. Only when it closes a loop does what lies inside take the filling.
// A loop inside a loop stays empty, one inside that is filled again, and so on.
import { N, PAD, STEP, clamp, curve, dist, distance, loops, rowsFor } from './field.js';

const WALL = 3; // half the width of line that a flood on this grid cannot slip through
const MARGIN = 12; // how far beyond the line the distance to it is known. More than half of the widest line
const NEAR = 48, CATCH = 24; // how close an end has to come to the start, or to another part of the line, to count as closed
const LEAST = 400; // a smaller loop is a wobble of the hand. In square page units, about 20 by 20
const THIN = 9; // half the width of a space that counts as one. A narrower one is a gap between two passes of the same line
const ACROSS = 28; // how far to look for the space on the other side of the line
const SHARE = 0.25; // spaces that meet along less of their rims than this only touch at a crossing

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
  const spot = new Uint16Array(w * h), spaces = [null]; // the number of the space at each cell, where 1 is outside
  const pour = (start) => {
    const cells = [start], id = spaces.length;
    let deep = 0;
    spot[start] = id;
    for (let c = 0; c < cells.length; c++) {
      const k = cells[c], i = k % w;
      deep = Math.max(deep, near[k]);
      for (const [ok, q] of [[i > 0, k - 1], [i < w - 1, k + 1], [k >= w, k - w], [k < w * (h - 1), k + w]]) if (ok && !spot[q] && near[q] > WALL) { spot[q] = id; cells.push(q); }
    }
    const area = cells.length * STEP * STEP;
    spaces.push({ area, solid: id === 1 || (area >= LEAST && deep >= THIN), filled: id > 1 });
  };
  pour(0);
  for (let k = 0; k < spot.length; k++) if (!spot[k] && near[k] > WALL) pour(k);
  if (spaces.length > 3) nest(path, spaces, (x, y) => spot[Math.round((y + PAD) / STEP - j0) * w + Math.round((x + PAD) / STEP - i0)] ?? 0);
  const inner = spaces.slice(2), sum = (list) => list.reduce((n, s) => n + s.area, 0), filled = inner.filter((s) => s.filled);
  const seen = spot.map((id) => (id && spaces[id].filled ? 2 : id ? 1 : 0)); // 1 is open page, 2 is filled
  return { path, i0, j0, w, h, near, seen, closed: filled.some((s) => s.area >= LEAST), area: sum(filled), empty: sum(inner) - sum(filled) };
}

// Counts how many times the line lies between each space and the outside. After an odd number the space is filled, after an even one it is empty.
// Looks to both sides all along the line. What lies opposite each other there are neighbors, unless they meet in a corner only.
function nest(path, spaces, spotAt) {
  const wide = spaces.map(() => new Map()), close = spaces.map(() => new Map());
  const note = (table, a, b) => { if (a && b && a !== b) { table[a].set(b, (table[a].get(b) ?? 0) + 1); table[b].set(a, (table[b].get(a) ?? 0) + 1); } };
  const look = (x, y, dx, dy) => {
    let first = 0;
    for (let d = 0; d <= ACROSS; d += 2) { const id = spotAt(x + dx * d, y + dy * d); first ||= id; if (id && spaces[id].solid) return [first, id]; }
    return [first, 0];
  };
  for (let s = 1; s < path.length; s++) {
    const [ax, ay] = path[s - 1], [bx, by] = path[s], m = dist(path[s - 1], path[s]), n = Math.ceil(m / STEP);
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n, x = ax + (bx - ax) * t, y = ay + (by - ay) * t, dx = (ay - by) / m, dy = (bx - ax) / m, a = look(x, y, dx, dy), b = look(x, y, -dx, -dy);
      note(close, a[0], b[0]);
      note(wide, a[1], b[1]);
    }
  }
  const rim = wide.map((t) => [...t.values()].reduce((n, v) => n + v, 0)), depth = spaces.map((_, id) => (id === 1 ? 0 : -1));
  // First what lies right across the line, then across two passes of it with a gap between. Whoever has just corners for neighbors goes by those.
  for (const [table, least] of [[close, SHARE], [wide, SHARE], [wide, 0]]) {
    const queue = depth.flatMap((d, id) => (d < 0 ? [] : [id])).sort((a, b) => depth[a] - depth[b]);
    for (const id of queue) for (const [other, n] of table[id]) if (spaces[other].solid && depth[other] < 0 && n >= least * Math.min(rim[id], rim[other])) { depth[other] = depth[id] + 1; queue.push(other); }
  }
  spaces.forEach((s, id) => { if (id > 1 && s.solid) s.filled = depth[id] < 0 || depth[id] % 2 === 1; });
  // A gap or a wobble is the opposite of most of what surrounds it.
  spaces.forEach((s, id) => { if (id > 1 && !s.solid) { let lean = 0; for (const [other, n] of close[id]) if (spaces[other].solid) lean += spaces[other].filled ? -n : n; s.filled = lean >= 0; } });
}

// What a line with these points makes: its path, and whether it closes. The same points always give the same answer.
const traced = new WeakMap();
export function trace(points) {
  if (!traced.has(points)) {
    const path = curve(points), plain = survey(path), joined = bridged(path), more = joined && survey(joined);
    traced.set(points, more?.closed && (more.area + more.empty >= plain.area + plain.empty + LEAST || more.empty >= plain.empty + LEAST) ? more : plain);
  }
  return traced.get(points);
}
export const closes = ({ points }) => trace(points).closed;
export const hollow = ({ points }) => trace(points).empty >= LEAST; // a loop inside a loop is left empty

// The shape of a line, together with what it fills. It covers what it crosses, so it needs no room.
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

// The outline of what a line fills, for a look at it while it is drawn.
export function caught(points, height) {
  const { i0, j0, w, h, near, seen, closed } = trace(points), rows = rowsFor(height);
  if (!closed) return [];
  const field = new Float32Array(N * rows).fill(-MARGIN);
  for (let j = Math.max(0, -j0); j < h && j + j0 < rows; j++) for (let i = Math.max(0, -i0); i < w && i + i0 < N; i++) { const k = j * w + i; field[(j + j0) * N + i + i0] = seen[k] === 2 ? near[k] : -near[k]; }
  return loops(field, 0, 60);
}
