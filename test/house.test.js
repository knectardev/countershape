// The rules players agree on before the first turn.
import assert from 'node:assert/strict';
import test from 'node:test';
import { auditGame, checkChain, playerTurn, sign } from '../lib/ledger.js';
import { ALONE, CLASSIC, MANY, SHAPES, SOLO, VERSION, add, askers, drawnIn, finished, growAll, linesOf, nextSeat, place, roomFor, shapesIn } from '../lib/rules.js';
import { renderDrawing } from '../lib/drawing.js';
import { commitFor, takeTurn } from '../server/play.js';
import { FILL, move, player } from './helpers.js';

const AT = '2026-01-01T00:00:00.000Z';
const rules = (change) => ({ ...CLASSIC, ...change });
// Lines as the app would send them: each finds its place after the ones before it.
const lay = (turns, strokes, look = { habit: 'swell', reach: 60 }) => {
  let state = growAll(turns);
  const lines = strokes.map((points, i) => { const { line, grown } = place({ ...look, points }, state, turns.length + 1, turns.at(-1)?.hash ?? '', VERSION, i); state = add(state, grown, line); return line; });
  const more = lines.slice(1).map(({ habit, reach, ...line }) => line);
  return { line: lines[0], more: more.length ? more : null, fill: { ...FILL, tissue: ['cells', 'maze'][turns.length % 2] } };
};
const bits = [[[120, 120], [200, 200]], [[800, 150], [860, 240]], [[150, 820], [260, 860]], [[800, 800], [700, 860]]];
const here = async (who, turns, change) => [...turns, await playerTurn(await move(who, 'hhhhhhhhhh', 'here', turns, change), turns, AT)];
const ends = async (who, turns) => {
  const turn = { v: VERSION, game: turns[0].game, mode: turns[0].mode, n: turns.length + 1, prev: turns.at(-1).hash, author: { name: who.name, key: who.key }, box: null, fill: null, line: null, house: null, more: null, page: null, seat: turns.find((t) => t.author.key === who.key)?.seat ?? 0, end: 1 };
  return { ...turn, sig: await sign(who.keys, turn) };
};
const ask = async (who, turns) => [...turns, await playerTurn(await ends(who, turns), turns, AT)];

test('one turn can hold several lines, each with its own shape', async () => {
  const ana = await player('Ana'), first = lay([], bits.slice(0, 3)), house = rules({ strokes: 3 });
  const { status, body } = await takeTurn(await move(ana, 'aaaaaaaaaa', 'auto', [], { ...first, house }));
  assert.equal(status, 200, body.error);
  const [mine, auto] = body.turns, state = growAll(body.turns);
  assert.deepEqual([linesOf(mine).length, state.territories.length, mine.house], [3, shapesIn(body.turns), house]);
  assert.ok(linesOf(auto).length >= 1 && linesOf(auto).length <= 3);
  assert.deepEqual([await auditGame(body.turns), await checkChain(body.turns)], [null, null]);
  assert.match(commitFor(body.turns.slice(0, 1)).message, /started islands|three swell/);
  assert.equal(renderDrawing(body.turns).match(/data-territory/g).length, state.territories.length);
  assert.match((await takeTurn(await move(ana, 'bbbbbbbbbb', 'auto', [], { ...lay([], bits), house }))).body.error, /3 lines a turn/);
  assert.match((await takeTurn(await move(ana, 'bbbbbbbbbb', 'auto', [], first))).body.error, /one line a turn/);
  const many = Array.from({ length: MANY + 1 }, (_, i) => [[60 + i * 70, 100], [80 + i * 70, 180]]);
  assert.match((await takeTurn(await move(ana, 'bbbbbbbbbb', 'auto', [], { ...lay([], many), house: rules({ strokes: 0 }) }))).body.error, /12 lines at most/);
  for (const edit of [(t) => { t[0].more.pop(); }, (t) => { t[0].house.end = 6; }, (t) => { t[1].seat = 0; }]) { const copy = structuredClone(body.turns); edit(copy); assert.notEqual(await auditGame(copy), null); assert.notEqual(await checkChain(copy), null); }
});

test('Auto uses up to three lines where the rules allow it, and never more than one otherwise', async () => {
  const ana = await player('Ana'), sizes = [];
  for (const [i, strokes] of [[0, 3], [1, 0], [2, 3], [3, 0], [4, 1]]) {
    const { body } = await takeTurn(await move(ana, 'cdefg'[i].repeat(10), 'auto', [], { ...lay([], bits.slice(i % 3, i % 3 + 1)), house: rules({ strokes }) }));
    assert.equal(await auditGame(body.turns), null);
    sizes.push(linesOf(body.turns[1]).length);
  }
  assert.equal(sizes.pop(), 1);
  assert.ok(sizes.every((n) => n >= 1 && n <= 3), String(sizes));
});

test('a set number of turns ends the drawing', async () => {
  const ana = await player('Ana');
  let turns = [];
  while (!finished(turns)) ({ body: { turns } } = await takeTurn(await move(ana, 'kkkkkkkkkk', 'auto', turns, turns.length ? {} : { house: rules({ end: 6 }) })));
  assert.equal(turns.length, 6);
  assert.match(commitFor(turns).message, /Turn: 6 of 6/);
});

test('without prompts no turn has a call', async () => {
  const { body } = await takeTurn(await move(await player('Ana'), 'llllllllll', 'auto', [], { house: rules({ calls: 0 }) }));
  assert.deepEqual(body.turns.map((t) => [t.call, t.answered]), [[null, true], [null, true]]);
  assert.equal(await auditGame(body.turns), null);
});

test('in open play a player can draw twice in a row, but keeps one seat and one name', async () => {
  const [ana, bo, eve] = await Promise.all(['Ana', 'Bo', 'Eve'].map(player)), g = 'mmmmmmmmmm', house = rules({ play: 'open' });
  const go = async (who, turns, seat, i, change = {}) => takeTurn(await move(who, g, 'duo', turns, { ...lay(turns, [bits[i]]), seat, ...change }));
  let { turns } = (await go(ana, [], 0, 0, { house })).body;
  ({ turns } = (await go(ana, turns, 0, 1)).body);
  assert.match((await go(ana, turns, 1, 2)).body.error, /already have a seat/);
  assert.match((await go(bo, turns, 0, 2)).body.error, /another player/);
  assert.match((await go(bo, turns, 2, 2)).body.error, /not at this table/);
  ({ turns } = (await go(bo, turns, 1, 2)).body);
  assert.match((await go(eve, turns, 1, 3)).body.error, /another player/);
  ({ turns } = (await go(bo, turns, 1, 3)).body);
  assert.deepEqual(turns.map((t) => t.seat), [0, 0, 1, 1]);
  assert.deepEqual([await auditGame(turns), await checkChain(turns)], [null, null]);
  assert.match((await takeTurn(await move(ana, 'nnnnnnnnnn', 'auto', [], { house }))).body.error, /back-and-forth/);
});

test('up to four people share a screen, and that drawing never reaches the server', async () => {
  const people = await Promise.all(['Ana', 'Bo', 'Cy', 'Di'].map(player)), house = rules({ players: 4 });
  let turns = [];
  for (let i = 0; i < 5; i++) { assert.equal(nextSeat(turns), i % 4); turns = await here(people[i % 4], turns, { ...lay(turns, [bits[i % 4].map(([x, y]) => [Math.abs(x - (i > 3 ? 450 : 0)), y])]), ...(i ? {} : { house }) }); }
  assert.deepEqual([await auditGame(turns), await checkChain(turns)], [null, null]);
  await assert.rejects(here(people[0], turns, lay(turns, [bits[0]])), /another player/);
  await assert.rejects(here(people[0], [], { house: rules({ players: 5 }) }), /Players/);
  assert.match((await takeTurn(await move(people[0], 'hhhhhhhhhh', 'here', [], { house }))).body.error, /stays on the device/);
  assert.match((await takeTurn(await move(people[0], 'oooooooooo', 'duo', [], { house }))).body.error, /Players/);
});

test('when everyone has to agree, one request is not enough and drawing on takes it back', async () => {
  const [ana, bo] = await Promise.all(['Ana', 'Bo'].map(player));
  let turns = await here(ana, [], { ...lay([], [bits[0]]), house: rules({ end: 0 }) });
  assert.ok(finished(await ask(ana, turns)), 'alone, one is everyone');
  turns = await here(bo, turns, lay(turns, [bits[1]]));
  turns = await ask(ana, turns);
  assert.deepEqual([finished(turns), askers(turns).length, nextSeat(turns)], [false, 1, 0]);
  await assert.rejects(ask(ana, turns), /already asked/);
  assert.match(commitFor(turns).message, /^Ana asks to finish/);
  turns = await here(ana, turns, lay(turns, [bits[2]]));
  assert.equal(askers(turns).length, 0);
  turns = await ask(await Promise.resolve(bo), turns);
  turns = await ask(ana, turns);
  assert.deepEqual([finished(turns), drawnIn(turns).length, growAll(turns).territories.length], [true, 3, 3]);
  assert.deepEqual([await auditGame(turns), await checkChain(turns)], [null, null]);
  assert.match(commitFor(turns).message, /^Finished by Ana after 3 turns/);
  assert.equal(renderDrawing(turns).match(/data-territory/g).length, 3);
});

test('odd house rules are refused', async () => {
  const ana = await player('Ana');
  for (const change of [{ play: 'x' }, { play: 'toString' }, { calls: '1' }, { calls: true }, { strokes: 2 }, { end: 13 }, { end: [12] }, { players: 1 }, { players: 3 }]) assert.equal((await takeTurn(await move(ana, 'pppppppppp', 'duo', [], { house: rules(change) }))).status, 422, JSON.stringify(change));
  assert.equal((await takeTurn(await move(ana, 'pppppppppp', 'duo', [], { house: null }))).status, 422);
});

test('somebody alone draws stroke after stroke, on this device only', async () => {
  const ana = await player('Ana');
  let turns = [];
  for (const [i, bit] of bits.entries()) turns = await here(ana, turns, { ...lay(turns, [bit]), seat: 0, ...(i ? {} : { house: SOLO }) });
  assert.deepEqual([turns.length, nextSeat(turns), finished(turns), await checkChain(turns)], [4, 0, false, null]);
  assert.ok(finished(await ask(ana, turns)));
  await assert.rejects(here(await player('Bo'), turns, { ...lay(turns, [[[500, 500], [560, 520]]]), seat: 0 }));
  for (const mode of ['duo', 'auto']) assert.equal((await takeTurn(await move(ana, 'qqqqqqqqqq', mode, [], { house: { ...SOLO, play: 'turns' } }))).status, 422);
  assert.notEqual((await takeTurn(await move(ana, 'qqqqqqqqqq', 'here', [], { house: SOLO }))).status, 200);
});

test('a drawing by one person holds more shapes, and then it is finished', () => {
  const house = SOLO, full = (n) => [{ v: VERSION, n: 1, house, line: {}, more: Array(n - 1).fill({}) }];
  assert.ok(ALONE > SHAPES);
  assert.deepEqual([roomFor([], house), roomFor(full(ALONE - 1)), finished(full(SHAPES)), finished(full(ALONE - 1)), finished(full(ALONE))], [MANY, 1, false, false, true]);
});

test('any lines find a place, also several in one turn on a crowded page', async () => {
  const ana = await player('Ana');
  let seed = 11, turns = [], tried = 0;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  while (!finished(turns)) {
    const strokes = Array.from({ length: Math.min(6, SHAPES - shapesIn(turns)) }, () => { let p = [rnd() * 1000, rnd() * 1000]; const a = rnd() * 6.28, n = 2 + Math.floor(rnd() * 7); return Array.from({ length: n }, (_, k) => [p[0] + Math.cos(a) * 45 * k, p[1] + Math.sin(a) * 45 * k].map((v) => Math.max(0, Math.min(1000, Math.round(v))))); });
    tried += strokes.length;
    turns = await here(ana, turns, { ...lay(turns, strokes, { habit: ['swell', 'fan', 'stair', 'crag'][turns.length % 4], reach: 95 }), seat: 0, ...(turns.length ? {} : { house: rules({ play: 'open', strokes: 0, end: 0 }) }) });
  }
  assert.deepEqual([tried, shapesIn(turns), await checkChain(turns)], [SHAPES, SHAPES, null]);
});
