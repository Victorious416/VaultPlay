# VaultPlay

VaultPlay is a sleek, dark-mode personal video game tracker available as both a web app and a portable Windows desktop executable (`VaultPlay.exe`). Track your backlog with `3:4` portrait box art, embedded trailers, platform badges, sentiment ratings, and a rotating IGDB recommendations spotlight—all backed by local JSON persistence and server-side Twitch/IGDB auth.

<img width="1534" height="900" alt="Screenshot" src="https://github.com/user-attachments/assets/b74f0a70-fec9-456a-8335-4d30dea42861" />

## Features

- **Status Lanes & Backlog Organization** — Organize games across **Now Playing**, **In Queue**, **Upcoming**, **Completed** (with a Platinum / 100% `🏆` toggle), and a collapsible **Paused / Dropped** lane. Lanes automatically collapse past 6 games and include per-category sorting (Manual, Name A–Z / Z–A, Year Newest / Oldest).
- **Drag-and-Drop Reordering** — Reorder games vertically within a lane or move them across status columns using `@dnd-kit`, with a quick-move menu (`...`) for non-drag navigation.
- **IGDB Box Art, Details & Trailer Showcase** — Fetches high-res `3:4` portrait box art, genres, summaries, and trailers via IGDB v4. Selecting a game displays its artwork in the side panel; click the cover art (or wait 12 s) to transition to a muted embedded YouTube/MP4 trailer with an autoscrolling description titled with the game name. YouTube controls stay hidden until hovered, and the showcase returns to the cover art when the trailer ends (or 6 s after scrolling finishes when no video is available).
- **Platform Icons & Filters** — Crisp icon-only badges and live filters for **PC / Steam**, **PlayStation (PS5)**, **Nintendo Switch**, **Xbox**, **Steam Deck**, and **Mobile**.
- **Sentiment Ratings** — One-click **Love**, **Like**, and **Dislike** toggles with matching library filters.
- **Recommendations Spotlight** — A single compact, rotating hero card that merges IGDB's upcoming and trending releases (filtered to PS5, PC, and Switch and cached server-side for 18 hours). Includes board-aware Fisher-Yates shuffling, a **Preview** button (and clickable cover art) to inspect games in the side panel, a release-aware **Add to Upcoming** / **Add to Queue** action, **Prev / Next** controls, hover & off-screen auto-advance pause, and persistent **Dismiss** / **Reset hidden**.
- **Zero-Config Fallback & Manual Add** — Falls back automatically to CheapShark's public API when IGDB credentials are not configured, and always supports manual game entry.
- **Local Persistence & Portability** — Shares your library across the web app, Electron `.exe`, and local API clients (e.g., a future Android app) via `data/vaultplay-library.json` on `PORT=3001` (`GET /api/library` and atomic `POST /api/library`). Automatically migrates existing `localStorage` data on first load when the backend file is empty, saves edits with a short debounce, keeps `localStorage` as an offline cache, and includes manual **Export JSON** / **Import JSON** backup buttons in Settings.
- **Keyboard Shortcuts** — `/` focuses library search, `+` opens Add Game, and `Esc` closes modals and drawers.
- **Server-Side Auth** — Twitch OAuth Client Credentials tokens are requested, cached, and refreshed strictly on the Node/Express backend; your Client Secret never reaches the frontend or bundle.

## Tech Stack

- **Frontend:** React 18, TypeScript, Vite 5, Tailwind CSS 3, `@dnd-kit` (core + sortable), `lucide-react`
- **Backend:** Node.js, Express 4, `dotenv`, `tsx`
- **Desktop Packaging:** Electron 33, `electron-builder` (Windows portable `.exe`)
- **Testing:** Vitest 2

## Quick Setup

### 1. Install Dependencies

```bash
npm install
```

### 2. Configure Twitch / IGDB Credentials

Copy `.env.example` to `.env` (gitignored) and add your Twitch Developer Console credentials for the IGDB v4 API:

```bash
cp .env.example .env
```

Update `.env` with your values:

```env
IGDB_CLIENT_ID=your_twitch_client_id
IGDB_CLIENT_SECRET=your_twitch_client_secret
PORT=3001
```

> **Note:** Leaving credentials unset automatically falls back to CheapShark search. For the portable desktop build, place `.env` in the same folder as `VaultPlay.exe`.

### 3. Run or Build

#### Web Dev Server (with API middleware)

```bash
npm run dev
```

Opens on `http://localhost:5173`.

#### Production Web Server

```bash
npm run build
npm start
```

Serves the built frontend and API on `http://localhost:3001` (or your configured `PORT`).

#### Portable Windows Desktop App

```bash
npm run build:portable
```

Outputs a single portable executable to `release/VaultPlay.exe`.

## npm Scripts

| Script | Command | Purpose |
| --- | --- | --- |
| `dev` | `vite` | Run the Vite dev server (`http://localhost:5173`) with embedded `/api` middleware. |
| `build` | `tsc --noEmit && vite build` | Typecheck and build the frontend bundle into `dist/`. |
| `start` | `tsx server/index.ts` | Start the standalone Express server serving `dist/` and `/api`. |
| `build:electron-main` | `npx esbuild electron/main.ts --bundle --platform=node --format=cjs --outfile=dist-electron/main.cjs --external:electron` | Bundle the Electron main process into `dist-electron/main.cjs`. |
| `build:portable` | `npm run build && npm run build:electron-main && npx electron-builder --win portable` | Build the web app, Electron main bundle, and `release/VaultPlay.exe`. |
| `typecheck` | `tsc --noEmit` | Run TypeScript type checking without emitting files. |
| `test` | `vitest run` | Run the Vitest test suite. |
