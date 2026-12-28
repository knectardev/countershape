// Fills learned from pages of a paper sketchbook. Each takes over how a page was built, not its picture.
import { HATCH } from './color.js';
import { N, PAD, STEP, TAU, at, clamp, dist, lerp, loops, middle, noise, rowsOf, sample, signedArea } from './field.js';
import { cut, inset, scatter, voronoi } from './tissue.js';

// ---------- tools ----------
// Fields that reach a little past the shape, so no fill stops short of the rim.
export function ground({ D, box }) {
  const rows = rowsOf(D), cell = (v, max) => clamp(Math.round((v + PAD) / STEP), 0, max - 1), on = new Uint8Array(D.length), R = 3;
  const [i0, j0, i1, j1] = [cell(box[0], N) - R, cell(box[1], rows) - R, cell(box[2], N) + R, cell(box[3], rows) + R].map((v, k) => clamp(v, 0, (k % 2 ? rows : N) - 1));
  const spots = [];
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    for (let b = Math.max(0, j - R); b <= Math.min(rows - 1, j + R) && !on[j * N + i]; b++) for (let a = Math.max(0, i - R); a <= Math.min(N - 1, i + R); a++) if (D[b * N + a] > 0) { on[j * N + i] = 1; break; }
    if (on[j * N + i]) spots.push(j * N + i);
  }
  return (fn) => { const out = new Float32Array(D.length).fill(-9); for (const k of spots) out[k] = fn(at(k % N), at(Math.floor(k / N)), k); return out; };
}
// A few solid colors that all differ.
function tones(color, count) {
  const out = [];
  for (let i = 0; i < count; i++) {
    const c = color({ x: -4000 - i * 500, y: -4000, r: 1, parity: i, depth: i / count, avoid: out.at(-1) });
    out.push(c !== HATCH && !out.includes(c) ? c : [...color.set, color.paper, color.dark].find((o) => !out.includes(o)));
  }
  return out;
}
// Overlapping waves in every direction: an even, aimless field with a period of about `size`.
function waves(rnd, size, count = 22, squash = 1, turn = 0) {
  const list = Array.from({ length: count }, () => { const a = rnd() * TAU, f = (TAU / size) * rnd.between(0.82, 1.18); return [Math.cos(a) * f, Math.sin(a) * f, rnd() * TAU]; });
  const c = Math.cos(turn), s = Math.sin(turn), top = Math.sqrt(count / 2);
  return (x, y) => { const u = x * c + y * s, v = (y * c - x * s) * squash; let sum = 0; for (const [a, b, q] of list) sum += Math.cos(u * a + v * b + q); return sum / top; };
}
// Noise with straight slopes, so lines that follow it turn corners.
function crooked(x, y, salt) {
  const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, n = (a, b) => noise(i + a, j + b, salt);
  return u > v ? n(0, 0) + (n(1, 0) - n(0, 0)) * u + (n(1, 1) - n(1, 0)) * v : n(0, 0) + (n(0, 1) - n(0, 0)) * v + (n(1, 1) - n(0, 1)) * u;
}
// The way the drawn line runs, as an angle.
const heading = ({ line }) => Math.atan2(line.at(-1)[1] - line[0][1], line.at(-1)[0] - line[0][0]);
// Looks up the points around a spot, at least `size` in every direction.
function nearby(pts, size) {
  const grid = new Map(), key = (x, y) => Math.floor(x / size) * 5003 + Math.floor(y / size);
  for (const p of pts) for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const k = key(p[0] + a * size, p[1] + b * size); if (grid.has(k)) grid.get(k).push(p); else grid.set(k, [p]); }
  return (x, y) => grid.get(key(x, y)) ?? [];
}
const reachOf = (box) => dist([box[0], box[1]], [box[2], box[3]]) / 2;

// Every closed piece that a tangle of pen lines cuts the page into, the largest first. `near` holds the pieces next to it.
export function pieces(lines, least = 10) {
  const segs = lines.flatMap((l, line) => l.slice(1).map((b, i) => ({ a: l[i], b, line, i, cuts: [] }))), SIZE = 24, grid = new Map();
  segs.forEach((s, k) => {
    for (let i = Math.floor(Math.min(s.a[0], s.b[0]) / SIZE); i <= Math.floor(Math.max(s.a[0], s.b[0]) / SIZE); i++) for (let j = Math.floor(Math.min(s.a[1], s.b[1]) / SIZE); j <= Math.floor(Math.max(s.a[1], s.b[1]) / SIZE); j++) {
      const key = i * 5003 + j, here = grid.get(key) ?? [];
      for (const q of here) {
        const o = segs[q];
        if ((o.line === s.line && Math.abs(o.i - s.i) < 2) || s.met?.has(q)) continue;
        (s.met ??= new Set()).add(q);
        const rx = s.b[0] - s.a[0], ry = s.b[1] - s.a[1], qx = o.b[0] - o.a[0], qy = o.b[1] - o.a[1], d = rx * qy - ry * qx;
        if (Math.abs(d) < 1e-9) continue;
        const wx = o.a[0] - s.a[0], wy = o.a[1] - s.a[1], t = (wx * qy - wy * qx) / d, u = (wx * ry - wy * rx) / d;
        if (t < 0 || t > 1 || u < 0 || u > 1) continue;
        const p = [s.a[0] + rx * t, s.a[1] + ry * t];
        s.cuts.push([t, p]); o.cuts.push([u, p]);
      }
      here.push(k); grid.set(key, here);
    }
  });
  const ids = new Map(), spots = [], ways = [];
  const spot = (p) => { const key = `${Math.round(p[0] * 20)},${Math.round(p[1] * 20)}`; if (!ids.has(key)) { ids.set(key, spots.length); spots.push(p); ways.push(new Map()); } return ids.get(key); };
  for (const { a, b, cuts } of segs) {
    const stops = [a, ...cuts.sort((x, y) => x[0] - y[0]).map(([, p]) => p), b].map(spot);
    for (let i = 1; i < stops.length; i++) if (stops[i] !== stops[i - 1]) { ways[stops[i - 1]].set(stops[i], -1); ways[stops[i]].set(stops[i - 1], -1); }
  }
  const angle = (from, to) => Math.atan2(spots[to][1] - spots[from][1], spots[to][0] - spots[from][0]);
  const around = ways.map((w, v) => [...w.keys()].sort((p, q) => angle(v, p) - angle(v, q)));
  const out = [];
  ways.forEach((w, from) => { for (const to of w.keys()) {
    if (w.get(to) !== -1) continue;
    const id = out.length, walk = [];
    let a = from, b = to;
    while (ways[a].get(b) === -1) { ways[a].set(b, id); walk.push(a); const ring = around[b], next = ring[(ring.indexOf(a) + ring.length - 1) % ring.length]; a = b; b = next; }
    const pts = walk.map((v) => spots[v]);
    out.push({ id, pts, area: signedArea(pts), walk });
  } });
  for (const f of out) f.near = new Set(f.walk.map((v, i) => ways[f.walk[(i + 1) % f.walk.length]].get(v)));
  const kept = out.filter((f) => f.area >= least).sort((a, b) => b.area - a.area), byId = new Map(kept.map((f) => [f.id, f]));
  // Neighbors take turns, so that color can flip at every line.
  for (const first of kept) for (const queue = first.parity === undefined ? [Object.assign(first, { parity: 0 })] : []; queue.length;) {
    const f = queue.shift();
    for (const q of f.near) { const g = byId.get(q); if (g && g.parity === undefined) { g.parity = 1 - f.parity; queue.push(g); } }
  }
  return kept;
}
// A spot that is surely inside the piece, near its widest part.
function heartOf(pts) {
  const m = middle(pts), hits = [];
  for (const [axis, other] of [[1, 0], [0, 1]]) {
    const xs = [];
    pts.forEach((a, i) => { const b = pts[(i + 1) % pts.length]; if (a[axis] > m[axis] !== b[axis] > m[axis]) xs.push(lerp(a[other], b[other], (m[axis] - a[axis]) / (b[axis] - a[axis]))); });
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) hits.push([xs[i + 1] - xs[i], axis ? [(xs[i] + xs[i + 1]) / 2, m[1]] : [m[0], (xs[i] + xs[i + 1]) / 2]]);
  }
  return hits.sort((a, b) => b[0] - a[0])[0]?.[1] ?? m;
}
const within = ([x, y], p) => { let yes = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if (p[i][1] > y !== p[j][1] > y && x < ((p[j][0] - p[i][0]) * (y - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) yes = !yes; return yes; };
// Paints outlines around an area together with the outlines of its holes.
const spread = (field, level = 0, least = 14) => loops(field, level, least);

// ---------- fills ----------
// `out.paint(loops, color, { width, bare, round, alpha })` paints in the order it is called. `out.pen(lines, width)` draws open lines.
export const sketchbook = {
  // A heavy white frame full of rounded windows, with a second, pencil-shaded frame behind it.
  bones(t) {
    const { D, deep, rim, s, color, out, rnd, box } = t, area = ground(t), k = s * 0.3;
    const frame = (gap, bar) => {
      const pts = scatter(D, gap, 0, rnd, box, 1600), near = nearby(pts, gap * 2), tilt = rnd() * TAU, c = Math.cos(tilt), n = Math.sin(tilt), salt = Math.floor(rnd() * 999);
      return area((x, y) => {
        x += noise(x / (s * 2.4), y / (s * 2.4), salt) * s * 0.7; y += noise(x / (s * 2.4), y / (s * 2.4), salt + 1) * s * 0.7;
        let one = 1e9, sum = 0;
        for (const p of near(x, y)) { const dx = p[0] - x, dy = p[1] - y, u = dx * c + dy * n, v = (dy * c - dx * n) * 1.35, d = Math.sqrt(u * u + v * v); if (d < one) { if (one < 1e9) sum += Math.exp(-one / k); one = d; } else if (d < gap * 4) sum += Math.exp(-d / k); }
        return bar - ((sum ? -k * Math.log(sum) : one + gap) - one) / 2;
      });
    };
    const front = frame(s * 2.7, s * 0.36), back = frame(s * 2.9, s * 0.34), skin = tones(color, 1)[0] === color.paper ? color.set[0] : color.paper;
    out.ground(color.ground);
    // The windows look through to the ground, and the color rule paints one window at a time.
    spread(front.map((v, i) => (v === -9 ? -9 : 1.2 - v))).forEach((l, i) => { if (l.area > 0) { const [x, y] = middle(l), c = color({ x, y, r: Math.sqrt(l.area) * 0.75, parity: i, depth: (sample(D, x, y) - rim) / (deep - rim) }); out.paint([l], c === HATCH || c === skin ? color.ground : c); } });
    out.paint(spread(back), HATCH, { width: 2 });
    out.paint(spread(front), skin, { width: 3 });
  },

  // Ribbons that wander over and under each other. The lower one is striped and darkens where it goes under.
  tangle(t) {
    const { D, deep, rim, s, color, out, rnd, rule } = t, area = ground(t), turn = heading(t) + 0.6, salt = Math.floor(rnd() * 999);
    const bend = (w) => (x, y) => w(x + noise(x / (s * 3), y / (s * 3), salt) * s, y + noise(x / (s * 3), y / (s * 3), salt + 3) * s);
    const top = bend(waves(rnd, s * 4.6, 20, 1.7, turn)), low = bend(waves(rnd, s * 5, 20, 1.6, turn + 1.3));
    const over = area((x, y) => top(x, y) + 0.12), under = area((x, y) => low(x, y) + 0.3), [skin, sea, ...more] = tones(color, 4);
    out.ground(sea);
    out.paint(spread(under), HATCH, { width: 1.8 });
    const dusk = (by, alpha) => out.paint(spread(area((x, y, i) => Math.min(under[i], over[i] + by))), color.dark, { bare: true, alpha });
    dusk(0.42, 0.16); dusk(0.22, 0.24);
    out.paint(spread(over), skin, { width: 1.8 });
    if (rule === 'drift') more.forEach((c, i) => { const level = lerp(rim, deep, 0.3 + i * 0.32); out.paint(spread(area((x, y, q) => Math.min(over[q], (D[q] - level) / 9))), c, { width: 1.8 }); });
  },

  // Streams of tiles that run along the line, each tile shaded at one side with a soft pencil.
  mosaic(t) {
    const { D, deep, rim, s, color, out, rnd, box } = t, a = heading(t), c = Math.cos(a), n = Math.sin(a), mid = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2], far = reachOf(box) + s * 3, w = s * 1.35, salt = Math.floor(rnd() * 999);
    const put = (u, v) => { const q = u * w + noise(u * 0.23 + 40, v / (s * 7), salt) * s * 2.8 + noise(u * 0.5 + 9, v / (s * 3.6), salt + 1) * s * 0.7; return [mid[0] + c * v - n * q, mid[1] + n * v + c * q]; };
    const shade = [[], [], []], many = Math.ceil(far / w) + 3;
    out.ground(color.ground);
    for (let u = -many; u < many; u++) {
      let v = -far - rnd() * w * 2, dome = 0, lean = 0;
      while (v < far) {
        const long = w * rnd.between(0.9, 2.3), next = rnd() < 0.24 ? w * 0.75 : 0, tip = rnd.between(-0.3, 0.3) * w;
        const start = (f) => v + lean * (f - 0.5) - dome * Math.sqrt(Math.max(0, 1 - (2 * f - 1) ** 2)), end = (f) => v + long + tip * (f - 0.5);
        const steps = dome ? 8 : 3, sides = 4, strip = (f0, f1, g0, g1) => [
          ...Array.from({ length: steps + 1 }, (_, i) => { const f = lerp(f0, f1, i / steps); return put(u + f, lerp(start(f), end(f), g0)); }),
          ...Array.from({ length: sides - 1 }, (_, i) => put(u + f1, lerp(start(f1), end(f1), lerp(g0, g1, (i + 1) / sides)))),
          ...Array.from({ length: 4 }, (_, i) => { const f = lerp(f1, f0, i / 3); return put(u + f, lerp(start(f), end(f), g1)); }),
          ...Array.from({ length: sides - 1 }, (_, i) => put(u + f0, lerp(start(f0), end(f0), lerp(g1, g0, (i + 1) / sides)))),
        ];
        const [x, y] = put(u + 0.5, v + long / 2);
        if ([[0, 0], [1, 0], [0, 1], [1, 1], [0.5, 0.5]].some(([f, g]) => sample(D, ...put(u + f, v + long * g)) > 0)) {
          const skin = color({ x, y, r: w * 0.62, parity: (u + Math.round(v / w)) & 1, depth: (sample(D, x, y) - rim) / (deep - rim) });
          out.paint([strip(0, 1, 0, 1)], skin);
          const edge = rnd() < 0.5, room = 1 - next / long;
          if (skin !== HATCH) shade.forEach((list, i) => { const by = [0.46, 0.3, 0.15][i]; list.push(edge ? strip(1 - by, 1, 0, room) : strip(0, 1, 0, by)); });
        }
        v += long; dome = next; lean = tip;
      }
    }
    for (const list of shade) out.paint(list, color.dark, { bare: true, alpha: 0.16 });
  },

  // Jagged stripes nested around a few centers. Wide arcs sweep across them, and the inks change at every arc.
  zebra(t) {
    const { s, color, out, rnd, box, rule } = t, area = ground(t), salt = Math.floor(rnd() * 999), far = reachOf(box), mid = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2];
    const hubs = scatter(t.D, Math.max(s * 7, far * 0.55), 8, rnd, box, 5), wide = s * 1.5;
    if (!hubs.length) hubs.push(t.peak);
    const stripes = area((x, y) => {
      const u = x + crooked(x / (s * 1.25), y / (s * 1.25), salt) * s * 0.75 + noise(x / (s * 4), y / (s * 4), salt + 1) * s * 1.6, v = y + crooked(x / (s * 1.25), y / (s * 1.25), salt + 2) * s * 0.75 + noise(x / (s * 4), y / (s * 4), salt + 3) * s * 1.6;
      let sum = 0; for (const h of hubs) sum += Math.exp(-dist(h, [u, v]) / (s * 1.4));
      return Math.sin((-Math.log(sum + 1e-30) * s * 1.4 * TAU) / wide / 1.25);
    });
    const a = rnd() * TAU, eye = [mid[0] + Math.cos(a) * far * 1.5, mid[1] + Math.sin(a) * far * 1.5], bands = clamp(Math.round(far / (s * 3)), 2, 5), step = (far * 1.7) / bands, from = far * 0.65;
    const all = tones(color, 5);
    for (let k = 0; k < bands; k++) {
      const [one, two] = rule === 'flip' ? [all[k % 2], all[1 - (k % 2)]] : [all[(k * 2) % 5], all[(k * 2 + 1) % 5]];
      const band = area((x, y) => (k ? (dist([x, y * 1.0], eye) + noise(x / (s * 9), y / (s * 9), salt + 5) * s * 2 - from - k * step) / 6 : 1));
      out.paint(spread(band), one, { width: 1.8 });
      out.paint(spread(area((x, y, i) => Math.min(stripes[i], band[i])), 0, 24), two, { width: 1.8 });
    }
  },

  // Swags that hang between sharp tips, thrown across each other from several sides. Every crossing makes a new piece.
  thorns(t) {
    const { D, deep, rim, s, color, out, rnd, box, rule } = t, a = heading(t), mid = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2], far = reachOf(box) + s * 3, lines = [];
    for (const side of [0, rnd.between(0.4, 0.75), -rnd.between(0.4, 0.75)]) for (let v = -far - s * 3 * rnd(); v < far + s * 4; v += s * rnd.between(3, 4.8)) {
      const tilt = a + side + rnd.between(-0.22, 0.22), c = Math.cos(tilt), n = Math.sin(tilt), base = [mid[0] - Math.sin(a + side) * v, mid[1] + Math.cos(a + side) * v], line = [];
      let u = -far * 1.2 - rnd() * s * 4, high = 0;
      while (u < far * 1.2) {
        const long = s * rnd.between(2.4, 6.4), sag = Math.min(s * 3, long * rnd.between(0.35, 0.8)), next = rnd.between(-0.9, 1.5) * s, lean = rnd.between(-0.3, 0.3), count = 14;
        for (let i = 0; i < count; i++) { const f = (1 - Math.cos((Math.PI * i) / count)) / 2, x = u + long * f + lean * long * f * (1 - f), y = lerp(high, next, f) - sag * Math.pow(4 * f * (1 - f), 1.05); line.push([base[0] + c * x + n * y, base[1] + n * x - c * y]); }
        u += long; high = next;
      }
      lines.push(line);
    }
    const inks = new Map();
    out.ground(color.paper);
    for (const { id, near, pts, area: size, parity } of pieces(lines)) {
      const [x, y] = heartOf(pts), d = sample(D, x, y);
      if (d <= 0 && !pts.some((p) => sample(D, ...p) > 0)) continue;
      let ink = rnd() < 0.1 ? color.paper : color({ x, y, r: Math.min(s * 1.6, Math.sqrt(size) * 0.7), parity, depth: (d - rim) / (deep - rim) });
      const taken = [...near].map((k) => inks.get(k));
      if (rule === 'neighbors' && taken.includes(ink)) ink = [...color.set, color.paper].find((c) => !taken.includes(c)) ?? ink;
      inks.set(id, ink);
      out.paint([pts], ink, { width: 1.9 });
    }
  },

  // Quick, thin triangles thrown over washes of color. Where they overlap, the ink changes.
  confetti(t) {
    const { D, deep, rim, s, color, out, rnd, box } = t, area = ground(t), salt = Math.floor(rnd() * 999), wash = tones(color, 3);
    out.ground(wash[0]);
    for (const [i, sign] of [[1, 1], [2, -1]]) out.paint(spread(area((x, y) => sign * (noise(x / (s * 5), y / (s * 5), salt) + noise(x / (s * 2.2), y / (s * 2.2), salt + 1) * 0.25) - 0.14)), wash[i], { bare: true });
    const cards = scatter(D, s * 1.75, 0, rnd, box, 1600).map((p) => {
      const turn = rnd() * TAU, long = s * rnd.between(1.1, 2.1), thin = long * rnd.between(0.3, 0.75), four = rnd() < 0.2;
      return (four ? [[-1, -0.6], [0.8, -1], [1, 0.5], [-0.7, 0.8]] : [[-1, -0.7], [1.15, rnd.between(-0.6, 0.6)], [-0.8, 0.9]]).map(([u, v]) => [p[0] + (Math.cos(turn) * u * long - Math.sin(turn) * v * thin), p[1] + (Math.sin(turn) * u * long + Math.cos(turn) * v * thin)]);
    });
    const near = nearby(cards.map((card) => Object.assign(middle(card), { card })), s * 3.2);
    // The pen runs a little past each corner.
    const strokes = cards.flatMap((q) => q.map((p, i) => { const b = q[(i + 1) % q.length], e = Math.min(0.12, 3.5 / dist(p, b)); return [[lerp(p[0], b[0], -e), lerp(p[1], b[1], -e)], [lerp(p[0], b[0], 1 + e), lerp(p[1], b[1], 1 + e)]]; }));
    for (const { pts, area: size } of pieces(strokes, 5)) {
      const h = heartOf(pts), deepness = near(...h).filter((q) => within(h, q.card)).length;
      if (!deepness) continue;
      const p = { x: h[0], y: h[1], r: Math.min(s, Math.sqrt(size) * 0.7), parity: deepness, depth: (sample(D, ...h) - rim) / (deep - rim) }, luck = rnd();
      if (deepness === 1 && luck < 0.34) continue; // the wash shows through
      out.paint([pts], deepness > 1 && luck < 0.3 ? color.dark : luck > 0.8 ? HATCH : color(p), { bare: true });
    }
    out.pen(strokes, 1.6);
  },

  // A bent grid. Some patches hold a dab of marker, some are ruled with a pen and some are striped.
  quilt(t) {
    const { D, deep, rim, s, color, out, rnd, box } = t, a = heading(t), c = Math.cos(a), n = Math.sin(a), mid = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2], far = reachOf(box) + s * 3, salt = Math.floor(rnd() * 999), U = s * 2.7, V = s * 1.55;
    const p = (i, j) => { const x = i * U, y = j * V, u = x + noise(x / (s * 9), y / (s * 7), salt) * s * 3 + Math.sin(y / (s * 6)) * s * 1.2, v = y + noise(x / (s * 8), y / (s * 8), salt + 1) * s * 2.6 + (x * x) / (far * 3.2); return [mid[0] + c * u - n * v, mid[1] + n * u + c * v]; };
    const [pale, soft] = tones(color, 5).slice(3), wide = Math.ceil(far / U) + 4, tall = Math.ceil(far / V) + 7, dabs = [];
    out.ground(color.paper);
    for (let i = -wide; i < wide; i++) for (let j = -tall; j < tall; j++) {
      const q = [p(i, j), p(i + 1, j), p(i + 1, j + 1), p(i, j + 1)], [x, y] = middle(q);
      if (![...q, [x, y]].some((o) => sample(D, ...o) > 0)) continue;
      const depth = (sample(D, x, y) - rim) / (deep - rim), odd = (i + j) & 1;
      if (odd && rnd() < 0.45) { out.paint([q], HATCH); continue; }
      if (odd) {
        out.paint([q], pale);
        const [e, f] = [[q[1][0] - q[0][0], q[1][1] - q[0][1]], [q[3][0] - q[0][0], q[3][1] - q[0][1]]], m = dist(e, f) || 1, nx = (e[0] - f[0]) / m, ny = (e[1] - f[1]) / m, side = signedArea(q), w = s * 0.27;
        const lo = Math.min(...q.map((o) => o[0] * nx + o[1] * ny)), hi = Math.max(...q.map((o) => o[0] * nx + o[1] * ny)), bars = [];
        if (Math.abs(side) > 8) for (let k = lo + w; k < hi; k += w * 2) { const bar = cut(cut(q, nx, ny, k + w), -nx, -ny, -k); if (bar.length > 2) bars.push(bar); }
        if (bars.length) out.paint(bars, soft, { bare: true });
        out.paint([q], 'none');
        continue;
      }
      const skin = color({ x, y, r: V * 0.9, parity: i & 1, depth });
      out.paint([q], skin);
      const core = skin !== HATCH && inset(q, s * 0.34);
      if (core) dabs.push([core, color({ x: x + 700, y, r: V * 0.6, parity: (i + 1) & 1, depth: depth + 0.3, avoid: skin })]);
    }
    for (const [core, ink] of dabs) if (ink !== HATCH) out.paint([core], ink, { bare: true, round: true });
  },

  // Two inks trade places at every line of a warped check, and a few pieces are banded like stockings.
  warp(t) {
    const { D, s, color, out, rnd, box, rule, deep, rim } = t, area = ground(t), a = heading(t) + 0.35, c = Math.cos(a), n = Math.sin(a), salt = Math.floor(rnd() * 999), w = s * 3.1;
    const f = area((x, y) => {
      const u = x * c + y * n, v = y * c - x * n;
      const p = u + noise(u / (s * 2.6), v / (s * 7), salt) * s * 2.4 + noise(x / (s * 9), y / (s * 9), salt + 1) * s * 4, q = v + noise(u / (s * 6.5), v / (s * 2.6), salt + 2) * s * 2.4 + noise(x / (s * 9), y / (s * 9), salt + 3) * s * 4;
      return Math.sin((p * Math.PI) / w) * Math.sin((q * Math.PI) / (w * 1.25));
    });
    const [one, two, three, four] = tones(color, 4);
    out.ground(one);
    out.paint(spread(f), two);
    if (rule === 'drift') { const level = lerp(rim, deep, 0.5), core = area((x, y, i) => (D[i] - level) / 9); out.paint(spread(core), three); out.paint(spread(area((x, y, i) => Math.min(f[i], core[i]))), four); }
    // Finds whole pieces, then bands some of them with arcs around a spot of their own.
    const seen = new Uint8Array(f.length), bands = new Float32Array(f.length).fill(-9), whole = new Float32Array(f.length).fill(-9), alt = new Float32Array(f.length).fill(-9);
    for (let i = 0; i < f.length; i++) {
      if (seen[i] || f[i] <= 0) continue;
      const list = [i]; seen[i] = 1;
      for (let k = 0; k < list.length; k++) for (const o of [1, -1, N, -N]) { const q = list[k] + o; if (f[q] > 0 && !seen[q]) { seen[q] = 1; list.push(q); } }
      const size = (list.length * STEP * STEP) / (s * s);
      if (size < 2 || size > 40 || rnd() > 0.42) continue;
      const p = [at(i % N), at(Math.floor(i / N))], turn = rnd() * TAU, eye = [p[0] + Math.cos(turn) * s * rnd.between(1, 5), p[1] + Math.sin(turn) * s * rnd.between(1, 5)], other = rnd() < 0.5;
      for (const k of new Set(list.flatMap((q) => [q, q + 1, q - 1, q + N, q - N, q + N + 1, q + N - 1, q - N + 1, q - N - 1]))) if (f[k] !== undefined && (seen[k] || f[k] <= 0)) { whole[k] = f[k]; (other ? alt : bands)[k] = Math.min(f[k] * 3, Math.sin((dist(eye, [at(k % N), at(Math.floor(k / N))]) * TAU) / (s * 0.95))); }
    }
    out.paint(spread(whole), color.paper, { width: 3 });
    out.paint(spread(bands, 0, 6), three === color.paper ? four : three, { width: 1.8 });
    out.paint(spread(alt, 0, 6), four === color.paper ? three : four, { width: 1.8 });
    out.paint(spread(whole), 'none', { width: 3 });
  },

  // Smooth pebbles, sliced open to show their rings, packed in black and white rays.
  geodes(t) {
    const { D, deep, rim, s, color, out, rnd, box } = t, gap = s * 3, pts = scatter(D, gap, 0, rnd, box, 900), rays = [], stones = [], seeds = [], shown = (list) => list.some((q) => sample(D, ...q) > 0);
    out.ground(color.paper);
    voronoi(pts, gap * 1.2).forEach((cell, i) => {
      const c = middle(cell), size = rnd.between(0.56, 0.74), count = 18, off = rnd() * TAU, wob = [rnd() * TAU, rnd() * TAU, rnd.between(0.04, 0.12)];
      if (cell.length < 3 || !shown([...cell, c])) return;
      const edge = (a) => { // how far the cell reaches in one direction
        const x = Math.cos(a), y = Math.sin(a);
        let r = gap * 2;
        cell.forEach((p, k) => { const q = cell[(k + 1) % cell.length], ex = q[0] - p[0], ey = q[1] - p[1], d = x * ey - y * ex; if (Math.abs(d) < 1e-9) return; const h = ((p[0] - c[0]) * ey - (p[1] - c[1]) * ex) / d, u = ((p[0] - c[0]) * y - (p[1] - c[1]) * x) / d; if (h > 0 && u >= -1e-6 && u <= 1 + 1e-6) r = Math.min(r, h); });
        return r;
      };
      const reach = Array.from({ length: count }, (_, k) => edge(off + (k / count) * TAU)), soft = reach.map((r, k) => (r * 2 + reach[(k + 1) % count] + reach[(k + count - 1) % count]) / 4);
      const skin = (a) => { const f = ((((a - off) / TAU) % 1) + 1) % 1 * count, k = Math.floor(f) % count; return Math.min(edge(a) * 0.86, lerp(soft[k], soft[(k + 1) % count], f - Math.floor(f)) * size * (1 + wob[2] * Math.sin(2 * a + wob[0]) + wob[2] * 0.6 * Math.sin(3 * a + wob[1]))); };
      const go = (a, r) => [c[0] + Math.cos(a) * r, c[1] + Math.sin(a) * r], round = soft.reduce((x, y) => x + y) / count;
      const spokes = clamp(2 * Math.round((round * TAU) / (s * 0.62) / 2), 10, 34);
      for (let k = 0; k < spokes; k += 2) { const a = off + ((k + rnd.between(-0.2, 0.2)) / spokes) * TAU, b = off + ((k + 1 + rnd.between(-0.2, 0.2)) / spokes) * TAU; rays.push([go(a, skin(a) * 0.9), go(a, edge(a)), go(b, edge(b)), go(b, skin(b) * 0.9)]); }
      const outline = Array.from({ length: 16 }, (_, k) => { const a = off + (k / 16) * TAU; return go(a, skin(a)); });
      stones.push([outline, c, round * size, i]);
      if (rnd() < 0.5) { const v = rnd.pick(cell), r = s * rnd.between(0.16, 0.3); seeds.push(Array.from({ length: 7 }, (_, k) => [v[0] + Math.cos((k / 7) * TAU) * r, v[1] + Math.sin((k / 7) * TAU) * r])); }
    });
    out.paint(rays, color.dark, { alpha: 0.62, bare: true });
    out.paint(rays, 'none', { width: 1.5 });
    const kernel = color.set[0];
    for (const [stone, [x, y], r, i] of stones) {
      let last = color({ x, y, r: r * 1.5, parity: i, depth: (sample(D, x, y) - rim) / (deep - rim), avoid: kernel });
      const drift = [rnd.between(-0.12, 0.12) * r, rnd.between(-0.12, 0.12) * r], shrink = (q) => stone.map((p) => [x + drift[0] + (p[0] - x) * q, y + drift[1] + (p[1] - y) * q]);
      out.paint([stone], last, { round: true });
      const layers = r > s * 0.75 ? (rnd() < 0.25 ? [0.68, 0.42] : [0.55]) : [];
      for (const q of layers) { last = color({ x: x + 900 * q, y, r: 3, parity: i + 1, depth: 1 - q, avoid: last }); out.paint([shrink(q)], last, { round: true }); }
      out.paint([shrink(layers.length ? layers.at(-1) * 0.42 : 0.36)], last === kernel ? color.set[1] : kernel, { round: true });
    }
    if (seeds.length) out.paint(seeds, kernel, { round: true });
  },

  // A crooked plateau whose ink changes from ledge to ledge. Its gorges are paved with bricks in two colors.
  canyon(t) {
    const { D, s, color, out, rnd, box } = t, area = ground(t), salt = Math.floor(rnd() * 999), a = heading(t) + 1.2, c = Math.cos(a), n = Math.sin(a), mid = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2], far = reachOf(box);
    const base = waves(rnd, s * 3.9, 22, 1.35, a), jag = (x, y, k) => crooked(x / (s * 0.95), y / (s * 0.95), salt + k) * s * 0.5;
    const land = area((x, y) => base(x + jag(x, y, 0), y + jag(x, y, 1))), [brick, clay, ...ledges] = tones(color, 5);
    const row = s * 2.6, brickwork = area((x, y) => { const u = (x - mid[0]) * c + (y - mid[1]) * n + noise(x / (s * 5), y / (s * 5), salt + 2) * s * 1.6, v = (y - mid[1]) * c - (x - mid[0]) * n + noise(x / (s * 5), y / (s * 5), salt + 3) * s * 1.6; return Math.sin((u * Math.PI) / (s * 1.25) + (Math.floor(v / row) & 1 ? Math.PI : 0)); });
    out.ground(clay);
    out.paint(spread(brickwork), brick, { width: 1.8 });
    const count = clamp(Math.round(far / (s * 3)), 2, 5), step = (far * 2) / count;
    for (let k = 0; k < count; k++) {
      const ledge = area((x, y, i) => Math.min(land[i] + 0.08, k ? ((x - mid[0]) * c + (y - mid[1]) * n + noise(x / (s * 4), y / (s * 4), salt + 7) * s * 2.4 + far - k * step) / 9 : 9));
      out.paint(spread(ledge, 0, 24), ledges[k % 3], { width: 2 });
    }
    // Pools on the plateau and stones in the gorges, some with a dot.
    const pools = [...spread(land, 1.25, 12), ...spread(land.map((v) => (v === -9 ? -9 : -v)), 1.35, 12)].filter((l) => l.area > 0);
    pools.forEach((l, i) => {
      const m = middle(l), ink = color({ x: m[0], y: m[1], r: s, parity: i, depth: sample(D, ...m) / t.deep });
      out.paint([l], ink, { width: 1.8 });
      if (l.area > s * s * 0.3 && ink !== HATCH) out.paint([l.filter((_, k) => k % 3 === 0).map((p) => [lerp(m[0], p[0], 0.32), lerp(m[1], p[1], 0.32)])], ink === clay ? brick : clay, { round: true });
    });
  },
};
