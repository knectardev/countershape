// The empty space around a drawing, made visible: thin lines that follow every shape at an even distance, like the
// contours of a map. The lines flow to their new places when a shape grows or a finger draws.
import { still } from './stage.js';

const FIRST = 15, GAP = 7.5, WIDEN = 0.34; // where the lines start and how they spread, in screen pixels
const FAR = 1e9, DEEPEST = 54;

// Squared distances along one row or column (Felzenszwalb and Huttenlocher).
function sweep(grid, from, step, n, f, v, z) {
  let k = 0;
  v[0] = 0; z[0] = -FAR; z[1] = FAR; f[0] = grid[from];
  for (let q = 1; q < n; q++) {
    f[q] = grid[from + q * step];
    let s;
    do { const r = v[k]; s = (f[q] - f[r] + q * q - r * r) / (q - r) / 2; } while (s <= z[k] && --k > -1);
    k++;
    v[k] = q; z[k] = s; z[k + 1] = FAR;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    grid[from + q * step] = f[v[k]] + (q - v[k]) ** 2;
  }
}

export function makeContours(canvas) {
  const ctx = canvas.getContext('2d'), mask = document.createElement('canvas'), pen = mask.getContext('2d', { willReadFrequently: true });
  let w = 0, h = 0, cell = 5, cols = 0, rows = 0, goal, now, soft, level, f, v, z, raf = 0, last = 0, pace = 300, moving = false;
  const finger = { x: 0, y: 0, off: 160, want: 160 }; // the lines also bend around a mouse

  function size() {
    const ratio = canvas.clientWidth * canvas.clientHeight > 2.6e6 ? 1 : 2; // hairlines need the finer grid on a plain screen too
    w = canvas.clientWidth; h = canvas.clientHeight;
    canvas.width = Math.round(w * ratio); canvas.height = Math.round(h * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    cell = Math.min(9, Math.max(4, Math.sqrt((w * h) / 34000)));
    cols = Math.ceil(w / cell) + 2; rows = Math.ceil(h / cell) + 2;
    mask.width = cols; mask.height = rows;
    const n = cols * rows, long = Math.max(cols, rows);
    [goal, now, soft, level] = [0, 0, 0, 0].map(() => new Float32Array(n));
    f = new Float64Array(long); v = new Int32Array(long); z = new Float64Array(long + 1);
  }

  // `paint` draws everything the lines keep clear of, in screen pixels.
  function measure(paint) {
    pen.setTransform(1, 0, 0, 1, 0, 0);
    pen.clearRect(0, 0, cols, rows);
    pen.setTransform(1 / cell, 0, 0, 1 / cell, 1, 1);
    pen.fillStyle = pen.strokeStyle = '#fff';
    paint(pen);
    const { data } = pen.getImageData(0, 0, cols, rows), n = cols * rows, grid = new Float64Array(n);
    for (let i = 0; i < n; i++) { const a = data[i * 4 + 3] / 255; grid[i] = a === 0 ? 1e8 : Math.max(0, 0.5 - a) ** 2; }
    for (let x = 0; x < cols; x++) sweep(grid, x, cols, rows, f, v, z);
    for (let y = 0; y < rows; y++) sweep(grid, y * cols, 1, cols, f, v, z);
    for (let i = 0; i < n; i++) goal[i] = Math.min(Math.sqrt(grid[i]) * cell, 900);
    for (let round = 0; round < 2; round++) { blur(goal, soft, 1, cols); blur(soft, goal, cols, cols); }
  }
  function blur(a, b, step) {
    const n = cols * rows;
    for (let i = 0; i < n; i++) b[i] = (a[i - step] ?? a[i]) * 0.25 + a[i] * 0.5 + (a[i + step] ?? a[i]) * 0.25;
    if (step === 1) for (let y = 0; y < rows; y++) { b[y * cols] = a[y * cols]; b[y * cols + cols - 1] = a[y * cols + cols - 1]; } // rows do not run into each other
  }

  function draw() {
    const n = cols * rows, near = finger.off < 150;
    for (let i = 0; i < n; i++) {
      let d = now[i];
      if (near) {
        const p = Math.hypot(((i % cols) - 0.5) * cell - finger.x, (Math.floor(i / cols) - 0.5) * cell - finger.y) + finger.off, k = 46, m = Math.max(k - Math.abs(d - p), 0) / k;
        d = Math.min(d, p) - m * m * k * 0.25;
      }
      level[i] = d <= FIRST ? (d - FIRST) / GAP : (Math.sqrt(GAP * GAP + 4 * WIDEN * (d - FIRST)) - GAP) / (2 * WIDEN);
    }
    const lines = [];
    for (let y = 0; y < rows - 1; y++) for (let x = 0; x < cols - 1; x++) {
      const i = y * cols + x, a = level[i], b = level[i + 1], c = level[i + cols + 1], d = level[i + cols];
      const lo = Math.max(0, Math.ceil(Math.min(a, b, c, d))), hi = Math.min(DEEPEST, Math.floor(Math.max(a, b, c, d)));
      for (let k = lo; k <= hi; k++) {
        const path = (lines[k] ??= new Path2D()), x0 = (x - 0.5) * cell, y0 = (y - 0.5) * cell;
        let down = true;
        const cross = (p, q, px, py, qx, qy) => {
          if (p > k === q > k) return;
          const t = (k - p) / (q - p), X = x0 + (px + (qx - px) * t) * cell, Y = y0 + (py + (qy - py) * t) * cell;
          if (down) path.moveTo(X, Y); else path.lineTo(X, Y);
          down = !down;
        };
        cross(a, b, 0, 0, 1, 0); cross(b, c, 1, 0, 1, 1); cross(c, d, 1, 1, 0, 1); cross(d, a, 0, 1, 0, 0);
      }
    }
    ctx.clearRect(0, 0, w, h);
    ctx.lineCap = 'butt';
    lines.forEach((path, k) => {
      const main = k % 5 === 0;
      ctx.lineWidth = main ? 1.3 : 0.8;
      ctx.strokeStyle = `rgba(244,244,241,${(main ? 0.2 : 0.09) + (main ? 0.62 : 0.4) * Math.exp(-k / 11)})`;
      ctx.stroke(path);
    });
  }

  function tick(time) {
    raf = 0;
    const dt = Math.min(400, time - (last || time - 16));
    last = time;
    let most = 0;
    if (moving) {
      const by = 1 - Math.exp(-dt / pace), n = cols * rows;
      for (let i = 0; i < n; i++) { const d = goal[i] - now[i]; now[i] += d * by; if (d > most) most = d; else if (-d > most) most = -d; }
      if (most < 0.25) { now.set(goal); moving = false; }
    }
    finger.off += (finger.want - finger.off) * (1 - Math.exp(-dt / 220));
    if (Math.abs(finger.want - finger.off) < 0.5) finger.off = finger.want;
    draw();
    if (moving || finger.off !== finger.want) wake(); else last = 0;
  }
  const wake = () => { raf ||= requestAnimationFrame(tick); };

  size();
  return {
    size,
    // Follows a new picture. `ms` is about how long the lines take to get there; without it they are there at once.
    follow(paint, ms = 0) {
      if (!w || !h) return;
      measure(paint);
      pace = ms / 3;
      if (!ms || still()) { now.set(goal); moving = false; } else moving = true;
      wake();
    },
    point(x, y) { if (still()) return; finger.x = x; finger.y = y; finger.want = 0; wake(); },
    leave() { finger.want = 160; wake(); },
  };
}
