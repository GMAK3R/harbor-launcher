/** Human-friendly playtime, shared by the Library cards and the detail sheet. */
export function formatPlaytime(seconds: number): string {
  const minutes = Math.round(seconds / 60)
  if (minutes < 1) return 'under a minute'
  if (minutes < 60) return `${minutes} min`
  const hours = minutes / 60
  if (hours < 10) return `${hours.toFixed(1)} h`
  return `${Math.round(hours).toLocaleString()} h`
}

/** "Played 42 h · Steam" for a card hover, or null when there is no time yet. */
export function playtimeLabel(game: { playtime?: number; playtimeSource?: string }): string | null {
  if (!game.playtime) return null
  const total = `Played ${formatPlaytime(game.playtime)}`
  return game.playtimeSource ? `${total} · ${game.playtimeSource}` : total
}

/** Coarse "last played" label, or null when the game has never been launched. */
export function formatLastPlayed(timestamp?: number): string | null {
  if (!timestamp) return null
  const days = Math.floor((Date.now() - timestamp) / 86_400_000)
  if (days <= 0) return 'today'
  if (days === 1) return 'yesterday'
  if (days < 7) return `${days} days ago`
  if (days < 30) return `${Math.floor(days / 7)} week${days < 14 ? '' : 's'} ago`
  if (days < 365) return `${Math.floor(days / 30)} month${days < 60 ? '' : 's'} ago`
  return `${Math.floor(days / 365)} year${days < 730 ? '' : 's'} ago`
}
