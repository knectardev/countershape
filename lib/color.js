import { dist } from './field.js';

// Boxes of markers. `dark` draws outlines and heavy pieces.
export const BOXES = {
  poster: { label: 'Poster', paper: '#f7f6f2', dark: '#16161c', colors: ['#fb5a3c', '#c9d62e', '#6c9ff0', '#2440c8', '#dc2348', '#e8913f', '#1780b4', '#b9bcc6'] },
  candy: { label: 'Candy', paper: '#f6f5f1', dark: '#141414', colors: ['#ee74c4', '#2150c8', '#2fae70', '#ffe11f'] },
  meadow: { label: 'Meadow', paper: '#f8f3e6', dark: '#1d2063', colors: ['#ee6d9a', '#a5c74f', '#2f9bb0', '#f07a35', '#87479a', '#f7dc6a', '#5d5e6b', '#17835f', '#f4b9b0'] },
  blocks: { label: 'Blocks', paper: '#f4f4f3', dark: '#151515', colors: ['#6f1420', '#fde85c', '#5b8597', '#f4aa6b', '#8b4a2b', '#e02f45', '#3f8fd6', '#7cc03a'] },
  ink: { label: 'Ink', paper: '#f1f1ee', dark: '#17181c', colors: ['#f1f1ee', '#cfd0cf', '#8d9095', '#f1f1ee', '#3a3c42'] },
};

// What the page itself can be: the plain paper or any marker in the box. Shapes keep the plain paper inside them.
export const grounds = (box) => [...new Set([BOXES[box].paper, ...BOXES[box].colors, BOXES[box].dark])];
export const groundColor = (first) => first.background ?? BOXES[first.box].paper; // `first` is a drawing's first turn

export const RULES = {
  neighbors: { label: 'Neighbors', hint: 'No two touching pieces match.' },
  flip: { label: 'Flip', hint: 'The color flips at every line.' },
  drift: { label: 'Drift', hint: 'Color shifts from the rim to the heart.' },
  sparse: { label: 'Sparse', hint: 'Mostly line, with a few filled pieces.' },
};

export const HATCH = 'hatch';

const light = (hex) => [0.2126, 0.7152, 0.0722].reduce((sum, w, i) => { const v = parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255; return sum + w * (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); }, 0.05);
export const contrast = (a, b) => Math.max(light(a), light(b)) / Math.min(light(a), light(b));

// Returns a function that colors one piece at a time: { x, y, r, parity, depth 0..1, avoid }.
export function colorist(rule, box, rnd) {
  const { colors, dark, paper } = BOXES[box];
  const set = rnd.shuffle(colors).slice(0, 5), placed = new Map(), CELL = 60;
  const near = (p) => {
    const out = [], i = Math.floor(p.x / CELL), j = Math.floor(p.y / CELL);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) out.push(...(placed.get(`${i + a},${j + b}`) ?? []));
    return out;
  };
  const remember = (p, color) => {
    const key = `${Math.floor(p.x / CELL)},${Math.floor(p.y / CELL)}`;
    if (!placed.has(key)) placed.set(key, []);
    placed.get(key).push({ ...p, color });
    return color;
  };
  const fresh = (p, list) => {
    const taken = near(p).filter((q) => dist([p.x, p.y], [q.x, q.y]) < (p.r + q.r) * 1.1).map((q) => q.color);
    const free = rnd.shuffle(list).filter((c) => c !== p.avoid && !taken.includes(c));
    if (free.length) return free[0];
    return rnd.shuffle(list).filter((c) => c !== p.avoid).sort((a, b) => taken.filter((t) => t === a).length - taken.filter((t) => t === b).length)[0];
  };
  const pickers = {
    neighbors: (p) => (rnd() < 0.09 && p.avoid !== dark ? dark : remember(p, fresh(p, set))),
    flip: (p) => {
      const pair = [set[0], set[1], set[2]], want = pair[p.parity % 2];
      return want === p.avoid ? pair[2] : rnd() < 0.035 ? dark : want;
    },
    drift: (p) => {
      const steps = [...set.slice(0, 4), dark], i = Math.min(4, Math.max(0, Math.floor(p.depth * 4.2 + (rnd() - 0.5) * 0.7)));
      return steps[i] === p.avoid ? steps[(i + 1) % 5] : steps[i];
    },
    sparse: (p) => {
      const roll = rnd();
      if (p.avoid) return p.avoid === paper || p.avoid === HATCH ? fresh(p, set.slice(0, 3)) : paper;
      return roll < 0.24 ? remember(p, fresh(p, set.slice(0, 3))) : roll < 0.62 ? HATCH : paper;
    },
  };
  return Object.assign(pickers[rule], { set, dark, paper, ground: rule === 'sparse' ? paper : rule === 'flip' ? set[2] : set.at(-1) });
}
