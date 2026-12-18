// Copied from File Preview (plugin/editor/renderers/ros/msgdef.ts, same author, MIT); builtinRos2Text added.
/** ROS message definitions (.msg): the concatenated form stored in ROS1 bag connections, MCAP ros1msg /
 *  ros2msg schemas and rosbag2 message_definitions — the main type's fields, then for every dependency a
 *  line of "=" and "MSG: pkg/Type" followed by its fields. Built-in ROS 2 definitions fill types a file
 *  does not carry. IDL sections ("IDL: …") are not parsed. */
import { BUILTIN_DEFS } from './builtin-defs.ts'
import { typeKey } from './model.ts'

export const PRIMITIVES = new Set([
  'bool',
  'byte',
  'char',
  'int8',
  'uint8',
  'int16',
  'uint16',
  'int32',
  'uint32',
  'int64',
  'uint64',
  'float32',
  'float64',
  'string',
  'wstring',
  'time',
  'duration',
  // IDL spellings that appear in some generated definitions
  'octet',
  'float',
  'double'
])

export interface FieldDef {
  name: string
  /** A primitive name, or a resolved complex type "pkg/Name". */
  type: string
  complex: boolean
  /** none, fixed [N], or variable ([] and [<=N]). */
  array: 'none' | 'fixed' | 'var'
  length: number
}

export interface ConstDef {
  type: string
  name: string
  value: string
}

export interface MsgDef {
  name: string
  fields: FieldDef[]
  constants: ConstDef[]
}

export class MsgRegistry {
  readonly defs = new Map<string, MsgDef>()
  /** Complex types referenced but not defined anywhere. */
  readonly missing = new Set<string>()
  constructor(
    readonly root: string,
    /** ROS 2 rules (Header = std_msgs/Header without seq; builtin_interfaces/Time). */
    readonly ros2: boolean
  ) {}
  get(name: string): MsgDef | undefined {
    return this.defs.get(name)
  }
  get rootDef(): MsgDef | undefined {
    return this.defs.get(this.root)
  }
  /** True when the root type and everything it uses is defined. */
  get complete(): boolean {
    return !!this.rootDef && this.missing.size === 0
  }
}

const SEPARATOR = /^={10,}\s*$/

/** Splits the concatenated text into [type name or '', body] sections. */
export function splitSections(text: string): { kind: 'MSG' | 'IDL' | 'main'; name: string; body: string }[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  const out: { kind: 'MSG' | 'IDL' | 'main'; name: string; body: string }[] = []
  let cur: { kind: 'MSG' | 'IDL' | 'main'; name: string; body: string[] } = { kind: 'main', name: '', body: [] }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (SEPARATOR.test(line)) {
      out.push({ kind: cur.kind, name: cur.name, body: cur.body.join('\n') })
      const head = /^\s*(MSG|IDL):\s*(\S+)/.exec(lines[i + 1] ?? '')
      cur = { kind: (head?.[1] as 'MSG' | 'IDL') ?? 'MSG', name: head?.[2] ?? '', body: [] }
      if (head) i++
      continue
    }
    cur.body.push(line)
  }
  out.push({ kind: cur.kind, name: cur.name, body: cur.body.join('\n') })
  return out
}

/** Parses one .msg body. Types are left unresolved (resolve() qualifies them). */
export function parseBody(name: string, body: string): MsgDef {
  const fields: FieldDef[] = []
  const constants: ConstDef[] = []
  for (const raw of body.split('\n')) {
    // string constants keep '#' in their value
    const sc = /^\s*(string|wstring)(?:<=\d+)?\s+([A-Za-z_]\w*)\s*=(.*)$/.exec(raw)
    if (sc) {
      constants.push({ type: sc[1], name: sc[2], value: sc[3].trim() })
      continue
    }
    const line = raw.replace(/#.*/, '').trim()
    if (!line) continue
    const c = /^(\S+)\s+([A-Za-z_]\w*)\s*=\s*(.*)$/.exec(line)
    if (c) {
      constants.push({ type: c[1], name: c[2], value: c[3].trim() })
      continue
    }
    const f = /^(\S+?)(\[(<=)?(\d*)\])?\s+([A-Za-z_]\w*)(\s+.*)?$/.exec(line)
    if (!f) continue
    let type = f[1].replace(/<=\d+$/, '') // bounded strings: string<=10
    if (type === 'octet') type = 'byte'
    else if (type === 'float') type = 'float32'
    else if (type === 'double') type = 'float64'
    const array: FieldDef['array'] = !f[2] ? 'none' : f[3] || !f[4] ? 'var' : 'fixed'
    fields.push({ name: f[5], type, complex: !PRIMITIVES.has(type), array, length: array === 'fixed' ? Number(f[4]) : 0 })
  }
  return { name, fields, constants }
}

function qualify(type: string, pkg: string, ros2: boolean): string {
  if (PRIMITIVES.has(type)) return type
  if (type === 'Header') return 'std_msgs/Header'
  if (type.includes('/')) return typeKey(type)
  if (ros2 && (type === 'Time' || type === 'Duration') && pkg === 'builtin_interfaces') return `builtin_interfaces/${type}`
  return `${pkg}/${type}`
}

/** Builds the registry for `rootType` from the concatenated definition text (null: the file has none),
 *  completing missing types from the built-in ROS 2 set when `useBuiltins`. */
export function buildRegistry(rootType: string, text: string | null, ros2: boolean, useBuiltins = ros2): MsgRegistry {
  const root = typeKey(rootType)
  const reg = new MsgRegistry(root, ros2)
  const pending: MsgDef[] = []
  for (const s of text != null ? splitSections(text) : []) {
    if (s.kind === 'IDL') continue
    const name = s.kind === 'main' ? root : typeKey(s.name)
    if (!name || reg.defs.has(name)) continue
    const def = parseBody(name, s.body)
    reg.defs.set(name, def)
    pending.push(def)
  }
  // unqualified names resolve against the section's own package; a short name defined once elsewhere also counts
  const byShort = new Map<string, string[]>()
  for (const k of reg.defs.keys()) {
    const short = k.split('/').pop()!
    byShort.set(short, [...(byShort.get(short) ?? []), k])
  }
  const resolveDef = (def: MsgDef) => {
    const pkg = def.name.includes('/') ? def.name.split('/')[0] : ''
    for (const f of def.fields) {
      if (!f.complex) continue
      let q = qualify(f.type, pkg, ros2)
      if (!reg.defs.has(q) && !f.type.includes('/')) {
        const cands = byShort.get(f.type)
        if (cands?.length === 1) q = cands[0]
      }
      f.type = q
    }
  }
  for (const d of pending) resolveDef(d)
  // fill the gaps
  const queue = [root]
  const seen = new Set<string>()
  while (queue.length) {
    const name = queue.pop()!
    if (seen.has(name)) continue
    seen.add(name)
    let def = reg.defs.get(name)
    if (!def && useBuiltins) {
      const body = BUILTIN_DEFS[name]
      if (body != null) {
        def = parseBody(name, body)
        resolveDef(def)
        reg.defs.set(name, def)
      }
    }
    if (!def) {
      reg.missing.add(name)
      continue
    }
    for (const f of def.fields) if (f.complex) queue.push(f.type)
  }
  return reg
}

/** True when the built-in set knows this type. */
export const hasBuiltin = (type: string) => typeKey(type) in BUILTIN_DEFS

/** The concatenated ros2msg text of a type from the built-in set (main type first, then every type it
 *  uses as "MSG: pkg/msg/Name" sections), or null when the set does not know all of them. This is
 *  what rosbag2 writes into MCAP schemas, so readers that know no built-ins can decode it too. */
export function builtinRos2Text(type: string): string | null {
  const reg = buildRegistry(type, null, true, true)
  if (!reg.complete) return null
  const root = typeKey(type)
  const parts = [BUILTIN_DEFS[root]]
  for (const name of reg.defs.keys()) {
    if (name === root) continue
    const [pkg, n] = name.split('/')
    parts.push(`${'='.repeat(80)}\nMSG: ${pkg}/msg/${n}\n${BUILTIN_DEFS[name]}`)
  }
  return parts.join('\n')
}
