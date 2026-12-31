// Turns a drawing into what the flow needs: which unit owns each spot, its grain (the line the player drew) and its outline.
import { SIZE, dist, heightOf, loops, makeField, resample, rowsFor, sample } from './field.js';
import { stack } from './drawing.js';
import { Q, downFor } from './flow.js';

export function makeScene(territories) {
  const list = stack(territories); // the last one lies on top
  const height = heightOf(list[0].phi), { QY } = downFor(height), size = Q * QY;
  const label = new Int8Array(size).fill(-1), depth = new Float32Array(size), mx = new Float32Array(size), my = new Float32Array(size), along = new Float32Array(size);
  const page = makeField((x, y) => Math.max(-x, -y, x - SIZE, y - height), undefined, rowsFor(height));
  let cover = null;
  const rims = [], shown = [];
  for (let u = list.length - 1; u >= 0; u--) {
    const t = list[u], visible = t.phi.map((v, i) => Math.max(v, page[i], cover ? -cover[i] : -1e3));
    cover = cover ? cover.map((v, i) => Math.min(v, t.phi[i])) : Float32Array.from(t.phi);
    shown[u] = visible;
    for (const l of loops(visible.map((v) => -v), 0.01, 40)) rims.push({ unit: u, pts: resample(l, 7, true) });
  }
  for (let j = 0, k = 0; j < QY; j++) for (let i = 0; i < Q; i++, k++) {
    const x = ((i + 0.5) / Q) * SIZE, y = ((j + 0.5) / QY) * height;
    let best = 0;
    for (let u = 0; u < list.length; u++) { const v = sample(shown[u], x, y); if (v < best) { best = v; label[k] = u; } }
    depth[k] = -best;
    if (label[k] < 0) continue;
    const line = list[label[k]].line;
    let near = Infinity, at = 0;
    for (let q = 0; q < line.length; q++) { const d = dist(line[q], [x, y]); if (d < near) { near = d; at = q; } }
    const a = line[Math.max(0, at - 2)], b = line[Math.min(line.length - 1, at + 2)], m = dist(a, b) || 1;
    mx[k] = (b[0] - a[0]) / m; my[k] = (b[1] - a[1]) / m; along[k] = at / Math.max(1, line.length - 1);
  }
  return { units: list.length, label, depth, mx, my, along, rims, list, height };
}

// The heavy outlines, taken from the picture itself, without the parts that another unit covers.
export function heavyLines(svg, scene) {
  const { list } = scene, segments = [], owners = []; // each segment with the place of its shape in the list
  const clean = svg.replace(/<g data-territory="(\d+)"[\s\S]*?(?=<g data-territory=|<\/svg>)/g, (part, n) => {
    if (/^<g data-territory="\d+" (opacity|style)=/.test(part)) return part; // keep faint outlines with the artwork
    const u = list.findIndex((t) => t.n === Number(n)), above = list.slice(u + 1);
    return part.replace(/<path fill="none" stroke-width="(2\.8|3\.4)" d="([^"]*)"\/>/, (_, w, d) => {
      for (const loop of d.split('Z').filter(Boolean)) {
        const pts = resample(loop.slice(1).split('L').map((p) => p.split(' ').map(Number)), 6, true);
        const ok = pts.map(([x, y]) => x > -1 && y > -1 && x < SIZE + 1 && y < scene.height + 1 && !above.some((t) => sample(t.phi, x, y) < -0.8));
        pts.forEach((p, i) => { const q = (i + 1) % pts.length; if (ok[i] && ok[q]) { segments.push(...p, ...pts[q], Number(w)); owners.push(u); } });
      }
      return '';
    });
  });
  return { clean, segments: new Float32Array(segments), owners };
}
