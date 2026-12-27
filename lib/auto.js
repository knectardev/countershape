import { RULES } from './color.js';
import { N, SIZE, TAU, clamp, curve, loops, random, rowsFor, sample, slope } from './field.js';
import { HABITS } from './habits.js';
import { texturesIn } from './texture.js';
import { TISSUES } from './tissue.js';
import { LIMITS, add, answers, callFor, checkLine, emptiest, groundFor, growTurn, islands, needsLine, pageOf, resting, roomFor, touches } from './rules.js';

// Auto has no secret state. Its move is worked out from the ledger alone, seeded by the last hash,
// so anyone can replay it and confirm that the software really made that turn.
const SUITS = { fan: ['whorl', 'whorl', 'weave', 'maze'], lattice: ['weave', 'weave', 'ribs', 'cells'], crag: ['contour', 'contour', 'shatter', 'weave'], tendril: ['ribs', 'maze', 'cells', 'contour'], swell: ['maze', 'cells', 'shatter', 'whorl', 'contour'], stair: ['ribs', 'weave', 'shatter', 'contour'] };

const blanks = new Map();
const blankBody = (height) => { if (!blanks.has(height)) blanks.set(height, new Float32Array(N * rowsFor(height)).fill(1e4)); return blanks.get(height); };
// The spots Auto looks at. A tall page gets more rows of them, as far apart as on a square one.
const rungs = (list, height) => {
  if (height === SIZE) return list;
  const from = list[0], count = Math.round(((list.length - 1) * (height - 2 * from)) / (SIZE - 2 * from));
  return Array.from({ length: count + 1 }, (_, i) => Math.round(from + (i * (height - 2 * from)) / count));
};
const spotsOn = (list, height) => { const down = rungs(list, height); return list.flatMap((x) => down.map((y) => [x, y])); };

const SUITED = new Set(Object.values(SUITS).flat());

// `state` is the ground it grows from. Without a body, it opens a new layer on a full page.
export function autoMove(turns, state) {
  const last = turns.at(-1), { v } = last, n = turns.length + 1, rnd = random(last.hash), rests = resting(turns);
  const fewest = (options, used) => {
    const count = (o) => used.filter((u) => u === o).length;
    return options.map((o) => [o, count(o) * 2 + rnd() * 1.6]).sort((a, b) => a[1] - b[1])[0][0];
  };
  const fills = turns.map((t) => t.fill).filter(Boolean);
  // From edition 4 Auto also borrows what players drew by hand. It never draws a texture itself.
  // It borrows fills added after its suits the same way, once a player has used them. So older drawings still replay as they were played.
  const drawn = v > 3 ? [...new Set([...Object.keys(texturesIn(turns)), ...fills.map((f) => f.tissue).filter((t) => Object.hasOwn(TISSUES, t) && !SUITED.has(t))])].filter((t) => t !== rests.tissue) : [];
  const fillFor = (habit) => ({
    tissue: drawn.length && rnd() < 0.4 ? fewest(drawn, fills.map((f) => f.tissue)) : fewest(SUITS[habit].filter((t) => t !== rests.tissue), fills.map((f) => f.tissue)), rule: fewest(Object.keys(RULES), fills.map((f) => f.rule)),
    grain: clamp(Math.round(rnd.between(1.6, 4.6)), 1, 5), roll: Math.floor(rnd() * 100),
  });
  // Edition 2 fills the territory before this one, and does so first. Now the filling suits Auto's own line.
  const early = v > 2 ? null : fillFor(last.line.habit);
  if (!needsLine(n, v)) return { fill: early };
  const done = (line) => ({ fill: early ?? fillFor(line.habit), line });

  const call = callFor(turns, state), over = !state.body, height = pageOf(turns), body = state.body ?? blankBody(height);
  // From edition 5 Auto starts an island now and then, where there is open page and the call does not ask for the drawing's edge.
  const open = islands(v) && !over ? spotsOn([140, 260, 380, 500, 620, 740, 860], height).filter((p) => sample(body, ...p) > 75) : [];
  const isle = open.length > 0 && !['hug', 'origin'].includes(call) && (call === 'island' || rnd() < 0.4);
  const rim = loops(body, 0, 400).flat().filter(([x, y]) => x > 30 && y > 30 && x < SIZE - 30 && y < height - 30);
  const starts = isle ? open : over ? spotsOn([250, 420, 580, 750], height) : rim.length ? rim : [[SIZE / 2, height / 2]];
  const habits = Object.keys(HABITS).filter((h) => h !== rests.habit && (h !== 'stair' || n > 5));
  const used = turns.map((t) => t.line?.habit);
  const inPage = ([x, y]) => x >= 0 && y >= 0 && x <= SIZE && y <= height;

  const propose = () => {
    const habit = fewest(habits, used), start = rnd.pick(starts), out = over || isle ? rnd.pick([[0, 1], [1, 0], [0, -1], [-1, 0]]) : slope(body, ...start, 10) ?? [0, 1], gap = 34;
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
    const line = { habit, reach: Math.round(rnd.between(72, 128)), ...(over ? { over: 1 } : {}), points: points.map((p) => p.map((v, i) => clamp(Math.round(v), 0, i ? height : SIZE))) };
    if (islands(v) && !over && !touches(body, line)) line.apart = 1;
    let room = 0;
    const path = curve(line.points, 20);
    for (const p of path) room += sample(body, ...p) > line.reach * 0.5 ? 1 : 0;
    const score = (answers(call, line, state) ? 9 : 0) + (isle && line.apart ? 6 : 0) + Math.min(room, 14) * 0.8 - points.filter((p) => !inPage(p)).length * 1.5 + rnd() * 2;
    return { line, score };
  };

  const ideas = Array.from({ length: 90 }, propose).sort((a, b) => b.score - a.score);
  let best = null;
  for (const { line, score } of ideas.slice(0, 7)) {
    const grown = growTurn(state, line, n, last.hash);
    if (checkLine(state, grown, line, v)) continue;
    const total = score + Math.min(8, grown.fresh / 9000);
    if (!best || total > best.total) best = { line, total };
  }
  if (best) return done(best.line);
  if (state.flat) { const { apart, ...line } = ideas[0].line; return done({ ...line, over: 1 }); } // no room under the drawing
  // Crowded page: climb over the drawing toward whatever is still open.
  for (const { line } of ideas) for (const habit of habits) { const tryLine = { ...line, habit, reach: LIMITS.reach[1] }; if (!checkLine(state, growTurn(state, tryLine, n, last.hash), tryLine, v)) return done(tryLine); }
  return done(ideas[0].line);
}

// Where the house rules allow several lines a turn, Auto draws one to three. The first is the move above.
// The rest have the same pattern and go wherever there is still room.
export function autoMore(turns, state, first) {
  const { v, hash } = turns.at(-1), n = turns.length + 1, rnd = random(`${hash}:more`), most = Math.min(3, roomFor(turns)), height = pageOf(turns), more = [];
  const count = most > 1 ? 1 + Math.floor(rnd() * most) : 1;
  let line = first, grown = null;
  for (let i = 1; i < count; i++) {
    state = add(state, grown ?? growTurn(first.over && !state.flat ? groundFor(state) : state, first, n, hash), line);
    const { body } = state;
    if (groundFor(state).body !== body) break; // the page is full, and the next layer is for the next turn
    const spots = spotsOn([120, 246, 372, 500, 628, 754, 880], height).filter((p) => sample(body, ...p) > 60);
    const rim = loops(body, 0, 400).flat().filter(([x, y]) => x > 30 && y > 30 && x < SIZE - 30 && y < height - 30);
    const ideas = Array.from({ length: 40 }, () => {
      const isle = spots.length > 0 && (rnd() < 0.5 || !rim.length), start = isle ? rnd.pick(spots) : rim.length ? rnd.pick(rim) : [SIZE / 2, height / 2];
      const out = slope(body, ...start, 10) ?? [0, 1], len = rnd.between(90, 300), steps = clamp(Math.round(len / 34), 2, 10), bend = rnd.between(-0.2, 0.2), points = [start];
      let a = isle ? rnd() * TAU : Math.atan2(out[1], out[0]) + rnd.between(-0.8, 0.8);
      for (let k = 0; k < steps; k++, a += bend) points.push([points.at(-1)[0] + Math.cos(a) * (len / steps), points.at(-1)[1] + Math.sin(a) * (len / steps)]);
      const idea = { points: points.map((p) => p.map((q, k) => clamp(Math.round(q), 0, k ? height : SIZE))) };
      if (!touches(body, idea)) idea.apart = 1;
      const path = curve(idea.points, 20);
      return { idea, score: path.filter((p) => sample(body, ...p) > first.reach * 0.4).length / path.length * 6 + Math.min(path.length, 12) * 0.3 + rnd() * 3 };
    }).sort((a, b) => b.score - a.score);
    let found = null;
    for (const { idea } of ideas.slice(0, 6)) {
      const next = { habit: first.habit, reach: first.reach, ...idea }, form = growTurn(state, next, n, hash, i);
      if (!checkLine(state, form, next, v)) { found = { idea, next, form }; break; }
    }
    if (!found) break;
    more.push(found.idea);
    [line, grown] = [found.next, found.form];
  }
  return more.length ? more : null;
}
