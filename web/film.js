// Makes a video of a drawing on this device: how it grew, its shapes in motion, or both. Every frame is drawn in turn, so a slow device takes longer but drops nothing.
import { BOXES, groundColor } from './lib/color.js';
import { dist, loops } from './lib/field.js';
import { downFor } from './lib/flow.js';
import { mp4 } from './lib/mp4.js';
import { drawnIn, fillerOf, linesOf, pageOf, smears } from './lib/rules.js';
import { makeCrowdView } from './crowd-view.js';
import { herdPictures, herdRest, pose, sheetRest } from './moments.js';
import { makeView } from './motion-view.js';
import { makeSmear, paintOf } from './smear-view.js';
import { makeStage } from './stage.js';

// What Instagram takes: H.264 in an MP4 file, at least 30 frames a second and 720 pixels wide.
export const SHAPES = { reel: [1080, 1920], post: [1080, 1350] };
const FPS = 30, RATE = 10e6, CODECS = ['avc1.640028', 'avc1.4d0028', 'avc1.42e028'];
const HOLD = 1100, OPENING = 600, FADE = 400, GAP = 120, GROWTH = 16000; // in milliseconds. A long drawing grows faster, so that all of it fits in GROWTH
const MOMENTS = 60, OUT = 6500, BACK = 4300, TURN = 300;

const settings = (codec, [width, height]) => ({ codec, width, height, bitrate: RATE, framerate: FPS, avc: { format: 'avc' } });
// The settings that this browser can make a video with, or null.
export async function canFilm() {
  if (!globalThis.VideoEncoder || !globalThis.VideoFrame) return null;
  for (const codec of CODECS) if ((await VideoEncoder.isConfigSupported(settings(codec, SHAPES.reel)).catch(() => null))?.supported) return codec;
  return null;
}

const soon = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const smooth = (t) => t * t * (3 - 2 * t);
// Sets off and arrives gently, with an even pace on the way.
const glide = (t, r = 0.25) => (t < r ? (t * t) / (2 * r) : t > 1 - r ? 1 - r - ((1 - t) ** 2) / (2 * r) : t - r / 2) / (1 - r);
const stopped = () => new DOMException('Stopped', 'AbortError');

// Takes frames one at a time and gives the finished file.
function makeRecorder(codec, size, signal) {
  const frames = [];
  let config = null, problem = null, count = 0, quiet = 0; // how long the encoder has kept us waiting. Time asleep does not count
  const encoder = new VideoEncoder({
    output(chunk, extra) {
      quiet = 0;
      if (extra?.decoderConfig?.description) config ??= extra.decoderConfig;
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      frames.push({ data, key: chunk.type === 'key', at: Math.round((chunk.timestamp * FPS) / 1e6) });
    },
    error(e) { problem = e; },
  });
  encoder.configure(settings(codec, size));
  const check = () => {
    if (signal.aborted) throw stopped();
    if (problem) throw problem;
    if (quiet > 20000) throw new Error('The encoder does not answer');
  };
  return {
    async add(canvas) {
      while (encoder.encodeQueueSize > 6) { check(); await soon(4); quiet += 4; }
      check();
      const frame = new VideoFrame(canvas, { timestamp: Math.round((count * 1e6) / FPS), duration: Math.round(1e6 / FPS), alpha: 'discard' });
      encoder.encode(frame, { keyFrame: count % (2 * FPS) === 0 });
      frame.close();
      count++;
    },
    async finish() {
      let done = false;
      const flushed = encoder.flush().then(() => { done = true; }, (e) => { problem ??= e; });
      while (!done) { check(); await Promise.race([flushed, soon(200)]); quiet += 200; }
      check();
      if (!config || frames.length !== count) throw new Error('The encoder left out frames');
      const d = config.description, avcC = ArrayBuffer.isView(d) ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength) : new Uint8Array(d);
      return new Blob(mp4({ width: size[0], height: size[1], fps: FPS, avcC: avcC.slice(), color: config.colorSpace, frames }), { type: 'video/mp4' });
    },
    close() { if (encoder.state !== 'closed') encoder.close(); },
  };
}

// Works out the motion in the background while the first part of the video is made.
function startMotion(turns, { mode, params }) {
  const worker = new Worker('/motion-worker.js', { type: 'module' }), free = mode === 'loose', height = pageOf(turns);
  const result = new Promise((resolve, reject) => {
    const frames = [];
    let art = null, herd = null;
    const go = () => worker.postMessage({ run: 1, params, live: false, last: MOMENTS, want: MOMENTS });
    worker.onerror = (e) => reject(e.error ?? new Error(e.message));
    worker.onmessage = ({ data }) => {
      if (data.ready) { art = data.ready; if (free) worker.postMessage({ herd: { still: params.still, outline: params.outline, key: 'film' } }); else go(); }
      else if (data.herd) { herd = data.herd; go(); }
      else if (data.run) { frames.push(data.frame); if (data.end) resolve({ art, herd, frames: [herd ? herdRest(herd.crowd, height) : sheetRest(downFor(height).QY), ...frames] }); }
    };
    worker.postMessage({ turns });
  });
  result.catch(() => {}); // it is heard where the motion is needed
  return { result, close: () => worker.terminate() };
}

// `turns` and the `states` after each of them are the drawing, `show` is 'both', 'grow' or 'move', and `motion` is the kind of motion with its settings.
export async function makeFilm({ volume, mode, independent, seconds, turns: all, states, shape, show, motion, onProgress, signal }) {
  const codec = await canFilm(), size = SHAPES[shape], [W, H] = size, turns = drawnIn(all), height = pageOf(turns), ground = groundColor(turns[0]);
  if (!codec) throw new Error('No H.264');
  if(volume){
    const scene=await volume(size,mode,independent)
    let recorder
    try{
      recorder=makeRecorder(codec,size,signal)
      const frames=FPS*seconds
      for(let j=0;j<frames;j++){
        if(signal.aborted)throw stopped()
        await recorder.add(scene.render(j/FPS,j/frames))
        if(j%3===0){onProgress((j+1)/frames);await soon()}
      }
      return await recorder.finish()
    }finally{recorder?.close();scene.dispose()}
  }
  const wide = Math.min(W, Math.floor((H * 1000) / height)), high = Math.round((wide * height) / 1000), left = (W - wide) >> 1, top = (H - high) >> 1, scale = wide / 1000;
  const canvas = Object.assign(document.createElement('canvas'), { width: W, height: H }), pen = canvas.getContext('2d', { alpha: false });
  const veil = Object.assign(document.createElement('canvas'), { width: wide, height: high }), brush = veil.getContext('2d');
  const stage = makeStage(document.createElementNS('http://www.w3.org/2000/svg', 'g'), 'v'), final = states[turns.at(-1).n].territories;
  const open = new Set(), keep = (thing) => { open.add(thing); return thing; }, drop = (thing) => { if (open.delete(thing)) thing.close(); };
  const clear = () => { pen.globalAlpha = 1; pen.fillStyle = ground; pen.fillRect(0, 0, W, H); };
  const lay = (picture) => pen.drawImage(picture, left, top);
  const paint = (list, territories) => paintOf(stage.wetPaint(list, territories).svg, wide, high, height);

  let last = null; // the picture of the drawing so far
  const settle = (picture) => { if (last && last !== picture) last.width = last.height = 0; last = picture; };

  // Each part takes `ms` and is opened just before it plays. It then gives a function that draws it at any point from 0 to 1.
  const hold = (ms) => ({ ms, open: () => () => { clear(); if (last) lay(last); } });
  // Uncovers what is new along the lines that made it.
  const uncover = (ms, list, territories, pieces) => ({ ms, async open() {
    const before = last, after = await paint(list, territories);
    const ways = pieces.map(({ t, least }) => {
      const line = t.line.filter((_, i) => i % 3 === 0 || i === t.line.length - 1);
      let far = least, long = 0;
      for (const loop of loops(t.D ?? t.phi, 0.5, 30)) for (let i = 0; i < loop.length; i += 6) far = Math.max(far, Math.min(...line.map((p) => dist(p, loop[i]))));
      line.forEach((p, i) => { if (i) long += dist(p, line[i - 1]); });
      return { line, wide: far * 2 + 16, long };
    });
    return (s) => {
      clear();
      if (before) lay(before);
      if (s >= 1) { lay(after); settle(after); return; }
      brush.setTransform(1, 0, 0, 1, 0, 0); brush.globalCompositeOperation = 'source-over'; brush.clearRect(0, 0, wide, high);
      brush.setTransform(scale, 0, 0, scale, 0, 0); brush.lineCap = brush.lineJoin = 'round';
      const far = smooth(s), spread = s < 0.3 ? 0.6 * smooth(s / 0.3) : 0.6 + 0.4 * smooth((s - 0.3) / 0.7);
      for (const { line, wide: w, long } of ways) {
        brush.beginPath(); brush.arc(...line[0], (w * spread) / 2, 0, 7); brush.fill();
        if (!long) continue;
        brush.setLineDash([Math.max(0.1, long * far), long * 2]); brush.lineWidth = w * spread;
        brush.beginPath(); line.forEach((p, i) => brush[i ? 'lineTo' : 'moveTo'](...p)); brush.stroke();
      }
      brush.setTransform(1, 0, 0, 1, 0, 0); brush.globalCompositeOperation = 'source-in'; brush.drawImage(after, 0, 0);
      lay(veil);
    };
  } });
  // Drags the drawing the way the finger went.
  const smear = (turn, list, territories, was) => {
    const lines = linesOf(turn);
    return { ms: 1200 * Math.sqrt(lines.length), async open() {
      const sheet = document.createElement('canvas'), view = await makeSmear(sheet, { ...stage.wetPaint(list.slice(0, -1), was), size: wide }), after = await paint(list, territories);
      if (!view) throw new Error('No WebGL 2');
      keep(view);
      const run = view.script(lines);
      return (s) => { clear(); if (s < 1) { run.to(s * run.time); return lay(sheet); } lay(after); settle(after); drop(view); };
    } };
  };

  // The turns one after another, in the same steps as on the page.
  function growth() {
    const parts = [];
    for (const turn of turns) {
      const { territories } = states[turn.n], list = turns.filter((t) => t.n <= turn.n), before = list.slice(0, -1), own = turn.v > 2;
      if (turn.line?.move || turn.line?.edit) {
        parts.push({ ms: GAP, async open() {
          const after = await paint(list, territories);
          return () => { clear(); lay(after); settle(after); };
        } });
        continue;
      }
      if (smears(turn)) { parts.push(smear(turn, list, territories, states[turn.n - 1].territories), hold(GAP)); continue; }
      const upTo = (k) => territories.filter((t) => t.by <= k), by = (k) => territories.filter((t) => t.by === k), pieces = by(turn.n), pace = 1 / Math.sqrt(pieces.length || 1);
      const time = (list) => Math.max(...list.map((t) => 700 + Math.min(900, t.line.length * 14)));
      const grow = (turns) => pieces.forEach((t, i) => parts.push(uncover(time([t]) * pace, turns, [...upTo(turn.n - 1), ...pieces.slice(0, i + 1)], [{ t, least: 20 }])));
      const fill = (k) => { const filled = by(k).filter((t) => fillerOf(t, list)?.fill); if (filled.length) parts.push(uncover(time(filled), list, upTo(k), filled.map((t) => ({ t, get least() { return t.pen ? t.deep : 20; } })))); };
      if (own) grow([...before, { ...turn, fill: null }]);
      if (turn.fill) fill(own ? turn.n : turn.n - 1);
      if (!own && turn.line) grow(list);
      parts.push(hold(GAP));
    }
    const sum = parts.reduce((ms, p) => ms + p.ms, 0), quick = Math.min(1, GROWTH / sum);
    for (const part of parts) part.ms *= quick;
    return parts;
  }

  // Away from the drawing and back to it, exactly.
  function moving(work) {
    let view = null, sheet = null, at = null, frames = null, creatures = false;
    const part = (ms, head) => ({ ms, async open() {
      if (!view) {
        const { art, herd, frames: made } = await Promise.race([work.result, new Promise((_, no) => signal.addEventListener('abort', () => no(stopped()), { once: true }))]);
        sheet = document.createElement('canvas');
        view = herd ? makeCrowdView(sheet, height, wide) : makeView(sheet, height, false, wide);
        if (!view) throw new Error('No WebGL 2');
        keep(view);
        const by = Math.min(2 * scale, view.limit / Math.max(1000, height)); // twice as sharp as the video, for where it is stretched
        const pictures = herd ? await herdPictures(herd.looks, by, view.limit, () => signal.aborted) : [{ sheet: await paintOf(art.svg, Math.round(1000 * by), Math.round(height * by), height) }];
        if (!pictures) throw stopped();
        if (herd) view.load(herd.crowd, herd.looks, pictures); else view.load(pictures[0].sheet, art.segments, BOXES[turns[0].box].dark);
        for (const { sheet: flat } of pictures) flat.width = flat.height = 0;
        creatures = !!herd; frames = made; at = new Float32Array(made[0].length);
      }
      return (s) => { clear(); pose(frames, head(s) * (frames.length - 1), at, creatures); view.draw(at); lay(sheet); };
    } });
    return [part(OUT, (s) => glide(s)), part(TURN, () => 1), part(BACK, (s) => 1 - glide(s))];
  }

  const whole = { ms: OPENING, async open() { settle(await paint(turns, final)); return () => { clear(); lay(last); }; } }; // the first frame is what the video looks like in a list
  const fade = { ms: FADE, open: () => (s) => { clear(); if (s < 1) { pen.globalAlpha = 1 - smooth(s); lay(last); pen.globalAlpha = 1; } else settle(null); } };
  const work = show !== 'grow' && keep(startMotion(turns, motion)), recorder = keep(makeRecorder(codec, size, signal));
  try {
    const parts = [whole, ...(show !== 'move' ? [fade, ...growth(), hold(HOLD)] : []), ...(work ? [...moving(work), hold(HOLD)] : [])];
    const total = parts.reduce((ms, p) => ms + p.ms, 0);
    let past = 0, count = 0, seen = performance.now();
    for (const part of parts) {
      const draw = await part.open(), end = past + part.ms;
      if (signal.aborted) throw stopped();
      const until = Math.max(count + 1, Math.round((end * FPS) / 1000)), from = count;
      while (count < until) {
        count++;
        draw((count - from) / (until - from));
        await recorder.add(canvas);
        if (performance.now() - seen > 60) { onProgress(Math.min(1, count / FPS / (total / 1000))); await soon(); seen = performance.now(); }
      }
      past = end;
    }
    return await recorder.finish();
  } finally {
    for (const thing of [...open]) drop(thing);
    settle(null);
    canvas.width = canvas.height = veil.width = veil.height = 0;
  }
}
