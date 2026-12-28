// Textures that the machine invents. A turn keeps only a number; the same number always grows the same recipe:
// a way of building (`BUILDS`), how the page is bent under it, and what is drawn inside each piece.
import { HATCH } from './color.js';
import { TAU, clamp, dist, loops, middle, noise, random, sample } from './field.js';
import { ground } from './sketchbook.js';

export const SEEDS = 1e6; // how many textures there are to find
const wrap = (i, n) => ((i % n) + n) % n;
// A repeatable number from 0 to 1 for a cell.
const toss = (i, j, salt) => { let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(salt + 1, 1274126177); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

export function recipe(seed) {
  const r = random(`machine:${seed}`), build = r.pick(Object.keys(BUILDS));
  return { build, bend: r.pick([0, 0, 0.5, 1]), ...BUILDS[build].plan(r) };
}

export function growMachine(t, { seed }) {
  const plan = recipe(seed), { peak, box, D, deep, rim } = t;
  const reach = Math.max(...[[0, 1], [2, 1], [0, 3], [2, 3]].map(([i, j]) => dist(peak, [box[i], box[j]]))) + 12;
  const paint = (list, look) => { const [x, y] = look.at ?? middle(list[0]); t.out.paint(list, look.c ?? t.color({ x, y, depth: clamp((sample(D, x, y) - rim) / (deep - rim || 1), 0, 1), ...look }), { width: look.width, round: look.round }); };
  const near = ([x, y], r) => x > box[0] - r && x < box[2] + r && y > box[1] - r && y < box[3] + r && sample(D, x, y) > -r;
  t.out.ground(t.color.ground);
  // The sparse rule leaves paper on paper. In every other one a piece differs from what it lies on.
  const unlike = (c) => (t.rule === 'sparse' ? undefined : c);
  BUILDS[plan.build].grow({ ...t, unlike, plan, reach, paint, near, turn: t.rnd() * TAU, salt: Math.floor(t.rnd() * 9999) });
}

// ---------- the page under a texture ----------
// From the page to the texture: where a spot lies, measured in cells.
function unbend({ peak, plan, turn, salt }, size) {
  const c = Math.cos(turn), s = Math.sin(turn), wide = size * 5, push = plan.bend * size * 1.1;
  return (x, y) => {
    x -= peak[0]; y -= peak[1];
    const a = x + noise(x / wide, y / wide, salt) * push, b = y + noise(x / wide, y / wide, salt + 1) * push;
    let u = (a * c + b * s) / size, v = (b * c - a * s) / size;
    if (plan.fold) { // mirrors around the heart, like a kaleidoscope
      const wedge = TAU / plan.fold, r = Math.sqrt(u * u + v * v), q = Math.abs(wrap(Math.atan2(v, u), wedge) - wedge / 2);
      u = r * Math.cos(q); v = r * Math.sin(q);
    }
    if (plan.wind) { // rings around the heart, with cells that widen as they go out
      const r = Math.sqrt(u * u + v * v), around = plan.wind;
      v = (Math.atan2(v, u) / TAU + 0.5) * around; u = (Math.log(r + 0.8) * around) / TAU;
    }
    return [u, v];
  };
}
// From the texture to the page, for textures that are built out of corners.
function bend({ peak, plan, turn, salt }, size) {
  const c = Math.cos(turn), s = Math.sin(turn), wide = size * 9, push = plan.bend * size * 2;
  return ([u, v]) => {
    let x = u * size, y = v * size;
    if (plan.wind) { const q = (u / plan.wind) * TAU, r = (v + 0.6) * size; x = Math.cos(q) * r; y = Math.sin(q) * r; }
    [x, y] = [x * c - y * s, x * s + y * c];
    return [peak[0] + x + noise(x / wide, y / wide, salt) * push, peak[1] + y + noise(x / wide, y / wide, salt + 1) * push];
  };
}

// Paints everything between the heights of a field, the widest pieces first, so that small ones lie on top.
function terraces({ paint, color, D, deep, unlike }, field, levels, { least = 26, width } = {}) {
  const all = levels.flatMap((level, k) => loops(field, level, least).map((l) => ({ l, k: l.area > 0 ? k + 1 : k, size: Math.abs(l.area) }))).sort((a, b) => b.size - a.size);
  let last;
  for (const { l, k, size } of all) {
    const at = middle(l), look = { at, r: Math.sqrt(size) * 0.62, parity: k, width };
    last = color({ x: at[0], y: at[1], depth: clamp(sample(D, ...at) / (deep || 1), 0, 1), avoid: k === 1 ? unlike(color.ground) : last, ...look });
    paint([l], { ...look, c: last });
  }
}

// ---------- textures built out of square cells ----------
// Every patch of cells that hold the same number, as outlines on the page. `ring` joins the left side to the right.
function patches(value, [w, h], ring) {
  const id = new Int32Array(w * h).fill(-1), out = [], get = (i, j) => (j < 0 || j >= h || (!ring && (i < 0 || i >= w)) ? -1 : id[j * w + wrap(i, w)]);
  for (let first = 0; first < w * h; first++) {
    const v = value[first];
    if (id[first] !== -1 || v < 0) continue;
    const cells = [first], me = out.length;
    id[first] = me;
    for (let k = 0; k < cells.length; k++) {
      const i = cells[k] % w, j = (cells[k] - i) / w;
      for (const [a, b] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) {
        if (b < 0 || b >= h || (!ring && (a < 0 || a >= w))) continue;
        const q = b * w + wrap(a, w);
        if (id[q] === -1 && value[q] === v) { id[q] = me; cells.push(q); }
      }
    }
    out.push({ v, cells });
  }
  return out.map(({ v, cells }, me) => {
    const ways = new Map(), add = (a, b, c, d) => { const key = `${ring ? wrap(a, w) : a},${b}`; if (!ways.has(key)) ways.set(key, []); ways.get(key).push([c - a, d - b]); };
    for (const q of cells) {
      const i = q % w, j = (q - i) / w;
      if (get(i, j - 1) !== me) add(i, j, i + 1, j);
      if (get(i + 1, j) !== me) add(i + 1, j, i + 1, j + 1);
      if (get(i, j + 1) !== me) add(i + 1, j + 1, i, j + 1);
      if (get(i - 1, j) !== me) add(i, j + 1, i, j);
    }
    const rings = [];
    for (const [key, list] of ways) while (list.length) {
      let [x, y] = key.split(',').map(Number), step = list.pop();
      const pts = [];
      for (;;) {
        pts.push([x, y], [x + step[0] / 2, y + step[1] / 2]);
        x += step[0]; y += step[1];
        const next = ways.get(`${ring ? wrap(x, w) : x},${y}`);
        if (!next?.length) break;
        // Where two corners touch, the outline stays with its own cell.
        const turn = next.findIndex(([a, b]) => step[0] * b - step[1] * a > 0);
        step = next.splice(Math.max(0, turn), 1)[0];
      }
      rings.push(pts);
    }
    return { v, cells, rings };
  });
}

function cells(t, value, { size, w, h, ring }) {
  const { plan, paint, near, color, unlike } = t, place = bend({ ...t, plan: { ...plan, wind: ring && w } }, size), mid = ring ? [0, 0] : [w / 2, h / 2], put = (p) => place([p[0] - mid[0], p[1] - mid[1]]);
  let last;
  for (const { v, cells: mine, rings } of patches(value, [w, h], ring)) {
    const spots = mine.map((q) => put([(q % w) + 0.5, Math.floor(q / w) + 0.5]));
    if (!spots.some((p) => near(p, size * 1.5))) continue;
    // The color rule looks at the cell nearest to the middle, which is surely inside.
    const m = middle(spots), at = spots.reduce((a, b) => (dist(b, m) < dist(a, m) ? b : a));
    if (v === 0 && !plan.both) continue;
    const list = rings.map((r) => r.map(put)), look = { at, r: Math.sqrt(mine.length) * size * 0.55, parity: v, c: color({ x: at[0], y: at[1], r: Math.sqrt(mine.length) * size * 0.55, parity: v, depth: clamp(sample(t.D, ...at) / (t.deep || 1), 0, 1), avoid: unlike(plan.both ? last : color.ground) }) };
    last = look.c;
    paint(list, look);
    if (plan.eye && mine.length < 3) for (const p of spots) paint([circle(p, size * 0.2, 5)], { at: p, r: 1, c: last === color.dark ? color.paper : color.dark, round: true, width: 1 });
  }
}
const circle = ([x, y], r, n) => Array.from({ length: n }, (_, i) => [x + Math.cos((i / n) * TAU) * r, y + Math.sin((i / n) * TAU) * r]);
// How many cells it takes to cover the shape, wide or around.
const cover = ({ plan, reach }, size) => { const n = Math.ceil(reach / size) + 2; return plan.wind ? { size, w: Math.max(12, Math.round((TAU * reach * 0.42) / size / 2) * 2), h: n, ring: true } : { size, w: 2 * n, h: 2 * n, ring: false }; };

// ---------- ways of building ----------
const RULES = [18, 22, 30, 45, 60, 73, 90, 105, 110, 122, 126, 146, 150, 182]; // the ones that keep surprising
const BUILDS = {
  // Waves that cross. Where they agree they pile up into terraces.
  ripples: {
    plan: (r) => ({ kind: r.pick(['stars', 'stars', 'springs', 'braid']), ways: r.pick([3, 4, 5, 5, 7]), fold: r.pick([0, 0, 0, 3, 4, 5, 6, 8]), levels: r.pick([[0.1], [-0.25, 0.45], [-0.3, 0.2, 0.75], [0, 0.6]]), lean: r.between(0.5, 2) }),
    grow(t) {
      const { plan, s, rnd } = t, size = s * 4.4, spot = unbend(t, size), area = ground(t);
      const phase = Array.from({ length: 8 }, () => (plan.fold ? 0 : rnd() * TAU)), springs = Array.from({ length: 3 }, () => [rnd.between(-5, 5), rnd.between(-5, 5)]);
      const height = {
        stars: (u, v) => { let sum = 0; for (let k = 0; k < plan.ways; k++) { const a = (k / plan.ways) * (plan.ways % 2 ? TAU : TAU / 2); sum += Math.cos((u * Math.cos(a) + v * Math.sin(a)) * TAU + phase[k]); } return sum / Math.sqrt(plan.ways); },
        springs: (u, v) => { let sum = 0; for (const [a, b] of springs) sum += Math.cos(Math.sqrt((u - a) ** 2 + (v - b) ** 2) * TAU); return sum / 1.6; },
        braid: (u, v) => Math.cos(u * TAU + 1.3 * plan.lean * Math.sin(v * 2.4 + phase[0])) + 0.55 * Math.cos(v * 4.4 + 1.6 * Math.sin(u * TAU * 0.5 + phase[1])),
      }[plan.kind];
      terraces(t, area((x, y) => height(...spot(x, y))), plan.levels);
    },
  },
  // Square tiles with two bows each. Turned at random they join into loops and roads.
  knots: {
    plan: (r) => ({ bow: r.pick(['round', 'round', 'straight', 'double']), wind: r.pick([0, 0, 1]), order: r.pick(['toss', 'toss', 'rows', 'blocks']), lines: r.pick([1, 2, 2]), half: r.between(0.13, 0.24) }),
    grow(t) {
      const { plan, s, reach, rnd, salt } = t, size = s * (plan.bow === 'double' ? 5.2 : 3.7), area = ground(t);
      const around = plan.wind && plan.bow !== 'straight' && Math.max(10, Math.round((TAU * reach * 0.5) / size / 2) * 2), spot = unbend({ ...t, plan: { ...plan, wind: around } }, size), beat = Math.floor(rnd() * 5) + 2;
      const turned = { toss: (i, j) => toss(i, j, salt) < 0.5, rows: (i, j) => wrap(i * j + j, beat + 1) < beat / 2, blocks: (i, j) => ((i >> 1) + (j >> 1) + (i & j)) & 1 }[plan.order];
      const height = (x, y) => {
        const [u, v] = spot(x, y), i = Math.floor(u), j = Math.floor(v), b = v - j;
        let a = u - i;
        if (turned(i, around ? wrap(j, around) : j)) a = 1 - a;
        if (plan.bow === 'straight') return plan.half - Math.abs(Math.abs(a - b) > 0.5 ? 1 - Math.abs(a - b) - 0.5 : Math.abs(a - b) - 0.5) * 0.9;
        const r = Math.min(Math.sqrt(a * a + b * b), Math.sqrt((1 - a) ** 2 + (1 - b) ** 2));
        return plan.bow === 'double' ? 0.125 - Math.abs(Math.abs(r - 0.5) - 0.25) : plan.half - Math.abs(r - 0.5);
      };
      const top = plan.bow === 'double' ? 0.125 : plan.half;
      terraces(t, area(height), [0, top * 0.55].slice(0, plan.lines).sort((a, b) => a - b));
    },
  },
  // One row of cells decides the next, by a rule of eight answers.
  loom: {
    plan: (r) => ({ rule: r.pick(RULES), wind: r.pick([0, 0, 1, 1]), start: r.pick(['some', 'beat']), beat: r.pick([5, 6, 7, 8, 9]), both: r.pick([0, 0, 1]), eye: r.pick([0, 0, 1]) }),
    grow(t) {
      const { plan, s, rnd } = t, grid = cover(t, s * 1.25), { w, h, ring } = grid, half = ring ? 0 : h >> 1, value = new Int8Array(w * h), shift = ring ? 0 : (w >> 1) % plan.beat;
      const sow = (often) => Uint8Array.from({ length: w }, () => (rnd() < often ? 1 : 0));
      let row = plan.start === 'some' ? sow(0.4) : Uint8Array.from({ length: w }, (_, i) => (wrap(i - shift, plan.beat) === 0 ? 1 : 0));
      for (let j = half - 4; j < h; j++) { // the first rows are still bare, so they stay out
        if (j >= half) value.set(row, j * w); if (j >= half && !ring && 2 * half - j - 1 >= 0) value.set(row, (2 * half - j - 1) * w);
        row = row.map((c, i) => (plan.rule >> (row[wrap(i - 1, w)] * 4 + c * 2 + row[(i + 1) % w])) & 1);
        const live = row.reduce((sum, c) => sum + c, 0) / w;
        if (live < 0.08 || live > 0.92) row = sow(0.3); // it is dying out, so it starts again
      }
      cells(t, value, grid);
    },
  },
  // Sums on graph paper: the number of a cell comes from its place alone.
  sums: {
    plan: (r) => ({ sum: r.pick(['xor', 'times', 'squares', 'stitch', 'stitch']), by: r.pick([3, 4, 5, 6, 7]), wind: r.pick([0, 0, 0, 1]), both: r.pick([0, 1, 1, 1]), eye: r.pick([0, 0, 1]) }),
    grow(t) {
      const { plan, s, rnd } = t, grid = cover(t, s * 1.45), { w, h, ring } = grid, value = new Int8Array(w * h), a = Math.floor(rnd() * 32), b = Math.floor(rnd() * 32);
      const left = Array.from({ length: w }, () => (rnd() < 0.5 ? 1 : 0)), up = Array.from({ length: h }, () => (rnd() < 0.5 ? 1 : 0));
      for (let i = 1; i < w; i++) left[i] ^= left[i - 1];
      for (let j = 1; j < h; j++) up[j] ^= up[j - 1];
      const sum = { xor: (i, j) => ((i ^ j) % plan.by < plan.by / 2 ? 1 : 0), times: (i, j) => ((i * j) % plan.by < plan.by / 2 ? 1 : 0), squares: (i, j) => ((i * i + j * j) % plan.by < plan.by / 2 ? 1 : 0), stitch: (i, j) => (i * j + left[wrap(i - a, w)] + up[wrap(j - b, h)]) & 1 }[plan.sum];
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) value[j * w + i] = sum((ring ? Math.min(i, w - i) : i) + a, j + b);
      cells(t, value, grid);
    },
  },
  // A sheet folded in half again and again, with something drawn on every leaf.
  quilt: {
    plan: (r) => ({ marks: r.shuffle(['nest', 'corner', 'bars', 'moon', 'cross']).slice(0, r.pick([1, 1, 2, 3])), slant: r.pick([0, 0.12, 0.22]), stop: r.between(0.1, 0.45), rings: r.pick([2, 3, 4]) }),
    grow(t) {
      const { plan, s, reach, rnd, paint, near, color } = t, place = bend(t, s), big = reach / s + 1, least = 4.2;
      const mix = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k], span = (a, b) => dist(a, b);
      const edge = (list) => list.flatMap((a, i) => { const b = list[(i + 1) % list.length], n = Math.max(1, Math.round(span(a, b) / 2.5)); return Array.from({ length: n }, (_, k) => place(mix(a, b, k / n))); });
      const leaf = (q) => {
        const m = middle(q), at = place(m), size = Math.min(span(q[0], q[1]), span(q[1], q[2])) * s;
        if (!near(at, Math.max(span(q[0], q[2]), span(q[1], q[3])) * s * 0.6)) return;
        let last, turn = 0;
        const put = (list) => { const p = place(middle(list)); last = color({ x: p[0], y: p[1], r: size * 0.5, parity: turn++, depth: clamp(sample(t.D, ...p) / (t.deep || 1), 0, 1), avoid: last }); paint([edge(list)], { at: p, c: last }); };
        const from = Math.floor(rnd() * 4), [a, b, c, d] = [0, 1, 2, 3].map((k) => q[(k + from) % 4]);
        put(q);
        ({
          nest: () => { for (let k = 1; k < plan.rings; k++) put(q.map((p) => mix(p, m, k / plan.rings))); },
          corner: () => { for (let k = plan.rings - 1; k > 0; k--) { const part = k / plan.rings; put([a, mix(a, b, part), mix(a, c, part), mix(a, d, part)]); } },
          bars: () => { const n = plan.rings * 2 - 1; for (let k = 1; k < n; k += 2) put([mix(a, b, k / n), mix(a, b, (k + 1) / n), mix(d, c, (k + 1) / n), mix(d, c, k / n)]); },
          moon: () => { for (let k = plan.rings - 1; k > 0; k--) { const part = k / plan.rings; put([a, ...Array.from({ length: 7 }, (_, i) => { const w = (i / 6) * (TAU / 4), x = Math.cos(w) * part, y = Math.sin(w) * part; return mix(mix(a, b, x), mix(d, c, x), y); })]); } },
          cross: () => { put([a, b, m]); last = undefined; put([c, d, m]); },
        })[plan.marks[Math.floor(rnd() * plan.marks.length)]]();
      };
      const fold = ([a, b, c, d], depth) => {
        const wide = Math.max(span(a, b), span(c, d)), tall = Math.max(span(b, c), span(d, a));
        if (Math.max(wide, tall) < least || (depth > 3 && Math.max(wide, tall) < least * 3 && rnd() < plan.stop)) return leaf([a, b, c, d]);
        const k = 0.5 + (rnd() - 0.5) * plan.slant * 2, l = 0.5 + (rnd() - 0.5) * plan.slant * 2;
        if (wide > tall) { const p = mix(a, b, k), q = mix(d, c, l); fold([a, p, q, d], depth + 1); fold([p, b, c, q], depth + 1); } else { const p = mix(a, d, k), q = mix(b, c, l); fold([a, b, q, p], depth + 1); fold([p, q, c, d], depth + 1); }
      };
      fold([[-big, -big], [big, -big], [big, big], [-big, big]], 0);
    },
  },
  // Rings around the heart, cut into arcs that never line up.
  orbits: {
    plan: (r) => ({ gaps: r.between(0, 0.45), inner: r.pick(['none', 'thin', 'beads', 'teeth']), thick: r.between(0.9, 1.7), beat: r.pick([0, 0, 3, 4, 6, 8]) }),
    grow(t) {
      const { plan, s, reach, rnd, paint, near, color, unlike, peak, turn, salt } = t, wide = s * 7;
      const put = (q, r) => { const x = Math.cos(q) * r, y = Math.sin(q) * r, push = plan.bend * s * 1.2; return [peak[0] + x + noise(x / wide, y / wide, salt) * push, peak[1] + y + noise(x / wide, y / wide, salt + 1) * push]; };
      const arc = (q0, q1, r0, r1) => { const n = Math.max(2, Math.ceil(((q1 - q0) * r1) / 14)), line = (r, k) => Array.from({ length: n + 1 }, (_, i) => put(q0 + (q1 - q0) * (k ? 1 - i / n : i / n), r)); return [...line(r1, 0), ...line(r0, 1)]; };
      let last;
      const pick = (at, r, parity) => (last = color({ x: at[0], y: at[1], r, parity, depth: clamp(sample(t.D, ...at) / (t.deep || 1), 0, 1), avoid: last ?? unlike(color.ground) }));
      paint([circle(peak, s * 0.9, 10)], { at: peak, c: pick(peak, s, 0), round: true });
      for (let r0 = s * 0.9, k = 1; r0 < reach; k++) {
        const r1 = r0 + s * plan.thick * rnd.between(0.7, 1.5), mid = (r0 + r1) / 2, start = turn + rnd() * TAU;
        const count = plan.beat ? plan.beat * Math.max(1, Math.round((TAU * mid) / (s * 6) / plan.beat)) : Math.max(2, Math.round((TAU * mid) / (s * rnd.between(3, 9))));
        let q = start;
        for (let i = 0; i < count; i++) {
          const q1 = plan.beat ? start + ((i + 1) / count) * TAU : i === count - 1 ? start + TAU : start + ((i + 0.5 + rnd() * 0.9) / count) * TAU, half = (q + q1) / 2, at = put(half, mid), long = (q1 - q) * mid;
          if (near(at, long * 0.6 + s) && rnd() >= plan.gaps) {
            const c = pick(at, Math.min(long, s * 4) * 0.5, i + k), other = c === color.dark || c === HATCH ? color.paper : color.dark;
            paint([arc(q, q1, r0, r1)], { at, c });
            if (plan.inner === 'thin' && r1 - r0 > s * 0.9 && long > s * 1.5) paint([arc(q + (s * 0.35) / mid, q1 - (s * 0.35) / mid, r0 + (r1 - r0) * 0.34, r1 - (r1 - r0) * 0.34)], { at, c: pick(at, s, i + k + 1) });
            if (plan.inner === 'beads' && (i + k) % 2) for (let n = Math.floor(long / (s * 1.3)), b = 0; b < n; b++) paint([circle(put(q + ((b + 0.5) / n) * (q1 - q), mid), (r1 - r0) * 0.24, 5)], { at, c: other, round: true, width: 1 });
            if (plan.inner === 'teeth' && (i + k) % 3 === 0) for (let n = Math.max(2, Math.floor(long / (s * 0.9))), b = 0; b < n; b += 2) paint([arc(q + (b / n) * (q1 - q), q + ((b + 1) / n) * (q1 - q), r0, r1)], { at, c: other, width: 1 });
          }
          q = q1;
        }
        r0 = r1;
      }
    },
  },
};
