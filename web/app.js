import { BOXES, RULES, contrast, groundColor, grounds } from './lib/color.js';
import { renderDrawing, stack } from './lib/drawing.js';
import { SIZE, TALLEST, clamp, curve, dist, length, loops, resample, sample } from './lib/field.js';
import { HABITS } from './lib/habits.js';
import { checkChain, createKeys, playerTurn, publicKey, sign } from './lib/ledger.js';
import { CALLS, CLASSIC, HOUSE, LIMITS, PLAYABLE, PLAYERS, VERSION, add, answered, askers, blank, callFor, callText, cleanHouse, cleanName, describe, drawers, drawnIn, finished, groundFor, groundOf, growAll, growTurn, houseOf, islands, nextSeat, pageOf, place as placeLine, roomFor, seatIn, turnAt } from './lib/rules.js';
import { renderTerritory, sheet } from './lib/render.js';
import { textureId, textureTurn, texturesIn } from './lib/texture.js';
import { TISSUES } from './lib/tissue.js';
import { aim, heartOf, pour, voidAt, voidsIn } from './lib/voids.js';
import { bindMaker, openMaker } from './maker.js';
import { frame, makeStage, sleep, still } from './stage.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const node = Object.assign(document.createElement(tag), props); node.append(...kids); return node; };
const penVar = (seat) => `var(--${['blue', 'red', 'green', 'purple'][seat]})`;
const count = (n) => `${n} ${n === 1 ? 'turn' : 'turns'}`;
const and = (list) => (list.length < 2 ? list[0] ?? '' : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`);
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

// Drawings made together on one screen stay in this browser. Nothing of them is sent anywhere.
const saved = (() => {
  let shelf;
  const act = async (mode, run) => {
    shelf ??= new Promise((resolve, reject) => {
      const open = indexedDB.open('countershape-games', 1);
      open.onupgradeneeded = () => open.result.createObjectStore('games', { keyPath: 'id' });
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    const work = (await shelf).transaction('games', mode), req = run(work.objectStore('games'));
    return new Promise((resolve, reject) => { work.oncomplete = () => resolve(req.result); work.onabort = work.onerror = () => reject(new Error('This device could not save the drawing. Its storage may be full.')); });
  };
  return {
    get: (id) => act('readonly', (s) => s.get(id)), all: () => act('readonly', (s) => s.getAll()), put: (record) => act('readwrite', (s) => s.put(record)),
    drop: async ({ id, people }) => {
      await act('readwrite', (s) => s.delete(id));
      for (const seat of people.keys()) { await request('readwrite', (s) => s.delete(`here:${id}:${seat}`)); localStorage.removeItem(`texture:${id}:here:${id}:${seat}`); }
    },
  };
})();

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

// ---------- home ----------
const stored = (key, or) => { try { return JSON.parse(localStorage.getItem(key)) ?? or; } catch { return or; } };
const houseCode = ({ play, calls, strokes, end }) => [play, calls, strokes, end].join('-');
function readHouse(code, mode, players = 2) {
  const [play, calls, strokes, end] = String(code ?? '').split('-');
  try { return cleanHouse({ play: mode === 'auto' ? 'turns' : play, calls: Number(calls), strokes: Number(strokes), end: Number(end), players }, mode); } catch { return { ...CLASSIC, players }; }
}
const RULE_ROWS = [
  ['play', 'How you play', { turns: 'Players take turns.', open: 'Anyone draws whenever they like, also twice in a row.' }],
  ['calls', 'Prompts', { 1: 'Each turn suggests something to draw. You can ignore it.', 0: 'No suggestions. Draw what you like.' }],
  ['strokes', 'Pen strokes a turn', { 1: 'One line, or one filled space.', 3: 'Lines and filled spaces, all in one texture and color.', 0: 'Lines and filled spaces, up to 12 a turn.' }],
  ['page', 'Page', { tall: 'Fills a phone screen from edge to edge.', square: 'The same on every screen, with room around it on a phone.' }],
  ['end', 'Ending', { 0: 'Anyone can ask to finish. It ends when everyone who has drawn agrees.' }],
];
const CHOICES = { ...HOUSE, page: { tall: 'Tall', square: 'Square' } };
const inOrder = (set) => Object.entries(set).sort(([a], [b]) => (a === '0') - (b === '0')); // "no limit" comes last

function startForm() {
  let mode = ['auto', 'here', 'duo'].includes(localStorage.getItem('with')) ? localStorage.getItem('with') : 'auto';
  const page = localStorage.getItem('page') ?? (matchMedia('(orientation: portrait)').matches ? 'tall' : 'square'); // a tall page suits a phone
  const house = { ...readHouse(localStorage.getItem('house'), 'here'), page }, people = $('people');
  const person = (name = '') => {
    const n = people.children.length + 2, id = `person-${n}`;
    people.append(el('div', {}, el('label', { htmlFor: id, textContent: `Player ${n}` }), el('input', { id, maxLength: 24, autocomplete: 'off', value: name })));
    $('more-people').hidden = people.children.length >= PLAYERS - 1;
  };
  const others = stored('people', []);
  (Array.isArray(others) && others.length ? others.slice(0, PLAYERS - 1) : ['']).forEach((name) => person(String(name)));
  $('more-people').addEventListener('click', () => { person(); people.lastElementChild.querySelector('input').focus(); });

  const say = () => {
    const { play, calls, strokes, end, page } = house;
    $('house-line').textContent = [mode === 'auto' || play === 'turns' ? 'Back-and-forth' : 'Open play', calls ? 'prompts on' : 'prompts off', strokes === 1 ? 'one stroke a turn' : strokes ? `up to ${strokes} strokes a turn` : 'any number of strokes', end ? `${end} turns` : 'ends when you agree', `${page} page`].join(', ');
    $('people-step').hidden = mode !== 'here';
    $('rule-play').hidden = mode === 'auto';
    $('name-label').textContent = mode === 'here' ? 'Player 1' : 'Your name';
    $('where').textContent = mode === 'here' ? 'This drawing stays on this device, and nothing is published. Clearing this browser’s data deletes it.' : mode === 'duo' ? 'You get a link to send after your first turn. Names and drawings are public.' : 'Auto is the software player. Names and drawings are public.';
  };
  $('rows').replaceChildren(...RULE_ROWS.map(([key, title, notes]) => {
    const note = el('p', { className: 'fine' }), choice = el('div', { className: 'choice', role: 'group', ariaLabel: title });
    const tell = () => { note.textContent = notes[house[key]] ?? 'You can also finish sooner.'; };
    choice.append(...inOrder(CHOICES[key]).map(([value, label]) => {
      const button = pressable(label, String(house[key]) === value, () => { house[key] = isNaN(value) ? value : Number(value); if (key === 'page') localStorage.setItem('page', value); pressOnly(choice, button); tell(); say(); });
      return button;
    }));
    tell();
    return el('div', { id: `rule-${key}` }, el('p', { className: 'rule-name', textContent: title }), choice, note);
  }));
  $('with').querySelectorAll('button').forEach((button) => {
    button.setAttribute('aria-pressed', button.value === mode);
    button.addEventListener('click', () => { mode = button.value; pressOnly($('with'), button); say(); });
  });
  say();

  $('name').value = names.get('me');
  $('start').addEventListener('submit', async (event) => {
    event.preventDefault();
    const wrong = (input, message) => { $('name-error').textContent = message; input.focus(); };
    const inputs = [$('name'), ...(mode === 'here' ? people.querySelectorAll('input') : [])], list = [];
    for (const [i, input] of inputs.entries()) {
      if (i > 1 && !input.value.trim()) continue; // a third or fourth player is optional
      try { list.push(cleanName(input.value)); } catch (error) { return wrong(input, i ? `Player ${i + 1}: ${error.message}` : error.message); }
      if (list.slice(0, -1).some((name) => name.toLowerCase() === list.at(-1).toLowerCase())) return wrong(input, 'Two players have the same name. Change one of them.');
    }
    $('name-error').textContent = '';
    names.set('me', list[0]);
    localStorage.setItem('with', mode);
    localStorage.setItem('house', houseCode(house));
    const id = [...crypto.getRandomValues(new Uint8Array(10))].map((b) => 'abcdefghijklmnopqrstuvwxyz234567'[b % 32]).join('');
    if (mode !== 'here') return void (location.href = `/?g=${id}&new=${mode}&house=${houseCode(readHouse(houseCode(house), mode))}&page=${house.page}`);
    localStorage.setItem('people', JSON.stringify(list.slice(1)));
    try {
      await saved.put({ id, people: list, house: readHouse(houseCode(house), 'here', list.length), page: house.page, turns: [], at: new Date().toISOString() });
      location.href = `/?here=${id}`;
    } catch (error) { wrong($('name'), error.message || 'This browser does not let the game save drawings here.'); }
  });
}

// The drawings on this device, newest first.
async function shelf() {
  const list = (await saved.all().catch(() => [])).sort((a, b) => b.at.localeCompare(a.at));
  const old = list.filter((r) => !r.turns.length);
  for (const r of old) if (Date.now() - Date.parse(r.at) > 86_400_000) saved.drop(r).catch(() => {}); // started, never drawn in
  const kept = list.filter((r) => r.turns.length);
  $('mine').hidden = !kept.length;
  $('mine-thumbs').replaceChildren(...kept.map((r) => {
    const drawn = drawnIn(r.turns).length, img = el('img', { alt: '', width: 1000, height: 1000, src: `data:image/svg+xml,${encodeURIComponent(r.svg ?? '')}` });
    const link = el('a', { href: `/?here=${r.id}` }, el('div', { className: 'sheet' }, img), el('strong', { textContent: and(r.people) }), el('span', { textContent: progress(drawn, r.house.end, finished(r.turns)) }));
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
const progress = (drawn, of, done) => (done ? (drawn === of ? 'Finished' : `Finished, ${count(drawn)}`) : of ? `${drawn} of ${of} turns` : `${count(drawn)} so far`);

async function home() {
  $('home').hidden = $('bar').hidden = false;
  startForm();
  shelf();
  const load = (name, or) => fetch(`/data/${name}.json`).then((r) => r.json()).catch(() => or);
  const [games, show] = await Promise.all([load('games', []), load('shows', [])]);
  $('thumbs').replaceChildren(...games.map(({ game, v, turns, of, done, names }) => {
    const link = el('a', { href: `/?g=${game}&watch=1` }, el('div', { className: 'sheet' }, el('img', { src: `/drawings/${game}.svg`, loading: 'lazy', alt: '', width: 1000, height: 1000 })));
    link.append(el('strong', { textContent: and(names) }), el('span', { textContent: v < PLAYABLE && !done ? `${count(turns)}, earlier rules` : progress(turns, of, done) }));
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
  const height = pageOf(turns);
  $('hero').style.background = groundColor(turns[0]);
  $('hero').innerHTML = `<svg viewBox="0 0 ${SIZE} ${height}" role="img" aria-label="A drawing by ${and([...new Set(turns.map((t) => t.author.name))])}, growing turn by turn"><rect width="${SIZE}" height="${height}" fill="${groundColor(turns[0])}"/><g></g></svg>`;
  const stage = makeStage($('hero').querySelector('g'), 'hero');
  const caption = (t) => $('hero-caption').replaceChildren(el('b', { textContent: `${t.n}. ${t.author.name} `, style: `color:${penVar(seatIn(t))}` }), describe(t));
  let state;
  if (still()) { state = growAll(turns); stage.show(turns, state.territories); return caption(turns.at(-1)); }
  for (const turn of turns) {
    while (document.hidden) await sleep(500);
    state = growAll(turns.filter((t) => t.n <= turn.n), state);
    caption(turn);
    await stage.play(turns, state.territories, turn.n);
    await sleep(500);
  }
}

// ---------- game ----------
const game = {
  id: null, mode: 'auto', turns: [], states: [blank()], me: null, guest: null, busy: false, commits: new Map(), repo: null, first: null,
  box: 'poster', ground: 0, fill: { tissue: 'contour', rule: 'neighbors', grain: 3, roll: 0 }, habit: 'swell', reach: 95, texture: null, sketch: [],
  house: CLASSIC, // the rules of a drawing that has no turns yet
  people: [], who: 0, // everyone at this screen, and who of them draws now in open play
  page: SIZE, tall: false, // the height of a page that has no turns yet, and whether it takes the shape of the screen
  tool: 'under', // a line goes 'under' the drawing or 'over' it, and 'fill' fills the empty space that is tapped
  strokes: [], steps: [], drawing: false, // the lines and filled spaces of the turn under way, and the shapes they make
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

const canDraw = () => !game.busy && whoseTurn().state === 'draw';

function pressable(label, pressed, onPress, props = {}) {
  const button = el('button', { type: 'button', ...props });
  if (typeof label === 'string') button.textContent = label; else button.append(...label);
  button.setAttribute('aria-pressed', pressed);
  button.addEventListener('click', onPress);
  return button;
}
const pressOnly = (box, button) => box.querySelectorAll('[aria-pressed]').forEach((b) => b.setAttribute('aria-pressed', b === button));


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
const chip = (name, n) => $('turn-line').replaceChildren(name, n ? el('small', { textContent: `${name ? '  ' : ''}${house().end ? `${nth(n)} of ${house().end}` : `turn ${nth(n)}`}` }) : '');
const act = (label, run) => { $('act').hidden = !label; $('act').textContent = label ?? ''; $('act').onclick = run ?? null; };
const hideTurn = () => { $('submit').hidden = $('undo').hidden = $('wipe').hidden = $('tool').hidden = true; glow(); };

const opened = () => !$('drawer').hidden;
function drawer(on) {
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
  const flat = filling() && game.strokes.every((s) => s.void); // a filled space has no pattern of its own
  const now = moving ? 'motion' : !drawing ? 'more' : flat && tab === 'pattern' ? 'fill' : tab;
  $('drawer').dataset.tab = now;
  $('tabs').querySelectorAll('[value]').forEach((b) => { b.hidden = moving || (!drawing && b.value !== 'more') || (flat && b.value === 'pattern'); b.setAttribute('aria-pressed', b.value === now); });
  settle();
  showFill();
}
// An open drawer never hides what it changes: the page moves until the newest shape is in the free part, or shrinks to fit there.
function settle() {
  const board = $('board'), page = $('sheet'), box = $('drawer');
  if (!opened()) { board.style.transform = ''; return; }
  if (wide.matches) {
    const over = page.offsetLeft + page.offsetWidth - (board.clientWidth - box.offsetWidth - 24);
    board.style.transform = `translateX(${-clamp(over, 0, page.offsetLeft)}px)`;
    return;
  }
  const free = board.clientHeight - box.offsetHeight, shape = game.steps.at(-1)?.grown.box;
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
  let from = null, swiped = false;
  $('chip').addEventListener('click', () => { if ($('say').classList.contains('on')) $('say').classList.remove('on'); else speak(); });
  $('menu').addEventListener('click', () => drawer(!opened()));
  $('fold').addEventListener('click', () => { if (!swiped) { drawer(false); $('menu').focus({ preventScroll: true }); } });
  $('tabs').querySelectorAll('[value]').forEach((b) => b.addEventListener('click', () => { if (!swiped) tabs(b.value); }));
  $('tabs').addEventListener('pointerdown', (e) => { from = e.clientY; swiped = false; });
  $('tabs').addEventListener('pointermove', (e) => { if (from !== null && e.clientY - from > 24) { from = null; swiped = true; drawer(false); } });
  for (const type of ['pointerup', 'pointercancel']) window.addEventListener(type, () => { from = null; });
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && opened() && !document.querySelector('dialog[open]')) { drawer(false); $('menu').focus({ preventScroll: true }); } });
  // Where the drawer covers the page, a tap beside it closes it and draws nothing.
  $('board').addEventListener('pointerdown', (e) => { if (opened() && !wide.matches) { e.stopPropagation(); showAll(); drawer(false); } }, true);
  new ResizeObserver(() => { fit(); if (!game.turns.length) redraw(); settle(); }).observe($('board'));
  new ResizeObserver(settle).observe(box);
  $('full').hidden = !document.fullscreenEnabled;
  $('full').addEventListener('click', () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {}));
  document.addEventListener('fullscreenchange', () => { $('full').textContent = document.fullscreenElement ? 'Leave full screen' : 'Full screen'; });
}

// ---------- your turn ----------
const most = () => roomFor(game.turns, house()); // how many lines this turn may have
// The lines as they will be saved, each with the shape it grows. The rules find every line its place: out of the drawing
// and the lines before it, or on a new layer where there is no room.
function steps() {
  const n = game.turns.length + 1, prev = last()?.hash ?? '';
  const strokes = [], list = [];
  let before = state();
  for (const stroke of game.strokes) {
    if (list.length) before = after(list.at(-1));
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
const held = () => (game.strokes.length && game.strokes.length >= most() && !game.strokes.at(-1).void ? steps().at(-1).line : null);
const forced = () => { const line = sides() && steps().at(-1)?.line; return Boolean(line?.over && !game.strokes.at(-1).over); }; // it was to go under, and there was no room
// Filling is on when it is picked and there is something to fill, or a filled space to change.
const fillable = () => voidsIn(footing()).length > 0 || Boolean(game.strokes.at(-1)?.void);
const filling = () => game.tool === 'fill' && fillable();
const asks = (n, call) => (n > 1 && !call ? '' : n === 1 && filling() ? (game.strokes.length ? 'Tap an empty space to fill it.' : 'Tap the page to fill all of it.') : callText(call, n, ground()));
function setTool(tool) {
  const last = game.strokes.at(-1), stuck = tool === 'under' && held() && forced();
  game.tool = tool;
  if (held() && sides() && tool !== 'fill') { const { over: was, ...line } = last; game.strokes = [...game.strokes.slice(0, -1), tool === 'over' ? { ...line, over: 1 } : line]; }
  whispered = '';
  drawDraft();
  if (stuck || (tool === 'under' && held() && forced())) whisper('No room under the drawing there. Draw into a blank space instead.');
  else if (sides() && !game.strokes.length && tool !== 'fill') whisper(tool === 'over' ? 'New shapes cover what they cross.' : 'New shapes never cover the drawing. Touch a shape to join it, or stay clear for an island.');
  if (!game.turns.length && !game.strokes.length) speak(true); // the first prompt says what to do with it
}
// The switch between a line and a filled space, and the options that go with it.
let toolNow = '';
function showTool() {
  const can = fillable(), two = sides(), low = two && roomy(), line = held(), pick = can && game.tool === 'fill' ? 'fill' : two && (line ? line.over : onTop()) ? 'over' : 'under', now = [pick, can, two, low, game.strokes.every((s) => s.void)].join();
  $('tool').hidden = false;
  if (now === toolNow) return;
  toolNow = now;
  $('tool').querySelectorAll('button').forEach((b) => { b.setAttribute('aria-pressed', b.value === pick); b.disabled = b.value === 'fill' ? !can : b.value === 'under' && two && !low; });
  $('tool').classList.toggle('two', two);
  $('tool').querySelector('[value=over]').hidden = !two;
  $('under-name').textContent = two ? 'Under' : 'Line';
  tabs();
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

function buildFills() {
  const get = () => game.fill.tissue, open = edition() > 3;
  tiles($('tissues'), TISSUES, get, (key) => { game.fill.tissue = key; }, $('fills'));
  $('hand').hidden = !open;
  if (!open) {
    $('hand-note').textContent = 'This drawing began before hand-drawn textures. Start a new drawing to make your own.';
    return;
  }
  const shared = Object.entries(texturesIn(game.turns)).map(([key, texture]) => {
    const n = textureTurn(key), by = `Drawn by ${turnAt(game.turns, n).author.name} in turn ${nth(n)}`;
    return [key, { label: `Turn ${nth(n)}`, src: swatch(texture), title: by }];
  });
  const set = Object.fromEntries([...(game.texture ? [[mineId(), { label: 'Yours', src: swatch(game.texture), title: 'Your new texture' }]] : []), ...shared]);
  tiles($('hand'), set, get, (key) => { game.fill.tissue = key; game.fill.roll = 0; }, $('fills')); // starts with one large sketch at the heart
  const pencil = el('button', { type: 'button', className: Object.keys(set).length ? '' : 'wide' }, el('img', { src: '/pencil.svg', alt: '', width: 56, height: 56 }), el('span', { textContent: game.texture ? 'Edit yours' : Object.keys(set).length ? 'Draw one' : 'Draw your own texture' }));
  pencil.addEventListener('click', makeTexture);
  $('hand').prepend(pencil);
  $('hand-note').textContent = game.texture ? `Play yours in a turn and ${everyone().toLowerCase()} can use it from then on.` : shared.length ? `Drawn in this game. ${everyone()} can use them.` : `Once played, ${everyone().toLowerCase()} can use it.`;
}

function addShuffle() {
  const shuffle = el('button', { type: 'button', className: 'shuffle' }, el('b', { textContent: '↻', ariaHidden: true }), 'Shuffle');
  shuffle.addEventListener('click', () => { game.fill.roll = (game.fill.roll + 1 + Math.floor(Math.random() * 98)) % 100; redraw(); });
  $('tissues').append(shuffle);
  showFill();
}

function makeTexture() {
  if (game.busy) return;
  const box = game.turns[0]?.box ?? game.box, { slot } = whoseTurn().player, own = steps().at(-1)?.grown ?? null;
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
function buildControls(keep = false) {
  const own = keep && game.fill.tissue.startsWith('drawn') && !texturesIn(game.turns)[game.fill.tissue]; // filled with a sketch that is not played yet
  tiles($('habits'), HABITS, () => game.habit, (key) => { game.habit = key; });
  slider($('reach'), 'Wider', 'reach', LIMITS.reach, game);

  // Start from any fill, so a new line is alive at once.
  if (!keep) game.fill = { ...game.fill, tissue: any(Object.keys(TISSUES)), rule: any(Object.keys(RULES)), roll: Math.floor(Math.random() * 100) };
  const { slot } = whoseTurn().player;
  const draft = drafts.get(slot);
  game.texture = draft && { ...draft, grown: 1 };
  game.sketch = draft?.strokes ?? [];
  if (own) game.fill.tissue = game.texture ? mineId() : any(Object.keys(TISSUES));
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
    const button = pressable([swatch, el('span', { textContent: label })], key === game.box, () => { game.box = key; pressOnly($('boxes'), button); buildGrounds(); redraw(); });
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
  const n = game.turns.length + 1, [first, ...rest] = steps().map((s) => s.line), more = rest.map(({ habit, reach, ...line }) => line);
  return {
    v: edition(), game: game.id, mode: game.mode, n, prev: last()?.hash ?? '', author: { name: who.name, key: who.player.key },
    box: n === 1 ? game.box : null, fill: { ...game.fill }, line: first ?? null, ...(edition() > 3 ? { texture: game.fill.tissue === textureId(n) ? game.texture : null } : {}),
    ...(edition() > 4 ? { background: n === 1 ? background() : null } : {}),
    ...(edition() > 5 ? { house: n === 1 ? game.house : null, more: more.length ? more : null, seat: who.seat } : {}),
    ...(edition() > 6 ? { page: n === 1 ? game.page : null } : {}),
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
  tint(game.turns.length ? groundColor(game.turns[0]) : background());
  $('chip').classList.remove('met');
  glow();
  if (!live) { stage.show(game.turns, territories); $('overlay').innerHTML = ''; whisper(''); hideTurn(); return; }

  const turn = draftTurn(who), call = callFor(game.turns, ground()), lines = steps().map((s) => s.line), now = lines.at(-1), room = most();
  stage.show([...game.turns, turn], [...territories, ...steps().map((s) => s.grown)]);
  let over = '';
  showTool();
  if (turn.n === 1 && $('call').textContent !== asks(1)) $('call').textContent = asks(1);
  const taps = filling(), guide = call && (!taps || call === 'empty') && CALLS[call].guide?.(ground());
  // A white line under each mark keeps it visible on any background.
  if (guide) over += ['#fff" stroke-width="6', '#17203a" stroke-width="2.5'].map((stroke) => `<circle cx="${guide.x}" cy="${guide.y}" r="${guide.r}" fill="none" stroke="${stroke}" stroke-dasharray="1 9" stroke-linecap="round"/>`).join('');
  // Lines now grow from the newest layer only, so its edge is marked until one is drawn.
  if (layer && body && !now && !taps) over += edge();
  if (now && !now.void && !now.over) over += rims(joined(steps().at(-1).before, curve(now.points))); // the shapes it joins stay marked until it is played
  for (const { points, void: space } of lines) {
    const d = space ? '' : `M${curve(points).map((p) => p.map((v) => v.toFixed(1)).join(' ')).join('L')}`;
    if (d) over += `<path class="spine" d="${d}" stroke="#fff" stroke-width="7"/><path class="spine" d="${d}" stroke="var(--pen)" stroke-width="3"/>`;
    over += `<circle cx="${points[0][0]}" cy="${points[0][1]}" r="8" fill="var(--pen)" stroke="#fff" stroke-width="2.5"/>`;
  }
  $('overlay').innerHTML = over;
  const isles = islands(edition()), onto = layer ? 'newest layer' : 'drawing';
  $('submit').disabled = $('submit').hidden = $('undo').hidden = !now;
  $('submit').textContent = lines.length > 1 ? `Play ${lines.length}` : 'Play';
  $('wipe').hidden = lines.length < 2;
  const met = now && call && answered(call, lines, ground());
  $('call-state').textContent = !call ? '' : met ? `Your ${now.void ? 'fill' : 'line'} answers this.` : now ? 'Not answered yet. You can still play it.' : '';
  $('chip').classList.toggle('met', Boolean(met));
  if (now && turn.n === 1 && $('say').classList.contains('on')) speak();
  if (now) whisper([met && 'This answers the prompt.', now.void ? (turn.n === 1 && lines.length < 2 ? 'This fills the whole page.' : 'This fills the empty space.') : now.over ? (!state().flat ? 'This starts a new layer on top.' : forced() ? 'No room under the drawing there, so this goes over it.' : 'This lies on top.') : now.apart ? 'This is an island. It joins nothing.' : (body || lines.length > 1) && isles && (state().flat ? 'This joins the outlined shape.' : `This joins the ${onto}.`), more(lines.length, room, taps)].filter(Boolean).join(' '));
  else if (taps) whisper(turn.n > 1 ? 'Tap an empty space to fill it.' : '');
  else if (sides() && onTop()) whisper(roomy() ? '' : 'No room is left under the drawing. Draw over it.');
  else if (sides()) whisper(turn.n < 5 ? 'Touch a shape to join it, or stay clear for an island.' : '');
  else whisper(layered() ? 'The page is full. Draw anywhere for a new layer.' : body && turn.n < 5 ? (isles ? `Join the ${onto}, or stay clear for an island.` : 'Draw into blank space, or on top of the drawing.') : '');
  if (opened()) settle();
}
// What else this turn can hold.
function more(used, room, taps) {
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
const rims = (found) => [...found].map((t) => { const d = (t.rimmed ??= loops(t.phi.map((v) => -v), 0, 200).map((l) => `M${l.filter((_, i) => i % 2 === 0).map((p) => p.map(Math.round).join(' ')).join('L')}Z`).join('')); return `<path fill="none" stroke="#fff" stroke-width="11" stroke-linejoin="round" d="${d}"/><path fill="none" stroke="var(--pen)" stroke-width="6" stroke-linejoin="round" d="${d}"/>`; }).join('');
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
  const total = length(pts);
  if (total < 14) pts = [pts[0], [pts[0][0] + (pts[0][0] > SIZE / 2 ? -40 : 40), pts[0][1]]];
  return resample(pts, Math.max(total, 14) / clamp(Math.round(total / 32), 1, LIMITS.points - 2)).map((p) => inside(p.map(Math.round)));
}
// One more line, or a new last line when the turn has all it may have.
const addStroke = (stroke) => { if (!stroke.void && onTop()) stroke.over = 1; game.strokes = [...game.strokes.slice(0, most() - 1), stroke]; };

function bindCanvas() {
  const svg = $('canvas');
  let stroke = null, pointer = null, on = null, met = null, tap = false; // a tap picks an empty space, and can slide to another one before it lets go
  const point = (e) => { const b = svg.getBoundingClientRect(); return inside([((e.clientX - b.left) / b.width) * SIZE, ((e.clientY - b.top) / b.height) * high()]); };
  const ghost = () => {
    const d = `M${stroke.map((p) => p.map(Math.round).join(' ')).join('L')}${stroke.length < 2 ? 'h.1' : ''}`;
    // The width it will grow to lies under the shapes or over them, just as the shape itself will. The shapes it joins light up.
    const wide = `<path class="spine" d="${d}" stroke="var(--pen)" stroke-width="${game.reach * 1.5}" opacity="${on.flat ? 0.45 : 0.16}"/>`, under = on.flat && !onTop();
    if (under) joined(on, stroke.slice(-1), met);
    $('under').innerHTML = under ? wide : '';
    $('overlay').innerHTML = `${under ? rims(met) : wide}<path class="spine" d="${d}" stroke="#fff" stroke-width="8"/><path class="spine" d="${d}" stroke="var(--pen)" stroke-width="4"/>`;
  };
  svg.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false }); // no magnifier, and no swipe back from the edge
  svg.addEventListener('pointerdown', (e) => {
    showAll();
    $('say').classList.remove('on');
    if (!canDraw() || e.button || stroke) return;
    stroke = [point(e)];
    pointer = e.pointerId;
    svg.setPointerCapture(pointer);
    game.drawing = true;
    if ((tap = filling())) return void glow(stroke[0]);
    $('game').classList.add('drawing');
    game.strokes = game.strokes.slice(0, most() - 1);
    drawDraft();
    [on, met] = [base(), new Set()];
    ghost();
  });
  svg.addEventListener('pointermove', (e) => {
    if (!stroke && e.pointerType === 'mouse' && canDraw() && filling()) return void glow(point(e));
    if (!stroke || e.pointerId !== pointer) return;
    const p = point(e);
    if (tap) return void glow(p);
    if (dist(p, stroke.at(-1)) < 5) return;
    stroke.push(p);
    ghost();
  });
  const finish = (e) => {
    if (!stroke || e.pointerId !== pointer) return;
    let missed = false;
    if (canDraw() && !tap) addStroke({ points: place(stroke) });
    else if (canDraw() && e.type === 'pointerup') {
      const spot = glow(point(e));
      if (spot) addStroke({ void: 1, points: [spot] }); else missed = true;
    }
    stroke = null;
    $('under').innerHTML = '';
    game.drawing = false;
    $('game').classList.remove('drawing');
    drawDraft();
    if (missed) whisper('That spot is filled. Tap an empty space.');
  };
  for (const type of ['pointerup', 'pointercancel']) svg.addEventListener(type, finish);
  svg.addEventListener('pointerleave', () => { if (!stroke) glow(); });

  let spot = 0, begun = null; // the line Enter just put down, which another Enter moves elsewhere
  svg.addEventListener('keydown', (e) => {
    if (!canDraw() || e.ctrlKey || e.metaKey || e.altKey) return;
    const by = e.shiftKey ? 80 : 40, move = { ArrowLeft: [-by, 0], ArrowRight: [by, 0], ArrowUp: [0, -by], ArrowDown: [0, by] }[e.key];
    const start = () => {
      const { body } = footing(), free = body && islands(edition()) && spot % 2 ? clear() : [];
      const around = free.length ? free : body ? rim() : [[0.5, 0.5], [0.3, 0.3], [0.7, 0.3], [0.7, 0.7], [0.3, 0.7]].map(([x, y]) => [x * SIZE, y * high()]);
      const p = around[Math.floor(((spot++ * 0.382) % 1) * around.length)].map(Math.round);
      return [p, inside([p[0], p[1] + 6])];
    };
    const last = game.strokes.at(-1), others = game.strokes.slice(0, -1), now = last?.void ? null : last?.points, enter = e.key === 'Enter' || e.key === ' ';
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
      if (points.length >= LIMITS.points) return e.preventDefault();
      const p = points.at(-1), q = inside([p[0] + move[0], p[1] + move[1]]);
      const longer = { ...(now ? last : {}), points: dist(p, q) > 0 ? [...points, q] : points };
      if (now) game.strokes = [...others, longer]; else addStroke(longer);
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
  $('replay').disabled = $('download').disabled = $('animate').disabled = !game.turns.length;
  $('animate').hidden = Boolean(game.first);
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

// `keep` leaves the lines and choices of the turn under way as they are.
function refresh(keep = false) {
  const turn = whoseTurn(), n = game.turns.length + 1, drawing = turn.state === 'draw', open = house().play === 'open';
  $('game').style.setProperty('--pen', penVar(turn.seat));
  $('game').dataset.state = turn.state;
  if (turn.state === 'done') chip(count(drawnIn(game.turns).length)); else if (['draw', 'wait'].includes(turn.state)) chip(here() && open ? '' : turn.name, n); else chip(turn.state === 'watch' ? '' : 'Second player', n);
  const call = drawing && callFor(game.turns, ground());
  $('call').textContent = {
    draw: asks(n, call) || (open ? 'Draw whenever you like.' : `Your turn, ${turn.name}.`), wait: house().calls ? `Waiting for ${turn.name} to answer.` : `Waiting for ${turn.name} to draw.`,
    watch: `${nameAt(0)} and ${nameAt(1)} are drawing.`, invite: open ? 'Invite someone to draw with you.' : 'Invite someone to answer.',
    join: `${possessive(game.turns[0]?.author.name ?? '')} drawing is waiting for your ${open ? 'lines' : 'answer'}.`, done: !finished(game.turns) ? 'An unfinished drawing from earlier rules. Turns work differently now, so it stays as it was.' : game.first ? 'A drawing from the first edition of the game.' : 'The drawing is finished.',
  }[turn.state];
  if (!drawing) $('call-state').textContent = '';
  $('who').hidden = !(here() && open && drawing);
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
  const now = [turn.state, n, turn.seat, $('call').textContent, $('asked').textContent].join('|');
  if (now === spoken) return;
  spoken = now;
  speak(['wait', 'watch', 'invite', 'join'].includes(turn.state) || (n === 1 && turn.state === 'draw'));
}

// Draws whatever is new, then hands the canvas to the next player. In open play a turn can arrive while
// someone here is drawing, so lines that have not been played stay.
async function receive(turns) {
  const fresh = turns.slice(game.turns.length), keep = !game.optimistic && whoseTurn().state === 'draw' && (game.strokes.length > 0 || house().play === 'open');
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
    if (mine) stage.show(game.turns, state().territories); else await stage.play(game.turns, state().territories, turn.n);
  }
  game.optimistic = null;
  if (!keep || whoseTurn().state !== 'draw') { game.strokes = []; game.steps = []; if (game.tool === 'over') game.tool = 'under'; } // covering the drawing is a choice for one turn
  game.busy = false;
  refresh(keep);
  if (here()) await shelve(game.turns, true).catch((error) => showError(error.message));
}

// Saves a drawing that stays on this device, with a picture of it for the front page.
async function shelve(turns, picture = false) {
  if (picture) game.svg = sheet(game.turns[0].box, stage.svg(game.turns, state().territories), groundColor(game.turns[0]), high());
  await saved.put({ id: game.id, people: game.people.map((p) => p.name), house: house(), turns, at: turns.at(-1).at, svg: game.svg });
  $('publish').textContent = 'Saved on this device only.';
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
  if (game.busy || who.state !== 'draw' || $('submit').disabled) return;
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
    if (turn.texture) drafts.set(who.player.slot, null);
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

// ---------- finishing early ----------
function endText() {
  const left = others(), unplayed = game.strokes.length ? ' What you have not played is left out.' : '', stays = `It stays as it is now, with ${count(drawnIn(game.turns).length)}. Nobody can add to it after that.`;
  $('end-title').textContent = left.length ? 'Ask to finish this drawing?' : here() && !house().end ? 'Does everyone want to finish?' : 'Finish this drawing now?';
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
    for (const { n } of drawnIn(game.turns)) { await stage.play(game.turns, state().territories, n); await sleep(still() ? 350 : 120); }
  }
  game.busy = false;
  refresh(true);
}

// The drawing's turns flow around each other. The turn under way waits, exactly as it is, until this is closed.
let motion = null;
async function animate() {
  if (game.busy || game.first || !game.turns.length) return;
  game.busy = true;
  showAll();
  $('overlay').innerHTML = '';
  const turns = drawnIn(game.turns);
  whisper('');
  hideTurn();
  $('wait').hidden = true;
  stage.show(game.turns, state().territories); // without the line that has not been played
  $('replay').disabled = $('download').disabled = $('animate').disabled = true;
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
    motion = setInMotion({ turns, sheet: $('sheet'), say: (text) => { $('motion-now').textContent = text; }, onFail: stop });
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
  game.states = [blank(pageOf(turns))];
  if (turns[0].v === 1) {
    game.first = await import('./first.js');
    game.turns = turns;
    tint('#fdfdfb');
    $('layers').innerHTML = game.first.layers(turns);
  } else {
    tint(groundColor(turns[0]));
    let skipped = !watch;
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
        stage.show(turns, state().territories);
        await frame();
        continue;
      }
      $('game').style.setProperty('--pen', penVar(seatIn(turn)));
      chip(turn.author.name, turn.n);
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
  document.documentElement.classList.add('playing');
  $('game').hidden = false;
  tint(background());
  game.busy = true; // nothing is drawn until the drawing and its players are here
  bindScreen();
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
  $('tool').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => { if (!game.busy) setTool(b.value); }));
  bindMaker();
  $('controls').addEventListener('submit', submit);
  $('undo').addEventListener('click', () => { if (game.busy) return; game.strokes = game.strokes.slice(0, -1); drawDraft(); });
  $('wipe').addEventListener('click', () => { if (game.busy) return; game.strokes = []; drawDraft(); });
  $('invite').addEventListener('click', () => { if (game.busy) return; localStorage.removeItem(`alone:${game.id}`); refresh(true); });
  $('end').addEventListener('click', askEnd);
  $('end-yes').addEventListener('click', endDrawing);
  $('end-no').addEventListener('click', () => $('end-ask').close());
  $('replay').addEventListener('click', replay);
  $('animate').addEventListener('click', animate);
  $('download').addEventListener('click', download);
  game.busy = false;
  fit();
  refresh();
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
