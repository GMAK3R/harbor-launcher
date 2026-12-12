import { nativeImage, type NativeImage } from 'electron'

/**
 * Every Library card is box art at a 2:3 ratio. Artwork arrives from a dozen
 * different places — Steam capsules, Epic tall boxes, Xbox posters, Modrinth
 * instance icons, LaunchBox scans, user uploads — so it is normalised here
 * instead of at each call site: one compositor, one output size, whatever the
 * source aspect happens to be.
 */
export const COVER_WIDTH = 420
export const COVER_HEIGHT = 630

/**
 * Bumped whenever the compositor changes. Stored games carry the version they
 * were built with, so a scan can rebuild older covers in place.
 */
export const COVER_VERSION = 3

const TARGET_RATIO = COVER_WIDTH / COVER_HEIGHT
/** Aspects this close to 2:3 are filled edge to edge with a centre crop. */
const FILL_TOLERANCE = 0.12
/** Larger sources are downscaled before compositing to keep memory flat. */
const MAX_SOURCE_WIDTH = 900
/** Tiny thumbnail the backdrop wash is blurred down from. */
const WASH_WIDTH = 16
const WASH_HEIGHT = 24
/** How much the wash is darkened so the sharp art stays readable on top. */
const WASH_BRIGHTNESS = 0.72

interface Bitmap {
  data: Buffer
  width: number
  height: number
}

function bitmapOf(image: NativeImage): Bitmap | null {
  if (image.isEmpty()) return null
  const { width, height } = image.getSize()
  if (width < 1 || height < 1) return null
  try {
    return { data: image.toBitmap(), width, height }
  } catch {
    return null
  }
}

/** Copies the overlapping part of `source` onto the BGRA canvas at (x, y). */
function blit(
  target: Buffer,
  targetWidth: number,
  targetHeight: number,
  source: Bitmap,
  x: number,
  y: number,
  blend: boolean
): void {
  const startX = Math.max(0, -x)
  const startY = Math.max(0, -y)
  const destX = Math.max(0, x)
  const destY = Math.max(0, y)
  const width = Math.min(source.width - startX, targetWidth - destX)
  const height = Math.min(source.height - startY, targetHeight - destY)
  if (width <= 0 || height <= 0) return

  for (let row = 0; row < height; row += 1) {
    const from = ((startY + row) * source.width + startX) * 4
    const to = ((destY + row) * targetWidth + destX) * 4
    if (!blend) {
      source.data.copy(target, to, from, from + width * 4)
      continue
    }
    for (let column = 0; column < width; column += 1) {
      const src = from + column * 4
      const dst = to + column * 4
      const alpha = source.data[src + 3] / 255
      if (alpha >= 0.999) {
        source.data.copy(target, dst, src, src + 4)
      } else if (alpha > 0.004) {
        for (let channel = 0; channel < 3; channel += 1) {
          target[dst + channel] = Math.round(
            source.data[src + channel] * alpha + target[dst + channel] * (1 - alpha)
          )
        }
        target[dst + 3] = 0xff
      }
    }
  }
}

/**
 * Scales the art up until it covers the card, then crops the overflow evenly.
 * Used for anything already portrait-shaped: Steam capsules, Epic tall boxes,
 * Xbox posters, LaunchBox scans and tall screenshots.
 */
function fillCanvas(image: NativeImage): Buffer | null {
  const { width, height } = image.getSize()
  const scale = Math.max(COVER_WIDTH / width, COVER_HEIGHT / height)
  const scaled = image.resize({
    width: Math.max(COVER_WIDTH, Math.round(width * scale)),
    height: Math.max(COVER_HEIGHT, Math.round(height * scale)),
    quality: 'best'
  })
  const bitmap = bitmapOf(scaled)
  if (!bitmap) return null
  const canvas = Buffer.alloc(COVER_WIDTH * COVER_HEIGHT * 4)
  blit(
    canvas,
    COVER_WIDTH,
    COVER_HEIGHT,
    bitmap,
    -Math.floor((bitmap.width - COVER_WIDTH) / 2),
    -Math.floor((bitmap.height - COVER_HEIGHT) / 2),
    false
  )
  return canvas
}

/**
 * Blurred backdrop built from the art itself: fill-crop it to the card, shrink
 * that to a thumbnail, blow it back up and darken it. Cheap, dependency-free
 * and impossible to produce black bars with.
 */
function washCanvas(image: NativeImage): Buffer | null {
  const filled = fillCanvas(image)
  if (!filled) return null
  const thumb = nativeImage
    .createFromBitmap(filled, { width: COVER_WIDTH, height: COVER_HEIGHT })
    .resize({ width: WASH_WIDTH, height: WASH_HEIGHT, quality: 'good' })
  if (thumb.isEmpty()) return null
  const wash = thumb.resize({
    width: COVER_WIDTH,
    height: COVER_HEIGHT,
    quality: 'best'
  })
  const bitmap = bitmapOf(wash)
  if (!bitmap) return null
  const canvas = Buffer.alloc(COVER_WIDTH * COVER_HEIGHT * 4)
  blit(canvas, COVER_WIDTH, COVER_HEIGHT, bitmap, 0, 0, false)
  for (let index = 0; index < canvas.length; index += 4) {
    canvas[index] = Math.round(canvas[index] * WASH_BRIGHTNESS)
    canvas[index + 1] = Math.round(canvas[index + 1] * WASH_BRIGHTNESS)
    canvas[index + 2] = Math.round(canvas[index + 2] * WASH_BRIGHTNESS)
    canvas[index + 3] = 0xff
  }
  return canvas
}

/**
 * Square and landscape art (Modrinth icons, generic store banners) keeps its
 * whole frame: the card is filled with a blurred wash of the picture and the
 * untouched art sits sharp on top.
 */
function backdropCanvas(image: NativeImage): Buffer | null {
  const canvas = washCanvas(image)
  if (!canvas) return null
  const { width, height } = image.getSize()
  const scale = Math.min(COVER_WIDTH / width, COVER_HEIGHT / height)
  const fitted = image.resize({
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
    quality: 'best'
  })
  const bitmap = bitmapOf(fitted)
  if (!bitmap) return null
  blit(
    canvas,
    COVER_WIDTH,
    COVER_HEIGHT,
    bitmap,
    Math.floor((COVER_WIDTH - bitmap.width) / 2),
    Math.floor((COVER_HEIGHT - bitmap.height) / 2),
    true
  )
  return canvas
}

/** Composes any artwork buffer into a 420x630 PNG, or nothing if it can't decode. */
export function composeCover(buffer: Buffer): Buffer | undefined {
  let image = nativeImage.createFromBuffer(buffer)
  if (image.isEmpty()) return undefined
  const original = image.getSize()
  if (original.width > MAX_SOURCE_WIDTH) {
    image = image.resize({ width: MAX_SOURCE_WIDTH, quality: 'best' })
  }
  const { width, height } = image.getSize()
  if (width < 1 || height < 1) return undefined

  const ratio = width / height
  const offTarget = Math.abs(ratio - TARGET_RATIO) / TARGET_RATIO
  const canvas =
    offTarget <= FILL_TOLERANCE || ratio < TARGET_RATIO
      ? fillCanvas(image)
      : backdropCanvas(image)
  if (!canvas) return undefined

  const composed = nativeImage.createFromBitmap(canvas, {
    width: COVER_WIDTH,
    height: COVER_HEIGHT
  })
  if (composed.isEmpty()) return undefined
  return composed.toPNG()
}

/**
 * True when a cached cover is already a clean 2:3 card, so a pipeline upgrade
 * can leave it untouched instead of rewriting the file.
 */
export function isCardCover(buffer: Buffer): boolean {
  const image = nativeImage.createFromBuffer(buffer)
  if (image.isEmpty()) return false
  const { width, height } = image.getSize()
  if (width !== COVER_WIDTH || height !== COVER_HEIGHT) return false
  const ratio = width / height
  return Math.abs(ratio - TARGET_RATIO) / TARGET_RATIO <= 0.001
}
