import { defineConfig } from 'tsup'

// react, react-router and @ssojet/server-js stay external: the first two are
// peer dependencies, server-js is a regular dependency that ships ESM and CJS.
export default defineConfig({
  entry: { index: 'src/index.tsx', server: 'src/server.ts' },
  format: ['esm', 'cjs'],
  dts: true,
  clean: true,
  target: 'es2022',
  platform: 'neutral',
  external: ['react', 'react/jsx-runtime', 'react-router', '@ssojet/server-js'],
  splitting: true,
})
