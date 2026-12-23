'use strict'

/**
 * MiroFish Desktop - Electron main process
 *
 * Responsibilities:
 *  - Keep user configuration (API keys) in <userData>/.env and expose a settings window
 *  - Start the bundled Python/Flask backend on a free local port, serving the built
 *    frontend from the same origin (http://127.0.0.1:<port>)
 *  - Create the main window, menu, external-link handling and clean shutdown
 */

const { app, BrowserWindow, Menu, dialog, ipcMain, shell } = require('electron')
const { spawn } = require('node:child_process')
const fs = require('node:fs')
const net = require('node:net')
const os = require('node:os')
const path = require('node:path')

// ---------------------------------------------------------------------------
// Constants / paths
// ---------------------------------------------------------------------------

const APP_TITLE = 'MiroFish'
const GITHUB_URL = 'https://github.com/chasewyrick/MiroFish'
const isSmokeTest = process.argv.includes('--smoke-test')
const isSettingsSmokeTest = process.argv.includes('--smoke-settings')
const isSmokeVerbose = process.argv.includes('--verbose')

const SETTINGS_DEFAULTS = {
  LLM_API_KEY: '',
  LLM_BASE_URL: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
  LLM_MODEL_NAME: 'qwen-plus',
  ZEP_API_KEY: '',
  LLM_BOOST_API_KEY: '',
  LLM_BOOST_BASE_URL: '',
  LLM_BOOST_MODEL_NAME: '',
  // '1' = also listen on the LAN (0.0.0.0:5001) so the iOS app can connect
  MIROFISH_LAN_MODE: ''
}
const SETTINGS_KEYS = Object.keys(SETTINGS_DEFAULTS)
const REQUIRED_KEYS = ['LLM_API_KEY', 'ZEP_API_KEY']
const LAN_PORT = 5001

// Allow tests / portable setups to redirect all user data to a custom folder
if (process.env.MIROFISH_USER_DATA) {
  app.setPath('userData', path.resolve(process.env.MIROFISH_USER_DATA))
} else {
  app.setPath('userData', path.join(app.getPath('appData'), 'MiroFish'))
}

const userDataDir = app.getPath('userData')
const envFilePath = path.join(userDataDir, '.env')
const dataDir = path.join(userDataDir, 'data')
const desktopLogDir = path.join(userDataDir, 'logs')
const backendLogPath = path.join(desktopLogDir, 'backend.log')
const iconPath = path.join(__dirname, '..', 'build', 'icon.png')

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

/** @type {BrowserWindow | null} */
let mainWindow = null
/** @type {BrowserWindow | null} */
let settingsWindow = null
/** @type {import('node:child_process').ChildProcess | null} */
let backendProc = null
/** @type {string | null} */
let backendUrl = null
/** @type {fs.WriteStream | null} */
let backendLogStream = null
let isQuitting = false
let settingsFirstRun = false
let settingsInitialError = ''

// ---------------------------------------------------------------------------
// Settings (.env) helpers
// ---------------------------------------------------------------------------

function parseEnvText(text) {
  const result = {}
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#')) continue
    const eq = line.indexOf('=')
    if (eq <= 0) continue
    const key = line.slice(0, eq).trim()
    let value = line.slice(eq + 1).trim()
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1).replace(/\\n/g, '\n').replace(/\\"/g, '"')
    }
    result[key] = value
  }
  return result
}

function escapeEnvValue(value) {
  const str = String(value ?? '')
  if (/[\s#"']/.test(str)) {
    return `"${str.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
  }
  return str
}

function readRawEnv() {
  try {
    return parseEnvText(fs.readFileSync(envFilePath, 'utf8'))
  } catch (e) {
    return {}
  }
}

function readSettings() {
  return { ...SETTINGS_DEFAULTS, ...readRawEnv() }
}

function hasRequiredSettings(cfg) {
  return REQUIRED_KEYS.every((key) => Boolean(String(cfg[key] || '').trim()))
}

function validateAndNormalizeSettings(values) {
  const out = {}
  for (const key of SETTINGS_KEYS) {
    out[key] = String(values?.[key] ?? '').trim()
  }
  if (!out.LLM_BASE_URL) out.LLM_BASE_URL = SETTINGS_DEFAULTS.LLM_BASE_URL
  if (!out.LLM_MODEL_NAME) out.LLM_MODEL_NAME = SETTINGS_DEFAULTS.LLM_MODEL_NAME

  if (!out.LLM_API_KEY) throw new Error('LLM API Key is required.')
  if (!out.ZEP_API_KEY) throw new Error('Zep Cloud API Key is required.')

  for (const [key, label] of [
    ['LLM_BASE_URL', 'LLM Base URL'],
    ['LLM_BOOST_BASE_URL', 'Boost LLM Base URL']
  ]) {
    if (!out[key]) continue
    let parsed
    try {
      parsed = new URL(out[key])
    } catch (e) {
      throw new Error(`${label} must be a valid URL (for example https://dashscope.aliyuncs.com/compatible-mode/v1).`)
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error(`${label} must start with http:// or https://`)
    }
  }
  return out
}

function writeSettings(values) {
  const existing = readRawEnv()
  const merged = { ...SETTINGS_DEFAULTS, ...existing }
  for (const key of SETTINGS_KEYS) merged[key] = values[key]

  const lines = [
    '# MiroFish Desktop configuration',
    '# Managed by the desktop app (Settings window). You can also edit this file by hand',
    '# and restart the app. Keep this file private: it contains your API keys.',
    '',
    '# ----- LLM (any OpenAI-compatible API) -----',
    `LLM_API_KEY=${escapeEnvValue(merged.LLM_API_KEY)}`,
    `LLM_BASE_URL=${escapeEnvValue(merged.LLM_BASE_URL)}`,
    `LLM_MODEL_NAME=${escapeEnvValue(merged.LLM_MODEL_NAME)}`,
    '',
    '# ----- Zep Cloud (graph memory) - https://app.getzep.com/ -----',
    `ZEP_API_KEY=${escapeEnvValue(merged.ZEP_API_KEY)}`,
    '',
    '# ----- Optional: faster/secondary LLM for profile generation -----',
    `LLM_BOOST_API_KEY=${escapeEnvValue(merged.LLM_BOOST_API_KEY)}`,
    `LLM_BOOST_BASE_URL=${escapeEnvValue(merged.LLM_BOOST_BASE_URL)}`,
    `LLM_BOOST_MODEL_NAME=${escapeEnvValue(merged.LLM_BOOST_MODEL_NAME)}`,
    '',
    '# ----- Mobile app (iOS): 1 = listen on 0.0.0.0:5001 so phones on your Wi-Fi can connect -----',
    `MIROFISH_LAN_MODE=${escapeEnvValue(merged.MIROFISH_LAN_MODE === '1' ? '1' : '')}`,
    ''
  ]

  // Preserve any extra keys the user added manually
  const extras = Object.keys(existing).filter((key) => !SETTINGS_KEYS.includes(key))
  if (extras.length) {
    lines.push('# ----- Extra settings -----')
    for (const key of extras) lines.push(`${key}=${escapeEnvValue(existing[key])}`)
    lines.push('')
  }

  fs.mkdirSync(userDataDir, { recursive: true })
  fs.writeFileSync(envFilePath, lines.join('\n'), { encoding: 'utf8', mode: 0o600 })
}

// ---------------------------------------------------------------------------
// Backend (Python / Flask) management
// ---------------------------------------------------------------------------

function findRuntimePython(runtimeDir) {
  const candidates =
    process.platform === 'win32' ? ['python.exe'] : ['bin/python3', 'bin/python']
  for (const rel of candidates) {
    const full = path.join(runtimeDir, rel)
    if (fs.existsSync(full)) return full
  }
  return null
}

function findVenvPython(backendDir) {
  const candidates =
    process.platform === 'win32'
      ? [path.join('Scripts', 'python.exe')]
      : [path.join('bin', 'python3'), path.join('bin', 'python')]
  for (const rel of candidates) {
    const full = path.join(backendDir, '.venv', rel)
    if (fs.existsSync(full)) return full
  }
  return null
}

function resolveBackend() {
  const packaged = app.isPackaged
  const repoRoot = path.resolve(__dirname, '..', '..')

  const backendDir = packaged
    ? path.join(process.resourcesPath, 'backend')
    : path.join(repoRoot, 'backend')
  const frontendDist = packaged
    ? path.join(process.resourcesPath, 'frontend')
    : path.join(repoRoot, 'frontend', 'dist')
  const runtimeDir = packaged
    ? path.join(process.resourcesPath, 'backend-runtime')
    : path.join(__dirname, '..', 'resources', 'backend-runtime')

  const runtimePython = findRuntimePython(runtimeDir)
  let python = ''

  if (process.env.MIROFISH_BACKEND_PYTHON) {
    python = process.env.MIROFISH_BACKEND_PYTHON
  } else if (runtimePython && process.env.MIROFISH_USE_VENV !== '1') {
    // Bundled runtime wins when prepared (used by packaged builds and runtime tests)
    python = runtimePython
  } else if (!packaged) {
    python = findVenvPython(backendDir) || (process.platform === 'win32' ? 'python' : 'python3')
  } else {
    python = runtimePython || ''
  }

  return {
    packaged,
    backendDir,
    frontendDist,
    runtimeDir,
    python,
    usingBundledRuntime: Boolean(runtimePython && python === runtimePython)
  }
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer()
    server.unref()
    server.on('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => resolve(port))
    })
  })
}

function isPortFree(port, host = '0.0.0.0') {
  return new Promise((resolve) => {
    const server = net.createServer()
    server.unref()
    server.once('error', () => resolve(false))
    server.listen(port, host, () => {
      server.close(() => resolve(true))
    })
  })
}

/** IPv4 addresses of this machine on local networks (for the iOS app hint). */
function getLanAddresses() {
  const addresses = []
  const interfaces = os.networkInterfaces()
  for (const name of Object.keys(interfaces)) {
    for (const info of interfaces[name] || []) {
      if (info && info.family === 'IPv4' && !info.internal) addresses.push(info.address)
    }
  }
  return addresses
}

function readTail(filePath, maxBytes = 6000) {
  try {
    const stat = fs.statSync(filePath)
    const start = Math.max(0, stat.size - maxBytes)
    const fd = fs.openSync(filePath, 'r')
    try {
      const buf = Buffer.alloc(stat.size - start)
      fs.readSync(fd, buf, 0, buf.length, start)
      return buf.toString('utf8')
    } finally {
      fs.closeSync(fd)
    }
  } catch (e) {
    return ''
  }
}

function stopBackend() {
  const proc = backendProc
  backendProc = null
  if (!proc || proc.exitCode !== null) {
    if (backendLogStream) {
      try { backendLogStream.end() } catch (e) { /* ignore */ }
      backendLogStream = null
    }
    return Promise.resolve()
  }
  return new Promise((resolve) => {
    let finished = false
    let timer = null
    const finish = () => {
      if (finished) return
      finished = true
      if (timer) clearTimeout(timer)
      resolve()
    }
    proc.once('exit', finish)
    if (process.platform === 'win32') {
      try {
        spawn('taskkill', ['/pid', String(proc.pid), '/T', '/F'], {
          windowsHide: true,
          stdio: 'ignore'
        }).on('error', () => {
          try { proc.kill() } catch (e) { /* ignore */ }
          finish()
        })
      } catch (e) {
        try { proc.kill() } catch (e2) { /* ignore */ }
        finish()
      }
    } else {
      try { proc.kill('SIGTERM') } catch (e) { /* ignore */ }
      setTimeout(() => {
        try { proc.kill('SIGKILL') } catch (e) { /* ignore */ }
        finish()
      }, 2500)
    }
    timer = setTimeout(finish, 5000)
  })
}

async function waitForBackend(url, proc, timeoutMs = 90000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (proc.exitCode !== null) {
      throw new Error(
        `The MiroFish backend exited during startup (code ${proc.exitCode}).\n\n` +
          `Log: ${backendLogPath}\n\n${readTail(backendLogPath, 2000)}`
      )
    }
    try {
      const res = await fetch(`${url}/health`, { signal: AbortSignal.timeout(1500) })
      if (res.ok) {
        const body = await res.json().catch(() => null)
        if (body && body.status === 'ok') return
      }
    } catch (e) {
      // not up yet
    }
    await new Promise((resolve) => setTimeout(resolve, 350))
  }
  throw new Error(
    `Timed out waiting for the MiroFish backend at ${url}.\n\n` +
      `Log: ${backendLogPath}\n\n${readTail(backendLogPath, 2000)}`
  )
}

async function startBackend() {
  await stopBackend()

  const cfg = resolveBackend()
  if (!cfg.python) {
    throw new Error(
      'No Python runtime is available to run the MiroFish backend.\n\n' +
        `Expected bundled runtime at: ${cfg.runtimeDir}\n` +
        'Run "npm run prepare:runtime" in the desktop folder, or install the backend dependencies with "npm run setup:backend" in the repository root.'
    )
  }
  if (!fs.existsSync(path.join(cfg.backendDir, 'run.py'))) {
    throw new Error(`Backend sources not found at ${cfg.backendDir}.`)
  }
  if (!fs.existsSync(path.join(cfg.frontendDist, 'index.html'))) {
    throw new Error(
      `Frontend build not found at ${cfg.frontendDist}. Run "npm run build" in the frontend folder first.`
    )
  }

  // Mobile access mode (iOS): bind to all interfaces on a stable port.
  // Otherwise bind to loopback on a random free port.
  const lanMode = String(readSettings().MIROFISH_LAN_MODE || '') === '1'
  let host = '127.0.0.1'
  let port
  if (lanMode) {
    port = LAN_PORT
    if (!(await isPortFree(port))) {
      throw new Error(
        `Mobile access is enabled but port ${LAN_PORT} is already in use by another program.\n\n` +
          `Close the program using port ${LAN_PORT} and try again, or turn off "Allow connections from my local network" in Settings.`
      )
    }
    host = '0.0.0.0'
  } else {
    port = await getFreePort()
  }
  const url = `http://127.0.0.1:${port}`

  fs.mkdirSync(dataDir, { recursive: true })
  fs.mkdirSync(desktopLogDir, { recursive: true })
  if (!fs.existsSync(envFilePath)) writeSettings(readSettings())

  backendLogStream = fs.createWriteStream(backendLogPath, { flags: 'a' })
  backendLogStream.write(
    `\n[${new Date().toISOString()}] starting ${APP_TITLE} backend on ${host}:${port} (open ${url})\n` +
      `[desktop] python: ${cfg.python}\n[desktop] backend: ${cfg.backendDir}\n` +
      (lanMode
        ? `[desktop] LAN mobile access enabled: ${getLanAddresses().map((ip) => `http://${ip}:${port}`).join(', ') || 'no LAN IPv4 address found'}\n`
        : '')
  )

  const env = { ...process.env }
  delete env.PYTHONPATH
  delete env.PYTHONHOME
  delete env.PYTHONSTARTUP
  env.FLASK_HOST = host
  env.FLASK_PORT = String(port)
  env.FLASK_DEBUG = '0'
  env.PYTHONUTF8 = '1'
  env.PYTHONIOENCODING = 'utf-8'
  env.PYTHONNOUSERSITE = '1'
  env.MIROFISH_DATA_DIR = dataDir
  env.MIROFISH_ENV_FILE = envFilePath
  env.MIROFISH_FRONTEND_DIR = cfg.frontendDist

  const proc = spawn(cfg.python, ['-u', 'run.py'], {
    cwd: cfg.backendDir,
    env,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe']
  })

  proc.stdout.on('data', (chunk) => {
    if (backendLogStream) backendLogStream.write(chunk)
  })
  proc.stderr.on('data', (chunk) => {
    if (backendLogStream) backendLogStream.write(chunk)
  })
  proc.on('error', (err) => {
    if (backendLogStream) backendLogStream.write(`[desktop] failed to spawn backend: ${err.message}\n`)
  })
  proc.on('exit', (code, signal) => {
    if (backendLogStream) backendLogStream.write(`[desktop] backend exited code=${code} signal=${signal}\n`)
    if (proc === backendProc) {
      backendProc = null
      backendUrl = null
      if (!isQuitting && !isSmokeTest) handleBackendExit(code, signal)
    }
  })

  backendProc = proc
  backendUrl = url

  try {
    await waitForBackend(url, proc)
  } catch (err) {
    await stopBackend()
    backendUrl = null
    throw err
  }

  return url
}

function handleBackendExit(code, signal) {
  const options = {
    type: 'error',
    title: `${APP_TITLE} backend stopped`,
    message: 'The MiroFish backend stopped unexpectedly.',
    detail: `Exit code: ${code ?? 'n/a'}${signal ? `, signal: ${signal}` : ''}\n\nLog: ${backendLogPath}\n\n${readTail(
      backendLogPath,
      1200
    )}`,
    buttons: ['Restart Backend', 'Open Logs Folder', 'Close'],
    defaultId: 0,
    cancelId: 2,
    noLink: true
  }
  const show = mainWindow && !mainWindow.isDestroyed()
    ? dialog.showMessageBox(mainWindow, options)
    : dialog.showMessageBox(options)

  show.then(({ response }) => {
    if (response === 0) {
      applySettings().then((result) => {
        if (!result.ok) showStartupError(result.error)
      })
    } else if (response === 1) {
      shell.openPath(desktopLogDir)
    }
  })
}

// ---------------------------------------------------------------------------
// Windows
// ---------------------------------------------------------------------------

function isSafeExternalUrl(url) {
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch (e) {
    return false
  }
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1024,
    minHeight: 680,
    title: APP_TITLE,
    backgroundColor: '#ffffff',
    icon: iconPath,
    show: false,
    autoHideMenuBar: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false
    }
  })

  mainWindow.once('ready-to-show', () => {
    if (!isSmokeTest) mainWindow.show()
  })

  // Open target=_blank / window.open links in the system browser
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isSafeExternalUrl(url)) shell.openExternal(url)
    return { action: 'deny' }
  })

  // Keep the app on the local backend origin
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!backendUrl || !url.startsWith(backendUrl)) {
      event.preventDefault()
      if (isSafeExternalUrl(url) && !url.startsWith('http://127.0.0.1')) shell.openExternal(url)
    }
  })

  if (isSmokeVerbose) {
    mainWindow.webContents.on('console-message', (_event, level, message) => {
      console.log(`[renderer:${level}] ${message}`)
    })
  }

  mainWindow.on('closed', () => {
    mainWindow = null
  })

  mainWindow.loadURL(backendUrl)
  return mainWindow
}

function openSettingsWindow({ firstRun = false, initialError = '' } = {}) {
  settingsFirstRun = Boolean(firstRun)
  settingsInitialError = initialError || ''

  if (settingsWindow && !settingsWindow.isDestroyed()) {
    settingsWindow.focus()
    return
  }

  const parent = mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined
  settingsWindow = new BrowserWindow({
    width: 660,
    height: 880,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    title: `${APP_TITLE} Settings`,
    backgroundColor: '#0b0b0c',
    icon: iconPath,
    show: false,
    autoHideMenuBar: true,
    parent,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false
    }
  })
  settingsWindow.setMenuBarVisibility(false)
  settingsWindow.loadFile(path.join(__dirname, 'settings.html'))
  settingsWindow.once('ready-to-show', () => {
    if (settingsWindow && !isSmokeTest && !isSettingsSmokeTest) settingsWindow.show()
  })
  settingsWindow.on('closed', () => {
    settingsWindow = null
  })
}

function showStartupError(message) {
  const options = {
    type: 'error',
    title: `${APP_TITLE} could not start`,
    message: 'MiroFish could not start its local backend.',
    detail: String(message || 'Unknown error') + `\n\nLog: ${backendLogPath}`,
    buttons: ['Open Settings', 'Open Logs Folder', 'Quit'],
    defaultId: 0,
    cancelId: 2,
    noLink: true
  }
  const show = mainWindow && !mainWindow.isDestroyed()
    ? dialog.showMessageBox(mainWindow, options)
    : dialog.showMessageBox(options)
  show.then(({ response }) => {
    if (response === 0) openSettingsWindow({ firstRun: !mainWindow, initialError: String(message || '') })
    else if (response === 1) shell.openPath(desktopLogDir)
    else app.quit()
  })
}

// ---------------------------------------------------------------------------
// Bootstrap: settings -> backend -> main window
// ---------------------------------------------------------------------------

async function applySettings() {
  if (!hasRequiredSettings(readSettings())) {
    return { ok: false, error: 'LLM API Key and Zep Cloud API Key are required.' }
  }
  let url
  try {
    url = await startBackend()
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : String(err) }
  }

  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.loadURL(url)
    if (!isSmokeTest && !mainWindow.isVisible()) mainWindow.show()
  } else {
    createMainWindow()
  }
  return { ok: true }
}

async function bootstrap() {
  if (!hasRequiredSettings(readSettings())) {
    // First run (or incomplete config): ask for the API keys before starting the backend
    openSettingsWindow({ firstRun: true })
    return
  }
  const result = await applySettings()
  if (!result.ok) showStartupError(result.error)
}

// ---------------------------------------------------------------------------
// Menu
// ---------------------------------------------------------------------------

function buildMenu() {
  const isMac = process.platform === 'darwin'
  const settingsItem = {
    label: 'Settings…',
    accelerator: isMac ? 'Cmd+,' : 'Ctrl+,',
    click: () => openSettingsWindow({})
  }

  const template = [
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              { role: 'about' },
              { type: 'separator' },
              settingsItem,
              { type: 'separator' },
              { role: 'hide' },
              { role: 'hideOthers' },
              { role: 'unhide' },
              { type: 'separator' },
              { role: 'quit' }
            ]
          }
        ]
      : [
          {
            label: '&File',
            submenu: [
              settingsItem,
              { type: 'separator' },
              { label: 'Open Data Folder', click: () => shell.openPath(userDataDir) },
              {
                label: 'Open Logs Folder',
                click: () => shell.openPath(desktopLogDir)
              },
              { type: 'separator' },
              { role: 'quit' }
            ]
          }
        ]),
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' }
      ]
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'forceReload' },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' }
      ]
    },
    {
      label: 'Help',
      submenu: [
        { label: 'MiroFish on GitHub', click: () => shell.openExternal(GITHUB_URL) },
        {
          label: 'Report an Issue',
          click: () => shell.openExternal(`${GITHUB_URL}/issues`)
        }
      ]
    }
  ]

  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

// ---------------------------------------------------------------------------
// IPC
// ---------------------------------------------------------------------------

function registerIpc() {
  ipcMain.handle('settings:load', () => ({
    values: readSettings(),
    firstRun: settingsFirstRun,
    initialError: settingsInitialError,
    envFile: envFilePath,
    dataDir,
    appVersion: app.getVersion(),
    platform: process.platform,
    isPackaged: app.isPackaged,
    lanPort: LAN_PORT,
    lanUrls: getLanAddresses().map((ip) => `http://${ip}:${LAN_PORT}`)
  }))

  ipcMain.handle('settings:save', async (event, values) => {
    let normalized
    try {
      normalized = validateAndNormalizeSettings(values)
    } catch (err) {
      return { ok: false, error: err.message }
    }

    try {
      writeSettings(normalized)
    } catch (err) {
      return { ok: false, error: `Could not write settings: ${err.message}` }
    }

    const result = await applySettings()
    if (result.ok) {
      const senderWindow = BrowserWindow.fromWebContents(event.sender)
      if (senderWindow && !senderWindow.isDestroyed()) senderWindow.close()
    }
    return result
  })

  ipcMain.handle('settings:cancel', (event) => {
    const senderWindow = BrowserWindow.fromWebContents(event.sender)
    const wasFirstRun = settingsFirstRun
    if (senderWindow && !senderWindow.isDestroyed()) senderWindow.close()
    if (wasFirstRun && (!mainWindow || mainWindow.isDestroyed())) {
      app.quit()
    }
    return { ok: true }
  })

  ipcMain.handle('app:open-external', (_event, url) => {
    if (isSafeExternalUrl(url)) shell.openExternal(url)
  })

  ipcMain.handle('app:open-path', (_event, which) => {
    if (which === 'data') shell.openPath(userDataDir)
    else if (which === 'logs') shell.openPath(desktopLogDir)
    else if (which === 'env') shell.showItemInFolder(envFilePath)
  })
}

// ---------------------------------------------------------------------------
// Smoke test (used by CI / local verification): electron . --smoke-test
// ---------------------------------------------------------------------------

async function runSmokeTest() {
  const fail = async (message) => {
    console.error(`SMOKE_TEST_FAILED ${message}`)
    console.error('--- backend log tail ---')
    console.error(readTail(backendLogPath, 4000))
    await stopBackend()
    app.exit(1)
  }

  const guard = setTimeout(() => {
    fail('timed out after 120s')
  }, 120000)

  try {
    if (!hasRequiredSettings(readSettings())) {
      clearTimeout(guard)
      return fail('settings are missing; provide MIROFISH_USER_DATA containing .env with test keys')
    }
    await startBackend()
    const win = createMainWindow()
    await new Promise((resolve, reject) => {
      win.webContents.once('did-finish-load', resolve)
      win.webContents.once('did-fail-load', (_e, code, desc) => reject(new Error(`did-fail-load ${code} ${desc}`)))
    })
    const result = await win.webContents.executeJavaScript(`(async () => {
      for (let i = 0; i < 80 && !document.querySelector('.home-container'); i++) {
        await new Promise((r) => setTimeout(r, 100))
      }
      const appEl = document.getElementById('app');
      const health = await fetch('/health').then((r) => r.json());
      return {
        title: document.title,
        url: location.href,
        mounted: Boolean(appEl && appEl.children.length > 0),
        homeRendered: Boolean(document.querySelector('.home-container')),
        health
      };
    })()`)
    const captureArg = process.argv.find((arg) => arg.startsWith('--capture='))
    if (captureArg) {
      // Small utility for docs / visual checks: --capture=<file.png> saves a screenshot
      const target = captureArg.slice('--capture='.length)
      const image = await win.webContents.capturePage()
      fs.writeFileSync(target, image.toPNG())
      console.log('CAPTURE_SAVED ' + target)
    }
    console.log('SMOKE_TEST_RESULT ' + JSON.stringify(result))
    clearTimeout(guard)
    await stopBackend()
    app.exit(0)
  } catch (err) {
    clearTimeout(guard)
    await fail(err && err.stack ? err.stack : String(err))
  }
}

async function runSettingsSmokeTest() {
  const guard = setTimeout(() => {
    console.error('SETTINGS_SMOKE_FAILED timed out after 30s')
    app.exit(1)
  }, 30000)
  try {
    openSettingsWindow({ firstRun: !hasRequiredSettings(readSettings()) })
    const win = settingsWindow
    await new Promise((resolve, reject) => {
      win.webContents.once('did-finish-load', resolve)
      win.webContents.once('did-fail-load', (_e, code, desc) => reject(new Error(`did-fail-load ${code} ${desc}`)))
    })
    const result = await win.webContents.executeJavaScript(`(async () => {
      const data = await window.mirofishDesktop.loadSettings();
      const ids = ['LLM_API_KEY', 'LLM_BASE_URL', 'LLM_MODEL_NAME', 'ZEP_API_KEY', 'MIROFISH_LAN_MODE', 'save-btn', 'cancel-btn'];
      return {
        title: document.title,
        api: Boolean(window.mirofishDesktop),
        firstRun: data.firstRun,
        fieldsPresent: ids.every((id) => Boolean(document.getElementById(id))),
        firstRunClass: document.body.classList.contains('first-run'),
        saveBtn: document.getElementById('save-btn') ? document.getElementById('save-btn').textContent : null,
        lanUrls: data.lanUrls,
        envFile: data.envFile
      };
    })()`)
    console.log('SETTINGS_SMOKE_RESULT ' + JSON.stringify(result))
    clearTimeout(guard)
    if (settingsWindow) settingsWindow.destroy()
    app.exit(0)
  } catch (err) {
    clearTimeout(guard)
    console.error('SETTINGS_SMOKE_FAILED ' + (err && err.stack ? err.stack : String(err)))
    app.exit(1)
  }
}

// ---------------------------------------------------------------------------
// App lifecycle
// ---------------------------------------------------------------------------

const gotSingleInstanceLock = app.requestSingleInstanceLock()
if (!gotSingleInstanceLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    const win = mainWindow || settingsWindow
    if (win && !win.isDestroyed()) {
      if (win.isMinimized()) win.restore()
      win.show()
      win.focus()
    }
  })

  app.whenReady().then(() => {
    app.setAppUserModelId('com.mirofish.desktop')
    registerIpc()
    buildMenu()

    // Harden any web contents: no <webview> embedding
    app.on('web-contents-created', (_event, contents) => {
      contents.on('will-attach-webview', (event) => event.preventDefault())
    })

    if (isSmokeTest) {
      runSmokeTest()
    } else if (isSettingsSmokeTest) {
      runSettingsSmokeTest()
    } else {
      bootstrap()
    }

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        if (hasRequiredSettings(readSettings())) applySettings()
        else openSettingsWindow({ firstRun: true })
      }
    })
  })

  app.on('before-quit', () => {
    isQuitting = true
    stopBackend()
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })
}
