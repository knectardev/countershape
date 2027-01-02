import assert from 'node:assert/strict';
import test from 'node:test';
import { autoMove } from '../lib/auto.js';
import { renderDrawing } from '../lib/drawing.js';
import { SIZE, dist } from '../lib/field.js';
import { auditGame } from '../lib/ledger.js';
import { CLASSIC, LIMITS, describe, groundFor, growAll } from '../lib/rules.js';
import { heavyLines, makeScene } from '../lib/scene.js';
import { carry, pushes, smear } from '../lib/smear.js';
import { takeTurn } from '../server/play.js';
import { FILL, LINE, WAVE, move, player } from './helpers.js';

const DRAG = { smear: 1, reach: 100, points: [[440, 520], [520, 560], [600, 640], [700, 700]] };
const open = { house: { ...CLASSIC, strokes: 3, play: 'open' } };
const begin = async (id, change = {}) => { const ana = await player('Ana'), ben = await player('Ben'); const { status, body } = await takeTurn(await move(ana, id, 'duo', [], change)); assert.equal(status, 200, body.error); return { ana, ben, turns: body.turns }; };
const smeared = (line = DRAG, more = null) => ({ line, more, fill: null, texture: null });

test('a turn can smear the drawing: it is saved, replays the same, and the next turns build on it', async () => {
  const { ana, ben, turns } = await begin('smearaaaaa');
  const { status, body } = await takeTurn(await move(ben, 'smearaaaaa', 'duo', turns, smeared({ ...DRAG })));
  assert.equal(status, 200, body.error);
  const turn = body.turns[1];
  assert.deepEqual([turn.line, turn.fill, turn.texture, turn.more, turn.answered], [DRAG, null, null, null, false]);
  assert.equal(describe(turn), 'smeared the drawing');
  assert.equal(await auditGame(body.turns), null);
  const before = growAll(turns), after = growAll(body.turns);
  assert.equal(after.territories.length, before.territories.length);
  assert.notDeepEqual(after.territories[0].phi, before.territories[0].phi);
  assert.deepEqual(after.territories[0].phi, growAll(body.turns, before).territories[0].phi);
  assert.notEqual(renderDrawing(body.turns), renderDrawing(turns));
  assert.equal(renderDrawing(body.turns), renderDrawing(body.turns));
  const next = await takeTurn(await move(ana, 'smearaaaaa', 'duo', body.turns));
  assert.equal(next.status, 200, next.body.error);
  assert.equal(await auditGame(next.body.turns), null);
  assert.equal(growAll(next.body.turns).territories.length, 2);
});

test('a smear that was changed after it was played does not check out', async () => {
  const { ben, turns } = await begin('smearbbbbb');
  const { body } = await takeTurn(await move(ben, 'smearbbbbb', 'duo', turns, smeared()));
  const other = structuredClone(body.turns);
  other[1].line.points[2][0] += 4;
  assert.notEqual(await auditGame(other), null);
});

test('several smears fit in one turn, and count as its strokes', async () => {
  const { ben, turns } = await begin('smearccccc', open), more = [{ smear: 1, points: [[600, 600], [500, 560]] }, { smear: 1, points: [[380, 480], [380, 380]] }];
  const { status, body } = await takeTurn(await move(ben, 'smearccccc', 'duo', turns, smeared(DRAG, more)));
  assert.equal(status, 200, body.error);
  assert.equal(await auditGame(body.turns), null);
  assert.equal(growAll(body.turns).territories[0].drags.length, 3);
  const next = await begin('smearkkkkk', open);
  assert.equal((await takeTurn(await move(next.ben, 'smearkkkkk', 'duo', next.turns, smeared(DRAG, [...more, more[0]])))).status, 422);
});

test('what cannot be smeared is refused with a reason', async () => {
  const ana = await player('Ana'), first = await takeTurn(await move(ana, 'smearddddd', 'duo', [], smeared()));
  assert.equal(first.status, 422);
  assert.match(first.body.error, /nothing to smear/);
  const { ben, turns } = await begin('smeareeeee', open), long = Array.from({ length: LIMITS.drags + 1 }, (_, i) => [400 + i, 500]);
  for (const [change, reason] of [
    [smeared({ ...DRAG, points: [[60, 60], [140, 60]] }), /misses/],
    [smeared({ ...DRAG, points: [[440, 520]] }), /Drag/],
    [smeared({ ...DRAG, points: long }), /Drag/],
    [smeared({ ...DRAG, points: [[440, 520], [440.5, 560]] }), /Position/],
    [smeared({ ...DRAG, reach: 900 }), /Reach/],
    [smeared(DRAG, [{ points: LINE.points }]), /either/],
    [{ ...smeared(LINE, [{ smear: 1, points: DRAG.points }]), fill: FILL }, /either/],
  ]) {
    const { status, body } = await takeTurn(await move(ben, 'smeareeeee', 'duo', turns, change));
    assert.equal(status, 422);
    assert.match(body.error, reason);
  }
});

test('a smear cannot bring a texture or a filling along', async () => {
  const { ben, turns } = await begin('smearfffff');
  for (const extra of [{ fill: FILL }, { texture: WAVE }]) assert.equal((await takeTurn(await move(ben, 'smearfffff', 'duo', turns, { ...smeared(), ...extra }))).status, 422);
});

test('Auto answers a smeared drawing, and the record checks out', async () => {
  const ana = await player('Ana');
  let { body } = await takeTurn(await move(ana, 'smearggggg', 'auto', []));
  for (const points of [DRAG.points, [[500, 300], [500, 700]]]) {
    ({ body } = await takeTurn(await move(ana, 'smearggggg', 'auto', body.turns, smeared({ ...DRAG, points }))));
    assert.ok(body.turns, body.error);
    const auto = body.turns.at(-1), before = body.turns.slice(0, -1);
    assert.equal(auto.author.kind, 'auto');
    assert.deepEqual(autoMove(before, groundFor(growAll(before))).line.points, auto.line.points);
  }
  assert.equal(await auditGame(body.turns), null);
});

test('the longest smears a turn can hold still fit in one small file', async () => {
  const { ben, turns } = await begin('smearhhhhh', { house: { ...CLASSIC, strokes: 0, play: 'open' } });
  const swirl = (k) => Array.from({ length: 20 }, (_, i) => [Math.round(500 + 100 * Math.cos(i / 3 + k)), Math.round(500 + 100 * Math.sin(i / 3 + k))]);
  const { status, body } = await takeTurn(await move(ben, 'smearhhhhh', 'duo', turns, smeared({ ...DRAG, points: swirl(0) }, Array.from({ length: 11 }, (_, k) => ({ smear: 1, points: swirl(k + 1) })))));
  assert.equal(status, 200, body.error);
  assert.ok(JSON.stringify(body.turns[1], null, 2).length < 16000);
  assert.ok(renderDrawing(body.turns).length < 1.5e6);
  const far = Array.from({ length: 12 }, (_, i) => [i % 2 ? 960 : 40, 400 + i * 10]);
  const next = await begin('smearlllll'), more = await takeTurn(await move(next.ben, 'smearlllll', 'duo', next.turns, smeared({ ...DRAG, points: far })));
  assert.equal(more.status, 422);
  assert.match(more.body.error, /too much/);
  assert.ok(!/NaN|undefined/.test(renderDrawing(body.turns)));
});

test('a smear never folds the page over, or moves its edges', () => {
  const line = { smear: 1, reach: 130, points: [[20, 500], [500, 480], [980, 520], [500, 900], [480, 30]] }, list = pushes(line, SIZE), at = (i, j) => carry([i * 10, j * 10], list);
  const grid = Array.from({ length: 101 }, (_, j) => Array.from({ length: 101 }, (_, i) => at(i, j)));
  for (let j = 0; j < 100; j++) for (let i = 0; i < 100; i++) { // a tiny corner at every spot keeps the way it turns
    const [p, q, r] = [grid[j][i], at(i + 0.005, j), at(i, j + 0.005)];
    assert.ok((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]) > 0, `${i} ${j}`);
  }
  for (let i = 0; i <= 100; i++) {
    assert.ok(Math.abs(grid[0][i][1]) < 1e-9 && Math.abs(grid[100][i][1] - SIZE) < 1e-9 && Math.abs(grid[i][0][0]) < 1e-9 && Math.abs(grid[i][100][0] - SIZE) < 1e-9);
  }
});

test('shapes that a smear does not reach stay exactly as they are', async () => {
  const { ben, turns } = await begin('smeariiiii');
  const { body } = await takeTurn(await move(ben, 'smeariiiii', 'duo', turns, { line: { ...LINE, reach: 60, points: [[100, 850], [220, 880]], apart: 1 }, fill: FILL })), state = growAll(body.turns);
  const after = smear(state, DRAG);
  assert.equal(after.territories.length, state.territories.length);
  assert.equal(after.territories.filter((t, i) => t === state.territories[i]).length, 1);
  assert.equal(smear(state, { ...DRAG, points: [[900, 60], [960, 60]] }), null);
});

test('a smeared drawing can still be set in motion', async () => {
  const { ben, turns } = await begin('smearjjjjj'), { body } = await takeTurn(await move(ben, 'smearjjjjj', 'duo', turns, smeared()));
  const scene = makeScene(growAll(body.turns).territories), { segments, clean } = heavyLines(renderDrawing(body.turns), scene);
  assert.ok(segments.length > 100 && scene.rims.length > 0);
  assert.ok(clean.length < renderDrawing(body.turns).length);
  for (let i = 0; i < segments.length; i += 5) assert.ok(dist(segments.slice(i, i + 2), segments.slice(i + 2, i + 4)) < 20);
});

test('moving one solo shape preserves the signed replay and leaves the old space free', async () => {
  const { playerTurn } = await import('../lib/ledger.js');
  const { SOLO } = await import('../lib/rules.js');
  const ana = await player('Ana'), turns = [];
  for (const change of [{ house: SOLO }, smeared({ smear: 1, move: 1, reach: 45, points: [[0,0],[200,120]] })]) {
    const input = await move(ana,'movesoloaa','here',turns,change);
    turns.push(await playerTurn(input, turns, new Date().toISOString()));
  }
  const before = growAll(turns.slice(0,1)), after = growAll(turns);
  assert.equal(after.territories.length,1);
  assert.deepEqual(after.territories[0].line, before.territories[0].line.map(([x,y]) => [x+200,y+120]));
  assert.ok(before.body.some((v,i) => v<0 && after.body[i]>0));
  assert.doesNotMatch(renderDrawing(turns), /NaN/);
});

test('a solo edit changes a moved shape without regrowing later strokes', async () => {
  const { playerTurn } = await import('../lib/ledger.js');
  const { SOLO } = await import('../lib/rules.js');
  const ana = await player('Ana'), turns = [];
  for (const change of [{ house: SOLO }, smeared({ smear: 1, move: 1, reach: 45, points: [[0,0],[200,120]] }),
    { line: { ...LINE, over: 1 }, fill: FILL }, { line: { edit: 1 }, fill: { ...FILL, opacity: 42 } }]) {
    const input = await move(ana,'editsoloaa','here',turns,change);
    turns.push(await playerTurn(input, turns, new Date().toISOString()));
  }
  const before = turns.slice(0,-1);
  const geometry = list => growAll(list).territories.map(({ phi, line }) => ({ phi, line }));
  assert.deepEqual(geometry(turns), geometry(before));
  assert.match(renderDrawing(turns), /data-territory="1" opacity="0.42"/);
  assert.doesNotMatch(renderDrawing(before), /opacity="0.42"/);
  const input = await move(ana, 'editsoloaa', 'here', turns, { line: { edit: 1, habit: 'crag', reach: 67 }, fill: FILL });
  const prior = growAll(turns).territories;
  turns.push(await playerTurn(input, turns, new Date().toISOString()));
  const changed = growAll(turns).territories;
  assert.equal(changed[0].habit, 'crag');
  assert.equal(changed[0].patternReach, 67);
  assert.deepEqual(changed[0].line.map(p => p.map(Math.round)), prior[0].line.map(p => p.map(Math.round)));
  assert.deepEqual(changed[1].phi, prior[1].phi);
  assert.equal(await auditGame(turns), null);
});

test('a solo shape can be deleted, the last one too, and drawing goes on', async () => {
  const { SOLO } = await import('../lib/rules.js');
  const ana = await player('Ana');
  let turns = [];
  const { playerTurn } = await import('../lib/ledger.js');
  const play = async (change) => { turns = [...turns, await playerTurn(await move(ana, 'deletesolo', 'here', turns, change), turns, new Date().toISOString())]; };
  await play({ house: SOLO });
  await play(smeared({ smear: 1, move: 1, gone: 1, reach: 45, points: [[0, 0], [0, 0]] }));
  assert.equal(describe(turns[1]), 'deleted a shape');
  assert.equal(growAll(turns).territories.length, 0);
  assert.equal(await auditGame(turns), null);
  await play({});
  assert.equal(growAll(turns).territories.length, 1);
  // The shapes keep distinct numbers when one from the middle goes.
  await play({ line: { habit: 'swell', reach: 45, apart: 1, points: [[40, 40], [90, 50]] }, fill: FILL });
  await play(smeared({ smear: 1, move: 1, gone: 1, reach: 45, points: [[0, 0], [0, 0]] }));
  await play({ line: { habit: 'swell', reach: 45, apart: 1, points: [[960, 40], [910, 50]] }, fill: FILL });
  const numbers = growAll(turns).territories.map(t => t.n);
  assert.equal(new Set(numbers).size, numbers.length);
  await assert.rejects(play(smeared({ smear: 1, move: 50, gone: 1, reach: 45, points: [[0, 0], [0, 0]] })), /misses/);
});
