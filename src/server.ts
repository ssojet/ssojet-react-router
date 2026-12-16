import type { SessionData, SSOJetClient, UserClaims } from '@ssojet/server-js'
import { TokenError } from '@ssojet/server-js'
import { toSessionUser } from './lib/claims'
import { type EnvRecord, getClient } from './lib/config'
import {
  accessTokenFor,
  csrfTokenForSession,
  handleAuthRequest,
  sessionFromRequest,
} from './lib/handler'
import { LOGIN_PATH } from './lib/paths'
import type { AuthState, SSOJetOptions } from './lib/types'

export type { SessionData, UserClaims } from '@ssojet/server-js'
export {
  CallbackError,
  ConfigError,
  SessionError,
  SSOJetError,
  TokenError,
} from '@ssojet/server-js'
export { claimEquals, claimIncludes } from './lib/claims'
export type { EnvRecord } from './lib/config'
export { safeReturnTo } from './lib/return-to'
export type { AuthState, SessionResponse, SessionUser, SSOJetOptions } from './lib/types'

/** The `{ request }` part of a React Router loader or action's arguments. */
export interface RequestArgs {
  request: Request
}

export interface RequireUserOptions {
  /**
   * Where to come back to after login. A path on this app; anything else is
   * replaced by `/`. Default: the requested URL's path and query.
   */
  returnTo?: string
}

/** What `createSSOJet()` returns. Create it once, in a `.server` module. */
export interface SSOJet {
  /** Loader for the `auth/*` resource route: `/auth/login`, `/auth/callback`, `/auth/session`. */
  loader: (args: RequestArgs) => Promise<Response>
  /** Action for the `auth/*` resource route: `POST /auth/logout`. */
  action: (args: RequestArgs) => Promise<Response>
  /** Serves any of the four routes for a Web Request (for custom servers). */
  handleAuth: (request: Request) => Promise<Response>
  /**
   * The decrypted session, or null. It contains tokens: never return it from
   * a loader. Use `getUser()` or `getAuthState()` for anything sent to the page.
   */
  getSession: (request: Request) => Promise<SessionData | null>
  /** The verified ID-token claims of the signed-in user, or null. */
  getUser: (request: Request) => Promise<UserClaims | null>
  /**
   * The user's claims, or throws a redirect to `/auth/login` that brings the
   * user back afterwards. Call it in every loader and action that reads
   * private data.
   */
  requireUser: (request: Request, options?: RequireUserOptions) => Promise<UserClaims>
  /**
   * The browser-safe session for a root loader: the user (no tokens) and the
   * CSRF token `<SignOutButton>` posts. Pass it to `<SSOJetProvider auth={...}>`.
   */
  getAuthState: (request: Request) => Promise<AuthState>
  /**
   * A valid access token. An expiring token is refreshed; `headers` then holds
   * the `Set-Cookie` that saves the new session, and must be added to your
   * response: `return data(value, { headers })`. Throws a 401 Response when
   * signed out.
   */
  getAccessToken: (request: Request) => Promise<{ accessToken: string; headers: Headers }>
  /** The underlying @ssojet/server-js client. */
  readonly client: SSOJetClient
}

/**
 * The page a request is for. A client-side navigation fetches loader data
 * from `/page.data` (`/_root.data` for `/`) with a `_routes` parameter; React
 * Router 7 hides that from loaders, React Router 8 can pass it through.
 */
export function pagePath(request: Request): string {
  const url = new URL(request.url)
  let path = url.pathname
  if (path === '/_root.data') path = '/'
  else if (path.endsWith('.data')) path = path.slice(0, -'.data'.length) || '/'
  if (!url.searchParams.has('_routes')) return `${path}${url.search}`
  url.searchParams.delete('_routes')
  const search = url.searchParams.toString()
  return `${path}${search ? `?${search}` : ''}`
}

const SIGNED_OUT: AuthState = { user: null, csrfToken: null }

function unauthorized(): Response {
  return new Response(JSON.stringify({ error: 'unauthorized' }), {
    status: 401,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  })
}

/**
 * Creates the SSOJet integration. Options win; anything omitted is read from
 * `env` (default `process.env`): `SSOJET_DOMAIN`, `SSOJET_CLIENT_ID`,
 * `SSOJET_CLIENT_SECRET`, `APP_BASE_URL`, `SSOJET_SESSION_ENCRYPTION_KEY`.
 *
 * Throws a ConfigError at once when the configuration is missing or the
 * session key is shorter than 32 characters, so a misconfigured server fails
 * at startup rather than on the first login.
 *
 * ```ts
 * // app/ssojet.server.ts
 * import { createSSOJet } from '@ssojet/react-router/server'
 * export const ssojet = createSSOJet()
 * ```
 */
export function createSSOJet(options: SSOJetOptions = {}, env?: EnvRecord): SSOJet {
  // Validate eagerly: fail fast.
  const client = getClient(options, env)
  const current = () => getClient(options, env)

  const handleAuth = (request: Request) => handleAuthRequest(current(), request, options)
  const getSession = (request: Request) => sessionFromRequest(current(), request)
  const getUser = async (request: Request) => (await getSession(request))?.user ?? null

  return {
    client,
    handleAuth,
    loader: ({ request }) => handleAuth(request),
    action: ({ request }) => handleAuth(request),
    getSession,
    getUser,

    async requireUser(request, opts = {}) {
      const user = await getUser(request)
      if (user) return user
      const returnTo = opts.returnTo ?? pagePath(request)
      // Thrown, so the loader stops here. X-Remix-Reload-Document makes a
      // client-side navigation load /auth/login as a document (it is a
      // resource route that redirects to SSOJet), as `redirectDocument` does.
      throw new Response(null, {
        status: 302,
        headers: {
          Location: `${LOGIN_PATH}?returnTo=${encodeURIComponent(returnTo)}`,
          'X-Remix-Reload-Document': 'true',
          'Cache-Control': 'no-store',
        },
      })
    },

    async getAuthState(request) {
      const session = await getSession(request)
      if (!session) return SIGNED_OUT
      return {
        user: toSessionUser(session.user),
        csrfToken: await csrfTokenForSession(current(), session),
      }
    },

    async getAccessToken(request) {
      let result: Awaited<ReturnType<typeof accessTokenFor>>
      try {
        result = await accessTokenFor(current(), request)
      } catch (cause) {
        if (cause instanceof TokenError) throw unauthorized()
        throw cause
      }
      if (!result) throw unauthorized()
      const headers = new Headers()
      for (const cookie of result.setCookies) headers.append('Set-Cookie', cookie)
      return { accessToken: result.accessToken, headers }
    },
  }
}
