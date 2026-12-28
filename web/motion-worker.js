// Prepares a drawing for motion and works out its moments, one after another, away from the page.
import { renderDrawing } from './lib/drawing.js';
import { Crowd, arrange, makeCrowd, spotOn } from './lib/crowd.js';
import { Flow } from './lib/flow.js';
import { portraits } from './lib/portrait.js';
import { growAll } from './lib/rules.js';
import { heavyLines, makeScene } from './lib/scene.js';

let turns = null, state = null, herd = null; // the shapes as creatures of their own, once they are asked for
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
  const frame = flow.frame?.() ?? new Uint16Array(flow.x.length * 2);
  if (!flow.frame) for (let k = 0; k < flow.x.length; k++) { frame[k * 2] = flow.x[k] * 65535 + 0.5; frame[k * 2 + 1] = (flow.y[k] / flow.T) * 65535 + 0.5; }
  postMessage({ run, frame, ...more }, [frame.buffer]);
}
const next = (wait = 0) => { if (!busy) { busy = true; setTimeout(work, wait); } }; // lets new settings in between moments
onmessage = ({ data }) => {
  if (data.turns) {
    turns = data.turns; state = growAll(turns);
    scene = makeScene(state.territories);
    const { clean, segments } = heavyLines(renderDrawing(data.turns, 'm', state), scene);
    postMessage({ ready: { svg: clean, segments, units: scene.units, rims: scene.rims } });
  }
  if (data.herd) {
    const { still, outline } = data.herd;
    if (herd?.still !== still) { const list = arrange(state.territories, still); herd = { still, list, crowd: makeCrowd(list) }; }
    const { crowd, list } = herd, looks = portraits(list, turns, outline);
    looks.units.forEach((unit, u) => { unit.dots = unit.dots.map((d) => ({ ...d, on: spotOn(crowd, u, d.x, d.y) })).filter((d) => d.on); });
    const { x, y, mass, corners, rims, height } = crowd, bodies = crowd.bodies.map(({ u, void: ground, node0, node1, cell0, cell1, rim0, rim1, cx, cy, mass: sum }) => ({ u, void: ground, node0, node1, cell0, cell1, rim0, rim1, cx, cy, mass: sum }));
    postMessage({ herd: { ...data.herd, looks, crowd: { x, y, mass, corners, rims, height, bodies } } });
  }
  if (data.run) { flow = data.params.drive === 'loose' ? new Crowd(herd.crowd, data.params) : new Flow(scene, data.params); run = data.run; made = 0; want = 0; last = data.last; live = data.live; fingers = []; if (data.from) flow.set(data.from); }
  if (data.params && flow) Object.assign(flow.p, data.params);
  if (data.fingers) fingers = data.fingers;
  if (data.want) want = data.want;
  next();
};
