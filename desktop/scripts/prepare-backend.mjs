// Copy the backend Python sources (without venv / data) into desktop/resources/backend
// so electron-builder can ship them as extraResources.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const desktopDir = path.resolve(__dirname, '..')
const repoRoot = path.resolve(desktopDir, '..')
const srcRoot = path.join(repoRoot, 'backend')
const destRoot = path.join(desktopDir, 'resources', 'backend')

const ITEMS = [
  'app',
  'scripts',
  'run.py',
  'pyproject.toml',
  'requirements.txt',
  'requirements-desktop.txt',
  'requirements-simulation.txt'
]

const EXCLUDED_NAMES = new Set(['__pycache__', '.venv', 'uploads', 'logs', '.env', '.pytest_cache'])

fs.rmSync(destRoot, { recursive: true, force: true })
fs.mkdirSync(destRoot, { recursive: true })

for (const item of ITEMS) {
  const src = path.join(srcRoot, item)
  const dest = path.join(destRoot, item)
  if (!fs.existsSync(src)) {
    console.warn(`skip missing ${src}`)
    continue
  }
  fs.cpSync(src, dest, {
    recursive: true,
    filter: (source) => {
      const base = path.basename(source)
      if (EXCLUDED_NAMES.has(base)) return false
      if (base.endsWith('.pyc') || base.endsWith('.pyo')) return false
      return true
    }
  })
}

console.log(`Backend sources staged at ${destRoot}`)
