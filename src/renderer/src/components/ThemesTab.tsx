import { useEffect, useRef, useState } from 'react'
import {
  Check,
  Download,
  ExternalLink,
  Film,
  FolderOpen,
  Globe2,
  Image as ImageIcon,
  Loader2,
  Monitor,
  Palette,
  RefreshCw,
  Trash2,
  Upload
} from 'lucide-react'
import type {
  DiscordThemeInfo,
  ThemeState,
  ThemeUpdate,
  ThemeWallpaper,
  WallpaperEngineInfo,
  WallpaperEngineItem
} from '@shared/types'
import { getErrorMessage } from '../lib/errors'

interface Props {
  theme: ThemeState | null
  notify: (message: string) => void
}

const ACCENT_COLORS = ['#2dd4bf', '#38bdf8', '#a78bfa', '#fbbf24', '#fb7185', '#4ade80']

interface OnlineSource {
  name: string
  url: string
  kind: string
  description: string
  /** Shows a Detected / Not installed chip from the Discord theme folders. */
  detection?: string
}

const ONLINE_SOURCES: OnlineSource[] = [
  {
    name: 'BetterDiscord Themes',
    url: 'https://betterdiscord.app/themes',
    kind: 'Discord CSS',
    description: 'Community themes for BetterDiscord, Vencord, and Vesktop.',
    detection: 'BetterDiscord'
  },
  {
    name: 'Wallpaper Engine Workshop',
    url: 'https://steamcommunity.com/app/431960/workshop/',
    kind: 'Wallpaper',
    description: 'Browse Steam Workshop wallpapers — video and web projects play in Harbor.'
  }
]

export default function ThemesTab({ theme, notify }: Props) {
  const pageRef = useRef<HTMLElement>(null)
  const removeRef = useRef<HTMLButtonElement>(null)
  const [showFloatingRemove, setShowFloatingRemove] = useState(false)
  const [wallpaperEngine, setWallpaperEngine] = useState<WallpaperEngineInfo | null>(null)
  const [weLoading, setWeLoading] = useState(false)
  const [discord, setDiscord] = useState<DiscordThemeInfo | null>(null)
  const [discordLoading, setDiscordLoading] = useState(false)
  const [downloadedWallpapers, setDownloadedWallpapers] = useState<ThemeWallpaper[]>([])
  const [onlineUrl, setOnlineUrl] = useState('')
  const [installingOnline, setInstallingOnline] = useState(false)
  const [applyingTheme, setApplyingTheme] = useState<string | null>(null)
  const [dim, setDim] = useState(theme?.dim ?? 42)
  const [blur, setBlur] = useState(theme?.blur ?? 0)
  const saveTimer = useRef<number | null>(null)

  useEffect(() => {
    setDim(theme?.dim ?? 42)
  }, [theme?.dim])

  useEffect(() => {
    setBlur(theme?.blur ?? 0)
  }, [theme?.blur])

  useEffect(() => {
    return () => {
      if (saveTimer.current) window.clearTimeout(saveTimer.current)
    }
  }, [])

  const loadWallpapers = async (force = false): Promise<void> => {
    setWeLoading(true)
    try {
      setWallpaperEngine(await window.api.themes.wallpaperEngine(force))
    } catch (error) {
      notify(getErrorMessage(error))
    } finally {
      setWeLoading(false)
    }
  }

  const loadDiscord = async (): Promise<void> => {
    setDiscordLoading(true)
    try {
      setDiscord(await window.api.themes.discordInfo())
    } catch (error) {
      notify(getErrorMessage(error))
    } finally {
      setDiscordLoading(false)
    }
  }

  useEffect(() => {
    void loadWallpapers()
    void loadDiscord()
    void loadDownloadedWallpapers()
  }, [])

  async function loadDownloadedWallpapers(): Promise<void> {
    try {
      setDownloadedWallpapers(await window.api.themes.wallpapers())
    } catch (error) {
      notify(getErrorMessage(error))
    }
  }

  const openOnlineSource = (url: string): void => {
    window.api.browser.openExternal(url).catch((error) => notify(getErrorMessage(error)))
  }

  const installOnline = async (): Promise<void> => {
    const url = onlineUrl.trim()
    if (!url) return
    setInstallingOnline(true)
    try {
      const result = await window.api.themes.installFromUrl(url)
      setOnlineUrl('')
      if (result.kind === 'discord') {
        await loadDiscord()
        notify('Discord theme downloaded and applied.')
      } else {
        await loadDownloadedWallpapers()
        notify('Wallpaper downloaded and applied.')
      }
    } catch (error) {
      notify(getErrorMessage(error))
    } finally {
      setInstallingOnline(false)
    }
  }

  const installOnlineFile = async (): Promise<void> => {
    setInstallingOnline(true)
    try {
      const result = await window.api.themes.installFromFile()
      if (!result) return
      if (result.kind === 'discord') {
        await loadDiscord()
        notify('Discord theme installed and applied.')
      } else {
        await loadDownloadedWallpapers()
        notify('Wallpaper installed and applied.')
      }
    } catch (error) {
      notify(getErrorMessage(error))
    } finally {
      setInstallingOnline(false)
    }
  }

  const applyDownloadedWallpaper = async (wallpaper: ThemeWallpaper): Promise<void> => {
    try {
      await window.api.themes.applyWallpaperFile(wallpaper.path)
      await loadDownloadedWallpapers()
      notify(`Applied ${wallpaper.name}.`)
    } catch (error) {
      notify(getErrorMessage(error))
    }
  }

  const removeDownloadedWallpaper = async (wallpaper: ThemeWallpaper): Promise<void> => {
    try {
      setDownloadedWallpapers(await window.api.themes.removeWallpaperFile(wallpaper.path))
      notify(`Removed ${wallpaper.name}.`)
    } catch (error) {
      notify(getErrorMessage(error))
    }
  }

  const savePatch = async (patch: ThemeUpdate): Promise<void> => {
    try {
      await window.api.themes.update(patch)
    } catch (error) {
      notify(getErrorMessage(error))
    }
  }

  const queueSliderSave = (patch: ThemeUpdate): void => {
    if (saveTimer.current) window.clearTimeout(saveTimer.current)
    saveTimer.current = window.setTimeout(() => {
      void savePatch(patch)
    }, 200)
  }

  const chooseBackground = async (): Promise<void> => {
    try {
      const next = await window.api.themes.chooseBackground()
      if (next) notify('Wallpaper applied.')
    } catch (error) {
      notify(getErrorMessage(error))
    }
  }

  // Keep Remove within reach: the floating pill appears as soon as the card's
  // own button scrolls out of sight, and disappears again when it is back.
  useEffect(() => {
    const page = pageRef.current
    const target = removeRef.current
    if (!page || !target || !theme?.backgroundUrl) {
      setShowFloatingRemove(false)
      return
    }
    const observer = new IntersectionObserver(
      ([entry]) => setShowFloatingRemove(!entry.isIntersecting),
      { root: page, threshold: 0, rootMargin: '-8px 0px 0px 0px' }
    )
    observer.observe(target)
    return () => observer.disconnect()
  }, [theme?.backgroundUrl])

  const clearBackground = async (): Promise<void> => {
    try {
      await window.api.themes.clearBackground()
      notify('Wallpaper removed.')
    } catch (error) {
      notify(getErrorMessage(error))
    }
  }

  const applyWallpaper = async (item: WallpaperEngineItem): Promise<void> => {
    try {
      await window.api.themes.applyWallpaper(item.projectPath)
      notify(`Applied wallpaper: ${item.title}`)
    } catch (error) {
      notify(getErrorMessage(error))
    }
  }

  const showWallpaper = async (item: WallpaperEngineItem): Promise<void> => {
    try {
      await window.api.themes.showWallpaper(item.projectPath)
    } catch (error) {
      notify(getErrorMessage(error))
    }
  }

  const openWallpaperEngine = async (): Promise<void> => {
    try {
      await window.api.themes.openWallpaperEngine()
      notify('Opening Wallpaper Engine…')
    } catch (error) {
      notify(getErrorMessage(error))
    }
  }

  const importDiscordTheme = async (): Promise<void> => {
    try {
      const info = await window.api.themes.importDiscordTheme()
      if (info) {
        setDiscord(info)
        notify('Discord theme imported.')
      }
    } catch (error) {
      notify(getErrorMessage(error))
    }
  }

  const selectDiscordTheme = async (item: DiscordThemeInfo['themes'][number]): Promise<void> => {
    setApplyingTheme(item.path)
    try {
      const state = await window.api.themes.selectDiscordTheme(item.path, true)
      if (state.discordPalette) {
        notify(`${item.name} is now styling Harbor.`)
      } else if (state.discordArtworkPath) {
        notify(`${item.name} is using its artwork — no color palette was found in it.`)
      } else {
        notify(`${item.name} was selected, but it doesn't define a palette or artwork.`)
      }
    } catch (error) {
      notify(getErrorMessage(error))
    } finally {
      setApplyingTheme(null)
    }
  }

  const clearDiscordTheme = async (): Promise<void> => {
    try {
      await window.api.themes.selectDiscordTheme(null, false)
      notify('Discord theme disabled.')
    } catch (error) {
      notify(getErrorMessage(error))
    }
  }

  const openDiscordFolder = async (source: string): Promise<void> => {
    try {
      await window.api.themes.openDiscordFolder(source)
    } catch (error) {
      notify(getErrorMessage(error))
    }
  }

  const toggleDiscordApply = async (enabled: boolean): Promise<void> => {
    await savePatch({ applyDiscordTheme: enabled })
  }

  const toggleDiscordInject = async (enabled: boolean): Promise<void> => {
    await savePatch({ discordInjectIntoPages: enabled })
  }

  const toggleDiscordArtwork = async (enabled: boolean): Promise<void> => {
    await savePatch({ discordUseArtwork: enabled })
  }

  const isStoreDetected = (source: string): boolean =>
    Boolean(discord?.folders.find((folder) => folder.source === source)?.rootExists)
  const vencordDetected = isStoreDetected('Vencord')

  return (
    <section className="page themes-page" ref={pageRef}>
      <header className="page-header">
        <div>
          <h1>Themes</h1>
          <p className="page-subtitle">
            Accent colors, live wallpapers, and Discord styling — all in one place.
          </p>
        </div>
      </header>

      <div className={`themes-remove-bar ${showFloatingRemove ? 'visible' : ''}`}>
        <button className="btn btn-ghost" onClick={clearBackground} tabIndex={showFloatingRemove ? 0 : -1}>
          <Trash2 size={15} /> Remove
        </button>
      </div>

      <div className="themes-stack">
        <section className="card theme-card">
          <div className="theme-section-header">
            <div>
              <h2>
                <Palette size={15} /> Launcher theme
              </h2>
              <p className="card-sub">
                Pick an accent and a background image, video, or Wallpaper Engine web wallpaper.
              </p>
            </div>
          </div>

          <div className="theme-accent-row">
            <span className="theme-label">Accent</span>
            <div className="accent-swatches">
              {ACCENT_COLORS.map((color) => (
                <button
                  key={color}
                  type="button"
                  className={`accent-swatch ${
                    theme?.accent?.toLowerCase() === color ? 'active' : ''
                  }`}
                  style={{ background: color }}
                  onClick={() => void savePatch({ accent: color })}
                  aria-label={`Accent ${color}`}
                />
              ))}
              <label className="accent-custom">
                <input
                  type="color"
                  value={theme?.accent ?? '#2dd4bf'}
                  onChange={(event) => void savePatch({ accent: event.target.value })}
                />
                <span>Custom</span>
              </label>
            </div>
          </div>

          <div className="theme-wallpaper">
            <div className="theme-wallpaper-preview">
              {theme?.backgroundUrl ? (
                theme.backgroundKind === 'web' ? (
                  <iframe
                    key={theme.backgroundUrl}
                    className="theme-web-preview"
                    src={theme.backgroundUrl}
                    title=""
                    sandbox="allow-scripts allow-same-origin"
                    allow="autoplay"
                    tabIndex={-1}
                  />
                ) : theme.backgroundKind === 'video' ? (
                  <video
                    key={theme.backgroundUrl}
                    src={theme.backgroundUrl}
                    autoPlay
                    muted
                    loop
                    playsInline
                  />
                ) : (
                  <img src={theme.backgroundUrl} alt="" />
                )
              ) : (
                <div className="wallpaper-placeholder">
                  <ImageIcon size={26} />
                  <span>Default Harbor background</span>
                </div>
              )}
            </div>

            <div className="theme-wallpaper-info">
              <div>
                <div className="theme-wallpaper-name">
                  {theme?.backgroundName || 'No custom wallpaper'}
                </div>
                <div className="hint">
                  {theme?.backgroundUrl
                    ? `${theme.backgroundSource || 'Custom'} · ${
                        theme.backgroundKind === 'video'
                          ? 'Video'
                          : theme.backgroundKind === 'web'
                            ? 'Web'
                            : 'Image'
                      }`
                    : 'Choose an image, GIF, video, or Wallpaper Engine web wallpaper.'}
                </div>
              </div>
              <div className="theme-wallpaper-actions">
                <button className="btn btn-primary" onClick={chooseBackground}>
                  <Upload size={15} /> Choose image/video
                </button>
                {theme?.backgroundUrl && (
                  <button className="btn btn-ghost" ref={removeRef} onClick={clearBackground}>
                    <Trash2 size={15} /> Remove
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="theme-sliders">
            <label className="theme-slider">
              <span>Dim — {dim}%</span>
              <input
                type="range"
                min={0}
                max={90}
                step={1}
                value={dim}
                disabled={!theme?.backgroundUrl}
                onChange={(event) => {
                  const value = Number(event.target.value)
                  setDim(value)
                  queueSliderSave({ dim: value, blur })
                }}
              />
            </label>
            <label className="theme-slider">
              <span>Blur — {blur}px</span>
              <input
                type="range"
                min={0}
                max={30}
                step={1}
                value={blur}
                disabled={!theme?.backgroundUrl}
                onChange={(event) => {
                  const value = Number(event.target.value)
                  setBlur(value)
                  queueSliderSave({ blur: value, dim })
                }}
              />
            </label>
          </div>
        </section>

        <section className="card">
          <div className="theme-section-header">
            <div>
              <h2>
                <Monitor size={15} /> Wallpaper Engine
              </h2>
              <p className="card-sub">
                Harbor reads your Steam Workshop wallpapers. Video and web wallpapers play inside
                the launcher; scene and application wallpapers open in Wallpaper Engine.
              </p>
            </div>
            <div className="header-actions">
              <button
                className="btn btn-ghost btn-small"
                onClick={() => void loadWallpapers(true)}
                disabled={weLoading}
              >
                {weLoading ? (
                  <Loader2 className="spin" size={14} />
                ) : (
                  <RefreshCw size={14} />
                )}
                Refresh
              </button>
              <button className="btn btn-ghost btn-small" onClick={openWallpaperEngine}>
                <Monitor size={14} /> Open Wallpaper Engine
              </button>
            </div>
          </div>

          {wallpaperEngine === null ? (
            <span className="hint">Scanning Wallpaper Engine…</span>
          ) : !wallpaperEngine.installed ? (
            <div className="banner">
              <span>Wallpaper Engine wasn’t detected in your Steam libraries.</span>
            </div>
          ) : (
            <>
              <div className="theme-status">
                {wallpaperEngine.wallpapers.length} workshop wallpapers found
                {wallpaperEngine.enginePath ? ` · ${wallpaperEngine.enginePath}` : ''}
              </div>
              <div className="we-grid">
                {wallpaperEngine.wallpapers.map((item) => {
                  const titleCount = wallpaperEngine.wallpapers.filter(
                    (wallpaper) => wallpaper.title === item.title
                  ).length
                  const active =
                    Boolean(theme?.backgroundPath) && theme?.backgroundPath === item.mediaPath
                  return (
                    <div className={`we-card ${active ? 'active' : ''}`} key={item.id}>
                      <div className="we-preview">
                        {item.previewUrl ? (
                          <img src={item.previewUrl} alt="" loading="lazy" />
                        ) : (
                          <ImageIcon size={22} />
                        )}
                        <span className="we-type">{item.type}</span>
                      </div>
                      <div className="we-title" title={`${item.title} · ${item.id}`}>
                        <span>{item.title}</span>
                        {titleCount > 1 && <span className="we-id">#{item.id.slice(-4)}</span>}
                      </div>
                      <div className="we-actions">
                        {item.supported ? (
                          <button
                            className="btn btn-primary btn-small"
                            onClick={() => void applyWallpaper(item)}
                          >
                            {active ? <Check size={13} /> : null} Apply
                          </button>
                        ) : (
                          <span className="hint" title="Scene and application wallpapers run only in Wallpaper Engine">
                            Scene/app only
                          </span>
                        )}
                        <button
                          className="icon-btn"
                          onClick={() => void showWallpaper(item)}
                          title="Show project folder"
                        >
                          <FolderOpen size={14} />
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            </>
          )}
        </section>

        <section className="card">
          <div className="theme-section-header">
            <div>
              <h2>
                <Globe2 size={15} /> Online themes
              </h2>
              <p className="card-sub">
                Browse theme sites, then install a .theme.css or wallpaper by link or file.
                Downloads are saved in Harbor's data folder and applied right away.
              </p>
            </div>
          </div>

          <div className="online-sources">
            {ONLINE_SOURCES.map((source) => (
              <div className="online-source" key={source.url}>
                <div className="online-source-info">
                  <strong>{source.name}</strong>
                  <span className="hint">{source.description}</span>
                </div>
                <div className="online-source-actions">
                  <span className="store-chip">{source.kind}</span>
                  {source.detection && (
                    <span
                      className={`store-chip ${isStoreDetected(source.detection) ? '' : 'off'}`}
                    >
                      {isStoreDetected(source.detection) ? 'Detected' : 'Not installed'}
                    </span>
                  )}
                  <button
                    className="btn btn-ghost btn-small"
                    onClick={() => openOnlineSource(source.url)}
                  >
                    <ExternalLink size={14} /> Visit
                  </button>
                </div>
              </div>
            ))}

            <div className="online-source" key="vencord-detection">
              <div className="online-source-info">
                <strong>Vencord</strong>
                <span className="hint">
                  Detects Vencord's theme folder so imported CSS themes appear below.
                </span>
              </div>
              <div className="online-source-actions">
                <span className={`store-chip ${vencordDetected ? '' : 'off'}`}>
                  {vencordDetected ? 'Detected' : 'Not installed'}
                </span>
              </div>
            </div>
          </div>

          <div className="online-install">
            <input
              className="input"
              placeholder="Paste a .theme.css, image, GIF, or video link"
              value={onlineUrl}
              onChange={(event) => setOnlineUrl(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') void installOnline()
              }}
              spellCheck={false}
            />
            <button
              className="btn btn-primary btn-small"
              onClick={installOnline}
              disabled={installingOnline || !onlineUrl.trim()}
            >
              {installingOnline ? <Loader2 className="spin" size={14} /> : <Download size={14} />}
              Install
            </button>
            <button
              className="btn btn-ghost btn-small"
              onClick={installOnlineFile}
              disabled={installingOnline}
            >
              <Upload size={14} /> Install file…
            </button>
          </div>

          {downloadedWallpapers.length > 0 && (
            <div className="downloaded-wallpapers">
              <h3>Downloaded wallpapers</h3>
              {downloadedWallpapers.map((wallpaper) => (
                <div
                  className={`wallpaper-row ${wallpaper.active ? 'active' : ''}`}
                  key={wallpaper.path}
                >
                  <div className="wallpaper-thumb">
                    {wallpaper.url && wallpaper.kind === 'image' ? (
                      <img src={wallpaper.url} alt="" />
                    ) : (
                      <Film size={16} />
                    )}
                  </div>
                  <span className="wallpaper-name" title={wallpaper.name}>
                    {wallpaper.name}
                  </span>
                  <button
                    className="btn btn-ghost btn-small"
                    onClick={() => void applyDownloadedWallpaper(wallpaper)}
                    disabled={wallpaper.active}
                  >
                    {wallpaper.active ? 'Applied' : 'Apply'}
                  </button>
                  <button
                    className="link-btn muted"
                    onClick={() => void removeDownloadedWallpaper(wallpaper)}
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="card">
          <div className="theme-section-header">
            <div>
              <h2>Discord themes</h2>
              <p className="card-sub">
                Retint Harbor with a theme from Vencord, BetterDiscord, or Vesktop. Pick one and
                Harbor adopts its surfaces, text, accent color, and wallpaper artwork.
              </p>
            </div>
            <div className="header-actions">
              <button className="btn btn-ghost btn-small" onClick={importDiscordTheme}>
                <Upload size={14} /> Import theme
              </button>
              <button
                className="btn btn-ghost btn-small"
                onClick={() => void loadDiscord()}
                disabled={discordLoading}
              >
                {discordLoading ? (
                  <Loader2 className="spin" size={14} />
                ) : (
                  <RefreshCw size={14} />
                )}
                Refresh
              </button>
            </div>
          </div>

          {discord === null ? (
            <span className="hint">Scanning Discord theme folders…</span>
          ) : (
            <>
              <div className="discord-folders">
                {discord.folders.map((folder) => (
                  <div className="discord-folder" key={folder.source}>
                    <div>
                      <strong>{folder.source}</strong>
                      <span className="hint">
                        {folder.rootExists
                          ? folder.path
                          : 'Not installed on this PC'}
                      </span>
                    </div>
                    {folder.rootExists && (
                      <button
                        className="btn btn-ghost btn-small"
                        onClick={() => void openDiscordFolder(folder.source)}
                      >
                        <FolderOpen size={14} /> Open folder
                      </button>
                    )}
                  </div>
                ))}
              </div>

              {discord.themes.length === 0 ? (
                <p className="hint">
                  No Discord themes found. Import a CSS theme or drop one into a Vencord /
                  BetterDiscord themes folder, then refresh.
                </p>
              ) : (
                <div className="discord-themes">
                  {discord.themes.map((item) => {
                    const active = theme?.discordThemePath === item.path
                    const palette = active ? theme?.discordPalette : null
                    return (
                      <button
                        type="button"
                        className={`discord-theme ${active ? 'active' : ''}`}
                        key={`${item.source}-${item.path}`}
                        onClick={() => void selectDiscordTheme(item)}
                        title={item.path}
                      >
                        <span className="discord-theme-info">
                          <span className="discord-theme-name">{item.name}</span>
                          <span className="store-chip">{item.source}</span>
                        </span>
                        <span className="discord-theme-actions">
                          {palette && (
                            <span className="discord-swatches" aria-hidden="true">
                              {[palette.background, palette.panel, palette.accent, palette.text].map(
                                (color, index) => (
                                  <span
                                    className="discord-swatch"
                                    key={`${color}-${index}`}
                                    style={{ background: color }}
                                  />
                                )
                              )}
                            </span>
                          )}
                          {applyingTheme === item.path ? (
                            <span className="discord-use">
                              <Loader2 className="spin" size={13} /> Applying…
                            </span>
                          ) : active ? (
                            <span className="discord-applied">
                              <Check size={13} /> In use
                            </span>
                          ) : (
                            <span className="discord-use">Use</span>
                          )}
                        </span>
                      </button>
                    )
                  })}
                </div>
              )}

              {theme?.discordThemePath && (
                <div className="discord-apply">
                  <div className="discord-apply-options">
                    {theme.discordArtworkUrl && (
                      <div className="discord-artwork">
                        <img src={theme.discordArtworkUrl} alt="" />
                        <label className="checkbox-row setting-check">
                          <input
                            type="checkbox"
                            checked={theme.discordUseArtwork}
                            onChange={(event) =>
                              void toggleDiscordArtwork(event.target.checked)
                            }
                          />
                          <span>
                            Use this theme's artwork as the launcher background
                            <span className="hint">
                              Shown behind the launcher unless you pick your own wallpaper.
                            </span>
                          </span>
                        </label>
                      </div>
                    )}
                    <label className="checkbox-row setting-check">
                      <input
                        type="checkbox"
                        checked={theme.applyDiscordTheme}
                        onChange={(event) => void toggleDiscordApply(event.target.checked)}
                      />
                      <span>
                        Use this palette in Harbor
                        <span className="hint">
                          Colors are read from the theme's Discord variables. The accent picker
                          above still works and overrides it.
                        </span>
                      </span>
                    </label>
                    {theme.applyDiscordTheme && !theme.discordPalette && (
                      <p className="hint">
                        Harbor couldn't read a palette from this theme. It may only use
                        theme-specific variables — try another theme.
                      </p>
                    )}
                    <label className="checkbox-row setting-check">
                      <input
                        type="checkbox"
                        checked={theme.discordInjectIntoPages}
                        onChange={(event) => void toggleDiscordInject(event.target.checked)}
                      />
                      <span>
                        Also inject into Discord pages opened in Harbor
                        <span className="hint">
                          Experimental — themes are CSS built for the Discord client. For the
                          Discord app itself, enable the theme in Vencord or BetterDiscord.
                        </span>
                      </span>
                    </label>
                  </div>
                  <button className="link-btn muted" onClick={() => void clearDiscordTheme()}>
                    Disable theme
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      </div>
    </section>
  )
}
