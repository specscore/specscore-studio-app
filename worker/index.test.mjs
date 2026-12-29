// specscore:verifies feature/public-rule-page#ac:archive-guards
import assert from 'node:assert/strict';
import test from 'node:test';
import worker, { archive, archiveUrl } from './index.js';

const at = (path) => `https://specscore.studio/app/api/archive/${path}`;
const ask = (path, { headers, ...init } = {}) =>
  new Request(at(path), {
    headers: { 'sec-fetch-site': 'same-origin', ...headers },
    ...init,
  });
const bytes = (n) => new Response(new Uint8Array(n));

test('builds a fixed-host address from validated names', () => {
  const url = (path) => archiveUrl(new URL(at(path)));
  assert.equal(
    url('ana/rule'),
    'https://codeload.github.com/ana/rule/tar.gz/HEAD',
  );
  assert.equal(
    url('ana/rule?ref=feature/x'),
    'https://codeload.github.com/ana/rule/tar.gz/feature/x',
  );
  assert.equal(
    url('ana/rule?ref=foo./bar'),
    'https://codeload.github.com/ana/rule/tar.gz/foo./bar',
  );
  assert.equal(
    url('ana/rule?ref=v1.2.0'),
    'https://codeload.github.com/ana/rule/tar.gz/v1.2.0',
  );
  for (const path of [
    'ana',
    'ana/rule/more',
    '../rule',
    'ana/..%2Fx',
    'ana/ru%20le',
    'a%40evil.com/x',
  ]) {
    assert.equal(url(path), null, path);
  }
  for (const ref of [
    '',
    '.',
    '../x',
    'a//b',
    'a/./b',
    'a..b',
    'a/',
    '-x',
    'a?b',
    'a#b',
    'a.lock',
    'a.lock/b',
    '.a',
    'a.',
    'a@{1}',
    'é',
  ]) {
    assert.equal(url(`ana/rule?ref=${encodeURIComponent(ref)}`), null, ref);
  }
});

test('refuses unsafe requests before contacting GitHub', async () => {
  const never = () => assert.fail('contacted GitHub');
  assert.equal(
    (await archive(ask('ana/rule', { method: 'POST' }), {}, never)).status,
    405,
  );
  assert.equal(
    (
      await archive(
        ask('ana/rule', { headers: { 'sec-fetch-site': 'cross-site' } }),
        {},
        never,
      )
    ).status,
    403,
  );
  assert.equal(
    (await archive(new Request(at('ana/rule')), {}, never)).status,
    403,
  );
  assert.equal((await archive(ask('ana/a b'), {}, never)).status, 400);
  const env = {
    ARCHIVE_RATE: {
      limit: async ({ key }) => ({ success: key !== '192.0.2.1' }),
    },
  };
  assert.equal(
    (
      await archive(
        ask('ana/rule', { headers: { 'cf-connecting-ip': '192.0.2.1' } }),
        env,
        never,
      )
    ).status,
    429,
  );
  assert.equal(
    (await archive(ask('ana/rule'), env, async () => bytes(1))).status,
    200,
  );
});

test('streams a small archive, stores nothing and sends no visitor headers', async () => {
  let seen;
  const send = async (...args) => {
    seen = args;
    return bytes(5);
  };
  const answer = await archive(
    ask('ana/rule', { headers: { cookie: 'secret', authorization: 'secret' } }),
    {},
    send,
  );
  assert.equal(answer.status, 200);
  assert.equal((await answer.arrayBuffer()).byteLength, 5);
  assert.equal(seen[0], 'https://codeload.github.com/ana/rule/tar.gz/HEAD');
  assert.deepEqual(Object.keys(seen[1]).sort(), ['redirect', 'signal']);
  assert.equal(seen[1].redirect, 'manual');
  assert.equal(answer.headers.get('cache-control'), 'no-store');
  assert.equal(answer.headers.get('referrer-policy'), 'strict-origin');
});

test('reports missing, redirected, failing, stalled and oversized archives', async () => {
  const status = async (send) =>
    (await archive(ask('ana/rule'), {}, send, { limit: 10, timeout: 20 }))
      .status;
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
  const stalled = (_, { signal }) =>
    new Promise((_, fail) => {
      const alive = setTimeout(() => undefined, 5000);
      signal.addEventListener('abort', () => {
        clearTimeout(alive);
        fail(signal.reason);
      });
    });
  assert.equal(await status(stalled), 502);
  let cancelled = false;
  const big = new Response(
    new ReadableStream({
      cancel() {
        cancelled = true;
      },
    }),
    { headers: { 'content-length': '11' } },
  );
  assert.equal(await status(async () => big), 413);
  assert.equal(cancelled, true);
  const long = await archive(ask('ana/rule'), {}, async () => bytes(11), {
    limit: 10,
  });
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
  assert.equal((await worker.fetch(new Request(at('a/b')), env)).status, 403);
});

test('names the version that answers', async () => {
  const ASSETS = { fetch: async () => new Response('page') };
  const ask = (path, env) =>
    worker.fetch(new Request(`https://specscore.studio${path}`), {
      ASSETS,
      ...env,
    });
  for (const path of ['/app/', '/app/x', '/app/api/archive/a']) {
    const answer = await ask(path, { VERSION: { id: 'v-1' } });
    assert.equal(answer.headers.get('x-studio-version'), 'v-1');
    assert.equal(answer.headers.get('referrer-policy'), 'strict-origin');
  }
  assert.equal((await ask('/app/')).headers.has('x-studio-version'), false);
});
