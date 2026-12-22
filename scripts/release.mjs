#!/usr/bin/env node
/**
 * Cuts a release: bumps the version, prepends an entry to UPDATES.md,
 * commits both files and creates an annotated tag. Pushing the tag is
 * left to you (the GitHub workflow publishes the notes-only release).
 *
 * Versioning: the patch number counts 1 → 5, then the minor goes up and the
 * patch resets to 0. So 0.68.1 … 0.68.5, then 0.69.0 … 0.69.5, then 0.70.0.
 *
 * Usage:
 *   npm run release -- "Summary of the change"
 *   npm run release -- 0.68.1 "Summary of the change"   (explicit version)
 *   npm run release -- minor "Summary of the change"    (force the minor up)
 *   npm run release -- major "Summary of the change"
 */
import { execSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'

const PATCH_LIMIT = 5

const args = process.argv.slice(2)
const bumps = ['patch', 'minor', 'major']
const explicit = /^\d+\.\d+\.\d+$/.test(args[0] ?? '') ? args.shift() : null
let bump = 'patch'
if (bumps.includes(args[0])) bump = args.shift()
const message = args.join(' ').trim()

if (!message) {
  console.error('Usage: npm run release -- [version|patch|minor|major] "Summary of the change"')
  process.exit(1)
}

const dirty = execSync('git status --porcelain').toString().trim()
if (dirty) {
  console.error('Working tree is dirty. Commit or stash your changes first, then run the release again.')
  process.exit(1)
}

/** Applies the 1 → 5 patch ladder, where a sixth step moves the minor up. */
function nextVersion(current, kind) {
  const [major, minor, patch] = current.split('.').map(Number)
  if (kind === 'major') return `${major + 1}.0.0`
  if (kind === 'minor') return `${major}.${minor + 1}.0`
  if (patch >= PATCH_LIMIT) return `${major}.${minor + 1}.0`
  return `${major}.${minor}.${patch + 1}`
}

const currentVersion = JSON.parse(readFileSync('package.json', 'utf8')).version
const version = explicit ?? nextVersion(currentVersion, bump)

try {
  execSync(`npm version ${version} --no-git-tag-version`, { stdio: 'inherit' })
} catch {
  process.exit(1)
}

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

console.log(`\nReleased v${version} (from v${currentVersion}). Push it with:\n  git push --follow-tags\n`)
