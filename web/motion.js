// Sets a drawing in motion: its turns flow around each other, each keeping its area, then rewind exactly and take a new path.
import { BOXES } from './lib/color.js';
import { LOOSE, areasOf, drift, outlines, pack, unpack } from './lib/crowd.js';
import { DEFAULTS, Q, V, downFor } from './lib/flow.js';
import { pageOf } from './lib/rules.js';
import { makeCrowdView } from './crowd-view.js';
import { makeView } from './motion-view.js';

const $ = (id) => document.getElementById(id);
const LENGTH = { cell: 200, frame: 260, swirl: 200, loose: 260 }; // the longest run, in tenths of a second
const ABOUT = {
  cell: 'Each shape pushes along the line its player drew, squeezes past its neighbors and pulls itself back into character.',
  gneiss: 'The frame drags the whole drawing, slowly. Shapes fold, stretch and smear like bands in rock.',
  swirl: 'Free currents stir the page and pay no attention to who drew what.',
  loose: 'Every shape is a creature of its own. It lets go of its neighbors, crawls about and gives way where it bumps into others.',
  touch: 'Move a finger across the drawing, or several. Shapes that remember flow back when you let go. The others stay where you leave them.',
};
const restFor = (QY) => { const rest = new Uint16Array(V * (QY + 1) * 2); for (let k = 0; k < V * (QY + 1); k++) { rest[k * 2] = ((k % V) / Q) * 65535 + 0.5; rest[k * 2 + 1] = (Math.floor(k / V) / QY) * 65535 + 0.5; } return rest; };

const { still, ...BEAST } = LOOSE, KINDS = { ...DEFAULTS, loose: BEAST };

const MOST = 240; // moments kept to rewind a touched drawing. Past that, every other one goes.
const save = (at) => Uint16Array.from(at, (v) => v * 65535 + 0.5);

let mode = 'cell', other = 'cell'; // the kind of motion that the hand button goes back to
const params = { ...DEFAULTS.cell, still, outline: false }; // the last two are for creatures

// Runs until `close` is called on the result. `say` shows a line of text, `onFail` hears about a device that cannot do this.
export function setInMotion({ turns, sheet, say, hint, onFail }) {
  const height = pageOf(turns), { QY, T } = downFor(height), SHEET = restFor(QY), hasGround = turns.some((t) => t.line?.void);
  const page = () => { const canvas = Object.assign(document.createElement('canvas'), { className: 'motion', hidden: true }); canvas.setAttribute('role', 'img'); canvas.setAttribute('aria-label', 'The drawing in motion'); sheet.append(canvas); return canvas; };
  const canvas = page();
  // The whole drawing as one sheet, or its shapes as creatures of their own. Each way has its own canvas and its own points.
  let REST = SHEET, at = new Float32Array(REST.length), herd = null, asked = '', loose = false, waiting = false;
  let view = null, worker = null, art = null, first = null, closed = false, loop = 0;
  let run = 0, frames = [REST], ended = false, head = 0, rate = 0, way = 1, playing = true, hush = 0, hurry = false, then = 0, before = performance.now(), told = 0;
  let live = false, goal = REST, kept = 0; // under the fingers, the drawing heads for `goal`, the newest moment
  const fingers = new Map();

  function close() {
    closed = true;
    cancelAnimationFrame(loop);
    worker?.terminate();
    view?.close();
    herd?.view.close();
    canvas.remove();
    herd?.canvas.remove();
  }
  const lost = () => { if (!closed) { close(); onFail('The motion stopped because the device needed the memory. Press Animate to start it again.'); } };
  const fail = (error) => { if (closed) return; console.error(error); close(); onFail('This browser cannot play the motion. A current version of Safari, Chrome, Edge or Firefox can.'); };

  const wanted = () => JSON.stringify([params.still, params.outline]);
  // Asks the worker for the creatures as they are wanted now, unless they are here or on their way.
  function gather() {
    if (asked === wanted()) return;
    asked = wanted();
    worker.postMessage({ herd: { still: params.still, outline: params.outline, key: asked } });
  }
  async function meet({ crowd, looks, still, key }) {
    if (!herd) {
      const own = page(), sight = makeCrowdView(own, height);
      if (!sight) throw new Error('No WebGL 2');
      own.addEventListener('webglcontextlost', lost);
      herd = { canvas: own, view: sight };
    }
    const area = looks.units.reduce((s, { box }) => s + box[2] * box[3], 0), small = innerWidth < 700, scale = Math.min(small ? 2 : 3, Math.sqrt((small ? 12e6 : 40e6) / area)), pictures = [];
    for (const { svg, box: [, , w, h], alone } of looks.units) {
      const by = Math.min(scale, herd.view.limit / Math.max(w, h)), wide = Math.max(1, Math.round(w * by)), high = Math.max(1, Math.round(h * by)), pic = new Image();
      pic.src = `data:image/svg+xml,${encodeURIComponent(svg.replace(/ width="\d+" height="\d+"/, ` width="${wide}" height="${high}"`))}`;
      await pic.decode();
      if (closed) return;
      const flat = Object.assign(document.createElement('canvas'), { width: wide, height: high });
      flat.getContext('2d').drawImage(pic, 0, 0, wide, high);
      pictures.push({ sheet: flat, plain: alone ? commonest(flat) : null });
    }
    if (key === asked) {
      herd.view.load(crowd, looks, pictures);
      Object.assign(herd, { crowd, still, key });
      if (waiting) begin();
    }
    for (const { sheet: flat } of pictures) flat.width = flat.height = 0;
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
  // Swaps the sheet for the creatures or back. At rest both look like the drawing.
  function become(free) {
    loose = free;
    REST = free ? Uint16Array.from({ length: herd.crowd.x.length * 2 }, (_, i) => pack(herd.crowd.x[i >> 1], herd.crowd.y[i >> 1], height)[i & 1] * 65535 + 0.5) : SHEET;
    at = Float32Array.from(REST, (v) => v / 65535);
    first = areas(REST, 65535);
    canvas.hidden = free;
    if (herd) herd.canvas.hidden = !free;
  }

  function begin(from) { // a touched drawing can go on from any moment
    waiting = mode === 'loose' && herd?.key !== wanted();
    if (waiting) { // the drawing holds still until the creatures are here
      if (loose) become(false);
      run++; frames = [REST]; ended = true; head = 0; rate = 0; way = 1; hurry = false; then = 0; live = false;
      say('Getting the shapes ready.');
      gather();
      return label();
    }
    if (mode === 'loose' || loose) become(mode === 'loose');
    frames = from ? [...frames.slice(0, Math.floor(head) + 1), from] : [REST];
    run++; ended = false; head = 0; rate = 0; way = 1; hurry = false; then = 0; live = mode === 'touch'; goal = from ?? REST; if (live) playing = true;
    worker.postMessage({ run, params, live, from, last: LENGTH[params.drive], want: 12 });
    reach();
    label();
  }
  const reach = () => { if (live) worker.postMessage({ fingers: [...fingers].map(([id, [x, y]]) => ({ id, x, y })) }); };
  function letGo() { // from here on it plays its saved moments
    if (!live) return;
    live = false; run++;
    if (goal !== REST) frames.push(save(at));
    head = frames.length - 1;
  }
  // Plays back to the drawing quickly, then sets off again.
  function renew() {
    if (!art) return;
    letGo();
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
    if (loose) {
      const { crowd } = herd, x = new Float32Array(crowd.x.length), y = x.slice(), px = new Float32Array(crowd.rims.cell.length), py = px.slice();
      for (let k = 0; k < x.length; k++) [x[k], y[k]] = unpack(mesh[k * 2] / unit, mesh[k * 2 + 1] / unit, height);
      outlines(crowd, x, y, px, py);
      return areasOf(crowd, px, py);
    }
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
    if (live) return chase(now, dt);
    if (waiting) { pose(); return view.draw(at); }
    const speed = 10 * 4 ** (Number($('speed').value) * 2 - 1), room = way > 0 ? (ended ? last - head : Infinity) : head;
    let pace = !playing || now < hush ? 0 : way * Math.min(speed * (hurry ? 6 : way < 0 ? 1.5 : 1), room * (hurry ? 6 : 1.6) + (hurry ? 3 : 0.4));
    if (way > 0 && !ended) pace = Math.min(pace, Math.max(0, last - 1 - head) * 5); // on a slow device it eases off rather than stutters
    rate += (pace - rate) * Math.min(1, dt * (hurry ? 12 : 5));
    if (playing && now >= hush) head = Math.max(0, head + rate * dt);
    if (!ended && head > last - 1) head = Math.max(0, last - 1);
    if (playing && way > 0 && ended && head >= last - 0.02) { head = last; if (!then) then = now + 500; else if (now > then) { then = 0; way = -1; rate = 0; label(); } } else if (way > 0) then = 0;
    if (way < 0 && head <= 0.02) { begin(); hush = now + 1100; }
    if (!ended && way > 0) worker.postMessage({ want: Math.ceil(head) + 12 });
    pose();
    show(now);
  }
  function chase(now, dt) {
    const by = (1 - Math.exp(-dt * 50)) / 65535, stay = 1 - by * 65535;
    for (let k = 0; k < at.length; k++) at[k] = at[k] * stay + goal[k] * by;
    if (goal !== frames.at(-1) && now - kept > 100) {
      kept = now;
      frames.push(goal);
      if (frames.length > MOST) frames = frames.filter((_, i) => !(i & 1));
    }
    show(now);
  }
  function show(now) {
    (loose ? herd.view : view).draw(at);
    if (now - told < 300) return;
    told = now;
    const sizes = areas(at, 1), off = (loose ? drift(first, sizes, herd.crowd.bodies.map((b) => herd.still && b.void)) : Math.max(...sizes.map((v, u) => Math.abs(v / first[u] - 1)))) * 100;
    say((live ? goal === REST : head < 0.05) ? 'The drawing as it was made.' : `${live ? 'In your hands' : way < 0 ? 'Rewinding' : loose ? 'Crawling' : 'Flowing'}. Every shape keeps its area, ${loose ? 'on average ' : ''}within ${Math.max(0.01, off).toFixed(2)}%.`);
    canvas.dataset.head = head.toFixed(2);
    canvas.dataset.off = off;
  }

  function label() { $('motion-back').textContent = mode === 'touch' ? 'Rewind' : way > 0 ? 'Reverse' : 'Forward'; $('motion-play').textContent = playing ? 'Pause' : 'Play'; }
  function choices() {
    for (const b of $('motion-modes').children) b.setAttribute('aria-pressed', b.value === mode);
    $('motion-about').textContent = ABOUT[mode];
    $('memory').checked = params.memory;
    for (const k of ['thick', 'tension', 'push']) $(k).value = params[k];
    $('alone').hidden = mode !== 'loose';
    $('still-row').hidden = !hasGround;
    for (const k of ['still', 'outline']) $(k).checked = Boolean(params[k]);
    $('matter').hidden = mode === 'swirl'; // currents do not feel what a shape is made of
    const touch = mode === 'touch';
    $('motion-play').hidden = $('motion-fresh').hidden = $('pace').hidden = touch;
    $('push-name').textContent = touch ? 'Finger size' : 'Push';
    $('motion-touch').setAttribute('aria-pressed', touch);
    canvas.classList.toggle('touch', touch);
    canvas.tabIndex = touch ? 0 : -1;
    canvas.setAttribute('role', touch ? 'application' : 'img');
    canvas.setAttribute('aria-label', touch ? 'The drawing. Move a finger across it, or press the arrow keys.' : 'The drawing in motion');
    if (touch) hint('Move your finger across the drawing.'); else { other = mode; hint(''); }
  }

  function choose(next) {
    if (next === mode && live) return;
    if (next !== 'touch') letGo();
    mode = next;
    Object.assign(params, KINDS[mode]);
    choices();
    if (mode !== 'touch' || loose) renew(); else if (art) begin(head > 0.05 ? save(at) : undefined);
  }
  $('motion-touch').onclick = () => choose(mode === 'touch' ? other : 'touch');
  for (const b of $('motion-modes').children) b.onclick = () => choose(b.value);
  $('still').onchange = () => { params.still = $('still').checked; renew(); };
  // The pictures change while the creatures go on.
  $('outline').onchange = () => { params.outline = $('outline').checked; if (loose && herd.still === params.still) gather(); else renew(); };
  $('memory').onchange = () => { params.memory = $('memory').checked; worker.postMessage({ params }); if (ended) renew(); };
  for (const k of ['thick', 'tension', 'push']) $(k).oninput = () => { params[k] = Number($(k).value); worker.postMessage({ params }); };
  $('motion-play').onclick = () => { playing = !playing; label(); };
  $('motion-back').onclick = () => { if (mode === 'touch') return renew(); way = -way; hurry = false; then = 0; playing = true; label(); };
  $('motion-fresh').onclick = renew;
  // Touching a drawing that is still rewinding takes hold of it there and then.
  const place = (e) => { const b = canvas.getBoundingClientRect(), on = (v) => Math.min(1, Math.max(0, v)); return [on((e.clientX - b.left) / b.width), on((e.clientY - b.top) / b.height) * T]; };
  const press = (id, spot) => { fingers.set(id, spot); if (live) reach(); else if (!loose) begin(save(at)); };
  const lift = (id) => { if (fingers.delete(id)) reach(); };
  canvas.addEventListener('touchstart', (e) => { if (mode === 'touch') e.preventDefault(); }, { passive: false }); // no magnifier, and no swipe back from the edge
  canvas.addEventListener('pointerdown', (e) => { if (mode !== 'touch' || !art || e.button) return; canvas.setPointerCapture(e.pointerId); hint(''); press(e.pointerId, place(e)); });
  canvas.addEventListener('pointermove', (e) => { if (fingers.has(e.pointerId)) { fingers.set(e.pointerId, place(e)); reach(); } });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(type, (e) => lift(e.pointerId));
  let nudged = [0.5, T / 2], rest = 0;
  canvas.addEventListener('keydown', (e) => {
    const by = { ArrowLeft: [-0.05, 0], ArrowRight: [0.05, 0], ArrowUp: [0, -0.05], ArrowDown: [0, 0.05] }[e.key];
    if (mode !== 'touch' || !art || !by) return;
    e.preventDefault();
    if (!fingers.has('keys')) press('keys', nudged);
    nudged = [Math.min(1, Math.max(0, nudged[0] + by[0])), Math.min(T, Math.max(0, nudged[1] + by[1]))];
    fingers.set('keys', nudged); reach();
    clearTimeout(rest); rest = setTimeout(() => lift('keys'), 400);
  });
  choices();
  label();
  say('Setting the drawing in motion.');
  try {
    view = makeView(canvas, height);
    if (!view) throw new Error('No WebGL 2');
    canvas.addEventListener('webglcontextlost', lost);
    worker = new Worker('/motion-worker.js', { type: 'module' });
    worker.onerror = fail;
    worker.onmessage = ({ data }) => {
      if (data.ready) prepare(data.ready).catch(fail);
      else if (data.herd) meet(data.herd).catch(fail);
      else if (data.run === run && data.live) { goal = data.home ? REST : data.frame; if (data.home) { frames = [REST]; kept = 0; } }
      else if (data.run === run) { frames.push(data.frame); ended = data.end; }
    };
    worker.postMessage({ turns });
  } catch (error) { setTimeout(() => fail(error)); }
  return { close };
}
