import assert from 'node:assert/strict';
import test from 'node:test';
import { BOXES, RULES } from '../lib/color.js';
import { renderTerritory } from '../lib/render.js';
import { growTurn } from '../lib/rules.js';
import { TEXTURE } from '../lib/texture.js';
import { LINE, WAVE } from './helpers.js';

const CROSS = { strokes: [{ kind: 'line', pen: 3, at: [20, 20, 180, 180] }, { kind: 'line', pen: 1, at: [180, 20, 20, 180] }] };
// As large as the pad allows, with the longest numbers.
const HUGE = { strokes: Array.from({ length: TEXTURE.strokes }, (_, i) => ({ kind: 'shape', pen: 1 + (i % 3), at: [100 + (i % 50), 100, ...Array.from({ length: 22 }, (_, k) => -100 - ((i * 7 + k * 13) % 190))] })) };

test('a sketch that spreads stays inside clean limits, fills any shape, and always grows the same way', () => {
  const lines = [LINE, { habit: 'tendril', reach: 60, points: [[250, 650], [500, 400], [750, 480]] }, { habit: 'lattice', reach: 110, points: [[300, 300], [600, 650]] }, { habit: 'swell', reach: 40, points: [[20, 20], [60, 50]] }];
  const speck = { strokes: [{ kind: 'dot', pen: 1, at: [0, 200] }] }, flat = { strokes: [{ kind: 'line', pen: 2, at: [90, 90, 90, 90] }] };
  let most = 0;
  lines.forEach((line, i) => {
    const grown = growTurn({ body: null }, line, 1, 'seed');
    for (const [k, texture] of [WAVE, CROSS, HUGE, speck, flat].entries()) for (let roll = 0; roll < 4; roll++) {
      const rule = Object.keys(RULES)[(i + k) % 4], draw = (n) => renderTerritory({ ...grown }, { box: Object.keys(BOXES)[(k + roll) % 5], fill: { tissue: n, rule, grain: 1 + ((i + k + roll) % 5), roll }, texture: { grown: 1, ...texture }, opener: { n: 1 }, filler: { n: 1 } });
      const svg = draw('drawn1');
      assert.doesNotMatch(svg, /NaN|undefined|Infinity/);
      assert.doesNotMatch(svg, /<use /, 'no stamped copies');
      assert.equal(svg, draw('drawn7'), 'the same under any name');
      most = Math.max(most, svg.length);
    }
  });
  assert.ok(most < 600_000, `${most} characters`);
  const looks = [1, 2, 3].map((pen) => renderTerritory({ ...growTurn({ body: null }, LINE, 1, 'seed') }, { box: 'poster', fill: { tissue: 'drawn1', rule: 'neighbors', grain: 2, roll: 0 }, texture: { grown: 1, strokes: [{ kind: 'line', pen, at: [20, 20, 180, 180] }] }, opener: { n: 1 }, filler: { n: 1 } }));
  const widest = looks.map((svg) => Math.max(...[...svg.matchAll(/<path fill="none" stroke-width="([\d.]+)" d="M[^"]*Q/g)].map((m) => Number(m[1]))));
  assert.ok(widest[1] > widest[0] * 1.5 && widest[2] > widest[1] * 1.5, `pens: ${widest}`);
});
