// Moves every shape of a drawing as a creature of its own. Nothing ties it to its neighbors: it crawls, bumps into the
// others and into the frame, gives way there, and pulls itself back into shape. Lengths are in page units, times in seconds.
//
// A creature is a net of small squares that covers its shape. Each square wants to be as it was drawn, turned any way, and
// to keep its size. Where the outline of one creature gets inside another, both are pushed apart, and the squares give.
import { N, PAD, SIZE, STEP, at, clamp, dist, distance, heightOf, loops, resample, rowsOf } from './field.js';
import { stack } from './drawing.js';
import { hand } from './render.js';

export const CELL = 16; // the side of a square
const SPAN = CELL / STEP, HEM = 3, TAU = Math.PI * 2; // a shape at the edge of the page reaches a hair beyond it
const SLACK = 3; // neighbors are drawn a hair under each other, which is no collision
const BIN = 32, FAR = 96, PARTS = 5, ROUNDS = 6;
// Where a creature can be at all, for saving its moments as whole numbers.
const ROOM = 200;
export const pack = (x, y, height) => [(x + ROOM) / (SIZE + 2 * ROOM), (y + ROOM) / (height + 2 * ROOM)];
export const unpack = (x, y, height) => [x * (SIZE + 2 * ROOM) - ROOM, y * (height + 2 * ROOM) - ROOM];

export const LOOSE = { drive: 'loose', memory: true, thick: 0.5, tension: 0.5, push: 0.5, still: true };

// The separate pieces of a shape, as far as they are on the page. Each is a field, below 0 inside.
function pieces(phi, height) {
  const rows = rowsOf(phi), cut = new Float32Array(phi.length), id = new Int32Array(phi.length), out = [];
  for (let j = 0, k = 0; j < rows; j++) for (let i = 0; i < N; i++, k++) cut[k] = Math.max(phi[k], -HEM - at(i), -HEM - at(j), at(i) - SIZE - HEM, at(j) - height - HEM);
  for (let start = 0; start < cut.length; start++) {
    if (id[start] || cut[start] >= 0) continue;
    const list = [start], me = out.length + 1;
    id[start] = me;
    for (let c = 0; c < list.length; c++) for (const side of [1, -1, N, -N]) { const q = list[c] + side; if (cut[q] < 0 && !id[q]) { id[q] = me; list.push(q); } }
    out.push(list.length);
  }
  return out.flatMap((size, p) => (size < 12 ? [] : [cut.map((v, k) => (v < 0 && id[k] !== p + 1 ? 8 : v))]));
}

// The shapes from bottom to top. A background that stays still lies under all of them, and goes on beneath the shapes
// around it, so that they leave no holes behind. A filled pocket that does not reach the edge of the page stays a pocket.
export function arrange(territories, still) {
  const list = stack(territories);
  if (!still || !list.some((t) => t.void)) return list;
  const rest = list.filter((t) => !t.void);
  return [...list.filter((t) => t.void).map((t) => {
    const { phi } = t, rows = rowsOf(phi), edge = (i, j) => at(i) <= 0 || at(j) <= 0 || at(i) >= SIZE || at(j) >= heightOf(phi);
    if (!phi.some((v, k) => v < 0 && edge(k % N, Math.floor(k / N)))) return t;
    const all = phi.slice();
    for (const { phi: other } of rest) for (let k = 0; k < all.length; k++) if (other[k] < all[k]) all[k] = other[k];
    const mine = new Uint8Array(phi.length), queue = [];
    for (let k = 0; k < phi.length; k++) if (phi[k] < 0) { mine[k] = 1; queue.push(k); }
    for (let c = 0; c < queue.length; c++) { const k = queue[c], i = k % N, j = (k - i) / N; for (const [ok, q] of [[i > 0, k - 1], [i < N - 1, k + 1], [j > 0, k - N], [j < rows - 1, k + N]]) if (ok && all[q] < 0 && !mine[q]) { mine[q] = 1; queue.push(q); } }
    return { ...t, phi: all.map((v, k) => (v < 0 && !mine[k] ? 8 : v)), D: undefined, from: undefined, drags: undefined, was: t };
  }), ...rest];
}

// `list` holds the shapes from bottom to top.
export function makeCrowd(list) {
  const height = heightOf(list[0].phi), bodies = []; // the last one lies on top
  const X = [], Y = [], mass = [], corners = [], grain = [], along = [], owner = [];
  const rims = { cell: [], u: [], v: [], body: [], loops: [] };
  list.forEach((t, u) => {
    const all = pieces(t.phi, height);
    all.forEach((phi, p) => {
      const rows = rowsOf(phi), deep = distance(phi);
      let [i0, j0, i1, j1] = [N, rows, 0, 0];
      for (let k = 0; k < phi.length; k++) if (phi[k] < 0) { const i = k % N, j = (k - i) / N; i0 = Math.min(i0, i); i1 = Math.max(i1, i); j0 = Math.min(j0, j); j1 = Math.max(j1, j); }
      i0 -= i0 % SPAN; j0 -= j0 % SPAN;
      const nx = Math.ceil((i1 - i0 + 1) / SPAN), ny = Math.ceil((j1 - j0 + 1) / SPAN), wide = nx * SPAN + 1, high = ny * SPAN + 1;
      const depth = new Float32Array(wide * high), filled = new Uint8Array(wide * high);
      for (let j = 0; j < high && j0 + j < rows; j++) for (let i = 0; i < wide && i0 + i < N; i++) { const k = (j0 + j) * N + i0 + i; if (phi[k] < 0) { filled[j * wide + i] = 1; depth[j * wide + i] = deep[k]; } }
      const node = new Int32Array((nx + 1) * (ny + 1)).fill(-1), cells = new Int32Array(nx * ny).fill(-1);
      const body = { u, n: t.n, piece: p, parts: all.length, void: Boolean(t.void), phi, x0: at(i0), y0: at(j0), nx, ny, wide, depth, node, cells, node0: X.length, cell0: along.length, rim0: rims.cell.length };
      const line = t.line;
      for (let b = 0; b < ny; b++) for (let a = 0; a < nx; a++) {
        let inside = 0;
        for (let q = 0; q <= SPAN; q++) for (let r = 0; r <= SPAN; r++) inside += filled[(b * SPAN + q) * wide + a * SPAN + r];
        if (!inside) continue;
        const four = [0, 1, 2, 3].map((c) => {
          const g = (b + (c >> 1)) * (nx + 1) + a + (c & 1);
          if (node[g] < 0) { node[g] = X.length; X.push(body.x0 + (a + (c & 1)) * CELL); Y.push(body.y0 + (b + (c >> 1)) * CELL); mass.push(0); }
          mass[node[g]] += Math.max(0.05, inside / (SPAN + 1) ** 2) / 4;
          return node[g];
        });
        const mid = [body.x0 + (a + 0.5) * CELL, body.y0 + (b + 0.5) * CELL];
        let best = Infinity, spot = 0;
        for (let q = 0; q < line.length; q++) { const d = dist(line[q], mid); if (d < best) { best = d; spot = q; } }
        const from = line[Math.max(0, spot - 2)], to = line[Math.min(line.length - 1, spot + 2)], m = dist(from, to) || 1;
        cells[b * nx + a] = along.length;
        corners.push(...four); grain.push((to[0] - from[0]) / m, (to[1] - from[1]) / m); along.push(spot / Math.max(1, line.length - 1)); owner.push(bodies.length);
      }
      body.node1 = X.length; body.cell1 = along.length;
      for (const l of loops(deep, 0.6, 40)) { // where the picture has its heavy line
        const pts = resample(l.map(hand), 6, true);
        rims.loops.push({ body: bodies.length, from: rims.cell.length, n: pts.length });
        for (const [x, y] of pts) { const [cell, a, b] = seat(body, x, y); rims.cell.push(cell); rims.u.push(a); rims.v.push(b); rims.body.push(bodies.length); }
      }
      body.rim1 = rims.cell.length;
      let sum = 0; body.cx = 0; body.cy = 0;
      for (let k = body.node0; k < body.node1; k++) { sum += mass[k]; body.cx += X[k] * mass[k]; body.cy += Y[k] * mass[k]; }
      body.cx /= sum; body.cy /= sum; body.mass = sum;
      bodies.push(body);
    });
  });
  return {
    list, height, bodies, x: Float64Array.from(X), y: Float64Array.from(Y), mass: Float64Array.from(mass), corners: Int32Array.from(corners), grain: Float64Array.from(grain), along: Float64Array.from(along), owner: Int32Array.from(owner),
    rims: { cell: Int32Array.from(rims.cell), u: Float64Array.from(rims.u), v: Float64Array.from(rims.v), body: Int32Array.from(rims.body), loops: rims.loops },
  };
}
// The square of a creature that holds a point, and where in it. A point just off the net goes with the closest square.
function seat({ x0, y0, nx, ny, cells }, x, y) {
  const U = (x - x0) / CELL, V = (y - y0) / CELL, i = clamp(Math.floor(U), 0, nx - 1), j = clamp(Math.floor(V), 0, ny - 1);
  let best = null;
  for (let b = Math.max(0, j - 2); b <= Math.min(ny - 1, j + 2); b++) for (let a = Math.max(0, i - 2); a <= Math.min(nx - 1, i + 2); a++) {
    const cell = cells[b * nx + a];
    if (cell < 0) continue;
    const far = Math.max(a - U, U - a - 1, 0) + Math.max(b - V, V - b - 1, 0);
    if (!best || far < best.far - 1e-9) best = { far, at: [cell, U - a, V - b] };
  }
  return best.at;
}

// Where a spot of the drawing sits on the creature that a shape has become: its body, square and place in the square.
export function spotOn({ bodies }, unit, x, y) {
  let best = null;
  bodies.forEach((b, i) => { if (b.u !== unit) return; const [cell, u, v] = seat(b, x, y), far = Math.max(-u, u - 1, 0) + Math.max(-v, v - 1, 0); if (!best || far < best.far) best = { far, body: i, cell, u, v }; });
  return best;
}

// The outline points of every creature in a net that has moved.
export function outlines({ rims, corners }, x, y, px, py) {
  for (let k = 0; k < rims.cell.length; k++) {
    const c = rims.cell[k] * 4, u = rims.u[k], v = rims.v[k], a = corners[c], b = corners[c + 1], d = corners[c + 2], e = corners[c + 3];
    px[k] = (x[a] * (1 - u) + x[b] * u) * (1 - v) + (x[d] * (1 - u) + x[e] * u) * v;
    py[k] = (y[a] * (1 - u) + y[b] * u) * (1 - v) + (y[d] * (1 - u) + y[e] * u) * v;
  }
}
export function areasOf({ rims, bodies }, px, py) {
  const out = new Float64Array(bodies.length);
  for (const { body, from, n } of rims.loops) { let s = 0; for (let i = from, j = from + n - 1; i < from + n; j = i++) s += px[j] * py[i] - px[i] * py[j]; out[body] -= s / 2; }
  return out;
}

// How far the areas are off, on average, the big ones counting for more.
export function drift(first, now, still = []) { let off = 0, all = 0; first.forEach((a, i) => { if (!still[i]) { off += Math.abs(now[i] - a); all += a; } }); return all ? off / all : 0; }

const wander = (rnd, slow, fast) => { const w = [0, 1, 2].map(() => [TAU / (fast + rnd() * (slow - fast)), rnd() * TAU, 0.45 + rnd() * 0.4]); return (t) => w.reduce((s, [f, p, a]) => s + a * Math.sin(f * t + p), 0); };

export class Crowd {
  constructor(crowd, params, rnd = Math.random) {
    this.c = crowd; this.p = { ...params }; this.t = 0; this.tired = false;
    const { x, y, bodies, along, rims, corners } = crowd;
    this.x = x.slice(); this.y = y.slice(); this.vx = new Float64Array(x.length); this.vy = new Float64Array(x.length); this.ox = x.slice(); this.oy = y.slice();
    this.fx = new Float64Array(x.length); this.fy = new Float64Array(x.length); this.fw = new Float64Array(x.length);
    this.want = new Float64Array(along.length * 4); // the shape each square goes back to
    this.keep = new Float64Array(along.length * 3); // and what it has got used to, without memory: a stretch that keeps its size
    for (let k = 0; k < along.length; k++) { this.keep[k * 3] = 1; this.keep[k * 3 + 2] = 1; }
    this.px = new Float64Array(rims.cell.length); this.py = new Float64Array(rims.cell.length);
    outlines(crowd, x, y, this.px, this.py);
    this.first = areasOf(crowd, this.px, this.py);
    this.still = bodies.map((b) => this.p.still && b.void);
    this.beasts = bodies.map((b, i) => {
      const line = crowd.list[b.u].line, long = line.slice(1).reduce((s, p, k) => s + dist(p, line[k]), 0), way = rnd() * TAU;
      return { swell: 1, hx: Math.cos(way), hy: Math.sin(way), bx: 0, by: 0, cx: b.cx, cy: b.cy, box: [0, 0, 0, 0], turn: wander(rnd, 14, 6), go: wander(rnd, 13, 5), beat: TAU / (2.2 + rnd() * 1.8), phase: rnd() * TAU, sign: rnd() < 0.5 ? -1 : 1,
        slim: clamp((long * long) / Math.max(1, Math.abs(this.first[i])) / 4, 0.15, 1), pace: clamp((40000 / Math.max(1, Math.abs(this.first[i]))) ** 0.25, 0.55, 1.35) };
    });
    const n = bodies.length;
    this.over = new Uint8Array(n * n); // pairs that lie on top of each other pass freely until they have come apart
    this.met = new Uint8Array(n * n);
    this.seen = new Int32Array(n);
    this.down = Math.ceil((crowd.height + 2 * FAR) / BIN); this.across = Math.ceil((SIZE + 2 * FAR) / BIN);
    this.head = new Int32Array(this.across * this.down); this.next = new Int32Array(0); this.who = new Int32Array(0);
    this.ends = corners.length / 4;
    this.collide(true);
  }

  step(dt) { for (let k = 0; k < PARTS; k++) this.part(dt / PARTS); }

  part(dt) {
    const { x, y, ox, oy, vx, vy } = this;
    this.t += dt;
    this.drive(dt);
    ox.set(x); oy.set(y);
    for (let k = 0; k < x.length; k++) { x[k] += vx[k] * dt; y[k] += vy[k] * dt; }
    this.recall(dt);
    this.met.fill(0);
    for (let n = 0; n < ROUNDS; n++) { this.relax(n & 1); if (n & 1) { this.collide(); this.walls(); } }
    for (let k = 0, n = this.beasts.length; k < n * n; k++) if (this.over[k] && !this.met[k]) this.over[k] = 0;
    for (let k = 0; k < x.length; k++) {
      let a = (x[k] - ox[k]) / dt, b = (y[k] - oy[k]) / dt;
      const m = Math.hypot(a, b); if (m > 260) { a *= 260 / m; b *= 260 / m; }
      vx[k] = a; vy[k] = b;
    }
    // Constraint corrections are not propulsion. Keep the body's drift, but
    // dissipate local recoil before it can excite the opposite side of the net.
    for (const body of this.c.bodies) {
      const { node0, node1, mass } = body;
      let ux = 0, uy = 0;
      for (let k = node0; k < node1; k++) {
        ux += vx[k] * this.c.mass[k]; uy += vy[k] * this.c.mass[k];
      }
      ux /= mass; uy /= mass;
      const retain = Math.exp(-14 * dt);
      for (let k = node0; k < node1; k++) {
        vx[k] = ux + (vx[k] - ux) * retain;
        vy[k] = uy + (vy[k] - uy) * retain;
      }
    }
    outlines(this.c, x, y, this.px, this.py);
    const now = areasOf(this.c, this.px, this.py);
    this.beasts.forEach((b, i) => { b.swell = clamp(b.swell * (1 + clamp(0.08 * (this.first[i] / now[i] - 1), -0.01, 0.01)), 0.85, 1.3); });
    if (!this.p.memory) this.yield(dt);
  }

  // What each creature wants: where it heads, how it winds along the line it was drawn with, and the squeeze that runs through it.
  drive(dt) {
    const { x, y, vx, vy, fx, fy, fw, want, keep, t, p } = this, { bodies, corners, grain, along, mass, height } = this.c;
    const ramp = Math.min(1, t / 1.5), push = p.push * 2 * ramp, ease = Math.exp(-dt / (0.35 + 0.5 * p.thick)), free = 1.45 - 0.9 * p.thick;
    fx.fill(0); fy.fill(0); fw.fill(0);
    bodies.forEach((body, i) => {
      const b = this.beasts[i];
      let cx = 0, cy = 0, l = 1e9, s = 1e9, r = -1e9, d = -1e9;
      for (let k = body.node0; k < body.node1; k++) { cx += x[k] * mass[k]; cy += y[k] * mass[k]; l = Math.min(l, x[k]); r = Math.max(r, x[k]); s = Math.min(s, y[k]); d = Math.max(d, y[k]); }
      b.cx = cx / body.mass; b.cy = cy / body.mass; b.box = [l, s, r, d];
      if (this.still[i]) return;
      // It wanders, and turns away from whatever it ran into.
      const veer = b.turn(t) * 0.9 * dt, bump = Math.hypot(b.bx, b.by), k = bump ? Math.min(1, bump / 40) * 2.4 * dt / bump : 0;
      const hx = b.hx * Math.cos(veer) - b.hy * Math.sin(veer) + b.bx * k, hy = b.hx * Math.sin(veer) + b.hy * Math.cos(veer) + b.by * k, m = Math.hypot(hx, hy) || 1;
      b.hx = hx / m; b.hy = hy / m; b.bx *= 1 - 2 * dt; b.by *= 1 - 2 * dt;
      let ax = 0, ay = 0; // those on top of each other drift apart
      bodies.forEach((_, j) => { if (!this.still[j] && this.over[i * bodies.length + j]) { const o = this.beasts[j], u = b.cx - o.cx + (i - j) * 0.1, v = b.cy - o.cy, w = Math.hypot(u, v) || 1; ax += u / w; ay += v / w; } });
      const g = Math.hypot(ax, ay) || 1, go = 78 * push * free * b.pace * (0.62 + 0.38 * b.go(t)), sx = b.hx * go + ax / g * 26 * push * free, sy = b.hy * go + ay / g * 26 * push * free;
      const wind = 95 * push * free * b.slim, squeeze = 0.2 * Math.min(1.4, push) * (1.15 - 0.45 * b.slim), a = t * b.beat * (0.6 + 0.8 * p.push) * free + b.phase;
      for (let c = body.cell0; c < body.cell1; c++) {
        const q = c * 4, n0 = corners[q], n1 = corners[q + 1], n2 = corners[q + 2], n3 = corners[q + 3], gx = grain[c * 2], gy = grain[c * 2 + 1];
        const wave = Math.cos(TAU * along[c] * 1.15 - a * b.sign), swing = Math.cos(TAU * along[c] * 0.9 - a * b.sign * 0.7 + 1);
        // A stretch along the line by w, and across it by 1/w.
        const w = 1 + squeeze * wave, e = 1 / w, w1 = e + (w - e) * gx * gx, w2 = (w - e) * gx * gy, w3 = e + (w - e) * gy * gy, k1 = keep[c * 3], k2 = keep[c * 3 + 1], k3 = keep[c * 3 + 2];
        want[q] = w1 * k1 + w2 * k2; want[q + 1] = w1 * k2 + w2 * k3; want[q + 2] = w2 * k1 + w3 * k2; want[q + 3] = w2 * k2 + w3 * k3;
        let dx = (x[n1] - x[n0] + x[n3] - x[n2]) * gx + (x[n2] - x[n0] + x[n3] - x[n1]) * gy, dy = (y[n1] - y[n0] + y[n3] - y[n2]) * gx + (y[n2] - y[n0] + y[n3] - y[n1]) * gy;
        const m2 = Math.hypot(dx, dy) || 1; dx /= m2; dy /= m2;
        const ux = sx - dy * wind * swing, uy = sy + dx * wind * swing;
        for (const n of [n0, n1, n2, n3]) { fx[n] += ux; fy[n] += uy; fw[n]++; }
      }
      for (let n = body.node0; n < body.node1; n++) { vx[n] = vx[n] * ease + fx[n] / fw[n] * (1 - ease); vy[n] = vy[n] * ease + fy[n] / fw[n] * (1 - ease); }
    });
  }

  // How a creature lies now: its middle, and how far it has turned from the way it was drawn.
  pose(i) { return poseOf(this.c, i, this.x, this.y); }

  // The whole creature remembers its shape too, so that it does not stay curled up.
  recall(dt) {
    const { x, y } = this, by = this.p.memory ? Math.min(0.5, (0.25 + 1.5 * this.p.tension) * dt) : 0;
    if (by) this.c.bodies.forEach((body, i) => {
      if (this.still[i]) return;
      const { cx, cy, cos, sin } = this.pose(i);
      for (let k = body.node0; k < body.node1; k++) {
        const u = this.c.x[k] - body.cx, v = this.c.y[k] - body.cy;
        x[k] += (cx + cos * u - sin * v - x[k]) * by; y[k] += (cy + sin * u + cos * v - y[k]) * by;
      }
    });
  }

  relax(back) {
    const { x, y, want, still, p } = this, { corners, owner } = this.c, all = owner.length, soft = 0.8 - 0.55 * p.tension, hold = 0.75;
    for (let s = 0; s < all; s++) {
      const c = back ? all - 1 - s : s, i = owner[c];
      if (still[i]) continue;
      const q = c * 4, n0 = corners[q], n1 = corners[q + 1], n2 = corners[q + 2], n3 = corners[q + 3], big = this.beasts[i].swell;
      const x0 = x[n0], x1 = x[n1], x2 = x[n2], x3 = x[n3], y0 = y[n0], y1 = y[n1], y2 = y[n2], y3 = y[n3];
      const ax = (x1 - x0 + x3 - x2) / 2, ay = (y1 - y0 + y3 - y2) / 2, bx = (x2 - x0 + x3 - x1) / 2, by = (y2 - y0 + y3 - y1) / 2; // its two sides
      const t1 = want[q], t2 = want[q + 1], t3 = want[q + 2], t4 = want[q + 3];
      let cos = ax * t1 + bx * t2 + ay * t3 + by * t4, sin = ay * t1 + by * t2 - ax * t3 - bx * t4;
      const m = Math.hypot(cos, sin) || 1; cos /= m; sin /= m;
      const L = CELL * big;
      let gx = (cos * t1 - sin * t3) * L, gy = (sin * t1 + cos * t3) * L, hx = (cos * t2 - sin * t4) * L, hy = (sin * t2 + cos * t4) * L;
      const size = (ax * by - ay * bx) / (L * L);
      if (size > 0.2) { const k = soft / Math.sqrt(size), o = 1 - soft; gx = gx * o + ax * k; gy = gy * o + ay * k; hx = hx * o + bx * k; hy = hy * o + by * k; }
      const cx = (x0 + x1 + x2 + x3) / 4, cy = (y0 + y1 + y2 + y3) / 4, px = (gx + hx) / 2, py = (gy + hy) / 2, qx = (gx - hx) / 2, qy = (gy - hy) / 2;
      x[n0] += hold * (cx - px - x0); y[n0] += hold * (cy - py - y0); x[n3] += hold * (cx + px - x3); y[n3] += hold * (cy + py - y3);
      x[n1] += hold * (cx + qx - x1); y[n1] += hold * (cy + qy - y1); x[n2] += hold * (cx - qx - x2); y[n2] += hold * (cy - qy - y2);
    }
  }

  // Finds outline points that are inside another creature, and pushes both apart. `look` only notes which pairs overlap.
  collide(look = false) {
    const { c, x, y, px, py, head, across, down, beasts, over, met, seen, still } = this, { corners, owner, rims, bodies } = c, n = bodies.length;
    outlines(c, x, y, px, py);
    head.fill(-1);
    let used = 0;
    if (!this.next.length) { this.next = new Int32Array(owner.length * 9); this.who = new Int32Array(owner.length * 9); }
    const slot = (v, most) => clamp(Math.floor((v + FAR) / BIN), 0, most - 1);
    for (let k = 0; k < owner.length; k++) {
      if (still[owner[k]]) continue;
      const q = k * 4, a = corners[q], b = corners[q + 1], d = corners[q + 2], e = corners[q + 3];
      const l = slot(Math.min(x[a], x[b], x[d], x[e]), across), r = Math.min(l + 2, slot(Math.max(x[a], x[b], x[d], x[e]), across)), s = slot(Math.min(y[a], y[b], y[d], y[e]), down), z = Math.min(s + 2, slot(Math.max(y[a], y[b], y[d], y[e]), down));
      for (let j = s; j <= z; j++) for (let i = l; i <= r; i++) { const h = j * across + i; this.next[used] = head[h]; this.who[used] = k; head[h] = used++; }
    }
    seen.fill(-1);
    for (let k = 0; k < px.length; k++) {
      const me = rims.body[k], X = px[k], Y = py[k];
      if (still[me]) continue;
      for (let s = head[slot(Y, down) * across + slot(X, across)]; s >= 0; s = this.next[s]) {
        const cell = this.who[s], you = owner[cell];
        if (you === me || seen[you] === k) continue;
        const q = cell * 4, a = corners[q], b = corners[q + 1], d = corners[q + 2], e = corners[q + 3];
        const ax = (x[b] - x[a] + x[e] - x[d]) / 2, ay = (y[b] - y[a] + y[e] - y[d]) / 2, bx = (x[d] - x[a] + x[e] - x[b]) / 2, by = (y[d] - y[a] + y[e] - y[b]) / 2, size = ax * by - ay * bx;
        if (size < 1) continue;
        const dx = X - (x[a] + x[b] + x[d] + x[e]) / 4, dy = Y - (y[a] + y[b] + y[d] + y[e]) / 4, u = (by * dx - bx * dy) / size + 0.5, v = (ax * dy - ay * dx) / size + 0.5;
        if (u < 0 || v < 0 || u > 1 || v > 1) continue;
        seen[you] = k;
        // The same spot in the drawing: how deep inside the other one it is, and which way is out.
        const o = bodies[you], U = (c.x[a] - o.x0) / STEP + u * SPAN, V = (c.y[a] - o.y0) / STEP + v * SPAN, high = o.ny * SPAN + 1, deep = lookup(o.depth, o.wide, high, U, V) - SLACK;
        if (deep <= 0) continue;
        if (look) { if (deep > 6) over[me * n + you] = over[you * n + me] = 1; continue; }
        met[me * n + you] = met[you * n + me] = 1;
        if (over[me * n + you]) continue;
        const sx = lookup(o.depth, o.wide, high, U - 1, V) - lookup(o.depth, o.wide, high, U + 1, V), sy = lookup(o.depth, o.wide, high, U, V - 1) - lookup(o.depth, o.wide, high, U, V + 1);
        let nx = (by * sx - ay * sy) / size, ny = (ax * sy - bx * sx) / size, m = Math.hypot(nx, ny);
        if (m < 0.02) { nx = beasts[me].cx - beasts[you].cx; ny = beasts[me].cy - beasts[you].cy; m = Math.hypot(nx, ny) || 1; }
        nx /= m; ny /= m;
        const far = Math.min(6, deep * 0.6), mine = clamp(o.mass / (o.mass + bodies[me].mass), 0.25, 0.75);
        this.shove(rims.cell[k], rims.u[k], rims.v[k], nx * far * mine, ny * far * mine);
        this.shove(cell, u, v, -nx * far * (1 - mine), -ny * far * (1 - mine));
        beasts[me].bx += nx * far; beasts[me].by += ny * far; beasts[you].bx -= nx * far; beasts[you].by -= ny * far;
      }
    }
  }
  shove(cell, u, v, dx, dy) {
    const { x, y } = this, { corners } = this.c, q = cell * 4, a = (1 - u) * (1 - v), b = u * (1 - v), d = (1 - u) * v, e = u * v, k = 0.38 / (a * a + b * b + d * d + e * e);
    x[corners[q]] += dx * a * k; y[corners[q]] += dy * a * k; x[corners[q + 1]] += dx * b * k; y[corners[q + 1]] += dy * b * k;
    x[corners[q + 2]] += dx * d * k; y[corners[q + 2]] += dy * d * k; x[corners[q + 3]] += dx * e * k; y[corners[q + 3]] += dy * e * k;
  }
  walls() {
    const { px, py, still, beasts } = this, { rims, height } = this.c;
    outlines(this.c, this.x, this.y, px, py);
    for (let k = 0; k < px.length; k++) {
      const i = rims.body[k];
      if (still[i]) continue;
      const dx = px[k] < -HEM ? -HEM - px[k] : px[k] > SIZE + HEM ? SIZE + HEM - px[k] : 0, dy = py[k] < -HEM ? -HEM - py[k] : py[k] > height + HEM ? height + HEM - py[k] : 0;
      if (!dx && !dy) continue;
      this.shove(rims.cell[k], rims.u[k], rims.v[k], dx, dy);
      beasts[i].bx += dx; beasts[i].by += dy;
    }
  }

  // Without memory a square slowly takes the shape it has been pressed into for its own.
  yield(dt) {
    const { x, y, keep, still } = this, { corners, owner } = this.c, by = Math.min(1, dt * 0.9);
    for (let c = 0; c < owner.length; c++) {
      if (still[owner[c]]) continue;
      const q = c * 4, a = corners[q], b = corners[q + 1], d = corners[q + 2], e = corners[q + 3];
      const ax = x[b] - x[a] + x[e] - x[d], ay = y[b] - y[a] + y[e] - y[d], bx = x[d] - x[a] + x[e] - x[b], by2 = y[d] - y[a] + y[e] - y[b], size = ax * by2 - ay * bx;
      if (size < 1) continue;
      // The stretch in it, without the turn: the root of F'F, brought back to size 1.
      const g1 = (ax * ax + ay * ay) / size, g2 = (ax * bx + ay * by2) / size, g3 = (bx * bx + by2 * by2) / size, r = Math.sqrt(g1 + g3 + 2);
      if (g1 + g3 > 5) continue; // stretched far enough
      const k = c * 3; let k1 = keep[k] + ((g1 + 1) / r - keep[k]) * by, k2 = keep[k + 1] + (g2 / r - keep[k + 1]) * by, k3 = keep[k + 2] + ((g3 + 1) / r - keep[k + 2]) * by;
      const s = Math.sqrt(Math.max(0.1, k1 * k3 - k2 * k2)); keep[k] = k1 / s; keep[k + 1] = k2 / s; keep[k + 2] = k3 / s;
    }
  }

  off() { outlines(this.c, this.x, this.y, this.px, this.py); return drift(this.first, areasOf(this.c, this.px, this.py), this.still); }
  frame() {
    const out = new Uint16Array(this.x.length * 2);
    for (let k = 0; k < this.x.length; k++) { const [u, v] = pack(this.x[k], this.y[k], this.c.height); out[k * 2] = clamp(u, 0, 1) * 65535 + 0.5; out[k * 2 + 1] = clamp(v, 0, 1) * 65535 + 0.5; }
    return out;
  }
}

function lookup(field, wide, high, U, V) {
  if (U < 0 || V < 0 || U >= wide - 1 || V >= high - 1) return 0;
  const i = Math.floor(U), j = Math.floor(V), a = U - i, b = V - j, k = j * wide + i;
  return (field[k] * (1 - a) + field[k + 1] * a) * (1 - b) + (field[k + wide] * (1 - a) + field[k + wide + 1] * a) * b;
}

// The turn and the move that carry a creature from where it was drawn closest to where it is.
export function poseOf({ bodies, x: rx, y: ry, mass }, i, x, y) {
  const body = bodies[i];
  let cx = 0, cy = 0, c = 0, s = 0;
  for (let k = body.node0; k < body.node1; k++) { cx += x[k] * mass[k]; cy += y[k] * mass[k]; }
  cx /= body.mass; cy /= body.mass;
  for (let k = body.node0; k < body.node1; k++) { const u = rx[k] - body.cx, v = ry[k] - body.cy, X = x[k] - cx, Y = y[k] - cy; c += mass[k] * (X * u + Y * v); s += mass[k] * (Y * u - X * v); }
  const m = Math.hypot(c, s) || 1;
  return { cx, cy, cos: c / m, sin: s / m };
}
