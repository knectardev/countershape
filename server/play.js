import { autoTurn, playerTurn } from '../lib/ledger.js';
import { renderDrawing } from '../lib/drawing.js';
import { GAME_ID, PLAYABLE, RuleError, VERSION, describe, drawnIn, finished, growAll, houseOf } from '../lib/rules.js';
import { ConflictError, githubStore } from './github.js';
import { localStore } from './local.js';

// Vercel's free plan allows 100 deployments a day and every push makes one.
const DAILY_LIMIT = Number(process.env.DAILY_TURNS ?? 90);
const DAY = 86_400_000;

let store;
export function getStore() {
  if (store) return store;
  if (process.env.LOCAL_STORE) return (store = localStore(process.env.LOCAL_STORE));
  const { GAME_REPO, GAME_DEPLOY_KEY } = process.env;
  if (!GAME_REPO || !GAME_DEPLOY_KEY) throw new Error('GAME_REPO and GAME_DEPLOY_KEY are not set.');
  return (store = githubStore({ repo: GAME_REPO, privateKey: Buffer.from(GAME_DEPLOY_KEY, 'base64').toString() }));
}

// Number lists stay on one line: small files are the only ones the hosted app reads back.
const file = (turn) => `${JSON.stringify(turn, null, 2).replace(/\[\s+(-?\d[-\d,\s]*?)\s+\]/g, (_, list) => `[${list.replace(/\s+/g, ' ')}]`)}\n`;

export function commitFor(turns, state) {
  const turn = turns.at(-1);
  const { game, n, author } = turn, { end } = houseOf(turns), drawn = drawnIn(turns).length, over = finished(turns);
  return {
    author: { name: author.name, email: `${author.id}@players.countershape.invalid` },
    message: [
      turn.end && !over ? `${author.name} asks to finish` : turn.end ? `Finished by ${author.name} after ${drawn} ${drawn === 1 ? 'turn' : 'turns'}` : `Turn ${n} by ${author.name}: ${describe(turn)}`, '',
      `Game: ${game}`, turn.end && over ? 'Turn: finished' : end ? `Turn: ${n} of ${end}` : `Turn: ${n}`, `Turn-Author: ${author.name}`, `Player-Id: ${author.id}`, `Turn-Hash: ${turn.hash}`, '',
    ].join('\n'),
    files: {
      [`games/${game}/turns/${String(n).padStart(3, '0')}.json`]: file(turn),
      [`games/${game}/drawing.svg`]: renderDrawing(turns, 'c', state),
    },
  };
}

const planTurn = (input) => async (games) => {
  if (input?.mode === 'here') throw new RuleError('This drawing stays on the device it was made on.');
  const now = Date.now(), at = new Date(now).toISOString();
  const before = Object.hasOwn(games, input?.game) ? games[input.game] : [];
  if (input?.n !== before.length + 1) throw new ConflictError('The drawing moved on. Here is the latest version.');
  const pushesToday = Object.values(games).flat().filter((t) => t.author.kind === 'player' && now - Date.parse(t.at) < DAY).length;
  if (pushesToday >= DAILY_LIMIT) throw Object.assign(new RuleError('Today’s turns are used up. Every turn republishes the site, and the host allows a fixed number a day. Try again tomorrow.'), { status: 429 });

  if (before[0] && before[0].v < PLAYABLE) throw new RuleError('This drawing was started under earlier rules. You can look at it, but it takes no new turns.');
  if (input.v !== (before[0]?.v ?? VERSION)) throw new RuleError('The game has changed since this page was opened. Reload it to keep drawing.');
  let state = growAll(before);
  const mine = [...before, await playerTurn(input, before, at, state)];
  state = growAll(mine, state);
  const commits = [commitFor(mine, state)];
  let turns = mine;
  if (input.mode === 'auto' && !finished(mine)) {
    turns = [...mine, await autoTurn(mine, at, state)];
    commits.push(commitFor(turns, growAll(turns, state)));
  }
  return { commits, result: { turns } };
};

const reply = (status, body, headers = {}) => ({ status, body, headers: { 'Cache-Control': 'no-store', ...headers } });

function explain(error) {
  if (error instanceof RuleError) return reply(error.status ?? 422, { error: error.message });
  if (error instanceof ConflictError) return reply(409, { error: error.message });
  console.error(error);
  return reply(502, { error: 'The turn could not reach the repository. Nothing was saved. Try again.' });
}

export async function takeTurn(input) {
  for (let attempt = 0; ; attempt++) {
    try {
      return reply(200, await getStore().update(planTurn(input)));
    } catch (error) {
      // Another game may have pushed in between. The plan runs again on the newest state.
      if (error instanceof ConflictError && error.message.startsWith('Someone') && attempt < 3) continue;
      return explain(error);
    }
  }
}

export async function showGame(id) {
  if (!GAME_ID.test(id ?? '')) return reply(400, { error: 'That game address is not valid.' });
  try {
    const { games } = await getStore().read();
    if (!Object.hasOwn(games, id)) return reply(404, { error: 'There is no drawing at this address yet.' });
    return reply(200, { turns: games[id] }, { 'Cache-Control': 'public, max-age=0, s-maxage=2' });
  } catch (error) {
    return explain(error);
  }
}
