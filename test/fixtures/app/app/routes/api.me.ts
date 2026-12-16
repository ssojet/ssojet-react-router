import { ssojet } from '../ssojet.server'
import type { Route } from './+types/api.me'

export async function loader({ request }: Route.LoaderArgs) {
  const user = await ssojet.getUser(request)
  if (!user) return Response.json({ error: 'unauthorized' }, { status: 401 })
  return Response.json({ sub: user.sub, email: user.email })
}
