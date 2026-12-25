// A folder on this computer in place of GitHub, for development and tests.
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

export async function readGamesFolder(root) {
  const games = {};
  for (const id of await readdir(join(root, 'games')).catch(() => [])) {
    const folder = join(root, 'games', id, 'turns');
    const names = (await readdir(folder).catch(() => [])).filter((n) => n.endsWith('.json')).sort();
    if (names.length) games[id] = await Promise.all(names.map(async (n) => JSON.parse(await readFile(join(folder, n), 'utf8'))));
  }
  return games;
}

export function localStore(root) {
  let queue = Promise.resolve();
  const read = async () => ({ games: await readGamesFolder(root) });
  return {
    read,
    update(plan) {
      const job = queue.then(async () => {
        const { commits, result } = await plan((await read()).games);
        for (const { files } of commits) {
          for (const [path, content] of Object.entries(files)) {
            await mkdir(dirname(join(root, path)), { recursive: true });
            await writeFile(join(root, path), content);
          }
        }
        return { ...result, commits: commits.map((c) => createHash('sha1').update(c.message).digest('hex')) };
      });
      queue = job.catch(() => {});
      return job;
    },
  };
}
