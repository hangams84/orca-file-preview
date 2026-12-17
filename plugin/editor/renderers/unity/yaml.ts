/** Unity's YAML subset (text serialization of scenes, prefabs, materials, animation clips, animator
 *  controllers, ScriptableObject assets and .meta files).
 *
 *  A Unity file is `%YAML 1.1`, `%TAG !u! tag:unity3d.com,2011:`, then one document per object:
 *  `--- !u!<classID> &<fileID>` (optionally ` stripped`), a single `ClassName:` key and its fields.
 *  Fields are block mappings indented by two spaces, sequences that may sit at the same indent as their
 *  key (`m_Component:` / `- component: {fileID: 4}`), flow mappings for references and vectors
 *  (`{fileID: 0, guid: 0123…, type: 2}`, `{x: 0, y: 1, z: 0}`), quoted strings and plain strings that
 *  wrap onto further, deeper indented lines. Values stay strings; callers convert (num(), ref()).
 *
 *  The parser is tolerant: every loop consumes at least one line, unknown shapes become strings, and a
 *  document that cannot be read is kept with an error so the rest of the file still shows. */

export type YValue = string | YMap | YValue[]
export interface YMap {
  [key: string]: YValue
}

export interface UnityDoc {
  classId: number
  /** Local file identifier (`&…`), kept as a string: Unity uses 64-bit values, also negative ones. */
  fileId: string
  stripped: boolean
  /** The document's single top-level key: `GameObject`, `Transform`, `Material` … */
  type: string
  body: YMap
  /** 1-based line of the `---` header. */
  line: number
  error?: string
}

export interface UnityFile {
  docs: UnityDoc[]
  byId: Map<string, UnityDoc>
  /** True when the text had Unity's `%TAG !u!` header or `--- !u!` documents. */
  tagged: boolean
  errors: string[]
}

export interface Ref {
  fileID: string
  guid?: string
  type?: string
}

export const MAX_DOCS = 1_000_000

export function newMap(): YMap {
  return Object.create(null) as YMap
}

export function isMap(v: YValue | undefined): v is YMap {
  return v != null && typeof v === 'object' && !Array.isArray(v)
}

export function isList(v: YValue | undefined): v is YValue[] {
  return Array.isArray(v)
}

/** A field as a string ('' when missing or not a scalar). */
export function str(v: YValue | undefined): string {
  return typeof v === 'string' ? v : ''
}

/** A field as a number (NaN when missing; Unity writes `Infinity`, `-Infinity`, `NaN`). */
export function num(v: YValue | undefined): number {
  if (typeof v !== 'string' || v === '') return NaN
  if (v === 'Infinity' || v === '.inf') return Infinity
  if (v === '-Infinity' || v === '-.inf') return -Infinity
  const n = Number(v)
  return n
}

/** `{fileID: …, guid: …, type: …}` as a reference, or null. */
export function ref(v: YValue | undefined): Ref | null {
  if (!isMap(v) || typeof v.fileID !== 'string') return null
  const r: Ref = { fileID: v.fileID }
  if (typeof v.guid === 'string' && v.guid) r.guid = v.guid
  if (typeof v.type === 'string' && v.type) r.type = v.type
  return r
}

export function isNullRef(r: Ref | null): boolean {
  return !r || (r.fileID === '0' && !r.guid)
}

/** Field path lookup (`m_Modification.m_Modifications`). */
export function get(v: YValue | undefined, path: string): YValue | undefined {
  let cur: YValue | undefined = v
  for (const k of path.split('.')) {
    if (!isMap(cur)) return undefined
    cur = cur[k]
  }
  return cur
}

const HEADER = /^--- !u!(-?\d+) &(-?\d+)( stripped)?/

/** Parses a whole Unity YAML text into its documents. */
export function parseUnityYaml(text: string, signal?: AbortSignal): UnityFile {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/)
  const docs: UnityDoc[] = []
  const errors: string[] = []
  let tagged = false
  let i = 0
  // Directives and comments before the first document.
  while (i < lines.length && !lines[i].startsWith('---')) {
    if (/^%TAG !u! tag:unity3d\.com/.test(lines[i])) tagged = true
    if (lines[i].trim() && !lines[i].startsWith('%') && !lines[i].startsWith('#')) break
    i++
  }
  if (i < lines.length && !lines[i].startsWith('---')) {
    // No document markers (.meta files, ProjectSettings without headers): one untyped document.
    const body = parseBlock(lines, i, lines.length)
    docs.push({ classId: 0, fileId: '0', stripped: false, type: '', body, line: i + 1 })
  }
  while (i < lines.length) {
    if (signal?.aborted) throw new DOMException('aborted', 'AbortError')
    const line = lines[i]
    if (!line.startsWith('---')) {
      i++
      continue
    }
    let end = i + 1
    while (end < lines.length && !lines[end].startsWith('---')) end++
    const m = HEADER.exec(line)
    if (m) tagged = true
    const doc: UnityDoc = {
      classId: m ? Number(m[1]) : 0,
      fileId: m ? m[2] : String(docs.length),
      stripped: !!m?.[3],
      type: '',
      body: newMap(),
      line: i + 1
    }
    try {
      const top = parseBlock(lines, i + 1, end)
      const keys = Object.keys(top)
      if (keys.length) {
        doc.type = keys[0]
        const b = top[keys[0]]
        doc.body = isMap(b) ? b : newMap()
      }
    } catch (e) {
      doc.error = (e as Error).message
      errors.push(`line ${i + 1}: ${doc.error}`)
    }
    docs.push(doc)
    if (docs.length > MAX_DOCS) {
      errors.push(`more than ${MAX_DOCS} documents: the rest is not read`)
      break
    }
    i = end
  }
  const byId = new Map<string, UnityDoc>()
  for (const d of docs) if (!byId.has(d.fileId)) byId.set(d.fileId, d)
  return { docs, byId, tagged, errors }
}

/** Parses lines [start, end) as one block node (a mapping at the top). */
export function parseBlock(lines: string[], start: number, end: number): YMap {
  const p = new BlockParser(lines, start, end)
  const out = newMap()
  while (p.peek()) {
    const before = p.i
    const v = p.node(-1)
    if (isMap(v)) Object.assign(out, v)
    else if (Array.isArray(v) && !('' in out)) out[''] = v
    if (p.i === before) p.i++ // never stall on an unexpected line
  }
  return out
}

/** Parses a single YAML value written inline (`{x: 1, y: 2}`, `[a, b]`, `'text'`, `plain`). */
export function parseInline(text: string): YValue {
  const t = text.trim()
  if (t.startsWith('{') || t.startsWith('[')) return new FlowParser(t).value()
  if (t.startsWith('"')) return unquoteDouble(t)
  if (t.startsWith("'")) return unquoteSingle(t)
  return t
}

interface Line {
  indent: number
  text: string
}

class BlockParser {
  i: number
  constructor(
    private readonly lines: string[],
    start: number,
    private readonly end: number
  ) {
    this.i = start
  }

  /** The next non-blank, non-comment line (not consumed). */
  peek(): Line | null {
    while (this.i < this.end) {
      const raw = this.lines[this.i]
      let n = 0
      while (n < raw.length && raw.charCodeAt(n) === 32) n++
      if (n === raw.length || raw.charCodeAt(n) === 35 /* # */ || raw.trim() === '') {
        this.i++
        continue
      }
      return { indent: n, text: raw.slice(n).trimEnd() }
    }
    return null
  }

  node(parentIndent: number): YValue {
    const l = this.peek()
    if (!l || l.indent <= parentIndent) return ''
    return isSeqItem(l.text) ? this.seq(l.indent) : this.map(l.indent)
  }

  map(ind: number, into: YMap = newMap()): YMap {
    for (let l = this.peek(); l; l = this.peek()) {
      if (l.indent < ind) break
      if (l.indent > ind) {
        this.i++ // stray deeper line: skip
        continue
      }
      this.i++
      // a sequence item where a key belongs (no key above takes it): skip it, keep the mapping
      if (isSeqItem(l.text)) continue
      this.entry(l.text, ind, into)
    }
    return into
  }

  seq(ind: number): YValue[] {
    const out: YValue[] = []
    for (let l = this.peek(); l; l = this.peek()) {
      if (l.indent < ind) break
      if (l.indent > ind) {
        this.i++
        continue
      }
      if (!isSeqItem(l.text)) break
      this.i++
      const rest = l.text.slice(1).trimStart()
      const col = ind + (l.text.length - rest.length)
      if (rest === '') out.push(this.node(ind))
      else if (isSeqItem(rest)) {
        // `- - a`: a nested sequence written inline (rare in Unity files)
        out.push([this.inline(rest.slice(1).trim(), col)])
      } else if (isMapLine(rest)) {
        const m = newMap()
        this.entry(rest, col, m)
        this.map(col, m)
        out.push(m)
      } else out.push(this.inline(rest, ind))
    }
    return out
  }

  entry(text: string, ind: number, into: YMap): void {
    const split = splitKey(text)
    if (!split) {
      into[text] = ''
      return
    }
    const [key, rest] = split
    if (rest === '' || rest === '|' || rest === '>' || rest === '|-' || rest === '>-' || rest === '|+' || rest === '>+') {
      if (rest !== '') {
        into[key] = this.blockScalar(ind, rest)
        return
      }
      const next = this.peek()
      if (next && next.indent > ind) into[key] = this.node(ind)
      else if (next && next.indent === ind && isSeqItem(next.text)) into[key] = this.seq(ind)
      else into[key] = ''
      return
    }
    into[key] = this.inline(rest, ind)
  }

  /** A value that starts on the key's line; flow collections and quoted or plain strings may go on. */
  inline(rest: string, ind: number): YValue {
    const c = rest[0]
    if (c === '{' || c === '[') {
      let text = rest
      let guard = 0
      while (!balanced(text) && guard++ < 100000) {
        const l = this.peek()
        if (!l || l.indent <= ind) break
        this.i++
        text += ' ' + l.text
      }
      return new FlowParser(text).value()
    }
    if (c === '"' || c === "'") {
      let text = rest
      let guard = 0
      while (!closedQuote(text, c) && guard++ < 100000 && this.i < this.end) {
        const raw = this.lines[this.i]
        if (raw.trim() === '') {
          text += '\n'
          this.i++
          continue
        }
        const n = raw.length - raw.trimStart().length
        if (n <= ind) break
        this.i++
        text += (text.endsWith('\n') ? '' : ' ') + raw.trim()
      }
      return c === '"' ? unquoteDouble(text) : unquoteSingle(text)
    }
    // Plain scalar: deeper lines continue it (Unity wraps long strings), blank lines are line breaks.
    let text = rest
    while (this.i < this.end) {
      const raw = this.lines[this.i]
      if (raw.trim() === '') {
        // only a break when the scalar really continues below
        let j = this.i + 1
        while (j < this.end && this.lines[j].trim() === '') j++
        if (j >= this.end || indentOf(this.lines[j]) <= ind) break
        text += '\n'
        this.i = j
        continue
      }
      if (indentOf(raw) <= ind || raw.startsWith('---')) break
      this.i++
      text += (text.endsWith('\n') ? '' : ' ') + raw.trim()
    }
    return text
  }

  blockScalar(ind: number, style: string): string {
    const parts: string[] = []
    let blockIndent = -1
    while (this.i < this.end) {
      const raw = this.lines[this.i]
      if (raw.trim() === '') {
        parts.push('')
        this.i++
        continue
      }
      const n = indentOf(raw)
      if (n <= ind) break
      if (blockIndent < 0) blockIndent = n
      parts.push(raw.slice(Math.min(n, blockIndent)))
      this.i++
    }
    while (parts.length && parts[parts.length - 1] === '') parts.pop()
    return style.startsWith('|') ? parts.join('\n') : parts.join(' ').replace(/ {2,}/g, ' ')
  }
}

function indentOf(s: string): number {
  let n = 0
  while (n < s.length && s.charCodeAt(n) === 32) n++
  return n
}

function isSeqItem(t: string): boolean {
  return t === '-' || t.startsWith('- ')
}

/** True when `t` is `key: value` or `key:` (not a quoted or flow scalar). */
function isMapLine(t: string): boolean {
  const c = t[0]
  if (c === '{' || c === '[') return false
  if (c === '"' || c === "'") {
    const close = t.indexOf(c, 1)
    return close > 0 && /^:(\s|$)/.test(t.slice(close + 1))
  }
  return splitKey(t) !== null
}

/** `key: rest` → [key, rest]; null when the line has no key separator. */
function splitKey(t: string): [string, string] | null {
  const c = t[0]
  if (c === '"' || c === "'") {
    const close = t.indexOf(c, 1)
    if (close > 0 && /^:(\s|$)/.test(t.slice(close + 1))) {
      const key = c === '"' ? unquoteDouble(t.slice(0, close + 1)) : unquoteSingle(t.slice(0, close + 1))
      return [key, t.slice(close + 2).trim()]
    }
    return null
  }
  const idx = t.indexOf(': ')
  if (idx > 0) return [t.slice(0, idx).trimEnd(), t.slice(idx + 2).trim()]
  if (t.endsWith(':') && t.length > 1) return [t.slice(0, -1).trimEnd(), '']
  return null
}

function balanced(t: string): boolean {
  let depth = 0
  let q = ''
  for (let i = 0; i < t.length; i++) {
    const c = t[i]
    if (q) {
      if (c === q) {
        if (q === "'" && t[i + 1] === "'") i++
        else q = ''
      } else if (q === '"' && c === '\\') i++
      continue
    }
    if (c === '"' || c === "'") {
      // quotes only open a string at the start of a value
      const prev = t.slice(0, i).trimEnd().slice(-1)
      if (prev === '' || prev === ':' || prev === ',' || prev === '[' || prev === '{') q = c
    } else if (c === '{' || c === '[') depth++
    else if (c === '}' || c === ']') depth--
  }
  return depth <= 0 && !q
}

function closedQuote(t: string, q: string): boolean {
  for (let i = 1; i < t.length; i++) {
    const c = t[i]
    if (q === '"' && c === '\\') {
      i++
      continue
    }
    if (c === q) {
      if (q === "'" && t[i + 1] === "'") {
        i++
        continue
      }
      return true
    }
  }
  return false
}

export function unquoteSingle(t: string): string {
  let s = t.startsWith("'") ? t.slice(1) : t
  const end = findSingleEnd(s)
  s = end >= 0 ? s.slice(0, end) : s
  return s.replace(/''/g, "'")
}

function findSingleEnd(s: string): number {
  for (let i = 0; i < s.length; i++) {
    if (s[i] === "'") {
      if (s[i + 1] === "'") i++
      else return i
    }
  }
  return -1
}

const ESC: Record<string, string> = { n: '\n', t: '\t', r: '\r', '0': '\0', '"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', e: '\x1b', a: '\x07', v: '\v', ' ': ' ', N: '\u0085', _: '\u00a0' }

export function unquoteDouble(t: string): string {
  let out = ''
  for (let i = t.startsWith('"') ? 1 : 0; i < t.length; i++) {
    const c = t[i]
    if (c === '"') break
    if (c !== '\\') {
      out += c
      continue
    }
    const e = t[++i]
    if (e === undefined) break
    if (e === 'x' || e === 'u' || e === 'U') {
      const len = e === 'x' ? 2 : e === 'u' ? 4 : 8
      const hex = t.slice(i + 1, i + 1 + len)
      const cp = parseInt(hex, 16)
      if (/^[0-9a-fA-F]+$/.test(hex) && cp <= 0x10ffff) {
        out += String.fromCodePoint(cp)
        i += len
      } else out += e
    } else out += ESC[e] ?? e
  }
  return out
}

/** Flow collections: `{a: b, c: {d: e}}`, `[a, b]`. */
class FlowParser {
  private i = 0
  constructor(private readonly s: string) {}

  value(depth = 0): YValue {
    this.ws()
    const c = this.s[this.i]
    if (depth > 200) return this.plain(',}]')
    if (c === '{') return this.mapping(depth)
    if (c === '[') return this.sequence(depth)
    if (c === '"' || c === "'") return this.quoted(c)
    return this.plain(',}]')
  }

  private mapping(depth: number): YMap {
    const out = newMap()
    this.i++ // {
    for (let guard = 0; guard < 1_000_000; guard++) {
      this.ws()
      if (this.i >= this.s.length) break
      if (this.s[this.i] === '}') {
        this.i++
        break
      }
      if (this.s[this.i] === ',') {
        this.i++
        continue
      }
      const start = this.i
      const c = this.s[this.i]
      const key = c === '"' || c === "'" ? this.quoted(c) : this.plain(':,}', true)
      this.ws()
      let v: YValue = ''
      if (this.s[this.i] === ':') {
        this.i++
        this.ws()
        const n = this.s[this.i]
        v = n === ',' || n === '}' ? '' : this.value(depth + 1)
      }
      out[key] = v
      if (this.i === start) this.i++
    }
    return out
  }

  private sequence(depth: number): YValue[] {
    const out: YValue[] = []
    this.i++ // [
    for (let guard = 0; guard < 1_000_000; guard++) {
      this.ws()
      if (this.i >= this.s.length) break
      if (this.s[this.i] === ']') {
        this.i++
        break
      }
      if (this.s[this.i] === ',') {
        this.i++
        continue
      }
      const start = this.i
      out.push(this.value(depth + 1))
      if (this.i === start) this.i++
    }
    return out
  }

  private quoted(q: string): string {
    const start = this.i
    this.i++
    while (this.i < this.s.length) {
      const c = this.s[this.i]
      if (q === '"' && c === '\\') {
        this.i += 2
        continue
      }
      if (c === q) {
        if (q === "'" && this.s[this.i + 1] === "'") {
          this.i += 2
          continue
        }
        this.i++
        break
      }
      this.i++
    }
    const raw = this.s.slice(start, this.i)
    return q === '"' ? unquoteDouble(raw) : unquoteSingle(raw)
  }

  /** Plain scalar up to one of `stops` (a `:` only ends a key when followed by a space or a stop). */
  private plain(stops: string, key = false): string {
    const start = this.i
    while (this.i < this.s.length) {
      const c = this.s[this.i]
      if (c === ':' && key) {
        const n = this.s[this.i + 1]
        if (n === undefined || n === ' ' || n === ',' || n === '}') break
      } else if (c !== ':' && stops.includes(c)) break
      this.i++
    }
    return this.s.slice(start, this.i).trim()
  }

  private ws(): void {
    while (this.i < this.s.length && /\s/.test(this.s[this.i])) this.i++
  }
}
