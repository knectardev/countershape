import { SIZE, expand, isClosed, shapePath } from './geometry.js';
import { PENS, PIGMENTS, describe, seatOf } from './rules.js';

const escape = (text) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// One <g> per turn. The data attributes and title carry the author into the image itself.
export function renderTurn(turn, scope = 'c') {
  const { shape, fn, n } = turn;
  const pen = PENS[seatOf(n)];
  const copies = expand(shape, fn);
  let defs = '', attrs = `fill="none" stroke="${pen}" stroke-width="${fn.type === 'loop' ? 2 : 3}"`;
  if (fn.type === 'color') {
    const ink = PIGMENTS[fn.pigment];
    const closed = isClosed(shape.type);
    if (fn.style === 'heavy' || !closed) {
      const dash = fn.style === 'hatch' ? ' stroke-dasharray="4 10" stroke-linecap="butt"' : '';
      attrs = `fill="none" stroke="${ink}" stroke-width="${fn.style === 'flood' ? 44 : 18}"${dash}`;
    } else if (fn.style === 'flood') {
      attrs = `fill="${ink}" stroke="none"`;
    } else {
      const id = `${scope}-hatch-${n}`;
      defs = `<defs><pattern id="${id}" width="12" height="12" patternUnits="userSpaceOnUse" patternTransform="rotate(${(shape.a + 45) % 360})"><path d="M0 6H12" stroke="${ink}" stroke-width="3.5"/></pattern></defs>`;
      attrs = `fill="url(#${id})" stroke="${ink}" stroke-width="3"`;
    }
    attrs += ' style="mix-blend-mode:multiply"';
  }
  const paths = copies.map((c) => `<path d="${shapePath(c)}"/>`).join('');
  const title = turn.author ? `<title>Turn ${n} by ${escape(turn.author.name)}: ${escape(describe(turn))}</title>` : '';
  const who = turn.author ? ` data-author="${escape(turn.author.name)}" data-player="${turn.author.id}"` : '';
  return `<g data-turn="${n}"${who} stroke-linejoin="round" stroke-linecap="round" ${attrs}>${title}${defs}${paths}</g>`;
}

export const renderSvg = (turns, scope = 'c') =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SIZE} ${SIZE}" width="${SIZE}" height="${SIZE}">` +
  `<rect width="${SIZE}" height="${SIZE}" fill="#fdfdfb"/>\n${turns.map((t) => renderTurn(t, scope)).join('\n')}\n</svg>\n`;
