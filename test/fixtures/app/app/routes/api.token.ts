import { data } from 'react-router'
import { ssojet } from '../ssojet.server'
import type { Route } from './+types/api.token'

export async function loader({ request }: Route.LoaderArgs) {
  const { accessToken, headers } = await ssojet.getAccessToken(request)
  return data({ accessToken }, { headers })
}
