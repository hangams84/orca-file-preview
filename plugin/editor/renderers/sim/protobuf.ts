/** Protocol Buffers schemas (.proto, proto2/proto3/editions) → a tree of the package, imports, options,
 *  messages (fields, maps, oneofs, nested types, reserved ranges), enums and services (rpcs). A tolerant
 *  reader for display: unknown statements are skipped. No DOM: unit tests run in Node. */

export interface PbField {
  label: string
  type: string
  name: string
  number: string
  options: string
}
export interface PbMessage {
  kind: 'message' | 'enum' | 'service' | 'extend' | 'oneof'
  name: string
  fields: PbField[]
  children: PbMessage[]
  line: number
}
export interface PbFile {
  syntax: string
  package: string
  imports: string[]
  options: [string, string][]
  items: PbMessage[]
}

interface Tok {
  v: string
  line: number
  str?: boolean
}

function tokenize(src: string): Tok[] {
  const out: Tok[] = []
  let i = 0
  let line = 1
  const n = src.length
  while (i < n) {
    const c = src[i]
    if (c === '\n') {
      line++
      i++
    } else if (/\s/.test(c)) i++
    else if (c === '/' && src[i + 1] === '/') {
      while (i < n && src[i] !== '\n') i++
    } else if (c === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2)
      const stop = end < 0 ? n : end + 2
      for (let k = i; k < stop; k++) if (src[k] === '\n') line++
      i = stop
    } else if (c === '"' || c === "'") {
      let j = i + 1
      while (j < n && src[j] !== c) j += src[j] === '\\' ? 2 : 1
      out.push({ v: src.slice(i + 1, j), line, str: true })
      i = j + 1
    } else if (/[A-Za-z0-9_.+-]/.test(c)) {
      let j = i
      while (j < n && /[A-Za-z0-9_.+-]/.test(src[j])) j++
      out.push({ v: src.slice(i, j), line })
      i = j
    } else {
      out.push({ v: c, line })
      i++
    }
  }
  return out
}

export function parseProtobuf(src: string): PbFile {
  const t = tokenize(src)
  let i = 0
  const file: PbFile = { syntax: 'proto2', package: '', imports: [], options: [], items: [] }
  const peek = () => t[i]
  const skipTo = (stop: string) => {
    while (i < t.length && t[i].v !== stop) i++
    i++
  }
  /** Skips a balanced block starting at `{`. */
  const skipBlock = () => {
    let depth = 0
    do {
      if (t[i]?.v === '{') depth++
      else if (t[i]?.v === '}') depth--
      i++
    } while (depth > 0 && i < t.length)
  }
  const bracket = (): string => {
    if (peek()?.v !== '[') return ''
    const start = i
    let depth = 0
    do {
      if (t[i]?.v === '[') depth++
      else if (t[i]?.v === ']') depth--
      i++
    } while (depth > 0 && i < t.length)
    return t
      .slice(start + 1, i - 1)
      .map((x) => (x.str ? `"${x.v}"` : x.v))
      .join(' ')
      .replace(/ , /g, ', ')
  }
  const body = (m: PbMessage, depth: number): void => {
    if (peek()?.v !== '{') return
    i++
    while (i < t.length && peek()?.v !== '}') {
      const w = peek().v
      const line = peek().line
      if (w === ';') {
        i++
        continue
      }
      if ((w === 'message' || w === 'enum' || w === 'service' || w === 'extend' || w === 'oneof') && depth < 64) {
        i++
        const name = t[i++]?.v ?? '?'
        const c: PbMessage = { kind: w, name, fields: [], children: [], line }
        body(c, depth + 1)
        m.children.push(c)
        continue
      }
      if (w === 'option' || w === 'reserved' || w === 'extensions' || w === 'syntax' || w === 'package' || w === 'import') {
        const start = i
        skipTo(';')
        if (w === 'reserved' || w === 'extensions') m.fields.push({ label: w, type: '', name: t.slice(start + 1, i - 1).map((x) => (x.str ? `"${x.v}"` : x.v)).join(' ').replace(/ , /g, ', '), number: '', options: '' })
        continue
      }
      if (w === 'rpc') {
        i++
        const name = t[i++]?.v ?? '?'
        const sig: string[] = []
        while (i < t.length && t[i].v !== ';' && t[i].v !== '{') sig.push(t[i++].v)
        if (peek()?.v === '{') skipBlock()
        else i++
        m.fields.push({ label: 'rpc', type: sig.join(' ').replace(/\( /g, '(').replace(/ \)/g, ')'), name, number: '', options: '' })
        continue
      }
      if (m.kind === 'enum') {
        const name = t[i++].v
        let number = ''
        if (peek()?.v === '=') {
          i++
          number = t[i++]?.v ?? ''
        }
        const opts = bracket()
        if (peek()?.v === ';') i++
        m.fields.push({ label: '', type: '', name, number, options: opts })
        continue
      }
      // field: [label] type name = number [options];  map<K, V> name = number;
      let label = ''
      if (w === 'repeated' || w === 'optional' || w === 'required') {
        label = w
        i++
      }
      let type = t[i++]?.v ?? '?'
      if (type === 'map' && peek()?.v === '<') {
        const parts: string[] = []
        while (i < t.length && t[i].v !== '>') parts.push(t[i++].v)
        i++
        type = `map${parts.join('').replace(/,/g, ', ')}>`
      } else if (type === 'group') {
        const name = t[i++]?.v ?? '?'
        skipTo('{')
        i--
        skipBlock()
        m.fields.push({ label: `${label} group`.trim(), type: '', name, number: '', options: '' })
        continue
      }
      const name = t[i++]?.v ?? '?'
      let number = ''
      if (peek()?.v === '=') {
        i++
        number = t[i++]?.v ?? ''
      }
      const opts = bracket()
      if (peek()?.v === ';') i++
      else if (peek()?.v !== '}') skipTo(';')
      m.fields.push({ label, type, name, number, options: opts })
    }
    i++
  }
  while (i < t.length) {
    const w = t[i].v
    const line = t[i].line
    if (w === 'syntax' || w === 'edition') {
      i += 2
      file.syntax = w === 'edition' ? `edition ${t[i]?.v ?? ''}` : (t[i]?.v ?? '')
      skipTo(';')
    } else if (w === 'package') {
      file.package = t[i + 1]?.v ?? ''
      skipTo(';')
    } else if (w === 'import') {
      i++
      if (t[i]?.v === 'public' || t[i]?.v === 'weak') i++
      file.imports.push(t[i]?.v ?? '')
      skipTo(';')
    } else if (w === 'option') {
      const start = i + 1
      skipTo(';')
      const parts = t.slice(start, i - 1).map((x) => (x.str ? `"${x.v}"` : x.v))
      const eq = parts.indexOf('=')
      file.options.push([parts.slice(0, eq).join(''), parts.slice(eq + 1).join(' ')])
    } else if (w === 'message' || w === 'enum' || w === 'service' || w === 'extend') {
      i++
      const name = t[i++]?.v ?? '?'
      const m: PbMessage = { kind: w, name, fields: [], children: [], line }
      body(m, 0)
      file.items.push(m)
    } else i++
  }
  return file
}

export function countItems(f: PbFile): { messages: number; enums: number; services: number; fields: number; rpcs: number } {
  const c = { messages: 0, enums: 0, services: 0, fields: 0, rpcs: 0 }
  const walk = (m: PbMessage) => {
    if (m.kind === 'message') c.messages++
    else if (m.kind === 'enum') c.enums++
    else if (m.kind === 'service') c.services++
    for (const x of m.fields) {
      if (x.label === 'rpc') c.rpcs++
      else if (m.kind !== 'enum' && x.label !== 'reserved' && x.label !== 'extensions') c.fields++
    }
    for (const k of m.children) walk(k)
  }
  for (const m of f.items) walk(m)
  return c
}
