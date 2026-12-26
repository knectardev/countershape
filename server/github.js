// Reads and writes the game's own repository over SSH with a deploy key.
// A deploy key opens this one repository only, so the hosted app never holds account-wide access.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import git from 'isomorphic-git';
import ssh2 from 'ssh2';

// GitHub's published host keys: https://api.github.com/meta
const HOST_KEYS = new Set([
  '+DiY3wvvV6TuJJhbpZisF/zLDA0zPMSvHdkr4UvCOqU',
  'p2QAMXNIC1TJYWeIOttrVc98/R1BUFWu3/LiyKgUfQM',
  'uNiVztksCsDhcc0u9e8BujQXVUpKZIDTMczCvj3tD2s',
]);
const REF = 'refs/heads/main';
const FLUSH = '0000';
const pkt = (line) => (Buffer.byteLength(line) + 4).toString(16).padStart(4, '0') + line;

export class ConflictError extends Error {}

function connect(privateKey) {
  return new Promise((resolve, reject) => {
    const client = new ssh2.Client();
    client.once('ready', () => resolve(client)).once('error', reject);
    client.connect({
      host: 'github.com', username: 'git', privateKey, readyTimeout: 10_000,
      hostVerifier: (key) => HOST_KEYS.has(createHash('sha256').update(key).digest('base64').replace(/=+$/, '')),
    });
  });
}

// Wraps one remote command in a small reader that understands git's packet lines.
function run(client, command) {
  return new Promise((resolve, reject) => {
    client.exec(command, (error, stream) => {
      if (error) return reject(error);
      let buffer = Buffer.alloc(0), ended = false, wake = () => {}, stderr = '';
      const chunks = [];
      stream.on('data', (chunk) => { chunks.push(chunk); wake(); });
      stream.stderr.on('data', (chunk) => { stderr += chunk; });
      stream.on('close', () => { ended = true; wake(); });
      const pull = () => { if (chunks.length) buffer = Buffer.concat([buffer, ...chunks.splice(0)]); };
      const need = async (size) => {
        for (pull(); buffer.length < size; pull()) {
          if (ended) throw new Error(`GitHub closed the connection. ${stderr.trim()}`);
          await new Promise((r) => { wake = r; });
        }
      };
      resolve({
        write: (data) => stream.write(data),
        end: (data) => stream.end(data),
        async line() {
          await need(4);
          const size = parseInt(buffer.toString('latin1', 0, 4), 16);
          if (size === 0) { buffer = buffer.subarray(4); return null; }
          await need(size);
          const line = buffer.toString('utf8', 4, size);
          buffer = buffer.subarray(size);
          return line.replace(/\n$/, '');
        },
        async rest() {
          while (!ended) await new Promise((r) => { wake = r; });
          pull();
          return buffer;
        },
      });
    });
  });
}

async function advertisedHead(channel) {
  let head = null;
  for (let line; (line = await channel.line()) !== null;) {
    const [oid, ref] = line.split('\0')[0].split(' ');
    if (ref === REF) head = oid;
  }
  if (!head) throw new Error('The repository has no main branch.');
  return head;
}

export function githubStore({ repo, privateKey }) {
  const gitdir = join(tmpdir(), 'countershape.git');
  const at = { fs, gitdir };
  let ready, cached = null;

  async function readGames(commit) {
    const { commit: { tree: root } } = await git.readCommit({ ...at, oid: commit });
    const trees = new Map();
    const list = async (oid) => {
      const { tree } = await git.readTree({ ...at, oid });
      trees.set(oid, tree);
      return tree;
    };
    const gamesOid = (await list(root)).find((e) => e.path === 'games')?.oid;
    const games = {};
    for (const folder of gamesOid ? await list(gamesOid) : []) {
      if (folder.type !== 'tree') continue;
      const turnsOid = (await list(folder.oid)).find((e) => e.path === 'turns')?.oid;
      if (!turnsOid) continue;
      const files = await list(turnsOid);
      games[folder.path] = await Promise.all(files.map(async ({ oid }) =>
        JSON.parse(Buffer.from((await git.readBlob({ ...at, oid })).blob).toString())));
      games[folder.path].sort((a, b) => a.n - b.n);
    }
    return { head: commit, root, games };
  }

  async function snapshot(client) {
    ready ??= mkdir(join(gitdir, 'objects', 'pack'), { recursive: true }).then(() => git.init({ ...at, bare: true, defaultBranch: 'main' }));
    await ready;
    const channel = await run(client, `git-upload-pack '${repo}.git'`);
    const head = await advertisedHead(channel);
    if (cached?.head === head) { channel.end(FLUSH); return cached; }
    // The newest commit only, and no finished drawings: turns are tiny, drawings are not.
    channel.write(pkt(`want ${head} no-progress filter agent=countershape\n`) + pkt('deepen 1\n') + pkt('filter blob:limit=16k\n') + FLUSH + pkt('done\n'));
    while (await channel.line() !== null); // "shallow" lines
    const reply = await channel.line();
    if (reply !== 'NAK') throw new Error(`Unexpected reply from GitHub: ${reply}`);
    const pack = await channel.rest();
    const filepath = join('objects', 'pack', `pack-${head}.pack`);
    await writeFile(join(gitdir, filepath), pack);
    await git.indexPack({ fs, dir: gitdir, gitdir, filepath });
    return (cached = await readGames(head));
  }

  // Writes files into a tree and returns the new root. Collects every new object for the pack.
  async function graft(oid, files, fresh) {
    const entries = oid ? [...(await git.readTree({ ...at, oid })).tree] : [];
    const groups = new Map();
    for (const [path, content] of files) {
      const [first, ...others] = path.split('/');
      groups.set(first, [...(groups.get(first) ?? []), [others.join('/'), content]]);
    }
    for (const [name, inner] of groups) {
      const index = entries.findIndex((e) => e.path === name);
      const leaf = inner[0][0] === '';
      const child = leaf
        ? await git.writeBlob({ ...at, blob: Buffer.from(inner[0][1]) })
        : await graft(entries[index]?.oid, inner, fresh);
      fresh.add(child);
      const entry = { path: name, oid: child, type: leaf ? 'blob' : 'tree', mode: leaf ? '100644' : '040000' };
      if (index < 0) entries.push(entry); else entries[index] = entry;
    }
    const tree = await git.writeTree({ ...at, tree: entries });
    fresh.add(tree);
    return tree;
  }

  async function push(client, base, commits) {
    const fresh = new Set();
    let { root } = base, parent = base.head;
    const shas = [];
    for (const { files, message, author } of commits) {
      root = await graft(root, Object.entries(files), fresh);
      const timestamp = Math.floor(Date.now() / 1000);
      parent = await git.writeCommit({ ...at, commit: {
        message, tree: root, parent: [parent],
        author: { ...author, timestamp, timezoneOffset: 0 },
        committer: { name: 'Countershape', email: 'game@countershape.invalid', timestamp, timezoneOffset: 0 },
      } });
      fresh.add(parent);
      shas.push(parent);
    }
    const { packfile } = await git.packObjects({ ...at, oids: [...fresh] });
    const channel = await run(client, `git-receive-pack '${repo}.git'`);
    if (await advertisedHead(channel) !== base.head) {
      channel.end(FLUSH);
      throw new ConflictError('Someone else drew first.');
    }
    channel.write(pkt(`${base.head} ${parent} ${REF}\0 report-status agent=countershape`) + FLUSH);
    channel.end(Buffer.from(packfile));
    const unpack = await channel.line(), result = await channel.line();
    if (result?.startsWith('ng') && /fetch first|non-fast-forward|lock|stale/i.test(result)) throw new ConflictError('Someone else drew first.');
    if (unpack !== 'unpack ok' || result !== `ok ${REF}`) throw new Error(`GitHub refused the turn: ${unpack} / ${result}`);
    return shas;
  }

  const session = async (work) => {
    const client = await connect(privateKey);
    client.on('error', () => {}); // late socket errors after a finished exchange
    try { return await work(client); } finally { client.end(); }
  };
  return {
    read: () => session(snapshot),
    // `plan` sees the newest games and returns the commits to add on top of them.
    update: (plan) => session(async (client) => {
      const base = await snapshot(client);
      const { commits, result } = await plan(base.games);
      return { ...result, commits: await push(client, base, commits) };
    }),
  };
}
