import { groundColor } from './color.js';
import { renderTerritory, sheet } from './render.js';
import { texturesIn } from './texture.js';
import { describe, describeFill, describeLine, fillerOf, growAll, pageOf, turnAt } from './rules.js';

// Growth tucks in under what is already there. A stair climbs on top. A new layer covers all of it.
const pile = (list) => [...list.filter((t) => !t.over).reverse(), ...list.filter((t) => t.over)];
export const stack = (territories) => [...new Set(territories.map((t) => t.layer))].flatMap((layer) => pile(territories.filter((t) => t.layer === layer)));

export function layer(t, turns, scope) {
  const opener = turnAt(turns, t.by), filler = fillerOf(t, turns), fill = filler?.fill;
  const line = fill && filler === opener ? describe(opener) : describeLine(opener.line);
  return renderTerritory(t, { box: turns[0].box, scope, opener, filler, fill, texture: fill && texturesIn(turns)[fill.tissue], words: { line, fill: !fill ? '' : filler === opener ? line : describeFill(fill, filler.v) } });
}
export const renderDrawing = (turns, scope = 'c', state = growAll(turns)) => sheet(turns[0].box, stack(state.territories).map((t) => layer(t, turns, scope)).join('\n'), groundColor(turns[0]), pageOf(turns));
