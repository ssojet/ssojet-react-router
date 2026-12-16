# Contributing

Thanks for helping. This is a single-package repo (the root is the package).

## Setup

Requirements: Node.js 20.19 or newer and pnpm 10.24.0 (`corepack enable` picks it up from `packageManager`).

```bash
pnpm install --frozen-lockfile
pnpm check          # biome lint + format check
pnpm typecheck      # the package, then the test app (after react-router typegen)
pnpm test:coverage  # unit tests + flow tests against a built React Router app
pnpm build
pnpm check:edge && pnpm check:cjs && pnpm check:package
```

Run all of these before opening a pull request. CI runs them on Node 20, 22 and 24, and
runs the tests once more against React Router 8.

## Layout

| Path | What |
|---|---|
| `src/server.ts` | `@ssojet/react-router/server`: `createSSOJet()` and the loader helpers |
| `src/index.tsx` | `@ssojet/react-router`: provider, hooks, `<SignInButton>`, `<SignOutButton>` (no server code) |
| `src/lib/` | Framework-free core: config, cookies, CSRF, `returnTo`, the `/auth/*` handler |
| `test/support/` | Mock OIDC provider (in-process HTTP server) and a tiny cookie-jar browser |
| `test/fixtures/app/` | The React Router app the flow tests build (`react-router build`) and serve |

## Rules

- Changes go through pull requests against `main`.
- Use [Conventional Commits](https://www.conventionalcommits.org/) for commits and for the PR title (a workflow checks it): `feat:` (minor), `fix:` (patch), and `docs:`, `test:`, `chore:`, `ci:` (no release).
- Login logic lives in `@ssojet/server-js`. This package only adapts it to React Router. Do not copy it here.
- The client entry must never import `@ssojet/server-js` (`pnpm check:cjs` enforces it).
- Never weaken the `returnTo` open-redirect guard or the logout CSRF check, and never return tokens from `/auth/session` or `getAuthState()`.
- Tests never touch the network: the mock provider stands in for SSOJet.
- Add tests for every behaviour change. Coverage thresholds are enforced.
- Do not commit secrets.

## Releases

release-please opens a Release PR from the commit history. Merging it tags the release and publishes to npm with provenance. Never publish from a laptop.
