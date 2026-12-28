// Moves a finished drawing as very thick fluid. Lengths are in page widths (a square is 1 x 1, a tall page 1 x T), times in seconds.
//
// Every moment is a balance of stresses with no inertia:
//   viscous + elastic (shape memory) + active (each unit's own push) + outline tension + frame drag - pressure = 0
// The unknown is a stream function psi, zero on the frame. Velocity is (dpsi/dy, -dpsi/dx), which has no
// divergence whatever psi is, so no unit can gain or lose area and nothing can cross the frame.
export const M = 64; // solver squares across the page
export const Q = 160; // drawing mesh squares across the page
export const V = Q + 1;
// The same squares down the page: an even number of solver squares, so the page is measured as T widths tall.
export const downFor = (height = 1000) => { const MY = 2 * Math.round((M * height) / 2000); return { MY, QY: (MY * Q) / M, T: MY / M }; };
const H = 1 / M, W = M + 1, TAU = Math.PI * 2;

// Sine transform, which is also the exact solver for a page of one even thickness.
const K = M - 1;
const sines = (m) => { const k = m - 1, out = new Float64Array(k * k); for (let i = 0; i < k; i++) for (let j = 0; j < k; j++) out[i * k + j] = Math.sin((Math.PI * (i + 1) * (j + 1)) / m) * Math.sqrt(2 / m); return out; };
const lam = (i, m) => (4 * Math.sin((Math.PI * (i + 1)) / (2 * m)) ** 2) / H ** 2;
// Thick matter cannot wrinkle finely: folds much smaller than about a tenth of the page are left out of the flow.
const FOLD = 13;
const SINE = sines(M), pages = new Map();
function tablesFor(MY) {
  if (!pages.has(MY)) {
    const KY = MY - 1, size = { length: K * KY }, row = (i) => Math.floor(i / K);
    pages.set(MY, {
      SINEY: MY === M ? SINE : sines(MY), tmp: new Float64Array(K * KY),
      HEAL: Float64Array.from(size, (_, i) => 1 / (lam(i % K, M) + lam(row(i), MY)) ** 2),
      CALM: Float64Array.from(size, (_, i) => 1 / (1 + (Math.hypot(1 + (i % K), ((1 + row(i)) * M) / MY) / FOLD) ** 4)),
    });
  }
  return pages.get(MY);
}
// How firmly a fingertip holds what is under it, and how strongly a touched drawing is drawn back to where it was made.
const GRIP = 2000, HOME = 9;
const FRAY = 0.004;
const STRIDE = 0.07; // the most a finger moves in one moment, in page widths; it catches up in the next
// Every row of SINE is a mirror image of itself (or its negative), so half the products are enough.
const odd = new Float64Array(200), even = new Float64Array(200);
function rows(a, out, K, KY, SINE) { // out = transpose(a * SINE), so two calls give the full 2D transform
  const MID = (K - 1) / 2;
  for (let j = 0; j < KY; j++) {
    const p = j * K;
    for (let k = 0; k < MID; k++) { const u = a[p + k], v = a[p + K - 1 - k]; even[k] = u + v; odd[k] = u - v; }
    even[MID] = a[p + MID]; odd[MID] = 0;
    for (let i = 0; i < K; i++) {
      const half = i & 1 ? odd : even, q = i * K;
      let s = 0;
      for (let k = 0; k <= MID; k++) s += half[k] * SINE[q + k];
      out[i * KY + j] = s;
    }
  }
}
function heal(r, out, page, by = page.HEAL) {
  const { tmp, SINEY } = page, KY = r.length / K;
  rows(r, tmp, K, KY, SINE); rows(tmp, out, KY, K, SINEY);
  for (let i = 0; i < out.length; i++) out[i] *= by[i];
  rows(out, tmp, K, KY, SINE); rows(tmp, out, KY, K, SINEY);
}

// A smooth value that wanders between about -1 and 1 and never repeats.
function wander(rnd, slow, fast) {
  const w = [0, 1, 2].map(() => [TAU / (fast + rnd() * (slow - fast)), rnd() * TAU, 0.45 + rnd() * 0.4]);
  return (t) => w.reduce((s, [f, p, a]) => s + a * Math.sin(f * t + p), 0);
}

export const DEFAULTS = {
  cell: { drive: 'cell', memory: true, thick: 0.5, tension: 0.4, push: 0.5 },
  gneiss: { drive: 'frame', memory: false, thick: 0.5, tension: 0.1, push: 0.5 },
  swirl: { drive: 'swirl', memory: false, thick: 0.5, tension: 0.1, push: 0.5 },
  touch: { drive: 'touch', memory: true, thick: 0.5, tension: 0.4, push: 0.5 },
};

export class Flow {
  // scene: { label, depth, mx, my, along } per mesh square, rims: [{ unit, pts (page units, closed) }], units, height
  constructor(scene, params, rnd = Math.random) {
    this.scene = scene; this.p = { ...params }; this.rnd = rnd; this.t = 0;
    const height = scene.height ?? 1000, { MY, QY, T } = Object.assign(this, downFor(height)), KY = MY - 1, WY = MY + 1;
    this.page = tablesFor(MY);
    this.x = new Float64Array(V * (QY + 1)); this.y = new Float64Array(V * (QY + 1));
    for (let j = 0; j <= QY; j++) for (let i = 0; i < V; i++) { this.x[j * V + i] = i / Q; this.y[j * V + i] = j / Q; }
    this.psi = new Float64Array(K * KY);
    for (const k of ['r', 'z', 'd', 'Ad', 'rhs']) this[k] = new Float64Array(K * KY);
    this.muC = new Float64Array(M * MY); this.muN = new Float64Array(W * WY);
    this.s1 = new Float64Array(M * MY); this.s2 = new Float64Array(W * WY);
    this.wC = new Float64Array(M * MY); this.wN = new Float64Array(W * WY);
    this.fx = new Float64Array(W * WY); this.fy = new Float64Array(W * WY);
    this.full = new Float64Array(W * WY); this.pad = new Float64Array((M + 3) * (MY + 3));
    this.stretch = new Float32Array(Q * QY);
    this.rims = scene.rims.map(({ unit, pts }) => {
      const n = pts.length, at = new Int32Array(n), w = new Float64Array(n * 4), rest = new Float64Array(n);
      pts.forEach(([x, y], k) => {
        const u = Math.min(Q - 1e-6, Math.max(0, x / 1000 * Q)), v = Math.min(QY - 1e-6, Math.max(0, y / height * QY)), i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j;
        at[k] = j * V + i; w.set([(1 - a) * (1 - b), a * (1 - b), (1 - a) * b, a * b], k * 4);
        const q = pts[(k + 1) % n]; rest[k] = Math.hypot((q[0] - x) / 1000, (q[1] - y) / height * T);
      });
      return { unit, n, at, w, rest, px: new Float64Array(n), py: new Float64Array(n) };
    });
    this.will = Array.from({ length: scene.units }, () => ({
      whole: wander(rnd, 11, 5), wave: wander(rnd, 9, 4), wave2: wander(rnd, 9, 4), turn: wander(rnd, 10, 5), cx: wander(rnd, 13, 6), cy: wander(rnd, 13, 6),
      hard: 2 ** (rnd() * 3.2 - 1.6), // how stiff this band of rock is
    }));
    this.wall = Array.from({ length: 4 }, () => [wander(rnd, 40, 20), wander(rnd, 30, 14)]);
    const sign = rnd() < 0.5 ? -1 : 1, kind = rnd();
    this.lean = { shear: sign * (0.55 + 0.45 * kind), squeeze: (rnd() < 0.5 ? -1 : 1) * (1 - 0.6 * kind) };
    this.eddies = Array.from({ length: 14 }, () => { const a = 1 + Math.floor(rnd() * 5), b = 1 + Math.floor(rnd() * 5 * T); return { a, b, s: 1 / (a * a + (b / T) ** 2), w: wander(rnd, 12, 5) }; });
    this.home = true; this.worn = 0; // the picture as it was drawn, and how far off its areas are
    this.fingers = []; // where each touches and how fast it moves: { x, y, vx, vy }
    this.hold = new Float64Array(W * WY); this.rounds = 0; this.long4 = new Float64Array(scene.units); this.owned = new Float64Array(scene.units); this.parts = 1;
  }

  // Spreads what each mesh square feels onto the solver grid.
  gather(ramp, dt) {
    const { label, depth, mx, my, along } = this.scene, { x, y, p, t, s1, s2, muC, muN, wC, wN, fx, fy, stretch, MY, QY } = this;
    for (const a of [s1, s2, muC, muN, wC, wN, fx, fy]) a.fill(0);
    const cell = p.drive === 'cell', frame = p.drive === 'frame', back = p.drive === 'touch' ? HOME * ((p.memory ? 1 : 0) + (this.fingers.length ? 6 * this.strained() : 0)) : 0;
    const mu = 0.45 * 6 ** (p.thick * 2 - 1), paper = frame ? 0.07 : 0.03, G = p.memory ? 0.55 : 0;
    const push = p.push * 2, free = p.memory ? 1 : 0.3, zeta = cell ? 2.1 * push * free * ramp : 0, crawl = cell ? 5.5 * push * free * ramp : 0;
    const will = this.will.map((w) => ({ a: w.whole(t), b: w.wave(t), c: w.wave2(t), cx: w.cx(t) * crawl, cy: w.cy(t) * crawl, turn: w.turn(t), hard: frame ? w.hard : 1 }));
    const long4 = this.long4.fill(0), owned = this.owned.fill(0);
    for (let j = 0, k = 0; j < QY; j++) for (let i = 0; i < Q; i++, k++) {
      const a = j * V + i, b = a + 1, c = a + V, d = c + 1;
      const ax = (x[b] - x[a] + x[d] - x[c]) * Q / 2, ay = (y[b] - y[a] + y[d] - y[c]) * Q / 2, bx = (x[c] - x[a] + x[d] - x[b]) * Q / 2, by = (y[c] - y[a] + y[d] - y[b]) * Q / 2;
      const px = (x[a] + x[b] + x[c] + x[d]) / 4, py = (y[a] + y[b] + y[c] + y[d]) / 4;
      const b1 = (ax * ax + bx * bx - ay * ay - by * by) / 2, b2 = ax * ay + bx * by, size = Math.sqrt(b1 * b1 + b2 * b2);
      const half = (ax * ax + bx * bx + ay * ay + by * by) / 2, long = Math.log(Math.max(1, half + size)) / 2; // log of the longest stretch
      const far = Math.exp(long); stretch[k] = far;
      const u = label[k];
      let S1 = 0, S2 = 0, thick = paper, Fx = 0, Fy = 0;
      if (u >= 0) {
        const w = will[u];
        thick = mu * w.hard;
        if (G && size > 1e-9) {
          // Pulls back along the stretch, and much harder as it nears three times.
          const soft = 2 * G * (0.35 + 0.65 * Math.min(1, depth[k] / 22)), near = 3 * Math.min(1.7, long / 0.95) ** 4, g = soft * long * (1 + near) / size;
          S1 += g * b1; S2 += g * b2;
          thick += dt * soft * (1 + 5 * near); // looks one moment ahead, so a stiff pull can never overshoot
        }
        if (zeta) {
          let gx = ax * mx[k] + bx * my[k], gy = ay * mx[k] + by * my[k];
          const n = gx * gx + gy * gy || 1, s = along[k] * Math.PI, z = -zeta * (w.a * 0.6 + w.b * Math.cos(s) + w.c * Math.cos(2 * s)) / n;
          S1 += z * (gx * gx - gy * gy) / 2; S2 += z * gx * gy;
          Fx = w.cx; Fy = w.cy;
        }
        owned[u]++; if (far > 4.5) long4[u]++;
      }
      else if (G && long > 0.8) { // blank paper forgets, but refuses to be drawn out into threads
        const near = Math.min(1.6, long - 0.8), g = 0.9 * near / size;
        S1 += g * b1; S2 += g * b2; thick += dt * 1.5;
      }
      if (!G && long > 0.7) thick *= Math.exp(Math.min(3, 1.6 * (long - 0.7))); // worked too far, it hardens, so strain moves elsewhere
      if (back) { Fx = back * ((i + 0.5) / Q - px); Fy = back * ((j + 0.5) / Q - py); }
      const lt = Math.log(thick), U = px * M, Y = py * M;
      let ci = Math.floor(U - 0.5), cj = Math.floor(Y - 0.5), f = U - 0.5 - ci, g = Y - 0.5 - cj;
      for (let q = 0; q < 4; q++) {
        const ii = Math.min(M - 1, Math.max(0, ci + (q & 1))), jj = Math.min(MY - 1, Math.max(0, cj + (q >> 1))), w = (q & 1 ? f : 1 - f) * (q >> 1 ? g : 1 - g), n = jj * M + ii;
        wC[n] += w; muC[n] += w * lt; s1[n] += w * S1;
      }
      ci = Math.min(M - 1, Math.max(0, Math.floor(U))); cj = Math.min(MY - 1, Math.max(0, Math.floor(Y))); f = U - ci; g = Y - cj;
      for (let q = 0; q < 4; q++) {
        const w = (q & 1 ? f : 1 - f) * (q >> 1 ? g : 1 - g), n = (cj + (q >> 1)) * W + ci + (q & 1);
        wN[n] += w; muN[n] += w * lt; s2[n] += w * S2; fx[n] += w * Fx; fy[n] += w * Fy;
      }
    }
    for (let n = 0; n < M * MY; n++) if (wC[n] > 0.05) { muC[n] = Math.exp(muC[n] / wC[n]); s1[n] /= wC[n]; } else { muC[n] = paper; s1[n] = 0; }
    for (let n = 0; n < muN.length; n++) if (wN[n] > 0.05) { muN[n] = Math.exp(muN[n] / wN[n]); s2[n] /= wN[n]; fx[n] /= wN[n]; fy[n] /= wN[n]; } else { muN[n] = paper; s2[n] = 0; }
    this.tired = long4.some((n, u) => n > owned[u] * 0.18); // time to stop before the filling smears into threads
    this.pull();
  }

  // The outline of each unit is a skin. With memory it resists growing longer than it was drawn; without, it only smooths.
  pull() {
    const { p, s1, s2, MY } = this, skin = 0.09 * p.tension, h2 = 1 / (H * H);
    if (!skin) return;
    this.trace();
    for (const rim of this.rims) for (let k = 0; k < rim.n; k++) {
      const q = k + 1 < rim.n ? k + 1 : 0, dx = rim.px[q] - rim.px[k], dy = rim.py[q] - rim.py[k], len = Math.hypot(dx, dy);
      if (len < 1e-9) continue;
      const pull = p.memory ? skin * Math.max(-0.2, Math.min(2.5, len / rim.rest[k] - 1)) : skin * 0.12;
      const T = pull * h2 / len, S1 = T * (dx * dx - dy * dy) / 2, S2 = T * dx * dy;
      const U = (rim.px[k] + dx / 2) * M, Y = (rim.py[k] + dy / 2) * M;
      let ci = Math.floor(U - 0.5), cj = Math.floor(Y - 0.5), f = U - 0.5 - ci, g = Y - 0.5 - cj;
      for (let n = 0; n < 4; n++) {
        const ii = Math.min(M - 1, Math.max(0, ci + (n & 1))), jj = Math.min(MY - 1, Math.max(0, cj + (n >> 1)));
        s1[jj * M + ii] += (n & 1 ? f : 1 - f) * (n >> 1 ? g : 1 - g) * S1;
      }
      ci = Math.min(M - 1, Math.max(0, Math.floor(U))); cj = Math.min(MY - 1, Math.max(0, Math.floor(Y))); f = U - ci; g = Y - cj;
      for (let n = 0; n < 4; n++) s2[(cj + (n >> 1)) * W + ci + (n & 1)] += (n & 1 ? f : 1 - f) * (n >> 1 ? g : 1 - g) * S2;
    }
  }
  trace() {
    const { x, y } = this;
    for (const { n, at, w, px, py } of this.rims) for (let k = 0; k < n; k++) {
      const a = at[k], b = k * 4;
      px[k] = x[a] * w[b] + x[a + 1] * w[b + 1] + x[a + V] * w[b + 2] + x[a + V + 1] * w[b + 3];
      py[k] = y[a] * w[b] + y[a + 1] * w[b + 1] + y[a + V] * w[b + 2] + y[a + V + 1] * w[b + 3];
    }
  }

  // out = B^T(thickness * B psi), or B^T(stress) when a is null. B gives the two strain rates of the flow.
  strain(a, out) {
    const { full, muC, muN, s1, s2, MY } = this, h2 = 1 / (H * H);
    out.fill(0);
    if (a) for (let j = 0; j < MY - 1; j++) for (let i = 0; i < K; i++) full[(j + 1) * W + i + 1] = a[j * K + i];
    const add = (i, j, v) => { if (i > 0 && j > 0 && i < M && j < MY) out[(j - 1) * K + i - 1] += v; };
    if (a && this.fingers.length) for (let j = 1; j < MY; j++) for (let i = 1; i < M; i++) {
      const n = j * W + i, g = this.hold[n] * h2 / 4;
      if (!g) continue;
      const vx = g * (full[n + W] - full[n - W]), vy = g * (full[n + 1] - full[n - 1]);
      add(i, j + 1, vx); add(i, j - 1, -vx); add(i + 1, j, vy); add(i - 1, j, -vy);
    }
    for (let j = 0; j < MY; j++) for (let i = 0; i < M; i++) {
      const n = j * W + i, v = 2 * h2 * (a ? muC[j * M + i] * 2 * h2 * (full[n] - full[n + 1] - full[n + W] + full[n + W + 1]) : s1[j * M + i]);
      if (!v) continue;
      add(i, j, v); add(i + 1, j, -v); add(i, j + 1, -v); add(i + 1, j + 1, v);
    }
    for (let j = 1; j < MY; j++) for (let i = 1; i < M; i++) {
      const n = j * W + i, v = h2 * (a ? muN[n] * h2 * (full[n + W] + full[n - W] - full[n + 1] - full[n - 1]) : s2[n]);
      if (!v) continue;
      add(i, j + 1, v); add(i, j - 1, v); add(i + 1, j, -v); add(i - 1, j, -v);
    }
  }

  // 0 while the picture is true, 1 when it is bent about as far as its mesh can show. Then the fingers slip and the drawing pulls home.
  strained() { return Math.min(3, (this.worn / FRAY) ** 2); }

  // A fingertip carries what is under it along, as if by friction.
  touch() {
    const { fx, fy, hold, fingers, MY } = this, grip = GRIP / (1 + 3 * this.strained()), wide = 0.035 + 0.07 * this.p.push;
    hold.fill(0);
    for (const f of fingers) for (let j = 1; j < MY; j++) for (let i = 1; i < M; i++) {
      const far = ((i * H - f.x) ** 2 + (j * H - f.y) ** 2) / (wide * wide);
      if (far > 6) continue;
      const n = j * W + i, g = grip * Math.exp(-far * far);
      hold[n] += g; fx[n] += g * f.vx; fy[n] += g * f.vy;
    }
  }

  solve(ramp, dt) {
    const { psi, r, z, d, Ad, rhs, fx, fy, p, MY, page } = this, KY = MY - 1, all = psi.length;
    this.gather(ramp, dt);
    if (p.drive === 'touch') this.touch();
    this.strain(null, rhs);
    for (let i = 0; i < all; i++) rhs[i] = -rhs[i];
    // Crawling: a push on the page itself, not on a neighbor.
    if (p.drive === 'cell' || p.drive === 'touch') for (let j = 1; j < MY; j++) for (let i = 1; i < M; i++) rhs[(j - 1) * K + i - 1] += (fx[(j - 1) * W + i] - fx[(j + 1) * W + i] - fy[j * W + i - 1] + fy[j * W + i + 1]) / (2 * H);
    // The frame drags along itself: opposite walls in opposite directions shear, all four in pairs squeeze.
    if (p.drive === 'frame') {
      const pull = (p.memory ? 1.3 : 0.3) * p.push * ramp * 1 / (H * H);
      const drag = [0, 1, 2, 3].map((w) => { const a = this.wall[w][0](this.t) * 0.25, b = this.wall[w][1](this.t) * 0.3; return (s) => (this.lean.shear * (w < 2 ? 1 : 0.35) + a) * Math.sin(Math.PI * s) + (this.lean.squeeze * [1, -1, 1, -1][w] + b) * Math.sin(TAU * s); });
      for (let i = 1; i < M; i++) { rhs[i - 1] += pull * drag[0](i / M); rhs[(KY - 1) * K + i - 1] += pull * drag[1](i / M); }
      for (let j = 1; j < MY; j++) { rhs[(j - 1) * K] += pull * drag[2](j / MY); rhs[(j - 1) * K + K - 1] += pull * drag[3](j / MY); }
    }
    // Conjugate gradients, started from the last moment's flow.
    this.strain(psi, Ad);
    let size = 0, rz = 0;
    for (let i = 0; i < all; i++) r[i] = rhs[i] - Ad[i];
    heal(rhs, z, page); for (let i = 0; i < all; i++) size += rhs[i] * z[i];
    heal(r, z, page); for (let i = 0; i < all; i++) { d[i] = z[i]; rz += r[i] * z[i]; }
    let n = 0;
    for (; n < 14 && rz > size * 4e-4; n++) {
      this.strain(d, Ad);
      let dAd = 0; for (let i = 0; i < all; i++) dAd += d[i] * Ad[i];
      const a = rz / dAd; for (let i = 0; i < all; i++) { psi[i] += a * d[i]; r[i] -= a * Ad[i]; }
      heal(r, z, page);
      let next = 0; for (let i = 0; i < all; i++) next += r[i] * z[i];
      const b = next / rz; rz = next; for (let i = 0; i < all; i++) d[i] = z[i] + b * d[i];
    }
    this.rounds = n; this.left = Math.sqrt(rz / (size || 1));
  }

  // Free currents that ignore the drawing.
  swirl(ramp) {
    const { psi, p, t, MY } = this;
    psi.fill(0);
    for (const e of this.eddies) {
      const g = 0.05 * p.push * ramp * e.s * e.w(t);
      for (let j = 0; j < MY - 1; j++) { const s = g * Math.sin(Math.PI * e.b * (j + 1) / MY); for (let i = 0; i < K; i++) psi[j * K + i] += s * Math.sin(Math.PI * e.a * (i + 1) / M); }
    }
    this.gather(0, 0);
  }

  // Carries every mesh point along the flow (RK4). psi is a cubic spline, mirrored at the frame, so the flow keeps area exactly.
  carry(dt) {
    const { x, y, pad, z: psi, page, MY, QY, T } = this, P = M + 3, PY = MY + 3;
    heal(this.psi, psi, page, page.CALM);
    pad.fill(0);
    for (let j = 0; j < MY - 1; j++) for (let i = 0; i < K; i++) pad[(j + 2) * P + i + 2] = psi[j * K + i];
    for (let k = 0; k < P; k++) { pad[k] = -pad[2 * P + k]; pad[(PY - 1) * P + k] = -pad[(PY - 3) * P + k]; }
    for (let k = 0; k < PY; k++) { pad[k * P] = -pad[k * P + 2]; pad[k * P + P - 1] = -pad[k * P + P - 3]; }
    // Never faster than about half a page a second. Scaling psi keeps every rule intact.
    let steep = 0;
    for (let n = P + 1; n < P * (PY - 1) - 1; n++) steep = Math.max(steep, (pad[n + 1] - pad[n - 1]) ** 2 + (pad[n + P] - pad[n - P]) ** 2);
    steep = Math.sqrt(steep) * M / 2;
    const most = this.p.drive === 'touch' ? 3 : 0.45; // a finger is quicker
    if (steep > most) for (let n = 0; n < pad.length; n++) pad[n] *= most / steep;
    let vx = 0, vy = 0;
    const flow = (px, py) => {
      const U = Math.min(1, Math.max(0, px)) * M, Y = Math.min(T, Math.max(0, py)) * M, i = Math.min(M - 1, Math.floor(U)), j = Math.min(MY - 1, Math.floor(Y)), a = U - i, b = Y - j;
      const a1 = 1 - a, b1 = 1 - b, u0 = a1 * a1 * a1 / 6, u3 = a * a * a / 6, u1 = (3 * a * a * a - 6 * a * a + 4) / 6, u2 = 1 - u0 - u1 - u3, w0 = b1 * b1 * b1 / 6, w3 = b * b * b / 6, w1 = (3 * b * b * b - 6 * b * b + 4) / 6, w2 = 1 - w0 - w1 - w3;
      const du0 = -a1 * a1 / 2, du3 = a * a / 2, du1 = (9 * a * a - 12 * a) / 6, du2 = -du0 - du1 - du3, dw0 = -b1 * b1 / 2, dw3 = b * b / 2, dw1 = (9 * b * b - 12 * b) / 6, dw2 = -dw0 - dw1 - dw3;
      let n = j * P + i, c0, c1, c2, c3;
      vx = 0; vy = 0;
      c0 = pad[n]; c1 = pad[n + 1]; c2 = pad[n + 2]; c3 = pad[n + 3]; vx += dw0 * (u0 * c0 + u1 * c1 + u2 * c2 + u3 * c3); vy -= w0 * (du0 * c0 + du1 * c1 + du2 * c2 + du3 * c3); n += P;
      c0 = pad[n]; c1 = pad[n + 1]; c2 = pad[n + 2]; c3 = pad[n + 3]; vx += dw1 * (u0 * c0 + u1 * c1 + u2 * c2 + u3 * c3); vy -= w1 * (du0 * c0 + du1 * c1 + du2 * c2 + du3 * c3); n += P;
      c0 = pad[n]; c1 = pad[n + 1]; c2 = pad[n + 2]; c3 = pad[n + 3]; vx += dw2 * (u0 * c0 + u1 * c1 + u2 * c2 + u3 * c3); vy -= w2 * (du0 * c0 + du1 * c1 + du2 * c2 + du3 * c3); n += P;
      c0 = pad[n]; c1 = pad[n + 1]; c2 = pad[n + 2]; c3 = pad[n + 3]; vx += dw3 * (u0 * c0 + u1 * c1 + u2 * c2 + u3 * c3); vy -= w3 * (du0 * c0 + du1 * c1 + du2 * c2 + du3 * c3);
      vx *= M; vy *= M;
    };
    let top = 0;
    const brief = this.p.drive === 'touch'; // its moments are so short that the midpoint alone is exact enough
    for (let j = 0, k = 0; j <= QY; j++) for (let i = 0; i < V; i++, k++) {
      const X = x[k], Z = y[k];
      flow(X, Z); const ax = vx, ay = vy; top = Math.max(top, ax * ax + ay * ay);
      flow(X + ax * dt / 2, Z + ay * dt / 2); let mx = vx, my = vy;
      if (!brief) {
        const bx = vx, by = vy;
        flow(X + bx * dt / 2, Z + by * dt / 2); const cx = vx, cy = vy;
        flow(X + cx * dt, Z + cy * dt);
        mx = (ax + 2 * bx + 2 * cx + vx) / 6; my = (ay + 2 * by + 2 * cy + vy) / 6;
      }
      x[k] = i === 0 ? 0 : i === Q ? 1 : X + dt * mx;
      y[k] = j === 0 ? 0 : j === QY ? T : Z + dt * my;
    }
    this.top = Math.sqrt(top);
  }

  // One saved moment later. The push builds up gently at the start.
  step(dt, ease = 1) {
    const ramp = Math.min(1, (this.t + dt) / 1.5) * ease, parts = this.parts;
    for (let n = 0; n < parts; n++) {
      if (this.p.drive === 'swirl') this.swirl(ramp); else this.solve(ramp, dt / parts);
      this.carry(dt / parts);
      this.t += dt / parts;
    }
    if (this.off() > 0.004) this.tired = true;
  }

  // One short moment under the fingers, `reach` being where each of them is now. A step that would bend the picture
  // past what its mesh can show is not taken: the drawing has no more give that way, but still moves in any other.
  follow(reach, dt) {
    const was = this.worn, x = this.x.slice(), y = this.y.slice();
    const next = [];
    this.home = false;
    for (const { id, x: gx, y: gy } of reach) {
      const f = this.fingers.find((o) => o.id === id) ?? { at: [gx, gy] }, dx = gx - f.at[0], dy = gy - f.at[1], far = Math.hypot(dx, dy), by = far ? Math.min(1, STRIDE / far) : 0;
      next.push({ id, at: [f.at[0] + dx * by, f.at[1] + dy * by], x: f.at[0] + dx * by / 2, y: f.at[1] + dy * by / 2, vx: dx * by / dt, vy: dy * by / dt });
    }
    this.fingers = next;
    this.solve(1, dt);
    this.carry(dt);
    this.t += dt;
    this.worn = this.off();
    if (this.worn > 0.012 && this.worn > was) { this.x = x; this.y = y; this.worn = was; this.top = 0; }
  }

  // Goes on from a saved moment: x, y of each mesh point, 0 to 65535.
  set(frame) { for (let k = 0; k < this.x.length; k++) { this.x[k] = frame[k * 2] / 65535; this.y[k] = (frame[k * 2 + 1] / 65535) * this.T; } this.worn = this.off(); this.home = false; }

  // Slips the last bit back to where it was drawn. True once everything is there.
  settle(dt) {
    const { x, y } = this, slip = (by) => { let far = 0; for (let k = 0; k < x.length; k++) { const dx = (k % V) / Q - x[k], dy = Math.floor(k / V) / Q - y[k]; far = Math.max(far, Math.abs(dx), Math.abs(dy)); x[k] += dx * by; y[k] += dy * by; } return far; };
    if (slip(Math.min(1, dt * 4)) > 4e-4) return false;
    slip(1); this.psi.fill(0); this.worn = 0;
    return (this.home = true);
  }

  // Area of each unit's visible shape, from its outline.
  areas() {
    this.trace();
    const out = new Float64Array(this.scene.units);
    for (const { unit, n, px, py } of this.rims) { let s = 0; for (let i = 0, j = n - 1; i < n; j = i++) s += px[j] * py[i] - px[i] * py[j]; out[unit] += s / 2; }
    return out;
  }
  // The picture is only as true as its mesh. A run ends before any unit looks even half a percent bigger or smaller.
  off() {
    const now = this.areas();
    this.first ??= new Flow(this.scene, this.p).areas();
    return Math.max(...now.map((a, u) => Math.abs(a / this.first[u] - 1)));
  }
}
