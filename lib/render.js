import { BOXES, HATCH, colorist, contrast } from './color.js';
import { N, PAD, SIZE, STEP, clamp, distance, heightOf, loops, makeField, noise, random, rowsOf, sample, simplify } from './field.js';
import { HABITS, expandLine } from './habits.js';
import { growMachine } from './machine.js';
import { CASING } from './pen.js';
import { growSketch } from './seedling.js';
import { drag, follow, smearMarkup } from './smear.js';
import { sketchbook } from './sketchbook.js';
import { paintTexture } from './texture.js';
import { tissues } from './tissue.js';

const f = (n) => String(Math.round(n * 10) / 10);
const escape = (text) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
// Every point passes through the same slight tremor, so nothing looks ruled.
export const hand = ([x, y]) => [x + noise(x / 21, y / 21, 1) * 1.7, y + noise(x / 21, y / 21, 2) * 1.7];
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

const FRAMES = { swell: [7, 4.5], tendril: [5.5], crag: [4.5, 4.5, 4.5], fan: [], lattice: [], stair: [5.5, 6.5], void: [], pen: [] };

export function measure(t) {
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
function frame(t, box, scope, openCenter = false) {
  measure(t);
  const { dark, colors, paper } = BOXES[box], rnd = random(`${t.seed}:frame`), set = rnd.shuffle(colors);
  let level = 0.6, under = '';
  t.bands.forEach((w, i) => {
    const color = t.habit === 'crag' ? paper : t.habit === 'stair' && !i ? dark : set[i];
    const outside = outline(loops(t.D, level, 20));
    const hole = openCenter ? outline(loops(t.D, level + w, 20)) : '';
    under += `<path fill="${color}"${openCenter ? ' fill-rule="evenodd"' : ''} d="${outside}${hole}"/>`;
    level += w;
  });
  const edge = outline(loops(t.D, 0.6, 20)), inner = outline(loops(t.D, t.rim, 20));
  let marks = `<path fill="none" stroke-width="${t.over ? 3.4 : 2.8}" d="${edge}"/>`;
  const height = heightOf(t.phi), set3 = set.slice(0, 3), put = (html) => (t.through ? smearMarkup(html, t.through, height) : html);
  if (t.boxes) marks += put(`<path fill="none" stroke-width="1.8" clip-path="url(#${scope}k${t.n})" d="${t.boxes.map(([x, y, a, u, v]) => { const c = Math.cos(a), s = Math.sin(a), e = [x + c * u, y + s * u]; return open([[e[0] - s * v, e[1] + c * v], [e[0] + s * v, e[1] - c * v]]); }).join('')}"/>`);
  if (t.bars) {
    const free = t.nodes.filter(([x, y]) => sample(t.phi, ...follow([x, y], t.through ?? [], height)) < 6), inks = [], ink = (i) => { while (inks.length <= i) inks.push(rnd.pick(set3)); return inks[i]; };
    marks += put(`<path fill="none" stroke-width="${f(clamp(t.unit * 0.13, 5, 9))}" stroke-linecap="square" clip-path="url(#${scope}k${t.n})" d="${t.bars.map(open).join('')}"/>`);
    marks += put(free.map(([x, y, r, k], i) => { const p = hand([x, y]); return `<circle cx="${f(p[0])}" cy="${f(p[1])}" r="${f(Math.max(4.5, r))}" fill="${ink(k ?? i)}" stroke-width="2"/>`; }).join(''));
  }
  return { under, marks, edge, inner };
}

function tissue(t, fill, box, scope, texture, turned) {
  measure(t);
  const rnd = random(`${t.seed}:${texture?.made ? 'machine' : texture?.grown ? 'sketch' : fill.tissue}:${fill.roll}`), color = colorist(fill.rule, box, random(`${t.seed}:${fill.rule}:${fill.roll}`));
  const { dark, paper } = BOXES[box], hatch = `url(#${scope}h${t.n})`, ink = (c) => (c === HATCH ? hatch : c);
  let html = '', queue = new Map(), late = new Map();
  const flush = (map) => { for (const [c, d] of map) html += `<path fill="${ink(c)}" d="${d}"/>`; map.clear(); };
  const out = {
    window: (pane, hole, c) => { html += `<path fill="${ink(c)}" fill-rule="evenodd" d="${rounded(pane)}${hole ? rounded(hole) : ''}"/>`; },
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
  if (fill.tissue === 'solid') {
    out.ground(/^#[0-9a-f]{6}$/i.test(fill.solid) ? fill.solid : BOXES[box].colors[0]);
    return { html, defs: '', angle: 0 };
  }
  if (texture?.made) {
    growMachine({ ...t, s: GRAINS[fill.grain - 1] * (t.scale ?? 1), rule: fill.rule, color, out: book, rnd }, texture);
    flat();
  } else if (texture) {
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
  const angle = turned ?? Math.round(rnd() * 180);
  const defs = drawn + (html.includes(hatch) ? `<pattern id="${scope}h${t.n}" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(${angle})"><path stroke="none" fill="${paper}" d="M0 0h6v6H0z"/><path d="M0 3h6" stroke="${dark}" stroke-width="1.3"/></pattern>` : '');
  if (fill.cutouts && fill.tissue !== 'windows') {
    // Replay the paint order in a luminance mask. Paper cuts through earlier paint,
    // while later colored pieces and pen strokes can still cross a hole.
    const colors = [...html.matchAll(/fill="(#[a-f0-9]{6})"/gi)].map(m => m[1]);
    const ground = html.match(/fill="([^"]+)" stroke="none" d="M-40-40H/)?.[1];
    const clear = new Set([paper, ground]);
    if (!colors.some(c => clear.has(c)) && new Set(colors).size > 1) clear.add(colors[0]);
    const id = scope + 'gaps' + t.n;
    const stencil = html.replace(/fill="([^"]+)"/g, (attr, c) =>
      c === 'none' ? attr : clear.has(c) ? 'fill="#000"' : 'fill="#fff"');
    const mask = `<mask id="${id}" maskUnits="userSpaceOnUse" x="-40" y="-40" width="1080" height="${heightOf(t.D)+80}" stroke="#fff" stroke-width="1.5">${stencil}</mask>`;
    return { html: `<g mask="url(#${id})">${html}</g>`, defs: defs + mask, angle };
  }
  return { html, defs, angle };
}

// What is inside a shape, whatever smears it has been through.
function filling(t, fill, box, scope, texture) {
  if (t.was && !t.from) return refill(t, fill, box, scope, texture);
  if (!t.from) return tissue(t, fill, box, scope, texture);
  const { html, defs, angle } = filling(t.from, fill, box, scope, texture);
  return { html: smearMarkup(`<defs>${defs}</defs>${html}`, t.drags, heightOf(t.phi)), defs: '', angle };
}
// Where the filling of a shape lies: a field that is above 0 there, and its outline.
function room(t) {
  if (t.from) { const { field, d } = room(t.from); return { field: drag(field, t.drags), d: smearMarkup(`<path d="${d}"/>`, t.drags, heightOf(t.phi)).match(/ d="([^"]*)"/)[1] }; }
  const { D, rim } = measure(t);
  return { field: D.map((v) => v - rim), d: outline(loops(D, rim, 20)) };
}
// After a smear of the outline alone, the filling from before lies where it was. What the outline has taken in gets a new one.
const laid = new WeakMap(); // the last picture of each filling that stays, because more smears often follow
function refill(t, fill, box, scope, texture) {
  let old = laid.get(t.was);
  if (old?.fill !== fill || old.scope !== scope || old.box !== box || old.texture !== texture) laid.set(t.was, old = { ...filling(t.was, fill, box, `${scope}w`, texture), ...room(t.was), fill, scope, box, texture });
  measure(t);
  const { field } = old, rows = rowsOf(field), W = N + 1, fresh = new Uint8Array(field.length), sum = new Uint32Array(W * (rows + 1));
  for (let k = N; k < field.length - N; k++) if (t.D[k] > t.rim && field[k] <= 0) for (const q of [k, k - 1, k + 1, k - N, k + N]) fresh[q] = 1;
  for (let j = 0; j < rows; j++) for (let i = 0; i < N; i++) sum[(j + 1) * W + i + 1] = sum[(j + 1) * W + i] + sum[j * W + i + 1] - sum[j * W + i] + fresh[j * N + i];
  const keep = `<g clip-path="url(#${scope}w${t.n})">${old.html}</g>`, defs = `${old.defs}<clipPath id="${scope}w${t.n}"><path d="${old.d}"/></clipPath>`;
  if (!sum.at(-1)) return { html: keep, defs, angle: old.angle };
  const made = tissue(t, fill, box, scope, texture, old.angle), cell = (v, max) => clamp(v, 0, max);
  // Only the pieces that can be seen are kept, so that the picture stays small.
  const seen = (d) => {
    if (d.includes('H')) return true;
    const v = d.match(/-?[\d.]+/g).map(Number), pad = d.includes('a') ? 2 * v[2] + 12 : 12; // room for a pen
    let [a, b, c, e] = [1e4, 1e4, -1e4, -1e4];
    if (d.includes('a')) [a, b, c, e] = [v[0], v[1], v[0], v[1]]; else for (let i = 0; i + 1 < v.length; i += 2) { a = Math.min(a, v[i]); c = Math.max(c, v[i]); b = Math.min(b, v[i + 1]); e = Math.max(e, v[i + 1]); }
    const [x0, y0, x1, y1] = [cell(Math.floor((a - pad + PAD) / STEP), N), cell(Math.floor((b - pad + PAD) / STEP), rows), cell(Math.ceil((c + pad + PAD) / STEP) + 1, N), cell(Math.ceil((e + pad + PAD) / STEP) + 1, rows)];
    return sum[y1 * W + x1] - sum[y0 * W + x1] - sum[y1 * W + x0] + sum[y0 * W + x0] > 0;
  };
  const html = made.html.replace(/<path([^>]*) d="([^"]*)"\/>/g, (_, look, d) => { const left = d.match(/M[^M]*/g)?.filter(seen).join(''); return left ? `<path${look} d="${left}"/>` : ''; });
  return { html: html + keep, defs: made.defs + defs, angle: old.angle };
}

// The filling of a shape alone, going on beyond its outline as far as `phi` reaches.
export function renderFilling(t, { box, scope = 'c', fill, texture, phi }) {
  const { dark, paper } = BOXES[box], made = fill ? filling({ ...t, phi, D: undefined, from: undefined, drags: undefined, was: t }, fill, box, scope, texture) : { html: `<path fill="${paper}" stroke="none" d="M-40-40H1040V${heightOf(phi) + 40}H-40Z"/>`, defs: '' };
  return `<g stroke="${dark}" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round"><defs>${made.defs}</defs>${made.html}</g>`;
}

// Fade the composited shape once, including its paper, border and ink.
const fade = (fill) => fill?.opacity < 100 ? ` opacity="${fill.opacity / 100}"` : '';

// Draw a translated silhouette. Only its softness needs a filter.
function shadow(fill, id, silhouette) {
  const s = fill?.shadow;
  if (!s) return '';
  const angle = s.angle * Math.PI / 180, dx = Math.round(Math.cos(angle) * s.distance), dy = Math.round(Math.sin(angle) * s.distance);
  const color = s.light ? '#fff' : '#000';
  const filter = s.blur ? `<defs><filter id="${id}" x="-100%" y="-100%" width="300%" height="300%"><feGaussianBlur stdDeviation="${s.blur}"/></filter></defs>` : '';
  return `${filter}<g data-shadow="" pointer-events="none" transform="translate(${dx} ${dy})" opacity="${s.strength / 100}" fill="${color}" stroke="${color}"${filter ? ` filter="url(#${id})"` : ''}>${silhouette}</g>`;
}

// A line that stayed a line, and the filling when it closed a loop. Its color is the one that stands out most from the page.
function renderPen(t, { box, scope, opener, filler, fill, texture, words, ground }) {
  const { dark, paper } = BOXES[box], [ink, rim] = contrast(dark, ground) >= contrast(paper, ground) ? [dark, paper] : [paper, dark];
  measure(t);
  const inner = outline(loops(t.D, t.rim, 20)), inside = fill && t.closed ? filling(t, fill, box, scope, texture) : null;
  const d = open(simplify(t.ink, 0.3)), strokes = [[t.width + 2 * CASING, rim], [t.width, ink]].map(([w, c]) => `<path data-pen="" fill="none" stroke="${c}" stroke-width="${f(w)}" d="${d}"/>`).join('');
  const shade = fill?.shadow ? shadow(fill, `${scope}shade${t.n}`, (inside ? `<path d="${inner}"/>` : '') +
    (t.through ? smearMarkup(strokes, t.through, heightOf(t.phi)) : strokes).replace(/ stroke="[^"]*"/g, '')) : '';
  const line = `<g${who(opener)}>${title(opener, words.line ?? '')}${t.through ? smearMarkup(strokes, t.through, heightOf(t.phi)) : strokes}</g>`;
  return `<g data-territory="${t.n}"${fade(fill)} stroke="${dark}" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round">${shade}` +
    (inside ? `<defs><clipPath id="${scope}c${t.n}"><path d="${inner}"/></clipPath>${inside.defs}</defs><g></g><g${who(filler)}>${title(filler, words.fill ?? '')}<g clip-path="url(#${scope}c${t.n})">${inside.html}</g></g>` : '') + `${line}</g>`;
}

// One territory. The opener drew its line and the filler filled it; since edition 3 both are the same turn.
export function renderTerritory(t, { box, scope = 'c', opener, filler, fill, texture, words = {}, bare = false, ground = BOXES[box].paper }) {
  if (t.pen) return renderPen(t, { box, scope, opener, filler, fill, texture, words, ground });
  const openCenter = fill?.tissue === 'windows' || !!fill?.cutouts;
  const solid = fill?.tissue === 'solid';
  const { under: bands, marks, edge, inner: inset } = frame(t, box, scope, openCenter);
  const under = solid ? '' : bands, inner = solid ? edge : inset, { dark, paper } = BOXES[box];
  const inside = fill ? filling(t, fill, box, scope, texture) : null;
  const clip = `<clipPath id="${scope}k${t.n}"><path d="${edge}"/></clipPath><clipPath id="${scope}c${t.n}"><path d="${inner}"/></clipPath>`;
  const waiting = bare ? '' : `<path fill="none" stroke-width="1.2" stroke-dasharray="1 9" d="${outline(loops(t.D, t.rim + 9, 20))}"/>`;
  return `<g data-territory="${t.n}"${fade(fill)} stroke="${dark}" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round"><defs>${clip}${inside?.defs ?? ''}</defs>` +
    shadow(fill, `${scope}shade${t.n}`, `<path d="${edge}"/>`) +
    `<g${who(opener)}>${title(opener, words.line ?? '')}<path fill="${openCenter ? 'none' : paper}" d="${edge}"/>${under}${inside ? '' : `<path fill="${paper}" d="${inner}"/>${waiting}`}</g>` +
    (inside ? `<g${who(filler)}>${title(filler, words.fill ?? '')}<g clip-path="url(#${scope}c${t.n})">${inside.html}</g><path fill="none" d="${inner}"/></g>` : '') +
    `<g${who(opener)}>${title(opener, words.line ?? '')}${marks}</g></g>`;
}

export const sheet = (box, inner, ground = BOXES[box].paper, height = SIZE) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SIZE} ${height}" width="${SIZE}" height="${height}"><rect width="${SIZE}" height="${height}" fill="${ground}"/>\n${inner}\n</svg>\n`;
