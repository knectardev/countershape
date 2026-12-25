import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

process.env.LOCAL_STORE = await mkdtemp(join(tmpdir(), 'countershape-'));
const { autoMove } = await import('../lib/auto.js');
const { expand, shapePath, SHAPES } = await import('../lib/geometry.js');
const { auditGame, createKeys, publicKey, sign } = await import('../lib/ledger.js');
const { renderSvg } = await import('../lib/render.js');
const { CALLS, TURNS, cleanName, restingFn } = await import('../lib/rules.js');
const { commitFor, takeTurn, showGame } = await import('../server/play.js');

const FNS = [
  { type: 'repeat', count: 4, gap: 60, dir: 90 },
  { type: 'rotate', count: 6, px: 500, py: 500 },
  { type: 'color', pigment: 'ochre', style: 'hatch' },
  { type: 'loop', count: 9, scale: 90, twist: 8, drift: 10 },
];
const player = async (name) => { const keys = await createKeys(); return { name, keys, key: await publicKey(keys) }; };
async function move(who, game, mode, turns, change = {}) {
  const turn = {
    v: 1, game, mode, n: turns.length + 1, prev: turns.at(-1)?.hash ?? '', author: { name: who.name, key: who.key },
    shape: { type: 'circle', x: 300 + turns.length * 10, y: 400, r: 120, a: 0 },
    fn: FNS.find((f) => f.type !== restingFn(turns)), ...change,
  };
  return { ...turn, sig: await sign(who.keys, turn) };
}

test('a full game against Auto finishes, audits clean and names every author', async () => {
  const ana = await player('Ana');
  let turns = [];
  while (turns.length < TURNS) {
    const { status, body } = await takeTurn(await move(ana, 'aaaaaaaaaa', 'auto', turns));
    assert.equal(status, 200, body.error);
    assert.equal(body.commits.length, 2);
    turns = body.turns;
  }
  assert.equal(await auditGame(turns), null);
  assert.deepEqual(turns.map((t) => t.author.name), Array.from({ length: TURNS }, (_, i) => (i % 2 ? 'Auto' : 'Ana')));
  turns.slice(1).forEach((t, i) => assert.notEqual(t.fn.type, turns[i].fn.type));
  assert.equal((await takeTurn(await move(ana, 'aaaaaaaaaa', 'auto', turns))).status, 422);
  assert.equal((await showGame('aaaaaaaaaa')).body.turns.length, TURNS);
  assert.match(commitFor(turns.slice(0, 1)).message, /^Turn 1 by Ana: .*\n\nGame: aaaaaaaaaa\n/);
});

test('any later edit to a turn is detected, including to Auto', async () => {
  const { turns } = (await takeTurn(await move(await player('Bo'), 'bbbbbbbbbb', 'auto', []))).body;
  for (const edit of [(t) => { t[0].author.name = 'Eve'; }, (t) => { t[0].shape.x++; }, (t) => { t[1].shape.r++; }, (t) => { t[0].at = '2020'; }]) {
    const copy = structuredClone(turns);
    edit(copy);
    assert.notEqual(await auditGame(copy), null);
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

test('stale, simultaneous and malformed turns are refused', async () => {
  const ana = await player('Ana');
  const first = await move(ana, 'dddddddddd', 'auto', []);
  const both = await Promise.all([takeTurn(first), takeTurn(first)]);
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 409]);
  const { turns } = both.find((r) => r.status === 200).body;
  const resting = FNS.find((f) => f.type === turns.at(-1).fn.type);
  assert.match((await takeTurn(await move(ana, 'dddddddddd', 'auto', turns, { fn: resting }))).body.error, /rests/);
  const bad = [
    { shape: { type: 'constructor', x: 1, y: 1, r: 20, a: 0 } }, { shape: { type: 'circle', x: 1.5, y: 1, r: 20, a: 0 } },
    { fn: { type: 'loop', count: 9999, scale: 90, twist: 0, drift: 0 } }, { fn: { type: 'color', pigment: 'toString', style: 'flood' } },
    { game: '../../lib' }, { game: '__proto__' }, { n: '1' },
  ];
  for (const change of bad) assert.ok((await takeTurn(await move(ana, 'eeeeeeeeee', 'auto', [], change))).status >= 400, JSON.stringify(change));
  for (const input of [null, undefined, 'x', [], {}]) assert.ok((await takeTurn(input)).status >= 400);
});

test('names cannot break commits or drawings', () => {
  for (const name of ['', 'Auto', 'a\0b', '<b>', 'x'.repeat(25), '-x', 'a"b']) assert.throws(() => cleanName(name), name);
  assert.equal(cleanName('  Zoë\n O’Neil '.replace('’', "'")), "Zoë O'Neil");
});

test('Auto is repeatable, legal, and nearly always answers the call', async () => {
  const ana = await player('Ana');
  let answered = 0;
  const rounds = 40;
  await Promise.all(Array.from({ length: rounds }, async (_, i) => {
    const id = `f${'abcdefghijklmnopqrstuvwxyz'[i % 26]}${i < 26 ? 'a' : 'b'}fffffff`;
    const shape = { type: Object.keys(SHAPES)[i % 8], x: (i * 137) % 1000, y: (i * 311) % 1000, r: 20 + ((i * 53) % 380), a: (i * 47) % 360 };
    const { body } = await takeTurn(await move(ana, id, 'auto', [], { shape }));
    assert.deepEqual(autoMove(body.turns.slice(0, 1)), { shape: body.turns[1].shape, fn: body.turns[1].fn });
    answered += body.turns[1].answered;
  }));
  assert.ok(answered >= rounds * 0.9, `${answered} of ${rounds}`);
});

test('every shape and function draws finite paths', () => {
  for (const type of Object.keys(SHAPES)) for (const fn of FNS) {
    const copies = expand({ type, x: 500, y: 300, r: 100, a: 30 }, fn);
    assert.equal(copies.length, fn.count ?? 1);
    for (const c of copies) assert.doesNotMatch(shapePath(c), /NaN|undefined|Infinity/);
    assert.match(renderSvg([{ n: 1, author: { name: "O'Neil", id: 'x' }, shape: copies[0], fn }]), /O&#39;Neil/);
  }
  assert.equal(Object.keys(CALLS).length, 9);
});
