// Edition 5: a line may begin anywhere. It joins the drawing when it touches it, and is an island when it does not.
import assert from 'node:assert/strict';
import { cp } from 'node:fs/promises';
import test from 'node:test';
import { autoMove } from '../lib/auto.js';
import { BOXES, grounds } from '../lib/color.js';
import { renderDrawing } from '../lib/drawing.js';
import { sample } from '../lib/field.js';
import { DEFAULTS, Flow } from '../lib/flow.js';
import { auditGame, checkChain } from '../lib/ledger.js';
import { TURNS, checkLine, describe, growAll, growTurn, place, touches } from '../lib/rules.js';
import { makeScene } from '../lib/scene.js';
import { readGamesFolder } from '../server/local.js';
import { takeTurn } from '../server/play.js';
import { FILL, move, player } from './helpers.js';

const swell = (...points) => ({ habit: 'swell', reach: 80, points });
const FIRST = swell([200, 200], [300, 240]);
const play = async (...args) => { const { status, body } = await takeTurn(await move(...args)); assert.equal(status, 200, body.error); return body.turns; };
const gap = (a, b) => { let least = 1e4; a.forEach((v, i) => { if (v < 0) least = Math.min(least, b[i]); }); return least; };

test('players may leave the drawing, come back to it, and join two islands', async () => {
  const [ana, bo] = await Promise.all(['Ana', 'Bo'].map(player)), g = 'iiiiiiiiii';
  let turns = await play(ana, g, 'duo', [], { line: FIRST });
  const isle = swell([700, 700], [800, 760]);
  const refuse = async (who, line, reason) => assert.match((await takeTurn(await move(who, g, 'duo', turns, { fill: FILL, line }))).body.error, reason);
  await refuse(bo, isle, /has to be an island/); // the record always says which it is
  await refuse(bo, { ...swell([300, 240], [500, 300]), apart: 1 }, /touches the drawing/);
  turns = await play(bo, g, 'duo', turns, { fill: FILL, line: { ...isle, apart: 1 } });
  assert.match(describe(turns[1]), /^started an island with a swelling and filled it with/);
  const [a, b] = growAll(turns).territories;
  assert.ok(gap(b.phi, a.phi) > 200, 'open page lies between them');
  const bridge = swell([700, 700], [500, 480], [300, 250]);
  turns = await play(ana, g, 'duo', turns, { fill: FILL, line: bridge });
  assert.match(describe(turns[2]), /^grew a swelling/);
  const c = growAll(turns).territories[2];
  assert.ok(gap(c.phi, a.phi) < 8 && gap(c.phi, b.phi) < 8, 'the bridge meets both');
  assert.deepEqual([await auditGame(turns), await checkChain(turns)], [null, null]);
  assert.match(await auditGame([turns[0], { ...turns[1], line: isle }]), /turn 2/);
});

test('an island next to the drawing keeps a channel, and is one piece', () => {
  const state = growAll([{ n: 1, prev: '', line: FIRST }]);
  let near = 0;
  for (const habit of ['swell', 'tendril', 'crag', 'fan', 'lattice', 'stair']) for (let y = 60; y < 960; y += 90) {
    const { line, grown } = place({ habit, reach: 110, points: [[430, y], [520, y + 30], [600, y]] }, state, 2, 'x');
    if (!line.apart) continue;
    const least = gap(grown.phi, state.body);
    assert.ok(least > 10, `${habit} at ${y} comes within ${least}`);
    near += least < 20;
  }
  assert.ok(near > 3, 'some of them press against the channel');
});

test('any line on a page of islands finds a place', () => {
  let turns = [{ n: 1, prev: '', line: FIRST }], state = growAll(turns), seed = 7;
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
  const kinds = { apart: 0, over: 0, joined: 0 };
  for (let i = 0; i < 90; i++) {
    const n = turns.length + 1, at = [rnd(1001), rnd(1001)], to = at.map((v) => Math.max(0, Math.min(1000, v + rnd(400) - 200)));
    const { line, grown } = place({ habit: ['swell', 'fan', 'crag', 'tendril'][i % 4], reach: 45 + rnd(86), points: [at, to] }, state, n, `p${i}`);
    kinds[line.apart ? 'apart' : line.over ? 'over' : 'joined']++;
    if (!line.over) assert.equal(checkLine(state, grown, line), null);
    if (line.apart) assert.ok(!touches(state.body, line));
    if (i % 9 === 0 && n <= TURNS) { turns = [...turns, { n, prev: `p${i}`, line }]; state = growAll(turns, state); }
  }
  assert.ok(Math.min(...Object.values(kinds)) > 3, JSON.stringify(kinds));
});

test('Auto makes islands, says so, and can be replayed', async () => {
  const start = [{ v: 5, n: 1, prev: '', box: 'poster', fill: FILL, line: FIRST, hash: 'x' }], state = growAll(start);
  let isles = 0;
  for (let i = 0; i < 14; i++) {
    const turns = [{ ...start[0], hash: `${i}`.padStart(12, 'a1') }], { line } = autoMove(turns, state);
    assert.deepEqual(autoMove(turns, state).line, line);
    assert.equal(Boolean(line.apart), !touches(state.body, line));
    isles += line.apart ?? 0;
  }
  assert.ok(isles > 1 && isles < 13, `${isles} of 14`);
  assert.equal(growTurn({ body: null }, FIRST, 1, '').apart, undefined);
});

test('the first player picks a background from the box, and it lies behind everything', async () => {
  const [ana, bo] = await Promise.all(['Ana', 'Bo'].map(player)), g = 'uuuuuuuuuu', blue = '#2440c8';
  for (const box of Object.keys(BOXES)) assert.ok(grounds(box).includes(BOXES[box].paper) && grounds(box).includes(BOXES[box].dark) && BOXES[box].colors.every((c) => grounds(box).includes(c)));
  for (const background of ['#123456', '"/><script>', null, undefined, BOXES.candy.colors[0]]) assert.match((await takeTurn(await move(ana, g, 'duo', [], { background }))).body.error, /Pick a background/);
  let turns = await play(ana, g, 'duo', [], { background: blue, line: FIRST });
  turns = await play(bo, g, 'duo', turns, { background: '#dc2348', fill: FILL, line: { ...swell([700, 700], [800, 760]), apart: 1 } }).catch((e) => e);
  assert.match(turns.message, /signature/, 'only the first turn sets it');
  turns = (await takeTurn(await move(ana, 'vvvvvvvvvv', 'duo', [], { background: blue, line: FIRST }))).body.turns;
  assert.match(renderDrawing(turns), new RegExp(`<rect width="1000" height="1000" fill="${blue}"/>`));
  assert.notEqual(await checkChain([{ ...turns[0], background: '#dc2348' }]), null);
});

test('islands can be set in motion', () => {
  const turns = [FIRST, { ...swell([700, 700], [800, 760]), apart: 1 }].map((line, i) => ({ n: i + 1, prev: `${i}`, line })), scene = makeScene(growAll(turns).territories);
  let a = 3;
  const flow = new Flow(scene, DEFAULTS.cell, () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 2 ** 32; });
  for (let i = 0; i < 30 && !flow.tired; i++) flow.step(0.1);
  assert.ok(flow.off() < 0.005, `area off by ${flow.off()}`);
});

test('an edition 4 drawing goes on under its own rules, without islands', async () => {
  const old = Object.values(await readGamesFolder('.')).find((g) => g[0].v === 4 && !g.at(-1).end && g.length < TURNS);
  if (!old) return;
  await cp(`games/${old[0].game}`, `${process.env.LOCAL_STORE}/games/${old[0].game}`, { recursive: true });
  const state = growAll(old), spot = [100, 300, 500, 700, 900].flatMap((x) => [100, 300, 500, 700, 900].map((y) => [x, y])).find((p) => sample(state.body, ...p) > 60);
  if (spot) assert.match(checkLine(state, growTurn(state, swell(spot, spot.map((v) => v + 20)), old.length + 1, 'x'), swell(spot, spot), 4), /Start your line/);
});
