import { execFileSync, spawn } from 'child_process'
import { existsSync, readdirSync } from 'fs'
import { join } from 'path'
import { shell } from 'electron'

/**
 * Opens the Discord desktop client, on any PC.
 *
 * There is no single install location to hard-code: the stable, PTB and Canary
 * clients each live in their own folder, Squirrel keeps a versioned
 * `app-<version>` directory, some people install machine-wide, and the
 * Microsoft Store build lives in WindowsApps. What *is* dependable is the
 * protocol registration Windows keeps for `discord://` / `discordptb://` /
 * `discordcanary://` — its command points at the client's real executable
 * wherever it is.
 *
 * Settings has a route too: `discord://-/settings/registered-games` opens
 * User Settings directly on the Registered Games page.
 */

interface Branch {
  /** Folder / package name on disk. */
  app: string
  /** Executable file name. */
  exe: string
  /** Protocol Windows registers for this branch. */
  protocol: string
}

const BRANCHES: Branch[] = [
  { app: 'Discord', exe: 'Discord.exe', protocol: 'discord' },
  { app: 'DiscordPTB', exe: 'DiscordPTB.exe', protocol: 'discordptb' },
  { app: 'DiscordCanary', exe: 'DiscordCanary.exe', protocol: 'discordcanary' }
]

const REGISTERED_GAMES_URL = 'discord://-/settings/registered-games'

/** The executable inside a registered `shell\open\command` value. */
function executableFromCommand(command: string): string | null {
  const trimmed = command.trim()
  const quoted = /^"([^"]+)"/.exec(trimmed)
  if (quoted) return quoted[1]
  const bare = /^(.*?\.exe)\b/i.exec(trimmed)
  return bare ? bare[1].trim() : null
}

function registeredExecutable(protocol: string): string | null {
  if (process.platform !== 'win32') return null
  const keys = [
    `HKCU\\Software\\Classes\\${protocol}\\shell\\open\\command`,
    `HKLM\\Software\\Classes\\${protocol}\\shell\\open\\command`
  ]
  for (const key of keys) {
    try {
      const output = execFileSync('reg', ['query', key, '/ve'], {
        encoding: 'utf8',
        windowsHide: true
      })
      const value = /REG_(?:EXPAND_)?SZ\s+(.+)/.exec(output)?.[1]
      const exe = value ? executableFromCommand(value) : null
      if (exe) return exe
    } catch {
      // Branch not installed / not registered.
    }
  }
  return null
}

function windowsCandidates(): string[] {
  const local = process.env.LOCALAPPDATA
  const programFiles = process.env.PROGRAMFILES
  const programFilesX86 = process.env['ProgramFiles(x86)']
  const out: string[] = []

  for (const branch of BRANCHES) {
    if (local) {
      const root = join(local, branch.app)
      // Squirrel keeps one folder per version; newest first.
      try {
        const versions = readdirSync(root)
          .filter((name) => name.startsWith('app-'))
          .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))
        for (const dir of versions) out.push(join(root, dir, branch.exe))
      } catch {
        // Not installed per-user.
      }
      out.push(join(root, branch.exe))
    }
    if (programFiles) out.push(join(programFiles, branch.app, branch.exe))
    if (programFilesX86) out.push(join(programFilesX86, branch.app, branch.exe))
  }

  return out
}

/** First client executable that exists, registered handler included. */
function findClientExecutable(): string | null {
  if (process.platform !== 'win32') return null
  for (const branch of BRANCHES) {
    const registered = registeredExecutable(branch.protocol)
    if (registered && existsSync(registered)) return registered
  }
  for (const candidate of windowsCandidates()) {
    if (existsSync(candidate)) return candidate
  }
  return null
}

function launch(exe: string, args: string[]): boolean {
  try {
    spawn(exe, args, { detached: true, stdio: 'ignore' }).unref()
    return true
  } catch {
    return false
  }
}

/** Starts Discord, or brings the running client to the front. */
export async function openDiscordClient(): Promise<void> {
  const exe = findClientExecutable()
  if (exe && launch(exe, [])) return

  if (process.platform === 'darwin') {
    for (const branch of BRANCHES) if (launch('open', ['-a', branch.app])) return
  } else if (process.platform !== 'win32') {
    const commands: [string, string[]][] = [
      ['discord', []],
      ['discord-ptb', []],
      ['discord-canary', []],
      ['flatpak', ['run', 'com.discordapp.Discord']],
      ['snap', ['run', 'discord']]
    ]
    for (const [cmd, args] of commands) if (launch(cmd, args)) return
  }

  // Last resort: let the OS resolve a deep link (also covers the Store build).
  for (const branch of BRANCHES) {
    try {
      await shell.openExternal(`${branch.protocol}://-/channels/@me`)
      return
    } catch {
      // Try the next branch.
    }
  }

  throw new Error('Discord could not be opened — is the desktop app installed?')
}

/** Opens Discord straight on User Settings → Registered Games. */
export async function openDiscordRegisteredGames(): Promise<void> {
  try {
    await shell.openExternal(REGISTERED_GAMES_URL)
    return
  } catch {
    // The protocol handler is missing or broken: launch the client directly.
  }

  const exe = findClientExecutable()
  if (exe) {
    // The registry handler passes `--url -- "<url>"`; mirror that shape.
    if (launch(exe, ['--url', '--', REGISTERED_GAMES_URL])) return
  }

  throw new Error('Discord could not be opened — is the desktop app installed?')
}
