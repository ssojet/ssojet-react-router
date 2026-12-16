import { index, type RouteConfig, route } from '@react-router/dev/routes'

export default [
  index('routes/home.tsx'),
  route('protected', 'routes/protected.tsx'),
  route('auth/*', 'routes/auth.ts'),
  route('api/me', 'routes/api.me.ts'),
  route('api/token', 'routes/api.token.ts'),
] satisfies RouteConfig
