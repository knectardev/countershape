import assert from 'node:assert/strict';
import { cp, readFile } from 'node:fs/promises';
import test from 'node:test';
import { BOXES, RULES } from '../lib/color.js';
import { auditGame, checkChain } from '../lib/ledger.js';
import { renderTerritory } from '../lib/render.js';
import { growTurn } from '../lib/rules.js';
import { TEXTURE, texturesIn } from '../lib/texture.js';
import { readGamesFolder } from '../server/local.js';
import { showGame, takeTurn } from '../server/play.js';
import { FILL, LINE, WAVE, move, player } from './helpers.js';

const CROSS = { strokes: [{ kind: 'line', pen: 3, at: [20, 20, 180, 180] }, { kind: 'line', pen: 1, at: [180, 20, 20, 180] }] };
const with_ = (tissue) => ({ ...FILL, tissue });
// As large as the pad allows, with the longest numbers.
const HUGE = { strokes: Array.from({ length: TEXTURE.strokes }, (_, i) => ({ kind: 'shape', pen: 1 + (i % 3), at: [100 + (i % 50), 100, ...Array.from({ length: 22 }, (_, k) => -100 - ((i * 7 + k * 13) % 190))] })) };

test('a drawn texture is shared by both players, can be used twice in a row, and cannot be passed off twice', async () => {
  const [ana, bo] = await Promise.all(['Ana', 'Bo'].map(player)), g = 'tttttttttt';
  let turns = [];
  const play = async (who, change) => { const { status, body } = await takeTurn(await move(who, g, 'duo', turns, change)); if (status === 200) turns = body.turns; return body.error ?? ''; };
  const fill = (tissue) => ({ fill: with_(tissue) });

  assert.match(await play(ana, { texture: WAVE }), /texture you drew/, 'a texture that fills nothing');
  assert.match(await play(ana, { ...fill('drawn1') }), /Pick a fill/, 'a texture nobody drew');
  assert.match(await play(ana, { texture: CROSS, ...fill('drawn2') }), /texture you drew/, 'a texture under another turn’s name');
  assert.equal(await play(ana, { texture: WAVE, ...fill('drawn1') }), '');
  assert.match(await play(bo, { texture: WAVE, ...fill('drawn2') }), /already in this drawing/);
  assert.equal(await play(bo, { texture: { grown: 1, ...CROSS }, ...fill('drawn2') }), '', 'a second texture, one that spreads');
  assert.equal(await play(ana, fill('cells')), '');
  assert.equal(await play(bo, fill('drawn1')), '', 'Bo uses what Ana drew');
  assert.equal(await play(ana, fill('drawn2')), '', 'Ana uses what Bo drew');

  assert.equal(await play(bo, fill('drawn2')), '', 'Bo uses it again right away');

  assert.deepEqual(Object.keys(texturesIn(turns)), ['drawn1', 'drawn2']);
  assert.deepEqual([await auditGame(turns), await checkChain(turns)], [null, null]);
  assert.deepEqual((await showGame(g)).body.turns, turns, 'saved and read back unchanged');
  const edits = [(t) => { t[0].texture.strokes[0].at[2]++; }, (t) => { t[0].texture.strokes[1].kind = 'line'; }, (t) => { t[1].texture.strokes.pop(); }, (t) => { t[2].texture = CROSS; }, (t) => { delete t[2].texture; }];
  for (const edit of edits) {
    const copy = structuredClone(turns);
    edit(copy);
    assert.notEqual(await checkChain(copy), null, String(edit));
    assert.notEqual(await auditGame(copy), null, String(edit));
  }
});

test('malformed and oversized textures are refused, and the largest one still fits', async () => {
  const ana = await player('Ana');
  const send = async (g, texture) => { const input = await move(ana, g, 'duo', [], { texture, fill: with_('drawn1') }); return { size: Buffer.byteLength(JSON.stringify(input)), ...(await takeTurn(input)) }; };
  const one = (change) => ({ strokes: [{ kind: 'line', pen: 2, at: [10, 10, 90, 90], ...change }] });
  const bad = [
    {}, { strokes: [] }, { strokes: 'x' }, { strokes: [null] }, one({ kind: 'constructor' }), one({ pen: 4 }), one({ pen: '1' }), one({ at: 'abcd' }), one({ at: [1, 2, 3] }), one({ at: [1, 2] }),
    one({ at: [1.5, 2, 3, 4] }), one({ at: [1, 2, 3, 900] }), one({ at: [-5, 2, 3, 4] }), one({ at: [1, 2, null, 4] }), one({ kind: 'shape' }), one({ kind: 'dot' }),
    { ...WAVE, grown: 2 }, { ...WAVE, grown: 'yes' }, one({ at: Array(TEXTURE.points * 2 + 2).fill(9) }), { strokes: Array(TEXTURE.strokes + 1).fill({ kind: 'dot', pen: 1, at: [5, 5] }) }, { strokes: Array(11).fill({ kind: 'line', pen: 1, at: Array(TEXTURE.points * 2).fill(9) }) },
  ];
  for (const texture of bad) assert.equal((await send('uuuuuuuuuu', texture)).status, 422, JSON.stringify(texture).slice(0, 80));
  const { size, status, body } = await send('vvvvvvvvvv', HUGE);
  assert.equal(status, 200, body.error);
  assert.ok(size < 8192, `${size} bytes sent`);
  const saved = await readFile(`${process.env.LOCAL_STORE}/games/vvvvvvvvvv/turns/001.json`, 'utf8');
  assert.ok(saved.length < 16000, `${saved.length} bytes saved`);
  assert.deepEqual(JSON.parse(saved), body.turns[0]);
});

test('every drawn fill draws clean paths in every color rule, layout and size, and adds nothing twice', () => {
  const grown = growTurn({ body: null }, LINE, 1, 'seed');
  for (const [k, texture] of [WAVE, CROSS, HUGE].entries()) for (const rule of Object.keys(RULES)) for (let grain = 1; grain <= 5; grain++) {
    const svg = renderTerritory({ ...grown }, { box: Object.keys(BOXES)[(k + grain) % 5], fill: { tissue: 'drawn1', rule, grain, roll: grain * 3 + k }, texture, opener: { n: 1 }, filler: { n: 1 } });
    assert.doesNotMatch(svg, /NaN|undefined|Infinity/);
    const ids = [...svg.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
    assert.equal(new Set(ids).size, ids.length);
    for (const [, id] of svg.matchAll(/(?:href="#|url\(#)([^")]+)/g)) assert.ok(ids.includes(id), id);
    assert.ok(svg.includes('<use '), 'the texture shows');
  }
});

test('every pen shows in every kind of stroke, at every size', () => {
  const grown = growTurn({ body: null }, LINE, 1, 'seed'), at = { line: [20, 20, 180, 180], shape: [40, 40, 160, 40, 160, 160, 40, 160], dot: [100, 100] };
  for (const kind of Object.keys(at)) for (let grain = 1; grain <= 5; grain++) {
    const looks = [1, 2, 3].map((pen) => renderTerritory({ ...grown }, { box: Object.keys(BOXES)[0], fill: { tissue: 'drawn1', rule: Object.keys(RULES)[0], grain, roll: 0 }, texture: { strokes: [{ kind, pen, at: at[kind] }] }, opener: { n: 1 }, filler: { n: 1 } }));
    const sizes = looks.map((svg) => Number((kind === 'dot' ? /<path id="[^"]*s0" d="M[^a]*a([\d.]+)/ : /stroke-width="([\d.]+)"><use/).exec(svg)[1]));
    assert.ok(sizes[1] > sizes[0] * 1.5 && sizes[2] > sizes[1] * 1.5, `${kind} at size ${grain}: ${sizes}`);
  }
});

test('an unfinished edition 3 drawing goes on under its own rules, without textures', async () => {
  const start = Object.values(await readGamesFolder('.')).find((g) => g[0].v === 3 && g[0].mode === 'duo').slice(0, 1), g = start[0].game, ana = await player('Ana');
  await cp(`games/${g}/turns/001.json`, `${process.env.LOCAL_STORE}/games/${g}/turns/001.json`);
  const next = async (change) => takeTurn(await move(ana, g, 'duo', start, change));
  assert.match((await next({ v: 4 })).body.error, /Reload/);
  assert.match((await next({ v: 3, texture: WAVE, fill: with_('drawn2') })).body.error, /Pick a fill/);
  const { status, body } = await next({ v: 3 });
  assert.equal(status, 200, body.error);
  assert.ok(!('texture' in body.turns[1]));
  assert.equal(await auditGame(body.turns), null);
});
