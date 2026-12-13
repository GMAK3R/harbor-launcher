/**
 * Art URLs used on the Discord card.
 *
 * Discord renders Rich Presence images as a square thumbnail. Harbor can keep
 * the whole cover, fill the card, or — the default — centre the cover and
 * scale it to fit, so nothing is cropped and the art sits calmly in the card.
 */

import type { DiscordArtFit } from '../shared/types'

export const HARBOR_ICON =
  'https://raw.githubusercontent.com/GMAK3R/harbor-launcher/main/build/icon.png'

/** Harbor's app background, used behind padded art. */
const PAD_COLOUR = '0b0f14'
const PROXY_HOST = 'wsrv.nl'

interface ArtShape {
  width: number
  height: number
  /** Edge colour of the cover, used to pad it without a visible border. */
  bg?: string
}

/** Shape of art already measured this session. */
const shapes = new Map<string, ArtShape>()
/** Composed "stretch the edges to fill" images, keyed by source art URL. */
const stretched = new Map<string, string>()

let artFit: DiscordArtFit = 'auto'

/** Chosen in Settings; applies to the next presence update. */
export function setArtFit(fit: DiscordArtFit): void {
  artFit = fit === 'contain' || fit === 'cover' || fit === 'stretch' ? fit : 'auto'
}

export function fitMode(): DiscordArtFit {
  return artFit
}

/** Remembered when the resolver measures an image, so the first frame is right. */
export function rememberAspect(
  url: string,
  width: number,
  height: number,
  bg?: string
): void {
  if (width > 0 && height > 0) shapes.set(url, { width, height, bg })
}

/** Registers the uploaded, edge-stretched square for a cover. */
export function rememberStretched(url: string, composedUrl: string): void {
  if (composedUrl) stretched.set(url, composedUrl)
}

export function stretchedUrl(url: string): string | undefined {
  return stretched.get(url)
}

/**
 * What Auto does with a cover:
 *  - near-square art needs no change at all,
 *  - everything else is centred and scaled down to fit, never cropped.
 */
export function autoFitFor(ratio: number | undefined): 'source' | 'contain' {
  if (ratio === undefined) return 'contain'
  return ratio >= 0.88 && ratio <= 1.14 ? 'source' : 'contain'
}

export function steamCapsule(appId: string): string {
  return `https://cdn.cloudflare.steamstatic.com/steam/apps/${appId}/library_600x900.jpg`
}

export function steamHeader(appId: string): string {
  return `https://cdn.cloudflare.steamstatic.com/steam/apps/${appId}/header.jpg`
}

function proxy(url: string, extra: string): string {
  return `https://wsrv.nl/?url=${encodeURIComponent(url)}&w=600&h=600&${extra}&output=jpg&q=90`
}

/**
 * Places an image on the 600×600 card according to the chosen mode. Unknown
 * sizes fall back to padding, which never loses part of the cover.
 */
export function fitSquare(url: string): string {
  if (!/^https?:\/\//i.test(url)) return url
  if (url.includes(PROXY_HOST)) return url

  const shape = shapes.get(url)
  const ratio = shape ? shape.width / shape.height : undefined
  const mode = artFit === 'auto' ? autoFitFor(ratio) : artFit

  if (mode === 'source') return url

  // Stretch: the composed square (edges pulled out) once it exists, otherwise
  // the padded fit until the upload finishes.
  if (mode === 'stretch') {
    const composed = stretched.get(url)
    if (composed) return composed
  }

  // Manual Fill: fill the card, keeping the title at the top.
  if (mode === 'cover') return proxy(url, 'fit=cover&a=top')

  // Fit (and Auto for non-square art): trim the cover's own empty borders (a
  // lot of box art carries a black band above the title), then centre what is
  // left and pad it with the cover's edge colour so the art fills the card
  // without cropping any of it.
  return proxy(url, `trim=10&fit=contain&bg=${shape?.bg ?? PAD_COLOUR}`)
}
