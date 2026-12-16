import { Links, Meta, Outlet, Scripts } from 'react-router'
import { SSOJetProvider } from '../../../../src/index'
import type { Route } from './+types/root'
import { ssojet } from './ssojet.server'

export async function loader({ request }: Route.LoaderArgs) {
  return { auth: await ssojet.getAuthState(request) }
}

export function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <Meta />
        <Links />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  )
}

export default function App({ loaderData }: Route.ComponentProps) {
  return (
    <SSOJetProvider auth={loaderData.auth}>
      <Outlet />
    </SSOJetProvider>
  )
}
