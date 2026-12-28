// A freehand line, and how the first one travels from the front page to the game.
import { SIZE, clamp, length, resample } from './lib/field.js';
import { LIMITS } from './lib/rules.js';

// Turns a freehand stroke into the few whole-number points a turn stores.
export function asPoints(path, height, most = LIMITS.points, gap = 32) {
  const total = length(path), pts = total < 14 ? [path[0], [path[0][0] + (path[0][0] > SIZE / 2 ? -40 : 40), path[0][1]]] : path;
  return resample(pts, Math.max(total, 14) / clamp(Math.round(total / gap), 1, most - 2)).map(([x, y]) => [clamp(Math.round(x), 0, SIZE), clamp(Math.round(y), 0, height)]);
}

export const bringLine = (id, line) => { try { sessionStorage.setItem('line', JSON.stringify({ id, ...line })); } catch { /* the game then starts on a blank page */ } };
export function broughtLine(id) {
  try { const line = JSON.parse(sessionStorage.getItem('line')); return line?.id === id ? line : null; } catch { return null; }
}
