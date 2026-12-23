// Build the MiroFish web frontend (frontend/dist) before packaging.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const desktopDir = path.resolve(__dirname, '..')
const frontendDir = path.resolve(desktopDir, '..', 'frontend')
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'

function run(args) {
  console.log(`> npm ${args.join(' ')}  (cwd: ${frontendDir})`)
  const result = spawnSync(npm, args, {
    cwd: frontendDir,
    stdio: 'inherit',
    shell: process.platform === 'win32'
  })
  if (result.status !== 0) {
    console.error(`npm ${args.join(' ')} failed with exit code ${result.status}`)
    process.exit(result.status || 1)
  }
}

if (!fs.existsSync(path.join(frontendDir, 'node_modules'))) {
  run(['install', '--no-fund', '--no-audit'])
}
run(['run', 'build'])

if (!fs.existsSync(path.join(frontendDir, 'dist', 'index.html'))) {
  console.error('Frontend build did not produce frontend/dist/index.html')
  process.exit(1)
}
console.log('Web frontend built:', path.join(frontendDir, 'dist'))
