'use strict'

const api = window.mirofishDesktop
const form = document.getElementById('settings-form')
const errorBox = document.getElementById('error-box')
const saveBtn = document.getElementById('save-btn')
const cancelBtn = document.getElementById('cancel-btn')
const versionLabel = document.getElementById('version-label')
const introTitle = document.getElementById('intro-title')
const introText = document.getElementById('intro-text')

let firstRun = false

function showError(message) {
  errorBox.textContent = message
  errorBox.className = 'alert alert-error'
  errorBox.hidden = false
}

function showSuccess(message) {
  errorBox.textContent = message
  errorBox.className = 'alert alert-success'
  errorBox.hidden = false
}

function clearMessage() {
  errorBox.hidden = true
  errorBox.textContent = ''
}

function setBusy(busy, label) {
  saveBtn.disabled = busy
  cancelBtn.disabled = busy
  if (busy) {
    saveBtn.textContent = label || 'Starting MiroFish…'
  } else {
    saveBtn.textContent = firstRun ? 'Save & Start MiroFish' : 'Save & Reload MiroFish'
  }
}

function collectValues() {
  const values = {}
  for (const el of form.querySelectorAll('input[name]')) {
    if (el.type === 'checkbox') values[el.name] = el.checked ? '1' : ''
    else values[el.name] = el.value.trim()
  }
  return values
}

function fillForm(values) {
  for (const el of form.querySelectorAll('input[name]')) {
    if (el.type === 'checkbox') el.checked = values[el.name] === '1'
    else el.value = values[el.name] != null ? values[el.name] : ''
  }
}

function renderLanInfo(data) {
  const box = document.getElementById('lan-box')
  const list = document.getElementById('lan-urls')
  const checkbox = document.getElementById('MIROFISH_LAN_MODE')
  const urls = Array.isArray(data.lanUrls) ? data.lanUrls : []
  list.textContent = ''
  if (urls.length) {
    for (const url of urls) {
      const code = document.createElement('code')
      code.textContent = url
      list.appendChild(code)
    }
  } else {
    const code = document.createElement('code')
    code.textContent = 'No Wi-Fi / LAN address detected'
    list.appendChild(code)
  }
  const sync = () => box.classList.toggle('active', Boolean(checkbox && checkbox.checked))
  checkbox.addEventListener('change', sync)
  sync()
}

async function init() {
  const data = await api.loadSettings()
  firstRun = Boolean(data.firstRun)

  document.body.classList.toggle('first-run', firstRun)
  versionLabel.textContent = `v${data.appVersion || '0.1.0'}`
  document.getElementById('env-path').textContent = data.envFile || ''
  document.getElementById('data-path').textContent = data.dataDir || ''

  fillForm(data.values || {})
  renderLanInfo(data)

  if (!firstRun) {
    introTitle.textContent = 'MiroFish settings'
    introText.textContent =
      'Update your AI provider credentials. Saving restarts the local backend and reloads the app. Your keys are stored only on this computer.'
    saveBtn.textContent = 'Save & Reload MiroFish'
    cancelBtn.textContent = 'Cancel'
  } else {
    saveBtn.textContent = 'Save & Start MiroFish'
    // Nothing to cancel on first run (the button is hidden by CSS)
    cancelBtn.textContent = 'Cancel'
  }

  if (data.initialError) {
    introTitle.textContent = 'MiroFish needs a little setup'
    showError(data.initialError)
  }

  const firstInput = document.getElementById('LLM_API_KEY')
  if (firstInput) firstInput.focus()
}

// Show / hide API keys
for (const btn of document.querySelectorAll('.toggle-visibility')) {
  btn.addEventListener('click', () => {
    const input = document.getElementById(btn.dataset.target)
    if (!input) return
    const reveal = input.type === 'password'
    input.type = reveal ? 'text' : 'password'
    btn.textContent = reveal ? 'Hide' : 'Show'
  })
}

// Link buttons
document.getElementById('zep-link').addEventListener('click', (event) => {
  event.preventDefault()
  api.openExternal('https://app.getzep.com/')
})
document.getElementById('open-env').addEventListener('click', () => api.openPath('env'))
document.getElementById('open-data').addEventListener('click', () => api.openPath('data'))

cancelBtn.addEventListener('click', () => api.cancelSettings())

form.addEventListener('submit', async (event) => {
  event.preventDefault()
  clearMessage()

  for (const el of form.querySelectorAll('input[name]')) el.classList.remove('invalid')

  const values = collectValues()
  const required = ['LLM_API_KEY', 'ZEP_API_KEY']
  let missing = false
  for (const key of required) {
    if (!values[key]) {
      document.getElementById(key).classList.add('invalid')
      missing = true
    }
  }
  if (missing) {
    showError('Enter both the LLM API Key and the Zep Cloud API Key to continue.')
    const firstMissing = required.find((key) => !values[key])
    document.getElementById(firstMissing).focus()
    return
  }

  setBusy(true, 'Starting MiroFish…')
  let result
  try {
    result = await api.saveSettings(values)
  } catch (err) {
    result = { ok: false, error: err && err.message ? err.message : String(err) }
  }
  if (!result || !result.ok) {
    setBusy(false)
    showError((result && result.error) || 'Could not start MiroFish. Check the log for details.')
  }
  // On success the main process closes this window and opens the app.
})

init().catch((err) => {
  showError(`Could not load settings: ${err && err.message ? err.message : err}`)
})
