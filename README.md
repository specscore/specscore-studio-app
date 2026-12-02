# specscore-studio-app

Angular app served at [`specscore.studio/app/`](https://specscore.studio/app/) — the in-browser workspace for browsing **SpecScore** specifications hosted in GitHub repositories.

Sibling to [`specscore-studio`](https://github.com/specscore/specscore-studio) (the Astro marketing site that handles everything else on `specscore.studio`).

<!-- dev-approach:v1 -->
## Our approach to development

We build with our own tooling:

- **[SpecScore](https://specscore.md)** — specify requirements as `SpecScore.md` artifacts
- **[SpecStudio](https://specscore.studio)** — author & manage specs across their lifecycle
- **[inGitDB](https://ingitdb.com)** — store structured data in Git where applicable
- **[DALgo](https://dalgo.io)** — data access layer for Go
- **[cover100.dev](https://cover100.dev)** — drive toward 100% test coverage
- **[DataTug](https://datatug.io)** — query & explore data
<!-- /dev-approach -->

## What it does

- Sign in with GitHub / Google / Microsoft / Apple (Firebase Auth)
- Open any GitHub repo containing SpecScore specs and browse its `spec/features/`, `spec/plans/`, `spec/architecture/`, `spec/tests/` directories
- Render specification Markdown using GitHub's HTML-rendering API
- Per-user saved projects (Firestore-backed, planned)

## Tech stack

| Layer | Choice |
|---|---|
| Framework | Angular 21 (standalone components, zoneless change detection) |
| Build | Nx 22 + pnpm |
| UI | PrimeNG 21 + Tailwind CSS 4 (Aura theme) |
| Auth | Firebase Auth (`@angular/fire`-free; uses `firebase/auth` directly via DI tokens) |
| Data | Firestore via thin facade in `apps/app/src/app/core/firebase/firebase.providers.ts` |
| GitHub API | Raw `fetch()` with `Accept: application/vnd.github.html+json` for pre-rendered markdown |
| Deploy | Cloudflare Workers (Static Assets) — see `wrangler.jsonc` and `worker/index.js` |

## Local dev

```bash
pnpm install
pnpm exec nx serve app          # http://localhost:4200
pnpm exec nx test app           # unit tests
pnpm exec nx build app          # production build → dist/apps/app/browser/
```

Before sign-in works locally, fill in real Firebase credentials in `apps/app/src/environments/environment.ts` — the committed file has `YOUR_API_KEY` placeholders.

## Deploy

Production deploys happen automatically when you push to `main`. **Cloudflare's GitHub integration** (Workers Builds) runs `pnpm install && pnpm exec nx build app` and deploys to the `specscore-studio-app` Worker, bound to `specscore.studio/app/*`.

The Worker (`worker/index.js`) is a thin path-prefix-stripper:
- Requests under `/app/*` go to this Worker (Cloudflare route specificity)
- The Worker strips `/app/` and serves static assets from `dist/apps/app/browser/`
- 404s fall back to `/index.html` for Angular client-side routing

The GitHub Actions CI (`.github/workflows/ci.yml`) only verifies build + tests pass. It does **not** deploy.

## Repo layout

```
apps/
  app/                 Angular application
  app-e2e/             Playwright e2e (smoke tests)
worker/
  index.js             Cloudflare Worker: /app/ prefix stripper + SPA fallback
wrangler.jsonc         Cloudflare Workers config (routes, asset binding)
firebase.json          Firestore rules + indexes (auth/data backend)
.github/workflows/     CI: build + unit test on every push/PR
```

## SpecScore brand architecture

This repo is part of the **SpecScore.Studio** sub-brand (the public web home), not **SpecStudio** (the developer tooling layer). See [`marketing/branding/brand-architecture.md`](https://github.com/specscore/marketing/blob/main/branding/brand-architecture.md) for the full naming model.

### Review code and specifications together

A signed-in GitHub project page includes **Review code alongside this specification**. Choose a schema-version-1 JSON report generated with `codegrapher compare` to see changed files, symbols and relationships beside the project content. The report stays in the browser tab. **Compare revisions in CodeGrapher** opens the same repository and ref selection; the visitor can import the report in that tab or use a connected daemon from CodeGrapher’s live browser.

For example, `/app/github.com/acme/orders/spec/pricing?ref=feature%2Fpricing#page=comparison&base=main&head=feature%2Fpricing` opens the review section with the pricing specification at the head revision. For a local worktree, use `head=WORKTREE` in the fragment and omit the GitHub `ref`. Studio displays the forge’s copy of the specification and the chosen local code report.

`apps/app/public/components/studio-review-links.mjs` registers `<specscore-review-links>` for local bundling by Cockpit. Pass `repository="github.com/org/repo"`, optional `artifact-path`, and `base-ref` and `head-ref`. `current="studio"` or `current="graph"` hides the link to the current tool. The sibling `repository-comparison.mjs` is a byte-for-byte copy of `apps/codegrapher/public/components/repository-comparison.mjs` in `code-grapher/codegrapher-dev`. Update this copy from that source when adopting new comparison formats.
