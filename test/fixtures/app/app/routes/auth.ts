// The four SSOJet routes: /auth/login, /auth/callback, /auth/session (GET) and
// /auth/logout (POST).

import { ssojet } from '../ssojet.server'
import type { Route } from './+types/auth'

export function loader(args: Route.LoaderArgs) {
  return ssojet.loader(args)
}

export function action(args: Route.ActionArgs) {
  return ssojet.action(args)
}
