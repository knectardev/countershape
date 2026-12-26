import assert from 'node:assert/strict';
import test from 'node:test';
import { auditGame, checkChain } from '../lib/ledger.js';
import { takeTurn } from '../server/play.js';
import { move, player } from './helpers.js';

test('any later edit to a turn is detected, including to Auto', async () => {
  const { turns } = (await takeTurn(await move(await player('Bo'), 'bbbbbbbbbb', 'auto', []))).body;
  const edits = [(t) => { t[0].author.name = 'Eve'; }, (t) => { t[0].line.points[0][0]++; }, (t) => { t[1].line.reach++; }, (t) => { t[1].fill.roll++; }, (t) => { t[0].at = '2020'; }, (t) => { t[0].box = 'ink'; }];
  for (const edit of edits) {
    const copy = structuredClone(turns);
    edit(copy);
    assert.notEqual(await auditGame(copy), null, String(edit));
    assert.notEqual(await checkChain(copy), null, String(edit));
  }
});

test('two players alternate, and nobody can take the other seat', async () => {
  const [ana, bo, eve] = await Promise.all(['Ana', 'Bo', 'Eve'].map(player));
  const g = 'cccccccccc';
  let turns = (await takeTurn(await move(ana, g, 'duo', []))).body.turns;
  assert.equal((await takeTurn(await move(ana, g, 'duo', turns))).status, 422);
  assert.equal((await takeTurn(await move({ ...eve, name: 'ana' }, g, 'duo', turns))).status, 422);
  turns = (await takeTurn(await move(bo, g, 'duo', turns))).body.turns;
  assert.equal((await takeTurn(await move(eve, g, 'duo', turns))).status, 422);
  assert.equal((await takeTurn(await move({ ...ana, keys: eve.keys }, g, 'duo', turns))).status, 422, 'forged signature');
  turns = (await takeTurn(await move(ana, g, 'duo', turns))).body.turns;
  assert.equal(await auditGame(turns), null);
});
