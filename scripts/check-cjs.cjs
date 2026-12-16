// Smoke test: both entry points load through require() and expose their API,
// and the client entry never pulls in the server engine (or its secrets).
const fs = require('node:fs')
const path = require('node:path')

const server = require('../dist/server.cjs')
const client = require('../dist/index.cjs')
const missing = []
for (const name of ['createSSOJet', 'claimEquals', 'claimIncludes', 'safeReturnTo']) {
  if (typeof server[name] !== 'function') missing.push(`server.${name}`)
}
for (const name of ['SSOJetProvider', 'SignInButton', 'SignOutButton', 'useUser', 'useSSOJet']) {
  if (typeof client[name] !== 'function') missing.push(`index.${name}`)
}
if (missing.length > 0) {
  console.error(`FAIL: missing CJS exports: ${missing.join(', ')}`)
  process.exit(1)
}

// Follow the client entry's relative imports and make sure none reach server-js.
const dist = path.join(__dirname, '..', 'dist')
const seen = new Set()
function visit(file) {
  if (seen.has(file)) return
  seen.add(file)
  const source = fs.readFileSync(file, 'utf8')
  if (/@ssojet\/server-js/.test(source)) {
    console.error(`FAIL: the client entry reaches @ssojet/server-js through ${path.basename(file)}`)
    process.exit(1)
  }
  for (const m of source.matchAll(/(?:from\s*|require\()\s*['"](\.\/[^'"]+)['"]/g)) {
    visit(path.join(path.dirname(file), m[1]))
  }
}
visit(path.join(dist, 'index.js'))
visit(path.join(dist, 'index.cjs'))
console.log('OK: CJS entry points load, and the client entry does not import the server engine.')
