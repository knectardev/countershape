// Grows a fill out of a player's sketch. The sketch is never stamped on a grid: it is planted once at the heart
// of the territory and spreads from there, bent and resized each time, and the space left over ripples inward
// from every stroke and from the rim until the ripples meet.
import { N, PAD, STEP, TAU, at, clamp, dist, loops, makeField, middle, noise, resample, rowsOf, sample, simplify, slope } from './field.js';
import { DOTS, PENS, inside, pairs, strokePath } from './texture.js';

const GOLDEN = Math.PI * (3 - Math.sqrt(5));

// The sketch around its own middle, with its farthest point at distance 1. `tips` are where it can sprout.
function study(strokes) {
  const raw = strokes.map((s) => ({ ...s, pts: pairs(s.at) })), all = raw.flatMap((s) => s.pts);
  const [x0, y0, x1, y1] = [0, 1].flatMap((q) => [Math.min(...all.map((p) => p[q])), Math.max(...all.map((p) => p[q]))]).map((_, i, b) => b[[0, 2, 1, 3][i]]);
  const c = [(x0 + x1) / 2, (y0 + y1) / 2], unit = Math.max(30, ...all.map((p) => dist(p, c))), local = (p) => [(p[0] - c[0]) / unit, (p[1] - c[1]) / unit];
  const parts = raw.map(({ kind, pen, pts }) => ({ kind, pen, pts: (kind === 'dot' ? pts : resample(pts, 9, kind === 'shape')).map(local) }));
  const ends = parts.flatMap(({ kind, pts }) => (kind === 'line' ? [pts[0], pts.at(-1)] : [pts.reduce((a, b) => (Math.hypot(...b) > Math.hypot(...a) ? b : a))])).sort((a, b) => Math.hypot(...b) - Math.hypot(...a));
  const tips = [];
  for (const e of ends) if (tips.length < 5 && Math.hypot(...e) > 0.3 && tips.every((t) => dist(t, e) > 0.6)) tips.push(e);
  return { parts, unit, tips: tips.length > 1 ? tips : [...tips, [-0.8, -0.5], [0.8, -0.5]] };
}

// Four ways to spread. Each returns the plants: where, how large, and which way up.
function spread(way, { D, deep, rim, s, rnd, box, peak, limit }, tips) {
  const plants = [], least = s * 1.5, most = Math.max(least, Math.min(s * 5, deep * 0.95)), lean = rnd() * TAU;
  const uphill = (x, y) => { const g = slope(D, x, y, 8); return g && g[2] > 0.5 ? Math.atan2(g[1], g[0]) + Math.PI / 2 : lean + rnd.between(-0.5, 0.5); };
  const free = (x, y, r, tight = 1) => plants.length < limit && sample(D, x, y) > rim + r * 0.45 && plants.every((q) => dist([x, y], [q.x, q.y]) > (r + q.r) * tight);
  const plant = (x, y, r, a = uphill(x, y)) => { const p = { x, y, r, a }; plants.push(p); return p; };
  const scatter = (r, tries, tight) => { for (let k = 0; k < tries; k++) { const x = rnd.between(box[0], box[2]), y = rnd.between(box[1], box[3]); if (free(x, y, r, tight)) plant(x, y, r); } };
  const fill = (from, tight) => { for (let r = from; r > least * 0.75; r *= 0.8) scatter(r, 260, tight); };

  if (way === 1) { // sprouts: every loose end grows a smaller sketch
    const queue = [plant(...peak, most * 0.8, lean)];
    const sprout = () => {
      for (let p; (p = queue.shift());) for (const [u, v] of tips) {
        const r = Math.max(least * 0.8, p.r * 0.78), out = Math.atan2(v, u) + p.a, far = Math.hypot(u, v) * p.r + r * 0.8;
        const x = p.x + Math.cos(out) * far, y = p.y + Math.sin(out) * far;
        if (free(x, y, r, 0.8)) queue.push(plant(x, y, r, out + Math.PI / 2));
      }
    };
    sprout();
    for (let k = 0; k < 400; k++) { const r = most * 0.6, x = rnd.between(box[0], box[2]), y = rnd.between(box[1], box[3]); if (free(x, y, r)) { queue.push(plant(x, y, r)); sprout(); } }
    fill(least * 1.2, 0.95);
  } else if (way === 2) { // a sunflower: around the heart, larger the farther out
    const far = Math.max(...[[0, 1], [2, 1], [0, 3], [2, 3]].map(([i, j]) => dist(peak, [box[i], box[j]])));
    for (let n = 0, d = 0; d < far && plants.length < limit; n++) {
      const r = least * (0.75 + 1.1 * Math.min(1, d / (s * 14))), a = n * GOLDEN + lean, x = peak[0] + Math.cos(a) * d, y = peak[1] + Math.sin(a) * d;
      if (sample(D, x, y) > rim + r * 0.3) plant(x, y, r, a + Math.PI / 2);
      d = n ? d + (r * r * 0.8) / Math.max(d, r) : r * 1.6;
    }
    fill(least * 1.5, 1); // the arms that the spiral missed
  } else if (way === 3) { // an echo: few and large, the rest is ripples
    plant(...peak, Math.max(least, deep * 0.9));
    scatter(Math.max(least, deep * 0.75), 500, 1.15);
    scatter(Math.max(least, deep * 0.5), 500, 1.2);
  } else { // a colony: one large, then smaller and smaller wherever there is room
    plant(...peak, most);
    fill(most * 0.8, 1);
  }
  return plants;
}

// How far every point is from the nearest stroke (points hand their nearest piece on to their neighbors).
function nearness(pieces, box, rows) {
  const d = new Float32Array(N * rows).fill(1e4), who = new Int32Array(N * rows).fill(-1);
  const [x0, y0, x1, y1] = box.map((v, i) => clamp(Math.round((v + PAD) / STEP) + (i < 2 ? -2 : 2), 1, (i % 2 ? rows : N) - 2));
  const measure = (k, i, j, n) => {
    const [ax, ay, dx, dy, m, r] = pieces[n], x = at(i) - ax, y = at(j) - ay, t = m ? clamp((x * dx + y * dy) / m, 0, 1) : 0, v = Math.sqrt((x - dx * t) ** 2 + (y - dy * t) ** 2) - r;
    if (v < d[k]) { d[k] = v; who[k] = n; }
  };
  pieces.forEach(([ax, ay, dx, dy, m], n) => {
    const steps = Math.ceil(Math.sqrt(m) / STEP) || 1;
    for (let q = 0; q <= steps; q++) {
      const i = Math.floor((ax + (dx * q) / steps + PAD) / STEP), j = Math.floor((ay + (dy * q) / steps + PAD) / STEP);
      for (let b = j; b < j + 2; b++) for (let a = i; a < i + 2; a++) if (a >= x0 && a <= x1 && b >= y0 && b <= y1) measure(b * N + a, a, b, n);
    }
  });
  for (let round = 0; round < 2; round++) for (const dir of [1, -1]) {
    for (let j = dir > 0 ? y0 : y1; j >= y0 && j <= y1; j += dir) for (const side of [1, -1]) for (let i = side > 0 ? x0 : x1; i >= x0 && i <= x1; i += side) {
      const k = j * N + i;
      for (const q of [k - side, k - dir * N, k - dir * N - side]) if (who[q] >= 0 && who[q] !== who[k]) measure(k, i, j, who[q]);
    }
  }
  return d;
}

export function growSketch({ D, deep, rim, box, peak }, { texture, fill, s, color, ink, dark, out, rnd }) {
  const { parts, unit, tips } = study(texture.strokes), way = fill.roll % 4, f = (n) => String(Math.round(n * 10) / 10);
  const placed = [], pieces = [];
  // A dense sketch spreads fewer times, which keeps the drawing quick to grow and to load.
  const limit = clamp(Math.floor(7000 / parts.reduce((sum, p) => sum + p.pts.length, 0)), 6, 100);
  spread(way, { D, deep, rim, s, rnd, box, peak, limit }, tips).forEach((p, n) => {
    // No two are alike: each one twists, stretches and wavers a little differently.
    const twist = rnd.between(-0.55, 0.55), wide = rnd.between(0.86, 1.14), flip = rnd() < 0.5 && n ? -1 : 1, salt = Math.floor(rnd() * 1e6), sway = n ? 0.2 : 0.1;
    const pose = ([u, v]) => {
      const x = (u + noise(u * 1.3, v * 1.3, salt) * sway) * wide * flip, y = (v + noise(u * 1.3, v * 1.3, salt + 1) * sway) / wide, a = p.a + twist * Math.hypot(u, v);
      return [p.x + (x * Math.cos(a) - y * Math.sin(a)) * p.r, p.y + (x * Math.sin(a) + y * Math.cos(a)) * p.r];
    };
    const k = p.r / unit;
    parts.forEach(({ kind, pen, pts }, i) => {
      const line = pts.map(pose), r = kind === 'dot' ? Math.max(2, DOTS[pen - 1] * k) : Math.max(1.2, PENS[pen - 1] * k) / 2;
      if (!line.some((q) => sample(D, ...q) > 0)) return;
      const c = middle(line), size = kind === 'dot' ? r : Math.max(4, line.reduce((sum, q) => sum + dist(q, c), 0) / line.length);
      placed.push({ kind, line, r, c, size, parity: n + i });
      line.forEach((a, j) => {
        const b = line[j + 1] ?? (kind === 'line' && line.length > 1 ? null : line[0]);
        if (b) { const dx = b[0] - a[0], dy = b[1] - a[1]; pieces.push([a[0], a[1], dx, dy, dx * dx + dy * dy, r]); }
      });
    });
  });

  let html = '';
  const deepness = (c) => clamp(sample(D, ...c) / deep, 0, 1);
  // A dark patch right beside a stroke would swallow it, so those pick another color.
  const lit = (piece) => { let skin; for (let go = 0; go < 6; go++) { skin = color(piece); if (skin !== dark && skin !== piece.avoid) return skin; } return skin === dark ? color.paper : skin; };
  // Closed shapes take a color first; the ripples inside them lie on top.
  const beds = [];
  for (const part of placed) if (part.kind === 'shape') {
    const under = beds.findLast((b) => inside(part.c, b.line))?.skin ?? color.ground;
    const skin = lit({ x: part.c[0], y: part.c[1], r: part.size, parity: part.parity & 1, depth: deepness(part.c), avoid: under });
    beds.push({ line: part.line, skin });
    html += `<path fill="${ink(skin)}" stroke="none" d="${path(part)}"/>`;
  }

  // The ripples: what is left between the strokes and the rim, in rings that close in on themselves.
  const near = nearness(pieces, box, rowsOf(D));
  const field = makeField((x, y, i) => (D[i] <= 0 ? -9 : Math.min(near[i], D[i] - rim) + noise(x / 30, y / 30, 5) * s * 0.07), box, rowsOf(D));
  let outer = beds.map(({ line, skin }) => ({ line, skin, bounds: around(line) }));
  for (let level = s * 0.24, k = 0; level < deep; level += s * (k % 3 === 1 ? 0.34 : 0.5), k++) {
    const rings = loops(field, level, k ? 16 : 26);
    if (!rings.length) break;
    const next = [];
    for (const ring of rings) if (ring.area > 0) {
      const c = middle(ring), bounds = around(ring), q = ring[0], under = outer.findLast((o) => q[0] >= o.bounds[0] && q[0] <= o.bounds[2] && q[1] >= o.bounds[1] && q[1] <= o.bounds[3] && inside(q, o.line))?.skin ?? color.ground;
      const skin = (k ? color : lit)({ x: c[0] + k * 200, y: c[1], r: clamp(Math.sqrt(ring.area) * 0.7, 5, 60), parity: k, depth: clamp(deepness(c) + k * 0.12, 0, 1), avoid: under });
      next.push({ line: ring, skin, bounds });
      // A ring around a stroke has holes: they are cut out of it, so that what they hold stays visible.
      const holes = rings.filter((h) => h.area < 0 && h[0][0] >= bounds[0] && h[0][0] <= bounds[2] && h[0][1] >= bounds[1] && h[0][1] <= bounds[3] && inside(h[0], ring));
      html += out.pool([ring, ...holes], skin);
    }
    outer = k ? next : [...outer, ...next];
  }

  // The strokes themselves, on top of everything.
  let ends = '';
  const lines = new Map();
  for (const part of placed) {
    if (part.kind === 'dot') {
      const skin = color({ x: part.c[0], y: part.c[1], r: part.r, parity: part.parity & 1, depth: deepness(part.c), avoid: color.ground });
      ends += `<path fill="${ink(skin)}" d="${path(part)}"/>`;
    } else { const w = f(part.r * 2); lines.set(w, (lines.get(w) ?? '') + path(part)); }
  }
  for (const [w, d] of lines) html += `<path fill="none" stroke-width="${w}" d="${d}"/>`;
  return html + ends;
}

const around = (line) => line.reduce(([a, b, c, d], [x, y]) => [Math.min(a, x), Math.min(b, y), Math.max(c, x), Math.max(d, y)], [1e4, 1e4, -1e4, -1e4]);
function path({ kind, line, r }) {
  if (kind === 'dot') { const [x, y] = line[0], g = (n) => String(Math.round(n * 10) / 10); return `M${g(x - r)} ${g(y)}a${g(r)} ${g(r)} 0 1 0 ${g(2 * r)} 0a${g(r)} ${g(r)} 0 1 0 ${g(-2 * r)} 0Z`; }
  const kept = simplify(line, 0.35);
  return strokePath({ kind, pen: 1, at: (kept.length < 3 ? line : kept).flat() });
}
