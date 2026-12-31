// A picture of every shape on its own, for a drawing whose shapes go their own way.
import { BOXES, groundColor } from './color.js';
import { distance } from './field.js';
import { casts, fillingOf, layer } from './drawing.js';
import { fillerOf } from './rules.js';
import { measure } from './render.js';

const REACH = 90; // how far a filling goes on beyond its shape, for an outline that moves without it
const HEAVY = /<path fill="none" stroke-width="(?:2\.8|3\.4)" d="[^"]*"\/>/;

// With `outline`, a picture holds the filling alone, wider than the shape. The borders then come as `bands`: a width and a color each, the widest first.
export function portraits(list, turns, outline) {
  const { dark } = BOXES[turns[0].box];
  const units = list.map((t) => {
    // Creatures composite each picture against the moving layers below it.
    // Shadows are drawn from the moving rim, outside the texture stencil.
    const shadow = casts(t, turns, list) ? fillerOf(t, turns)?.fill?.shadow : undefined;
    const original = layer(t, turns, 'm', false).replace(/<g data-shadow=""[\s\S]*?<\/g>/, ''), alpha = Number(original.match(/^<g data-territory="\d+" opacity="([\d.]+)"/)?.[1] ?? 1);
    const markup = alpha < 1 ? original.replace(/ opacity="[^"]*"/, '') : original;
    if (t.pen) { // the line is part of the picture, so nothing is drawn around it
      const { box } = measure(t), frame = [box[0] - 8, box[1] - 8, box[2] - box[0] + 16, box[3] - box[1] + 16].map(Math.round);
      return { shadow, alpha, box: frame, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${frame.join(' ')}" width="${frame[2]}" height="${frame[3]}">${markup}</svg>`, dots: [], bands: [], line: 0, alone: false };
    }
    const { bands, box, over } = measure(t), cut = markup.search(HEAVY), before = markup.slice(0, cut), dots = [];
    const marks = markup.slice(cut).replace(HEAVY, '').replace(/<circle cx="([^"]*)" cy="([^"]*)" r="([^"]*)" fill="(#[^"]*)" stroke-width="2"\/>/g, (_, x, y, r, color) => { dots.push({ x: Number(x), y: Number(y), r: Number(r), color }); return ''; });
    const alone = outline && !t.void, pad = alone ? REACH + 8 : 8, frame = [box[0] - pad, box[1] - pad, box[2] - box[0] + 2 * pad, box[3] - box[1] + 2 * pad].map(Math.round);
    let inner = before + marks, borders = [];
    if (alone) {
      const out = distance(t.phi, 1), clip = /<clipPath id="[^"]*k\d+">[\s\S]*?<\/clipPath>/.exec(before)?.[0] ?? '';
      inner = `${fillingOf(t, turns, 'm', t.phi.map((v, k) => (v > 0 ? out[k] : Math.min(v, -0.01)) - REACH))}<g stroke="${dark}" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round"><defs>${clip}</defs><g>${marks}`;
      const colors = [...before.slice(before.indexOf('</defs>')).matchAll(/<path fill="(#[0-9a-f]{6})"(?: stroke="none")? d=/gi)].slice(1, bands.length + 1).map((m) => m[1]);
      borders = bands.flatMap((w, i) => { const deep = bands.slice(0, i + 1).reduce((a, b) => a + b, 0.6); return [[2 * deep - 1.5, colors[i] ?? dark], [2 * deep + 1.5, dark]]; }).reverse();
      if (!bands.length) borders = [[2.7, dark]];
    }
    return { shadow, alpha, box: frame, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${frame.join(' ')}" width="${frame[2]}" height="${frame[3]}">${inner}</svg>`, dots, bands: borders, line: over ? 3.4 : 2.8, alone };
  });
  return { units, dark, ground: groundColor(turns[0]) };
}
