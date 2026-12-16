import { ConfigError, clearDiscoveryCache, clearJwksCache } from '@ssojet/server-js'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { _resetClientCache } from '../src/lib/config'
import { createSSOJet, pagePath } from '../src/server'
import { installFetchRewrite } from './support/fetch-rewrite'
import {
  CLIENT_ID,
  CLIENT_SECRET,
  MOCK_DOMAIN,
  type MockOidc,
  SESSION_KEY,
  startMockOidc,
} from './support/mock-oidc'

const APP = 'https://myapp.com'
const ENV = {
  SSOJET_DOMAIN: MOCK_DOMAIN,
  SSOJET_CLIENT_ID: CLIENT_ID,
  SSOJET_CLIENT_SECRET: CLIENT_SECRET,
  APP_BASE_URL: APP,
  SSOJET_SESSION_ENCRYPTION_KEY: SESSION_KEY,
}

let idp: MockOidc
let restore: () => void
beforeAll(async () => {
  idp = await startMockOidc()
  restore = installFetchRewrite(idp.url)
})
afterAll(async () => {
  restore()
  await idp.close()
})
beforeEach(() => {
  idp.reset()
  clearDiscoveryCache()
  clearJwksCache()
  _resetClientCache()
})

function cookiesFrom(res: Response): string {
  return res.headers
    .getSetCookie()
    .filter((c) => !/Max-Age=0/.test(c))
    .map((c) => c.split(';')[0])
    .join('; ')
}

async function signedIn(ssojet = createSSOJet({}, ENV)) {
  const login = await ssojet.loader({ request: new Request(`${APP}/auth/login`) })
  const authorize = await fetch(login.headers.get('location') as string, { redirect: 'manual' })
  const cb = await ssojet.loader({
    request: new Request(authorize.headers.get('location') as string, {
      headers: { cookie: cookiesFrom(login) },
    }),
  })
  return { ssojet, cookie: cookiesFrom(cb) }
}

const page = (path: string, cookie?: string) =>
  new Request(`${APP}${path}`, cookie ? { headers: { cookie } } : {})

async function thrown(p: Promise<unknown>): Promise<Response> {
  try {
    await p
  } catch (err) {
    if (err instanceof Response) return err
    throw err
  }
  throw new Error('expected a thrown Response')
}

describe('createSSOJet', () => {
  it('fails fast on missing configuration', () => {
    expect(() => createSSOJet({}, {})).toThrow(ConfigError)
    expect(() => createSSOJet({}, {})).toThrow(/SSOJET_DOMAIN/)
  })

  it('fails fast on a short session key', () => {
    expect(() => createSSOJet({}, { ...ENV, SSOJET_SESSION_ENCRYPTION_KEY: 'short' })).toThrow(
      /at least 32 characters/,
    )
  })

  it('lets options win over the environment', () => {
    const ssojet = createSSOJet({ appBaseUrl: 'http://localhost:5173' }, ENV)
    expect(ssojet.client.config.appBaseUrl).toBe('http://localhost:5173')
  })

  it('reads process.env when no env is given', () => {
    const saved = { ...process.env }
    Object.assign(process.env, ENV)
    try {
      expect(createSSOJet().client.config.domain).toBe(MOCK_DOMAIN)
    } finally {
      for (const k of Object.keys(ENV)) delete process.env[k]
      Object.assign(process.env, saved)
    }
  })

  it('serves logout through the action', async () => {
    const { ssojet, cookie } = await signedIn()
    const { csrfToken } = await ssojet.getAuthState(page('/', cookie))
    const res = await ssojet.action({
      request: new Request(`${APP}/auth/logout`, {
        method: 'POST',
        headers: {
          cookie,
          origin: APP,
          'content-type': 'application/x-www-form-urlencoded',
        },
        body: `csrf_token=${csrfToken}`,
      }),
    })
    expect(res.status).toBe(303)
  })

  it('handleAuth serves the routes for custom servers', async () => {
    const ssojet = createSSOJet({}, ENV)
    const res = await ssojet.handleAuth(page('/auth/session'))
    expect(await res.json()).toEqual({ isAuthenticated: false, user: null })
  })
})

describe('session helpers', () => {
  it('getAuthState is browser-safe and carries the CSRF token', async () => {
    const { ssojet, cookie } = await signedIn()
    const state = await ssojet.getAuthState(page('/', cookie))
    expect(state.user).toMatchObject({ sub: 'user-1', email: 'ada@example.com' })
    expect(state.csrfToken).toMatch(/^[\w-]{43}$/)
    expect(JSON.stringify(state)).not.toMatch(/at-|rt-|eyJ/)
    expect(await ssojet.getAuthState(page('/'))).toEqual({ user: null, csrfToken: null })
  })

  it('getSession and getUser read the cookie', async () => {
    const { ssojet, cookie } = await signedIn()
    expect((await ssojet.getSession(page('/', cookie)))?.accessToken).toMatch(/^at-/)
    expect((await ssojet.getUser(page('/', cookie)))?.sub).toBe('user-1')
    expect(await ssojet.getUser(page('/'))).toBeNull()
  })
})

describe('requireUser', () => {
  it('returns the user when signed in', async () => {
    const { ssojet, cookie } = await signedIn()
    expect((await ssojet.requireUser(page('/x', cookie))).sub).toBe('user-1')
  })

  it('throws a document redirect to login with the page as returnTo', async () => {
    const ssojet = createSSOJet({}, ENV)
    const res = await thrown(ssojet.requireUser(page('/reports?year=2026')))
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('/auth/login?returnTo=%2Freports%3Fyear%3D2026')
    expect(res.headers.get('x-remix-reload-document')).toBe('true')
  })

  it('uses an explicit returnTo', async () => {
    const ssojet = createSSOJet({}, ENV)
    const res = await thrown(ssojet.requireUser(page('/x'), { returnTo: '/y' }))
    expect(res.headers.get('location')).toBe('/auth/login?returnTo=%2Fy')
  })
})

describe('pagePath', () => {
  it.each([
    ['/reports', '/reports'],
    ['/reports?y=1', '/reports?y=1'],
    ['/reports.data?_routes=routes%2Freports', '/reports'],
    ['/reports.data?y=1&_routes=a', '/reports?y=1'],
    ['/_root.data?_routes=root', '/'],
    ['/.data', '/'],
    ['/a?_routes=x', '/a'],
  ])('%s -> %s', (input, expected) => {
    expect(pagePath(new Request(`${APP}${input}`))).toBe(expected)
  })
})

describe('getAccessToken', () => {
  it('throws a 401 Response when signed out', async () => {
    const ssojet = createSSOJet({}, ENV)
    const res = await thrown(ssojet.getAccessToken(page('/')))
    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({ error: 'unauthorized' })
  })

  it('returns the token and no cookie when it is still fresh', async () => {
    const { ssojet, cookie } = await signedIn()
    const { accessToken, headers } = await ssojet.getAccessToken(page('/', cookie))
    expect(accessToken).toMatch(/^at-/)
    expect(headers.getSetCookie()).toEqual([])
  })

  it('refreshes and returns the Set-Cookie to send', async () => {
    idp.behaviour.accessTokenTtlSec = 5
    const { ssojet, cookie } = await signedIn()
    const { headers } = await ssojet.getAccessToken(page('/', cookie))
    expect(headers.getSetCookie()[0]).toMatch(/^__ssojet_session=.+Secure$/)
  })

  it('throws a 401 Response when the token expired and cannot be refreshed', async () => {
    idp.behaviour.accessTokenTtlSec = 5
    const { ssojet, cookie } = await signedIn()
    // The refresh token is single use at the mock: spend it, then replay the old cookie.
    await ssojet.getAccessToken(page('/', cookie))
    const res = await thrown(ssojet.getAccessToken(page('/', cookie)))
    expect(res.status).toBe(401)
  })

  it('lets other failures through', async () => {
    idp.behaviour.accessTokenTtlSec = 5
    const { ssojet, cookie } = await signedIn()
    restore()
    restore = installFetchRewrite('http://127.0.0.1:1')
    clearDiscoveryCache()
    try {
      await expect(ssojet.getAccessToken(page('/', cookie))).rejects.not.toBeInstanceOf(Response)
    } finally {
      restore()
      restore = installFetchRewrite(idp.url)
    }
  })
})
