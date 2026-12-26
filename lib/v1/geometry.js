// Shapes live on a 1000 x 1000 canvas: centre (x, y), radius r, angle a in whole degrees.
// Every turn function maps a shape to more shapes, so one path builder draws everything.
export const SIZE = 1000;

export const SHAPES = {
  line: { label: 'Line', noun: 'line', family: 'open' },
  arc: { label: 'Arc', noun: 'arc', family: 'curve' },
  wave: { label: 'Wave', noun: 'wave', family: 'curve' },
  circle: { label: 'Circle', noun: 'circle', family: 'curve' },
  triangle: { label: 'Triangle', noun: 'triangle', family: 'corner', sides: 3 },
  square: { label: 'Square', noun: 'square', family: 'corner', sides: 4 },
  hexagon: { label: 'Hexagon', noun: 'hexagon', family: 'corner', sides: 6 },
  star: { label: 'Star', noun: 'star', family: 'corner' },
};
export const isClosed = (type) => !['line', 'arc', 'wave'].includes(type);

const rad = (deg) => (deg * Math.PI) / 180;
const f = (n) => String(Math.round(n * 10) / 10);

export function polar(x, y, r, deg) {
  return [x + r * Math.cos(rad(deg)), y + r * Math.sin(rad(deg))];
}

export function shapePath({ type, x, y, r, a }) {
  const at = (radius, deg) => polar(x, y, radius, a + deg).map(f).join(' ');
  // A point in the shape's own frame: u runs along the angle, v across it. Both are in radii.
  const local = (u, v) => {
    const c = Math.cos(rad(a)), s = Math.sin(rad(a));
    return `${f(x + r * (u * c - v * s))} ${f(y + r * (u * s + v * c))}`;
  };
  switch (type) {
    case 'line':
      return `M${at(r, 180)}L${at(r, 0)}`;
    case 'arc':
      return `M${at(r, -90)}A${f(r)} ${f(r)} 0 0 1 ${at(r, 90)}`;
    case 'wave':
      return `M${local(-1, 0)}Q${local(-0.75, -0.6)} ${local(-0.5, 0)}T${local(0, 0)}T${local(0.5, 0)}T${local(1, 0)}`;
    case 'circle':
      return `M${at(r, 0)}A${f(r)} ${f(r)} 0 1 1 ${at(r, 180)}A${f(r)} ${f(r)} 0 1 1 ${at(r, 0)}Z`;
    case 'star':
      return `M${Array.from({ length: 10 }, (_, i) => at(i % 2 ? r * 0.42 : r, i * 36)).join('L')}Z`;
    default: {
      const n = SHAPES[type].sides;
      return `M${Array.from({ length: n }, (_, i) => at(r, (i * 360) / n)).join('L')}Z`;
    }
  }
}

// Applies the turn's one function. The drawn shape is always the first item.
export function expand(shape, fn) {
  const make = (count, map) => Array.from({ length: count }, (_, i) => ({ ...shape, ...map(i) }));
  if (fn.type === 'repeat') {
    return make(fn.count, (i) => {
      const [x, y] = polar(shape.x, shape.y, i * fn.gap, fn.dir);
      return { x, y };
    });
  }
  if (fn.type === 'rotate') {
    const dx = shape.x - fn.px, dy = shape.y - fn.py;
    return make(fn.count, (i) => {
      const t = (i * 360) / fn.count, c = Math.cos(rad(t)), s = Math.sin(rad(t));
      return { x: fn.px + dx * c - dy * s, y: fn.py + dx * s + dy * c, a: shape.a + t };
    });
  }
  if (fn.type === 'loop') {
    const out = [];
    let { x, y, r, a } = shape, step = fn.drift;
    for (let i = 0; i < fn.count; i++) {
      out.push({ ...shape, x, y, r, a });
      [x, y] = polar(x, y, step, a);
      r *= fn.scale / 100;
      step *= fn.scale / 100;
      a += fn.twist;
    }
    return out;
  }
  return [{ ...shape }];
}
