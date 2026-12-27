<p align="center">
  <img src="docs/banner.png" alt="Harbor — your games, your sites, your downloads" width="100%" />
</p>

<p align="center">
  <a href="#screenshots">Screenshots</a> ·
  <a href="#features">Features</a> ·
  <a href="#getting-started">Getting started</a> ·
  <a href="#configuration">Configuration</a> ·
  <a href="#releases">Releases</a> ·
  <a href="#license">License</a>
</p>

<p align="center">
  <img alt="Electron" src="https://img.shields.io/badge/Electron-33-47848F?style=flat-square&logo=electron&logoColor=white" />
  <img alt="React" src="https://img.shields.io/badge/React-18-61DAFB?style=flat-square&logo=react&logoColor=black" />
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-5-3178C6?style=flat-square&logo=typescript&logoColor=white" />
  <img alt="Vite" src="https://img.shields.io/badge/Vite-5-646CFF?style=flat-square&logo=vite&logoColor=white" />
  <img alt="Platform" src="https://img.shields.io/badge/platform-Windows%2010%2F11-2dd4bf?style=flat-square" />
  <img alt="License" src="https://img.shields.io/badge/license-MIT-2dd4bf?style=flat-square" />
</p>

**Harbor** is a local-first desktop launcher that keeps your game library, favorite sites, and downloads in one dark, focused workspace. No accounts, no telemetry, no bundled content — just the things you actually use.

> **Build from source.** GitHub releases contain changelog notes only; no binaries are attached. See [Build from source](#build-from-source).

## Screenshots

| Sites | Library |
| :---: | :---: |
| ![Sites](docs/sites.png) | ![Library](docs/library.png) |
| **Downloads** | **Themes** |
| ![Downloads](docs/downloads.png) | ![Themes](docs/themes.png) |

## Features

### Workspace

- Drag the sidebar edge to widen or narrow it. Pull it below ~150 px and it snaps into an icon-only rail; drag back out to restore the labels.
- Drag a sidebar destination (Sites, Library, Themes, Downloads, Settings) up or down to change the order. The whole rail is a drop zone — gaps between items, the space above the first item and the empty area below the last one all count — and an accent line shows where it will land; the order is saved with your settings. Site tabs can be dragged anywhere along the tab strip the same way, and that order is saved with the tab session.
- The chosen width is remembered between launches, and double-clicking the drag handle toggles collapse.

### Library

- **Steam, Epic, and Xbox libraries:** scan installed games from every Steam library folder, from the Epic launcher (current `installations.jsonl` and legacy `LauncherInstalled.dat`), and from the Xbox app (installed plus the Game Pass titles you can install). Xbox titles are found in each drive's `XboxGames` library (plus custom folders listed in `.GamingRoot` and mod-enabled copies under `ModifiableWindowsApps` by reading their local `MicrosoftGame.config` / `AppxManifest.xml`, so nothing needs access to `WindowsApps`. A game whose library folder exists but whose Windows package never finished registering — a paused or interrupted Xbox app download — is listed as ready to install with its Store poster, so it can be repaired instead of vanishing. Entries import with official box art (Steam's CDN art, Epic's store catalog, Microsoft Store poster art) and launch through the store client (`steam://rungameid/…`, `com.epicgames.launcher://…`, `shell:AppsFolder\…`) so updates, cloud saves, and licensing keep working. Harbor scans on launch by default; removed store entries stay hidden until you restore them in Settings.
- **LuaTools & SteamTools apps:** games unlocked through LuaTools, SteamTools, BetterSteamTools, or any fork of the same idea are read from the Lua scripts Steam keeps in `config/stplug-in` (also `config/lua`, `config/stUI`, and `steamapps`). Each script is named after the app it unlocks, its header comment carries the title when present, and the public store API fills in the rest — so a title that has no `appmanifest` yet still appears in the library as an owned Steam game with box art, and behaves like any other once installed, playtime included.
- **Owned games:** a *Ready to install* shelf below the installed grid lists owned-but-not-installed games from Epic's launcher library, from Steam (with a free [Steam Web API key](https://steamcommunity.com/dev/apikey) in Settings → Game library), and from Xbox. Xbox entries come from the Microsoft Store's local entitlement cache — every PC Game Pass / EA Play / Game Pass Premium title licensed to this account, filtered to games that actually ship a Windows package — so no Xbox sign-in is needed. Cards are greyed out with a centered download badge; opening one and choosing Install hands off to the right client (`com.epicgames.launcher://…?action=installer`, `steam://install/…`, or the Microsoft Store product page). The shelf is refreshed from the Store cache and cached locally for half a day.
- Add any game executable with a native file picker; icons are pulled from the exe automatically. Hand-added **Exe** cards can be dragged onto each other to move them around — the custom order is saved with the library and used whenever the Library is in **Launcher order** (name and playtime sorting still override it), and new entries land at the end.
- Import official metadata — box art, description, and review score — from **Steam, itch.io, GOG, or the Epic Games Store** by searching a title or pasting a store link.
- Full-bleed box-art cards with a Windows Explorer-style right-click menu: Play, Open store page, Show in folder, Edit game, and Remove.
- **Game previews:** clicking a card opens a compact detail sheet with store screenshots and a short description (Steam app-details screenshots, Epic catalog media, Microsoft Store screenshots), the store/review/owned state, and just two actions: **Visit store page** on the left and a slightly larger, theme-accented **Play** or **Install** button on the right. The panel fits without scrolling. Edit, Hide, and Remove stay in the right-click menu.
- **Launcher tiles:** the Library opens with a strip of launcher box-art tiles instead of text filters — All, Installed, then every store/launcher with entries (Steam, Epic, Xbox, GOG, Modrinth, CurseForge, Prism…), followed by Exe and Hidden. Clicking a launcher tile shows that launcher's installed games, and scrolling reveals its Ready to install shelf. The launcher header shows installed/ready counts plus **Browse installed games** (and a **Ready to install** jump when there are owned games); the Installed tile is the non-launcher way to browse installed games across libraries. Every card carries a store badge (or **Exe** for hand-added entries). Hidden only appears when a store/launcher library or an installable game exists; a manual-only library shows just All and Exe. Launcher tiles show per-library installed counts, use each launcher's real brand mark (bundled locally; a few niche launchers keep a monogram fallback), and the last selected filter is remembered.
- **Content types per launcher:** with a store/launcher selected, a chip row under the installed grid sorts that library by what each entry actually is — **All types, Games, Demos, Tools, Servers, Soundtracks, Other** — with counts, filtering the installed grid and the Ready to install shelf together. Types work from three sources, in order: a type you pick by hand (right-click a card → **Content type…**, which survives rescans), structural markers in the name (Demo, Playtest, Open Beta, Dedicated Server, Soundtrack, Tool — these win over the store because Valve files betas as games), and the store catalogue type fetched in the background and cached in `game-types.json`. That means a dedicated server, a beta, Wallpaper Engine and a soundtrack land in their own buckets on any PC, and you can always correct one that guesses wrong; **Automatic** in the dialog drops the override.
- **Other launchers:** Harbor detects GOG Galaxy, Ubisoft Connect, EA app, Battle.net, and Rockstar Games Launcher from their local registries and databases, imports installed titles with their launcher badge, and starts them through the launcher's URI (falling back to the game exe). Amazon Games, itch.io, Bethesda.net, Riot Client, and Humble App are detected and listed in Settings → Game library with a note that game import isn't supported for them yet.
- **Minecraft launchers:** Prism, PolyMC, MultiMC, and ATLauncher instances launch directly through `--launch`; Modrinth App profiles use `modrinth://launch/instance/<id>`. Modrinth's display name and pack/custom icon are read from the app's `app.db` through Windows' built-in SQLite, so cards show the real pack art and refresh automatically when the icon changes. CurseForge, GDLauncher, and Technic instances are listed too but open their launcher (those apps don't expose a per-instance launch command), with the preview saying so. FTB App, HMCL, and the standalone Minecraft Launcher are detected in Settings. Instance icons are used for cards, with LaunchBox art when a matching title exists.
- **Box-art size:** a grid icon and slider in the Library's control bar scales the cards from 120 to 280 px, starting at the smallest size. It applies to installed, ready-to-install, and hidden grids, and is remembered next launch.
- **Sort by name:** a sort control beside the box-art slider, in the bar under the launcher tiles, orders every grid — installed, Ready to install, and Hidden — either in **Launcher order** (the order the store or scan produced), **Name A–Z**, or **Name Z–A**. Sorting ignores case and accents and reads numbers naturally, so *Counter-Strike 2* lands next to *Counter-Strike: Source* instead of being pushed to the top by a text-only order. The choice is saved with your settings and applies to every launcher you open.
- **Discord Rich Presence:** with the Discord desktop app running, Harbor can put what you're playing on your profile — the game's box art as the large image, fitted automatically — each cover's own empty borders are trimmed, what remains is centred and padded with a colour sampled from its edges, so the whole box art fills the card without visible bars and without cropping (square art is passed through untouched) — or a **custom image** from Settings → Discord Rich Presence — paste a PNG/JPG/GIF/WebP/AVIF URL, or use **Browse…** to pick a local file, which is uploaded once to a public host and saved as a URL — that replaces the box art for the games you pick from their right-click menu (**Discord card: box art** or **Discord card: custom image**); a second field sets a **custom launcher image** for the idle card instead of the Harbor logo (both fields accept PNG/JPG/GIF/WebP/AVIF, and GIFs animate) — Harbor's logo as the small badge, *Playing: <game>* under the title, and a live session timer. It follows the same session tracking as playtime, so games started from Steam or a shortcut show up too. With nothing running the card sits on the launcher — logo as the large image, *Harbor Launcher* and, under it, a line that follows the sidebar you are on: *Browsing Sites*, *Browsing Library*, *Selecting Theme*, *Managing Downloads*, or *In Settings* — and it flips to the game the moment one starts, then back again when you quit. A game you launch from Harbor always owns the card — background tools such as Wallpaper Engine, dedicated servers and soundtracks are never promoted by the background watcher, so the profile returns to Harbor when your game closes. Hand-added executables have no public cover of their own, so Harbor looks the game up in Steam's public store search by name — falling back to the LaunchBox Games Database — and caches the match, which means exe entries get real box art on the card too. It is on by default and needs no setup: the presence connects as Discord's Minecraft application, so the activity is filed as Minecraft — the game page it links to and the icon beside your name in a voice channel — while the activity carries its own `name` and the card title reads **Harbor Launcher**. **Presence app** switches the connection to Harbor's own application — the Harbor logo then shows in calls, but Discord files the activity as a Harbor entry instead of a Minecraft one; the details line, the browsing line and both images link to GitHub either way. Every clickable part of the card points at the project: the details line and state line use Discord's clickable-field URLs, the large and small images do too, and the card carries two buttons — **GitHub** and **Releases**. (Discord hides buttons and link clicks on your own profile; friends and alt accounts see them.) Discord builds *Recent activity* from its own game detection and offers no API for it, so Harbor leaves that list alone: a registered executable only ever shows the executable's own name and Discord's generic placeholder icon. External image URLs mean no uploaded Rich Presence assets are required. Box art, buttons and the small Harbor badge are unaffected by any of this, and another application id can be supplied through `discordClientId` in `settings.json`. The checkbox at the top turns the whole thing off.
- **Playtime:** Harbor counts how long each game runs and shows the total — hover a cover for *Played 42 h · Steam*, or open the detail sheet for *Played 42 h · Steam · last played 3 days ago*. A session starts when you launch from Harbor and ends when the game's process is gone (checked every few seconds), so it covers every kind of entry, and the time on the clock is written to disk as it accrues. Sessions are matched both by install folder and by executable name, because Windows hides the path of anything running elevated — which is how most repacks and plenty of store games start — and store entries learn the executable names inside their install folder when they launch. While Harbor is open it also watches the installed library in the background, so a game started straight from Steam, Epic, or a desktop shortcut is picked up on its own: a match has to hold for two checks before it counts, and the time is credited from the moment the game first appeared.
- **Launcher playtime:** each client's own records are imported on top of Harbor's counting, so hours played before Harbor existed still show: Steam's counter and last-played date (Web API when a key is set, otherwise `userdata/<id>/config/localconfig.vdf`), GOG Galaxy's `GameTimes` and `LastPlayedDates` tables in `galaxy-2.0.db` — read from a snapshot, so the live file is never touched, and including the time Galaxy tracks for linked stores — and the `totalTimePlayed` counter Prism, PolyMC, and MultiMC write into each instance's `instance.cfg`. The larger of the client's number and Harbor's own wins, so the same session is never counted twice, and the label beside the number says where it came from (*Steam*, *GOG Galaxy*, *Prism*, or *tracked by Harbor*). Epic, Xbox, EA, Ubisoft, and Battle.net keep playtime on their servers and expose no local copy, so those titles rely on Harbor's tracking. Statistics live in `playtime.json` in the data folder.
- **Most / least played:** the same sort control orders any grid by tracked time, either **Most played** (longest first) or **Least played** (unplayed titles first), with name order breaking ties. It applies to installed cards, the Ready to install shelf, and Hidden, and the choice is remembered.
- **Two sticky bars:** the launcher strip owns the full width of the Library header — no controls crowd it, so every launcher tile fits without horizontal scrolling — and the search, sort order, and box-art slider live in their own row beneath it, directly above *Installed games* (below the launcher hero when a launcher is open). Scrolling keeps the tiles pinned at the top with the control bar parked right under them, each on a frosted surface so covers slide under a visible edge instead of being sliced off by the top of the window. Card art is pinned inside its rounded frame, so the artwork never creeps over the card's outline.
- **Search:** a compact magnifier in the control bar under the launcher tiles expands on click to about three characters and grows to the right as you type, filtering both the installed grid and the Ready to install shelf. Escape or the × clears it.
- **Hide vs remove:** Steam, Epic, Xbox, and other launcher entries are never deleted from your account — right-click → *Hide from library* moves them to the **Hidden** filter, where a double-click (or *Show in library*) brings them back. Hand-added **Exe** entries can also be removed permanently, which deletes only the shortcut.
- **Cover art fitting:** every card is composed into 2:3 box art by one built-in compositor, whatever the source. Portrait art (Steam capsules, Epic tall boxes, Xbox posters, LaunchBox scans) is scaled to fill and centre-cropped; square or landscape art (Modrinth and Minecraft instance icons, store banners) keeps its whole frame over a blurred wash of itself, so no tile ever shows letterbox bars. Covers are stamped with the pipeline version they were built with, so a scan silently rebuilds older cards in place — launcher art is re-composed from its own source, and nothing hits the network during the upgrade. Right-click any game and choose **Refit box art** to rebuild one card from official sources (launcher art → store art → Steam capsule → LaunchBox), or run **Settings → Box art fit → Repair cover art** for the whole library.
- **Missing box art:** covers that Steam, Epic, Xbox, or an executable can't provide are filled from the LaunchBox Games Database. Harbor downloads its metadata once on request (Settings → Game library, ~110 MB), keeps a compact 38k-cover index, and fills gaps automatically on later scans. Matching handles subtitles, DLC/season/beta/tool suffixes, and roman numerals, so those entries inherit the base game's cover. Cards built from landscape art keep looking for real portrait box art on later fills. Cards also self-heal: if a remote cover fails to load, Harbor retries with LaunchBox art and then the game's Steam store header instead of leaving the tile blank.
- Edit any installed entry: rename it, attach or change the executable, write notes, upload custom box art, or open its store page. Owned-but-not-installed games can't be edited until they're installed.
- The Game Pass shelf reflects the Store's cached licenses: if the Microsoft Store hasn't synced recently (Store → Library), newly added or expired titles may take a while to appear or disappear. Installed Xbox titles always come straight from the drive scan.

### Sites

- Pin any website as a tile — adjustable from 48 to 96 px, in three shapes from **Settings → Appearance**: **Circle** (Discord-profile style), **Rounded** (a soft squircle) and **Box art** (2:3, the shape of a game cover, where the icon size is the height and logos are fitted whole inside the frame). Icons are automatic or custom uploads. Drag a tile to reorder your sites; an accent line shows where it will land, and the order is saved. Automatic icons come from the site's own artwork: web-app manifest icons (often 512 px), apple-touch-icon, then sized `<link rel="icon">` entries. Transparent or uniform padding is trimmed so the logo fills the circle, and **Refresh icons** (header, or right-click → *Refresh icon*) re-fetches them without touching custom uploads.
- **Site folders:** drop one site's circle onto another and they group into a Start-menu-style folder. The folder is a tile in the same shape — its sites appear as smaller circles inside (up to four, with a `+N` badge beyond that) and the folder name sits underneath in plain text. Click it to open the folder, rename it inline, remove individual sites, or ungroup the whole thing. Folders drag and reorder like any other tile, and a folder with fewer than two sites removes itself.
- Pages open in an embedded browser with back/forward/reload, an address bar, and a full-bleed layout. Each site opens in its own tab: a tab strip sits above the address bar, tabs keep their page (video included) while you switch, the saved site icon and the page title label them, a spinner marks loading tabs, × closes one tab, and opening a site that is already up jumps to its tab instead of duplicating it **or reloading it** — the page stays exactly where you left it. The **Sites** button at the right end of the strip drops back to the site grid without closing anything, so you can pick another site and it opens as an extra tab beside the ones already running, and the grid's **Open tabs** button (with a count) takes you back to the tabs without opening anything new. Switching to another sidebar tab and back returns you to exactly where you were — the page you were watching (video still on it) or the grid, whichever you left showing. Open tabs are saved when the launcher closes and restored on the next launch — the tab you were on comes back loaded, the rest restore lazily and load the moment you click them. Closing the last tab (with its × or the toolbar ×) returns you to the site grid and clears the saved tabs.
- **Links open as tabs, and right-click works.** A link with `target="_blank"`, a site's own `window.open`, or *Open link in new tab* from the menu opens another Harbor tab instead of a stray window; background popups that scripts fire on their own are still ignored, so sites cannot spawn tabs behind your back. Right-click anywhere on a page for a real menu: **Save image as…** (downloads with the tab's cookies and referer, falls back to a second network stack when the ad filter cancels the request — so a blocked `ERR_BLOCKED_BY_CLIENT` no longer stops the save — then reveals the file), *Copy image*, *Copy image address*, *Open image in new tab*, link actions, cut/copy/paste in text fields, copy for selected text, back/forward/reload, *Copy page address*, *Open page in default browser* and *Inspect element*.
- **Sign-in pages are left untouched.** Anything that looks like an authentication flow (`accounts.google.com`, Microsoft/Apple/Auth0/Okta logins, `/login`, `/signin`, `/oauth2`, `x.com/i/flow/login`, store login pages, and so on) loads exactly as the provider built it: no recolouring, no ad filtering, no injected CSS or scripts. OAuth popups are allowed to open in their own window so "sign in with …" flows complete.
- Dark Reader recolors pages to Harbor's palette, with a toggle in Settings → Appearance. Video sites that ship their own dark theme (YouTube, Twitch, Netflix, Prime Video, Disney+, Max, Hulu) are left alone — recoloring YouTube's player layers painted a dark rectangle over the video.
- Built-in ad and tracker blocking using EasyList, EasyPrivacy, and uBlock-style filter lists.
- Right-click a site for Open, Open in default browser, Edit, Copy link, **Route downloads through FDM**, and Remove. Right-click a folder for Open, Rename, and Ungroup.
- Switching tabs keeps the page exactly where you left it.

### Themes

- Accent colors and custom image, GIF, or video wallpapers with adjustable dim and blur. The **Themes** header stays pinned while the page scrolls — title, subtitle and a ghost **Remove** button at the top right, exactly like Settings' Save button — so the wallpaper can be cleared from anywhere without scrolling back. There is no second Remove button in the wallpaper card; the pinned one is disabled when no custom wallpaper is set.
- **Wallpaper Engine:** scans your Steam Workshop library, shows previews, and plays video and web wallpapers directly inside Harbor. Web wallpapers run in a sandboxed iframe; scene and application wallpapers open in Wallpaper Engine.
- **Online themes:** quick links to **BetterDiscord Themes** (with a Detected / Not installed chip) and the **Wallpaper Engine Workshop**, plus a Vencord detection row (no button) that shows whether its theme folder was found. *Visit* opens the site in your browser; then paste a direct `.theme.css` / image / video link or use *Install file…*. Downloads are saved to `data/themes` or `data/wallpapers`, applied immediately, and downloaded Discord themes appear in the normal theme list with a **Harbor** source chip. Downloaded wallpapers can be re-applied or removed from the card.
- **Discord themes:** detects Vencord, BetterDiscord, and Vesktop theme folders and imports CSS themes. Applying a theme pulls its surfaces, text, accent color, and wallpaper artwork into Harbor — including themes that are just an `@import` of a hosted stylesheet, and themes whose background is a `url()` variable. Remote artwork is downloaded once and cached, so it loads offline and applies instantly on launch. Optionally inject the same CSS into Discord pages opened inside Harbor (experimental).

### Downloads

- **qBittorrent:** live progress, speeds, ETA, state, ratio, filters, pause/resume/remove, and magnet/.torrent sending.
- **Free Download Manager:** auto-detected hand-off for direct links, a manual Send to FDM panel, and an Open FDM button.
- **Direct downloads:** browser-style tracker with live progress, speed/ETA, pause/resume, cancel, open file/folder, and clear finished.
- Non-FDM downloads use a native Save As dialog, remembering your last chosen folder for the session.

### Local-first by design

- Settings, icons, box art, and shortcuts live in a plain local data folder.
- No telemetry, no accounts, and no site presets.
- Embedded pages are the sites you choose; Harbor doesn't scrape them or inject download buttons.

## Built with

| Layer | Technology |
| --- | --- |
| Desktop shell | Electron 33 |
| UI | React 18, TypeScript, Vite |
| Icons | Lucide |
| Ad blocking | [Ghostery adblocker](https://github.com/ghostery/adblocker) — EasyList/EasyPrivacy/uBlock-compatible |
| Torrents | qBittorrent Web API |
| Direct downloads | Free Download Manager CLI + Electron download API |
| Themes | Wallpaper Engine workshop scan, Vencord/BetterDiscord CSS themes |

## Getting started

### Requirements

- **Node.js 20+**
- Windows 10/11 (primary target)
- Optional: qBittorrent with the Web UI enabled
- Optional: Free Download Manager 6+

### Run from source

```bash
git clone https://github.com/GMAK3R/harbor-launcher.git
cd harbor-launcher
npm install
npm run dev
```

`npm run dev` starts Electron with renderer hot reload.

> Recent npm versions can block install scripts. If Electron won't start after `npm install`, run `npm install-scripts approve electron esbuild` and then `npm rebuild electron esbuild`.

### Build from source

No prebuilt installers are published here — build it yourself:

```bash
npm install
npm run dist
```

The installer is written to `release/` (`Harbor Setup <version>.exe` on Windows). `npm run build` compiles without packaging.

### Desktop shortcut (optional)

After building, create a shortcut to the local build:

```powershell
powershell -ExecutionPolicy Bypass -File scripts/create-shortcut.ps1
```

## Configuration

### qBittorrent

1. Open qBittorrent → **Tools → Options → Web UI**.
2. Enable the Web UI and set a username/password (default port `8080`).
3. In Harbor → **Settings → Advanced**, enter `http://127.0.0.1:8080` plus your credentials.
4. Click **Test connection**, then **Save changes**.

qBittorrent lives behind **Settings → Advanced → Show qBittorrent in Downloads**, which is off by default. When it's on, Downloads shows the connection chip (green with the version when connected, red when offline), the unreachable banner, the magnet link bar, and the torrent list. When it's off, Downloads is just Free Download Manager and the direct-download tracker; the launcher sidebar only shows the version.

Harbor supports qBittorrent 5.3+ (HTTP 204 login with `QBT_SID_<port>` cookies) as well as older releases.

### Free Download Manager

Harbor auto-detects the default FDM install, or you can choose `fdm.exe` in Settings. The Downloads panel sends links with:

```text
fdm.exe --url <link> --silent
```

Per-site routing is opt-in: right-click a site and check **Route downloads through FDM**. With it off, downloads use a Save As dialog and appear in the Direct downloads tracker. FDM has no local progress API, so FDM-handled downloads are tracked in FDM's own window.

### Ad blocking

Embedded sites are filtered by the Ghostery adblocker using EasyList, EasyPrivacy, and uBlock Origin-compatible rules — the same open filter ecosystem Brave's blocker builds on. Lists are downloaded once and cached in the user data folder, and Harbor runs them through its own request handler instead of the library's (that handler crashes Electron's network service on YouTube). Blocking is network-only — no scripts are injected into pages — and top-level documents plus video/player hosts are never cancelled, so media sites keep working.

YouTube is handled the way Brave handles it rather than by blocking requests: a guard installed at document start wraps `fetch`/XHR for `youtubei/v1/player` and `get_watch`, deletes `adPlacements`, `playerAds`, `adSlots` and `adBreakHeartbeatParams` from the responses, and traps the inline `ytInitialPlayerResponse` assignment, so the player never schedules an ad and the video starts untouched. The guard is registered before the view's first navigation (a blank document loads first, because Electron cannot enable the debugger's Page domain until a renderer exists). Ad overlays, feed slots and banners are hidden with CSS, and if an ad ever slips through it is muted, fast-forwarded, skipped and — for the long unskippable breaks — jumped straight to its end. Toggle all of it under **Settings → Privacy**.

### Where your data lives

| Platform | Folder |
| --- | --- |
| Windows | `%APPDATA%\Harbor\data` |
| macOS | `~/Library/Application Support/Harbor/data` |
| Linux | `~/.config/Harbor/data` |

The folder contains `settings.json`, `sites.json`, `games.json`, and an `icons/` directory.

## Releases

Every release is documented in [UPDATES.md](UPDATES.md). GitHub releases are generated from the matching changelog section and contain **notes only** — no build artifacts.

Cutting a release (commit your work first):

```bash
npm run release -- "Short description of what changed"
git push --follow-tags
```

Versions climb a patch ladder: **0.68.1 → 0.68.2 → … → 0.68.5 → 0.69.0 → 0.69.1**, so the patch never passes 5 and the minor moves up instead. `npm run release -- minor "…"` forces that jump early, and an explicit version (`npm run release -- 0.70.0 "…"`) overrides the ladder entirely.

## Project structure

```text
src/
  main/        Electron main process — windows, IPC, qBittorrent, FDM, ad blocking, embedded browser
  preload/     Typed bridge and the embedded-browser theme preload
  renderer/    React UI — Sidebar, Sites, Library, Downloads, Settings
  shared/      Types shared across all processes
scripts/       Release, changelog, and shortcut helpers
.github/       CI and notes-only release workflows
docs/          Banner, logo, social preview, screenshots
```

## Design principles

- **Local-first:** everything runs on your machine; nothing is uploaded.
- **A shell, not a content source:** Harbor hosts no games or media and ships no site presets.
- **Official metadata only:** store art and details come from Steam, itch.io, GOG, and Epic store pages.
- **Predictable downloads:** torrents stay in qBittorrent; direct downloads use FDM only when you opt in per site, otherwise Chromium with Save As and a progress tracker.

## Acknowledgements

Harbor stands on the shoulders of [Electron](https://www.electronjs.org/), [React](https://react.dev/), [Vite](https://vitejs.dev/), [Lucide](https://lucide.dev/), the [Ghostery adblocker](https://github.com/ghostery/adblocker), [qBittorrent](https://www.qbittorrent.org/), and [Free Download Manager](https://www.freedownloadmanager.org/).

## Disclaimer

Harbor is a general-purpose launcher and download-control interface. It does not host, bundle, scrape, or distribute any game, media, or other content. What you add to it and what you download is your responsibility. If you're not sure whether something is legal where you live, assume it isn't.

## License

[MIT](LICENSE)
