import { spawn } from 'child_process'
import { existsSync, readdirSync } from 'fs'
import { join } from 'path'
import { shell } from 'electron'

/**
 * Opens the Discord desktop client.
 *
 * `discord://` is registered on most installs, but the registry entry points at
 * a Squirrel stub that is missing on some machines (the real executable lives in
 * `app-<version>\Discord.exe`), and a bare `discord://` can be rejected as a
 * malformed URL. Launching a known executable starts the client or focuses the
 * running instance, so that is tried first and the deep link is the fallback.
 */
function candidateExecutables(): { exe: string; args: string[] }[] {
  const local = process.env.LOCALAPPDATA
  const programFiles = process.env.PROGRAMFILES
  const programFilesX86 = process.env['ProgramFiles(x86)']
  const out: { exe: string; args: string[] }[] = []

  if (local) {
    const root = join(local, 'Discord')
    // Newest Squirrel version first.
    try {
      const versions = readdirSync(root)
        .filter((name) => name.startsWith('app-'))
        .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))
      for (const dir of versions) out.push({ exe: join(root, dir, 'Discord.exe'), args: [] })
    } catch {
      // Not installed per-user.
    }
    out.push({ exe: join(root, 'Discord.exe'), args: [] })
    out.push({ exe: join(root, 'Update.exe'), args: ['--processStart', 'Discord.exe'] })
  }
  if (programFiles) out.push({ exe: join(programFiles, 'Discord', 'Discord.exe'), args: [] })
  if (programFilesX86) out.push({ exe: join(programFilesX86, 'Discord', 'Discord.exe'), args: [] })

  return out
}

export async function openDiscordClient(): Promise<void> {
  for (const candidate of candidateExecutables()) {
    if (!existsSync(candidate.exe)) continue
    try {
      spawn(candidate.exe, candidate.args, { detached: true, stdio: 'ignore' }).unref()
      return
    } catch {
      // Try the next installation shape.
    }
  }

  // No executable found: let Windows resolve the protocol handler.
  await shell.openExternal('discord://-/channels/@me')
}
