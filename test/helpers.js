// Each test file gets its own folder in place of GitHub, so the files can run side by side.
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { autoMove } from '../lib/auto.js';
import { BOXES } from '../lib/color.js';
import { SIZE } from '../lib/field.js';
import { HABITS } from '../lib/habits.js';
import { auditGame, createKeys, publicKey, sign } from '../lib/ledger.js';
import { CLASSIC, TURNS, VERSION, groundFor, growAll, nextSeat, resting } from '../lib/rules.js';
import { takeTurn } from '../server/play.js';

process.env.LOCAL_STORE = await mkdtemp(join(tmpdir(), 'countershape-'));

export const LINE = { habit: 'swell', reach: 100, points: [[380, 480], [450, 520], [540, 500], [610, 440]] };
export const FILL = { tissue: 'cells', rule: 'neighbors', grain: 3, roll: 5 };
export const WAVE = { strokes: [{ kind: 'line', pen: 2, at: [0, 100, 60, 60, 140, 140, 200, 100] }, { kind: 'shape', pen: 1, at: [40, 30, 80, 30, 80, 70, 40, 70] }, { kind: 'dot', pen: 3, at: [150, 50] }] };
export const player = async (name) => { const keys = await createKeys(); return { name, keys, key: await publicKey(keys) }; };
export async function move(who, game, mode, turns, change = {}) {
  const n = turns.length + 1;
  const turn = {
    v: VERSION, game, mode, n, prev: turns.at(-1)?.hash ?? '', author: { name: who.name, key: who.key },
    ...(n === 1 ? { box: 'poster', background: BOXES[change.box]?.paper ?? BOXES.poster.paper, fill: FILL, line: LINE } : { box: null, line: null, fill: null, ...(n <= TURNS && !(change.line && change.fill) && autoMove(turns, groundFor(growAll(turns)))) }),
    ...((change.v ?? VERSION) > 5 ? { house: n === 1 ? CLASSIC : null, more: null, seat: nextSeat(turns) } : {}), ...((change.v ?? VERSION) > 6 ? { page: n === 1 ? SIZE : null } : {}), ...change,
  };
  return { ...turn, sig: await sign(who.keys, turn) };
}

export const autoRounds = (from, to) => test(`Auto is repeatable, legal, and nearly always answers the call (${from} to ${to})`, async () => {
  const ana = await player('Ana'), habits = Object.keys(HABITS), boxes = Object.keys(BOXES);
  let answered = 0;
  for (let i = from; i < to; i++) {
    const x = 60 + ((i * 137) % 880), y = 60 + ((i * 311) % 880);
    const line = { habit: habits[i % habits.length], reach: 45 + ((i * 29) % 86), points: [[x, y], [SIZE - x, y], [500, SIZE - y]] };
    const { body } = await takeTurn(await move(ana, `f${'abcdefghijklmnopqrstuvwxyz'[i]}ffffffff`, 'auto', [], { line, box: boxes[i % boxes.length] }));
    const { fill, line: grown, answered: met } = body.turns[1];
    assert.deepEqual(autoMove(body.turns.slice(0, 1), growAll(body.turns.slice(0, 1))), { fill, line: grown });
    assert.equal(await auditGame(body.turns), null);
    answered += met;
  }
  assert.ok(answered >= (to - from) * 0.75, `${answered} of ${to - from}`);
});

export const autoBorrows = (seeds) => test(`Auto borrows drawn textures, never twice in a row, and stays repeatable (${seeds})`, async () => {
  const ana = await player('Ana');
  let borrowed = 0, start;
  for (const c of seeds) {
    let turns = [];
    while (turns.length < TURNS) {
      const { status, body } = await takeTurn(await move(ana, c.repeat(10), 'auto', turns, turns.length ? {} : { texture: WAVE, fill: { ...FILL, tissue: 'drawn1' } }));
      assert.equal(status, 200, body.error);
      turns = body.turns;
      const auto = turns.at(-1);
      assert.equal(auto.texture, null);
      assert.notEqual(auto.fill.tissue, resting(turns.slice(0, -1)).tissue);
      borrowed += auto.fill.tissue === 'drawn1';
    }
    assert.equal(await auditGame(turns), null);
    start = turns.slice(0, 2);
  }
  // Keys are new in every run, so by chance a few games may go by without it. Then other hashes get a say.
  const state = growAll(start);
  for (let i = 0; i < 40 && !borrowed; i++) borrowed += autoMove([start[0], { ...start[1], hash: `other ${i}` }], state).fill.tissue === 'drawn1';
  assert.ok(borrowed > 0, 'Auto used it at least once');
});
