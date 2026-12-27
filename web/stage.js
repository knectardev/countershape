// Keeps an SVG group in step with a drawing and animates new growth along the line that made it.
import { layer, stack } from './lib/drawing.js';
import { dist, loops } from './lib/field.js';
import { fillerOf } from './lib/rules.js';

const calm = matchMedia('(prefers-reduced-motion: reduce)');
export const still = () => calm.matches;
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const frame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r)));

export function makeStage(parent, scope) {
  const shown = new Map();
  let hurried = false, wake = () => {};
  const signature = ([first], opener, filler) => JSON.stringify([first.box, opener.line, opener.prev, opener.author?.id, opener.author?.name, filler?.fill, filler?.texture, filler?.author?.id, filler?.author?.name]);

  function show(turns, territories) {
    const list = stack(territories), keep = new Set(list.map((t) => t.n));
    for (const [n, { node }] of shown) if (!keep.has(n)) { node.remove(); shown.delete(n); }
    let last = null;
    for (const t of list) {
      const mark = signature(turns, turns[t.n - 1], fillerOf(t, turns));
      let entry = shown.get(t.n);
      if (entry?.mark !== mark) {
        entry?.node.remove();
        parent.insertAdjacentHTML('beforeend', layer(t, turns, scope));
        shown.set(t.n, entry = { mark, node: parent.lastElementChild });
      }
      if (last ? last.nextElementSibling !== entry.node : parent.firstElementChild !== entry.node) { if (last) last.after(entry.node); else parent.prepend(entry.node); }
      last = entry.node;
    }
  }

  // Uncovers a piece from the start of its line to the tip.
  async function reveal(node, t) {
    if (still() || hurried || !node) return;
    const line = t.line.filter((_, i) => i % 3 === 0 || i === t.line.length - 1);
    let far = 20;
    for (const loop of loops(t.D ?? t.phi, 0.5, 30)) for (let i = 0; i < loop.length; i += 6) far = Math.max(far, Math.min(...line.map((p) => dist(p, loop[i]))));
    const id = `${scope}m${t.n}`, time = 700 + Math.min(900, t.line.length * 14);
    parent.insertAdjacentHTML('beforeend', `<mask id="${id}" maskUnits="userSpaceOnUse" x="-60" y="-60" width="1120" height="1120"><path pathLength="1" d="M${line.map((p) => p.map(Math.round).join(' ')).join('L')}" style="--w:${Math.ceil(far * 2 + 16)}px;--t:${time}ms" class="spread"/></mask>`);
    const mask = parent.lastElementChild;
    node.setAttribute('mask', `url(#${id})`);
    await Promise.race([sleep(time), new Promise((r) => { wake = r; })]);
    node.removeAttribute('mask');
    mask.remove();
  }

  // Plays turn `n`: the line grows, then its filling spreads. Edition 2 filled the territory before it first.
  async function play(turns, territories, n) {
    const now = turns.slice(0, n), turn = now.at(-1), own = turn.v > 2;
    const grow = async (list) => { show(list, territories.slice(0, n)); await reveal(shown.get(n)?.node, territories[n - 1]); };
    const spread = async (k) => { show(now, territories.slice(0, k)); await reveal(shown.get(k)?.node.querySelector(':scope > g:nth-of-type(2)'), territories[k - 1]); };
    if (own) await grow([...now.slice(0, -1), { ...turn, fill: null }]);
    if (turn.fill) await spread(own ? n : n - 1);
    if (!own && turn.line) await grow(now);
  }
  // Ends the growth under way at once. Until it is called with false, new growth appears without waiting.
  const hurry = (on = true) => { hurried = on; wake(); };
  return { show, play, hurry, clear: () => { shown.clear(); parent.replaceChildren(); } };
}
