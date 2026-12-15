import {
  app,
  BrowserWindow,
  WebContentsView,
  Menu,
  clipboard,
  dialog,
  shell,
  type ContextMenuParams,
  type MenuItemConstructorOptions,
  type WebContents
} from 'electron'
import { randomUUID } from 'crypto'
import { readFileSync, writeFileSync } from 'fs'
import { join } from 'path'
import type { BrowserState, Rect } from '../shared/types'
import { isAuthPage } from '../shared/auth-pages'
import { getSettings, readSites } from './store'
import { addTorrents } from './qbittorrent'
import { bundleDiscordTheme } from './discord-css'

interface BrowserTab {
  id: string
  view: WebContentsView
  /** Saved site the tab was opened from, used for FDM routing and icons. */
  siteId: string | null
  /** URL still to load (restored tabs stay lazy until first shown). */
  pendingUrl?: string
  /** Title remembered from the last session, used until the page loads. */
  title?: string
}

const SESSION_FILE = 'browser-session.json'
const MAX_RESTORED_TABS = 6
/** Popups become tabs, but a page cannot open a hundred of them. */
const MAX_TABS = 12
let saveTimer: NodeJS.Timeout | null = null

let hostWindow: BrowserWindow | null = null
let tabs: BrowserTab[] = []
let activeTabId: string | null = null
/** View currently parented to the window; only the active tab is attached. */
let attachedTabId: string | null = null
let visible = false
let bounds: Rect = { x: 0, y: 0, width: 0, height: 0 }
let lastMagnet: { url: string; at: number } | null = null
let discordCssKey: { wcId: number; key: string } | null = null

function activeTab(): BrowserTab | null {
  return tabs.find((tab) => tab.id === activeTabId) ?? null
}

function currentState(): BrowserState | null {
  const active = activeTab()
  if (!hostWindow || !active) return null
  const wc = active.view.webContents
  const history = wc.navigationHistory
  return {
    url: wc.getURL(),
    title: wc.getTitle(),
    canGoBack: history.canGoBack(),
    canGoForward: history.canGoForward(),
    loading: wc.isLoading(),
    siteId: active.siteId,
    activeTabId: active.id,
    tabs: tabs.map((tab) => ({
      id: tab.id,
      title: tab.pendingUrl
        ? tab.title || 'New tab'
        : tab.view.webContents.getTitle() || tab.title || 'New tab',
      url: tab.pendingUrl ?? tab.view.webContents.getURL(),
      siteId: tab.siteId,
      loading: tab.view.webContents.isLoading()
    }))
  }
}

function pushState(): void {
  if (!hostWindow) return
  hostWindow.webContents.send('browser:state', currentState())
  scheduleSave()
}

/** Writes the open tabs to disk shortly after anything changes. */
function scheduleSave(): void {
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(() => {
    saveTimer = null
    saveBrowserSession()
  }, 800)
}

function sessionPath(): string {
  return join(app.getPath('userData'), SESSION_FILE)
}

/** Persists the open tabs so the next launch can restore them. */
export function saveBrowserSession(): void {
  try {
    const activeIndex = Math.max(
      0,
      tabs.findIndex((tab) => tab.id === activeTabId)
    )
    const payload = {
      activeIndex,
      tabs: tabs.slice(0, MAX_RESTORED_TABS).map((tab) => {
        const liveTitle = tab.view.webContents.getTitle()
        return {
          url: tab.pendingUrl ?? tab.view.webContents.getURL(),
          siteId: tab.siteId,
          title: liveTitle && liveTitle !== 'about:blank' ? liveTitle : tab.title || ''
        }
      })
    }
    writeFileSync(sessionPath(), JSON.stringify(payload))
  } catch (error) {
    console.error('Harbor could not save the browser session:', error)
  }
}

function clearBrowserSession(): void {
  try {
    writeFileSync(sessionPath(), JSON.stringify({ activeIndex: 0, tabs: [] }))
  } catch {
    // Nothing to clear.
  }
}

function readBrowserSession(): { activeIndex: number; tabs: { url: string; siteId: string | null; title: string }[] } | null {
  try {
    const raw = JSON.parse(readFileSync(sessionPath(), 'utf8')) as {
      activeIndex?: number
      tabs?: { url?: string; siteId?: string | null; title?: string }[]
    }
    const entries = (raw.tabs ?? [])
      .filter((tab): tab is { url: string; siteId?: string | null; title?: string } =>
        typeof tab?.url === 'string' && /^https?:\/\//i.test(tab.url)
      )
      .slice(0, MAX_RESTORED_TABS)
      .map((tab) => ({ url: tab.url, siteId: tab.siteId ?? null, title: tab.title ?? '' }))
    if (entries.length === 0) return null
    return { activeIndex: Math.min(Math.max(0, Number(raw.activeIndex) || 0), entries.length - 1), tabs: entries }
  } catch {
    return null
  }
}

async function handleMagnet(win: BrowserWindow, url: string): Promise<void> {
  const settings = getSettings().qbittorrent
  if (!settings.url.trim()) {
    win.webContents.send(
      'app:notify',
      'Magnet link caught — set up qBittorrent in Settings to send links automatically.'
    )
    return
  }
  try {
    await addTorrents(settings, [url])
    win.webContents.send('app:notify', 'Magnet link sent to qBittorrent.')
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error.'
    win.webContents.send('app:notify', `Could not add magnet: ${message}`)
  }
}

function isDiscordUrl(url: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase()
    return host === 'discord.com' || host.endsWith('.discord.com') || host === 'discordapp.com'
  } catch {
    return false
  }
}

/**
 * YouTube keeps its own ad pipeline, and the generic filter lists only remove
 * banner/tracking requests. Brave's approach - and now Harbor's - is to strip
 * the ad metadata out of the player responses before YouTube parses them, so no
 * ad is ever scheduled and the video plays untouched. The CSS and the muted
 * fallback below only catch anything that still slips through.
 */

/**
 * Runs at document start in the page's main world (installed through the
 * debugger's Page.addScriptToEvaluateOnNewDocument) so it is in place before
 * YouTube's own scripts. It wraps fetch/XHR for the player endpoints and traps
 * the inline `ytInitialPlayerResponse` assignment, deleting the ad keys the way
 * Brave's trusted-replace-xhr-response scriptlets do.
 */
const YOUTUBE_AD_GUARD = `(() => {
  if (!/(^|\\.)youtube\\.com$/.test(location.hostname)) return
  if (window.__harborYtGuard) return
  Object.defineProperty(window, '__harborYtGuard', { value: true })

  const AD_KEYS = ['adPlacements', 'playerAds', 'adSlots', 'adBreakHeartbeatParams']
  const PLAYER_ENDPOINT = /\\/youtubei\\/v1\\/(player|get_watch)/
  const MAX_DEPTH = 4
  const stats = { hits: 0, urls: [] }
  Object.defineProperty(window, '__harborYtStats', { value: stats })

  function scrub(node, depth) {
    if (!node || typeof node !== 'object' || depth > MAX_DEPTH) return node
    for (const key of AD_KEYS) {
      if (Object.prototype.hasOwnProperty.call(node, key)) {
        try {
          delete node[key]
        } catch (error) {
          // Frozen response objects are left alone.
        }
      }
    }
    if (node.playerResponse) scrub(node.playerResponse, depth + 1)
    return node
  }

  function scrubText(text) {
    try {
      return JSON.stringify(scrub(JSON.parse(text), 0))
    } catch (error) {
      return text
    }
  }

  function note(url) {
    try {
      stats.hits += 1
      if (stats.urls.length < 10) stats.urls.push(String(url).slice(0, 120))
    } catch (error) {}
  }

  const nativeFetch = window.fetch
  if (typeof nativeFetch === 'function') {
    window.fetch = async function (input, init) {
      const response = await nativeFetch.call(this, input, init)
      try {
        const url = typeof input === 'string' ? input : (input && input.url) || ''
        if (PLAYER_ENDPOINT.test(url)) {
          const original = await response.clone().text()
          const body = scrubText(original)
          note(url)
          if (body !== original) {
            const headers = new Headers(response.headers)
            headers.delete('content-length')
            headers.delete('content-encoding')
            return new Response(body, {
              status: response.status,
              statusText: response.statusText,
              headers
            })
          }
        }
      } catch (error) {
        // Fall back to the untouched response.
      }
      return response
    }
  }

  const XHR = window.XMLHttpRequest
  if (XHR && XHR.prototype) {
    const nativeOpen = XHR.prototype.open
    const nativeSend = XHR.prototype.send

    // responseText throws for json/blob/arraybuffer XHRs, so each shape is read
    // the way the page itself would read it.
    function scrubXhr(xhr) {
      const type = xhr.responseType
      if (!type || type === 'text') {
        const original = String(xhr.responseText)
        const body = scrubText(original)
        if (body !== original) {
          Object.defineProperty(xhr, 'responseText', { configurable: true, get: () => body })
          Object.defineProperty(xhr, 'response', { configurable: true, get: () => body })
        }
        return
      }
      if (type === 'json') {
        const original = JSON.stringify(xhr.response)
        const body = scrubText(original)
        if (body !== original) {
          const parsed = JSON.parse(body)
          Object.defineProperty(xhr, 'response', { configurable: true, get: () => parsed })
        }
      }
    }

    XHR.prototype.open = function (method, url) {
      try {
        this.__harborUrl = String(url)
      } catch (error) {}
      return nativeOpen.apply(this, arguments)
    }
    XHR.prototype.send = function () {
      const url = this.__harborUrl
      if (url && PLAYER_ENDPOINT.test(url)) {
        this.addEventListener('readystatechange', () => {
          if (this.readyState !== 4) return
          note(url)
          try {
            scrubXhr(this)
          } catch (error) {
            // Keep the untouched body.
          }
        })
      }
      return nativeSend.apply(this, arguments)
    }
  }

  try {
    let initial
    Object.defineProperty(window, 'ytInitialPlayerResponse', {
      configurable: true,
      enumerable: true,
      get() {
        return initial
      },
      set(value) {
        initial = scrub(value, 0)
      }
    })
  } catch (error) {
    // A non-configurable global would leave the inline response intact.
  }
})()`
const YOUTUBE_AD_CSS = `
#player-ads,
#masthead-ad,
#panels-full-bleed-container ytd-ad-slot-renderer,
ytd-ad-slot-renderer,
ytd-display-ad-renderer,
ytd-promoted-sparkles-web-renderer,
ytd-promoted-video-renderer,
ytd-compact-promoted-video-renderer,
ytd-in-feed-ad-layout-renderer,
ytd-banner-promo-renderer,
ytd-statement-banner-renderer,
ytd-engagement-panel-section-list-renderer[target-id="engagement-panel-ads"],
.ytp-ad-overlay-container,
.ytp-ad-player-overlay-layout,
.ytp-ad-image-overlay,
.ytp-featured-product {
  display: none !important;
}
`

const YOUTUBE_AD_SCRIPT = `(() => {
  if (window.__harborAdSkipper) return
  window.__harborAdSkipper = true
  let mutedByHarbor = false
  let seekedThisAd = false
  const tick = () => {
    const player = document.querySelector('.html5-video-player')
    const video = document.querySelector('video')
    if (!player || !video) return
    const adShowing =
      player.classList.contains('ad-showing') ||
      Boolean(document.querySelector('.ytp-ad-player-overlay, .ytp-ad-text'))
    if (!adShowing) {
      if (mutedByHarbor) {
        video.muted = false
        mutedByHarbor = false
      }
      if (video.playbackRate !== 1) video.playbackRate = 1
      seekedThisAd = false
      return
    }
    if (!video.muted) {
      video.muted = true
      mutedByHarbor = true
    }
    // Press YouTube's own skip control when it renders. Anchors are skipped on
    // purpose: an ad click-through link inside the overlay used to navigate the
    // page away from the video.
    const skip = document.querySelector(
      '.ytp-skip-ad-button, .ytp-ad-skip-button-modern, .ytp-ad-skip-button'
    )
    if (skip && !skip.closest('a')) {
      try {
        skip.click()
      } catch (error) {}
    }
    // Unskippable spot: mute it and rush it at 16x so it clears in a second.
    if (video.playbackRate < 16) video.playbackRate = 16
    // Long/unskippable break (some run for minutes): jump to its last frame
    // once, so a missed response can never hold the video hostage.
    if (!seekedThisAd && Number.isFinite(video.duration) && video.duration > 0) {
      seekedThisAd = true
      try {
        video.currentTime = Math.max(0, video.duration - 0.15)
      } catch (error) {}
    }
  }
  setInterval(tick, 500)
  tick()
})()`

function isYouTubeUrl(value: string): boolean {
  try {
    const host = new URL(value).hostname.toLowerCase()
    return host === 'youtube.com' || host.endsWith('.youtube.com') || host === 'youtu.be'
  } catch {
    return false
  }
}

const guardedViews = new Set<number>()

/**
 * Installs the player-response guard in the view's page world before it loads
 * anything. `Page.addScriptToEvaluateOnNewDocument` runs ahead of YouTube's own
 * inline scripts, which is the only way to catch the `ytInitialPlayerResponse`
 * that the first watch page embeds in its HTML.
 */
function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timed out`)), ms)
    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (error) => {
        clearTimeout(timer)
        reject(error)
      }
    )
  })
}

async function installYouTubeGuard(wc: WebContents): Promise<void> {
  if (guardedViews.has(wc.id)) return
  try {
    if (!wc.debugger.isAttached()) wc.debugger.attach('1.3')
    // Never let a slow debugger hold up a navigation; the in-page fallback still
    // covers the page if this does not land.
    await withTimeout(wc.debugger.sendCommand('Page.enable'), 2000, 'Page.enable')
    await withTimeout(
      wc.debugger.sendCommand('Page.addScriptToEvaluateOnNewDocument', {
        source: YOUTUBE_AD_GUARD
      }),
      2000,
      'YouTube guard'
    )
    guardedViews.add(wc.id)
    wc.once('destroyed', () => guardedViews.delete(wc.id))
  } catch (error) {
    console.error('Harbor could not install the YouTube response guard:', error)
  }
}

/**
 * YouTube is excluded from network filtering entirely: its player treats a
 * blocked ad creative as a playback failure and bounces the page away, so ads
 * there are handled in-page instead (see YOUTUBE_AD_SCRIPT).
 */
export function isYouTubeView(webContentsId: number): boolean {
  const tab = tabs.find((entry) => entry.view.webContents.id === webContentsId)
  if (!tab) return false
  try {
    return isYouTubeUrl(tab.view.webContents.getURL())
  } catch {
    return false
  }
}

/** True when the tab is sitting on a sign-in page, which is left untouched. */
export function isAuthView(webContentsId: number): boolean {
  const tab = tabs.find((entry) => entry.view.webContents.id === webContentsId)
  if (!tab) return false
  try {
    return isAuthPage(tab.view.webContents.getURL())
  } catch {
    return false
  }
}

async function applySiteHelpers(webContents: WebContents): Promise<void> {
  const url = webContents.getURL()
  // Sign-in flows get the page exactly as the provider ships it.
  if (isAuthPage(url) || !isYouTubeUrl(url)) return
  try {
    await webContents.insertCSS(YOUTUBE_AD_CSS, { cssOrigin: 'user' })
  } catch {
    // The page navigated away before the stylesheet landed.
  }
  try {
    await webContents.executeJavaScript(YOUTUBE_AD_SCRIPT, true)
  } catch {
    // Frames without a DOM (or a navigation race) are fine to skip.
  }
}

let injectToken = 0

async function applyDiscordThemeTo(wc: WebContents): Promise<void> {
  const token = ++injectToken

  if (discordCssKey && discordCssKey.wcId === wc.id) {
    try {
      await wc.removeInsertedCSS(discordCssKey.key)
    } catch {
      // Navigation may already have discarded the stylesheet.
    }
  }
  discordCssKey = null

  const theme = getSettings().theme
  if (!theme.discordInjectIntoPages || !theme.discordThemePath) return
  if (isAuthPage(wc.getURL())) return
  if (!isDiscordUrl(wc.getURL())) return

  try {
    // Bundled first so themes that are a bare `@import` (and themes pointing at
    // local fonts or images) still apply inside the embedded page.
    const css = await bundleDiscordTheme(theme.discordThemePath)
    if (!css || token !== injectToken || !isDiscordUrl(wc.getURL())) return
    discordCssKey = { wcId: wc.id, key: await wc.insertCSS(css, { cssOrigin: 'user' }) }
  } catch (error) {
    console.error('Harbor could not apply the selected Discord theme:', error)
  }
}

async function applyDiscordThemeToView(): Promise<void> {
  const active = activeTab()
  if (!active) return
  await applyDiscordThemeTo(active.view.webContents)
}

export function refreshDiscordTheme(): void {
  void applyDiscordThemeToView()
}

function interceptMagnet(win: BrowserWindow, url: string): void {
  const now = Date.now()
  if (lastMagnet && lastMagnet.url === url && now - lastMagnet.at < 2000) return
  lastMagnet = { url, at: now }
  void handleMagnet(win, url)
}

function wireEvents(win: BrowserWindow, tab: BrowserTab): void {
  const wc = tab.view.webContents

  wc.on('did-start-loading', pushState)
  wc.on('render-process-gone', () => guardedViews.delete(wc.id))
  wc.on('did-stop-loading', pushState)
  wc.on('did-navigate', (_event, url) => {
    // The blank document used to install the YouTube guard is not a real page.
    if (/^about:/i.test(url)) return
    // The tab may have been navigated to another saved site by hand.
    tab.siteId = findSiteIdForUrl(url)
    pushState()
  })
  wc.on('did-navigate-in-page', (_event, url) => {
    if (/^about:/i.test(url)) return
    tab.siteId = findSiteIdForUrl(url)
    pushState()
    void applyDiscordThemeToView()
    void applySiteHelpers(wc)
  })
  wc.on('dom-ready', () => {
    void applyDiscordThemeToView()
    void applySiteHelpers(wc)
    // Covers a restarted renderer: the next document still gets the guard.
    void installYouTubeGuard(wc)
  })
  wc.on('did-finish-load', () => {
    void applyDiscordThemeToView()
    void applySiteHelpers(wc)
  })
  wc.on('page-title-updated', pushState)
  wc.on('did-fail-load', (_event, _code, _description, validatedURL) => {
    if (validatedURL.startsWith('magnet:')) interceptMagnet(win, validatedURL)
    pushState()
  })

  wc.on('will-navigate', (event, url) => {
    if (url.startsWith('magnet:')) {
      event.preventDefault()
      interceptMagnet(win, url)
    }
  })

  wc.on('will-frame-navigate', (event) => {
    if (event.url.startsWith('magnet:')) {
      event.preventDefault()
      interceptMagnet(win, event.url)
    }
  })

  // A right click on a page gets a real menu, so images can be saved or copied
  // and links can be opened as Harbor tabs or sent to the default browser.
  wc.on('context-menu', (_event, params) => {
    showPageMenu(win, wc, params)
  })

  // Popups are never loaded into the current view. YouTube (and plenty of
  // other sites) call window.open in the background, so those stay dropped;
  // anything the user actually asked for becomes a tab instead of a new window.
  wc.setWindowOpenHandler(({ url, disposition }) => {
    if (url.startsWith('magnet:')) {
      interceptMagnet(win, url)
    } else if (/^mailto:/i.test(url)) {
      void shell.openExternal(url)
    } else if (isAuthPage(url)) {
      // OAuth and "sign in with …" flows need a real window; it shares the
      // session, so the cookies the flow sets reach the page that opened it.
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 520,
          height: 720,
          autoHideMenuBar: true,
          backgroundColor: '#0b0f14',
          webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true }
        }
      }
    } else if (disposition !== 'background-tab' && /^https?:\/\//i.test(url)) {
      void openUrlInNewTab(win, url)
    }
    return { action: 'deny' }
  })
}

/** Opens a URL in another Harbor tab (or focuses the tab that already has it). */
async function openUrlInNewTab(win: BrowserWindow, url: string): Promise<void> {
  const existing = tabs.find((tab) => tab.view.webContents.getURL() === url)
  if (existing) {
    await activateTab(existing.id)
    return
  }
  if (tabs.length >= MAX_TABS) return
  const tab = await createTab(win, url, findSiteIdForUrl(url))
  tabs.push(tab)
  activeTabId = tab.id
  visible = true
  attachTab(tab)
  tab.view.webContents.focus()
  pushState()
}

/**
 * Reads the bytes for one image.
 *
 * The tab's session is tried first so cookies, referer and the system proxy all
 * apply. The ad filter can cancel a request the page itself was allowed to show
 * (`ERR_BLOCKED_BY_CLIENT`), so a second attempt goes through Node's HTTP
 * stack, which never touches Electron's webRequest, with the session's cookies
 * copied across by hand.
 */
async function readImageBytes(wc: WebContents, url: string): Promise<Buffer> {
  const dataMatch = /^data:([^;,]*)(;base64)?,([\s\S]*)$/i.exec(url)
  if (dataMatch) {
    return dataMatch[2]
      ? Buffer.from(dataMatch[3], 'base64')
      : Buffer.from(decodeURIComponent(dataMatch[3]))
  }

  let firstError = 'network error'
  try {
    const response = await wc.session.fetch(url, { headers: { Referer: wc.getURL() } })
    if (response.ok) return Buffer.from(await response.arrayBuffer())
    firstError = `HTTP ${response.status}`
  } catch (error) {
    firstError = error instanceof Error ? error.message : String(error)
  }

  const headers: Record<string, string> = {
    Referer: wc.getURL(),
    'User-Agent': wc.getUserAgent()
  }
  try {
    const cookies = await wc.session.cookies.get({ url })
    if (cookies.length > 0) {
      headers.Cookie = cookies.map((cookie) => `${cookie.name}=${cookie.value}`).join('; ')
    }
  } catch {
    // Cookies are a bonus, not a requirement.
  }

  let retry: Response
  try {
    retry = await fetch(url, { headers, redirect: 'follow' })
  } catch {
    throw new Error(`The image could not be downloaded (${firstError}).`)
  }
  if (!retry.ok) throw new Error(`The image could not be downloaded (${retry.status}).`)
  return Buffer.from(await retry.arrayBuffer())
}

/** Saves one image, with cookies and referer, wherever the page showed it. */
async function saveImage(win: BrowserWindow, wc: WebContents, url: string): Promise<void> {
  try {
    let name = 'image'
    try {
      const parsed = new URL(url)
      name = decodeURIComponent(parsed.pathname.split('/').filter(Boolean).pop() ?? '') || 'image'
      if (!/\.[a-z0-9]{1,5}$/i.test(name)) name += '.png'
    } catch {
      // A data: URL has no useful name; keep the default.
    }
    const safeName = name.replace(/[\\/:*?"<>|]+/g, '_')
    const result = await dialog.showSaveDialog(win, {
      title: 'Save image',
      defaultPath: join(app.getPath('pictures'), safeName),
      filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'] }]
    })
    if (result.canceled || !result.filePath) return

    writeFileSync(result.filePath, await readImageBytes(wc, url))
    shell.showItemInFolder(result.filePath)
  } catch (error) {
    void dialog.showMessageBox(win, {
      type: 'error',
      message: 'Saving the image failed',
      detail: error instanceof Error ? error.message : String(error)
    })
  }
}

/** Right-click menu for the embedded browser. */
function showPageMenu(win: BrowserWindow, wc: WebContents, params: ContextMenuParams): void {
  const items: MenuItemConstructorOptions[] = []
  const linkUrl = /^https?:\/\//i.test(params.linkURL) ? params.linkURL : null
  const imageUrl = /^(https?:|data:image\/)/i.test(params.srcURL) ? params.srcURL : null

  if (linkUrl) {
    items.push(
      { label: 'Open link in new tab', click: () => void openUrlInNewTab(win, linkUrl) },
      { label: 'Open link in default browser', click: () => void shell.openExternal(linkUrl) },
      { label: 'Copy link address', click: () => clipboard.writeText(linkUrl) },
      { type: 'separator' }
    )
  }

  if (params.mediaType === 'image' && imageUrl) {
    items.push(
      { label: 'Save image as…', click: () => void saveImage(win, wc, imageUrl) },
      { label: 'Copy image', click: () => wc.copyImageAt(params.x, params.y) },
      { label: 'Copy image address', click: () => clipboard.writeText(imageUrl) },
      {
        label: 'Open image in new tab',
        enabled: /^https?:/i.test(imageUrl),
        click: () => void openUrlInNewTab(win, imageUrl)
      },
      { type: 'separator' }
    )
  }

  if (params.isEditable) {
    items.push(
      { label: 'Cut', enabled: params.editFlags.canCut, click: () => wc.cut() },
      { label: 'Copy', enabled: params.editFlags.canCopy, click: () => wc.copy() },
      { label: 'Paste', enabled: params.editFlags.canPaste, click: () => wc.paste() },
      { type: 'separator' }
    )
  } else if (params.selectionText.trim()) {
    items.push(
      { label: 'Copy', click: () => wc.copy() },
      { label: 'Copy text', click: () => clipboard.writeText(params.selectionText) },
      { type: 'separator' }
    )
  }

  const history = wc.navigationHistory
  if (history.canGoBack()) {
    items.push({ label: 'Back', click: () => history.goBack() })
  }
  if (history.canGoForward()) {
    items.push({ label: 'Forward', click: () => history.goForward() })
  }
  items.push(
    { label: 'Reload', click: () => wc.reload() },
    { label: 'Copy page address', click: () => clipboard.writeText(wc.getURL()) },
    { type: 'separator' },
    { label: 'Open page in default browser', click: () => void shell.openExternal(wc.getURL()) },
    { label: 'Inspect element', click: () => wc.inspectElement(params.x, params.y) }
  )

  try {
    Menu.buildFromTemplate(items).popup({ window: win })
  } catch {
    // A menu that cannot be shown should never break the page.
  }
}

function attachTab(tab: BrowserTab): void {
  if (!hostWindow) return
  if (attachedTabId === tab.id) {
    tab.view.setBounds(bounds)
    return
  }
  const previous = tabs.find((entry) => entry.id === attachedTabId)
  if (previous) {
    try {
      hostWindow.contentView.removeChildView(previous.view)
    } catch {
      // Already detached.
    }
  }
  hostWindow.contentView.addChildView(tab.view)
  tab.view.setBounds(bounds)
  attachedTabId = tab.id
}

function detachActiveView(): void {
  if (!hostWindow || !attachedTabId) return
  const current = tabs.find((entry) => entry.id === attachedTabId)
  if (current) {
    try {
      hostWindow.contentView.removeChildView(current.view)
    } catch {
      // Already detached.
    }
  }
  attachedTabId = null
}

function findSiteIdForUrl(url: string): string | null {
  try {
    const host = new URL(url).hostname.toLowerCase().replace(/^www\./, '')
    const site = readSites().find((entry) => {
      try {
        const siteHost = new URL(entry.url).hostname.toLowerCase().replace(/^www\./, '')
        return (
          siteHost === host ||
          host.endsWith(`.${siteHost}`) ||
          siteHost.endsWith(`.${host}`)
        )
      } catch {
        return false
      }
    })
    return site?.id ?? null
  } catch {
    return null
  }
}

async function createTab(
  win: BrowserWindow,
  url: string,
  siteId: string | null,
  options: { lazy?: boolean } = {}
): Promise<BrowserTab> {
  const view = new WebContentsView({
    webPreferences: {
      preload: join(__dirname, '../preload/browser.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })
  const tab: BrowserTab = { id: randomUUID(), view, siteId }
  wireEvents(win, tab)
  // A fresh WebContentsView has no renderer until it loads something, and the
  // debugger's Page domain cannot be enabled before that - loading a blank
  // document first is what makes the document-start guard installable ahead
  // of YouTube's own scripts.
  try {
    await view.webContents.loadURL('about:blank')
  } catch {
    // Fall through; the guard retries on the next document.
  }
  await installYouTubeGuard(view.webContents)
  if (options.lazy) {
    // Restored tabs stay on the blank document until the tab is first shown.
    tab.pendingUrl = url
  } else {
    void view.webContents.loadURL(url).catch(() => undefined)
  }
  return tab
}

export async function openSite(win: BrowserWindow, url: string): Promise<void> {
  if (!/^https?:\/\//i.test(url)) {
    throw new Error('Only http and https URLs can be opened here.')
  }

  if (!hostWindow || hostWindow !== win) {
    closeAllTabs()
    hostWindow = win
  }

  const siteId = findSiteIdForUrl(url)
  const existing = siteId ? tabs.find((tab) => tab.siteId === siteId) : null

  if (existing) {
    // The site is already open: just switch to that tab and leave the page
    // exactly where the user left it (no reload back to the site root).
    await activateTab(existing.id)
    existing.view.webContents.focus()
    pushState()
    return
  }

  const tab = await createTab(win, url, siteId)
  tabs.push(tab)
  activeTabId = tab.id
  visible = true
  attachTab(tab)
  tab.view.webContents.focus()
  pushState()
}

export async function activateTab(id: string): Promise<void> {
  const tab = tabs.find((entry) => entry.id === id)
  if (!tab) return
  activeTabId = tab.id
  visible = true
  attachTab(tab)
  if (tab.pendingUrl) {
    const url = tab.pendingUrl
    tab.pendingUrl = undefined
    void tab.view.webContents.loadURL(url).catch(() => undefined)
  }
  tab.view.webContents.focus()
  await applyDiscordThemeTo(tab.view.webContents)
  pushState()
}

function destroyTab(tab: BrowserTab): void {
  if (attachedTabId === tab.id) {
    detachActiveView()
  }
  if (discordCssKey && discordCssKey.wcId === tab.view.webContents.id) discordCssKey = null
  try {
    tab.view.webContents.close()
  } catch {
    // Already closed.
  }
}

export function closeTab(id: string): void {
  const index = tabs.findIndex((entry) => entry.id === id)
  if (index === -1) return
  const [tab] = tabs.splice(index, 1)
  destroyTab(tab)

  if (tabs.length === 0) {
    closeBrowser()
    return
  }
  if (activeTabId === id) {
    const next = tabs[Math.min(index, tabs.length - 1)]
    activeTabId = next.id
    if (visible) attachTab(next)
  }
  pushState()
}

function closeAllTabs(): void {
  for (const tab of tabs) destroyTab(tab)
  tabs = []
  activeTabId = null
  attachedTabId = null
  discordCssKey = null
}

export function closeBrowser(keepSession = false): void {
  const win = hostWindow
  if (keepSession) {
    // The launcher is closing: remember the tabs for the next launch.
    saveBrowserSession()
  } else {
    clearBrowserSession()
  }
  closeAllTabs()
  visible = false
  hostWindow = null
  if (saveTimer) {
    clearTimeout(saveTimer)
    saveTimer = null
  }
  win?.webContents.send('browser:state', null)
}

/** Applies a new tab order (drag and drop in the tab strip) and saves it. */
export function reorderTabs(ids: string[]): void {
  const ordered: BrowserTab[] = []
  for (const id of ids) {
    const tab = tabs.find((entry) => entry.id === id)
    if (tab && !ordered.includes(tab)) ordered.push(tab)
  }
  for (const tab of tabs) {
    if (!ordered.includes(tab)) ordered.push(tab)
  }
  tabs = ordered
  pushState()
}

/** Recreates the tabs from the last session (active one loaded, rest lazy). */
export async function restoreBrowserSession(win: BrowserWindow): Promise<void> {
  const saved = readBrowserSession()
  if (!saved) return
  hostWindow = win
  for (const [index, entry] of saved.tabs.entries()) {
    const tab = await createTab(win, entry.url, entry.siteId, {
      lazy: index !== saved.activeIndex
    })
    tab.title = entry.title
    tabs.push(tab)
  }
  activeTabId = tabs[saved.activeIndex]?.id ?? null
  pushState()
}

export function setBrowserBounds(rect: Rect): void {
  bounds = {
    x: Math.max(0, Math.round(rect.x)),
    y: Math.max(0, Math.round(rect.y)),
    width: Math.max(0, Math.round(rect.width)),
    height: Math.max(0, Math.round(rect.height))
  }
  const attached = tabs.find((tab) => tab.id === attachedTabId)
  if (attached && visible) attached.view.setBounds(bounds)
}

export function setBrowserDarkSites(enabled: boolean): void {
  for (const tab of tabs) {
    try {
      tab.view.webContents.send('browser:darkSites', enabled)
    } catch {
      // The view is gone.
    }
  }
}

export function setBrowserVisible(value: boolean): void {
  visible = value
  const active = activeTab()
  if (!active) return
  if (value) {
    attachTab(active)
    active.view.webContents.focus()
  } else {
    detachActiveView()
  }
}

export function getBrowserState(): BrowserState | null {
  return currentState()
}

export function isEmbeddedBrowserContents(contents: WebContents): boolean {
  return tabs.some((tab) => tab.view.webContents.id === contents.id)
}

export function getActiveSiteFdmRouting(): boolean {
  const active = activeTab()
  if (!active || !active.siteId) return false
  const site = readSites().find((entry) => entry.id === active.siteId)
  return site?.routeDownloadsToFdm === true
}

export function browserBack(): void {
  activeTab()?.view.webContents.navigationHistory.goBack()
}

export function browserForward(): void {
  activeTab()?.view.webContents.navigationHistory.goForward()
}

export function browserReload(): void {
  activeTab()?.view.webContents.reload()
}

export function browserStop(): void {
  activeTab()?.view.webContents.stop()
}

export async function browserOpenExternal(url: string): Promise<void> {
  if (!/^https?:\/\//i.test(url)) {
    throw new Error('Only http and https links can be opened externally.')
  }
  await shell.openExternal(url)
}
