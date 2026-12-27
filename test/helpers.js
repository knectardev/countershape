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
import { TURNS, VERSION, groundFor, growAll } from '../lib/rules.js';
import { takeTurn } from '../server/play.js';

process.env.LOCAL_STORE = await mkdtemp(join(tmpdir(), 'countershape-'));

export const LINE = { habit: 'swell', reach: 100, points: [[380, 480], [450, 520], [540, 500], [610, 440]] };
export const FILL = { tissue: 'cells', rule: 'neighbors', grain: 3, roll: 5 };
export const player = async (name) => { const keys = await createKeys(); return { name, keys, key: await publicKey(keys) }; };
export async function move(who, game, mode, turns, change = {}) {
  const n = turns.length + 1;
  const turn = {
    v: VERSION, game, mode, n, prev: turns.at(-1)?.hash ?? '', author: { name: who.name, key: who.key },
    ...(n === 1 ? { box: 'poster', fill: FILL, line: LINE } : { box: null, line: null, fill: null, ...(n <= TURNS && !(change.line && change.fill) && autoMove(turns, groundFor(growAll(turns)))) }), ...change,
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
