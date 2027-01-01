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

// The stack runs bottom to top. A move replaces phi, invalidating only the affected pairs.
const intersections = new WeakMap();
function overlaps(a, b) {
  let pairs = intersections.get(a);
  if (!pairs) intersections.set(a, pairs = new WeakMap());
  if (!pairs.has(b)) {
    let hit = false;
    for (let k = 0; k < a.length; k++) {
      if (a[k] < 0 && b[k] < 0) { hit = true; break; }
    }
    pairs.set(b, hit);
  }
  return pairs.get(b);
}
// How high each shape of a stack stands in 3D: one space above the highest shape it covers.
// Shapes that do not overlap stay level, and a tall pile closes up its spaces to stay compact.
export function rises(list, space = 28, most = 168) {
  const levels = [];
  list.forEach((t, i) => levels.push(list.slice(0, i).reduce((level, below, j) =>
    levels[j] >= level && overlaps(t.phi, below.phi) ? levels[j] + 1 : level, 0)));
  const step = Math.min(space, most / Math.max(1, ...levels));
  return levels.map((level) => level * step);
}
export function casts(t, turns, list) {
  const shadow = fillerOf(t, turns)?.fill?.shadow;
  if (!shadow?.auto) return !!shadow;
  if (t.void) return false;
  for (const below of list) {
    if (below === t) break;
    if (overlaps(t.phi, below.phi)) return true;
  }
  return false;
}

const plain = new WeakMap(); // the last picture of each smeared shape as it was before
export function layer(t, turns, scope, cast = true) {
  if (t.from) {
    const { from, drags } = t, opener = turnAt(turns, t.by), filler = fillerOf(t, turns), kept = plain.get(from), same = kept?.opener === opener && kept.filler === filler && kept.scope === scope && kept.cast === cast;
    if (!same) plain.set(from, { opener, filler, scope, cast, markup: layer(from, turns, scope, cast) });
    return smearMarkup(plain.get(from).markup, drags, heightOf(t.phi));
  }
  const opener = turnAt(turns, t.by), filler = fillerOf(t, turns), fill = !cast && filler?.fill?.shadow ? { ...filler.fill, shadow: undefined } : filler?.fill;
  const line = fill && filler === opener ? describe(opener) : describeLine(opener.line, opener.v);
  return renderTerritory(t, { box: turns[0].box, ground: groundColor(turns[0]), scope, opener, filler, fill, texture: fill && texturesIn(turns)[fill.tissue], words: { line, fill: !fill ? '' : filler === opener ? line : describeFill(fill, filler.v) } });
}
// The filling of one shape, going on beyond its outline as far as `phi` reaches.
export function fillingOf(t, turns, scope, phi) {
  const fill = fillerOf(t, turns)?.fill;
  return renderFilling(t, { box: turns[0].box, scope, fill, texture: fill && texturesIn(turns)[fill.tissue], phi });
}
export const renderDrawing = (turns, scope = 'c', state = growAll(turns)) => sheet(turns[0].box, stack(state.territories).map((t, i, list) => layer(t, turns, scope, casts(t, turns, list))).join('\n'), groundColor(turns[0]), pageOf(turns));
