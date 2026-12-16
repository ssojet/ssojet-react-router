import {
  type AnchorHTMLAttributes,
  type ButtonHTMLAttributes,
  createContext,
  type ReactNode,
  useContext,
} from 'react'
import { useLocation } from 'react-router'
import { LOGOUT_PATH } from './lib/paths'
import type { AuthState, SessionUser } from './lib/types'
import { clientReturnTo, type LoginOptions, loginUrl } from './url'

export type { AuthState, SessionUser } from './lib/types'
export { type LoginOptions, loginUrl } from './url'

const SIGNED_OUT: AuthState = { user: null, csrfToken: null }
const AuthContext = createContext<AuthState | null>(null)

export interface SSOJetProviderProps {
  /** `await ssojet.getAuthState(request)` from your root loader. */
  auth: AuthState | null | undefined
  children?: ReactNode
}

/**
 * Makes the session from your root loader available to `useUser()`,
 * `useSSOJet()` and `<SignOutButton>`.
 */
export function SSOJetProvider({ auth, children }: SSOJetProviderProps) {
  return <AuthContext.Provider value={auth ?? SIGNED_OUT}>{children}</AuthContext.Provider>
}

/** `{ user, csrfToken, isAuthenticated }` from the nearest `<SSOJetProvider>` (signed out without one). */
export function useSSOJet(): AuthState & { isAuthenticated: boolean } {
  const auth = useContext(AuthContext) ?? SIGNED_OUT
  return { ...auth, isAuthenticated: auth.user !== null }
}

/** The signed-in user (no tokens), or null. */
export function useUser(): SessionUser | null {
  return useSSOJet().user
}

export interface SignInButtonProps
  extends LoginOptions,
    Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> {
  children?: ReactNode
}

/**
 * A link to `/auth/login`. A plain `<a>`, so the browser makes a full-page
 * request to the auth route (it redirects to SSOJet), and it works before
 * hydration. Other props go on the link.
 */
export function SignInButton({
  returnTo,
  connectionId,
  loginHint,
  params,
  children,
  ...rest
}: SignInButtonProps) {
  const location = useLocation()
  const href = loginUrl(
    {
      ...(returnTo === undefined ? {} : { returnTo }),
      ...(connectionId === undefined ? {} : { connectionId }),
      ...(loginHint === undefined ? {} : { loginHint }),
      ...(params === undefined ? {} : { params }),
    },
    `${location.pathname}${location.search}`,
  )
  return (
    <a {...rest} href={href} data-ssojet="sign-in">
      {children ?? 'Sign in'}
    </a>
  )
}

export interface SignOutButtonProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'type' | 'form'> {
  /** Path to land on after logout. Default `/`. */
  returnTo?: string
  /** Default: the token from `<SSOJetProvider>`. */
  csrfToken?: string | null
  children?: ReactNode
}

/**
 * A native form that posts the CSRF token to `/auth/logout`. Deliberately not
 * React Router's `<Form>`: logout ends in a redirect that must load as a
 * document. Works before hydration and without JavaScript. Other props go on
 * the button.
 */
export function SignOutButton({ returnTo, csrfToken, children, ...rest }: SignOutButtonProps) {
  const auth = useSSOJet()
  const token = csrfToken ?? auth.csrfToken ?? ''
  return (
    <form method="post" action={LOGOUT_PATH} data-ssojet="sign-out">
      <input type="hidden" name="csrf_token" value={token} />
      <input type="hidden" name="returnTo" value={clientReturnTo(returnTo)} />
      <button {...rest} type="submit">
        {children ?? 'Sign out'}
      </button>
    </form>
  )
}
