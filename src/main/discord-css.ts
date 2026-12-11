import { existsSync, readFileSync } from 'fs'
import { dirname, resolve } from 'path'
import { pathToFileURL } from 'url'
import { net } from 'electron'
import type { DiscordPalette } from '../shared/types'

/**
 * Discord themes are plain CSS written for the Discord client. Two things get in
 * the way of using them anywhere else:
 *
 *  - many of them are little more than an `@import` to a hosted stylesheet;
 *  - relative `url()` assets resolve against Discord's origin, not the theme file.
 *
 * `bundleDiscordTheme` inlines imports (local and https) and rewrites relative
 * asset URLs to `file://`, producing CSS that can be dropped into any document.
 * `extractPalette` then reads the semantic colour variables Discord themes set,
 * so the launcher can adopt the theme's palette without importing its layout CSS.
 */

const MAX_BYTES = 1_500_000
const MAX_IMPORT_DEPTH = 4
const FETCH_TIMEOUT_MS = 8000

const IMPORT_PATTERN = /@import\s+(?:url\(\s*)?['"]?([^'")\s;]+)['"]?\s*\)?[^;]*;/gi
const URL_PATTERN = /url\(\s*(['"]?)([^'")]+)\1\s*\)/gi

function stripComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, '')
}

async function fetchCss(url: string): Promise<string> {
  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS)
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
    const css = await fetchCss(spec)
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

const PROPERTY_PATTERN = /(--[a-z0-9_-]+)\s*:\s*([^;{}]+)/gi
const VAR_PATTERN = /^var\(\s*(--[a-z0-9_-]+)\s*(?:,\s*([\s\S]+))?\)$/i

function collectProperties(css: string): Map<string, string> {
  const properties = new Map<string, string>()
  for (const match of css.matchAll(PROPERTY_PATTERN)) {
    const name = match[1].toLowerCase()
    const value = match[2].trim()
    if (!value) continue
    // Later declarations win, mirroring the CSS cascade for equal specificity.
    properties.set(name, value)
  }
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

function toHex(value: string): string | null {
  const raw = value.trim().toLowerCase()
  if (!raw) return null

  const hex = /^#([0-9a-f]{3,8})$/i.exec(raw)
  if (hex) {
    const digits = hex[1]
    if (digits.length === 3 || digits.length === 4) {
      const [r, g, b] = digits.split('')
      return `#${r}${r}${g}${g}${b}${b}`
    }
    if (digits.length === 6 || digits.length === 8) return `#${digits.slice(0, 6)}`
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
    return `#${channels
      .map((channel) => clampChannel(channel).toString(16).padStart(2, '0'))
      .join('')}`
  }

  const hsl = /^hsla?\(([^)]+)\)$/.exec(raw)
  if (hsl) {
    const parts = hsl[1].split(/[,/]/).map((part) => part.trim())
    if (parts.length < 3) return null
    const hue = Number.parseFloat(parts[0])
    const saturation = Number.parseFloat(parts[1]) / 100
    const lightness = Number.parseFloat(parts[2]) / 100
    if ([hue, saturation, lightness].some((channel) => Number.isNaN(channel))) return null
    const chroma = (1 - Math.abs(2 * lightness - 1)) * saturation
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
    return `#${[r, g, b]
      .map((channel) => clampChannel((channel + m) * 255).toString(16).padStart(2, '0'))
      .join('')}`
  }

  return null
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

const SURFACE_NAME = /(?:^|[-_])(?:bg|background|backdrop|surface|panel|base|deep|shade|dark)(?:[-_]?\d+)?$/i
const ACCENT_NAME =
  /(?:^|[-_])(?:accent|brand|sec|secondary|highlight|link|primary|glow|neon|purple|violet|pink|blue|cyan|teal|green|orange|amber|gold|red)(?:[-_]?\d+)?$/i
const TEXT_NAME = /(?:^|[-_])(?:text|font|fg|foreground|content)(?:[-_]?\d+)?$/i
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
 * Theme-specific fallback. Many themes (Dark+, for one) never touch Discord's
 * variables — they define `--something-bg` / `--something-accent` and use those
 * throughout. This reads the names and usage counts to infer the same palette.
 */
function derivedPalette(css: string, properties: Map<string, string>): PartialPalette {
  const uses = new Map<string, number>()
  for (const match of css.matchAll(/var\(\s*(--[a-z0-9_-]+)/gi)) {
    const name = match[1].toLowerCase()
    uses.set(name, (uses.get(name) ?? 0) + 1)
  }

  const entries: { name: string; hex: string; uses: number }[] = []
  for (const [name, raw] of properties) {
    const resolved = resolveProperty(raw, properties)
    const hex = resolved ? toHex(resolved) : null
    if (hex) entries.push({ name, hex, uses: uses.get(name) ?? 0 })
  }

  const surfaces = entries
    .filter((entry) => SURFACE_NAME.test(entry.name))
    .sort((a, b) => b.uses - a.uses)

  const backgroundTally = colorsInDeclarations(css, /background(?:-color)?\s*:\s*([^;{}]+)/gi)
  const textTally = colorsInDeclarations(css, /(?:^|[;{])\s*color\s*:\s*([^;{}]+)/gi)

  const background =
    surfaces[0]?.hex ??
    topColor(backgroundTally, (hex) => luminance(hex) < 0.35) ??
    topColor(backgroundTally, () => true)

  if (!background) return {}
  const scheme = luminance(background) < 0.45 ? 'dark' : 'light'

  // Surfaces sorted by usage; prefer shades that actually differ from the base.
  const distinct = surfaces.filter((entry) => entry.hex !== background)
  const panel = distinct[0]?.hex
  const elevated = distinct[1]?.hex

  const textFromVars = entries
    .filter((entry) => TEXT_NAME.test(entry.name))
    .filter((entry) => contrast(entry.hex, background) >= 3)
    .sort((a, b) => b.uses - a.uses)[0]?.hex

  const text =
    textFromVars ??
    topColor(textTally, (hex) => contrast(hex, background) >= 4.5) ??
    topColor(textTally, (hex) => contrast(hex, background) >= 2.5)

  const accentCandidates = entries
    .filter((entry) => ACCENT_NAME.test(entry.name))
    .filter((entry) => saturation(entry.hex) > 0.2)
    .sort((a, b) => saturation(b.hex) - saturation(a.hex) || b.uses - a.uses)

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
  const text =
    merged.text ?? (scheme === 'dark' ? '#e7edf4' : '#1b1f24')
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
