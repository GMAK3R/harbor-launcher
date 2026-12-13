/**
 * Art URLs used on the Discord card.
 *
 * Discord renders Rich Presence images as a square thumbnail. A portrait cover
 * is therefore either centre-cropped (cut off, and zoomed) or padded. Harbor
 * can keep the whole cover, fill the card, or decide per image: wide art is
 * padded, tall art is smart-cropped, and already-square art is passed through
 * untouched.
 */

import type { DiscordArtFit } from '../shared/types'

export const HARBOR_ICON =
  'https://raw.githubusercontent.com/GMAK3R/harbor-launcher/main/build/icon.png'

/** Harbor's app background, used to pad portrait art. */
const PAD_COLOUR = '0b0f14'
const PROXY_HOST = 'wsrv.nl'

/** Aspect ratios (width / height) of art already measured this session. */
const aspects = new Map<string, number>()

let artFit: DiscordArtFit = 'auto'

/** Chosen in Settings; applies to the next presence update. */
export function setArtFit(fit: DiscordArtFit): void {
  artFit = fit === 'contain' || fit === 'cover' ? fit : 'auto'
}

export function fitMode(): DiscordArtFit {
  return artFit
}

/** Remembered when the resolver measures an image, so the first frame is right. */
export function rememberAspect(url: string, ratio: number): void {
  if (Number.isFinite(ratio) && ratio > 0) aspects.set(url, ratio)
}

/**
 * The fit that keeps the most art on a square card:
 *  - near-square art needs no change at all,
 *  - tall covers are cropped from the top, where the title and logo sit,
 *  - wide art would lose too much, so it gets padded instead.
 */
export function autoFitFor(ratio: number | undefined): 'source' | 'contain' | 'cover' {
  if (ratio === undefined) return 'contain'
  if (ratio >= 0.9 && ratio <= 1.12) return 'source'
  return ratio < 0.9 ? 'cover' : 'contain'
}

export function steamCapsule(appId: string): string {
  return `https://cdn.cloudflare.steamstatic.com/steam/apps/${appId}/library_600x900.jpg`
}

export function steamHeader(appId: string): string {
  return `https://cdn.cloudflare.steamstatic.com/steam/apps/${appId}/header.jpg`
}

/**
 * Puts an image on a 600×600 canvas according to the chosen mode. In `auto`
 * the measured aspect ratio decides; unknown ratios fall back to padding,
 * which never loses part of the cover.
 */
export function fitSquare(url: string): string {
  if (!/^https?:\/\//i.test(url)) return url
  if (url.includes(PROXY_HOST)) return url

  const ratio = aspects.get(url)
  const mode = artFit === 'auto' ? autoFitFor(ratio) : artFit
  if (mode === 'source') return url

  // Anchor tall art at the top: box art keeps its title there, and a centre
  // crop cuts it off (which reads as the image sitting too low).
  const fit = mode === 'cover' ? 'fit=cover&a=top' : `fit=contain&bg=${PAD_COLOUR}`
  return `https://wsrv.nl/?url=${encodeURIComponent(url)}&w=600&h=600&${fit}&output=jpg&q=90`
}
