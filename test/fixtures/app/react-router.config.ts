import type { Config } from '@react-router/dev/config'

// A real React Router v7 framework-mode app for the flow tests.
export default {
  appDirectory: 'app',
  buildDirectory: 'build',
  ssr: true,
} satisfies Config
