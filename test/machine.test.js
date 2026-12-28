import assert from 'node:assert/strict';
import test from 'node:test';
import { BOXES, RULES } from '../lib/color.js';
import { auditGame, checkChain } from '../lib/ledger.js';
import { SEEDS, recipe } from '../lib/machine.js';
import { renderTerritory } from '../lib/render.js';
import { blank, cleanTexture, describe, growTurn } from '../lib/rules.js';
import { showGame, takeTurn } from '../server/play.js';
import { FILL, LINE, WAVE, move, player } from './helpers.js';

const made = (seed) => ({ made: 1, seed });
const with_ = (tissue) => ({ fill: { ...FILL, tissue } });
const draw = (t, texture, fill = {}, box = 'poster') => renderTerritory({ ...t }, { box, texture, fill: { ...FILL, tissue: 'drawn1', ...fill }, opener: null, filler: null });
// The first number for each way of building.
const kinds = {};
for (let seed = 0; seed < 200; seed++) kinds[recipe(seed).build] ??= seed;

test('a machine texture is a number and nothing else', () => {
  assert.deepEqual(cleanTexture(made(7)), made(7));
  assert.deepEqual(cleanTexture({ ...made(SEEDS - 1), note: 'x' }), made(SEEDS - 1));
  for (const bad of [{ made: 1 }, made(-1), made(SEEDS), made(1.5), made('7'), { made: 2, seed: 7 }, { made: true, seed: 7 }, { made: 0, seed: 7 }, { ...WAVE, ...made(7) }]) assert.throws(() => cleanTexture(bad), JSON.stringify(bad));
});

test('one number always gives one picture, in every rule, box and size', () => {
  const t = growTurn(blank(), LINE, 1, 'seed'), boxes = Object.keys(BOXES);
  assert.equal(Object.keys(kinds).length, 6);
  assert.equal(new Set(Object.values(kinds).map((seed) => draw(t, made(seed)))).size, 6);
  for (const [i, seed] of [...Object.values(kinds), 301, 302, 303, 304, 305, 306].entries()) for (const [k, rule] of Object.keys(RULES).entries()) {
    const fill = { rule, grain: 1 + ((i + k) % 5), roll: i * 7 + k }, box = boxes[(i + k) % boxes.length], svg = draw(t, made(seed), fill, box);
    assert.doesNotMatch(svg, /NaN|undefined|Infinity/, `${seed} ${rule} ${box}`);
    assert.ok(svg.length < 1.5e6, `${seed} ${rule}: ${svg.length}`);
    if (!k) assert.equal(svg, draw(t, made(seed), fill, box));
    if (!k) assert.notEqual(svg, draw(t, made(seed), { ...fill, roll: 99 }, box), 'Shuffle rearranges it');
  }
});

test('a machine texture is shared, replayed and described like any other', async () => {
  const [ana, bo] = await Promise.all(['Ana', 'Bo'].map(player)), g = 'mmmmmmmmmm';
  let turns = [];
  const play = async (who, change) => { const { status, body } = await takeTurn(await move(who, g, 'duo', turns, change)); if (status === 200) turns = body.turns; return body.error ?? ''; };
  assert.match(await play(ana, { texture: made(5) }), /Fill your line/, 'a texture that fills nothing');
  assert.notEqual(await play(ana, { texture: made(SEEDS), ...with_('drawn1') }), '');
  assert.equal(await play(ana, { texture: made(5), ...with_('drawn1') }), '');
  assert.match(await play(bo, { texture: made(5), ...with_('drawn2') }), /already in this drawing/);
  assert.equal(await play(bo, { texture: made(6), ...with_('drawn2') }), '');
  assert.equal(await play(ana, { texture: WAVE, ...with_('drawn3') }), '');
  assert.equal(await play(bo, with_('drawn1')), '', 'Bo uses what the machine gave Ana');
  assert.deepEqual([await auditGame(turns), await checkChain(turns)], [null, null]);
  assert.deepEqual((await showGame(g)).body.turns, turns, 'saved and read back unchanged');
  assert.match(describe(turns[0]), /with a texture the machine invented/);
  assert.match(describe(turns[2]), /with a new hand-drawn texture/);
  assert.match(describe(turns[3]), /with the texture from turn 1/);
  const forged = structuredClone(turns);
  forged[0].texture.seed = 8;
  assert.ok(await auditGame(forged));
});

test('Auto plays along in a drawing with a machine texture', async () => {
  const ana = await player('Ana');
  let turns = [];
  for (let i = 0; i < 3; i++) {
    const { status, body } = await takeTurn(await move(ana, 'nnnnnnnnnn', 'auto', turns, i ? {} : { texture: made(9), ...with_('drawn1') }));
    assert.equal(status, 200, body.error);
    turns = body.turns;
  }
  assert.equal(await auditGame(turns), null);
});
