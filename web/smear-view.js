// Shows a smear while it happens: a picture of the drawing on a mesh, which every push of the finger moves along.
import { SIZE, curve, dist } from './lib/field.js';
import { Q, V, downFor } from './lib/flow.js';
import { stack } from './lib/drawing.js';
import { heavyLines } from './lib/scene.js';
import { PUSH, carry, pushes, stamps } from './lib/smear.js';
import { makeView } from './motion-view.js';

// Points from one place to another, no further apart than `step`.
const between = (a, b, step) => { const n = Math.max(1, Math.ceil(dist(a, b) / step)); return Array.from({ length: n + 1 }, (_, i) => [a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n]); };

// `svg` is the drawing as a whole picture, and `territories` are its shapes. Gives null where the browser cannot do this.
export async function makeSmear(canvas, { svg, territories, height, dark, clear }) {
  const view = makeView(canvas, height, clear), { QY } = downFor(height), count = V * (QY + 1);
  if (!view) return null;
  const { clean, segments } = heavyLines(svg, { list: stack(territories), height });
  const high = Math.min(view.limit, Math.round(((innerWidth < 700 ? 2048 : 3072) * height) / 1000)), wide = Math.round((high * 1000) / height), picture = new Image();
  picture.src = `data:image/svg+xml,${encodeURIComponent(clean.replace(`width="1000" height="${height}"`, `width="${wide}" height="${high}"`))}`;
  await picture.decode();
  const flat = Object.assign(document.createElement('canvas'), { width: wide, height: high });
  flat.getContext('2d').drawImage(picture, 0, 0, wide, high);
  view.load(flat, segments, dark);
  flat.width = flat.height = 0;

  const x = new Float64Array(count), y = new Float64Array(count), at = new Float32Array(count * 2);
  let loop = 0;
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
    view.draw(at);
  };
  const soon = () => { loop ||= requestAnimationFrame(paint); };
  rest();
  paint();
  return {
    // The drawing after these smears, exactly as the turn will save them.
    set(lines) { rest(); for (const line of lines) move(pushes(line, height)); paint(); },
    // One more stretch of the smear under the finger.
    push(from, to, reach) { move(stamps(between(from, to, reach / PUSH), reach, height)); soon(); },
    // Plays smears one after another. `over` tells when to stop.
    async play(lines, over) {
      for (const line of lines) {
        const path = curve(line.points, line.reach / PUSH), time = Math.min(1500, 450 + path.length * line.reach / PUSH * 0.9);
        let done = 0;
        for (const start = performance.now(); done < path.length - 1 && !over();) {
          const now = await new Promise(requestAnimationFrame), t = Math.min(1, Math.max(0, (now - start) / time)), to = Math.round(t * t * (3 - 2 * t) * (path.length - 1));
          if (to > done) { move(stamps(path.slice(done, to + 1), line.reach, height)); done = to; paint(); }
        }
        if (over()) return;
      }
    },
    close() { cancelAnimationFrame(loop); view.close(); },
  };
}
