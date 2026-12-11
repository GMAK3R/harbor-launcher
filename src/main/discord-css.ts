import { createHash } from 'crypto'
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'fs'
import { dirname, join, resolve } from 'path'
import { fileURLToPath, pathToFileURL } from 'url'
import { nativeImage, net } from 'electron'
import type { DiscordPalette } from '../shared/types'

/**
 * Discord themes are plain CSS written for the Discord client. Three things get
 * in the way of using them anywhere else:
 *
 *  - many of them are little more than an `@import` to a hosted stylesheet;
 *  - relative `url()` assets resolve against Discord's origin, not the theme file;
 *  - their artwork usually lives behind a `url()` on a private variable.
 *
 * `bundleDiscordTheme` inlines imports (local and https) and rewrites relative
 * asset URLs to `file://`, producing CSS that can be dropped into any document.
 * `extractPalette` reads the colours, and `resolveDiscordArtwork` finds and
 * caches the wallpaper-like image a theme references.
 */

const MAX_BYTES = 1_500_000
const MAX_IMPORT_DEPTH = 4
const FETCH_TIMEOUT_MS = 8000
const ARTWORK_TIMEOUT_MS = 20000
const MAX_ARTWORK_BYTES = 20_000_000

const IMPORT_PATTERN = /@import\s+(?:url\(\s*)?['"]?([^'")\s;]+)['"]?\s*\)?[^;]*;/gi
const URL_PATTERN = /url\(\s*(['"]?)([^'")]+)\1\s*\)/gi

function stripComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, '')
}

async function fetchText(url: string, timeout = FETCH_TIMEOUT_MS): Promise<string> {
  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeout)
    try {
      const response = await net.fetch(url, { signal: controller.signal })
      if (!response.ok) return ''
      const text = await response.text()
      return text.slice(0, MAX_BYTES)
    } finally {
      clearTimeout(timer)
    }
  } catch {
    return ''
  }
}

function rewriteUrls(css: string, baseDir: string): string {
  return css.replace(URL_PATTERN, (full, _quote: string, target: string) => {
    const value = target.trim()
    if (!value || /^(data:|https?:|file:|blob:|#)/i.test(value)) return full
    if (value.startsWith('//')) return `url("https:${value}")`
    try {
      return `url("${pathToFileURL(resolve(baseDir, value)).href}")`
    } catch {
      return full
    }
  })
}

interface BundleState {
  seen: Set<string>
  bytes: number
}

async function loadImport(
  spec: string,
  baseDir: string | null,
  depth: number,
  state: BundleState
): Promise<string> {
  if (state.bytes > MAX_BYTES) return ''

  if (/^https?:\/\//i.test(spec)) {
    if (state.seen.has(spec)) return ''
    state.seen.add(spec)
    const css = await fetchText(spec)
    state.bytes += css.length
    // Remote stylesheets have no local directory, so their relative URLs keep
    // resolving against the stylesheet URL, as CSS would normally do.
    return inlineCss(css, null, depth, state)
  }

  const localPath = baseDir ? resolve(baseDir, spec) : resolve(spec)
  const key = localPath.toLowerCase()
  if (state.seen.has(key) || !existsSync(localPath)) return ''
  state.seen.add(key)
  try {
    const css = readFileSync(localPath, 'utf8')
    state.bytes += css.length
    return await inlineCss(css, dirname(localPath), depth, state)
  } catch {
    return ''
  }
}

async function inlineCss(
  css: string,
  baseDir: string | null,
  depth: number,
  state: BundleState
): Promise<string> {
  const source = stripComments(css)
  const rendered = baseDir ? rewriteUrls(source, baseDir) : source
  if (depth >= MAX_IMPORT_DEPTH) return rendered

  const matches = [...rendered.matchAll(IMPORT_PATTERN)]
  if (matches.length === 0) return rendered

  let output = ''
  let cursor = 0
  for (const match of matches) {
    const index = match.index ?? 0
    output += rendered.slice(cursor, index)
    cursor = index + match[0].length
    output += await loadImport(match[1].trim(), baseDir, depth + 1, state)
  }
  output += rendered.slice(cursor)
  return output
}

/** Returns self-contained CSS for a Discord theme file. */
export async function bundleDiscordTheme(filePath: string): Promise<string> {
  if (!existsSync(filePath)) return ''
  let css: string
  try {
    css = readFileSync(filePath, 'utf8')
  } catch {
    return ''
  }
  const state: BundleState = { seen: new Set([filePath.toLowerCase()]), bytes: css.length }
  return inlineCss(css, dirname(filePath), 0, state)
}

/* ------------------------------------------------------------------ */
/* Palette extraction                                                  */
/* ------------------------------------------------------------------ */

const BLOCK_PATTERN = /([^{}]+)\{([^{}]*)\}/g
const DECLARATION_PATTERN = /(--[a-z0-9_-]+)\s*:\s*([^;{}]+)/gi
const VAR_PATTERN = /^var\(\s*(--[a-z0-9_-]+)\s*(?:,\s*([\s\S]+))?\)$/i

const NAMED_COLORS: Record<string, string> = {
  white: '#ffffff',
  black: '#000000',
  red: '#ff0000',
  green: '#008000',
  blue: '#0000ff',
  yellow: '#ffff00',
  cyan: '#00ffff',
  aqua: '#00ffff',
  magenta: '#ff00ff',
  fuchsia: '#ff00ff',
  gray: '#808080',
  grey: '#808080',
  silver: '#c0c0c0',
  maroon: '#800000',
  olive: '#808000',
  lime: '#00ff00',
  teal: '#008080',
  navy: '#000080',
  purple: '#800080',
  orange: '#ffa500',
  pink: '#ffc0cb',
  brown: '#a52a2a',
  gold: '#ffd700',
  violet: '#ee82ee',
  indigo: '#4b0082',
  crimson: '#dc143c',
  salmon: '#fa8072',
  tomato: '#ff6347',
  turquoise: '#40e0d0'
}

/**
 * Custom properties are collected per selector so a theme's `.theme-light`
 * block can't overwrite the palette it defines for `:root` / `.theme-dark`.
 */
function selectorWeight(selector: string): number {
  const value = selector.toLowerCase()
  if (value.includes('.theme-light')) return 0
  if (value.includes(':root')) return 4
  if (value.includes('.theme-dark')) return 3
  if (/(^|[\s,])(html|body)([\s,:{]|$)/.test(value)) return 3
  if (value.includes('@media')) return 1
  return 2
}

function collectProperties(css: string): Map<string, string> {
  const best = new Map<string, { value: string; weight: number }>()
  for (const block of css.matchAll(BLOCK_PATTERN)) {
    const weight = selectorWeight(block[1])
    for (const declaration of block[2].matchAll(DECLARATION_PATTERN)) {
      const name = declaration[1].toLowerCase()
      const value = declaration[2].trim()
      if (!value) continue
      const previous = best.get(name)
      if (!previous || weight >= previous.weight) best.set(name, { value, weight })
    }
  }
  const properties = new Map<string, string>()
  for (const [name, entry] of best) properties.set(name, entry.value)
  return properties
}

function resolveProperty(
  value: string,
  properties: Map<string, string>,
  depth = 0
): string | null {
  if (depth > 8) return null
  const trimmed = value.trim()
  const reference = VAR_PATTERN.exec(trimmed)
  if (!reference) return trimmed
  const next = properties.get(reference[1].toLowerCase()) ?? reference[2]
  if (!next) return null
  return resolveProperty(next, properties, depth + 1)
}

function clampChannel(value: number): number {
  return Math.max(0, Math.min(255, Math.round(value)))
}

interface ColorValue {
  hex: string
  alpha: number
}

function toColor(value: string): ColorValue | null {
  const raw = value.trim().toLowerCase()
  if (!raw) return null

  const named = NAMED_COLORS[raw]
  if (named) return { hex: named, alpha: 1 }

  const hex = /^#([0-9a-f]{3,8})$/i.exec(raw)
  if (hex) {
    const digits = hex[1]
    if (digits.length === 3 || digits.length === 4) {
      const [r, g, b] = digits.split('')
      const alpha = digits.length === 4 ? Number.parseInt(`${digits[3]}${digits[3]}`, 16) / 255 : 1
      return { hex: `#${r}${r}${g}${g}${b}${b}`, alpha }
    }
    if (digits.length === 6 || digits.length === 8) {
      const alpha = digits.length === 8 ? Number.parseInt(digits.slice(6, 8), 16) / 255 : 1
      return { hex: `#${digits.slice(0, 6)}`, alpha }
    }
    return null
  }

  const rgb = /^rgba?\(([^)]+)\)$/.exec(raw)
  if (rgb) {
    const parts = rgb[1].split(/[,/]/).map((part) => part.trim())
    const channels = parts.slice(0, 3).map((part) => {
      if (part.endsWith('%')) return (Number.parseFloat(part) / 100) * 255
      return Number.parseFloat(part)
    })
    if (channels.some((channel) => Number.isNaN(channel))) return null
    const alphaPart = parts[3]
    const alpha = alphaPart
      ? alphaPart.endsWith('%')
        ? Number.parseFloat(alphaPart) / 100
        : Number.parseFloat(alphaPart)
      : 1
    return {
      hex: `#${channels
        .map((channel) => clampChannel(channel).toString(16).padStart(2, '0'))
        .join('')}`,
      alpha: Number.isNaN(alpha) ? 1 : Math.max(0, Math.min(1, alpha))
    }
  }

  // Discord themes frequently store colours as bare "r, g, b" triplets.
  const triplet = /^(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})$/.exec(raw)
  if (triplet) {
    return {
      hex: `#${triplet
        .slice(1, 4)
        .map((part) => clampChannel(Number.parseInt(part, 10)).toString(16).padStart(2, '0'))
        .join('')}`,
      alpha: 1
    }
  }

  const hsl = /^hsla?\(([^)]+)\)$/.exec(raw)
  if (hsl) {
    const parts = hsl[1].split(/[,/]/).map((part) => part.trim())
    if (parts.length < 3) return null
    const hue = Number.parseFloat(parts[0])
    const saturationValue = Number.parseFloat(parts[1]) / 100
    const lightness = Number.parseFloat(parts[2]) / 100
    if ([hue, saturationValue, lightness].some((channel) => Number.isNaN(channel))) return null
    const chroma = (1 - Math.abs(2 * lightness - 1)) * saturationValue
    const segment = ((hue % 360) + 360) % 360
    const x = chroma * (1 - Math.abs(((segment / 60) % 2) - 1))
    const m = lightness - chroma / 2
    const [r, g, b] =
      segment < 60
        ? [chroma, x, 0]
        : segment < 120
          ? [x, chroma, 0]
          : segment < 180
            ? [0, chroma, x]
            : segment < 240
              ? [0, x, chroma]
              : segment < 300
                ? [x, 0, chroma]
                : [chroma, 0, x]
    return {
      hex: `#${[r, g, b]
        .map((channel) => clampChannel((channel + m) * 255).toString(16).padStart(2, '0'))
        .join('')}`,
      alpha: 1
    }
  }

  return null
}

function toHex(value: string): string | null {
  return toColor(value)?.hex ?? null
}

function luminance(hex: string): number {
  const value = Number.parseInt(hex.replace('#', ''), 16)
  const channels = [(value >> 16) & 255, (value >> 8) & 255, value & 255].map((channel) => {
    const normalized = channel / 255
    return normalized <= 0.03928 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4
  })
  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722
}

function contrast(a: string, b: string): number {
  const first = luminance(a)
  const second = luminance(b)
  const lighter = Math.max(first, second)
  const darker = Math.min(first, second)
  return (lighter + 0.05) / (darker + 0.05)
}

function lighten(hex: string, amount: number): string {
  const value = Number.parseInt(hex.replace('#', ''), 16)
  const mix = (channel: number): number => Math.round(channel + (255 - channel) * amount)
  return `#${[mix((value >> 16) & 255), mix((value >> 8) & 255), mix(value & 255)]
    .map((channel) => channel.toString(16).padStart(2, '0'))
    .join('')}`
}

function darken(hex: string, amount: number): string {
  const value = Number.parseInt(hex.replace('#', ''), 16)
  const mix = (channel: number): number => Math.round(channel * (1 - amount))
  return `#${[mix((value >> 16) & 255), mix((value >> 8) & 255), mix(value & 255)]
    .map((channel) => channel.toString(16).padStart(2, '0'))
    .join('')}`
}

function blend(from: string, to: string, amount: number): string {
  const a = Number.parseInt(from.replace('#', ''), 16)
  const b = Number.parseInt(to.replace('#', ''), 16)
  const channels = [16, 8, 0].map((shift) => {
    const first = (a >> shift) & 255
    const second = (b >> shift) & 255
    return Math.round(first + (second - first) * amount)
  })
  return `#${channels.map((channel) => channel.toString(16).padStart(2, '0')).join('')}`
}

function saturation(hex: string): number {
  const value = Number.parseInt(hex.replace('#', ''), 16)
  const channels = [(value >> 16) & 255, (value >> 8) & 255, value & 255].map((c) => c / 255)
  const max = Math.max(...channels)
  const min = Math.min(...channels)
  if (max === 0) return 0
  return (max - min) / max
}

interface PartialPalette {
  background?: string
  panel?: string
  elevated?: string
  text?: string
  textMuted?: string
  accent?: string
}

/** Reads Discord's own semantic variables, which most client themes override. */
function semanticPalette(properties: Map<string, string>): PartialPalette {
  const pick = (...names: string[]): string | undefined => {
    for (const name of names) {
      const raw = properties.get(name)
      if (!raw) continue
      const resolved = resolveProperty(raw, properties)
      const hex = resolved ? toHex(resolved) : null
      if (hex) return hex
    }
    return undefined
  }

  return {
    background: pick('--background-primary', '--background-base-lowest', '--background-base-lower'),
    panel: pick('--background-secondary', '--background-base-lower'),
    elevated: pick(
      '--background-secondary-alt',
      '--background-floating',
      '--background-surface-high',
      '--background-surface-higher'
    ),
    text: pick('--text-normal', '--text-default', '--text-primary', '--header-primary'),
    textMuted: pick('--text-muted', '--header-secondary', '--interactive-normal', '--text-secondary'),
    accent: pick('--brand-experiment', '--brand-500', '--brand-360', '--text-link')
  }
}

// Themes often decorate their palette names (`--primary1-colour`, `--bg-2`).
// Stripping the decoration lets one set of keyword patterns cover them all.
function baseName(name: string): string {
  return name.replace(/^--/, '').replace(/[-_](colour|color|hex|value|rgb|rgba)$/i, '')
}

const SURFACE_NAME =
  /(?:^|[-_])(?:bg|background|backdrop|surface|panel|base|deep|shade|dark|window|sidebar|card|modal|popup|chat|channel|secondary)(?:[-_]?\d+)?$/i
const ACCENT_NAME =
  /(?:^|[-_])(?:accent|brand|primary|highlight|link|glow|neon|purple|violet|pink|blue|cyan|teal|green|orange|amber|gold|red)(?:[-_]?\d+)?$/i
const TEXT_NAME = /(?:^|[-_])(?:text|font|fg|foreground|content|activetext)/i
const COLOR_TOKEN = /#[0-9a-f]{3,8}\b|rgba?\([^)]*\)|hsla?\([^)]*\)/gi

function colorsInDeclarations(css: string, property: RegExp): Map<string, number> {
  const tally = new Map<string, number>()
  for (const match of css.matchAll(property)) {
    for (const token of match[1].match(COLOR_TOKEN) ?? []) {
      const hex = toHex(token)
      if (hex) tally.set(hex, (tally.get(hex) ?? 0) + 1)
    }
  }
  return tally
}

function topColor(tally: Map<string, number>, accept: (hex: string) => boolean): string | undefined {
  let best: { hex: string; count: number } | null = null
  for (const [hex, count] of tally) {
    if (!accept(hex)) continue
    if (!best || count > best.count) best = { hex, count }
  }
  return best?.hex
}

/**
 * Theme-specific fallback. Many themes (Dark+, GGO Kirito, …) never touch
 * Discord's variables — they define `--something-bg` / `--something-colour`
 * and use those throughout. This reads the names and usage counts to infer the
 * same palette.
 */
function derivedPalette(css: string, properties: Map<string, string>): PartialPalette {
  const uses = new Map<string, number>()
  for (const match of css.matchAll(/var\(\s*(--[a-z0-9_-]+)/gi)) {
    const name = match[1].toLowerCase()
    uses.set(name, (uses.get(name) ?? 0) + 1)
  }

  const entries: { name: string; base: string; hex: string; alpha: number; uses: number }[] = []
  for (const [name, raw] of properties) {
    const resolved = resolveProperty(raw, properties)
    const color = resolved ? toColor(resolved) : null
    if (color) {
      entries.push({ name, base: baseName(name), hex: color.hex, alpha: color.alpha, uses: uses.get(name) ?? 0 })
    }
  }

  const surfaces = entries
    .filter((entry) => SURFACE_NAME.test(entry.base))
    .sort((a, b) => b.uses - a.uses)

  const backgroundTally = colorsInDeclarations(css, /background(?:-color)?\s*:\s*([^;{}]+)/gi)
  const textTally = colorsInDeclarations(css, /(?:^|[;{])\s*color\s*:\s*([^;{}]+)/gi)

  const background =
    surfaces[0]?.hex ??
    topColor(backgroundTally, (hex) => luminance(hex) < 0.35) ??
    topColor(backgroundTally, () => true)

  if (!background) return {}
  const scheme = luminance(background) < 0.45 ? 'dark' : 'light'

  // Translucent theme colours are meant to sit on top of the background, so
  // composite them instead of treating a 50% grey as a flat mid-grey surface.
  const onBackground = (hex: string, alpha: number): string =>
    alpha >= 0.999 ? hex : blend(background, hex, alpha)

  const distinct = surfaces
    .map((entry) => ({ ...entry, effective: onBackground(entry.hex, entry.alpha) }))
    .filter((entry) => entry.effective !== background)
    // Keep surfaces within a sane band of the base; rogue near-white greys are
    // replaced with a derived shade below.
    .filter((entry) => Math.abs(luminance(entry.effective) - luminance(background)) < 0.25)

  const panel = distinct[0]?.effective
  const elevated = distinct[1]?.effective

  const textFromVars = entries
    .filter((entry) => TEXT_NAME.test(entry.base))
    .map((entry) => ({ hex: onBackground(entry.hex, entry.alpha), uses: entry.uses }))
    .filter((entry) => contrast(entry.hex, background) >= 3)
    .sort((a, b) => b.uses - a.uses)[0]?.hex

  const text =
    textFromVars ??
    topColor(textTally, (hex) => contrast(hex, background) >= 4.5) ??
    topColor(textTally, (hex) => contrast(hex, background) >= 2.5)

  const accentCandidates = entries
    .filter((entry) => !SURFACE_NAME.test(entry.base) && ACCENT_NAME.test(entry.base))
    .map((entry) => ({ ...entry, hex: onBackground(entry.hex, entry.alpha) }))
    .filter((entry) => saturation(entry.hex) >= 0.25 && contrast(entry.hex, background) >= 1.8)
    .sort(
      (a, b) =>
        Number(ACCENT_NAME.test(b.base) && /accent|brand|primary|highlight|link/.test(b.base)) -
          Number(ACCENT_NAME.test(a.base) && /accent|brand|primary|highlight|link/.test(a.base)) ||
        saturation(b.hex) - saturation(a.hex) ||
        b.uses - a.uses
    )

  const accent = accentCandidates[0]?.hex

  return {
    background,
    panel: panel ?? (scheme === 'dark' ? lighten(background, 0.05) : darken(background, 0.04)),
    elevated:
      elevated ?? (scheme === 'dark' ? lighten(background, 0.09) : darken(background, 0.07)),
    text,
    textMuted: text ? blend(text, background, 0.4) : undefined,
    accent
  }
}

/**
 * Pulls the palette a Discord theme defines, first from Discord's semantic
 * variables and then from the theme's own naming when it uses private ones.
 */
export function extractPalette(css: string): DiscordPalette | null {
  const properties = collectProperties(css)
  const semantic = semanticPalette(properties)
  const derived = derivedPalette(css, properties)
  const merged: PartialPalette = {
    background: semantic.background ?? derived.background,
    panel: semantic.panel ?? derived.panel,
    elevated: semantic.elevated ?? derived.elevated,
    text: semantic.text ?? derived.text,
    textMuted: semantic.textMuted ?? derived.textMuted,
    accent: semantic.accent ?? derived.accent
  }

  if (!merged.background) return null
  const scheme = luminance(merged.background) < 0.45 ? 'dark' : 'light'

  // Plenty of themes only paint surfaces and leave text to Discord's own tokens.
  // Falling back to the app's normal text colour keeps those themes usable.
  const text = merged.text ?? (scheme === 'dark' ? '#e7edf4' : '#1b1f24')
  // A theme that sets nothing usable should not repaint the app in muddy greys.
  if (contrast(merged.background, text) < 2.5) return null

  return {
    background: merged.background,
    panel: merged.panel ?? merged.background,
    elevated: merged.elevated ?? merged.panel ?? merged.background,
    text,
    textMuted: merged.textMuted ?? blend(text, merged.background, 0.4),
    accent: merged.accent ?? (scheme === 'dark' ? '#2dd4bf' : '#0d9488'),
    scheme
  }
}

/* ------------------------------------------------------------------ */
/* Theme artwork                                                       */
/* ------------------------------------------------------------------ */

interface ArtworkCandidate {
  url: string
  weight: number
  order: number
}

const IMAGE_URL = /\.(png|jpe?g|webp|gif|avif|bmp)(\?|#|$)/i

function urlsIn(value: string): string[] {
  const urls: string[] = []
  for (const match of value.matchAll(URL_PATTERN)) {
    const url = match[2].trim()
    if (url) urls.push(url)
  }
  return urls
}

function selectorBefore(css: string, index: number): string {
  const open = css.lastIndexOf('{', index)
  if (open === -1) return ''
  const close = css.lastIndexOf('}', open)
  return css.slice(close + 1, open).trim().slice(-120)
}

/**
 * Wallpaper-like images are the ones a theme wires to a background-ish variable
 * or property. Icons, emoji, cursors, sprites and avatars are demoted so a
 * theme's avatar decoration never becomes the launcher wallpaper.
 */
export function collectArtworkCandidates(css: string): ArtworkCandidate[] {
  const candidates: ArtworkCandidate[] = []
  let order = 0

  const push = (rawUrl: string, weight: number, context = ''): void => {
    const url = rawUrl.trim()
    if (!url || /^data:/i.test(url)) return
    if (!IMAGE_URL.test(url)) return
    let score = weight
    // Icons, avatars, cursors and decorative sprites are never wallpapers.
    if (/icon|emoji|avatar|logo|cursor|badge|sprite|banner|selector|thumb/i.test(`${context} ${url}`)) {
      score -= 70
    }
    if (score > 0) candidates.push({ url, weight: score, order: order++ })
  }

  for (const match of css.matchAll(/(--[a-z0-9_-]+)\s*:\s*([^;{}]+)/gi)) {
    const name = match[1].toLowerCase()
    for (const url of urlsIn(match[2])) {
      if (/background|wallpaper|(^|[-_])bg([-_]|$)/.test(name)) push(url, 100, name)
      else if (/image|photo|art/.test(name)) push(url, 40, name)
      else push(url, 15, name)
    }
  }

  for (const match of css.matchAll(/background(?:-image)?\s*:\s*([^;{}]+)/gi)) {
    const selector = selectorBefore(css, match.index ?? 0).toLowerCase()
    const onPage = /(^|[\s,])body|html|:root|#app-mount|\.theme-dark|\.app([\s,:{]|$)/.test(selector)
    for (const url of urlsIn(match[1])) push(url, onPage ? 90 : 60, selector)
  }

  return candidates.sort((a, b) => b.weight - a.weight || a.order - b.order)
}

interface ImageInfo {
  width: number
  height: number
}

function inspectImage(filePath: string): ImageInfo | null {
  try {
    const stats = statSync(filePath)
    if (stats.size < 4096) return null
    const image = nativeImage.createFromPath(filePath)
    if (!image.isEmpty()) {
      const { width, height } = image.getSize()
      if (width < 400 || height < 225) return null
      return { width, height }
    }
    // Formats Chromium decodes but nativeImage may not (webp/avif/animated gif):
    // fall back to size as the signal, which still rejects icons.
    return stats.size > 120_000 ? { width: 1280, height: 720 } : null
  } catch {
    return null
  }
}

async function downloadArtwork(url: string, cacheDir: string): Promise<string | null> {
  try {
    const hash = createHash('sha1').update(url).digest('hex')
    const extension = IMAGE_URL.exec(new URL(url).pathname)?.[1]?.toLowerCase() ?? 'png'
    const target = join(cacheDir, `${hash}.${extension === 'jpeg' ? 'jpg' : extension}`)
    if (existsSync(target) && statSync(target).size > 4096) return target

    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), ARTWORK_TIMEOUT_MS)
    try {
      const response = await net.fetch(url, { signal: controller.signal })
      if (!response.ok) return null
      const buffer = Buffer.from(await response.arrayBuffer())
      if (buffer.length < 4096 || buffer.length > MAX_ARTWORK_BYTES) return null
      mkdirSync(cacheDir, { recursive: true })
      writeFileSync(target, buffer)
      return target
    } finally {
      clearTimeout(timer)
    }
  } catch {
    return null
  }
}

/**
 * Finds the best wallpaper image a theme references, downloading remote artwork
 * into the cache folder so it works offline and through Harbor's media server.
 */
export async function resolveDiscordArtwork(
  css: string,
  cacheDir: string
): Promise<string | null> {
  const seen = new Set<string>()
  let best: { path: string; score: number } | null = null

  for (const candidate of collectArtworkCandidates(css).slice(0, 8)) {
    if (seen.has(candidate.url)) continue
    seen.add(candidate.url)

    let localPath: string | null = null
    const url = candidate.url
    if (/^https?:\/\//i.test(url)) {
      localPath = await downloadArtwork(url, cacheDir)
    } else if (url.startsWith('file:')) {
      try {
        localPath = fileURLToPath(url)
      } catch {
        localPath = null
      }
    } else if (/^[a-z]:[\\/]/i.test(url) || url.startsWith('/')) {
      localPath = url
    }

    if (!localPath || !existsSync(localPath)) continue
    const info = inspectImage(localPath)
    if (!info) continue

    const area = info.width * info.height
    let score = candidate.weight + Math.min(50, area / 300_000)
    if (info.width >= info.height * 1.15) score += 8
    // Square-ish, small files are usually icons that slipped through.
    if (area < 300_000) score -= 50

    if (!best || score > best.score) best = { path: localPath, score }
    // A large, landscape image behind a background variable is as good as it gets.
    if (candidate.weight >= 90 && area >= 900_000 && info.width >= info.height) break
  }

  return best?.path ?? null
}
