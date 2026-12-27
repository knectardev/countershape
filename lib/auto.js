import { RULES } from './color.js';
import { N, SIZE, clamp, curve, loops, random, sample, slope } from './field.js';
import { HABITS } from './habits.js';
import { texturesIn } from './texture.js';
import { LIMITS, answers, callFor, checkLine, emptiest, growTurn, needsLine, resting } from './rules.js';

// Auto has no secret state. Its move is worked out from the ledger alone, seeded by the last hash,
// so anyone can replay it and confirm that the software really made that turn.
const SUITS = { fan: ['whorl', 'whorl', 'weave', 'maze'], lattice: ['weave', 'weave', 'ribs', 'cells'], crag: ['contour', 'contour', 'shatter', 'weave'], tendril: ['ribs', 'maze', 'cells', 'contour'], swell: ['maze', 'cells', 'shatter', 'whorl', 'contour'], stair: ['ribs', 'weave', 'shatter', 'contour'] };

const BLANK = new Float32Array(N * N).fill(1e4);

// `state` is the ground it grows from. Without a body, it opens a new layer on a full page.
export function autoMove(turns, state) {
  const last = turns.at(-1), { v } = last, n = turns.length + 1, rnd = random(last.hash), rests = resting(turns);
  const fewest = (options, used) => {
    const count = (o) => used.filter((u) => u === o).length;
    return options.map((o) => [o, count(o) * 2 + rnd() * 1.6]).sort((a, b) => a[1] - b[1])[0][0];
  };
  const fills = turns.map((t) => t.fill).filter(Boolean);
  // From edition 4 Auto also borrows what players drew by hand. It never draws a texture itself.
  const drawn = v > 3 ? Object.keys(texturesIn(turns)).filter((t) => t !== rests.tissue) : [];
  const fillFor = (habit) => ({
    tissue: drawn.length && rnd() < 0.4 ? fewest(drawn, fills.map((f) => f.tissue)) : fewest(SUITS[habit].filter((t) => t !== rests.tissue), fills.map((f) => f.tissue)), rule: fewest(Object.keys(RULES), fills.map((f) => f.rule)),
    grain: clamp(Math.round(rnd.between(1.6, 4.6)), 1, 5), roll: Math.floor(rnd() * 100),
  });
  // Edition 2 fills the territory before this one, and does so first. Now the filling suits Auto's own line.
  const early = v > 2 ? null : fillFor(last.line.habit);
  if (!needsLine(n, v)) return { fill: early };
  const done = (line) => ({ fill: early ?? fillFor(line.habit), line });

  const call = callFor(turns, state), over = !state.body, body = state.body ?? BLANK;
  const rim = loops(body, 0, 400).flat().filter(([x, y]) => x > 30 && y > 30 && x < SIZE - 30 && y < SIZE - 30);
  const starts = over ? [250, 420, 580, 750].flatMap((x) => [250, 420, 580, 750].map((y) => [x, y])) : rim.length ? rim : [[SIZE / 2, SIZE / 2]];
  const habits = Object.keys(HABITS).filter((h) => h !== rests.habit && (h !== 'stair' || n > 5));
  const used = turns.map((t) => t.line?.habit);
  const inPage = ([x, y]) => x >= 0 && y >= 0 && x <= SIZE && y <= SIZE;

  const propose = () => {
    const habit = fewest(habits, used), start = rnd.pick(starts), out = over ? rnd.pick([[0, 1], [1, 0], [0, -1], [-1, 0]]) : slope(body, ...start, 10) ?? [0, 1], gap = 34;
    const len = call === 'bud' ? rnd.between(70, 100) : call === 'far' ? rnd.between(450, 560) : rnd.between(150, 400), steps = clamp(Math.round(len / gap), 2, 18);
    let a = Math.atan2(out[1], out[0]) + rnd.between(-0.7, 0.7), bend = rnd.between(-0.16, 0.16);
    if (call === 'curl') bend = (rnd() < 0.5 ? -1 : 1) * rnd.between(3.6, 4.4) / steps;
    if (call === 'straight') bend = 0;
    if (call === 'hug') a += (rnd() < 0.5 ? 1 : -1) * rnd.between(0.7, 1.3);
    if (habit === 'stair') a += rnd() < 0.7 ? Math.PI : 0;
    const goal = call === 'empty' ? emptiest(body) : null, points = [start];
    for (let i = 0; i < steps; i++) {
      const p = points.at(-1);
      if (goal && i > 0) { const want = Math.atan2(goal.y - p[1], goal.x - p[0]) - a; a += clamp(Math.atan2(Math.sin(want), Math.cos(want)), -0.45, 0.45); }
      if (call === 'hug') { const g = slope(body, ...p, 12), d = sample(body, ...p); if (g && i > 0) { const along = Math.atan2(g[1], g[0]) + (bend > 0 ? 1.57 : -1.57) * (d > 42 ? 1.35 : 0.85), want = along - a; a += Math.atan2(Math.sin(want), Math.cos(want)) * 0.7; } }
      points.push([p[0] + Math.cos(a) * (len / steps), p[1] + Math.sin(a) * (len / steps)]);
      a += goal ? 0 : bend;
      if (call === 'edge' && !inPage(points.at(-1))) break;
    }
    const line = { habit, reach: Math.round(rnd.between(72, 128)), ...(over ? { over: 1 } : {}), points: points.map((p) => p.map((v) => clamp(Math.round(v), 0, SIZE))) };
    let open = 0;
    const path = curve(line.points, 20);
    for (const p of path) open += sample(body, ...p) > line.reach * 0.5 ? 1 : 0;
    const score = (answers(call, line, state) ? 9 : 0) + Math.min(open, 14) * 0.8 - points.filter((p) => !inPage(p)).length * 1.5 + rnd() * 2;
    return { line, score };
  };

  const ideas = Array.from({ length: 90 }, propose).sort((a, b) => b.score - a.score);
  let best = null;
  for (const { line, score } of ideas.slice(0, 7)) {
    const grown = growTurn(state, line, n, last.hash);
    if (checkLine(state, grown, line)) continue;
    const total = score + Math.min(8, grown.fresh / 9000);
    if (!best || total > best.total) best = { line, total };
  }
  if (best) return done(best.line);
  // Crowded page: climb over the drawing toward whatever is still open.
  for (const { line } of ideas) for (const habit of habits) { const tryLine = { ...line, habit, reach: LIMITS.reach[1] }; if (!checkLine(state, growTurn(state, tryLine, n, last.hash), tryLine)) return done(tryLine); }
  return done(ideas[0].line);
}
