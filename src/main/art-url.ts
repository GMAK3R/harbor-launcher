/**
 * Art URLs used on the Discord card.
 *
 * Discord renders Rich Presence images as a square thumbnail and centre-crops
 * anything that isn't square, which cuts the top and bottom off a portrait
 * cover (and makes it look zoomed). Game art is therefore passed through a
 * public image proxy that fits the whole cover onto a square canvas, padded
 * with Harbor's own background colour.
 */

export const HARBOR_ICON =
  'https://raw.githubusercontent.com/GMAK3R/harbor-launcher/main/build/icon.png'

/** Harbor's app background, used to pad portrait art. */
const PAD_COLOUR = '0b0f14'
const PROXY_HOST = 'wsrv.nl'

export function steamCapsule(appId: string): string {
  return `https://cdn.cloudflare.steamstatic.com/steam/apps/${appId}/library_600x900.jpg`
}

export function steamHeader(appId: string): string {
  return `https://cdn.cloudflare.steamstatic.com/steam/apps/${appId}/header.jpg`
}

/**
 * Fits any image onto a 600×600 canvas without cropping it. Already-square
 * images (Harbor's logo) and non-http values are returned untouched.
 */
export function fitSquare(url: string): string {
  if (!/^https?:\/\//i.test(url)) return url
  if (url.includes(PROXY_HOST)) return url
  return (
    `https://wsrv.nl/?url=${encodeURIComponent(url)}` +
    `&w=600&h=600&fit=contain&bg=${PAD_COLOUR}&output=jpg&q=90`
  )
}
