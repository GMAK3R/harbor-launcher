import { execFile } from 'child_process'
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'fs'
import { basename, isAbsolute, join, normalize } from 'path'
import { lookupLaunchBoxArt } from './launchbox'
import { dataDir } from './store'

/**
 * Installed games from launchers Harbor doesn't integrate with directly.
 *
 * Each provider reads only local launcher state:
 *  - GOG Galaxy            HKLM/HKCU \Software\GOG.com\Games
 *  - Ubisoft Connect       HKLM/HKCU \...\Ubisoft\Launcher\Installs
 *  - EA app / Origin       HKLM/HKCU \...\Electronic Arts + Origin Games
 *  - Battle.net            %ProgramData%\Battle.net\Agent\product.db (protobuf)
 *  - Rockstar              uninstall entries published by Rockstar
 *
 * Launchers that keep their game list in formats Harbor can't read yet are
 * still detected and listed in Settings, so it's clear they were found.
 */

export interface LauncherGame {
  launcherId: string
  storeLabel: string
  storeId: string
  name: string
  installPath: string
  exePath?: string
  iconPath?: string
  launchUri?: string
  coverUrl?: string
}

export interface LauncherDetection {
  id: string
  label: string
  path: string | null
  supported: boolean
  games: number
}

export interface LauncherScanResult {
  games: LauncherGame[]
  launchers: LauncherDetection[]
  errors: string[]
}

interface ProviderResult {
  detection: LauncherDetection
  games: LauncherGame[]
}

interface LauncherCache {
  scannedAt: number
  launchers: LauncherDetection[]
}

const HELPER_EXE =
  /(unins|uninstall|^setup|installer|crash|report|helper|launcher|redist|dxsetup|vcredist|dotnet|activation|eula|readme)/i
const JUNK_FOLDER = /^(_commonredist|support|installer|__installer|engine|redist|docs?)$/i
const JUNK_GAME_NAME = /\b(launcher|social club)\b/i

function runPowerShell(script: string, timeout = 15000): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', script],
      { windowsHide: true, timeout, maxBuffer: 8 * 1024 * 1024 },
      (error, stdout) => resolve(error ? null : String(stdout))
    )
  })
}

async function psJson<T>(script: string): Promise<T | null> {
  const output = await runPowerShell(script)
  if (!output) return null
  const text = output.trim()
  if (!text) return null
  try {
    return JSON.parse(text) as T
  } catch {
    return null
  }
}

function asArray<T>(value: T | T[] | null | undefined): T[] {
  if (!value) return []
  return Array.isArray(value) ? value : [value]
}

function cleanTitle(value?: string | null): string {
  return (value ?? '')
    .replace(/[®™©]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function folderTitle(path: string): string {
  return cleanTitle(basename(normalize(path)).replace(/_+/g, ' '))
}

function isDirectory(path?: string | null): path is string {
  if (!path) return false
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

function findFirstPath(paths: Array<string | null | undefined>): string | null {
  for (const path of paths) {
    if (path && existsSync(path)) return normalize(path)
  }
  return null
}

function programFiles(): string {
  return process.env['ProgramFiles'] ?? 'C:\\Program Files'
}

function programFilesX86(): string {
  return process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)'
}

function absoluteInside(root: string, value?: string | null): string | undefined {
  if (!value) return undefined
  const cleaned = value.trim().replace(/^"|"$/g, '')
  if (!cleaned) return undefined
  const path = normalize(isAbsolute(cleaned) ? cleaned : join(root, cleaned))
  return existsSync(path) ? path : undefined
}

function findGameExe(root: string, preferred?: string | null): string | undefined {
  const direct = absoluteInside(root, preferred)
  if (direct && /\.exe$/i.test(direct)) return direct

  const found: Array<{ path: string; size: number; depth: number }> = []
  const walk = (dir: string, depth: number): void => {
    if (depth > 2 || found.length >= 300) return
    let entries
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      const full = join(dir, entry.name)
      if (entry.isDirectory()) {
        if (depth < 2 && !JUNK_FOLDER.test(entry.name)) walk(full, depth + 1)
        continue
      }
      if (!/\.exe$/i.test(entry.name) || HELPER_EXE.test(entry.name)) continue
      try {
        found.push({ path: full, size: statSync(full).size, depth })
      } catch {
        // A file that vanished between listing and stat is simply skipped.
      }
    }
  }
  walk(root, 0)
  found.sort((a, b) => a.depth - b.depth || b.size - a.size)
  return found[0]?.path
}

/* ------------------------------------------------------------------ */
/* GOG Galaxy                                                          */
/* ------------------------------------------------------------------ */

interface GogRow {
  id?: string
  name?: string
  path?: string
  exe?: string
  icon?: string
}

const GOG_SCRIPT = `
$out = @()
foreach ($root in @('HKLM:\\SOFTWARE\\WOW6432Node\\GOG.com\\Games','HKLM:\\SOFTWARE\\GOG.com\\Games','HKCU:\\Software\\GOG.com\\Games')) {
  if (Test-Path $root) {
    Get-ChildItem $root -ErrorAction SilentlyContinue | ForEach-Object {
      $v = Get-ItemProperty $_.PSPath -ErrorAction SilentlyContinue
      if ($v.path) {
        $out += [pscustomobject]@{ id = $_.PSChildName; name = $v.gameName; path = $v.path; exe = $v.exe; icon = $v.icon }
      }
    }
  }
}
ConvertTo-Json -InputObject @($out) -Compress -Depth 3
`

export function parseGogRows(rows: GogRow[]): LauncherGame[] {
  const games: LauncherGame[] = []
  const seen = new Set<string>()
  for (const row of rows) {
    if (!row.id || !isDirectory(row.path)) continue
    const id = String(row.id)
    if (seen.has(id)) continue
    seen.add(id)
    const exePath = findGameExe(row.path as string, row.exe)
    games.push({
      launcherId: 'gog',
      storeLabel: 'GOG',
      storeId: `gog:${id}`,
      name: cleanTitle(row.name) || folderTitle(row.path as string),
      installPath: normalize(row.path as string),
      exePath,
      iconPath: absoluteInside(row.path as string, row.icon),
      launchUri: exePath ? undefined : `goggalaxy://openGameView/${encodeURIComponent(id)}`
    })
  }
  return games
}

async function scanGog(): Promise<ProviderResult> {
  const games = parseGogRows(asArray(await psJson<GogRow>(GOG_SCRIPT)))
  const path = findFirstPath([
    join(programFilesX86(), 'GOG Galaxy', 'GalaxyClient.exe'),
    join(programFiles(), 'GOG Galaxy', 'GalaxyClient.exe')
  ])
  return {
    detection: {
      id: 'gog',
      label: 'GOG Galaxy',
      path: path ?? (games.length > 0 ? 'Registry' : null),
      supported: true,
      games: games.length
    },
    games
  }
}

/* ------------------------------------------------------------------ */
/* Ubisoft Connect                                                     */
/* ------------------------------------------------------------------ */

interface UbisoftRow {
  id?: string
  path?: string
}

const UBISOFT_SCRIPT = `
$out = @()
foreach ($root in @('HKLM:\\SOFTWARE\\WOW6432Node\\Ubisoft\\Launcher\\Installs','HKLM:\\SOFTWARE\\Ubisoft\\Launcher\\Installs','HKCU:\\Software\\Ubisoft\\Ubisoft Game Launcher\\Installs')) {
  if (Test-Path $root) {
    Get-ChildItem $root -ErrorAction SilentlyContinue | ForEach-Object {
      if ($_.PSChildName -match '^\\d+$') {
        $v = Get-ItemProperty $_.PSPath -ErrorAction SilentlyContinue
        if ($v.InstallDir) {
          $out += [pscustomobject]@{ id = $_.PSChildName; path = $v.InstallDir }
        }
      }
    }
  }
}
ConvertTo-Json -InputObject @($out) -Compress -Depth 3
`

export function parseUbisoftRows(rows: UbisoftRow[]): LauncherGame[] {
  const games: LauncherGame[] = []
  const seen = new Set<string>()
  for (const row of rows) {
    if (!row.id || !/^\d+$/.test(String(row.id)) || !isDirectory(row.path)) continue
    const id = String(row.id)
    if (seen.has(id)) continue
    seen.add(id)
    const installPath = normalize(row.path as string)
    games.push({
      launcherId: 'ubisoft',
      storeLabel: 'Ubisoft',
      storeId: `ubisoft:${id}`,
      name: folderTitle(installPath),
      installPath,
      exePath: findGameExe(installPath),
      launchUri: `uplay://launch/${id}/0`
    })
  }
  return games
}

async function scanUbisoft(): Promise<ProviderResult> {
  const games = parseUbisoftRows(asArray(await psJson<UbisoftRow>(UBISOFT_SCRIPT)))
  const path = findFirstPath([
    join(programFilesX86(), 'Ubisoft', 'Ubisoft Game Launcher', 'UbisoftConnect.exe'),
    join(programFiles(), 'Ubisoft', 'Ubisoft Game Launcher', 'UbisoftConnect.exe')
  ])
  return {
    detection: {
      id: 'ubisoft',
      label: 'Ubisoft Connect',
      path: path ?? (games.length > 0 ? 'Registry' : null),
      supported: true,
      games: games.length
    },
    games
  }
}

/* ------------------------------------------------------------------ */
/* EA app / Origin                                                     */
/* ------------------------------------------------------------------ */

interface EaRow {
  id?: string
  name?: string
  path?: string
  contentId?: string
}

const EA_SCRIPT = `
$out = @()
foreach ($root in @('HKLM:\\SOFTWARE\\WOW6432Node\\Electronic Arts','HKLM:\\SOFTWARE\\Electronic Arts','HKCU:\\Software\\Electronic Arts','HKLM:\\SOFTWARE\\WOW6432Node\\Origin Games','HKLM:\\SOFTWARE\\Origin Games')) {
  if (Test-Path $root) {
    Get-ChildItem $root -Recurse -ErrorAction SilentlyContinue | ForEach-Object {
      $v = Get-ItemProperty $_.PSPath -ErrorAction SilentlyContinue
      if ($v.'Install Dir') {
        $out += [pscustomobject]@{ id = $_.PSChildName; name = $v.DisplayName; path = $v.'Install Dir'; contentId = $v.'Product GUID' }
      }
    }
  }
}
ConvertTo-Json -InputObject @($out) -Compress -Depth 3
`

export function parseEaRows(rows: EaRow[]): LauncherGame[] {
  const games: LauncherGame[] = []
  const seen = new Set<string>()
  for (const row of rows) {
    if (!isDirectory(row.path)) continue
    const installPath = normalize(row.path as string)
    if (seen.has(installPath.toLowerCase())) continue
    seen.add(installPath.toLowerCase())
    const rawId = row.contentId?.trim() || row.id?.trim() || installPath
    const contentId = row.contentId?.trim()
    games.push({
      launcherId: 'ea',
      storeLabel: 'EA',
      storeId: `ea:${rawId}`,
      name: cleanTitle(row.name) || folderTitle(installPath),
      installPath,
      exePath: findGameExe(installPath),
      launchUri: contentId
        ? `origin2://game/launch?offerIds=${encodeURIComponent(contentId)}`
        : undefined
    })
  }
  return games
}

async function scanEa(): Promise<ProviderResult> {
  const games = parseEaRows(asArray(await psJson<EaRow>(EA_SCRIPT)))
  const path = findFirstPath([
    join(programFiles(), 'Electronic Arts', 'EA Desktop', 'EA Desktop', 'EADesktop.exe'),
    join(programFilesX86(), 'Electronic Arts', 'EA Desktop', 'EA Desktop', 'EADesktop.exe'),
    join(programFilesX86(), 'Origin', 'Origin.exe')
  ])
  return {
    detection: {
      id: 'ea',
      label: 'EA app',
      path: path ?? (games.length > 0 ? 'Registry' : null),
      supported: true,
      games: games.length
    },
    games
  }
}

/* ------------------------------------------------------------------ */
/* Battle.net                                                          */
/* ------------------------------------------------------------------ */

interface ProtoField {
  field: number
  wire: number
  data: Buffer
}

function readVarint(buffer: Buffer, offset: number): [bigint, number] {
  let value = 0n
  let shift = 0n
  let index = offset
  while (index < buffer.length && shift <= 63n) {
    const byte = buffer[index]
    index += 1
    value |= BigInt(byte & 0x7f) << shift
    if ((byte & 0x80) === 0) return [value, index]
    shift += 7n
  }
  return [value, index]
}

function readProtoFields(buffer: Buffer): ProtoField[] {
  const fields: ProtoField[] = []
  let offset = 0
  while (offset < buffer.length) {
    const [key, afterKey] = readVarint(buffer, offset)
    offset = afterKey
    const field = Number(key >> 3n)
    const wire = Number(key & 7n)
    if (wire === 0) {
      const [, after] = readVarint(buffer, offset)
      offset = after
      continue
    }
    if (wire === 1) {
      offset += 8
      continue
    }
    if (wire === 5) {
      offset += 4
      continue
    }
    if (wire !== 2) break
    const [length, afterLength] = readVarint(buffer, offset)
    offset = afterLength
    const end = offset + Number(length)
    if (end > buffer.length) break
    fields.push({ field, wire, data: buffer.subarray(offset, end) })
    offset = end
  }
  return fields
}

function battleNetRecords(fields: ProtoField[]): Array<{ code: string; path: string }> {
  const records: Array<{ code: string; path: string }> = []
  for (const field of fields) {
    if (field.field !== 1 || field.wire !== 2) continue
    const inner = readProtoFields(field.data)
    let code = ''
    let installPath = ''
    for (const child of inner) {
      if (child.field === 2 && child.wire === 2) code = child.data.toString('utf8').replace(/\0/g, '')
      if (child.field === 3 && child.wire === 2) {
        const settings = readProtoFields(child.data)
        const pathField = settings.find((entry) => entry.field === 1 && entry.wire === 2)
        if (pathField) installPath = pathField.data.toString('utf8').replace(/\0/g, '')
      }
    }
    if (code && installPath) records.push({ code, path: installPath })
  }
  return records
}

/** product.db: top-level repeated field 1 holds ProductInstall messages. */
export function parseBattleNetProductDb(buffer: Buffer): Array<{ code: string; path: string }> {
  const top = readProtoFields(buffer)
  let records = battleNetRecords(top)
  if (records.length === 0) {
    // Some clients wrap the repeated records in one outer field-1 message.
    for (const field of top) {
      if (field.field === 1 && field.wire === 2) {
        records = records.concat(battleNetRecords(readProtoFields(field.data)))
      }
    }
  }
  return records
}

function battleNetDbPath(): string | null {
  const programData = process.env.ProgramData ?? 'C:\\ProgramData'
  const path = join(programData, 'Battle.net', 'Agent', 'product.db')
  return existsSync(path) ? path : null
}

export function battleNetGamesFromRecords(
  records: Array<{ code: string; path: string }>
): LauncherGame[] {
  const games: LauncherGame[] = []
  const seen = new Set<string>()
  for (const record of records) {
    const code = record.code.trim()
    if (!code || /^(agent|bna|battle\.net|blizzarderror)$/i.test(code)) continue
    if (!isDirectory(record.path)) continue
    if (seen.has(code)) continue
    seen.add(code)
    const installPath = normalize(record.path)
    games.push({
      launcherId: 'battlenet',
      storeLabel: 'Battle.net',
      storeId: `battlenet:${code}`,
      name: folderTitle(installPath),
      installPath,
      exePath: findGameExe(installPath),
      launchUri: `battlenet://${encodeURIComponent(code)}`
    })
  }
  return games
}

async function scanBattleNet(): Promise<ProviderResult> {
  let games: LauncherGame[] = []
  const dbPath = battleNetDbPath()
  if (dbPath) {
    try {
      games = battleNetGamesFromRecords(parseBattleNetProductDb(readFileSync(dbPath)))
    } catch {
      // A locked or truncated product.db just means no games this pass.
    }
  }
  const path = findFirstPath([
    join(programFilesX86(), 'Battle.net', 'Battle.net Launcher.exe'),
    join(programFiles(), 'Battle.net', 'Battle.net Launcher.exe')
  ])
  return {
    detection: {
      id: 'battlenet',
      label: 'Battle.net',
      path: path ?? (dbPath ? dbPath : null),
      supported: true,
      games: games.length
    },
    games
  }
}

/* ------------------------------------------------------------------ */
/* Rockstar Games Launcher                                             */
/* ------------------------------------------------------------------ */

interface RockstarRow {
  id?: string
  name?: string
  path?: string
}

const ROCKSTAR_SCRIPT = `
$out = @()
foreach ($root in @('HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall','HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall','HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall')) {
  if (Test-Path $root) {
    Get-ChildItem $root -ErrorAction SilentlyContinue | ForEach-Object {
      $v = Get-ItemProperty $_.PSPath -ErrorAction SilentlyContinue
      if ($v.Publisher -match 'Rockstar' -and $v.InstallLocation) {
        $out += [pscustomobject]@{ id = $_.PSChildName; name = $v.DisplayName; path = $v.InstallLocation }
      }
    }
  }
}
ConvertTo-Json -InputObject @($out) -Compress -Depth 3
`

export function parseRockstarRows(rows: RockstarRow[]): LauncherGame[] {
  const games: LauncherGame[] = []
  const seen = new Set<string>()
  for (const row of rows) {
    if (!row.id || !isDirectory(row.path)) continue
    const name = cleanTitle(row.name)
    if (!name || JUNK_GAME_NAME.test(name)) continue
    const installPath = normalize(row.path as string)
    if (seen.has(installPath.toLowerCase())) continue
    seen.add(installPath.toLowerCase())
    games.push({
      launcherId: 'rockstar',
      storeLabel: 'Rockstar',
      storeId: `rockstar:${String(row.id)}`,
      name,
      installPath,
      exePath: findGameExe(installPath)
    })
  }
  return games
}

async function scanRockstar(): Promise<ProviderResult> {
  const games = parseRockstarRows(asArray(await psJson<RockstarRow>(ROCKSTAR_SCRIPT)))
  const path = findFirstPath([
    join(programFiles(), 'Rockstar Games', 'Launcher', 'Launcher.exe'),
    join(programFilesX86(), 'Rockstar Games', 'Launcher', 'Launcher.exe')
  ])
  return {
    detection: {
      id: 'rockstar',
      label: 'Rockstar Games Launcher',
      path: path ?? (games.length > 0 ? 'Uninstall entries' : null),
      supported: true,
      games: games.length
    },
    games
  }
}

/* ------------------------------------------------------------------ */
/* Detection-only launchers                                            */
/* ------------------------------------------------------------------ */

function detectOnly(
  id: string,
  label: string,
  candidates: Array<string | null | undefined>
): ProviderResult | null {
  const path = findFirstPath(candidates)
  if (!path) return null
  return {
    detection: { id, label, path, supported: false, games: 0 },
    games: []
  }
}

function detectionOnlyProviders(): ProviderResult[] {
  const local = process.env.LOCALAPPDATA
  const roaming = process.env.APPDATA
  const results = [
    detectOnly('amazon', 'Amazon Games', [
      local ? join(local, 'Amazon Games') : null,
      join(programFiles(), 'Amazon Games')
    ]),
    detectOnly('itch', 'itch.io', [roaming ? join(roaming, 'itch') : null, local ? join(local, 'itch') : null]),
    detectOnly('bethesda', 'Bethesda.net', [
      local ? join(local, 'Bethesda.net Launcher') : null
    ]),
    detectOnly('riot', 'Riot Client', [
      join(programFiles(), 'Riot Games', 'Riot Client'),
      'C:\\Riot Games\\Riot Client'
    ]),
    detectOnly('humble', 'Humble App', [roaming ? join(roaming, 'Humble App') : null])
  ]
  return results.filter((result): result is ProviderResult => Boolean(result))
}

/* ------------------------------------------------------------------ */
/* Assembly                                                            */
/* ------------------------------------------------------------------ */

function launchersFile(): string {
  return join(dataDir(), 'launchers.json')
}

function writeLaunchers(launchers: LauncherDetection[]): void {
  try {
    const cache: LauncherCache = { scannedAt: Date.now(), launchers }
    writeFileSync(launchersFile(), JSON.stringify(cache, null, 1))
  } catch {
    // A read-only data folder only means Settings can't show the last list.
  }
}

/** The launchers found by the most recent scan, for Settings. */
export function listDetectedLaunchers(): LauncherDetection[] {
  try {
    const parsed = JSON.parse(readFileSync(launchersFile(), 'utf8')) as LauncherCache
    return Array.isArray(parsed.launchers) ? parsed.launchers : []
  } catch {
    return []
  }
}

export async function scanOtherLaunchers(): Promise<LauncherScanResult> {
  if (process.platform !== 'win32') return { games: [], launchers: [], errors: [] }

  const errors: string[] = []
  const providers = [
    scanGog(),
    scanUbisoft(),
    scanEa(),
    scanBattleNet(),
    scanRockstar()
  ]
  const settled = await Promise.all(
    providers.map((provider) =>
      provider.catch((error) => {
        errors.push(error instanceof Error ? error.message : String(error))
        return null
      })
    )
  )

  const found = settled
    .filter((result): result is ProviderResult => Boolean(result))
    .filter((result) => result.detection.path !== null || result.detection.games > 0)
  found.push(...detectionOnlyProviders())

  const games = found.flatMap((result) => result.games)
  for (const game of games) {
    if (!game.coverUrl) game.coverUrl = lookupLaunchBoxArt(game.name) ?? undefined
  }

  const launchers = found
    .map((result) => result.detection)
    .sort((a, b) => a.label.localeCompare(b.label))
  writeLaunchers(launchers)

  return { games, launchers, errors }
}
