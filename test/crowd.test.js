// Creatures: every shape moves on its own, gives way where it meets another, keeps its size and stays on the page.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { Crowd, LOOSE, arrange, makeCrowd, pack, unpack } from '../lib/crowd.js';
import { portraits } from '../lib/portrait.js';
import { drawnIn, growAll } from '../lib/rules.js';

const saved = (id) => { const root = new URL(`../games/${id}/turns/`, import.meta.url), turns = drawnIn(readdirSync(root).sort().map((f) => JSON.parse(readFileSync(new URL(f, root))))); return { turns, territories: growAll(turns).territories }; };
const seeded = (a) => () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 2 ** 32; };
const run = (crowd, seed, steps, more) => { const herd = new Crowd(crowd, { ...LOOSE, ...more }, seeded(seed)); for (let i = 0; i < steps; i++) herd.step(0.1); return herd; };
const far = (herd, crowd, u) => { const { node0, node1 } = crowd.bodies[u]; let most = 0; for (let k = node0; k < node1; k++) most = Math.max(most, Math.hypot(herd.x[k] - crowd.x[k], herd.y[k] - crowd.y[k])); return most; };

test('a place on or around the page survives being packed', () => {
  for (const [x, y] of [[0, 0], [1000, 2167], [-150, 1200]]) { const [a, b] = pack(x, y, 2167); assert.ok(a >= 0 && a <= 1 && b >= 0 && b <= 1); const [u, v] = unpack(a, b, 2167); assert.ok(Math.hypot(u - x, v - y) < 1e-6); }
});

for (const [id, what, more] of [['cx65itumpe', 'a full page', {}], ['aw4xuqipe6', 'a smeared page', {}], ['xrxsn5bez4', 'a page with a background', {}], ['zvofdshpsa', 'shapes that forget', { memory: false }]]) test(`${what}: sizes hold, the page holds, and no two runs match`, () => {
  const { territories } = saved(id), crowd = makeCrowd(arrange(territories, true));
  const ends = [3, 8].map((seed) => {
    const herd = run(crowd, seed, 60, more), { height } = crowd;
    assert.ok(herd.off() < 0.05, `area off by ${herd.off()}`);
    crowd.rims.cell.forEach((_, k) => { const u = crowd.rims.loops.find((l) => k >= l.from && k < l.from + l.n).body; if (!crowd.bodies[u].void) assert.ok(herd.px[k] > -30 && herd.px[k] < 1030 && herd.py[k] > -30 && herd.py[k] < height + 30, `${u} got out to ${herd.px[k]}, ${herd.py[k]}`); });
    return herd;
  });
  assert.ok(ends[0].x.some((v, k) => Math.abs(v - ends[1].x[k]) > 10));
});

test('a background lies under everything and holds still only when asked to', () => {
  const { territories } = saved('xrxsn5bez4');
  for (const still of [true, false]) {
    const list = arrange(territories, still), crowd = makeCrowd(list), herd = run(crowd, 5, 40, { still }), grounds = crowd.bodies.flatMap((b, u) => (b.void ? [u] : []));
    assert.ok(grounds.length);
    if (still) assert.equal(grounds[0], 0);
    for (const u of grounds) assert.equal(far(herd, crowd, u) === 0, still, `moved ${far(herd, crowd, u)}`);
    assert.ok(crowd.bodies.filter((b, u) => !b.void && far(herd, crowd, u) > 10).length > 3);
  }
});

test('every creature gets a whole picture of itself, stretched along or only cut out', () => {
  const { turns, territories } = saved('xrxsn5bez4'), list = arrange(territories, true);
  for (const outline of [false, true]) {
    const { units } = portraits(list, turns, outline);
    assert.equal(units.length, list.length);
    for (const { svg, box, alone } of units) {
      assert.ok(box.every(Number.isFinite) && box[2] > 0 && box[3] > 0);
      assert.equal(svg.split('<g').length, svg.split('</g>').length);
      assert.doesNotMatch(svg, /NaN|undefined/);
      if (!outline) assert.ok(!alone);
    }
    assert.equal(units.some((u) => u.alone), outline);
  }
});

test('creatures keep moving without sustained recoil late in a crowded run', () => {
  const crowd = makeCrowd(arrange(saved('aw4xuqipe6').territories, true));
  const herd = run(crowd, 3, 193);
  let prev = herd.px.slice(), last = prev, jitter = 0, travel = 0;
  for (let frame = 0; frame < 67; frame++) {
    herd.step(0.1);
    if (frame >= 2) for (let k = 0; k < last.length; k++) {
      const dx = herd.px[k] - last[k];
      jitter += (dx - (last[k] - prev[k])) ** 2;
      travel += dx ** 2;
    }
    prev = last; last = herd.px.slice();
  }
  assert.ok(Math.sqrt(jitter / (65 * last.length)) < 1.6);
  assert.ok(Math.sqrt(travel / (65 * last.length)) > 1);
  assert.ok(herd.off() < 0.05);
});
