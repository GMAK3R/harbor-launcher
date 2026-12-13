/**
 * Art URLs used on the Discord card.
 *
 * Discord renders Rich Presence images as a square thumbnail. Harbor trims the
 * cover's own empty borders, centres what is left and pads it with a colour
 * sampled from the cover's edges, so the whole box art shows without cropping.
 */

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

/** User-supplied image or GIF that replaces the automatic art. */
let customArt = ''
/** User-supplied image or GIF for the idle launcher card. */
let launcherArt = ''

function validArt(url: string): string {
  const trimmed = url.trim()
  return /^https?:\/\//i.test(trimmed) ? trimmed : ''
}

export function setCustomArt(url: string): void {
  customArt = validArt(url)
}

export function customArtUrl(): string {
  return customArt
}

export function setLauncherArt(url: string): void {
  launcherArt = validArt(url)
}

export function launcherArtUrl(): string {
  return launcherArt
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

/** Near-square art needs no change; everything else gets the padded fit. */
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

/**
 * Places an image on the 600×600 card. Non-square art is trimmed of its own
 * empty borders, then centred and padded with its edge colour. Unknown sizes
 * fall back to padding, which never loses part of the cover.
 */
export function fitSquare(url: string): string {
  if (!/^https?:\/\//i.test(url)) return url
  if (url.includes(PROXY_HOST)) return url

  const shape = shapes.get(url)
  const ratio = shape ? shape.width / shape.height : undefined
  if (autoFitFor(ratio) === 'source') return url

  return (
    `https://wsrv.nl/?url=${encodeURIComponent(url)}` +
    `&w=600&h=600&trim=10&fit=contain&bg=${shape?.bg ?? PAD_COLOUR}` +
    '&output=jpg&q=90'
  )
}
