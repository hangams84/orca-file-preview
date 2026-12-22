/** Simulink block diagrams → one model structure the diagram view draws:
 *  - .slx: an OPC zip. simulink/blockdiagram.xml holds the model (older releases also its systems
 *    inline); newer releases put each system in simulink/systems/system_<SID>.xml (<System Ref=…/>);
 *    configSet0.xml the solver settings; metadata/*.xml the release; stateflow/chart_*.xml the charts.
 *  - .mdl text: `Model { … System { Block { … } Line { … } } }` sections; a Stateflow section after it.
 *  - .mdl "MathWorks OPC Text Package" (R2012b and later can save .mdl this way): the same parts as
 *    an .slx, each after a `__MWOPC_PART_BEGIN__ <path> [BASE64]` line.
 *  Blocks keep their Position ([left, top, right, bottom]), ports and parameters; lines their source,
 *  destination, relative Points and branches. Nothing is evaluated. No DOM: unit tests run in Node. */
import { attr, child, elements, parseXml, type XElement } from '../urdf/xml.ts'

export type Rect = [number, number, number, number]
export interface SlBlock {
  /** SID in .slx; the name in .mdl. Lines refer to blocks by it. */
  key: string
  sid: string
  name: string
  type: string
  pos: Rect | null
  /** Inputs, outputs (and the special ports enable/trigger/… as a count of extra top ports). */
  ports: { in: number; out: number; special: number }
  orientation: 'right' | 'left' | 'up' | 'down'
  mirror: boolean
  showName: boolean
  params: [string, string][]
  /** Subsystem contents (resolved). */
  system?: SlSystem
  /** Stateflow chart / MATLAB Function block. */
  chart?: string
}
export interface SlEnd {
  block: string
  port: string
}
export interface SlBranch {
  points: [number, number][]
  dst?: SlEnd
  branches: SlBranch[]
}
export interface SlLine {
  src?: SlEnd
  points: [number, number][]
  dst?: SlEnd
  branches: SlBranch[]
  name?: string
}
export interface SlSystem {
  name: string
  blocks: SlBlock[]
  lines: SlLine[]
}
export interface SlChart {
  name: string
  type: string
  states: string[]
  transitions: number
  data: string[]
}
export interface SlModel {
  format: 'slx' | 'mdl' | 'mdl-package'
  kind: 'model' | 'library' | 'subsystem'
  name: string
  info: [string, string][]
  root: SlSystem
  charts: SlChart[]
  parts: string[]
  thumbnail?: Uint8Array
  notes: string[]
  blockCount: number
}

export class SimulinkError extends Error {
  constructor(
    readonly code: string,
    message: string
  ) {
    super(message)
    this.name = 'SimulinkError'
  }
}

/** Opens an OPC part by name; null when it is missing. */
export type PartReader = (name: string) => Promise<Uint8Array | null>

const SOLVER_KEYS = ['SolverType', 'Solver', 'SolverName', 'StartTime', 'StopTime', 'FixedStep', 'MaxStep', 'RelTol', 'AbsTol', 'SampleTimeConstraint']

export function parseRect(s: string | undefined): Rect | null {
  if (!s) return null
  const v = s.replace(/[[\]]/g, '').split(/[\s,;]+/).filter(Boolean).map(Number)
  return v.length >= 4 && v.slice(0, 4).every(Number.isFinite) ? [v[0], v[1], v[2], v[3]] : null
}
export function parsePoints(s: string | undefined): [number, number][] {
  if (!s) return []
  const v = s.replace(/[[\]]/g, '').split(/[\s,;]+/).filter(Boolean).map(Number)
  const out: [number, number][] = []
  for (let i = 0; i + 1 < v.length; i += 2) if (Number.isFinite(v[i]) && Number.isFinite(v[i + 1])) out.push([v[i], v[i + 1]])
  return out
}
function parsePorts(s: string | undefined): SlBlock['ports'] | null {
  if (!s) return null
  const v = s.replace(/[[\]]/g, '').split(/[\s,;]+/).filter(Boolean).map(Number)
  if (!v.length || !v.every(Number.isFinite)) return null
  return { in: v[0] ?? 0, out: v[1] ?? 0, special: v.slice(2).reduce((a, b) => a + (b > 0 ? 1 : 0), 0) }
}
/** Default ports of common blocks when the file does not list them. */
function defaultPorts(type: string): SlBlock['ports'] {
  if (type === 'Inport' || type === 'Constant' || type === 'Step' || type === 'Clock' || type === 'FromWorkspace' || type === 'Ground' || type === 'SignalGenerator' || type === 'Sin' || type === 'From') return { in: 0, out: 1, special: 0 }
  if (type === 'Outport' || type === 'Scope' || type === 'Display' || type === 'ToWorkspace' || type === 'Terminator' || type === 'Goto') return { in: 1, out: 0, special: 0 }
  if (type === 'Sum') return { in: 2, out: 1, special: 0 }
  return { in: 1, out: 1, special: 0 }
}

function finishBlock(b: Omit<SlBlock, 'ports' | 'orientation' | 'mirror' | 'showName'> & { ports?: SlBlock['ports'] | null }): SlBlock {
  const p = (k: string) => b.params.find(([n]) => n === k)?.[1]
  const o = (p('Orientation') ?? 'right').replace(/"/g, '')
  return {
    ...b,
    ports: b.ports ?? parsePorts(p('Ports')) ?? defaultPorts(b.type),
    orientation: o === 'left' || o === 'up' || o === 'down' ? o : 'right',
    mirror: p('BlockMirror') === 'on' || p('BlockMirror') === '"on"',
    showName: !/^"?off"?$/.test(p('ShowName') ?? 'on')
  }
}

/** Grows port counts to what the lines use (files list only non-default parameters). */
function fixPorts(sys: SlSystem): void {
  const by = new Map(sys.blocks.map((b) => [b.key, b]))
  const use = (e: SlEnd | undefined, out: boolean) => {
    if (!e) return
    const b = by.get(e.block)
    const n = Number(e.port)
    if (!b || !Number.isFinite(n)) return
    if (out) b.ports.out = Math.max(b.ports.out, n)
    else b.ports.in = Math.max(b.ports.in, n)
  }
  const walk = (br: SlBranch[]) => {
    for (const x of br) {
      use(x.dst, false)
      walk(x.branches)
    }
  }
  for (const l of sys.lines) {
    use(l.src, true)
    use(l.dst, false)
    walk(l.branches)
  }
}

// ---------------------------------------------------------------------------------------------
// .slx / OPC parts

const P = (el: XElement, name: string): string | undefined => {
  for (const c of elements(el, 'P')) if (attr(c, 'Name') === name) return text(c)
  return undefined
}
const text = (el: XElement): string => el.children.map((c) => (c.type === 'text' ? c.text : c.type === 'element' ? text(c) : '')).join('')
/** `5#out:1` → { block: '5', port: '1' }; `6#in:2`, `7#enable`, `8#trigger`, `9#lconn:1`. */
function endOf(s: string | undefined): SlEnd | undefined {
  if (!s) return undefined
  const m = /^\s*([^#]+)#(\w+)(?::(\d+))?\s*$/.exec(s)
  if (!m) return undefined
  return { block: m[1], port: m[3] && (m[2] === 'in' || m[2] === 'out') ? m[3] : m[2] + (m[3] ? `:${m[3]}` : '') }
}

function xmlBranches(el: XElement): SlBranch[] {
  return elements(el, 'Branch').map((b) => ({ points: parsePoints(P(b, 'Points')), dst: endOf(P(b, 'Dst')), branches: xmlBranches(b) }))
}

async function xmlSystem(el: XElement, name: string, read: PartReader, notes: string[], depth: number, count: { n: number }): Promise<SlSystem> {
  const sys: SlSystem = { name, blocks: [], lines: [] }
  for (const b of elements(el, 'Block')) {
    count.n++
    const params: [string, string][] = []
    for (const p of elements(b, 'P')) params.push([attr(p, 'Name') ?? '?', text(p)])
    for (const m of elements(b, 'Mask')) for (const mp of elements(m, 'MaskParameter')) params.push([`mask.${attr(mp, 'Name') ?? '?'}`, text(child(mp, 'Value') ?? mp).trim()])
    for (const id of elements(b, 'InstanceData')) for (const p of elements(id, 'P')) params.push([attr(p, 'Name') ?? '?', text(p)])
    const type = attr(b, 'BlockType') ?? '?'
    const sid = attr(b, 'SID') ?? ''
    const block = finishBlock({ key: sid || (attr(b, 'Name') ?? ''), sid, name: attr(b, 'Name') ?? '', type, pos: parseRect(P(b, 'Position')), params })
    const sb = params.find(([k]) => k === 'SFBlockType')?.[1]
    if (sb && sb !== 'NONE') block.chart = sb
    const sub = child(b, 'System')
    if (sub && depth < 64) {
      const ref = attr(sub, 'Ref')
      let sysEl: XElement | null = sub
      if (ref) {
        sysEl = null
        const bytes = await read(`simulink/systems/${ref}.xml`)
        if (bytes) {
          try {
            sysEl = parseXml(new TextDecoder().decode(bytes))
          } catch (e) {
            notes.push(`${ref}.xml: ${(e as Error).message}`)
          }
        } else notes.push(`subsystem part simulink/systems/${ref}.xml is missing`)
      }
      if (sysEl) block.system = await xmlSystem(sysEl, block.name, read, notes, depth + 1, count)
    }
    sys.blocks.push(block)
  }
  for (const l of elements(el, 'Line')) {
    sys.lines.push({ src: endOf(P(l, 'Src')), dst: endOf(P(l, 'Dst')), points: parsePoints(P(l, 'Points')), branches: xmlBranches(l), name: P(l, 'Name') })
  }
  fixPorts(sys)
  return sys
}

/** A model from OPC parts (an .slx zip or a text package). */
export async function readOpcModel(read: PartReader, parts: string[], format: SlModel['format']): Promise<SlModel> {
  const notes: string[] = []
  const bd = await read('simulink/blockdiagram.xml')
  if (!bd) throw new SimulinkError('slx-no-diagram', 'simulink/blockdiagram.xml is missing')
  let root: XElement
  try {
    root = parseXml(new TextDecoder().decode(bd))
  } catch (e) {
    throw new SimulinkError('slx-xml', `blockdiagram.xml: ${(e as Error).message}`)
  }
  const modelEl = child(root, 'Model') ?? child(root, 'Library') ?? child(root, 'Subsystem') ?? (root.name === 'Model' || root.name === 'Library' ? root : undefined)
  if (!modelEl) throw new SimulinkError('slx-no-model', `<${root.name}> holds no <Model> or <Library>`)
  const kind: SlModel['kind'] = modelEl.name === 'Library' ? 'library' : modelEl.name === 'Subsystem' ? 'subsystem' : 'model'
  const info: [string, string][] = []
  const meta = async (part: string, keys: [RegExp, string][]) => {
    const b = await read(part)
    if (!b) return
    const s = new TextDecoder().decode(b)
    for (const [re, label] of keys) {
      const m = re.exec(s)
      if (m) info.push([label, m[1].trim()])
    }
  }
  await meta('metadata/mwcoreProperties.xml', [[/<matlabRelease>([^<]*)</, 'MATLAB release']])
  await meta('metadata/coreProperties.xml', [
    [/<cp:version>([^<]*)</, 'Saved as'],
    [/<cp:category>([^<]*)</, 'Category'],
    [/<dcterms:modified[^>]*>([^<]*)</, 'Modified']
  ])
  const version = P(modelEl, 'Version')
  if (version) info.push(['Simulink version', version])
  const cfg = (await read('simulink/configSet0.xml')) ?? null
  const cfgText = cfg ? new TextDecoder().decode(cfg) : text(modelEl)
  for (const k of SOLVER_KEYS) {
    const m = new RegExp(`<P Name="${k}"[^>]*>([^<]*)<`).exec(cfgText)
    if (m) info.push([k, m[1]])
  }
  const count = { n: 0 }
  const sysEl = child(modelEl, 'System')
  let sys: SlSystem = { name: '', blocks: [], lines: [] }
  if (sysEl) {
    const ref = attr(sysEl, 'Ref')
    let el: XElement | null = sysEl
    if (ref) {
      const b = await read(`simulink/systems/${ref}.xml`)
      el = null
      if (b) {
        try {
          el = parseXml(new TextDecoder().decode(b))
        } catch (e) {
          notes.push(`${ref}.xml: ${(e as Error).message}`)
        }
      } else notes.push(`system part simulink/systems/${ref}.xml is missing`)
    }
    if (el) sys = await xmlSystem(el, '', read, notes, 0, count)
  } else notes.push('the model has no <System>')
  const name = attr(modelEl, 'Name') ?? P(modelEl, 'Name') ?? ''
  sys.name = name
  // Stateflow
  const charts: SlChart[] = []
  for (const part of parts.filter((p) => /^simulink\/stateflow\/chart_[^/]*\.xml$/i.test(p)).slice(0, 500)) {
    const b = await read(part)
    if (!b) continue
    try {
      const c = parseXml(new TextDecoder().decode(b))
      const chart = c.name === 'chart' ? c : (elements(c, 'chart')[0] ?? c)
      const states: string[] = []
      const data: string[] = []
      let transitions = 0
      const walk = (el: XElement) => {
        for (const e of elements(el)) {
          if (e.name === 'state') states.push((P(e, 'labelString') ?? attr(e, 'SSID') ?? '').split('\n')[0])
          else if (e.name === 'transition') transitions++
          else if (e.name === 'data') data.push(attr(e, 'name') ?? P(e, 'name') ?? '?')
          walk(e)
        }
      }
      walk(chart)
      charts.push({ name: P(chart, 'name') ?? part, type: P(chart, 'chartType') ?? (/EML/.test(text(chart).slice(0, 2000)) ? 'MATLAB Function' : 'Chart'), states, transitions, data })
    } catch (e) {
      notes.push(`${part}: ${(e as Error).message}`)
    }
  }
  const thumbnail = (await read('metadata/thumbnail.png')) ?? undefined
  return { format, kind, name, info, root: sys, charts, parts, thumbnail, notes, blockCount: count.n }
}

/** Parts of a "MathWorks OPC Text Package" .mdl. */
export function splitTextPackage(s: string): Map<string, Uint8Array> {
  const parts = new Map<string, Uint8Array>()
  const re = /^__MWOPC_PART_BEGIN__ (\S+)( BASE64)?\s*$/gm
  const marks: { name: string; b64: boolean; start: number; end: number }[] = []
  for (let m = re.exec(s); m; m = re.exec(s)) marks.push({ name: m[1].replace(/^\//, ''), b64: !!m[2], start: m.index + m[0].length, end: m.index })
  const endPkg = s.indexOf('__MWOPC_PACKAGE_END__')
  for (let i = 0; i < marks.length; i++) {
    const stop = i + 1 < marks.length ? marks[i + 1].end : endPkg >= 0 ? endPkg : s.length
    let body = s.slice(marks[i].start, stop).replace(/^\r?\n/, '')
    if (marks[i].b64) {
      try {
        const bin = atob(body.replace(/\s+/g, ''))
        const out = new Uint8Array(bin.length)
        for (let k = 0; k < bin.length; k++) out[k] = bin.charCodeAt(k)
        parts.set(marks[i].name, out)
      } catch {
        parts.set(marks[i].name, new Uint8Array(0))
      }
    } else {
      body = body.replace(/\r?\n$/, '')
      parts.set(marks[i].name, new TextEncoder().encode(body))
    }
  }
  return parts
}

// ---------------------------------------------------------------------------------------------
// classic .mdl text

export interface MdlNode {
  name: string
  params: [string, string][]
  children: MdlNode[]
  line: number
}

/** The section tree of a text .mdl: `Name {` opens, `}` closes, other lines are `Key value`. Quoted
 *  strings continue on following lines that start with a quote. */
export function parseMdlText(s: string): MdlNode {
  const root: MdlNode = { name: '', params: [], children: [], line: 0 }
  const stack: MdlNode[] = [root]
  const lines = s.split(/\r?\n/)
  let last: [string, string] | null = null
  const unq = (v: string) => {
    const t = v.trim()
    if (!t.startsWith('"')) return t
    // one or more "…" pieces (adjacent strings concatenate)
    let out = ''
    for (const m of t.matchAll(/"((?:[^"\\]|\\.)*)"/g)) out += m[1]
    return out.replace(/\\n/g, '\n').replace(/\\"/g, '"').replace(/\\\\/g, '\\')
  }
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i]
    const t = raw.trim()
    if (!t || t.startsWith('#')) continue
    if (t.startsWith('__MWOPC_PACKAGE_BEGIN__')) break
    if (t === '}') {
      if (stack.length > 1) stack.pop()
      last = null
      continue
    }
    const open = /^([A-Za-z_][\w.:]*)\s*\{\s*$/.exec(t)
    if (open) {
      const n: MdlNode = { name: open[1], params: [], children: [], line: i + 1 }
      stack[stack.length - 1].children.push(n)
      stack.push(n)
      last = null
      if (stack.length > 400) throw new SimulinkError('mdl-depth', 'sections nest deeper than 400 levels')
      continue
    }
    if (t.startsWith('"') && last) {
      last[1] += unq(t)
      continue
    }
    const kv = /^([A-Za-z_$][\w.$]*)\s+([\s\S]*)$/.exec(t)
    if (!kv) continue
    let value = kv[2]
    // bracketed values may span lines
    if (value.startsWith('[') && !value.includes(']')) {
      while (i + 1 < lines.length && !value.includes(']')) value += ' ' + lines[++i].trim()
    }
    const p: [string, string] = [kv[1], value.startsWith('"') ? unq(value) : value.trim()]
    stack[stack.length - 1].params.push(p)
    last = value.startsWith('"') ? p : null
  }
  return root
}

const mp = (n: MdlNode, k: string) => n.params.find(([x]) => x === k)?.[1]

function mdlBranches(n: MdlNode): SlBranch[] {
  return n.children
    .filter((c) => c.name === 'Branch')
    .map((b) => ({ points: parsePoints(mp(b, 'Points')), dst: mp(b, 'DstBlock') ? { block: mp(b, 'DstBlock')!, port: mp(b, 'DstPort') ?? '1' } : undefined, branches: mdlBranches(b) }))
}

function mdlSystem(n: MdlNode, name: string, count: { n: number }, depth = 0): SlSystem {
  const sys: SlSystem = { name, blocks: [], lines: [] }
  for (const c of n.children) {
    if (c.name === 'Block') {
      count.n++
      const type = mp(c, 'BlockType') ?? '?'
      const bname = mp(c, 'Name') ?? ''
      const params = c.params.slice()
      for (const m of c.children.filter((x) => x.name === 'Mask' || x.name === 'MaskParameter')) for (const [k, v] of m.params) params.push([`mask.${k}`, v])
      const block = finishBlock({ key: bname, sid: mp(c, 'SID') ?? '', name: bname, type, pos: parseRect(mp(c, 'Position')), params })
      const sb = mp(c, 'SFBlockType')
      if (sb && sb !== 'NONE') block.chart = sb
      const sub = c.children.find((x) => x.name === 'System')
      if (sub && depth < 64) block.system = mdlSystem(sub, bname, count, depth + 1)
      sys.blocks.push(block)
    } else if (c.name === 'Line') {
      sys.lines.push({
        src: mp(c, 'SrcBlock') ? { block: mp(c, 'SrcBlock')!, port: mp(c, 'SrcPort') ?? '1' } : undefined,
        dst: mp(c, 'DstBlock') ? { block: mp(c, 'DstBlock')!, port: mp(c, 'DstPort') ?? '1' } : undefined,
        points: parsePoints(mp(c, 'Points')),
        branches: mdlBranches(c),
        name: mp(c, 'Name')
      })
    }
  }
  fixPorts(sys)
  return sys
}

export function readMdlText(s: string): SlModel {
  const tree = parseMdlText(s)
  const top = tree.children.find((c) => c.name === 'Model' || c.name === 'Library')
  if (!top) throw new SimulinkError('mdl-no-model', 'no Model { … } or Library { … } section')
  const info: [string, string][] = []
  const version = mp(top, 'Version')
  if (version) info.push(['Simulink version', version])
  const saved = mp(top, 'SavedCharacterEncoding')
  if (saved) info.push(['Encoding', saved])
  // solver settings: anywhere in the model section (Simulink.SolverCC inside the configuration set)
  const found = new Map<string, string>()
  const walk = (n: MdlNode, depth: number) => {
    if (depth > 12 || n.name === 'System' || n.name === 'BlockParameterDefaults') return
    for (const [k, v] of n.params) if (SOLVER_KEYS.includes(k) && !found.has(k)) found.set(k, v)
    for (const c of n.children) walk(c, depth + 1)
  }
  walk(top, 0)
  for (const k of SOLVER_KEYS) if (found.has(k)) info.push([k, found.get(k)!])
  const count = { n: 0 }
  const sysNode = top.children.find((c) => c.name === 'System')
  const root = sysNode ? mdlSystem(sysNode, mp(top, 'Name') ?? '', count) : { name: mp(top, 'Name') ?? '', blocks: [], lines: [] }
  // Stateflow { machine {…} chart {…} state {…} transition {…} data {…} }
  const charts: SlChart[] = []
  const sf = tree.children.find((c) => c.name === 'Stateflow')
  if (sf) {
    const states = sf.children.filter((c) => c.name === 'state')
    const transitions = sf.children.filter((c) => c.name === 'transition')
    const data = sf.children.filter((c) => c.name === 'data')
    for (const c of sf.children.filter((x) => x.name === 'chart')) {
      const id = mp(c, 'id')
      const mine = (n: MdlNode) => {
        const ch = mp(n, 'chart')
        return !ch || !id || ch === id || ch.startsWith(`[${id} `) || ch.startsWith(`${id} `)
      }
      charts.push({
        name: mp(c, 'name') ?? '?',
        type: mp(c, 'chartType') ?? 'Chart',
        states: states.filter(mine).map((x) => (mp(x, 'labelString') ?? '?').split('\n')[0]),
        transitions: transitions.filter(mine).length,
        data: data.filter(mine).map((x) => mp(x, 'name') ?? '?')
      })
    }
  }
  return { format: 'mdl', kind: top.name === 'Library' ? 'library' : 'model', name: mp(top, 'Name') ?? '', info, root, charts, parts: [], notes: [], blockCount: count.n }
}

/** All blocks of a model, depth first, with their path (for search and counts). */
export function* allBlocks(sys: SlSystem, path: string[] = []): Generator<{ block: SlBlock; path: string[] }> {
  for (const b of sys.blocks) {
    yield { block: b, path }
    if (b.system) yield* allBlocks(b.system, [...path, b.name])
  }
}
