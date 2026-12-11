import type { CSSProperties } from 'react'
import type { DiscordPalette } from '@shared/types'

const HEX = /^#([0-9a-f]{6})$/i

function channels(hex: string): [number, number, number] | null {
  const match = HEX.exec(hex)
  if (!match) return null
  const value = Number.parseInt(match[1], 16)
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255]
}

function toHex(values: number[]): string {
  return `#${values
    .map((channel) => Math.max(0, Math.min(255, Math.round(channel))).toString(16).padStart(2, '0'))
    .join('')}`
}

export function hexToRgba(hex: string, alpha: number): string {
  const rgb = channels(hex)
  if (!rgb) return `rgba(45, 212, 191, ${alpha})`
  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha})`
}

export function lightenHex(hex: string, amount: number): string {
  const rgb = channels(hex)
  if (!rgb) return '#38bdf8'
  return toHex(rgb.map((channel) => channel + (255 - channel) * amount))
}

/** Picks near-black or white, whichever is readable on the given color. */
export function readableInk(hex: string): string {
  const rgb = channels(hex)
  if (!rgb) return '#0b1116'
  const [r, g, b] = rgb.map((channel) => {
    const normalized = channel / 255
    return normalized <= 0.03928 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4
  })
  const luminance = r * 0.2126 + g * 0.7152 + b * 0.0722
  const onBlack = (luminance + 0.05) / 0.05
  const onWhite = 1.05 / (luminance + 0.05)
  return onBlack >= onWhite ? '#0b1116' : '#ffffff'
}

export function darkenHex(hex: string, amount: number): string {
  const rgb = channels(hex)
  if (!rgb) return '#0a0e13'
  return toHex(rgb.map((channel) => channel * (1 - amount)))
}

/**
 * Maps a Discord theme palette onto Harbor's design tokens. Every surface is
 * derived from the theme's own background shades so elevations keep their
 * relative contrast instead of collapsing into one flat colour.
 */
export function discordPaletteStyle(palette: DiscordPalette): CSSProperties {
  const { background, panel, elevated, text, textMuted, scheme } = palette
  const lift = (hex: string, amount: number): string =>
    scheme === 'dark' ? lightenHex(hex, amount) : darkenHex(hex, amount)

  return {
    '--bg': background,
    '--bg-panel': panel,
    '--bg-elevated': elevated,
    '--bg-deep': darkenHex(panel, 0.08),
    '--bg-sidebar': panel,
    '--bg-input': lift(panel, 0.04),
    '--bg-chip': lift(panel, 0.08),
    '--bg-tile-a': lift(panel, 0.14),
    '--bg-tile-b': lift(panel, 0.05),
    '--bg-tile-a-alt': lift(panel, 0.1),
    '--bg-tile-b-alt': lift(panel, 0.02),
    '--bg-hover': hexToRgba(text, 0.06),
    '--border': hexToRgba(text, 0.12),
    '--border-strong': hexToRgba(text, 0.24),
    '--text': text,
    '--text-muted': textMuted
  } as CSSProperties
}
