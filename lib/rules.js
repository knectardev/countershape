import { SHAPES, SIZE, polar } from './geometry.js';

export const TURNS = 12;
export const VERSION = 1;

export const PIGMENTS = {
  ochre: '#e9a800', green: '#1f8a5b', violet: '#7b4fc9', pink: '#ee6f9e', sky: '#3fa9d0', graphite: '#2a2d34',
};
export const PENS = ['#2145c7', '#dd3b26']; // first player, second player

export const FUNCTIONS = {
  repeat: { label: 'Repeat', params: { count: [2, 12], gap: [10, 400], dir: [0, 359] } },
  rotate: { label: 'Rotate', params: { count: [2, 36], px: [-1000, 2000], py: [-1000, 2000] } },
  color: { label: 'Color', styles: ['flood', 'heavy', 'hatch'] },
  loop: { label: 'Loop', params: { count: [3, 40], scale: [70, 98], twist: [-45, 45], drift: [0, 60] } },
};

export class RuleError extends Error {}
const fail = (message) => { throw new RuleError(message); };
const int = (value, [min, max], what) =>
  Number.isInteger(value) && value >= min && value <= max ? value : fail(`${what} must be a whole number from ${min} to ${max}.`);

export const GAME_ID = /^[a-z2-7]{10}$/;

export function cleanName(name) {
  const tidy = String(name ?? '').normalize('NFC').replace(/\s+/g, ' ').trim();
  if (!/^[\p{L}\p{N}][\p{L}\p{M}\p{N} _.'-]{0,23}$/u.test(tidy)) fail('Use 1 to 24 letters, numbers or spaces for your name.');
  if (/^auto$/i.test(tidy)) fail('Auto is the name of the software player. Pick another name.');
  return tidy;
}

// Rebuilds the input from known fields only, so nothing unexpected reaches the ledger.
export function cleanShape(s) {
  if (!s || !Object.hasOwn(SHAPES, s.type)) fail('Pick one of the shapes.');
  return {
    type: s.type,
    x: int(s.x, [0, SIZE], 'Position'), y: int(s.y, [0, SIZE], 'Position'),
    r: int(s.r, [10, 500], 'Size'), a: int(s.a, [0, 359], 'Angle'),
  };
}

export function cleanFn(fn) {
  if (!fn || !Object.hasOwn(FUNCTIONS, fn.type)) fail('Pick one function: repeat, rotate, color or loop.');
  if (fn.type === 'color') {
    if (!Object.hasOwn(PIGMENTS, fn.pigment) || !FUNCTIONS.color.styles.includes(fn.style)) fail('Pick a color and a style.');
    return { type: 'color', pigment: fn.pigment, style: fn.style };
  }
  const out = { type: fn.type };
  for (const [key, range] of Object.entries(FUNCTIONS[fn.type].params)) out[key] = int(fn[key], range, key);
  return out;
}

// The function from the turn just before rests, so nobody can answer in kind.
export const restingFn = (turns) => turns.at(-1)?.fn.type ?? null;

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const mirror = (s) => ({ x: SIZE - s.x, y: SIZE - s.y });
const noun = (s) => SHAPES[s.type].noun;

// Each call is an instruction the last turn gives to the next one.
// `fits` keeps out calls the last shape cannot support; `test` decides if the answer meets it.
export const CALLS = {
  cross: {
    text: (p) => `Cross the ${noun(p)}.`,
    fits: (p) => p.r >= 40,
    test: (s, p) => { const d = dist(s, p); return d < s.r + p.r && d > Math.abs(s.r - p.r); },
    guide: (p) => ({ x: p.x, y: p.y, r: p.r }),
  },
  inside: {
    text: (p) => `Draw inside the ${noun(p)}.`,
    fits: (p) => p.r >= 90,
    test: (s, p) => dist(s, p) + s.r <= p.r,
    guide: (p) => ({ x: p.x, y: p.y, r: p.r }),
  },
  enclose: {
    text: (p) => `Enclose the ${noun(p)}.`,
    fits: (p) => p.r <= 220,
    test: (s, p) => dist(s, p) + p.r <= s.r,
    guide: (p) => ({ x: p.x, y: p.y, r: p.r }),
  },
  opposite: {
    text: () => 'Answer from the opposite side of the canvas.',
    fits: (p) => dist(p, { x: 500, y: 500 }) >= 170,
    test: (s, p) => dist(s, mirror(p)) <= 140,
    guide: (p) => ({ ...mirror(p), r: 140 }),
  },
  smaller: {
    text: (p) => `Answer at half the size of the ${noun(p)}, or less.`,
    fits: (p) => p.r >= 60,
    test: (s, p) => s.r * 2 <= p.r,
  },
  bigger: {
    text: (p) => `Answer at twice the size of the ${noun(p)}, or more.`,
    fits: (p) => p.r <= 200,
    test: (s, p) => s.r >= p.r * 2,
  },
  curve: {
    text: () => 'Answer with a curve.',
    fits: (p) => SHAPES[p.type].family !== 'curve',
    test: (s) => SHAPES[s.type].family === 'curve',
  },
  corner: {
    text: () => 'Answer with corners.',
    fits: (p) => SHAPES[p.type].family !== 'corner',
    test: (s) => SHAPES[s.type].family === 'corner',
  },
  center: {
    text: () => 'Reach the center of the canvas.',
    fits: (p) => dist(p, { x: 500, y: 500 }) > p.r,
    test: (s) => dist(s, { x: 500, y: 500 }) <= s.r,
    guide: () => ({ x: 500, y: 500, r: 14 }),
  },
};

// The call comes from the last turn's hash, so anyone can work it out again.
export function callFor(turns) {
  const last = turns.at(-1);
  if (!last) return null;
  const ids = Object.keys(CALLS).filter((id) => CALLS[id].fits(last.shape));
  return ids[parseInt(last.hash.slice(-6), 16) % ids.length];
}
export const callText = (id, turns) => (id ? CALLS[id].text(turns.at(-1).shape) : 'Open the drawing. Put the first shape anywhere.');
export const answers = (id, shape, turns) => (id ? CALLS[id].test(shape, turns.at(-1).shape) : true);

export const seatOf = (n) => (n - 1) % 2;
const article = (word) => (/^[aeiou]/.test(word) ? 'an' : 'a');

export function describe({ shape, fn }) {
  const thing = `${article(noun(shape))} ${noun(shape)}`;
  if (fn.type === 'repeat') return `${thing}, repeated ${fn.count} times`;
  if (fn.type === 'rotate') return `${thing}, rotated through ${fn.count} positions`;
  if (fn.type === 'loop') return `${thing}, looped ${fn.count} times`;
  return `${thing}, ${{ flood: 'flooded with', heavy: 'drawn heavy in', hatch: 'hatched in' }[fn.style]} ${fn.pigment}`;
}

export const ownEdge = (s) => polar(s.x, s.y, s.r, s.a + 180).map(Math.round);
