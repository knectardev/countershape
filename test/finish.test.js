// A player can finish a drawing before its twelfth turn.
import assert from 'node:assert/strict';
import test from 'node:test';
import { auditGame, checkChain, sign } from '../lib/ledger.js';
import { VERSION, drawnIn, finished, growAll } from '../lib/rules.js';
import { commitFor, takeTurn } from '../server/play.js';
import { FILL, LINE, move, player } from './helpers.js';

const end = async (who, game, mode, turns, change = {}) => {
  const turn = { v: VERSION, game, mode, n: turns.length + 1, prev: turns.at(-1)?.hash ?? '', author: { name: who.name, key: who.key }, box: null, fill: null, line: null, house: null, more: null, page: null, seat: turns.find((t) => t.author.key === who.key)?.seat ?? 0, end: 1, ...change };
  return { ...turn, sig: await sign(who.keys, turn) };
};
const play = async (input) => { const { status, body } = await takeTurn(input); assert.equal(status, 200, body.error); return body; };

test('either player can finish, on their turn or while waiting, and nothing follows', async () => {
  const [ana, bo, eve] = await Promise.all(['Ana', 'Bo', 'Eve'].map(player));
  for (const [i, who] of [ana, bo].entries()) { // after two turns it is Ana's turn, so Bo finishes while waiting
    const g = 'jk'[i].repeat(10);
    let { turns } = await play(await move(ana, g, 'duo', []));
    ({ turns } = await play(await move(bo, g, 'duo', turns)));
    assert.match((await takeTurn(await end(eve, g, 'duo', turns))).body.error, /Only a player who has drawn here/);
    assert.match((await takeTurn({ ...(await end(who, g, 'duo', turns)), sig: (await end(eve, g, 'duo', turns)).sig })).body.error, /signature/);
    const body = await play(await end(who, g, 'duo', turns));
    assert.equal(body.commits.length, 1);
    turns = body.turns;
    assert.deepEqual([finished(turns), drawnIn(turns).length, turns.length, turns[2].end, turns[2].call, turns[2].line], [true, 2, 3, 1, null, null]);
    assert.deepEqual([await auditGame(turns), await checkChain(turns), growAll(turns).territories.length], [null, null, 2]);
    assert.match(commitFor(turns).message, /^Finished by (Ana|Bo) after 2 turns\n/);
    for (const next of [await move(ana, g, 'duo', turns, { fill: FILL, line: LINE }), await move(bo, g, 'duo', turns, { fill: FILL, line: LINE }), await end(ana, g, 'duo', turns)]) assert.match((await takeTurn(next)).body.error, /finished/);
    const { end: gone, ...without } = turns[2];
    for (const last of [without, { ...turns[2], line: LINE }]) assert.notEqual(await auditGame([...turns.slice(0, 2), last]), null);
    assert.match(await checkChain([...turns, { ...turns[2], n: 4 }]), /after the drawing was finished/);
  }
});

test('a player can finish before anyone answers, but not before drawing', async () => {
  const ana = await player('Ana'), g = 'qqqqqqqqqq';
  assert.match((await takeTurn(await end(ana, g, 'duo', []))).body.error, /Draw a turn before/);
  let { turns } = await play(await move(ana, g, 'duo', []));
  ({ turns } = await play(await end(ana, g, 'duo', turns)));
  assert.equal(await auditGame(turns), null);
});

test('a game against Auto can be finished, and Auto does not answer', async () => {
  const ana = await player('Ana'), g = 'tttttttttt';
  let { turns } = await play(await move(ana, g, 'auto', []));
  assert.match((await takeTurn(await end(ana, g, 'auto', turns, { line: LINE }))).body.error, /signature/);
  ({ turns } = await play(await end(ana, g, 'auto', turns)));
  assert.deepEqual([turns.length, await auditGame(turns), await checkChain(turns)], [3, null, null]);
});
