import { autoMore, autoMove } from './auto.js';
import { textureId, texturesIn } from './texture.js';
import { GAME_ID, MODES, RuleError, VERSION, add, answered, askers, blank, callFor, checkLine, checkSmears, cleanBackground, cleanBox, cleanFill, cleanHouse, cleanLine, cleanMore, cleanName, cleanPage, cleanTexture, finished, groundFor, groundOf, growAll, growTurn, houseOf, islands, linesOf, needsFill, needsLine, nextSeat, pageOf, place, roomFor, seatIn, seatOf, smears, touches } from './rules.js';
import { canonical, playerId, sha256, signText, textSigned } from './seal.js';
import { smear } from './smear.js';

export { canonical, createKeys, publicKey, playerId, sha256 } from './seal.js';

// What a player signs. `prev` ties the signature to one exact position in one exact game.
export const signedPart = (t) => canonical({
  ...(t.origin ? { origin: t.origin } : {}),
  v: t.v, game: t.game, mode: t.mode, n: t.n, prev: t.prev, name: t.author.name, key: t.author.key,
  box: t.box ?? null, fill: t.fill ?? null, line: t.line ?? null, ...(t.v > 3 ? { texture: t.texture ?? null } : {}), ...(t.v > 4 ? { background: t.background ?? null } : {}), ...(t.v > 5 ? { house: t.house ?? null, more: t.more ?? null, seat: t.seat } : {}), ...(t.v > 6 ? { page: t.page ?? null } : {}), ...(t.end ? { end: 1 } : {}),
});
export const sign = (keys, turn) => signText(keys, signedPart(turn));

async function seal(turn, turns, before) {
  const state = groundOf(turn, before);
  const call = turn.end ? null : callFor(turns, state);
  const sealed = { ...turn, call, answered: turn.line ? answered(call, linesOf(turn), state) : true };
  return { ...sealed, hash: await sha256(canonical(sealed)) };
}

// Checks a player's request against the rules and returns the finished ledger entry.
// `state` is the drawing grown from `turns`. Callers that already have it pass it in.
export async function playerTurn(input, turns, at, state = growAll(turns)) {
  const no = (message) => { throw new RuleError(message); };
  if (!input || typeof input !== 'object') no('That turn could not be read.');
  if (typeof input.game !== 'string' || !GAME_ID.test(input.game)) no('That game address is not valid.');
  const { v } = input; // editions 2 and 3 are still replayed here; the server decides which take new turns
  if (![2, 3, 4, 5, 6, 7, VERSION].includes(v) || (turns[0] && turns[0].v !== v)) no('The game has changed since this page was opened. Reload it to keep drawing.');
  if (!MODES.includes(input.mode) || (input.mode === 'here' && v < 6)) no('Pick Auto or another player.');
  if (typeof input.author?.key !== 'string' || input.author.key.length !== 87 || typeof input.sig !== 'string' || input.sig.length !== 86) no('This turn is not signed.');
  const smeared = smears(input);
  if (smeared && v < 8) no('This drawing began before smears. Draw a line instead.');
  const n = turns.length + 1, opening = n === 1 && v > 5 && !input.end ? cleanHouse(input.house, input.mode) : null, house = opening ?? houseOf(turns);
  const page = n === 1 && v > 6 && !input.end ? cleanPage(input.page) : null, height = page ?? pageOf(turns);
  if (n === 1) state = { ...state, height, flat: blank(height, v).flat };
  if (finished(turns)) no('This drawing is finished.');
  const end = Boolean(input.end); // finishes the drawing early, and draws nothing
  if (end && !turns.length) no('Draw a turn before you finish the drawing.');

  // A drawn texture comes with the turn that fills its territory with it. From then on both players have it.
  // A smear has no filling, so it brings no texture either.
  const texture = v > 3 && input.texture && !smeared ? cleanTexture(input.texture) : null, textures = texturesIn(turns);
  if (texture && input.fill?.tissue !== textureId(n)) no('Fill your line with the texture you drew.');
  if (texture && Object.values(textures).some((t) => canonical(t) === canonical(texture))) no('That texture is already in this drawing. Pick it from the fills.');
  if (texture) textures[textureId(n)] = texture;

  const turn = {
    v, game: input.game, mode: input.mode, n, prev: turns.at(-1)?.hash ?? '',
    author: { kind: 'player', name: cleanName(input.author.name), id: await playerId(input.author.key), key: input.author.key },
    box: n === 1 ? cleanBox(input.box) : null, fill: !end && !smeared && needsFill(n, v) ? cleanFill(input.fill, textures) : null, line: !end && needsLine(n, v) ? cleanLine(input.line, height, turns[0]?.origin ? n - 1 : undefined) : null, ...(v > 3 ? { texture } : {}),
    ...(v > 4 ? { background: n === 1 ? cleanBackground(input.background, cleanBox(input.box)) : null } : {}), ...(end ? { end: 1 } : {}), at, sig: input.sig,
  };
  if (v > 5) Object.assign(turn, { house: opening, more: turn.line ? cleanMore(input.more, turn.line, house, height) : null, seat: input.seat });
  if (linesOf(turn).some(l => l.edit) && (house.players !== 1 || turn.mode !== 'here' || turn.more?.length || !state.territories.some(t => t.by === turn.line.edit))) no('Choose an existing solo stroke to edit.');
  if (linesOf(turn).some(l => l.move) && (house.players !== 1 || turn.mode !== 'here' || turn.more?.length)) no('Move one shape in a solo drawing.');
  if (smeared && turn.line) checkSmears(linesOf(turn));
  if (v > 6) turn.page = page;
  if (linesOf(turn).length > roomFor(turns, house)) no('The drawing has no room for that many lines.');
  if (turns[0] && turns[0].mode !== turn.mode) no('This game uses the other mode.');
  if (turn.mode === 'auto' && nextSeat(turns) === 1) no('It is Auto’s turn.');
  // Either player can finish, also while waiting for the other one.
  const drew = turns.find((t) => t.author.key === turn.author.key);
  if (end && !drew) no('Only a player who has drawn here can finish this drawing.');
  if (end && v > 5 && askers(turns).includes(turn.author.key)) no('You have already asked to finish. The others have to agree.');
  // In open play whoever draws takes a free seat and keeps it. Otherwise the seats take turns.
  const seat = v > 5 ? turn.seat : seatOf(n);
  if (v > 5 && !(Number.isInteger(seat) && seat >= 0 && seat < house.players)) no('That seat is not at this table.');
  if (v > 5 && (end ? seatIn(drew) !== seat : house.play === 'turns' && seat !== nextSeat(turns))) no('It is another player’s turn.');
  const mine = end ? drew : turns.find((t) => seatIn(t) === seat);
  const others = end ? [] : turns.filter((t) => seatIn(t) !== seat);
  if (mine && mine.author.key !== turn.author.key) no('This seat belongs to another player.');
  if (mine && mine.author.name !== turn.author.name) no('Your name is fixed once you have drawn in a game.');
  if (others.some((t) => t.author.key === turn.author.key)) no(house.play === 'open' ? 'You already have a seat in this drawing.' : 'Wait for the other player to answer.');
  if (!mine && others.some((t) => t.author.name.toLowerCase() === turn.author.name.toLowerCase())) no('The other player already uses that name.');
  if (!(await textSigned(turn.author.key, turn.sig, signedPart(turn)))) no('The signature does not match this turn.');
  const lines = linesOf(turn);
  let so = state; // each line grows from the ones before it
  for (const [i, line] of lines.entries()) {
    if (line.edit) {
      if (line.habit && !so.territories.some(t => t.by === line.edit && !t.pen && !t.void)) no('Choose a patterned shape.');
      continue;
    }
    if (line.smear) {
      if (!so.body) no('There is nothing to smear yet.');
      so = smear(so, line) ?? no('That smear misses the drawing. Drag on the drawing itself.');
      continue;
    }
    const apart = Boolean(line.apart);
    let grown;
    if (line.void && (apart || line.over)) no('A filled space is neither an island nor on top.');
    if (line.pen && !so.flat) no('This drawing began before loops. Draw another line instead.');
    if (line.pen && !line.over && so.body) no('A line that stays a line lies on top of the drawing.');
    if (so.flat && line.over && (apart || !so.body)) no(apart ? 'A line on top is not an island.' : 'There is nothing to draw over yet.');
    if (apart && !islands(v)) no('This drawing began before islands. Start the line on the drawing.');
    if (line.void || line.pen) grown = growTurn(so, line, n, turn.prev, i); // refuses a spot that is not empty
    else if (line.over && so.flat) grown = growTurn(so, line, n, turn.prev, i);
    else if (line.over) {
      const placed = apart || place(line, so, n, turn.prev, v, i);
      if (!placed.line?.over) no('That line has room to grow, so it cannot start a new layer.');
      grown = placed.grown;
    } else {
      if (islands(v) && apart !== Boolean(so.body && !touches(so.body, line))) no(apart ? 'That line touches the drawing, so it cannot be an island.' : 'That line touches nothing, so it has to be an island.');
      grown = growTurn(so, line, n, turn.prev, i);
      const problem = checkLine(so, grown, line, v);
      if (problem) no(problem);
    }
    if (i < lines.length - 1) so = add(so, grown, line);
  }
  return seal(turn, turns, state);
}

// `ground` is what Auto grows from: a new layer when the page is full.
export async function autoTurn(turns, at, state = growAll(turns), ground = groundFor(state)) {
  const { v, game, mode, n, hash } = turns.at(-1);
  const made = autoMove(turns, ground), more = v > 5 ? { house: null, more: autoMore(turns, state, made.line), seat: 1 } : {};
  if (made.fill && turns.at(-1).fill?.shadow?.auto) made.fill.shadow = turns.at(-1).fill.shadow;
  return seal({
    v, game, mode, n: n + 1, prev: hash, author: { kind: 'auto', name: 'Auto', id: 'auto' },
    box: null, fill: null, line: null, ...(v > 3 ? { texture: null } : {}), ...(v > 4 ? { background: null } : {}), ...made, ...more, ...(v > 6 ? { page: null } : {}), at,
  }, turns, state);
}

// Replays a whole game from nothing. Returns the first problem found, or null.
export async function auditGame(turns) {
  let seen = [], state = growAll([]);
  for (const turn of turns) {
    try {
      const again = turn.author.kind === 'auto' ? await autoTurn(seen, turn.at, state, groundOf(turn, state)) : await playerTurn(turn, seen, turn.at, state);
      if (canonical(again) !== canonical(turn)) return `turn ${seen.length + 1} was changed after it was played`;
      if ((turn.author.kind === 'auto') !== (turn.mode === 'auto' && seatIn(turn) === 1)) return `turn ${turn.n} has the wrong author`;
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
    if (turns[i - 1]?.end && finished(turns.slice(0, i))) return `turn ${i + 1} was added after the drawing was finished`;
    const { hash, ...rest } = turn, { kind, key, id } = turn.author;
    if (turn.n !== i + 1 || turn.game !== turns[0].game || turn.prev !== (turns[i - 1]?.hash ?? '') || await sha256(canonical(rest)) !== hash) return `turn ${i + 1} was changed after it was played`;
    if (kind !== 'auto' && !(id === await playerId(key) && await textSigned(key, turn.sig, signedPart(turn)))) return `turn ${i + 1} has a bad signature`;
    if ((kind === 'auto') !== (turns[0].mode === 'auto' && seatIn(turn) === 1)) return `turn ${i + 1} has the wrong author`;
  }
  return null;
}
