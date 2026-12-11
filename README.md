# Harbor

**A lightweight desktop launcher for your game library, favorite sites, and torrent downloads.**

Harbor keeps the things you actually use in one place: a clean library for the games installed on your PC, a wall of custom site shortcuts that open in a built-in browser panel, and a live view of your qBittorrent queue. Dark, fast, and fully local — no accounts, no telemetry, no bundled content.

## Preview

![Harbor Sites tab](docs/sites.png)

![Harbor Downloads tab](docs/downloads.png)

## Features

### Library

- Add any game executable with a native file picker; icons are pulled straight from the exe automatically.
- Fetch metadata for exe-added games: type a name to search Steam, or paste a Steam app link/ID, itch.io, GOG, or Epic Games Store URL to import official box art, description, and review score.
- Fully edit any entry: rename it, attach or change the executable, write notes, or upload custom box art.
- Cards are pure box art; hover shows the title and review score. Click to play (or open the store page).
- Right-click any card for a Windows Explorer-style menu: Play, Open store page, Show in folder, Edit game, and Remove from library.
- One click to launch installed games; jump to the install folder from the menu.

### Sites

- Pin any website as a circular tile — Discord-profile sized, adjustable from 48 to 96 px.
- Upload a custom icon or let Harbor fetch the site's favicon automatically.
- Tiles open in an embedded browser panel with back / forward / reload and an address bar, so reviews and pages stay inside the launcher.
- Opening a site hides the Sites header and Add site button, and the page fills the entire right-hand content area edge-to-edge with the toolbar on top.
- Switching tabs keeps the open page exactly where you left it; selecting or reopening a site loads its saved URL.
- Embedded pages are recolored to Harbor's dark palette with Dark Reader; toggle it in Settings → Appearance.
- Magnet links clicked inside the panel are handed straight to qBittorrent.
- Right-click any site tile for Open, Open in default browser, Edit site (name, URL, icon), Copy link, toggle FDM download routing, and Remove.

### Downloads

- Connects to qBittorrent's Web UI (local or remote).
- Live progress bars, download/upload speed, ETA, state, and ratio, refreshed every few seconds.
- Pause, resume, and remove torrents — with an optional "delete files" checkbox.
- Paste magnet links or `.torrent` URLs and send them straight to qBittorrent.
- Paste direct links into the Free Download Manager panel to hand them to FDM.
- Per-site FDM routing: right-click a site to send its direct downloads to FDM (opt-in).
- Browser-style direct download tracker: live progress, speed, ETA, pause/resume, cancel, open file/folder, and clear finished.
- Filter by all / downloading / completed.

### Free Download Manager

Harbor can hand direct HTTP/HTTPS/FTP links to Free Download Manager. It auto-detects the default FDM install (or you can browse to `fdm.exe` in Settings) and sends links with FDM's silent command line:

```
fdm.exe --url <link> --silent
```

The FDM panel in Downloads sends links manually. You can also opt in per site: right-click a site and check **Route downloads through FDM**. Direct downloads started on that site are then cancelled in Chromium and handed to FDM. This is off by default — enable it only for sites whose downloads work with a URL-only handoff. Magnet links are never routed here; they still go to qBittorrent and remain tracked in Downloads.

When the per-site option is off, Harbor shows a native Save As dialog for each embedded-site download, defaulting to your Downloads folder and remembering the last folder you picked for the session. Cancelling the dialog cancels the download. These Chromium downloads also appear in the **Direct downloads** tracker below the torrent queue with live progress and controls; FDM-handled downloads remain tracked only in FDM.

FDM does not expose a local progress API, so Harbor cannot mirror its live queue — use the **Open FDM** button in Downloads to watch progress. Downloads that depend on site cookies may fail because FDM receives only the URL; leave the per-site option off for those.

### Ad blocking

Embedded sites are filtered by the Ghostery adblocker engine using EasyList, EasyPrivacy, and uBlock Origin-compatible rules — the same open filter ecosystem Brave's blocker is built on. Lists are downloaded once and cached in your user data folder. Toggle it under **Settings → Privacy**.

### Everything local

Settings, icons, and shortcuts live in your user data folder. Harbor has no telemetry, no accounts, and ships no site presets — you decide what goes in it.

## Requirements

- **Node.js 20+** (only needed to build/run from source)
- **qBittorrent** (optional) with the Web UI enabled

## Development

```bash
npm install
npm run dev
```

`npm run dev` starts Electron with hot reload for the renderer.

## Build from source

This repo intentionally does **not** publish launcher builds. Releases contain notes only — build it yourself:

```bash
npm install
npm run dist
```

The installer is written to `release/` (`Harbor Setup <version>.exe` on Windows). `npm run build` compiles without packaging if you just want to verify the code.

To launch the local build without packaging, create a desktop shortcut:

```powershell
powershell -ExecutionPolicy Bypass -File scripts/create-shortcut.ps1
```

> Recent npm versions can block package install scripts. If Electron won't start after `npm install`, run `npm install-scripts approve electron esbuild` followed by `npm rebuild electron esbuild`.

## Setting up qBittorrent

1. Open qBittorrent → **Tools → Options → Web UI**.
2. Enable the **Web UI** and set a username and password.
3. Note the port (default `8080`).
4. In Harbor → **Settings**, enter the URL (`http://127.0.0.1:8080`), username, and password.
5. Click **Test connection**, then **Save changes**.

Harbor talks to the local Web API only and never sends your credentials anywhere else. They are stored in your user data folder on disk.

## Where your data lives

| Platform | Folder |
| --- | --- |
| Windows | `%APPDATA%\Harbor\data` |
| macOS | `~/Library/Application Support/Harbor/data` |
| Linux | `~/.config/Harbor/data` |

The folder contains `settings.json`, `sites.json`, `games.json`, and an `icons/` directory. Everything is portable JSON — back it up or copy it between machines freely.

## Releases & changelog

Every release is described in [UPDATES.md](UPDATES.md), and the GitHub release body is generated from the matching changelog entry. **No binaries are attached to releases** — that is deliberate.

Cutting a release (commit your work first — the script refuses to run on a dirty tree):

```bash
npm run release -- "Short description of what changed"
git push --follow-tags
```

The script bumps the version, prepends an entry to `UPDATES.md`, commits, and tags. Pushing the tag triggers the release workflow, which publishes the notes only.

## Project structure

```
src/
  main/        Electron main process (windows, IPC, qBittorrent API, embedded browser)
  preload/     Typed bridge between main and renderer
  renderer/    React UI (Sidebar, Sites, Library, Downloads, Settings)
  shared/      Types shared across all processes
scripts/       Release + changelog helpers
.github/       CI and notes-only release workflows
```

## How the embedded browser works

Harbor does not scrape pages, inject buttons, or hunt for download links. Clicking a site tile simply opens that site in a real browser view embedded in the window, exactly as a normal browser would. Pages are recolored client-side with Dark Reader to match the launcher's theme; no content is extracted or altered. The Sites tab is a shortcut manager, and the Downloads tab is a qBittorrent remote control — nothing more.

## A note on content

Harbor is a shell. It does not host, bundle, scrape, or distribute any game, media, or other content, and it ships with no site presets. What you add to it and what you download is your responsibility. If you're not sure whether something is legal where you live, assume it isn't.

## License

[MIT](LICENSE)
