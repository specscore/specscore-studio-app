// specscore:verifies feature/public-rule-page#ac:archive-guards
import assert from 'node:assert/strict';
import test from 'node:test';
import worker, { archive, archiveUrl } from './index.js';

const at = (path) => `https://specscore.studio/app/api/archive/${path}`;
const ask = (path, init) => new Request(at(path), init);
const bytes = (n) => new Response(new Uint8Array(n));

test('builds a fixed-host address from validated names', () => {
  assert.equal(
    archiveUrl(new URL(at('ana/rule'))),
    'https://codeload.github.com/ana/rule/tar.gz/HEAD',
  );
  assert.equal(
    archiveUrl(new URL(at('ana/rule?ref=feature/x'))),
    'https://codeload.github.com/ana/rule/tar.gz/feature/x',
  );
  for (const path of [
    'ana',
    'ana/rule/more',
    '../rule',
    'ana/..%2Fx',
    'ana/ru%20le',
    'a%40evil.com/x',
    'ana/rule?ref=../x',
    'ana/rule?ref=a//b',
    'ana/rule?ref=a/./b',
    'ana/rule?ref=',
    'ana/rule?ref=-x',
    'ana/rule?ref=a%3Fb',
    'ana/rule?ref=a%23b',
  ]) {
    assert.equal(archiveUrl(new URL(at(path))), null, path);
  }
});

test('refuses unsafe requests before contacting GitHub', async () => {
  const never = () => assert.fail('contacted GitHub');
  assert.equal(
    (await archive(ask('ana/rule', { method: 'POST' }), never)).status,
    405,
  );
  assert.equal(
    (
      await archive(
        ask('ana/rule', { headers: { 'sec-fetch-site': 'cross-site' } }),
        never,
      )
    ).status,
    403,
  );
  assert.equal((await archive(ask('ana/a b'), never)).status, 400);
});

test('streams a small archive and sends no visitor headers', async () => {
  let seen;
  const send = async (...args) => {
    seen = args;
    return bytes(5);
  };
  const answer = await archive(
    ask('ana/rule', { headers: { cookie: 'secret', authorization: 'secret' } }),
    send,
  );
  assert.equal(answer.status, 200);
  assert.equal((await answer.arrayBuffer()).byteLength, 5);
  assert.equal(seen[0], 'https://codeload.github.com/ana/rule/tar.gz/HEAD');
  assert.equal(seen[1].headers, undefined);
  assert.equal(seen[1].redirect, 'manual');
  assert.equal(answer.headers.get('referrer-policy'), 'strict-origin');
});

test('reports missing, redirected, failing and oversized archives', async () => {
  const status = async (send) =>
    (await archive(ask('ana/rule'), send, 10)).status;
  assert.equal(
    await status(async () => new Response(null, { status: 404 })),
    404,
  );
  assert.equal(
    await status(
      async () =>
        new Response(null, {
          status: 302,
          headers: { location: 'https://evil.example' },
        }),
    ),
    502,
  );
  assert.equal(
    await status(async () => {
      throw new Error('offline');
    }),
    502,
  );
  assert.equal(
    await status(
      async () => new Response('x', { headers: { 'content-length': '11' } }),
    ),
    413,
  );
  const long = await archive(ask('ana/rule'), async () => bytes(11), 10);
  await assert.rejects(long.arrayBuffer());
});

test('serves the app for other addresses', async () => {
  const env = {
    ASSETS: { fetch: async (r) => new Response(new URL(r.url).pathname) },
  };
  const answer = await worker.fetch(
    new Request('https://specscore.studio/app/github.com/a/b'),
    env,
  );
  assert.equal(await answer.text(), '/github.com/a/b');
});
