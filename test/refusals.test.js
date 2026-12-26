import assert from 'node:assert/strict';
import test from 'node:test';
import { autoMove } from '../lib/auto.js';
import { cleanName, growAll, resting } from '../lib/rules.js';
import { takeTurn } from '../server/play.js';
import { LINE, move, player } from './helpers.js';

test('stale, simultaneous, resting, detached and malformed turns are refused', async () => {
  const ana = await player('Ana'), g = 'dddddddddd';
  const first = await move(ana, g, 'auto', []);
  const both = await Promise.all([takeTurn(first), takeTurn(first)]);
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 409]);
  const { turns } = both.find((r) => r.status === 200).body, good = autoMove(turns, growAll(turns)), rests = resting(turns);
  const refuse = async (change, reason) => assert.match((await takeTurn(await move(ana, g, 'auto', turns, change))).body.error, reason);
  await refuse({ fill: { ...good.fill, tissue: rests.tissue } }, /fill rests/);
  await refuse({ line: { ...good.line, habit: rests.habit } }, /pattern rests/);
  await refuse({ line: { ...good.line, points: [[2, 2], [40, 40]] } }, /Start your line on the drawing/);
  await refuse({ line: null }, /Draw a line/);
  await refuse({ fill: null }, /Pick a fill/);
  const line = (change) => ({ line: { ...LINE, ...change } });
  const bad = [
    line({ habit: 'constructor' }), line({ reach: 9999 }), line({ points: [[1, 1]] }), line({ points: [[1.5, 1], [2, 2]] }), line({ points: [[1, 1], [2000, 2]] }),
    line({ points: Array(25).fill([1, 1]) }), line({ points: 'x' }), { box: 'toString' }, { box: null }, { fill: null }, { game: '../../lib' }, { game: '__proto__' }, { n: '1' }, { v: 1 }, { v: 2 },
  ];
  for (const change of bad) assert.ok((await takeTurn(await move(ana, 'eeeeeeeeee', 'auto', [], change))).status >= 400, JSON.stringify(change));
  for (const input of [null, undefined, 'x', [], {}]) assert.ok((await takeTurn(input)).status >= 400);
});

test('names cannot break commits or drawings', () => {
  for (const name of ['', 'Auto', 'a\0b', '<b>', 'x'.repeat(25), '-x', 'a"b']) assert.throws(() => cleanName(name), name);
  assert.equal(cleanName('  Zoë\n O’Neil '.replace('’', "'")), "Zoë O'Neil");
});
