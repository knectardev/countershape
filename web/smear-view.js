// Shows a smear while it happens: a picture of the drawing on a mesh, which every push of the finger moves along.
import { SIZE, curve, dist } from './lib/field.js';
import { Q, V, downFor } from './lib/flow.js';
import { stack } from './lib/drawing.js';
import { heavyLines } from './lib/scene.js';
import { measure } from './lib/render.js';
import { PUSH, carry, pushes, stamps } from './lib/smear.js';
import { makeView } from './motion-view.js';

// Points from one place to another, no further apart than `step`.
const between = (a, b, step) => { const n = Math.max(1, Math.ceil(dist(a, b) / step)); return Array.from({ length: n + 1 }, (_, i) => [a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n]); };

// A map of the drawing: red is the number of the shape on top, and green is its filling, short of the line around it. The page counts as one more filling.
function mapOf(svg, territories, height) {
  const shapes = stack(territories).map((t, i) => {
    const [edge, inner] = ['k', 'c'].map((kind) => new RegExp(`<clipPath id="[^"0-9]*${kind}${t.n}"><path d="([^"]*)"`).exec(svg)?.[1] ?? ''), red = (i + 1) * 5;
    return `<path fill="rgb(${red},0,0)" d="${edge}"/><path fill="rgb(${red},255,0)" stroke="rgb(${red},0,0)" stroke-width="2.6" d="${inner}"/>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SIZE} ${height}" width="1000" height="${height}" shape-rendering="crispEdges"><rect width="${SIZE}" height="${height}" fill="rgb(0,255,0)"/>${shapes.join('')}</svg>`;
}
export async function paintOf(svg, wide, high, height) {
  const picture = new Image(), flat = Object.assign(document.createElement('canvas'), { width: wide, height: high });
  picture.src = `data:image/svg+xml,${encodeURIComponent(svg.replace(`width="1000" height="${height}"`, `width="${wide}" height="${high}"`))}`;
  await picture.decode();
  flat.getContext('2d').drawImage(picture, 0, 0, wide, high);
  return flat;
}

// The most common color inside each shape of the map, for the space that it gains under the finger.
function plainOf([picture, map], height) {
  const wide = 300, high = Math.round((wide * height) / SIZE), counts = new Map(), plain = new Float32Array(156);
  const [art, shapes] = [picture, map].map((sheet) => {
    const pen = Object.assign(document.createElement('canvas'), { width: wide, height: high }).getContext('2d');
    pen.imageSmoothingEnabled = false;
    pen.drawImage(sheet, 0, 0, wide, high);
    return pen.getImageData(0, 0, wide, high).data;
  });
  for (let k = 0; k < art.length; k += 4) {
    if (shapes[k + 1] < 128 || !shapes[k]) continue;
    const n = Math.round(shapes[k] / 5), color = (art[k] << 16) | (art[k + 1] << 8) | art[k + 2], tally = counts.get(n) ?? counts.set(n, new Map()).get(n);
    tally.set(color, (tally.get(color) ?? 0) + 1);
  }
  for (const [n, tally] of counts) { const [color] = [...tally].reduce((a, b) => (b[1] > a[1] ? b : a)); plain.set([color >> 16, (color >> 8) & 255, color & 255].map((v) => v / 255), n * 3); }
  return plain;
}

// The borders of the shapes as thick lines along their outlines, the innermost first: ends, width, color and the number of the shape on the map.
function bordersOf(svg, list, segments, owners, dark) {
  const lines = [];
  list.forEach((t, u) => {
    const { bands } = measure(t), part = svg.slice(svg.indexOf(`<g data-territory="${t.n}"`)), colors = [...part.slice(part.indexOf('</defs>')).matchAll(/<path fill="(#[0-9a-f]{6})"(?: stroke="none")? d=/gi)].slice(1, bands.length + 1).map((m) => m[1]);
    const rings = bands.flatMap((w, i) => { const deep = bands.slice(0, i + 1).reduce((a, b) => a + b, 0.6); return [[deep - 0.75, colors[i] ?? dark], [deep + 0.75, dark]]; }).reverse();
    for (const [deep, color] of rings) {
      const ink = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16) / 255);
      owners.forEach((o, k) => { if (o === u) lines.push(...segments.subarray(k * 5, k * 5 + 4), deep * 2, ...ink, ((u + 1) * 5) / 255); });
    }
  });
  return new Float32Array(lines);
}

// `svg` is the drawing as a whole picture, and `territories` are its shapes. `size` is as in `makeView`. Gives null where the browser cannot do this.
export async function makeSmear(canvas, { svg, territories, height, dark, clear, size }) {
  const view = makeView(canvas, height, clear, size), { QY } = downFor(height), count = V * (QY + 1);
  if (!view) return null;
  const list = stack(territories), { clean, segments, owners } = heavyLines(svg, { list, height });
  const high = Math.min(view.limit, Math.round(((innerWidth < 700 ? 2048 : 3072) * height) / 1000)), wide = Math.round((high * 1000) / height);
  const sheets = await Promise.all([paintOf(clean, wide, high, height), paintOf(mapOf(svg, territories, height), wide >> 1, high >> 1, height)]);
  view.load(sheets[0], segments, dark, { map: sheets[1], plain: plainOf(sheets, height), borders: bordersOf(clean, list, segments, owners, dark) });
  for (const sheet of sheets) sheet.width = sheet.height = 0;

  const x = new Float64Array(count), y = new Float64Array(count), at = new Float32Array(count * 2);
  let loop = 0, edge = false;
  const rest = () => { for (let k = 0; k < count; k++) { x[k] = ((k % V) / Q) * SIZE; y[k] = (Math.floor(k / V) / QY) * height; } };
  const move = (list) => {
    if (!list.x.length) return;
    const [a, b, c, d] = list.box;
    for (let k = 0; k < count; k++) if (x[k] > a && x[k] < c && y[k] > b && y[k] < d) [x[k], y[k]] = carry([x[k], y[k]], list);
  };
  const paint = () => {
    cancelAnimationFrame(loop);
    loop = 0;
    for (let k = 0; k < count; k++) { at[k * 2] = x[k] / SIZE; at[k * 2 + 1] = y[k] / height; }
    view.draw(at, edge);
  };
  const soon = () => { loop ||= requestAnimationFrame(paint); };
  rest();
  paint();
  // Smears one after another, as far as they are after a time in milliseconds.
  const script = (lines) => {
    let past = 0;
    const parts = lines.map((line) => { const path = curve(line.points, line.reach / PUSH), time = Math.min(1500, 450 + path.length * line.reach / PUSH * 0.9), part = { path, reach: line.reach, from: past, time, done: 0 }; past += time; return part; });
    edge = Boolean(lines[0]?.edge);
    return {
      time: past,
      to(now) {
        for (const part of parts) {
          const t = Math.min(1, Math.max(0, (now - part.from) / part.time)), to = Math.round(t * t * (3 - 2 * t) * (part.path.length - 1));
          if (to > part.done) { move(stamps(part.path.slice(part.done, to + 1), part.reach, height)); part.done = to; }
        }
        paint();
      },
    };
  };
  return {
    // The drawing after these smears, just as the turn will save them. `only` moves the outlines alone.
    set(lines, only = false) { edge = only; rest(); for (const line of lines) move(pushes(line, height)); paint(); },
    // One more stretch of the smear under the finger.
    push(from, to, reach) { move(stamps(between(from, to, reach / PUSH), reach, height)); soon(); },
    script,
    // Plays smears as they were drawn. `over` tells when to stop.
    async play(lines, over) {
      const run = script(lines), start = performance.now();
      for (let now = 0; now < run.time && !over();) { now = await new Promise(requestAnimationFrame) - start; if (!over()) run.to(now); }
    },
    close() { cancelAnimationFrame(loop); view.close(); },
  };
}
