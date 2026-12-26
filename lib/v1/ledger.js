import { autoMove } from './auto.js';
import { GAME_ID, RuleError, TURNS, VERSION, answers, callFor, cleanFn, cleanName, cleanShape, restingFn, seatOf } from './rules.js';
import { canonical, playerId, sha256, textSigned } from '../seal.js';

// What a player signs. `prev` ties the signature to one exact position in one exact game.
export const signedPart = (t) => canonical({
  v: t.v, game: t.game, mode: t.mode, n: t.n, prev: t.prev, name: t.author.name, key: t.author.key, shape: t.shape, fn: t.fn,
});
const signatureHolds = (turn) => textSigned(turn.author.key, turn.sig, signedPart(turn));

const hashOf = ({ hash, ...rest }) => sha256(canonical(rest));

async function seal(turn, turns) {
  const call = callFor(turns);
  const sealed = { ...turn, call, answered: answers(call, turn.shape, turns) };
  return { ...sealed, hash: await hashOf(sealed) };
}

// Checks a player's request against the rules and returns the finished ledger entry.
export async function playerTurn(input, turns, at) {
  const no = (message) => { throw new RuleError(message); };
  if (!input || typeof input !== 'object') no('That turn could not be read.');
  if (typeof input.game !== 'string' || !GAME_ID.test(input.game)) no('That game address is not valid.');
  if (!['auto', 'duo'].includes(input.mode)) no('Pick Auto or another player.');
  if (typeof input.author?.key !== 'string' || input.author.key.length !== 87 || typeof input.sig !== 'string' || input.sig.length !== 86) no('This turn is not signed.');
  const n = turns.length + 1;
  if (n > TURNS) no('This drawing is finished.');

  const turn = {
    v: VERSION, game: input.game, mode: input.mode, n, prev: turns.at(-1)?.hash ?? '',
    author: { kind: 'player', name: cleanName(input.author.name), id: await playerId(input.author.key), key: input.author.key },
    shape: cleanShape(input.shape), fn: cleanFn(input.fn), at, sig: input.sig,
  };
  if (turns[0] && turns[0].mode !== turn.mode) no('This game uses the other mode.');
  if (turn.mode === 'auto' && seatOf(n) === 1) no('It is Auto’s turn.');
  const mine = turns.find((t) => seatOf(t.n) === seatOf(n));
  const other = turns.find((t) => seatOf(t.n) !== seatOf(n));
  if (mine && mine.author.key !== turn.author.key) no('This seat belongs to another player.');
  if (mine && mine.author.name !== turn.author.name) no('Your name is fixed once you have drawn in a game.');
  if (other && other.author.key === turn.author.key) no('Wait for the other player to answer.');
  if (!mine && other && other.author.name.toLowerCase() === turn.author.name.toLowerCase()) no('The other player already uses that name.');
  if (turn.fn.type === restingFn(turns)) no('That function rests this turn. Pick another one.');
  if (!(await signatureHolds(turn))) no('The signature does not match this turn.');
  return seal(turn, turns);
}

export async function autoTurn(turns, at) {
  const { game, mode, n, hash } = turns.at(-1);
  return seal({ v: VERSION, game, mode, n: n + 1, prev: hash, author: { kind: 'auto', name: 'Auto', id: 'auto' }, ...autoMove(turns), at }, turns);
}

// Replays a whole game from nothing. Returns the first problem found, or null.
export async function auditGame(turns) {
  const seen = [];
  for (const turn of turns) {
    try {
      const again = turn.author.kind === 'auto' ? await autoTurn(seen, turn.at) : await playerTurn(turn, seen, turn.at);
      if (canonical(again) !== canonical(turn)) return `turn ${seen.length + 1} was changed after it was played`;
      if (turn.mode === 'auto' && (turn.author.kind === 'auto') !== (seatOf(turn.n) === 1)) return `turn ${turn.n} has the wrong author`;
      if (turn.mode === 'duo' && turn.author.kind === 'auto') return `turn ${turn.n} has the wrong author`;
    } catch (error) {
      return `turn ${seen.length + 1}: ${error.message}`;
    }
    seen.push(turn);
  }
  return null;
}
