import assert from 'node:assert/strict';
import test from 'node:test';
import { BOXES, RULES } from '../lib/color.js';
import { HABITS } from '../lib/habits.js';
import { GRAINS, renderTerritory } from '../lib/render.js';
import { TISSUES } from '../lib/tissue.js';
import { growTurn } from '../lib/rules.js';
import { LINE } from './helpers.js';

test('every habit draws clean paths with every tissue, color rule and grain', () => {
  let k = 0;
  const rules = Object.keys(RULES), boxes = Object.keys(BOXES);
  for (const habit of Object.keys(HABITS)) {
    const t = growTurn({ body: null }, { ...LINE, habit }, 1, 'seed');
    for (const tissue of Object.keys(TISSUES)) {
      k++;
      const fill = { tissue, rule: rules[k % 4], grain: 1 + (k % GRAINS.length), roll: k };
      assert.doesNotMatch(renderTerritory({ ...t }, { box: boxes[k % 5], fill, opener: { n: 1 }, filler: { n: 2 } }), /NaN|undefined|Infinity/, `${habit} ${tissue}`);
    }
  }
});

test('a line on a page with no room left still grows and draws', () => {
  const body = new Float64Array(growTurn({ body: null }, LINE, 1, 'x').phi.length).fill(-50);
  const t = growTurn({ body }, { ...LINE, habit: 'crag' }, 2, 'x');
  assert.equal(t.fresh, 0);
  assert.doesNotMatch(renderTerritory(t, { box: 'ink', fill: { tissue: 'cells', rule: 'drift', grain: 3, roll: 1 }, opener: { n: 2 }, filler: { n: 3 } }), /NaN|undefined|Infinity/);
});
