<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://ssojet.com/images/logo-white.png">
    <source media="(prefers-color-scheme: light)" srcset="https://ssojet.com/images/logo-black.png">
    <img alt="SSOJet" src="https://ssojet.com/images/logo-black.png" width="220">
  </picture>

# @ssojet/react-router

**SSOJet login for React Router framework mode (and Remix)**

Add enterprise SSO (OpenID Connect) to a React Router v7/v8 app: one resource route, loader helpers and components.

<p>
  <a href="https://www.npmjs.com/package/@ssojet/react-router"><img src="https://img.shields.io/npm/v/%40ssojet%2Freact-router" alt="Release"></a>
  <a href="https://www.npmjs.com/package/@ssojet/react-router"><img src="https://img.shields.io/npm/dm/%40ssojet%2Freact-router" alt="Downloads"></a>
  <a href="https://opensource.org/licenses/MIT"><img src="https://img.shields.io/badge/License-MIT-blue.svg" alt="License: MIT"></a>
</p>

<a href="https://ssojet.com/docs">Documentation</a> -
<a href="#features">Features</a> -
<a href="#quick-start">Getting Started</a> -
<a href="#api-reference">API Reference</a> -
<a href="#reporting-issues">Feedback</a>
</div>

---

`@ssojet/react-router` is a thin adapter over
[`@ssojet/server-js`](https://github.com/ssojet/ssojet-server-js), the SSOJet
OpenID Connect engine. It uses only Web `Request`/`Response`, so it runs wherever
React Router runs: Node, Cloudflare Workers, Deno, Bun, Vercel.

## Features

- The four standard routes from one resource route: `GET /auth/login`, `GET /auth/callback`, `POST /auth/logout`, `GET /auth/session`
- Authorization code flow with PKCE (S256), `state` and `nonce`, ID token verification (all in server-js)
- Encrypted `HttpOnly` cookie session. No token ever reaches the browser
- `requireUser(request)`, `getUser(request)`, `getAuthState(request)`, `getAccessToken(request)` for loaders and actions
- `<SSOJetProvider>`, `useUser()`, `<SignInButton>`, `<SignOutButton>` that work before hydration
- CSRF-protected logout, open-redirect-safe `returnTo`, and fail-fast configuration

## Requirements

- React Router 7 or 8 in framework mode (React 18.2+ or 19)
- Node.js 20.19+ (React Router 8 itself needs Node 22.22+)
- An SSOJet application (OIDC) with `${APP_BASE_URL}/auth/callback` registered as a redirect URI

## Quick Start

### 1. Install and configure

```bash
npm install @ssojet/react-router
```

```bash
# .env
SSOJET_DOMAIN=your-tenant.auth.ssojet.com
SSOJET_CLIENT_ID=...
SSOJET_CLIENT_SECRET=...
APP_BASE_URL=http://localhost:5173
# At least 32 characters. Generate one with: openssl rand -base64 32
SSOJET_SESSION_ENCRYPTION_KEY=...
```

The names are the same as in every other SSOJet server SDK.

### 2. Create the integration (server only)

```ts
// app/ssojet.server.ts
import { createSSOJet } from '@ssojet/react-router/server'

// Throws at startup, naming what is missing, if the configuration is incomplete.
export const ssojet = createSSOJet()
```

### 3. Add the auth route

```ts
// app/routes.ts
import { index, type RouteConfig, route } from '@react-router/dev/routes'

export default [
  index('routes/home.tsx'),
  route('auth/*', 'routes/auth.ts'),
  route('dashboard', 'routes/dashboard.tsx'),
] satisfies RouteConfig
```

```ts
// app/routes/auth.ts
import type { Route } from './+types/auth'
import { ssojet } from '../ssojet.server'

export function loader(args: Route.LoaderArgs) {
  return ssojet.loader(args) // /auth/login, /auth/callback, /auth/session
}

export function action(args: Route.ActionArgs) {
  return ssojet.action(args) // POST /auth/logout
}
```

Export real functions as above. React Router's compiler cannot strip a destructured
export such as `export const { loader, action } = ssojet`.

### 4. Share the session with the UI

```tsx
// app/root.tsx
import { Outlet } from 'react-router'
import { SSOJetProvider } from '@ssojet/react-router'
import type { Route } from './+types/root'
import { ssojet } from './ssojet.server'

export async function loader({ request }: Route.LoaderArgs) {
  return { auth: await ssojet.getAuthState(request) } // user (no tokens) + CSRF token
}

export default function App({ loaderData }: Route.ComponentProps) {
  return (
    <SSOJetProvider auth={loaderData.auth}>
      <Outlet />
    </SSOJetProvider>
  )
}
```

### 5. Protect pages and sign in or out

```tsx
// app/routes/dashboard.tsx
import { SignOutButton } from '@ssojet/react-router'
import type { Route } from './+types/dashboard'
import { ssojet } from '../ssojet.server'

export async function loader({ request }: Route.LoaderArgs) {
  const user = await ssojet.requireUser(request) // redirects to login when signed out
  return { email: String(user.email) }
}

export default function Dashboard({ loaderData }: Route.ComponentProps) {
  return (
    <>
      <p>Signed in as {loaderData.email}</p>
      <SignOutButton />
    </>
  )
}
```

```tsx
// app/routes/home.tsx
import { SignInButton, useUser } from '@ssojet/react-router'

export default function Home() {
  const user = useUser()
  return user ? <p>Hello {user.name}</p> : <SignInButton returnTo="/dashboard" />
}
```

## How it works

```
Browser -> /auth/login -> SSOJet (your IdP) -> /auth/callback -> encrypted cookie -> your loaders
```

1. `GET /auth/login?returnTo=/x` stores a short-lived encrypted transaction cookie (state, nonce, PKCE verifier) and redirects to SSOJet.
2. SSOJet redirects to `/auth/callback`. The state is checked, the code exchanged, the ID token verified (signature, issuer, audience, expiry, nonce), and the session sealed into an `HttpOnly` cookie.
3. Loaders read the session from the cookie. `requireUser()` throws a redirect to login (marked to load as a document, so client-side navigations work too).
4. `<SignOutButton>` posts a native form with a CSRF token to `/auth/logout`, which clears the cookies and redirects.

## API Reference

### Server entry: `@ssojet/react-router/server`

`createSSOJet(options?, env?)` returns:

| Member | Description |
|---|---|
| `loader`, `action` | For the `auth/*` resource route |
| `handleAuth(request)` | The same routes for any Web `Request` (custom servers, Express adapters, Workers) |
| `getUser(request)` | Verified ID-token claims, or `null` |
| `requireUser(request, { returnTo? })` | Claims, or throws a redirect to `/auth/login` (returning to the current page) |
| `getAuthState(request)` | `{ user, csrfToken }`, browser-safe, for the root loader and `<SSOJetProvider>` |
| `getSession(request)` | Full session or `null`. Contains tokens: never return it from a loader |
| `getAccessToken(request)` | `{ accessToken, headers }`. Refreshes an expiring token; return `headers` with your response (`data(value, { headers })`). Throws a `401` Response when signed out |
| `client` | The underlying `SSOJetClient` |

Also exported: `claimEquals(user, claim, value)`, `claimIncludes(user, claim, ...values)`,
`safeReturnTo(value)`, and the error classes `SSOJetError`, `ConfigError`, `CallbackError`,
`SessionError`, `TokenError`.

### Client entry: `@ssojet/react-router`

Never imports server code or `@ssojet/server-js`.

| Export | Description |
|---|---|
| `<SSOJetProvider auth={...}>` | Takes `getAuthState()` from your root loader |
| `useUser()` | `{ sub, email, name, claims }` or `null` |
| `useSSOJet()` | `{ user, csrfToken, isAuthenticated }` |
| `<SignInButton>` | `<a href="/auth/login?...">`. Props: `returnTo` (default: current page), `connectionId`, `loginHint`, `params`, plus any anchor attribute |
| `<SignOutButton>` | Native `<form method="post" action="/auth/logout">` with the CSRF token. Props: `returnTo` (default `/`), `csrfToken` (default: from the provider), plus any button attribute |
| `loginUrl(options)` | The `/auth/login?...` URL, for your own links |

`<SignOutButton>` is deliberately not React Router's `<Form>`: logout ends in a redirect that
must load as a full document.

### Routes

| Route | Description |
|---|---|
| `GET /auth/login` | Starts a login. Query: `returnTo`, plus any `forwardLoginParams` |
| `GET /auth/callback` | Finishes it. Any failure answers `400 {"error":"authentication_failed"}` (500 when SSOJet is unreachable); IdP error text is never echoed |
| `POST /auth/logout` | Form fields `csrf_token` and `returnTo` (or the `x-ssojet-csrf` header). `303` to `returnTo` |
| `GET /auth/session` | Always `200` JSON, never cached, never tokens: `{ isAuthenticated, user, expiresAt, csrfToken }` |

### Options

`createSSOJet(options, env = process.env)`. Options win over the environment.

| Option | Environment variable | |
|---|---|---|
| `domain` | `SSOJET_DOMAIN` | Tenant host |
| `clientId` | `SSOJET_CLIENT_ID` | |
| `clientSecret` | `SSOJET_CLIENT_SECRET` | |
| `appBaseUrl` | `APP_BASE_URL` | Public origin. The callback is `${APP_BASE_URL}/auth/callback` |
| `sessionSecrets` (array: first encrypts, all decrypt) | `SSOJET_SESSION_ENCRYPTION_KEY` | At least 32 characters |
| `issuer` | `SSOJET_ISSUER` | Only when your tokens' `iss` differs from `https://<domain>/` |
| `scope` | | Default `openid profile email offline_access` |
| `authorizationParams` | | Static parameters for every login |
| `forwardLoginParams` | | `/auth/login` query parameters copied to SSOJet. Default none |
| `sessionTtlSec`, `clockToleranceSec` | | Default one day, 60 s |

### Cloudflare Workers and other runtimes without `process.env`

Pass the bindings as `env`. The client is memoized, so creating it per request is cheap:

```ts
export function loader({ request, context }: Route.LoaderArgs) {
  return createSSOJet({}, context.cloudflare.env).loader({ request })
}
```

## Per-customer login

SSOJet routes a login with `connection_id` (one customer's identity provider) or
`login_hint` (the user's email; routed by domain). Allow-list them:

```ts
export const ssojet = createSSOJet({ forwardLoginParams: ['connection_id', 'login_hint'] })
```

```tsx
<SignInButton loginHint="ada@acme.com">Continue with SSO</SignInButton>
<SignInButton connectionId="YOUR_CONNECTION_ID">Sign in with Acme</SignInButton>
```

Only list parameters you are happy for any visitor to set.

## Remix

React Router 7 is the successor of Remix 2, so a Remix app upgraded to React Router 7 uses
this package as is. On Remix 2 the server entry works unchanged (it only needs `Request` and
`Response`); the client components need React Router 7+, so render a plain
`<a href="/auth/login">` and a `<form method="post" action="/auth/logout">` with
`csrf_token` instead.

## Security notes

- Logout is a `POST` with a CSRF token: a third-party page cannot sign your users out.
  The token is an HMAC of the session's subject and login nonce under your session key,
  so it changes with every login and needs no storage. Cross-site posts are refused by
  `Origin` before the token is checked.
- Cookies are `__ssojet_session` (chunked as `__ssojet_session.N` when large) and
  `__ssojet_tx` (10 minutes), all `HttpOnly; SameSite=Lax; Path=/`, plus `Secure` on https.
- Call `requireUser()` in every loader and action that reads private data; a parent
  route's check does not protect a child's loader.
- Never return `getSession()` from a loader: it contains tokens. Return `getAuthState()`.
- The routes must live at `/auth/*` and `APP_BASE_URL` must be an origin (no `basename` prefix yet).

## Logout

SSOJet does not advertise an `end_session_endpoint` today, so `/auth/logout` clears the
cookies and redirects to `returnTo`; the SSOJet session survives. Once SSOJet adds the
endpoint, full RP-initiated logout (with `id_token_hint`) starts working with no change here.

## Troubleshooting

| Symptom | Fix |
|---|---|
| `Missing SSOJet configuration: ...` at startup | Set the named environment variables, or pass `env` |
| `Each session secret must be at least 32 characters` | Use `openssl rand -base64 32` |
| `Cannot remove destructured export "loader"` | Export `loader` and `action` as functions (see step 3) |
| Callback returns `{"error":"authentication_failed"}` | Cookies blocked, login expired, or wrong callback URL. Check `${APP_BASE_URL}/auth/callback` is registered |
| Logout answers 403 | Post `csrf_token` from `getAuthState()` from the same origin. Use `<SignOutButton>` inside `<SSOJetProvider>` |

## Related SDKs

[`@ssojet/server-js`](https://github.com/ssojet/ssojet-server-js) (core),
[`@ssojet/nextjs`](https://github.com/ssojet/ssojet-nextjs),
[`@ssojet/nuxt`](https://github.com/ssojet/ssojet-nuxt),
[`@ssojet/react`](https://github.com/ssojet/ssojet-react).

## Contributing

See [CONTRIBUTING.md](./CONTRIBUTING.md). Releases are automated with release-please.

## Reporting issues

Open an issue at <https://github.com/ssojet/ssojet-react-router/issues>. For security problems
see [SECURITY.md](./SECURITY.md) and do not file a public issue.

## License

MIT
