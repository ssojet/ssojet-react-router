import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { clearDiscoveryCache, clearJwksCache } from '@ssojet/server-js'
import { createRequestHandler, type ServerBuild } from 'react-router'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { APP_ORIGIN, Browser } from './support/browser'
import { installFetchRewrite } from './support/fetch-rewrite'
import {
  CLIENT_ID,
  CLIENT_SECRET,
  MOCK_DOMAIN,
  MOCK_ISSUER,
  SESSION_KEY,
  startMockOidc,
} from './support/mock-oidc'

// The test app (test/fixtures/app) is built by `react-router build` in the
// global setup, then served in-process by React Router's own request handler.
// SSOJet is the in-process mock OIDC provider, reached over HTTP.
const BUILD = fileURLToPath(new URL('./fixtures/app/build/server/index.js', import.meta.url))
const ENV = {
  SSOJET_DOMAIN: MOCK_DOMAIN,
  SSOJET_CLIENT_ID: CLIENT_ID,
  SSOJET_CLIENT_SECRET: CLIENT_SECRET,
  APP_BASE_URL: APP_ORIGIN,
  SSOJET_SESSION_ENCRYPTION_KEY: SESSION_KEY,
}
Object.assign(process.env, ENV)

const idp = await startMockOidc()
const restoreFetch = installFetchRewrite(idp.url)
const build = (await import(BUILD)) as ServerBuild
const handler = createRequestHandler(build, 'production')

afterAll(async () => {
  restoreFetch()
  await idp.close()
})

let browser: Browser
beforeEach(() => {
  idp.reset()
  clearDiscoveryCache()
  clearJwksCache()
  browser = new Browser((request) => handler(request))
})

const app = (path: string) => `${APP_ORIGIN}${path}`

async function signIn(b: Browser = browser, returnTo = '/protected') {
  return b.navigate(app(`/auth/login?returnTo=${encodeURIComponent(returnTo)}`))
}

async function session(b: Browser = browser) {
  const res = await b.request(app('/auth/session'))
  return (await res.json()) as {
    isAuthenticated: boolean
    user: { sub: string; email: string; claims: Record<string, unknown> } | null
    csrfToken?: string
  }
}

describe('login', () => {
  it('redirects to the SSOJet authorize endpoint with PKCE (S256), state and nonce', async () => {
    const res = await browser.request(app('/auth/login?returnTo=%2Fprotected'))
    expect(res.status).toBe(302)
    expect(res.headers.get('cache-control')).toBe('no-store')
    const location = new URL(res.headers.get('location') as string)
    expect(`${location.origin}${location.pathname}`).toBe(`${MOCK_ISSUER}authorize`)
    const q = location.searchParams
    expect(q.get('response_type')).toBe('code')
    expect(q.get('client_id')).toBe(CLIENT_ID)
    expect(q.get('redirect_uri')).toBe(`${APP_ORIGIN}/auth/callback`)
    expect(q.get('code_challenge_method')).toBe('S256')
    expect(q.get('code_challenge')).toMatch(/^[\w-]{43}$/)
    expect(q.get('state')).toMatch(/^[\w-]{43}$/)
    expect(q.get('nonce')).toMatch(/^[\w-]{43}$/)
  })

  it('sets the transaction cookie HttpOnly, Secure, SameSite=Lax, Path=/, 10 minutes', async () => {
    await browser.request(app('/auth/login'))
    expect(browser.setCookies).toHaveLength(1)
    expect(browser.setCookies[0]).toMatch(
      /^__ssojet_tx=[^;]+; Max-Age=600; Path=\/; HttpOnly; SameSite=Lax; Secure$/,
    )
  })

  it('forwards only allow-listed parameters to SSOJet', async () => {
    const res = await browser.request(
      app('/auth/login?login_hint=ada%40example.com&prompt=login&unknown=1'),
    )
    const q = new URL(res.headers.get('location') as string).searchParams
    expect(q.get('login_hint')).toBe('ada@example.com')
    expect(q.get('prompt')).toBe('login')
    expect(q.has('unknown')).toBe(false)
  })

  it('answers 404 for unknown /auth/* paths', async () => {
    expect((await browser.request(app('/auth/whatever'))).status).toBe(404)
  })
})

describe('full flow: login -> callback -> session -> logout', () => {
  it('signs in through the mock provider and lands on the page that asked', async () => {
    const { response, url, hops } = await browser.navigate(app('/protected'))
    expect(hops.map((h) => new URL(h.url).pathname)).toEqual([
      '/protected',
      '/auth/login',
      '/authorize',
      '/auth/callback',
      '/protected',
    ])
    expect(url).toBe(app('/protected'))
    expect(response.status).toBe(200)
    expect(await response.text()).toContain('<p id="email">ada@example.com</p>')
    expect(idp.grants).toEqual(['authorization_code'])
  })

  it('stores the session in an encrypted HttpOnly, Secure, SameSite=Lax cookie and clears the transaction', async () => {
    await signIn()
    const fromCallback = browser.setCookies.slice(1)
    const sessionCookie = fromCallback.find((c) => c.startsWith('__ssojet_session='))
    expect(sessionCookie).toMatch(
      /^__ssojet_session=[^;]+; Max-Age=86400; Path=\/; HttpOnly; SameSite=Lax; Secure$/,
    )
    const value = decodeURIComponent((sessionCookie as string).split(';')[0]!.split('=')[1]!)
    expect(value.split('.')).toHaveLength(5)
    expect(value).not.toContain('ada@example.com')
    expect(fromCallback).toContainEqual(
      expect.stringMatching(/^__ssojet_tx=; Max-Age=0;.*HttpOnly/),
    )
    expect(browser.cookies.has('__ssojet_tx')).toBe(false)
  })

  it('reports the user and a CSRF token at /auth/session, and never a token', async () => {
    await signIn()
    const res = await browser.request(app('/auth/session'))
    expect(res.headers.get('cache-control')).toBe('no-store')
    const raw = await res.text()
    const body = JSON.parse(raw)
    expect(body.isAuthenticated).toBe(true)
    expect(body.user).toMatchObject({
      sub: 'user-1',
      email: 'ada@example.com',
      name: 'Ada Lovelace',
    })
    expect(body.csrfToken).toMatch(/^[\w-]{43}$/)
    expect(raw).not.toMatch(/at-|rt-|eyJ/)
  })

  it('server-renders the signed-in user and keeps tokens out of the page', async () => {
    await signIn()
    const html = await (await browser.navigate(app('/'))).response.text()
    expect(html).toContain('<p id="status">in:ada@example.com</p>')
    expect(html).not.toMatch(/\bat-[0-9a-f]{16}|\brt-[0-9a-f]{16}|eyJhbGci/)
    const me = await browser.request(app('/api/me'))
    expect(me.status).toBe(200)
    expect(await me.json()).toEqual({ sub: 'user-1', email: 'ada@example.com' })
  })

  it('renders <SignOutButton> as a native form posting the CSRF token', async () => {
    await signIn()
    const { csrfToken } = await session()
    const html = await (await browser.navigate(app('/'))).response.text()
    expect(html).toContain('<form data-ssojet="sign-out" action="/auth/logout" method="post">')
    expect(html).toContain(`name="csrf_token" value="${csrfToken}"`)
    expect(html).toContain('name="returnTo" value="/bye"')
    expect(html).toMatch(/<button class="sign-out" type="submit">Leave<\/button>/)
  })

  it('logs out with the CSRF token: 303 to returnTo, cookies cleared, session gone', async () => {
    await signIn()
    const { csrfToken } = await session()
    const res = await browser.submitForm('/auth/logout', {
      csrf_token: csrfToken as string,
      returnTo: '/bye',
    })
    expect(res.status).toBe(303)
    expect(res.headers.get('location')).toBe(app('/bye'))
    expect(res.headers.getSetCookie()).toContainEqual(
      expect.stringMatching(/^__ssojet_session=; Max-Age=0; Expires=Thu, 01 Jan 1970/),
    )
    expect(browser.cookies.has('__ssojet_session')).toBe(false)
    expect((await session()).isAuthenticated).toBe(false)
    expect((await browser.request(app('/api/me'))).status).toBe(401)
  })

  it('refreshes an expiring access token and returns the new cookie from the loader', async () => {
    idp.behaviour.accessTokenTtlSec = 30 // inside the 60 s refresh window
    await signIn()
    const before = browser.cookieHeader()
    const res = await browser.request(app('/api/token'))
    expect(res.status).toBe(200)
    expect(idp.grants).toEqual(['authorization_code', 'refresh_token'])
    expect(res.headers.getSetCookie()).toContainEqual(
      expect.stringMatching(/^__ssojet_session=.+Secure$/),
    )
    expect(browser.cookieHeader()).not.toBe(before)
  })
})

describe('requireUser', () => {
  it('redirects a signed-out document request to /auth/login with the page as returnTo', async () => {
    const res = await browser.request(app('/protected?tab=2'))
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('/auth/login?returnTo=%2Fprotected%3Ftab%3D2')
  })

  it('makes a client-side navigation reload the document for the login redirect', async () => {
    const res = await browser.request(app('/protected.data?tab=2&_routes=routes%2Fprotected'))
    // Single fetch encodes the redirect in the body for the client router,
    // with `reload: true`: the browser loads /auth/login as a document.
    expect(res.status).toBe(202)
    const body = await res.text()
    expect(body).toContain('"SingleFetchRedirect"')
    expect(body).toContain('"redirect","/auth/login?returnTo=%2Fprotected%3Ftab%3D2"')
    expect(body).toContain('"reload",true')
  })

  it('leaves public pages alone and renders <SignInButton> as a login link', async () => {
    const res = await browser.request(app('/'))
    expect(res.status).toBe(200)
    const html = await res.text()
    expect(html).toContain('<p id="status">out</p>')
    expect(html).toContain(
      'href="/auth/login?login_hint=ada%40example.com&amp;returnTo=%2Fprotected"',
    )
  })

  it('answers 401 from getAccessToken when signed out', async () => {
    expect((await browser.request(app('/api/token'))).status).toBe(401)
  })
})

describe('callback attacks', () => {
  async function startAndGetAuthorize() {
    const res = await browser.request(app('/auth/login?returnTo=%2Fprotected'))
    return new URL(res.headers.get('location') as string)
  }

  it('rejects a state mismatch without calling the token endpoint', async () => {
    const authorize = await startAndGetAuthorize()
    const idpRes = await fetch(authorize, { redirect: 'manual' })
    const callback = new URL(idpRes.headers.get('location') as string)
    callback.searchParams.set('state', 'forged-state')
    const res = await browser.request(callback.toString())
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'authentication_failed' })
    expect(idp.grants).toEqual([])
    expect(browser.cookies.has('__ssojet_session')).toBe(false)
    expect(browser.cookies.has('__ssojet_tx')).toBe(false)
  })

  it('rejects an ID token whose nonce does not match the login request', async () => {
    idp.behaviour.nonceOverride = 'replayed-nonce'
    const { response } = await signIn()
    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ error: 'authentication_failed' })
    expect(browser.cookies.has('__ssojet_session')).toBe(false)
  })

  it('rejects an ID token signed by a key SSOJet does not publish', async () => {
    idp.behaviour.signWithForeignKey = true
    const { response } = await signIn()
    expect(response.status).toBe(400)
    expect(browser.cookies.has('__ssojet_session')).toBe(false)
  })

  it('rejects a callback without the transaction cookie (login CSRF)', async () => {
    const authorize = await startAndGetAuthorize()
    const idpRes = await fetch(authorize, { redirect: 'manual' })
    const fresh = new Browser((request) => handler(request))
    const res = await fresh.request(idpRes.headers.get('location') as string)
    expect(res.status).toBe(400)
    expect(fresh.cookies.has('__ssojet_session')).toBe(false)
  })

  it('never echoes IdP error text', async () => {
    await startAndGetAuthorize()
    const res = await browser.request(
      app(
        '/auth/callback?error=access_denied&error_description=%3Cscript%3Ealert(1)%3C%2Fscript%3E',
      ),
    )
    expect(res.status).toBe(400)
    expect(await res.text()).toBe('{"error":"authentication_failed"}')
  })

  it('treats a tampered session cookie as signed out', async () => {
    await signIn()
    const c = browser.cookies.get('__ssojet_session')!
    browser.cookies.set('__ssojet_session', { ...c, value: `${c.value.slice(0, -4)}AAAA` })
    expect((await session()).isAuthenticated).toBe(false)
  })
})

describe('open redirects', () => {
  const hostile = [
    'https://evil.com',
    '//evil.com',
    '/\\evil.com',
    '\\\\evil.com',
    '/%2F%2Fevil.com',
    '/%5Cevil.com',
    '%2F%2Fevil.com',
    '/%252F%252Fevil.com',
    'javascript:alert(1)',
    '/%09/evil.com',
  ]

  for (const returnTo of hostile) {
    it(`login returnTo ${JSON.stringify(returnTo)} lands on /`, async () => {
      const { url } = await signIn(browser, returnTo)
      expect(url).toBe(app('/'))
    })
  }

  it('keeps a same-origin path with a query', async () => {
    const { url } = await signIn(browser, '/protected?x=1')
    expect(url).toBe(app('/protected?x=1'))
  })

  for (const returnTo of ['https://evil.com', '//evil.com', '/%2F%2Fevil.com']) {
    it(`logout returnTo ${JSON.stringify(returnTo)} lands on /`, async () => {
      await signIn()
      const { csrfToken } = await session()
      const res = await browser.submitForm('/auth/logout', {
        csrf_token: csrfToken as string,
        returnTo,
      })
      expect(res.status).toBe(303)
      expect(res.headers.get('location')).toBe(app('/'))
    })
  }
})

describe('logout CSRF', () => {
  it('refuses GET /auth/logout', async () => {
    await signIn()
    const res = await browser.request(app('/auth/logout'))
    expect(res.status).toBe(405)
    expect(res.headers.get('allow')).toBe('POST')
    expect((await session()).isAuthenticated).toBe(true)
  })

  it('refuses a same-origin POST without the CSRF token', async () => {
    await signIn()
    const res = await browser.submitForm('/auth/logout', {})
    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({ error: 'invalid_csrf_token' })
    expect(res.headers.getSetCookie()).toEqual([])
    expect((await session()).isAuthenticated).toBe(true)
  })

  it('refuses a wrong CSRF token', async () => {
    await signIn()
    const res = await browser.submitForm('/auth/logout', { csrf_token: 'x'.repeat(43) })
    expect(res.status).toBe(403)
    expect((await session()).isAuthenticated).toBe(true)
  })

  it("refuses another session's CSRF token", async () => {
    const other = new Browser((request) => handler(request))
    await signIn(other)
    const { csrfToken } = await session(other)
    await signIn()
    const res = await browser.submitForm('/auth/logout', { csrf_token: csrfToken as string })
    expect(res.status).toBe(403)
  })

  it('refuses a cross-site form post even with a valid token', async () => {
    await signIn()
    const { csrfToken } = await session()
    const res = await browser.submitForm(
      '/auth/logout',
      { csrf_token: csrfToken as string },
      'https://evil.com',
    )
    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({ error: 'forbidden' })
    expect((await session()).isAuthenticated).toBe(true)
  })

  it('refuses a cross-site post that hides its Origin', async () => {
    await signIn()
    const { csrfToken } = await session()
    const res = await browser.submitForm(
      '/auth/logout',
      { csrf_token: csrfToken as string },
      null,
      'cross-site',
    )
    expect(res.status).toBe(403)
  })

  it('accepts the token in the x-ssojet-csrf header (fetch)', async () => {
    await signIn()
    const { csrfToken } = await session()
    const res = await browser.request(app('/auth/logout'), {
      method: 'POST',
      headers: { origin: APP_ORIGIN, 'x-ssojet-csrf': csrfToken as string },
    })
    expect(res.status).toBe(303)
    expect((await session()).isAuthenticated).toBe(false)
  })
})

describe('configuration (fail fast)', () => {
  // Starting the built server is importing its entry: do it in a fresh process.
  function startBuiltServer(overrides: Record<string, string>) {
    const env: Record<string, string | undefined> = { ...process.env, ...ENV, ...overrides }
    return spawnSync(
      process.execPath,
      ['--input-type=module', '-e', `await import(${JSON.stringify(BUILD)})`],
      {
        env,
        encoding: 'utf8',
      },
    )
  }

  it('starts with a complete configuration', () => {
    expect(startBuiltServer({}).status).toBe(0)
  })

  it('refuses to start without the client secret, naming the variable', () => {
    const run = startBuiltServer({ SSOJET_CLIENT_SECRET: '' })
    expect(run.status).not.toBe(0)
    expect(run.stderr).toContain('Missing SSOJet configuration: SSOJET_CLIENT_SECRET.')
  })

  it('refuses to start without any SSOJet configuration', () => {
    const run = startBuiltServer({
      SSOJET_DOMAIN: '',
      SSOJET_CLIENT_ID: '',
      SSOJET_CLIENT_SECRET: '',
      APP_BASE_URL: '',
      SSOJET_SESSION_ENCRYPTION_KEY: '',
    })
    expect(run.status).not.toBe(0)
    expect(run.stderr).toContain(
      'SSOJET_DOMAIN, SSOJET_CLIENT_ID, SSOJET_CLIENT_SECRET, APP_BASE_URL, SSOJET_SESSION_ENCRYPTION_KEY',
    )
  })

  it('refuses to start with a session key shorter than 32 characters', () => {
    const run = startBuiltServer({ SSOJET_SESSION_ENCRYPTION_KEY: 'too-short' })
    expect(run.status).not.toBe(0)
    expect(run.stderr).toContain('at least 32 characters')
  })
})
