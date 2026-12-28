import { groundColor } from './color.js';
import { heightOf } from './field.js';
import { renderFilling, renderTerritory, sheet } from './render.js';
import { smearMarkup } from './smear.js';
import { texturesIn } from './texture.js';
import { describe, describeFill, describeLine, fillerOf, growAll, pageOf, turnAt } from './rules.js';

// Growth tucks in under what is already there, and a shape drawn over the drawing is a layer of its own.
// Before edition 8 a stair climbed on top, and a new layer covered all of the drawing.
const pile = (list) => [...list.filter((t) => !t.over).reverse(), ...list.filter((t) => t.over)];
export const stack = (territories) => [...new Set(territories.map((t) => t.layer))].flatMap((layer) => pile(territories.filter((t) => t.layer === layer)));

const plain = new WeakMap(); // the last picture of each smeared shape as it was before
export function layer(t, turns, scope) {
  if (t.from) {
    const { from, drags } = t, opener = turnAt(turns, t.by), filler = fillerOf(t, turns), kept = plain.get(from), same = kept?.opener === opener && kept.filler === filler && kept.scope === scope;
    if (!same) plain.set(from, { opener, filler, scope, markup: layer(from, turns, scope) });
    return smearMarkup(plain.get(from).markup, drags, heightOf(t.phi));
  }
  const opener = turnAt(turns, t.by), filler = fillerOf(t, turns), fill = filler?.fill;
  const line = fill && filler === opener ? describe(opener) : describeLine(opener.line, opener.v);
  return renderTerritory(t, { box: turns[0].box, ground: groundColor(turns[0]), scope, opener, filler, fill, texture: fill && texturesIn(turns)[fill.tissue], words: { line, fill: !fill ? '' : filler === opener ? line : describeFill(fill, filler.v) } });
}
// The filling of one shape, going on beyond its outline as far as `phi` reaches.
export function fillingOf(t, turns, scope, phi) {
  const fill = fillerOf(t, turns)?.fill;
  return renderFilling(t, { box: turns[0].box, scope, fill, texture: fill && texturesIn(turns)[fill.tissue], phi });
}
export const renderDrawing = (turns, scope = 'c', state = growAll(turns)) => sheet(turns[0].box, stack(state.territories).map((t) => layer(t, turns, scope)).join('\n'), groundColor(turns[0]), pageOf(turns));
