#!/usr/bin/env node
// The Orca releases the orca-compat CI tests, from .github/orca-versions.json.
//
//   node tools/orca-versions.mjs matrix [--latest]   prints key=value lines for $GITHUB_OUTPUT:
//        linux, ubuntu2604, macos, windows (JSON matrices) and latest (the release added, or empty).
//        --latest asks GitHub for the newest Orca release and tests it too when it has every
//        installer the CI uses and is not in the list yet.
//   node tools/orca-versions.mjs add <version>      records <version> in 'recent' (keeps the newest
//        'keepRecent'); prints whether the file changed.
import { readFileSync, writeFileSync } from 'node:fs'

const FILE = new URL('../.github/orca-versions.json', import.meta.url)
const REPO = 'stablyai/orca'
const ASSETS = (v) => [`orca-ide_${v}_amd64.deb`, 'orca-macos-arm64.dmg', 'orca-windows-setup.exe']

const cmp = (a, b) => {
  const x = a.split('.').map(Number), y = b.split('.').map(Number)
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0)
  return 0
}
const uniq = (a) => [...new Set(a)].sort(cmp)
const load = () => JSON.parse(readFileSync(FILE, 'utf8'))
const known = (c) => new Set([...c.all, ...c.linuxOnly, ...Object.keys(c.win11Only), ...c.recent])

async function newest() {
  const headers = { accept: 'application/vnd.github+json', 'user-agent': 'orca-compat-ci' }
  if (process.env.GITHUB_TOKEN) headers.authorization = `Bearer ${process.env.GITHUB_TOKEN}`
  const r = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers })
  if (!r.ok) throw new Error(`GitHub API ${r.status}`)
  const rel = await r.json()
  const v = String(rel.tag_name ?? '').replace(/^v/, '')
  if (!/^\d+\.\d+\.\d+$/.test(v)) throw new Error(`unexpected tag ${rel.tag_name}`)
  const names = new Set((rel.assets ?? []).map((a) => a.name))
  const missing = ASSETS(v).filter((n) => !names.has(n))
  if (missing.length) throw new Error(`Orca ${v} has no ${missing.join(', ')} yet`)
  return v
}

const [cmd, arg] = process.argv.slice(2)
if (cmd === 'matrix') {
  const c = load()
  let latest = ''
  if (process.argv.includes('--latest')) {
    try {
      const v = await newest()
      console.error(`newest Orca release: ${v}`)
      if (!known(c).has(v)) latest = v
    } catch (e) {
      // The tests still run on the listed releases; the newest one is picked up next time.
      console.error(`::warning::could not check the newest Orca release: ${e.message}`)
    }
  }
  const every = uniq([...c.all, ...c.recent, ...(latest ? [latest] : [])])
  const out = {
    linux: uniq([...every, ...c.linuxOnly]),
    ubuntu2604: every,
    macos: every,
    windows: {
      os: ['windows-2022', 'windows-2025'],
      orca: every,
      include: uniq(Object.keys(c.win11Only)).filter((v) => !every.includes(v)).map((orca) => ({ os: 'windows-2025', orca })),
    },
  }
  for (const [k, v] of Object.entries(out)) console.log(`${k}=${JSON.stringify(v)}`)
  console.log(`latest=${latest}`)
} else if (cmd === 'add' && /^\d+\.\d+\.\d+$/.test(arg ?? '')) {
  const c = load()
  if (known(c).has(arg)) { console.log('unchanged'); process.exit(0) }
  const recent = uniq([...c.recent, arg])
  const keep = Math.max(1, c.keepRecent ?? 4)
  // Releases that leave 'recent' stay tested on Ubuntu 24.04, so the table keeps their row.
  c.linuxOnly = uniq([...c.linuxOnly, ...recent.slice(0, -keep)])
  c.recent = recent.slice(-keep)
  writeFileSync(FILE, JSON.stringify(c, null, 2).replace(/\[\n\s+("[^\n]*",?\n\s+)*"[^\n]*"\n\s+\]/g, (m) => `[${m.slice(1, -1).trim().split(/,\s*\n\s*/).join(', ')}]`) + '\n')
  console.log(`added ${arg}`)
} else {
  console.error('usage: orca-versions.mjs matrix [--latest] | add <version>')
  process.exit(2)
}
