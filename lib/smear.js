// A turn can smear the drawing instead of adding to it. A smear is a finger drawn through wet paint: it carries along what
// lies under it, most in the middle and nothing at the rim, and leaves a trail as the paint slips away behind.
// It is made of many short pushes. None of them folds the page over or moves its edges, so a smear can be followed both ways.
import { N, SIZE, STEP, at, clamp, curve, dist, heightOf, rowsFor, sample } from './field.js';
import { settle } from './render.js';

const GRIP = 0.9; // how much of the finger's way the paint right under it goes along
const EDGE = 0.6; // how far from the edges of the page a smear starts to give way, in finger widths
export const PUSH = 8; // pushes to a finger width

const ease = (v) => { const t = clamp(v, 0, 1); return t * t * (3 - 2 * t); };
const hold = (v, long, r) => ease(Math.min(v, long - v) / (r * EDGE));

// The pushes of one smear, one after another. Each starts at `x`, `y` and goes on by `dx`, `dy`.
const made = new WeakMap();
export function pushes({ points, reach, move }, height = SIZE) {
  if (move) return { shift: delta(points), box: [-Infinity,-Infinity,Infinity,Infinity], r: 10000 };
  let list = made.get(points);
  if (list?.r !== reach || list.height !== height) made.set(points, list = stamps(curve(points, reach / PUSH), reach, height));
  return list;
}
// One push from each point of a path to the next.
export function stamps(path, reach, height) {
  const list = { x: [], y: [], dx: [], dy: [], r: reach, height, gap: 0 };
  for (let i = 1; i < path.length; i++) {
    const [x, y] = path[i - 1], dx = path[i][0] - x, dy = path[i][1] - y;
    list.x.push(x); list.y.push(y); list.dx.push(dx); list.dy.push(dy);
    list.gap = Math.max(list.gap, Math.sqrt(dx * dx + dy * dy));
  }
  list.box = [Math.min(...list.x) - reach, Math.min(...list.y) - reach, Math.max(...list.x) + reach, Math.max(...list.y) + reach];
  return list;
}

// Where the paint at a point ends up. A push is never longer than `gap`, so the ones that are too far off to matter are skipped.
export function carry(p, { x, y, dx, dy, r, height, gap, shift }) {
  if (shift) return [p[0]+shift[0], p[1]+shift[1]];
  let [a, b] = p;
  for (let i = 0; i < x.length;) {
    const u = a - x[i], v = b - y[i], q = (u * u + v * v) / (r * r);
    if (q >= 1) { i += Math.max(1, Math.floor((Math.sqrt(q) * r - r) / gap)); continue; }
    const w = (1 - q) * (1 - q) * GRIP;
    [a, b] = [a + dx[i] * w * hold(a, SIZE, r), b + dy[i] * w * hold(b, height, r)];
    i++;
  }
  return [a, b];
}
// Where the paint that is now at a point came from.
function trace(p, { x, y, dx, dy, r, height, gap }) {
  let [a, b] = p;
  for (let i = x.length - 1; i >= 0;) {
    const far = Math.sqrt((a - x[i]) * (a - x[i]) + (b - y[i]) * (b - y[i])) - r - gap;
    if (far >= 0) { i -= Math.max(1, Math.floor(far / gap)); continue; }
    let s = a, t = b;
    for (let k = 0; k < 12; k++) {
      const u = s - x[i], v = t - y[i], q = (u * u + v * v) / (r * r), w = q < 1 ? (1 - q) * (1 - q) * GRIP : 0;
      const s2 = a - dx[i] * w * hold(s, SIZE, r), t2 = b - dy[i] * w * hold(t, height, r), off = Math.abs(s2 - s) + Math.abs(t2 - t);
      [s, t] = [s2, t2];
      if (off < 1e-3) break;
    }
    [a, b] = [s, t];
    i--;
  }
  return [a, b];
}

// The spots of the page that a smear changes, and where the paint that is there now came from.
const met = new WeakMap();
function origins(line, height) {
  let known = met.get(line);
  if (known?.height === height) return known;
  const list = pushes(line, height), rows = rowsFor(height), cells = [], from = [];
  const [i0, j0, i1, j1] = list.box.map((v, k) => clamp((k < 2 ? Math.floor : Math.ceil)((v - at(0)) / STEP), 0, (k % 2 ? rows : N) - 1));
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const p = [at(i), at(j)], q = trace(p, list);
    if (dist(p, q) > 0.05) { cells.push(j * N + i); from.push(q); }
  }
  met.set(line, known = { height, cells, from });
  return known;
}
// A field taken along by some smears.
export const drag = (field, drags) => drags.reduce((now, line) => {
  if (line.move) return shifted(now, delta(line.points));
  const { cells, from } = origins(line, heightOf(now)), out = Float32Array.from(now);
  for (let c = 0; c < cells.length; c++) out[cells[c]] = sample(now, from[c][0], from[c][1]);
  return out;
}, field);

export const follow = (p, drags, height) => drags.reduce((q, line) => carry(q, pushes(line, height)), p);
// The nodes and beams of a lattice, and the steps of a stair, stay where they are when the outline is smeared. `through` are the
// smears that had moved them by then, and every node keeps its number in the row of colors.
function fittings(t) {
  const base = t.from ?? t, nodes = base.was ? base.nodes : base.nodes?.filter((p) => sample(base.phi, ...p) < 6).map((p, i) => [...p, i]);
  return { ...(nodes ? { nodes } : {}), ...(t.from ? { through: [...(base.through ?? []), ...t.drags] } : {}) };
}

// The drawing after a smear, or null when the smear moves nothing of it. No shape is added. Each one that moves becomes a new
// object: `from` is the shape as it was drawn, and `drags` are the smears that it has been through since. `been` lists all of them,
// for whoever has to tell one picture of a shape from the next.
// A smear with `edge` moves only the outlines. The filling stays where it is, like a wall behind a window that changes its shape:
// `was` is the shape whose filling that is, and what the outline takes in is filled anew.
// Whole-object moves use grid steps so a trip out and back preserves fine edges.
const delta = ([a,b]) => b.map((v,i) => v-a[i]);
function shifted(field, [x,y]) {
  const dx = x/STEP, dy = y/STEP;
  return field.map((_, k) => {
    const i = k%N-dx, j = Math.floor(k/N)-dy;
    return i<0 || i>=N || j<0 || j>=field.length/N ? 1e3 : field[j*N+i];
  });
}
export function moveBy(t, offset) {
  const low = [0,0], high = [SIZE,heightOf(t.phi)];
  const min = [...high], max = [...low];
  t.phi.forEach((v,k) => {
    if (v >= 0) return;
    const x = at(k%N), y = at(Math.floor(k/N));
    min[0] = Math.min(min[0],x); min[1] = Math.min(min[1],y);
    max[0] = Math.max(max[0],x); max[1] = Math.max(max[1],y);
  });
  return offset.map((v,i) => STEP * clamp(Math.round(v/STEP), Math.min(0,Math.ceil(-min[i]/STEP)), Math.max(0,Math.floor((high[i]-max[i])/STEP))));
}
const unite = (territories, size) => {
  const union = new Float32Array(size).fill(1e3);
  for (const t of territories) for (let i = 0; i < size; i++) union[i] = Math.min(union[i], t.phi[i]);
  return settle(union);
};
export function smear(state, line) {
  const { body, territories } = state;
  if (!body) return null;
  if (line.gone) {
    const after = territories.filter(t => t.n !== line.move);
    return after.length === territories.length ? null : { ...state, territories: after, body: unite(after, body.length) };
  }
  if (line.move) {
    const target = territories.find(t => t.n === line.move), offset = delta(line.points);
    if (!target || target.void || !offset.some(Boolean) || moveBy(target,offset).some((v,i) => v !== offset[i])) return null;
    const { D, deep, peak, box, bands, rim, ...own } = target;
    const moved = { ...own, phi: shifted(target.phi,offset), line: target.line.map(p => carry(p,pushes(line))),
      from: target.from ?? target, drags: [...(target.drags ?? []),line], been: [...(target.been ?? []),line] };
    const after = territories.map(t => t === target ? moved : t);
    return { ...state, territories: after, body: unite(after, body.length) };
  }
  const height = heightOf(body), list = pushes(line, height), { cells, from } = origins(line, height);
  const moved = (field, always) => {
    const next = new Float32Array(cells.length);
    let any = always;
    for (let c = 0; c < cells.length; c++) { next[c] = sample(field, from[c][0], from[c][1]); any ||= next[c] < 0 || field[cells[c]] < 0; }
    if (!any) return field;
    const out = Float32Array.from(field);
    for (let c = 0; c < cells.length; c++) out[cells[c]] = next[c];
    return out;
  };
  const after = territories.map((t) => {
    const phi = moved(t.phi);
    if (phi === t.phi) return t;
    const { D, deep, peak, box, bands, rim, ...own } = t, rest = { ...own, been: [...(t.been ?? []), line] }; // without what was measured on the shape as it was
    if (!line.edge) return { ...rest, phi, line: t.line.map((p) => carry(p, list)), from: t.from ?? t, drags: [...(t.drags ?? []), line] };
    // The ink of a line that stays a line is an outline itself, so it goes along.
    const ink = t.pen ? { through: [...((t.from ?? t).through ?? []), ...(t.drags ?? []), line] } : {};
    if (t.was && !t.from) return { ...rest, phi, ...ink };
    const { from: _, drags, ...now } = rest;
    return { ...now, ...fittings(t), phi, was: t, ...ink };
  });
  return after.every((t, i) => t === territories[i]) ? null : { ...state, body: settle(moved(body, true)), territories: after };
}

// ---------- the picture ----------
const f = (n) => String(Math.round(n * 10) / 10);
const FINE = [0.5, 1, 2, 4, 8]; // how far a straight piece may stray from the smeared line it stands for
const PIECES = 3; // a shape that takes this many times the pieces it was made of is drawn again with coarser ones, so that no picture grows without end

// Where every spot of the page has gone after some smears, as steps from where it was. Smears add up, so each one goes on from the last.
const gone = new WeakMap();
function flow(drags, height) {
  const rows = rowsFor(height);
  let from = null;
  for (const drag of drags) {
    const known = gone.get(drag) ?? [], same = known.find((k) => k.from === from && k.height === height);
    if (same) { from = same.map; continue; }
    const list = pushes(drag, height), [x0, y0, x1, y1] = list.box, map = from ? Float32Array.from(from) : new Float32Array(N * rows * 2);
    for (let j = 0, k = 0; j < rows; j++) for (let i = 0; i < N; i++, k += 2) {
      const p = [at(i) + map[k], at(j) + map[k + 1]];
      if (p[0] <= x0 || p[0] >= x1 || p[1] <= y0 || p[1] >= y1) continue;
      const q = carry(p, list);
      map[k] = q[0] - at(i); map[k + 1] = q[1] - at(j);
    }
    gone.set(drag, [...known, { from, height, map }]);
    from = map;
  }
  return ([x, y]) => {
    const u = clamp((x - at(0)) / STEP, 0, N - 1.001), v = clamp((y - at(0)) / STEP, 0, rows - 1.001), i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, k = (j * N + i) * 2, m = k + N * 2;
    const mix = (o) => (from[k + o] * (1 - a) + from[k + 2 + o] * a) * (1 - b) + (from[m + o] * (1 - a) + from[m + 2 + o] * a) * b;
    return [x + mix(0), y + mix(1)];
  };
}

// Takes the markup of a shape through its smears. Every line keeps its thickness, and bends where the paint has gone.
export function smearMarkup(markup, drags, height = SIZE) {
  const go = flow(drags, height);
  for (const fine of FINE) { const out = bend(markup, drags, height, go, fine); if (out) return out; }
}
function bend(markup, drags, height, go, stray) {
  let pieces = 0;
  const most = stray === FINE.at(-1) ? Infinity : 6000 + PIECES * (markup.match(/[LQa]/g)?.length ?? 0);
  const all = drags.map((d) => pushes(d, height)), short = Math.min(...all.map(({ r }) => r)) / 4;
  const box = [0, 1, 2, 3].map((k) => (k < 2 ? Math.min : Math.max)(...all.map((l) => l.box[k])));
  const reaches = (a, b) => Math.min(a[0], b[0]) < box[2] && Math.max(a[0], b[0]) > box[0] && Math.min(a[1], b[1]) < box[3] && Math.max(a[1], b[1]) > box[1];
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const still = (p, q) => p[0] === q[0] && p[1] === q[1];
  const say = (p) => `${f(p[0])} ${f(p[1])}`;
  // Paint that is squeezed together keeps its colors only if the ink between them gets finer too. `out` is the whole path, and `inks`
  // are its strokes by how fine they have become.
  let out = '', inks = [], at = 0, fine = false, whole = true;
  const put = (text, a, A, b, B) => {
    out += text;
    pieces++;
    let level = 0;
    if (!still(a, A) || !still(b, B)) {
      const m = mid(a, b), long = dist(a, b) || 1, wide = dist(A, B) || 1, M = go(m), P = go([m[0] - (b[1] - a[1]) / long, m[1] + (b[0] - a[0]) / long]);
      const left = Math.abs((P[0] - M[0]) * (B[1] - A[1]) - (P[1] - M[1]) * (B[0] - A[0])) / wide;
      while (level < INK.length - 1 && left < INK[level + 1][0]) level++;
    }
    if (level) fine = true;
    if (at !== level) { whole = false; inks[level] = `${inks[level] ?? ''}M${say(A)}`; at = level; }
    inks[level] += text;
  };
  function straight(a, A, b, B, deep) {
    const long = dist(a, b);
    if (deep < 9 && reaches(a, b) && (long > short || !still(a, A) || !still(b, B))) {
      const m = mid(a, b), M = go(m);
      if (long > short || dist(M, mid(A, B)) > stray) { straight(a, A, m, M, deep + 1); straight(m, M, b, B, deep + 1); return; }
    }
    put(`L${say(B)}`, a, A, b, B);
  }
  function bent(a, A, c, b, B, deep) {
    const C = go(c), m = mid(mid(a, c), mid(c, b));
    if (deep < 7 && (reaches(a, c) || reaches(c, b)) && !(still(a, A) && still(b, B) && still(c, C) && dist(a, b) < short)) {
      const M = go(m);
      if (dist(a, c) + dist(c, b) > 2 * short || dist(M, mid(mid(A, C), mid(C, B))) > stray) { bent(a, A, mid(a, c), m, M, deep + 1); bent(m, M, mid(c, b), b, B, deep + 1); return; }
    }
    put(`Q${say(C)} ${say(B)}`, a, A, b, B);
  }
  // Paths are made of M, L, Q and Z. A dot is two arcs, and becomes a ring of bends.
  const ring = (x, y, r) => RING.reduce((d, [c, e], i) => `${d}${i % 2 ? 'Q' : i ? ' ' : 'M'}${x + r * c} ${y + r * e}`, '') + ` ${x + r} ${y}Z`;
  const path = (d, by = [0, 0]) => {
    let start = null, a = null, A = null;
    [out, inks, fine] = ['', [''], false];
    for (const [, kind, text] of d.replace(DOT, (_, x, y, r) => ring(Number(x) + Number(r), Number(y), Number(r))).matchAll(/([MLQZ])([^MLQZ]*)/g)) {
      if (kind === 'Z') { // the way back to the start
        if (dist(a, start[0]) > 0.05) straight(a, A, ...start, 0);
        out += 'Z'; if (whole) inks[0] += 'Z';
        continue;
      }
      const v = text.trim().split(' '), p = [Number(v.at(-2)) + by[0], Number(v.at(-1)) + by[1]], P = go(p);
      if (kind === 'M') { out += `M${say(P)}`; inks[0] += `M${say(P)}`; at = 0; whole = true; start = [p, P]; } else if (kind === 'L') straight(a, A, p, P, 0); else bent(a, A, [Number(v[0]) + by[0], Number(v[1]) + by[1]], p, P, 0);
      [a, A] = [p, P];
    }
    return out;
  };
  const stamps = new Map(); // the strokes of a drawn texture that repeats as a tile
  const bentAll = markup.replace(/<path id="([^"]*)" d="([^"]*)"\/>/g, (_, id, d) => { stamps.set(id, d); return ''; })
    .replace(/<pattern[\s\S]*?<\/pattern>|<use href="#([^"]*)" x="([^"]*)" y="([^"]*)"\/>|<circle cx="([^"]*)" cy="([^"]*)" r="([^"]*)"([^>]*)\/>|<path([^>]*?) d="([^"]*)"\/>/g, (all, id, x, y, cx, cy, r, look, how, d) => {
      if (pieces > most) return all;
      if (id) return `<path d="${path(stamps.get(id), [Number(x), Number(y)])}"/>`;
      if (cx) return `<path${look} d="${path(ring(Number(cx), Number(cy), Number(r)))}"/>`;
      if (!d || d.includes('H') || pieces > most) return all; // the plain ground behind a filling covers the page, and stays
      path(d);
      if (!fine || !how || how.includes('stroke="none"') || HEAVY.test(how)) return `<path${how} d="${out}"/>`;
      const wide = Number(/stroke-width="([\d.]+)"/.exec(how)?.[1] ?? 1.5), rest = how.replace(/ (?:stroke-width|fill)="[^"]*"/g, '');
      return (how.includes('fill="none"') ? '' : `<path${how} stroke="none" d="${out}"/>`) + inks.map((ink, i) => (ink ? `<path fill="none" stroke-width="${Math.round(wide * INK[i][1] * 100) / 100}"${rest} d="${ink}"/>` : '')).join('');
    });
  return pieces > most ? null : bentAll;
}
const HEAVY = /fill="none" stroke-width="(2\.8|3\.4)"|data-pen/; // the outline of a shape stays one path, because the motion view reads it, and so does the ink of a pen line
const INK = [[1, 1], [0.7, 0.55], [0.4, 0.3], [0.2, 0.12]]; // from this much of the room that a line had, this much of its thickness
const RING = Array.from({ length: 16 }, (_, i) => [Math.cos, Math.sin].map((of) => of((i * Math.PI) / 8) / (i % 2 ? Math.cos(Math.PI / 8) : 1)));
const DOT = /M(-?[\d.]+) (-?[\d.]+)a([\d.]+) [\d.]+ 0 1 0 [\d.]+ 0a[\d.]+ [\d.]+ 0 1 0 -[\d.]+ 0Z/g;
