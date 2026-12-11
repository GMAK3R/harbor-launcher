import { ipcRenderer } from 'electron'
import * as DarkReader from 'darkreader'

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

function apply(value: boolean): void {
  enabled = value
  try {
    if (value) DarkReader.enable(THEME)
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
