// What the front page and the game both use: small helpers, the players’ keys and the drawings kept on this device.
import { createKeys, publicKey } from './lib/ledger.js';
import { CLASSIC, cleanHouse } from './lib/rules.js';

export const $ = (id) => document.getElementById(id);
export const el = (tag, props = {}, ...kids) => { const node = Object.assign(document.createElement(tag), props); node.append(...kids); return node; };
export const penVar = (seat) => `var(--${['blue', 'red', 'green', 'purple'][seat]})`;
export const count = (n) => `${n} ${n === 1 ? 'turn' : 'turns'}`;
export const and = (list) => (list.length < 2 ? list[0] ?? '' : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`);
export const possessive = (name) => `${name}’${/s$/i.test(name) ? '' : 's'}`;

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
export async function identity(slot) {
  let keys = await request('readonly', (s) => s.get(slot));
  if (!keys) {
    keys = await createKeys();
    await request('readwrite', (s) => s.put(keys, slot));
  }
  return { keys, key: await publicKey(keys), slot };
}
export const names = {
  get: (slot) => localStorage.getItem(`name:${slot}`) ?? '',
  set: (slot, name) => localStorage.setItem(`name:${slot}`, name),
};

// Drawings made together on one screen stay in this browser. Nothing of them is sent anywhere.
export const saved = (() => {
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
    add: (record) => act('readwrite', (s) => s.add(record)),
    get: (id) => act('readonly', (s) => s.get(id)), all: () => act('readonly', (s) => s.getAll()), put: (record) => act('readwrite', (s) => s.put(record)),
    drop: async ({ id, people }) => {
      await act('readwrite', (s) => s.delete(id));
      localStorage.removeItem('angled:' + id);
      for (const seat of people.keys()) { await request('readwrite', (s) => s.delete(`here:${id}:${seat}`)); localStorage.removeItem(`texture:${id}:here:${id}:${seat}`); }
    },
  };
})();

export function pressable(label, pressed, onPress, props = {}) {
  const button = el('button', { type: 'button', ...props });
  if (typeof label === 'string') button.textContent = label; else button.append(...label);
  button.setAttribute('aria-pressed', pressed);
  button.addEventListener('click', onPress);
  return button;
}
export const pressOnly = (box, button) => box.querySelectorAll('[aria-pressed]').forEach((b) => b.setAttribute('aria-pressed', b === button));

export const stored = (key, or) => { try { return JSON.parse(localStorage.getItem(key)) ?? or; } catch { return or; } };
export const houseCode = ({ play, calls, strokes, end }) => [play, calls, strokes, end].join('-');
export function readHouse(code, mode, players = 2) {
  const [play, calls, strokes, end] = String(code ?? '').split('-');
  try { return cleanHouse({ play: mode === 'auto' ? 'turns' : play, calls: Number(calls), strokes: Number(strokes), end: Number(end), players }, mode); } catch { return { ...CLASSIC, players }; }
}
export const progress = (drawn, of, done) => (done ? (drawn === of ? 'Finished' : `Finished, ${count(drawn)}`) : of ? `${drawn} of ${of} turns` : `${count(drawn)} so far`);
