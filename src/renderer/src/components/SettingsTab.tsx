import { useEffect, useRef, useState } from 'react'
import {
  ChevronDown,
  ClipboardCopy,
  Download,
  ExternalLink,
  FolderOpen,
  Image as ImageIcon,
  Loader2,
  Waves
} from 'lucide-react'
import type {
  LauncherDetection,
  LaunchBoxInfo,
  QbConnectionSettings,
  QbTestResult,
  Settings
} from '@shared/types'
import { getErrorMessage } from '../lib/errors'

/**
 * Minecraft's Rich Presence application id. Discord's card title and icon come
 * from the application the socket handshakes with, so using this id makes the
 * card read "Minecraft" instead of "Harbor".
 */
const MINECRAFT_CLIENT_ID = '1402418491272986635'

interface Props {
  settings: Settings | null
  onSaved: (settings: Settings) => void
  notify: (message: string) => void
  version: string
}

export default function SettingsTab({ settings, onSaved, notify, version }: Props) {
  const pageRef = useRef<HTMLElement>(null)
  const [headerStuck, setHeaderStuck] = useState(false)
  const [form, setForm] = useState<Settings | null>(settings)
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<QbTestResult | null>(null)
  const [dataFolder, setDataFolder] = useState('')
  const [fdmDetected, setFdmDetected] = useState<string | null>(null)
  const [launchbox, setLaunchbox] = useState<LaunchBoxInfo | null>(null)
  const [launchboxBusy, setLaunchboxBusy] = useState(false)
  const [coverBusy, setCoverBusy] = useState(false)
  const [launchers, setLaunchers] = useState<LauncherDetection[]>([])
  const [advancedOpen, setAdvancedOpen] = useState(false)
  const [uploadingArt, setUploadingArt] = useState<'game' | 'launcher' | null>(null)
  const [exePath, setExePath] = useState<string | null>(null)

  useEffect(() => {
    setForm(settings)
  }, [settings])

  // The Settings page scrolls itself, so the header watches that scroll to know
  // when the Save button needs its frosted backing.
  useEffect(() => {
    const page = pageRef.current
    if (!page) return
    const onScroll = (): void => setHeaderStuck(page.scrollTop > 6)
    onScroll()
    page.addEventListener('scroll', onScroll, { passive: true })
    return () => page.removeEventListener('scroll', onScroll)
  }, [])

  useEffect(() => {
    window.api.settings.dataFolder().then(setDataFolder)
    window.api.fdm.info().then((info) => setFdmDetected(info.detectedPath))
    window.api.games.launchboxInfo().then(setLaunchbox).catch(() => undefined)
    window.api.games.launchers().then(setLaunchers).catch(() => undefined)
    window.api.app.exePath().then(setExePath).catch(() => undefined)
  }, [])

  const updateQb = (key: keyof QbConnectionSettings, value: string): void => {
    if (!form) return
    setForm({ ...form, qbittorrent: { ...form.qbittorrent, [key]: value } })
    setTestResult(null)
  }

  const chooseFdm = async (): Promise<void> => {
    if (!form) return
    try {
      const chosen = await window.api.fdm.chooseExecutable()
      if (chosen) setForm({ ...form, fdmPath: chosen })
    } catch (error) {
      notify(getErrorMessage(error))
    }
  }

  const chooseCustomArt = async (target: 'game' | 'launcher'): Promise<void> => {
    if (!form || uploadingArt) return
    setUploadingArt(target)
    try {
      const url = await window.api.discord.chooseCustomArt()
      if (url) {
        setForm(
          target === 'launcher'
            ? { ...form, discordLauncherArt: url }
            : { ...form, discordCustomArt: url }
        )
        notify(
          target === 'launcher'
            ? 'Launcher image uploaded — save to apply it.'
            : 'Custom card image uploaded — save to apply it.'
        )
      }
    } catch (error) {
      notify(getErrorMessage(error))
    } finally {
      setUploadingArt(null)
    }
  }

  const save = async (): Promise<void> => {
    if (!form) return
    setSaving(true)
    try {
      const saved = await window.api.settings.save(form)
      onSaved(saved)
      notify('Settings saved.')
    } catch (error) {
      notify(getErrorMessage(error))
    } finally {
      setSaving(false)
    }
  }

  const openDiscord = (): void => {
    void window.api.app
      .openDiscordRegisteredGames()
      .catch(() => notify('Discord could not be opened — is the desktop app installed?'))
  }

  const copyExePath = async (): Promise<void> => {
    if (!exePath) return
    try {
      await window.api.app.copyText(exePath)
      notify('Harbor.exe path copied — paste it into Discord’s Registered Games.')
    } catch (error) {
      notify(getErrorMessage(error))
    }
  }

  const buildLaunchbox = async (): Promise<void> => {
    setLaunchboxBusy(true)
    try {
      const info = await window.api.games.buildLaunchbox()
      setLaunchbox(info)
      await window.api.games.fillMissingArt()
      notify(
        `LaunchBox index built with ${info.games.toLocaleString()} covers — missing art was filled.`
      )
    } catch (error) {
      notify(getErrorMessage(error))
    } finally {
      setLaunchboxBusy(false)
    }
  }

  const repairCovers = async (): Promise<void> => {
    setCoverBusy(true)
    try {
      const result = await window.api.games.repairCoverArt()
      notify(
        result.repaired > 0
          ? `Rebuilt ${result.repaired} box art cover${result.repaired === 1 ? '' : 's'}.`
          : 'Every box art cover is already up to date.'
      )
    } catch (error) {
      notify(getErrorMessage(error))
    } finally {
      setCoverBusy(false)
    }
  }

  const fillMissingArt = async (): Promise<void> => {
    setLaunchboxBusy(true)
    try {
      await window.api.games.fillMissingArt()
      setLaunchbox(await window.api.games.launchboxInfo())
      notify('Missing box art fetched from LaunchBox.')
    } catch (error) {
      notify(getErrorMessage(error))
    } finally {
      setLaunchboxBusy(false)
    }
  }

  const restoreHidden = async (): Promise<void> => {
    try {
      const summary = await window.api.games.restoreHidden()
      onSaved(await window.api.settings.get())
      notify(
        summary.added > 0
          ? `Restored ${summary.added} store game${summary.added === 1 ? '' : 's'}.`
          : 'No hidden store games were found.'
      )
    } catch (error) {
      notify(getErrorMessage(error))
    }
  }

  const test = async (): Promise<void> => {
    if (!form) return
    setTesting(true)
    setTestResult(null)
    try {
      setTestResult(await window.api.qb.test(form.qbittorrent))
    } catch (error) {
      setTestResult({ ok: false, error: getErrorMessage(error) })
    } finally {
      setTesting(false)
    }
  }

  if (!form) {
    return (
      <section className="page">
        <header className="page-header">
          <div>
            <h1>Settings</h1>
          </div>
        </header>
      </section>
    )
  }

  // Empty id means Harbor's own application; anything else is an override.
  const discordIdentity =
    form.discordClientId === MINECRAFT_CLIENT_ID
      ? 'minecraft'
      : form.discordClientId.trim().length > 0
        ? 'custom'
        : 'harbor'

  return (
    <section className="page settings-page" ref={pageRef}>
      <header className={`page-header sticky-header ${headerStuck ? 'is-stuck' : ''}`}>
        <div>
          <h1>Settings</h1>
          <p className="page-subtitle">Connection, appearance, and where your data lives.</p>
        </div>
        <button className="btn btn-primary" onClick={save} disabled={saving}>
          {saving ? 'Saving…' : 'Save changes'}
        </button>
      </header>

      <div className="settings-stack">
        <div className="card">
          <h2>About</h2>
          <p className="card-sub">
            Harbor is a general-purpose launcher: a game library, a site shortcut manager, and a
            download manager. It ships with no site presets and no content.
          </p>
          <div className="about-line">
            <span>Version</span>
            <span>{version}</span>
          </div>
          <div className="about-line">
            <span>Releases</span>
            <span>Notes only — build from source</span>
          </div>
        </div>

        <div className="card">
          <h2>Free Download Manager</h2>
          <p className="card-sub">
            Harbor can send direct HTTP, HTTPS, and FTP links to FDM from the Downloads tab.
            Leave the path empty to auto-detect a default install; progress stays in FDM.
          </p>
          <div className="field">
            <label>FDM executable</label>
            <div className="editor-exe-row">
              <span className={`path-box exe-box ${form.fdmPath || fdmDetected ? '' : 'empty'}`}>
                {form.fdmPath || fdmDetected || 'Not found'}
              </span>
              <button type="button" className="btn btn-ghost btn-small" onClick={chooseFdm}>
                Browse…
              </button>
            </div>
          </div>
          <div className="form-actions">
            <span className="hint">
              {form.fdmPath
                ? 'Custom path, saved with Settings.'
                : fdmDetected
                  ? 'Auto-detected — leave blank to keep using this path.'
                  : 'Install Free Download Manager or browse to fdm.exe.'}
            </span>
            {form.fdmPath && (
              <button
                type="button"
                className="link-btn muted"
                onClick={() => setForm({ ...form, fdmPath: '' })}
              >
                Use auto-detect
              </button>
            )}
          </div>
        </div>

        <div className="card">
          <h2>Discord Rich Presence</h2>
          <p className="card-sub">
            Show the game you are playing — with its box art — on your Discord profile, with
            Harbor's logo as the small badge.
          </p>
          <label className="checkbox-row theme-check">
            <input
              type="checkbox"
              checked={form.discordRichPresence}
              onChange={(event) =>
                setForm({ ...form, discordRichPresence: event.target.checked })
              }
            />
            <span>
              Show what I'm playing on Discord
              <span className="hint">
                Works with the Discord desktop app — nothing to set up. The card switches to the
                game you launch, then back to Harbor when you quit.
              </span>
            </span>
          </label>
          <div className="field">
            <label htmlFor="discord-identity">Shows on your profile as</label>
            <select
              id="discord-identity"
              className="input"
              value={discordIdentity}
              onChange={(event) =>
                setForm({
                  ...form,
                  discordClientId:
                    event.target.value === 'minecraft'
                      ? MINECRAFT_CLIENT_ID
                      : event.target.value === 'custom'
                        ? form.discordClientId
                        : ''
                })
              }
            >
              <option value="harbor">Harbor — the launcher's own app</option>
              <option value="minecraft">Minecraft — reuses Minecraft's app</option>
              {discordIdentity === 'custom' && (
                <option value="custom">Custom app id</option>
              )}
            </select>
            <span className="hint">
              Discord takes the card's title and icon from the application it talks to. Harbor
              uses its own application, so the card says Harbor; Minecraft reuses Minecraft's
              id, so the card says Minecraft. Box art, buttons, and the small Harbor badge stay
              the same either way.
            </span>
          </div>
          <div className="field">
            <label htmlFor="discord-custom-art">Custom card image (optional)</label>
            <div className="custom-art-row">
              <input
                id="discord-custom-art"
                className="input"
                type="url"
                autoComplete="off"
                spellCheck={false}
                placeholder="https://example.com/art.png"
                value={form.discordCustomArt}
                onChange={(event) => setForm({ ...form, discordCustomArt: event.target.value })}
              />
              <button
                type="button"
                className="btn btn-ghost btn-small"
                onClick={() => void chooseCustomArt('game')}
                disabled={uploadingArt !== null}
              >
                {uploadingArt === 'game' ? 'Uploading…' : 'Browse…'}
              </button>
            </div>
            <span className="hint">
              A direct PNG, JPG, GIF, WebP, or AVIF URL, or pick a file with Browse — the file is
              uploaded once to a public host so Discord can load it, and the URL is saved here.
              Animated GIFs keep animating. Games use it only when their right-click menu is set to
              “Discord card: custom image”; leave it empty to keep automatic box art everywhere.
            </span>
          </div>
          <div className="field">
            <label htmlFor="discord-launcher-art">Custom launcher image (optional)</label>
            <div className="custom-art-row">
              <input
                id="discord-launcher-art"
                className="input"
                type="url"
                autoComplete="off"
                spellCheck={false}
                placeholder="Leave empty for the Harbor logo"
                value={form.discordLauncherArt}
                onChange={(event) => setForm({ ...form, discordLauncherArt: event.target.value })}
              />
              <button
                type="button"
                className="btn btn-ghost btn-small"
                onClick={() => void chooseCustomArt('launcher')}
                disabled={uploadingArt !== null}
              >
                {uploadingArt === 'launcher' ? 'Uploading…' : 'Browse…'}
              </button>
            </div>
            <span className="hint">
              Shown as the large image on the idle card — the one that says Harbor Launcher while
              you browse. Leave it empty for the Harbor logo; a GIF animates here too.
            </span>
          </div>

          <div className="launchbox-block">
            <h3>Recent activity in Discord</h3>
            <p className="hint">
              Discord builds <em>Recent activity</em> from the games its own client detects, so a
              Rich Presence app cannot write to it — Harbor has to be added once by hand, per PC.
              That list is Discord's own, though: the tile takes the executable's name and a
              generic placeholder icon, so it can never show Harbor's application name or logo.
              Register it only if you want the Recent activity entry; the profile card itself
              comes from Rich Presence above. <strong>Open Registered Games</strong> lands on the
              right page: press <em>Add it!</em> and paste the path below.
            </p>
            <div className="header-actions">
              <button className="btn btn-ghost btn-small" onClick={openDiscord}>
                <ExternalLink size={14} /> Open Registered Games
              </button>
              <button className="btn btn-ghost btn-small" onClick={copyExePath} disabled={!exePath}>
                <ClipboardCopy size={14} /> Copy Harbor.exe path
              </button>
            </div>
            <code className="path-hint">{exePath ?? 'Reading executable path…'}</code>
          </div>
        </div>

        <div className="card">
          <h2>Appearance</h2>
          <p className="card-sub">
            Site tiles can be Discord-style circles, rounded squares, or full box art.
          </p>
          <div className="size-preview-row">
            <div
              className="size-preview"
              style={{
                width:
                  form.siteIconShape === 'boxart'
                    ? Math.round(form.iconSize * (2 / 3))
                    : form.iconSize,
                height: form.iconSize,
                borderRadius:
                  form.siteIconShape === 'circle'
                    ? '50%'
                    : form.siteIconShape === 'rounded'
                      ? Math.round(form.iconSize * 0.3)
                      : Math.round(form.iconSize * 0.1)
              }}
            >
              <Waves size={Math.round(Math.min(form.iconSize, form.iconSize * 0.66) / 2.6)} />
            </div>
            <div className="field slider-field">
              <label htmlFor="icon-size">Icon size — {form.iconSize}px</label>
              <input
                id="icon-size"
                type="range"
                min={48}
                max={96}
                step={8}
                value={form.iconSize}
                onChange={(event) =>
                  setForm({ ...form, iconSize: Number(event.target.value) })
                }
              />
            </div>
          </div>

          <div className="field">
            <label>Icon shape</label>
            <div className="shape-options">
              {(
                [
                  ['circle', 'Circle'],
                  ['rounded', 'Rounded'],
                  ['boxart', 'Box art']
                ] as const
              ).map(([shape, label]) => (
                <button
                  key={shape}
                  type="button"
                  className={`shape-option ${form.siteIconShape === shape ? 'active' : ''}`}
                  onClick={() => setForm({ ...form, siteIconShape: shape })}
                >
                  <span className={`shape-swatch shape-swatch-${shape}`} />
                  {label}
                </button>
              ))}
            </div>
            <span className="hint">
              Circle matches Discord profile icons, Rounded is a soft squircle, and Box art gives
              each site the 2:3 shape of a game cover — the icon size is the height.
            </span>
          </div>

          <label className="checkbox-row theme-check">
            <input
              type="checkbox"
              checked={form.darkSites}
              onChange={(event) => setForm({ ...form, darkSites: event.target.checked })}
            />
            <span>
              Dark theme for embedded sites
              <span className="hint">
                Recolors web pages to match Harbor. Applies as soon as settings are saved.
              </span>
            </span>
          </label>
        </div>

        <div className="card">
          <h2>Game library</h2>
          <p className="card-sub">
            Harbor imports installed Steam, Epic, and Xbox app games and launches them through
            their launchers, so updates and cloud saves keep working.
          </p>
          <label className="checkbox-row theme-check">
            <input
              type="checkbox"
              checked={form.scanStoresOnLaunch}
              onChange={(event) =>
                setForm({ ...form, scanStoresOnLaunch: event.target.checked })
              }
            />
            <span>
              Scan Steam, Epic, and Xbox libraries on launch
              <span className="hint">
                Newly installed games are added automatically. You can also scan from the Library
                tab at any time.
              </span>
            </span>
          </label>

          <div className="field">
            <label htmlFor="steam-api-key">Steam Web API key</label>
            <input
              id="steam-api-key"
              className="input"
              type="password"
              autoComplete="off"
              placeholder="Paste a key to list owned Steam games"
              value={form.steamApiKey}
              onChange={(event) => setForm({ ...form, steamApiKey: event.target.value })}
              spellCheck={false}
            />
            <span className="hint">
              Required for Steam owned-but-not-installed games. Stored locally in settings.json.{' '}
              <button
                className="link-btn"
                type="button"
                onClick={() =>
                  void window.api.browser.openExternal('https://steamcommunity.com/dev/apikey')
                }
              >
                Get a Steam Web API key
              </button>
            </span>
          </div>

          <div className="launchbox-block">
            <h3>Box art fit</h3>
            <p className="hint">
              Every Library card is composed into 2:3 box art: portrait covers are scaled to fill
              the card, and square or wide art (Modrinth icons, store banners) is kept whole on a
              blurred wash of itself instead of being letterboxed. Covers are refitted automatically
              when they change — use this to rebuild the whole library.
            </p>
            <button className="btn btn-ghost btn-small" onClick={repairCovers} disabled={coverBusy}>
              {coverBusy ? <Loader2 className="spin" size={14} /> : <ImageIcon size={14} />}
              {coverBusy ? 'Refitting…' : 'Repair cover art'}
            </button>
          </div>

          <div className="launchbox-block">
            <h3>Missing box art</h3>
            <p className="hint">
              Covers that Steam, Epic, Xbox, a launcher, or a game's own executable can't provide
              are filled from the LaunchBox Games Database. The metadata download is a one-time
              ~110 MB.
            </p>
            {launchbox?.ready ? (
              <>
                <p className="hint">
                  {launchbox.games.toLocaleString()} LaunchBox covers indexed.
                </p>
                <div className="header-actions">
                  <button
                    className="btn btn-ghost btn-small"
                    onClick={fillMissingArt}
                    disabled={launchboxBusy}
                  >
                    {launchboxBusy ? <Loader2 className="spin" size={14} /> : null}
                    Fill missing art
                  </button>
                  <button
                    className="btn btn-ghost btn-small"
                    onClick={buildLaunchbox}
                    disabled={launchboxBusy}
                  >
                    Rebuild index
                  </button>
                </div>
              </>
            ) : (
              <button
                className="btn btn-ghost btn-small"
                onClick={buildLaunchbox}
                disabled={launchboxBusy}
              >
                {launchboxBusy ? (
                  <Loader2 className="spin" size={14} />
                ) : (
                  <Download size={14} />
                )}
                Download LaunchBox metadata (~110 MB)
              </button>
            )}
            {launchboxBusy && (
              <p className="hint">Downloading and indexing. This can take a minute or two.</p>
            )}
          </div>

          <div className="launcher-block">
            <h3>Other launchers</h3>
            <p className="hint">
              Harbor checks for GOG Galaxy, Ubisoft Connect, EA app, Battle.net, Rockstar, and
              Minecraft launchers (CurseForge, Prism, PolyMC, MultiMC, ATLauncher, Modrinth,
              GDLauncher, Technic) on each scan. Imported games get their own Library filter.
            </p>
            {launchers.length === 0 ? (
              <p className="hint">Run Scan stores in the Library to detect launchers.</p>
            ) : (
              <div className="launcher-rows">
                {launchers.map((launcher) => (
                  <div className="launcher-row" key={launcher.id}>
                    <span className="launcher-name" title={launcher.path ?? undefined}>
                      {launcher.label}
                    </span>
                    <span className="launcher-status">
                      {launcher.supported
                        ? `${launcher.games} game${launcher.games === 1 ? '' : 's'}`
                        : 'Detected · import not supported'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {form.ignoredStoreGames.length > 0 && (
            <div className="card-row">
              <span className="hint">
                {form.ignoredStoreGames.length} removed store game
                {form.ignoredStoreGames.length === 1 ? ' is' : 's are'} hidden from scans.
              </span>
              <button className="btn btn-ghost btn-small" onClick={restoreHidden}>
                Restore
              </button>
            </div>
          )}
        </div>

        <div className="card">
          <h2>Privacy</h2>
          <p className="card-sub">
            Harbor blocks ads and trackers on embedded sites with EasyList, EasyPrivacy, and
            uBlock-style filters — the same open filter ecosystem Brave builds on. YouTube's player
            responses are scrubbed of ad placements before the page parses them (Brave's approach),
            so videos start clean; anything that slips through is muted and skipped.
          </p>
          <label className="checkbox-row setting-check">
            <input
              type="checkbox"
              checked={form.blockAds}
              onChange={(event) => setForm({ ...form, blockAds: event.target.checked })}
            />
            <span>
              Block ads and trackers on embedded sites
              <span className="hint">
                Applies as soon as settings are saved; reload an open site to clear what already
                loaded. Video sites keep their player traffic; YouTube ads are skipped in-page.
              </span>
            </span>
          </label>
        </div>

        <div className="card">
          <h2>Data</h2>
          <p className="card-sub">
            Settings, site icons, and library entries are stored locally as plain JSON.
          </p>
          <div className="path-box">{dataFolder || '…'}</div>
          <div className="form-actions">
            <button
              className="btn btn-ghost"
              onClick={() => window.api.settings.openDataFolder()}
            >
              <FolderOpen size={15} /> Open data folder
            </button>
          </div>
        </div>

        <div className="card advanced-card">
          <button
            type="button"
            className="advanced-toggle"
            aria-expanded={advancedOpen}
            onClick={() => setAdvancedOpen((open) => !open)}
          >
            <span className="advanced-heading">
              <span className="advanced-title">Advanced</span>
              <span className="card-sub">
                Download manager integration — qBittorrent Web UI connection and diagnostics.
              </span>
            </span>
            <ChevronDown
              className={`advanced-chevron ${advancedOpen ? 'open' : ''}`}
              size={18}
            />
          </button>

          {advancedOpen && (
            <div className="advanced-body">
              <h3>qBittorrent</h3>
              <p className="card-sub">
                Harbor uses the qBittorrent Web API for live progress and sending links. Enable it
                in qBittorrent → Tools → Options → Web UI.
              </p>

              <div className="field">
                <label htmlFor="qb-url">Web UI URL</label>
                <input
                  id="qb-url"
                  className="input"
                  placeholder="http://127.0.0.1:8080"
                  value={form.qbittorrent.url}
                  onChange={(event) => updateQb('url', event.target.value)}
                  spellCheck={false}
                />
              </div>

              <div className="card-row">
                <div className="field">
                  <label htmlFor="qb-user">Username</label>
                  <input
                    id="qb-user"
                    className="input"
                    value={form.qbittorrent.username}
                    onChange={(event) => updateQb('username', event.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="qb-pass">Password</label>
                  <input
                    id="qb-pass"
                    className="input"
                    type="password"
                    value={form.qbittorrent.password}
                    onChange={(event) => updateQb('password', event.target.value)}
                  />
                </div>
              </div>

              <div className="form-actions">
                <button
                  className="btn btn-ghost"
                  onClick={test}
                  disabled={testing || !form.qbittorrent.url.trim()}
                >
                  {testing ? 'Testing…' : 'Test connection'}
                </button>
                {testResult && (
                  <span className={`test-result ${testResult.ok ? 'ok' : 'fail'}`}>
                    {testResult.ok
                      ? `Connected — qBittorrent ${testResult.version}`
                      : testResult.error}
                  </span>
                )}
              </div>

              <label className="checkbox-row theme-check">
                <input
                  type="checkbox"
                  checked={form.showQbStatus}
                  onChange={(event) =>
                    setForm({ ...form, showQbStatus: event.target.checked })
                  }
                />
                <span>
                  Show qBittorrent in Downloads
                  <span className="hint">
                    Adds the qBittorrent panel to Downloads: connection state, magnet link bar,
                    and torrent progress. Leave it off to keep Downloads focused on Free Download
                    Manager.
                  </span>
                </span>
              </label>
            </div>
          )}
        </div>
      </div>
    </section>
  )
}
