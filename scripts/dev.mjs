// Local server. Turns go to .local/ and nothing is published.
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';

process.env.LOCAL_STORE ??= '.local';
mkdirSync(process.env.LOCAL_STORE, { recursive: true });
const build = () => execFileSync(process.execPath, ['scripts/build.mjs', process.env.LOCAL_STORE]);
build();
const { showGame, takeTurn } = await import('../server/play.js');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const port = Number(process.env.PORT ?? 4173);

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const json = ({ status, body, headers }) => res.writeHead(status, { ...headers, 'Content-Type': 'application/json' }).end(JSON.stringify(body));
  try {
    if (url.pathname === '/api/game') return json(await showGame(url.searchParams.get('id')));
    if (url.pathname === '/api/turn') {
      let text = '';
      for await (const chunk of req) text += chunk;
      const result = await takeTurn(JSON.parse(text));
      if (result.status === 200) build();
      return json(result);
    }
    const path = normalize(url.pathname === '/' ? '/index.html' : url.pathname);
    res.writeHead(200, { 'Content-Type': TYPES[extname(path)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' }).end(await readFile(join('dist', path)));
  } catch (error) {
    if (!res.headersSent) res.writeHead(404);
    res.end('Not found');
  }
}).listen(port, '127.0.0.1', () => console.log(`http://127.0.0.1:${port}`));
