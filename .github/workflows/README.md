# CI/CD Workflows

## ci.yml — Main CI Pipeline

Runs on every push to `main` and every PR targeting `main`.

### Build & Test

| Step                   | Command                                                                |
| ---------------------- | ---------------------------------------------------------------------- |
| Install dependencies   | `pnpm install --frozen-lockfile`                                       |
| Worker tests           | `node --test worker/index.test.mjs`                                    |
| Unit tests             | `pnpm exec nx test app`                                                |
| Production build       | `pnpm exec nx build app --configuration=production`                    |
| Browser tests          | `pnpm exec playwright test --config apps/app-e2e/playwright.config.ts` |
| Save the tested bundle | Uploads `dist/apps/app/browser` (push to `main` only)                  |

The "Required CI" ruleset requires the check named `Build & Test`. Keep that name.

### Deploy to Cloudflare

Runs only on a push to `main`, after **Build & Test** has passed, in the `production` environment. One deploy runs at a time, and a running deploy is never cancelled.

1. Fails with one sentence if the `CLOUDFLARE_API_TOKEN` secret or the `CLOUDFLARE_ACCOUNT_ID` variable is missing.
2. Downloads the bundle that **Build & Test** saved and checks that it is complete. It does not build again.
3. Runs `wrangler deploy` with the version pinned in `package.json`. If `main` has moved on, it leaves a notice instead: the newer commit's own run deploys.
4. Checks the live site: `/app/` names the deployed `main-*.js`, and the public archive route returns a real archive.

See [Deploy](../../README.md#deploy) for the two values.

## What's intentionally not here

- **No preview deploy.** Pull requests are built and tested, not published.
