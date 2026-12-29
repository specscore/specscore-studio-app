// Serves the built app through the real Worker, for browser tests.
// Usage: node worker/serve.mjs [port]
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import worker from './index.js';

const root = fileURLToPath(
  new URL('../dist/apps/app/browser', import.meta.url),
);
const types = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};
const ASSETS = {
  async fetch(request) {
    const path = normalize(new URL(request.url).pathname);
    try {
      return new Response(await readFile(join(root, path)), {
        headers: {
          'content-type': types[extname(path)] ?? 'application/octet-stream',
        },
      });
    } catch {
      return new Response(null, { status: 404 });
    }
  },
};
const port = Number(process.argv[2] ?? 4200);
createServer(async (incoming, outgoing) => {
  const answer = await worker.fetch(
    new Request(`http://localhost:${port}${incoming.url}`, {
      method: incoming.method,
      headers: incoming.headers,
    }),
    { ASSETS },
  );
  outgoing.writeHead(answer.status, Object.fromEntries(answer.headers));
  outgoing.end(Buffer.from(await answer.arrayBuffer()));
}).listen(port, '127.0.0.1');
