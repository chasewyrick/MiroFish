# Ask & Predict — live-web AI forecasts (no document needed)

The **Ask & Predict** page turns a plain question into a structured, probability-weighted
forecast. You only type a question — there is **no file upload, no report, no document
required**.

Open it from the home page: click **Ask AI · Predict** in the top navigation bar, or the
orange **“Ask a question — get a live forecast”** button in the hero.

## How to use it (3 steps)

1. Open the MiroFish desktop app (the backend runs locally on `http://127.0.0.1:5001`).
   On the home page click **Ask AI · Predict** (or go straight to
   `http://127.0.0.1:5001/predict`).
2. Type a question about what might happen next — or click one of the **Example questions**
   chips to fill it in. Press **Predict with live data** (or `Ctrl + Enter`).
3. Wait 1–3 minutes while the local AI model works. The page shows three live stages:
   `1 · Live web search` → `2 · Reading articles` → `3 · AI forecast`.

The forecast then opens at `/predict/<id>` and stays in **Recent predictions** so you can
revisit it later.

## Example questions you can type (no file needed)

| Question | What the forecast covers |
| --- | --- |
| Will the US-brokered Christmas ceasefire between Ukraine and Russia hold through New Year, and how will the conflict evolve over the next two weeks? | Scenarios for the truce holding / violations / collapse, actors, timeline, signals |
| How will the major winter storm affect holiday travel, and what will airlines and travelers do next? | Travel disruption outlook, airline/airport responses, timeline |
| What happens next after the latest AI chip export decision by the US government? | Policy escalation paths, company responses, market and diplomatic signals |
| Will oil prices rise or fall over the next month, and what will drive the move? | Directional call with probabilities, drivers, indicators to monitor |
| Who is most likely to win the upcoming election, and what will shape the final week? | Candidate/party probabilities, key factors, actor moves |
| How will the new tariff announcement affect a specific company or sector? | Earnings/trade scenarios, likely corporate responses, watch-list |
| Will the ceasefire / strike / negotiation in \<place\> hold, and what happens next? | Holds / partial / breaks scenarios with early-warning signals |
| What will customers, competitors and investors do after \<company\> announced \<event\>? | Stakeholder reactions, likely next moves, timeline |

Tips for good questions:

- Ask about something **time-bound** (“over the next two weeks”, “through New Year”) so the
  forecast can be specific.
- Name the actors or places you care about.
- One clear question works better than several unrelated ones.
- Questions in English work best with the bundled local model.

## What the forecast shows

- **Forecast card** — one-line headline, a direct 3–5 sentence answer, an overall
  **confidence** percentage and the time horizon.
- **Scenarios** — three outcomes (e.g. *holds / violations / collapses*), each with a
  probability bar, description and **early signals** (probabilities sum to 100%).
- **Key factors** — things pushing towards or against the outcome, tagged
  `supports` / `opposes` / `mixed` and `high` / `medium` / `low` impact.
- **Timeline** — what to expect in the next hours, days and weeks.
- **Signals to watch** — concrete observable indicators.
- **Actors & likely moves** — each stakeholder's stance and probable next action.
- **Risks & uncertainties** — what could falsify the forecast.
- **Live sources used** — the actual news articles the forecast was grounded on, with
  clickable links, publisher and date (for example the Dec 24, 2026 coverage of the
  Ukraine–Russia Christmas ceasefire).

Every stored prediction lives in `<data-dir>/predictions/` (for the desktop app:
`%APPDATA%\MiroFish\data\predictions\`) as a JSON file.

## How it works (open-source components)

```
question ──▶ DuckDuckGo live news search (ddgs)
         ──▶ top articles downloaded + readable text (trafilatura)
         ──▶ local LLM forecast in strict JSON (Ollama · qwen2.5 3B, 16k ctx)
         ──▶ stored + rendered with sources and timestamps
```

| Component | Open-source project | Role |
| --- | --- | --- |
| Web search | [`ddgs`](https://github.com/deedy5/ddgs) | Finds recent news and pages for the question |
| Article extraction | [`trafilatura`](https://github.com/adbar/trafilatura) | Downloads pages and extracts main text |
| Local LLM runtime | [Ollama](https://github.com/ollama/ollama) + [Qwen2.5-3B-Instruct](https://github.com/QwenLM/Qwen2.5) | Produces the structured forecast offline, unlimited |
| Backend | Flask (this repo, `backend/app/services/live_predictor.py`, `backend/app/api/live.py`) | Orchestrates search, extraction, LLM call, validation, storage |
| Frontend | Vue 3 (`frontend/src/views/PredictView.vue`) | Ask box, progress, forecast report, source list, history |

Model setup on this PC (already configured in `%APPDATA%\MiroFish\.env`):

```env
LLM_API_KEY=ollama
LLM_BASE_URL=http://127.0.0.1:11434/v1
LLM_MODEL_NAME=mirofish-llm
```

`mirofish-llm` is a local Ollama model built from `qwen2.5:3b` with a 16k context window:

```bash
ollama create mirofish-llm -f Modelfile   # FROM qwen2.5:3b ; PARAMETER num_ctx 16384
```

You can switch to any OpenAI-compatible provider in **Settings** (or `.env`) — e.g. a
hosted Qwen/OpenAI/Groq endpoint — and Ask & Predict will use it. A faster hosted model
shortens each forecast from ~2 minutes to a few seconds.

## HTTP API (for scripts and the mobile app)

All endpoints are available on the backend (`http://<pc-ip>:5001` on the LAN):

```bash
# Ask a question (no file) -> returns the full forecast record
curl -X POST http://127.0.0.1:5001/api/live/predict \
  -H "Content-Type: application/json" \
  -d '{"question":"Will the Christmas ceasefire between Ukraine and Russia hold through New Year?"}'

# Live sources only (no LLM)
curl -X POST http://127.0.0.1:5001/api/live/search \
  -H "Content-Type: application/json" \
  -d '{"question":"Ukraine Russia ceasefire"}'

# Recent predictions / one prediction
curl http://127.0.0.1:5001/api/live/predictions
curl http://127.0.0.1:5001/api/live/predictions/<prediction_id>
```

Response shape (`POST /api/live/predict`):

```json
{
  "success": true,
  "data": {
    "id": "pred_20261224_160627_85f887",
    "question": "...",
    "created_at": "2026-12-24T16:06:27Z",
    "elapsed_seconds": 132.2,
    "model": "mirofish-llm",
    "sources": [{"title": "...", "url": "...", "source": "The Independent", "date": "...", "excerpt": "..."}],
    "prediction": {
      "headline": "Christmas Ceasefire Likely to Hold Through New Year, but Violations Possible",
      "short_answer": "...",
      "confidence": 75,
      "time_horizon": "Next 2 weeks",
      "scenarios": [{"name": "Ceasefire Holds", "probability": 60, "description": "...", "signals": ["..."]}],
      "key_factors": [{"factor": "...", "direction": "supports", "impact": "high", "detail": "..."}],
      "actors": [{"actor": "...", "stance": "...", "likely_action": "..."}],
      "timeline": [{"window": "next 24-48 hours", "expected": "..."}],
      "indicators": ["..."],
      "risks": ["..."]
    }
  }
}
```

## Using it on the iPhone

The iOS app bundles the same web UI. Open the app (auto-connects to this PC), tap
**Ask AI · Predict** in the top bar, type your question and wait — the phone is just the
display; all research and AI run on the PC's backend.

## Notes & limitations

- The bundled local model is **Qwen2.5 3B** running on this PC's CPU/GPU (about
  10–13 tokens/sec). A forecast typically takes **1–3 minutes**; hosting a larger model
  via any OpenAI-compatible API is faster and more accurate and requires only changing the
  Settings values.
- Search results depend on DuckDuckGo availability; if no sources come back the forecast
  still runs from general knowledge with a visible warning and lower confidence.
- Forecasts are probabilistic estimates grounded in live reporting at generation time —
  not guarantees. Check the linked sources for anything important.
- The original full MiroFish multi-agent simulation flow (upload a seed document → build a
  Zep graph → run OASIS agents → generate a report) is still available below this feature on
  the home page.
