import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import {
  type AuthState,
  loginUrl,
  SignInButton,
  SignOutButton,
  SSOJetProvider,
  useSSOJet,
  useUser,
} from '../src/index'

const SIGNED_IN: AuthState = {
  user: { sub: 'u1', email: 'ada@example.com', name: 'Ada', claims: {} },
  csrfToken: 'tok-123',
}

function render(ui: React.ReactNode, auth: AuthState | null | 'no-provider' = SIGNED_IN, at = '/') {
  return renderToStaticMarkup(
    <MemoryRouter initialEntries={[at]}>
      {auth === 'no-provider' ? ui : <SSOJetProvider auth={auth}>{ui}</SSOJetProvider>}
    </MemoryRouter>,
  )
}

describe('<SignInButton>', () => {
  it('links to /auth/login, returning to the current page by default', () => {
    expect(render(<SignInButton />, null, '/reports?y=1')).toBe(
      '<a href="/auth/login?returnTo=%2Freports%3Fy%3D1" data-ssojet="sign-in">Sign in</a>',
    )
  })

  it('passes returnTo, connection, login hint, params and link attributes', () => {
    const html = render(
      <SignInButton
        returnTo="/dash"
        connectionId="c1"
        loginHint="a@b.co"
        params={{ prompt: 'login' }}
        className="btn"
      >
        Go
      </SignInButton>,
    )
    expect(html).toBe(
      '<a class="btn" href="/auth/login?prompt=login&amp;connection_id=c1&amp;login_hint=a%40b.co&amp;returnTo=%2Fdash" data-ssojet="sign-in">Go</a>',
    )
  })

  it.each(['https://evil.com', '//evil.com', '/\\evil.com', '/a\nb', 'rel'])(
    'replaces the unsafe returnTo %j with the current page',
    (returnTo) => {
      expect(render(<SignInButton returnTo={returnTo} />, null, '/here')).toContain(
        'returnTo=%2Fhere',
      )
    },
  )

  it('falls back to / when the current page cannot be used', () => {
    expect(loginUrl({}, '//evil.com')).toBe('/auth/login?returnTo=%2F')
    expect(loginUrl({ returnTo: '/' })).toBe('/auth/login?returnTo=%2F')
    expect(loginUrl()).toBe('/auth/login?returnTo=%2F')
  })
})

describe('<SignOutButton>', () => {
  it('is a native POST form with the CSRF token from the provider', () => {
    expect(render(<SignOutButton className="x" />)).toBe(
      '<form data-ssojet="sign-out" action="/auth/logout" method="post"><input type="hidden" name="csrf_token" value="tok-123"/><input type="hidden" name="returnTo" value="/"/><button class="x" type="submit">Sign out</button></form>',
    )
  })

  it('takes an explicit token and returnTo, and sanitizes returnTo', () => {
    expect(render(<SignOutButton csrfToken="other" returnTo="/bye" />)).toContain(
      'name="csrf_token" value="other"/><input type="hidden" name="returnTo" value="/bye"/>',
    )
    expect(render(<SignOutButton returnTo="https://evil.com" />)).toContain(
      'name="returnTo" value="/"',
    )
  })

  it('renders an empty token without a provider', () => {
    expect(render(<SignOutButton>Bye</SignOutButton>, 'no-provider')).toContain(
      'name="csrf_token" value=""',
    )
  })
})

function Probe() {
  const auth = useSSOJet()
  const user = useUser()
  return <span>{`${auth.isAuthenticated}|${user?.email ?? 'none'}|${auth.csrfToken}`}</span>
}

describe('hooks', () => {
  it('read the provider', () => {
    expect(render(<Probe />)).toBe('<span>true|ada@example.com|tok-123</span>')
  })

  it('are signed out without a provider or with a null state', () => {
    expect(render(<Probe />, 'no-provider')).toBe('<span>false|none|null</span>')
    expect(render(<Probe />, null)).toBe('<span>false|none|null</span>')
  })
})
