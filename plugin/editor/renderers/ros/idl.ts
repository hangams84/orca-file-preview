/** ROS 2 IDL schemas (MCAP schema encoding "ros2idl", rosbag2 message_definitions with encoding "ros2idl"):
 *  the OMG IDL subset rosidl generates (rosidl_adapter's msg.idl.em and hand-written .idl interfaces), in
 *  the concatenated form those files store — the main type's IDL, then for every dependency a line of "="
 *  and "IDL: pkg/msg/Type" followed by that file's IDL.
 *
 *  Understood: nested `module`s, `struct`, `const` (the `<Type>_Constants` modules rosidl writes become the
 *  constants of struct <Type>), `typedef`, `enum` (a uint32 in CDR), `sequence<T>` and `sequence<T, N>`,
 *  fixed arrays `T name[N]` (several dimensions are flattened: CDR stores them contiguously), `string` and
 *  `wstring` with or without a bound, every primitive name, annotations (skipped; `@default` is kept on the
 *  field), `#include` and other preprocessor lines (ignored), comments. Integer constant expressions work in
 *  bounds and constants.
 *
 *  Refused with a reason (the topic then falls back to built-in definitions, or is shown as bytes):
 *  `union`, `map`, `fixed`, `any`, `long double`, `bitset`/`bitmask`, `valuetype`/`interface`, struct
 *  inheritance, `@mutable` (XCDR2 parameter lists) and `@optional` members, arrays of sequences and
 *  sequences of arrays (no .msg equivalent). Refused types only matter when the topic uses them.
 *
 *  The result is the same MsgRegistry msgdef.ts builds from .msg text, so deserialize.ts and the panels
 *  work unchanged. */
import { typeKey, type Note } from './model.ts'
import { buildRegistry, MsgRegistry, splitSections, type ConstDef, type FieldDef, type MsgDef } from './msgdef.ts'

export class IdlError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'IdlError'
  }
}

// ---- tokens ---------------------------------------------------------------------------------------------

interface Tok {
  k: 'id' | 'num' | 'str' | 'chr' | 'p' | 'eof'
  v: string
  line: number
}

const PUNCT2 = new Set(['::', '<<', '>>'])

function tokenize(src: string): Tok[] {
  const out: Tok[] = []
  let i = 0
  let line = 1
  let lineStart = true
  const n = src.length
  while (i < n) {
    const c = src[i]
    if (c === '\n') {
      line++
      i++
      lineStart = true
      continue
    }
    if (c === ' ' || c === '\t' || c === '\r' || c === '\f' || c === '\v') {
      i++
      continue
    }
    // preprocessor lines (#include, #ifndef …): ignored, with their continuations
    if (c === '#' && lineStart) {
      while (i < n && src[i] !== '\n') i += src[i] === '\\' && src[i + 1] === '\n' ? 2 : 1
      continue
    }
    lineStart = false
    if (c === '/' && src[i + 1] === '/') {
      while (i < n && src[i] !== '\n') i++
      continue
    }
    if (c === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2)
      const stop = end < 0 ? n : end + 2
      for (let j = i; j < stop; j++) if (src[j] === '\n') line++
      i = stop
      continue
    }
    // wide literals L"…" L'…'
    if (c === 'L' && (src[i + 1] === '"' || src[i + 1] === "'")) {
      i++
      continue
    }
    if (c === '"' || c === "'") {
      let j = i + 1
      let s = ''
      while (j < n && src[j] !== c) {
        if (src[j] === '\\' && j + 1 < n) {
          const e = src[j + 1]
          const map: Record<string, string> = { n: '\n', t: '\t', r: '\r', '0': '\0', '\\': '\\', '"': '"', "'": "'", v: '\v', b: '\b', f: '\f', a: '\x07' }
          if (e === 'x') {
            const h = /^[0-9a-fA-F]{1,2}/.exec(src.slice(j + 2, j + 4))?.[0] ?? ''
            s += String.fromCharCode(parseInt(h || '0', 16))
            j += 2 + h.length
            continue
          }
          if (e === 'u') {
            const h = /^[0-9a-fA-F]{1,4}/.exec(src.slice(j + 2, j + 6))?.[0] ?? ''
            s += String.fromCharCode(parseInt(h || '0', 16))
            j += 2 + h.length
            continue
          }
          s += map[e] ?? e
          j += 2
          continue
        }
        if (src[j] === '\n') line++
        s += src[j++]
      }
      if (j >= n) throw new IdlError(`line ${line}: unterminated ${c === '"' ? 'string' : 'character'} literal`)
      out.push({ k: c === '"' ? 'str' : 'chr', v: s, line })
      i = j + 1
      continue
    }
    const num = /^(?:0[xX][0-9a-fA-F]+|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)[dDfFlLuU]*/.exec(src.slice(i, i + 64))
    if (num && /[\d.]/.test(c) && (c !== '.' || /\d/.test(src[i + 1] ?? ''))) {
      out.push({ k: 'num', v: num[0].replace(/[dDfFlLuU]+$/, ''), line })
      i += num[0].length
      continue
    }
    if (/[A-Za-z_]/.test(c)) {
      let j = i + 1
      while (j < n && /\w/.test(src[j])) j++
      out.push({ k: 'id', v: src.slice(i, j), line })
      i = j
      continue
    }
    const two = src.slice(i, i + 2)
    if (PUNCT2.has(two)) {
      out.push({ k: 'p', v: two, line })
      i += 2
      continue
    }
    out.push({ k: 'p', v: c, line })
    i++
  }
  out.push({ k: 'eof', v: '', line })
  return out
}

// ---- declarations -------------------------------------------------------------------------------------

type Spec =
  | { t: 'prim'; name: string }
  | { t: 'string'; wide: boolean }
  | { t: 'seq'; elem: Spec; bound: number }
  | { t: 'ref'; name: string; scope: string[] }
  | { t: 'bad'; why: string }

interface Member {
  name: string
  spec: Spec
  dims: number[]
  unsupported?: string
  def?: string
}

interface StructDecl {
  path: string[]
  members: Member[]
  unsupported?: string
}

interface TypedefDecl {
  spec: Spec
  dims: number[]
}

type Value = number | string | boolean

/** IDL primitive names (several words joined by one space) → the .msg vocabulary deserialize.ts reads. */
const PRIMS: Record<string, string> = {
  boolean: 'bool',
  octet: 'byte',
  char: 'char',
  wchar: 'wchar',
  int8: 'int8',
  uint8: 'uint8',
  int16: 'int16',
  uint16: 'uint16',
  int32: 'int32',
  uint32: 'uint32',
  int64: 'int64',
  uint64: 'uint64',
  short: 'int16',
  'unsigned short': 'uint16',
  long: 'int32',
  'unsigned long': 'uint32',
  'long long': 'int64',
  'unsigned long long': 'uint64',
  float: 'float32',
  double: 'float64',
  float32: 'float32',
  float64: 'float64'
}

/** Constructs the decoder cannot read, by keyword. */
const REFUSED_TYPES: Record<string, string> = {
  union: 'union',
  map: 'map',
  fixed: 'fixed-point (fixed)',
  any: 'any',
  bitset: 'bitset',
  bitmask: 'bitmask',
  valuetype: 'valuetype',
  interface: 'interface',
  exception: 'exception',
  native: 'native',
  Object: 'Object',
  ValueBase: 'ValueBase'
}

const join = (path: string[]) => path.join('/')

class Parser {
  private p = 0
  private scope: string[] = []
  readonly structs = new Map<string, StructDecl>()
  readonly typedefs = new Map<string, TypedefDecl>()
  readonly enums = new Map<string, string[]>()
  readonly consts = new Map<string, { type: string; value: Value }>()
  /** Types declared with a construct the decoder cannot read: path → reason. */
  readonly refused = new Map<string, string>()

  constructor(private readonly toks: Tok[]) {}

  private get t(): Tok {
    return this.toks[this.p]
  }
  private atEnd(): boolean {
    return this.t.k === 'eof'
  }
  private fail(msg: string): never {
    throw new IdlError(`line ${this.t.line}: ${msg} (at "${this.t.v || 'end of text'}")`)
  }
  private is(v: string): boolean {
    return (this.t.k === 'p' || this.t.k === 'id') && this.t.v === v
  }
  private eat(v: string): boolean {
    if (!this.is(v)) return false
    this.p++
    return true
  }
  private expect(v: string): void {
    if (!this.eat(v)) this.fail(`expected "${v}"`)
  }
  private ident(): string {
    if (this.t.k !== 'id') this.fail('expected a name')
    return this.toks[this.p++].v
  }

  parse(): void {
    while (this.t.k !== 'eof') this.definition()
  }

  /** Annotations before a definition or member: returns their names (lower case) and @default values. */
  private annotations(): { names: Set<string>; def?: string; extensibility?: string } {
    const names = new Set<string>()
    let def: string | undefined
    let extensibility: string | undefined
    while (this.is('@')) {
      this.p++
      let name = this.ident()
      while (this.eat('::')) name = this.ident()
      const lower = name.toLowerCase()
      names.add(lower)
      if (this.is('(')) {
        const start = this.p
        this.skipBalanced('(', ')')
        const inner = this.toks.slice(start + 1, this.p - 1)
        if (lower === 'default') {
          // @default (value=1.5) or @default(1.5)
          const at = inner.findIndex((x) => x.v === '=')
          def = inner
            .slice(at + 1)
            .map((x) => (x.k === 'str' ? JSON.stringify(x.v) : x.v))
            .join('')
        } else if (lower === 'extensibility') extensibility = inner.map((x) => x.v).join('').toLowerCase()
      }
    }
    return { names, def, extensibility }
  }

  private skipBalanced(open: string, close: string): void {
    let depth = 0
    do {
      if (this.t.k === 'eof') this.fail(`unbalanced "${open}"`)
      if (this.is(open)) depth++
      else if (this.is(close)) depth--
      this.p++
    } while (depth > 0)
  }

  /** Skips a declaration the decoder refuses (up to its ";", braces included) and records its name. */
  private refuse(kind: string): void {
    this.p++ // the keyword
    const name = this.t.k === 'id' ? this.t.v : ''
    while (this.t.k !== 'eof' && !this.is(';')) {
      if (this.is('{')) this.skipBalanced('{', '}')
      else this.p++
    }
    this.eat(';')
    if (name) this.refused.set(join([...this.scope, name]), kind)
  }

  private definition(): void {
    const ann = this.annotations()
    if (this.eat(';')) return
    if (this.t.k !== 'id') this.fail('expected a definition')
    const kw = this.t.v
    switch (kw) {
      case 'module': {
        this.p++
        const name = this.ident()
        this.expect('{')
        this.scope.push(name)
        while (!this.is('}')) {
          if (this.atEnd()) this.fail('module not closed')
          this.definition()
        }
        this.scope.pop()
        this.expect('}')
        this.eat(';')
        return
      }
      case 'struct':
        return this.struct(ann)
      case 'const':
        return this.constant()
      case 'typedef':
        return this.typedef()
      case 'enum':
        return this.enumeration()
    }
    if (kw in REFUSED_TYPES) return this.refuse(REFUSED_TYPES[kw])
    this.fail(`unsupported IDL construct "${kw}"`)
  }

  private struct(ann: { names: Set<string>; extensibility?: string }): void {
    this.p++
    const name = this.ident()
    const path = [...this.scope, name]
    if (this.eat(';')) return // forward declaration
    const decl: StructDecl = { path, members: [] }
    if (ann.names.has('mutable') || ann.extensibility === 'mutable') decl.unsupported = '@mutable (XCDR2 parameter list)'
    if (this.eat(':')) {
      decl.unsupported ??= 'struct inheritance'
      while (!this.is('{') && this.t.k !== 'eof') this.p++
    }
    this.expect('{')
    while (!this.eat('}')) {
      if (this.t.k === 'eof') this.fail(`struct ${name} not closed`)
      const ma = this.annotations()
      if (this.eat(';')) continue
      const spec = this.typeSpec()
      do {
        const m: Member = { name: this.ident(), spec, dims: this.dims(), def: ma.def }
        if (ma.names.has('optional')) m.unsupported = '@optional member'
        if (ma.names.has('external')) m.unsupported = '@external member'
        decl.members.push(m)
      } while (this.eat(','))
      this.expect(';')
    }
    this.eat(';')
    this.structs.set(join(path), decl)
  }

  private dims(): number[] {
    const out: number[] = []
    while (this.eat('[')) {
      const v = this.expr()
      this.expect(']')
      const n = Number(v)
      if (!Number.isInteger(n) || n < 0) this.fail(`array size ${String(v)} is not a non-negative integer`)
      out.push(n)
    }
    return out
  }

  private typeSpec(): Spec {
    if (this.t.k !== 'id' && !this.is('::')) this.fail('expected a type')
    const w = this.t.v
    if (w === 'sequence') {
      this.p++
      this.expect('<')
      const elem = this.typeSpec()
      let bound = 0
      if (this.eat(',')) bound = Number(this.addExpr())
      this.closeAngle()
      return { t: 'seq', elem, bound }
    }
    if (w === 'string' || w === 'wstring') {
      this.p++
      if (this.eat('<')) {
        this.addExpr()
        this.closeAngle()
      }
      return { t: 'string', wide: w === 'wstring' }
    }
    if (w === 'unsigned') {
      this.p++
      const a = this.ident()
      const b = a === 'long' && this.is('long') ? (this.p++, ' long') : ''
      const name = `unsigned ${a}${b}`
      if (!(name in PRIMS)) this.fail(`unknown type "${name}"`)
      return { t: 'prim', name: PRIMS[name] }
    }
    if (w === 'long') {
      this.p++
      if (this.eat('double')) return { t: 'bad', why: 'long double' }
      if (this.eat('long')) return { t: 'prim', name: 'int64' }
      return { t: 'prim', name: 'int32' }
    }
    if (w in PRIMS) {
      this.p++
      return { t: 'prim', name: PRIMS[w] }
    }
    if (w === 'map' || w === 'fixed') {
      this.p++
      if (this.is('<')) this.skipAngles()
      return { t: 'bad', why: REFUSED_TYPES[w] }
    }
    if (w === 'any' || w === 'Object' || w === 'ValueBase') {
      this.p++
      return { t: 'bad', why: REFUSED_TYPES[w] }
    }
    return { t: 'ref', name: this.scopedName(), scope: [...this.scope] }
  }

  /** ">" — or the first half of ">>" closing two brackets (sequence<sequence<int32, 2>>). */
  private closeAngle(): void {
    if (this.is('>>')) {
      this.toks[this.p] = { ...this.t, v: '>' }
      return
    }
    this.expect('>')
  }

  private skipAngles(): void {
    let depth = 0
    do {
      if (this.t.k === 'eof') this.fail('unbalanced "<"')
      if (this.is('<')) depth++
      else if (this.is('>')) depth--
      else if (this.is('>>')) depth -= 2
      this.p++
    } while (depth > 0)
  }

  /** a::b::C or ::a::C, joined with "/" (a leading "/" for absolute names). */
  private scopedName(): string {
    let s = this.eat('::') ? '/' : ''
    s += this.ident()
    while (this.eat('::')) s += `/${this.ident()}`
    return s
  }

  private constant(): void {
    this.p++
    const spec = this.typeSpec()
    const name = this.ident()
    this.expect('=')
    const value = this.expr()
    this.expect(';')
    const type = spec.t === 'prim' ? spec.name : spec.t === 'string' ? (spec.wide ? 'wstring' : 'string') : spec.t === 'ref' ? spec.name.split('/').pop()! : 'unknown'
    this.consts.set(join([...this.scope, name]), { type, value })
  }

  private typedef(): void {
    this.p++
    const spec = this.typeSpec()
    do {
      const name = this.ident()
      this.typedefs.set(join([...this.scope, name]), { spec, dims: this.dims() })
    } while (this.eat(','))
    this.expect(';')
  }

  private enumeration(): void {
    this.p++
    const name = this.ident()
    this.expect('{')
    const items: string[] = []
    let next = 0
    while (!this.eat('}')) {
      this.annotations()
      const item = this.ident()
      items.push(item)
      // enumerators live in the enclosing scope; their values count up from 0
      this.consts.set(join([...this.scope, item]), { type: 'uint32', value: next++ })
      if (!this.eat(',') && !this.is('}')) this.fail('expected "," or "}" in an enum')
    }
    this.eat(';')
    this.enums.set(join([...this.scope, name]), items)
  }

  // constant expressions: | ^ & << >> + - * / % unary - + ~, literals, names of constants, ( )
  private expr(): Value {
    let v = this.xorExpr()
    while (this.eat('|')) v = int(v) | int(this.xorExpr())
    return v
  }
  private xorExpr(): Value {
    let v = this.andExpr()
    while (this.eat('^')) v = int(v) ^ int(this.andExpr())
    return v
  }
  private andExpr(): Value {
    let v = this.shiftExpr()
    while (this.eat('&')) v = int(v) & int(this.shiftExpr())
    return v
  }
  private shiftExpr(): Value {
    let v = this.addExpr()
    for (;;) {
      if (this.eat('<<')) v = int(v) << int(this.addExpr())
      else if (this.eat('>>')) v = int(v) >> int(this.addExpr())
      else return v
    }
  }
  private addExpr(): Value {
    let v = this.mulExpr()
    for (;;) {
      if (this.eat('+')) v = typeof v === 'string' ? v + String(this.mulExpr()) : num(v) + num(this.mulExpr())
      else if (this.eat('-')) v = num(v) - num(this.mulExpr())
      else return v
    }
  }
  private mulExpr(): Value {
    let v = this.unary()
    for (;;) {
      if (this.eat('*')) v = num(v) * num(this.unary())
      else if (this.eat('/')) {
        const d = num(this.unary())
        const a = num(v)
        v = Number.isInteger(a) && Number.isInteger(d) ? Math.trunc(a / d) : a / d
      } else if (this.eat('%')) v = num(v) % num(this.unary())
      else return v
    }
  }
  private unary(): Value {
    if (this.eat('-')) return -num(this.unary())
    if (this.eat('+')) return num(this.unary())
    if (this.eat('~')) return ~int(this.unary())
    return this.primary()
  }
  private primary(): Value {
    const t = this.t
    if (this.eat('(')) {
      const v = this.expr()
      this.expect(')')
      return v
    }
    if (t.k === 'num') {
      this.p++
      return /^0[xX]/.test(t.v) ? parseInt(t.v, 16) : Number(t.v)
    }
    if (t.k === 'str' || t.k === 'chr') {
      this.p++
      // adjacent string literals concatenate
      let s = t.v
      while (this.t.k === 'str') s += this.toks[this.p++].v
      return s
    }
    if (t.k === 'id' && (t.v === 'TRUE' || t.v === 'FALSE' || t.v === 'true' || t.v === 'false')) {
      this.p++
      return t.v.toLowerCase() === 'true'
    }
    if (t.k === 'id' || this.is('::')) {
      const name = this.scopedName()
      const hit = lookup(name, this.scope, (k) => this.consts.has(k))
      if (!hit) this.fail(`unknown constant ${name.replace(/\//g, '::')}`)
      return this.consts.get(hit)!.value
    }
    this.fail('expected a value')
  }
}

const num = (v: Value): number => Number(v)
const int = (v: Value): number => Math.trunc(num(v))

/** Resolves a (relative or absolute) scoped name from `scope` outwards; returns the full path or ''. */
function lookup(name: string, scope: string[], has: (k: string) => boolean): string {
  if (name.startsWith('/')) return has(name.slice(1)) ? name.slice(1) : ''
  for (let i = scope.length; i >= 0; i--) {
    const k = join([...scope.slice(0, i), name])
    if (has(k)) return k
  }
  return ''
}

/** Removes the "=====" separator lines and their "IDL: …" heads; MSG sections are returned apart. */
function idlText(text: string): { idl: string; msg: { name: string; body: string }[] } {
  const parts: string[] = []
  const msg: { name: string; body: string }[] = []
  for (const s of splitSections(text)) {
    if (s.kind === 'MSG') msg.push({ name: s.name, body: s.body })
    else parts.push(s.body)
  }
  return { idl: parts.join('\n'), msg }
}

/** A value of a constant as the .msg form writes it (strings without quotes). */
const constText = (v: Value): string => (typeof v === 'boolean' ? (v ? 'true' : 'false') : String(v))

/** Parses IDL text into the registry of `rootType`. Types the text lacks come from `MSG:` sections in the
 *  same text, then (`useBuiltins`) the built-in ROS 2 definitions. Throws IdlError when the text cannot be
 *  parsed; a type the decoder cannot read sets `registry.unsupported` instead. */
export function buildIdlRegistry(rootType: string, text: string, useBuiltins = true): MsgRegistry {
  const root = typeKey(rootType)
  const reg = new MsgRegistry(root, true)
  const { idl, msg } = idlText(text)
  const parser = new Parser(tokenize(idl))
  parser.parse()

  // "pkg/msg/Name" paths are registry keys "pkg/Name"; constants of <Name>_Constants belong to Name
  const keyOf = (path: string) => typeKey(path)
  const consts = new Map<string, ConstDef[]>()
  for (const [path, c] of parser.consts) {
    const parts = path.split('/')
    const mod = parts.at(-2) ?? ''
    if (!mod.endsWith('_Constants')) continue
    const owner = keyOf(join([...parts.slice(0, -2), mod.slice(0, -'_Constants'.length)]))
    const list = consts.get(owner) ?? []
    list.push({ type: c.type, name: parts.at(-1)!, value: constText(c.value) })
    consts.set(owner, list)
  }

  const known = (k: string) => parser.structs.has(k) || parser.typedefs.has(k) || parser.enums.has(k) || parser.refused.has(k)
  const unsupported = new Map<string, string>() // registry key → reason
  /** Resolves a member's type through typedefs to one FieldDef shape. */
  const resolveField = (m: Member): FieldDef => {
    let spec = m.spec
    let dims = m.dims.slice()
    let scope: string[] = spec.t === 'ref' ? spec.scope : []
    const fail = (why: string): never => {
      throw new IdlError(why)
    }
    for (let guard = 0; spec.t === 'ref' && guard < 64; guard++) {
      const hit = lookup(spec.name, scope, known)
      if (!hit) {
        // not in this text: a type name for the other sources (MSG sections, built-ins)
        const path = spec.name.replace(/^\//, '')
        const full = path.includes('/') ? path : join([...scope, path])
        return mk(m, keyOf(full), true, dims)
      }
      if (parser.refused.has(hit)) fail(`${parser.refused.get(hit)} ${hit.replace(/\//g, '::')}`)
      if (parser.enums.has(hit)) {
        spec = { t: 'prim', name: 'uint32' }
        break
      }
      const td = parser.typedefs.get(hit)
      if (td) {
        // T name[a] with typedef U[b] → dims a then b (flattened all the same)
        dims = [...dims, ...td.dims]
        spec = td.spec
        scope = hit.split('/').slice(0, -1)
        if (spec.t === 'ref') scope = spec.scope
        continue
      }
      // a struct
      return mk(m, keyOf(hit), true, dims)
    }
    if (spec.t === 'bad') fail(spec.why)
    if (spec.t === 'seq') {
      if (dims.length) fail(`an array of sequences (${m.name})`)
      const elem = flatElem(spec.elem, scope)
      const f: FieldDef = { name: m.name, type: elem.type, complex: elem.complex, array: 'var', length: 0 }
      if (m.def != null) f.default = m.def
      return f
    }
    if (spec.t === 'string') return mk(m, spec.wide ? 'wstring' : 'string', false, dims)
    if (spec.t === 'prim') return mk(m, spec.name, false, dims)
    return fail(`cannot resolve the type of ${m.name}`)

    function flatElem(e: Spec, sc: string[]): { type: string; complex: boolean } {
      let s = e
      let scope2 = s.t === 'ref' ? s.scope : sc
      for (let guard = 0; s.t === 'ref' && guard < 64; guard++) {
        const hit = lookup(s.name, scope2, known)
        if (!hit) {
          const path = s.name.replace(/^\//, '')
          return { type: keyOf(path.includes('/') ? path : join([...scope2, path])), complex: true }
        }
        if (parser.refused.has(hit)) fail(`${parser.refused.get(hit)} ${hit.replace(/\//g, '::')}`)
        if (parser.enums.has(hit)) return { type: 'uint32', complex: false }
        const td = parser.typedefs.get(hit)
        if (td) {
          if (td.dims.length) fail(`a sequence of arrays (${m.name})`)
          s = td.spec
          scope2 = s.t === 'ref' ? s.scope : hit.split('/').slice(0, -1)
          continue
        }
        return { type: keyOf(hit), complex: true }
      }
      if (s.t === 'bad') fail(s.why)
      if (s.t === 'seq') fail(`a sequence of sequences (${m.name})`)
      if (s.t === 'string') return { type: s.wide ? 'wstring' : 'string', complex: false }
      if (s.t === 'prim') return { type: s.name, complex: false }
      return fail(`cannot resolve the element type of ${m.name}`)
    }
  }
  function mk(m: Member, type: string, complex: boolean, dims: number[]): FieldDef {
    const f: FieldDef = { name: m.name, type, complex, array: dims.length ? 'fixed' : 'none', length: dims.length ? dims.reduce((a, b) => a * b, 1) : 0 }
    if (m.def != null) f.default = m.def
    return f
  }

  const pending: string[] = []
  for (const [path, s] of parser.structs) {
    const key = keyOf(path)
    if (reg.defs.has(key)) continue
    const def: MsgDef = { name: key, fields: [], constants: consts.get(key) ?? [] }
    try {
      if (s.unsupported) throw new IdlError(s.unsupported)
      for (const m of s.members) {
        if (m.unsupported) throw new IdlError(m.unsupported)
        def.fields.push(resolveField(m))
      }
    } catch (e) {
      if (!(e instanceof IdlError)) throw e
      unsupported.set(key, e.message)
    }
    reg.defs.set(key, def)
    pending.push(key)
  }
  // refused declarations used directly as a type name (a union referenced by name …)
  for (const [path, why] of parser.refused) if (!reg.defs.has(keyOf(path))) unsupported.set(keyOf(path), why)

  // walk from the root: what is used, what is missing, what is refused
  const missingNames: string[] = []
  const queue = [root]
  const seen = new Set<string>()
  while (queue.length) {
    const name = queue.pop()!
    if (seen.has(name)) continue
    seen.add(name)
    const why = unsupported.get(name)
    if (why) {
      reg.unsupported ||= `${why} (${name})`
      continue
    }
    const def = reg.defs.get(name)
    if (!def) {
      missingNames.push(name)
      continue
    }
    for (const f of def.fields) if (f.complex) queue.push(f.type)
  }
  // fill the gaps from MSG sections of the same text, then the built-in set
  const sep = '\n' + '='.repeat(80) + '\n'
  for (const name of missingNames) {
    if (reg.defs.has(name)) continue
    const own = msg.find((s) => typeKey(s.name) === name)
    const text = own ? [own.body, ...msg.filter((s) => s !== own).map((s) => `${sep}MSG: ${s.name}\n${s.body}`)].join('') : null
    const sub = buildRegistry(name, text, true, useBuiltins)
    for (const [k, d] of sub.defs) if (!reg.defs.has(k)) reg.defs.set(k, d)
    for (const k of sub.missing) reg.missing.add(k)
  }
  if (!reg.defs.has(root) && !reg.unsupported) reg.missing.add(root)
  return reg
}

/** The registry for a topic whose schema is ROS 2 IDL: the parsed IDL when the decoder can read it;
 *  otherwise built-in definitions (when `useBuiltins` and the type is known) and the reason. */
export function idlRegistry(rootType: string, text: string, useBuiltins = true): { reg: MsgRegistry; source: 'file' | 'builtin' | 'none'; problem: string } {
  let reg: MsgRegistry | null = null
  let problem = ''
  try {
    reg = buildIdlRegistry(rootType, text, useBuiltins)
    if (reg.complete) return { reg, source: 'file', problem: '' }
    problem = reg.unsupported || (reg.missing.size ? `missing: ${[...reg.missing].join(', ')}` : '')
  } catch (e) {
    if (!(e instanceof IdlError)) throw e
    problem = e.message
  }
  if (useBuiltins) {
    const b = buildRegistry(rootType, null, true, true)
    if (b.complete) return { reg: b, source: 'builtin', problem }
  }
  const out = reg ?? new MsgRegistry(typeKey(rootType), true)
  out.unsupported ||= problem || 'IDL'
  return { reg: out, source: 'none', problem }
}

/** One overview note for the topics whose IDL schema could not be used. */
export function idlNote(problems: { topic: string; problem: string; source: 'file' | 'builtin' | 'none' }[]): Note | null {
  if (!problems.length) return null
  const list = problems.slice(0, 6)
  const more = problems.length - list.length
  const ko = list.map((p) => `${p.topic} (${p.problem}) → ${p.source === 'builtin' ? '내장 정의 사용' : '바이트로 표시'}`).join('; ')
  const en = list.map((p) => `${p.topic} (${p.problem}) → ${p.source === 'builtin' ? 'built-in definition used' : 'shown as bytes'}`).join('; ')
  return {
    ko: `ROS 2 IDL 스키마 일부를 읽지 못했습니다: ${ko}${more > 0 ? ` 외 ${more}개` : ''}. 공용체(union), @mutable, @optional, long double 같은 구조는 지원하지 않습니다.`,
    en: `Some ROS 2 IDL schemas could not be used: ${en}${more > 0 ? ` and ${more} more` : ''}. Unions, @mutable, @optional and long double are not supported.`
  }
}
