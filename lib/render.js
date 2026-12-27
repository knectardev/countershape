import { BOXES, HATCH, colorist, contrast } from './color.js';
import { N, SIZE, clamp, distance, heightOf, loops, makeField, noise, random, rowsOf, sample, simplify } from './field.js';
import { HABITS, expandLine } from './habits.js';
import { growSketch } from './seedling.js';
import { sketchbook } from './sketchbook.js';
import { paintTexture } from './texture.js';
import { tissues } from './tissue.js';

const f = (n) => String(Math.round(n * 10) / 10);
const escape = (text) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
// Every point passes through the same slight tremor, so nothing looks ruled.
const hand = ([x, y]) => [x + noise(x / 21, y / 21, 1) * 1.7, y + noise(x / 21, y / 21, 2) * 1.7];
const poly = (pts) => `M${pts.map((p) => hand(p).map(f).join(' ')).join('L')}Z`;
const open = (pts) => `M${pts.map((p) => hand(p).map(f).join(' ')).join('L')}`;
const rounded = (pts) => {
  const q = pts.map(hand), mid = (i) => { const a = q[i % q.length], b = q[(i + 1) % q.length]; return `${f((a[0] + b[0]) / 2)} ${f((a[1] + b[1]) / 2)}`; };
  return `M${mid(q.length - 1)}${q.map((p, i) => `Q${p.map(f).join(' ')} ${mid(i)}`).join('')}Z`;
};
const outline = (list) => list.map((l) => poly(simplify(l, 0.45))).join('');

export const GRAINS = [30, 23, 17.5, 13.5, 10.5];

// Clears islands too small to hold a filling.
function dropCrumbs(phi) {
  const seen = new Uint8Array(phi.length);
  for (let start = 0; start < phi.length; start++) {
    if (seen[start] || phi[start] >= 0) continue;
    const island = [start];
    seen[start] = 1;
    for (let k = 0; k < island.length; k++) for (const step of [1, -1, N, -N]) { const q = island[k] + step; if (phi[q] < 0 && !seen[q]) { seen[q] = 1; island.push(q); } }
    if (island.length < 110) for (const k of island) phi[k] = 2;
  }
}

// The channel of open page that an island keeps between itself and everything else.
export const CHANNEL = 14;
// An island is one piece, so parts that other growth cuts off are dropped.
function largestPiece(phi) {
  const seen = new Uint8Array(phi.length);
  let best = [];
  for (let start = 0; start < phi.length; start++) {
    if (seen[start] || phi[start] >= 0) continue;
    const piece = [start];
    seen[start] = 1;
    for (let k = 0; k < piece.length; k++) for (const step of [1, -1, N, -N]) { const q = piece[k] + step; if (phi[q] < 0 && !seen[q]) { seen[q] = 1; piece.push(q); } }
    const [small, large] = piece.length > best.length ? [best, piece] : [piece, best];
    for (const k of small) phi[k] = 8;
    best = large;
  }
}

// What the drawing has grown so far. Each territory keeps its own field.
export function grow(body, stroke, seed, height = SIZE, over = Boolean(HABITS[stroke.habit].over)) {
  const form = expandLine(stroke, seed, body ? heightOf(body) : height);
  // New growth flows into the crevices where it meets the drawing, then stops at the drawing's edge.
  const web = stroke.reach * 2.2;
  const phi = form.field.map((v, i) => {
    if (body && stroke.apart) return Math.max(v, CHANNEL - body[i]);
    if (!body || over) return v;
    const edge = Math.max(body[i], 0), h = Math.max(web - Math.abs(v - edge), 0) / web;
    return Math.max(Math.min(v, edge) - h * h * web * 0.25 + 1.5, -body[i] - 3);
  });
  dropCrumbs(phi);
  if (stroke.apart) largestPiece(phi);
  return { ...form, habit: stroke.habit, over, ...(stroke.apart ? { apart: 1 } : {}), phi, seed, body: body ? body.map((v, i) => Math.min(v, phi[i])) : phi };
}

// Keeps true distances outside the drawing, however many growths it is made of.
export function settle(body) {
  const away = distance(body, 1);
  return body.map((v, i) => (v > 0 ? away[i] : v));
}

const FRAMES = { swell: [7, 4.5], tendril: [5.5], crag: [4.5, 4.5, 4.5], fan: [], lattice: [], stair: [5.5, 6.5], void: [] };

function measure(t) {
  if (t.D) return t;
  const D = distance(t.phi), height = heightOf(D);
  let deep = 0, peak = t.line[0];
  const box = [2e3, 2e3, -2e3, -2e3];
  for (const l of loops(D, 0.5, 30)) for (const [x, y] of l) { box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y); }
  makeField((x, y, i) => { if (D[i] > deep && x > 0 && y > 0 && x < SIZE && y < height) { deep = D[i]; peak = [x, y]; } return 0; }, undefined, rowsOf(D));
  const bands = deep > 24 ? FRAMES[t.habit] : [];
  return Object.assign(t, { D, deep, peak, box, bands, rim: bands.reduce((a, b) => a + b, 1) });
}

const title = (turn, words) => (turn?.author ? `<title>Turn ${turn.n} by ${escape(turn.author.name)}: ${escape(words)}</title>` : '');
const who = (turn) => (turn ? ` data-turn="${turn.n}"${turn.author ? ` data-author="${escape(turn.author.name)}" data-player="${turn.author.id}"` : ''}` : '');

// The rim and marks that belong to whoever drew the line.
function frame(t, box, scope) {
  measure(t);
  const { dark, colors, paper } = BOXES[box], rnd = random(`${t.seed}:frame`), set = rnd.shuffle(colors);
  let level = 0.6, under = '';
  t.bands.forEach((w, i) => {
    const color = t.habit === 'crag' ? paper : t.habit === 'stair' && !i ? dark : set[i];
    under += `<path fill="${color}" d="${outline(loops(t.D, level, 20))}"/>`;
    level += w;
  });
  const edge = outline(loops(t.D, 0.6, 20)), inner = outline(loops(t.D, t.rim, 20));
  let marks = `<path fill="none" stroke-width="${t.over ? 3.4 : 2.8}" d="${edge}"/>`;
  if (t.boxes) marks += `<path fill="none" stroke-width="1.8" clip-path="url(#${scope}k${t.n})" d="${t.boxes.map(([x, y, a, u, v]) => { const c = Math.cos(a), s = Math.sin(a), e = [x + c * u, y + s * u]; return open([[e[0] - s * v, e[1] + c * v], [e[0] + s * v, e[1] - c * v]]); }).join('')}"/>`;
  if (t.bars) {
    const free = (p) => sample(t.phi, ...p) < 6;
    marks += `<path fill="none" stroke-width="${f(clamp(t.unit * 0.13, 5, 9))}" stroke-linecap="square" clip-path="url(#${scope}k${t.n})" d="${t.bars.map(open).join('')}"/>`;
    marks += t.nodes.filter(free).map(([x, y, r]) => { const p = hand([x, y]); return `<circle cx="${f(p[0])}" cy="${f(p[1])}" r="${f(Math.max(4.5, r))}" fill="${rnd.pick(set.slice(0, 3))}" stroke-width="2"/>`; }).join('');
  }
  return { under, marks, edge, inner };
}

function tissue(t, fill, box, scope, texture) {
  measure(t);
  const rnd = random(`${t.seed}:${texture?.grown ? 'sketch' : fill.tissue}:${fill.roll}`), color = colorist(fill.rule, box, random(`${t.seed}:${fill.rule}:${fill.roll}`));
  const { dark, paper } = BOXES[box], hatch = `url(#${scope}h${t.n})`, ink = (c) => (c === HATCH ? hatch : c);
  let html = '', queue = new Map(), late = new Map();
  const flush = (map) => { for (const [c, d] of map) html += `<path fill="${ink(c)}" d="${d}"/>`; map.clear(); };
  const out = {
    ground: (c) => { html += `<path fill="${ink(c)}" stroke="none" d="M-40-40H1040V${heightOf(t.D) + 40}H-40Z"/>`; },
    fill: (pts, c, opt = {}) => { const map = opt.late || opt.round ? late : queue; map.set(c, (map.get(c) ?? '') + (opt.round ? rounded(pts) : poly(pts))); if (opt.round) order.push(`<path fill="${ink(c)}" d="${rounded(pts)}"/>`); },
    ring: (loop, c) => { html += `<path fill="${ink(c)}" d="${poly(simplify(loop, 0.45))}"/>`; },
    holes: (list) => { html += `<path fill="${ink(color.ground)}" d="${outline(list)}"/>`; },
  };
  // Sketchbook fills paint piece by piece. Pieces of one color that follow each other share a path.
  let run = null;
  const flat = () => { if (run) html += `<path fill="${ink(run.c)}"${run.attr} d="${run.d}"/>`; run = null; };
  const book = {
    ground: (c) => { flat(); out.ground(c); },
    paint: (list, c, { width, bare, round, alpha } = {}) => {
      const attr = `${bare ? ' stroke="none"' : width ? ` stroke-width="${width}"` : ''}${alpha ? ` fill-opacity="${alpha}"` : ''}`, d = list.map((l) => (round ? rounded(l) : poly(simplify(l, 0.45)))).join('');
      if (!d) return;
      if (run?.c !== c || run.attr !== attr) { flat(); run = { c, attr, d: '' }; }
      run.d += d;
    },
    pen: (list, width) => { flat(); html += `<path fill="none" stroke-width="${width}" d="${list.map(open).join('')}"/>`; },
  };
  const order = [];
  let drawn = '';
  // Pieces that sit on top of other pieces of the same tissue have to keep their order.
  if (['shatter', 'whorl'].includes(fill.tissue)) out.fill = (pts, c) => { const last = order.at(-1); if (last?.c === c) last.d += poly(pts); else order.push({ c, d: poly(pts) }); };
  if (fill.tissue === 'cells') out.fill = (pts, c) => { const last = order.at(-1); if (last?.c === c) last.d += rounded(pts); else order.push({ c, d: rounded(pts) }); };
  if (texture) {
    // Hand-drawn lines are dark, so they need a ground light enough to show them.
    color.ground = [color.ground, ...color.set, paper].find((c) => contrast(c, dark) > 5);
    out.ground(color.ground);
    if (texture.grown) html += growSketch(t, { texture, fill, s: GRAINS[fill.grain - 1] * (t.scale ?? 1), color, ink, dark, rnd, out: { pool: (list, c) => `<path fill="${ink(c)}" d="${outline(list)}"/>` } });
    const made = texture.grown ? { html: '', defs: '' } : paintTexture(t, { texture, fill, color, ink, dark, id: `${scope}x${t.n}v` });
    html += made.html;
    drawn = made.defs;
  } else if (Object.hasOwn(sketchbook, fill.tissue)) {
    sketchbook[fill.tissue]({ ...t, s: GRAINS[fill.grain - 1] * (t.scale ?? 1), rule: fill.rule, color, out: book, rnd });
    flat();
  } else tissues[fill.tissue]({ ...t, form: t, s: GRAINS[fill.grain - 1] * (t.scale ?? 1), color, out, rnd, salt: Math.floor(rnd() * 1e6) });
  flush(queue);
  html += order.map(({ c, d }) => `<path fill="${ink(c)}" d="${d}"/>`).join('');
  const angle = Math.round(rnd() * 180);
  const defs = drawn + (html.includes(hatch) ? `<pattern id="${scope}h${t.n}" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(${angle})"><path stroke="none" fill="${paper}" d="M0 0h6v6H0z"/><path d="M0 3h6" stroke="${dark}" stroke-width="1.3"/></pattern>` : '');
  return { html, defs };
}

// One territory. The opener drew its line and the filler filled it; since edition 3 both are the same turn.
export function renderTerritory(t, { box, scope = 'c', opener, filler, fill, texture, words = {}, bare = false }) {
  const { under, marks, edge, inner } = frame(t, box, scope), { dark, paper } = BOXES[box];
  const inside = fill ? tissue(t, fill, box, scope, texture) : null;
  const clip = `<clipPath id="${scope}k${t.n}"><path d="${edge}"/></clipPath><clipPath id="${scope}c${t.n}"><path d="${inner}"/></clipPath>`;
  const waiting = bare ? '' : `<path fill="none" stroke-width="1.2" stroke-dasharray="1 9" d="${outline(loops(t.D, t.rim + 9, 20))}"/>`;
  return `<g data-territory="${t.n}" stroke="${dark}" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round"><defs>${clip}${inside?.defs ?? ''}</defs>` +
    `<g${who(opener)}>${title(opener, words.line ?? '')}<path fill="${paper}" d="${edge}"/>${under}${inside ? '' : `<path fill="${paper}" d="${inner}"/>${waiting}`}</g>` +
    (inside ? `<g${who(filler)}>${title(filler, words.fill ?? '')}<g clip-path="url(#${scope}c${t.n})">${inside.html}</g><path fill="none" d="${inner}"/></g>` : '') +
    `<g${who(opener)}>${title(opener, words.line ?? '')}${marks}</g></g>`;
}

export const sheet = (box, inner, ground = BOXES[box].paper, height = SIZE) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SIZE} ${height}" width="${SIZE}" height="${height}"><rect width="${SIZE}" height="${height}" fill="${ground}"/>\n${inner}\n</svg>\n`;
