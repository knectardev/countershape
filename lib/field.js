// Everything is grown on a grid that covers the page and a little beyond it,
// so growth can run off the paper. A field holds one number per grid point.
export const SIZE = 1000;
export const STEP = 4;
export const PAD = 40;
export const N = (SIZE + 2 * PAD) / STEP + 1;
export const at = (i) => i * STEP - PAD; // grid index to page units
// Every page is SIZE wide. A tall page has more rows, and a field knows its rows from its own length.
export const TALLEST = 2200;
export const rowsFor = (height) => (height + 2 * PAD) / STEP + 1;
export const rowsOf = (field) => field.length / N;
export const heightOf = (field) => (rowsOf(field) - 1) * STEP - 2 * PAD;
const TAU = Math.PI * 2;

export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const dist = (a, b) => Math.sqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2);
export const lerp = (a, b, t) => a + (b - a) * t;

// Repeatable randomness from text (sfc32 seeded by FNV-1a).
export function random(text) {
  const seed = (salt) => {
    let h = 0x811c9dc5 ^ salt;
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
    return h | 0;
  };
  let a = seed(1), b = seed(2), c = seed(3), d = 1;
  const next = () => {
    const t = (((a + b) | 0) + d) | 0;
    d = (d + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    c = (c + t) | 0;
    return (t >>> 0) / 4294967296;
  };
  for (let i = 0; i < 12; i++) next();
  return Object.assign(next, {
    between: (lo, hi) => lo + next() * (hi - lo),
    pick: (list) => list[Math.floor(next() * list.length)],
    shuffle: (list) => {
      const out = [...list];
      for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(next() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
      return out;
    },
  });
}

// Smooth noise, about -1 to 1.
export function noise(x, y, salt = 0) {
  const xi = Math.floor(x), yi = Math.floor(y), u = x - xi, v = y - yi;
  const corner = (i, j) => {
    let h = Math.imul(xi + i, 374761393) ^ Math.imul(yi + j, 668265263) ^ Math.imul(salt + 1, 1274126177);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 2147483648 - 1;
  };
  const s = u * u * (3 - 2 * u), t = v * v * (3 - 2 * v);
  return lerp(lerp(corner(0, 0), corner(1, 0), s), lerp(corner(0, 1), corner(1, 1), s), t);
}

export function makeField(fn, box, rows = N) {
  const out = new Float32Array(N * rows).fill(1e4);
  const [x0, y0, x1, y1] = box ? box.map((v, i) => clamp((i < 2 ? Math.floor : Math.ceil)((v + PAD) / STEP), 0, (i % 2 ? rows : N) - 1)) : [0, 0, N - 1, rows - 1];
  for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) out[j * N + i] = fn(at(i), at(j), j * N + i);
  return out;
}

export function sample(field, x, y) {
  const u = clamp((x + PAD) / STEP, 0, N - 1.001), v = clamp((y + PAD) / STEP, 0, rowsOf(field) - 1.001);
  const i = Math.floor(u), j = Math.floor(v), k = j * N + i;
  return lerp(lerp(field[k], field[k + 1], u - i), lerp(field[k + N], field[k + N + 1], u - i), v - j);
}
export function slope(field, x, y, h = 5) {
  const gx = sample(field, x + h, y) - sample(field, x - h, y), gy = sample(field, x, y + h) - sample(field, x, y - h);
  const m = Math.sqrt(gx * gx + gy * gy);
  return m < 1e-6 ? null : [gx / m, gy / m, m / (2 * h)];
}

// True distance to the zero line, for the points where phi has the given sign (fast sweeping).
export function distance(phi, sign = -1) {
  const d = new Float32Array(phi.length).fill(1e4), rows = rowsOf(phi);
  for (let j = 0; j < rows; j++) for (let i = 0; i < N; i++) {
    const k = j * N + i, v = phi[k] * sign;
    if (v <= 0) { d[k] = 0; continue; }
    let sx = 0, sy = 0;
    for (const [ok, q, axis] of [[i > 0, k - 1, 0], [i < N - 1, k + 1, 0], [j > 0, k - N, 1], [j < rows - 1, k + N, 1]]) {
      if (!ok) continue;
      const w = phi[q] * sign;
      if (w > 0) continue;
      const inv = (Math.min(v - w, 1e3) || 1) / (Math.max(v, 1e-3) * STEP);
      if (axis) sy = Math.max(sy, inv); else sx = Math.max(sx, inv);
    }
    if (sx || sy) d[k] = 1 / Math.sqrt(sx * sx + sy * sy);
  }
  const fixed = Uint8Array.from(d, (v) => (v < 1e4 ? 1 : 0));
  for (let round = 0; round < 2; round++) for (const [dj, di] of [[1, 1], [1, -1], [-1, -1], [-1, 1]]) {
    for (let j = dj > 0 ? 0 : rows - 1; j >= 0 && j < rows; j += dj) for (let i = di > 0 ? 0 : N - 1; i >= 0 && i < N; i += di) {
      const k = j * N + i;
      if (fixed[k]) continue;
      const a = Math.min(i > 0 ? d[k - 1] : 1e4, i < N - 1 ? d[k + 1] : 1e4), b = Math.min(j > 0 ? d[k - N] : 1e4, j < rows - 1 ? d[k + N] : 1e4);
      const t = Math.abs(a - b) >= STEP ? Math.min(a, b) + STEP : (a + b + Math.sqrt(2 * STEP * STEP - (a - b) ** 2)) / 2;
      if (t < d[k]) d[k] = t;
    }
  }
  return d;
}

// Closed outlines of the area where field > level (marching squares). Loops around such an area
// turn one way and loops around holes turn the other, so `area` is positive or negative.
export function loops(field, level, minArea = 12) {
  const rows = rowsOf(field);
  const next = new Map(), v = (i, j) => (i <= 0 || j <= 0 || i >= N - 1 || j >= rows - 1 ? -1e3 : field[j * N + i] - level);
  const H = (i, j) => (j * N + i) * 2, V = (i, j) => (j * N + i) * 2 + 1;
  const join = (a, b) => { next.set(a, b); };
  for (let j = 0; j < rows - 1; j++) for (let i = 0; i < N - 1; i++) {
    const a = v(i, j) > 0, b = v(i + 1, j) > 0, c = v(i + 1, j + 1) > 0, d = v(i, j + 1) > 0;
    const code = (a ? 1 : 0) | (b ? 2 : 0) | (c ? 4 : 0) | (d ? 8 : 0);
    if (code === 0 || code === 15) continue;
    const top = H(i, j), right = V(i + 1, j), bottom = H(i, j + 1), left = V(i, j);
    switch (code) {
      case 1: join(left, top); break;
      case 2: join(top, right); break;
      case 3: join(left, right); break;
      case 4: join(right, bottom); break;
      case 5: join(left, top); join(right, bottom); break;
      case 6: join(top, bottom); break;
      case 7: join(left, bottom); break;
      case 8: join(bottom, left); break;
      case 9: join(bottom, top); break;
      case 10: join(top, right); join(bottom, left); break;
      case 11: join(bottom, right); break;
      case 12: join(right, left); break;
      case 13: join(right, top); break;
      case 14: join(top, left); break;
    }
  }
  const point = (key) => {
    const k = key >> 1, i = k % N, j = (k - i) / N, vertical = key & 1;
    const a = v(i, j), b = vertical ? v(i, j + 1) : v(i + 1, j), t = a / (a - b);
    return vertical ? [at(i), at(j) + t * STEP] : [at(i) + t * STEP, at(j)];
  };
  const out = [];
  for (const start of [...next.keys()]) {
    if (!next.has(start)) continue;
    const pts = [];
    let key = start;
    while (next.has(key)) { pts.push(point(key)); const to = next.get(key); next.delete(key); key = to; }
    const area = -signedArea(pts);
    if (Math.abs(area) >= minArea) out.push(Object.assign(pts, { area }));
  }
  return out;
}

export function signedArea(p) {
  let sum = 0;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) sum += p[j][0] * p[i][1] - p[i][0] * p[j][1];
  return sum / 2;
}
export function middle(p) {
  let x = 0, y = 0;
  for (const q of p) { x += q[0]; y += q[1]; }
  return [x / p.length, y / p.length];
}

// Drops points that a straight line already covers.
export function simplify(pts, tolerance) {
  if (pts.length < 5) return pts;
  const keep = new Uint8Array(pts.length), half = pts.length >> 1, stack = [[0, half], [half, pts.length - 1]];
  keep[0] = keep[half] = keep[pts.length - 1] = 1;
  while (stack.length) {
    const [a, b] = stack.pop(), [ax, ay] = pts[a], dx = pts[b][0] - ax, dy = pts[b][1] - ay, m = Math.sqrt(dx * dx + dy * dy) || 1;
    let far = tolerance, at = -1;
    for (let i = a + 1; i < b; i++) { const d = Math.abs((pts[i][0] - ax) * dy - (pts[i][1] - ay) * dx) / m; if (d > far) { far = d; at = i; } }
    if (at > 0) { keep[at] = 1; stack.push([a, at], [at, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

export function resample(pts, gap, closed = false) {
  const line = closed ? [...pts, pts[0]] : pts;
  const sums = [0];
  for (let i = 1; i < line.length; i++) sums.push(sums[i - 1] + dist(line[i], line[i - 1]));
  const total = sums.at(-1), count = Math.max(closed ? 6 : 1, Math.round(total / gap / (closed ? 2 : 1)) * (closed ? 2 : 1));
  const out = [];
  for (let i = 0, s = 0; i < count + (closed ? 0 : 1); i++) {
    const want = (total * i) / count;
    while (s < sums.length - 2 && sums[s + 1] < want) s++;
    const t = (want - sums[s]) / (sums[s + 1] - sums[s] || 1);
    out.push([lerp(line[s][0], line[s + 1][0], t), lerp(line[s][1], line[s + 1][1], t)]);
  }
  return out;
}
export const length = (pts) => pts.slice(1).reduce((sum, p, i) => sum + dist(p, pts[i]), 0);

// A smooth curve through the few points that a turn stores.
export function curve(points, gap = 8) {
  if (points.length < 3) return resample(points, gap);
  const out = [], p = (i) => points[clamp(i, 0, points.length - 1)];
  for (let i = 0; i < points.length - 1; i++) {
    const [a, b, c, d] = [p(i - 1), p(i), p(i + 1), p(i + 2)];
    for (let k = 0; k < 8; k++) {
      const t = k / 8, t2 = t * t, t3 = t2 * t;
      out.push([0, 1].map((q) => 0.5 * (2 * b[q] + (c[q] - a[q]) * t + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * t2 + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * t3)));
    }
  }
  return resample([...out, points.at(-1)], gap);
}

export { TAU };
