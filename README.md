# BugReplay

BugReplay records a browser session, turns it into a deterministic bug report, and replays the recorded actions as a Playwright test — all locally.

- **Recorder** — a Chrome Manifest V3 extension capturing navigation, clicks, typing, scrolling, console/page errors, failed requests and screenshots.
- **Server** — a local Hono API on `127.0.0.1:8787` storing sessions in SQLite (`node:sqlite`) and screenshots on disk.
- **Dashboard** — a React + Vite app on `127.0.0.1:5173` showing the timeline, the generated bug report and a one-click replay.

Everything runs on your machine. No paid APIs, accounts or cloud services are involved.

## Dashboard Preview

![BugReplay dashboard showing a recorded session's generated bug report](apps/web/public/dashboard.png)

## Demo

![BugReplay workflow: start recording, capture interactions, stop, then review the timeline, bug report and replay in the dashboard](docs/demo.gif)

## Prerequisites

- **Node.js 22.13 or newer** (the server uses the built-in `node:sqlite` module). Tested with Node 24.22.1 and npm 11.19.1.
- **Chrome or Edge 114 or newer** for the Manifest V3 extension.
- **Playwright's Chromium** for replay (installed once, see below).
- Windows, macOS or Linux. `start.cmd` is a Windows convenience; the npm commands work everywhere.

## Setup

```bash
npm install
npx playwright install chromium
```

`npm install` installs all four workspaces (`packages/shared`, `apps/server`, `apps/extension`, `apps/web`). The second command downloads the browser that replay drives.

## Start

On Windows, double-click **`start.cmd`** (or run it in a terminal). It runs `npm install` if `node_modules` is missing, then starts both processes.

Any platform:

```bash
npm run dev
```

Both processes run together and stop together:

- Landing page — <http://127.0.0.1:5173>\n- Dashboard — <http://127.0.0.1:5173/dashboard>
- Server — <http://127.0.0.1:8787> (health check: <http://127.0.0.1:8787/health>)

The two ports are fixed (`5173` and `8787`), so nothing else may be using them.

## Load the extension

1. Build it: `npm run extension:build` (output: `apps/extension/dist`).
2. Open `chrome://extensions` (or `edge://extensions`).
3. Enable **Developer mode**.
4. Choose **Load unpacked** and select `apps/extension/dist`.

The BugReplay icon appears in the toolbar; pin it for easy access. After rebuilding the extension, press **Reload** on its card in `chrome://extensions`.

The extension talks to `http://127.0.0.1:8787`, so start the server first.

## Usage

1. Start the app (`start.cmd` or `npm run dev`).
2. Open the page you want to test and click the BugReplay toolbar icon. The badge shows **REC**.
3. Reproduce the bug: click, type, scroll, navigate. Screenshots are captured at the start and on clicks.
4. Click the icon again to stop. The badge clears and the session is uploaded.
5. In the dashboard (<http://127.0.0.1:5173/dashboard>), pick the session from the list.
   - **Timeline** — every captured event in order, with screenshots.
   - **Bug report** — a deterministic Markdown report (environment, steps, console/page errors, failed requests). Copy it or download it as `.md`.
   - **Replay** — runs the generated Playwright test and shows per-step pass/fail plus the generated test code. Steps that cannot be reproduced are listed with a reason.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Server and dashboard together |
| `npm run dev:server` / `npm run dev:web` | One process only |
| `npm run build` | Production build of the dashboard and extension |
| `npm run extension:build` | Extension bundle only (`apps/extension/dist`) |
| `npm run typecheck` | TypeScript check across all workspaces |
| `npm test` | Report and replay generator unit tests |
| `npm run verify:p1` | End-to-end recording gate (extension → server) |
| `npm run verify:p1.1` | Ingestion idempotency and auth gate |
| `npm run verify:p2` | Dashboard timeline gate |
| `npm run verify:p4` | Playwright replay gate |

The `verify:*` gates need the app running on its usual ports and the Playwright Chromium installed.

## Data and security

- Recordings live in `apps/server/data/`: `bugreplay.db` (SQLite), `screenshots/`, generated replay runs in `replays/`, and a local `api-token`. This folder is git-ignored and created on first run.
- The server binds to `127.0.0.1` only. Requests from foreign origins are refused; dashboard clients must present the local token from `data/api-token` (the Vite proxy adds it automatically), and the extension is identified by its `chrome-extension://` origin.
- Nothing is uploaded anywhere. No credentials or API keys are required or stored in the repository.

To reset all recordings, stop the server and delete `apps/server/data/`. A new API token is generated on the next start.

## Known limitations

- Only the top frame is recorded and replayed; interactions inside iframes are not captured.
- Password fields are recorded as masked. Their value is never stored, and replay reports those steps as unsupported instead of guessing.
- Replay reproduces recorded actions only. It asserts nothing about expected behavior; a "passed" replay means every replayable step ran without throwing.
- Steps without enough information (a click with no selector, a non-HTTP start URL, keystrokes with no target) are reported as unsupported rather than replayed.
- Scroll replay uses `window.scrollTo`, so nested scroll containers may not return to the same position.
- One recording can run at a time, and one replay per session at a time.
- Replay results are kept in memory: restarting the server clears the last-run status, though generated files remain under `apps/server/data/replays/`.
- A session stays `recording` if the browser is killed before stopping; it can be viewed but has no end time.
- The dashboard is served by the Vite dev server. `npm run build` produces static assets in `apps/web/dist`, but the server does not host them.
- The generated test imports `playwright/test` (the dependency this repo installs). Projects using `@playwright/test` should change that import.

## Troubleshooting

- **Port already in use** — stop the process on `5173` or `8787` and restart. Both ports are configured as fixed.
- **Replay says Playwright is unavailable** — run `npx playwright install chromium`.
- **Extension records nothing** — confirm the server is running at <http://127.0.0.1:8787/health>, then reload the extension.
- **Dashboard shows old or abandoned sessions** — recordings are stored permanently in SQLite; delete `apps/server/data/` while the server is stopped to start clean.
