import { autoMove } from './lib/auto.js';
import { SHAPES, SIZE, polar, shapePath } from './lib/geometry.js';
import { auditGame, createKeys, publicKey, sha256, sign } from './lib/ledger.js';
import { renderSvg, renderTurn } from './lib/render.js';
import { CALLS, FUNCTIONS, PIGMENTS, TURNS, VERSION, answers, callFor, callText, cleanName, describe, ownEdge, restingFn, seatOf } from './lib/rules.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const node = Object.assign(document.createElement(tag), props); node.append(...kids); return node; };
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const penVar = (seat) => (seat ? 'var(--red)' : 'var(--blue)');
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
    throw new Error('You appear to be offline. Your shape is still here, so try again.');
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(data.error ?? 'The game did not answer. Try again.'), { status: response.status });
  return data;
}

// ---------- drawing ----------
async function drawIn(group) {
  if (calm.matches) return;
  const paths = [...group.querySelectorAll(':scope > path')];
  const step = Math.min(90, 900 / paths.length);
  paths.forEach((p, i) => { p.setAttribute('pathLength', 1); p.style.animationDelay = `${i * step}ms`; });
  group.classList.add('drawing');
  await sleep(600 + paths.length * step);
  group.classList.remove('drawing');
  paths.forEach((p) => { p.removeAttribute('pathLength'); p.style.animationDelay = ''; });
}
function addLayer(parent, turn, scope) {
  parent.insertAdjacentHTML('beforeend', renderTurn(turn, scope));
  return parent.lastElementChild;
}

// ---------- home ----------
async function sample() {
  const turns = [{ n: 1, shape: { type: 'circle', x: 340, y: 400, r: 190, a: 0 }, fn: { type: 'rotate', count: 12, px: 500, py: 500 }, hash: await sha256('sample') }];
  while (turns.length < TURNS) turns.push({ n: turns.length + 1, ...autoMove(turns), hash: await sha256(`sample${turns.length}`) });
  return turns;
}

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

  const games = await fetch('/data/games.json').then((r) => r.json()).catch(() => []);
  $('thumbs').replaceChildren(...games.map((turns) => {
    const [a, b] = [turns[0].author.name, turns[1]?.author.name];
    const link = el('a', { href: `/?g=${turns[0].game}` });
    link.innerHTML = `<div class="sheet">${renderSvg(turns, turns[0].game)}</div>`;
    link.append(el('strong', { textContent: b ? `${a} and ${b}` : a }), el('span', { textContent: turns.length === TURNS ? 'Finished' : `${turns.length} of ${TURNS} turns` }));
    return el('li', {}, link);
  }));
  if (!games.length) $('thumbs').replaceWith(el('p', { textContent: 'No drawings yet. The first turn you draw will appear here.' }));
  if (location.hash === '#gallery') $('gallery').scrollIntoView();

  const show = games.find((g) => g.length === TURNS) ?? await sample();
  $('hero').innerHTML = renderSvg([], 'hero');
  const svg = $('hero').firstElementChild;
  for (;;) {
    svg.querySelectorAll('g').forEach((g) => g.remove());
    for (const turn of show) {
      const who = turn.author?.name;
      $('hero-caption').replaceChildren(el('b', { textContent: `${turn.n}. ${who ? `${who}: ` : ''}`, style: `color:${penVar(seatOf(turn.n))}` }), describe(turn));
      await drawIn(addLayer(svg, turn, 'hero'));
      if (!calm.matches) await sleep(650);
    }
    if (calm.matches) return;
    await sleep(5000);
  }
}

// ---------- game ----------
const game = {
  id: null, mode: 'auto', turns: [], me: null, guest: null, player: null, busy: false, commits: new Map(), repo: null,
  shape: { type: 'circle', x: 500, y: 500, r: 150, a: 0 }, placed: false, fnType: 'rotate', pivot: 'center',
  fns: {
    repeat: { count: 5, gap: 60, dir: 0 }, rotate: { count: 8 },
    color: { pigment: 'ochre', style: 'flood' }, loop: { count: 16, scale: 90, twist: 8, drift: 0 },
  },
};
const last = () => game.turns.at(-1);

function currentFn() {
  const fn = { type: game.fnType, ...game.fns[game.fnType] };
  if (fn.type === 'rotate') {
    const [px, py] = { center: [500, 500], last: last() ? [last().shape.x, last().shape.y] : [500, 500], edge: ownEdge(game.shape) }[game.pivot];
    Object.assign(fn, { px, py });
  }
  return fn;
}

// Decides who draws next, and whether that person is at this device.
function whoseTurn() {
  const n = game.turns.length + 1;
  if (n > TURNS) return { state: 'done' };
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

const canDraw = () => !game.busy && whoseTurn().state === 'draw';

function pressable(label, pressed, onPress, props = {}) {
  const button = el('button', { type: 'button', ...props });
  if (typeof label === 'string') button.textContent = label; else button.append(...label);
  button.setAttribute('aria-pressed', pressed);
  button.addEventListener('click', onPress);
  return button;
}
const pressOnly = (box, button) => box.querySelectorAll('[aria-pressed]').forEach((b) => b.setAttribute('aria-pressed', b === button));

function buildShapes() {
  $('shapes').replaceChildren(...Object.entries(SHAPES).map(([type, { label }]) => {
    const button = pressable('', type === game.shape.type, () => { game.shape.type = type; pressOnly($('shapes'), button); drawDraft(); });
    const a = { triangle: 270, star: 270, square: 45, line: 315, arc: 270 }[type] ?? 0;
    button.innerHTML = `<svg viewBox="0 0 100 100" aria-hidden="true"><path d="${shapePath({ type, x: 50, y: type === 'arc' ? 70 : 50, r: 40, a })}"/></svg>${label}`;
    return button;
  }));
}

function buildFns() {
  const resting = restingFn(game.turns);
  if (game.fnType === resting) game.fnType = Object.keys(FUNCTIONS).find((t) => t !== resting);
  $('fns').replaceChildren(...Object.entries(FUNCTIONS).map(([type, { label }]) => {
    const rests = type === resting;
    const button = pressable(rests ? [label, el('small', { textContent: 'rests' })] : label, type === game.fnType, () => {
      game.fnType = type; pressOnly($('fns'), button); buildParams(); drawDraft();
    }, { disabled: rests, title: rests ? 'The last turn used this, so it rests now.' : '' });
    return button;
  }));
  buildParams();
}

function buildParams() {
  const type = game.fnType, values = game.fns[type];
  const slide = (key, label, min, max, unit = '', step = 1) => {
    const out = el('output', { textContent: values[key] + unit });
    const input = el('input', { type: 'range', min, max, step, value: values[key] });
    input.addEventListener('input', () => { values[key] = Number(input.value); out.textContent = values[key] + unit; drawDraft(); });
    return el('label', { className: 'slide' }, el('span', { textContent: label }), input, out);
  };
  const choice = (label, options, get, set) => {
    const box = el('div', { className: 'choice', role: 'group', ariaLabel: label });
    box.append(...options.map(([value, text, color]) => {
      const button = pressable(color ? '' : text, get() === value, () => { set(value); pressOnly(box, button); drawDraft(); }, color ? { className: 'ink', title: text, ariaLabel: text } : {});
      if (color) button.style.setProperty('--c', color);
      return button;
    }));
    return box;
  };
  const cap = (s) => s[0].toUpperCase() + s.slice(1);
  $('params').replaceChildren(...{
    repeat: () => [slide('count', 'Copies', 2, 12), slide('gap', 'Spacing', 10, 400, '', 5), slide('dir', 'Direction', 0, 345, '°', 15)],
    rotate: () => [slide('count', 'Positions', 2, 36), choice('Turn around', [['center', 'Canvas center'], ...(last() ? [['last', 'Last shape']] : []), ['edge', 'Own edge']], () => (!last() && game.pivot === 'last' ? (game.pivot = 'center') : game.pivot), (v) => { game.pivot = v; })],
    color: () => [choice('Color', Object.entries(PIGMENTS).map(([k, c]) => [k, cap(k), c]), () => values.pigment, (v) => { values.pigment = v; }), choice('Style', FUNCTIONS.color.styles.map((s) => [s, cap(s)]), () => values.style, (v) => { values.style = v; })],
    loop: () => [slide('count', 'Passes', 3, 40), slide('scale', 'Shrink to', 70, 98, '%'), slide('twist', 'Twist', -45, 45, '°'), slide('drift', 'Drift', 0, 60)],
  }[type]());
}

function drawDraft() {
  const live = canDraw();
  $('canvas').classList.toggle('live', live);
  const { shape } = game, fn = currentFn(), n = game.turns.length + 1;
  const call = callFor(game.turns);
  $('draft').innerHTML = live && game.placed ? renderTurn({ n, shape, fn }, 'draft') : '';
  let over = '';
  if (live) {
    const guide = call && CALLS[call].guide?.(last().shape);
    if (guide) over += `<circle cx="${guide.x}" cy="${guide.y}" r="${guide.r}" fill="none" stroke="#17203a" stroke-width="2" stroke-dasharray="3 9" stroke-linecap="round" opacity=".6"/>`;
    if (game.placed) {
      const [hx, hy] = polar(shape.x, shape.y, shape.r, shape.a);
      if (fn.type === 'rotate') over += `<path d="M${fn.px - 14} ${fn.py}h28M${fn.px} ${fn.py - 14}v28" stroke="#17203a" stroke-width="3"/>`;
      over += `<path d="M${shape.x} ${shape.y}L${hx} ${hy}" stroke="#17203a" stroke-width="1.5" stroke-dasharray="6 6"/><circle cx="${shape.x}" cy="${shape.y}" r="7" fill="#17203a"/><circle cx="${hx}" cy="${hy}" r="13" fill="#fdfdfb" stroke="#17203a" stroke-width="3"/>`;
    }
  }
  $('overlay').innerHTML = over;
  const stuck = live && game.placed && fn.type === 'rotate' && Math.hypot(shape.x - fn.px, shape.y - fn.py) < 8;
  $('hint').textContent = stuck ? 'The shape sits on its turning point. Move it to spread the copies.' : live && !game.placed ? `Press and drag to draw ${/^[aeiou]/.test(SHAPES[shape.type].noun) ? 'an' : 'a'} ${SHAPES[shape.type].noun}` : '';
  $('submit').disabled = !live || !game.placed;
  if (live) {
    const met = game.placed && call && answers(call, shape, game.turns);
    $('call-state').textContent = !call ? '' : met ? 'This shape answers the call.' : game.placed ? 'Not answered yet. You can still draw it.' : 'You choose whether to answer it.';
    $('call-state').className = met ? 'met' : '';
  }
}

function bindCanvas() {
  const svg = $('canvas');
  let grab = null;
  const point = (e) => { const b = svg.getBoundingClientRect(); return [((e.clientX - b.left) / b.width) * SIZE, ((e.clientY - b.top) / b.height) * SIZE]; };
  const limit = (v, min, max) => Math.min(max, Math.max(min, Math.round(v)));
  svg.addEventListener('pointerdown', (e) => {
    if (!canDraw() || e.button) return;
    const [x, y] = point(e), s = game.shape;
    const reach = (28 * SIZE) / svg.getBoundingClientRect().width;
    const near = ([px, py]) => Math.hypot(px - x, py - y) < reach;
    if (game.placed && near(polar(s.x, s.y, s.r, s.a))) grab = 'edge';
    else if (game.placed && near([s.x, s.y])) grab = 'middle';
    else { grab = 'new'; Object.assign(s, { x: limit(x, 0, SIZE), y: limit(y, 0, SIZE) }); game.placed = true; }
    svg.setPointerCapture(e.pointerId);
    drawDraft();
  });
  svg.addEventListener('pointermove', (e) => {
    if (!grab) return;
    const [x, y] = point(e), s = game.shape;
    if (grab === 'middle') Object.assign(s, { x: limit(x, 0, SIZE), y: limit(y, 0, SIZE) });
    else {
      const d = Math.hypot(x - s.x, y - s.y);
      if (grab === 'new' && d < 12) return; // a tap keeps the last size
      grab = 'edge';
      s.r = limit(d, 10, 500);
      s.a = (Math.round((Math.atan2(y - s.y, x - s.x) * 180) / Math.PI / 5) * 5 + 360) % 360;
    }
    drawDraft();
  });
  for (const type of ['pointerup', 'pointercancel']) svg.addEventListener(type, () => { grab = null; });
  svg.addEventListener('keydown', (e) => {
    if (!canDraw() || e.ctrlKey || e.metaKey || e.altKey) return;
    const s = game.shape, by = e.shiftKey ? 50 : 10;
    const act = {
      ArrowLeft: () => { s.x = limit(s.x - by, 0, SIZE); }, ArrowRight: () => { s.x = limit(s.x + by, 0, SIZE); },
      ArrowUp: () => { s.y = limit(s.y - by, 0, SIZE); }, ArrowDown: () => { s.y = limit(s.y + by, 0, SIZE); },
      '+': () => { s.r = limit(s.r + 10, 10, 500); }, '=': () => { s.r = limit(s.r + 10, 10, 500); }, '-': () => { s.r = limit(s.r - 10, 10, 500); },
      ']': () => { s.a = (s.a + 5) % 360; }, '[': () => { s.a = (s.a + 355) % 360; }, Enter: () => {}, ' ': () => {},
    }[e.key];
    if (!act) return;
    e.preventDefault();
    if (game.placed) act();
    game.placed = true;
    drawDraft();
  });
}

function buildLedger() {
  const open = $('ledger').querySelector('[aria-expanded=true]')?.dataset.n;
  const focus = (n) => {
    $('layers').classList.toggle('focus', Boolean(n));
    $('layers').querySelectorAll('g[data-turn]').forEach((g) => g.classList.toggle('on', g.dataset.turn === String(n)));
  };
  const pinned = () => $('ledger').querySelector('[aria-expanded=true]')?.dataset.n;
  const rows = game.turns.map((turn, i) => {
    const button = el('button', { type: 'button' });
    button.dataset.n = turn.n;
    button.append(el('span', { className: 'n', textContent: turn.n }), el('span', {}, el('b', { textContent: `${turn.author.name}:` }), ` ${describe(turn)}`));
    const details = el('dl', { hidden: true });
    const row = (term, value) => details.append(el('dt', { textContent: term }), el('dd', {}, value));
    row('Call', callText(turn.call, game.turns.slice(0, i)) + (turn.call ? (turn.answered ? ' Answered.' : ' Not answered.') : ''));
    row('Player ID', turn.author.kind === 'auto' ? 'Software, replayable from the turn before' : turn.author.id);
    row('Drawn', new Date(turn.at).toLocaleString());
    row('Turn hash', turn.hash.slice(0, 16));
    if (game.repo) {
      const sha = game.commits.get(turn.n);
      const file = `games/${game.id}/turns/${String(turn.n).padStart(3, '0')}.json`;
      row('Commit', el('a', { href: `https://github.com/${game.repo}/${sha ? `commit/${sha}` : `commits/main/${file}`}`, textContent: sha ? sha.slice(0, 7) : 'Open on GitHub', target: '_blank', rel: 'noopener' }));
    }
    const set = (state) => { button.setAttribute('aria-expanded', state); details.hidden = !state; };
    set(String(turn.n) === open);
    button.addEventListener('click', () => {
      const next = button.getAttribute('aria-expanded') !== 'true';
      $('ledger').querySelectorAll('button').forEach((b) => { b.setAttribute('aria-expanded', false); b.nextElementSibling.hidden = true; });
      set(next);
      focus(next ? turn.n : null);
    });
    button.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') focus(turn.n); });
    button.addEventListener('pointerleave', () => focus(pinned()));
    const li = el('li', {}, button, details);
    li.style.setProperty('--who', penVar(seatOf(turn.n)));
    return li;
  });
  for (let n = rows.length + 1; n <= TURNS; n++) {
    const li = el('li', { className: 'blank', textContent: n === game.turns.length + 1 ? 'Next' : '\u00a0' });
    li.dataset.n = n;
    rows.push(li);
  }
  $('ledger').replaceChildren(...rows);
  focus(pinned());
  $('replay').disabled = $('download').disabled = !game.turns.length;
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
    box.append(...[0, 1].map((seat) => {
      const mine = game.turns.filter((t) => seatOf(t.n) === seat), called = mine.filter((t) => t.call);
      return el('p', { textContent: `${mine[0].author.name} answered ${called.filter((t) => t.answered).length} of ${called.length} calls.` });
    }), again);
  }
}

const showError = (message) => { $('error').textContent = message; };

function refresh() {
  const turn = whoseTurn(), n = game.turns.length + 1;
  const seat = turn.state === 'done' ? 0 : seatOf(n);
  $('game').style.setProperty('--pen', penVar(seat));
  $('turn-line').textContent = {
    draw: `Turn ${n} of ${TURNS}: ${turn.name}`, wait: `Turn ${n} of ${TURNS}: ${turn.name}`,
    invite: `Turn ${n} of ${TURNS}: second player`, join: `Turn ${n} of ${TURNS}: second player`, done: `${TURNS} turns`,
  }[turn.state];
  $('call').textContent = {
    draw: callText(callFor(game.turns), game.turns), wait: `Waiting for ${turn.name} to answer.`,
    invite: 'Invite someone to answer.', join: `${possessive(game.turns[0]?.author.name ?? '')} drawing is waiting for your answer.`, done: 'The drawing is finished.',
  }[turn.state];
  if (turn.state !== 'draw') $('call-state').textContent = '';
  $('controls').hidden = turn.state !== 'draw';
  $('wait').hidden = turn.state === 'draw';
  if (turn.state === 'draw') buildFns(); else buildWait(turn);
  buildLedger();
  drawDraft();
}

// Draws whatever is new, then hands the canvas to the next player.
async function receive(turns) {
  const fresh = turns.slice(game.turns.length);
  if (!fresh.length) return;
  game.busy = true;
  for (const turn of fresh) {
    game.turns = [...game.turns, turn];
    $('draft').innerHTML = $('overlay').innerHTML = '';
    if (turn.author.kind === 'auto') {
      $('game').style.setProperty('--pen', penVar(1));
      $('turn-line').textContent = `Turn ${turn.n} of ${TURNS}: Auto`;
      $('call').textContent = callText(turn.call, game.turns.slice(0, -1));
      $('call-state').textContent = '';
      await sleep(calm.matches ? 0 : 700);
    }
    const mine = game.optimistic === turn.n;
    $('layers').querySelector('[data-pending]')?.remove();
    const layer = addLayer($('layers'), turn, 'game');
    buildLedger();
    if (!mine) await drawIn(layer);
  }
  game.optimistic = null;
  game.placed = false;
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
  if (game.busy || who.state !== 'draw' || !game.placed) return;
  showError('');
  const n = game.turns.length + 1;
  const turn = {
    v: VERSION, game: game.id, mode: game.mode, n, prev: last()?.hash ?? '',
    author: { name: who.name, key: who.player.key }, shape: { ...game.shape }, fn: currentFn(),
  };
  game.busy = true;
  game.optimistic = n;
  $('draft').innerHTML = $('overlay').innerHTML = '';
  const pending = addLayer($('layers'), turn, 'pending');
  pending.dataset.pending = '';
  $('submit').disabled = true;
  $('submit').textContent = 'Saving your turn';
  try {
    turn.sig = await sign(who.player.keys, turn);
    const { turns, commits } = await api('/api/turn', turn);
    commits.forEach((sha, i) => game.commits.set(n + i, sha));
    history.replaceState(null, '', `/?g=${game.id}`);
    trackPublish(commits.at(-1), turns.length);
    await receive(turns);
  } catch (error) {
    pending.remove();
    game.busy = false;
    game.optimistic = null;
    showError(error.message);
    if (error.status === 409) await sync();
    drawDraft();
  }
  $('submit').textContent = 'Draw this turn';
}

async function sync() {
  const { turns } = await api(`/api/game?id=${game.id}`);
  if (!game.busy) await receive(turns);
}

async function replay() {
  if (game.busy) return;
  game.busy = true;
  $('replay').disabled = true;
  $('layers').replaceChildren();
  $('layers').classList.remove('focus');
  $('draft').innerHTML = $('overlay').innerHTML = '';
  for (const turn of game.turns) { await drawIn(addLayer($('layers'), turn, 'game')); await sleep(calm.matches ? 350 : 150); }
  game.busy = false;
  refresh();
}

function download() {
  const url = URL.createObjectURL(new Blob([renderSvg(game.turns)], { type: 'image/svg+xml' }));
  el('a', { href: url, download: `countershape-${game.id}.svg` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function play(params) {
  $('game').hidden = false;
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
    game.mode = turns[0].mode;
    game.turns = turns;
    turns.forEach((t) => addLayer($('layers'), t, 'game'));
    auditGame(turns).then((problem) => { if (problem) showError(`This drawing’s record does not check out: ${problem}.`); });
  } catch (error) {
    if (!(fresh && error.status === 404)) {
      $('call').textContent = error.message;
      $('controls').hidden = true;
      return $('wait').replaceChildren(el('a', { href: '/', textContent: 'Start a new drawing' })), ($('wait').hidden = false);
    }
  }
  buildShapes();
  bindCanvas();
  $('controls').addEventListener('submit', submit);
  $('replay').addEventListener('click', replay);
  $('download').addEventListener('click', download);
  refresh();
  for (;;) {
    await sleep(4000);
    const { state } = whoseTurn();
    if (state === 'done') return;
    if (['wait', 'invite'].includes(state) && !game.busy && !document.hidden) await sync().catch(() => {});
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
