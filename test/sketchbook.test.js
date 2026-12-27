import assert from 'node:assert/strict';
import { test } from 'node:test';
import { autoMove } from '../lib/auto.js';
import { BOXES, RULES } from '../lib/color.js';
import { renderTerritory } from '../lib/render.js';
import { growAll, growTurn, resting } from '../lib/rules.js';
import { pieces, sketchbook } from '../lib/sketchbook.js';
import { TISSUES } from '../lib/tissue.js';
import { FILL, LINE } from './helpers.js';

const names = Object.keys(sketchbook);
const grown = () => growTurn({ body: null }, LINE, 1, 'seed');
const draw = (t, fill, box = 'poster') => renderTerritory({ ...t }, { box, fill: { ...FILL, ...fill }, opener: null, filler: null });

test('every sketchbook fill has a button, a name and its own look', () => {
  const t = grown(), looks = names.map((tissue) => draw(t, { tissue }));
  for (const name of names) assert.ok(TISSUES[name]?.label && TISSUES[name].noun, name);
  assert.equal(new Set(looks).size, names.length);
});

test('sketchbook fills draw the same picture every time, in every rule and box', () => {
  const t = grown();
  for (const tissue of names) for (const [i, rule] of Object.keys(RULES).entries()) for (const [k, box] of Object.keys(BOXES).entries()) {
    const fill = { tissue, rule, grain: 1 + ((i + k) % 5), roll: i * 7 + k }, svg = draw(t, fill, box);
    assert.doesNotMatch(svg, /NaN|undefined|Infinity/, `${tissue} ${rule} ${box}`);
    if (!k) assert.equal(svg, draw(t, fill, box), tissue);
  }
});

test('crossing lines cut a page into every closed piece', () => {
  const box = [[0, 0], [100, 0], [100, 100], [0, 100], [0, 0]], found = pieces([box, [[-10, 50], [110, 50]], [[50, -10], [50, 110]]]);
  assert.deepEqual(found.map((f) => Math.round(f.area)), [2500, 2500, 2500, 2500]);
  for (const f of found) for (const g of found) if (f !== g && f.near.has(g.id)) assert.notEqual(f.parity, g.parity);
});

test('Auto borrows a sketchbook fill only after a player has used one, and never twice in a row', () => {
  const state = growAll([1, 2, 3].map((n) => ({ v: 6, n, hash: `page ${n}`, line: { ...LINE, habit: n === 2 ? 'fan' : LINE.habit }, author: { name: 'A' }, fill: FILL })));
  const turns = (tissue, last, i) => [1, 2, 3].map((n) => ({ v: 6, n, hash: `${tissue} ${i} ${n}`, line: { ...LINE, habit: n === 2 ? 'fan' : LINE.habit }, author: { name: 'A' }, fill: { ...FILL, tissue: n === 1 ? tissue : n === 3 ? last : 'maze' } }));
  const picks = (tissue, last) => Array.from({ length: 12 }, (_, i) => { const t = turns(tissue, last, i), { fill } = autoMove(t, state); assert.notEqual(fill.tissue, resting(t).tissue); return fill.tissue; });
  assert.ok(picks('cells', 'ribs').every((t) => !names.includes(t)));
  assert.ok(picks('thorns', 'ribs').includes('thorns'));
  assert.ok(!picks('thorns', 'thorns').includes('thorns'));
});
