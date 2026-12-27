// Tall pages, from edition 7.
import assert from 'node:assert/strict';
import test from 'node:test';
import { heightOf, sample } from '../lib/field.js';
import { renderDrawing } from '../lib/drawing.js';
import { DEFAULTS, Flow, Q, V, downFor } from '../lib/flow.js';
import { auditGame, checkChain } from '../lib/ledger.js';
import { emptiest, groundFor, growAll, place } from '../lib/rules.js';
import { makeScene } from '../lib/scene.js';
import { takeTurn } from '../server/play.js';
import { FILL, LINE, WAVE, move, player } from './helpers.js';

const TALL = 1920, LOW = { ...LINE, points: [[300, 1500], [420, 1580], [560, 1640], [700, 1860]] };

test('a tall page is signed with the first turn, grows to its foot and replays', async () => {
  const ana = await player('Ana');
  let { status, body } = await takeTurn(await move(ana, 'taaaaaaaaa', 'auto', [], { page: TALL, line: LOW }));
  assert.equal(status, 200, body.error);
  assert.equal(body.turns[0].page, TALL);
  assert.equal(body.turns[1].page, null);
  while (body.turns.length < 12) { ({ status, body } = await takeTurn(await move(ana, 'taaaaaaaaa', 'auto', body.turns, body.turns.length === 4 ? { texture: WAVE, fill: { ...FILL, tissue: 'drawn5' } } : {}))); assert.equal(status, 200, body.error); }
  assert.equal(await auditGame(body.turns), null);
  assert.equal(await checkChain(body.turns), null);
  const state = growAll(body.turns);
  assert.equal(heightOf(state.body), TALL);
  assert.ok(sample(state.body, 690, 1840) < 0, 'the first shape reaches the foot of the page');
  assert.match(renderDrawing(body.turns), /viewBox="0 0 1000 1920" width="1000" height="1920"/);
  // Nobody can change the page afterwards.
  const squashed = [{ ...body.turns[0], page: 1000 }, ...body.turns.slice(1)];
  assert.match(await checkChain(squashed), /turn 1/);
  assert.match(await auditGame(squashed), /turn 1/);
});

test('a page that is too short, too tall or uneven is refused, and so is a line below its foot', async () => {
  const ana = await player('Ana');
  for (const page of [undefined, null, 996, 2204, 1501, '1600', 1600.5]) assert.equal((await takeTurn(await move(ana, 'tbbbbbbbbb', 'duo', [], { page }))).status, 422, String(page));
  assert.equal((await takeTurn(await move(ana, 'tcccccccccc'.slice(0, 10), 'duo', [], { page: 1500, line: LOW }))).status, 422);
  assert.equal((await takeTurn(await move(ana, 'tddddddddd', 'duo', [], { line: LOW }))).status, 422);
});

test('the calls know the whole page', async () => {
  const ana = await player('Ana');
  const { body } = await takeTurn(await move(ana, 'teeeeeeeee', 'duo', [], { page: TALL }));
  const spot = emptiest(growAll(body.turns).body);
  assert.ok(spot.y === TALL / 4 || spot.y === (TALL * 3) / 4);
  assert.equal(spot.half, TALL / 4);
});

test('a crowded tall page never turns a line away', async () => {
  const ana = await player('Ana'), bo = await player('Bo');
  let turns = [];
  for (const [i, y] of [200, 700, 1200, 1700].entries()) {
    const at = [[150, y], [500, y + 40], [850, y]], change = { page: TALL, line: { ...LINE, reach: 130, points: at } };
    if (i) { const ground = groundFor(growAll(turns)), { over, apart } = place(change.line, growAll(turns), i + 1, turns.at(-1).hash).line; Object.assign(change, { page: null, fill: FILL, line: { ...change.line, ...(over ? { over } : {}), ...(apart ? { apart } : {}) } }); assert.ok(ground); }
    const { status, body } = await takeTurn(await move(i % 2 ? bo : ana, 'tfffffffff', 'duo', turns, change));
    assert.equal(status, 200, body.error);
    turns = body.turns;
  }
  const state = growAll(turns), n = turns.length + 1, prev = turns.at(-1).hash;
  let seed = 7;
  const roll = (top) => { seed = (seed * 48271) % 2147483647; return seed % (top + 1); };
  for (let i = 0; i < 60; i++) {
    const points = Array.from({ length: 2 + (i % 4) }, () => [roll(1000), roll(TALL)]);
    const { line, grown } = place({ ...LINE, points }, state, n, prev);
    assert.ok(line.over || grown.fresh > 0);
  }
});

test('a tall drawing moves like a square one: areas hold and so does the frame', async () => {
  const shapes = [{ ...LINE, points: [[200, 300], [500, 400], [800, 300]] }, { ...LINE, apart: 1, points: [[300, 1500], [600, 1600], [800, 1500]] }];
  const scene = makeScene(growAll(shapes.map((line, i) => ({ n: i + 1, prev: `${i}`, line, page: i ? null : TALL }))).territories), { QY, T } = downFor(TALL);
  assert.equal(scene.height, TALL);
  assert.equal(scene.label.length, Q * QY);
  for (const mode of Object.keys(DEFAULTS)) {
    let a = 5;
    const flow = new Flow(scene, DEFAULTS[mode], () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 2 ** 32; });
    for (let i = 0; i < 25 && !flow.tired; i++) flow.step(0.1);
    assert.ok(flow.t > 1, `${mode} ran ${flow.t}`);
    assert.ok(flow.off() < 0.005, `${mode}: area off by ${flow.off()}`);
    assert.ok(flow.top > 0, mode);
    for (let i = 0; i < V; i++) assert.deepEqual([flow.y[i], flow.y[QY * V + i]], [0, T]);
    assert.ok(flow.y.every((v) => v >= 0 && v <= T));
  }
});
