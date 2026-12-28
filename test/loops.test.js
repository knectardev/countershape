// A line drawn with the pen stays a line. Only when it closes a loop does what lies inside take the filling.
import assert from 'node:assert/strict';
import test from 'node:test';
import { Crowd, LOOSE, arrange, makeCrowd } from '../lib/crowd.js';
import { layer, renderDrawing, stack } from '../lib/drawing.js';
import { DEFAULTS, Flow } from '../lib/flow.js';
import { sample } from '../lib/field.js';
import { auditGame, checkChain } from '../lib/ledger.js';
import { caught, closes, penWidth, trace } from '../lib/pen.js';
import { portraits } from '../lib/portrait.js';
import { CLASSIC, LIMITS, add, blank, describe, growAll, place } from '../lib/rules.js';
import { heavyLines, makeScene } from '../lib/scene.js';
import { smear } from '../lib/smear.js';
import { TISSUES } from '../lib/tissue.js';
import { voidAt } from '../lib/voids.js';
import { takeTurn } from '../server/play.js';
import { FILL, WAVE, move, player } from './helpers.js';

const round = (x, y, r, part = 1, n = 40) => Array.from({ length: n + 1 }, (_, i) => { const a = (i / n) * part * 2 * Math.PI; return [Math.round(x + r * Math.cos(a)), Math.round(y + r * Math.sin(a))]; });
const pen = (points, more = {}) => ({ habit: 'swell', reach: 90, pen: 1, points, ...more });
const RING = round(500, 500, 200), ARC = round(500, 500, 200, 0.7);
const play = async (...args) => { const { status, body } = await takeTurn(await move(...args)); assert.equal(status, 200, body.error); return body.turns; };
const refuse = async (reason, ...args) => assert.match((await takeTurn(await move(...args))).body.error ?? 'accepted', reason);
const build = (...lines) => lines.reduce((s, l, i) => { const p = place(l, s, i + 1, 'x'); return add(s, p.grown, p.line); }, blank(1000));
const seeded = (a) => () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 2 ** 32; };
const sound = (picture) => {
  assert.ok(!/NaN|undefined|Infinity/.test(picture));
  assert.equal(picture.split('<g').length, picture.split('</g>').length);
  for (const [, id] of picture.matchAll(/url\(#([^)]*)\)/g)) assert.ok(picture.includes(`id="${id}"`), id);
};

test('only a line that closes a loop takes in what it surrounds', () => {
  for (const [what, points, closed] of [
    ['a ring', RING, true], ['most of a ring', ARC, false], ['a ring with a small gap', round(500, 500, 200, 0.97), true], ['a ring with a clear gap', round(500, 500, 200, 0.93), false],
    ['a straight line', [[200, 200], [800, 700]], false], ['a wave', [[100, 500], [250, 350], [400, 650], [550, 350], [700, 650]], false],
    ['a figure of eight', [...round(400, 500, 100), ...round(600, 500, 100).map(([x, y]) => [1200 - x, y])], true],
    ['a loop with two tails', [[200, 700], [500, 500], [650, 350], [500, 220], [350, 350], [500, 500], [800, 700]], true],
    ['an end that meets the middle', [[200, 500], [400, 500], [600, 500], [700, 350], [600, 220], [450, 300], [420, 480]], true],
    ['a wobble', [[200, 500], [400, 500], [408, 494], [404, 488], [398, 494], [404, 502], [600, 500]], false],
    ['a short tick', [[500, 500], [520, 520], [510, 530]], false], ['no way at all', [[500, 500], [500, 500]], false],
    ['a ring over the edge of the page', round(20, 500, 200).map(([x, y]) => [Math.max(0, x), y]), true], ['a line along the edge', [[300, 0], [300, 200], [600, 200], [600, 0]], false],
  ]) {
    assert.equal(closes({ points }), closed, what);
    assert.equal(caught(points, 1000).length > 0, closed, what);
    const s = build(pen(points)), [t] = s.territories;
    assert.equal(t.closed, closed, what);
    assert.ok(t.phi.every(Number.isFinite));
  }
  const inside = (points) => sample(build(pen(points)).territories[0].phi, 500, 500);
  assert.ok(inside(RING) < -150 && inside(ARC) > 0);
  assert.ok(sample(build(pen(RING)).territories[0].phi, 500, 740) > 0); // nothing outside
});

test('its thickness never decides whether a loop closes, and never lets the filling leak', () => {
  for (const reach of LIMITS.reach) for (const points of [RING, round(333, 617, 61, 1, 9), round(480, 510, 300, 0.98, 90)]) {
    const [t] = build(pen(points, { reach })).territories;
    assert.ok(t.closed);
    assert.equal(sample(t.phi, 20, 20) > 0, true);
    assert.equal(t.width, penWidth(reach));
  }
  assert.ok(![2.8, 3.4].includes(Number(penWidth(48).toFixed(1)))); // those mark the heavy outlines
});

test('an open line has no filling in the picture, and a closed one has', () => {
  const turn = (points) => [{ v: 8, n: 1, box: 'poster', background: '#f7f6f2', house: CLASSIC, page: 1000, seat: 0, prev: '', author: { name: 'Ana', id: 'a' }, fill: FILL, line: pen(points) }];
  const open = renderDrawing(turn(ARC)), ring = renderDrawing(turn(RING));
  assert.ok(!open.includes('clip-path') && open.length < 4000);
  assert.ok(ring.includes('clip-path') && ring.length > 10000);
  for (const picture of [open, ring]) sound(picture);
  for (const tissue of Object.keys(TISSUES)) for (const points of [RING, round(500, 500, 24, 1, 8)]) sound(renderDrawing([{ ...turn(points)[0], fill: { ...FILL, tissue } }]));
  // On a page as dark as the outlines the line is light.
  const dark = renderDrawing(turn(ARC).map((t) => ({ ...t, background: '#17203a' })));
  assert.notEqual(open.match(/stroke="(#\w+)" stroke-width="6\.4"/)[1], dark.match(/stroke="(#\w+)" stroke-width="6\.4"/)[1]);
});

test('loops go into the record, on top of the drawing, and check out again', async () => {
  const ana = await player('Ana'), bo = await player('Bo'), g = 'laaaaaaaaa', house = { ...CLASSIC, strokes: 0 };
  let turns = await play(ana, g, 'duo', [], { line: pen(RING), house });
  assert.match(describe(turns[0]), /^drew a loop and filled it with /);
  assert.equal(voidAt(growAll(turns), [500, 500]), undefined);
  await refuse(/on top/, bo, g, 'duo', turns, { fill: FILL, line: pen(ARC) });
  await refuse(/signature|island/, bo, g, 'duo', turns, { fill: FILL, line: pen(ARC, { apart: 1 }) });
  await refuse(/Draw a line first/, bo, g, 'duo', turns, { fill: FILL, line: pen([[1, 1]], { over: 1 }) });
  await refuse(/Draw a line first/, bo, g, 'duo', turns, { fill: FILL, line: pen(round(500, 500, 300, 1, LIMITS.pen), { over: 1 }) });
  turns = await play(bo, g, 'duo', turns, { fill: { ...FILL, tissue: 'drawn2' }, texture: { grown: 1, ...WAVE }, line: pen(ARC, { over: 1 }), more: [{ pen: 1, over: 1, points: round(250, 250, 90) }, { over: 1, points: [[700, 700], [800, 860]] }] });
  assert.match(describe(turns[1]), /^drew a swelling.* on top and filled it with .*, and drew a loop and an open line too$|, and drew a loop and an open line too$/);
  assert.deepEqual(stack(growAll(turns).territories).map((t) => t.n), [1, 2, 3, 4]);
  turns = await play(ana, g, 'duo', turns, { fill: FILL, line: pen(ARC, { over: 1 }) });
  assert.equal(describe(turns[2]), 'drew an open line');
  assert.deepEqual([await auditGame(turns), await checkChain(turns)], [null, null]);
  sound(renderDrawing(turns));
  assert.equal(renderDrawing(turns), renderDrawing(turns, 'c', turns.reduce((s, _, i) => growAll(turns.slice(0, i + 1), s), growAll([]))));
  await refuse(/before loops|reload/i, ana, 'lbbbbbbbbb', 'duo', [], { v: 7, line: pen(RING) });
});

test('Auto answers a loop and an open line', async () => {
  const ana = await player('Ana');
  for (const [i, points] of [RING, ARC, round(500, 500, 480)].entries()) {
    let turns = await play(ana, `lcccccccc${'abc'[i]}`, 'auto', [], { line: pen(points) });
    assert.equal(turns.length, 2);
    turns = await play(ana, `lcccccccc${'abc'[i]}`, 'auto', turns, { fill: FILL, line: pen(round(300, 300, 120), { over: 1 }) });
    assert.equal(turns.length, 4);
    assert.equal(await auditGame(turns), null);
  }
});

test('smears bend the line together with its filling, and every motion copes with thin lines', () => {
  const lines = [pen(RING), pen([[100, 100], [900, 160]]), pen(round(760, 760, 90)), pen(ARC.map(([x, y]) => [x - 100, y + 100]))];
  const turns = lines.map((line, i) => ({ v: 8, n: i + 1, box: 'poster', background: '#f7f6f2', house: CLASSIC, page: 1000, seat: i % 2, prev: `${i}`, author: { name: 'Ana', id: 'a' }, fill: FILL, line: i ? { ...line, over: 1 } : line }));
  const drag = (more, a, b) => ({ smear: 1, reach: 100, points: [a, b], ...more });
  const plain = growAll(turns), full = smear(plain, drag({}, [500, 500], [760, 560])), edge = smear(plain, drag({ edge: 1 }, [500, 500], [760, 560])), both = smear(smear(edge, drag({}, [300, 300], [420, 420])), drag({ edge: 1 }, [800, 800], [700, 700]));
  const pictures = [plain, full, edge, both].map((s) => renderDrawing(turns, 'c', s));
  pictures.forEach(sound);
  assert.equal(new Set(pictures).size, 4);
  // The line stays on the outline of its loop, also when a smear moves the outlines alone.
  const again = smear(edge, drag({ edge: 1 }, [760, 560], [600, 300])), after = smear(smear(plain, drag({}, [500, 500], [760, 560])), drag({ edge: 1 }, [300, 500], [160, 300]));
  for (const state of [edge, again, after, both]) for (const t of state.territories.filter((t) => t.closed)) {
    const d = [...layer(t, turns, 'c').matchAll(/<path data-pen=""[^>]* d="([^"]*)"/g)].at(-1)[1].match(/-?[\d.]+/g).map(Number);
    let far = 0;
    for (let i = 0; i < d.length; i += 2) far = Math.max(far, Math.abs(sample(t.phi, d[i], d[i + 1])));
    assert.ok(far < 14, `the line is ${far} away from its loop`);
  }
  for (const s of [plain, both]) {
    const scene = makeScene(s.territories), { segments } = heavyLines(pictures[0], scene);
    assert.equal(segments.length, 0);
    for (const mode of Object.keys(DEFAULTS).filter((m) => m !== 'touch')) { const flow = new Flow(scene, DEFAULTS[mode], seeded(3)); for (let i = 0; i < 25 && !flow.tired; i++) flow.step(0.1); assert.ok(flow.off() < 0.01, `${mode} ${flow.off()}`); assert.ok(flow.x.every(Number.isFinite)); }
    const list = arrange(s.territories, true), crowd = makeCrowd(list), herd = new Crowd(crowd, LOOSE, seeded(5));
    for (let i = 0; i < 40; i++) herd.step(0.1);
    assert.ok(crowd.bodies.length >= 4 && herd.x.every(Number.isFinite));
    assert.ok(herd.off() < 0.08, `area off by ${herd.off()}`);
    for (const outline of [false, true]) for (const { svg, box, line, alone } of portraits(list, turns, outline).units) { sound(svg); assert.ok(box.every(Number.isFinite) && !line && !alone && svg.includes('stroke-width="6.4"')); }
  }
});

test('looking at a line while it is drawn is quick', () => {
  const points = round(500, 500, 440, 1, LIMITS.pen - 1), start = performance.now();
  for (let i = 0; i < 20; i++) caught([...points], 2200);
  assert.ok((performance.now() - start) / 20 < 60);
  assert.ok(trace(points).closed);
});
