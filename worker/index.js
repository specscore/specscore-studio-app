// Cloudflare Worker for specscore-studio-app
//
// Why this Worker exists
// ----------------------
// The Angular app is deployed under the URL prefix `/app/` (see baseHref in
// apps/app/project.json) and Cloudflare routes `specscore.studio/app/*` to
// this Worker. But the built static assets live at `dist/apps/app/browser/`
// WITHOUT an `/app/` segment in their paths — so the Worker has to strip the
// `/app/` prefix before delegating to the ASSETS binding, otherwise every
// resource 404s and SPA-fallback loops.
//
// Also handles client-side routing: on 404, serve /index.html so Angular's
// router can take over.
//
// The Astro marketing site (specscore-studio) keeps its catch-all route
// `specscore.studio/*` unchanged. Cloudflare's more-specific route wins, so
// `/app/*` requests come here and everything else falls through to studio.
//
// Security headers
// ----------------
// Every response carries `Referrer-Policy: strict-origin` per
// REQ:referrer-policy-strict-origin (spec/features/studio-url-scheme). This
// prevents private {org}/{repo}/{path} segments from leaking via the Referer
// header when a user follows a third-party link out of Studio.

// Public archives
// ---------------
// GET /app/api/archive/{owner}/{repo}?ref={ref} streams one public GitHub
// archive, so visitors can read public specifications without signing in or
// using up GitHub's API limit. The host is fixed here: only validated names
// reach the URL (REQ:no-host-templating-in-fetch).
// specscore:implements feature/public-rule-page#req:archive-route

const ARCHIVE_PREFIX = '/app/api/archive/';
const ARCHIVE_LIMIT = 10 * 1024 * 1024;
const ARCHIVE_TIMEOUT = 20_000;
const NAME = /^[A-Za-z0-9_.-]{1,100}$/;
const REF = /^[A-Za-z0-9_][A-Za-z0-9_.@+/-]{0,199}$/;

const refuse = (status) =>
  withSecurityHeaders(
    new Response(null, { status, headers: { 'Cache-Control': 'no-store' } }),
  );

/** Names Git itself would refuse are refused here too. Keep in step with
 *  apps/app/src/app/core/public-repo/version.ts. */
export function validRef(ref) {
  return (
    REF.test(ref) &&
    !ref.includes('..') &&
    !ref.includes('@{') &&
    !ref.endsWith('.') &&
    ref
      .split('/')
      .every((part) => part && !part.startsWith('.') && !part.endsWith('.lock'))
  );
}

/** The fixed-host archive address, or null when any part is not acceptable. */
export function archiveUrl(url) {
  const parts = url.pathname.slice(ARCHIVE_PREFIX.length).split('/');
  const ref = url.searchParams.get('ref') ?? 'HEAD';
  if (
    parts.length !== 2 ||
    !parts.every((part) => NAME.test(part) && !/^\.+$/.test(part))
  )
    return null;
  if (!validRef(ref)) return null;
  return `https://codeload.github.com/${parts[0]}/${parts[1]}/tar.gz/${ref.split('/').map(encodeURIComponent).join('/')}`;
}

/** Pass bytes through until the limit, then fail the download. */
function capped(limit) {
  let total = 0;
  return new TransformStream({
    transform(chunk, controller) {
      total += chunk.byteLength;
      if (total > limit) controller.error(new Error('archive too large'));
      else controller.enqueue(chunk);
    },
  });
}

export async function archive(
  request,
  env = {},
  send = fetch,
  { limit = ARCHIVE_LIMIT, timeout = ARCHIVE_TIMEOUT } = {},
) {
  if (request.method !== 'GET') return refuse(405);
  // A signal from browsers, not proof. The rate limit covers everyone else.
  if (request.headers.get('sec-fetch-site') !== 'same-origin')
    return refuse(403);
  const target = archiveUrl(new URL(request.url));
  if (!target) return refuse(400);
  if (env.ARCHIVE_RATE) {
    const { success } = await env.ARCHIVE_RATE.limit({
      key: request.headers.get('cf-connecting-ip') ?? 'unknown',
    });
    if (!success) return refuse(429);
  }
  let upstream;
  try {
    // No visitor header is copied. A redirect could leave the fixed host.
    // The deadline covers the whole download, not only its start.
    upstream = await send(target, {
      redirect: 'manual',
      signal: AbortSignal.timeout(timeout),
    });
  } catch {
    return refuse(502);
  }
  const reject = async (status) => {
    await upstream.body?.cancel().catch(() => undefined);
    return refuse(status);
  };
  if (upstream.status === 404) return reject(404);
  if (upstream.status !== 200 || !upstream.body) return reject(502);
  if (Number(upstream.headers.get('content-length') ?? 0) > limit)
    return reject(413);
  return withSecurityHeaders(
    new Response(upstream.body.pipeThrough(capped(limit)), {
      headers: {
        'Content-Type': 'application/octet-stream',
        // A repository can become private at any time.
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    }),
  );
}

const SECURITY_HEADERS = {
  'Referrer-Policy': 'strict-origin',
};

/** Clone a Response and append the security headers. */
function withSecurityHeaders(response) {
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
    headers.set(name, value);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export default {
  async fetch(request, env) {
    const response = await answer(request, env);
    // The deploy job checks which version answers.
    if (env.VERSION?.id)
      response.headers.set('X-Studio-Version', env.VERSION.id);
    return response;
  },
};

async function answer(request, env) {
  const url = new URL(request.url);
  const original = url.pathname;

  if (original.startsWith(ARCHIVE_PREFIX)) return archive(request, env);

  // Strip /app prefix for asset lookup. The exact `/app` and `/app/` cases
  // become the app's index.html directly.
  if (original === '/app' || original === '/app/') {
    url.pathname = '/index.html';
  } else if (original.startsWith('/app/')) {
    url.pathname = original.slice(4); // remove '/app', keep trailing '/...'
  }

  const assetResponse = await env.ASSETS.fetch(new Request(url, request));

  // SPA fallback: serve /index.html on 404 so Angular's client-side router
  // can handle the route.
  if (assetResponse.status === 404) {
    const indexUrl = new URL(request.url);
    indexUrl.pathname = '/index.html';
    const fallback = await env.ASSETS.fetch(new Request(indexUrl, request));
    return withSecurityHeaders(fallback);
  }

  return withSecurityHeaders(assetResponse);
}
