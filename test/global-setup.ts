import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/** Builds the React Router test app once, with the real `react-router build`. */
export default function setup(): void {
  const root = fileURLToPath(new URL('..', import.meta.url))
  const devDir = join(root, 'node_modules', '@react-router', 'dev')
  const pkg = JSON.parse(readFileSync(join(devDir, 'package.json'), 'utf8')) as {
    bin: string | Record<string, string>
  }
  const bin = typeof pkg.bin === 'string' ? pkg.bin : (pkg.bin['react-router'] as string)
  try {
    execFileSync(process.execPath, [join(devDir, bin), 'build', 'test/fixtures/app'], {
      cwd: root,
      stdio: 'pipe',
      encoding: 'utf8',
    })
  } catch (err) {
    const { stderr, stdout } = err as { stderr?: string; stdout?: string }
    throw new Error(
      `react-router build failed in ${dirname(devDir)}:\n${stderr ?? ''}${stdout ?? ''}`,
    )
  }
}
