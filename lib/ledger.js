import { autoMove } from './auto.js';
import { textureId, texturesIn } from './texture.js';
import { GAME_ID, RuleError, VERSION, answers, callFor, checkLine, cleanBox, cleanFill, cleanLine, cleanName, cleanTexture, finished, groundFor, groundOf, growAll, growTurn, needsFill, needsLine, place, seatOf } from './rules.js';
import { canonical, playerId, sha256, signText, textSigned } from './seal.js';

export { canonical, createKeys, publicKey, playerId, sha256 } from './seal.js';

// What a player signs. `prev` ties the signature to one exact position in one exact game.
export const signedPart = (t) => canonical({
  v: t.v, game: t.game, mode: t.mode, n: t.n, prev: t.prev, name: t.author.name, key: t.author.key,
  box: t.box ?? null, fill: t.fill ?? null, line: t.line ?? null, ...(t.v > 3 ? { texture: t.texture ?? null } : {}), ...(t.end ? { end: 1 } : {}),
});
export const sign = (keys, turn) => signText(keys, signedPart(turn));

async function seal(turn, turns, before) {
  const state = groundOf(turn, before);
  const call = turn.end ? null : callFor(turns, state);
  const sealed = { ...turn, call, answered: turn.line ? answers(call, turn.line, state) : true };
  return { ...sealed, hash: await sha256(canonical(sealed)) };
}

// Checks a player's request against the rules and returns the finished ledger entry.
// `state` is the drawing grown from `turns`. Callers that already have it pass it in.
export async function playerTurn(input, turns, at, state = growAll(turns)) {
  const no = (message) => { throw new RuleError(message); };
  if (!input || typeof input !== 'object') no('That turn could not be read.');
  if (typeof input.game !== 'string' || !GAME_ID.test(input.game)) no('That game address is not valid.');
  const { v } = input; // editions 2 and 3 are still replayed here; the server decides which take new turns
  if (![2, 3, VERSION].includes(v) || (turns[0] && turns[0].v !== v)) no('The game has changed since this page was opened. Reload it to keep drawing.');
  if (!['auto', 'duo'].includes(input.mode)) no('Pick Auto or another player.');
  if (typeof input.author?.key !== 'string' || input.author.key.length !== 87 || typeof input.sig !== 'string' || input.sig.length !== 86) no('This turn is not signed.');
  const n = turns.length + 1;
  if (finished(turns)) no('This drawing is finished.');
  const end = Boolean(input.end); // finishes the drawing early, and draws nothing
  if (end && !turns.length) no('Draw a turn before you finish the drawing.');

  // A drawn texture comes with the turn that fills its territory with it. From then on both players have it.
  const texture = v > 3 && input.texture ? cleanTexture(input.texture) : null, textures = texturesIn(turns);
  if (texture && input.fill?.tissue !== textureId(n)) no('Fill your line with the texture you drew.');
  if (texture && Object.values(textures).some((t) => canonical(t) === canonical(texture))) no('That texture is already in this drawing. Pick it from the fills.');
  if (texture) textures[textureId(n)] = texture;

  const turn = {
    v, game: input.game, mode: input.mode, n, prev: turns.at(-1)?.hash ?? '',
    author: { kind: 'player', name: cleanName(input.author.name), id: await playerId(input.author.key), key: input.author.key },
    box: n === 1 ? cleanBox(input.box) : null, fill: !end && needsFill(n, v) ? cleanFill(input.fill, textures) : null, line: !end && needsLine(n, v) ? cleanLine(input.line) : null, ...(v > 3 ? { texture } : {}),
    ...(end ? { end: 1 } : {}), at, sig: input.sig,
  };
  if (turns[0] && turns[0].mode !== turn.mode) no('This game uses the other mode.');
  if (turn.mode === 'auto' && seatOf(n) === 1) no('It is Auto’s turn.');
  // Either player can finish, also while waiting for the other one.
  const drew = turns.find((t) => t.author.key === turn.author.key);
  if (end && !drew) no('Only a player who has drawn here can finish this drawing.');
  const mine = end ? drew : turns.find((t) => seatOf(t.n) === seatOf(n));
  const other = end ? null : turns.find((t) => seatOf(t.n) !== seatOf(n));
  if (mine && mine.author.key !== turn.author.key) no('This seat belongs to another player.');
  if (mine && mine.author.name !== turn.author.name) no('Your name is fixed once you have drawn in a game.');
  if (other && other.author.key === turn.author.key) no('Wait for the other player to answer.');
  if (!mine && other && other.author.name.toLowerCase() === turn.author.name.toLowerCase()) no('The other player already uses that name.');
  if (!(await textSigned(turn.author.key, turn.sig, signedPart(turn)))) no('The signature does not match this turn.');
  if (turn.line?.over) {
    if (!place(turn.line, state, n, turn.prev).line.over) no('That line has room to grow from the drawing, so it cannot start a new layer.');
  } else if (turn.line) {
    const problem = checkLine(state, growTurn(state, turn.line, n, turn.prev), turn.line);
    if (problem) no(problem);
  }
  return seal(turn, turns, state);
}

// `ground` is what Auto grows from: a new layer when the page is full.
export async function autoTurn(turns, at, state = growAll(turns), ground = groundFor(state)) {
  const { v, game, mode, n, hash } = turns.at(-1);
  return seal({
    v, game, mode, n: n + 1, prev: hash, author: { kind: 'auto', name: 'Auto', id: 'auto' },
    box: null, fill: null, line: null, ...(v > 3 ? { texture: null } : {}), ...autoMove(turns, ground), at,
  }, turns, state);
}

// Replays a whole game from nothing. Returns the first problem found, or null.
export async function auditGame(turns) {
  let seen = [], state = growAll([]);
  for (const turn of turns) {
    try {
      const again = turn.author.kind === 'auto' ? await autoTurn(seen, turn.at, state, groundOf(turn, state)) : await playerTurn(turn, seen, turn.at, state);
      if (canonical(again) !== canonical(turn)) return `turn ${seen.length + 1} was changed after it was played`;
      if ((turn.author.kind === 'auto') !== (turn.mode === 'auto' && seatOf(turn.n) === 1)) return `turn ${turn.n} has the wrong author`;
    } catch (error) {
      return `turn ${seen.length + 1}: ${error.message}`;
    }
    seen = [...seen, turn];
    state = growAll(seen, state);
  }
  return null;
}

// The quick check: every hash, link and signature, without growing the drawing again.
export async function checkChain(turns) {
  for (const [i, turn] of turns.entries()) {
    if (turns[i - 1]?.end) return `turn ${i + 1} was added after the drawing was finished`;
    const { hash, ...rest } = turn, { kind, key, id } = turn.author;
    if (turn.n !== i + 1 || turn.game !== turns[0].game || turn.prev !== (turns[i - 1]?.hash ?? '') || await sha256(canonical(rest)) !== hash) return `turn ${i + 1} was changed after it was played`;
    if (kind !== 'auto' && !(id === await playerId(key) && await textSigned(key, turn.sig, signedPart(turn)))) return `turn ${i + 1} has a bad signature`;
    if ((kind === 'auto') !== (turns[0].mode === 'auto' && seatOf(turn.n) === 1)) return `turn ${i + 1} has the wrong author`;
  }
  return null;
}
