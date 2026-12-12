import { execFile } from 'child_process'
import { existsSync, readFileSync, readdirSync, statSync } from 'fs'
import { isAbsolute, join, normalize } from 'path'
import type { LauncherGame, LauncherProviderResult } from './launcher-types'

/**
 * Common Minecraft launchers.
 *
 * Prism, PolyMC, MultiMC, and ATLauncher expose a `--launch <instance>`
 * command, so their instances are real launchable entries. The Modrinth App
 * answers `modrinth://launch/instance/<id>`. CurseForge, GDLauncher, and the
 * Technic launcher don't publish a per-instance launch command, so their
 * instances open the launcher itself (the preview says so).
 */

const ROAMING = process.env.APPDATA ?? ''
const LOCAL = process.env.LOCALAPPDATA ?? ''
const HOME = process.env.USERPROFILE ?? ''
const PF = process.env['ProgramFiles'] ?? 'C:\\Program Files'
const PF86 = process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)'

function runPowerShell(script: string, extraEnv: Record<string, string>): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
      {
        windowsHide: true,
        timeout: 15000,
        maxBuffer: 4 * 1024 * 1024,
        env: { ...process.env, ...extraEnv }
      },
      (error, stdout) => resolve(error ? null : String(stdout))
    )
  })
}

async function psJson<T>(script: string, extraEnv: Record<string, string>): Promise<T | null> {
  const output = await runPowerShell(script, extraEnv)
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

function isDir(path?: string | null): path is string {
  if (!path) return false
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

function cleanTitle(value: string): string {
  return value
    .replace(/[®™©]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function folderTitle(value: string): string {
  return cleanTitle(value.replace(/[_-]+/g, ' '))
}

function findExisting(paths: Array<string | null | undefined>): string | undefined {
  for (const path of paths) {
    if (path && existsSync(path)) return normalize(path)
  }
  return undefined
}

function subdirectories(root: string): string[] {
  try {
    return readdirSync(root, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort((a, b) => a.localeCompare(b))
  } catch {
    return []
  }
}

function readIniKey(file: string, key: string): string | undefined {
  try {
    for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
      const index = line.indexOf('=')
      if (index < 0) continue
      if (line.slice(0, index).trim().toLowerCase() === key.toLowerCase()) {
        return line.slice(index + 1).trim()
      }
    }
  } catch {
    // Missing or unreadable config: the folder name is used instead.
  }
  return undefined
}

function readJsonName(file: string): string | undefined {
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>
    for (const key of ['name', 'displayName', 'title']) {
      const value = parsed[key]
      if (typeof value === 'string' && value.trim()) return value.trim()
    }
  } catch {
    // Missing or malformed JSON: the folder name is used instead.
  }
  return undefined
}

function instanceIcon(dir: string): string | undefined {
  for (const name of ['icon.png', 'icon.jpg', 'icon.jpeg']) {
    const file = join(dir, name)
    if (existsSync(file)) return file
  }
  return undefined
}

function mmcInstances(
  instancesDir: string,
  launcherId: string,
  storeLabel: string,
  exePath: string,
  description: string
): LauncherGame[] {
  const games: LauncherGame[] = []
  for (const id of subdirectories(instancesDir)) {
    const dir = join(instancesDir, id)
    const config = join(dir, 'instance.cfg')
    if (!existsSync(config)) continue
    const icon = instanceIcon(dir)
    games.push({
      launcherId,
      storeLabel,
      storeId: `${launcherId}:${id}`,
      name: cleanTitle(readIniKey(config, 'name') ?? folderTitle(id)),
      installPath: dir,
      exePath,
      launchArgs: ['--launch', id],
      iconPath: icon,
      coverPath: icon,
      description
    })
  }
  return games
}

function result(
  id: string,
  label: string,
  path: string | null,
  supported: boolean,
  games: LauncherGame[]
): LauncherProviderResult {
  return { detection: { id, label, path, supported, games: games.length }, games }
}

/* ------------------------------------------------------------------ */
/* Prism Launcher                                                      */
/* ------------------------------------------------------------------ */

function scanPrism(): LauncherProviderResult | null {
  const rootPath = ROAMING ? join(ROAMING, 'PrismLauncher') : null
  const root = rootPath && existsSync(rootPath) ? rootPath : null
  const exe = findExisting([
    LOCAL && join(LOCAL, 'Programs', 'PrismLauncher', 'prismlauncher.exe'),
    LOCAL && join(LOCAL, 'PrismLauncher', 'prismlauncher.exe'),
    join(PF, 'PrismLauncher', 'prismlauncher.exe'),
    join(PF86, 'PrismLauncher', 'prismlauncher.exe'),
    root && join(root, 'prismlauncher.exe')
  ])
  if (!root && !exe) return null
  const games =
    root && exe && isDir(join(root, 'instances'))
      ? mmcInstances(
          join(root, 'instances'),
          'prism',
          'Prism',
          exe,
          'Minecraft instance managed by Prism Launcher.'
        )
      : []
  return result('prism', 'Prism Launcher', root ?? exe ?? null, true, games)
}

/* ------------------------------------------------------------------ */
/* PolyMC                                                              */
/* ------------------------------------------------------------------ */

function scanPolyMC(): LauncherProviderResult | null {
  const rootPath = ROAMING ? join(ROAMING, 'PolyMC') : null
  const root = rootPath && existsSync(rootPath) ? rootPath : null
  const exe = findExisting([
    LOCAL && join(LOCAL, 'Programs', 'PolyMC', 'PolyMC.exe'),
    LOCAL && join(LOCAL, 'PolyMC', 'PolyMC.exe'),
    join(PF, 'PolyMC', 'PolyMC.exe'),
    join(PF86, 'PolyMC', 'PolyMC.exe'),
    root && join(root, 'PolyMC.exe')
  ])
  if (!root && !exe) return null
  const games =
    root && exe && isDir(join(root, 'instances'))
      ? mmcInstances(
          join(root, 'instances'),
          'polymc',
          'PolyMC',
          exe,
          'Minecraft instance managed by PolyMC.'
        )
      : []
  return result('polymc', 'PolyMC', root ?? exe ?? null, true, games)
}

/* ------------------------------------------------------------------ */
/* MultiMC                                                             */
/* ------------------------------------------------------------------ */

function scanMultiMC(): LauncherProviderResult | null {
  const dataCandidates = [
    'C:\\MultiMC',
    join(PF, 'MultiMC'),
    join(PF86, 'MultiMC'),
    HOME && join(HOME, 'MultiMC'),
    LOCAL && join(LOCAL, 'MultiMC'),
    ROAMING && join(ROAMING, 'MultiMC')
  ].filter((path): path is string => Boolean(path))

  let dataRoot: string | null = null
  let exe: string | undefined
  for (const candidate of dataCandidates) {
    const candidateExe = join(candidate, 'MultiMC.exe')
    if (existsSync(candidateExe)) {
      dataRoot = candidate
      exe = candidateExe
      break
    }
    if (!dataRoot && isDir(join(candidate, 'instances'))) dataRoot = candidate
  }
  if (!dataRoot && !exe) return null
  const games =
    dataRoot && exe && isDir(join(dataRoot, 'instances'))
      ? mmcInstances(
          join(dataRoot, 'instances'),
          'multimc',
          'MultiMC',
          exe,
          'Minecraft instance managed by MultiMC.'
        )
      : []
  return result('multimc', 'MultiMC', dataRoot ?? exe ?? null, true, games)
}

/* ------------------------------------------------------------------ */
/* ATLauncher                                                          */
/* ------------------------------------------------------------------ */

function scanAtLauncher(): LauncherProviderResult | null {
  const rootPath = ROAMING ? join(ROAMING, 'ATLauncher') : null
  const root = rootPath && existsSync(rootPath) ? rootPath : null
  const exe = findExisting([
    LOCAL && join(LOCAL, 'Programs', 'ATLauncher', 'ATLauncher.exe'),
    LOCAL && join(LOCAL, 'ATLauncher', 'ATLauncher.exe'),
    join(PF, 'ATLauncher', 'ATLauncher.exe'),
    join(PF86, 'ATLauncher', 'ATLauncher.exe'),
    root && join(root, 'ATLauncher.exe')
  ])
  if (!root && !exe) return null

  const games: LauncherGame[] = []
  const instances = root ? join(root, 'Instances') : null
  if (exe && instances && isDir(instances)) {
    for (const id of subdirectories(instances)) {
      const dir = join(instances, id)
      const icon = instanceIcon(dir)
      games.push({
        launcherId: 'atlauncher',
        storeLabel: 'ATLauncher',
        storeId: `atlauncher:${id}`,
        name: cleanTitle(readJsonName(join(dir, 'instance.json')) ?? folderTitle(id)),
        installPath: dir,
        exePath: exe,
        launchArgs: ['--launch', id],
        iconPath: icon,
        coverPath: icon,
        description: 'Minecraft instance managed by ATLauncher.'
      })
    }
  }
  return result('atlauncher', 'ATLauncher', root ?? exe ?? null, true, games)
}

/* ------------------------------------------------------------------ */
/* Modrinth App                                                        */
/* ------------------------------------------------------------------ */

interface ModrinthDbRow {
  path?: string
  name?: string
  iconPath?: string
}

interface ModrinthInstanceMeta {
  name?: string
  iconPath?: string
}

// Modrinth keeps instance names and icon paths in its SQLite app.db. Windows
// ships winsqlite3.dll, so this needs no extra dependency and never writes.
const MODRINTH_DB_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

public static class HarborSqlite
{
    [DllImport("winsqlite3.dll", CallingConvention = CallingConvention.Cdecl)]
    private static extern int sqlite3_open_v2(
        [MarshalAs(UnmanagedType.LPUTF8Str)] string filename,
        out IntPtr db,
        int flags,
        IntPtr vfs);

    [DllImport("winsqlite3.dll", CallingConvention = CallingConvention.Cdecl)]
    private static extern int sqlite3_prepare_v2(
        IntPtr db,
        [MarshalAs(UnmanagedType.LPUTF8Str)] string sql,
        int nBytes,
        out IntPtr stmt,
        IntPtr tail);

    [DllImport("winsqlite3.dll", CallingConvention = CallingConvention.Cdecl)]
    private static extern int sqlite3_step(IntPtr stmt);

    [DllImport("winsqlite3.dll", CallingConvention = CallingConvention.Cdecl)]
    private static extern IntPtr sqlite3_column_text(IntPtr stmt, int column);

    [DllImport("winsqlite3.dll", CallingConvention = CallingConvention.Cdecl)]
    private static extern int sqlite3_column_count(IntPtr stmt);

    [DllImport("winsqlite3.dll", CallingConvention = CallingConvention.Cdecl)]
    private static extern int sqlite3_finalize(IntPtr stmt);

    [DllImport("winsqlite3.dll", CallingConvention = CallingConvention.Cdecl)]
    private static extern int sqlite3_close(IntPtr db);

    private static string Utf8(IntPtr pointer)
    {
        if (pointer == IntPtr.Zero) return null;
        int length = 0;
        while (Marshal.ReadByte(pointer, length) != 0) length++;
        byte[] bytes = new byte[length];
        Marshal.Copy(pointer, bytes, 0, length);
        return Encoding.UTF8.GetString(bytes);
    }

    public static string[][] Query(string path, string sql)
    {
        IntPtr db;
        int rc = sqlite3_open_v2(path, out db, 1, IntPtr.Zero);
        if (rc != 0)
        {
            if (db != IntPtr.Zero) sqlite3_close(db);
            throw new Exception("open failed: " + rc);
        }

        IntPtr stmt;
        rc = sqlite3_prepare_v2(db, sql, -1, out stmt, IntPtr.Zero);
        if (rc != 0)
        {
            sqlite3_close(db);
            throw new Exception("prepare failed: " + rc);
        }

        int columns = sqlite3_column_count(stmt);
        var rows = new List<string[]>();
        while (sqlite3_step(stmt) == 100)
        {
            var row = new string[columns];
            for (int i = 0; i < columns; i++) row[i] = Utf8(sqlite3_column_text(stmt, i));
            rows.Add(row);
        }

        sqlite3_finalize(stmt);
        sqlite3_close(db);
        return rows.ToArray();
    }
}
'@
$rows = [HarborSqlite]::Query($env:HARBOR_MODRINTH_DB, 'SELECT path, name, icon_path FROM instances')
$out = @()
foreach ($row in $rows) {
    $out += [pscustomobject]@{
        path = $row[0]
        name = $row[1]
        iconPath = $row[2]
    }
}
ConvertTo-Json -InputObject @($out) -Compress -Depth 4
`

async function readModrinthInstances(): Promise<Map<string, ModrinthInstanceMeta>> {
  const instances = new Map<string, ModrinthInstanceMeta>()
  if (!ROAMING) return instances
  const db = join(ROAMING, 'ModrinthApp', 'app.db')
  if (!existsSync(db)) return instances

  const parsed = await psJson<ModrinthDbRow[] | ModrinthDbRow>(MODRINTH_DB_SCRIPT, {
    HARBOR_MODRINTH_DB: db
  })
  for (const row of asArray(parsed)) {
    if (!row.path) continue
    instances.set(row.path.toLowerCase(), { name: row.name, iconPath: row.iconPath })
  }
  return instances
}

function resolveModrinthIcon(iconPath?: string): { local?: string; remote?: string } {
  if (!iconPath) return {}
  if (/^https?:\/\//i.test(iconPath)) return { remote: iconPath }
  const root = ROAMING ? join(ROAMING, 'ModrinthApp') : ''
  const absolute = normalize(isAbsolute(iconPath) ? iconPath : join(root, iconPath))
  return existsSync(absolute) ? { local: absolute } : {}
}

async function scanModrinth(): Promise<LauncherProviderResult | null> {
  const root = ROAMING ? join(ROAMING, 'ModrinthApp') : null
  if (!root && !LOCAL) return null
  const profilesDir = root ? join(root, 'profiles') : null
  const exe = findExisting([
    LOCAL && join(LOCAL, 'Modrinth App', 'Modrinth App.exe'),
    LOCAL && join(LOCAL, 'Programs', 'Modrinth App', 'Modrinth App.exe'),
    join(PF, 'Modrinth App', 'Modrinth App.exe'),
    join(PF86, 'Modrinth App', 'Modrinth App.exe')
  ])
  const detected = root && existsSync(root) ? root : exe
  if (!detected) return null

  const games: LauncherGame[] = []
  if (profilesDir && isDir(profilesDir)) {
    const instances = await readModrinthInstances()
    for (const id of subdirectories(profilesDir)) {
      const dir = join(profilesDir, id)
      const meta = instances.get(id.toLowerCase())
      const icon = resolveModrinthIcon(meta?.iconPath)
      const fallbackIcon = icon.local ? undefined : instanceIcon(dir)
      games.push({
        launcherId: 'modrinth',
        storeLabel: 'Modrinth',
        storeId: `modrinth:${id}`,
        name: cleanTitle(meta?.name ?? readJsonName(join(dir, 'profile.json')) ?? folderTitle(id)),
        installPath: dir,
        exePath: exe,
        launchUri: `modrinth://launch/instance/${encodeURIComponent(id)}`,
        iconPath: icon.local ?? fallbackIcon,
        coverPath: icon.local ?? fallbackIcon,
        coverUrl: icon.remote,
        description: 'Minecraft instance from the Modrinth App.'
      })
    }
  }
  return result('modrinth', 'Modrinth App', detected, true, games)
}

/* ------------------------------------------------------------------ */
/* CurseForge                                                          */
/* ------------------------------------------------------------------ */

function scanCurseForge(): LauncherProviderResult | null {
  const roots = [
    HOME && join(HOME, 'curseforge', 'minecraft', 'Instances'),
    HOME && join(HOME, 'Documents', 'curseforge', 'minecraft', 'Instances')
  ].filter((path): path is string => Boolean(path))
  const root = findExisting(roots)
  const exe = findExisting([
    LOCAL && join(LOCAL, 'Programs', 'CurseForge', 'CurseForge.exe'),
    LOCAL && join(LOCAL, 'CurseForge', 'CurseForge.exe'),
    join(PF, 'CurseForge', 'CurseForge.exe'),
    join(PF86, 'CurseForge', 'CurseForge.exe')
  ])
  if (!root && !exe) return null

  const games: LauncherGame[] = []
  if (root && exe && isDir(root)) {
    for (const id of subdirectories(root)) {
      const dir = join(root, id)
      if (!existsSync(join(dir, 'minecraftinstance.json'))) continue
      const icon = instanceIcon(dir)
      games.push({
        launcherId: 'curseforge',
        storeLabel: 'CurseForge',
        storeId: `curseforge:${id}`,
        name: cleanTitle(readJsonName(join(dir, 'minecraftinstance.json')) ?? folderTitle(id)),
        installPath: dir,
        exePath: exe,
        iconPath: icon,
        coverPath: icon,
        description: 'Opens CurseForge. Start this instance from the app.'
      })
    }
  }
  return result('curseforge', 'CurseForge', root ?? exe ?? null, true, games)
}

/* ------------------------------------------------------------------ */
/* GDLauncher                                                          */
/* ------------------------------------------------------------------ */

function scanGdLauncher(): LauncherProviderResult | null {
  const roots = [
    ROAMING && join(ROAMING, 'gdlauncher_next', 'instances'),
    ROAMING && join(ROAMING, 'gdlauncher', 'instances')
  ].filter((path): path is string => Boolean(path))
  const root = findExisting(roots)
  const exe = findExisting([
    LOCAL && join(LOCAL, 'Programs', 'gdlauncher_next', 'GDLauncher.exe'),
    LOCAL && join(LOCAL, 'Programs', 'gdlauncher', 'GDLauncher.exe'),
    LOCAL && join(LOCAL, 'gdlauncher_next', 'GDLauncher.exe')
  ])
  if (!root && !exe) return null

  const games: LauncherGame[] = []
  if (root && exe && isDir(root)) {
    for (const id of subdirectories(root)) {
      const dir = join(root, id)
      const metadata = join(dir, 'instance.json')
      if (!existsSync(metadata)) continue
      const icon = instanceIcon(dir)
      games.push({
        launcherId: 'gdlauncher',
        storeLabel: 'GDLauncher',
        storeId: `gdlauncher:${id}`,
        name: cleanTitle(readJsonName(metadata) ?? folderTitle(id)),
        installPath: dir,
        exePath: exe,
        iconPath: icon,
        coverPath: icon,
        description: 'Opens GDLauncher. Start this instance from the app.'
      })
    }
  }
  return result('gdlauncher', 'GDLauncher', root ?? exe ?? null, true, games)
}

/* ------------------------------------------------------------------ */
/* Technic Launcher                                                    */
/* ------------------------------------------------------------------ */

function scanTechnic(): LauncherProviderResult | null {
  const rootPath = ROAMING ? join(ROAMING, '.technic', 'modpacks') : null
  const root = rootPath && existsSync(rootPath) ? rootPath : null
  const exe = findExisting([
    LOCAL && join(LOCAL, 'Programs', 'Technic Launcher', 'TechnicLauncher.exe'),
    join(PF, 'Technic Launcher', 'TechnicLauncher.exe'),
    join(PF86, 'Technic Launcher', 'TechnicLauncher.exe')
  ])
  if (!root && !exe) return null

  const games: LauncherGame[] = []
  if (root && exe && isDir(root)) {
    for (const id of subdirectories(root)) {
      const dir = join(root, id)
      games.push({
        launcherId: 'technic',
        storeLabel: 'Technic',
        storeId: `technic:${id}`,
        name: folderTitle(id),
        installPath: dir,
        exePath: exe,
        description: 'Opens the Technic Launcher. Start this modpack from the app.'
      })
    }
  }
  return result('technic', 'Technic Launcher', root ?? exe ?? null, true, games)
}

/* ------------------------------------------------------------------ */
/* Detection-only                                                      */
/* ------------------------------------------------------------------ */

function detectionOnly(
  id: string,
  label: string,
  paths: Array<string | null | undefined>
): LauncherProviderResult | null {
  const path = findExisting(paths)
  if (!path) return null
  return result(id, label, path, false, [])
}

function detectionOnlyLaunchers(): LauncherProviderResult[] {
  const found = [
    detectionOnly('ftb', 'FTB App', [
      LOCAL && join(LOCAL, 'FTBApp'),
      LOCAL && join(LOCAL, 'Programs', 'ftb-app'),
      join(PF, 'FTB App')
    ]),
    detectionOnly('hmcl', 'HMCL', [
      ROAMING && join(ROAMING, '.hmcl'),
      LOCAL && join(LOCAL, 'HMCL'),
      LOCAL && join(LOCAL, 'Programs', 'HMCL')
    ]),
    detectionOnly('minecraft', 'Minecraft Launcher', [
      join(PF86, 'Minecraft Launcher', 'MinecraftLauncher.exe'),
      join(PF, 'Minecraft Launcher', 'MinecraftLauncher.exe'),
      LOCAL && join(LOCAL, 'Programs', 'Minecraft Launcher')
    ])
  ]
  return found.filter((entry): entry is LauncherProviderResult => Boolean(entry))
}

export async function scanMinecraftLaunchers(): Promise<LauncherProviderResult[]> {
  if (process.platform !== 'win32') return []
  const results = [
    scanPrism(),
    scanPolyMC(),
    scanMultiMC(),
    scanAtLauncher(),
    await scanModrinth(),
    scanCurseForge(),
    scanGdLauncher(),
    scanTechnic(),
    ...detectionOnlyLaunchers()
  ]
  return results.filter(
    (entry): entry is LauncherProviderResult =>
      entry !== null && (entry.detection.path !== null || entry.detection.games > 0)
  )
}
