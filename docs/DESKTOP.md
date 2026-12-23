# MiroFish Desktop (PC app)

MiroFish Desktop turns the MiroFish web app into a native desktop application. It is an
[Electron](https://www.electronjs.org/) shell that ships the built frontend (`frontend/dist`)
and runs the Flask backend (`backend/`) locally, serving both from the same origin on
`http://127.0.0.1:<port>`.

On Windows the packaged app bundles a self-contained Python runtime, so end users only need
to run the installer — no Python, Node.js or Docker required.

- **English UI**: the web interface, the settings window and the onboarding screens for the
  iOS app are in English (see [English language](#english-language)).
- **No terminal needed**: enter your API keys in the Settings window on first launch.
- **Mobile-ready**: one checkbox in Settings enables LAN access so the iOS app can connect
  to the backend running inside the desktop app (port `5001`).

---

## 1. Install and use (Windows build)

Build artifacts (produced by `npm run dist`, see [Packaging](#4-packaging-the-installer)):

| Artifact | Description |
| --- | --- |
| `desktop/dist/MiroFish-0.1.0-setup.exe` | Installer (per-user install, Start Menu / desktop shortcuts) |
| `desktop/dist/MiroFish-0.1.0-portable.exe` | Portable single executable, nothing to install |
| `desktop/dist/win-unpacked/MiroFish.exe` | Unpacked app folder (same contents as installed app) |

The builds are currently unsigned, so Windows SmartScreen may warn the first time ("More
info" → "Run anyway").

### First launch

1. The **MiroFish Settings** window opens (nothing is running yet).
2. Fill in:
   - **LLM API Key**, **Base URL**, **Model name** — any OpenAI-compatible Chat Completions
     API works. Defaults: Alibaba Cloud Bailian (DashScope) with `qwen-plus`.
   - **Zep Cloud API Key** — from <https://app.getzep.com/>.
   - Optional: a faster "boost" LLM used for agent-profile generation.
3. Click **Save & Start MiroFish**. The app starts the backend and opens the main window.

### Where your data lives

Everything user-specific is stored under `%APPDATA%\MiroFish` (macOS/Linux: Electron's
`userData` directory for "MiroFish"):

| Path | Purpose |
| --- | --- |
| `.env` | API keys and options (written by the Settings window; plain text, keep private) |
| `data/uploads/` | Uploaded documents, graphs, simulation data and reports |
| `data/logs/` | Backend log files (per day) |
| `logs/backend.log` | Captured stdout/stderr of the backend process |

Menu **File → Settings…** (`Ctrl+,`) reopens Settings at any time; saving restarts the
backend and reloads the window. **File → Open Logs Folder** and **Open Data Folder** help
with troubleshooting.

### Settings reference (`.env`)

| Key | Required | Notes |
| --- | --- | --- |
| `LLM_API_KEY` | yes | LLM provider key |
| `LLM_BASE_URL` | yes | OpenAI-compatible base URL, default `https://dashscope.aliyuncs.com/compatible-mode/v1` |
| `LLM_MODEL_NAME` | yes | default `qwen-plus` |
| `ZEP_API_KEY` | yes | Zep Cloud API key |
| `LLM_BOOST_API_KEY` / `LLM_BOOST_BASE_URL` / `LLM_BOOST_MODEL_NAME` | no | secondary faster model |
| `MIROFISH_LAN_MODE` | no | `1` = also listen on `0.0.0.0:5001` for the iOS app; empty = loopback only |

### Mobile access (for the iOS app)

In **Settings → Mobile access (iOS app)** tick **Allow connections from my local network**
and save. The box shows the URL(s) to enter in the iOS app, for example
`http://192.168.1.20:5001`. While enabled:

- the backend listens on port `5001` on all network interfaces (instead of a random
  loopback-only port);
- Windows Firewall may ask you to allow Python network access — allow it for private
  networks;
- anyone on the same network can open the app at that URL, so only enable it on networks
  you trust.

The desktop window itself still opens `http://127.0.0.1:5001`. Turn the option off when
you don't need it.

---

## 2. Run from source (development)

### Prerequisites

| Tool | Version | Notes |
| --- | --- | --- |
| Node.js | 20+ (22/24 recommended) | runs Vite, Electron and Capacitor |
| Python | 3.11 or 3.12 | backend runtime |
| (optional) `uv` | latest | for the full `uv sync` backend environment |

### Steps

```powershell
# from the repository root
cd desktop
npm install

# 1) Backend dependencies (core API only - quick)
cd ..\backend
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-desktop.txt
cd ..\desktop

# 2) Build the frontend (only needed if frontend/ has no dist yet)
npm run build:web

# 3) Start the desktop app
npm start
```

Or from the repository root: `npm run desktop:setup` then `npm run desktop`.

What happens on start (`desktop/electron/main.cjs`):

1. Reads `%APPDATA%\MiroFish\.env`; if keys are missing, shows the Settings window first.
2. Picks a Python interpreter, in this order:
   1. `MIROFISH_BACKEND_PYTHON` environment variable,
   2. `desktop/resources/backend-runtime/python.exe` (the bundled runtime, if prepared),
   3. `backend/.venv` (missing → falls back to `python` on `PATH`),
   4. packaged builds require the bundled runtime.
3. Finds a free loopback port (or uses `0.0.0.0:5001` in Mobile access mode), spawns
   `python -u run.py` with `FLASK_DEBUG=0`, `MIROFISH_DATA_DIR=<userData>/data`,
   `MIROFISH_ENV_FILE=<userData>/.env`, `MIROFISH_FRONTEND_DIR=<frontend dist>`.
4. Waits for `GET /health` → `{"status":"ok"}` and then opens the window on the app URL.
5. On exit the backend process tree is terminated (`taskkill /T /F` on Windows).

To use the bundled runtime during development even if a venv exists, build it once with
`npm run prepare:runtime` (Windows x64) and start normally. Force the venv with
`MIROFISH_USE_VENV=1`.

### Useful scripts

| Command (in `desktop/`) | What it does |
| --- | --- |
| `npm start` | Run the app in development (unpacked sources) |
| `npm run build:web` | `npm install` (if needed) + `npm run build` in `frontend/` |
| `npm run prepare:backend` | Copy backend sources to `desktop/resources/backend` |
| `npm run prepare:runtime` | Create `desktop/resources/backend-runtime` (Windows x64) |
| `npm run prepack:app` | All three of the above |
| `npm run pack` | prepack + electron-builder `--dir` → `desktop/dist/win-unpacked` |
| `npm run dist` | prepack + electron-builder → NSIS installer + portable exe |
| `npm run dist:mac` / `dist:linux` | electron-builder for macOS / Linux |

### Automated checks

```powershell
# in desktop/ ; MIROFISH_USER_DATA points user data at a throwaway folder
$env:MIROFISH_USER_DATA = "$env:TEMP\mirofish-smoke"
# create the folder and a .env with test keys, then:
.\node_modules\electron\dist\electron.exe . --smoke-test
# → SMOKE_TEST_RESULT {"title":"MiroFish - Predict Anything",...,"homeRendered":true,"health":{"status":"ok"}}

.\node_modules\electron\dist\electron.exe . --smoke-settings
# → SETTINGS_SMOKE_RESULT {..."fieldsPresent":true,...}

# add --capture=shot.png to --smoke-test to save a screenshot of the home page
```

The same flags work on the packaged executable:
`desktop\dist\win-unpacked\MiroFish.exe --smoke-test`.

---

## 3. Bundled Python runtime (Windows x64)

`desktop/scripts/prepare-runtime.mjs` builds a relocatable runtime in
`desktop/resources/backend-runtime/`:

1. Downloads the official embeddable Python distribution
   (`python-3.12.10-embed-amd64.zip`) into `desktop/.cache/`.
2. Extracts it and rewrites `python312._pth` to include `Lib/site-packages` and `import site`.
3. Runs `pip install --target Lib/site-packages -r backend/requirements-desktop.txt`
   using a host Python (`backend/.venv`, `MIROFISH_BUILD_PYTHON` or `python` from `PATH`).
4. Smoke-imports the backend modules with the bundled `python.exe`.
5. Stores a fingerprint in `.prepared`; re-running is a no-op until requirements change
   (`--force` rebuilds).

`backend/requirements-desktop.txt` is the **core runtime**: Flask, OpenAI SDK, Zep Cloud,
PyMuPDF, Pydantic, etc. It is everything the API server needs to start, manage projects,
generate profiles and reports.

### Optional: OASIS simulation engine

Running the actual Twitter/Reddit multi-agent simulations needs the heavy engine from
`backend/requirements-simulation.txt` (`camel-oasis`, `camel-ai`, PyTorch and friends —
several GB). It is **not** bundled by default. To add it to a Windows build's runtime:

```powershell
powershell -ExecutionPolicy Bypass -File desktop\scripts\install-sim-engine.ps1
cd desktop
npm run pack   # or npm run dist
```

The installer size grows accordingly. For development, `uv sync` in `backend/` (per the
root README) installs the full dependency set including the simulation engine.

### macOS / Linux

The automatic runtime builder is Windows-only. The Electron code is cross-platform and
looks for a relocatable Python at `<resources>/backend-runtime` (Windows) or
`bin/python3` (macOS/Linux). For development on those platforms use `backend/.venv`
(`python -m venv .venv && .venv/bin/pip install -r requirements-desktop.txt`) or set
`MIROFISH_BACKEND_PYTHON`; `npm run dist:mac` / `npm run dist:linux` package the app with
the backend sources and frontend, but you need to place a suitable Python runtime in
`desktop/resources/backend-runtime/` yourself before packaging (or rely on a system
Python with the dependencies installed).

---

## 4. Packaging the installer

```powershell
cd desktop
npm run dist
```

This runs `build:web` → `prepare:backend` → `prepare:runtime` and then
[electron-builder](https://www.electron.build/) with the config in `desktop/package.json`:

- `files`: `electron/**/*`, `package.json`
- `extraResources`:
  - `resources/backend` → `resources/backend`
  - `resources/backend-runtime` → `resources/backend-runtime`
  - `../frontend/dist` → `resources/frontend`
- Windows targets: `nsis` (assisted installer, per-user, choose install folder) and
  `portable`.
- Icons: `desktop/build/icon.ico`, `desktop/build/icon.png`.

The GitHub Actions workflow `.github/workflows/desktop-windows.yml` runs the same steps on
`windows-latest` (on tags `v*` or manually) and uploads the `.exe` artifacts.

---

## 5. Architecture and code changes

New files:

```
desktop/
  package.json                 Electron + electron-builder config
  electron/main.cjs            main process: settings, backend lifecycle, windows, menu, IPC
  electron/preload.cjs         contextBridge API for the settings window
  electron/settings.html/.css/.js   English settings UI (API keys, Mobile access, paths)
  scripts/build-web.mjs        build frontend/dist
  scripts/prepare-backend.mjs  stage backend sources for packaging
  scripts/prepare-runtime.mjs  build the bundled Windows Python runtime
  scripts/install-sim-engine.ps1  optional OASIS/CAMEL engine installer
  build/icon.png, icon.ico     app icons generated from public/icon.png
```

Backend changes (all backwards compatible with the existing source/Docker setup):

| File | Change |
| --- | --- |
| `backend/app/paths.py` (new) | Central writable-data paths. `MIROFISH_DATA_DIR` redirects `uploads/`, `simulations/`, `reports/`, `logs/`; default stays `backend/` |
| `backend/app/config.py` | Loads `.env` from `MIROFISH_ENV_FILE` (desktop user data) or the project root; upload dirs from `paths`; `FRONTEND_DIST_DIR` from `MIROFISH_FRONTEND_DIR` |
| `backend/app/__init__.py` | Serves the built SPA when `MIROFISH_FRONTEND_DIR` is set (history-mode fallback, API 404s preserved); CORS also covers `/health` |
| `backend/app/utils/logger.py` | Log directory from `paths.LOGS_DIR` |
| `backend/app/api/simulation.py`, `services/simulation_manager.py`, `services/simulation_runner.py`, `services/zep_tools.py` | Use `paths` helpers instead of `__file__`-relative `../../uploads/...` paths |
| `backend/requirements-desktop.txt` (new) | Core runtime dependency set bundled in the desktop app |
| `backend/requirements-simulation.txt` (new) | Optional OASIS/CAMEL engine dependency set |

Frontend changes:

- `frontend/src/utils/native.js` — runtime detection, API base URL resolution, native
  viewport helpers, server URL normalisation and `/health` probe.
- `frontend/src/components/ServerSetup.vue` — English "Connect to your MiroFish server"
  onboarding screen and server settings dialog used by the iOS app.
- `frontend/src/api/index.js` — `baseURL` now comes from `getApiBase()` instead of a
  hard-coded `http://localhost:5001`.
- `frontend/src/App.vue`, `main.js` — render the onboarding screen / server settings
  button in native shells.
- All visible UI strings in the Vue app were translated to English (see below).

### Security notes

- The renderer runs with `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`
  and can only navigate inside the local backend origin; external links open in the system
  browser. The settings window exposes only the narrow IPC bridge in `preload.cjs`.
- API keys are stored as plain text in `<userData>/.env` (`chmod 600` where supported).
- In Mobile access mode the backend is reachable by anything on your LAN; there is no
  authentication layer in MiroFish itself (same as the source/Docker deployment), so treat
  the network as trusted or put a reverse proxy with auth in front.

---

## 6. English language

The interface is English end to end:

- **Desktop app**: all windows, menus, dialogs, settings and error messages are English.
- **Web UI**: every visible string in `frontend/src` (templates, attributes, alerts, status
  text, tool labels, onboarding copy) was translated to English; `frontend/index.html`
  title/description too. Code comments and backend prompts/docstrings remain in their
  original language; they are not shown in the UI.
- **iOS app**: the onboarding/connection screen and its server button are English.

Notes:

- Text produced by the LLM (ontology types, agent personas, reports, chats) follows the
  backend prompts and the language of your seed documents, exactly as before. The repo's
  prompts are not changed by this translation, so model output can still be in Chinese
  depending on the model and input.
- Diagnostic messages written by the Python backend (log files, some progress lines in the
  in-app console) remain in their original language; the interface around them is English.
- Remaining Chinese in `frontend/src` is limited to comments and to parsing rules that
  match the backend's output formats (the regexes in `Step4Report.vue`), which must stay
  as-is for compatibility.
- A few status values sent by the backend (for example profile-generation stage keys
  compared in `Step2EnvSetup.vue`) are intentionally not translated in code.

---

## 7. Troubleshooting

| Symptom | Fix |
| --- | --- |
| Settings window appears, then "MiroFish could not start its local backend" | Read the error; usually a missing key or port conflict. Check `logs/backend.log`. |
| "No Python runtime is available" in development | Create `backend/.venv` with `requirements-desktop.txt`, or run `npm run prepare:runtime`, or set `MIROFISH_BACKEND_PYTHON`. |
| "Frontend build not found" | Run `npm run build:web` (or `npm run build` in `frontend/`). |
| Port 5001 in use after enabling Mobile access | Stop the other program (often another MiroFish/docker instance) or disable Mobile access. |
| iOS app cannot connect | Same Wi-Fi? Mobile access enabled and saved? Windows Firewall allowed? Use the exact `http://<LAN-IP>:5001` shown in Settings. |
| Simulation fails immediately with `ModuleNotFoundError: camel` | The optional OASIS engine is not installed in the runtime — see [Optional: OASIS simulation engine](#optional-oasis-simulation-engine). |

Application environment variables understood by the desktop main process:

| Variable | Effect |
| --- | --- |
| `MIROFISH_USER_DATA` | Override the user data folder (portable installs, tests) |
| `MIROFISH_BACKEND_PYTHON` | Explicit Python interpreter for the backend |
| `MIROFISH_USE_VENV=1` | Prefer `backend/.venv` over a prepared bundled runtime in dev |
| `MIROFISH_BUILD_PYTHON` | Host Python used by `prepare-runtime.mjs` for pip |
| `MIROFISH_LAN_PORT` | (Reserved; LAN mode currently uses port 5001) |
