import { SHAPES, SIZE, expand, polar } from './geometry.js';
import { CALLS, FUNCTIONS, PIGMENTS, answers, callFor, ownEdge, restingFn } from './rules.js';

// Auto has no secret state. Its move is a pure function of the ledger, seeded by the last hash,
// so anyone can replay it and confirm that the software really made that turn.
function random(hash) {
  let [a, b, c, d] = [0, 8, 16, 24].map((i) => parseInt(hash.slice(i, i + 8), 16) | 0);
  return () => {
    const t = (((a + b) | 0) + d) | 0;
    d = (d + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    c = (c + t) | 0;
    return (t >>> 0) / 4294967296;
  };
}

export function autoMove(turns) {
  const last = turns.at(-1);
  const rnd = random(last.hash);
  const pick = (list) => list[Math.floor(rnd() * list.length)];
  const between = (min, max) => Math.round(min + rnd() * (max - min));
  const clamp = (v, min, max) => Math.min(max, Math.max(min, Math.round(v)));
  const call = callFor(turns);
  const guide = CALLS[call].guide?.(last.shape);
  const used = turns.map((t) => t.shape.type);
  const usedPigments = turns.map((t) => t.fn.pigment);

  const shape = () => {
    const p = last.shape;
    const spot = pick([
      () => [between(120, 880), between(120, 880)],
      () => [SIZE - p.x, SIZE - p.y],
      () => [p.x, p.y],
      () => polar(p.x, p.y, p.r, between(0, 359)),
      () => (guide ? polar(guide.x, guide.y, rnd() * guide.r, between(0, 359)) : [500, 500]),
    ])();
    const r = pick([() => between(40, 120), () => between(120, 260), () => between(260, 420), () => p.r / 2.2, () => p.r * 2.1])();
    return {
      type: pick(Object.keys(SHAPES)),
      x: clamp(spot[0], 0, SIZE), y: clamp(spot[1], 0, SIZE),
      r: clamp(r, 20, 460), a: (between(0, 23) * 15) % 360,
    };
  };

  const fn = (s) => {
    const type = pick(Object.keys(FUNCTIONS).filter((t) => t !== restingFn(turns)));
    if (type === 'repeat') {
      // Aim the row across the canvas instead of off its nearest edge.
      const toward = (Math.round((Math.atan2(500 - s.y, 500 - s.x) * 180) / Math.PI / 15) * 15 + 360) % 360;
      return { type, count: between(3, 9), gap: clamp(s.r * pick([0.25, 0.5, 1]), 12, 180), dir: toward };
    }
    if (type === 'rotate') {
      const [px, py] = pick([[500, 500], [last.shape.x, last.shape.y], ownEdge(s)]);
      return { type, count: pick([3, 4, 5, 6, 8, 10, 12, 16, 24]), px, py };
    }
    if (type === 'color') return { type, pigment: pick(Object.keys(PIGMENTS)), style: pick(FUNCTIONS.color.styles) };
    return { type, count: between(8, 32), scale: between(84, 96), twist: pick([-15, -8, -5, 0, 3, 5, 9, 15]), drift: pick([0, 0, 8, 18, 34]) };
  };

  const score = (s, f) => {
    const copies = expand(s, f);
    const visible = copies.filter((c) => c.x > 20 && c.x < 980 && c.y > 20 && c.y < 980).length / copies.length;
    let points = answers(call, s, turns) ? 10 : 0;
    points += visible * 4;
    points -= used.filter((t) => t === s.type).length;
    if (f.type === 'rotate' && Math.hypot(s.x - f.px, s.y - f.py) < 25) points -= 6; // spins in place, nearly invisible
    if (f.type === 'color' && f.style === 'flood' && s.r > 260) points -= 4; // would bury the drawing
    if (f.type === 'color' && usedPigments.includes(f.pigment)) points -= 1;
    return points + rnd() * 1.5;
  };

  let best = null;
  for (let i = 0; i < 80; i++) {
    const s = shape(), f = fn(s), points = score(s, f);
    if (!best || points > best.points) best = { shape: s, fn: f, points };
  }
  return { shape: best.shape, fn: best.fn };
}
