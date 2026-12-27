// A turn can fill an empty space instead of drawing a line. A void is one continuous piece of open page, bounded by
// the shapes of every layer and by the edges of the page. Filling it takes all of it, however far it winds.
import { N, PAD, SIZE, STEP, at, clamp, dist, distance, resample, rowsFor } from './field.js';

export const LEAST = 1000; // smaller gaps hold no filling. In square page units, about 32 by 32
const LO = PAD / STEP, HI = LO + SIZE / STEP;
const SIDES = [1, -1, N, -N];
const maps = new WeakMap();

// Every void of a drawing, and which one each grid point belongs to.
function chart({ territories = [], height = SIZE }) {
  if (maps.has(territories)) return maps.get(territories);
  const rows = rowsFor(height), low = rows - 1 - LO, solid = new Float32Array(N * rows).fill(1e4), label = new Int32Array(N * rows), list = [];
  for (const { phi } of territories) for (let k = 0; k < phi.length; k++) if (phi[k] < solid[k]) solid[k] = phi[k];
  const inPage = (k) => { const i = k % N, j = (k - i) / N; return i >= LO && i <= HI && j >= LO && j <= low; };
  for (let start = 0; start < label.length; start++) {
    if (label[start] || solid[start] <= 0 || !inPage(start)) continue;
    const id = list.length + 1, cells = [start];
    label[start] = id;
    for (let c = 0; c < cells.length; c++) for (const side of SIDES) { const q = cells[c] + side; if (!label[q] && solid[q] > 0 && inPage(q)) { label[q] = id; cells.push(q); } }
    list.push({ id, cells: cells.length, area: cells.length * STEP * STEP });
  }
  const map = { rows, low, solid, label, list };
  maps.set(territories, map);
  return map;
}
const cellAt = ([x, y]) => Math.round((y + PAD) / STEP) * N + Math.round((x + PAD) / STEP);
const pointOf = (k) => [at(k % N), at(Math.floor(k / N))];

// The void at a point, or undefined on a shape. It may be too small to fill.
export const voidAt = (state, point) => { const { label, list } = chart(state); return list[label[cellAt(point)] - 1]; };
// Those that can be filled, the largest first.
export const voidsIn = (state) => chart(state).list.filter((v) => v.area >= LEAST).sort((a, b) => b.area - a.area);
export const canFill = (state, point) => voidAt(state, point)?.area >= LEAST;

// Where a tap lands: a finger that just misses a void still means it.
export function aim(state, point, reach = 28) {
  const p = point.map(Math.round);
  if (canFill(state, p)) return p;
  const { rows, label, list } = chart(state), [i, j] = p.map((v) => Math.round((v + PAD) / STEP)), r = Math.ceil(reach / STEP);
  let best = null;
  for (let b = Math.max(0, j - r); b <= Math.min(rows - 1, j + r); b++) for (let a = Math.max(0, i - r); a <= Math.min(N - 1, i + r); a++) {
    if (!(list[label[b * N + a] - 1]?.area >= LEAST)) continue;
    const q = [at(a), at(b)], d = dist(q, p);
    if (d <= reach && (!best || d < best.d)) best = { q, d };
  }
  return best?.q ?? null;
}

// The shape a void fills: right up to its neighbors and a hair under them, and off the paper at the edges of the page.
export function pour(state, v) {
  if (v.phi) return v.phi;
  const { rows, low, solid, label } = chart(state), rough = new Float32Array(N * rows).fill(2);
  const meets = (i, j) => { for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) if (label[(j + b) * N + i + a] === v.id) return true; return false; };
  for (let j = 1; j < rows - 1; j++) for (let i = 1; i < N - 1; i++) {
    const a = clamp(i, LO, HI), b = clamp(j, LO, low), c = b * N + a;
    if (label[c] === v.id || (solid[c] <= 0 && meets(a, b))) rough[j * N + i] = -solid[c] - 3;
  }
  const deep = distance(rough);
  return (v.phi = rough.map((value, k) => (value < 0 ? -deep[k] : value)));
}
// The middle of the widest part of a void, for players who pick one with the keyboard.
export function heartOf(state, v) {
  const phi = pour(state, v), { label } = chart(state);
  let best = -1;
  for (let k = 0; k < label.length; k++) if (label[k] === v.id && (best < 0 || phi[k] < phi[best])) best = k;
  return pointOf(best);
}

// The way from the tap to the far end of the void, pulled tight. The fill spreads along it.
function course({ label }, v, point) {
  const start = cellAt(point), from = new Map([[start, start]]), cells = [start];
  for (let c = 0; c < cells.length; c++) for (const side of SIDES) { const q = cells[c] + side; if (label[q] === v.id && !from.has(q)) { from.set(q, cells[c]); cells.push(q); } }
  const way = [];
  for (let k = cells.at(-1); ; k = from.get(k)) { way.push(pointOf(k)); if (k === start) break; }
  way.reverse();
  const open = (a, b) => { const n = Math.ceil(dist(a, b) / STEP) || 1; for (let i = 1; i < n; i++) if (label[cellAt([a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n])] !== v.id) return false; return true; };
  const tight = [way[0]];
  for (let i = 0; i < way.length - 1;) {
    let next = i + 1;
    for (let skip = way.length - 1 - i; skip > 1; skip >>= 1) if (open(way[i], way[i + skip])) { next = i + skip; break; }
    tight.push(way[i = next]);
  }
  return tight.length > 1 ? resample(tight, 8) : [way[0], [way[0][0] + STEP, way[0][1]]];
}

// The territory that a tap at `point` makes. The caller has checked that there is a void to fill.
export function flood(state, point, seed) {
  const v = voidAt(state, point), phi = pour(state, v), { body } = state, line = course(chart(state), v, point);
  // A large space takes a larger pattern, so that a full page is no heavier to draw and to save than other drawings.
  const scale = clamp(Math.sqrt(v.area / 250_000), 1, 2.4);
  return { habit: 'void', void: 1, scale, over: false, line, pts: line, phi, seed, body: body ? body.map((value, k) => Math.min(value, phi[k])) : phi };
}
