// A full page is not the end: the next line starts a new layer on top, and the game always reaches its last turn.
import assert from 'node:assert/strict';
import test from 'node:test';
import { stack } from '../lib/drawing.js';
import { auditGame } from '../lib/ledger.js';
import { TURNS, callFor, describe, groundFor, growAll } from '../lib/rules.js';
import { takeTurn } from '../server/play.js';
import { FILL, LINE, move, player } from './helpers.js';

const zigzag = [60, 220, 380, 540, 700, 860, 960].flatMap((y, i) => (i % 2 ? [[960, y], [500, y], [40, y]] : [[40, y], [500, y], [960, y]]));
const FLOOD = { habit: 'swell', reach: 130, points: zigzag };
const BUD = { habit: 'swell', reach: 60, points: [[500, 500], [540, 520]] };
const OTHER = { ...FILL, tissue: 'maze' }, CRAG = { ...BUD, habit: 'crag' }; // Bo's, as what one player used rests for the other
const play = async (...args) => { const { status, body } = await takeTurn(await move(...args)); assert.equal(status, 200, body.error); return body.turns; };

test('two players keep going on a page that one line filled', async () => {
  const [ana, bo] = await Promise.all(['Ana', 'Bo'].map(player)), g = 'llllllllll';
  let turns = await play(ana, g, 'duo', [], { line: FLOOD });
  const refuse = async (who, line, reason) => assert.match((await takeTurn(await move(who, g, 'duo', turns, { fill: who === bo ? OTHER : FILL, line }))).body.error, reason);
  assert.equal(groundFor(growAll(turns)).body, null, 'the page is full');
  assert.ok(['curl', 'straight', 'bud', 'far', 'edge'].includes(callFor(turns, groundFor(growAll(turns)))), 'the call can be answered without a drawing to start from');
  await refuse(bo, CRAG, /too little open paper/);

  turns = await play(bo, g, 'duo', turns, { fill: OTHER, line: { ...CRAG, over: 1 } });
  assert.match(describe(turns[1]), /^started a new layer with a crag and filled it with/);
  await refuse(ana, { ...BUD, over: 1 }, /still open paper/); // the new layer has all the room in the world
  await refuse(ana, { ...BUD, points: [[60, 60], [90, 90]] }, /Start your line on the newest layer/);

  turns = await play(ana, g, 'duo', turns, { fill: FILL, line: { ...LINE, points: [[500, 500], [500, 300]] } });
  turns = await play(bo, g, 'duo', turns, { fill: OTHER, line: { ...BUD, habit: 'stair', points: [[500, 500], [500, 800]] } });
  turns = await play(ana, g, 'duo', turns, { fill: FILL, line: { ...FLOOD, points: [[500, 500], ...zigzag] } });
  turns = await play(bo, g, 'duo', turns, { fill: OTHER, line: { ...CRAG, over: 1 } }); // and a third layer
  const { territories } = growAll(turns);
  assert.deepEqual(territories.map((t) => t.layer), [0, 1, 1, 1, 1, 2]);
  assert.deepEqual(stack(territories).map((t) => t.n), [1, 5, 3, 2, 4, 6], 'later layers lie on top');
  assert.equal(await auditGame(turns), null);
  assert.match(await auditGame([...turns.slice(0, 5), { ...turns[5], line: BUD }]), /turn 6/);
});

test('Auto starts a new layer too, and the game reaches its last turn', async () => {
  const ana = await player('Ana'), g = 'mmmmmmmmmm';
  let turns = await play(ana, g, 'auto', [], { line: FLOOD });
  assert.equal(turns[1].line.over, 1);
  while (turns.length < TURNS) turns = await play(ana, g, 'auto', turns);
  assert.equal(turns.length, TURNS);
  assert.equal(await auditGame(turns), null);
});

test('a drawing cannot open with a layer on top of nothing', async () => {
  assert.match((await takeTurn(await move(await player('Ana'), 'nnnnnnnnnn', 'duo', [], { line: { ...LINE, over: 1 } }))).body.error, /still open paper/);
});
