import { cp, mkdir, rm, writeFile } from 'node:fs/promises';
import { renderTerritory, sheet } from '../lib/render.js';
import { drawnIn, finished, growTurn, houseOf, linesOf, pageOf } from '../lib/rules.js';
import { HABITS, PATTERNS } from '../lib/habits.js';
import { readGamesFolder } from '../server/local.js';

process.env.VERIFY_DEEP ??= 24;
await import('./verify.mjs');

const root = process.argv[2] ?? '.';
await rm('dist', { recursive: true, force: true });
await Promise.all(['data/shows', 'drawings', 'icons'].map((d) => mkdir(`dist/${d}`, { recursive: true })));
const font = 'node_modules/@fontsource-variable/familjen-grotesk/files';
await Promise.all([
  cp('web', 'dist', { recursive: true }),
  cp('lib', 'dist/lib', { recursive: true }),
  ...['latin', 'latin-ext'].map((s) => cp(`${font}/familjen-grotesk-${s}-wght-normal.woff2`, `dist/fonts/${s}.woff2`)),
]);

// The pattern buttons show what the engine really draws. The page paints the texture buttons itself, in the drawing's colors.
const icon = (name, line, fill, [x, y, size]) => {
  const t = growTurn({ body: null }, line, 1, name);
  const svg = sheet('ink', renderTerritory(t, { box: 'ink', scope: name, fill, bare: true, opener: null, filler: null }))
    .replace(/viewBox="[^"]*" width="\d+" height="\d+"/, `viewBox="${x} ${y} ${size} ${size}"`).replace(/<rect [^>]*>/, '');
  return writeFile(`dist/icons/${name}.svg`, svg);
};
const path = [[385, 590], [450, 520], [540, 500], [610, 420]];
await Promise.all([
  ...Object.keys(HABITS).map((habit) => icon(habit, { habit, reach: 78, points: path }, null, [295, 285, 410])),
]);

const games = Object.values(await readGamesFolder(root)).filter((g) => g[0].v > 1).sort((a, b) => b.at(-1).at.localeCompare(a.at(-1).at));
const shown = games.slice(0, 48);
// Feature only drawings made with current picker patterns. Keep archival replays intact.
const shows = games.filter((g) => {
  const turns = drawnIn(g);
  return turns.length >= 4 && turns.every((turn) =>
    linesOf(turn).every(({ habit }) => !habit || Object.hasOwn(PATTERNS, habit)));
}).slice(0, 24);
await Promise.all([
  ...shown.map((g) => cp(`${root}/games/${g[0].game}/drawing.svg`, `dist/drawings/${g[0].game}.svg`)),
  writeFile('dist/data/games.json', JSON.stringify(shown.map((g) => ({ game: g[0].game, v: g[0].v, turns: drawnIn(g).length, of: houseOf(g).end, done: finished(g), page: pageOf(g), at: g.at(-1).at, names: [...new Set(drawnIn(g).map((t) => t.author.name))] })))),
  writeFile('dist/data/shows.json', JSON.stringify(shows.map((g) => g[0].game))),
  ...shows.map((g) => writeFile(`dist/data/shows/${g[0].game}.json`, JSON.stringify(drawnIn(g)))),
  writeFile('dist/data/build.json', JSON.stringify({
    commit: process.env.VERCEL_GIT_COMMIT_SHA ?? 'local',
    repo: process.env.GAME_REPO ?? null,
    turns: Object.fromEntries(games.map((g) => [g[0].game, g.length])),
  })),
]);
