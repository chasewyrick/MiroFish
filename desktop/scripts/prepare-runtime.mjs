// Prepare a relocatable Python runtime for the backend (Windows x64):
//   desktop/resources/backend-runtime/
//     python.exe, python312.dll, python312.zip, python312._pth, ...
//     Lib/site-packages/<core backend dependencies>
//
// The runtime is a python.org embeddable distribution with the packages from
// backend/requirements-desktop.txt installed into Lib/site-packages.
// Look at backend/requirements-simulation.txt for the (huge) optional OASIS
// simulation engine; see scripts/install-sim-engine.ps1.
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const desktopDir = path.resolve(__dirname, '..')
const repoRoot = path.resolve(desktopDir, '..')
const runtimeDir = path.join(desktopDir, 'resources', 'backend-runtime')
const cacheDir = path.join(desktopDir, '.cache')
const reqFile = path.join(repoRoot, 'backend', 'requirements-desktop.txt')
const force = process.argv.includes('--force')

const PY_VERSION = process.env.MIROFISH_PYTHON_VERSION || '3.12.10'
const ARCH = 'amd64'

function run(cmd, args, cwd, label) {
  console.log(`> ${label || `${cmd} ${args.join(' ')}`}`)
  const result = spawnSync(cmd, args, { cwd, stdio: 'inherit' })
  if (result.error) throw result.error
  if (result.status !== 0) {
    throw new Error(`${cmd} exited with code ${result.status}`)
  }
}

if (process.platform !== 'win32' || process.arch !== 'x64') {
  console.log(
    'prepare-runtime: automatic bundled runtime creation is implemented for Windows x64 only.\n' +
      'On macOS/Linux the desktop app falls back to backend/.venv (see docs/DESKTOP.md).'
  )
  process.exit(0)
}

fs.mkdirSync(cacheDir, { recursive: true })
const requirementsText = fs.readFileSync(reqFile, 'utf8')
const fingerprint = crypto
  .createHash('sha256')
  .update(`runtime-v2|${PY_VERSION}|${requirementsText}`)
  .digest('hex')
const markerFile = path.join(runtimeDir, '.prepared')

if (
  !force &&
  fs.existsSync(markerFile) &&
  fs.readFileSync(markerFile, 'utf8').trim() === fingerprint &&
  fs.existsSync(path.join(runtimeDir, 'python.exe'))
) {
  console.log('Bundled Python runtime is already up to date:', runtimeDir)
  process.exit(0)
}

fs.rmSync(runtimeDir, { recursive: true, force: true })
fs.mkdirSync(runtimeDir, { recursive: true })

// 1. Download the embeddable Python distribution
const zipName = `python-${PY_VERSION}-embed-${ARCH}.zip`
const zipPath = path.join(cacheDir, zipName)
const url = `https://www.python.org/ftp/python/${PY_VERSION}/${zipName}`
if (!fs.existsSync(zipPath) || fs.statSync(zipPath).size < 1_000_000) {
  console.log(`Downloading ${url}`)
  const response = await fetch(url)
  if (!response.ok) throw new Error(`Failed to download ${url}: HTTP ${response.status}`)
  fs.writeFileSync(zipPath, Buffer.from(await response.arrayBuffer()))
}

// 2. Extract (Windows 10+ ships bsdtar, which can read zip files)
let extracted = spawnSync('tar', ['-xf', zipPath, '-C', runtimeDir], { stdio: 'inherit' })
if (extracted.error || extracted.status !== 0) {
  extracted = spawnSync(
    'powershell',
    ['-NoProfile', '-Command', `Expand-Archive -LiteralPath '${zipPath}' -DestinationPath '${runtimeDir}' -Force`],
    { stdio: 'inherit' }
  )
  if (extracted.status !== 0) throw new Error('Could not extract the embeddable Python archive')
}

// 3. Configure ._pth so that Lib/site-packages is importable
const pthFile = fs.readdirSync(runtimeDir).find((name) => /^python\d+\._pth$/.test(name))
if (!pthFile) throw new Error('pythonXY._pth not found in the embeddable distribution')
const pyTag = pthFile.replace('._pth', '') // e.g. python312
fs.writeFileSync(
  path.join(runtimeDir, pthFile),
  [`${pyTag}.zip`, '.', 'Lib/site-packages', 'import site', ''].join('\r\n'),
  'utf8'
)

// 4. Install the core backend dependencies into the runtime
const sitePackages = path.join(runtimeDir, 'Lib', 'site-packages')
fs.mkdirSync(sitePackages, { recursive: true })

const hostCandidates = [
  process.env.MIROFISH_BUILD_PYTHON,
  path.join(repoRoot, 'backend', '.venv', 'Scripts', 'python.exe'),
  'python'
].filter(Boolean)
const hostPython = hostCandidates.find((candidate) => {
  if (candidate === 'python') return true
  return fs.existsSync(candidate)
})

run(
  hostPython,
  [
    '-m', 'pip', 'install',
    '--disable-pip-version-check',
    '--no-warn-script-location',
    '--ignore-installed',
    '--only-binary=:all:',
    '--target', sitePackages,
    '-r', reqFile
  ],
  repoRoot,
  `${hostPython} -m pip install --target <runtime>/Lib/site-packages -r backend/requirements-desktop.txt`
)

// 5. Smoke-test imports with the bundled interpreter
run(
  path.join(runtimeDir, 'python.exe'),
  [
    '-c',
    'import flask, flask_cors, openai, zep_cloud, fitz, pydantic, dotenv, chardet, charset_normalizer; ' +
      'print("Bundled runtime OK - flask", flask.__version__)'
  ],
  runtimeDir
)

fs.writeFileSync(markerFile, fingerprint + '\n', 'utf8')
console.log('Bundled runtime ready:', runtimeDir, `(marker ${fingerprint.slice(0, 12)})`)
