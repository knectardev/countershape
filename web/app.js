import { BOXES, RULES, contrast, groundColor, grounds } from './lib/color.js';
import { renderDrawing, stack } from './lib/drawing.js';
import { SIZE, TALLEST, clamp, curve, dist, length, loops, sample } from './lib/field.js';
import { PATTERNS } from './lib/habits.js';
import { SEEDS } from './lib/machine.js';
import { checkChain, playerTurn, sign } from './lib/ledger.js';
import { CLASSIC, LIMITS, PLAYABLE, VERSION, add, answered, askers, blank, callFor, callText, cleanName, describe, drawers, drawnIn, finished, fillerOf, groundFor, groundOf, growAll, houseOf, islands, linesOf, nextSeat, pageOf, place as placeLine, roomFor, seatIn, shapesIn, smears, turnAt, growTurn } from './lib/rules.js';
import { caught, hollow, penWidth, trace } from './lib/pen.js';
import { sheet } from './lib/render.js';
import { moveBy, pushes, smear } from './lib/smear.js';
import { textureId, textureTurn, texturesIn } from './lib/texture.js';
import { everyday, TISSUES } from './lib/tissue.js';
import { aim, heartOf, pour, voidAt, voidsIn } from './lib/voids.js';
import { home } from './home.js';
import { asPoints, broughtLine } from './line.js';
import { bindMaker, openMaker } from './maker.js';
import { $, and, count, el, identity, names, penVar, possessive, pressOnly, pressable, readHouse, saved, stored } from './shared.js';
import { frame, makeStage, sleep, still } from './stage.js';
import { painter, swatch } from './swatch.js';

async function api(path, body) {
  let response;
  try {
    response = await fetch(path, body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  } catch {
    throw new Error('You appear to be offline. Your turn is still here, so try again.');
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(data.error ?? 'The game did not answer. Try again.'), { status: response.status });
  return data;
}

// ---------- game ----------
const game = {
  id: null, mode: 'auto', turns: [], states: [blank()], me: null, guest: null, busy: false, commits: new Map(), repo: null, first: null,
  box: 'poster', ground: 0, fill: { tissue: 'contour', rule: 'neighbors', grain: 3, roll: 0 }, habit: 'swell', reach: 95, texture: null, sketch: [],
  made: null, // the texture that the machine offers for this turn. It is the fill called 'made' until it is played
  house: CLASSIC, // the rules of a drawing that has no turns yet
  people: [], who: 0, // everyone at this screen, and who of them draws now in open play
  page: SIZE, tall: false, // the height of a page that has no turns yet, and whether it takes the shape of the screen
  tool: 'under', // a line goes 'under' the drawing or 'over' it, 'loop' draws a line that is filled only where it closes a loop, 'fill' fills the empty space that is tapped, and 'smear' drags what is there already
  edge: true, // a smear moves only the outlines of the shapes, or their fillings too
  strokes: [], steps: [], drawing: false, // the lines and filled spaces of the turn under way, and the shapes they make
  picked: {}, // drawing alone, a texture or color rule that was picked stays for the next strokes. Until then each one gets its own
  aside: [], // a turn either draws or smears, so what the other tools made waits here until they are picked again
};
let stage;
const state = () => game.states.at(-1);
const ground = () => groundFor(state()); // what the next line grows from: the drawing, or nothing when it starts a new layer
const layered = () => Boolean(game.turns.length && !ground().body);
const setTurns = (turns) => {
  game.turns = turns;
  while (game.states.length <= turns.length) game.states.push(growAll(turns.slice(0, game.states.length), state()));
};
const last = () => game.turns.at(-1);
const here = () => game.mode === 'here';
const house = () => (game.turns.length ? houseOf(game.turns) : game.house);
const solo = () => here() && house().players === 1; // no turns: see "drawing alone"
// Asking to finish is on the record but is not a turn, so it does not count here.
const nth = (n, turns = game.turns) => 1 + turns.filter((t) => t.n < n && !t.end).length;
const everyone = () => (house().players > 2 ? 'Everyone' : 'Both players');

// Drawings from the first editions can be looked at but take no new turns.
const older = () => game.turns[0]?.v < PLAYABLE;
const edition = () => game.turns[0]?.v ?? VERSION; // a drawing keeps the rules it was started under

const nameAt = (seat) => game.turns.find((t) => seatIn(t) === seat)?.author.name;

// Decides who draws next, and whether that person is at this device.
function whoseTurn() {
  const n = game.turns.length + 1, open = house().play === 'open';
  if (finished(game.turns) || older()) return { state: 'done', seat: 0 };
  if (here()) { const seat = open ? game.who : nextSeat(game.turns), player = game.people[seat]; return { state: 'draw', player, name: player.name, seat }; }
  const mine = open && game.turns.find((t) => t.author.key === game.me.key);
  if (mine) return { state: nameAt(1) || localStorage.getItem(`alone:${game.id}`) ? 'draw' : 'invite', player: game.me, name: mine.author.name, seat: seatIn(mine) };
  if (open && nameAt(1)) return { state: 'watch', seat: 0 };
  const seat = open ? Number(n > 1) : nextSeat(game.turns), seated = game.turns.find((t) => seatIn(t) === seat);
  if (seated) {
    const player = [game.me, game.guest].find((p) => p?.key === seated.author.key);
    return player ? { state: 'draw', player, name: seated.author.name, seat } : { state: 'wait', name: seated.author.name, seat };
  }
  const start = (player) => ({ state: names.get(player.slot) ? 'draw' : 'join', player, name: names.get(player.slot), seat });
  if (n === 1 || game.turns[0].author.key !== game.me.key) return start(game.me);
  return game.guest ? start(game.guest) : { state: 'invite', seat };
}

// Everyone at this device who has drawn here can finish the drawing, on any turn. When it takes everyone, those who asked already are done.
function finishers() {
  if (whoseTurn().state === 'done') return [];
  const asked = askers(game.turns), drew = (p) => p && game.turns.find((t) => t.author.key === p.key && !t.end);
  const list = [...game.people, ...(here() ? [] : [game.me, game.guest])].filter((p) => drew(p) && !asked.includes(p.key)).map((player) => ({ player, name: drew(player).author.name, seat: seatIn(drew(player)) }));
  return house().end ? list.slice(0, 1) : list;
}
const pending = () => Boolean(last()?.end) && !finished(game.turns); // someone has asked to finish
// The other people who still have to agree once everyone at this device has.
const others = () => { const asked = askers(game.turns), us = finishers().map((f) => f.player.key); return house().end ? [] : drawers(game.turns).filter((t) => !asked.includes(t.author.key) && !us.includes(t.author.key)).map((t) => t.author.name); };

const canDraw = () => !editing && !game.busy && whoseTurn().state === 'draw';


// ---------- the page and what floats on it ----------
const wide = matchMedia('(min-width: 761px), (min-aspect-ratio: 5/4)'); // the same as in the style sheet: options at the side
const high = () => (game.turns.length ? pageOf(game.turns) : game.page);
const inside = ([x, y]) => [clamp(x, 0, SIZE), clamp(y, 0, high())];
function lay() {
  $('canvas').setAttribute('viewBox', `0 0 ${SIZE} ${high()}`);
  $('paper').setAttribute('height', high());
  $('game').style.setProperty('--ratio', high() / SIZE);
}
// Until it holds a line, a tall page takes the shape of this screen. On a wide screen it is 9:16.
function fit() {
  if (game.turns.length || game.strokes.length || game.drawing) return;
  const { clientWidth: w, clientHeight: h } = $('board');
  game.page = !game.tall ? SIZE : h > w ? clamp(Math.round((h / w) * SIZE / 4) * 4, SIZE, TALLEST) : 1776;
  game.states = [blank(game.page)];
  game.steps = [];
  lay();
}
// The paper goes on to the edges of the screen, also around a page of another shape.
let tinted = '';
function tint(color) {
  $('paper').setAttribute('fill', color);
  if (color === tinted) return;
  tinted = color;
  document.documentElement.style.setProperty('--page', color);
  document.querySelector('meta[name=theme-color]').content = color;
  $('game').classList.toggle('dark', contrast(color, '#ffffff') > contrast(color, '#17203a'));
}

// The prompt and the hints leave the page to the drawing after a while. Tapping the turn brings the prompt back.
let hushed = 0, faded = 0, whispered = '';
function speak(stay = false) {
  clearTimeout(hushed);
  $('say').classList.add('on');
  if (!stay) hushed = setTimeout(() => $('say').classList.remove('on'), 7000);
}
function whisper(text) {
  if (text === whispered) return;
  clearTimeout(faded);
  whispered = text;
  if (text) { $('hint').textContent = text; faded = setTimeout(() => $('hint').classList.remove('on'), 4500); }
  $('hint').classList.toggle('on', Boolean(text));
}
const chip = (name, n) => $('turn-line').replaceChildren(name ? el('span', { textContent: name }) : '', ' ', n ? el('small', { textContent: `${house().end ? `${nth(n)} of ${house().end}` : `turn ${nth(n)}`}` }) : '');
const act = (label, run) => { $('act').hidden = !label; $('act').textContent = label ?? ''; $('act').onclick = run ?? null; };
const hideTurn = () => { $('submit').hidden = $('undo').hidden = $('wipe').hidden = $('tool').hidden = true; glow(); dry(); };

const opened = () => !$('drawer').hidden;
const desktop = matchMedia('(min-width: 761px) and (hover: hover) and (pointer: fine)');
let inspecting = null;
// Show the active object's values without entering a modal edit until
// something changes. Drawing and moving remain available in the meantime.
function releaseInspector() {
  if (!inspecting) return;
  Object.assign(game, inspecting.previous);
  inspecting = null;
  buildControls(true);
}
function inspectActive() {
  if (!desktop.matches || !opened() || editing || inspecting || tab === 'more' || $('studio-host')) return;
  const target = activeObject();
  if (!target) return;
  inspecting = loadObject(target);
  buildControls(true);
  tabs();
}
let editing = null;
// Resolve against current geometry after moves, undo and reload. A fresh
// stroke already owns the controls until it is committed.
function activeObject() {
  if (!solo() || !canDraw() || game.drawing || game.strokes.length || smearing()) return;
  const turn = game.turns.findLast(t => t.line && !t.line.gone && (!t.line.smear || t.line.move));
  if (!turn) return;
  const { move, edit } = turn.line;
  return state().territories.find(t => move ? t.n === move : t.by === (edit ?? turn.n));
}
const relief=new Map()
// "All shapes 3D": a choice for this device. Shapes with no setting of their own are lifted at this depth.
let allDepth = 0
// 49 sits three quarters of the way along the Depth slider. A saved 30 was the old default.
const DEPTH = 49
try { allDepth = Number(localStorage.getItem('all3d')) || 0; if (allDepth === 30 && !localStorage.getItem('depth75')) allDepth = DEPTH; localStorage.setItem('depth75', '1'); if (allDepth) localStorage.setItem('all3d', allDepth) } catch { /* storage is off */ }
let lifting = null
const failed = new Set()
// What a shape looks like, so that its render is made again only when that changes.
function lookOf(t, turns) {
  let sum = 0
  for (let i = 0; i < t.phi.length; i += 7) sum = (sum * 31 + Math.round(t.phi[i])) | 0
  return JSON.stringify([fillerOf(t, turns).fill, sum, allDepth])
}
function waiting() {
  if (!allDepth || !solo() || game.first || game.drawing) return
  for (const { volumeKey: key, territory, turns } of stage.shown.values()) {
    const saved = relief.get(key)
    if (saved && !saved.auto) continue
    const look = lookOf(territory, turns)
    if (saved?.look !== look && !failed.has(key + look)) return { key, territory, turns, look }
  }
}
// Renders one shape at a time, so the page stays responsive.
function liftAll() {
  lifting ??= (async () => {
    let made = 0
    for (let next = waiting(); next; next = waiting()) {
      const { key, territory, turns, look } = next, depth = allDepth
      try {
        await import('./volume.js')
        const { volumeItems } = await import('./volume-items.js')
        const renderer = await window.volume(volumeItems(turns, { territories: [territory] }), pageOf(turns), undefined, 0, false, true)
        let print
        try { print = renderer.render(depth) } finally { renderer.dispose() }
        if (depth !== allDepth || (relief.get(key) && !relief.get(key).auto)) continue
        relief.set(key, { ...print, auto: true, look, origin: translation(territory) })
        made++
        $('layers').refreshVolume()
      } catch (error) { console.error(error); failed.add(key + look) }
      await sleep(0)
    }
    if (made) keepSoon()
  })().finally(() => { lifting = null })
  return lifting
}
function setAll(depth) {
  const toggled = Boolean(depth) !== Boolean(allDepth)
  allDepth = depth
  try { depth ? localStorage.setItem('all3d', depth) : localStorage.removeItem('all3d') } catch { /* storage is off */ }
  // Switching it starts every shape afresh; only shapes lifted by hand stay up when it goes off.
  if (toggled) for (const [key, value] of relief) if (value.auto || (!value.up && !value.removed)) relief.delete(key)
  failed.clear()
  if (toggled && editing) {
    editing.preview = relief.get(editing.key)
    editing.touched = false
    $('lift-object').checked = Boolean(depth || editing.preview?.up)
    $('object-depth').value = editing.preview?.depth ?? (depth || DEPTH)
    $('object-depth').disabled = !$('lift-object').checked
    if ($('lift-object').checked && !editing.preview) updateDepth(editing)
  }
  $('layers').refreshVolume()
  keepSoon()
}
// Shapes drawn on the screen while the drawing is turned. Each keeps the plane it was drawn in.
let angled = null
const angledKey = () => 'angled:' + game.id
function angledList() {
  if (!angled) { try { angled = JSON.parse(localStorage.getItem(angledKey())) || [] } catch { angled = [] } }
  return angled
}
const keepAngled = () => { try { localStorage.setItem(angledKey(), JSON.stringify(angled)) } catch { showError('This device has no room to keep the new shape.') } }
async function angledItem({ turn, pose, depth }, turns) {
  const { volumeItems } = await import('./volume-items.js')
  const n = turns.length + 1, height = pageOf(turns.length ? turns : [turn])
  // A drawn texture is named after its turn, and that number moves on as the drawing grows.
  const whole = [...turns, { ...turn, n, ...(turn.texture ? { fill: { ...turn.fill, tissue: textureId(n) } } : {}) }]
  const shape = { ...growTurn(blank(height), turn.line, turn.n, turn.prev, 0), by: n }
  const item = volumeItems(whole, { territories: [shape] })[0]
  return Object.assign(item, { form: 'Blob', rise: 0, pose, saved: { up: true, form: 'Blob', depth, skin: 'Original', pitch: 130 } })
}
function angledTurn(path, loop) {
  const points = fine(path)
  if (loop && !trace(points).closed) points.push(points[0])
  const made = game.fill.tissue === 'made'
  const turn = { ...draftTurn(whoseTurn()), line: { habit: game.habit, reach: game.reach, points, ...(loop ? { pen: 1 } : {}) }, more: null }
  if (made) { turn.fill = { ...turn.fill, tissue: any(everyday) }; turn.texture = null }
  if (!game.turns.length) turn.box = game.box
  // Vary the new shape only: the choices on the page still belong to the stroke drawn last.
  if (turn.fill) {
    turn.fill = { ...turn.fill, roll: Math.floor(Math.random() * 100) }
    if (!game.picked.tissue) { turn.fill.tissue = any(everyday); turn.texture &&= null }
    if (!game.picked.rule) turn.fill.rule = any(Object.keys(RULES))
  }
  return turn
}
// The flat view shows the shapes drawn in 3D as they look from the front: Under ones behind the drawing, the rest on top.
let angledPrints = {}, painting = 0
function showAngled() {
  for (const side of ['under', 'over']) {
    const group = $('angled-' + side)
    group.replaceChildren()
    if (!angledPrints[side]) continue
    const image = document.createElementNS(group.namespaceURI, 'image')
    for (const [key, value] of Object.entries({ href: angledPrints[side], width: SIZE, height: high() })) image.setAttribute(key, value)
    group.append(image)
  }
}
async function paintAngled() {
  const ticket = ++painting, list = shownAngled(), prints = {}
  try {
    for (const side of list.length ? ['under', 'over'] : []) {
      const records = list.filter(r => (r.where === 'under') === (side === 'under'))
      if (!records.length) continue
      await import('./volume.js')
      const turns = game.turns.slice(), items = []
      for (const record of records) items.push(await angledItem(record, turns))
      const picture = await window.volume(items, high(), undefined, 0, false, { all: true })
      prints[side] = picture.print
      picture.dispose()
    }
  } catch (error) { console.error(error); return }
  if (ticket !== painting) return
  const changed = JSON.stringify(prints) !== JSON.stringify(angledPrints)
  angledPrints = prints
  showAngled()
  if (changed && solo()) keepSoon()
}
// The 3D shapes as they look now, with the one being edited showing its new settings.
const shownAngled = () => editing?.target.record ? angledList().map(r => r === editing.target.record ? editedRecord() : r) : angledList()
function editedRecord() {
  const { record } = editing.target, draft = draftTurn(whoseTurn())
  const line = editing.pattern ? { ...record.turn.line, habit: game.habit, reach: game.reach } : record.turn.line
  return { ...record, depth: Number($('object-depth').value), turn: { ...record.turn, line, fill: draft.fill, texture: draft.texture } }
}
const angledTarget = record => ({ record, habit: record.turn.line.habit, pen: record.turn.line.pen, by: 0, n: 0 })
let repaintTimer = 0
const repaintSoon = () => { clearTimeout(repaintTimer); repaintTimer = setTimeout(paintAngled, 120) }
// Which 3D shape is under a tap on the flat page: each is pictured alone, the topmost first.
const masks = new Map()
async function angledAt([x, y], overOnly = false) {
  const list = angledList()
  const order = [...list.filter(r => r.where === 'under'), ...list.filter(r => r.where !== 'under')].reverse()
  for (const record of order) {
    if (overOnly && record.where === 'under') continue
    const key = JSON.stringify(record)
    let mask = masks.get(key)
    if (!mask) {
      await import('./volume.js')
      const picture = await window.volume([await angledItem(record, game.turns)], high(), undefined, 0, false, { all: true })
      const image = new Image()
      image.src = picture.print
      picture.dispose()
      await image.decode()
      const canvas = Object.assign(document.createElement('canvas'), { width: SIZE / 4, height: Math.round(high() / 4) })
      mask = canvas.getContext('2d', { willReadFrequently: true })
      mask.drawImage(image, 0, 0, canvas.width, canvas.height)
      masks.set(key, mask)
    }
    const data = mask.getImageData(Math.max(0, Math.round(x / 4) - 2), Math.max(0, Math.round(y / 4) - 2), 5, 5).data
    if (data.some((value, i) => i % 4 === 3 && value > 40)) return record
  }
}
// A picture of the drawing with the 3D shapes in it, for the Collection and the SVG file.
function withAngled(svg) {
  const image = side => angledPrints[side] ? `<image href="${angledPrints[side]}" width="${SIZE}" height="${high()}"/>\n` : ''
  return svg.replace(/(<rect [^>]*\/>\n)/, (paper) => paper + image('under')).replace(/<\/svg>\s*$/, image('over') + '</svg>\n')
}
// Adds the drawing tools and the Rotate and Undo controls to the turned view.
function bindAngled(host, turns, items) {
  const names = ['under', 'over', 'loop'], buttons = names.map(name => $('tool').querySelector(`[value=${name}]`)), bar = document.createElement('div')
  const before = buttons.map(b => ({ hidden: b.hidden, disabled: b.disabled }))
  const name = $('under-name').textContent
  $('under-name').textContent = 'Under'
  bar.id = 'angle-bar'
  bar.innerHTML = '<span></span><div><button type="button" class="glass">Rotate</button><button type="button" class="glass">Axes</button><button type="button" class="glass">Undo</button><button type="button" class="glass" hidden>Delete shape</button></div>'
  const note = bar.firstChild, [rotate, axes, undo, erase] = bar.lastChild.children
  let picked = null
  let tool = names.includes(game.tool) ? game.tool : 'under', turning = false, busy = false
  const say = text => { note.textContent = text }
  const help = { under: 'Draw a line. It goes behind everything.', over: 'Draw a line. It goes in front of everything.', loop: 'Draw a loop. It sits through the middle.' }
  const show = () => {
    picked = null
    $('game').classList.remove('picked')
    erase.hidden = true
    host.studio.mark()
    undo.hidden = !angledList().length
    rotate.setAttribute('aria-pressed', String(turning))
    buttons.forEach((b, i) => { b.hidden = b.disabled = false; b.setAttribute('aria-pressed', String(!turning && names[i] === tool)) })
    const shown = $('tool').querySelectorAll('button:not([hidden])').length
    $('tool').style.setProperty('--n', shown)
    $('tool').classList.toggle('many', shown > 3)
    host.studio.draw(!turning)
    say(turning ? 'Drag to rotate. Pinch to zoom.' : help[tool] + ' Two fingers zoom and rotate. Tap a shape to change it.')
  }
  const pressed = on => axes.setAttribute('aria-pressed', String(on))
  pressed(host.studio.axes())
  axes.onclick = () => pressed(host.studio.axes(!host.studio.axes()))
  host.choose = name => { tool = name; turning = false; show() }
  host.restore = () => { $('game').classList.remove('picked'); $('under-name').textContent = name; buttons.forEach((b, i) => Object.assign(b, before[i])) }
  rotate.onclick = () => { turning = !turning; show() }
  // Two fingers turn the view on a touch screen, so the button is only for a mouse.
  const touch = matchMedia('(pointer: coarse)').matches
  rotate.hidden = touch
  host.studio.onPick = item => {
    if (busy) return
    if (!item || !solo() || !canDraw()) { if (picked) show(); return }
    picked = item
    $('game').classList.add('picked')
    host.studio.mark(item)
    erase.hidden = false
    undo.hidden = true
    say('Shape selected.')
  }
  // The options of the chosen shape, the same ones the flat page has. The shape in view follows them.
  host.edit = async () => {
    if (!picked || busy || editing) return
    // The newest flat stroke is still a draft until it is locked in.
    if (game.strokes.length) { next(); await catchUp() }
    let shown = picked
    const at = items.indexOf(shown), record = at >= 0 ? angledList()[at] : null
    const target = record ? angledTarget(record) : state().territories.find(t => t.n === shown.n)
    if (!target) return
    const mark = () => { if (host.isConnected) { host.studio.mark(shown); settle() } }
    const build = async (session) => {
      if (record) {
        if (!angledList().includes(record)) return null
        return angledItem(session ? editedRecord() : record, game.turns)
      }
      const turns = session ? [...game.turns, editTurn()] : game.turns.slice()
      const { territories } = session ? growAll(turns, state()) : state()
      const { volumeItems } = await import('./volume-items.js')
      const item = volumeItems(turns, { territories }).find(o => o.n === target.n)
      if (!item) return null
      const saved = session?.touched ? ($('lift-object').checked ? { up: true, form: 'Blob', depth: Number($('object-depth').value), skin: 'Original', pitch: 130 } : undefined) : relief.get(session ? session.key : item.key)
      item.saved = saved?.up ? saved : undefined
      if (item.saved) item.form = item.saved.form ?? 'Blob'
      return item
    }
    // One change at a time, so that a shape taken away is not put back by a render still on its way.
    let chain = Promise.resolve(), timer = 0, gone = false
    const drop = () => { if (gone) return; gone = true; host.studio.remove(shown); if (record) items.splice(items.indexOf(shown), 1); show() }
    const step = async () => {
      if (gone || !host.isConnected) return
      try {
        const next = await build(editing?.view === view ? editing : null)
        if (!host.isConnected) return
        if (!next) return drop()
        await host.studio.replace(shown, next)
        if (record) items[items.indexOf(shown)] = next
        shown = picked = next
        if (!editing) { erase.hidden = false; $('game').classList.add('picked') }
        mark()
      } catch (error) { console.error(error) }
    }
    const refresh3d = () => { chain = chain.then(step) }
    const view = {
      refresh() { clearTimeout(timer); timer = setTimeout(refresh3d, 120) },
      done(removed) {
        clearTimeout(timer)
        if (removed) chain = chain.then(drop)
        else { host.studio.draw(!turning); bar.hidden = false; undo.hidden = true; refresh3d() }
      },
    }
    await startEdit(target, view)
    if (editing?.view !== view) return
    host.studio.draw(false)
    bar.hidden = true
    mark()
  }
  erase.onclick = async () => {
    const item = picked
    if (busy || !item) return
    busy = true
    try {
      const at = items.indexOf(item)
      if (at >= 0) {
        items.splice(at, 1)
        angledList().splice(at, 1)
        keepAngled()
        host.studio.remove(item)
      } else if (await removeShape(item.n)) host.studio.remove(item)
    } finally { busy = false; show() }
  }
  host.studio.onStroke = async path => {
    if (busy) return
    if (path.length < 4 || length(path) < 60) return say(tool === 'loop' ? 'Draw a bigger loop.' : 'Draw a longer line.')
    busy = true
    try {
      const { points, pose } = host.studio.place(path)
      const record = { turn: angledTurn(points.map(inside), tool === 'loop'), where: tool, pose, depth: allDepth || DEPTH }
      const item = await angledItem(record, turns)
      await host.studio.add(item, tool)
      record.pose = item.pose
      items.push(item)
      angledList().push(record)
      keepAngled()
      show()
    } catch (error) { console.error(error); say('Could not make that shape.') }
    finally { busy = false }
  }
  undo.onclick = () => {
    if (busy || !items.length) return
    host.studio.remove(items.pop())
    angledList().pop()
    keepAngled()
    show()
  }
  host.append(bar)
  show()
}
function bindAll() {
  $('all-depth').hidden = !solo() || Boolean(game.first)
  $('lift-all').checked = Boolean(allDepth)
  $('all-depth-slide').hidden = !allDepth
  if (allDepth) $('all-object-depth').value = allDepth
  $('lift-all').onchange = () => {
    $('all-depth-slide').hidden = !$('lift-all').checked
    setAll($('lift-all').checked ? +$('all-object-depth').value : 0)
  }
  $('all-object-depth').onchange = () => setAll(+$('all-object-depth').value)
  $('layers').refreshVolume()
}
let videoAngle=[0,0]
import { translation } from './stage.js';
async function updateDepth(session){
  if(editing!==session)return
  const up=$('lift-object').checked
  $('object-depth').disabled=!up
  const version=++session.version
  if(!up){session.preview=allDepth?{up:false}:null;$('layers').refreshVolume();return}
  try{
    const turn=editTurn()
    const signature=JSON.stringify([turn.fill,turn.line])
    if(session.signature!==signature){
      session.renderer?.then(r=>r.dispose(),()=>{})
      session.signature=signature
      session.renderer=(async()=>{
        await import('./volume.js')
        const {volumeItems}=await import('./volume-items.js')
        const turns=[...game.turns,turn]
        const target=growAll(turns,state()).territories.find(t=>t.n===session.target.n)
        const item=volumeItems(turns,{territories:[target]})[0]
        return window.volume([item],pageOf(game.turns),undefined,0,false,true)
      })()
    }
    const renderer=await session.renderer
    if(editing!==session || version!==session.version)return
    session.preview=renderer.render(+$('object-depth').value)
    session.preview.origin=translation(session.target)
    $('layers').refreshVolume()
  }catch(error){
    console.error(error)
    if(editing===session){$('lift-object').checked=false;showError('Could not lift this shape.');return false}
  }
}
function queueDepth(){
  if(!editing)return
  const session=editing
  clearTimeout(session.timer)
  session.timer=setTimeout(()=>updateDepth(session),55)
}

function drawer(on) {
  if (!on && editing) return finishEdit(false);
  if (!on) releaseInspector();
  $('drawer').hidden = !on;
  $('game').classList.toggle('open', on);
  $('menu').setAttribute('aria-expanded', on);
  settle();
  showFill();
}
let tab = 'pattern';
function tabs(value) { // only those with something to do now
  const drawing = !$('controls').hidden, moving = $('game').classList.contains('moving');
  if (value) tab = value;
  const flat = editing || inspecting ? !(editing ?? inspecting).pattern : filling() && unpatterned();
  const wet = drawing && smearing(); // a smear has nothing but a width
  const thin = !editing && !inspecting && drawing && looping() && unpatterned();
  const now = moving ? 'motion' : !drawing ? 'more' : wet && tab !== 'more' ? 'pattern' : flat && tab === 'pattern' ? 'fill' : tab;
  $('drawer').classList.toggle('wet', wet);
  $('drawer').classList.toggle('thin', thin);
  $('tabs').querySelector('[value=pattern]').textContent = wet ? 'Smear' : thin ? 'Line' : 'Pattern';
  $('drawer').dataset.tab = now;
  $('tabs').querySelectorAll('[value]').forEach((b) => { b.hidden = moving || (!drawing && b.value !== 'more') || (flat && b.value === 'pattern') || (wet && !['pattern', 'more'].includes(b.value)); b.setAttribute('aria-pressed', b.value === now); });
  settle();
  showFill();
}
// An open drawer never hides what it changes: the page moves until the newest shape is in the free part, or shrinks to fit there.
function settle() {
  const board = $('board'), page = $('sheet'), box = $('drawer');
  if (!opened()) { board.style.transform = ''; return; }
  const frame = document.querySelector('#studio-host .mark-frame');
  if (frame && !wide.matches) { // lift the chosen 3D shape above the drawer
    const middle = $('studio-host').offsetTop + frame.offsetTop + frame.offsetHeight / 2;
    board.style.transform = `translateY(${clamp((board.clientHeight - box.offsetHeight) / 2 - middle, -box.offsetHeight, 0)}px)`;
    return;
  }
  if (wide.matches) {
    const over = page.offsetLeft + page.offsetWidth - (board.clientWidth - box.offsetWidth - 24);
    board.style.transform = `translateX(${-clamp(over, 0, page.offsetLeft)}px)`;
    return;
  }
  const free = board.clientHeight - box.offsetHeight, shape = editing?.target.box ?? game.steps.at(-1)?.grown?.box;
  if (['more', 'motion'].includes(box.dataset.tab)) {
    const by = Math.min(1, free / page.offsetHeight);
    board.style.transform = `translateY(${(free - page.offsetHeight * by) / 2 - page.offsetTop * by}px) scale(${by})`;
  } else {
    const middle = page.offsetTop + ((shape ? (shape[1] + shape[3]) / 2 : high() / 2) / SIZE) * page.offsetWidth;
    board.style.transform = `translateY(${clamp(free / 2 - middle, -box.offsetHeight, 0)}px)`;
  }
}

function bindScreen() {
  const box = $('drawer');
  desktop.addEventListener('change', () => {
    if (editing || $('controls').hidden || $('game').classList.contains('moving')) return;
    drawer(desktop.matches);
    inspectActive();
  });
  $('canvas').addEventListener('pointerdown', releaseInspector, true);
  let from = null, swiped = false;
  $('chip').addEventListener('click', () => { if ($('say').classList.contains('on')) $('say').classList.remove('on'); else speak(); });
  $('menu').addEventListener('click', () => {
    if ($('studio-host')) return void $('studio-host').edit?.();
    const target = !opened() && activeObject();
    if (target) return startEdit(target);
    drawer(!opened());
  });
  $('fold').addEventListener('click', () => { if (!swiped) { drawer(false); $('menu').focus({ preventScroll: true }); } });
  $('tabs').querySelectorAll('[value]').forEach((b) => b.addEventListener('click', async () => {
    if (swiped) return;
    if (desktop.matches && !editing) {
      if (b.value === 'more') releaseInspector();
      tabs(b.value);
      inspectActive();
      return;
    }
    if (editing && b.value === 'more') {
      const in3d = editing.view;
      await finishEdit(true);
      if (editing) return;
      if (in3d) $('volume').click(); // what More does belongs to the flat page
      drawer(true);
    }
    const target = b.value !== 'more' && activeObject();
    if (target) await startEdit(target);
    tabs(b.value);
  }));
  $('tabs').addEventListener('pointerdown', (e) => { from = e.clientY; swiped = false; });
  $('tabs').addEventListener('pointermove', (e) => { if (from !== null && e.clientY - from > 24) { from = null; swiped = true; drawer(false); } });
  for (const type of ['pointerup', 'pointercancel']) window.addEventListener(type, () => { from = null; });
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && opened() && !document.querySelector('dialog[open]')) { drawer(false); $('menu').focus({ preventScroll: true }); } });
  // Where the drawer covers the page, a tap beside it closes it and draws nothing. A drawing that moves by touch stays in hand, so its settings can be tried out.
  $('board').addEventListener('pointerdown', (e) => { if (opened() && !wide.matches && !e.target.matches('.touch')) { e.stopPropagation(); showAll(); drawer(false); } }, true);
  new ResizeObserver(() => { fit(); if (!game.turns.length) redraw(); settle(); }).observe($('board'));
  new ResizeObserver(settle).observe(box);
  $('full').hidden = !document.fullscreenEnabled;
  $('full').addEventListener('click', () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {}));
  document.addEventListener('fullscreenchange', () => { $('full').textContent = document.fullscreenElement ? 'Leave full screen' : 'Full screen'; });
}

// ---------- your turn ----------
const smearLine = ({ points }) => ({ smear: 1, ...(game.edge ? { edge: 1 } : {}), reach: game.reach, points });
const most = () => roomFor(game.turns, house()); // how many lines this turn may have
// The lines as they will be saved, each with the shape it grows. The rules find every line its place: out of the drawing
// and the lines before it, or on a new layer where there is no room.
function steps() {
  const n = game.turns.length + 1, prev = last()?.hash ?? '';
  const strokes = [], list = [];
  let before = state();
  for (const stroke of game.strokes) {
    if (list.length) before = after(list.at(-1));
    if (stroke.smear) { // it moves the shapes that are there, and one that misses them is left out
      const line = smearLine(stroke), key = JSON.stringify(line), was = game.steps[list.length];
      const step = was?.key === key && was.before === before ? was : { key, before, line, after: smear(before, line) };
      if (step.after) { list.push(step); strokes.push(stroke); }
      continue;
    }
    // A wider line can grow over a spot that was tapped, and another player's turn can take the space. Then it moves to the nearest one left, or goes.
    const spot = stroke.void && aim(before, stroke.points[0], 80), i = list.length;
    if (stroke.void && !spot) continue;
    const drawn = { habit: game.habit, reach: game.reach, ...stroke, ...(spot ? { points: [spot] } : {}) }, key = JSON.stringify([n, prev, drawn]), was = game.steps[i];
    list.push(was?.key === key && was.before === before ? was : { key, before, ...placeLine(drawn, before, n, prev, edition(), i) });
    strokes.push(stroke);
  }
  game.strokes = strokes;
  return (game.steps = list);
}
const after = (step) => (step.after ??= add(step.before, step.grown, step.line));
// What the next stroke meets. When the turn is full, it takes the place of the last one.
const base = () => { const step = steps().at(-1); return !step ? state() : game.strokes.length < most() ? after(step) : step.before; };
const footing = () => groundFor(base());
// From edition 8 a line goes under the drawing or over it, as the player picks. It can go under where there is room left.
const sides = () => Boolean(base().flat && base().body);
const roomy = () => voidsIn(base())[0]?.area >= LIMITS.fresh;
const onTop = () => sides() && (game.tool === 'over' || !roomy());
// The last line, when the switch still changes it: the next one would take its place.
const held = () => (game.strokes.length && game.strokes.length >= most() && !game.strokes.at(-1).void && !game.strokes.at(-1).pen && !smearing() ? steps().at(-1).line : null);
const forced = () => { const line = sides() && steps().at(-1)?.line; return Boolean(line?.over && !line.pen && !game.strokes.at(-1).over); }; // it was to go under, and there was no room
// Filling is on when it is picked and there is something to fill, or a filled space to change.
const fillable = () => voidsIn(footing()).length > 0 || Boolean(game.strokes.at(-1)?.void);
const filling = () => game.tool === 'fill' && fillable();
// A line that stays a line, and is filled only where it closes a loop. It lies on top of the drawing.
const looping = () => game.tool === 'loop' && Boolean(state().flat);
const unpatterned = () => game.strokes.every((s) => s.void || s.pen); // nothing in this turn has a pattern of its own
// Smearing takes a drawing with the newest rules and something in it to smear.
const smearable = () => Boolean(state().flat && (state().body || (solo() && game.strokes.length)));
const smearing = () => game.tool === 'smear' && smearable();
const asks = (n, call) => (n === 1 && game.brought && game.strokes[0] === game.brought ? `Your line is down. Change its pattern, texture or color, or ${solo() ? 'draw the next one' : 'press Play'}.` : n > 1 && !call ? '' : n === 1 && filling() ? (game.strokes.length ? 'Tap an empty space to fill it.' : 'Tap the page to fill all of it.') : n === 1 && looping() ? 'Draw a line anywhere. Close it into a loop to fill it.' : callText(call, n, ground()));
function setTool(tool) {
  if (game.drawing) return;
  if (tool === 'move' && solo()) {
    if (game.strokes.length) lock();
    game.tool = 'move';
    return void catchUp().then(() => whisper('Drag a shape to move it. Tap to edit.'));
  }
  if (solo() && game.strokes.length && (tool === 'smear') !== (game.tool === 'smear')) { // what is there stays, and the other tool goes on from it
    lock();
    game.tool = tool;
    whispered = '';
    return void catchUp().then(() => { if (tool === 'smear') whisper('Drag across the drawing to smear it.'); });
  }
  if ((tool === 'smear') !== (game.tool === 'smear')) {
    [game.strokes, game.aside] = [game.aside, game.strokes];
    game.tool = tool;
    whispered = '';
    drawDraft();
    const kept = game.aside.length > 0;
    if (tool === 'smear') return whisper(kept ? 'What you drew waits until you leave Smear.' : 'Drag across the drawing to smear it.');
    if (kept) return whisper('Your smear waits until you pick Smear again.');
  }
  const last = game.strokes.at(-1), stuck = tool === 'under' && held() && forced();
  game.tool = tool;
  if (held() && sides() && ['under', 'over'].includes(tool)) { const { over: was, ...line } = last; game.strokes = [...game.strokes.slice(0, -1), tool === 'over' ? { ...line, over: 1 } : line]; }
  whispered = '';
  drawDraft();
  if (stuck || (tool === 'under' && held() && forced())) whisper('No room under the drawing there. Draw into a blank space instead.');
  else if (looping()) whisper(game.strokes.length ? 'Your next line stays a line. Close it into a loop to fill it.' : 'This line stays a line. Close it into a loop to fill it.');
  else if (sides() && !game.strokes.length && tool !== 'fill') whisper(tool === 'over' ? 'New shapes cover what they cross.' : 'New shapes never cover the drawing. Touch a shape to join it, or stay clear for an island.');
  if (!game.turns.length && !game.strokes.length) speak(true); // the first prompt says what to do with it
}
// The switch between a line and a filled space, and the options that go with it.
let toolNow = '';
function showTool() {
  const movable = solo() && !!(state().territories.length || game.strokes.length);
  if (!movable && game.tool === 'move') game.tool = 'under';
  $('tool').querySelector('[value=move]').hidden = !movable;
  const can = fillable(), two = sides(), low = two && roomy(), line = held(), soft = smearable(), pick = smearing() ? 'smear' : can && game.tool === 'fill' ? 'fill' : looping() ? 'loop' : two && (line ? line.over : onTop()) ? 'over' : 'under', now = [pick, can, two, low, unpatterned(), soft].join();
  $('tool').hidden = false;
  const active = game.tool === 'move' ? 'move' : pick, key = [now, movable, active].join();
  if (key === toolNow) return;
  toolNow = key;
  $('tool').querySelectorAll('button:not(#volume)').forEach((b) => { b.setAttribute('aria-pressed', b.value === active); b.disabled = b.value === 'fill' ? !can : b.value === 'under' && two && !low; });
  $('tool').classList.toggle('two', two);
  $('tool').querySelector('[value=over]').hidden = !two;
  $('tool').querySelector('[value=smear]').hidden = !soft;
  $('tool').querySelector('[value=loop]').hidden = !state().flat;
  const shown = $('tool').querySelectorAll('button:not([hidden])').length;
  $('tool').style.setProperty('--n', shown);
  $('tool').classList.toggle('many', shown > 3);
  $('under-name').textContent = two ? 'Under' : 'Line';
  tabs();
}
const any = (list) => list[Math.floor(Math.random() * list.length)];

function tiles(box, set, get, choose, group = box) {
  box.replaceChildren(...Object.entries(set).map(([key, { label, src, title = '' }]) => {
    const button = pressable([el('img', { src: src ?? `/icons/${key}.svg`, alt: '', width: 56, height: 56 }), el('span', { textContent: label })], key === get(), () => { choose(key); pressOnly(group, button); redraw(); }, { title, value: key });
    return button;
  }));
}
function slider(box, label, key, [min, max], from) {
  const input = el('input', { type: 'range', min, max, value: from[key] });
  input.addEventListener('input', () => { from[key] = Number(input.value); redraw(); });
  box.replaceChildren(el('label', { className: 'slide' }, el('span', { textContent: label }), input));
}

// ---------- textures drawn by hand ----------
// A texture that has not been played yet waits in this browser. Playing it gives it to both players.
const drafts = {
  at: (slot) => `texture:${game.id}:${slot}`,
  get: (slot) => { try { return JSON.parse(localStorage.getItem(drafts.at(slot))); } catch { return null; } },
  set: (slot, texture) => (texture ? localStorage.setItem(drafts.at(slot), JSON.stringify(texture)) : localStorage.removeItem(drafts.at(slot))),
};
const mineId = () => textureId(game.turns.length + 1);
// The machine invents one from a number. The turn that plays it keeps the number.
const invent = () => { game.made = { made: 1, seed: Math.floor(Math.random() * SEEDS) }; };

// The texture buttons wear the drawing's markers and the picked color rule, as the fill itself would.
// Until a new picture is ready, a button keeps the one it had.
const painted = new Map(), BLANK = 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"/>';
const boxNow = () => game.turns[0]?.box ?? game.box, lookNow = () => `${boxNow()}:${game.fill.rule}`;
const pictureOf = (key) => { const texture = key === 'made' ? game.made : key === mineId() ? game.texture : texturesIn(game.turns)[key]; return { id: texture ? JSON.stringify(texture) : key, tissue: key, texture }; };
const wear = (key) => painted.get(pictureOf(key).id)?.src ?? BLANK;
let paint = null;
function hang({ id, look, src }) {
  painted.set(id, { look, src });
  if (look !== lookNow()) return;
  for (const button of $('fills').querySelectorAll('button[value]')) if (pictureOf(button.value).id === id) button.querySelector('img').src = src;
}
function paintFills() {
  if (!paint) {
    const onPage = () => { paint = painter(hang); paintFills(); }; // for a browser that cannot paint away from the page
    try {
      const worker = new Worker('/swatch-worker.js', { type: 'module' });
      worker.onerror = () => { worker.terminate(); onPage(); };
      worker.onmessage = ({ data }) => hang(data);
      paint = (jobs) => worker.postMessage(jobs);
    } catch { return onPage(); }
  }
  const look = lookNow(), box = boxNow(), { rule, tissue } = game.fill;
  const jobs = [...$('fills').querySelectorAll('button[value]')].map((b) => pictureOf(b.value)).filter(({ id }) => painted.get(id)?.look !== look);
  paint(jobs.sort((a, b) => (b.tissue === tissue) - (a.tissue === tissue)).map((job) => ({ ...job, look, box, rule }))); // the picked one first
}

// The fills scroll in a box of their own: sideways on a phone, down on a wide screen. A soft edge says that there are more.
function fadeFills() {
  const box = $('fills'), down = box.scrollHeight - box.clientHeight > 2;
  const [at, size, all] = down ? [box.scrollTop, box.clientHeight, box.scrollHeight] : [box.scrollLeft, box.clientWidth, box.scrollWidth];
  box.classList.toggle('before', at > 4);
  box.classList.toggle('beyond', at + size < all - 4);
}
// Brings the picked fill into view without moving anything else.
function showFill() {
  const box = $('fills'), picked = box.querySelector('[aria-pressed=true]');
  if (!picked || !box.clientWidth) return;
  const a = box.getBoundingClientRect(), b = picked.getBoundingClientRect();
  if (b.left < a.left || b.right > a.right) box.scrollLeft += b.left - a.left - (a.width - b.width) / 2;
  if (b.top < a.top || b.bottom > a.bottom) box.scrollTop += b.top - a.top - (a.height - b.height) / 2;
  fadeFills();
}
$('fills').addEventListener('scroll', fadeFills, { passive: true });
new ResizeObserver(fadeFills).observe($('fills'));

function syncCutouts() {
  const solid = game.fill.tissue === 'solid';
  $('drawer').classList.toggle('solid', solid);
  $('solid-panel').hidden = !solid;
  if (solid) {
    const box = boxNow(), palette = $('solid-palette'), picker = $('solid-color');
    const choose = color => { game.fill.solid = color; redraw(); };
    picker.value = game.fill.solid ?? BOXES[box].colors[0];
    picker.oninput = () => choose(picker.value);
    if (palette.dataset.box !== box) {
      palette.dataset.box = box;
      palette.replaceChildren(...grounds(box).map(color => {
        const button = el('button', { type:'button', value:color, title:color, ariaLabel:color });
        button.style.background = color;
        button.onclick = () => choose(color);
        return button;
      }));
    }
    for (const button of palette.children) button.setAttribute('aria-pressed', button.value === picker.value);
  }
  const input = $('cutouts'), windows = game.fill.tissue === 'windows';
  input.disabled = windows;
  input.checked = windows || !!game.fill.cutouts;
}
function buildFills() {
  syncCutouts();
  $('cutouts').onchange = e => {
    if (e.target.checked) game.fill.cutouts = 1;
    else delete game.fill.cutouts;
    redraw();
  };
  const get = () => game.fill.tissue, open = edition() > 3;
  tiles($('tissues'), Object.fromEntries(Object.entries(TISSUES).map(([key, { label }]) => [key, { label, src: wear(key) }])), get, (key) => { game.fill.tissue = key; game.picked.tissue = true; }, $('fills'));
  $('hand').hidden = !open;
  if (!open) {
    $('hand-note').textContent = 'This drawing began before new textures. Start a new drawing to make your own.';
    return;
  }
  const shared = Object.entries(texturesIn(game.turns)).map(([key, texture]) => {
    const n = textureTurn(key), by = solo() ? 'Made in this drawing' : `${texture.made ? 'Invented by the machine for' : 'Drawn by'} ${turnAt(game.turns, n).author.name} in turn ${nth(n)}`;
    return [key, { label: `${solo() ? 'Stroke' : 'Turn'} ${nth(n)}`, src: wear(key), title: by }];
  });
  const set = Object.fromEntries([...(game.texture ? [[mineId(), { label: 'Yours', src: wear(mineId()), title: 'Your new texture' }]] : []), ...shared]);
  tiles($('hand'), set, get, (key) => { game.fill.tissue = key; game.fill.roll = 0; game.picked.tissue = true; }, $('fills')); // starts with one large sketch at the heart
  const pencil = el('button', { type: 'button', className: Object.keys(set).length ? '' : 'wide' }, el('img', { src: '/pencil.svg', alt: '', width: 56, height: 56 }), el('span', { textContent: game.texture ? 'Edit yours' : Object.keys(set).length ? 'Draw one' : 'Draw your own texture' }));
  pencil.addEventListener('click', makeTexture);
  $('hand').prepend(pencil, machineTile());
  $('hand-note').textContent = solo() ? 'What you make stays with this drawing.' : game.texture ? `Play yours in a turn and ${everyone().toLowerCase()} can use it from then on.` : shared.length ? `Made in this game. ${everyone()} can use them.` : `Once played, ${everyone().toLowerCase()} can use it.`;
}

// The first tap picks what the machine shows. Every tap after that has it invent another.
function machineTile() {
  const picture = el('img', { src: wear('made'), alt: '', width: 56, height: 56 });
  const button = pressable([picture, shuffleIcon(), el('span', { textContent: 'Machine' }), el('span', { textContent: 'Another' })], game.fill.tissue === 'made', () => {
    if (game.fill.tissue === 'made') invent();
    Object.assign(game.fill, { tissue: 'made', roll: 0 });
    game.picked.tissue = true;
    pressOnly($('fills'), button);
    paintFills();
    redraw();
  }, { title: 'A texture the machine invents. Tap again for another.', value: 'made', className: 'machine' });
  return button;
}

function shuffleIcon() {
  const icon = el('b');
  icon.innerHTML = '<svg aria-hidden="true" focusable="false" width="1em" height="1em" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 12a8 8 0 1 1-8-8h3m-3-3 3 3-3 3"/></svg>';
  return icon;
}
function addShuffle() {
  const shuffle = el('button', { type: 'button', className: 'shuffle' }, shuffleIcon(), 'Shuffle');
  shuffle.addEventListener('click', () => { game.fill.roll = (game.fill.roll + 1 + Math.floor(Math.random() * 98)) % 100; redraw(); });
  $('tissues').append(shuffle);
  paintFills();
  showFill();
}

function makeTexture() {
  if (game.busy) return;
  const box = boxNow(), { slot } = whoseTurn().player, own = steps().at(-1)?.grown ?? null;
  openMaker({
    start: game.sketch, box: BOXES[box],
    show: (strokes) => swatch(strokes.length ? { grown: 1, strokes } : null, { ...game.fill, roll: 0 }, box, own),
    keep: (strokes) => { game.sketch = strokes; },
    onUse: (strokes) => {
      game.texture = { grown: 1, strokes };
      drafts.set(slot, game.texture);
      Object.assign(game.fill, { tissue: mineId(), roll: 0 });
      game.picked.tissue = true;
      buildFills();
      addShuffle();
      redraw();
    },
  });
}

// Everything here changes the line being drawn now, in the order it matters: pattern, fill, color.
function buildControls(keep = false) {
  const own = keep && game.fill.tissue.startsWith('drawn') && !texturesIn(game.turns)[game.fill.tissue]; // filled with a sketch that is not played yet
  tiles($('habits'), PATTERNS, () => game.habit, (key) => { game.habit = key; });
  $('what').replaceChildren(...[['Outline', true], ['Outline and texture', false]].map(([label, edge]) => {
    const button = pressable(label, edge === game.edge, () => { game.edge = edge; pressOnly($('what'), button); redraw(); });
    return button;
  }));
  slider($('reach'), 'Wider', 'reach', LIMITS.reach, game);
  $('reach').querySelector('input').addEventListener('input', () => { if (smearing()) ringAt(game.strokes.at(-1)?.points.at(-1) ?? [SIZE / 2, high() / 2], 900); });

  // Start from any fill, so a new line is alive at once.
  if (!keep) game.fill = { ...game.fill, tissue: any(everyday), rule: any(Object.keys(RULES)), roll: Math.floor(Math.random() * 100) };
  if (!keep || !game.made) invent(); // a new one for every turn
  const { slot } = whoseTurn().player;
  const draft = drafts.get(slot);
  game.texture = draft && { ...draft, grown: 1 };
  game.sketch = draft?.strokes ?? [];
  if (own) game.fill.tissue = game.texture ? mineId() : any(everyday);
  buildFills();
  addShuffle();
  slider($('grain'), 'Finer', 'grain', LIMITS.grain, game.fill);

  if (!keep && !solo()) delete game.fill.opacity;
  const alpha = $('opacity').querySelector('input'), percent = $('opacity').querySelector('output');
  Object.assign(alpha, { min: LIMITS.opacity[0], max: LIMITS.opacity[1], value: game.fill.opacity ?? 100 });
  percent.value = alpha.value + '%';
  alpha.oninput = () => {
    percent.value = alpha.value + '%';
    if (alpha.valueAsNumber === 100) delete game.fill.opacity;
    else game.fill.opacity = alpha.valueAsNumber;
    redraw();
  };

  if (!keep && !solo()) { delete game.fill.shadow; delete game.shadowChosen; }
  const defaults = { strength: 54, distance: 49, blur: 22, angle: 47, light: 0 };
  if (!game.shadowChosen) game.fill.shadow = { auto: 1, ...defaults };
  const settings = { ...defaults, ...game.fill.shadow };
  const auto = $('shadow-auto'), cast = $('cast'), light = $('light-shadow');
  auto.checked = !!game.fill.shadow?.auto;
  delete settings.auto;
  cast.checked = !!game.fill.shadow;
  light.checked = !!settings.light;
  $('shadow-settings').hidden = !cast.checked;
  function updateShadow() {
    $('shadow-settings').hidden = !cast.checked;
    game.shadowChosen = true;
    if (cast.checked) game.fill.shadow = { ...settings, ...(auto.checked ? { auto: 1 } : {}), light: Number(light.checked) };
    else delete game.fill.shadow;
    redraw();
  }
  cast.onchange = auto.onchange = light.onchange = updateShadow;
  $('shadow-sliders').replaceChildren(...[
    ['strength', 'Strength', 1, 100, '%'], ['distance', 'Distance', 0, 60, ''],
    ['blur', 'Softness', 0, 40, ''], ['angle', 'Direction', 0, 360, '\u00b0'],
  ].map(([key, label, min, max, unit]) => {
    const input = el('input', { type: 'range', min, max, value: settings[key] });
    input.setAttribute('aria-label', label);
    const output = el('output', { value: settings[key] + unit });
    input.oninput = () => {
      settings[key] = input.valueAsNumber;
      output.value = settings[key] + unit;
      updateShadow();
    };
    return el('label', { className: 'slide' }, el('span', { textContent: label }), input, output);
  }));

  const hint = () => { $('rule-hint').textContent = RULES[game.fill.rule].hint; };
  $('rules').replaceChildren(...Object.entries(RULES).map(([key, { label }]) => {
    const button = pressable(label, key === game.fill.rule, () => { game.fill.rule = key; game.picked.rule = true; pressOnly($('rules'), button); hint(); paintFills(); redraw(); });
    return button;
  }));
  hint();
  $('box-step').hidden = game.turns.length > 0;
  $('boxes').replaceChildren(...Object.entries(BOXES).map(([key, { label, colors, dark }]) => {
    const swatch = el('span', { className: 'swatch', ariaHidden: true });
    swatch.append(...[dark, ...colors.slice(0, 6)].map((c) => { const i = el('i'); i.style.background = c; return i; }));
    const button = pressable([swatch, el('span', { textContent: label })], key === game.box, () => { game.box = key; pressOnly($('boxes'), button); buildGrounds(); paintFills(); redraw(); });
    return button;
  }));
  buildGrounds();
}

// The page behind the shapes can be any color in the box. Another box keeps the same place in the row.
// The outline color comes first: a new drawing starts on black.
const papers = (box) => { const list = grounds(box); return [list.at(-1), ...list.slice(0, -1)]; };
const background = () => { const list = papers(game.box); return list[game.ground] ?? list[0]; };
function buildGrounds() {
  const list = papers(game.box), now = background();
  $('grounds').replaceChildren(...list.map((color, i) => {
    const name = ['Outline color', 'Plain paper'][i] ?? `Marker ${i - 1}`;
    const button = pressable('', color === now, () => { game.ground = i; pressOnly($('grounds'), button); redraw(); }, { title: name, ariaLabel: name });
    button.style.background = color;
    return button;
  }));
}

// The turn as it would be sent, minus the signature.
function draftTurn(who) {
  const n = game.turns.length + 1, invented = game.fill.tissue === 'made', [first, ...rest] = steps().map((s) => s.line), more = rest.map(({ habit, reach, edge, ...line }) => line);
  const fill = { ...game.fill };
  if (fill.tissue === 'solid') delete fill.cutouts;
  else delete fill.solid;
  const wet = Boolean(first?.smear); // a smear has no filling
  return {
    v: edition(), game: game.id, mode: game.mode, n, prev: last()?.hash ?? '', author: { name: who.name, key: who.player.key },
    box: n === 1 ? game.box : null, fill: wet ? null : { ...fill, ...(invented ? { tissue: textureId(n) } : {}) }, line: first ?? null, ...(edition() > 3 ? { texture: wet ? null : invented ? game.made : game.fill.tissue === textureId(n) ? game.texture : null } : {}),
    ...(edition() > 4 ? { background: n === 1 ? background() : null } : {}),
    ...(edition() > 5 ? { house: n === 1 ? game.house : null, more: more.length ? more : null, seat: who.seat } : {}),
    ...(edition() > 6 ? { page: n === 1 ? game.page : null } : {}),
  };
}

let queued = false;
function redraw() { // at most one preview per frame, however fast a slider moves
  if (inspecting) {
    editing = inspecting;
    inspecting = null;
    showEditor();
  }
  syncCutouts();
  if (smearing() && game.strokes.length && wet?.view) return preview();
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => { queued = false; drawDraft(); });
}

// ---------- smearing ----------
// Under the finger, a picture of the drawing is pushed around on a mesh. The real shapes take its place once they are worked out.
let wet = null, wetTimer = 0, ringTimer = 0;
function soak() {
  if (wet?.of === state()) return;
  dry();
  const canvas = el('canvas', { className: 'motion wet', ariaHidden: true }), mine = wet = { of: state(), canvas, view: null }, paint = stage.wetPaint(game.turns, state().territories);
  $('sheet').append(canvas);
  canvas.addEventListener('webglcontextlost', () => { if (wet === mine) { mine.view = null; canvas.classList.remove('on'); } });
  import('./smear-view.js').then(({ makeSmear }) => (wet === mine ? makeSmear(canvas, paint) : null)).then((view) => {
    if (wet !== mine) return view?.close();
    mine.view = view;
    mine.ready?.();
  }).catch(() => {}); // the smear then appears when the finger lets go
}
function dry() {
  clearTimeout(wetTimer);
  $('ring').hidden = true;
  if (!wet) return;
  const { view, canvas } = wet;
  wet = null;
  view?.close();
  canvas.remove();
}
const wetLines = () => game.strokes.map(smearLine);
// Shows the smears at once, and works out the real shapes when nothing has changed for a moment.
function preview(wait = 180) {
  clearTimeout(wetTimer);
  if (wet?.view) { wet.view.set(wetLines(), game.edge); wet.canvas.classList.add('on'); }
  wetTimer = setTimeout(() => { if (!game.drawing) drawDraft(); }, wait);
}
// How wide the finger is.
function ringAt([x, y], ms = 0) {
  clearTimeout(ringTimer);
  Object.assign($('ring').style, { left: `${x / 10}%`, top: `${(y / high()) * 100}%`, width: `${game.reach / 5}%` });
  $('ring').hidden = false;
  if (ms) ringTimer = setTimeout(() => { $('ring').hidden = true; }, ms);
}
const touching = ({ body }, line) => { const { x, y, r } = pushes(line, high()); return x.some((v, i) => sample(body, v, y[i]) < r * 0.8); };
// The points a new smear may have, so that there are always some left for the smears after it.
const reel = () => LIMITS.drags - game.strokes.reduce((sum, s) => sum + s.points.length, 0) - 8 * (most() - 1 - game.strokes.length);

function drawDraft() {
  if (editing) {
    if (editing.target.record) return void (editing.view ? editing.view.refresh() : repaintSoon());
    editing.view?.refresh();
    const turns = [...game.turns, editTurn()];
    stage.show(turns, growAll(turns, state()).territories);
    queueDepth()
    return;
  }
  if (game.first || game.busy) return;
  clearTimeout(wetTimer);
  const who = whoseTurn(), live = who.state === 'draw', { body, territories, layer } = ground();
  $('canvas').classList.toggle('live', live);
  tint(game.turns.length ? groundColor(game.turns[0]) : background());
  $('chip').classList.remove('met');
  glow();
  if (!live) { stage.show(game.turns, territories); $('overlay').innerHTML = ''; whisper(''); hideTurn(); return; }

  const turn = draftTurn(who), call = callFor(game.turns, ground()), lines = steps().map((s) => s.line), now = lines.at(-1), room = most();
  if (smearing()) soak(); else dry();
  if (smearing()) stage.show(game.turns, (steps().at(-1)?.after ?? state()).territories); else stage.show([...game.turns, turn], [...territories, ...steps().map((s) => s.grown)]);
  let over = '';
  showTool();
  if (turn.n === 1 && $('call').textContent !== asks(1)) $('call').textContent = asks(1);
  const taps = filling();
  // A white line under each mark keeps it visible on any background.
  // Lines now grow from the newest layer only, so its edge is marked until one is drawn.
  if (smearing()) { const mine = wet; requestAnimationFrame(() => setTimeout(() => { if (wet === mine && !game.drawing) mine.canvas.classList.remove('on'); })); }
  if (layer && body && !now && !taps) over += edge();
  if (now && !now.void && !now.over && !now.smear && !now.pen) over += rims(joined(steps().at(-1).before, curve(now.points))); // the shapes it joins stay marked until it is played
  if (solo()) over = ''; // the page shows just the drawing
  else if (!smearing()) for (const { points, void: space, pen } of lines) {
    if (pen) continue; // it is on the page as it is
    const d = space ? '' : `M${curve(points).map((p) => p.map((v) => v.toFixed(1)).join(' ')).join('L')}`;
    if (d) over += `<path class="spine" d="${d}" stroke="#fff" stroke-width="7"/><path class="spine" d="${d}" stroke="var(--pen)" stroke-width="3"/>`;
    over += `<circle cx="${points[0][0]}" cy="${points[0][1]}" r="8" fill="var(--pen)" stroke="#fff" stroke-width="2.5"/>`;
  }
  $('overlay').innerHTML = over;
  const isles = islands(edition()), onto = layer ? 'newest layer' : 'drawing';
  $('submit').disabled = $('submit').hidden = $('undo').hidden = !now && !(solo() && game.turns.length);
  $('submit').textContent = lines.length > 1 ? `Play ${lines.length}` : 'Play';
  $('wipe').hidden = solo() || lines.length < 2;
  if (solo()) {
    $('submit').disabled = $('submit').hidden = true; // there is nobody to play it to
    deeds();
    if (now || drafted) keepSoon(); // also when the last stroke has just been taken back
    drafted = Boolean(now);
  }
  const met = now && call && answered(call, lines, ground());
  $('call-state').textContent = !call ? '' : met ? `Your ${now.void ? 'fill' : 'line'} answers this.` : now ? 'Not answered yet. You can still play it.' : '';
  $('chip').classList.toggle('met', Boolean(met));
  if (solo() && now && !now.smear && finished([...game.turns, turn])) return whisper('The page canâ€™t hold more strokes. This is the last one.');
  if (solo() && now && !now.smear && !now.void && turn.n <= 3) return whisper('Tap a shape to edit. Hold and drag to move.');
  if (solo() && turn.n > 3 && !(now && !now.smear && forced())) { if (opened()) settle(); return whisper(''); } // the hints are for the first strokes
  if (now && turn.n === 1 && $('say').classList.contains('on')) speak();
  if (smearing()) whisper(!now ? '' : lines.length < room ? solo() ? '' : `${house().strokes ? `Stroke ${lines.length} of ${room}. ` : ''}Smear again, or play.` : room > 1 ? '' : 'Smear again to replace this one.');
  else if (now) whisper([met && 'This answers the prompt.', now.pen ? (trace(now.points).closed ? hollow(now) ? 'The loop is filled. The one inside it stays empty.' : 'The loop is closed, so it is filled.' : 'An open line stays a line. Close a loop to fill it.') : now.void ? (turn.n === 1 && lines.length < 2 ? 'This fills the whole page.' : 'This fills the empty space.') : now.over ? (!state().flat ? 'This starts a new layer on top.' : forced() ? 'No room under the drawing there, so this goes over it.' : 'This lies on top.') : now.apart ? 'This is an island. It joins nothing.' : (body || lines.length > 1) && isles && (state().flat && !solo() ? 'This joins the outlined shape.' : `This joins the ${onto}.`), more(lines.length, room, taps)].filter(Boolean).join(' '));
  else if (taps) whisper(turn.n > 1 ? 'Tap an empty space to fill it.' : '');
  else if (looping()) whisper(turn.n > 1 && turn.n < 5 ? 'Draw a line. Close it into a loop to fill it.' : '');
  else if (sides() && onTop()) whisper(roomy() ? '' : 'No room is left under the drawing. Draw over it.');
  else if (sides()) whisper(turn.n < 5 ? 'Touch a shape to join it, or stay clear for an island.' : '');
  else whisper(layered() ? 'The page is full. Draw anywhere for a new layer.' : body && turn.n < 5 ? (isles ? `Join the ${onto}, or stay clear for an island.` : 'Draw into blank space, or on top of the drawing.') : '');
  if (opened()) settle();
}
// What else this turn can hold.
function more(used, room, taps) {
  if (solo()) return '';
  if (used < room) return taps && !voidsIn(footing()).length ? `Nothing is left to fill. Play, or pick ${sides() ? 'Over' : 'Line'} to draw on top.` : `${house().strokes ? `Stroke ${used} of ${room}. ` : ''}${taps ? 'Fill another space' : 'Draw another line'}, or play.`;
  if (taps && !game.strokes.at(-1).void) return 'Tap an empty space to fill it instead.';
  return room > 1 && (taps ? 'Tap another space to change this one.' : 'Draw again to replace this one.');
}
// Lights up the empty space that a tap at `point` would fill. Without a point it goes dark.
let lit = null;
function glow(point) {
  const from = point && filling() && footing(), spot = from && aim(from, point), space = spot ? voidAt(from, spot) : null, was = game.strokes.at(-1);
  const shown = space && !(was?.void && game.strokes.length >= most() && voidAt(from, game.steps.at(-1).line.points[0]) === space) ? space : null; // not one that is filled already
  if (shown !== lit) $('glow').innerHTML = shown ? `<path d="${loops(pour(from, shown).map((v) => -v), 0, 30).map((l) => `M${l.map((p) => p.map(Math.round).join(' ')).join('L')}Z`).join('')}"/>` : '';
  lit = shown;
  return spot;
}

// The shapes that a line joins: at every point where it touches the drawing, the one it touches.
function joined({ body, territories }, path, found = new Set()) {
  if (body) for (const p of path) {
    if (sample(body, ...p) > LIMITS.near) continue;
    const near = stack(territories).map((t) => [t, sample(t.phi, ...p)]);
    found.add((near.findLast(([, d]) => d <= 0) ?? near.reduce((a, b) => (b[1] < a[1] ? b : a)))[0]);
  }
  return found;
}
// A move or smear replaces phi. Keep preview paths off the shape so copies cannot inherit stale outlines.
const outlines = new WeakMap();
const rims = (found) => [...found].map(({ phi }) => {
  let d = outlines.get(phi);
  if (d === undefined) {
    d = loops(phi.map((v) => -v), 0, 200).map((l) => `M${l.filter((_, i) => i % 2 === 0).map((p) => p.map(Math.round).join(' ')).join('L')}Z`).join('');
    outlines.set(phi, d);
  }
  return `<path fill="none" stroke="#fff" stroke-width="11" stroke-linejoin="round" d="${d}"/><path fill="none" stroke="var(--pen)" stroke-width="6" stroke-linejoin="round" d="${d}"/>`;
}).join('');
const edge = () => { const s = state(); return (s.edge ??= ((d) => `<path fill="none" stroke="#fff" stroke-width="9" d="${d}"/><path fill="none" stroke="var(--pen)" stroke-width="4" stroke-dasharray="14 10" d="${d}"/>`)(loops(s.body, 0, 400).map((l) => `M${l.filter((_, i) => i % 2 === 0).map((p) => p.map(Math.round).join(' ')).join('L')}Z`).join(''))); };
const rim = () => { const s = footing(); return (s.rim ??= loops(s.body, 0, 400).flat().filter((p) => p[0] > 4 && p[0] < SIZE - 4 && p[1] > 4 && p[1] < high() - 4)); };
// Open spots for an island, for players who draw with the keyboard.
const SPOTS = [0.15, 0.325, 0.5, 0.675, 0.85];
const clear = () => SPOTS.flatMap((x) => SPOTS.map((y) => [x * SIZE, y * high()])).filter((p) => sample(footing().body, ...p) > 60);
// Turns a freehand stroke into the few whole-number points a turn stores, joined to the drawing.
function place(path) {
  const { body } = footing();
  let pts = path;
  if (body && !islands(edition()) && sample(body, ...pts[0]) > LIMITS.near - 6 && rim().length) pts = [rim().reduce((a, b) => (dist(a, pts[0]) < dist(b, pts[0]) ? a : b)), ...pts];
  return asPoints(pts, high());
}
const fine = (path) => asPoints(path, high(), LIMITS.pen, 16); // keeps the shape that the hand drew
// One more line, or a new last line when the turn has all it may have.
const addStroke = (stroke) => { if (!stroke.void && looping()) stroke.pen = 1; else if (!stroke.void && onTop()) stroke.over = 1; game.strokes = [...game.strokes.slice(0, most() - 1), stroke]; };

// A style change is its own signed action. Earlier geometry and later seeds stay intact.
function editTurn() {
  const line = { edit: editing.target.by };
  if (editing.pattern && (game.habit !== editing.target.habit || game.reach !== editing.width)) {
    Object.assign(line, { habit: game.habit, reach: game.reach });
  }
  return { ...draftTurn(whoseTurn()), line };
}
async function startEdit(target, view) {
  await catchUp();
  if (!canDraw() || !(target.record ? angledList().includes(target.record) : state().territories.includes(target))) return;
  releaseInspector();
  editing = loadObject(target);
  editing.view = view;
  showEditor();
  buildControls(true);
  tabs(editing.pattern ? 'pattern' : 'color');
  drawer(true);
  drawDraft();
}
function loadObject(target) {
  const { fill, picked, shadowChosen, made, habit, reach } = game;
  const original = target.record ? target.record.turn.fill : fillerOf(target, game.turns).fill;
  const pattern = !target.pen && !target.void;
  const width = target.record ? target.record.turn.line.reach : target.patternReach ?? turnAt(game.turns, target.by).line.reach;
  const selection = { target, original, tab, pattern, width, previous: { fill, picked, shadowChosen, made, habit, reach } };
  if (pattern) Object.assign(game, { habit: target.habit, reach: width });
  Object.assign(game, { fill: structuredClone(original), picked: {}, shadowChosen: true });
  return selection;
}
function showEditor() {
  $('game').classList.add('editing');
  $('edit-name').textContent = editing.target.record ? 'Edit 3D shape' : 'Edit stroke ' + editing.target.by;
  $('edit-bar').hidden = false;
  $('lift-object').disabled = Boolean(editing.target.record)
  if (editing.target.record) {
    editing.version = 0
    $('lift-object').checked = true
    $('object-depth').value = editing.target.record.depth
    $('object-depth').disabled = false
    $('object-depth').oninput = () => drawDraft()
    return
  }
  editing.key=stage.shown.get(editing.target.n).volumeKey
  editing.version=0
  editing.preview=relief.get(editing.key)
  $('lift-object').checked=editing.preview?editing.preview.up:!!allDepth
  $('object-depth').value=editing.preview?.depth??(allDepth||DEPTH)
  $('object-depth').disabled=!$('lift-object').checked
  $('lift-object').onchange=()=>{editing.touched=true;updateDepth(editing);editing.view?.refresh()}
  $('object-depth').oninput=()=>{editing.touched=true;queueDepth();editing.view?.refresh()}
}
async function finishEdit(save) {
  if (!editing || game.busy) return;
  const session=editing
  if(session.finishing)return
  clearTimeout(session.timer)
  if(save && !session.target.record){
    session.finishing=true
    const ok=await updateDepth(session)
    session.finishing=false
    if(ok===false || editing!==session)return
  }
  const { previous, original, tab: oldTab } = editing;
  const record = editing.target.record;
  if (record && save) { Object.assign(record, editedRecord()); keepAngled(); }
  const turn = save && !record ? editTurn() : null;
  if (turn && (turn.line.habit || JSON.stringify(turn.fill) !== JSON.stringify(original))) {
    game.busy = true;
    try {
      const sig = await sign(whoseTurn().player.keys, turn);
      const whole = await playerTurn({ ...turn, sig }, game.turns, new Date().toISOString(), state());
      setTurns([...game.turns, whole]);
      keepSoon();
    } catch (error) { showError(error.message); return; }
    finally { game.busy = false; }
  }
  // Left alone while everything is 3D, a shape keeps following that choice.
  if(save && !record && (session.touched || !allDepth)){
    const changedDepth = session.preview !== relief.get(session.key);
    if(session.preview)relief.set(session.key,session.preview)
    else relief.delete(session.key)
    if (changedDepth && solo()) keepSoon();
  }
  session.renderer?.then(r=>r.dispose(),()=>{})
  editing = null;
  Object.assign(game, previous);
  $('game').classList.remove('editing');
  $('edit-bar').hidden = true;
  $('lift-object').disabled = false;
  if (record) { paintAngled(); if (save) keepSoon(); }
  if (!desktop.matches || session.view) {
    drawer(false);
    tab = oldTab;
  }
  refresh(true);
  if (session.view && $('studio-host')) drawer(false);
  session.view?.done();
}
// Takes one shape out of a solo drawing. It is on the record like a move, so Undo brings the shape back.
async function removeShape(n) {
  if (!solo() || !canDraw() || game.busy) return false
  if (game.strokes.length) next()
  await catchUp()
  if (!state().territories.some(t => t.n === n)) return false
  game.busy = true
  try {
    const who = whoseTurn(), line = { smear: 1, move: n, gone: 1, reach: 45, points: [[0, 0], [0, 0]] }
    const turn = { ...draftTurn(who), line, texture: null, fill: null }
    const sig = await sign(who.player.keys, turn)
    const whole = await playerTurn({ ...turn, sig }, game.turns, new Date().toISOString(), state())
    setTurns([...game.turns, whole])
    return true
  } catch (error) { showError(error.message); return false }
  finally { game.busy = false; refresh(true); keepSoon() }
}
function bindCanvas() {
  $('delete-shape').onclick = async () => {
    if (!editing) return
    const { target: { n, record }, view } = editing
    await finishEdit(false)
    if (record) {
      const at = angledList().indexOf(record)
      if (at >= 0) angledList().splice(at, 1)
      keepAngled()
      paintAngled()
      view?.done(true)
    } else if (await removeShape(n)) view?.done(true)
  }
  $('apply-edit').onclick = () => finishEdit(true);
  $('cancel-edit').onclick = () => finishEdit(false);
  const svg = $('canvas');
  let kept = null; // the lines that were there when a new one began
  let wiped = null, far = 0, spent = false; // the smears that were there when a new one began, how far it has gone, and whether it has gone as far as it may
  let stroke = null, pointer = null, on = null, met = null, tap = false; // a tap picks an empty space, and can slide to another one before it lets go
  const point = (e) => { const b = svg.getBoundingClientRect(); return inside([((e.clientX - b.left) / b.width) * SIZE, ((e.clientY - b.top) / b.height) * high()]); };
  const ghost = () => {
    if (looping()) { // just the line, until it closes
      const points = fine(stroke), d = `M${trace(points).path.map((p) => p.map(Math.round).join(' ')).join('L')}`, width = penWidth(game.reach);
      const inside = `<path class="caught" d="${caught(points, high()).map((l) => `M${l.map((p) => p.map(Math.round).join(' ')).join('L')}Z`).join('')}"/>`;
      $('under').innerHTML = '';
      $('overlay').innerHTML = `${inside}<path class="spine" d="${d}" stroke="#fff" stroke-width="${width + 4}"/><path class="spine" d="${d}" stroke="var(--pen)" stroke-width="${width}"/>`;
      return;
    }
    const d = `M${stroke.map((p) => p.map(Math.round).join(' ')).join('L')}${stroke.length < 2 ? 'h.1' : ''}`;
    // The width it will grow to lies under the shapes or over them, just as the shape itself will. The shapes it joins light up.
    const wide = `<path class="spine" d="${d}" stroke="var(--pen)" stroke-width="${game.reach * 1.5}" opacity="${on.flat ? 0.45 : 0.16}"/>`, under = on.flat && !onTop();
    if (under) joined(on, stroke.slice(-1), met);
    $('under').innerHTML = under ? wide : '';
    $('overlay').innerHTML = `${under ? rims(met) : wide}<path class="spine" d="${d}" stroke="#fff" stroke-width="8"/><path class="spine" d="${d}" stroke="var(--pen)" stroke-width="4"/>`;
  };
  let hold, moving;
  svg.addEventListener('contextmenu', e => { if (solo()) e.preventDefault(); });
  function offerMove(e) {
    const list = stack(state().territories).reverse();
    const near = (e.pointerType === 'touch' ? 8 : 4) * SIZE / svg.getBoundingClientRect().width;
    const target = list.find(t => stage.shown.get(t.n)?.liftedImage && sample(t.phi,...stroke[0]) <= 0) ?? list.find(t => sample(t.phi,...stroke[0]) <= 0) ??
      list.find(t => !t.void && sample(t.phi,...stroke[0]) <= near);
    if (!target) return;
    const node = stage.shown.get(target.n)?.liftedImage ?? svg.querySelector('[data-territory="' + target.n + '"]');
    if (!node) return;
    const grab = () => {
      if (target.void) return;
      hold = null;
      if (!stroke || !canDraw()) return;
      moving = { node:stage.shown.get(target.n)?.liftedImage ?? node, target };
      $('overlay').innerHTML = $('under').innerHTML = '';
      moving.node.style.filter = 'drop-shadow(0 0 8px #fff) drop-shadow(0 0 5px #145aff)';
      svg.style.cursor = 'grabbing';
      whisper('Drag to move. Release to place.');
    };
    hold = { target, x:e.clientX, y:e.clientY, radius:e.pointerType === 'touch' ? 16 : 11, grab, start:e.timeStamp };
    if (game.tool === 'move') grab();
    else hold.timer = setTimeout(grab, 280);
  }
  function cancelHold() {
    clearTimeout(hold?.timer);
    hold = null;
  }
  const offset = e => moveBy(moving.target, point(e).map((v,i) => v-stroke[0][i]));
  async function drop(e) {
    const {node,target} = moving, shift = offset(e);
    moving = stroke = null;
    node.style.filter = svg.style.cursor = '';
    node.removeAttribute('transform');
    game.drawing = false;
    $('game').classList.remove('drawing');
    if (e.type !== 'pointerup' || !canDraw()) return catchUp();
    if (!shift.some(Boolean)) return startEdit(target);
    game.busy = true;
    try {
      await locking;
      stale = false;
      if (!state().territories.includes(target)) return;
      const who = whoseTurn(), start = shift.map(v => Math.max(0,-v));
      const line = { smear:1, move:target.n, reach:45, points:[start,start.map((v,i) => v+shift[i])] };
      const turn = { ...draftTurn(who), line, texture:null, fill:null };
      const sig = await sign(who.player.keys, turn);
      const whole = await playerTurn({ ...turn, sig }, game.turns, new Date().toISOString(), state());
      setTurns([...game.turns,whole]);
    } catch (err) { showError(err.message); }
    finally { game.busy = false; refresh(true); keepSoon(); }
    const active = opened() && activeObject();
    if (active && !desktop.matches) await startEdit(active);
  }
  svg.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false }); // no magnifier, and no swipe back from the edge
  svg.addEventListener('pointerdown', (e) => {
    showAll();
    $('say').classList.remove('on');
    if (!canDraw() || e.button || stroke) return;
    if (solo()) {
      const taps = filling();
      next();
      if (!canDraw() || (taps && !filling())) return void catchUp().then(() => { if (canDraw()) whisper('No empty space is left to fill, so draw on top.'); }); // the page has all it can hold
    }
    stroke = [point(e)];
    pointer = e.pointerId;
    svg.setPointerCapture(pointer);
    game.drawing = true;
    if ((tap = filling())) return void glow(stroke[0]);
    if (smearing()) return begin();
    $('game').classList.add('drawing');
    kept = game.strokes;
    game.strokes = game.strokes.slice(0, most() - 1);
    drawDraft();
    [on, met] = [base(), new Set()];
    if (solo()) offerMove(e);
    if (game.tool === 'move' || hold) return;
    ghost();
  });
  const begin = () => {
    $('game').classList.add('drawing');
    clearTimeout(wetTimer);
    soak();
    wiped = game.strokes;
    far = 0;
    game.strokes = game.strokes.slice(0, most() - 1);
    const show = () => { wet.view.set(wetLines(), game.edge); wet.canvas.classList.add('on'); for (let i = 1; i < stroke?.length; i++) wet.view.push(stroke[i - 1], stroke[i], game.reach); };
    if (wet.view) show(); else wet.ready = () => { if (wiped) show(); };
    ringAt(stroke[0]);
  };
  svg.addEventListener('pointermove', (e) => {
    if (!stroke && e.pointerType === 'mouse' && canDraw() && smearing()) return void ringAt(point(e));
    if (!stroke && e.pointerType === 'mouse' && canDraw() && filling()) return void glow(point(e));
    if (!stroke || e.pointerId !== pointer) return;
    if (hold && !hold.target.void && e.timeStamp - hold.start >= 200) {
      clearTimeout(hold.timer);
      hold.grab();
    }
    if (moving) return moving.node.setAttribute('transform', 'translate(' + offset(e).join(' ') + ')');
    if (game.tool === 'move') return;
    if (hold) {
      if (Math.hypot(e.clientX-hold.x,e.clientY-hold.y) <= hold.radius) return;
      cancelHold();
    }
    const p = point(e);
    if (tap) return void glow(p);
    if (spent || dist(p, stroke.at(-1)) < (wiped ? 2 : 5)) return;
    stroke.push(p);
    if (wiped) {
      if ((far += dist(p, stroke.at(-2))) > (reel() - 2) * 32) { stroke.pop(); spent = true; $('ring').hidden = true; return; } // the paint has run out
      ringAt(p); wet?.view?.push(stroke.at(-2), p, game.reach);
      return;
    }
    ghost();
  });
  const end = (e) => {
    const path = stroke, before = wiped, kept = game.strokes;
    stroke = wiped = null;
    spent = false;
    game.drawing = false;
    $('game').classList.remove('drawing');
    if (e.pointerType !== 'mouse') $('ring').hidden = true;
    if (!canDraw() || !smearing()) return catchUp();
    // A tap, or a smear beside the drawing, changes nothing.
    const line = length(path) < 14 ? null : { smear: 1, points: asPoints(path, high(), reel()) }, from = steps().at(-1)?.after ?? state();
    if (!line || !touching(from, { ...line, reach: game.reach })) { game.strokes = before; if (stale) catchUp(); else preview(0); return whisper(line ? 'Nothing to smear there. Drag on the drawing.' : 'Keep your finger down and drag.'); }
    game.strokes = [...kept, line];
    unsaved++;
    if (stale) catchUp(); else preview(60);
  };
  const finish = async (e) => {
    if (!stroke || e.pointerId !== pointer) return;
    const tapped = hold && Math.hypot(e.clientX-hold.x,e.clientY-hold.y) <= hold.radius && hold.target;
    cancelHold();
    if (tapped && e.type === 'pointerup' && canDraw()) {
      const at = stroke[0];
      stroke = null;
      game.drawing = false;
      $('under').innerHTML = $('overlay').innerHTML = '';
      $('game').classList.remove('drawing');
      const above = solo() && await angledAt(at, true); // a 3D shape lying on top takes the tap
      return startEdit(above ? angledTarget(above) : tapped);
    }
    // A tap on a shape that was drawn in 3D.
    if (solo() && !moving && !wiped && e.type === 'pointerup' && canDraw() && angledList().length && (tap ? !glow(point(e)) : length(stroke) < 24)) {
      const at = stroke[0], before = kept;
      const found = await angledAt(at);
      if (found && stroke?.[0] === at) {
        stroke = null;
        game.drawing = false;
        if (before && !tap) game.strokes = before;
        $('under').innerHTML = $('overlay').innerHTML = '';
        $('game').classList.remove('drawing');
        return startEdit(angledTarget(found));
      }
      if (!stroke) return;
    }
    if (moving) return drop(e);
    if (game.tool === 'move' || (solo() && !wiped && e.type !== 'pointerup')) {
      stroke = null;
      game.drawing = false;
      $('under').innerHTML = $('overlay').innerHTML = '';
      $('game').classList.remove('drawing');
      return catchUp();
    }
    if (wiped) return end(e);
    let missed = false, short = false;
    // A stray touch is not a line: it would grow into a dot.
    if (canDraw() && !tap) { if ((short = length(stroke) < 24)) game.strokes = kept; else addStroke({ points: looping() ? fine(stroke) : place(stroke) }); }
    else if (canDraw() && e.type === 'pointerup') {
      const spot = glow(point(e));
      if (spot) addStroke({ void: 1, points: [spot] }); else missed = true;
    }
    stroke = null;
    $('under').innerHTML = '';
    game.drawing = false;
    $('game').classList.remove('drawing');
    if (stale) await catchUp(); else drawDraft();
    if (short) whisper('Keep your finger down and draw a line.');
    if (missed) whisper('That spot is filled. Tap an empty space.');
  };
  for (const type of ['pointerup', 'pointercancel']) svg.addEventListener(type, finish);
  svg.addEventListener('pointerleave', () => { if (!stroke) { glow(); $('ring').hidden = true; } });

  let spot = 0, begun = null; // the line Enter just put down, which another Enter moves elsewhere
  svg.addEventListener('keydown', (e) => {
    if (game.tool === 'move' || !canDraw() || e.ctrlKey || e.metaKey || e.altKey) return;
    const by = e.shiftKey ? 80 : 40, move = { ArrowLeft: [-by, 0], ArrowRight: [by, 0], ArrowUp: [0, -by], ArrowDown: [0, by] }[e.key];
    const start = () => {
      const { body } = footing(), free = body && islands(edition()) && spot % 2 ? clear() : [];
      const around = free.length ? free : body ? rim() : [[0.5, 0.5], [0.3, 0.3], [0.7, 0.3], [0.7, 0.7], [0.3, 0.7]].map(([x, y]) => [x * SIZE, y * high()]);
      const p = around[Math.floor(((spot++ * 0.382) % 1) * around.length)].map(Math.round);
      return [p, inside([p[0], p[1] + 6])];
    };
    if (solo() && (e.key === 'Enter' || e.key === ' ') && game.strokes.at(-1) !== begun) {
      next();
      if (!canDraw()) return void catchUp();
    }
    const last = game.strokes.at(-1), others = game.strokes.slice(0, -1), now = last?.void || Boolean(last?.pen) !== looping() ? null : last?.points, enter = e.key === 'Enter' || e.key === ' ';
    if (smearing()) {
      if (e.key === 'Backspace') game.strokes = now?.length > 2 ? [...others, { ...last, points: now.slice(0, -1) }] : others;
      else if (move && now) {
        const p = now.at(-1), q = inside([p[0] + move[0], p[1] + move[1]]);
        if (dist(p, q) > 0 && reel() > 0) game.strokes = [...others, { ...last, points: [...now, q] }];
      } else if (enter || move) { // starts on a shape, and pushes a little way at once
        if (last && last === begun) game.strokes = others;
        const spots = state().territories.map((t) => t.line[t.line.length >> 1]), p = inside(spots[spot++ % spots.length]).map(Math.round), by = move ?? [p[0] > SIZE / 2 ? -40 : 40, 0];
        game.strokes = [...game.strokes.slice(0, most() - 1), begun = { smear: 1, points: [p, inside([p[0] + by[0], p[1] + by[1]])] }];
      } else return;
      e.preventDefault();
      showAll();
      if (game.strokes.length) ringAt(game.strokes.at(-1).points.at(-1), 900);
      return stale ? void catchUp() : redraw();
    }
    if (filling() && (enter || move)) {
      const from = last?.void && (move || others.length + 1 >= most()) ? steps().at(-1) : null, list = voidsIn(from ? from.before : footing()); // another space for this fill, or one more
      const next = from ? list.indexOf(voidAt(from.before, from.line.points[0])) + (e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 1) : 0, space = list.at(next % list.length);
      if (space) game.strokes = [...(from ? others : game.strokes.slice(0, most() - 1)), { void: 1, points: [heartOf(from ? from.before : footing(), space)] }];
    } else if (enter) {
      if (last && last === begun) game.strokes = others;
      addStroke(begun = { points: start() });
    } else if (e.key === 'Backspace') game.strokes = now?.length > 2 ? [...others, { ...last, points: now.slice(0, -1) }] : others;
    else if (move) {
      const points = now ?? start();
      if (points.length >= (looping() ? LIMITS.pen : LIMITS.points)) return e.preventDefault();
      const p = points.at(-1), q = inside([p[0] + move[0], p[1] + move[1]]);
      const longer = { ...(now ? last : {}), points: dist(p, q) > 0 ? [...points, q] : points };
      if (now) game.strokes = [...others, longer]; else addStroke(longer);
    } else return;
    e.preventDefault();
    showAll();
    if (stale) catchUp(); else redraw();
  });
}

// Ends any "only this hand" or "only this turn" view, so nothing on the canvas stays faded.
function showAll() {
  pressOnly($('hands'), null);
  $('ledger').querySelectorAll('[aria-expanded=true]').forEach((b) => { b.setAttribute('aria-expanded', false); b.nextElementSibling.hidden = true; });
  $('layers').classList.remove('focus');
}

function buildLedger() {
  const open = $('ledger').querySelector('[aria-expanded=true]')?.dataset.n;
  const focus = (match) => {
    $('layers').classList.toggle('focus', Boolean(match));
    $('layers').querySelectorAll('g[data-turn]').forEach((g) => g.classList.toggle('on', Boolean(match?.(Number(g.dataset.turn)))));
  };
  const only = (n) => (n && !game.turns[n - 1]?.end ? (m) => m === Number(n) : null);
  const pinned = () => {
    const hand = $('hands').querySelector('[aria-pressed=true]');
    return hand ? (n) => seatIn(turnAt(game.turns, n)) === Number(hand.value) : only($('ledger').querySelector('[aria-expanded=true]')?.dataset.n);
  };
  const say = (turn, i) => (turn.end && !finished(game.turns.slice(0, i + 1)) ? 'asked to finish' : (game.first?.describe ?? describe)(turn));
  const seats = [...new Set(drawnIn(game.turns).map(seatIn))].sort();
  const pressed = $('hands').querySelector('[aria-pressed=true]')?.value;
  $('hands').replaceChildren(...(seats.length > 1 ? seats : []).map((seat) => {
    const button = pressable(`Only ${nameAt(seat)}`, String(seat) === pressed, () => {
      if (game.busy) return;
      const on = button.getAttribute('aria-pressed') !== 'true';
      pressOnly($('hands'), on ? button : null);
      focus(pinned());
    }, { value: seat });
    button.style.setProperty('--who', penVar(seat));
    return button;
  }));
  const rows = game.turns.map((turn, i) => {
    const button = el('button', { type: 'button' });
    button.dataset.n = turn.n;
    button.append(el('span', { className: 'n', textContent: turn.end ? '' : nth(turn.n) }), el('span', {}, el('b', { textContent: turn.author.name }), ` ${say(turn, i)}`));
    const details = el('dl', { hidden: true });
    const row = (term, value) => details.append(el('dt', { textContent: term }), el('dd', {}, value));
    if (!turn.end && house().calls) row('Call', (game.first ? game.first.call(game.turns, i) : callText(turn.call, turn.n, groundOf(turn, game.states[i]))) + (turn.call ? (turn.answered ? ' Answered.' : ' Not answered.') : ''));
    row('Player ID', turn.author.kind === 'auto' ? 'Software, replayable from the turn before' : turn.author.id);
    row(!turn.end ? 'Drawn' : say(turn, i) === 'asked to finish' ? 'Asked' : 'Finished', new Date(turn.at).toLocaleString());
    row('Turn hash', turn.hash.slice(0, 16));
    if (game.repo && !here()) {
      const sha = game.commits.get(turn.n);
      const file = `games/${game.id}/turns/${String(turn.n).padStart(3, '0')}.json`;
      row('Commit', el('a', { href: `https://github.com/${game.repo}/${sha ? `commit/${sha}` : `commits/main/${file}`}`, textContent: sha ? sha.slice(0, 7) : 'Open on GitHub', target: '_blank', rel: 'noopener' }));
    }
    const set = (state) => { button.setAttribute('aria-expanded', state); details.hidden = !state; };
    set(String(turn.n) === open);
    button.addEventListener('click', () => {
      // A second tap meant for Play can land here while a turn is saved or grows.
      if (game.busy) return;
      const next = button.getAttribute('aria-expanded') !== 'true';
      showAll();
      set(next);
      focus(pinned());
    });
    button.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') focus(only(turn.n)); });
    button.addEventListener('pointerleave', () => focus(pinned()));
    const li = el('li', {}, button, details);
    li.style.setProperty('--who', penVar(seatIn(turn.end ? game.turns.find((t) => t.author.key === turn.author.key) : turn)));
    return li;
  });
  $('ledger').replaceChildren(...rows);
  focus(pinned());
  deeds(); // each time of being busy ends in a refresh
  $('animate').hidden = $('film').hidden = Boolean(game.first);
}

const deeds = () => { $('discard').hidden = !here(); $('fork').disabled = $('replay').disabled = $('download').disabled = $('film').disabled = $('animate').disabled = game.busy || !(game.turns.length || (solo() && game.strokes.length)); if (solo() && whoseTurn().state === 'draw') $('end').hidden = !(game.turns.length || game.strokes.length); };

async function makeCopy() {
  if (game.busy || game.drawing || editing) return;
  if (!solo() && (game.strokes.length || game.aside.length)) return showError('Play or undo your pending strokes before copying.');
  if (solo() && unsaved && !await keepAll()) return;
  const source = game.strokes.length ? [...game.turns, draftTurn(whoseTurn())] : game.turns;
  if (!source.length) return;
  game.busy = true;
  deeds();
  $('fork').textContent = 'Copying…';
  try {
    const { forkTurns } = await import('./lib/fork.js');
    const id = Array.from(crypto.getRandomValues(new Uint8Array(10)), b => 'abcdefghijklmnopqrstuvwxyz234567'[b % 32]).join('');
    const name = 'Copy', at = new Date().toISOString();
    const turns = await forkTurns(game.first ? game.first.traceFirst(source) : source, id, await identity('here:' + id + ':0'), name, at);
    const svg = renderDrawing(turns);
    if (angledList().length) localStorage.setItem('angled:' + id, JSON.stringify(angledList()));
    await saved.add({ id, relief: [...relief], angled: angledPrints, people: [name], house: houseOf(turns), page: pageOf(turns) > SIZE ? 'tall' : 'square', turns, at, svg });
    location.assign('/?here=' + id);
  } catch (error) {
    game.busy = false;
    $('fork').textContent = 'Make editable copy';
    deeds();
    showError('Could not copy this drawing. ' + error.message);
  }
}

let drawOn = 0; // the request to finish that someone here has put aside to draw on
function buildWait(turn) {
  const box = $('wait');
  box.replaceChildren();
  if (pending() && finishers().length && drawOn !== game.turns.length) {
    const yes = el('button', { type: 'button', className: 'primary', textContent: 'Agree to finish' }), on = el('button', { type: 'button', textContent: 'Draw on' });
    yes.addEventListener('click', askEnd);
    on.addEventListener('click', () => { drawOn = game.turns.length; refresh(true); });
    box.append(el('p', { textContent: `${askedBy()} would like to finish the drawing.` }), el('div', { className: 'row' }, yes, on));
  } else if (turn.state === 'join') {
    const input = el('input', { id: 'join-name', maxLength: 24, autocomplete: 'off' });
    const form = el('form', {}, el('label', { htmlFor: 'join-name', textContent: 'Your name, shown publicly on every turn you draw' }), input, el('button', { className: 'primary', textContent: 'Start drawing' }));
    form.style.cssText = 'display:grid;gap:.6rem';
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      try {
        const name = cleanName(input.value);
        if (name.toLowerCase() === game.turns[0].author.name.toLowerCase()) throw new Error('The other player already uses that name.');
        names.set(turn.player.slot, name);
        showError('');
        refresh();
      } catch (error) { showError(error.message); }
    });
    box.append(form);
  } else if (turn.state === 'invite') {
    const copy = el('button', { type: 'button', className: 'primary', textContent: 'Copy link' });
    const link = `${location.origin}/?g=${game.id}`;
    const field = el('input', { readOnly: true, value: link, ariaLabel: 'Link for the other player' });
    copy.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(link); copy.textContent = 'Copied'; } catch { field.select(); }
    });
    const pass = el('button', { type: 'button', textContent: 'They are next to me' });
    pass.addEventListener('click', async () => {
      localStorage.setItem(`guest:${game.id}`, '1');
      game.guest = await identity(`guest:${game.id}`);
      refresh();
    });
    // In open play nobody has to wait for the other one.
    const on = el('button', { type: 'button', textContent: 'Keep drawing' });
    on.addEventListener('click', () => { localStorage.setItem(`alone:${game.id}`, '1'); refresh(true); });
    box.append(el('p', { textContent: 'Send this link. The first person to draw takes the second seat.' }), field, el('div', { className: 'row' }, copy, house().play === 'open' ? on : pass));
  }
  box.hidden = !box.children.length;
}
function buildAfter() {
  $('after').replaceChildren(...(whoseTurn().state !== 'done' ? [] : [el('p', {}, el('a', { href: '/', textContent: 'Start a new drawing' })), ...[0, 1, 2, 3].filter(nameAt).map((seat) => {
    const called = game.turns.filter((t) => seatIn(t) === seat && t.call);
    return !called.length ? '' : el('p', { textContent: `${nameAt(seat)} answered ${called.filter((t) => t.answered).length} of ${called.length} prompts.` });
  })]));
}

const showError = (message) => { $('error').textContent = message; };

const askedBy = () => and([...new Set(game.turns.slice(game.turns.findLastIndex((t) => !t.end) + 1).map((t) => t.author.name))]);
let spoken = '';

// The front page links back to the drawing someone here is in the middle of.
function bookmark() {
  const href = here() ? `/?here=${game.id}` : `/?g=${game.id}`, ours = here() || game.turns.some((t) => [game.me, game.guest].some((p) => p?.key === t.author.key));
  if (finished(game.turns) || older()) { if (stored('last', {}).href === href) localStorage.removeItem('last'); }
  else if ((game.turns.length || (solo() && game.strokes.length)) && ours) localStorage.setItem('last', JSON.stringify({ href, next: nth(game.turns.length + 1), of: house().end }));
}

// `keep` leaves the lines and choices of the turn under way as they are.
function refresh(keep = false) {
  releaseInspector();
  const turn = whoseTurn(), n = game.turns.length + 1, drawing = turn.state === 'draw', open = house().play === 'open';
  $('game').style.setProperty('--pen', penVar(turn.seat));
  $('game').dataset.state = turn.state;
  if (turn.state === 'done') chip(count(drawnIn(game.turns).length)); else if (['draw', 'wait'].includes(turn.state)) chip(here() && open ? '' : turn.name, n); else chip(turn.state === 'watch' ? '' : 'Second player', n);
  const call = drawing && callFor(game.turns, ground());
  $('call').textContent = {
    draw: asks(n, call) || (solo() ? 'Draw on.' : open ? 'Draw whenever you like.' : `Your turn, ${turn.name}.`), wait: house().calls ? `Waiting for ${turn.name} to answer.` : `Waiting for ${turn.name} to draw.`,
    watch: `${nameAt(0)} and ${nameAt(1)} are drawing.`, invite: open ? 'Invite someone to draw with you.' : 'Invite someone to answer.',
    join: `${possessive(game.turns[0]?.author.name ?? '')} drawing is waiting for your ${open ? 'lines' : 'answer'}.`, done: !finished(game.turns) ? 'An unfinished drawing from earlier rules. Turns work differently now, so it stays as it was.' : game.first ? 'A drawing from the first edition of the game.' : 'The drawing is finished.',
  }[turn.state];
  if (!drawing) $('call-state').textContent = '';
  $('game').classList.toggle('solo', solo());
  $('who').hidden = !(here() && open && drawing) || solo();
  $('who').replaceChildren(...game.people.map(({ name }, seat) => {
    const short = game.people.filter((p) => p.name[0].toLowerCase() === name[0].toLowerCase()).length > 1 ? 2 : 1;
    const button = pressable([...name].slice(0, short).join(''), seat === game.who, () => { if (game.busy) return; game.who = seat; refresh(true); }, { title: name, ariaLabel: name });
    button.style.setProperty('--who', penVar(seat));
    return button;
  }));
  const can = finishers();
  $('asked').textContent = pending() && !can.length ? `${askedBy()} asked to finish. Waiting for ${and(others())} to agree or draw on.` : '';
  $('controls').hidden = !drawing;
  if (drawing) buildControls(keep);
  buildWait(turn);
  buildAfter();
  if (turn.state === 'done' && !game.first) act('Animate', animate); else act();
  tabs();
  $('invite').hidden = !(drawing && open && !here() && turn.seat === 0 && n > 1 && !nameAt(1));
  $('end').hidden = !can.length;
  $('end').disabled = false;
  $('end').replaceChildren(pending() ? 'Agree to finish' : 'Finish', pending() ? '' : ' drawing');
  if (!can.length) $('end-ask').close();
  buildLedger();
  drawDraft();
  if (desktop.matches && drawing) {
    if (!opened()) drawer(true);
    inspectActive();
  }
  bookmark();
  const now = [turn.state, n, turn.seat, $('call').textContent, $('asked').textContent].join('|');
  if (now === spoken) return;
  spoken = now;
  speak(['wait', 'watch', 'invite', 'join'].includes(turn.state) || (n === 1 && turn.state === 'draw'));
  if (solo() && drawing && n > 1) $('say').classList.remove('on');
}

// Draws whatever is new, then hands the canvas to the next player. In open play a turn can arrive while
// someone here is drawing, so lines that have not been played stay.
async function receive(turns) {
  const fresh = turns.slice(game.turns.length), keep = !game.optimistic && whoseTurn().state === 'draw' && (game.strokes.length > 0 || game.aside.length > 0 || house().play === 'open');
  if (!fresh.length) return;
  game.busy = true;
  showAll();
  $('overlay').innerHTML = '';
  whisper('');
  hideTurn();
  $('end').disabled = $('wait').hidden = true;
  $('controls').hidden = !keep;
  tabs();
  for (const turn of fresh) {
    const mine = game.optimistic === turn.n;
    if (turn.author.kind === 'auto') {
      $('game').style.setProperty('--pen', penVar(1));
      chip('Auto', turn.n);
      $('call').textContent = turn.call ? callText(turn.call, turn.n, groundOf(turn, state())) : 'Auto is drawing.';
      $('call-state').textContent = '';
      speak();
      await sleep(still() ? 0 : 500);
    } else if (keep && !turn.end) whisper(`${turn.author.name} drew a turn.`);
    setTurns([...game.turns, turn]);
    if (turn.end) continue; // nothing new to draw
    lay();
    tint(groundColor(game.turns[0]));
    buildLedger();
    if (mine) stage.show(game.turns, state().territories); else await stage.play(game.turns, state().territories, turn.n, game.states.at(-2).territories);
  }
  game.optimistic = null;
  if (!keep || whoseTurn().state !== 'draw') { game.strokes = []; game.aside = []; game.steps = []; if (['over', 'smear'].includes(game.tool)) game.tool = 'under'; } // covering or smearing the drawing is a choice for one turn
  game.busy = false;
  refresh(keep);
  if (here()) await shelve(game.turns, true).catch((error) => showError(error.message));
}

// Saves a drawing that stays on this device, with a picture of it for the front page.
async function shelve(turns, picture = false) {
  if (picture) game.svg = sheet(game.turns[0].box, stage.svg(game.turns, state().territories), groundColor(game.turns[0]), high());
  await saved.put({ id: game.id, people: game.people.map((p) => p.name), house: house(), relief: [...relief], angled: angledPrints, turns, at: turns.at(-1).at, svg: game.svg });
  $('publish').textContent = 'Saved on this device only.';
}

// ---------- drawing alone ----------
// Nobody waits for a turn, so there is no Play. The last stroke can still change. The next one locks it into the record as a
// turn of its own, signed like any other, and everything is saved on this device a moment after it is drawn.
let ready = null, locking = null, stale = false, keepTimer = 0, keeping = 0, unsaved = 0, drafted = false; // `unsaved` counts the changes since the last save
function keepSoon() {
  unsaved++;
  clearTimeout(keepTimer);
  keepTimer = setTimeout(keepAll, 500);
}
// The last stroke as a finished turn. It is worked out once and kept, so that the next stroke seldom waits for it.
function sealed() {
  const who = whoseTurn(), turn = draftTurn(who), key = JSON.stringify(turn), turns = game.turns, was = state();
  if (ready?.key !== key) ready = { key, turn, done: sign(who.player.keys, turn).then((sig) => playerTurn({ ...turn, sig }, turns, new Date().toISOString(), growAll(turns, was))) };
  return ready;
}
// The drawing goes on from the last stroke at once. Its signature follows, and `catchUp` waits for that.
function lock() {
  if (!steps().length) return;
  const { turn, done } = sealed(), turns = game.turns, { slot } = whoseTurn().player;
  clearTimeout(keepTimer);
  game.states.push({ ...after(game.steps.at(-1)), done: turn.n });
  game.turns = [...turns, turn];
  game.strokes = [];
  game.steps = [];
  game.brought = null;
  stale = true;
  if (turn.texture?.strokes) drafts.set(slot, null);
  if (game.fill.tissue === 'made') { game.fill.tissue = textureId(turn.n); game.made = null; }
  if (!game.picked.tissue) game.fill.tissue = any(everyday);
  if (!game.picked.rule) game.fill.rule = any(Object.keys(RULES));
  game.fill.roll = Math.floor(Math.random() * 100);
  locking = done.then((whole) => { game.turns = game.turns.with(turn.n - 1, whole); }, (error) => {
    game.turns = turns;
    game.states.length = turns.length + 1;
    showError(error.message);
  });
}
// Makes room for one more stroke. Smears that follow each other stay together for as long as they may.
function next() {
  if (game.strokes.length && (!smearing() || game.strokes.length >= most() || reel() < 40)) lock();
}
async function catchUp() {
  if (!stale) return drawDraft();
  stale = false;
  unsaved++;
  game.busy = true;
  await locking;
  game.busy = false;
  refresh(true);
  keepSoon();
}
// Saves all of it with the last stroke, and leaves that one open to change.
async function keepAll() {
  clearTimeout(keepTimer);
  if (game.busy || game.drawing || stale) { keepTimer = setTimeout(keepAll, 500); return; }
  const ticket = ++keeping, mark = unsaved, { strokes } = game, list = strokes.length ? [...game.turns, draftTurn(whoseTurn())] : game.turns;
  try {
    const shapes = (!strokes.length ? state() : after(steps().at(-1))).territories, turns = strokes.length ? [...game.turns, await sealed().done] : game.turns;
    if (ticket !== keeping) return; // a newer one is on its way
    game.svg = !list.length ? undefined : sheet(list[0].box, stage.svg(list, shapes), groundColor(list[0]), high());
    await saved.put({ id: game.id, people: game.people.map((p) => p.name), house: house(), page: game.tall ? 'tall' : 'square', relief: [...relief], angled: angledPrints, turns, at: turns.at(-1)?.at ?? new Date().toISOString(), svg: game.svg });
    if (turns.length === 1) navigator.storage?.persist?.().catch(() => {});
    $('publish').textContent = 'Saved on this device only.';
    if (ticket === keeping && mark === unsaved) unsaved = 0;
    try { sessionStorage.removeItem('line'); } catch { /* no line came along */ } // the one from the front page is saved now, and undoing it stays undone
    bookmark();
    return ticket === keeping && mark === unsaved;
  } catch (error) { showError(error.message); }
}
// Undo goes all the way back. Several smears in a row come off one by one.
function takeBack() {
  const turn = last();
  if (!turn || turn.end) return;
  game.turns = game.turns.slice(0, -1);
  game.states.length = game.turns.length + 1;
  game.steps = [];
  if (smears(turn) && !turn.line.move) {
    const lines = linesOf(turn).slice(0, -1);
    Object.assign(game, { strokes: lines.map(({ points }) => ({ smear: 1, points })), reach: turn.line.reach, edge: Boolean(turn.line.edge) });
    if (lines.length) game.tool = 'smear';
  }
  if (game.turns.length === 0) { game.house = houseOf([turn]); game.box = turn.box; game.page = pageOf([turn]); game.ground = Math.max(0, papers(turn.box).indexOf(turn.background)); game.states = [blank(game.page)]; if (game.tool === 'smear') game.tool = 'under'; }
  if (turn.texture) { // it goes back to where it was made
    const mine = game.fill.tissue === textureId(turn.n);
    if (turn.texture.made) game.made = turn.texture; else drafts.set(whoseTurn().player.slot, turn.texture);
    if (mine && turn.texture.made) game.fill.tissue = 'made';
  }
  whisper('');
  refresh(true);
  keepSoon();
}

// A turn goes to the server, which checks it and saves it. On a shared screen the same check runs here.
async function send(turn, turns) {
  if (!here()) return api('/api/turn', turn);
  const next = [...turns, await playerTurn(turn, turns, new Date().toISOString(), growAll(turns, state()))];
  await shelve(next);
  return { turns: next, commits: [] };
}

let watch = 0;
async function trackPublish(sha, n) {
  const ticket = ++watch;
  const link = game.repo ? el('a', { href: `https://github.com/${game.repo}/commit/${sha}`, textContent: sha.slice(0, 7), target: '_blank', rel: 'noopener' }) : sha.slice(0, 7);
  const say = (text) => $('publish').replaceChildren('Saved as commit ', link, text);
  say('. Republishing the site.');
  for (const start = Date.now(); Date.now() - start < 240_000;) {
    await sleep(4000);
    if (ticket !== watch) return;
    const build = await fetch('/data/build.json', { cache: 'no-store' }).then((r) => r.json()).catch(() => null);
    if (build?.turns[game.id] >= n) return say('. The site now includes it.');
  }
  say('. The site is still queued to republish.');
}

async function submit(event) {
  event.preventDefault();
  const who = whoseTurn();
  if (game.busy || solo() || who.state !== 'draw' || $('submit').disabled) return;
  showError('');
  const turn = draftTurn(who), { n } = turn;
  if (!turn.line) return;
  drawDraft(); // show exactly what is being sent, even when a change came in the same frame
  game.busy = $('end').disabled = true;
  game.optimistic = n;
  $('overlay').innerHTML = '';
  $('submit').disabled = true;
  $('submit').textContent = 'Saving';
  $('undo').hidden = $('wipe').hidden = $('tool').hidden = true;
  drawer(false);
  try {
    turn.sig = await sign(who.player.keys, turn);
    if (here() && n === 1) navigator.storage?.persist?.().catch(() => {}); // asks the browser not to clear it by itself
    const { turns, commits } = await send(turn, game.turns);
    if (turn.texture?.strokes) drafts.set(who.player.slot, null);
    commits.forEach((sha, i) => game.commits.set(n + i, sha));
    if (!here()) {
      history.replaceState(null, '', `/?g=${game.id}`);
      trackPublish(commits.at(-1), turns.length);
    }
    await receive(turns);
  } catch (error) {
    game.busy = $('end').disabled = false;
    game.optimistic = null;
    const beaten = error.status === 409 && house().play === 'open';
    showError(beaten ? '' : error.message);
    if (error.status === 409) await sync().catch(() => {});
    drawDraft();
    if (beaten && whoseTurn().state === 'draw') showError('Someone drew at the same moment. Your lines are still here, so play them again.');
  }
}

// ---------- the way home ----------
// Turns that are played stay where they are. Only what is drawn and not played yet would be lost, so then it asks first.
function bindLeave() {
  const discard = $('discard-ask')
  $('discard').onclick = () => { $('discard-error').hidden = true; discard.showModal() }
  $('discard-no').onclick = () => discard.close()
  $('discard-yes').onclick = async () => {
    $('discard-yes').disabled = true
    // Stop any save on its way from putting the drawing back.
    clearTimeout(keepTimer)
    keeping++
    unsaved = 0
    game.busy = true
    try { await saved.drop({ id: game.id, people: game.people.map(p => p.name) }) }
    catch (error) {
      $('discard-error').textContent = error.message
      $('discard-error').hidden = false
      $('discard-yes').disabled = game.busy = false
      return
    }
    clearTimeout(keepTimer)
    try {
      sessionStorage.removeItem('line')
      if (stored('last', {}).href === '/?here=' + game.id) localStorage.removeItem('last')
    } catch { /* storage may be restricted */ }
    location.replace('/#gallery')
  }
  const restart = $('restart-ask'), confirm = $('restart-yes'), cancel = $('restart-no');
  $('restart').onclick = () => {
    if (!solo() || !canDraw() || game.drawing || stale) return;
    $('restart-error').hidden = true;
    restart.showModal();
  };
  cancel.onclick = () => restart.close();
  restart.oncancel = e => { if (confirm.disabled) e.preventDefault(); };
  confirm.onclick = async () => {
    if (confirm.disabled || !solo() || !canDraw()) return;
    confirm.disabled = cancel.disabled = true;
    // Invalidate pending autosaves before replacing this same local record.
    clearTimeout(keepTimer);
    keeping++;
    game.busy = true;
    try {
      await saved.put({ id: game.id, people: game.people.map(p => p.name), house: house(), page: game.tall ? 'tall' : 'square', turns: [], at: new Date().toISOString() });
    } catch (error) {
      $('restart-error').textContent = error.message;
      $('restart-error').hidden = false;
      keepSoon();
      return;
    } finally {
      game.busy = false;
      confirm.disabled = cancel.disabled = false;
    }
    clearTimeout(keepTimer);
    unsaved = 0;
    drafted = false;
    relief.clear();
    angled = []; keepAngled();
    painting++; angledPrints = {}; showAngled();
    ready = locking = null;
    const box = boxNow(), ground = Math.max(0, papers(box).indexOf(game.turns[0]?.background ?? background()));
    Object.assign(game, { box, ground, house: house(), turns: [], strokes: [], aside: [], steps: [], brought: null, svg: undefined });
    if (game.tool === 'smear') game.tool = 'under';
    if (game.fill.tissue.startsWith('drawn')) game.fill.tissue = 'contour';
    try {
      sessionStorage.removeItem('line');
      if (stored('last', {}).href === '/?here=' + game.id) localStorage.removeItem('last');
    } catch { /* storage may be restricted */ }
    restart.close();
    dry();
    stage.clear();
    fit();
    whisper('');
    refresh(true);
  };
  let to = '/#';
  for (const link of $('game').querySelectorAll('#leave, .ways a')) link.addEventListener('click', async (e) => {
    if (!(game.strokes.length || game.aside.length || unsaved) || e.button || e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    to = link.href;
    if (solo()) { // it is saved as it is drawn, so there is nothing to ask
      let tries = 0;
      do { await keepAll(); if (unsaved) await sleep(100); } while (unsaved && ++tries < 50); // the last stroke may still be on its way
      if (!unsaved) location.href = to;
      else { $('leave-text').textContent = 'This device could not save your last stroke, so it will be lost.'; $('leave-ask').showModal(); }
      return;
    }
    $('leave-text').textContent = game.optimistic ? 'Your turn is still being saved. Leave now and it may be lost.' : `What you drew is not played yet, so it will be lost.${game.turns.length ? ' The turns before it stay.' : ''}`;
    $('leave-ask').showModal();
  });
  $('leave-yes').addEventListener('click', () => { location.href = to; });
  $('leave-no').addEventListener('click', () => $('leave-ask').close());
}

// ---------- finishing early ----------
function endText() {
  const left = others(), unplayed = game.strokes.length || game.aside.length ? ' What you have not played is left out.' : '', stays = solo() ? 'It stays as it is now, and you canâ€™t add to it after that.' : `It stays as it is now, with ${count(drawnIn(game.turns).length)}. Nobody can add to it after that.`;
  $('end-title').textContent = left.length ? 'Ask to finish this drawing?' : here() && !solo() && !house().end ? 'Does everyone want to finish?' : 'Finish this drawing now?';
  $('end-text').textContent = left.length ? `${and(left)} can agree, or draw on to carry on with it.${unplayed}` : stays + unplayed;
  $('end-yes').textContent = left.length ? 'Ask to finish' : 'Finish drawing';
}
function askEnd() {
  if (game.busy || !finishers().length) return;
  drawer(false);
  endText();
  $('end-error').textContent = '';
  $('end-ask').showModal();
}

async function endDrawing() {
  const list = finishers();
  if (game.busy || !list.length) return;
  let turns = game.turns, answer;
  game.busy = $('end-yes').disabled = $('end-no').disabled = true;
  $('end-error').textContent = '';
  $('end-yes').textContent = 'Saving';
  try {
    for (const { player, name, seat } of list) {
      const v = turns[0].v, turn = { v, game: game.id, mode: game.mode, n: turns.length + 1, prev: turns.at(-1).hash, author: { name, key: player.key }, box: null, fill: null, line: null, ...(v > 5 ? { house: null, more: null, seat } : {}), ...(v > 6 ? { page: null } : {}), end: 1 };
      turn.sig = await sign(player.keys, turn);
      answer = await send(turn, turns);
      turns = answer.turns;
      if (!here()) { game.commits.set(turn.n, answer.commits[0]); trackPublish(answer.commits[0], turns.length); }
    }
    $('end-ask').close();
    showError('');
    game.busy = false;
    await receive(turns);
  } catch (error) {
    game.busy = false;
    $('end-error').textContent = error.message;
    if (turns.length > game.turns.length) await receive(turns);
    if (error.status === 409) await sync().catch(() => {});
    if (finishers().length) endText();
  }
  $('end-yes').disabled = $('end-no').disabled = false;
}

async function sync() {
  const { turns } = await api(`/api/game?id=${game.id}`);
  if (!game.busy && !game.drawing) await receive(turns);
}

async function replay() {
  if (game.busy) return;
  game.busy = true;
  $('replay').disabled = true;
  drawer(false);
  hideTurn();
  act();
  whisper('');
  showAll();
  $('overlay').innerHTML = '';
  if (game.first) {
    const parts = [...$('layers').children];
    $('layers').replaceChildren();
    for (const part of parts) { $('layers').append(part); await sleep(350); }
  } else {
    stage.clear();
    for (const { n } of drawnIn(game.turns)) { await stage.play(game.turns, game.states[n].territories, n, game.states[n - 1].territories); await sleep(still() ? 350 : 120); }
  }
  game.busy = false;
  refresh(true);
}

// The drawing's turns flow around each other. The turn under way waits, exactly as it is, until this is closed.
let motion = null;
async function animate() {
  if ($('volume-print')?.childElementCount && $('volume').playScene) return $('volume').playScene(true)
  if (game.busy || game.first || !game.turns.length) return;
  game.busy = true;
  showAll();
  $('overlay').innerHTML = '';
  const turns = drawnIn(game.turns);
  whisper('');
  hideTurn();
  $('wait').hidden = true;
  stage.show(game.turns, state().territories); // without the line that has not been played
  $('replay').disabled = $('download').disabled = $('film').disabled = $('animate').disabled = true;
  $('game').classList.add('moving');
  $('motion').hidden = false;
  drawer(false);
  tabs();
  let stopped = false;
  const stop = (problem = '') => {
    stopped = true;
    motion?.close();
    motion = null;
    $('motion').hidden = true;
    $('game').classList.remove('moving');
    drawer(false);
    showError(problem);
    game.busy = false;
    refresh(true);
  };
  $('motion-close').onclick = () => stop();
  try {
    const { setInMotion } = await import('./motion.js');
    if (stopped) return;
    motion = setInMotion({ turns, sheet: $('sheet'), say: (text) => { $('motion-now').textContent = text; }, hint: whisper, onFail: stop });
  } catch { if (!stopped) stop('The motion did not load. Check your connection and try again.'); }
}

function download() {
  const svg = game.first ? game.first.renderSvg(game.turns) : renderDrawing(game.turns, 'c', state());
  const url = URL.createObjectURL(new Blob([withAngled(svg)], { type: 'image/svg+xml' }));
  el('a', { href: url, download: `countershape-${game.id}.svg` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function film() {
  if (game.busy || game.first || !game.turns.length) return;
  try {
    const { openVideo } = await import('./video.js');
    if (waiting()) await liftAll();
    const lifted=state().territories.some(t=>relief.get(stage.shown.get(t.n)?.volumeKey)?.up)
    const volume=lifted || (solo() && angledList().length) ? async (size,mode,independent)=>{
      await import('./volume.js')
      const {volumeItems}=await import('./volume-items.js')
      const scene=volumeItems(game.turns,state())
      for(const item of scene){const saved=relief.get(item.key);if(saved?.up)item.saved=saved}
      for(const record of solo() ? angledList() : [])scene.push(await angledItem(record,game.turns))
      return window.volume(scene,pageOf(game.turns),groundColor(game.turns[0]),0,true,{size,mode,independent,angle:videoAngle})
    } : null
    openVideo({volume, id: game.id, turns: [...game.turns], states: [...game.states] });
  } catch { showError('The video maker did not load. Check your connection and try again.'); }
}

// A saved drawing appears one territory at a time while it is worked out. From the gallery it is
// played turn by turn, as it was drawn, until it ends or someone skips ahead.
async function open(turns, watch = false) {
  game.mode = turns[0].mode;
  game.states = [blank(pageOf(turns))];
  if (turns[0].v === 1) {
    game.first = await import('./first.js');
    game.turns = turns;
    tint('#fdfdfb');
    $('layers').innerHTML = game.first.layers(turns);
  } else {
    tint(groundColor(turns[0]));
    let skipped = !watch, rest = 0; // a page with many shapes takes long to paint, so most of the time goes to working them out
    if (watch) {
      act('Skip', () => { skipped = true; act(); stage.hurry(); });
      $('call').textContent = 'How this drawing grew.';
      speak();
    }
    game.busy = true;
    for (const turn of turns) {
      while (!skipped && document.hidden) await sleep(500);
      setTurns(turns.slice(0, turn.n));
      if (turn.n === 1) lay();
      if (skipped || turn.end) {
        const from = performance.now();
        if (from < rest) { await sleep(0); continue; }
        stage.show(turns, state().territories);
        await frame();
        rest = performance.now() + 3 * (performance.now() - from);
        continue;
      }
      $('game').style.setProperty('--pen', penVar(seatIn(turn)));
      chip(turn.author.name, turn.n);
      buildLedger();
      $('replay').disabled = $('download').disabled = $('film').disabled = $('animate').disabled = true;
      await stage.play(turns, state().territories, turn.n, game.states.at(-2).territories);
      if (!skipped) await sleep(still() ? 350 : 300);
    }
    stage.hurry(false);
    game.busy = false;
  }
  (game.first?.audit ?? checkChain)(turns).then((problem) => { if (problem) showError(`This drawingâ€™s record does not check out: ${problem}.`); });
}

async function play(params) {
  document.documentElement.className = 'playing';
  $('game').hidden = false;
  tint(background());
  game.busy = true; // nothing is drawn until the drawing and its players are here
  bindScreen();
  bindLeave();
  stage = makeStage($('layers'), 'game');
  const sorry = (message) => {
    $('call').textContent = message;
    speak(true);
    $('menu').hidden = true;
    $('chip').hidden = true;
    $('wait').replaceChildren(el('a', { href: '/', textContent: 'Start a new drawing' }));
    $('wait').hidden = false;
  };
  if (params.has('here')) {
    const record = await saved.get(params.get('here')).catch(() => null);
    if (!record) return sorry('This drawing is not on this device. Drawings made on one screen stay where they were made.');
    Object.assign(game, { id: record.id, mode: 'here', house: record.house, svg: record.svg, tall: record.page === 'tall' });
    game.people = await Promise.all(record.people.map(async (name, seat) => ({ ...(await identity(`here:${record.id}:${seat}`)), name })));
    for (const [key, value] of record.relief ?? []) relief.set(key, value);
    angledPrints = record.angled ?? {};
    if (record.turns.length) await open(record.turns);
    game.who = drawnIn(record.turns).at(-1)?.seat ?? 0;
  } else {
    game.id = params.get('g');
    game.me = await identity('me');
    if (localStorage.getItem(`guest:${game.id}`)) game.guest = await identity(`guest:${game.id}`);
    const fresh = params.get('new');
    if (fresh) {
      if (!names.get('me')) return location.replace('/');
      game.mode = fresh === 'duo' ? 'duo' : 'auto';
      game.house = readHouse(params.get('house'), game.mode);
      game.tall = params.get('page') === 'tall';
    }
    try {
      const { turns } = await api(`/api/game?id=${game.id}`);
      const watch = params.has('watch');
      if (watch) history.replaceState(null, '', `/?g=${game.id}`); // a reload or a shared link opens it at once
      await open(turns, watch);
    } catch (error) {
      if (!(fresh && error.status === 404)) return sorry(error.message);
    }
  }
  bindCanvas();
  $('tool').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
    if (game.busy) return;
    releaseInspector();
    setTool(b.value);
    inspectActive();
  }));
  bindMaker();
  $('controls').addEventListener('submit', submit);
  window.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.isComposing || e.key.toLowerCase() !== 'z' || !(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
    if (e.target.isContentEditable || e.target.closest('textarea, select, input:not([type=range]):not([type=checkbox])') || document.querySelector('dialog[open]')) return;
    const undo = $('undo');
    if (undo.hidden || undo.disabled || !undo.getClientRects().length || game.drawing || !canDraw()) return;
    e.preventDefault();
    if (!e.repeat) undo.click();
  });
  $('undo').addEventListener('click', () => { if (game.busy) return; if (solo() && !game.strokes.length) return takeBack(); game.strokes = game.strokes.slice(0, -1); drawDraft(); });
  $('wipe').addEventListener('click', () => { if (game.busy) return; game.strokes = []; drawDraft(); });
  $('invite').addEventListener('click', () => { if (game.busy) return; localStorage.removeItem(`alone:${game.id}`); refresh(true); });
  const all = (run) => async () => { if (solo() && !game.busy && game.strokes.length) { lock(); await catchUp(); } run(); }; // with the last stroke
  $('end').addEventListener('click', all(askEnd));
  $('end-yes').addEventListener('click', endDrawing);
  $('end-no').addEventListener('click', () => $('end-ask').close());
  $('replay').addEventListener('click', all(replay));
  $('animate').addEventListener('click', all(animate));
  $('download').addEventListener('click', all(download));
  $('fork').onclick = makeCopy;

  let extras = [], selected = null
  const prints = document.createElementNS('http://www.w3.org/2000/svg','g')
  prints.id='volume-print'
  $('layers').after(prints)
  const front = document.createElementNS('http://www.w3.org/2000/svg','g')
  front.id='angled-over'
  prints.after(front)
  $('layers').refreshVolume = () => {
    const pictures = []
    function add(src) {
      const img = document.createElementNS(prints.namespaceURI,'image')
      img.setAttribute('href',src)
      img.setAttribute('width','1000')
      img.setAttribute('height',$('canvas').viewBox.baseVal.height)
      pictures.push(img)
      return img
    }
    const entries = [...stage.shown.values()].sort((a,b)=>a.node.compareDocumentPosition(b.node)&4?-1:1)
    for (const entry of entries) {
      const {node,volumeKey,territory}=entry
      entry.liftedImage=null
      const saved=editing?.key===volumeKey && (!allDepth || (editing.preview && !editing.preview.auto)) ? editing.preview : relief.get(volumeKey)
      node.classList.toggle('lifted',Boolean(saved?.removed || saved?.print))
      if(saved?.print){
        const img=entry.liftedImage=add(saved.print)
        const [x,y]=translation(territory),[ox,oy]=saved.origin??[0,0]
        img.setAttribute('x',x-ox)
        img.setAttribute('y',y-oy)
      }
    }
    for(const extra of extras) add(extra.saved.print)
    prints.replaceChildren(...pictures)
    if(waiting()) liftAll()
  }
  const button3d = $('volume')
  if(solo()){
    $('tool').append(button3d)
    button3d.className=''
    button3d.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2 21 7v10l-9 5-9-5V7Z M3 7l9 5 9-5M12 12v10"/></svg>3D'
    $('tool').setAttribute('aria-label','Drawing and 3D tools')
    toolNow=null
    $('tool').addEventListener('click',event=>{
      const target=event.target.closest('button')
      if(!target || target===button3d || !$('studio-host'))return
      const choose=$('studio-host').choose
      if(choose && ['under','over','loop'].includes(target.value)){event.stopImmediatePropagation();choose(target.value);return}
      if(button3d.disabled){event.stopImmediatePropagation();return}
      button3d.click()
      target.focus()
    },true)
  }
  window.addEventListener('keydown', event => {
    if (event.key === 'Escape' && $('studio-host')) button3d.click()
  })
  button3d.addEventListener('click', () => button3d.playScene(false))
  button3d.playScene = async (playing) => {
    const active = $('studio-host')
    if (active) return active.firstElementChild?.shadowRoot?.querySelector('#exit')?.click()
    if (game.busy || game.drawing || editing || $('game').classList.contains('moving')) return
    if (game.first) return showError('3D is available for newer drawings.')
    if (waiting()) { button3d.disabled = true; await liftAll(); button3d.disabled = false }
    if (opened()) drawer(false)
    const host = document.createElement('div')
    host.id = 'studio-host'
    const docked=solo() && !playing && !$('tool').hidden
    const previous=$('tool').querySelector('[aria-pressed=true]')
    if(docked){
      host.className='docked'
      previous?.setAttribute('aria-pressed','false')
    }
    button3d.disabled = true
    $('board').append(host)
    const close = () => {
      host.restore?.()
      host.remove()
      button3d.disabled = false
      button3d.setAttribute('aria-pressed','false')
      if(docked)previous?.setAttribute('aria-pressed','true')
      button3d.focus()
      if(docked) paintAngled()
    }
    try {
      await import('./volume.js')
      const { volumeItems } = await import('./volume-items.js')
      const turns = game.turns.slice()
      let territories = state()?.territories || []
      if (game.strokes.length) {
        const draft = steps()
        turns.push(draftTurn(whoseTurn()))
        territories = smearing() ? draft.at(-1)?.after?.territories ?? territories :
          [...territories,...draft.map(step => step.grown).filter(Boolean)]
      }
      const items = turns.length ? volumeItems(turns,{territories}) : []
      const keys = items.map((item,index) => {

        const saved = relief.get(item.key)
        item.saved = saved?.up || saved?.removed ? saved : undefined
        if (item.saved && !item.saved.removed) item.form = item.saved.form
        return item.key
      })
      const scene = items.filter(item => !item.saved?.removed).concat(extras)

      host.close=angle=>{if(!playing && angle)videoAngle=angle;close()}
      const drawn = []
      if (solo()) for (const record of angledList()) drawn.push(await angledItem(record, turns))
      scene.push(...drawn)
      await window.volume(scene, turns.length ? pageOf(turns) : game.tall ? 1600 : 1000, undefined, typeof selected==="number" ? selected : scene.findIndex(o=>o.key===selected), playing)
      if (docked) bindAngled(host, turns, drawn)
      button3d.disabled=false
      button3d.setAttribute('aria-pressed','true')
    } catch(error) {
      console.error(error)
      close()
      showError('Could not open 3D. Check that WebGL is available.')
    }
  }
  $('film').addEventListener('click', all(film));
  bindAll();
  document.addEventListener('visibilitychange', () => { if (document.hidden && solo() && unsaved) keepAll(); }); // a phone may close the page at any time after this
  game.busy = false;
  const line = !game.turns.length && broughtLine(game.id); // drawn on the front page
  if (line) {
    Object.assign(game, { box: line.box, habit: Object.hasOwn(PATTERNS, line.habit) ? line.habit : 'swell', reach: line.reach, fill: line.fill, page: line.page, strokes: [game.brought = { points: line.points }] });
    game.states = [blank(line.page)];
    lay();
  }
  fit();
  refresh(Boolean(line));
  if (solo()) { showAngled(); paintAngled(); }
  if (here()) return;
  for (let round = 0; ; round++) {
    await sleep(4000);
    const { state } = whoseTurn();
    if (state === 'done') return;
    // The other player may finish the drawing on your turn, so a shared game is checked then too, less often. In open play they may draw at any time.
    const mine = state === 'draw' && game.mode === 'duo' && !game.guest && game.turns.length && (house().play === 'open' || round % 4 === 0);
    if ((mine || ['wait', 'invite', 'watch'].includes(state)) && !game.busy && !game.drawing && !document.hidden) await sync().catch(() => {});
  }
}

const params = new URLSearchParams(location.search);
fetch('/data/build.json').then((r) => r.json()).then(({ repo }) => {
  if (!repo) return;
  game.repo = repo;
  Object.assign($('repo'), { href: `https://github.com/${repo}/commits/main`, hidden: false });
  if (game.turns.length) buildLedger();
}).catch(() => {});
if (params.has('g') || params.has('here')) play(params); else home();
