// A turn can fill an empty space instead of drawing a line. All of the space is taken, up to the shapes and the edges around it.
import assert from 'node:assert/strict';
import test from 'node:test';
import { renderDrawing, stack } from '../lib/drawing.js';
import { DEFAULTS, Flow } from '../lib/flow.js';
import { auditGame, checkChain } from '../lib/ledger.js';
import { CLASSIC, add, answers, describe, growAll, growTurn, place, blank } from '../lib/rules.js';
import { makeScene } from '../lib/scene.js';
import { LEAST, aim, canFill, heartOf, voidAt, voidsIn } from '../lib/voids.js';
import { takeTurn } from '../server/play.js';
import { FILL, move, player } from './helpers.js';

const hole = (x, y, more = {}) => ({ habit: 'swell', reach: 80, void: 1, points: [[x, y]], ...more });
const line = (...points) => ({ habit: 'swell', reach: 60, points });
const RING = line([500, 250], [750, 400], [750, 650], [500, 780], [250, 650], [250, 400], [490, 250]);
const play = async (...args) => { const { status, body } = await takeTurn(await move(...args)); assert.equal(status, 200, body.error); return body.turns; };
const refuse = async (reason, ...args) => assert.match((await takeTurn(await move(...args))).body.error ?? 'accepted', reason);
const build = (...lines) => lines.reduce((s, l, i) => { const p = place(l, s, i + 1, 'x'); return add(s, p.grown, p.line); }, blank(1000));

test('a tap on an empty page fills all of it, and the next line goes over it', async () => {
  const ana = await player('Ana'), bo = await player('Bo'), g = 'vaaaaaaaaa';
  let turns = await play(ana, g, 'duo', [], { line: hole(200, 300) });
  assert.match(describe(turns[0]), /^filled the page with /);
  assert.equal(voidsIn(growAll(turns)).length, 0);
  await refuse(/not empty/, bo, g, 'duo', turns, { fill: FILL, line: hole(500, 500) });
  turns = await play(bo, g, 'duo', turns, { fill: FILL, line: { ...line([300, 300], [600, 600]), over: 1 } });
  assert.deepEqual(stack(growAll(turns).territories).map((t) => t.n), [1, 2]);
  assert.deepEqual([await auditGame(turns), await checkChain(turns)], [null, null]);
});

test('an enclosed space is filled without a drop outside, and everything around it separately', async () => {
  const ana = await player('Ana'), bo = await player('Bo'), g = 'vbbbbbbbbb';
  let turns = await play(ana, g, 'duo', [], { line: RING });
  const before = growAll(turns);
  assert.equal(voidsIn(before).length, 2);
  await refuse(/not empty/, bo, g, 'duo', turns, { fill: FILL, line: hole(750, 520) });
  await refuse(/neither/, bo, g, 'duo', turns, { fill: FILL, line: hole(500, 520, { apart: 1 }) });
  await refuse(/neither/, bo, g, 'duo', turns, { fill: FILL, line: hole(500, 520, { over: 1 }) });
  await refuse(/Draw a line or fill/, bo, g, 'duo', turns, { fill: FILL, line: { ...hole(500, 520), points: [[500, 520], [510, 520]] } });
  turns = await play(bo, g, 'duo', turns, { fill: FILL, line: hole(500, 520) });
  assert.match(describe(turns[1]), /^filled an empty space with /);
  const after = growAll(turns), inner = after.territories[1];
  renderDrawing(turns, 'c', after); // measures the shapes
  assert.equal(voidsIn(after).length, 1);
  assert.ok(inner.box[0] > 200 && inner.box[1] > 200 && inner.box[2] < 800 && inner.box[3] < 830, 'it stays inside the ring');
  assert.ok(Math.abs(inner.fresh / voidAt(before, [500, 520]).area - 1) < 0.05, 'and takes all of it');
  turns = await play(ana, g, 'duo', turns, { fill: FILL, line: hole(20, 20) });
  assert.equal(voidsIn(growAll(turns)).length, 0);
  assert.deepEqual([await auditGame(turns), await checkChain(turns)], [null, null]);
  assert.match(await auditGame([turns[0], { ...turns[1], line: hole(500, 540) }]), /turn 2/);
  assert.match(renderDrawing(turns), /filled an empty space/);
});

test('one turn can hold lines and filled spaces, and each counts as a stroke', async () => {
  const ana = await player('Ana'), bo = await player('Bo'), g = 'vccccccccc', house = { ...CLASSIC, strokes: 3 }, more = [{ void: 1, points: [[500, 520]] }, { void: 1, points: [[20, 20]] }];
  await refuse(/one line/, ana, 'vddddddddd', 'duo', [], { line: RING, more });
  await refuse(/not empty/, ana, g, 'duo', [], { house, line: RING, more: [more[0], more[0]] });
  let turns = await play(ana, g, 'duo', [], { house, line: RING, more });
  assert.match(describe(turns[0]), /^grew a swelling and filled it with .*, and two empty spaces too$/);
  assert.equal(growAll(turns).territories.length, 3);
  turns = await play(bo, g, 'duo', turns, { fill: FILL, line: { ...line([300, 300], [600, 300]), over: 1 } });
  assert.deepEqual([await auditGame(turns), await checkChain(turns)], [null, null]);
});

test('Auto answers a filled space with a line', async () => {
  const ana = await player('Ana');
  for (const [g, first] of [['veeeeeeeee', hole(500, 500)], ['vfffffffff', RING]]) {
    let turns = await play(ana, g, 'auto', [], { line: first });
    assert.ok(!turns[1].line.void);
    const target = voidsIn(growAll(turns))[0];
    if (target) turns = await play(ana, g, 'auto', turns, { fill: FILL, line: hole(...heartOf(growAll(turns), target)) });
    assert.equal(await auditGame(turns), null);
  }
});

test('a tap finds the space it just missed, and leaves slivers alone', () => {
  const state = build(RING), space = voidAt(state, [500, 520]);
  assert.ok(canFill(state, heartOf(state, space)));
  let edge = 500; while (canFill(state, [edge, 520])) edge++;
  assert.equal(voidAt(state, aim(state, [edge + 12, 520])), space);
  assert.equal(aim(state, [edge + 60, 520], 28), null);
  assert.ok(voidsIn(state).every((v) => v.area >= LEAST));
  assert.throws(() => growTurn(state, hole(edge + 40, 520), 2, 'x'), /not empty/);
});

test('small spaces that a full page leaves can still be filled', () => {
  let state = build(RING, hole(20, 20));
  const [left] = voidsIn(state);
  assert.ok(left && voidsIn(state).length === 1);
  const { line: put, grown } = place(hole(...heartOf(state, left)), state, 3, 'x');
  assert.ok(put.void && !put.over);
  state = add(state, grown, put);
  assert.equal(voidsIn(state).length, 0);
  assert.ok(place(line([200, 200], [400, 400]), state, 4, 'x').line.over);
});

test('filling the space that a prompt points at answers it, and no other prompt', () => {
  const state = build(RING, hole(500, 520));
  assert.equal(answers('empty', hole(20, 20), state), true);
  assert.equal(answers('short', hole(20, 20), state), false);
});

test('a filled space can be set in motion', () => {
  const state = build(RING, hole(500, 520), hole(20, 20)), scene = makeScene(state.territories);
  assert.equal(scene.units, 3);
  assert.deepEqual([...new Set(scene.label)].filter((u) => u >= 0).sort(), [0, 1, 2]);
  let a = 3;
  const flow = new Flow(scene, DEFAULTS.cell, () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 2 ** 32; });
  for (let i = 0; i < 30 && !flow.tired; i++) flow.step(0.1);
  assert.ok(flow.off() < 0.005, `area off by ${flow.off()}`);
});
