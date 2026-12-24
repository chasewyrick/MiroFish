/**
 * Helpers for running the MiroFish web UI inside a native shell
 * (the iOS app built with Capacitor, or any future WebView wrapper).
 */

export const API_BASE_STORAGE_KEY = 'mirofish_api_base'

// The bundled UI is desktop-oriented. On phones we render it with a tablet /
// desktop layout viewport (scaled to fit, pinch-zoom enabled) instead of
// squeezing multi-column views into 390 CSS pixels.
export const APP_VIEWPORT = 'width=1280, viewport-fit=cover, user-scalable=yes'
export const FORM_VIEWPORT = 'width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover'

export function isNativeShell() {
  if (typeof window === 'undefined') return false
  const protocol = window.location.protocol
  if (protocol === 'capacitor:' || protocol === 'ionic:') return true
  const cap = window.Capacitor
  return Boolean(cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform())
}

export function setViewport(content) {
  if (typeof document === 'undefined') return
  const meta = document.querySelector('meta[name="viewport"]')
  if (meta) meta.setAttribute('content', content)
}

export function applyAppViewport() {
  setViewport(APP_VIEWPORT)
}

export function applyFormViewport() {
  setViewport(FORM_VIEWPORT)
}

/**
 * URL of the MiroFish backend for the current runtime.
 *
 * Resolution order:
 *  1. Server URL saved by the user (iOS / native app onboarding screen)
 *  2. VITE_API_BASE_URL build-time override
 *  3. Vite dev server (port 3000/5173)  -> Flask on port 5001 of the same host
 *  4. Anything else (desktop app serving the UI itself) -> same origin
 *
 * Returns '' when running in a native shell that has no server configured yet
 * (App.vue then shows the connect screen).
 */
export function getApiBase() {
  if (typeof window === 'undefined') return ''
  try {
    const saved = window.localStorage.getItem(API_BASE_STORAGE_KEY)
    if (saved) return saved.replace(/\/+$/, '')
  } catch (e) {
    // localStorage can be unavailable in private / embedded contexts
  }

  const envBase = import.meta.env.VITE_API_BASE_URL
  if (envBase) return envBase.replace(/\/+$/, '')

  const { protocol, hostname, port, origin } = window.location
  if (protocol === 'capacitor:' || protocol === 'ionic:' || protocol === 'file:') {
    return ''
  }
  if (port === '3000' || port === '5173') {
    return `${protocol}//${hostname}:5001`
  }
  return origin
}

export function setApiBase(base) {
  window.localStorage.setItem(API_BASE_STORAGE_KEY, base)
  rememberServer(base)
}

// ---------------------------------------------------------------------------
// Automatic server discovery (native shell)
// ---------------------------------------------------------------------------
//
// The native app probes these candidate servers in parallel on launch and
// uses the first one that answers GET /health with {"status":"ok"}:
//   1. http://pcpersonal.local:5001  - this PC's mDNS/Bonjour name (survives DHCP changes on the same LAN)
//   2. http://192.168.0.162:5001     - this PC's Wi-Fi address
//   3. http://192.168.1.114:5001     - this PC's Ethernet address
//   4. http://100.108.91.0:5001      - this PC's Tailscale address (works from anywhere with Tailscale)
// Previously working servers are remembered first. Override the built-in list
// at build time with VITE_MIROFISH_SERVER_CANDIDATES="http://host1:5001,http://host2:5001".
const HISTORY_KEY = 'mirofish_api_base_history'
const BUILTIN_SERVER_CANDIDATES = [
  'http://pcpersonal.local:5001',
  'http://192.168.0.162:5001',
  'http://192.168.1.114:5001',
  'http://100.108.91.0:5001'
]

export function getServerCandidates() {
  const envList = String(import.meta.env.VITE_MIROFISH_SERVER_CANDIDATES || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
  const builtin = envList.length ? envList : BUILTIN_SERVER_CANDIDATES
  let history = []
  try {
    history = JSON.parse(window.localStorage.getItem(HISTORY_KEY) || '[]')
  } catch (e) {
    history = []
  }
  if (!Array.isArray(history)) history = []
  const all = [...history, ...builtin].map((s) => String(s).trim().replace(/\/+$/, '')).filter(Boolean)
  return [...new Set(all)]
}

export function rememberServer(base) {
  try {
    let history = []
    try {
      history = JSON.parse(window.localStorage.getItem(HISTORY_KEY) || '[]')
    } catch (e) {
      history = []
    }
    if (!Array.isArray(history)) history = []
    const clean = String(base).replace(/\/+$/, '')
    const next = [clean, ...history.filter((x) => x !== clean)].slice(0, 8)
    window.localStorage.setItem(HISTORY_KEY, JSON.stringify(next))
  } catch (e) {
    // storage can be unavailable in some embedded contexts
  }
}

/**
 * Probe every known candidate in parallel and resolve with the first server
 * that identifies itself as MiroFish, or '' when none answers in time.
 */
export async function discoverServer(timeoutMs = 3200) {
  const candidates = getServerCandidates()
  if (!candidates.length || typeof Promise.any !== 'function') return ''
  const probes = candidates.map(async (base) => {
    await testServer(base, timeoutMs)
    return base
  })
  try {
    return await Promise.any(probes)
  } catch (e) {
    return ''
  }
}

/**
 * Validate + canonicalise a user-entered server address.
 * Accepts "192.168.1.20:5001" and turns it into "http://192.168.1.20:5001".
 */
export function normalizeServerUrl(input) {
  let value = String(input || '').trim()
  if (!value) throw new Error('Enter your server address')
  if (!/^https?:\/\//i.test(value)) value = `http://${value}`
  let parsed
  try {
    parsed = new URL(value)
  } catch (e) {
    throw new Error('Enter a valid URL, for example http://192.168.1.20:5001')
  }
  if (!parsed.hostname) throw new Error('Enter a valid URL, for example http://192.168.1.20:5001')
  return `${parsed.protocol}//${parsed.host}`
}

/**
 * Check that `base` is a reachable MiroFish backend.
 * Uses fetch directly (not the shared axios instance) because it may be
 * called before the API base has been saved.
 */
export async function testServer(base, timeoutMs = 8000) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  let response
  try {
    response = await fetch(`${base}/health`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      signal: controller.signal
    })
  } catch (e) {
    if (e && e.name === 'AbortError') throw new Error('Connection timed out')
    throw new Error('Could not reach the server')
  } finally {
    clearTimeout(timer)
  }
  if (!response.ok) throw new Error(`Server responded with HTTP ${response.status}`)
  let data = null
  try {
    data = await response.json()
  } catch (e) {
    // fall through to the format check below
  }
  if (!data || data.status !== 'ok') {
    throw new Error('That address does not look like a MiroFish server')
  }
  return data
}
