// Replays every game: hashes, signatures, rules, and Auto's moves.
import { auditGame } from '../lib/ledger.js';
import { readGamesFolder } from '../server/local.js';

const games = await readGamesFolder(process.argv[2] ?? '.');
const results = await Promise.all(Object.entries(games).map(async ([id, turns]) => [id, turns[0].game === id ? await auditGame(turns) : 'wrong folder']));
const bad = results.filter(([, problem]) => problem);
for (const [id, problem] of bad) console.error(`${id}: ${problem}`);
console.log(`${results.length - bad.length} of ${results.length} drawings verified, ${Object.values(games).flat().length} turns.`);
if (bad.length) process.exit(1);
