<template>
  <div class="predict-page">
    <nav class="predict-nav">
      <router-link to="/" class="brand">MIROFISH <span class="brand-sub">/ ASK &amp; PREDICT</span></router-link>
      <div class="nav-right">
        <span class="nav-tag">live web + local AI</span>
        <router-link to="/" class="nav-home">← Home</router-link>
      </div>
    </nav>

    <main class="predict-main">
      <!-- Ask panel -->
      <section v-if="!record && !loadingResult" class="ask-hero">
        <div class="eyebrow">NO DOCUMENT NEEDED · JUST TYPE A QUESTION</div>
        <h1 class="hero-title">Ask a question.<br /><span class="accent">Get a forecast.</span></h1>
        <p class="lede">
          Type any question about what may happen next. MiroFish searches the live web, reads the
          newest reporting, and asks its AI to return a calibrated forecast — most-likely outcome,
          scenarios with probabilities, key actors, timeline and signals to watch.
        </p>

        <form class="ask-form" @submit.prevent="submit">
          <textarea
            v-model="question"
            class="ask-input"
            rows="3"
            maxlength="600"
            :disabled="loadingResult"
            placeholder="e.g. Will the US-brokered Christmas ceasefire between Ukraine and Russia hold through New Year?"
            @keydown.ctrl.enter.prevent="submit"
            @keydown.meta.enter.prevent="submit"
          ></textarea>
          <div class="ask-actions">
            <span class="char-count">{{ question.length }}/600 · Ctrl + Enter</span>
            <button type="submit" class="predict-btn" :disabled="!canSubmit">
              Predict with live data <span class="btn-arrow">→</span>
            </button>
          </div>
        </form>

        <p v-if="error" class="error-box" role="alert">{{ error }}</p>

        <div class="examples">
          <div class="block-title">Example questions <span>click to try</span></div>
          <div class="example-list">
            <button
              v-for="ex in examples"
              :key="ex"
              type="button"
              class="example-chip"
              :disabled="loadingResult"
              @click="useExample(ex)"
            >
              “{{ ex }}”
            </button>
          </div>
        </div>

        <div v-if="history.length" class="history">
          <div class="block-title">Recent predictions <span>{{ history.length }}</span></div>
          <div class="history-list">
            <router-link
              v-for="h in history"
              :key="h.id"
              :to="{ name: 'Prediction', params: { predictionId: h.id } }"
              class="history-item"
            >
              <div class="history-q">{{ h.question }}</div>
              <div class="history-meta">
                {{ formatDate(h.created_at) }}
                <template v-if="h.prediction"> · {{ h.prediction.confidence }}% confidence</template>
              </div>
            </router-link>
          </div>
        </div>

        <div class="how">
          <div class="how-step">
            <span class="how-num">01</span>
            <b>Search</b>
            <p>Queries the live web for the newest news and pages about your question.</p>
          </div>
          <div class="how-step">
            <span class="how-num">02</span>
            <b>Read</b>
            <p>Downloads the top articles and extracts their readable text.</p>
          </div>
          <div class="how-step">
            <span class="how-num">03</span>
            <b>Forecast</b>
            <p>The AI model builds grounded scenarios, probabilities and signals from those sources.</p>
          </div>
        </div>
      </section>

      <!-- Loading -->
      <section v-if="loadingResult" class="loading-panel">
        <div class="spinner" aria-hidden="true"></div>
        <h2>Working on your forecast…</h2>
        <p class="loading-stage">{{ stageText }}</p>
        <div class="stage-steps">
          <span :class="{ active: stage >= 0 }">1 · Live web search</span>
          <span :class="{ active: stage >= 1 }">2 · Reading articles</span>
          <span :class="{ active: stage >= 2 }">3 · AI forecast</span>
        </div>
        <p class="loading-note">
          On this PC the local AI model can take 1–3 minutes. Keep this window open — you can ask
          another question once it finishes.
        </p>
      </section>

      <!-- Result -->
      <section v-if="record && pr && !loadingResult" class="result">
        <button type="button" class="back-link" @click="askAnother">← Ask another question</button>

        <div class="result-q">{{ record.question }}</div>
        <div class="result-sub">
          <span>{{ formatDate(record.created_at) }}</span>
          <span>·</span>
          <span>{{ record.sources.length }} live sources</span>
          <span>·</span>
          <span>{{ record.model || 'local AI' }}</span>
          <span v-if="record.elapsed_seconds">· {{ Math.round(record.elapsed_seconds) }}s</span>
        </div>

        <div class="forecast-card">
          <div class="fc-left">
            <div class="fc-eyebrow">FORECAST</div>
            <h1 class="fc-headline">{{ pr.headline }}</h1>
            <p class="fc-answer">{{ pr.short_answer }}</p>
          </div>
          <div class="fc-confidence">
            <div class="ring" :style="ringStyle"><span>{{ pr.confidence }}%</span></div>
            <div class="ring-label">Confidence</div>
            <div v-if="pr.time_horizon" class="ring-horizon">{{ pr.time_horizon }}</div>
          </div>
        </div>

        <div v-if="record.warning" class="warning-box">{{ record.warning }}</div>

        <h2 class="section-h">Scenarios <span>probability</span></h2>
        <div class="scenario-list">
          <div v-for="(s, i) in pr.scenarios" :key="i" class="scenario-card">
            <div class="scn-head">
              <span class="scn-name">{{ s.name }}</span>
              <span class="scn-prob">{{ s.probability }}%</span>
            </div>
            <div class="bar"><div class="bar-fill" :style="{ width: s.probability + '%' }"></div></div>
            <p class="scn-desc">{{ s.description }}</p>
            <div v-if="s.signals && s.signals.length" class="scn-signals">
              <span class="signals-label">Early signals:</span>
              <span v-for="(sig, j) in s.signals" :key="j" class="signal">{{ sig }}</span>
            </div>
          </div>
        </div>

        <div class="two-col">
          <div>
            <h2 class="section-h">Key factors</h2>
            <div class="factor-list">
              <div v-for="(f, i) in pr.key_factors" :key="i" class="factor">
                <div class="factor-top">
                  <span class="factor-name">{{ f.factor }}</span>
                  <span class="chip" :class="'dir-' + f.direction">{{ f.direction }}</span>
                  <span class="chip impact" :class="'impact-' + f.impact">{{ f.impact }}</span>
                </div>
                <p class="factor-detail">{{ f.detail }}</p>
              </div>
            </div>
          </div>
          <div>
            <h2 class="section-h">Timeline</h2>
            <div class="timeline">
              <div v-for="(t, i) in pr.timeline" :key="i" class="timeline-item">
                <div class="timeline-window">{{ t.window }}</div>
                <div class="timeline-expected">{{ t.expected }}</div>
              </div>
            </div>
            <h2 class="section-h spaced">Signals to watch</h2>
            <ul class="bullet-list">
              <li v-for="(ind, i) in pr.indicators" :key="i">{{ ind }}</li>
            </ul>
          </div>
        </div>

        <template v-if="pr.actors && pr.actors.length">
          <h2 class="section-h">Actors &amp; likely moves</h2>
          <div class="actor-grid">
            <div v-for="(a, i) in pr.actors" :key="i" class="actor-card">
              <div class="actor-name">{{ a.actor }}</div>
              <div class="actor-row"><span>Stance</span>{{ a.stance }}</div>
              <div class="actor-row"><span>Likely next</span>{{ a.likely_action }}</div>
            </div>
          </div>
        </template>

        <template v-if="pr.risks && pr.risks.length">
          <h2 class="section-h">Risks &amp; uncertainties</h2>
          <ul class="bullet-list risk-list">
            <li v-for="(r, i) in pr.risks" :key="i">{{ r }}</li>
          </ul>
        </template>

        <h2 class="section-h">Live sources used <span>{{ record.sources.length }}</span></h2>
        <ol class="source-list">
          <li v-for="(src, i) in record.sources" :key="i" class="source-item">
            <div class="source-title">
              <a :href="src.url" target="_blank" rel="noopener noreferrer">{{ src.title || src.url }}</a>
            </div>
            <div class="source-meta">{{ src.source }}<template v-if="src.date"> · {{ src.date }}</template></div>
            <p v-if="src.excerpt" class="source-excerpt">{{ src.excerpt }}</p>
          </li>
        </ol>

        <p class="disclaimer">
          Forecasts are probabilistic estimates based on live reporting at the time of generation —
          not guarantees. Always verify critical information.
        </p>
      </section>
    </main>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { getPrediction, listPredictions, predictLive } from '../api/live'

const props = defineProps({
  predictionId: { type: String, default: '' }
})

const router = useRouter()

const EXAMPLES = [
  'Will the US-brokered Christmas ceasefire between Ukraine and Russia hold through New Year, and how will the conflict evolve over the next two weeks?',
  'How will the major winter storm affect holiday travel and what will airlines and travelers do next?',
  'What happens next after the latest AI chip export decision by the US government?',
  'Will oil prices rise or fall over the next month, and what will drive the move?'
]
const STAGES = [
  'Searching the live web for recent news about your question…',
  'Reading and extracting the most relevant articles…',
  'Local AI model is building scenarios, probabilities and signals…'
]

const examples = EXAMPLES
const question = ref('')
const loadingResult = ref(false)
const error = ref('')
const record = ref(null)
const history = ref([])
const stage = ref(0)

let stageTimer = null

const pr = computed(() => (record.value && record.value.prediction) || null)
const canSubmit = computed(() => question.value.trim().length >= 6 && !loadingResult.value)
const stageText = computed(() => STAGES[Math.min(stage.value, STAGES.length - 1)])
const ringStyle = computed(() => ({ '--p': `${Math.max(0, Math.min(100, pr.value ? pr.value.confidence : 0))}%` }))

function formatDate(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return String(iso)
  return d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}

async function loadHistory() {
  try {
    const res = await listPredictions(12)
    history.value = (res && res.data) || []
  } catch (e) {
    history.value = []
  }
}

async function loadPrediction(id) {
  error.value = ''
  try {
    const res = await getPrediction(id)
    record.value = res.data
  } catch (e) {
    record.value = null
    error.value = `Could not load that prediction: ${e?.message || e}`
  }
}

function useExample(ex) {
  question.value = ex
}

function askAnother() {
  record.value = null
  error.value = ''
  question.value = ''
  loadHistory()
  router.push({ name: 'Predict' })
}

async function submit() {
  if (!canSubmit.value) return
  error.value = ''
  record.value = null
  loadingResult.value = true
  stage.value = 0
  stageTimer = setInterval(() => {
    stage.value = Math.min(stage.value + 1, STAGES.length - 1)
  }, 12000)
  try {
    const res = await predictLive(question.value.trim())
    record.value = res.data
    if (record.value && record.value.id) {
      router.replace({ name: 'Prediction', params: { predictionId: record.value.id } })
    }
    loadHistory()
  } catch (e) {
    error.value = e?.response?.data?.error || e?.message || 'Prediction failed. Please try again.'
  } finally {
    loadingResult.value = false
    if (stageTimer) {
      clearInterval(stageTimer)
      stageTimer = null
    }
  }
}

watch(
  () => props.predictionId,
  (id) => {
    if (id) {
      if (!record.value || record.value.id !== id) loadPrediction(id)
    } else if (!loadingResult.value) {
      record.value = null
    }
  }
)

onMounted(() => {
  loadHistory()
  if (props.predictionId) loadPrediction(props.predictionId)
})

onBeforeUnmount(() => {
  if (stageTimer) clearInterval(stageTimer)
})
</script>

<style scoped>
.predict-page {
  --orange: #ff4500;
  --black: #000000;
  --gray: #666666;
  --border: #e5e5e5;
  --bg: #ffffff;
  --panel: #fafafa;
  --font-mono: 'JetBrains Mono', ui-monospace, monospace;
  --font-sans: 'Space Grotesk', 'Noto Sans SC', system-ui, sans-serif;
  min-height: 100vh;
  background: var(--bg);
  color: var(--black);
  font-family: var(--font-sans);
}

.predict-nav {
  height: 62px;
  background: var(--black);
  color: #fff;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 32px;
  gap: 16px;
}

.brand {
  color: #fff;
  text-decoration: none;
  font-family: var(--font-mono);
  font-weight: 800;
  letter-spacing: 1px;
  font-size: 1.05rem;
  white-space: nowrap;
}

.brand-sub {
  color: var(--orange);
  font-weight: 600;
  font-size: 0.82rem;
  letter-spacing: 0.4px;
}

.nav-right {
  display: flex;
  align-items: center;
  gap: 18px;
}

.nav-tag {
  font-family: var(--font-mono);
  font-size: 0.72rem;
  color: #9a9a9a;
  text-transform: uppercase;
  letter-spacing: 0.8px;
}

.nav-home {
  color: #fff;
  text-decoration: none;
  font-family: var(--font-mono);
  font-size: 0.85rem;
  border: 1px solid #333;
  padding: 7px 12px;
  border-radius: 4px;
  white-space: nowrap;
}

.nav-home:hover {
  border-color: var(--orange);
  color: var(--orange);
}

.predict-main {
  max-width: 1040px;
  margin: 0 auto;
  padding: 46px 24px 80px;
}

.ask-hero .eyebrow {
  font-family: var(--font-mono);
  font-size: 0.75rem;
  letter-spacing: 1.6px;
  color: var(--orange);
  margin-bottom: 16px;
}

.hero-title {
  font-size: clamp(2.1rem, 5vw, 3.4rem);
  line-height: 1.08;
  letter-spacing: -1.5px;
  font-weight: 600;
  margin: 0 0 18px;
}

.accent {
  color: var(--orange);
}

.lede {
  color: var(--gray);
  font-size: 1.03rem;
  line-height: 1.65;
  max-width: 760px;
  margin: 0 0 28px;
}

.ask-form {
  border: 1px solid var(--border);
  border-radius: 14px;
  padding: 14px;
  background: var(--panel);
  margin-bottom: 12px;
}

.ask-input {
  width: 100%;
  box-sizing: border-box;
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 14px 16px;
  font-family: var(--font-sans);
  font-size: 1.02rem;
  line-height: 1.5;
  resize: vertical;
  min-height: 96px;
  background: #fff;
  color: var(--black);
  outline: none;
}

.ask-input:focus {
  border-color: var(--orange);
  box-shadow: 0 0 0 3px rgba(255, 69, 0, 0.12);
}

.ask-actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  margin-top: 12px;
  flex-wrap: wrap;
}

.char-count {
  font-family: var(--font-mono);
  font-size: 0.72rem;
  color: #9a9a9a;
}

.predict-btn {
  background: var(--orange);
  color: #fff;
  border: none;
  border-radius: 8px;
  padding: 12px 20px;
  font-size: 0.98rem;
  font-weight: 600;
  cursor: pointer;
  font-family: var(--font-sans);
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.predict-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.btn-arrow {
  font-family: var(--font-mono);
}

.error-box,
.warning-box {
  border: 1px solid #ffb4a2;
  background: #fff4f1;
  color: #a5330c;
  border-radius: 10px;
  padding: 12px 14px;
  font-size: 0.9rem;
  line-height: 1.5;
  margin: 12px 0;
}

.warning-box {
  border-color: #ffd8a8;
  background: #fff9ef;
  color: #8a5300;
}

.block-title {
  font-family: var(--font-mono);
  font-size: 0.76rem;
  letter-spacing: 1.2px;
  text-transform: uppercase;
  color: #777;
  margin: 28px 0 10px;
}

.block-title span {
  color: #aaa;
  margin-left: 6px;
  letter-spacing: 0.4px;
  text-transform: none;
}

.example-list {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}

.example-chip {
  text-align: left;
  border: 1px solid var(--border);
  background: #fff;
  border-radius: 10px;
  padding: 10px 13px;
  font-family: var(--font-sans);
  font-size: 0.87rem;
  line-height: 1.45;
  color: #222;
  cursor: pointer;
  max-width: 100%;
  transition: border-color 0.15s, background 0.15s;
}

.example-chip:hover:not(:disabled) {
  border-color: var(--orange);
  background: #fff8f5;
}

.example-chip:disabled {
  opacity: 0.5;
  cursor: default;
}

.history-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.history-item {
  display: block;
  text-decoration: none;
  color: inherit;
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 12px 14px;
  background: #fff;
}

.history-item:hover {
  border-color: var(--orange);
}

.history-q {
  font-size: 0.93rem;
  line-height: 1.4;
  margin-bottom: 4px;
}

.history-meta {
  font-family: var(--font-mono);
  font-size: 0.7rem;
  color: #999;
}

.how {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 14px;
  margin-top: 38px;
}

.how-step {
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 16px;
  background: #fff;
}

.how-num {
  font-family: var(--font-mono);
  font-size: 0.72rem;
  color: var(--orange);
  display: block;
  margin-bottom: 6px;
}

.how-step b {
  font-size: 0.95rem;
}

.how-step p {
  margin: 6px 0 0;
  color: var(--gray);
  font-size: 0.85rem;
  line-height: 1.5;
}

/* Loading */
.loading-panel {
  border: 1px solid var(--border);
  border-radius: 16px;
  padding: 46px 28px;
  text-align: center;
  background: var(--panel);
  margin-top: 20px;
}

.spinner {
  width: 40px;
  height: 40px;
  border-radius: 50%;
  border: 3px solid #e5e5e5;
  border-top-color: var(--orange);
  margin: 0 auto 18px;
  animation: spin 0.9s linear infinite;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

.loading-panel h2 {
  font-size: 1.4rem;
  font-weight: 600;
  margin: 0 0 10px;
}

.loading-stage {
  font-family: var(--font-mono);
  font-size: 0.86rem;
  color: var(--orange);
  margin: 0 0 18px;
}

.stage-steps {
  display: flex;
  justify-content: center;
  flex-wrap: wrap;
  gap: 10px;
  margin-bottom: 16px;
}

.stage-steps span {
  font-family: var(--font-mono);
  font-size: 0.72rem;
  border: 1px solid var(--border);
  border-radius: 999px;
  padding: 6px 12px;
  color: #999;
  background: #fff;
}

.stage-steps span.active {
  border-color: var(--orange);
  color: var(--orange);
}

.loading-note {
  color: #8a8a8a;
  font-size: 0.84rem;
  max-width: 520px;
  margin: 0 auto;
  line-height: 1.55;
}

/* Result */
.back-link {
  background: none;
  border: 1px solid var(--border);
  border-radius: 999px;
  padding: 7px 13px;
  font-family: var(--font-mono);
  font-size: 0.76rem;
  cursor: pointer;
  color: #333;
  margin-bottom: 22px;
}

.back-link:hover {
  border-color: var(--orange);
  color: var(--orange);
}

.result-q {
  font-size: clamp(1.35rem, 3vw, 2rem);
  font-weight: 600;
  line-height: 1.25;
  letter-spacing: -0.4px;
  margin-bottom: 8px;
}

.result-sub {
  font-family: var(--font-mono);
  font-size: 0.72rem;
  color: #999;
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 22px;
}

.forecast-card {
  display: flex;
  gap: 26px;
  align-items: flex-start;
  border: 1px solid var(--border);
  border-top: 4px solid var(--orange);
  border-radius: 14px;
  padding: 24px;
  background: var(--panel);
}

.fc-left {
  flex: 1;
  min-width: 0;
}

.fc-eyebrow {
  font-family: var(--font-mono);
  font-size: 0.7rem;
  letter-spacing: 1.5px;
  color: var(--orange);
  margin-bottom: 8px;
}

.fc-headline {
  margin: 0 0 10px;
  font-size: clamp(1.3rem, 2.6vw, 1.75rem);
  line-height: 1.25;
  font-weight: 600;
  letter-spacing: -0.4px;
}

.fc-answer {
  margin: 0;
  color: #333;
  font-size: 0.98rem;
  line-height: 1.6;
  white-space: pre-wrap;
}

.fc-confidence {
  flex: 0 0 118px;
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
}

.ring {
  width: 94px;
  height: 94px;
  border-radius: 50%;
  background: conic-gradient(var(--orange) var(--p), #e8e8e8 0);
  display: flex;
  align-items: center;
  justify-content: center;
  margin-bottom: 8px;
}

.ring span {
  width: 76px;
  height: 76px;
  border-radius: 50%;
  background: #fff;
  display: flex;
  align-items: center;
  justify-content: center;
  font-family: var(--font-mono);
  font-weight: 700;
  font-size: 1.25rem;
  color: var(--black);
}

.ring-label {
  font-family: var(--font-mono);
  font-size: 0.68rem;
  letter-spacing: 1px;
  text-transform: uppercase;
  color: #888;
}

.ring-horizon {
  margin-top: 4px;
  font-size: 0.76rem;
  color: #555;
  line-height: 1.3;
}

.section-h {
  font-family: var(--font-mono);
  font-size: 0.78rem;
  letter-spacing: 1.3px;
  text-transform: uppercase;
  color: #333;
  margin: 34px 0 12px;
  padding-bottom: 8px;
  border-bottom: 1px solid var(--border);
}

.section-h span {
  color: #aaa;
  margin-left: 8px;
  letter-spacing: 0.3px;
  text-transform: none;
}

.section-h.spaced {
  margin-top: 28px;
}

.scenario-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.scenario-card {
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 16px 18px;
  background: #fff;
}

.scn-head {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  align-items: baseline;
  margin-bottom: 8px;
}

.scn-name {
  font-weight: 600;
  font-size: 1rem;
}

.scn-prob {
  font-family: var(--font-mono);
  font-weight: 700;
  color: var(--orange);
}

.bar {
  height: 8px;
  background: #efefef;
  border-radius: 99px;
  overflow: hidden;
  margin-bottom: 10px;
}

.bar-fill {
  height: 100%;
  background: linear-gradient(90deg, #ff4500, #ff8a5c);
  border-radius: 99px;
}

.scn-desc {
  margin: 0 0 8px;
  font-size: 0.92rem;
  line-height: 1.55;
  color: #333;
}

.scn-signals {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
}

.signals-label {
  font-family: var(--font-mono);
  font-size: 0.68rem;
  text-transform: uppercase;
  letter-spacing: 0.8px;
  color: #999;
}

.signal {
  font-size: 0.8rem;
  background: #f4f4f4;
  border: 1px solid var(--border);
  border-radius: 6px;
  padding: 3px 8px;
  color: #444;
}

.two-col {
  display: grid;
  grid-template-columns: minmax(0, 1.35fr) minmax(0, 1fr);
  gap: 26px;
}

.factor-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.factor {
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 12px 14px;
  background: #fff;
}

.factor-top {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  margin-bottom: 5px;
}

.factor-name {
  font-weight: 600;
  font-size: 0.93rem;
}

.chip {
  font-family: var(--font-mono);
  font-size: 0.66rem;
  text-transform: uppercase;
  letter-spacing: 0.6px;
  border-radius: 4px;
  padding: 2px 7px;
  border: 1px solid var(--border);
  color: #555;
  background: #f6f6f6;
}

.dir-supports {
  color: #0f7a3d;
  border-color: #b7e4c7;
  background: #f0fbf4;
}

.dir-opposes {
  color: #b42318;
  border-color: #ffc9c2;
  background: #fff5f3;
}

.dir-mixed {
  color: #8a5300;
  border-color: #ffe0a3;
  background: #fffaf0;
}

.impact-high {
  color: #b42318;
  border-color: #ffc9c2;
  background: #fff5f3;
}

.impact-low {
  color: #666;
}

.factor-detail {
  margin: 0;
  font-size: 0.87rem;
  color: #555;
  line-height: 1.5;
}

.timeline {
  border-left: 2px solid var(--orange);
  padding-left: 16px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.timeline-window {
  font-family: var(--font-mono);
  font-size: 0.74rem;
  color: var(--orange);
  margin-bottom: 2px;
}

.timeline-expected {
  font-size: 0.9rem;
  line-height: 1.5;
  color: #333;
}

.bullet-list {
  margin: 0;
  padding-left: 20px;
  color: #333;
  font-size: 0.9rem;
  line-height: 1.55;
}

.bullet-list li {
  margin-bottom: 6px;
}

.risk-list li::marker {
  color: var(--orange);
}

.actor-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
  gap: 12px;
}

.actor-card {
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 14px;
  background: #fff;
}

.actor-name {
  font-weight: 600;
  font-size: 0.95rem;
  margin-bottom: 8px;
}

.actor-row {
  font-size: 0.85rem;
  line-height: 1.5;
  color: #333;
  margin-bottom: 6px;
}

.actor-row span {
  display: block;
  font-family: var(--font-mono);
  font-size: 0.66rem;
  letter-spacing: 0.8px;
  text-transform: uppercase;
  color: #999;
}

.source-list {
  margin: 0;
  padding-left: 22px;
}

.source-item {
  margin-bottom: 14px;
}

.source-title a {
  color: var(--black);
  font-weight: 600;
  font-size: 0.93rem;
  text-decoration: none;
  border-bottom: 1px solid #ddd;
}

.source-title a:hover {
  color: var(--orange);
  border-color: var(--orange);
}

.source-meta {
  font-family: var(--font-mono);
  font-size: 0.7rem;
  color: #999;
  margin: 3px 0;
}

.source-excerpt {
  margin: 0;
  color: #666;
  font-size: 0.85rem;
  line-height: 1.5;
}

.disclaimer {
  margin-top: 28px;
  padding-top: 14px;
  border-top: 1px solid var(--border);
  font-size: 0.78rem;
  color: #999;
  line-height: 1.5;
}

@media (max-width: 760px) {
  .predict-nav {
    padding: 0 16px;
  }
  .nav-tag {
    display: none;
  }
  .predict-main {
    padding: 28px 16px 60px;
  }
  .how {
    grid-template-columns: 1fr;
  }
  .forecast-card {
    flex-direction: column;
  }
  .fc-confidence {
    flex-direction: row;
    gap: 12px;
    align-items: center;
    text-align: left;
  }
  .ring {
    margin-bottom: 0;
  }
  .two-col {
    grid-template-columns: 1fr;
    gap: 0;
  }
}
</style>
