/**
 * Art URLs used on the Discord card.
 *
 * Discord renders Rich Presence images as a square thumbnail. A portrait cover
 * is therefore either centre-cropped (cut off, and zoomed) or padded. Harbor
 * fits the whole cover onto a square canvas by default, and can instead fill
 * the card when the user prefers bigger art.
 */

import type { DiscordArtFit } from '../shared/types'

export const HARBOR_ICON =
  'https://raw.githubusercontent.com/GMAK3R/harbor-launcher/main/build/icon.png'

/** Harbor's app background, used to pad portrait art. */
const PAD_COLOUR = '0b0f14'
const PROXY_HOST = 'wsrv.nl'

let artFit: DiscordArtFit = 'contain'

/** Chosen in Settings; applies to the next presence update. */
export function setArtFit(fit: DiscordArtFit): void {
  artFit = fit === 'cover' ? 'cover' : 'contain'
}

export function steamCapsule(appId: string): string {
  return `https://cdn.cloudflare.steamstatic.com/steam/apps/${appId}/library_600x900.jpg`
}

export function steamHeader(appId: string): string {
  return `https://cdn.cloudflare.steamstatic.com/steam/apps/${appId}/header.jpg`
}

/**
 * Puts any image on a 600×600 canvas. `contain` keeps the whole cover visible
 * with Harbor's dark padding; `cover` fills the square and smart-crops toward
 * the most interesting part. Already-square images (Harbor's logo) and
 * non-http values are returned untouched.
 */
export function fitSquare(url: string): string {
  if (!/^https?:\/\//i.test(url)) return url
  if (url.includes(PROXY_HOST)) return url
  const fit =
    artFit === 'cover'
      ? 'fit=cover&a=attention'
      : `fit=contain&bg=${PAD_COLOUR}`
  return `https://wsrv.nl/?url=${encodeURIComponent(url)}&w=600&h=600&${fit}&output=jpg&q=90`
}
