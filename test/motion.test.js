// A drawing in motion keeps every shape's area, stays inside the frame, and takes a new path each time.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { renderDrawing } from '../lib/drawing.js';
import { DEFAULTS, Flow, Q, V } from '../lib/flow.js';
import { drawnIn, growAll } from '../lib/rules.js';
import { heavyLines, makeScene } from '../lib/scene.js';

const saved = (id) => { const root = new URL(`../games/${id}/turns/`, import.meta.url); return drawnIn(readdirSync(root).sort().map((f) => JSON.parse(readFileSync(new URL(f, root))))); };
const seeded = (a) => () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 2 ** 32; };
const turns = saved('cx65itumpe'), { territories } = growAll(turns), scene = makeScene(territories);

test('the scene names every visible shape and lifts its outline off the picture', () => {
  assert.equal(scene.units, territories.length);
  assert.deepEqual([...new Set(scene.label)].filter((u) => u >= 0).sort((a, b) => a - b), territories.map((_, u) => u));
  const { clean, segments } = heavyLines(renderDrawing(turns, 'm', { territories }), scene);
  assert.ok(segments.length > 1000 && segments.length % 5 === 0);
  assert.ok(clean.startsWith('<svg'));
});

for (const mode of Object.keys(DEFAULTS)) test(`${mode}: areas hold, the frame holds, and no two runs match`, () => {
  const ends = [3, 8].map((seed) => {
    const flow = new Flow(scene, DEFAULTS[mode], seeded(seed));
    for (let i = 0; i < 40 && !flow.tired; i++) flow.step(0.1);
    assert.ok(flow.off() < 0.005, `area off by ${flow.off()}`);
    for (let i = 0; i < V; i++) assert.deepEqual([flow.x[i * V], flow.x[i * V + Q], flow.y[i], flow.y[Q * V + i]], [0, 1, 0, 1]);
    assert.ok(flow.x.every((v) => v >= 0 && v <= 1) && flow.y.every((v) => v >= 0 && v <= 1));
    return flow.x;
  });
  assert.ok(ends[0].some((v, k) => Math.abs(v - ends[1][k]) > 0.01));
});
