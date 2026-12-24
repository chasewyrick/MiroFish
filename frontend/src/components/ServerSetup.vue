<template>
  <div :class="mode === 'gate' ? 'server-gate' : 'server-modal-backdrop'" @click.self="mode === 'modal' && emit('close')">
    <div :class="mode === 'gate' ? 'server-gate-card' : 'server-modal-card'" role="dialog" aria-modal="true" aria-labelledby="server-setup-title">
      <!-- Auto-discovery in progress (first launch) -->
      <template v-if="checking">
        <div class="gate-logo-tile">
          <img src="../assets/logo/MiroFish_logo_compressed.jpeg" alt="MiroFish" class="gate-logo" />
        </div>
        <div class="server-eyebrow">MIROFISH MOBILE / AUTO-DISCOVERY</div>
        <h1 id="server-setup-title" class="server-title">Looking for your MiroFish server…</h1>
        <p class="server-desc">
          Make sure the MiroFish desktop app is running on your PC and that this iPhone is on
          the same Wi-Fi (or Tailscale). This usually takes only a few seconds.
        </p>
        <div class="server-searching" role="status" aria-live="polite">
          <span class="server-spinner" aria-hidden="true"></span>
          <span>Searching {{ candidatesText }}…</span>
        </div>
      </template>

      <template v-else-if="mode === 'gate'">
        <div class="gate-logo-tile">
          <img src="../assets/logo/MiroFish_logo_compressed.jpeg" alt="MiroFish" class="gate-logo" />
        </div>
        <div class="server-eyebrow">MIROFISH MOBILE / CONNECT</div>
        <h1 id="server-setup-title" class="server-title">Connect to your MiroFish server</h1>
        <p class="server-desc">
          MiroFish's AI backend runs on your PC, Mac or Linux server. The app finds it
          automatically when both are on the same Wi-Fi. You can also enter the address by
          hand — the desktop app shows it under <strong>Settings → Mobile access</strong>
          (for example <code>http://192.168.1.20:5001</code>).
        </p>
      </template>

      <template v-else>
        <div class="modal-header">
          <div>
            <div class="server-eyebrow">SERVER CONNECTION</div>
            <h1 id="server-setup-title" class="server-title modal-title">MiroFish server</h1>
          </div>
          <button type="button" class="modal-close" aria-label="Close" @click="emit('close')">✕</button>
        </div>
        <p v-if="currentBase" class="server-current">
          Connected to <code>{{ currentBase }}</code>
        </p>
      </template>

      <template v-if="!checking">
        <form class="server-form" novalidate @submit.prevent="connect">
          <label for="mirofish-server-url" class="server-label">Server URL</label>
          <input
            id="mirofish-server-url"
            ref="inputEl"
            v-model.trim="url"
            class="server-input"
            type="url"
            inputmode="url"
            autocomplete="off"
            autocapitalize="off"
            autocorrect="off"
            spellcheck="false"
            placeholder="http://pcpersonal.local:5001"
            :disabled="busy"
          />
          <p v-if="error" class="server-error" role="alert">{{ error }}</p>
          <div class="server-actions">
            <button type="submit" class="server-primary" :disabled="busy">
              {{ busy ? busyLabel : mode === 'gate' ? 'Connect' : 'Save & reload' }}
            </button>
            <button
              v-if="mode === 'gate'"
              type="button"
              class="server-secondary"
              :disabled="busy"
              @click="autoDetect"
            >
              Auto-detect
            </button>
            <button
              v-if="mode === 'modal'"
              type="button"
              class="server-secondary"
              :disabled="busy"
              @click="emit('close')"
            >
              Cancel
            </button>
          </div>
          <button
            v-if="mode === 'modal'"
            type="button"
            class="server-link-btn"
            :disabled="busy"
            @click="autoDetect"
          >
            Find my server automatically
          </button>
        </form>

        <p v-if="mode === 'gate'" class="server-footnote">
          No server running yet? Install the MiroFish desktop app on your computer — it
          starts the backend for you — and turn on Mobile access in its Settings. You can
          change the server later from the server button inside the app.
        </p>
        <p v-else class="server-footnote">
          Use the address shown in the desktop app under Settings → Mobile access when you
          are on the same Wi-Fi, or a public HTTPS address if you expose MiroFish through a
          reverse proxy.
        </p>
      </template>
    </div>
  </div>
</template>

<script setup>
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import {
  applyAppViewport,
  applyFormViewport,
  discoverServer,
  getApiBase,
  getServerCandidates,
  normalizeServerUrl,
  setApiBase,
  testServer
} from '../utils/native'

const props = defineProps({
  // 'gate'  -> full-screen onboarding, shown when no server is configured
  // 'modal' -> settings dialog opened from inside the running app
  mode: { type: String, default: 'gate' }
})
const emit = defineEmits(['connected', 'close'])

const candidates = getServerCandidates()
const candidatesText = candidates
  .map((c) => c.replace(/^https?:\/\//, ''))
  .slice(0, 3)
  .join(', ')
const currentBase = getApiBase()
const url = ref(currentBase || '')
const busy = ref(false)
const busyLabel = ref('Testing connection…')
const checking = ref(false)
const error = ref('')
const inputEl = ref(null)

async function autoDetect() {
  if (busy.value) return
  error.value = ''
  const gate = props.mode === 'gate'
  if (gate) checking.value = true
  busy.value = true
  busyLabel.value = gate ? 'Searching…' : 'Searching…'
  const found = await discoverServer(3200)
  if (found) {
    setApiBase(found)
    emit('connected', found)
    // Reload into the app with the newly discovered server (and viewport).
    window.location.reload()
    return
  }
  checking.value = false
  busy.value = false
  busyLabel.value = 'Testing connection…'
  if (!url.value) url.value = candidates[0] || ''
  error.value =
    "No MiroFish server answered automatically. Make sure the desktop app is running on your PC and this iPhone is on the same Wi-Fi, then tap Auto-detect again — or enter the address shown in the desktop app under Settings → Mobile access."
  nextTick(() => {
    if (inputEl.value) inputEl.value.focus()
  })
}

async function connect() {
  error.value = ''
  let base
  try {
    base = normalizeServerUrl(url.value)
  } catch (e) {
    error.value = e.message
    return
  }
  busy.value = true
  busyLabel.value = 'Testing connection…'
  try {
    await testServer(base)
    setApiBase(base)
    emit('connected', base)
    // Re-bootstrap the app against the new server (and viewport).
    window.location.reload()
  } catch (e) {
    error.value = `${e.message}. Make sure MiroFish is running and reachable at ${base}.`
    busy.value = false
  }
}

onMounted(() => {
  // Use a phone-sized layout for the form itself.
  applyFormViewport()
  if (props.mode === 'gate' && !currentBase) {
    // First launch: find the PC's MiroFish server without asking the user.
    autoDetect()
  } else {
    nextTick(() => {
      if (inputEl.value && props.mode === 'gate') inputEl.value.focus()
    })
  }
})

onBeforeUnmount(() => {
  // Modal closed without reloading: restore the desktop-style app viewport.
  if (props.mode === 'modal') applyAppViewport()
})
</script>

<style scoped>
.server-gate {
  position: fixed;
  inset: 0;
  z-index: 9000;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px 20px calc(24px + env(safe-area-inset-bottom));
  background:
    radial-gradient(1200px 600px at 15% -10%, rgba(255, 69, 0, 0.28), transparent 60%),
    #000000;
  overflow-y: auto;
  font-family: 'Space Grotesk', 'Noto Sans SC', system-ui, sans-serif;
  -webkit-overflow-scrolling: touch;
}

.server-gate-card,
.server-modal-card {
  width: 100%;
  max-width: 420px;
  background: #0d0d0d;
  color: #ffffff;
  border: 1px solid #232323;
  border-radius: 18px;
  padding: 28px 24px 24px;
  box-shadow: 0 30px 80px rgba(0, 0, 0, 0.55);
}

.gate-logo-tile {
  background: #ffffff;
  border-radius: 12px;
  padding: 14px 12px;
  margin-bottom: 22px;
  display: flex;
  justify-content: center;
}

.gate-logo {
  display: block;
  width: 100%;
  max-width: 260px;
  height: auto;
}

.server-eyebrow {
  font-family: 'JetBrains Mono', ui-monospace, monospace;
  font-size: 11px;
  letter-spacing: 1.6px;
  color: #ff4500;
  margin-bottom: 10px;
}

.server-title {
  margin: 0 0 12px;
  font-size: 26px;
  line-height: 1.15;
  font-weight: 600;
  letter-spacing: -0.5px;
  color: #ffffff;
}

.modal-title {
  font-size: 22px;
  margin-bottom: 0;
}

.server-desc {
  margin: 0 0 22px;
  font-size: 15px;
  line-height: 1.6;
  color: #b5b5b5;
}

.server-desc strong {
  color: #e8e8e8;
  font-weight: 600;
}

.server-desc code,
.server-current code,
.server-footnote code {
  font-family: 'JetBrains Mono', ui-monospace, monospace;
  font-size: 0.88em;
  background: #1d1d1d;
  color: #ff7a45;
  border-radius: 5px;
  padding: 2px 6px;
  word-break: break-all;
}

.server-searching {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 14px;
  border-radius: 12px;
  background: #151515;
  border: 1px solid #262626;
  color: #cfcfcf;
  font-family: 'JetBrains Mono', ui-monospace, monospace;
  font-size: 12.5px;
  line-height: 1.55;
  word-break: break-word;
}

.server-spinner {
  flex: 0 0 18px;
  width: 18px;
  height: 18px;
  margin-top: 1px;
  border-radius: 50%;
  border: 2px solid #333333;
  border-top-color: #ff4500;
  animation: server-spin 0.8s linear infinite;
}

@keyframes server-spin {
  to {
    transform: rotate(360deg);
  }
}

.server-form {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.server-label {
  font-family: 'JetBrains Mono', ui-monospace, monospace;
  font-size: 11px;
  letter-spacing: 1.2px;
  text-transform: uppercase;
  color: #8f8f8f;
}

.server-input {
  width: 100%;
  box-sizing: border-box;
  height: 48px;
  padding: 0 14px;
  border-radius: 10px;
  border: 1px solid #333333;
  background: #161616;
  color: #ffffff;
  font-size: 16px;
  font-family: 'JetBrains Mono', ui-monospace, monospace;
  outline: none;
  transition: border-color 0.15s ease, box-shadow 0.15s ease;
  -webkit-appearance: none;
  appearance: none;
}

.server-input::placeholder {
  color: #5c5c5c;
}

.server-input:focus {
  border-color: #ff4500;
  box-shadow: 0 0 0 3px rgba(255, 69, 0, 0.22);
}

.server-error {
  margin: 0;
  font-size: 13px;
  line-height: 1.5;
  color: #ff8a65;
  word-break: break-word;
}

.server-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin-top: 8px;
}

.server-primary,
.server-secondary {
  height: 48px;
  border-radius: 10px;
  font-size: 15px;
  font-weight: 600;
  cursor: pointer;
  border: 1px solid transparent;
  transition: opacity 0.15s ease, background 0.15s ease;
  font-family: inherit;
}

.server-primary {
  flex: 1 1 160px;
  background: #ff4500;
  color: #ffffff;
}

.server-primary:disabled {
  opacity: 0.6;
  cursor: default;
}

.server-secondary {
  flex: 0 1 auto;
  padding: 0 16px;
  background: transparent;
  border-color: #3a3a3a;
  color: #d0d0d0;
}

.server-secondary:disabled {
  opacity: 0.5;
  cursor: default;
}

.server-link-btn {
  align-self: center;
  margin-top: 2px;
  padding: 6px 8px;
  background: none;
  border: none;
  color: #ff8a5c;
  font-size: 13px;
  font-family: inherit;
  cursor: pointer;
  text-decoration: underline;
  text-underline-offset: 3px;
}

.server-link-btn:disabled {
  opacity: 0.5;
  cursor: default;
}

.server-footnote {
  margin: 18px 0 0;
  font-size: 12.5px;
  line-height: 1.6;
  color: #7c7c7c;
}

.server-current {
  margin: 14px 0 16px;
  font-size: 13px;
  color: #9a9a9a;
}

.modal-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 4px;
}

.modal-close {
  width: 34px;
  height: 34px;
  flex: 0 0 34px;
  border-radius: 50%;
  border: 1px solid #333333;
  background: #161616;
  color: #cfcfcf;
  font-size: 14px;
  line-height: 1;
  cursor: pointer;
}

.server-modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: 9000;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
  background: rgba(0, 0, 0, 0.66);
  font-family: 'Space Grotesk', 'Noto Sans SC', system-ui, sans-serif;
}
</style>
