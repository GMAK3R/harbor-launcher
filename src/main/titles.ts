/**
 * Title matching shared by the metadata and artwork providers.
 *
 * Library names carry store decoration ("Battlefield™ V", "Call of Duty®:
 * Black Ops II", "(2023)", " - Dedicated Server"), so lookups compare a
 * normalised form and try a few trimmed variants before giving up.
 */

export function normalizeTitle(value: string): string {
  return value
    .toLowerCase()
    .replace(/[®™©]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

function titleTokens(value: string): Set<string> {
  return new Set(normalizeTitle(value).split(' ').filter(Boolean))
}

/** 1 for the same title, lower for near misses, 0 when they barely overlap. */
export function titleScore(wanted: string, candidate: string): number {
  const a = normalizeTitle(wanted)
  const b = normalizeTitle(candidate)
  if (!a || !b) return 0
  if (a === b) return 1
  if (a.startsWith(`${b} `) || b.startsWith(`${a} `)) return 0.9
  if (a.includes(b) || b.includes(a)) return 0.82
  const left = titleTokens(a)
  const right = titleTokens(b)
  if (left.size === 0 || right.size === 0) return 0
  let shared = 0
  for (const token of left) if (right.has(token)) shared += 1
  const union = left.size + right.size - shared
  return (shared / union) * 0.78
}

/** The original title first, then progressively less decorated forms. */
export function nameVariants(name: string): string[] {
  const variants = [name]
  const trimmed = name
    .replace(/\s*\((?:[^)]*)\)\s*$/g, '')
    .replace(/\s*\[[^\]]*\]\s*$/g, '')
    .trim()
  if (trimmed && trimmed !== name) variants.push(trimmed)
  const noSuffix = name.replace(/\s+[-–—:|]\s+.*$/, '').trim()
  if (noSuffix && !variants.includes(noSuffix)) variants.push(noSuffix)
  const noEdition = name
    .replace(
      /\s*[-–—:]\s*(dedicated server|server|demo|beta|playtest|soundtrack|tool|editor)\b.*$/i,
      ''
    )
    .trim()
  if (noEdition && !variants.includes(noEdition)) variants.push(noEdition)
  const withoutThe = name.replace(/^the\s+/i, '').trim()
  if (withoutThe && !variants.includes(withoutThe)) variants.push(withoutThe)
  return variants.slice(0, 4)
}

/**
 * Minecraft launchers list instances ("All the Mods 10"), not games, so they are
 * left out of every game-database lookup.
 */
const SKIP_STORES = /minecraft|prism|polymc|multimc|modrinth|curseforge|atlauncher|technic/i

export function isLookupEligible(store: string | undefined): boolean {
  return !store || !SKIP_STORES.test(store)
}
