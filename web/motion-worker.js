// Prepares a drawing for motion and works out its moments, one after another, away from the page.
import { renderDrawing } from './lib/drawing.js';
import { Flow } from './lib/flow.js';
import { growAll } from './lib/rules.js';
import { heavyLines, makeScene } from './lib/scene.js';

let scene = null, flow = null, run = 0, made = 0, want = 0, last = 0, busy = false;
let live = false, fingers = [], past = 0; // under the fingers a drawing moves as they do, one short moment after another
function work() {
  busy = false;
  if (live) return touch();
  if (!flow || made >= want || made >= last || flow.tired) return;
  flow.step(0.1); made++;
  post({ end: flow.tired || made >= last });
  next();
}
function touch() {
  if (flow.home && !fingers.length) return;
  const now = performance.now(), dt = Math.min(0.04, (now - past) / 1000);
  if (dt < 0.012) return next(4);
  past = now;
  flow.follow(fingers, dt);
  const lifted = !fingers.length, slow = lifted && flow.top < 0.02, home = Boolean(slow && flow.p.memory && flow.settle(dt));
  post({ live: true, home });
  if (!slow || (flow.p.memory && !home)) next();
}
function post(more) {
  const frame = new Uint16Array(flow.x.length * 2);
  for (let k = 0; k < flow.x.length; k++) { frame[k * 2] = flow.x[k] * 65535 + 0.5; frame[k * 2 + 1] = (flow.y[k] / flow.T) * 65535 + 0.5; }
  postMessage({ run, frame, ...more }, [frame.buffer]);
}
const next = (wait = 0) => { if (!busy) { busy = true; setTimeout(work, wait); } }; // lets new settings in between moments
onmessage = ({ data }) => {
  if (data.turns) {
    const state = growAll(data.turns);
    scene = makeScene(state.territories);
    const { clean, segments } = heavyLines(renderDrawing(data.turns, 'm', state), scene);
    postMessage({ ready: { svg: clean, segments, units: scene.units, rims: scene.rims } });
  }
  if (data.run) { flow = new Flow(scene, data.params); run = data.run; made = 0; want = 0; last = data.last; live = data.live; fingers = []; if (data.from) flow.set(data.from); }
  if (data.params && flow) Object.assign(flow.p, data.params);
  if (data.fingers) fingers = data.fingers;
  if (data.want) want = data.want;
  next();
};
