#!/usr/bin/env node
// Checks the 11 language READMEs against each other and against the repository:
//   - every file starts with the same language bar, which links all 11 files;
//   - relative links resolve (files exist; #anchors exist in the target, GitHub heading slugs or explicit ids);
//     links into docs/install-guide/ may point at pages that do not exist yet (reported as notes);
//   - each README links its own install guide docs/install-guide/<code>.md and the CI table README.md#ci-matrix;
//   - README.md keeps exactly one <!-- ci-matrix:start/end --> block, and no other README copies it;
//   - every README has the same heading outline (the same number of #, ##, ### headings in the same order);
//   - the compact format table (one row per field) has the same rows with the same extensions in every
//     language, and covers every extension registered in plugin/orca-plugin.json and dwg-plugin/orca-plugin.json;
//   - the per-format detail tables (folded in <details> under the format table, up to the next ## heading)
//     have the same rows with the same extensions in every language, 3 cells each, and list exactly the
//     extensions of the compact table, so no format loses its details;
//   - the companion-file table (the first table after a heading with 📁) has the same number of rows, and
//     key facts (URLs, versions) are present.
// Usage: node tools/check-readmes.mjs [--quiet]
import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
export const LANGS = [
  { code: 'ko', file: 'README.md', name: '한국어' },
  { code: 'en', file: 'README.en.md', name: 'English' },
  { code: 'zh-CN', file: 'README.zh-CN.md', name: '简体中文' },
  { code: 'zh-TW', file: 'README.zh-TW.md', name: '繁體中文' },
  { code: 'ja', file: 'README.ja.md', name: '日本語' },
  { code: 'de', file: 'README.de.md', name: 'Deutsch' },
  { code: 'fr', file: 'README.fr.md', name: 'Français' },
  { code: 'es', file: 'README.es.md', name: 'Español' },
  { code: 'pt-BR', file: 'README.pt-BR.md', name: 'Português (Brasil)' },
  { code: 'ru', file: 'README.ru.md', name: 'Русский' },
  { code: 'tr', file: 'README.tr.md', name: 'Türkçe' }
]
export const BAR = LANGS.map((l) => `[${l.name}](${l.file})`).join(' · ')
const FACTS = [
  'https://github.com/hangams84/orca-file-preview.git',
  'https://github.com/hangams84/orca-file-preview-dwg',
  'orca plugin install https://github.com/hangams84/orca-file-preview',
  'installer/README.md',
  'v1.0.2',
  '#v1.0.2',
  'fpcore.wasm',
  'docs/rust-core.md',
  'https://github.com/hangams84/orca-file-preview-largefile-extention',
  '1.4.248',
  '1.4.252',
  'GPL-3.0-or-later',
  'MIT'
]

/** GitHub's heading anchor: lower case, drop punctuation (keep letters, marks, numbers, _ and -), spaces → -. */
export function slug(text) {
  return text
    .replace(/<[^>]+>/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[`*~]/g, '')
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\p{Pc} -]/gu, '')
    .replace(/ /g, '-')
}

/** Lines outside fenced code blocks. */
function proseLines(md) {
  const out = []
  let fence = false
  for (const line of md.split(/\r?\n/)) {
    if (/^\s*```/.test(line)) { fence = !fence; continue }
    if (!fence) out.push(line)
  }
  return out
}

export function anchors(md) {
  const set = new Set()
  const seen = new Map()
  for (const line of proseLines(md)) {
    const h = /^#{1,6}\s+(.*?)\s*#*\s*$/.exec(line)
    if (h) {
      const base = slug(h[1])
      const n = seen.get(base) ?? 0
      seen.set(base, n + 1)
      set.add(n ? `${base}-${n}` : base)
    }
    for (const m of line.matchAll(/<a\s+(?:id|name)="([^"]+)"/g)) set.add(m[1])
  }
  return set
}

export function links(md) {
  const out = []
  for (const line of proseLines(md)) {
    const stripped = line.replace(/`[^`]*`/g, '')
    for (const m of stripped.matchAll(/!?\[(?:[^\]]|\][^(])*\]\(([^)\s]+)\)/g)) out.push(m[1])
  }
  return out
}

function splitRow(line) {
  return line.trim().replace(/^\|/, '').replace(/\|$/, '').split(/(?<!\\)\|/).map((c) => c.trim())
}

/** Markdown tables in prose order: arrays of rows (header and separator dropped). */
export function tables(md) {
  return outline(md).tables.map((t) => t.rows)
}

/** Headings ({ at, level, text }) and tables ({ at, rows }) in prose order; at = prose line index. */
export function outline(md) {
  const headings = []
  const tbls = []
  let cur = null
  const lines = proseLines(md)
  lines.forEach((line, i) => {
    if (/^\s*\|/.test(line)) {
      if (!cur) cur = { at: i, lines: [] }
      cur.lines.push(line)
      return
    }
    if (cur) {
      tbls.push({ at: cur.at, rows: cur.lines.slice(2).map(splitRow) })
      cur = null
    }
    const h = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line)
    if (h) headings.push({ at: i, level: h[1].length, text: h[2] })
  })
  if (cur) tbls.push({ at: cur.at, rows: cur.lines.slice(2).map(splitRow) })
  return { headings, tables: tbls }
}

const extsOf = (cell) => [...cell.matchAll(/`(\.[a-z0-9_]+(?:\.[a-z0-9_]+)*)`/g)].map((m) => m[1])

export function check({ root = ROOT, only = null } = {}) {
  const errors = []
  const notes = []
  const docs = {}
  for (const l of LANGS) {
    if (only && !only.includes(l.code)) continue
    const p = join(root, l.file)
    if (!existsSync(p)) { errors.push(`${l.file}: missing`); continue }
    docs[l.code] = readFileSync(p, 'utf8').replace(/^﻿/, '')
  }
  if (errors.length) return { errors, notes }

  const formatTables = {}
  for (const l of LANGS) {
    const md = docs[l.code]
    if (md === undefined) continue
    const first = md.split(/\r?\n/)[0]
    if (first !== BAR) errors.push(`${l.file}: first line is not the language bar`)

    // links
    for (const target of links(md)) {
      if (/^(https?:|mailto:)/.test(target)) continue
      const [path, anchor] = target.split('#')
      const file = path ? join(root, decodeURI(path)) : join(root, l.file)
      if (!existsSync(file)) {
        if (/^docs\/install-guide\//.test(path)) notes.push(`${l.file}: ${path} does not exist yet (owned by the install-guide work)`)
        else errors.push(`${l.file}: broken link ${target}`)
        continue
      }
      if (anchor !== undefined) {
        if (statSync(file).isDirectory() || !/\.md$/.test(file)) { errors.push(`${l.file}: anchor on a non-Markdown target ${target}`); continue }
        const set = anchors(readFileSync(file, 'utf8'))
        if (!set.has(decodeURIComponent(anchor))) errors.push(`${l.file}: anchor #${anchor} not found in ${path || l.file}`)
      }
    }
    const all = links(md)
    if (!all.includes(`docs/install-guide/${l.code}.md`)) errors.push(`${l.file}: no link to docs/install-guide/${l.code}.md`)
    for (const other of LANGS) {
      if (other.code !== l.code && all.includes(`docs/install-guide/${other.code}.md`))
        errors.push(`${l.file}: links another language's guide docs/install-guide/${other.code}.md`)
    }
    if (l.code !== 'ko' && !all.includes('README.md#ci-matrix')) errors.push(`${l.file}: no link to README.md#ci-matrix`)

    // CI markers
    const starts = md.split('<!-- ci-matrix:start -->').length - 1
    const ends = md.split('<!-- ci-matrix:end -->').length - 1
    if (l.code === 'ko') {
      if (starts !== 1 || ends !== 1) errors.push(`${l.file}: expected one ci-matrix block, found ${starts}/${ends}`)
      if (!/<a id="ci-matrix"><\/a>[\s\S]*<!-- ci-matrix:start -->/.test(md)) errors.push(`${l.file}: <a id="ci-matrix"> must come before the CI block`)
    } else if (starts || ends) errors.push(`${l.file}: must not copy the ci-matrix block`)

    for (const f of FACTS) if (!md.includes(f)) errors.push(`${l.file}: missing "${f}"`)

    // tables: the compact format table is the first one with an extension in column 2 of at least 6 rows;
    // the detail tables follow it in the same ## section
    const { headings, tables: ts } = outline(md)
    const fmt = ts.find((t) => t.rows.length >= 6 && t.rows.filter((r) => extsOf(r[1] ?? '').length).length >= 6)
    if (!fmt) { errors.push(`${l.file}: format table not found`); continue }
    const end = headings.find((h) => h.at > fmt.at && h.level <= 2)?.at ?? Infinity
    const details = ts.filter((t) => t.at > fmt.at && t.at < end)
    const compH = headings.find((h) => h.text.includes('📁'))
    const companion = compH ? ts.find((t) => t.at > compH.at)?.rows : undefined
    if (!compH) errors.push(`${l.file}: no companion-file heading (with 📁)`)
    const detailRows = details.flatMap((t) => t.rows)
    formatTables[l.code] = {
      rows: fmt.rows.map((r) => extsOf(r[1] ?? '').join(' ')),
      details: detailRows.map((r) => extsOf(r[1] ?? '').join(' ')),
      companion,
      outline: headings.map((h) => '#'.repeat(h.level)).join(' ')
    }
    if (fmt.rows.some((r) => r.length !== 3)) errors.push(`${l.file}: a format-table row does not have 3 cells`)
    if (!detailRows.length) errors.push(`${l.file}: no per-format detail tables after the format table`)
    if (detailRows.some((r) => r.length !== 3)) errors.push(`${l.file}: a detail-table row does not have 3 cells`)
    const inCompact = new Set(formatTables[l.code].rows.join(' ').split(' ').filter(Boolean))
    const inDetails = new Set(formatTables[l.code].details.join(' ').split(' ').filter(Boolean))
    for (const e of inCompact) if (!inDetails.has(e)) errors.push(`${l.file}: ${e} is in the format table but in no detail table`)
    for (const e of inDetails) if (!inCompact.has(e)) errors.push(`${l.file}: ${e} is in a detail table but not in the format table`)
  }

  const ref = formatTables.ko
  if (ref) {
    for (const l of LANGS) {
      const t = formatTables[l.code]
      if (!t || l.code === 'ko') continue
      if (t.rows.length !== ref.rows.length) errors.push(`${l.file}: format table has ${t.rows.length} rows, README.md has ${ref.rows.length}`)
      ref.rows.forEach((exts, i) => {
        if (t.rows[i] !== exts) errors.push(`${l.file}: format row ${i + 1} extensions "${t.rows[i]}" ≠ "${exts}"`)
      })
      if (t.details.length !== ref.details.length) errors.push(`${l.file}: detail tables have ${t.details.length} rows, README.md has ${ref.details.length}`)
      ref.details.forEach((exts, i) => {
        if (t.details[i] !== exts) errors.push(`${l.file}: detail row ${i + 1} extensions "${t.details[i]}" ≠ "${exts}"`)
      })
      if (t.outline !== ref.outline) errors.push(`${l.file}: heading outline "${t.outline}" ≠ README.md "${ref.outline}"`)
      if ((t.companion?.length ?? 0) !== (ref.companion?.length ?? 0))
        errors.push(`${l.file}: companion table has ${t.companion?.length ?? 0} rows, README.md has ${ref.companion?.length ?? 0}`)
    }
    // coverage against the manifests
    const listed = new Set(ref.rows.join(' ').split(' ').filter(Boolean))
    for (const m of ['plugin/orca-plugin.json', 'dwg-plugin/orca-plugin.json']) {
      const p = join(root, m)
      if (!existsSync(p)) continue
      const man = JSON.parse(readFileSync(p, 'utf8'))
      for (const ed of man.contributes?.customEditors ?? []) {
        for (const ext of ed.extensions ?? []) if (!listed.has(ext)) errors.push(`README.md: ${ext} (${m}) is not in the format table`)
      }
    }
  }
  return { errors, notes }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const i = process.argv.indexOf('--only')
  const { errors, notes } = check({ only: i > 0 ? process.argv[i + 1].split(',') : null })
  if (!process.argv.includes('--quiet')) for (const n of notes) console.log(`note: ${n}`)
  for (const e of errors) console.error(`error: ${e}`)
  console.log(errors.length ? `check-readmes: ${errors.length} error(s)` : `check-readmes: ${LANGS.length} READMEs ok`)
  process.exit(errors.length ? 1 : 0)
}
