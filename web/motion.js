// Sets a drawing in motion: its turns flow around each other, each keeping its area, then rewind exactly and take a new path.
import { BOXES } from './lib/color.js';
import { DEFAULTS, Q, V, downFor } from './lib/flow.js';
import { pageOf } from './lib/rules.js';
import { makeView } from './motion-view.js';

const $ = (id) => document.getElementById(id);
const LENGTH = { cell: 200, frame: 260, swirl: 200 }; // the longest run, in tenths of a second
const ABOUT = {
  cell: 'Each shape pushes along the line its player drew, squeezes past its neighbors and pulls itself back into character.',
  gneiss: 'The frame drags the whole drawing, slowly. Shapes fold, stretch and smear like bands in rock.',
  swirl: 'Free currents stir the page and pay no attention to who drew what.',
};
const restFor = (QY) => { const rest = new Uint16Array(V * (QY + 1) * 2); for (let k = 0; k < V * (QY + 1); k++) { rest[k * 2] = ((k % V) / Q) * 65535 + 0.5; rest[k * 2 + 1] = (Math.floor(k / V) / QY) * 65535 + 0.5; } return rest; };

let mode = 'cell';
const params = { ...DEFAULTS.cell };

// Runs until `close` is called on the result. `say` shows a line of text, `onFail` hears about a device that cannot do this.
export function setInMotion({ turns, sheet, say, onFail }) {
  const height = pageOf(turns), { QY } = downFor(height), REST = restFor(QY);
  const canvas = Object.assign(document.createElement('canvas'), { className: 'motion', hidden: true });
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'The drawing in motion');
  sheet.append(canvas);
  const at = new Float32Array(REST.length);
  let view = null, worker = null, art = null, first = null, closed = false, loop = 0;
  let run = 0, frames = [REST], ended = false, head = 0, rate = 0, way = 1, playing = true, hush = 0, hurry = false, then = 0, before = performance.now(), told = 0;

  function close() {
    closed = true;
    cancelAnimationFrame(loop);
    worker?.terminate();
    view?.close();
    canvas.remove();
  }
  const fail = (error) => { if (closed) return; console.error(error); close(); onFail('This browser cannot play the motion. A current version of Safari, Chrome, Edge or Firefox can.'); };

  function begin() {
    run++; frames = [REST]; ended = false; head = 0; rate = 0; way = 1; hurry = false; then = 0;
    worker.postMessage({ run, params, last: LENGTH[params.drive], want: 12 });
    label();
  }
  // Plays back to the drawing quickly, then sets off again.
  function renew() {
    if (!art) return;
    playing = true; hush = 0; then = 0;
    if (head < 0.5) begin(); else { way = -1; hurry = true; }
    label();
  }

  async function prepare(ready) {
    const high = Math.min(view.limit, Math.round(((innerWidth < 700 ? 2048 : 3072) * height) / 1000)), big = Math.round((high * 1000) / height), pic = new Image();
    pic.src = `data:image/svg+xml,${encodeURIComponent(ready.svg.replace(`width="1000" height="${height}"`, `width="${big}" height="${high}"`))}`;
    await pic.decode();
    if (closed) return;
    const flat = Object.assign(document.createElement('canvas'), { width: big, height: high });
    flat.getContext('2d').drawImage(pic, 0, 0, big, high);
    view.load(flat, ready.segments, BOXES[turns[0].box].dark);
    flat.width = flat.height = 0;
    art = ready;
    first = areas(REST, 65535);
    begin();
    hush = performance.now() + 500;
    canvas.hidden = false;
    loop = requestAnimationFrame(tick);
  }

  function areas(mesh, unit) {
    const out = new Float64Array(art.units), X = (u, v, o) => { const i = Math.min(Q - 1, Math.floor(u)), j = Math.min(QY - 1, Math.floor(v)), a = u - i, b = v - j, k = (j * V + i) * 2 + o; return ((mesh[k] * (1 - a) + mesh[k + 2] * a) * (1 - b) + (mesh[k + V * 2] * (1 - a) + mesh[k + V * 2 + 2] * a) * b) / unit; };
    for (const { unit: u, pts } of art.rims) {
      const p = pts.map(([x, y]) => { const a = Math.min(Q, Math.max(0, x / 1000 * Q)), b = Math.min(QY, Math.max(0, y / height * QY)); return [X(a, b, 0), X(a, b, 1)]; });
      let s = 0; for (let i = 0, j = p.length - 1; i < p.length; j = i++) s += p[j][0] * p[i][1] - p[i][0] * p[j][1];
      out[u] += s / 2;
    }
    return out;
  }

  function pose() { // a smooth curve through the four nearest saved moments
    const n = frames.length - 1, i = Math.min(Math.floor(head), n), t = Math.min(head - i, 1), f = (k) => frames[Math.min(n, Math.max(0, k))], a = f(i - 1), b = f(i), c = f(i + 1), d = f(i + 2);
    const t2 = t * t, t3 = t2 * t, wa = (-t + 2 * t2 - t3) / 2, wb = (2 - 5 * t2 + 3 * t3) / 2, wc = (t + 4 * t2 - 3 * t3) / 2, wd = (t3 - t2) / 2;
    for (let k = 0; k < at.length; k++) at[k] = (a[k] * wa + b[k] * wb + c[k] * wc + d[k] * wd) / 65535;
  }
  function tick(now) {
    loop = requestAnimationFrame(tick);
    const dt = Math.min(0.25, (now - before) / 1000), last = frames.length - 1; before = now;
    const speed = 10 * 4 ** (Number($('speed').value) * 2 - 1), room = way > 0 ? (ended ? last - head : Infinity) : head;
    let goal = !playing || now < hush ? 0 : way * Math.min(speed * (hurry ? 6 : way < 0 ? 1.5 : 1), room * (hurry ? 6 : 1.6) + (hurry ? 3 : 0.4));
    if (way > 0 && !ended) goal = Math.min(goal, Math.max(0, last - 1 - head) * 5); // on a slow device it eases off rather than stutters
    rate += (goal - rate) * Math.min(1, dt * (hurry ? 12 : 5));
    if (playing && now >= hush) head = Math.max(0, head + rate * dt);
    if (!ended && head > last - 1) head = Math.max(0, last - 1);
    if (playing && way > 0 && ended && head >= last - 0.02) { head = last; if (!then) then = now + 500; else if (now > then) { then = 0; way = -1; rate = 0; label(); } } else if (way > 0) then = 0;
    if (way < 0 && head <= 0.02) { begin(); hush = now + 1100; }
    if (!ended && way > 0) worker.postMessage({ want: Math.ceil(head) + 12 });
    pose();
    view.draw(at);
    if (now - told < 300) return;
    told = now;
    const off = Math.max(...areas(at, 1).map((v, u) => Math.abs(v / first[u] - 1))) * 100;
    say(head < 0.05 ? 'The drawing as it was made.' : `${way > 0 ? 'Flowing' : 'Rewinding'}. Every shape keeps its area, within ${Math.max(0.01, off).toFixed(2)}%.`);
    canvas.dataset.head = head.toFixed(2);
    canvas.dataset.off = off;
  }

  function label() { $('motion-back').textContent = way > 0 ? 'Reverse' : 'Forward'; $('motion-play').textContent = playing ? 'Pause' : 'Play'; }
  function show() {
    for (const b of $('motion-modes').children) b.setAttribute('aria-pressed', b.value === mode);
    $('motion-about').textContent = ABOUT[mode];
    $('memory').checked = params.memory;
    for (const k of ['thick', 'tension', 'push']) $(k).value = params[k];
    $('matter').hidden = mode === 'swirl'; // currents do not feel what a shape is made of
  }

  for (const b of $('motion-modes').children) b.onclick = () => { mode = b.value; Object.assign(params, DEFAULTS[mode]); show(); renew(); };
  $('memory').onchange = () => { params.memory = $('memory').checked; worker.postMessage({ params }); if (ended) renew(); };
  for (const k of ['thick', 'tension', 'push']) $(k).oninput = () => { params[k] = Number($(k).value); worker.postMessage({ params }); };
  $('motion-play').onclick = () => { playing = !playing; label(); };
  $('motion-back').onclick = () => { way = -way; hurry = false; then = 0; playing = true; label(); };
  $('motion-fresh').onclick = renew;
  show();
  label();
  say('Setting the drawing in motion.');
  try {
    view = makeView(canvas, height);
    if (!view) throw new Error('No WebGL 2');
    canvas.addEventListener('webglcontextlost', () => { if (!closed) { close(); onFail('The motion stopped because the device needed the memory. Press Animate to start it again.'); } });
    worker = new Worker('/motion-worker.js', { type: 'module' });
    worker.onerror = fail;
    worker.onmessage = ({ data }) => {
      if (data.ready) prepare(data.ready).catch(fail);
      else if (data.run === run) { frames.push(data.frame); ended = data.end; }
    };
    worker.postMessage({ turns });
  } catch (error) { setTimeout(() => fail(error)); }
  return { close };
}
