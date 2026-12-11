import { BrowserWindow, shell, type DownloadItem } from 'electron'
import { randomUUID } from 'crypto'
import type { DirectDownload, DirectDownloadState } from '../shared/types'

interface DirectDownloadRecord {
  item: DownloadItem | null
  data: DirectDownload
  timer: ReturnType<typeof setInterval> | null
  lastBytes: number
  lastAt: number
}

const records = new Map<string, DirectDownloadRecord>()

function doneState(state: string): DirectDownloadState {
  if (state === 'completed') return 'completed'
  if (state === 'cancelled') return 'cancelled'
  return 'interrupted'
}

export function listDirectDownloads(): DirectDownload[] {
  return [...records.values()]
    .map((record) => ({ ...record.data }))
    .sort((a, b) => b.startedAt - a.startedAt)
}

function broadcast(): void {
  const list = listDirectDownloads()
  for (const win of BrowserWindow.getAllWindows()) {
    win.webContents.send('downloads:updated', list)
  }
}

function updateRecord(record: DirectDownloadRecord): void {
  const item = record.item
  if (!item) return

  const now = Date.now()
  const receivedBytes = item.getReceivedBytes()
  const totalBytes = item.getTotalBytes()
  const elapsed = now - record.lastAt
  const paused = item.isPaused()
  const speed =
    paused || elapsed <= 0 ? 0 : ((receivedBytes - record.lastBytes) * 1000) / elapsed

  record.lastBytes = receivedBytes
  record.lastAt = now
  record.data.receivedBytes = receivedBytes
  record.data.totalBytes = totalBytes
  record.data.speed = Math.max(0, speed)
  record.data.savePath = item.getSavePath() || record.data.savePath
  record.data.state = paused
    ? 'paused'
    : item.getState() === 'progressing'
      ? 'downloading'
      : doneState(item.getState())
}

export function trackDirectDownload(item: DownloadItem): void {
  const id = randomUUID()
  const record: DirectDownloadRecord = {
    item,
    data: {
      id,
      name: item.getFilename() || 'download',
      url: item.getURL(),
      savePath: item.getSavePath(),
      receivedBytes: item.getReceivedBytes(),
      totalBytes: item.getTotalBytes(),
      speed: 0,
      state: 'downloading',
      startedAt: Date.now()
    },
    timer: null,
    lastBytes: item.getReceivedBytes(),
    lastAt: Date.now()
  }

  records.set(id, record)
  record.timer = setInterval(() => {
    updateRecord(record)
    broadcast()
  }, 1000)

  item.once('done', (_event, state) => {
    if (record.timer) clearInterval(record.timer)
    record.item = null
    record.data.state = doneState(state)
    record.data.receivedBytes = item.getReceivedBytes()
    record.data.totalBytes = item.getTotalBytes()
    record.data.speed = 0
    record.data.savePath = item.getSavePath() || record.data.savePath
    broadcast()
  })

  updateRecord(record)
  broadcast()
}

function getRecord(id: string): DirectDownloadRecord {
  const record = records.get(id)
  if (!record) throw new Error('Download not found.')
  return record
}

function refresh(record: DirectDownloadRecord): void {
  updateRecord(record)
  broadcast()
}

export function pauseDirectDownload(id: string): void {
  const record = getRecord(id)
  if (!record.item) throw new Error('This download is no longer active.')
  record.item.pause()
  refresh(record)
}

export function resumeDirectDownload(id: string): void {
  const record = getRecord(id)
  if (!record.item) throw new Error('This download is no longer active.')
  record.item.resume()
  refresh(record)
}

export function cancelDirectDownload(id: string): void {
  const record = getRecord(id)
  if (!record.item) return
  record.item.cancel()
  refresh(record)
}

export function removeDirectDownload(id: string): void {
  const record = records.get(id)
  if (!record) return
  if (record.item) record.item.cancel()
  if (record.timer) clearInterval(record.timer)
  records.delete(id)
  broadcast()
}

export function clearFinishedDirectDownloads(): void {
  for (const [id, record] of records) {
    if (!record.item) records.delete(id)
  }
  broadcast()
}

export async function openDirectDownload(id: string): Promise<void> {
  const record = getRecord(id)
  if (!record.data.savePath) throw new Error('This download has no saved file yet.')
  const error = await shell.openPath(record.data.savePath)
  if (error) throw new Error(error)
}

export function showDirectDownloadInFolder(id: string): void {
  const record = getRecord(id)
  if (!record.data.savePath) return
  shell.showItemInFolder(record.data.savePath)
}
