import { SOLO, VERSION, linesOf, pageOf } from './rules.js';
import { canonical, playerId, sha256, sign } from './ledger.js';
import { textureId } from './texture.js';

// Private imports have their own history. Preserve each growth seed independently
// of the new signatures, and split shared turns so every shape can be edited.
export async function forkTurns(source, game, { keys, key }, name, at) {
  const first = source[0], turns = [], ids = new Map(), textures = new Map();
  const author = { kind: 'player', key, name, id: await playerId(key) };
  for (const old of source) {
    if (old.end) continue;
    ids.set(old.n, turns.length + 1);
    if (old.texture) textures.set(textureId(old.n), textureId(turns.length + 1));
    for (const [i, stroke] of linesOf(old).entries()) {
      const n = turns.length + 1, line = { ...stroke };
      if (line.edit) line.edit = ids.get(line.edit);
      const fill = line.smear ? null : structuredClone((first.v === 2 ? source[old.n]?.fill : old.fill)
        ?? { tissue: 'solid', rule: 'neighbors', grain: 3, roll: 0 });
      if (textures.has(fill?.tissue)) fill.tissue = textures.get(fill.tissue);
      const origin = old.origin ?? { game: first.game, v: first.v, seed: old.n + (i ? '.' + i : '') + ':' + old.prev };
      const turn = { v: VERSION, game, mode: 'here', n, prev: turns.at(-1)?.hash ?? '', author,
        origin, line, fill, texture: i ? null : old.texture ?? null, seat: 0, more: null,
        house: n === 1 ? SOLO : null, page: n === 1 ? pageOf(source) : null,
        box: n === 1 ? first.box : null, background: n === 1 ? first.background ?? null : null,
        at, call: null, answered: true };
      turn.sig = await sign(keys, turn);
      turn.hash = await sha256(canonical(turn));
      turns.push(turn);
    }
  }
  return turns;
}
