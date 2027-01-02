import { BOXES, RULES, grounds } from './color.js';
import { PAD, SIZE, STEP, N, TALLEST, curve, dist, heightOf, length, rowsFor, rowsOf, sample } from './field.js';
import { HABITS } from './habits.js';
import { SEEDS } from './machine.js';
import { closes, ink } from './pen.js';
import { CHANNEL, grow, settle } from './render.js';
import { follow, smear } from './smear.js';
import { TEXTURE, TILE, textureId, textureTurn } from './texture.js';
import { TISSUES } from './tissue.js';
import { LEAST, flood, voidAt } from './voids.js';

export const TURNS = 12;
export const VERSION = 8;
export const PLAYABLE = 3; // drawings from this edition on can still be continued, each under its own rules
export const LIMITS = { reach: [45, 130], grain: [1, 5], opacity: [5, 100], roll: [0, 99], points: 24, pen: 160, near: 26, fresh: 5200, room: 40000, white: 1 / 3, drags: 240, far: 8000 };

export class RuleError extends Error {}
const fail = (message) => { throw new RuleError(message); };
const int = (value, [min, max], what) =>
  Number.isInteger(value) && value >= min && value <= max ? value : fail(`${what} must be a whole number from ${min} to ${max}.`);
// What the players agree on before the first turn, from edition 6. Older drawings follow CLASSIC.
export const HOUSE = {
  play: { turns: 'Back-and-forth', open: 'Open play' },
  calls: { 1: 'On', 0: 'Off' },
  strokes: { 1: '1', 3: 'Up to 3', 0: 'No limit' },
  end: { 12: '12 turns', 6: '6 turns', 20: '20 turns', 0: 'When we agree' },
};
export const CLASSIC = { play: 'turns', calls: 1, strokes: 1, end: TURNS, players: 2 };
export const MODES = ['auto', 'duo', 'here']; // `here` is a drawing that stays on one device
export const SOLO = { play: 'open', calls: 0, strokes: 0, end: 0, players: 1 }; // somebody draws alone, `here`: every stroke is on the record, and nobody has to press Play
export const PLAYERS = 4;
export const MANY = 12; // the most lines one turn can hold, also without a limit
export const SHAPES = 48; // the most lines a drawing can hold
export const ALONE = 96; // and one that somebody draws alone
const most = ({ players }) => (players === 1 ? ALONE : SHAPES);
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
export function cleanHouse(h, mode) {
  const no = 'Those house rules could not be read.', pick = (key) => (typeof h?.[key] !== 'object' && Object.hasOwn(HOUSE[key], String(h?.[key])) ? h[key] : fail(no));
  const house = { play: pick('play'), calls: pick('calls'), strokes: pick('strokes'), end: pick('end'), players: int(h?.players, mode === 'here' ? [1, PLAYERS] : [2, 2], 'Players') };
  if (![house.calls, house.strokes, house.end].every(Number.isInteger)) fail(no);
  if (mode === 'auto' && house.play !== 'turns') fail('Auto plays back-and-forth.');
  return house;
}
export const cleanBackground = (color, box) => (grounds(box).includes(color) ? color : fail('Pick a background from the box of markers.'));
// The paper is SIZE wide. From edition 7 it can be taller than that, and the first turn says how tall.
export const pageOf = (turns) => turns[0]?.page ?? SIZE;
// From edition 8 a drawing is `flat`: the player says whether a line goes under the drawing or over it, and `body` is all of the drawing.
// Before that the rules decided, and a line on top started a new layer that hid the older ones from later lines.
const flatIn = (v) => v > 7;
export const blank = (height = SIZE, v = VERSION) => ({ body: null, territories: [], layer: 0, base: 0, height, flat: flatIn(v) });
export const cleanPage = (page) => (Number.isInteger(page) && page >= SIZE && page <= TALLEST && page % STEP === 0 ? page : fail('That page size could not be read.'));
export const cleanFill = (f, textures = {}) => ({
  tissue: known({ ...TISSUES, ...textures }, f?.tissue, 'Pick a fill for your line.'), rule: known(RULES, f?.rule, 'Pick a color rule.'),
  ...(f.tissue === 'solid' && f.solid !== undefined ? { solid: typeof f.solid === 'string' && /^#[0-9a-f]{6}$/i.test(f.solid) ? f.solid : fail('Choose a solid color.') } : {}),
  ...(f.cutouts === 1 ? { cutouts: 1 } : {}),
  ...(f.shadow === undefined ? {} : { shadow: {
    ...(f.shadow?.auto === 1 ? { auto: 1 } : {}),
    strength: int(f.shadow?.strength, [1, 100], 'Shadow strength'),
    distance: int(f.shadow.distance, [0, 60], 'Shadow distance'),
    blur: int(f.shadow.blur, [0, 40], 'Shadow softness'),
    angle: int(f.shadow.angle, [0, 360], 'Shadow direction'),
    light: int(f.shadow.light, [0, 1], 'Shadow color'),
  } }),
  ...(f.opacity === undefined ? {} : { opacity: int(f.opacity, LIMITS.opacity, 'Opacity') }),
  grain: int(f.grain, LIMITS.grain, 'Grain'), roll: int(f.roll, LIMITS.roll, 'Variation'),
});
export function cleanTexture(texture) {
  const no = 'That texture could not be read.', list = texture?.strokes;
  // `made` marks one that the machine invented. The number is the whole recipe.
  if (texture?.made !== undefined) return texture.made === 1 && list === undefined ? { made: 1, seed: int(texture.seed, [0, SEEDS - 1], 'Texture number') } : fail(no);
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
export function cleanLine(l, height = SIZE, limit = ALONE) {
  if (l?.edit != null) return { edit: int(l.edit, [1, limit], 'Stroke'),
    ...(l.habit === undefined ? {} : { habit: known(HABITS, l.habit, 'Pick a pattern.'), reach: int(l.reach, LIMITS.reach, 'Reach') }) };
  const points = Array.isArray(l?.points) ? l.points : [];
  const spots = () => points.map((p) => (Array.isArray(p) && p.length === 2 ? p.map((v, i) => int(v, [0, i ? height : SIZE], 'Position')) : fail('That line could not be read.')));
  // `smear` marks a finger drawn through the drawing. It adds no shape, so it has no pattern, and `reach` is the width of the finger.
  // With `edge` it moves only the outlines of the shapes, and their fillings stay where they are.
  if (l?.smear) {
    if (points.length < 2 || points.length > LIMITS.drags) fail('Drag on the drawing first.');
    if (l.move != null) {
      if (points.length !== 2 || l.edge) fail('Move one shape at a time.');
      return { smear: 1, move: int(l.move, [1, limit], 'Shape'), ...(l.gone ? { gone: 1 } : {}), reach: 45, points: spots() }; // `gone` takes the shape away instead
    }
    return { smear: 1, ...(l.edge ? { edge: 1 } : {}), reach: int(l.reach, LIMITS.reach, 'Reach'), points: spots() };
  }
  // `pen` marks a line that stays a line. It has no pattern either, and `reach` is its width. It has more points, so that a loop closes where the hand closed it.
  if (l?.pen && !l.void) {
    if (points.length < 2 || points.length > LIMITS.pen) fail('Draw a line first.');
    return { habit: known(HABITS, l.habit, 'Pick a line pattern.'), reach: int(l.reach, LIMITS.reach, 'Reach'), pen: 1, ...(l.over ? { over: 1 } : {}), points: spots() };
  }
  // `void` marks a tap that fills the empty space around it. It has one point, and the pattern and reach play no part in it.
  if (l?.void ? points.length !== 1 : points.length < 2 || points.length > LIMITS.points) fail('Draw a line or fill a space first.');
  return {
    habit: known(HABITS, l.habit, 'Pick a line pattern.'), reach: int(l.reach, LIMITS.reach, 'Reach'),
    ...(l.void ? { void: 1 } : {}),
    ...(l.over ? { over: 1 } : {}), // drawn over the drawing. Before edition 8: starts a new layer
    ...(l.apart ? { apart: 1 } : {}), // an island: grows without touching the drawing
    points: spots(),
  };
}

// Every line of a turn. They share one pattern and one fill, and each grows a shape of its own.
// From edition 8 a turn can smear the drawing instead. Then all of its strokes are smears.
export const smears = (turn) => Boolean(turn?.line?.smear);
// Paint does not run on for ever: all the smears of a turn together have a longest way and a greatest number of points.
export function checkSmears(lines) {
  if (lines.reduce((sum, l) => sum + l.points.length, 0) > LIMITS.drags || lines.reduce((sum, l) => sum + length(l.points), 0) > LIMITS.far) fail('That is too much smearing for one turn.');
}
export const linesOf = ({ line, more }) => (line ? [line, ...(more ?? []).map((m) => ({ habit: line.habit, reach: line.reach, ...(line.edge ? { edge: 1 } : {}), ...m }))] : []); // what they share is saved once
export function cleanMore(more, line, { strokes }, height = SIZE) {
  if (more === null || more === undefined) return null;
  if (!Array.isArray(more) || !more.length) fail('That line could not be read.');
  if (more.length >= (strokes || MANY)) fail(strokes ? `These house rules allow ${strokes === 1 ? 'one line' : `${strokes} lines`} a turn.` : `One turn holds ${MANY} lines at most.`);
  if (more.some((m) => Boolean(m?.smear) !== Boolean(line.smear))) fail('A turn either draws or smears.');
  return more.map((m) => { const { habit, reach, edge, ...rest } = cleanLine({ ...m, habit: line.habit, reach: line.reach }, height); return rest; });
}

export const houseOf = (turns) => turns[0]?.house ?? CLASSIC;
export const seatOf = (n) => (n - 1) % 2;
export const seatIn = (turn) => turn.seat ?? seatOf(turn.n);
export const turnAt = (turns, n) => (turns[n - 1]?.n === n ? turns[n - 1] : turns.find((t) => t.n === n));
export const drawnIn = (turns) => turns.filter((t) => !t.end);
export const shapesIn = (turns) => turns.reduce((sum, t) => sum + linesOf(t).length, 0);
const capacity = (turns, house) => most(house) + (house.players === 1 ? turns.filter(t => t.origin).length : 0);
export const roomFor = (turns, house = houseOf(turns)) => Math.min(house.strokes || MANY, capacity(turns, house) - shapesIn(turns));
export const nextSeat = (turns) => (turns[0]?.v > 5 ? drawnIn(turns).length % houseOf(turns).players : seatOf(turns.length + 1));
// Who has asked to finish since the last line was drawn. Drawing on takes it back.
export const askers = (turns) => { const keys = []; for (let i = turns.length - 1; i >= 0 && turns[i].end; i--) keys.push(turns[i].author.key); return keys; };
export const drawers = (turns) => [...new Map(drawnIn(turns).filter((t) => t.author.kind !== 'auto').map((t) => [t.author.key, t])).values()]; // one turn of each player
// The set number of turns finishes a drawing. Before that a player who has drawn in it can finish it: a last record with
// `end` and no line. Without a set number, everyone who has drawn in it has to ask for that.
export function finished(turns) {
  const { end } = houseOf(turns);
  if (shapesIn(turns) >= capacity(turns, houseOf(turns)) || (end && drawnIn(turns).length >= end)) return true;
  if (!turns.at(-1)?.end) return false;
  const asked = end ? null : askers(turns);
  return !asked || drawers(turns).every((t) => asked.includes(t.author.key));
}
// A turn is one whole territory: a line and its own filling. In edition 2 a turn filled the
// territory of the turn before, so its first turn had no filling and its last one had no line.
export const needsFill = (n, v = VERSION) => v > 2 || n > 1;
export const needsLine = (n, v = VERSION) => v > 2 || n < TURNS;
export const fillerOf = (t, turns) => (turns[0].v > 2 ? turns.findLast(turn => turn.line?.edit === t.by && turn.fill) ?? turnAt(turns, t.by) : turns[t.by]);
// What the turn just before used. Players may repeat it; Auto never does, and its saved moves replay only while that stays so.
export const resting = (turns) => { const last = drawnIn(turns).at(-1); return { habit: last?.line?.habit ?? null, tissue: last?.fill?.tissue ?? null }; };

// A territory's shape depends on its line and on the turn before it, never on anything hidden.
const seedFor = (n, prev, i) => `${n}${i ? `.${i}` : ''}:${prev}`;
const onPage = (k, rows) => { const i = k % N, j = (k - i) / N, lo = PAD / STEP; return i >= lo && i < N - lo && j >= lo && j < rows - lo; };
// The page is full once no blank patch is large enough to aim a line at.
// The channels around islands are open page too, but too thin to count.
function isFull({ body, territories, base }) {
  const least = territories.slice(base).some((t) => t.apart) ? CHANNEL : 0;
  const rows = rowsOf(body), seen = new Uint8Array(body.length), white = (k) => !seen[k] && !(body[k] < least) && onPage(k, rows);
  for (let start = 0; start < body.length; start++) {
    if (!white(start)) continue;
    const patch = [start];
    seen[start] = 1;
    for (let k = 0; k < patch.length; k++) for (const step of [1, -1, N, -N]) { const q = patch[k] + step; if (white(q)) { seen[q] = 1; patch.push(q); } }
    if (patch.length * STEP * STEP >= LIMITS.room) return false;
  }
  return true;
}
// What the next line grows from. On a full page that is nothing: the line starts a new layer on top,
// anywhere, and later lines grow from that layer. So there is always a move left.
const fulls = new WeakMap();
const above = (state) => (state.flat ? { ...state, body: null } : { body: null, territories: state.territories, layer: state.layer + 1, base: state.territories.length, height: state.height });
export function groundFor(state) {
  if (!state.body) return state;
  if (!fulls.has(state.body)) fulls.set(state.body, isFull(state) ? above(state) : null);
  return fulls.get(state.body) ?? state;
}
// The ground a saved turn was called on. Turns from before there were layers squeezed into what was left.
// A filled void goes into the layer that is there, but its turn was called on what the next line would have grown from.
export const groundOf = (turn, state) => (state.flat || turn.line?.over || turn.line?.void ? groundFor(state) : state);

function checkVoid(state, point) {
  const found = voidAt(state, point);
  if (!found) fail('That spot is not empty. Tap an empty space.');
  if (found.area < LEAST) fail('That space is too small to fill.');
}

// Shapes are numbered as they come: `n` is the shape, `by` the turn that drew it and `i` which of that turn's lines it is.
export function growTurn(state, line, n, prev, i = 0, seed = seedFor(n, prev, i)) {
  if (line.void) checkVoid(state, line.points[0]);
  const { body, flat } = state, over = flat && Boolean(line.over), height = body ? heightOf(body) : state.height ?? SIZE, t = line.void ? flood(state, line.points[0], seed) : line.pen ? ink(null, line, seed, height) : grow(over ? null : body, line, seed, height, flat ? over : undefined);
  if (over && body) t.body = body.map((value, k) => Math.min(value, t.phi[k]));
  let fresh = 0;
  for (let j = PAD / STEP; j < rowsFor(height) - PAD / STEP; j++) for (let i = PAD / STEP; i < N - PAD / STEP; i++) { const k = j * N + i; if (t.phi[k] < 0 && !(body && body[k] < 0)) fresh++; }
  return { ...t, n: (state.territories ?? []).reduce((most, other) => Math.max(most, other.n), 0) + 1, by: n, i, layer: over ? state.territories.length : state.layer, fresh: fresh * STEP * STEP };
}
// Rebuild just the selected outline along its original stroke in its current position.
function reshape(state, turns, edit) {
  const target = state.territories.find(t => t.by === edit.edit);
  if (!target || target.pen || target.void) fail('Choose a patterned shape.');
  const source = linesOf(turnAt(turns, target.by))[target.i];
  const points = source.points.map(p => follow(p, target.been ?? [], state.height));
  const { body, ...form } = grow(null, { ...source, points, habit: edit.habit, reach: edit.reach }, target.seed, state.height, target.over);
  const { n, by, i, layer, been } = target;
  const shape = { ...form, n, by, i, layer, been, patternReach: edit.reach };
  const territories = state.territories.map(t => t === target ? shape : t);
  const union = Float32Array.from(body);
  for (const t of territories) if (t !== shape) {
    for (let k = 0; k < union.length; k++) union[k] = Math.min(union[k], t.phi[k]);
  }
  return { ...state, territories, body: settle(union) };
}

export function growAll(turns, state = blank(pageOf(turns))) {
  const done = state.done ?? 0; // how many turns are in it already
  if (!done) state = { ...state, height: pageOf(turns), ...(turns.length ? { flat: flatIn(turns[0].v) } : {}) };
  for (const turn of turns.slice(done)) for (const [i, line] of linesOf(turn).entries()) {
    const legacy = turn.origin?.v < 8;
    if (legacy) state = { ...state, flat: false };
    state = line.edit ? (line.habit ? reshape(state, turns, line) : state) : line.smear ? smear(state, line) ?? state : add(state, growTurn(line.over && !state.flat ? above(state) : state, line, turn.n, turn.prev, i, turn.origin?.seed), line);
    if (legacy) state = { ...state, flat: true };
  }
  return { ...state, done: Math.max(done, turns.length) };
}
// The drawing with one more shape in it.
export function add(state, { body, ...t }, { over }) {
  const { territories, layer, base, height, flat } = over && !state.flat ? above(state) : state;
  return { body: settle(body), territories: [...territories, t], layer, base, height, flat, done: state.done };
}

// Edition 5 lets a line begin anywhere. One that touches the drawing on its way joins it, and any other becomes an island.
export const islands = (v) => v > 4;
export const touches = (body, line) => curve(line.points).some((p) => sample(body, ...p) <= LIMITS.near);

export function checkLine(state, grown, line, v = VERSION) {
  if (!state.body) return null;
  if (!islands(v) && sample(state.body, ...line.points[0]) > LIMITS.near) return `Start your line on the ${state.layer ? 'newest layer' : 'drawing'}, so the new growth stays attached.`;
  if (grown.fresh < LIMITS.fresh) return state.layer ? 'That line has too little room. Aim away from the newest layer.' : 'That line has too little blank space around it. Try a blank area.';
  return null;
}

// Finds a place for any line, so none is ever turned away. The player picks under or over. A line without enough room
// under the drawing goes over it.
function lay(line, over, state, n, prev, v, i) {
  if (!over || !state.body) {
    const under = state.body && !touches(state.body, line) ? { ...line, apart: 1 } : line, grown = growTurn(state, under, n, prev, i);
    if (!checkLine(state, grown, under, v)) return { line: under, grown };
  }
  const top = { ...line, over: 1 };
  return { line: top, grown: growTurn(state, top, n, prev, i) };
}
// Before edition 8 the line itself decided. It grows from the drawing when it runs into the white.
// A line mostly over the drawing would grow out of sight behind it, so it starts a new layer on top.
// So does one without enough room, and any line on a full page.
const runsOut = (body, line) => { const path = curve(line.points); return path.filter((p) => sample(body, ...p) > 0).length >= path.length * LIMITS.white; };
export function place({ over, apart, ...line }, state, n, prev, v = VERSION, i = 0) {
  if (line.void) return { line, grown: growTurn(state, line, n, prev, i) };
  if (line.pen) { const top = state.body ? { ...line, over: 1 } : line; return { line: top, grown: growTurn(state, top, n, prev, i) }; } // always on top, so it is never refused
  if (state.flat) return lay(line, over, state, n, prev, v, i);
  const ground = groundFor(state);
  if (ground.body ? runsOut(ground.body, line) : !state.body) {
    const open = ground.body && islands(v) && !touches(ground.body, line) ? { ...line, apart: 1 } : line;
    const grown = growTurn(ground, open, n, prev, i);
    if (!checkLine(ground, grown, open, v)) return { line: open, grown };
  }
  const top = { ...line, over: 1 };
  return { line: top, grown: growTurn(above(state), top, n, prev, i) };
}

// ---------- calls ----------
const bearing = (a, b) => Math.atan2(b[1] - a[1], b[0] - a[0]);
const turned = (path) => {
  const p = path.filter((_, i) => i % 4 === 0);
  let sum = 0;
  for (let i = 2; i < p.length; i++) { const d = bearing(p[i - 1], p[i]) - bearing(p[i - 2], p[i - 1]); sum += Math.atan2(Math.sin(d), Math.cos(d)); }
  return Math.abs(sum) * (180 / Math.PI);
};
const QUARTERS = [['top left', 250, 0.25], ['top right', 750, 0.25], ['bottom left', 250, 0.75], ['bottom right', 750, 0.75]];
export function emptiest(body) {
  const height = heightOf(body);
  let best = null;
  for (const [name, x, part] of QUARTERS) {
    const y = height * part;
    let free = 0;
    for (let i = -225; i <= 225; i += 50) for (let j = -225; j <= 225; j += 50) if (sample(body, x + i, y + (j * height) / SIZE) > 0) free++;
    if (!best || free > best.free) best = { name, x, y, free, half: height / 4 };
  }
  return best;
}

// Each call is an instruction for the next line. `fits` keeps out calls that cannot be answered.
export const CALLS = {
  empty: {
    text: (s) => `Grow into the ${emptiest(s.body).name}, where the ${s.layer ? 'newest layer has the most room' : 'paper is emptiest'}.`,
    fits: (s) => s.body && emptiest(s.body).free >= 25,
    test: (path, s) => { const q = emptiest(s.body), e = path.at(-1); return Math.abs(e[0] - q.x) <= 250 && Math.abs(e[1] - q.y) <= q.half; },
  },
  island: {
    text: () => 'Start an island. Touch nothing.', since: 5, fits: (s) => s.body && emptiest(s.body).free >= 25,
    test: (path, s) => path.every((p) => sample(s.body, ...p) > LIMITS.near),
  },
  curl: { text: () => 'Curl your line at least half way around.', fits: () => true, test: (path) => turned(path) >= 180 },
  straight: { text: () => 'Grow in one straight line.', fits: () => true, test: (path) => length(path) >= 120 && dist(path[0], path.at(-1)) / length(path) >= 0.97 },
  bud: { text: () => 'Keep it short. Make a bud.', fits: () => true, test: (path) => length(path) <= 110 },
  far: { text: () => 'Reach far, almost half the page.', fits: () => true, test: (path) => length(path) >= 430 },
  edge: { text: () => 'Run to the edge of the paper.', fits: () => true, test: (path, s) => { const [x, y] = path.at(-1); return Math.min(x, y, SIZE - x, (s?.body ? heightOf(s.body) : s?.height ?? SIZE) - y) <= 45; } },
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
  if (!turns.length || !needsLine(n, turns[0].v) || !houseOf(turns).calls) return null;
  const recent = turns.slice(-4).map((t) => t.call); // no call comes back within four turns
  const ids = Object.keys(CALLS).filter((id) => (CALLS[id].since ?? 0) <= turns[0].v && CALLS[id].fits(state) && !recent.includes(id));
  return ids[parseInt(turns.at(-1).hash.slice(-6), 16) % ids.length];
}
export const callText = (id, n, state) => (id ? CALLS[id].text(state) : n === 1 ? 'Draw the first line anywhere. It will swell into a territory.' : 'Fill the last territory to close the drawing.');
export const answered = (id, lines, state) => lines.some((line) => answers(id, line, state)); // one line of a turn is enough
export const answers = (id, line, state) => (!id ? true : line.smear ? false : line.void ? id === 'empty' && fillsRoom(line, state) : CALLS[id].test(curve(line.points), state));
// Filling the space that a call points at is an answer too.
const fillsRoom = (line, state) => { const q = emptiest(state.body), found = voidAt(state, [q.x, q.y]); return Boolean(found) && found === voidAt(state, line.points[0]); };

const an = (word) => (/^[aeiou]/.test(word) ? 'an' : 'a');
const fillNoun = ({ tissue }, n, texture) => TISSUES[tissue]?.noun ?? (tissue === textureId(n) ? (texture?.made ? 'a texture the machine invented' : 'a new hand-drawn texture') : `the texture from turn ${textureTurn(tissue)}`);
export const describeFill = (fill, v = VERSION, n = 0, many = false, texture = null) => `filled ${many ? 'them' : v > 2 ? 'it' : 'the open territory'} with ${fillNoun(fill, n, texture)}`;
export const describeLine = (line, v = VERSION) => line.void ? 'filled an empty space' : line.pen ? `drew ${penned([line])}` : line.over && flatIn(v) ? `drew ${an(HABITS[line.habit].noun)} ${HABITS[line.habit].noun} on top` : `${line.over ? 'started a new layer with' : line.apart ? 'started an island with' : 'grew'} ${an(HABITS[line.habit].noun)} ${HABITS[line.habit].noun}`;
const describeLines = (lines, v) => {
  if (lines.length < 2) return describeLine(lines[0], v);
  const many = `${COUNTS[lines.length] ?? lines.length} ${HABITS[lines[0].habit].noun}s`;
  if (flatIn(v) && lines.every((l) => l.over)) return `drew ${many} on top`;
  return `${lines[0].over && !flatIn(v) ? 'started a new layer with' : lines.every((l) => l.apart) ? 'started islands with' : 'grew'} ${many}`;
};
// Lines that stayed lines, and those that closed into loops.
const penned = (lines) => { const loops = lines.filter(closes).length, open = lines.length - loops, some = (n, one, many) => n && (n > 1 ? `${COUNTS[n] ?? n} ${many}` : one); return [some(loops, 'a loop', 'loops'), some(open, 'an open line', 'open lines')].filter(Boolean).join(' and '); };
const COUNTS = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
function describeTurn({ v, n, fill, line, more, texture }) {
  if (line.edit) return 'edited stroke ' + line.edit;
  if (line.move) return line.gone ? 'deleted a shape' : 'moved a shape';
  if (line.smear) return line.edge ? 'smeared the outlines' : 'smeared the drawing';
  const all = linesOf({ line, more }), lines = all.filter((l) => !l.void && !l.pen), pens = all.filter((l) => l.pen), holes = all.length - lines.length - pens.length;
  const spaces = n === 1 && line.void ? 'the page' : holes > 1 ? `${COUNTS[holes] ?? holes} empty spaces` : 'an empty space';
  if (!lines.length && pens.length) {
    const loops = pens.filter(closes).length, filled = [loops && (loops < pens.length ? `the ${loops > 1 ? 'loops' : 'loop'}` : loops > 1 ? 'them' : 'it'), holes && spaces].filter(Boolean).join(' and ');
    return `drew ${penned(pens)}${filled && ` and filled ${filled} with ${fillNoun(fill, n, texture)}`}`;
  }
  if (!lines.length) return `filled ${spaces} with ${fillNoun(fill, n, texture)}`;
  return `${describeLines(lines, v)} and ${describeFill(fill, v, n, lines.length > 1, texture)}${pens.length ? `, and drew ${penned(pens)} too` : ''}${holes ? `, and ${pens.length ? 'filled ' : ''}${spaces} too` : ''}`;
}
export const describe = ({ v, n, fill, line, more, texture, end }) => (end ? 'finished the drawing' : v > 2 ? describeTurn({ v, n, fill, line, more, texture }) : [fill && describeFill(fill, v), line && describeLine(line)].filter(Boolean).join(', then '));
