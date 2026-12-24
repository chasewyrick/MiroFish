# MiroFish for iOS (iPhone / iPad)

MiroFish for iOS is a [Capacitor 9](https://capacitorjs.com/) app (iOS 16+) that bundles the
English MiroFish web UI inside a native `WKWebView` shell and connects to a MiroFish backend
over HTTP(S).

> **Why a server is needed:** MiroFish's backend is a Python/Flask service with heavy AI
> dependencies (OASIS, PyTorch, …) and cannot run on an iPhone. The iOS app is the client;
> the desktop app (with **Mobile access** turned on) or any MiroFish server you run (source
> or Docker) is the backend.

```
 iPhone (MiroFish.app, bundled UI)  ──HTTP(S)──▶  MiroFish backend  ──▶  LLM API / Zep Cloud
   capacitor://localhost                            http://192.168.x.x:5001
```

---

## 1. What is in the repo

```
capacitor.config.json                   Capacitor config: appId com.chasewyrick.mirofish, webDir frontend/dist
ios/
  App/
    App.xcodeproj/                      Xcode project (SPM based, no CocoaPods needed)
      xcshareddata/xcschemes/App.xcscheme   shared scheme used by xcodebuild / CI
    App/
      App.swift, AppDelegate.swift, SceneDelegate.swift, CapacitorView.swift
      Info.plist                        permissions + ATS exceptions (see below)
      Assets.xcassets/AppIcon.appiconset   MiroFish icon (1024x1024, opaque)
      Assets.xcassets/Splash.imageset      MiroFish launch screen artwork
      Base.lproj/LaunchScreen.storyboard
      public/                           generated: copy of frontend/dist (git-ignored)
    CapApp-SPM/                         Swift Package wrapper pointing at node_modules/@capacitor/ios
```

The iOS platform was generated with `npx cap add ios` and then customised:

- **Bundle ID / name:** `com.chasewyrick.mirofish`, display name `MiroFish` (from `capacitor.config.json`). (`com.mirofish.app` was unavailable in the Apple Developer account, so the app uses the `com.chasewyrick.mirofish` bundle ID.)
- **Deployment target:** iOS 16.0 (Capacitor 9 requirement). Devices: iPhone + iPad.
- **Icons and splash:** generated from `frontend/public/icon.png`; the launch screen shows
  the MiroFish fish, wordmark and "Swarm Intelligence · Predict Anything".
- **`Info.plist` additions:**
  - `NSAppTransportSecurity`: `NSAllowsArbitraryLoads = true`, `NSAllowsLocalNetworking = true`
    — lets the app reach self-hosted backends over plain `http://` (LAN IPs) or HTTPS.
  - `NSLocalNetworkUsageDescription` — shown by iOS when connecting to a computer on the
    local network.
  - `NSPhotoLibraryUsageDescription`, `NSCameraUsageDescription` — for attaching photos as
    seed material through the web UI's file picker.
  - `ITSAppUsesNonExemptEncryption = false`.
- **Shared scheme** `App` so `xcodebuild -scheme App` works in CI without opening Xcode first.

Web-side support in `frontend/`:

- `src/utils/native.js` detects the Capacitor runtime (`capacitor:` scheme), resolves the
  backend URL (saved server URL → `VITE_API_BASE_URL` → dev server → same origin), probes
  `GET /health`, and manages viewports.
- `src/components/ServerSetup.vue` is the English onboarding screen ("Connect to your
  MiroFish server") and the server settings dialog. `App.vue` shows the onboarding screen
  when no server is configured and a small floating **server** button inside the app to
  change it.
- While the app runs in the native shell the UI is rendered with a `width=1280` viewport
  scaled to fit and pinch-zoom enabled, so the desktop-oriented workflow views stay usable
  on a phone; onboarding/forms use a normal phone viewport.
- The backend enables CORS for `/health` as well as `/api/*`, so the web view at
  `capacitor://localhost` can call the server.

---

## 2. Prerequisites

- A **Mac** with Xcode (16 or newer recommended) to build/run the iOS app. Capacitor 9 uses
  Swift Package Manager, so CocoaPods is not required.
- Node.js 20+ (22/24 recommended).
- A MiroFish backend reachable from the phone:
  - easiest: the MiroFish desktop app on a PC/Mac on the same Wi-Fi with
    **Settings → Mobile access → Allow connections from my local network** enabled (it
    listens on port `5001` and shows the exact URL), or
  - source/Docker backend exposed on your network.

---

## 3. Build and run on a Mac

```bash
# from the repository root
npm install                          # Capacitor CLI + iOS platform

cd frontend
npm install
npm run build
cd ..

npx cap sync ios                     # copies frontend/dist -> ios/App/App/public, restores SPM links
npx cap open ios                     # opens ios/App/App.xcodeproj in Xcode
```

Root shortcuts: `npm run ios:sync` (= build frontend + `cap sync ios`) and
`npm run ios:open`.

In Xcode:

1. Select the **App** scheme and your iPhone simulator or a connected device.
2. Open *Signing & Capabilities* and choose your Apple developer team (a free personal team
   works for 7-day development builds). If your team conflicts with the bundle identifier,
   change `appId` in `capacitor.config.json` (and re-run `npx cap sync ios`).
3. Press **Run**.

> Run `npx cap sync ios` on macOS. It creates SPM symlinks under
> `ios/App/CapApp-SPM/symlinks/`, which Windows does not permit without elevated
> privileges. On Windows you can still edit the web frontend; just commit/push and sync on
> the Mac (or let CI build).

After changing anything in `frontend/`, run `npm run ios:sync` (or at least
`npm run build && npx cap sync ios`) so the Xcode project embeds the new web bundle.

### Building an unsigned IPA from the command line

```bash
xcodebuild \
  -project ios/App/App.xcodeproj \
  -scheme App \
  -configuration Release \
  -sdk iphoneos \
  -destination 'generic/platform=iOS' \
  -derivedDataPath ios/App/build \
  CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY="" \
  build

rm -rf build_ipa MiroFish-unsigned.ipa
mkdir -p build_ipa/Payload
cp -R ios/App/build/Build/Products/Release-iphoneos/App.app build_ipa/Payload/
(cd build_ipa && zip -qry ../MiroFish-unsigned.ipa Payload)
```

An unsigned IPA must be signed before installing on a device (Sideloadly, AltStore, Apple
Configurator, or your own provisioning). For a normal development install, simply press Run
in Xcode.

---

## 4. Build an unsigned IPA with GitHub Actions (no Mac needed)

The workflow **Build iOS App (unsigned IPA)** (`.github/workflows/ios.yml`) runs on a
macOS runner whenever you:

- trigger it manually: *Actions → Build iOS App (unsigned IPA) → Run workflow*, or
- push a tag like `v0.1.0`.

It installs dependencies, builds the frontend, runs `npx cap sync ios`, compiles the app
with code signing disabled, packages `MiroFish-unsigned.ipa` and uploads it as the
`mirofish-ios-unsigned-ipa` artifact (plus `xcodebuild.log` if the build fails). Download
the artifact and sign it with your preferred sideloading tool to install it on an iPhone.

### Push to TestFlight (signed, via GitHub Actions)

The workflow **Upload MiroFish to TestFlight** (`.github/workflows/ios-testflight.yml`)
archives with Xcode automatic signing through an App Store Connect API key
(`-allowProvisioningUpdates`), exports an App Store IPA and uploads it with `xcrun altool`.

Setup already in place for `chasewyrick/MiroFish`:

| Item | Value |
| --- | --- |
| Bundle ID | `com.chasewyrick.mirofish` (registered in the Apple Developer account) |
| App Store Connect app | **MiroFish: Predict Anything** (app ID `6851665174`, SKU `mirofish-ios-001`) — the plain name "MiroFish" was already taken on the App Store; the home-screen name stays **MiroFish** |
| Repository secrets | `APPLE_API_KEY_P8`, `APPLE_KEY_ID`, `APPLE_ISSUER_ID`, `APPLE_TEAM_ID` |
| Runner | `macos-26` (Xcode 26 / iOS 26 SDK, required for App Store Connect uploads) |
| Build number | UTC epoch seconds, passed as `CURRENT_PROJECT_VERSION` |
| Internal testing group | **MiroFish Testers** (`chasewyrick@icloud.com` added; the build is attached to it) |

Run it from *Actions → Upload MiroFish to TestFlight → Run workflow* (optionally set a
marketing version, default `1.0`). After `altool` reports `UPLOAD SUCCEEDED`, the build shows
up under TestFlight in App Store Connect and goes `PROCESSING → VALID` in a minute or two.
Internal testers install it from the TestFlight app (no Beta App Review needed for internal
testing).

If GitHub cancels the job after ~15 minutes with zero steps, the macOS runner queue was
empty — the **Retry iOS builds if no macOS runner was acquired** workflow re-runs it
automatically (up to 10 attempts). Real build failures are never retried.

---

## 5. Using the iOS app

1. Start your backend on a computer connected to the same Wi-Fi:
   - Desktop app: open **Settings → Mobile access (iOS app)**, tick **Allow connections
     from my local network**, save, and note the shown address, e.g.
     `http://192.168.1.20:5001`. Allow Python through the firewall if Windows asks.
2. Launch MiroFish on the iPhone. The first screen is **Connect to your MiroFish server**
   (English). Enter the address and tap **Connect**.
   - The app checks `GET <url>/health`; on success the URL is stored and the app reloads
     into the MiroFish home page.
   - If it cannot connect, it explains the error (timeout, wrong server, etc.).
3. Use MiroFish normally: upload seed documents, build the graph, set up and run the
   simulation, generate the report and chat with agents. Everything runs on the server;
   the phone is the display/client.
4. Tap the round **server** button (bottom-right) at any time to change the server or
   reconnect.

### Ask & Predict (no file needed)

The same UI includes the **Ask AI · Predict** page: tap it in the app's top bar, type any
question (or tap an example chip) and tap **Predict with live data**. The PC backend
searches the live web, reads the top articles with the local AI model and returns a
structured forecast with scenario probabilities, actors, timeline, signals and sources.
No document upload is required. See [ASK_AND_PREDICT.md](./ASK_AND_PREDICT.md). The iOS app
bundles the web UI, so a new TestFlight/sideload build is needed after frontend changes.

### Automatic server discovery

On first launch the iOS app no longer requires you to type an address: it probes its known
candidate servers in parallel (each must answer `GET /health` with `{"status":"ok"}`) and
connects to the first one that responds:

| Candidate | What it is |
| --- | --- |
| `http://pcpersonal.local:5001` | The PC's mDNS/Bonjour name — survives DHCP changes while on the same LAN |
| `http://192.168.0.162:5001` | The PC's Wi-Fi address |
| `http://192.168.1.114:5001` | The PC's Ethernet address |
| `http://100.108.91.0:5001` | The PC's Tailscale address (works from anywhere on Tailscale) |

While searching, the screen shows "Looking for your MiroFish server…". If nothing answers,
the manual form appears pre-filled with the first candidate and an **Auto-detect** button to
try again. The server dialog (round button) also has **Find my server automatically**.

The list lives in `BUILTIN_SERVER_CANDIDATES` in `frontend/src/utils/native.js`; override it
at build time with `VITE_MIROFISH_SERVER_CANDIDATES="http://host1:5001,http://host2:5001"`.
Every server that worked is remembered (most recent first). On later launches, if the
saved server stops answering, the app automatically tries the candidates again and switches
to whichever one responds.

On the PC side, the desktop app stores `MIROFISH_LAN_MODE=1` (Mobile access) in
`%APPDATA%\MiroFish\.env`, so it always listens on port 5001 as soon as it starts (and it
can be launched automatically at login via the Startup folder shortcut `MiroFish.lnk`).

### Server URL tips

- Use the computer's LAN IPv4 address, e.g. `http://192.168.1.20:5001` (not `localhost` —
  that would be the phone itself).
- The address may change if your router reassigns DHCP leases; reserve a static IP for the
  computer if you use the app regularly.
- `https://…` works too if you put MiroFish behind a TLS reverse proxy.
- The saved address is kept in the web view's local storage; deleting the app resets it.
- Any browser on the same Wi-Fi can also open the same URL; MiroFish has no built-in login,
  so only enable LAN access on trusted networks.

---

## 6. Configuration and customisation

| What | Where |
| --- | --- |
| App ID / name / scheme / web dir | `capacitor.config.json` (`appId`, `appName`, `webDir: frontend/dist`) |
| Version (`MARKETING_VERSION`, `CURRENT_PROJECT_VERSION`) | `ios/App/App.xcodeproj/project.pbxproj` (edit in Xcode: target *App* → *General* → *Identity*) |
| Permissions, ATS, local-network text | `ios/App/App/Info.plist` |
| Icons | `ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png` (1024×1024, no transparency) |
| Launch screen | `ios/App/App/Assets.xcassets/Splash.imageset/splash-2732x2732*.png` (2732×2732) |
| Onboarding screen / server dialog | `frontend/src/components/ServerSetup.vue` |
| Runtime / API-base helpers | `frontend/src/utils/native.js` |
| Native plugins | none required; add Capacitor plugins under `ios/` with `npm i @capacitor/<plugin>` and `npx cap sync ios` |

If you change the frontend while the app is open, rebuild the web bundle and sync again
(`npm run ios:sync`), then run from Xcode. `ios/App/App/public`, `ios/App/App/capacitor.config.json`
and `ios/App/App/config.xml` are generated by `cap sync` and git-ignored.

### Limitations / notes

- The Python backend does not run on-device; a reachable server is required.
- The web UI is desktop-first. Inside the app it is rendered at a 1280px layout width and
  scaled to the screen with pinch zoom, while the onboarding/settings screens use a native
  phone layout.
- Fonts load from Google Fonts; without internet access the app falls back to system fonts.
- Building for the App Store requires your own Apple Developer account, signing,
  provisioning and App Store review; this repo only provides the project and an unsigned
  build pipeline.

---

## 7. Troubleshooting

| Problem | Fix |
| --- | --- |
| Xcode cannot find package `capacitor-ios` | Run `npm install` at the repo root and `npx cap sync ios` on macOS. |
| White/blank screen in the app | Make sure `frontend/dist` was built before `cap sync ios`; re-run `npm run ios:sync`. |
| "Could not reach the server" | Phone and computer on the same Wi-Fi? Backend running with Mobile access or `FLASK_HOST=0.0.0.0`? Firewall allowing port 5001? Correct IP? |
| "Connection timed out" | The IP is wrong or the computer is unreachable; verify `http://<ip>:5001/health` in the phone's Safari. |
| "That address does not look like a MiroFish server" | The URL points to something else; /health must return `{"status":"ok"}`. |
| App stuck on old UI after frontend changes | Re-run `cap sync ios` and rebuild in Xcode. |
| Build fails with "Signing for App requires a development team" | Choose your team in Xcode *Signing & Capabilities*, or use the CI unsigned-IPA workflow. |
