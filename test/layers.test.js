// A line goes under the drawing or over it, as the player says. A full page is not the end, because a line can always go over.
import assert from 'node:assert/strict';
import test from 'node:test';
import { stack } from '../lib/drawing.js';
import { auditGame } from '../lib/ledger.js';
import { LIMITS, TURNS, add, blank, callFor, describe, groundFor, growAll, place } from '../lib/rules.js';
import { takeTurn } from '../server/play.js';
import { FILL, LINE, move, player } from './helpers.js';

const zigzag = [60, 220, 380, 540, 700, 860, 960].flatMap((y, i) => (i % 2 ? [[960, y], [500, y], [40, y]] : [[40, y], [500, y], [960, y]]));
const FLOOD = { habit: 'swell', reach: 130, points: zigzag };
const BUD = { habit: 'swell', reach: 60, points: [[500, 500], [540, 520]] };
const play = async (...args) => { const { status, body } = await takeTurn(await move(...args)); assert.equal(status, 200, body.error); return body.turns; };

test('two players keep going on a page that one line filled', async () => {
  const [ana, bo] = await Promise.all(['Ana', 'Bo'].map(player)), g = 'llllllllll';
  let turns = await play(ana, g, 'duo', [], { line: FLOOD });
  const refuse = async (who, line, reason) => assert.match((await takeTurn(await move(who, g, 'duo', turns, { fill: FILL, line }))).body.error, reason);
  assert.equal(groundFor(growAll(turns)).body, null, 'the page is full');
  assert.ok(['curl', 'straight', 'bud', 'far', 'edge'].includes(callFor(turns, groundFor(growAll(turns)))), 'the call can be answered without a drawing to start from');
  await refuse(bo, BUD, /too little blank space/);

  turns = await play(bo, g, 'duo', turns, { fill: FILL, line: { ...BUD, over: 1 } });
  assert.match(describe(turns[1]), /^drew a swelling on top and filled it with/);
  await refuse(ana, { ...BUD, points: [[60, 60], [90, 90]] }, /too little blank space/); // all of the drawing counts, not only the shape on top
  await refuse(ana, { ...BUD, over: 1, apart: 1 }, /not an island/);
  turns = await play(ana, g, 'duo', turns, { fill: FILL, line: { ...LINE, points: [[500, 500], [500, 300]], over: 1 } });
  const { territories } = growAll(turns);
  assert.deepEqual(stack(territories).map((t) => t.n), [1, 2, 3], 'later shapes lie on top');
  assert.equal(await auditGame(turns), null);
  assert.match(await auditGame([...turns.slice(0, 2), { ...turns[2], line: BUD }]), /turn 3/);
});

test('under never covers the drawing, in any pattern, and over covers what it crosses', () => {
  const first = place({ habit: 'swell', reach: 90, points: [[300, 300], [700, 300]] }, blank(), 1, 'a'), one = add(blank(), first.grown, first.line);
  const across = { reach: 90, points: [[500, 100], [500, 500], [500, 800]] };
  for (const habit of ['swell', 'tendril', 'crag', 'fan', 'lattice', 'stair']) {
    const covers = (grown) => grown.phi.filter((v, k) => v < -4 && one.body[k] < -4).length;
    const under = place({ ...across, habit }, one, 2, 'b'), over = place({ ...across, habit, over: 1 }, one, 2, 'b');
    assert.equal(under.line.over, undefined);
    assert.equal(covers(under.grown), 0, `${habit} stays under`);
    assert.ok(covers(over.grown) > 100, `${habit} covers`);
    let two = add(one, over.grown, over.line);
    assert.deepEqual(stack(two.territories).map((t) => t.n), [1, 2]);
    // The next line under the drawing keeps clear of both shapes and lies below them.
    const third = place({ habit, reach: 90, points: [[200, 700], [800, 700]] }, two, 3, 'c');
    assert.equal(third.grown.phi.filter((v, k) => v < -4 && two.body[k] < -4).length, 0);
    two = add(two, third.grown, third.line);
    assert.deepEqual(stack(two.territories).map((t) => t.n), [3, 1, 2]);
    const isle = place({ habit, reach: 60, points: [[880, 880], [940, 940]] }, one, 2, 'd');
    assert.equal(isle.line.apart, 1, 'a line that touches nothing is an island');
  }
});

test('Auto goes over a full page too, and the game reaches its last turn', async () => {
  const ana = await player('Ana'), g = 'mmmmmmmmmm';
  let turns = await play(ana, g, 'auto', [], { line: FLOOD });
  assert.equal(turns[1].line.over, 1);
  while (turns.length < TURNS) turns = await play(ana, g, 'auto', turns);
  assert.equal(turns.length, TURNS);
  assert.equal(await auditGame(turns), null);
});

test('a drawing cannot open with a line on top of nothing', async () => {
  assert.match((await takeTurn(await move(await player('Ana'), 'nnnnnnnnnn', 'duo', [], { line: { ...LINE, over: 1 } }))).body.error, /nothing to draw over/);
});

test('no line is turned away while the page still has blank corners', async () => {
  const [ana, bo] = await Promise.all(['Ana', 'Bo'].map(player)), g = 'pppppppppp';
  const most = { habit: 'swell', reach: 130, points: [[960, 60], [700, 200], [400, 200], [200, 400], [700, 400], [900, 450], [500, 600], [200, 650], [60, 900]] };
  let turns = await play(ana, g, 'duo', [], { line: most });
  const state = growAll(turns), prev = turns[0].hash, plain = { habit: 'crag', reach: 95 };
  assert.ok(groundFor(state).body, 'the page does not count as full');
  const over = [];
  for (let x = 100; x <= 900; x += 160) for (let y = 100; y <= 900; y += 160) for (const [dx, dy] of [[90, 0], [0, 90]]) {
    const { line, grown } = place({ ...plain, points: [[x, y], [x + dx, y + dy]] }, state, 2, prev);
    assert.ok(line.over || grown.fresh >= LIMITS.fresh, 'it goes over only where there is no room under');
    if (line.over) over.push(line);
  }
  assert.ok(over.length > 3 && over.length < 72, `${over.length} of 72 lines go over`);
  assert.equal(place({ ...plain, points: [[800, 480], [800, 650], [780, 850]] }, state, 2, prev).line.over, undefined, 'a line into the white grows from the drawing');
  turns = await play(bo, g, 'duo', turns, { fill: { ...FILL, tissue: 'maze' }, line: over[0] });
  assert.equal(await auditGame(turns), null);
});
