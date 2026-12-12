import { ipcRenderer } from 'electron'
import * as DarkReader from 'darkreader'
import { isAuthPage } from '../shared/auth-pages'

/**
 * Runs inside the embedded browser view. Recolors the current page with
 * Dark Reader, tuned to Harbor's palette, and follows the Settings toggle.
 */
const THEME = {
  mode: 1 as const,
  brightness: 100,
  contrast: 100,
  sepia: 0,
  grayscale: 0,
  darkSchemeBackgroundColor: '#0a0e13',
  darkSchemeTextColor: '#e7edf4',
  scrollbarColor: '#22303c',
  selectionColor: 'rgba(45, 212, 191, 0.35)',
  styleSystemControls: true
}

let enabled = true
try {
  enabled = Boolean(ipcRenderer.sendSync('browser:darkSites:get'))
} catch {
  enabled = true
}

/**
 * Sites that render their own dark theme and whose players Dark Reader breaks:
 * repainting YouTube's player layers puts its background colour on top of the
 * video, which showed up as a black rectangle over playback.
 */
const DARK_READER_BLOCKED =
  /(^|\.)(youtube\.com|youtu\.be|youtube-nocookie\.com|twitch\.tv|netflix\.com|primevideo\.com|disneyplus\.com|max\.com|hulu\.com)$/i

function canRecolor(): boolean {
  try {
    // Sign-in pages are never recoloured: they must look and behave exactly as
    // the provider built them.
    if (isAuthPage(location.href)) return false
    return !DARK_READER_BLOCKED.test(location.hostname)
  } catch {
    return true
  }
}

function apply(value: boolean): void {
  enabled = value
  try {
    if (value && canRecolor()) DarkReader.enable(THEME)
    else DarkReader.disable()
  } catch (error) {
    console.error('Harbor theme could not be applied:', error)
  }
}

function start(): void {
  apply(enabled)
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', start, { once: true })
} else {
  start()
}

ipcRenderer.on('browser:darkSites', (_event, value: boolean) => {
  apply(Boolean(value))
})
