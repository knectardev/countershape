import { BOXES, RULES } from './lib/color.js';
import { renderDrawing } from './lib/drawing.js';
import { SIZE, clamp, curve, dist, length, loops, resample, sample } from './lib/field.js';
import { HABITS } from './lib/habits.js';
import { checkChain, createKeys, publicKey, sign } from './lib/ledger.js';
import { CALLS, LIMITS, PLAYABLE, TURNS, VERSION, answers, callFor, callText, cleanName, describe, drawnIn, finished, groundFor, groundOf, growAll, growTurn, place as placeLine, seatOf } from './lib/rules.js';
import { renderTerritory, sheet } from './lib/render.js';
import { textureId, textureTurn, texturesIn } from './lib/texture.js';
import { TISSUES } from './lib/tissue.js';
import { bindMaker, openMaker } from './maker.js';
import { frame, makeStage, sleep, still } from './stage.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const node = Object.assign(document.createElement(tag), props); node.append(...kids); return node; };
const penVar = (seat) => (seat ? 'var(--red)' : 'var(--blue)');
const count = (n) => `${n} ${n === 1 ? 'turn' : 'turns'}`;
const possessive = (name) => `${name}’${/s$/i.test(name) ? '' : 's'}`;

// Players: a signing key stays in this browser. Only its public half is published.
const db = new Promise((resolve, reject) => {
  const open = indexedDB.open('countershape', 1);
  open.onupgradeneeded = () => open.result.createObjectStore('keys');
  open.onsuccess = () => resolve(open.result);
  open.onerror = () => reject(open.error);
});
const request = async (mode, act) => {
  const req = act((await db).transaction('keys', mode).objectStore('keys'));
  return new Promise((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });
};
async function identity(slot) {
  let keys = await request('readonly', (s) => s.get(slot));
  if (!keys) {
    keys = await createKeys();
    await request('readwrite', (s) => s.put(keys, slot));
  }
  return { keys, key: await publicKey(keys), slot };
}
const names = {
  get: (slot) => localStorage.getItem(`name:${slot}`) ?? '',
  set: (slot, name) => localStorage.setItem(`name:${slot}`, name),
};

async function api(path, body) {
  let response;
  try {
    response = await fetch(path, body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  } catch {
    throw new Error('You appear to be offline. Your line is still here, so try again.');
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(data.error ?? 'The game did not answer. Try again.'), { status: response.status });
  return data;
}

// ---------- home ----------
async function home() {
  $('home').hidden = false;
  $('name').value = names.get('me');
  $('start').addEventListener('submit', (event) => {
    event.preventDefault();
    try {
      names.set('me', cleanName($('name').value));
    } catch (error) {
      $('name-error').textContent = error.message;
      return $('name').focus();
    }
    const id = [...crypto.getRandomValues(new Uint8Array(10))].map((b) => 'abcdefghijklmnopqrstuvwxyz234567'[b % 32]).join('');
    location.href = `/?g=${id}&new=${event.submitter?.value ?? 'auto'}`;
  });

  const load = (name, or) => fetch(`/data/${name}.json`).then((r) => r.json()).catch(() => or);
  const [games, show] = await Promise.all([load('games', []), load('shows', [])]);
  $('thumbs').replaceChildren(...games.map(({ game, v, turns, done, names: [a, b] }) => {
    const who = b ? `${a} and ${b}` : a;
    const link = el('a', { href: `/?g=${game}&watch=1` }, el('div', { className: 'sheet' }, el('img', { src: `/drawings/${game}.svg`, loading: 'lazy', alt: '', width: 1000, height: 1000 })));
    link.append(el('strong', { textContent: who }), el('span', { textContent: turns === TURNS ? 'Finished' : done ? `Finished, ${count(turns)}` : v < PLAYABLE ? `${turns} turns, earlier rules` : `${turns} of ${TURNS} turns` }));
    return el('li', {}, link);
  }));
  if (!games.length) $('thumbs').replaceWith(el('p', { textContent: 'No drawings yet. The first turn you draw will appear here.' }));
  if (location.hash === '#gallery') $('gallery').scrollIntoView();
  if (show.length) hero(show, (id) => load(`shows/${id}`, null)); else $('hero').closest('figure').hidden = true;
}

// The front page plays one drawing after another in a random order, and does not open with the same one twice in a row.
async function hero(ids, load) {
  const order = ids.map((id) => [id, id === localStorage.getItem('hero') ? 2 : Math.random()]).sort((a, b) => a[1] - b[1]).map(([id]) => id);
  for (let i = 0; ; i = (i + 1) % order.length) {
    const turns = await load(order[i]);
    if (!turns) { await sleep(3000); continue; }
    localStorage.setItem('hero', order[i]);
    await perform(turns);
    if (still()) return;
    await sleep(6000);
  }
}

async function perform(turns) {
  $('hero').innerHTML = `<svg viewBox="0 0 ${SIZE} ${SIZE}" role="img" aria-label="A drawing by ${turns[0].author.name} and ${turns[1].author.name}, growing turn by turn"><rect width="${SIZE}" height="${SIZE}" fill="${BOXES[turns[0].box].paper}"/><g></g></svg>`;
  const stage = makeStage($('hero').querySelector('g'), 'hero');
  const caption = (t) => $('hero-caption').replaceChildren(el('b', { textContent: `${t.n}. ${t.author.name} `, style: `color:${penVar(seatOf(t.n))}` }), describe(t));
  let state;
  if (still()) { state = growAll(turns); stage.show(turns, state.territories); return caption(turns.at(-1)); }
  for (const turn of turns) {
    while (document.hidden) await sleep(500);
    state = growAll(turns.slice(0, turn.n), state);
    caption(turn);
    await stage.play(turns, state.territories, turn.n);
    await sleep(500);
  }
}

// ---------- game ----------
const game = {
  id: null, mode: 'auto', turns: [], states: [growAll([])], me: null, guest: null, busy: false, commits: new Map(), repo: null, first: null,
  box: 'poster', fill: { tissue: 'contour', rule: 'neighbors', grain: 3, roll: 0 }, habit: 'swell', reach: 95, points: null, grown: null, texture: null, sketch: [],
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

// Drawings from the first editions can be looked at but take no new turns.
const older = () => game.turns[0]?.v < PLAYABLE;
const edition = () => game.turns[0]?.v ?? VERSION; // a drawing keeps the rules it was started under

// Decides who draws next, and whether that person is at this device.
function whoseTurn() {
  const n = game.turns.length + 1;
  if (finished(game.turns) || older()) return { state: 'done' };
  const seat = seatOf(n);
  const seated = game.turns.find((t) => seatOf(t.n) === seat);
  if (seated) {
    const player = [game.me, game.guest].find((p) => p?.key === seated.author.key);
    return player ? { state: 'draw', player, name: seated.author.name } : { state: 'wait', name: seated.author.name };
  }
  if (n === 1) return { state: 'draw', player: game.me, name: names.get('me') };
  if (game.turns[0].author.key !== game.me.key) return names.get('me') ? { state: 'draw', player: game.me, name: names.get('me') } : { state: 'join', player: game.me };
  if (game.guest) return names.get(game.guest.slot) ? { state: 'draw', player: game.guest, name: names.get(game.guest.slot) } : { state: 'join', player: game.guest };
  return { state: 'invite' };
}

// Whoever at this device has drawn here can finish the drawing, on any turn.
function finisher() {
  if (whoseTurn().state === 'done') return null;
  const player = [game.me, game.guest].find((p) => p && game.turns.some((t) => t.author.key === p.key));
  return player ? { player, name: game.turns.find((t) => t.author.key === player.key).author.name } : null;
}

const canDraw = () => !game.busy && whoseTurn().state === 'draw';

function pressable(label, pressed, onPress, props = {}) {
  const button = el('button', { type: 'button', ...props });
  if (typeof label === 'string') button.textContent = label; else button.append(...label);
  button.setAttribute('aria-pressed', pressed);
  button.addEventListener('click', onPress);
  return button;
}
const pressOnly = (box, button) => box.querySelectorAll('[aria-pressed]').forEach((b) => b.setAttribute('aria-pressed', b === button));


// ---------- your turn ----------
// The line as it will be saved. The rules find its place: out of the drawing, or on a new layer where there is no room.
function line() {
  if (!game.points) return null;
  const drawn = { habit: game.habit, reach: game.reach, points: game.points }, n = game.turns.length + 1, prev = last()?.hash ?? '';
  const key = JSON.stringify([n, prev, drawn]);
  if (game.grown?.key !== key) { const { line, grown } = placeLine(drawn, state(), n, prev); game.grown = { key, line, t: grown }; }
  return game.grown.line;
}
const any = (list) => list[Math.floor(Math.random() * list.length)];

function tiles(box, set, get, choose, group = box) {
  box.replaceChildren(...Object.entries(set).map(([key, { label, src, title = '' }]) => {
    const button = pressable([el('img', { src: src ?? `/icons/${key}.svg`, alt: '', width: 56, height: 56 }), el('span', { textContent: label })], key === get(), () => { choose(key); pressOnly(group, button); redraw(); }, { title });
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
let blob;
// A texture filling a shape: the line being drawn when there is one, or a plain swell.
function swatch(texture, { grain, rule, roll } = { grain: 3, rule: 'neighbors', roll: 0 }, box = 'ink', own = null) {
  blob ??= growTurn({ body: null }, { habit: 'swell', reach: 130, points: [[400, 400], [600, 600]] }, 1, 'sample');
  const t = { ...(own ?? blob) }, art = renderTerritory(t, { box, scope: 'w', texture, fill: texture ? { tissue: 'drawn', grain, rule, roll } : null, bare: true, opener: null, filler: null });
  const [a, b, c, d] = t.box, size = own ? Math.max(c - a, d - b) + 24 : 190, view = own ? [(a + c - size) / 2, (b + d - size) / 2] : [405, 405];
  return `data:image/svg+xml,${encodeURIComponent(sheet(box, art).replace(/viewBox="[^"]*"/, `viewBox="${view.map(Math.round).join(' ')} ${Math.round(size)} ${Math.round(size)}"`))}`;
}

function buildFills() {
  const get = () => game.fill.tissue, open = edition() > 3;
  tiles($('tissues'), TISSUES, get, (key) => { game.fill.tissue = key; }, $('fills'));
  $('hand').hidden = !open;
  if (!open) {
    $('hand-note').textContent = 'This drawing began before hand-drawn textures. Start a new drawing to make your own.';
    return;
  }
  const shared = Object.entries(texturesIn(game.turns)).map(([key, texture]) => {
    const n = textureTurn(key), by = `Drawn by ${game.turns[n - 1].author.name} in turn ${n}`;
    return [key, { label: `Turn ${n}`, src: swatch(texture), title: by }];
  });
  const set = Object.fromEntries([...(game.texture ? [[mineId(), { label: 'Yours', src: swatch(game.texture), title: 'Your new texture' }]] : []), ...shared]);
  tiles($('hand'), set, get, (key) => { game.fill.tissue = key; game.fill.roll = 0; }, $('fills')); // starts with one large sketch at the heart
  const pencil = el('button', { type: 'button', className: Object.keys(set).length ? '' : 'wide' }, el('img', { src: '/pencil.svg', alt: '', width: 56, height: 56 }), el('span', { textContent: game.texture ? 'Edit yours' : Object.keys(set).length ? 'Draw one' : 'Draw your own texture' }));
  pencil.addEventListener('click', makeTexture);
  $('hand').prepend(pencil);
  $('hand-note').textContent = game.texture ? 'Play yours in a turn and both players can use it from then on.' : shared.length ? 'Drawn in this game. Both players can use them.' : 'Once played, both players can use it.';
}

function addShuffle() {
  const shuffle = el('button', { type: 'button', className: 'shuffle' }, el('b', { textContent: '↻', ariaHidden: true }), 'Shuffle');
  shuffle.addEventListener('click', () => { game.fill.roll = (game.fill.roll + 1 + Math.floor(Math.random() * 98)) % 100; redraw(); });
  $('tissues').append(shuffle);
}

function makeTexture() {
  if (game.busy) return;
  const box = game.turns[0]?.box ?? game.box, { slot } = whoseTurn().player, own = game.points && !$('submit').disabled ? game.grown?.t : null;
  openMaker({
    start: game.sketch, box: BOXES[box],
    show: (strokes) => swatch(strokes.length ? { grown: 1, strokes } : null, { ...game.fill, roll: 0 }, box, own),
    keep: (strokes) => { game.sketch = strokes; },
    onUse: (strokes) => {
      game.texture = { grown: 1, strokes };
      drafts.set(slot, game.texture);
      Object.assign(game.fill, { tissue: mineId(), roll: 0 });
      buildFills();
      addShuffle();
      redraw();
    },
  });
}

// Everything here changes the line being drawn now, in the order it matters: pattern, fill, color.
function buildControls() {
  tiles($('habits'), HABITS, () => game.habit, (key) => { game.habit = key; });
  slider($('reach'), 'Wider', 'reach', LIMITS.reach, game);

  // Start from any fill, so a new line is alive at once.
  game.fill = { ...game.fill, tissue: any(Object.keys(TISSUES)), rule: any(Object.keys(RULES)), roll: Math.floor(Math.random() * 100) };
  const { slot } = whoseTurn().player;
  const draft = drafts.get(slot);
  game.texture = draft && { ...draft, grown: 1 };
  game.sketch = draft?.strokes ?? [];
  buildFills();
  addShuffle();
  slider($('grain'), 'Finer', 'grain', LIMITS.grain, game.fill);

  const hint = () => { $('rule-hint').textContent = RULES[game.fill.rule].hint; };
  $('rules').replaceChildren(...Object.entries(RULES).map(([key, { label }]) => {
    const button = pressable(label, key === game.fill.rule, () => { game.fill.rule = key; pressOnly($('rules'), button); hint(); redraw(); });
    return button;
  }));
  hint();
  $('box-step').hidden = game.turns.length > 0;
  $('boxes').replaceChildren(...Object.entries(BOXES).map(([key, { label, colors, dark }]) => {
    const swatch = el('span', { className: 'swatch', ariaHidden: true });
    swatch.append(...[dark, ...colors.slice(0, 6)].map((c) => { const i = el('i'); i.style.background = c; return i; }));
    const button = pressable([swatch, el('span', { textContent: label })], key === game.box, () => { game.box = key; pressOnly($('boxes'), button); redraw(); });
    return button;
  }));
}

// The turn as it would be sent, minus the signature.
function draftTurn(who) {
  const n = game.turns.length + 1;
  return {
    v: edition(), game: game.id, mode: game.mode, n, prev: last()?.hash ?? '', author: { name: who.name, key: who.player.key },
    box: n === 1 ? game.box : null, fill: { ...game.fill }, line: line(), ...(edition() > 3 ? { texture: game.fill.tissue === textureId(n) ? game.texture : null } : {}),
  };
}

let queued = false;
function redraw() { // at most one preview per frame, however fast a slider moves
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => { queued = false; drawDraft(); });
}

function drawDraft() {
  if (game.first || game.busy) return;
  const who = whoseTurn(), live = who.state === 'draw', { body, territories, layer } = ground();
  $('canvas').classList.toggle('live', live);
  $('paper').setAttribute('fill', BOXES[game.turns[0]?.box ?? game.box].paper);
  if (!live) { stage.show(game.turns, territories); $('overlay').innerHTML = ''; $('hint').textContent = ''; return; }

  const turn = draftTurn(who), call = callFor(game.turns, ground());
  const grown = turn.line && game.grown.t;
  stage.show([...game.turns, turn], grown ? [...territories, grown] : territories);
  let over = '';
  const guide = call && CALLS[call].guide?.(ground());
  if (guide) over += `<circle cx="${guide.x}" cy="${guide.y}" r="${guide.r}" fill="none" stroke="#17203a" stroke-width="2.5" stroke-dasharray="1 9" stroke-linecap="round" opacity=".7"/>`;
  // Lines now grow from the newest layer only, so its edge is marked until one is drawn.
  if (layer && body && !turn.line) over += edge();
  if (turn.line) {
    const d = `M${curve(turn.line.points).map((p) => p.map((v) => v.toFixed(1)).join(' ')).join('L')}`;
    over += `<path class="spine" d="${d}" stroke="#fff" stroke-width="7"/><path class="spine" d="${d}" stroke="var(--pen)" stroke-width="3"/><circle cx="${turn.line.points[0][0]}" cy="${turn.line.points[0][1]}" r="8" fill="var(--pen)" stroke="#fff" stroke-width="2.5"/>`;
  }
  $('overlay').innerHTML = over;
  $('hint').textContent = turn.line ? (turn.line.over ? 'This starts a new layer on top.' : '') : layered() ? 'The page is full. Draw anywhere for a new layer.' : !body ? 'Draw a line here' : 'Draw into blank space, or on top of the drawing';
  $('submit').disabled = !turn.line;
  const met = turn.line && call && answers(call, turn.line, ground());
  $('call-state').textContent = !call ? '' : met ? 'Your line answers the call.' : turn.line ? 'Not answered yet. You can still play it.' : 'You choose whether to answer it.';
  $('call-state').className = met ? 'met' : '';
}

const edge = () => { const s = state(); return (s.edge ??= ((d) => `<path fill="none" stroke="#fff" stroke-width="9" d="${d}"/><path fill="none" stroke="var(--pen)" stroke-width="4" stroke-dasharray="14 10" d="${d}"/>`)(loops(s.body, 0, 400).map((l) => `M${l.filter((_, i) => i % 2 === 0).map((p) => p.map(Math.round).join(' ')).join('L')}Z`).join(''))); };
const rim = () => { const s = ground(); return (s.rim ??= loops(s.body, 0, 400).flat().filter((p) => p.every((v) => v > 4 && v < SIZE - 4))); };
// Turns a freehand stroke into the few whole-number points a turn stores, joined to the drawing.
function place(path) {
  const { body } = ground();
  let pts = path;
  if (body && sample(body, ...pts[0]) > LIMITS.near - 6 && rim().length) pts = [rim().reduce((a, b) => (dist(a, pts[0]) < dist(b, pts[0]) ? a : b)), ...pts];
  const total = length(pts);
  if (total < 14) pts = [pts[0], [pts[0][0] + (pts[0][0] > SIZE / 2 ? -40 : 40), pts[0][1]]];
  game.points = resample(pts, Math.max(total, 14) / clamp(Math.round(total / 32), 1, LIMITS.points - 2)).map((p) => p.map((v) => clamp(Math.round(v), 0, SIZE)));
}

function bindCanvas() {
  const svg = $('canvas');
  let stroke = null, pointer = null;
  const point = (e) => { const b = svg.getBoundingClientRect(); return [((e.clientX - b.left) / b.width) * SIZE, ((e.clientY - b.top) / b.height) * SIZE].map((v) => clamp(v, 0, SIZE)); };
  const ghost = () => {
    const d = `M${stroke.map((p) => p.map(Math.round).join(' ')).join('L')}${stroke.length < 2 ? 'h.1' : ''}`;
    $('overlay').innerHTML = `<path class="spine" d="${d}" stroke="var(--pen)" stroke-width="${game.reach * 1.5}" opacity=".16"/><path class="spine" d="${d}" stroke="var(--pen)" stroke-width="4"/>`;
  };
  svg.addEventListener('pointerdown', (e) => {
    showAll();
    if (!canDraw() || e.button || stroke) return;
    stroke = [point(e)];
    pointer = e.pointerId;
    svg.setPointerCapture(pointer);
    game.points = null;
    drawDraft();
    $('hint').textContent = '';
    ghost();
  });
  svg.addEventListener('pointermove', (e) => {
    if (!stroke || e.pointerId !== pointer) return;
    const p = point(e);
    if (dist(p, stroke.at(-1)) < 5) return;
    stroke.push(p);
    ghost();
  });
  const finish = (e) => {
    if (!stroke || e.pointerId !== pointer) return;
    if (canDraw()) place(stroke);
    stroke = null;
    drawDraft();
  };
  for (const type of ['pointerup', 'pointercancel']) svg.addEventListener(type, finish);

  let spot = 0;
  svg.addEventListener('keydown', (e) => {
    if (!canDraw() || e.ctrlKey || e.metaKey || e.altKey) return;
    const by = e.shiftKey ? 80 : 40, move = { ArrowLeft: [-by, 0], ArrowRight: [by, 0], ArrowUp: [0, -by], ArrowDown: [0, by] }[e.key];
    const start = () => {
      const around = ground().body ? rim() : [[500, 500], [300, 300], [700, 300], [700, 700], [300, 700]];
      const p = around[Math.floor(((spot++ * 0.382) % 1) * around.length)].map(Math.round);
      return [p, [p[0], clamp(p[1] + 6, 0, SIZE)]];
    };
    if (e.key === 'Enter' || e.key === ' ') game.points = start();
    else if (e.key === 'Backspace') game.points = game.points?.length > 2 ? game.points.slice(0, -1) : null;
    else if (move) {
      game.points ??= start();
      if (game.points.length >= LIMITS.points) return e.preventDefault();
      const p = game.points.at(-1), q = [0, 1].map((i) => clamp(p[i] + move[i], 0, SIZE));
      if (dist(p, q) > 0) game.points = [...game.points, q];
    } else return;
    e.preventDefault();
    showAll();
    redraw();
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
    return hand ? (n) => seatOf(n) === Number(hand.value) : only($('ledger').querySelector('[aria-expanded=true]')?.dataset.n);
  };
  const say = game.first?.describe ?? describe;
  const pressed = $('hands').querySelector('[aria-pressed=true]')?.value;
  $('hands').replaceChildren(...(drawnIn(game.turns).length > 1 ? [0, 1] : []).map((seat) => {
    const button = pressable(`Only ${game.turns[seat].author.name}`, String(seat) === pressed, () => {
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
    button.append(el('span', { className: 'n', textContent: turn.end ? '' : turn.n }), el('span', {}, el('b', { textContent: turn.author.name }), ` ${say(turn)}`));
    const details = el('dl', { hidden: true });
    const row = (term, value) => details.append(el('dt', { textContent: term }), el('dd', {}, value));
    if (!turn.end) row('Call', (game.first ? game.first.call(game.turns, i) : callText(turn.call, turn.n, groundOf(turn, game.states[i]))) + (turn.call ? (turn.answered ? ' Answered.' : ' Not answered.') : ''));
    row('Player ID', turn.author.kind === 'auto' ? 'Software, replayable from the turn before' : turn.author.id);
    row(turn.end ? 'Finished' : 'Drawn', new Date(turn.at).toLocaleString());
    row('Turn hash', turn.hash.slice(0, 16));
    if (game.repo) {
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
    li.style.setProperty('--who', penVar(turn.end ? seatOf(game.turns.find((t) => t.author.key === turn.author.key).n) : seatOf(turn.n)));
    return li;
  });
  if (!finished(game.turns)) for (let n = rows.length + 1; n <= TURNS; n++) {
    const li = el('li', { className: 'blank', textContent: n === game.turns.length + 1 ? 'Next' : '\u00a0' });
    li.dataset.n = n;
    rows.push(li);
  }
  $('ledger').replaceChildren(...rows);
  focus(pinned());
  $('replay').disabled = $('download').disabled = $('animate').disabled = !game.turns.length;
  $('animate').hidden = Boolean(game.first);
}

function buildWait(turn) {
  const box = $('wait');
  box.replaceChildren();
  if (turn.state === 'join') {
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
    box.append(el('p', { textContent: 'Send this link. The first person to draw takes the second seat.' }), field, el('div', { className: 'row' }, copy, pass));
  } else if (turn.state === 'wait') {
    box.append(el('p', { textContent: 'The new turn appears here by itself.' }));
  } else if (turn.state === 'done') {
    const again = el('a', { href: '/', textContent: 'Start a new drawing' });
    if (!finished(game.turns)) box.append(el('p', { textContent: 'Turns work differently now, so this one stays as it was.' }));
    else box.append(...[0, 1].filter((seat) => drawnIn(game.turns)[seat]).map((seat) => {
      const called = game.turns.filter((t) => seatOf(t.n) === seat && t.call);
      return !called.length ? '' : el('p', { textContent: `${game.turns[seat].author.name} answered ${called.filter((t) => t.answered).length} of ${called.length} calls.` });
    }));
    if (!game.first) {
      const move = el('button', { type: 'button', className: 'primary', textContent: 'Animate' });
      move.addEventListener('click', animate);
      box.append(move);
    }
    box.append(again);
  }
}

const showError = (message) => { $('error').textContent = message; };

function refresh() {
  const turn = whoseTurn(), n = game.turns.length + 1;
  const seat = turn.state === 'done' ? 0 : seatOf(n);
  $('game').style.setProperty('--pen', penVar(seat));
  $('turn-line').textContent = {
    draw: `Turn ${n} of ${TURNS}: ${turn.name}`, wait: `Turn ${n} of ${TURNS}: ${turn.name}`,
    invite: `Turn ${n} of ${TURNS}: second player`, join: `Turn ${n} of ${TURNS}: second player`, done: count(drawnIn(game.turns).length),
  }[turn.state];
  $('call').textContent = {
    draw: turn.state === 'draw' ? callText(callFor(game.turns, ground()), n, ground()) : '', wait: `Waiting for ${turn.name} to answer.`,
    invite: 'Invite someone to answer.', join: `${possessive(game.turns[0]?.author.name ?? '')} drawing is waiting for your answer.`, done: !finished(game.turns) ? 'An unfinished drawing from earlier rules.' : game.first ? 'A drawing from the first edition of the game.' : 'The drawing is finished.',
  }[turn.state];
  if (turn.state !== 'draw') $('call-state').textContent = '';
  $('controls').hidden = turn.state !== 'draw';
  $('wait').hidden = turn.state === 'draw';
  if (turn.state === 'draw') buildControls(); else buildWait(turn);
  $('end').hidden = !finisher();
  $('end').disabled = false;
  if (!finisher()) $('end-ask').close();
  buildLedger();
  drawDraft();
}

// Draws whatever is new, then hands the canvas to the next player.
async function receive(turns) {
  const fresh = turns.slice(game.turns.length);
  if (!fresh.length) return;
  game.busy = true;
  showAll();
  $('overlay').innerHTML = $('hint').textContent = '';
  $('controls').hidden = $('end').disabled = true;
  $('wait').hidden = false;
  $('wait').replaceChildren(el('p', { textContent: 'Growing the new turn.' }));
  for (const turn of fresh) {
    const mine = game.optimistic === turn.n;
    if (turn.author.kind === 'auto') {
      $('game').style.setProperty('--pen', penVar(1));
      $('turn-line').textContent = `Turn ${turn.n} of ${TURNS}: Auto`;
      $('call').textContent = callText(turn.call, turn.n, groundOf(turn, state()));
      $('call-state').textContent = '';
      await sleep(still() ? 0 : 500);
    }
    setTurns([...game.turns, turn]);
    if (turn.end) continue; // nothing new to draw
    $('paper').setAttribute('fill', BOXES[game.turns[0].box].paper);
    buildLedger();
    if (mine) stage.show(game.turns, state().territories); else await stage.play(game.turns, state().territories, turn.n);
  }
  game.optimistic = null;
  game.points = game.grown = null;
  game.busy = false;
  refresh();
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
  if (game.busy || who.state !== 'draw' || $('submit').disabled) return;
  showError('');
  const turn = draftTurn(who), { n } = turn;
  if (!turn.line) return;
  drawDraft(); // show exactly what is being sent, even when a change came in the same frame
  game.busy = $('end').disabled = true;
  game.optimistic = n;
  $('overlay').innerHTML = '';
  $('submit').disabled = true;
  $('submit').textContent = 'Saving your turn';
  try {
    turn.sig = await sign(who.player.keys, turn);
    const { turns, commits } = await api('/api/turn', turn);
    if (turn.texture) drafts.set(who.player.slot, null);
    commits.forEach((sha, i) => game.commits.set(n + i, sha));
    history.replaceState(null, '', `/?g=${game.id}`);
    trackPublish(commits.at(-1), turns.length);
    await receive(turns);
  } catch (error) {
    game.busy = $('end').disabled = false;
    game.optimistic = null;
    showError(error.message);
    if (error.status === 409) await sync();
    drawDraft();
  }
  $('submit').textContent = 'Play this turn';
}

// ---------- finishing early ----------
function askEnd() {
  if (game.busy || !finisher()) return;
  $('end-text').textContent = `It stays as it is now, with ${count(game.turns.length)}. Nobody can add to it after that.${game.points ? ' The line you have not played is left out.' : ''}`;
  $('end-error').textContent = '';
  $('end-ask').showModal();
}

async function endDrawing() {
  const who = finisher();
  if (game.busy || !who) return;
  const turn = { v: game.turns[0].v, game: game.id, mode: game.mode, n: game.turns.length + 1, prev: last().hash, author: { name: who.name, key: who.player.key }, box: null, fill: null, line: null, end: 1 };
  game.busy = $('end-yes').disabled = $('end-no').disabled = true;
  $('end-error').textContent = '';
  $('end-yes').textContent = 'Finishing';
  try {
    turn.sig = await sign(who.player.keys, turn);
    const { turns, commits } = await api('/api/turn', turn);
    game.commits.set(turn.n, commits[0]);
    trackPublish(commits[0], turns.length);
    showError('');
    await receive(turns);
  } catch (error) {
    game.busy = false;
    $('end-error').textContent = error.message;
    if (error.status === 409) await sync().catch(() => {});
    if (finisher()) $('end-text').textContent = `It stays as it is now, with ${count(game.turns.length)}. Nobody can add to it after that.`;
  }
  $('end-yes').disabled = $('end-no').disabled = false;
  $('end-yes').textContent = 'Finish drawing';
}

async function sync() {
  const { turns } = await api(`/api/game?id=${game.id}`);
  if (!game.busy) await receive(turns);
}

async function replay() {
  if (game.busy) return;
  game.busy = true;
  $('replay').disabled = true;
  showAll();
  $('overlay').innerHTML = '';
  if (game.first) {
    const parts = [...$('layers').children];
    $('layers').replaceChildren();
    for (const part of parts) { $('layers').append(part); await sleep(350); }
  } else {
    stage.clear();
    for (const { n } of drawnIn(game.turns)) { await stage.play(game.turns, state().territories, n); await sleep(still() ? 350 : 120); }
  }
  game.busy = false;
  buildLedger();
  drawDraft();
}

// The drawing's turns flow around each other. The turn under way waits, exactly as it is, until this is closed.
let motion = null;
async function animate() {
  if (game.busy || game.first || !game.turns.length) return;
  game.busy = true;
  showAll();
  $('overlay').innerHTML = '';
  const call = $('call').textContent, turns = drawnIn(game.turns);
  stage.show(game.turns, state().territories); // without the line that has not been played
  $('replay').disabled = $('download').disabled = $('animate').disabled = true;
  $('game').classList.add('moving');
  $('motion').hidden = false;
  $('call').textContent = 'The drawing in motion';
  let stopped = false;
  const stop = (problem = '') => {
    stopped = true;
    motion?.close();
    motion = null;
    $('motion').hidden = true;
    $('game').classList.remove('moving');
    $('call').textContent = call;
    showError(problem);
    game.busy = false;
    buildLedger();
    $('hint').textContent = '';
    drawDraft();
  };
  $('motion-close').onclick = () => stop();
  $('turn-line').scrollIntoView({ block: 'nearest' });
  try {
    const { setInMotion } = await import('./motion.js');
    if (stopped) return;
    motion = setInMotion({ turns, sheet: $('sheet'), say: (text) => { $('hint').textContent = text; }, onFail: stop });
  } catch { if (!stopped) stop('The motion did not load. Check your connection and try again.'); }
}

function download() {
  const svg = game.first ? game.first.renderSvg(game.turns) : renderDrawing(game.turns, 'c', state());
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  el('a', { href: url, download: `countershape-${game.id}.svg` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// A saved drawing appears one territory at a time while it is worked out. From the gallery it is
// played turn by turn, as it was drawn, until it ends or someone skips ahead.
async function open(turns, watch = false) {
  game.mode = turns[0].mode;
  if (turns[0].v === 1) {
    game.first = await import('./first.js');
    game.turns = turns;
    $('paper').setAttribute('fill', '#fdfdfb');
    $('layers').innerHTML = game.first.layers(turns);
  } else {
    $('paper').setAttribute('fill', BOXES[turns[0].box].paper);
    let skipped = !watch;
    if (watch) {
      const skip = el('button', { type: 'button', textContent: 'Skip to the end' });
      skip.addEventListener('click', () => { skipped = true; skip.disabled = true; stage.hurry(); });
      $('wait').replaceChildren(el('div', { className: 'row' }, skip));
      $('wait').hidden = false;
      $('call').textContent = 'How this drawing grew';
      game.busy = true;
    }
    for (const turn of turns) {
      while (!skipped && document.hidden) await sleep(500);
      setTurns(turns.slice(0, turn.n));
      if (skipped || turn.end) {
        stage.show(turns, state().territories);
        await frame();
        continue;
      }
      $('game').style.setProperty('--pen', penVar(seatOf(turn.n)));
      $('turn-line').textContent = `Turn ${turn.n} of ${drawnIn(turns).length}: ${turn.author.name}`;
      buildLedger();
      $('replay').disabled = $('download').disabled = $('animate').disabled = true;
      await stage.play(turns, state().territories, turn.n);
      if (!skipped) await sleep(still() ? 350 : 300);
    }
    stage.hurry(false);
    game.busy = false;
  }
  (game.first?.audit ?? checkChain)(turns).then((problem) => { if (problem) showError(`This drawing’s record does not check out: ${problem}.`); });
}

async function play(params) {
  $('game').hidden = false;
  stage = makeStage($('layers'), 'game');
  game.id = params.get('g');
  game.me = await identity('me');
  if (localStorage.getItem(`guest:${game.id}`)) game.guest = await identity(`guest:${game.id}`);
  const fresh = params.get('new');
  if (fresh) {
    if (!names.get('me')) return location.replace('/');
    game.mode = fresh === 'duo' ? 'duo' : 'auto';
  }
  try {
    const { turns } = await api(`/api/game?id=${game.id}`);
    const watch = params.has('watch');
    if (watch) history.replaceState(null, '', `/?g=${game.id}`); // a reload or a shared link opens it at once
    await open(turns, watch);
  } catch (error) {
    if (!(fresh && error.status === 404)) {
      $('call').textContent = error.message;
      $('controls').hidden = true;
      return $('wait').replaceChildren(el('a', { href: '/', textContent: 'Start a new drawing' })), ($('wait').hidden = false);
    }
  }
  bindCanvas();
  bindMaker();
  $('controls').addEventListener('submit', submit);
  $('end').addEventListener('click', askEnd);
  $('end-yes').addEventListener('click', endDrawing);
  $('end-no').addEventListener('click', () => $('end-ask').close());
  $('replay').addEventListener('click', replay);
  $('animate').addEventListener('click', animate);
  $('download').addEventListener('click', download);
  refresh();
  for (let round = 0; ; round++) {
    await sleep(4000);
    const { state } = whoseTurn();
    if (state === 'done') return;
    // The other player may finish the drawing on your turn, so a shared game is checked then too, less often.
    const mine = state === 'draw' && game.mode === 'duo' && !game.guest && game.turns.length && round % 4 === 0;
    if ((mine || ['wait', 'invite'].includes(state)) && !game.busy && !document.hidden) await sync().catch(() => {});
  }
}

const params = new URLSearchParams(location.search);
fetch('/data/build.json').then((r) => r.json()).then(({ repo }) => {
  if (!repo) return;
  game.repo = repo;
  Object.assign($('repo'), { href: `https://github.com/${repo}/commits/main`, hidden: false });
  if (game.turns.length) buildLedger();
}).catch(() => {});
if (params.has('g')) play(params); else home();
