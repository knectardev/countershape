// What the motion on screen and the motion in a video share: where a drawing starts, the pictures of its creatures, and the way between two saved moments.
import { LOOSE, pack } from './lib/crowd.js';
import { DEFAULTS, Q, V } from './lib/flow.js';

const { still, ...BEAST } = LOOSE;
export const KINDS = { ...DEFAULTS, loose: BEAST };
export const FREE = { still, outline: false }; // these two are for creatures

// The points of a drawing at rest: of the whole sheet, or of its shapes as creatures.
export const sheetRest = (QY) => { const rest = new Uint16Array(V * (QY + 1) * 2); for (let k = 0; k < V * (QY + 1); k++) { rest[k * 2] = ((k % V) / Q) * 65535 + 0.5; rest[k * 2 + 1] = (Math.floor(k / V) / QY) * 65535 + 0.5; } return rest; };
export const herdRest = (crowd, height) => Uint16Array.from({ length: crowd.x.length * 2 }, (_, i) => pack(crowd.x[i >> 1], crowd.y[i >> 1], height)[i & 1] * 65535 + 0.5);

// A smooth curve through the four saved moments nearest to `head`.
export function pose(frames, head, at, creatures = false) {
  const n = frames.length - 1, i = Math.min(Math.floor(head), n), t = Math.min(head - i, 1), f = (k) => frames[Math.min(n, Math.max(0, k))], a = f(i - 1), b = f(i), c = f(i + 1), d = f(i + 2);
  const t2 = t * t, t3 = t2 * t;
  if (creatures) {
    // Cubic B-spline weights cannot overshoot a collision. Extrapolate
    // the missing end samples so rewind still lands exactly on the drawing.
    let wa = (1-t)**3 / 6, wb = (4-6*t2+3*t3) / 6, wc = (1+3*t+3*t2-3*t3) / 6, wd = t3 / 6;
    if (!i) { wb += 2*wa; wc -= wa; wa = 0; }
    if (i === n-1) { wc += 2*wd; wb -= wd; wd = 0; }
    if (i === n) { wa = wc = wd = 0; wb = 1; }
    for (let k = 0; k < at.length; k++) at[k] = (a[k]*wa + b[k]*wb + c[k]*wc + d[k]*wd) / 65535;
    return;
  }
  const wa = (-t + 2 * t2 - t3) / 2, wb = (2 - 5 * t2 + 3 * t3) / 2, wc = (t + 4 * t2 - 3 * t3) / 2, wd = (t3 - t2) / 2;
  for (let k = 0; k < at.length; k++) at[k] = (a[k] * wa + b[k] * wb + c[k] * wc + d[k] * wd) / 65535;
}

// A picture of each creature, `scale` times its size at most. Stops with null once `gone` says so.
export async function herdPictures(looks, scale, limit, gone) {
  const pictures = [];
  for (const { svg, box: [, , w, h], alone } of looks.units) {
    const by = Math.min(scale, limit / Math.max(w, h)), wide = Math.max(1, Math.round(w * by)), high = Math.max(1, Math.round(h * by)), pic = new Image();
    pic.src = `data:image/svg+xml,${encodeURIComponent(svg.replace(/ width="\d+" height="\d+"/, ` width="${wide}" height="${high}"`))}`;
    await pic.decode();
    if (gone()) return null;
    const flat = Object.assign(document.createElement('canvas'), { width: wide, height: high });
    flat.getContext('2d').drawImage(pic, 0, 0, wide, high);
    pictures.push({ sheet: flat, plain: alone ? commonest(flat) : null });
  }
  return pictures;
}
// The color that a filling has most of, for where an outline gets beyond it.
function commonest(picture) {
  const small = Object.assign(document.createElement('canvas'), { width: 80, height: 80 }).getContext('2d', { willReadFrequently: true }), tally = new Map();
  small.imageSmoothingEnabled = false;
  small.drawImage(picture, 0, 0, 80, 80);
  const { data } = small.getImageData(0, 0, 80, 80);
  for (let k = 0; k < data.length; k += 4) if (data[k + 3] > 250) { const c = (data[k] << 16) | (data[k + 1] << 8) | data[k + 2]; tally.set(c, (tally.get(c) ?? 0) + 1); }
  const [c] = [...tally].reduce((a, b) => (b[1] > a[1] ? b : a), [0xffffff, 0]);
  return [c >> 16, (c >> 8) & 255, c & 255].map((v) => v / 255);
}
