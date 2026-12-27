import assert from 'node:assert/strict';
import test from 'node:test';
import { auditGame } from '../lib/ledger.js';
import { cleanName, growAll, touches } from '../lib/rules.js';
import { takeTurn } from '../server/play.js';
import { FILL, LINE, move, player } from './helpers.js';

test('stale, simultaneous, detached and malformed turns are refused', async () => {
  const ana = await player('Ana'), g = 'dddddddddd';
  const first = await move(ana, g, 'auto', []);
  const both = await Promise.all([takeTurn(first), takeTurn(first)]);
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 409]);
  const { turns } = both.find((r) => r.status === 200).body;
  const refuse = async (change, reason) => assert.match((await takeTurn(await move(ana, g, 'auto', turns, change))).body.error, reason);
  // Auto's reply is random and now and then reaches a corner, so this takes one that is still empty.
  const { body } = growAll(turns), corner = [[[2, 2], [40, 40]], [[998, 2], [960, 40]], [[998, 998], [960, 960]], [[2, 998], [40, 960]]].find((points) => !touches(body, { points }));
  await refuse({ line: { ...LINE, points: corner } }, /has to be an island/);
  await refuse({ line: { ...LINE, apart: 1 } }, /cannot be an island/);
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

test('a player may repeat the pattern and the fill of the turn before', async () => {
  const [ana, bo] = await Promise.all(['Ana', 'Bo'].map(player)), g = 'rrrrrrrrrr';
  let turns = [];
  for (const [who, points] of [[ana, LINE.points], [bo, [[610, 440], [700, 300], [800, 200]]], [ana, [[380, 480], [250, 600], [150, 750]]]]) {
    const { status, body } = await takeTurn(await move(who, g, 'duo', turns, { fill: FILL, line: { ...LINE, points } }));
    assert.equal(status, 200, body.error);
    turns = body.turns;
  }
  assert.deepEqual(turns.map((t) => [t.line.habit, t.fill.tissue]), Array(3).fill([LINE.habit, FILL.tissue]));
  assert.equal(await auditGame(turns), null);
});

test('names cannot break commits or drawings', () => {
  for (const name of ['', 'Auto', 'a\0b', '<b>', 'x'.repeat(25), '-x', 'a"b']) assert.throws(() => cleanName(name), name);
  assert.equal(cleanName('  Zoë\n O’Neil '.replace('’', "'")), "Zoë O'Neil");
});
