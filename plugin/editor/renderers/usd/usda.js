// OpenUSD text layers (.usda, and .usd files in text form): a recursive-descent reader for the Sdf text
// format. It returns the same shape as the crate reader (crate.js) and three.js's USD parsers:
//   { specsByPath: { [path]: { specType, fields } } }
// with prims at '/A/B', properties at '/A/B.attr', variants at '/A/B/{set=name}' (three.js's convention).
// Values are plain numbers, strings, flat number arrays (typed arrays for numeric array attributes) and
// objects for dictionaries; list-edited metadata (apiSchemas, references, payload, inherits, variantSets,
// subLayers) keeps its list operation: { explicit, prepended, appended, added, deleted, ordered }.
// Plain JavaScript (no transpile step): the parse worker (usd/worker.js) imports it too.

/** Spec types, as in the crate format (and three.js's USDComposer). */
export const SpecType = { Attribute: 1, Connection: 2, Prim: 6, PseudoRoot: 7, Relationship: 8, Variant: 10, VariantSet: 11 }

const MAX_DEPTH = 200

export class UsdaError extends Error {
  constructor(message, line) {
    super(line ? `${message} (line ${line})` : message)
    this.name = 'UsdaError'
    this.line = line
  }
}

const LIST_OPS = new Set(['add', 'append', 'prepend', 'delete', 'reorder'])
const OP_KEY = { undefined: 'explicit', add: 'added', append: 'appended', prepend: 'prepended', delete: 'deleted', reorder: 'ordered' }
const SPECIFIER = { def: 0, over: 1, class: 2 }

/** True for a text layer (`#usda` header, maybe after a byte-order mark or blank lines). */
export function isUsdaText(bytes) {
  let i = 0
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) i = 3
  while (i < bytes.length && i < 64 && (bytes[i] === 0x20 || bytes[i] === 0x0a || bytes[i] === 0x0d || bytes[i] === 0x09)) i++
  return bytes[i] === 0x23 && String.fromCharCode(...bytes.subarray(i + 1, i + 5)) === 'usda'
}

/** Parses a USDA document. Throws UsdaError for text it cannot read. */
export function parseUsda(text) {
  return new Reader(text).layer()
}

class Reader {
  constructor(text) {
    this.s = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
    this.i = 0
    this.depth = 0
    this.specs = Object.create(null)
  }

  // ------------------------------------------------------------------ errors and scanning
  line() {
    let n = 1
    for (let k = 0; k < this.i && k < this.s.length; k++) if (this.s.charCodeAt(k) === 10) n++
    return n
  }
  fail(msg) {
    throw new UsdaError(msg, this.line())
  }
  /** Skips blanks, newlines and comments (# … and // … to the end of the line, /* … *\/). */
  ws() {
    const s = this.s
    for (;;) {
      const c = s.charCodeAt(this.i)
      if (c === 32 || c === 9 || c === 10 || c === 13 || c === 0xfeff) this.i++
      else if (c === 35 || (c === 47 && s.charCodeAt(this.i + 1) === 47)) {
        const e = s.indexOf('\n', this.i)
        this.i = e < 0 ? s.length : e + 1
      } else if (c === 47 && s.charCodeAt(this.i + 1) === 42) {
        const e = s.indexOf('*/', this.i + 2)
        if (e < 0) this.fail('unterminated comment')
        this.i = e + 2
      } else return
    }
  }
  /** Like ws() but stops at a newline (statement ends). Returns true if a newline or ';' was passed. */
  wsLine() {
    const s = this.s
    for (;;) {
      const c = s.charCodeAt(this.i)
      if (c === 32 || c === 9 || c === 13) this.i++
      else if (c === 35 || (c === 47 && s.charCodeAt(this.i + 1) === 47)) {
        const e = s.indexOf('\n', this.i)
        this.i = e < 0 ? s.length : e
      } else if (c === 47 && s.charCodeAt(this.i + 1) === 42) {
        const e = s.indexOf('*/', this.i + 2)
        if (e < 0) this.fail('unterminated comment')
        this.i = e + 2
      } else return
    }
  }
  peek() {
    this.ws()
    return this.s[this.i]
  }
  eat(ch) {
    if (this.peek() === ch) {
      this.i++
      return true
    }
    return false
  }
  expect(ch) {
    if (!this.eat(ch)) this.fail(`expected '${ch}' but found ${this.near()}`)
  }
  near() {
    if (this.i >= this.s.length) return 'the end of the file'
    return `'${this.s.slice(this.i, this.i + 12).split('\n')[0]}'`
  }
  atEnd() {
    this.ws()
    return this.i >= this.s.length
  }
  /** An identifier: letters, digits, '_' and namespace ':' (xformOp:translate, physics:body0). */
  name() {
    this.ws()
    const s = this.s
    const start = this.i
    let c = s.charCodeAt(this.i)
    if (!((c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95)) return null
    do {
      this.i++
      c = s.charCodeAt(this.i)
    } while ((c >= 65 && c <= 90) || (c >= 97 && c <= 122) || (c >= 48 && c <= 57) || c === 95 || c === 58 || c === 45)
    return s.slice(start, this.i)
  }
  /** Looks at the next identifier without consuming it. */
  peekName() {
    const save = this.i
    const n = this.name()
    this.i = save
    return n
  }
  string() {
    this.ws()
    const s = this.s
    const q = s[this.i]
    if (q !== '"' && q !== "'") this.fail(`expected a string but found ${this.near()}`)
    if (s.startsWith(q + q + q, this.i)) {
      const e = s.indexOf(q + q + q, this.i + 3)
      if (e < 0) this.fail('unterminated string')
      const out = s.slice(this.i + 3, e)
      this.i = e + 3
      return unescape(out)
    }
    let k = this.i + 1
    for (;;) {
      const c = s.charCodeAt(k)
      if (Number.isNaN(c) || c === 10) this.fail('unterminated string')
      if (c === 92) k += 2
      else if (s[k] === q) break
      else k++
    }
    const out = s.slice(this.i + 1, k)
    this.i = k + 1
    return out.includes('\\') ? unescape(out) : out
  }
  asset() {
    const s = this.s
    if (s.startsWith('@@@', this.i)) {
      const e = s.indexOf('@@@', this.i + 3)
      if (e < 0) this.fail('unterminated asset path')
      const out = s.slice(this.i + 3, e)
      this.i = e + 3
      return out
    }
    const e = s.indexOf('@', this.i + 1)
    const nl = s.indexOf('\n', this.i + 1)
    if (e < 0 || (nl >= 0 && nl < e)) this.fail('unterminated asset path')
    const out = s.slice(this.i + 1, e)
    this.i = e + 1
    return out
  }
  path() {
    this.ws()
    const s = this.s
    if (s[this.i] !== '<') this.fail(`expected a path but found ${this.near()}`)
    const e = s.indexOf('>', this.i + 1)
    const nl = s.indexOf('\n', this.i + 1)
    if (e < 0 || (nl >= 0 && nl < e)) this.fail('unterminated path')
    const out = s.slice(this.i + 1, e)
    this.i = e + 1
    return out
  }
  number() {
    const s = this.s
    const start = this.i
    let k = this.i
    if (s[k] === '-' || s[k] === '+') k++
    if (s.startsWith('inf', k)) {
      this.i = k + 3
      return s[start] === '-' ? -Infinity : Infinity
    }
    if (s.startsWith('nan', k)) {
      this.i = k + 3
      return NaN
    }
    for (;;) {
      const c = s.charCodeAt(k)
      if ((c >= 48 && c <= 57) || c === 46 || c === 101 || c === 69 || ((c === 45 || c === 43) && (s[k - 1] === 'e' || s[k - 1] === 'E'))) k++
      else break
    }
    const v = Number(s.slice(start, k))
    if (k === start || Number.isNaN(v)) this.fail(`expected a number but found ${this.near()}`)
    this.i = k
    return v
  }

  // ------------------------------------------------------------------ values
  /** A generic value: numbers, strings, tokens, asset paths (with an optional target path and layer
   *  offset: a reference), paths, tuples, lists and dictionaries. */
  value() {
    this.ws()
    const c = this.s[this.i]
    if (c === undefined) this.fail('unexpected end of file')
    if (c === '"' || c === "'") return this.string()
    if (c === '@') return this.reference()
    if (c === '<') {
      const p = this.path()
      return { path: p }
    }
    if (c === '(') return this.seq('(', ')')
    if (c === '[') return this.seq('[', ']')
    if (c === '{') return this.dictionary()
    if (c === '-' || c === '+' || c === '.' || (c >= '0' && c <= '9')) return this.number()
    const n = this.name()
    if (n === null) this.fail(`unexpected ${this.near()}`)
    if (n === 'None') return null
    if (n === 'true') return true
    if (n === 'false') return false
    if (n === 'inf') return Infinity
    if (n === 'nan') return NaN
    return n
  }
  seq(open, close) {
    if (++this.depth > MAX_DEPTH) this.fail('values nested too deeply')
    this.expect(open)
    const out = []
    for (;;) {
      if (this.eat(close)) break
      out.push(this.value())
      if (this.eat(',')) continue
      this.expect(close)
      break
    }
    this.depth--
    return out
  }
  /** `@asset@</Prim> (offset = 1; scale = 2)` or `</Prim>` (internal reference). */
  reference() {
    const assetPath = this.asset()
    const ref = { assetPath }
    const save = this.i
    this.wsLine()
    if (this.s[this.i] === '<') ref.primPath = this.path()
    else this.i = save
    const save2 = this.i
    this.wsLine()
    if (this.s[this.i] === '(') {
      // a layer offset or reference metadata: `( offset = 10; scale = 2 )`, `( customData = {...} )`
      const k = this.i
      this.i++
      const key = this.peekName()
      if (key && /^\s*[A-Za-z_][\w:]*\s*=/.test(this.s.slice(this.i, this.i + 80))) {
        this.i = k
        Object.assign(ref, this.metadata(null))
      } else this.i = save2
    } else this.i = save2
    return ref
  }
  /** `{ type key = value … }` (typed dictionary entries, as in customData) or `{ "key": value }` maps. */
  dictionary() {
    if (++this.depth > MAX_DEPTH) this.fail('values nested too deeply')
    this.expect('{')
    const out = {}
    for (;;) {
      this.ws()
      if (this.eat('}')) break
      if (this.eat(';') || this.eat(',')) continue
      const c = this.s[this.i]
      if (c === '"' || c === "'") {
        // `"key": value` (variant selections written as a map) or `"key" = value`
        const key = this.string()
        if (!this.eat(':')) this.expect('=')
        out[key] = this.value()
        continue
      }
      let type = this.name()
      if (type === null) this.fail(`expected a dictionary entry but found ${this.near()}`)
      if (this.s.startsWith('[]', this.i)) {
        this.i += 2
        type += '[]'
      }
      this.ws()
      const key = this.s[this.i] === '"' || this.s[this.i] === "'" ? this.string() : this.name()
      if (key === null) this.fail(`expected a key but found ${this.near()}`)
      this.expect('=')
      out[key] = type === 'dictionary' ? this.dictionary() : typedValue(type, this.value())
    }
    this.depth--
    return out
  }
  /** `{ 0: value, 10.5: value }` */
  timeSamples(type) {
    this.expect('{')
    const times = []
    const values = []
    for (;;) {
      this.ws()
      if (this.eat('}')) break
      if (this.eat(',')) continue
      const t = this.number()
      this.expect(':')
      times.push(t)
      values.push(this.attrValue(type))
      this.eat(',')
    }
    const order = times.map((t, k) => k).sort((a, b) => times[a] - times[b])
    return { times: order.map((k) => times[k]), values: order.map((k) => values[k]) }
  }
  /** Skips a balanced `{ … }` (spline data and anything else this reader does not use). */
  skipBraces() {
    this.expect('{')
    let d = 1
    while (d > 0) {
      const c = this.s[this.i++]
      if (c === undefined) this.fail('unbalanced braces')
      if (c === '{') d++
      else if (c === '}') d--
      else if (c === '"' || c === "'") {
        this.i--
        this.string()
      }
    }
  }
  /** The value of an attribute of `type` (e.g. `point3f[]`, `matrix4d`, `token`). */
  attrValue(type) {
    this.ws()
    const isArray = type.endsWith('[]')
    const base = isArray ? type.slice(0, -2) : type
    if (isArray && this.s[this.i] === '[' && NUMERIC.test(base)) return this.numericArray(base)
    return typedValue(type, this.value())
  }
  /** A numeric array, read without building nested arrays: `[(1, 2, 3), (4, 5, 6)]` → Float32Array [1..6]. */
  numericArray(base) {
    this.expect('[')
    const s = this.s
    const out = []
    for (;;) {
      const c = s.charCodeAt(this.i)
      if (c === 93) {
        this.i++
        break
      }
      if (c === 32 || c === 9 || c === 10 || c === 13 || c === 44 || c === 40 || c === 41) {
        this.i++
        continue
      }
      if (c === 35) {
        this.ws()
        continue
      }
      if (Number.isNaN(c)) this.fail('unterminated array')
      out.push(this.number())
    }
    if (/^quat/.test(base)) wxyzToXyzw(out)
    if (/^(int|uint|uchar)/.test(base)) return Int32Array.from(out)
    if (/^bool/.test(base)) return out.map((v) => v !== 0)
    if (/(d|double)$|^double|^matrix|^timecode/.test(base)) return Float64Array.from(out)
    return Float32Array.from(out)
  }

  // ------------------------------------------------------------------ metadata
  /** `( key = value \n prepend key = value \n "comment" )`. `target` receives the fields; returns them. */
  metadata(target) {
    const out = target ?? {}
    this.expect('(')
    if (++this.depth > MAX_DEPTH) this.fail('metadata nested too deeply')
    for (;;) {
      this.ws()
      if (this.eat(')')) break
      if (this.eat(';')) continue
      const c = this.s[this.i]
      if (c === '"' || c === "'") {
        out.comment = this.string()
        continue
      }
      let op = this.name()
      if (op === null) this.fail(`expected metadata but found ${this.near()}`)
      let key = op
      if (LIST_OPS.has(op) && this.peekName() !== null) key = this.name()
      else op = undefined
      this.expect('=')
      this.metaEntry(out, key, op)
    }
    this.depth--
    return out
  }
  metaEntry(out, key, op) {
    let v
    switch (key) {
      case 'doc':
        out.documentation = this.value()
        return
      case 'customData':
      case 'customLayerData':
      case 'assetInfo':
      case 'sdrMetadata':
      case 'clips':
        v = this.peek() === '{' ? this.dictionary() : this.value()
        out[key] = v
        return
      case 'variants': {
        const d = this.dictionary()
        out.variantSelection = d
        return
      }
      case 'references':
      case 'payload':
      case 'inherits':
      case 'specializes':
      case 'apiSchemas':
      case 'variantSets':
      case 'subLayers':
      case 'connectionPaths':
      case 'targetPaths': {
        v = this.value()
        const items = v === null ? [] : Array.isArray(v) ? v : [v]
        const name = key === 'variantSets' ? 'variantSetNames' : key
        const lo = out[name] && typeof out[name] === 'object' && !Array.isArray(out[name]) && out[name].listOp ? out[name] : { listOp: true }
        lo[OP_KEY[op]] = items.map((x) => (x && typeof x === 'object' && 'path' in x && !('assetPath' in x) ? (key === 'references' || key === 'payload' ? { assetPath: '', primPath: x.path } : x.path) : x))
        if (key === 'subLayers') {
          out.subLayers = lo.explicit ?? lo.prepended ?? []
          out.subLayers = out.subLayers.map((r) => (typeof r === 'object' ? r.assetPath : String(r)))
          return
        }
        out[name] = lo
        return
      }
      default:
        v = this.value()
        out[key] = v
    }
  }

  // ------------------------------------------------------------------ layer and prims
  layer() {
    const s = this.s
    const m = /^\s*#usda\s+([\d.]+)/.exec(s.slice(0, 200))
    if (!m) throw new UsdaError('not a USDA layer: the #usda header is missing', 1)
    this.version = m[1]
    this.i = s.indexOf('\n') < 0 ? s.length : s.indexOf('\n') + 1
    const root = { specType: SpecType.PseudoRoot, fields: {} }
    this.specs['/'] = root
    this.ws()
    if (s[this.i] === '(') this.metadata(root.fields)
    const children = []
    while (!this.atEnd()) {
      const kw = this.name()
      if (kw === 'reorder') {
        this.name()
        this.expect('=')
        this.value()
        continue
      }
      if (!(kw in SPECIFIER)) this.fail(`expected def, over or class but found ${kw ? `'${kw}'` : this.near()}`)
      children.push(this.prim(kw, ''))
    }
    if (children.length) root.fields.primChildren = children
    return { specsByPath: this.specs, version: this.version }
  }
  /** After the specifier: `[Type] "name" [( meta )] { body }`. Returns the prim name. */
  prim(specifier, parent) {
    if (++this.depth > MAX_DEPTH) this.fail('prims nested too deeply')
    this.ws()
    let typeName = ''
    if (this.s[this.i] !== '"' && this.s[this.i] !== "'") {
      typeName = this.name() ?? this.fail(`expected a prim type or name but found ${this.near()}`)
    }
    const name = this.string()
    if (!name || /[/.{}<>[\]]/.test(name)) this.fail(`invalid prim name "${name}"`)
    const path = `${parent}/${name}`
    const fields = { specifier: SPECIFIER[specifier] }
    if (typeName) fields.typeName = typeName
    if (this.peek() === '(') this.metadata(fields)
    const spec = this.specs[path] ?? { specType: SpecType.Prim, fields: {} }
    Object.assign(spec.fields, fields)
    this.specs[path] = spec
    this.expect('{')
    this.body(path, spec)
    this.depth--
    return name
  }
  /** Prim contents up to the closing '}': child prims, properties, variant sets. */
  body(path, spec) {
    const children = spec.fields.primChildren ?? []
    const props = spec.fields.properties ?? []
    for (;;) {
      this.ws()
      if (this.eat('}')) break
      if (this.i >= this.s.length) this.fail(`'}' missing at the end of ${path}`)
      if (this.eat(';')) continue
      const save = this.i
      const kw = this.name()
      if (kw === null) this.fail(`unexpected ${this.near()}`)
      if (kw in SPECIFIER && (this.peek() === '"' || this.peek() === "'" || (this.peekName() !== null && this.afterNameIsString()))) {
        const child = this.prim(kw, path)
        if (!children.includes(child)) children.push(child)
        continue
      }
      if (kw === 'variantSet') {
        this.variantSet(path, spec)
        continue
      }
      if (kw === 'reorder' && (this.peekName() === 'nameChildren' || this.peekName() === 'properties')) {
        this.name()
        this.expect('=')
        this.value()
        continue
      }
      this.i = save
      const prop = this.property(path)
      if (prop && !props.includes(prop)) props.push(prop)
    }
    if (children.length) spec.fields.primChildren = children
    if (props.length) spec.fields.properties = props
  }
  afterNameIsString() {
    const save = this.i
    this.name()
    this.ws()
    const c = this.s[this.i]
    this.i = save
    return c === '"' || c === "'"
  }
  /** `variantSet "name" = { "a" [( meta )] { body } "b" { … } }` */
  variantSet(path, spec) {
    const setName = this.string()
    this.expect('=')
    this.expect('{')
    const names = []
    const setPath = `${path}/{${setName}=}`
    for (;;) {
      this.ws()
      if (this.eat('}')) break
      const vname = this.string()
      const vpath = `${path}/{${setName}=${vname}}`
      const vspec = this.specs[vpath] ?? { specType: SpecType.Variant, fields: {} }
      this.specs[vpath] = vspec
      if (this.peek() === '(') this.metadata(vspec.fields)
      this.expect('{')
      if (++this.depth > MAX_DEPTH) this.fail('variants nested too deeply')
      this.body(vpath, vspec)
      this.depth--
      names.push(vname)
    }
    this.specs[setPath] = { specType: SpecType.VariantSet, fields: { variantChildren: names } }
    const sets = spec.fields.variantSetChildren ?? []
    if (!sets.includes(setName)) sets.push(setName)
    spec.fields.variantSetChildren = sets
  }
  /** An attribute or relationship. Returns the property name. */
  property(primPath) {
    let op
    let custom = false
    let variability
    let w = this.name()
    if (w !== null && LIST_OPS.has(w) && this.peekName() !== null) {
      op = w
      w = this.name()
    }
    if (w === 'custom') {
      custom = true
      w = this.name()
    }
    if (w === 'uniform' || w === 'varying' || w === 'config') {
      variability = w
      w = this.name()
    }
    if (w === null) this.fail(`expected a property but found ${this.near()}`)
    if (w === 'rel') return this.relationship(primPath, op, custom)
    let type = w
    if (this.s.startsWith('[]', this.i)) {
      this.i += 2
      type += '[]'
    }
    this.ws()
    let name = this.s[this.i] === '"' ? this.string() : this.name()
    if (name === null) this.fail(`expected an attribute name but found ${this.near()}`)
    let suffix = ''
    const m = /\.(connect|timeSamples|spline|default)$/.exec(name)
    if (m) {
      suffix = m[1]
      name = name.slice(0, -m[0].length)
    } else if (this.s[this.i] === '.') {
      this.i++
      suffix = this.name() ?? ''
    }
    const path = `${primPath}.${name}`
    const spec = this.specs[path] ?? { specType: SpecType.Attribute, fields: {} }
    this.specs[path] = spec
    const f = spec.fields
    f.typeName = type
    if (custom) f.custom = true
    if (variability === 'uniform') f.variability = 1
    this.wsLine()
    if (this.s[this.i] === '=') {
      this.i++
      if (suffix === 'connect') {
        const v = this.value()
        const list = v === null ? [] : Array.isArray(v) ? v : [v]
        f.connectionPaths = list.map((x) => absPath(typeof x === 'object' && x ? x.path : String(x), primPath))
        if (op === 'delete') f.connectionPaths = []
      } else if (suffix === 'timeSamples') {
        f.timeSamples = this.timeSamples(type)
      } else if (suffix === 'spline') {
        this.skipBraces()
        f.spline = true
      } else {
        f.default = this.attrValue(type)
      }
    }
    this.wsLine()
    if (this.s[this.i] === '(') {
      const meta = this.metadata(null)
      for (const k in meta) {
        if (k === 'documentation' || k === 'interpolation' || k === 'elementSize' || k === 'customData' || k === 'displayName' || k === 'displayGroup' || k === 'hidden' || k === 'allowedTokens' || k === 'comment' || k === 'colorSpace' || k === 'renderType') f[k] = meta[k]
        else if (k === 'connectionPaths' && meta[k]?.listOp) f.connectionPaths = flatList(meta[k]).map((p) => absPath(p, primPath))
        else f[k] = meta[k]
      }
    }
    return name
  }
  relationship(primPath, op, custom) {
    this.ws()
    let name = this.name()
    if (name === null) this.fail(`expected a relationship name but found ${this.near()}`)
    if (name.endsWith('.default')) name = name.slice(0, -8)
    const path = `${primPath}.${name}`
    const spec = this.specs[path] ?? { specType: SpecType.Relationship, fields: {} }
    this.specs[path] = spec
    if (custom) spec.fields.custom = true
    this.wsLine()
    if (this.s[this.i] === '=') {
      this.i++
      const v = this.value()
      const list = v === null ? [] : Array.isArray(v) ? v : [v]
      const targets = list.map((x) => absPath(typeof x === 'object' && x ? x.path : String(x), primPath))
      spec.fields.targetPaths = op === 'delete' ? [] : targets
    }
    this.wsLine()
    if (this.s[this.i] === '(') Object.assign(spec.fields, this.metadata(null))
    return name
  }
}

const NUMERIC = /^(bool|uchar|int|int2|int3|int4|uint|int64|uint64|half|half2|half3|half4|float|float2|float3|float4|double|double2|double3|double4|timecode|point3[hfd]|normal3[hfd]|vector3[hfd]|color3[hfd]|color4[hfd]|texCoord2[hfd]|texCoord3[hfd]|quat[hfd]|matrix[234]d|frame4d)$/

function wxyzToXyzw(a) {
  for (let k = 0; k + 3 < a.length; k += 4) {
    const w = a[k]
    a[k] = a[k + 1]
    a[k + 1] = a[k + 2]
    a[k + 2] = a[k + 3]
    a[k + 3] = w
  }
}

/** Flattens a parsed value to the shape the crate reader gives for `type`. */
export function typedValue(type, v) {
  if (v === null || v === undefined) return v
  const base = type.replace(/\[\]$/, '')
  if (type.endsWith('[]')) {
    if (!Array.isArray(v)) return v
    if (/^(string|token|asset)$/.test(base)) return v.map((x) => (x && typeof x === 'object' && 'assetPath' in x ? x.assetPath : x))
    if (NUMERIC.test(base)) {
      const flat = v.flat(2)
      if (/^quat/.test(base)) wxyzToXyzw(flat)
      return flat
    }
    return v
  }
  if (Array.isArray(v)) {
    const flat = v.flat(2)
    if (/^quat/.test(base)) wxyzToXyzw(flat)
    return flat
  }
  if (base === 'asset' && typeof v === 'object' && 'assetPath' in v) return v.assetPath
  if (base === 'bool' && typeof v === 'number') return v !== 0
  return v
}

function unescape(s) {
  return s.replace(/\\(x[0-9a-fA-F]{2}|[0-7]{1,3}|.)/gs, (m, c) => {
    if (c[0] === 'x') return String.fromCharCode(parseInt(c.slice(1), 16))
    if (/^[0-7]+$/.test(c)) return String.fromCharCode(parseInt(c, 8))
    return { n: '\n', t: '\t', r: '\r', a: '\x07', b: '\b', f: '\f', v: '\v' }[c] ?? c
  })
}

/** A path made absolute against the prim it is written in (`<../B>`, `<.outputs:x>`). */
function absPath(p, primPath) {
  if (!p || p.startsWith('/')) return p
  let base = primPath.split('/').filter(Boolean)
  let rest = p
  while (rest.startsWith('../')) {
    base.pop()
    rest = rest.slice(3)
  }
  if (rest === '..') {
    base.pop()
    rest = ''
  }
  if (rest.startsWith('.')) return `/${base.join('/')}${rest}`
  if (rest.startsWith('./')) rest = rest.slice(2)
  return `/${[...base, ...(rest ? [rest] : [])].join('/')}`
}

/** The resulting items of a list operation: explicit items, or prepended + added + appended − deleted. */
export function flatList(v) {
  if (v === null || v === undefined) return []
  if (Array.isArray(v)) return v
  if (typeof v !== 'object' || !v.listOp) return [v]
  if (v.explicit) return v.explicit.slice()
  const del = new Set((v.deleted ?? []).map((x) => JSON.stringify(x)))
  const out = []
  for (const x of [...(v.prepended ?? []), ...(v.added ?? []), ...(v.appended ?? [])]) if (!del.has(JSON.stringify(x))) out.push(x)
  return out
}
