const PAUSED = new Set(['pausedDL', 'pausedUP', 'stoppedDL', 'stoppedUP'])
const COMPLETE = new Set([
  'uploading',
  'stalledUP',
  'queuedUP',
  'pausedUP',
  'stoppedUP',
  'forcedUP'
])
const ERROR = new Set(['error', 'missingFiles'])

export function isPaused(state: string): boolean {
  return PAUSED.has(state)
}

export function isError(state: string): boolean {
  return ERROR.has(state)
}

export function isComplete(torrent: { progress: number; state: string }): boolean {
  return torrent.progress >= 1 || COMPLETE.has(torrent.state)
}

export function isDownloading(torrent: { progress: number; state: string }): boolean {
  return !isComplete(torrent) && !isError(torrent.state)
}

export function torrentStateLabel(state: string): string {
  const labels: Record<string, string> = {
    downloading: 'Downloading',
    stalledDL: 'Stalled',
    metaDL: 'Fetching metadata',
    pausedDL: 'Paused',
    stoppedDL: 'Paused',
    queuedDL: 'Queued',
    checkingDL: 'Checking',
    forcedDL: 'Downloading',
    uploading: 'Seeding',
    stalledUP: 'Seeding',
    pausedUP: 'Completed',
    stoppedUP: 'Completed',
    queuedUP: 'Queued',
    checkingUP: 'Checking',
    forcedUP: 'Seeding',
    moving: 'Moving',
    error: 'Error',
    missingFiles: 'Missing files',
    unknown: 'Unknown'
  }
  return labels[state] ?? state
}
