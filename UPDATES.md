# Updates

All notable changes to Harbor are documented here. The GitHub release for each version is generated from the matching section below — releases contain notes only, no build artifacts. Build from source with `npm run dist`.

## v0.69.0 — 2026-12-27

- The presence connects as Harbor's own Discord application by default, so the icon beside your name in a voice channel is the Harbor logo. The card still reads Harbor Launcher and every link still points at the repo; the Presence app switch sends the connection back to Minecraft when you want the activity filed there.

## v0.68.5 — 2026-12-27

- The presence keeps Minecraft's application id so the activity registers as a game, while the card itself is Harbor Launcher: the title, the small badge, and every link - details, browsing line, both images and the two buttons - point at the project. Settings gains a Presence app switch for switching the connection to Harbor's own application.

## v0.68.4 — 2026-12-27

- The Discord card is titled Harbor Launcher again while the presence keeps Minecraft's application id, so the activity stays filed as Minecraft with Minecraft's icon in voice chats.

## v0.68.3 — 2026-12-27

- The Discord presence now connects with Minecraft's application id, so the activity is genuinely Minecraft — app id, store entry, game page and icon — rather than Harbor's app wearing a different name.

## v0.68.2 — 2026-12-27

- The Discord activity is spoofed back to Minecraft, so the card reads Playing Minecraft instead of the unreleased Harbor entry. The connection, the voice-chat icon and the GitHub links stay Harbor's.

## v0.68.1 — 2026-12-22

- Versioning now climbs a patch ladder: 0.68.1 through 0.68.5, then 0.69.0. No app changes in this release.

## v0.67.11 — 2026-12-22

- The Discord card carries the sidebar line in the state field again, the slot that updates live, so switching tabs moves the card with you.

## v0.67.10 — 2026-12-22

- The Discord card now reads Playing Harbor Launcher instead of Minecraft. The duplicate second line is gone: the sidebar location sits directly under the title while browsing, and Playing: <game> while a game runs. The voice-chat icon stays Harbor's.

## v0.67.9 — 2026-12-22

- The presence connects as Harbor's own Discord application again, so the icon beside your name in a voice channel is Harbor's, while the activity itself reads Minecraft. The GitHub links and buttons are unchanged.

## v0.67.8 — 2026-12-22

- The Discord card reads Playing Harbor again while the activity stays attached to Discord's Minecraft application, so the game is still spoofed. The Shows on your profile as switch was removed - there is nothing left to choose.

## v0.67.7 — 2026-12-22

- The Discord card now presents itself as Minecraft by default, with Harbor's own application still selectable under Shows on your profile as. The Registered Games helper was removed from Settings, along with the code behind it.

## v0.67.6 — 2026-12-20

- Discord Rich Presence gains a 'Shows on your profile as' switch - Harbor's own application, or Minecraft's id when you would rather the card not name a custom app. The Registered Games helper now explains why Discord's own tile can never carry Harbor's name or logo.

## v0.67.5 — 2026-12-20

- Repository screenshots no longer show a machine-specific user folder, and installer metadata credits GMAK3R

## v0.67.4 — 2026-12-20

- The Recent activity helper in Settings now opens Discord directly on User Settings -> Registered Games (discord://-/settings/registered-games), so adding Harbor is: Open Registered Games -> Add it! -> paste the copied path. The button finds the client on any PC - stable, PTB or Canary, Squirrel's app-<version> folders, machine-wide installs, or the Microsoft Store build through its protocol handler - and falls back to launching the executable with the same arguments Windows registers.

## v0.67.3 — 2026-12-20

- Fixed the Open Discord button in Settings: it now launches the client from its install folder — newest app-<version> build, the per-user stub, Squirrel's Update.exe, then machine-wide installs — instead of relying only on the discord:// protocol, which pointed at a missing stub on some PCs and produced the 'no handler' toast. Starting the executable also brings a running Discord to the front, and the deep link remains as a fallback.

## v0.67.2 — 2026-12-20

- Settings -> Discord Rich Presence now has a Recent activity helper. It explains that Discord fills that list from its own detection, then gives an Open Discord button and a Copy Harbor.exe path button so adding the launcher under User Settings -> Registered Games -> Add it! is two clicks per PC. The path is read from the running executable, so it always points at the installed build.

## v0.67.1 — 2026-12-20

- Every part of the Discord card that can be clickable now is: the details line, the state line, the large image and the small icon all use Discord's clickable-field URLs and point at the repository, with the GitHub and Releases buttons underneath. Discord does not allow a whole banner to be one link, and it hides buttons and link clicks on your own profile — friends and alt accounts see them, so check from another account.

## v0.67.0 — 2026-12-20

- The Discord card now carries clickable links: a GitHub button and a Releases button under the activity, which is the only way a profile card can point somewhere (Discord ignores arbitrary URLs on the activity itself). Also adds docs/PRIVACY.md, a plain statement of what Harbor stores locally and every outbound request it makes, so the Discord application can link a real privacy policy and the repository's LICENSE as its terms.

## v0.66.4 — 2026-12-20

- Discord Rich Presence now uses Harbor's own Discord application instead of borrowing Minecraft's app id. The card is registered to Harbor itself, so Discord shows the real application name and icon, and the activity no longer overrides the title. Art still comes from ordinary https URLs, so nothing has to be uploaded to Discord. If you ever want a different app id, set discordClientId in settings.json.

## v0.66.3 — 2026-12-17

- The Themes page now pins its whole header the way Settings pins Save: the title, subtitle and a ghost Remove button stay at the top right while everything else scrolls, picking up the frosted backing once stuck. The second Remove button that sat next to Choose image/video is gone — one Remove now lives in the header, the same size as the old card button, and it is disabled when no custom wallpaper is set.

## v0.66.2 — 2026-12-17

- The Themes page keeps its Remove button within reach. Scroll past the launcher-theme card and a frosted bar pins a Remove button to the top right, so the wallpaper can be cleared from anywhere on the page; it fades back out when the card's own button is visible again, and never shows when no wallpaper is set. Only that one button is pinned — the header still scrolls normally.

## v0.66.1 — 2026-12-17

- The Save changes button stays pinned to the top right of Settings while you scroll. The whole header (title plus button) sticks to the top of the page and picks up a frosted background as soon as the cards start sliding beneath it, so you can reach Save from the bottom of the page without scrolling back up.

## v0.66.0 — 2026-12-17

- Site tiles can now be circles, rounded squares or full box art. Settings -> Appearance has an icon shape picker next to the icon size slider: Circle keeps the Discord-profile look, Rounded gives a soft squircle, and Box art renders every tile in the 2:3 shape of a game cover — the icon size becomes the height, logos are fitted whole inside the frame instead of being cropped, and folder tiles keep their mini cluster at the narrower width. The size preview in Settings follows the chosen shape, and the setting is saved with the rest of your preferences.

## v0.65.1 — 2026-12-15

- Save image as… no longer dies with net::ERR_BLOCKED_BY_CLIENT. The save still starts in the tab's session so cookies, referer and the system proxy apply, but when the ad filter cancels that request it retries on a network stack the filter never sees, carrying the site's cookies across by hand. Data URLs are decoded directly, and a failed save reports what actually happened.

## v0.65.0 — 2026-12-15

- The embedded browser behaves like a browser now. Links that sites open with target=_blank or window.open land in another Harbor tab instead of being dropped, while scripts that fire popups in the background still get ignored, so a page cannot spawn tabs behind your back; tabs cap at twelve and an already-open URL is focused rather than duplicated. Right-clicking any page brings up a real menu — Save image as…, Copy image, Copy image address, Open image in new tab, link actions, cut/copy/paste in text fields, copy for selected text, back/forward/reload, Copy page address, Open page in default browser and Inspect element. Save image downloads through the tab's own session, so cookies and referer still apply for sites that block hotlinking, and reveals the file when it is written.

## v0.64.0 — 2026-12-15

- Box art and game details are back to the LaunchBox pipeline — IGDB and SteamGridDB are gone from the codebase. Cards use official launcher art, store art, Steam capsules and LaunchBox covers for gaps, and the detail sheet shows the store's description and screenshots again. The Settings fields, key tests, caches, IPC channels and the Refresh metadata & art action were removed with them, so there is nothing left to configure.

## v0.63.1 — 2026-12-15

- Settings → Game library now explains how to get the SteamGridDB key where the old IGDB client id/secret fields used to be: open steamgriddb.com/profile/preferences/api, sign in with Steam, press Generate API key, paste it and Save — with Test saved key, Clear cover cache and Open SteamGridDB right there. The IGDB credentials are gone from the UI (they only worked with a Twitch application); IGDB details now require keys in settings.json, so Harbor no longer spends a request on a source that cannot answer without one. Everything else stays: SteamGridDB covers fill gaps before LaunchBox, Refresh metadata & art reports which source filled the card, and LaunchBox remains the zero-setup fallback.

## v0.63.0 — 2026-12-15

- Box art now also comes from SteamGridDB, the source people on r/playnite and the LaunchBox forums point at for PC covers — and it does not need a Twitch account. Grab a free key at steamgriddb.com/profile/preferences/api (sign in with Steam, Generate API key), paste it into Settings → Game library → Box art from SteamGridDB, and Harbor uses its 600×900 grids — the exact shape of a Library card — for any game without art: GOG, itch, EA, Ubisoft, Battle.net, Epic titles the store catalog misses, and hand-added exes. It sits after the official launcher/store art and before LaunchBox, matches titles through subtitles, edition suffixes and roman numerals, caches each cover for a month, and only asks SteamGridDB about one game at a time. Right-click → Refresh metadata & art now reports which source filled the card, and the Settings block has a Test button plus its own cache reset. LaunchBox remains the zero-setup fallback, and IGDB details still light up if you ever add Twitch keys.

## v0.62.0 — 2026-12-15

- IGDB is now the metadata source for the whole Library, not just box art. Opening any game — Steam, Epic, Xbox, another launcher or a hand-added exe — shows the IGDB summary, genres, developer, publisher, release date, IGDB rating, 1080p screenshots and a link to its IGDB page, and cards that are missing art use IGDB's portrait cover (t_cover_big_2x, the same art size you get from the site). New exe entries get their cover and description the moment they are added. Steam, Epic and Xbox store data still fills in whatever IGDB lacks. Add a free Twitch application's client id and secret in Settings → Game library to use the official IGDB API — without keys Harbor reads igdb.com directly, which IGDB rate-limits after a burst. Lookups are cached for a month, Minecraft launcher instances are skipped, and Refresh metadata (IGDB) on a card's right-click menu re-pulls one game.

## v0.61.1 — 2026-12-14

- Sidebar reordering no longer needs a pixel-perfect drop. The entire rail is a drop zone now — releasing in the gap between two items, above the first one or in the empty space under the last one moves the item where you aimed, with the accent line drawn at the real landing slot. Drag state lives in refs instead of React state, so a slow first frame can no longer swallow the drop, and the site tab strip accepts drops anywhere along it the same way.

## v0.61.0 — 2026-12-14

- Hand-added Exe cards in the Library can be dragged onto each other to move them. Dropping a card puts it where the target was, the order is saved in the library (manualOrder), survives restarts and applies wherever Exe cards appear — All, Installed and the Exe tile — while the Library is in Launcher order. Name and playtime sorting still take over when selected, new Exe entries land at the end of the custom order, and cards show a grab cursor plus a highlight over the drop target.

## v0.60.0 — 2026-12-14

- Xbox library folders whose Windows package never registered — a paused, interrupted or broken Xbox app install — no longer disappear. They are detected from their manifest, matched to their Store product for the poster and description, and listed as ready to install, so opening the card and choosing Install hands off to the Store to repair or finish the download. These repair entries bypass the cross-store name dedupe, so an Xbox copy stays visible even when the same game is also owned elsewhere; once the install completes, the normal installed entry takes over the same store id.

## v0.59.1 — 2026-12-14

- Xbox detection now also reads installed game packages directly, not only the folders inside an XboxGames library. A game registered with Windows but living outside that folder (for example installed from the Microsoft Store app) is picked up from its package, matched to its manifest for the name, app id, store id and logo, and deduplicated against the folder scan. Only packages carrying MicrosoftGame.config count as games, so Store utilities, Claude, AMD software and system apps stay out of the library.

## v0.59.0 — 2026-12-13

- Two Discord art controls. A new Custom launcher image field replaces the Harbor logo on the idle card (leave it empty for the logo, and GIFs animate), and the existing custom card image is now opt-in per game: right-click any installed game and pick Discord card: box art, or Discord card: custom image. Games default to their own box art, the choice is stored on the game and survives rescans, and the two highlight which one is active.

## v0.58.2 — 2026-12-13

- Custom image uploads no longer depend on a single service. Catbox was returning 502 Bad Gateway, which surfaced as 'The image could not be uploaded'; the uploader now tries three keyless hosts in order and keeps the first URL that comes back, so PNG, JPG, GIF, WebP and AVIF files upload even when the primary host is down. If every host is unreachable the message now says so and points at pasting a direct URL.

## v0.58.1 — 2026-12-13

- The idle card's browsing line now uses the exact wording requested: Browsing Sites, Browsing Library, Selecting Theme, In Settings and Managing Downloads, mapped to the five sidebar pages. Title, logo and the Harbor Launcher line are unchanged, a running game still owns the card, and unknown pages fall back to Browsing Library.

## v0.58.0 — 2026-12-13

- The idle Discord card now follows the sidebar in real time: switching to Sites, Library, Themes, Downloads or Settings updates the second line to Browsing sites, Browsing the library, Picking a theme, Checking downloads or In settings, while the title stays Harbor and the logo stays the large image. A running game keeps the card to itself, the updates are coalesced for Discord's rate limit, and the idle card returns to whichever page you are on when the game closes.

## v0.57.2 — 2026-12-13

- The card reads Playing Harbor again. The RPC connection now handshakes through Minecraft's public Discord application instead of the app that belongs to the Steam game called Harbor, and the activity's own name override sets the title to Harbor - so the Steam store page no longer comes along with the card. Everything else is unchanged: box art, Playing: <game>, Harbor launcher, the timer, the custom image field and the idle Harbor card.

## v0.57.1 — 2026-12-13

- The Discord card's title now reads Spacewar instead of the registered application's name. Discord lets an activity override its display name, which solves the card advertising the Steam game called Harbor: the built-in app is a real game, so its name and store page were showing up. The card itself is unchanged - box art, Playing: <game>, Harbor launcher and the timer - and the custom image field still applies. The application-id field stays out of Settings, as asked.

## v0.57.0 — 2026-12-13

- The custom Discord card image can now come from a local file. A Browse... button next to the URL field opens a picker for PNG, JPG, GIF, WebP and AVIF; the chosen file is uploaded once to a keyless public host and its URL is written into the field, so it is saved with settings and can be edited or cleared like any pasted URL. Animated GIFs still animate, the size limit is 16 MB, and direct image URLs keep working exactly as before.

## v0.56.0 — 2026-12-13

- The Discord card now always uses the automatic art — trim the cover's empty borders, centre it and pad it with the cover's own edge colour — so the Fit/Fill/Stretch choices are gone. In their place, Settings → Discord Rich Presence has a Custom card image field: paste a direct https image or GIF URL and it becomes the large image for every game instead of the box art. The URL is passed through untouched (no resize proxy), so animated GIFs keep animating, and leaving the field empty restores automatic art. Invalid or non-https values are ignored.

## v0.55.0 — 2026-12-13

- New Stretch option for the Discord card art: the cover keeps its own proportions in the middle and its outer pixel columns are repeated out to the card borders, so the whole box art fills the square with no crop and no bars. Harbor composes the 600x600 square locally once per game, uploads it to catbox.moe (a keyless public host) so Discord can load it, and caches the URL — switching back to another mode stops using and uploading it. It is an opt-in fourth choice next to Auto, Fit and Fill, and any upload failure falls back to the padded fit.

## v0.54.1 — 2026-12-13

- Auto now trims each cover's own empty borders before fitting it to the card. Plenty of box art carries a plain band above the title — Black Ops II wastes 14% of its height on one — and the image service can detect and remove it, so the artwork itself ends up noticeably larger while every pixel of the cover stays visible. The trimmed art is then centred and padded with the colour sampled from its edges, so there are still no grey bars. Covers without dead space, like MiSide, come through unchanged.

## v0.54.0 — 2026-12-13

- Auto now shows the full box art with padding taken from the cover itself. Harbor samples the left and right edges of the art and fills the square with that colour, so a dark poster blends into a dark card and a colourful one carries its own colour to the edges — no more grey bars around the picture. The cover is still centred and uncropped, so the title and everything else stay visible; Fill still crops for the bigger look. The edge colour is measured once alongside the image size and cached, so it costs no extra requests.

## v0.53.2 — 2026-12-13

- Card art is centred and scaled to fit again, so the whole cover shows with even padding and nothing is cut. Auto now simply centres every cover that isn't already square — no crop, no zoom — while Fill still crops to fill the card if you prefer the bigger look. Fit does the same as Auto for every cover. The measured image size is cached, so this change applies without another download.

## v0.53.1 — 2026-12-13

- Card art is now cropped from the top instead of wherever a centre or attention crop lands, so a tall cover keeps its title and logo intact instead of looking pushed down. Auto keeps measuring each cover: square art is untouched, wide art is padded, and tall art fills the card anchored at the top; the manual Fill option uses the same anchor, and Fit still shows every pixel. Existing covers keep their measured ratio in the cache, so the new crop applies without another download.

## v0.53.0 — 2026-12-13

- Game art on the Discord card can now pick its own fit. A new Auto option — now the default — measures each cover once and decides: tall box art is cropped toward the subject and fills the card, wide art is padded so nothing useful is lost, and already-square art is passed through untouched. Fit the whole cover and Fill the card remain available beside it in Settings, and resolved art is cached with its measured aspect ratio so switching modes needs no new lookup or download.

## v0.52.0 — 2026-12-13

- The Discord card's game art can now be fitted or filled. Discord renders it in a square, so a portrait cover either keeps its whole frame with dark bars or fills the square and crops a little — Settings > Discord Rich Presence > Game art on the card picks between 'Fit the whole cover' and 'Fill the card', defaulting to Fit. Switching applies on the next presence update, and resolved art is cached as its source URL so changing modes needs no new lookup. Verified both modes return 600x600 images: Fit keeps the full cover with the launcher's background padding, Fill crops toward the most detailed area of the art.

## v0.51.2 — 2026-12-13

- Game art on the Discord card is now fitted to a square instead of being centre-cropped. Discord renders the large image as a square thumbnail, which zoomed into a portrait cover and cut off the top and bottom; Harbor now passes the art through an image proxy that fits the whole cover onto a 600x600 canvas padded with the launcher's dark background, so the full box art is visible. The first frame uses the fitted URL too, store covers and searched art both go through it, the Harbour logo badge and the idle icon are untouched, and the resolver falls back to the raw image if the fitting service can't be reached. Cached art from the previous shape is re-resolved once.

## v0.51.1 — 2026-12-13

- The Discord card no longer flips to Wallpaper Engine a few seconds after you start a game. Wallpaper Engine is classified as a tool, and the background watcher now ignores tools, dedicated servers and soundtracks entirely — they only count when you actually launch them — so an always-open live wallpaper can neither steal the card nor pad its own playtime. On top of that, a game launched from Harbor always outranks one the watcher found, so the profile switches back to Harbor when your game closes. The first frame of the card now also shows the real cover: a hand-added entry with a store link resolves its Steam capsule immediately instead of flashing the Harbor logo.

## v0.51.0 — 2026-12-13

- Exe games now get real box art on the Discord card. A hand-added executable has no public cover, so when its session starts Harbor looks the title up in Steam's public store search, checks the capsule actually exists, and falls back to the LaunchBox Games Database; the match is cached in discord-art.json so each game resolves once. The card upgrades a moment after launch, keeps Harbor's logo as the small badge, and unknown titles simply keep the Harbor logo as the large image. Store games are unchanged — their own art URL is used straight away.

## v0.50.0 — 2026-12-13

- Discord Rich Presence now works out of the box: the toggle defaults to on and the application-id field is gone. Harbor sets its card through a public Discord application named Harbor, so the header reads Playing Harbor with no setup, using the built-in id baked into the launcher. The card still switches to the game you launch (box art large, Harbor small) and back to Harbor when you quit, and a game started outside Harbor flips it too. Anyone who wants a different header name can set discordClientId in settings.json, and the toggle in Settings turns the whole thing off.

## v0.49.1 — 2026-12-13

- Discord presence now has an idle state. While Harbor is open with nothing running, the card shows Harbor itself — the launcher logo as the large image, 'Harbor launcher' with 'Browsing the library' underneath. Starting a game swaps it for the game's box art with Harbor as the small badge, and quitting the game switches the card straight back to Harbor instead of leaving the profile blank. If two games overlap, ending the newest one falls back to the other until that closes too.

## v0.49.0 — 2026-12-13

- Discord Rich Presence: while a game is running, Harbor puts it on your Discord profile — the game's box art as the large image, Harbor's logo as the small badge, 'Playing: <game>' with 'Harbor launcher' underneath, and a live session timer that clears when you stop. It rides the same session tracking as playtime, so titles started from Steam, Epic, or a desktop shortcut show up too. Images are external URLs, so no Discord art assets are needed: create an application in the Discord developer portal, paste its Application ID into Settings, and flip the toggle. The connection is a small built-in IPC client — no new dependency — that reconnects when Discord restarts and stops retrying if Discord rejects the id.

## v0.48.0 — 2026-12-13

- Playtime no longer depends on how a game was started. While Harbor is open it watches the installed library in the background, so launching from Steam, Epic, GOG, or a desktop shortcut still counts: a game's process has to stay visible for two checks before a session opens, and the time is credited from the moment it first appeared, so helper processes and quick launcher flashes never add hours. Launch sessions still start the instant you press Play. This closes the gap behind Momentum Mod and PRAGMATA showing no time, and combines with the name-based matching added in 0.47.0 so elevated games are recognised even when Windows hides their path. Process polling drops to every 20 seconds when nothing is running and tightens to 5 seconds during play.

## v0.47.0 — 2026-12-13

- Playtime now tracks games that Windows hides from the process list. Anything started elevated — most repacks, and plenty of store games — has no readable executable path, so sessions are also matched by executable name: the shortcut's own exe, the sibling executables beside it (single-player, multiplayer, zombies), and the exe names found inside a store game's install folder. Black Ops 2 and similar hand-added games are counted from launch now. Apps unlocked through LuaTools, SteamTools, BetterSteamTools and their forks are also detected: Harbor reads the Lua scripts in Steam's config/stplug-in (plus config/lua, config/stUI and steamapps), takes the title from the script header or the public store API, and lists them as owned Steam games with box art, so they can be installed, launched, and tracked like anything else. Empty playtime rows are pruned as well.

## v0.46.0 — 2026-12-13

- Playtime now comes from each launcher's own records wherever the client keeps them locally, so hours played before Harbor existed and sessions started outside Harbor still count. Steam was already covered; GOG Galaxy's GameTimes and LastPlayedDates tables are now read from a snapshot of galaxy-2.0.db (never touching the live file), and Prism, PolyMC, and MultiMC instances contribute the totalTimePlayed counter from their instance.cfg. The detail sheet and card hover name the source beside the number — Played 71 h · Steam, · GOG Galaxy, · Prism, or · tracked by Harbor — and the launcher's number and Harbor's own are merged by the larger of the two so nothing is counted twice. Epic, Xbox, EA, Ubisoft, and Battle.net keep playtime server-side with no local copy, so those titles still use Harbor's tracking.

## v0.45.0 — 2026-12-13

- The Library now tracks how long you have played each game. Time is counted while a game launched from Harbor is running and written to disk as it accrues, so it covers Steam, Epic, Xbox, GOG, Minecraft and hand-added executables alike; hover a cover for the total, or open the detail sheet for the total plus when you last played. Steam titles also import Steam's own playtime and last-played date (Web API when a key is set, otherwise the client's localconfig file) and the larger of the two wins, so nothing is double-counted and hours from before Harbor still show. The sort control gained Most played and Least played orders for the installed grid, the Ready to install shelf, and Hidden.

## v0.44.1 — 2026-12-13

- The launcher strip now owns the whole top bar of the Library, so every launcher tile fits side by side without the search, sort, and box-art controls crowding it into a scroll. Those controls moved into their own row directly above Installed games — under the launcher hero when a launcher is open — and still pin beneath the tiles while you scroll, so the size slider and search stay reachable however far down the grid you are.

## v0.44.0 — 2026-12-13

- The Library can now be sorted by name. A sort control beside the box-art slider offers Launcher order, Name A–Z, and Name Z–A for the installed grid, the Ready to install shelf, and the Hidden filter, including when you open a single launcher. Names are compared the way a person reads them — case and accents ignored, numbers in natural order — and the choice is saved with your settings, so it survives switching tabs and restarting the launcher.

## v0.43.0 — 2026-12-12

- Content types now work on any PC and can be corrected by hand. Names that are structurally a demo, playtest, open beta, dedicated server, soundtrack or tool win over the store type (Valve lists betas as ordinary games, which is why open betas and servers were all showing as Games), the store catalogue fills in the rest in the background, and a new right-click Content type... dialog lets you set an entry's type manually - that choice survives rescans, and Automatic restores detection. Wallpaper Engine and other tools import as Tools instead of being filtered out.

## v0.42.1 — 2026-12-12

- The content-type row now appears for any store or launcher selection, even when that library currently holds only games, so the sort is visible instead of hidden behind a count check. Chips for Demos, Tools, Servers, Soundtracks and Other appear as soon as the library has entries of those types.

## v0.42.0 — 2026-12-12

- The Library can now sort a launcher's entries by what they are: Games, Demos, Tools, Servers, Soundtracks or Other, with counts, in a chip row between the installed grid and Ready to install. The filter applies to both shelves. Types come from Steam's store catalogue (fetched in the background and cached), with a name-based fallback, so dedicated servers, demos, applications like Wallpaper Engine and soundtracks are separated from normal games. Wallpaper Engine is no longer filtered out of the Steam import.

## v0.41.0 — 2026-12-12

- The sidebar destinations (Sites, Library, Themes, Downloads, Settings) can be dragged up or down to change their order, with an accent line showing the drop position; the order is saved in settings and restored on launch. Site tabs in the browser strip can be dragged left or right the same way, and that order is saved with the tab session.

## v0.40.3 — 2026-12-12

- Leaving the Sites tab and coming back now returns you to the page you were on, not the site grid. The browser's open/closed state lives with the app instead of the Sites view, so a video you were watching is still there on its tab when you switch back from Library or Settings; if you had gone back to the grid, that is what you come back to. Closing the last tab still drops you to the grid.

## v0.40.2 — 2026-12-12

- Closing the last site tab now returns you to the normal Sites grid instead of leaving an empty browser shell behind. The saved tab session is cleared at the same time, so the next launch starts on the grid.

## v0.40.1 — 2026-12-12

- Clicking a site that is already open no longer reloads it. The tab is simply brought to the front, so a video keeps playing and the page stays where you left it instead of jumping back to the site's home page. Opening a site with no tab still creates one as before.

## v0.40.0 — 2026-12-12

- Site tabs now survive a restart. The launcher saves the open tabs (and which one was active) when it closes and restores them on the next launch: the tab you were on loads straight away and the others load the moment you click them. Returning to Sites from another sidebar tab shows the site grid instead of jumping back into a page, and the grid has an Open tabs button with a count so you can go back to your tabs without opening a new site.

## v0.39.1 — 2026-12-12

- Added a Sites button at the right end of the browser tab strip. It takes you back to the launcher's site grid without closing any tabs, so you can pick another site and it opens as an additional tab next to the ones already open; switching back to an earlier tab keeps its page running.

## v0.39.0 — 2026-12-12

- Sign-in and authorisation pages now load exactly as the provider built them. Harbor detects them by host and path (accounts.google.com, Microsoft/Apple/Auth0/Okta logins, /login, /signin, /oauth2, x.com/i/flow/login, store login pages and similar) and skips everything it normally applies: Dark Reader stays off, ad filtering does not touch the tab or the provider's hosts, no CSS or scripts are injected, and the Discord theme injection is skipped. OAuth popups such as 'Sign in with Google' are allowed to open in their own window so the flow can finish.

## v0.38.0 — 2026-12-12

- The embedded browser opens every site in its own tab now. A tab strip sits above the address bar with each site's icon, page title and a loading spinner; clicking a tab switches to that page with its state intact (a YouTube video keeps playing while you look something up), the x on a tab closes just that one, and opening a site you already have open jumps to its tab instead of duplicating it. Closing the last tab returns to the Sites grid, and the toolbar's close button still exits the browser entirely.

## v0.37.2 — 2026-12-12

- Long unskippable YouTube ads are fixed. The document-start guard that scrubs ad placements only installed reliably after the view had loaded something once, so the very first YouTube page opened in a session kept its inline ad data - which is how a four-minute unskippable ad could slip through. The embedded view now boots a blank document first, installs the guard, and then loads the site, so every page including the first one is covered. The in-page fallback also jumps long unskippable breaks straight to their end now, instead of playing them out.

## v0.37.1 — 2026-12-12

- YouTube ads that still slipped through are fixed. The response guard read XHR bodies through responseText, which throws for responseType 'json' - those player responses were never scrubbed, so an ad could still be scheduled; each response shape is now read the way the page reads it. As a backstop, Harbor now presses YouTube's own skip button automatically when an ad does appear (real skip controls only, never ad links, so the page can't be navigated away). Verified that the guard is installed before page scripts, that the inline ytInitialPlayerResponse and the /youtubei/v1/player response both arrive with no ad keys, and that playback starts without an ad.

## v0.37.0 — 2026-12-12

- YouTube ads are now removed the way Brave removes them: instead of blocking requests and breaking the player, Harbor installs a guard before the page loads that scrubs YouTube's player responses (youtubei/v1/player, get_watch and the inline ytInitialPlayerResponse) of adPlacements, playerAds, adSlots and adBreakHeartbeatParams. No ad is ever scheduled, so videos start clean with no muted pre-roll and no black frames; CSS hides the remaining ad slots, and a muted fast-forward fallback stays for anything that slips through. Verified on the packaged build: the player response has no ad keys and ad-showing never turns on.

## v0.36.5 — 2026-12-12

- Fixed the black rectangle that covered YouTube videos. Dark Reader was recoloring YouTube's player layers, and its dark-scheme background ended up on top of the video, leaving only thin slivers of the picture visible at the top and bottom. Sites that ship their own dark theme and player (YouTube, Twitch, Netflix, Prime Video, Disney+, Max, Hulu) are no longer recolored; everything else still follows the Dark Reader toggle.

## v0.36.4 — 2026-12-12

- YouTube plays again in the embedded browser with ad blocking on. The ad blocker no longer touches YouTube's own traffic - blocking an ad creative made the player abandon the video - so YouTube is exempt from network filtering and its ads are muted, fast-forwarded and have their slots hidden inside the page instead. Ad blocking on every other site is unchanged, and the blocker now runs through Harbor's request handler so the crash from the library's own handler is gone. Background window.open calls are also dropped instead of replacing the page you are watching.

## v0.36.3 — 2026-12-12

- YouTube works in the embedded browser again with the ad blocker on. The blocking library's own Electron request handler was crashing Chromium's network service (access violation) as soon as a YouTube page loaded, and its cosmetic filters injected a script that YouTube's Trusted Types policy rejects. Harbor now runs the same EasyList/EasyPrivacy engine through its own request handler, network-only, and never cancels top-level documents or video/player hosts, so playback can't break. YouTube's in-stream ads are muted, sped up, skipped and their overlays hidden inside the page, and the feed/banner ad slots are hidden with CSS; ads and trackers on every other site are blocked as before.

## v0.36.2 — 2026-12-12

- Fixed the clipped outline on the Library filter tiles. The launcher strip scrolls horizontally with its vertical overflow hidden, and its 2px top padding was smaller than the selected tile's 2px lift plus its 2px accent ring, so the ring and the tile's rounded top corners were sliced off by a straight line. The strip now has real headroom (8px top, 6px sides), so the active and hovered outlines stay whole at both ends of the scroll. Also includes the v0.36.1 fix: card art pinned inside its rounded frame and a toolbar that sticks to the top of the Library.

## v0.36.1 — 2026-12-12

- Box art no longer gets clipped at the top of the Library. Every cover is pinned inside its card's rounded frame so the artwork can't ride over the outline or lose its top rows, and the Library toolbar (launcher tiles, search, art-size slider) now sticks to the top of the page on a frosted surface while you scroll - covers and tiles slide under a visible edge instead of being sliced by an invisible line at the top of the window. Section jumps like Browse installed games account for the stuck toolbar.

## v0.36.0 — 2026-12-12

- Every Library card is now composed by one built-in cover pipeline. Portrait art (Steam capsules, Epic tall boxes, Xbox posters, LaunchBox scans) is scaled to fill the 2:3 card with a centre crop, while square or landscape art (Modrinth/Minecraft instance icons, store banners) keeps its whole frame over a blurred wash of itself — no card ever shows letterbox bars again. Covers store the pipeline version they were built with, so a scan rebuilds older cards in place without extra downloads, and entries built from landscape art keep looking for real portrait box art. Right-click a game for Refit box art, or run Settings → Box art fit → Repair cover art to rebuild the whole library.

## v0.35.0 — 2026-12-12

- Modrinth App instances now show their real pack icons and custom icons. Harbor reads the app's SQLite app.db read-only through Windows' built-in winsqlite3.dll (no extra dependency) to get each profile's display name and icon path, uses the cached pack/custom icon as the card cover, and refreshes both the cover and cached icon when that source changes. Existing entries adopt the Modrinth display name while custom renames are preserved. Other Minecraft launchers use their instance icon.png as the card cover when present. Verified with the live BedrockJava profile: the card shows the actual pack art in a 420x630 cover, a simulated icon change rebuilds it, and subsequent scans are idle.

## v0.34.0 — 2026-12-12

- Launcher tiles now show real app logos instead of letters: Steam, Epic Games, Xbox, GOG, Ubisoft Connect, EA app, Battle.net, Rockstar Games, Modrinth, CurseForge, itch.io, and Amazon Games. The brand SVGs are bundled locally with the app so the tiles work offline, and All/Installed/Exe/Hidden keep their glyphs. Launchers without a bundled mark (Prism, PolyMC, MultiMC, ATLauncher, GDLauncher, Technic) keep their branded monogram fallback. Brand-icon attribution and licensing are documented in src/renderer/src/assets/launchers/README.md.

## v0.33.0 — 2026-12-12

- The Library's text filter chips are now launcher box-art tiles: All, Installed, each store/launcher that actually has entries (Steam, Epic, Xbox, GOG, Modrinth, CurseForge, Prism, PolyMC, ...), then Exe and Hidden. Tiles carry per-library installed counts and keep their brand art. Clicking a launcher opens its page with the installed grid, a hero showing installed/ready counts, a Browse installed games button, and a Ready to install jump when owned games exist; scrolling reveals that launcher's ready-to-install shelf. The Installed tile is the non-launcher quick view of installed games across all libraries. Hidden still only appears when a store/launcher library or installable game exists, manual-only libraries still show just All and Exe, and the selected launcher is remembered. Verified on the real library (15 installed, Xbox showing 5 installed + 484 ready) plus mixed, installed-only, saved-filter, and manual-only tests.

## v0.32.0 — 2026-12-12

- Library filters now follow what's actually installed. The chip row lists All, then only the stores and launchers that have entries (Steam, Epic, Xbox, and each detected launcher by name), then Exe and Hidden. The generic Other chip is gone; each launcher gets its own chip. Hidden only appears when a store/launcher library or installable game exists — a manual-only library shows just All and Exe. Filters still persist, including per-launcher selections. Minecraft launchers are now part of the scan: Prism, PolyMC, MultiMC, and ATLauncher instances import with their names and launch via --launch; Modrinth App profiles launch through modrinth://launch/instance/<id>; CurseForge, GDLauncher, and Technic instances are listed and open their launcher (no per-instance CLI exists). FTB App, HMCL, and the standalone Minecraft Launcher are detected in Settings. Verified against the real Modrinth App profile on this PC and synthetic fixtures for every provider, plus filter tests for mixed and manual-only libraries.

## v0.31.0 — 2026-12-12

- The Library now finds games from launchers Harbor doesn't integrate directly. Scans read local launcher state for GOG Galaxy (registry), Ubisoft Connect (Installs registry), EA app/Origin (EA Games and Origin Games keys plus installer manifests), Battle.net (Agent product.db protobuf), and Rockstar Games Launcher (uninstall entries). Installed titles import with their launcher badge under a new Other filter, get icons from the launcher/exe, use LaunchBox art when available, and launch through the store URI (uplay://, origin2://, battlenet://) or the game executable. Settings → Game library gains a Detected launchers list with game counts; Amazon Games, itch.io, Bethesda.net, Riot Client, and Humble App are also detected and marked as import-not-supported instead of being silently ignored. Launcher entries are idempotent across scans and can be hidden like other store entries.

## v0.30.1 — 2026-12-12

- Fixes missing box art on the Game Pass Ready to install shelf. The Microsoft Store catalog returns protocol-relative image URLs (//store-images...), which cannot load from Harbor's file:// renderer, so the shelf showed grey placeholders. Poster and screenshot URLs are now normalized to https://, and any scan repairs the image URL on Game Pass entries that were already imported instead of adding duplicates. Verified against the live library: all 470 ready-to-install titles now display their Store posters.

## v0.30.0 — 2026-12-12

- Game Pass games now fill the Ready to install shelf. Harbor reads the Microsoft Store's local entitlement cache to find every PC Game Pass, Game Pass Premium, and EA Play title licensed to this PC — no Xbox sign-in — fetches their names, descriptions, and poster art from the public Store catalog, and filters out console-only SKUs (bundle editions like Flight Simulator 2024 are resolved through their PC child). The shelf uses the same greyed cards, Xbox badges, filters, and search as Steam/Epic owned games, is paged 60 at a time, and caches metadata for 12 hours. Install opens the Microsoft Store product page so the Store/Xbox app handles the download; installed titles are excluded and return to the shelf if uninstalled. On the reference account the shelf lists 470+ playable Game Pass titles.

## v0.29.0 — 2026-12-12

- Xbox app support lands in the Library. Harbor scans installed Xbox app / PC Game Pass games from every drive's XboxGames library, custom install folders listed in .GamingRoot, and mod-enabled copies under ModifiableWindowsApps by reading each title's MicrosoftGame.config and AppxManifest.xml — no access to WindowsApps needed. Games import with Microsoft Store poster box art, screenshots, and descriptions, carry an Xbox badge, get their own Xbox filter, and launch through shell:AppsFolder with the same app id the Xbox app uses, so licensing and saves behave normally. Scan stores and the on-launch scan include Xbox alongside Steam and Epic. Owned-but-not-installed Game Pass titles are not mirrored because that needs an Xbox account; installed games import automatically.

## v0.28.4 — 2026-12-12

- The Advanced toggle now controls the entire qBittorrent panel in Downloads, not just the connection status. With 'Show qBittorrent in Downloads' off (the default), the tab shows only the Free Download Manager card and the direct-download tracker — no magnet link bar, filter chips, torrent list, connecting state, connection chip, unreachable banner, or sidebar torrent badge, and the subtitle reads as FDM-only. Turning the toggle on restores the full torrent panel.

## v0.28.3 — 2026-12-12

- The qBittorrent connection chip in the Downloads header and the 'Could not reach qBittorrent' banner are now opt-in. The Advanced checkbox, 'Show qBittorrent status in Downloads', is unchecked by default, so a configured but unreachable Web UI no longer adds a red chip or error banner anywhere in the launcher. Check it and save to bring both indicators back; existing settings files without the key pick up the new default.

## v0.28.2 — 2026-12-12

- The launcher sidebar no longer shows a qBittorrent status line — its footer is just the Harbor version. Connection state now lives only in the Downloads tab: the header chip and the 'Could not reach qBittorrent' banner, both controlled by a new Advanced checkbox, 'Show qBittorrent status in Downloads'. It defaults on, is saved with Settings, and hiding it leaves Downloads with only the torrent list and direct-download tracker.

## v0.28.1 — 2026-12-12

- Settings now leads with About — rewritten to call Harbor a launcher with a game library, site shortcuts, and a download manager, with no BitTorrent wording. The qBittorrent Web UI connection moved out of the main list into a collapsed Advanced section at the bottom of Settings, ready for Web UI URL, credentials, and Test connection. The sidebar status line is now gated on qBittorrent being configured: unconfigured installs show only the version, while a configured connection shows a green dot with the qBittorrent version when online or a red 'qBittorrent offline' line when it can't connect. The Downloads empty state points to Settings → Advanced and the README setup steps follow the new location.

## v0.28.0 — 2026-12-12

- Site folders: drag one site's circle onto another and Harbor groups them Start-menu style. The folder keeps the same circular tile, showing its sites as smaller circles inside (up to four, with a +N badge past that) and its name in plain text underneath. Click a folder to open it, rename it inline, remove sites one by one, or ungroup the whole folder; drag folders to reorder them like any tile. Folders persist in folders.json and one that falls below two members removes itself. Plain clicks still open sites, and drops on a tile's name reorder instead of grouping.

## v0.27.0 — 2026-12-12

- Sites can now be reordered by dragging a tile. A pointer-based drag starts after a small movement from anywhere on the tile (including the icon), an accent line shows whether it will drop before or after the hovered tile, and the new order is saved to sites.json. A plain click still opens the site, and the drag guard prevents an accidental open after a drop.

## v0.26.2 — 2026-12-11

- The game preview sheet is now compact and scroll-free: the hero image is capped (220 px / 30vh), thumbnails and gaps are smaller, and the description is limited, so the Play button is visible without scrolling. Play/Install is now just slightly larger than Visit store page instead of double size, still right-aligned and in the theme accent.

## v0.26.1 — 2026-12-11

- The game preview sheet now has just two actions: Visit store page on the left, and a double-size Play (or Install for owned games) button on the right in the theme accent color. Edit, Hide, and Remove were removed from the sheet and remain available in the card's right-click menu.

## v0.26.0 — 2026-12-11

- Library cards now open a preview sheet instead of launching immediately. The sheet fetches store screenshots and a short description — Steam app-details for Steam games, Epic catalog featuredMedia for Epic games — and shows the store badge, review, and owned state with a theme-accented Play or Install button. Store page, Edit, Hide, and Remove sit beside it. Preview lookups are cached for an hour so reopening a game is instant.

## v0.25.4 — 2026-12-11

- The Library now remembers what you were viewing. Its store filter (All/Steam/Epic/Exe/Hidden) and search text survive switching to Settings and back, and are saved in settings so they come back after closing and relaunching Harbor.

## v0.25.3 — 2026-12-11

- Epic games without a cover now match more intelligently against the LaunchBox index. Subtitles after a colon, DLC/season/beta/tool suffixes, and roman numerals (Chivalry II) are stripped or normalized until the base game is found, so those entries inherit its box art. Every previously artless Epic title in your library now has a cover.

## v0.25.2 — 2026-12-11

- Epic owned games that Epic's catalog can't identify now fall back to LaunchBox box art instead of showing a letter tile. Death Stranding is fixed this way, along with several other owned titles, while games Epic does know (Rocket League, for example) keep their official store art. The remaining artless entries are betas, DLC, and tools that have no box art in either database.

## v0.25.1 — 2026-12-11

- The default window is now 1200x680, matching the captured window size. The Library box-art slider now defaults to its lowest setting (120 px), so fresh setups start compact; an explicitly chosen size is still remembered.

## v0.25.0 — 2026-12-11

- Library box art is now adjustable. A grid icon with a slider in the Library toolbar scales the cards from 120 to 280 px, changing how many fit per row across the installed, ready-to-install, and hidden grids. The chosen size is saved with your settings and restored on launch.

## v0.24.3 — 2026-12-11

- Harbor now opens at 1070x550 by default, matching the wide, short SPT Launcher window, with a 900x480 minimum. Page headers wrap as a group and buttons keep their labels on one line, so the Library and Themes toolbars stay tidy at that size.

## v0.24.2 — 2026-12-11

- BetterDiscord now gets the same detection as Vencord. The BetterDiscord Themes row keeps its Visit link and adds a Detected / Not installed chip based on whether BetterDiscord's theme folder exists. Vencord remains detection-only with no Visit button.

## v0.24.1 — 2026-12-11

- Trimmed the Online themes sources to just BetterDiscord Themes and the Wallpaper Engine Workshop, both with Visit buttons. Removed DiscordStyles, MotionBGS, the 18+ toggle, and all adult sources. Vencord stays as a detection-only row that reports Detected or Not installed using its theme folder, with no Visit button.

## v0.24.0 — 2026-12-11

- Added an Online themes card to the Themes tab. It lists curated sources for Discord CSS (BetterDiscord Themes, DiscordStyles, Vencord) and wallpapers (Wallpaper Engine Workshop, MotionBGS), plus an optional 18+ section behind a toggle with an age warning. Visit opens a source in your browser; back in Harbor you can paste a direct .theme.css / image / GIF / video link or use Install file… to copy one in. Downloads are saved to the launcher data folder (data/themes and data/wallpapers), applied immediately, and downloaded Discord themes show up in the normal theme list with a Harbor source chip. Downloaded wallpapers get a thumbnail library on the card with Apply/Remove, and removing the active wallpaper clears the background.

## v0.23.0 — 2026-12-11

- Site icons now use each site's own artwork instead of a small favicon service. Harbor reads the web-app manifest (often a 512 px icon), apple-touch-icon, and sized <link rel=icon> entries, picks the largest usable image, and trims transparent or uniform margins so the logo fills its circular tile — Vimm's icon, for example, was a circle on a white square and now fills the circle. This applies to every site added, and existing sites can be updated with the new Refresh icons button in the Sites header or right-click → Refresh icon. Custom uploaded icons are left untouched.

## v0.22.1 — 2026-12-11

- Text in the launcher can no longer be highlighted or copied by accident. The body uses user-select: none, so headings, cards, sidebar labels, hints, and the rest of the chrome ignore drag-selection, while inputs, textareas, and contenteditable fields opt back in — the search bar, Steam API key, qBittorrent credentials, and editors keep selecting and pasting normally.

## v0.22.0 — 2026-12-11

- Added a Library search. A small magnifier sits right after the Hidden filter chip; clicking it opens a compact field about three characters wide, and the bar grows to the right as the game name is typed (capped at 380 px) instead of opening at full size. It filters both the installed grid and the Ready to install shelf, ignores trademark symbols and punctuation when matching, and Escape or the × clears and collapses it.

## v0.21.3 — 2026-12-11

- The Steam Web API key is now masked with the usual password dots while typing or pasting. The field uses a password input with autocomplete off, so the key isn't shoulder-surfable, and it still saves and scans exactly as before.

## v0.21.2 — 2026-12-11

- Box art no longer disappears permanently when a remote image fails. Cards now retry once: Harbor looks the title up in the LaunchBox index first, then falls back to the official Steam store header, which is letterboxed into a portrait cover. If neither exists, the tile keeps its letter or install badge instead of hiding forever. This fixes Battlefield 6 (LaunchBox art) and Mage Arena (padded Steam header), and applies to the Ready to install shelf too.

## v0.21.1 — 2026-12-11

- Owned-but-not-installed games can no longer be edited. The Edit action is hidden for them in the right-click menu, and the main process rejects both metadata edits and executable changes until the game is actually installed, so store entries can't drift from what Steam and Epic report.

## v0.21.0 — 2026-12-11

- Games can now be hidden. Right-click any Steam or Epic entry and choose Hide from library: it moves to the new Hidden filter at the top, shown dimmed with an eye-off badge, and a double-click (or Show in library) brings it back. Hidden state survives rescans. Store games can no longer be removed at all — the remove option now appears only for hand-added Exe entries and the main process refuses to delete store games — so a Steam or Epic library can't be accidentally wiped. Exe entries can still be hidden or removed permanently.

## v0.20.0 — 2026-12-11

- Installed box art is back: a rendering bug where the letter fallback pushed the cover out of the card is fixed. Wide Steam header art is now letterboxed onto a portrait cover instead of being cropped into a zoomed-in slice, and existing wide covers are repaired on the next scan. LaunchBox Games Database is now the missing-art fallback: Settings → Game library can download its metadata once (~110 MB), builds a compact index of ~38,600 PC covers, fills any game Steam, Epic, or an exe could not provide art for, and replaces header-only art with real box art. The Library also gained All / Steam / Epic / Exe filters and hand-added games now show an Exe badge in the top-right corner like Steam and Epic entries.

## v0.19.0 — 2026-12-11

- The Library now has a Ready to install shelf under your installed games. Epic owned games come from the launcher's local library cache, Steam owned games from the Steam Web API once you paste a free key in Settings → Game library, and both are listed with greyed-out box art and a centered download badge. Clicking a cover opens the store client's installer (com.epicgames.launcher://…?action=installer or steam://install/…). Epic artwork is filled in progressively from the store catalog, installed/owned flags stay in sync across scans, and removing an owned entry keeps it hidden until you restore it in Settings.

## v0.18.1 — 2026-12-11

- Epic Games are now detected on the current Epic launcher. Harbor reads installations.jsonl from the launcher's data folder in addition to the older LauncherInstalled.dat, takes display names from the launcher's library cache, and fetches portrait box art from Epic's store catalog. Rocket League in particular is now imported as "Rocket League" with its cover, its store link, and launches through com.epicgames.launcher://apps/Sugar. .egstore manifests named .manifest are handled too, and scans stop calling the store after 20 seconds if it is unreachable.

## v0.18.0 — 2026-12-11

- The Library now scans your Steam and Epic installs. Steam is read from every library folder (including secondary drives) via appmanifest files, Epic from the launcher's installed-games list, and both are imported with official box art where available. Store entries launch through the client with steam://rungameid and com.epicgames.launcher:// so updates, cloud saves, and DRM keep working. Harbor scans on launch by default, the Library has a Scan Steam & Epic button, cards show a Steam/Epic badge, removed store games stay hidden until restored in Settings, and the sidebar width now saves on its own so it can't overwrite the rest of your settings.

## v0.17.0 — 2026-12-11

- Discord themes with images now work. Applying a theme like GGO Kirito pulls its wallpaper into the launcher — remote artwork is downloaded once, cached under the app data folder, and served through Harbor's media server, so it renders offline and comes back on next launch. Palette reading also got smarter: named colors and bare RGB triplets are understood, private variable names are matched after stripping colour suffixes, translucent surfaces are composited instead of flattened, .theme-light blocks no longer overwrite a dark palette, and icons/avatars/sprites are ignored when choosing artwork. The Themes tab shows an artwork thumbnail plus a toggle, and the apply button shows progress while a theme downloads.

## v0.16.0 — 2026-12-11

- Discord themes now actually restyle Harbor. Applying a theme reads its palette (following @import chains and remote stylesheets), retints every surface, the sidebar, borders, and the accent color, and caches the result so it applies instantly on the next launch. Themes that leave text to Discord fall back to Harbor's own text color, theme cards are clickable with palette swatches, and the old inject-into-Discord behavior is now a separate opt-in checkbox.

## v0.15.0 — 2026-12-11

- Added a resizable sidebar — drag its edge to widen or narrow the rail, pull it below 150 px for icon-only navigation, and the width you pick is remembered next launch. Double-click the handle to collapse or restore it.

## v0.14.0 — 2026-12-11

- Added Wallpaper Engine web wallpaper support. Web projects are served through Harbor's local media server and rendered in a sandboxed iframe, so HTML/CSS/JS wallpapers work as launcher backgrounds alongside video wallpapers. Scene and application wallpapers still open in Wallpaper Engine.

## v0.13.0 — 2026-12-11

- Added a Themes tab with accent colors, custom image/video wallpapers, dim/blur controls, Wallpaper Engine workshop integration with in-app video playback, and Discord theme management for Vencord, BetterDiscord, and Vesktop with experimental CSS injection into embedded Discord.

## v0.12.0 — 2026-12-11

- Added a browser-style Direct downloads tracker below the torrent queue. Chromium and Save As downloads show live progress, speed, ETA, pause/resume, cancel, open file/folder, and clear finished. FDM-routed downloads remain tracked in FDM.

## v0.11.1 — 2026-12-11

- Embedded-site downloads now open a native Save As dialog when the site's FDM routing is off, so you can choose the destination. The dialog defaults to Downloads and remembers the last chosen folder for the session; cancelling cancels the download. Per-site FDM routing and qBittorrent behavior are unchanged.

## v0.11.0 — 2026-12-11

- Restored automatic FDM download routing as a per-site opt-in: right-click a site and check Route downloads through FDM. Browser downloads on other sites are saved normally to Downloads. Added unique filenames for Chromium fallback downloads, completion toasts, and a checkable context-menu item. Magnet links and qBittorrent tracking are unchanged.

## v0.10.0 — 2026-12-11

- Direct downloads started inside embedded sites are now cancelled in Chromium and handed to Free Download Manager automatically. Magnet links continue to qBittorrent with live tracking unchanged. Added a Settings toggle for cookie-protected downloads and a duplicate-hand-off guard.

## v0.9.0 — 2026-12-11

- Added Free Download Manager integration in the Downloads tab: Harbor auto-detects FDM or lets you browse to fdm.exe in Settings, sends direct HTTP/HTTPS/FTP links via FDM's silent command line, and opens FDM. FDM has no local progress API, so its downloads are watched in FDM's own window.

## v0.8.0 — 2026-12-11

- Added built-in ad and tracker blocking for embedded sites using the Ghostery engine with EasyList, EasyPrivacy, and uBlock-compatible filter lists — the open ecosystem Brave's blocker is built on. Includes cosmetic filtering, a cached filter engine, and a Settings, Privacy toggle.

## v0.7.0 — 2026-12-11

- Opening a site now hides the Sites header, subtitle, and Add site button, and the embedded page fills the entire right-hand content area edge-to-edge with the toolbar on top.

## v0.6.0 — 2026-12-11

- Site tiles now have the same right-click treatment as game cards: Open, Open in default browser, Edit site (name, URL, icon), Copy link, and Remove site with a confirmation. The old hover Edit link was removed.

## v0.5.3 — 2026-12-11

- Returning to the Sites tab now preserves the page you were on instead of reloading the saved site URL. Selecting a site or reopening it still loads its saved link.

## v0.5.2 — 2026-12-11

- Fixed qBittorrent 5.3+ Web API compatibility. Successful logins now return HTTP 204 with a QBT_SID_<port> cookie; Harbor accepts both the legacy 200 Ok response and the new one, so the Downloads tab connects and no longer re-logs in on every poll.

## v0.5.1 — 2026-12-11

- Fixed embedded sites opening blank. The browser view was receiving zero-size bounds because a DOMRect was passed over IPC; bounds are now normalized to a plain rectangle, so pages fill the panel correctly.

## v0.5.0 — 2026-12-11

- Library cards are now full-bleed box art with no action icons. Hover shows the title and review score; right-click opens a Windows Explorer-style menu with Play, Open store page, Show in folder, Edit game, and Remove from library.

## v0.4.0 — 2026-12-11

- The Library now supports full game editing: attach or change executables, rename entries, write descriptions, upload custom box art, and fetch official metadata for exe-added games by searching Steam by name or pasting a Steam / itch.io / GOG / Epic link.

## v0.3.0 — 2026-12-11

- Embedded sites now render in Harbor's dark theme via Dark Reader, tuned to the app palette, with a live toggle under Settings, Appearance.

## v0.2.0 — 2026-12-11

- Added official store support in the Library: paste Steam app links or IDs, itch.io pages, GOG, or Epic Games Store links to import official box art, descriptions, and Steam review scores, with a one-click store page button. Repack and key-reseller pages are rejected.

## v0.1.0 — 2026-12-10

### Added

- Initial release: left-sidebar launcher with **Sites**, **Library**, **Downloads**, and **Settings** tabs.
- Sites: add any URL, auto-fetched favicon or custom icon upload, circular tiles with adjustable size, edit/remove, and an embedded browser panel with back/forward/reload/address bar.
- Magnet links clicked inside the embedded browser are sent straight to qBittorrent.
- Downloads: qBittorrent Web API integration with live progress, speeds, ETA, state, pause/resume/remove, delete-with-files, filters, and a paste-a-link box.
- Library: add executables with auto-extracted icons, launch them, or reveal them in Explorer.
- Settings: qBittorrent connection, icon size, data folder access, and about info.
- Repo automation: `npm run release` versioning, `UPDATES.md` changelog, CI build check, and notes-only GitHub releases on version tags.
