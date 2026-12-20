# Harbor — Privacy Policy

Harbor is a local desktop application. It has no Harbor account, no telemetry, and no analytics service. Nothing you do in the launcher is reported to the project.

## What is stored, and where

Everything Harbor knows lives in one folder on your PC:

```
%APPDATA%\Harbor\data
```

That folder holds your settings, saved sites and folders, game library entries, cached box art and icons, the optional LaunchBox index, downloaded themes and wallpapers, playtime counters, and the browser session (open site tabs). Delete that folder and Harbor starts from scratch; deleting it is also how you erase everything Harbor stored.

## Network requests Harbor makes

Harbor only talks to the internet for things you can see in the app:

- **Your own sites.** Pages you open in the Sites tab are loaded from the sites you added, exactly like a browser.
- **Store libraries.** Steam, Epic, and Xbox data is read locally; art and metadata come from those stores' public endpoints (Steam's CDN and Web API when you supply a key, Epic's public catalog GraphQL, Microsoft Store pages).
- **LaunchBox (optional).** If you use *Missing box art*, Harbor downloads the LaunchBox Games Database metadata archive once and cover images from `images.launchbox-app.com`.
- **Box art and icons.** Harbor fetches images from the store that owns the game, and loads its own logo from the project's GitHub repository.
- **Themes and wallpapers.** Theme sites and Wallpaper Engine Workshop links are opened in your browser; installing a theme or wallpaper downloads the files you chose into the data folder.
- **Downloads.** Torrents go to the qBittorrent you configured; direct downloads go through Free Download Manager or Harbor's own downloader.

Harbor does not proxy or inspect that traffic, and no request carries a Harbor identifier.

## Discord Rich Presence

If you enable *Discord Rich Presence*, Harbor talks to the Discord desktop client over its local IPC socket — no Discord token is involved or stored. The only things shared are what appears on your profile card: the launcher's name and icon, the game you are playing, the page you are on, the box art URL, and links to the project. You can turn the feature off in Settings at any time.

## Third parties

Websites you open in Harbor, stores you sign into, and Discord itself handle your data under their own policies. Harbor does not share anything with them beyond the requests described above.

## Contact

Questions or requests: open an issue at <https://github.com/GMAK3R/harbor-launcher/issues>.
