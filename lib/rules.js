import { BOXES, RULES } from './color.js';
import { PAD, SIZE, STEP, N, curve, dist, length, sample } from './field.js';
import { HABITS } from './habits.js';
import { grow, settle } from './render.js';
import { TEXTURE, TILE, textureId, textureTurn } from './texture.js';
import { TISSUES } from './tissue.js';

export const TURNS = 12;
export const VERSION = 4;
export const PLAYABLE = 3; // drawings from this edition on can still be continued, each under its own rules
export const LIMITS = { reach: [45, 130], grain: [1, 5], roll: [0, 99], points: 24, near: 26, fresh: 5200, room: 40000, white: 1 / 3 };

export class RuleError extends Error {}
const fail = (message) => { throw new RuleError(message); };
const int = (value, [min, max], what) =>
  Number.isInteger(value) && value >= min && value <= max ? value : fail(`${what} must be a whole number from ${min} to ${max}.`);
const known = (set, key, message) => (typeof key === 'string' && Object.hasOwn(set, key) ? key : fail(message));

export const GAME_ID = /^[a-z2-7]{10}$/;
export function cleanName(name) {
  const tidy = String(name ?? '').normalize('NFC').replace(/\s+/g, ' ').trim();
  if (!/^[\p{L}\p{N}][\p{L}\p{M}\p{N} _.'-]{0,23}$/u.test(tidy)) fail('Use 1 to 24 letters, numbers or spaces for your name.');
  if (/^auto$/i.test(tidy)) fail('Auto is the name of the software player. Pick another name.');
  return tidy;
}

// These rebuild the input from known fields only, so nothing unexpected reaches the ledger.
export const cleanBox = (box) => known(BOXES, box, 'Pick a box of markers.');
export const cleanFill = (f, textures = {}) => ({
  tissue: known({ ...TISSUES, ...textures }, f?.tissue, 'Pick a fill for your line.'), rule: known(RULES, f?.rule, 'Pick a color rule.'),
  grain: int(f.grain, LIMITS.grain, 'Grain'), roll: int(f.roll, LIMITS.roll, 'Variation'),
});
export function cleanTexture(texture) {
  const no = 'That texture could not be read.', list = texture?.strokes;
  if (!Array.isArray(list) || !list.length) fail('Draw something in your texture first.');
  if (list.length > TEXTURE.strokes || list.reduce((sum, s) => sum + (s?.at?.length ?? 0), 0) > TEXTURE.total * 2) fail('That texture has too many strokes.');
  // `grown` marks a sketch that spreads. Textures from before it repeat as tiles, so their drawings keep their look.
  if (texture.grown !== undefined && texture.grown !== 1) fail(no);
  return { ...(texture.grown ? { grown: 1 } : {}), strokes: list.map((s) => {
    const least = { dot: 1, line: 2, shape: 3 }, kind = known(least, s?.kind, no), count = Array.isArray(s.at) ? s.at.length / 2 : 0;
    if (!Number.isInteger(count) || count < least[kind] || count > (kind === 'dot' ? 1 : TEXTURE.points)) fail(no);
    const at = s.at.map((v) => int(v, TEXTURE.reach, 'Position'));
    if (Math.min(at[0], at[1]) < 0 || Math.max(at[0], at[1]) > TILE) fail(no); // every stroke starts on the tile
    return { kind, pen: int(s.pen, [1, 3], 'Pen'), at };
  }) };
}
export function cleanLine(l) {
  const points = Array.isArray(l?.points) ? l.points : [];
  if (points.length < 2 || points.length > LIMITS.points) fail('Draw a line first.');
  return {
    habit: known(HABITS, l.habit, 'Pick a line pattern.'), reach: int(l.reach, LIMITS.reach, 'Reach'),
    ...(l.over ? { over: 1 } : {}), // starts a new layer on a full page
    points: points.map((p) => (Array.isArray(p) && p.length === 2 ? p.map((v) => int(v, [0, SIZE], 'Position')) : fail('That line could not be read.'))),
  };
}

export const seatOf = (n) => (n - 1) % 2;
// Twelve turns finish a drawing. Before that a player who has drawn in it can finish it: a last record with `end` and no line.
export const finished = (turns) => turns.length >= TURNS || Boolean(turns.at(-1)?.end);
export const drawnIn = (turns) => turns.filter((t) => !t.end);
// A turn is one whole territory: a line and its own filling. In edition 2 a turn filled the
// territory of the turn before, so its first turn had no filling and its last one had no line.
export const needsFill = (n, v = VERSION) => v > 2 || n > 1;
export const needsLine = (n, v = VERSION) => v > 2 || n < TURNS;
export const fillerOf = (t, turns) => turns[turns[0].v > 2 ? t.n - 1 : t.n];
// What the turn just before used. Players may repeat it; Auto never does, and its saved moves replay only while that stays so.
export const resting = (turns) => ({ habit: turns.at(-1)?.line?.habit ?? null, tissue: turns.at(-1)?.fill?.tissue ?? null });

// A territory's shape depends on its line and on the turn before it, never on anything hidden.
const seedFor = (n, prev) => `${n}:${prev}`;
const onPage = (k) => { const i = k % N, j = (k - i) / N, lo = PAD / STEP, hi = N - lo; return i >= lo && i < hi && j >= lo && j < hi; };
// The page is full once no blank patch is large enough to aim a line at.
function isFull(body) {
  const seen = new Uint8Array(N * N), blank = (k) => !seen[k] && !(body[k] < 0) && onPage(k);
  for (let start = 0; start < N * N; start++) {
    if (!blank(start)) continue;
    const patch = [start];
    seen[start] = 1;
    for (let k = 0; k < patch.length; k++) for (const step of [1, -1, N, -N]) { const q = patch[k] + step; if (blank(q)) { seen[q] = 1; patch.push(q); } }
    if (patch.length * STEP * STEP >= LIMITS.room) return false;
  }
  return true;
}
// What the next line grows from. On a full page that is nothing: the line starts a new layer on top,
// anywhere, and later lines grow from that layer. So there is always a move left.
const fulls = new WeakMap();
const above = ({ territories, layer }) => ({ body: null, territories, layer: layer + 1, base: territories.length });
export function groundFor(state) {
  if (!state.body) return state;
  if (!fulls.has(state.body)) fulls.set(state.body, isFull(state.body) ? above(state) : null);
  return fulls.get(state.body) ?? state;
}
// The ground a saved turn was called on. Turns from before there were layers squeezed into what was left.
export const groundOf = (turn, state) => (turn.line?.over ? groundFor(state) : state);

export function growTurn(state, line, n, prev) {
  const body = state.body, t = grow(body, line, seedFor(n, prev));
  let fresh = 0;
  for (let j = PAD / STEP; j < N - PAD / STEP; j++) for (let i = PAD / STEP; i < N - PAD / STEP; i++) { const k = j * N + i; if (t.phi[k] < 0 && !(body && body[k] < 0)) fresh++; }
  return { ...t, n, layer: state.layer, fresh: fresh * STEP * STEP };
}
export function growAll(turns, state = { body: null, territories: [], layer: 0, base: 0 }) {
  let { body, territories, layer, base } = state;
  for (const turn of turns.slice(territories.length)) {
    if (!turn.line) break;
    if (turn.line.over) ({ body, layer, base } = above({ territories, layer }));
    const { body: next, ...t } = growTurn({ body, layer }, turn.line, turn.n, turn.prev);
    territories = [...territories, t];
    body = settle(next);
  }
  return { body, territories, layer, base };
}

export function checkLine(state, grown, line) {
  if (!state.body) return null;
  if (sample(state.body, ...line.points[0]) > LIMITS.near) return `Start your line on the ${state.layer ? 'newest layer' : 'drawing'}, so the new growth stays attached.`;
  if (grown.fresh < LIMITS.fresh) return state.layer ? 'That line has too little room. Aim away from the newest layer.' : 'That line has too little blank space around it. Try a blank area.';
  return null;
}

// Finds a place for any line, so none is ever turned away. It grows from the drawing when it runs into the white.
// A line mostly over the drawing would grow out of sight behind it, so it starts a new layer on top.
// So does one without enough room, and any line on a full page.
const runsOut = (body, line) => { const path = curve(line.points); return path.filter((p) => sample(body, ...p) > 0).length >= path.length * LIMITS.white; };
export function place({ over, ...line }, state, n, prev) {
  const ground = groundFor(state);
  if (ground.body ? runsOut(ground.body, line) : !state.body) {
    const grown = growTurn(ground, line, n, prev);
    if (!checkLine(ground, grown, line)) return { line, grown };
  }
  const top = { ...line, over: 1 };
  return { line: top, grown: growTurn(above(state), top, n, prev) };
}

// ---------- calls ----------
const bearing = (a, b) => Math.atan2(b[1] - a[1], b[0] - a[0]);
const turned = (path) => {
  const p = path.filter((_, i) => i % 4 === 0);
  let sum = 0;
  for (let i = 2; i < p.length; i++) { const d = bearing(p[i - 1], p[i]) - bearing(p[i - 2], p[i - 1]); sum += Math.atan2(Math.sin(d), Math.cos(d)); }
  return Math.abs(sum) * (180 / Math.PI);
};
const QUARTERS = [['top left', 250, 250], ['top right', 750, 250], ['bottom left', 250, 750], ['bottom right', 750, 750]];
export function emptiest(body) {
  let best = null;
  for (const [name, x, y] of QUARTERS) {
    let free = 0;
    for (let i = -225; i <= 225; i += 50) for (let j = -225; j <= 225; j += 50) if (sample(body, x + i, y + j) > 0) free++;
    if (!best || free > best.free) best = { name, x, y, free };
  }
  return best;
}

// Each call is an instruction for the next line. `fits` keeps out calls that cannot be answered.
export const CALLS = {
  empty: {
    text: (s) => `Grow into the ${emptiest(s.body).name}, where the ${s.layer ? 'newest layer has the most room' : 'paper is emptiest'}.`,
    fits: (s) => s.body && emptiest(s.body).free >= 25,
    test: (path, s) => { const q = emptiest(s.body), e = path.at(-1); return Math.abs(e[0] - q.x) <= 250 && Math.abs(e[1] - q.y) <= 250; },
    guide: (s) => { const q = emptiest(s.body); return { x: q.x, y: q.y, r: 170 }; },
  },
  curl: { text: () => 'Curl your line at least half way around.', fits: () => true, test: (path) => turned(path) >= 180 },
  straight: { text: () => 'Grow in one straight line.', fits: () => true, test: (path) => length(path) >= 120 && dist(path[0], path.at(-1)) / length(path) >= 0.97 },
  bud: { text: () => 'Keep it short. Make a bud.', fits: () => true, test: (path) => length(path) <= 110 },
  far: { text: () => 'Reach far, almost half the page.', fits: () => true, test: (path) => length(path) >= 430 },
  edge: { text: () => 'Run to the edge of the paper.', fits: () => true, test: (path) => { const [x, y] = path.at(-1); return Math.min(x, y, SIZE - x, SIZE - y) <= 45; } },
  hug: {
    text: (s) => `Hug the ${s.layer ? 'newest layer' : 'drawing'}. Stay close to its edge the whole way.`, fits: (s) => s.body,
    test: (path, s) => length(path) >= 220 && path.every((p) => Math.abs(sample(s.body, ...p)) <= 75),
  },
  origin: {
    text: (s) => `Go back and start from the first territory${s.layer ? ' of the newest layer' : ''}.`, fits: (s) => s.body && s.territories.length - s.base >= 3,
    test: (path, s) => sample(s.territories[s.base].phi, ...path[0]) <= LIMITS.near,
  },
};

// The call comes from the last turn's hash, so anyone can work it out again.
export function callFor(turns, state) {
  const n = turns.length + 1;
  if (!turns.length || !needsLine(n, turns[0].v)) return null;
  const recent = turns.slice(-4).map((t) => t.call); // no call comes back within four turns
  const ids = Object.keys(CALLS).filter((id) => CALLS[id].fits(state) && !recent.includes(id));
  return ids[parseInt(turns.at(-1).hash.slice(-6), 16) % ids.length];
}
export const callText = (id, n, state) => (id ? CALLS[id].text(state) : n === 1 ? 'Draw the first line anywhere. It will swell into a territory.' : 'Fill the last territory to close the drawing.');
export const answers = (id, line, state) => (id ? CALLS[id].test(curve(line.points), state) : true);

const an = (word) => (/^[aeiou]/.test(word) ? 'an' : 'a');
const fillNoun = ({ tissue }, n) => TISSUES[tissue]?.noun ?? (tissue === textureId(n) ? 'a new hand-drawn texture' : `the texture from turn ${textureTurn(tissue)}`);
export const describeFill = (fill, v = VERSION, n = 0) => `filled ${v > 2 ? 'it' : 'the open territory'} with ${fillNoun(fill, n)}`;
export const describeLine = (line) => `${line.over ? 'started a new layer with' : 'grew'} ${an(HABITS[line.habit].noun)} ${HABITS[line.habit].noun}`;
export const describe = ({ v, n, fill, line, end }) => (end ? 'finished the drawing' : v > 2 ? `${describeLine(line)} and ${describeFill(fill, v, n)}` : [fill && describeFill(fill, v), line && describeLine(line)].filter(Boolean).join(', then '));
