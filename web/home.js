// The front page. It is the first move of a game: a line drawn on it grows at once, and only then it asks who is drawing.
import { BOXES, RULES } from './lib/color.js';
import { SIZE, TALLEST, clamp, curve, dist, length, loops } from './lib/field.js';
import { PATTERNS } from './lib/habits.js';
import { HOUSE, PLAYABLE, PLAYERS, SOLO, VERSION, blank, cleanName, drawnIn, finished, growAll, pageOf, place, seatIn, shapesIn } from './lib/rules.js';
import { everyday } from './lib/tissue.js';
import { makeContours } from './contours.js';
import { asPoints, bringLine } from './line.js';
import { $, and, count, el, houseCode, names, penVar, pressOnly, pressable, progress, readHouse, saved, stored } from './shared.js';
import { makeStage, sleep, still, translation, volumeKey } from './stage.js';

const beside = matchMedia('(min-aspect-ratio: 1/1)'); // the same as in the style sheet: words at the left, drawing at the right
const any = (list) => list[Math.floor(Math.random() * list.length)];
const load = (name, or) => fetch(`/data/${name}.json`).then((r) => r.json()).catch(() => or);

const RULE_ROWS = [
  ['play', 'How you play', { turns: 'Players take turns.', open: 'Anyone draws whenever they like, also twice in a row. Auto always takes turns.' }],
  ['calls', 'Prompts', { 1: 'Each turn suggests something to draw. You can ignore it.', 0: 'No suggestions. Draw what you like.' }],
  ['strokes', 'Pen strokes a turn', { 1: 'One line, or one filled space.', 3: 'Lines and filled spaces, all in one texture and color.', 0: 'Lines and filled spaces, up to 12 a turn.' }],
  ['page', 'Page', { tall: 'Fills a phone screen from edge to edge.', square: 'The same on every screen, with room around it on a phone.' }],
  ['end', 'Ending', { 0: 'Anyone can ask to finish. It ends when everyone who has drawn agrees.' }],
];
const CHOICES = { ...HOUSE, page: { tall: 'Tall', square: 'Square' } };
const inOrder = (set) => Object.entries(set).sort(([a], [b]) => (a === '0') - (b === '0')); // "no limit" comes last

const house = {};
let view = 'line', stage, contours, run = 0, mode = null, busy = false;
let shape = null; // what is on show: { path, box, page }, with its outline in page units
let camera = { x: 0, y: 0, k: 1 }, stroke = null; // the line under the finger, in screen pixels
let mine = null; // the line drawn here, with the pattern and colors it got
let words = { letters: [], rects: [], bar: [] };

// ---------- what is on the page ----------
// The space that the contour lines keep clear: the drawing, every letter of a headline, and the rest of the text.
function paint(pen) {
  for (const b of words.bar) pen.fillRect(...b);
  if (stroke) {
    pen.lineCap = pen.lineJoin = 'round';
    pen.lineWidth = 9;
    pen.beginPath();
    stroke.forEach(([x, y], i) => (i ? pen.lineTo(x, y) : pen.moveTo(x, y)));
    if (stroke.length < 2) pen.lineTo(stroke[0][0] + 0.1, stroke[0][1]);
    pen.stroke();
    return;
  }
  for (const { text, x, y, font } of words.letters) { pen.font = font; pen.fillText(text, x, y); }
  for (const [x, y, wide, high] of words.rects) pen.fillRect(x, y, wide, high);
  if (!shape) return;
  pen.save();
  pen.transform(camera.k, 0, 0, camera.k, camera.x, camera.y);
  pen.beginPath();
  pen.rect(0, 0, SIZE, shape.page);
  pen.clip();
  pen.fill(shape.path);
  pen.restore();
}
function readWords() {
  const letters = [], rects = [], bar = [], range = document.createRange(), pen = document.createElement('canvas').getContext('2d');
  for (const node of document.querySelectorAll('#bar [data-clear], #home [data-letters], #home [data-clear]')) {
    if (!node.checkVisibility()) continue;
    if ('clear' in node.dataset) {
      const b = node.getBoundingClientRect(), by = Number(node.dataset.clear) || 0;
      if (b.width) (node.closest('#bar') ? bar : rects).push([b.left - by, b.top - by, b.width + 2 * by, b.height + 2 * by]);
      continue;
    }
    const style = getComputedStyle(node), font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`, walk = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    pen.font = font;
    const { fontBoundingBoxAscent: up, fontBoundingBoxDescent: down } = pen.measureText('x');
    while (walk.nextNode()) for (let i = 0; i < walk.currentNode.length; i++) {
      const text = walk.currentNode.data[i];
      if (!text.trim()) continue;
      range.setStart(walk.currentNode, i); range.setEnd(walk.currentNode, i + 1);
      const b = range.getBoundingClientRect();
      letters.push({ text, font, x: b.left, y: b.top + (b.height * up) / (up + down) });
    }
  }
  words = { letters, rects, bar };
}
// The part of the screen that the words leave to the drawing.
function room() {
  const { clientWidth: w, clientHeight: h } = $('home'), copy = [...document.querySelectorAll('.say')].find((n) => !n.hidden).getBoundingClientRect(), top = $('bar').offsetHeight;
  return beside.matches ? [Math.min(copy.right + 48, w * 0.62), 28, w - 36, h - 28] : [22, top + 6, w - 22, copy.top - 26];
}
function look(ms) {
  if (shape) {
    const [x0, y0, x1, y1] = room(), [a, b, c, d] = shape.box, k = Math.min((x1 - x0) / (c - a), Math.max(y1 - y0, 1) / (d - b), shape.most ?? 9);
    aim({ k, x: (x0 + x1) / 2 - ((a + c) / 2) * k, y: (y0 + y1) / 2 - ((b + d) / 2) * k }, ms);
    $('art').classList.toggle('small', y1 - y0 < 90); // no room for it on a very low screen
  }
  contours.follow(paint, ms);
}
function aim(to, ms = 0) {
  camera = to;
  $('art').style.transition = ms && !still() ? `transform ${ms}ms cubic-bezier(.3, 0, .15, 1), opacity .25s` : '';
  $('art').style.transform = `translate(${to.x}px, ${to.y}px) scale(${to.k})`;
}
const outline = (body) => {
  const list = loops(body.map((v) => -v), 0, 60), path = new Path2D(), box = [1e4, 1e4, -1e4, -1e4];
  for (const loop of list) {
    loop.forEach(([x, y], i) => { if (i) path.lineTo(x, y); else path.moveTo(x, y); box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y); });
    path.closePath();
  }
  return { path, box };
};
const within = ([a, b, c, d], page) => [Math.max(a, 0), Math.max(b, 0), Math.min(c, SIZE), Math.min(d, page)];
const pageClip = (page) => $('page-edge').setAttribute('height', page);
// Growth that is still under way in the old group ends unseen.
function clearArt() {
  const group = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  stage?.hurry();
  $('art-layers').replaceChildren(group);
  $('trace').replaceChildren();
  stage = makeStage(group, 'home', (canvas, page) => {
    Object.assign(canvas.style, { inset: 'auto', left: `${camera.x}px`, top: `${camera.y}px`, width: `${camera.k * SIZE}px`, height: `${camera.k * page}px` });
    $('ink').after(canvas);
  });
}
const covered = (body) => body.reduce((sum, v) => sum + (v < 0), 0) / body.length;

// On the first screen the bar leads to the collection, and everywhere else it leads home.
function signpost() {
  const away = view !== 'line' || location.hash === '#gallery';
  $('to-gallery').hidden = away;
  $('to-home').hidden = !away;
}
function show(next) {
  view = next;
  for (const name of ['line', 'who', 'sign', 'rules']) $(`say-${name}`).hidden = name !== next;
  $('home').dataset.view = next;
  signpost();
  readWords();
  look(700);
}

// ---------- drawings by others ----------
// The page opens on a real drawing that is nearly there. The rest of it grows, line by line, and then another one begins.
async function perform(ids) {
  const me = ++run, on = () => me === run, first = localStorage.getItem('hero');
  const order = ids.map((id) => [id, id === first ? 2 : Math.random()]).sort((a, b) => a[1] - b[1]).map(([id]) => id);
  for (let i = 0, opening = true; order.length; i = (i + 1) % order.length, opening = false) {
    const all = await load(`shows/${order[i]}`, null);
    if (!on()) return;
    if (!all) { await sleep(3000); continue; }
    // It stops while there is still space left in it, because the space is what this page is about.
    const page = pageOf(all), states = [];
    for (const turn of all) {
      const state = growAll(all.filter((t) => t.n <= turn.n), states.at(-1));
      if (states.length > 3 && covered(state.body) > 0.62) break;
      states.push(state);
      await sleep(0);
      if (!on()) return;
    }
    const turns = all.slice(0, states.length), box = within(outline(states.at(-1).body).box, page);
    localStorage.setItem('hero', order[i]);
    const begin = still() ? turns.length : opening ? Math.max(1, turns.length - 3) : 0;
    $('label').hidden = false;
    $('label').href = `/?g=${order[i]}&watch=1`;
    $('label').replaceChildren(el('b', { textContent: and([...new Set(all.map((t) => t.author.name))]) }), el('span', { textContent: count(all.length) }));
    $('art').classList.add('out');
    if (!opening) { shape = null; contours.follow(paint, 900); await sleep(500); if (!on()) return; }
    clearArt();
    pageClip(page);
    readWords();
    if (begin) { stage.show(turns, states[begin - 1].territories); shape = { ...outline(states[begin - 1].body), box, page }; } else shape = { path: new Path2D(), box, page };
    look(opening ? 0 : 900);
    $('art').classList.remove('out');
    await sleep(opening ? 1400 : 300);
    for (let n = begin; n < turns.length; n++) {
      while (document.hidden || view !== 'line' || stroke) { await sleep(400); if (!on()) return; }
      if (!on()) return;
      await trace(turns[n]);
      if (!on()) return;
      shape = { ...outline(states[n].body), box, page };
      if (!stroke) contours.follow(paint, 1500);
      await stage.play(turns, states[n].territories, turns[n].n, states[n - 1]?.territories);
      if (!on()) return;
      await sleep(900);
    }
    if (still()) return;
    await sleep(6500);
    if (!on()) return;
  }
}
// Every shape begins as somebody's line.
async function trace(turn) {
  if (still() || !turn.line || turn.line.void || turn.line.edit || turn.line.smear) return;
  const d = `M${curve(turn.line.points).map((p) => p.map(Math.round).join(' ')).join('L')}`;
  $('trace').innerHTML = `<path d="${d}" pathLength="1" style="stroke:${penVar(seatIn(turn))};stroke-width:${3.5 / camera.k}"/>`;
  const path = $('trace').lastElementChild;
  await sleep(850);
  setTimeout(() => path.remove(), 700);
}

// ---------- your line ----------
// Where the line lies on the page of the game that is about to start. A tall page is this whole screen, so the line stays put.
function fitPage({ path, w, h }) {
  if (house.page === 'tall' && h > w) return { page: clamp(Math.round((h / w) * SIZE / 4) * 4, SIZE, TALLEST), points: path.map(([x, y]) => [(x / w) * SIZE, (y / w) * SIZE]), cam: { k: w / SIZE, x: 0, y: 0 } };
  const page = house.page === 'tall' ? 1776 : SIZE, edge = 110, xs = path.map((p) => p[0]), ys = path.map((p) => p[1]);
  const [x0, y0, x1, y1] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  const k = Math.max(Math.min(w, h) / SIZE, (x1 - x0) / (SIZE - 2 * edge), (y1 - y0) / (page - 2 * edge)); // screen pixels to a page unit
  const at = (lo, hi, screen, long) => clamp((((lo + hi) / 2) / screen) * long - (hi - lo) / 2 / k, edge, Math.max(edge, long - edge - (hi - lo) / k)); // the same part of the page as of the screen
  const x = at(x0, x1, w, SIZE), y = at(y0, y1, h, page);
  return { page, points: path.map((p) => [x + (p[0] - x0) / k, y + (p[1] - y0) / k]), cam: { k, x: x0 - x * k, y: y0 - y * k } };
}
function grown(raw, look) {
  const { page, points, cam } = fitPage(raw), { line, grown: territory } = place({ habit: look.habit, reach: look.reach, points: asPoints(points, page) }, blank(page), 1, '', VERSION, 0);
  const turn = { v: VERSION, n: 1, box: look.box, background: BOXES[look.box].dark, line, fill: look.fill, page }, { path, box } = outline(territory.phi);
  return { raw, look, page, cam, turn, territory, points: line.points, shape: { path, box: within(box, page), page, most: cam.k * 1.6 } };
}
async function plant(raw) {
  const me = ++run, set = { box: any(['poster', 'candy', 'blocks']), habit: any(Object.keys(PATTERNS)), reach: 95, fill: { tissue: any(everyday), rule: any(Object.keys(RULES)), grain: 3, roll: Math.floor(Math.random() * 100) } };
  mine = grown(raw, set);
  clearArt();
  $('label').hidden = true;
  pageClip(mine.page);
  shape = mine.shape;
  aim(mine.cam);
  $('home').classList.remove('drawing');
  $('art').classList.remove('out');
  for (const name of ['line', 'who', 'sign', 'rules']) $(`say-${name}`).hidden = true;
  words = { ...words, letters: [], rects: [] };
  contours.follow(paint, 1100);
  await stage.play([mine.turn], [mine.territory], 1);
  if (me !== run) return;
  $('pen').replaceChildren();
  await sleep(still() ? 0 : 350);
  if (me === run) ask();
}
function ask() {
  $('clear').textContent = mine ? 'Clear' : 'Back';
  $('signed').textContent = names.get('me') ? `Signed ${names.get('me')}` : 'Sign it';
  show('who');
  $('who-title').focus({ preventScroll: true });
}
function reset() {
  run++;
  mine = shape = null;
  clearArt();
  show('line');
  if (shows.length) perform(shows);
}

function bindPen() {
  const box = $('home');
  let pointer = null, nudge = 0;
  const free = (e) => !e.target.closest('a, button, input, label') && !(view !== 'line' && e.target.closest('.say')) && ['line', 'who'].includes(view);
  const ink = () => { const d = `M${stroke.map((p) => p.map((v) => Math.round(v * 10) / 10).join(' ')).join('L')}${stroke.length < 2 ? 'h.1' : ''}`; $('pen').innerHTML = `<path d="${d}"/>`; };
  box.addEventListener('touchstart', (e) => { if (free(e)) e.preventDefault(); }, { passive: false }); // no magnifier, and no swipe back from the edge
  box.addEventListener('pointerdown', (e) => {
    if (e.button || stroke || busy || !free(e)) return;
    pointer = e.pointerId;
    box.setPointerCapture(pointer);
    stroke = [[e.clientX, e.clientY]];
    contours.leave();
    box.classList.add('drawing');
    ink();
    contours.follow(paint, 220);
  });
  box.addEventListener('pointermove', (e) => {
    if (!stroke) { if (e.pointerType === 'mouse' && view === 'line') { if (free(e)) contours.point(e.clientX, e.clientY); else contours.leave(); } return; }
    if (e.pointerId !== pointer) return;
    const p = [e.clientX, e.clientY];
    if (dist(p, stroke.at(-1)) < 3) return;
    stroke.push(p);
    ink();
    contours.follow(paint, 220);
  });
  box.addEventListener('pointerleave', () => contours.leave());
  const finish = (e) => {
    if (!stroke || e.pointerId !== pointer) return;
    const path = stroke;
    stroke = null;
    if (e.type === 'pointerup' && length(path) >= 24) return void plant({ path, w: box.clientWidth, h: box.clientHeight });
    // A tap is not a line. Everything comes back, with a word about it.
    $('pen').replaceChildren();
    box.classList.remove('drawing');
    contours.follow(paint, 500);
    if (e.type !== 'pointerup' || view !== 'line') return;
    clearTimeout(nudge);
    $('sub').textContent = 'Keep your finger down and pull.';
    nudge = setTimeout(() => { $('sub').textContent = $('sub').dataset.text; }, 3200);
  };
  for (const type of ['pointerup', 'pointercancel']) box.addEventListener(type, finish);
}

// ---------- who is drawing ----------
const sayRules = () => {
  const { play, calls, strokes, end, page } = house;
  $('house-line').textContent = [end ? `${end} turns` : 'Ends when you agree', strokes === 1 ? 'one stroke each' : strokes ? `up to ${strokes} strokes each` : 'any number of strokes', play === 'open' && 'open play', !calls && 'no prompts', `${page} page`].filter(Boolean).join(', ');
};
function buildRules() {
  Object.assign(house, readHouse(localStorage.getItem('house'), 'here'), { page: localStorage.getItem('page') ?? (matchMedia('(orientation: portrait)').matches ? 'tall' : 'square') }); // a tall page suits a phone
  $('rows').replaceChildren(...RULE_ROWS.map(([key, title, notes]) => {
    const note = el('p', { className: 'fine' }), choice = el('div', { className: 'choice', role: 'group', ariaLabel: title });
    const tell = () => { note.textContent = notes[house[key]] ?? 'You can also finish sooner.'; };
    choice.append(...inOrder(CHOICES[key]).map(([value, label]) => {
      const button = pressable(label, String(house[key]) === value, () => {
        house[key] = isNaN(value) ? value : Number(value);
        localStorage.setItem('house', houseCode(house));
        if (key === 'page') { localStorage.setItem('page', value); regrow(); }
        pressOnly(choice, button); tell(); sayRules();
      });
      return button;
    }));
    tell();
    return el('div', {}, el('h2', { textContent: title }), choice, note);
  }));
  sayRules();
}
// On another page the same line lies elsewhere.
function regrow() {
  if (!mine) return;
  mine = grown(mine.raw, mine.look);
  pageClip(mine.page);
  stage.show([mine.turn], [mine.territory]);
  shape = mine.shape;
  look(0);
}

function person(name = '') {
  const people = $('people'), n = people.children.length + 2, id = `person-${n}`;
  people.append(el('div', {}, el('label', { htmlFor: id, textContent: `Player ${n}` }), el('input', { id, maxLength: 24, autocomplete: 'off', value: name })));
  $('more-people').hidden = people.children.length >= PLAYERS - 1;
}
function sign(next) {
  mode = next;
  const together = mode === 'here';
  $('sign-title').textContent = together ? 'Who is here?' : 'Sign it.';
  $('name-label').textContent = together ? 'Player 1' : 'Your name';
  $('people-step').hidden = !together;
  $('sign-go').textContent = mode ? 'Start' : 'Done';
  $('name-error').textContent = '';
  $('name').value = names.get('me');
  show('sign');
  const empty = [$('name'), ...(together ? $('people').querySelectorAll('input') : [])].find((input) => !input.value);
  (empty ?? $('name')).focus({ preventScroll: true });
}
function bindSteps() {
  const others = stored('people', []);
  (Array.isArray(others) && others.length ? others.slice(0, PLAYERS - 1) : ['']).forEach((name) => person(String(name)));
  $('more-people').addEventListener('click', () => { person(); $('people').lastElementChild.querySelector('input').focus(); readWords(); look(400); });
  for (const link of $('bar').querySelectorAll('.mark, #to-home')) link.addEventListener('click', (e) => { // on this page already, the steps after the first line are what it leaves
    if (location.hash === '#gallery' || view === 'line' || e.button || e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    reset();
  });
  $('blank').addEventListener('click', () => { run++; mine = shape = null; clearArt(); $('label').hidden = true; ask(); });
  $('clear').addEventListener('click', reset);
  $('signed').addEventListener('click', () => sign(null));
  $('house').addEventListener('click', () => { show('rules'); $('rules-title').focus({ preventScroll: true }); });
  for (const id of ['sign-back', 'rules-done']) $(id).addEventListener('click', ask);
  $('with').querySelectorAll('button').forEach((button) => button.addEventListener('click', () => {
    if (button.value === 'solo') start('solo', [names.get('me') || 'You']); // nobody else sees the name, so it does not ask for one
    else if (button.value !== 'here' && names.get('me')) start(button.value, [names.get('me')]); else sign(button.value);
  }));
  $('say-sign').addEventListener('submit', (event) => {
    event.preventDefault();
    const wrong = (input, message) => { $('name-error').textContent = message; input.focus(); };
    const inputs = [$('name'), ...(mode === 'here' ? $('people').querySelectorAll('input') : [])], list = [];
    for (const [i, input] of inputs.entries()) {
      if (i > 1 && !input.value.trim()) continue; // a third or fourth player is optional
      try { list.push(cleanName(input.value)); } catch (error) { return wrong(input, i ? `Player ${i + 1}: ${error.message}` : error.message); }
      if (list.slice(0, -1).some((name) => name.toLowerCase() === list.at(-1).toLowerCase())) return wrong(input, 'Two players have the same name. Change one of them.');
    }
    $('name-error').textContent = '';
    names.set('me', list[0]);
    if (mode) start(mode, list); else ask();
  });
}
async function start(kind, list) {
  if (busy) return;
  busy = true;
  const id = [...crypto.getRandomValues(new Uint8Array(10))].map((b) => 'abcdefghijklmnopqrstuvwxyz234567'[b % 32]).join('');
  if (mine) bringLine(id, { ...mine.look, page: mine.page, points: mine.points });
  const alone = kind === 'solo';
  if (!alone && kind !== 'here') return void (location.href = `/?g=${id}&new=${kind}&house=${houseCode(readHouse(houseCode(house), kind))}&page=${house.page}`);
  if (!alone) localStorage.setItem('people', JSON.stringify(list.slice(1)));
  try {
    await saved.put({ id, people: list, house: alone ? SOLO : readHouse(houseCode(house), 'here', list.length), page: house.page, turns: [], at: new Date().toISOString() });
    location.href = `/?here=${id}`;
  } catch (error) {
    busy = false;
    $(alone ? 'with-note' : 'name-error').textContent = error.message || 'This browser does not let the game save drawings here.';
  }
}

// ---------- the collection ----------
const when = (at) => new Date(at).toLocaleDateString('en', { day: 'numeric', month: 'long', year: 'numeric' });
const work = (href, src, height, title, ...lines) => el('a', { href }, el('img', { src, alt: '', loading: 'lazy', width: SIZE, height }), el('strong', { textContent: title }), ...lines.map((textContent) => el('span', { textContent })));
const strokes = (turns) => { const n = shapesIn(turns), many = `${n} ${n === 1 ? 'stroke' : 'strokes'}`; return finished(turns) ? `Finished, ${many}` : many; }; // drawn alone, so there are no turns
// Reuse the editor's transparent renders, including on devices without WebGL.
function collectionPicture({ svg = '', relief, turns, angled }) {
  if (!svg || !(relief?.length || angled?.under || angled?.over)) return svg;
  try {
    const prints = new Map(relief ?? []);
    const territories = new Map(growAll(turns).territories.map(t => [String(t.n), t]));
    const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
    const root = doc.documentElement;
    if (root.localName !== 'svg') return svg;
    for (const node of root.querySelectorAll('[data-territory]')) {
      const t = territories.get(node.getAttribute('data-territory'));
      const item = t && prints.get(volumeKey(t, turns));
      if (!item?.print?.startsWith('data:image/png;base64,')) continue;
      const image = doc.createElementNS(root.namespaceURI, 'image');
      const [x, y] = translation(t), [ox, oy] = item.origin ?? [0, 0];
      image.setAttribute('href', item.print);
      image.setAttribute('width', SIZE);
      image.setAttribute('height', pageOf(turns));
      image.setAttribute('x', x - ox);
      image.setAttribute('y', y - oy);
      node.remove();
      root.append(image);
    }
    // Shapes drawn in 3D: Under ones just above the paper, the others on top.
    for (const side of ['under', 'over']) {
      if (!angled?.[side]?.startsWith('data:image/png;base64,')) continue;
      const image = doc.createElementNS(root.namespaceURI, 'image');
      image.setAttribute('href', angled[side]);
      image.setAttribute('width', SIZE);
      image.setAttribute('height', pageOf(turns));
      if (side === 'under') root.querySelector('rect').after(image);
      else root.append(image);
    }
    return new XMLSerializer().serializeToString(root);
  } catch { return svg; }
}

// The drawings on this device, newest first.
async function shelf() {
  const list = (await saved.all().catch(() => [])).sort((a, b) => b.at.localeCompare(a.at));
  for (const r of list) if (!r.turns.length && Date.now() - Date.parse(r.at) > 86_400_000) saved.drop(r).catch(() => {}); // started, never drawn in
  const kept = list.filter((r) => r.turns.length);
  $('mine').hidden = !kept.length;
  $('mine-thumbs').replaceChildren(...kept.map((r) => {
    const link = work(`/?here=${r.id}`, `data:image/svg+xml,${encodeURIComponent(collectionPicture(r))}`, pageOf(r.turns), and(r.people), when(r.at), r.house.players === 1 ? strokes(r.turns) : progress(drawnIn(r.turns).length, r.house.end, finished(r.turns)));
    const drop = el('button', { type: 'button', className: 'quiet', textContent: 'Delete', ariaLabel: `Delete the drawing by ${and(r.people)}` });
    drop.addEventListener('blur', () => { drop.textContent = 'Delete'; delete drop.dataset.sure; });
    drop.addEventListener('click', async () => {
      if (!drop.dataset.sure) { drop.dataset.sure = 1; drop.textContent = 'Delete for good?'; return; }
      await saved.drop(r).catch(() => {});
      shelf();
    });
    return el('li', {}, link, drop);
  }));
}
async function hang() {
  const games = await load('games', []);
  $('thumbs').replaceChildren(...games.map(({ game, v, turns, of, done, page, at, names }) => el('li', {}, work(`/?g=${game}&watch=1`, `/drawings/${game}.svg`, page ?? SIZE, and(names), when(at), v < PLAYABLE && !done ? `${count(turns)}, earlier rules` : progress(turns, of, done)))));
  if (!games.length) $('thumbs').replaceWith(el('p', { className: 'fine', textContent: 'No drawings yet. The first turn you draw will appear here.' }));
}

let shows = [], hung = false, begun = false;
async function route() {
  const all = location.hash === '#gallery';
  document.documentElement.classList.toggle('hall', all);
  $('collection').hidden = !all;
  $('home').hidden = all;
  signpost();
  scrollTo(0, 0);
  if (all) {
    run++;
    if (hung) return;
    hung = true;
    shelf();
    return hang();
  }
  if (begun) { contours.size(); if (mine) { readWords(); look(0); } else if (view === 'line') reset(); return; }
  begun = true;
  clearArt();
  contours = makeContours($('contours'));
  await Promise.race([document.fonts.load('600 40px Familjen'), sleep(1500)]).catch(() => {});
  bindPen();
  show('line');
  shows = await load('shows', []);
  if (shows.length && !mine && view === 'line' && !stroke) perform(shows);
}
export function home() {
  $('bar').hidden = false;
  const last = stored('last', null);
  if (last?.href?.startsWith('/?')) {
    Object.assign($('resume'), { hidden: false, href: last.href });
    $('resume').replaceChildren('Continue', el('span', { textContent: last.of ? `, turn ${last.next} of ${last.of}` : '' }));
  }
  buildRules();
  bindSteps();
  route();
  addEventListener('hashchange', route);
  new ResizeObserver(() => { // a phone keyboard changes the height only, and moves nothing
    if (!begun || $('home').hidden || !contours) return;
    contours.size(); readWords(); look(0);
  }).observe($('home'));
  addEventListener('pageshow', (e) => { if (e.persisted) busy = false; });
}
