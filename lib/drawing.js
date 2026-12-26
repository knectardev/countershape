import { renderTerritory, sheet } from './render.js';
import { describe, describeFill, describeLine, fillerOf, growAll } from './rules.js';

// Growth tucks in under what is already there. A stair climbs on top.
export const stack = (territories) => [...territories.filter((t) => !t.over).reverse(), ...territories.filter((t) => t.over)];

export function layer(t, turns, scope) {
  const opener = turns[t.n - 1], filler = fillerOf(t, turns), fill = filler?.fill;
  const line = fill && filler === opener ? describe(opener) : describeLine(opener.line);
  return renderTerritory(t, { box: turns[0].box, scope, opener, filler, fill, words: { line, fill: !fill ? '' : filler === opener ? line : describeFill(fill, filler.v) } });
}
export const renderDrawing = (turns, scope = 'c', state = growAll(turns)) => sheet(turns[0].box, stack(state.territories).map((t) => layer(t, turns, scope)).join('\n'));
