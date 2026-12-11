import { dialog, type BrowserWindow, type OpenDialogOptions } from 'electron'
import { spawn } from 'child_process'
import { existsSync } from 'fs'
import { join } from 'path'
import type { FdmInfo } from '../shared/types'
import { getSettings } from './store'

function candidatePaths(): string[] {
  const paths: string[] = []
  const localAppData = process.env.LOCALAPPDATA
  const programFiles = process.env.ProgramFiles
  const programFilesX86 = process.env['ProgramFiles(x86)']
  const programW6432 = process.env.ProgramW6432

  if (localAppData) {
    paths.push(
      join(localAppData, 'Programs', 'Softdeluxe', 'Free Download Manager', 'fdm.exe')
    )
    paths.push(join(localAppData, 'Programs', 'Free Download Manager', 'fdm.exe'))
  }
  for (const base of [programFiles, programFilesX86, programW6432]) {
    if (base) paths.push(join(base, 'Free Download Manager', 'fdm.exe'))
  }
  return paths
}

export function detectFdmPath(): string | null {
  return candidatePaths().find((path) => existsSync(path)) ?? null
}

export function getFdmPath(): string | null {
  const configured = getSettings().fdmPath.trim()
  if (configured && existsSync(configured)) return configured
  return detectFdmPath()
}

export function getFdmInfo(): FdmInfo {
  return { path: getFdmPath(), detectedPath: detectFdmPath() }
}

export async function chooseFdmExecutable(win: BrowserWindow | null): Promise<string | null> {
  const options: OpenDialogOptions = {
    title: 'Select Free Download Manager (fdm.exe)',
    properties: ['openFile'],
    filters: [{ name: 'Free Download Manager', extensions: ['exe'] }]
  }
  const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
  if (result.canceled || result.filePaths.length === 0) return null
  return result.filePaths[0]
}

function launch(exe: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(exe, args, { detached: true, stdio: 'ignore' })
    child.once('error', reject)
    child.once('spawn', () => {
      child.unref()
      resolve()
    })
  })
}

export async function addFdmDownloads(links: string[]): Promise<void> {
  const exe = getFdmPath()
  if (!exe) {
    throw new Error('Free Download Manager was not found. Set its path under Settings → Free Download Manager.')
  }

  const urls = links.map((link) => link.trim()).filter(Boolean)
  if (urls.length === 0) throw new Error('Paste a direct download link first.')

  for (const url of urls) {
    if (!/^(https?|ftp):\/\//i.test(url)) {
      throw new Error('FDM handles http, https, and ftp links. Use qBittorrent for magnet links.')
    }
  }

  for (const url of urls) {
    // FDM 6 supports --url and --silent ("add without confirmation").
    await launch(exe, ['--url', url, '--silent'])
  }
}

export async function openFdm(): Promise<void> {
  const exe = getFdmPath()
  if (!exe) {
    throw new Error('Free Download Manager was not found. Set its path under Settings → Free Download Manager.')
  }
  await launch(exe, [])
}
