#!/usr/bin/env node
/**
 * Extracts the changelog section for the current tag from UPDATES.md and
 * writes it to RELEASE_NOTES.md for the GitHub release workflow.
 */
import { readFileSync, writeFileSync } from 'node:fs'

const ref = process.env.GITHUB_REF_NAME ?? process.argv[2] ?? ''
const version = ref.replace(/^v/, '')
const updates = readFileSync('UPDATES.md', 'utf8')

const start = updates.indexOf(`## v${version}`)
let notes = ''
if (start !== -1) {
  const rest = updates.slice(start)
  const next = rest.indexOf('\n## ', 1)
  notes = (next === -1 ? rest : rest.slice(0, next)).trim()
}
if (!notes) notes = `Release ${ref}.\n\nSee UPDATES.md for details.`

writeFileSync('RELEASE_NOTES.md', `${notes}\n`)
console.log(`Wrote release notes for ${ref} (${notes.length} chars).`)
