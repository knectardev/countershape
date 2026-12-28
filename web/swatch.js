// Small pictures of a fill for its button, in the colors that the fill would get.
import { renderTerritory, sheet } from './lib/render.js';
import { growTurn } from './lib/rules.js';
import { sketchbook } from './lib/sketchbook.js';

const grown = {};
const sample = (name) => (grown[name] ??= growTurn({ body: null }, { habit: 'swell', reach: 130, points: [[400, 400], [600, 600]] }, 1, name));
const picture = (box, art, view) => `data:image/svg+xml,${encodeURIComponent(sheet(box, art).replace(/viewBox="[^"]*"/, `viewBox="${view.map(Math.round).join(' ')}"`))}`;

// A texture drawn by hand, filling a shape: the line being drawn when there is one, or a plain swell.
export function swatch(texture, { grain, rule, roll }, box, own = null) {
  const t = { ...(own ?? sample('sample')) }, art = renderTerritory(t, { box, scope: 'w', texture, fill: texture ? { tissue: 'drawn', grain, rule, roll } : null, bare: true, opener: null, filler: null });
  const [a, b, c, d] = t.box, size = own ? Math.max(c - a, d - b) + 24 : 190;
  return picture(box, art, own ? [(a + c - size) / 2, (b + d - size) / 2, size, size] : [405, 405, size, size]);
}
// A close look at one of the game's own textures.
function closeUp(tissue, rule, box) {
  const fill = { tissue, rule, grain: Object.hasOwn(sketchbook, tissue) ? 4 : 2, roll: 7 };
  return picture(box, renderTerritory(sample(tissue), { box, scope: tissue, fill, bare: true, opener: null, filler: null }), [430, 430, 140, 140]);
}

// Paints one picture after another. A new list takes the place of what is left of the last one.
export function painter(post) {
  let jobs = [], busy = false;
  const next = () => {
    const job = jobs.shift();
    busy = Boolean(job);
    if (!job) return;
    const { id, look, tissue, texture, rule, box } = job;
    post({ id, look, src: texture ? swatch(texture, { grain: 3, rule, roll: 0 }, box) : closeUp(tissue, rule, box) });
    setTimeout(next);
  };
  return (list) => { jobs = [...list]; if (!busy) { busy = true; setTimeout(next); } };
}
