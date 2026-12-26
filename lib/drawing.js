import { renderTerritory, sheet } from './render.js';
import { describeFill, describeLine, growAll } from './rules.js';

// Growth tucks in under what is already there. A stair climbs on top.
export const stack = (territories) => [...territories.filter((t) => !t.over).reverse(), ...territories.filter((t) => t.over)];

export function layer(t, turns, scope) {
  const opener = turns[t.n - 1], filler = turns[t.n];
  return renderTerritory(t, { box: turns[0].box, scope, opener, filler, fill: filler?.fill, words: { line: describeLine(opener.line), fill: filler ? describeFill(filler.fill) : '' } });
}
export const renderDrawing = (turns, scope = 'c', state = growAll(turns)) => sheet(turns[0].box, stack(state.territories).map((t) => layer(t, turns, scope)).join('\n'));
