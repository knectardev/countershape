import assert from 'node:assert/strict';
import test from 'node:test';
import { renderDrawing } from '../lib/drawing.js';
import { HABITS } from '../lib/habits.js';
import { auditGame } from '../lib/ledger.js';
import { CLASSIC, describe, growAll, linesOf } from '../lib/rules.js';
import { heavyLines, makeScene } from '../lib/scene.js';
import { smear } from '../lib/smear.js';
import { takeTurn } from '../server/play.js';
import { LINE, move, player } from './helpers.js';

const DRAG = { smear: 1, reach: 100, points: [[440, 520], [520, 560], [600, 640], [700, 700]] };
const open = { house: { ...CLASSIC, strokes: 3, play: 'open' } };
const begin = async (id, change = {}) => { const ana = await player('Ana'), ben = await player('Ben'); const { status, body } = await takeTurn(await move(ana, id, 'duo', [], change)); assert.equal(status, 200, body.error); return { ana, ben, turns: body.turns }; };
const smeared = (line = DRAG, more = null) => ({ line, more, fill: null, texture: null });

test('a smear of the outlines alone is saved with its mark, replays the same and checks out', async () => {
  const { ana, ben, turns } = await begin('smearmmmmm', open), more = [{ smear: 1, points: [[600, 600], [500, 560]] }];
  const { status, body } = await takeTurn(await move(ben, 'smearmmmmm', 'duo', turns, smeared({ ...DRAG, edge: 1 }, more)));
  assert.equal(status, 200, body.error);
  const turn = body.turns[1];
  assert.deepEqual([turn.line, turn.more], [{ ...DRAG, edge: 1 }, more]); // the mark is saved once, and goes for the whole turn
  assert.deepEqual(linesOf(turn).map((l) => l.edge), [1, 1]);
  assert.equal(describe(turn), 'smeared the outlines');
  assert.equal(await auditGame(body.turns), null);
  assert.equal(renderDrawing(body.turns), renderDrawing(body.turns, 'c', growAll(body.turns, growAll(turns))));
  const next = await takeTurn(await move(ana, 'smearmmmmm', 'duo', body.turns));
  assert.equal(next.status, 200, next.body.error);
  assert.equal(await auditGame(next.body.turns), null);
  const unmarked = structuredClone(body.turns);
  delete unmarked[1].line.edge;
  assert.notEqual(await auditGame(unmarked), null);
});

test('it moves the outline just as a full smear does, and leaves the filling where it was', async () => {
  const { turns } = await begin('smearnnnnn'), state = growAll(turns), [t] = state.territories;
  const edge = smear(state, { ...DRAG, edge: 1 }), full = smear(state, DRAG), twice = smear(edge, { ...DRAG, edge: 1, points: [[380, 480], [380, 380]] });
  assert.deepEqual(edge.territories[0].phi, full.territories[0].phi);
  assert.deepEqual(edge.body, full.body);
  assert.equal(edge.territories[0].was, t);
  assert.equal(twice.territories[0].was, t); // however often it is smeared, only the filling from the start is kept
  const inside = (s) => renderDrawing(turns, 'c', s).split(/<g clip-path="url\(#cc\d+\)">/)[1].split('<path fill="none" d=')[0], strokes = (html) => html.match(/ d="[^"]*"/g);
  const before = strokes(inside(state)), after = new Set(strokes(inside(edge)));
  assert.ok(before.length > 3 && before.every((d) => after.has(d)));
  assert.ok(strokes(inside(full)).some((d) => !before.includes(d)));
});

test('smears of both kinds can follow each other, in every pattern', async () => {
  const drags = [DRAG, { ...DRAG, edge: 1, points: [[640, 560], [520, 480], [420, 420]] }, { ...DRAG, points: [[500, 400], [540, 600]] }, { ...DRAG, edge: 1 }];
  for (const habit of Object.keys(HABITS)) {
    const { turns } = await begin(`smearooo${habit.slice(0, 2)}`, { line: { ...LINE, habit } });
    let state = growAll(turns);
    for (const line of drags) state = smear(state, line) ?? state;
    const picture = renderDrawing(turns, 'c', state);
    assert.ok(!/NaN|undefined/.test(picture), habit);
    assert.ok(picture.length < 3e6, `${habit} ${picture.length}`);
    for (const [, id] of picture.matchAll(/url\(#([^)]*)\)/g)) assert.ok(picture.includes(`id="${id}"`), `${habit} ${id}`);
    const ids = [...picture.matchAll(/ id="([^"]*)"/g)].map((m) => m[1]);
    assert.equal(new Set(ids).size, ids.length, habit);
    const { segments } = heavyLines(picture, makeScene(state.territories));
    assert.ok(segments.length > 100, habit);
  }
});
