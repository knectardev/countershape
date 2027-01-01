// Shows drawings from the first edition of the game. They are finished and stay as they were.
import { auditGame } from './lib/v1/ledger.js';
import { renderSvg, renderTurn } from './lib/v1/render.js';
import { callText, describe } from './lib/v1/rules.js';
import { expand, shapePath } from './lib/v1/geometry.js';
import { PENS, PIGMENTS, seatOf } from './lib/v1/rules.js';

// The original geometric edition predates strokes. Trace each instance
// separately, so repeated shapes can be moved independently.
export function traceFirst(turns) {
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  return turns.flatMap(({ shape, fn, n }) => expand(shape, fn).map(s => {
    path.setAttribute('d', shapePath(s));
    const length = path.getTotalLength(), count = Math.max(12, Math.ceil(length / 5));
    const points = Array.from({ length: count + 1 }, (_, i) => {
      const { x, y } = path.getPointAtLength(length * i / count);
      return [Math.round(x), Math.round(y)];
    });
    const solid = PIGMENTS[fn.pigment] ?? PENS[seatOf(n)];
    return { v: 8, n, prev: '', game: turns[0].game, box: 'poster', background: '#fdfdfb',
      line: { habit: 'swell', reach: 55, points, pen: 1, over: 1 },
      fill: { tissue: 'solid', solid, rule: 'neighbors', grain: 3, roll: 0 } };
  }));
}

export { describe, renderSvg };
export const audit = auditGame;
export const layers = (turns) => turns.map((t) => renderTurn(t, 'game')).join('');
export const call = (turns, i) => callText(turns[i].call, turns.slice(0, i));
