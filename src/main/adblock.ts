import { app, session, type Session } from 'electron'
import { ElectronBlocker } from '@ghostery/adblocker-electron'
import { Request as AdblockRequest, type RequestType } from '@ghostery/adblocker'
import { promises as fs } from 'fs'
import { join } from 'path'
import { getSettings } from './store'
import { isAuthView, isYouTubeView } from './browser'
import { isAuthHost } from '../shared/auth-pages'

let blocker: ElectronBlocker | null = null
let enabled = true
let setupPromise: Promise<void> | null = null

function enginePath(): string {
  return join(app.getPath('userData'), 'adblock-engine.bin')
}

/** Electron's resource types mapped onto the ad blocker's vocabulary. */
const REQUEST_TYPES: Record<string, RequestType> = {
  mainFrame: 'main_frame',
  subFrame: 'sub_frame',
  stylesheet: 'stylesheet',
  script: 'script',
  image: 'image',
  font: 'font',
  object: 'object',
  xhr: 'xmlhttprequest',
  ping: 'ping',
  cspReport: 'csp_report',
  media: 'media',
  webSocket: 'websocket',
  other: 'other'
}

/**
 * Video and player hosts are left alone. Their traffic is what the embedded
 * browser needs to play anything, in-stream ads are handled inside the page
 * (see browser.ts), and cancelling requests in this pipeline has crashed
 * Chromium's network service before.
 */
const MEDIA_HOSTS =
  /(^|\.)(youtube\.com|youtu\.be|youtube-nocookie\.com|googlevideo\.com|ytimg\.com|ggpht\.com|googleusercontent\.com)$/i

function isMediaHost(url: string): boolean {
  try {
    return MEDIA_HOSTS.test(new URL(url).hostname)
  } catch {
    return false
  }
}

/**
 * Registers the network filter by hand instead of using the blocker's own
 * `enableBlockingInSession`. Its handler cancels requests through a code path
 * that takes Electron 33's network service down with an access violation on
 * YouTube; matching ourselves keeps every filter list while staying in-process.
 */
function installFiltering(ses: Session): void {
  ses.webRequest.onBeforeRequest((details, callback) => {
    if (!enabled || !blocker) {
      callback({})
      return
    }
    // Never block a top-level document, leave video delivery untouched, and
    // skip the YouTube view completely (its player treats a blocked ad as a
    // playback failure; ads there are handled inside the page).
    if (
      details.resourceType === 'mainFrame' ||
      isMediaHost(details.url) ||
      isAuthHost(details.url) ||
      (typeof details.webContentsId === 'number' &&
        (isYouTubeView(details.webContentsId) || isAuthView(details.webContentsId)))
    ) {
      callback({})
      return
    }
    try {
      const match = blocker.match(
        AdblockRequest.fromRawDetails({
          url: details.url,
          type: (REQUEST_TYPES[details.resourceType] ?? 'other') as RequestType,
          sourceUrl: details.referrer || undefined
        })
      )
      if (match.match) {
        callback({ cancel: true })
        return
      }
    } catch {
      // A matcher error must never take the request (or the app) down with it.
    }
    callback({})
  })
}

async function initialize(): Promise<void> {
  try {
    blocker = await ElectronBlocker.fromPrebuiltAdsAndTracking(fetch, {
      path: enginePath(),
      read: fs.readFile,
      write: fs.writeFile
    })

    // Cosmetic filtering injects a DOM script into every page; YouTube's
    // Trusted Types policy rejects it, which floods the console and breaks the
    // player. All blocking below is network-level.
    ;(blocker.config as { loadCosmeticFilters: boolean }).loadCosmeticFilters = false

    installFiltering(session.defaultSession)
    console.log('Harbor ad blocker ready (network filters)')
  } catch (error) {
    console.error('Harbor ad blocker could not initialize:', error)
    blocker = null
    setupPromise = null
  }
}

export function setupAdBlocker(): Promise<void> {
  if (setupPromise) return setupPromise
  enabled = getSettings().blockAds
  setupPromise = initialize()
  return setupPromise
}

export function setAdBlockingEnabled(value: boolean): void {
  enabled = value
  if (value && !blocker) void setupAdBlocker()
}
