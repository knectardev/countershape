import assert from 'node:assert/strict';
import { cp } from 'node:fs/promises';
import test from 'node:test';
import { auditGame, checkChain } from '../lib/ledger.js';
import { TURNS, resting } from '../lib/rules.js';
import { readGamesFolder } from '../server/local.js';
import { commitFor, takeTurn, showGame } from '../server/play.js';
import { move, player } from './helpers.js';
import { auditGame as auditFirst } from '../lib/v1/ledger.js';

test('a full game against Auto finishes, audits clean, and every turn is one whole territory by its own player', async () => {
  const ana = await player("Ana O'Neil"), g = 'aaaaaaaaaa';
  let turns = [];
  while (turns.length < TURNS) {
    const { status, body } = await takeTurn(await move(ana, g, 'auto', turns));
    assert.equal(status, 200, body.error);
    assert.equal(body.commits.length, 2);
    turns = body.turns;
  }
  assert.deepEqual([await auditGame(turns), await checkChain(turns)], [null, null]);
  assert.deepEqual(turns.map((t) => t.author.name), Array.from({ length: TURNS }, (_, i) => (i % 2 ? 'Auto' : "Ana O'Neil")));
  turns.forEach((t, i) => {
    assert.deepEqual([Boolean(t.box), Boolean(t.fill), Boolean(t.line)], [i === 0, true, true]);
    const rests = resting(turns.slice(0, i));
    if (i) assert.notEqual(t.fill.tissue, rests.tissue);
    if (i) assert.notEqual(t.line.habit, rests.habit);
  });
  const { message, files } = commitFor(turns), svg = files[`games/${g}/drawing.svg`];
  assert.match(message, /^Turn 12 by Auto: (grew|started an island with|started a new layer with) an? .* and filled it with .*\n\nGame: aaaaaaaaaa\n/);
  const territories = svg.split('<g data-territory="').slice(1);
  assert.equal(territories.length, TURNS);
  for (const part of territories) {
    const n = parseInt(part), hands = new Set([...part.matchAll(/data-turn="(\d+)" data-author="([^"]*)"/g)].map((m) => `${m[1]} ${m[2]}`));
    assert.deepEqual([...hands], [`${n} ${n % 2 ? 'Ana O&#39;Neil' : 'Auto'}`]);
  }
  assert.doesNotMatch(svg, /NaN|undefined|Infinity/);
  assert.equal((await takeTurn(await move(ana, g, 'auto', turns))).status, 422);
  assert.equal((await showGame(g)).body.turns.length, TURNS);
});

for (const v of [1, 2]) test(`an edition ${v} drawing still checks out, and takes no new turns`, async () => {
  const old = Object.values(await readGamesFolder('.')).filter((g) => g[0].v === v).sort((a, b) => a.length - b.length)[0];
  assert.equal(await (v === 1 ? auditFirst : auditGame)(old), null);
  await cp(`games/${old[0].game}`, `${process.env.LOCAL_STORE}/games/${old[0].game}`, { recursive: true });
  const next = await move(await player('Ana'), old[0].game, old[0].mode, []);
  assert.match((await takeTurn({ ...next, n: old.length + 1 })).body.error, /earlier rules/);
});
