# specscore-studio-app

Angular app served at [`specscore.studio/app/`](https://specscore.studio/app/) — the in-browser workspace for browsing **SpecsCore** specifications hosted in GitHub repositories.

Sibling to [`specscore-studio`](https://github.com/specscore/specscore-studio) (the Astro marketing site that handles everything else on `specscore.studio`).

<!-- dev-approach:v1 -->

## Our approach to development

We build with our own tooling:

- **[SpecsCore](https://specscore.org)** — specify requirements as `SpecsCore.md` artifacts
- **[SpecStudio](https://specscore.studio)** — author & manage specs across their lifecycle
- **[inGitDB](https://ingitdb.com)** — store structured data in Git where applicable
- **[DALgo](https://dalgo.io)** — data access layer for Go
- **[cover100.dev](https://cover100.dev)** — drive toward 100% test coverage
- **[DataTug](https://datatug.io)** — query & explore data

<!-- /dev-approach -->

## What it does

- Sign in with GitHub / Google / Microsoft / Apple (Firebase Auth)
- Read any public GitHub repository with SpecsCore specs, without signing in. Sign in only for private ones. Browse its `spec/features/`, `spec/plans/`, `spec/architecture/`, `spec/tests/` directories
- Show each requirement beside the code, formal model and tests that point to it, at an exact version
- Per-user saved projects (Firestore-backed, planned)

## Tech stack

| Layer      | Choice                                                                                  |
| ---------- | --------------------------------------------------------------------------------------- |
| Framework  | Angular 21 (standalone components, zoneless change detection)                           |
| Build      | Nx 22 + pnpm                                                                            |
| UI         | PrimeNG 21 + Tailwind CSS 4 (Aura theme)                                                |
| Auth       | Firebase Auth (`@angular/fire`-free; uses `firebase/auth` directly via DI tokens)       |
| Data       | Firestore via thin facade in `apps/app/src/app/core/firebase/firebase.providers.ts`     |
| GitHub API | Raw `fetch()` with `Accept: application/vnd.github.html+json` for pre-rendered markdown |
| Deploy     | Cloudflare Workers (Static Assets) — see `wrangler.jsonc` and `worker/index.js`         |

## Local dev

```bash
pnpm install
pnpm exec nx serve app          # http://localhost:4200
pnpm exec nx test app           # unit tests
pnpm exec nx build app          # production build → dist/apps/app/browser/
```

Before sign-in works locally, fill in real Firebase credentials in `apps/app/src/environments/environment.ts` — the committed file has `YOUR_API_KEY` placeholders.

## Deploy

A commit on `main` can deploy to production from GitHub Actions after its `Build & Test` job has passed. In [`.github/workflows/ci.yml`](.github/workflows/ci.yml), the `Deploy to Cloudflare` job uploads the bundle that job built and tested as a new version of the `specscore-studio-app` Worker, makes it live, and then compares the live site with the bundle. A commit that is no longer the newest in its turn is skipped. Only a green `Deploy to Cloudflare` job without a "Not deployed" notice means that the commit is live. Pull requests never deploy.

The job does not change routes. After editing `routes` in `wrangler.jsonc`, run `pnpm exec wrangler triggers deploy` yourself.

Cloudflare's own Workers Builds must stay disconnected from this repository. It would publish the same Worker a second time, without these tests.

The job needs two values and fails with one sentence when either is missing:

- `CLOUDFLARE_API_TOKEN`, a secret: a Cloudflare API token made from the "Edit Cloudflare Workers" template, limited to the account that owns the Worker. Everyone with write access to this repository can use it.
- `CLOUDFLARE_ACCOUNT_ID`, a variable: the ID of that account. It is an identifier, not a secret.

To go back to an earlier version, revert the change on `main`: the revert deploys like any other push. When a deploy fails after its switch, the job names the version that was live before and how to restore it. Restore it only while the failed version is still live and no other deploy is running or waiting, or you would undo a newer one.

The Worker (`worker/index.js`) is a thin path-prefix-stripper:

- Requests under `/app/*` go to this Worker (Cloudflare route specificity)
- The Worker strips `/app/` and serves static assets from `dist/apps/app/browser/`
- 404s fall back to `/index.html` for Angular client-side routing

## Repo layout

```
apps/
  app/                 Angular application
  app-e2e/             Playwright e2e (smoke tests)
worker/
  index.js             Cloudflare Worker: /app/ prefix stripper + SPA fallback
wrangler.jsonc         Cloudflare Workers config (routes, asset binding)
firebase.json          Firestore rules + indexes (auth/data backend)
.github/workflows/     CI: build + test on every PR and push to main; deploy from main
```

## SpecsCore brand architecture

This repo is part of the **SpecsCore.Studio** sub-brand (the public web home), not **SpecStudio** (the developer tooling layer). See [`marketing/branding/brand-architecture.md`](https://github.com/specscore/marketing/blob/main/branding/brand-architecture.md) for the full naming model.
