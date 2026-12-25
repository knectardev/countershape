import './verify.mjs';
import { cp, mkdir, rm, writeFile } from 'node:fs/promises';
import { readGamesFolder } from '../server/local.js';

const root = process.argv[2] ?? '.';
await rm('dist', { recursive: true, force: true });
await mkdir('dist/data', { recursive: true });
const font = 'node_modules/@fontsource-variable/familjen-grotesk/files';
await Promise.all([
  cp('web', 'dist', { recursive: true }),
  cp('lib', 'dist/lib', { recursive: true }),
  ...['latin', 'latin-ext'].map((s) => cp(`${font}/familjen-grotesk-${s}-wght-normal.woff2`, `dist/fonts/${s}.woff2`)),
]);
const games = Object.values(await readGamesFolder(root)).sort((a, b) => b.at(-1).at.localeCompare(a.at(-1).at));
await Promise.all([
  writeFile('dist/data/games.json', JSON.stringify(games.slice(0, 60))),
  writeFile('dist/data/build.json', JSON.stringify({
    commit: process.env.VERCEL_GIT_COMMIT_SHA ?? 'local',
    repo: process.env.GAME_REPO ?? null,
    turns: Object.fromEntries(games.map((g) => [g[0].game, g.length])),
  })),
]);
