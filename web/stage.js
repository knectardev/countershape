// Keeps an SVG group in step with a drawing and animates new growth along the line that made it.
import { BOXES, groundColor } from './lib/color.js';
import { casts, layer, stack } from './lib/drawing.js';
import { dist, heightOf, loops } from './lib/field.js';
import { sheet } from './lib/render.js';
import { fillerOf, linesOf, smears, turnAt } from './lib/rules.js';

const calm = matchMedia('(prefers-reduced-motion: reduce)');
export const still = () => calm.matches;
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const frame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r)));

// A stage without a page of its own puts a see-through canvas exactly over the drawing with `lay`. Otherwise the canvas fills whatever holds the drawing.
export const volumeKey = (t, turns) => JSON.stringify([t.n,linesOf(turnAt(turns,t.by))[t.i]?.points,t.void])
export function makeStage(parent, scope, lay) {
  const shown = new Map();
  const waiting = new Set();
  let hurried = false;
  const signature = ([first], t, opener, filler) => JSON.stringify([first.box, first.background, linesOf(opener)[t.i], t.seed, t.habit, t.patternReach, opener.author?.id, opener.author?.name, filler?.fill, filler?.texture, filler?.author?.id, filler?.author?.name, t.been]);

  function show(turns, territories) {
    const list = stack(territories), keep = new Set(list.map((t) => t.n));
    for (const [n, { node }] of shown) if (!keep.has(n)) { node.remove(); shown.delete(n); }
    let last = null;
    for (const t of list) {
      const cast = casts(t, turns, list), mark = String(cast) + signature(turns, t, turnAt(turns, t.by), fillerOf(t, turns));
      let entry = shown.get(t.n);
      if (entry?.mark !== mark) {
        entry?.node.remove();
        parent.insertAdjacentHTML('beforeend', layer(t, turns, scope, cast));
        shown.set(t.n, entry = { mark, node: parent.lastElementChild });
      }
      if (last ? last.nextElementSibling !== entry.node : parent.firstElementChild !== entry.node) { if (last) last.after(entry.node); else parent.prepend(entry.node); }
      if (scope==='game') { entry.volumeKey=volumeKey(t,turns); entry.territory=t; entry.turns=turns }
      last = entry.node;
    }
    if(scope==='game') parent.refreshVolume?.()
  }

  // Uncovers a piece from the start of its line to the tip.
  async function reveal(node, t, pace = 1, wide = 20) {
    if (still() || hurried || !node) return;
    const line = t.line.filter((_, i) => i % 3 === 0 || i === t.line.length - 1);
    let far = wide;
    for (const loop of loops(t.D ?? t.phi, 0.5, 30)) for (let i = 0; i < loop.length; i += 6) far = Math.max(far, Math.min(...line.map((p) => dist(p, loop[i]))));
    const id = `${scope}m${t.n}`, time = Math.round((700 + Math.min(900, t.line.length * 14)) * pace);
    parent.insertAdjacentHTML('beforeend', `<mask id="${id}" maskUnits="userSpaceOnUse" x="-60" y="-60" width="1120" height="${heightOf(t.phi) + 120}"><path pathLength="1" d="M${line.map((p) => p.map(Math.round).join(' ')).join('L')}" style="--w:${Math.ceil(far * 2 + 16)}px;--t:${time}ms" class="spread"/></mask>`);
    const mask = parent.lastElementChild;
    node.setAttribute('mask', `url(#${id})`);
    let wake;
    await Promise.race([sleep(time), new Promise((r) => { waiting.add(wake = r); })]);
    waiting.delete(wake);
    node.removeAttribute('mask');
    mask.remove();
  }

  // Plays turn `n`: its lines grow one after another, then their filling spreads in all of them together.
  // Edition 2 filled the territory before it first. A turn that smears needs the shapes as they were `before` it.
  async function play(turns, territories, n, before = territories) {
    const action = turns.find(t => t.n === n)?.line;
    if (action?.move || action?.edit) return show(turns.filter(t => t.n <= n), territories);
    if (smears(turns.find((t) => t.n === n))) return drag(turns, territories, n, before);
    const now = turns.filter((t) => t.n <= n), turn = now.at(-1), own = turn.v > 2, upTo = (k) => territories.filter((t) => t.by <= k), pieces = territories.filter((t) => t.by === n), pace = 1 / Math.sqrt(pieces.length || 1);
    const grow = async (list) => { for (const [i, t] of pieces.entries()) { show(list, [...upTo(n - 1), ...pieces.slice(0, i + 1)]); await reveal(shown.get(t.n)?.node, t, pace); } };
    const spread = async (k) => { show(now, upTo(k)); await Promise.all(territories.filter((t) => t.by === k).map((t) => reveal(shown.get(t.n)?.node.querySelectorAll(':scope > g:not([data-shadow])')[1], t, 1, t.pen ? t.deep : 20))); };
    if (own) await grow([...now.slice(0, -1), { ...turn, fill: null }]);
    if (turn.fill) await spread(own ? n : n - 1);
    if (!own && turn.line) await grow(now);
  }
  // Smears the drawing in front of the player, as the finger did.
  async function drag(turns, territories, n, before) {
    const now = turns.filter((t) => t.n <= n), was = now.slice(0, -1);
    if (still() || hurried) return show(now, territories);
    show(was, before);
    const canvas = Object.assign(document.createElement('canvas'), { className: 'motion wet' });
    if (lay) lay(canvas, heightOf(before[0].phi)); else parent.closest('svg').after(canvas);
    let view = null;
    try {
      const { makeSmear } = await import('./smear-view.js');
      if (!hurried && parent.isConnected) view = await makeSmear(canvas, wetPaint(was, before));
      canvas.classList.toggle('on', Boolean(view));
      await view?.play(linesOf(now.at(-1)), () => hurried || !parent.isConnected);
    } catch { /* the smear then appears at once */ }
    if (parent.isConnected) show(now, territories);
    await frame();
    view?.close();
    canvas.remove();
  }
  // Ends the growth under way at once. Until it is called with false, new growth appears without waiting.
  const hurry = (on = true) => { hurried = on; for (const wake of waiting) wake(); };
  // The drawing as standalone markup, taken from what is on the page already.
  const svg = (turns, territories) => { show(turns, territories); return [...parent.children].map((node) => new XMLSerializer().serializeToString(node)).join(''); };
  // What the live smear needs to know of a drawing.
  const wetPaint = (turns, territories) => { const height = heightOf(territories[0].phi); return { svg: sheet(turns[0].box, svg(turns, territories).replaceAll(' xmlns="http://www.w3.org/2000/svg"', ''), lay ? 'none' : groundColor(turns[0]), height), territories, height, dark: BOXES[turns[0].box].dark, clear: Boolean(lay) }; };
  return { shown, show, play, hurry, svg, wetPaint, clear: () => { shown.clear(); parent.replaceChildren(); } };
}

export function translation(t){
  const pos=[0,0]
  for(const line of t?.drags??[])if(line.move){
    const [a,b]=line.points
    for(let k=0;k<2;k++)pos[k]+=b[k]-a[k]
  }
  return pos
}
