// Prepares a drawing for motion and works out its moments, one after another, away from the page.
import { renderDrawing } from './lib/drawing.js';
import { Flow } from './lib/flow.js';
import { growAll } from './lib/rules.js';
import { heavyLines, makeScene } from './lib/scene.js';

let scene = null, flow = null, run = 0, made = 0, want = 0, last = 0, busy = false;
function work() {
  busy = false;
  if (!flow || made >= want || made >= last || flow.tired) return;
  flow.step(0.1); made++;
  const frame = new Uint16Array(flow.x.length * 2);
  for (let k = 0; k < flow.x.length; k++) { frame[k * 2] = flow.x[k] * 65535 + 0.5; frame[k * 2 + 1] = (flow.y[k] / flow.T) * 65535 + 0.5; }
  postMessage({ run, frame, end: flow.tired || made >= last }, [frame.buffer]);
  next();
}
const next = () => { if (!busy) { busy = true; setTimeout(work); } }; // lets new settings in between moments
onmessage = ({ data }) => {
  if (data.turns) {
    const state = growAll(data.turns);
    scene = makeScene(state.territories);
    const { clean, segments } = heavyLines(renderDrawing(data.turns, 'm', state), scene);
    postMessage({ ready: { svg: clean, segments, units: scene.units, rims: scene.rims } });
  }
  if (data.run) { flow = new Flow(scene, data.params); run = data.run; made = 0; want = 0; last = data.last; }
  if (data.params && flow) Object.assign(flow.p, data.params);
  if (data.want) want = data.want;
  next();
};
