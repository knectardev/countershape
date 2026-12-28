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

for (const mode of Object.keys(DEFAULTS).filter((m) => m !== 'touch')) test(`${mode}: areas hold, the frame holds, and no two runs match`, () => {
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

const drag = (flow, from, to, n = 20) => { for (let i = 0; i <= n; i++) flow.follow([{ id: 1, x: from[0] + (to[0] - from[0]) * i / n, y: from[1] + (to[1] - from[1]) * i / n }], 0.025); };
const away = (flow) => Math.max(...flow.x.map((v, k) => Math.hypot(v - (k % V) / Q, flow.y[k] - Math.floor(k / V) / Q)));

test('touch: what lies under a finger goes along with it, and flows back when the shapes remember', () => {
  const flow = new Flow(scene, DEFAULTS.touch), k = 80 * V + 64; // the mesh point at 0.4, 0.5
  drag(flow, [0.4, 0.5], [0.6, 0.5]);
  assert.ok(flow.x[k] > 0.52, `went to ${flow.x[k]}`);
  assert.ok(flow.off() < 0.005, `area off by ${flow.off()}`);
  let home = false;
  for (let i = 0; i < 300 && !home; i++) { flow.follow([], 0.03); home = flow.top < 0.02 && flow.settle(0.03); }
  assert.ok(home);
  assert.equal(away(flow), 0);
});

test('touch: without memory the drawing stays where it was left, and can go on from a saved moment', () => {
  const flow = new Flow(scene, { ...DEFAULTS.touch, memory: false });
  drag(flow, [0.4, 0.5], [0.6, 0.5]);
  const left = away(flow);
  for (let i = 0; i < 20; i++) flow.follow([], 0.03);
  assert.ok(left > 0.08 && away(flow) > left * 0.8);
  const on = new Flow(scene, DEFAULTS.touch);
  on.set(Uint16Array.from({ length: flow.x.length * 2 }, (_, i) => (i & 1 ? flow.y[i >> 1] / flow.T : flow.x[i >> 1]) * 65535 + 0.5));
  assert.ok(Math.abs(away(on) - away(flow)) < 1e-4);
});

test('touch: wild scribbling never spoils the picture or leaves the frame', () => {
  const flow = new Flow(scene, { ...DEFAULTS.touch, memory: false }), rnd = seeded(5);
  let at = [0.5, 0.5];
  for (let i = 0; i < 12; i++) { const to = [rnd(), rnd()]; drag(flow, at, to, 10); at = to; }
  assert.ok(flow.off() < 0.0125, `area off by ${flow.off()}`);
  for (let i = 0; i < V; i++) assert.deepEqual([flow.x[i * V], flow.x[i * V + Q], flow.y[i], flow.y[Q * V + i]], [0, 1, 0, 1]);
  assert.ok(flow.x.every((v) => v >= 0 && v <= 1) && flow.y.every((v) => v >= 0 && v <= 1));
});
