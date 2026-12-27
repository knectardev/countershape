// Textures drawn by hand: a few strokes on a square pad. `seedling.js` grows them into a fill. The first ones
// repeated as square tiles instead; they still do, so that the drawings that used them keep their look.
// A stroke is a line, a shape (a loop that closed, which takes color) or a dot.
import { dist, middle, sample } from './field.js';

export const TILE = 200;
export const PENS = [5, 10, 18];
export const TEXTURE = { strokes: 40, points: 48, total: 480, reach: [-300, 500], sizes: [220, 165, 122, 90, 64] };
export const DOTS = PENS.map((w) => w * 1.25);

// A texture is named after the turn that drew it, so one name always means one texture.
export const textureId = (n) => `drawn${n}`;
export const textureTurn = (tissue) => Number(/^drawn(\d+)$/.exec(tissue)?.[1] ?? 0);
export const texturesIn = (turns) => Object.fromEntries(turns.filter((t) => t.texture).map((t) => [textureId(t.n), t.texture]));

export const pairs = (at) => at.flatMap((v, i) => (i % 2 ? [] : [[v, at[i + 1]]]));
const f = (n) => String(Math.round(n * 10) / 10);
const half = (a, b) => `${f((a[0] + b[0]) / 2)} ${f((a[1] + b[1]) / 2)}`;

// A smooth path for one stroke. `place` moves a tile point to where it is drawn.
export function strokePath({ kind, pen, at }, place = (p) => p, scale = 1) {
  const p = pairs(at).map(place);
  if (kind === 'dot') { const r = DOTS[pen - 1] * scale; return `M${f(p[0][0] - r)} ${f(p[0][1])}a${f(r)} ${f(r)} 0 1 0 ${f(2 * r)} 0a${f(r)} ${f(r)} 0 1 0 ${f(-2 * r)} 0Z`; }
  if (kind === 'shape') return `M${half(p.at(-1), p[0])}${p.map((q, i) => `Q${q.map(f).join(' ')} ${half(q, p[(i + 1) % p.length])}`).join('')}Z`;
  return `M${p[0].map(f).join(' ')}${p.slice(1, -1).map((q, i) => `Q${q.map(f).join(' ')} ${half(q, p[i + 2])}`).join('')}L${p.at(-1).map(f).join(' ')}`;
}

export function inside([x, y], poly) {
  let odd = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [a, b] = poly[i], [c, d] = poly[j]; if (b > y !== d > y && x < ((c - a) * (y - b)) / (d - b) + a) odd = !odd; }
  return odd;
}

// How the copies sit. Shuffle walks through these; variation 0 is the tile exactly as it was drawn.
const LAYS = [
  { shift: 0, kinds: 1, kind: () => 0 }, // in rows
  { shift: 0.5, kinds: 1, kind: () => 0 }, // like bricks
  { shift: 0, kinds: 2, kind: (i) => i & 1 }, // every other column mirrored
  { shift: 0, kinds: 4, kind: (i, j) => (i + 2 * j) & 3 }, // each one a quarter turn on
];

export function paintTexture({ D, deep, box, peak }, { texture, fill, color, ink, dark, id }) {
  const size = TEXTURE.sizes[fill.grain - 1], k = size / TILE, lay = LAYS[fill.roll % 4], a = fill.roll < 4 ? 0 : ((fill.roll * 53) % 360) * (Math.PI / 180);
  const [cos, sin] = [Math.cos(a), Math.sin(a)], spin = ([x, y]) => [x * cos - y * sin, x * sin + y * cos];
  const pose = (kind) => ([x, y]) => {
    let p = [(x - TILE / 2) * k, (y - TILE / 2) * k];
    if (lay.kinds === 2 && kind) p = [-p[0], p[1]];
    if (lay.kinds === 4) for (let q = 0; q < kind; q++) p = [-p[1], p[0]];
    return spin(p);
  };
  const parts = texture.strokes.map((s) => {
    const pts = pairs(s.at), c = s.kind === 'shape' ? middle(pts) : pts[0];
    const probe = s.kind === 'line' ? pts : [c, ...pts, ...pts.map((p) => [(p[0] + c[0]) / 2, (p[1] + c[1]) / 2])];
    return { s, c, pts, r: s.kind === 'dot' ? DOTS[s.pen - 1] * k : (pts.reduce((sum, p) => sum + dist(p, c), 0) / pts.length) * k, probe };
  });
  // What each colored piece lies on, so that it never disappears into it.
  parts.forEach((part, i) => { part.under = parts.slice(0, i).findLastIndex((q) => q.s.kind === 'shape' && inside(part.c, q.pts)); });

  const reach = Math.ceil((Math.max(...[[0, 1], [2, 1], [0, 3], [2, 3]].map(([i, j]) => dist(peak, [box[i], box[j]]))) * 1.1) / size) + 3, spots = [];
  for (let j = -reach; j <= reach; j++) for (let i = -reach; i <= reach; i++) {
    const o = spin([(i + (j & 1) * lay.shift) * size, j * size]);
    spots.push({ i, j, kind: lay.kind(i, j), x: peak[0] + o[0], y: peak[1] + o[1], skins: [] });
  }
  const used = new Set(), defs = [];
  let html = '';
  parts.forEach((part, n) => {
    const { s, c, r, probe, under } = part, poses = Array.from({ length: lay.kinds }, (_, kind) => { const at = pose(kind); return { mid: at(c), probe: probe.map(at) }; });
    const groups = new Map(), wide = f(Math.max(1, PENS[s.pen - 1] * k));
    for (const spot of spots) {
      const { mid, probe: seen } = poses[spot.kind];
      if (!seen.some(([x, y]) => sample(D, spot.x + x, spot.y + y) > 0)) continue;
      let skin = 'none';
      if (s.kind !== 'line') {
        const x = spot.x + mid[0], y = spot.y + mid[1], ground = spot.skins[under] ?? color.ground, piece = { x, y, r, parity: (spot.i + spot.j + n) & 1, depth: sample(D, x, y) / deep, avoid: ground };
        for (let go = 0; go < 6; go++) { skin = color(piece); if (skin !== dark && skin !== ground) break; }
        spot.skins[n] = skin;
      }
      const name = `${id}${spot.kind}s${n}`;
      if (!used.has(name)) { used.add(name); defs.push(`<path id="${name}" d="${strokePath(s, pose(spot.kind), k)}"/>`); }
      groups.set(skin, `${groups.get(skin) ?? ''}<use href="#${name}" x="${f(spot.x)}" y="${f(spot.y)}"/>`);
    }
    for (const [skin, uses] of groups) html += `<g fill="${ink(skin)}" stroke-width="${s.kind === 'dot' ? f(Math.min(2.2, Math.max(1, wide / 2))) : wide}">${uses}</g>`;
  });
  return { html, defs: defs.join('') };
}
