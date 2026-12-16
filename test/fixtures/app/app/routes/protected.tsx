import { ssojet } from '../ssojet.server'
import type { Route } from './+types/protected'

export async function loader({ request }: Route.LoaderArgs) {
  const user = await ssojet.requireUser(request)
  return { email: String(user.email) }
}

export default function Protected({ loaderData }: Route.ComponentProps) {
  return <p id="email">{loaderData.email}</p>
}
