// Replays every game: hashes, signatures, rules, growth, and Auto's moves.
// With VERIFY_DEEP=<count> only the newest games are grown again; older ones get the hash and signature check.
import { auditGame, checkChain } from '../lib/ledger.js';
import { auditGame as auditFirst } from '../lib/v1/ledger.js';
import { readGamesFolder } from '../server/local.js';

const games = await readGamesFolder(process.argv[2] ?? '.');
const deep = Number(process.env.VERIFY_DEEP ?? Infinity);
const newest = Object.entries(games).sort(([, a], [, b]) => b.at(-1).at.localeCompare(a.at(-1).at));
const results = await Promise.all(newest.map(async ([id, turns], i) => {
  const audit = turns[0].v === 1 ? auditFirst : i < deep ? auditGame : checkChain;
  return [id, turns[0].game === id ? await audit(turns) : 'wrong folder'];
}));
const bad = results.filter(([, problem]) => problem);
for (const [id, problem] of bad) console.error(`${id}: ${problem}`);
console.log(`${results.length - bad.length} of ${results.length} drawings verified, ${Object.values(games).flat().length} turns.`);
if (bad.length) process.exit(1);
