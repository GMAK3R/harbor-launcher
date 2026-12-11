import { app, session, type Session } from 'electron'
import { ElectronBlocker } from '@ghostery/adblocker-electron'
import { promises as fs } from 'fs'
import { join } from 'path'
import { getSettings } from './store'

let blocker: ElectronBlocker | null = null
let enabled = true
let setupPromise: Promise<void> | null = null

function enginePath(): string {
  return join(app.getPath('userData'), 'adblock-engine.bin')
}

interface PreloadRegistrar {
  registerPreloadScript?: (script: { type: 'frame'; filePath: string }) => number
  unregisterPreloadScript?: (id: number) => void
}

/**
 * Electron 33 predates session.registerPreloadScript. The blocker uses it to
 * inject cosmetic filters; emulate it with the older session-wide preloads.
 */
function addPreloadCompat(ses: Session): void {
  const target = ses as Session & PreloadRegistrar
  if (typeof target.registerPreloadScript === 'function') return

  const installed = new Map<number, string>()
  let nextId = 1

  target.registerPreloadScript = (script) => {
    const id = nextId++
    installed.set(id, script.filePath)
    const preloads = ses.getPreloads()
    if (!preloads.includes(script.filePath)) {
      ses.setPreloads([...preloads, script.filePath])
    }
    return id
  }

  target.unregisterPreloadScript = (id) => {
    const filePath = installed.get(id)
    if (!filePath) return
    installed.delete(id)
    ses.setPreloads(ses.getPreloads().filter((preload) => preload !== filePath))
  }
}

async function initialize(): Promise<void> {
  try {
    blocker = await ElectronBlocker.fromPrebuiltAdsAndTracking(fetch, {
      path: enginePath(),
      read: fs.readFile,
      write: fs.writeFile
    })

    const ses = session.defaultSession
    addPreloadCompat(ses)
    try {
      if (enabled) blocker.enableBlockingInSession(ses)
    } catch (error) {
      // Cosmetic filtering needs a preload; if that is unavailable, keep
      // network blocking (which handles the actual ad requests).
      console.error('Harbor cosmetic filtering unavailable, using network-only:', error)
      ;(blocker.config as { loadCosmeticFilters: boolean }).loadCosmeticFilters = false
      if (enabled) blocker.enableBlockingInSession(ses)
    }
    console.log('Harbor ad blocker ready')
  } catch (error) {
    console.error('Harbor ad blocker could not initialize:', error)
    blocker = null
    setupPromise = null
  }
}

export function setupAdBlocker(): Promise<void> {
  if (setupPromise) return setupPromise
  enabled = getSettings().blockAds
  if (!enabled) return Promise.resolve()
  setupPromise = initialize()
  return setupPromise
}

export function setAdBlockingEnabled(value: boolean): void {
  enabled = value
  if (!blocker) {
    if (value) void setupAdBlocker()
    return
  }
  try {
    if (value) {
      if (!blocker.isBlockingEnabled(session.defaultSession)) {
        blocker.enableBlockingInSession(session.defaultSession)
      }
    } else if (blocker.isBlockingEnabled(session.defaultSession)) {
      blocker.disableBlockingInSession(session.defaultSession)
    }
  } catch (error) {
    console.error('Harbor ad blocker toggle failed:', error)
  }
}
