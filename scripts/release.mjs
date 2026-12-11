#!/usr/bin/env node
/**
 * Cuts a release: bumps the version, prepends an entry to UPDATES.md,
 * commits both files and creates an annotated tag. Pushing the tag is
 * left to you (the GitHub workflow publishes the notes-only release).
 *
 * Usage:
 *   npm run release -- "Summary of the change"
 *   npm run release -- minor "Summary of the change"
 */
import { execSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'

const args = process.argv.slice(2)
const bumps = ['patch', 'minor', 'major']
let bump = 'patch'
if (bumps.includes(args[0])) bump = args.shift()
const message = args.join(' ').trim()

if (!message) {
  console.error('Usage: npm run release -- [patch|minor|major] "Summary of the change"')
  process.exit(1)
}

const dirty = execSync('git status --porcelain').toString().trim()
if (dirty) {
  console.error('Working tree is dirty. Commit or stash your changes first, then run the release again.')
  process.exit(1)
}

try {
  execSync(`npm version ${bump} --no-git-tag-version`, { stdio: 'inherit' })
} catch {
  process.exit(1)
}

const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
const version = pkg.version
const date = new Date().toISOString().slice(0, 10)
const entry = `## v${version} — ${date}\n\n- ${message}\n\n`

const updates = readFileSync('UPDATES.md', 'utf8')
const firstEntry = updates.indexOf('\n## ')
const next =
  firstEntry === -1
    ? `${updates.trimEnd()}\n\n${entry}`
    : `${updates.slice(0, firstEntry + 1)}${entry}${updates.slice(firstEntry + 1)}`
writeFileSync('UPDATES.md', next)

const filesToStage = ['package.json', 'UPDATES.md']
if (existsSync('package-lock.json')) filesToStage.push('package-lock.json')

execSync(`git add ${filesToStage.join(' ')}`, { stdio: 'inherit' })
execSync(`git commit -m "chore(release): v${version}"`, { stdio: 'inherit' })
execSync(`git tag -a v${version} -m "v${version}"`, { stdio: 'inherit' })

console.log(`\nReleased v${version}. Push it with:\n  git push --follow-tags\n`)
