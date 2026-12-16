/** SPICE netlists as PSpice (OrCAD), ngspice, LTspice and HSPICE write them: the logical lines, the circuit
 *  (elements, models, subcircuits, parameters, analyses) for the overview, and the text handed to ngspice
 *  for a simulation run (`prepareRuns`). Read-only: nothing is written back.
 *
 *  Syntax handled: the first line is the title (unless it is a directive, as in libraries); `*` comment
 *  lines; `;` comments (PSpice) and ` $ ` comments (ngspice) after a statement; `+` continuation lines;
 *  `.subckt … .ends` nesting; `.control … .endc` (ngspice scripts); `{expr}` and `name=value` parameters;
 *  case-insensitive keywords. */

export interface LogicalLine {
  /** The statement with its continuation lines joined and trailing comments removed. */
  text: string
  /** 1-based line number of its first physical line. */
  line: number
}

export interface SpiceElement {
  name: string
  /** Upper-case first letter: R C L K V I E F G H B D Q J M Z S W T O U X N A P Y. */
  kind: string
  nodes: string[]
  /** Model or subcircuit name, when the element refers to one. */
  ref?: string
  /** What follows the nodes (and the model): value, source spec, parameters. */
  value: string
  line: number
}

export interface SpiceModel {
  name: string
  type: string
  params: string
  line: number
}

export interface SpiceSubckt {
  name: string
  ports: string[]
  params: string
  elements: SpiceElement[]
  line: number
}

export interface SpiceDirective {
  /** Lower case with the dot, e.g. `.tran`. */
  name: string
  args: string
  line: number
}

export interface SpiceInclude {
  kind: 'include' | 'lib'
  path: string
  section?: string
  line: number
}

export type SpiceFileKind = 'netlist' | 'library' | 'output' | 'other'

export interface Netlist {
  kind: SpiceFileKind
  title: string
  elements: SpiceElement[]
  subckts: SpiceSubckt[]
  models: SpiceModel[]
  params: { name: string; expr: string; line: number }[]
  /** .tran .ac .dc .op .noise .tf .sens .pz .four .disto .sp */
  analyses: SpiceDirective[]
  /** Every other directive (outside subcircuits), in order. */
  directives: SpiceDirective[]
  includes: SpiceInclude[]
  /** Top-level node names (ground written as 0). */
  nodes: string[]
  /** Lines of ngspice `.control` blocks. */
  control: string[]
  lines: number
}

export const ANALYSES = new Set(['.tran', '.ac', '.dc', '.op', '.noise', '.tf', '.sens', '.pz', '.four', '.disto', '.sp'])

/** Element letters with a fixed number of nodes before the value or model. */
const NODE_COUNT: Record<string, number> = { R: 2, C: 2, L: 2, V: 2, I: 2, B: 2, D: 2, J: 3, Z: 3, M: 4, S: 4, W: 2, T: 4, O: 4, F: 2, H: 2, E: 4, G: 4, P: 4, Y: 2 }

/** Splits text into logical lines. `titleLine`: whether the first line is a title (netlists) — libraries and
 *  included files start straight with statements. */
export function logicalLines(text: string, titleLine = true): { title: string; lines: LogicalLine[] } {
  const raw = text.replace(/^﻿/, '').split(/\r\n|\r|\n/)
  let title = ''
  let start = 0
  if (titleLine && raw.length && !/^\s*\./.test(raw[0])) {
    title = raw[0].replace(/^\*+\s*/, '').trim()
    start = 1
  }
  const lines: LogicalLine[] = []
  for (let i = start; i < raw.length; i++) {
    const r = raw[i]
    const t = r.trim()
    if (!t || t.startsWith('*')) continue
    if (t.startsWith('+')) {
      const prev = lines[lines.length - 1]
      const cont = stripComment(t.slice(1)).trim()
      if (prev && cont) prev.text += ' ' + cont
      continue
    }
    const s = stripComment(t).trim()
    if (s) lines.push({ text: s, line: i + 1 })
  }
  return { title, lines }
}

/** Removes a trailing `;` comment (PSpice) or ` $ ` comment (ngspice; `$` inside names such as `$N_0001`
 *  stays), outside quotes and braces. */
export function stripComment(s: string): string {
  let depth = 0
  let quote = false
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (c === '"') quote = !quote
    else if (quote) continue
    else if (c === '{') depth++
    else if (c === '}') depth = Math.max(0, depth - 1)
    else if (depth === 0 && c === ';') return s.slice(0, i)
    else if (depth === 0 && c === '$' && (i === 0 || /\s/.test(s[i - 1])) && (i + 1 >= s.length || /\s/.test(s[i + 1]))) return s.slice(0, i)
  }
  return s
}

/** Whitespace/comma tokens; `(…)`, `{…}`, `'…'` and `"…"` stay whole; `a = b` becomes `a=b`. */
export function tokenize(s: string): string[] {
  const t = s.replace(/\s*=\s*/g, '=')
  const out: string[] = []
  let cur = ''
  let depth = 0
  let quote = ''
  for (const c of t) {
    if (quote) {
      cur += c
      if (c === quote) quote = ''
      continue
    }
    if (c === '"' || c === "'") {
      quote = c
      cur += c
      continue
    }
    if (c === '(' || c === '{') depth++
    else if ((c === ')' || c === '}') && depth > 0) depth--
    if (depth === 0 && (/\s/.test(c) || c === ',')) {
      if (cur) out.push(cur)
      cur = ''
      continue
    }
    cur += c
  }
  if (cur) out.push(cur)
  return out
}

const unquote = (s: string): string => s.replace(/^["']|["']$/g, '')

/** Reads a netlist (or library, or included file). */
export function parseNetlist(text: string): Netlist {
  const kind0 = classify(text)
  const { title, lines } = logicalLines(text, kind0 !== 'library')
  const net: Netlist = {
    kind: kind0,
    title,
    elements: [],
    subckts: [],
    models: [],
    params: [],
    analyses: [],
    directives: [],
    includes: [],
    nodes: [],
    control: [],
    lines: text.split(/\n/).length
  }
  if (kind0 === 'output' || kind0 === 'other') return net
  const modelNames = new Set<string>()
  for (const l of lines) {
    const m = /^\.model\s+(\S+)/i.exec(l.text)
    if (m) modelNames.add(m[1].toUpperCase())
  }
  const stack: SpiceSubckt[] = []
  let inControl = false
  let inAliases = false
  const nodes = new Set<string>()
  for (const l of lines) {
    const t = l.text
    if (inControl) {
      if (/^\.endc\b/i.test(t)) inControl = false
      else net.control.push(t)
      continue
    }
    if (inAliases) {
      if (/^\.endaliases\b/i.test(t)) inAliases = false
      continue
    }
    if (t.startsWith('.')) {
      const name = (/^\.[\w$]+/.exec(t)?.[0] ?? t).toLowerCase()
      const args = t.slice(name.length).trim()
      const sub = stack[stack.length - 1]
      if (name === '.control') {
        inControl = true
        continue
      }
      if (name === '.aliases') {
        inAliases = true
        continue
      }
      if (name === '.subckt') {
        const tok = tokenize(args)
        const pi = tok.findIndex((x) => /^params:/i.test(x) || x.includes('='))
        const head = pi < 0 ? tok : tok.slice(0, pi)
        stack.push({ name: head[0] ?? '?', ports: head.slice(1), params: pi < 0 ? '' : tok.slice(pi).join(' '), elements: [], line: l.line })
        continue
      }
      if (name === '.ends') {
        const s = stack.pop()
        if (s && stack.length === 0) net.subckts.push(s)
        continue
      }
      if (name === '.model') {
        const m = /^(\S+)\s+([A-Za-z_][\w]*)\s*\(?([\s\S]*?)\)?\s*$/.exec(args)
        if (m) net.models.push({ name: m[1], type: m[2].toUpperCase(), params: m[3].trim(), line: l.line })
        continue
      }
      if (sub) continue
      if (name === '.end') break
      if (name === '.param' || name === '.params') {
        for (const tok of tokenize(args)) {
          const eq = tok.indexOf('=')
          if (eq > 0) net.params.push({ name: tok.slice(0, eq), expr: unquote(tok.slice(eq + 1)), line: l.line })
        }
      } else if (name === '.inc' || name === '.include') {
        net.includes.push({ kind: 'include', path: unquote(tokenize(args)[0] ?? ''), line: l.line })
      } else if (name === '.lib') {
        const tok = tokenize(args)
        if (tok.length) net.includes.push({ kind: 'lib', path: unquote(tok[0]), section: tok[1], line: l.line })
        else net.includes.push({ kind: 'lib', path: 'nom.lib', line: l.line })
      }
      const d = { name, args, line: l.line }
      if (ANALYSES.has(name)) net.analyses.push(d)
      else net.directives.push(d)
      continue
    }
    const el = parseElement(t, l.line, modelNames)
    if (!el) continue
    const sub = stack[stack.length - 1]
    if (sub) sub.elements.push(el)
    else {
      net.elements.push(el)
      for (const n of el.nodes) nodes.add(groundName(n))
    }
  }
  // a .subckt without .ends still lists
  while (stack.length) {
    const s = stack.pop()!
    if (stack.length === 0) net.subckts.push(s)
  }
  net.nodes = [...nodes].sort(nodeOrder)
  if (net.kind === 'netlist' && !net.elements.length && !net.analyses.length && (net.models.length || net.subckts.length)) net.kind = 'library'
  return net
}

const groundName = (n: string): string => (/^(0|gnd|gnd!|\$g_0|0v)$/i.test(n) ? '0' : n)

function nodeOrder(a: string, b: string): number {
  if (a === '0') return -1
  if (b === '0') return 1
  return a.localeCompare(b, undefined, { numeric: true })
}

const isNumberLike = (s: string): boolean => /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?[a-z]*$/i.test(s)

/** One element line. Node counts follow the SPICE conventions; elements whose letter is unknown keep
 *  everything as their value. */
export function parseElement(text: string, line: number, models: Set<string> = new Set()): SpiceElement | null {
  const tok = tokenize(text)
  if (!tok.length) return null
  const name = tok[0]
  const kind = name[0].toUpperCase()
  if (!/[A-Z]/.test(kind)) return null
  let n = NODE_COUNT[kind]
  let ref: string | undefined
  let rest: string[]
  if (kind === 'X') {
    // X<name> n1 n2 … subckt [PARAMS:] [a=b …]
    let end = tok.findIndex((x, i) => i > 0 && (/^params:$/i.test(x) || x.includes('=')))
    if (end < 0) end = tok.length
    ref = tok[end - 1]
    return { name, kind, nodes: tok.slice(1, end - 1), ref, value: tok.slice(end).join(' '), line }
  }
  if (kind === 'K') return { name, kind, nodes: [], value: tok.slice(1).join(' '), line }
  if (kind === 'Q') {
    // Q c b e [s] model: a fourth node when the fifth token is not the model
    n = 3
    if (tok.length > 5 && !models.has(tok[4].toUpperCase()) && (models.has(tok[5].toUpperCase()) || (!isNumberLike(tok[5]) && !tok[5].includes('=')))) n = 4
    if (/^\[.*\]$/.test(tok[4] ?? '')) n = 4
  }
  if ((kind === 'E' || kind === 'G') && tok.length > 3 && /^(value|table|laplace|freq|chebyshev|poly|vol|cur)\b/i.test(tok[3])) n = 2
  if (n === undefined) return { name, kind, nodes: [], value: tok.slice(1).join(' '), line }
  const nodes = tok.slice(1, 1 + n).map((x) => x.replace(/^\[|\]$/g, ''))
  rest = tok.slice(1 + n)
  if ('DQJMZSWO'.includes(kind) || (kind === 'W' && rest.length > 1)) {
    if (kind === 'W') {
      // W n+ n- vctrl model
      ref = rest[1]
      return { name, kind, nodes, ref, value: [rest[0], ...rest.slice(2)].join(' '), line }
    }
    ref = rest[0]
    rest = rest.slice(1)
  } else if ((kind === 'R' || kind === 'C' || kind === 'L') && rest.length > 1 && models.has(rest[0].toUpperCase())) {
    ref = rest[0]
    rest = rest.slice(1)
  }
  return { name, kind, nodes, ref, value: rest.join(' '), line }
}

/** What kind of SPICE text this is: a simulator output listing (PSpice `.out`, ngspice listing), a model
 *  library (statements only), a netlist, or something else (a `.lib`/`.net` of another tool). */
export function classify(text: string): SpiceFileKind {
  const head = text.slice(0, 200_000)
  if (/^\*{4}\s+(CIRCUIT DESCRIPTION|INITIAL TRANSIENT SOLUTION|SMALL SIGNAL BIAS SOLUTION|TRANSIENT ANALYSIS|AC ANALYSIS|DC TRANSFER CURVES|BJT MODEL PARAMETERS|Diode MODEL PARAMETERS)/im.test(head) || /^\*\*\*\*\s.*\bPSpice\b/m.test(head))
    return 'output'
  // other formats that share suffixes: KiCad/Eagle netlists, Liberty timing libraries, KiCad legacy symbols
  if (/^\s*(\(export\b|<\?xml|EESchema-LIBRARY|library\s*\(|\(ExpressProject|\{)/.test(head)) return 'other'
  const firstStmt = /^[ \t]*[^*\s+]/m.exec(head)
  const first = firstStmt ? head.slice(firstStmt.index).trimStart() : ''
  const hasStatements = /^\s*\.(model|subckt|tran|ac|dc|op|end|param|lib|inc|include|options|noise|probe)\b/im.test(head) || /^\s*[RCLVIXDQMEFGH][\w$#:.-]*\s+\S+\s+\S+/im.test(head)
  if (!hasStatements) return 'other'
  if (/^\./.test(first) && !/^\s*\.(tran|ac|dc|op|noise|tf)\b/im.test(head)) return 'library'
  return 'netlist'
}

// ------------------------------------------------------------------- simulation input

export interface StepAxis {
  /** `PARAM name`, `TEMP`. */
  label: string
  param?: string
  temp?: boolean
  values: number[]
}

export interface PreparedRun {
  /** Netlist text for ngspice (PSpice compatibility applied). */
  text: string
  /** `R=2k, TEMP=27` for stepped runs; empty for a single run. */
  label: string
}

export interface Prepared {
  runs: PreparedRun[]
  axes: StepAxis[]
  /** Things changed or left out, for the user (in English; the renderer translates the codes). */
  notes: { code: string; detail: string }[]
  /** Included files the run needs (paths as written). */
  needs: string[]
}

/** Parses a SPICE number with its scale suffix (T G MEG K M MIL U N P F; trailing unit letters ignored). */
export function spiceNumber(s: string): number {
  const m = /^\s*([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)\s*([a-z]*)/i.exec(s)
  if (!m) return NaN
  const v = parseFloat(m[1])
  const u = m[2].toLowerCase()
  const scale = u.startsWith('meg') ? 1e6 : u.startsWith('mil') ? 25.4e-6 : ({ t: 1e12, g: 1e9, k: 1e3, m: 1e-3, u: 1e-6, n: 1e-9, p: 1e-12, f: 1e-15, a: 1e-18 } as Record<string, number>)[u[0]] ?? 1
  return v * scale
}

const MAX_RUNS = 64

/** Values of a PSpice sweep spec: `LIST a b c`, `[LIN] start stop incr`, `DEC|OCT start stop points`. */
export function sweepValues(tok: string[]): number[] {
  if (!tok.length) return []
  const k = tok[0].toUpperCase()
  if (k === 'LIST') return tok.slice(1).map(spiceNumber).filter(Number.isFinite)
  const mode = k === 'DEC' || k === 'OCT' || k === 'LIN' ? k : 'LIN'
  const nums = (mode === k ? tok.slice(1) : tok).map(spiceNumber)
  const [a, b, c] = nums
  if (![a, b, c].every(Number.isFinite)) return []
  const out: number[] = []
  if (mode === 'LIN') {
    if (c === 0 || (b - a) / c < 0) return [a]
    for (let i = 0; i <= 10_000; i++) {
      const v = a + i * c
      if ((c > 0 && v > b + Math.abs(c) * 1e-9) || (c < 0 && v < b - Math.abs(c) * 1e-9)) break
      out.push(+v.toPrecision(12))
    }
  } else {
    if (a <= 0 || b <= 0 || c <= 0) return [a]
    const per = Math.log(mode === 'DEC' ? 10 : 2)
    const n = Math.floor((Math.log(b / a) / per) * c + 1e-9)
    for (let i = 0; i <= n && i <= 10_000; i++) out.push(+(a * Math.exp((i * per) / c)).toPrecision(12))
  }
  return out
}

/** Turns the netlist into what ngspice runs: PSpice-only statements are adapted or removed (`.PROBE`,
 *  `.ALIASES`, the implicit `nom.lib`), `.STEP PARAM|TEMP` and multi-value `.TEMP` become separate runs,
 *  and ngspice `.control` scripts write their results to the raw file. */
export function prepareRuns(text: string, available: (path: string) => boolean = () => false): Prepared {
  const notes: Prepared['notes'] = []
  const needs: string[] = []
  const raw = text.replace(/^﻿/, '').split(/\r\n|\r|\n/)
  const out: string[] = []
  const axes: StepAxis[] = []
  let inAliases = false
  let inControl = false
  let hasControl = false
  let controlRuns = false
  // physical lines; continuation lines of a dropped statement are dropped with it
  let dropping = false
  for (let i = 0; i < raw.length; i++) {
    const line = raw[i]
    const t = line.trim()
    if (i === 0 && !/^\s*\./.test(line)) {
      out.push(line)
      continue
    }
    if (t.startsWith('+')) {
      if (!dropping) out.push(line)
      continue
    }
    dropping = false
    if (inAliases) {
      if (/^\.endaliases\b/i.test(t)) inAliases = false
      continue
    }
    if (inControl) {
      if (/^\.endc\b/i.test(t)) {
        inControl = false
        out.push(line)
        continue
      }
      const cmd = t.toLowerCase()
      if (/^(plot|gnuplot|hardcopy|asciiplot|xgraph|quit|exit|shell|wrdata|wrs2p|write|edit|setplot|destroy|print\s+all)\b/.test(cmd)) {
        out.push('* (preview) ' + t)
        continue
      }
      out.push(line)
      if (/^(run|tran|ac|dc|op|noise|tf|sens|pz|disto|sp|four)\b/.test(cmd)) {
        out.push('write /fp/out.raw all')
        controlRuns = true
      }
      continue
    }
    const s = stripComment(t).trim()
    const lower = s.toLowerCase()
    if (/^\.control\b/.test(lower)) {
      hasControl = true
      inControl = true
      out.push(line, 'set appendwrite', 'set filetype=binary')
      continue
    }
    if (/^\.aliases\b/.test(lower)) {
      inAliases = true
      continue
    }
    if (/^\.probe\w*\b/.test(lower)) {
      dropping = true
      out.push('* (preview) ' + t)
      continue
    }
    const step = /^\.step\b\s*(.*)$/i.exec(s)
    if (step) {
      dropping = true
      out.push('* (preview) ' + t)
      const axis = parseStep(collectArgs(raw, i, step[1]))
      if (axis) axes.push(axis)
      else notes.push({ code: 'step-unsupported', detail: t })
      continue
    }
    const temp = /^\.temp\b\s*(.*)$/i.exec(s)
    if (temp) {
      const values = tokenize(collectArgs(raw, i, temp[1])).map(spiceNumber).filter(Number.isFinite)
      if (values.length > 1) {
        dropping = true
        out.push('* (preview) ' + t)
        axes.push({ label: 'TEMP', temp: true, values })
        continue
      }
    }
    const lib = /^\.(lib|inc|include)\b\s*(.*)$/i.exec(s)
    if (lib && !inControl) {
      const tok = tokenize(lib[2])
      const path = unquote(tok[0] ?? '')
      if (lib[1].toLowerCase() === 'lib' && (!path || /^nom\.lib$/i.test(path))) {
        if (!available('nom.lib')) {
          out.push('* (preview) ' + t)
          notes.push({ code: 'nom-lib', detail: t })
          continue
        }
      }
      if (path) {
        needs.push(path)
        out.push(`.${lib[1]} "${fsPath(path)}"${tok.length > 1 ? ' ' + tok.slice(1).join(' ') : ''}`)
        continue
      }
    }
    // PSpice allows a zero print step in .TRAN (it then picks one); ngspice needs a positive step.
    const tran = /^\.tran\b\s*(.*)$/i.exec(s)
    if (tran) {
      const tok = tokenize(collectArgs(raw, i, tran[1]))
      const nums = tok.filter((x) => isNumberLike(x))
      if (nums.length >= 2 && spiceNumber(nums[0]) === 0 && spiceNumber(nums[1]) > 0) {
        tok[tok.indexOf(nums[0])] = formatEng(spiceNumber(nums[1]) / 1000, 6)
        dropping = true
        out.push('.tran ' + tok.join(' '))
        notes.push({ code: 'tran-step', detail: t })
        continue
      }
    }
    // PSpice .DC: `LIN` is ngspice's only (implicit) mode; DEC/OCT/LIST and PARAM sweeps have no ngspice form.
    const dc = /^\.dc\b\s*(.*)$/i.exec(s)
    if (dc) {
      const tok = tokenize(collectArgs(raw, i, dc[1]))
      if (tok.some((x) => /^(dec|oct|list|param)$/i.test(x))) {
        dropping = true
        out.push('* (preview) ' + t)
        notes.push({ code: 'dc-unsupported', detail: t })
        continue
      }
      if (tok.some((x) => /^lin$/i.test(x))) {
        dropping = true
        out.push('.dc ' + tok.filter((x) => !/^lin$/i.test(x)).join(' '))
        continue
      }
    }
    out.push(line)
  }
  if (hasControl && !controlRuns) notes.push({ code: 'control-no-run', detail: '' })
  let runs: PreparedRun[] = [{ text: out.join('\n') + '\n', label: '' }]
  if (axes.length) {
    let combos: { label: string; set: [StepAxis, number][] }[] = [{ label: '', set: [] }]
    for (const ax of axes) {
      const next: typeof combos = []
      for (const c of combos)
        for (const v of ax.values) next.push({ label: (c.label ? c.label + ', ' : '') + `${ax.param ?? 'TEMP'}=${formatEng(v)}`, set: [...c.set, [ax, v]] })
      combos = next
      if (combos.length > MAX_RUNS) break
    }
    if (combos.length > MAX_RUNS) {
      notes.push({ code: 'too-many-runs', detail: String(combos.length) })
      combos = combos.slice(0, MAX_RUNS)
    }
    runs = combos.map((c) => ({ text: applyStep(out, c.set), label: c.label }))
  }
  return { runs, axes, notes, needs }
}

/** The statement's arguments including its `+` continuation lines. */
function collectArgs(raw: string[], i: number, first: string): string {
  let s = first
  for (let j = i + 1; j < raw.length && raw[j].trim().startsWith('+'); j++) s += ' ' + stripComment(raw[j].trim().slice(1))
  return stripComment(s)
}

/** `.STEP [LIN|DEC|OCT] PARAM name …`, `.STEP TEMP …`, `.STEP PARAM name LIST …`. Source and model-parameter
 *  steps are not converted (null). */
export function parseStep(args: string): StepAxis | null {
  const tok = tokenize(args)
  let mode: string | null = null
  if (/^(lin|dec|oct)$/i.test(tok[0] ?? '')) mode = tok.shift()!.toUpperCase()
  const what = (tok.shift() ?? '').toUpperCase()
  let param: string | undefined
  let temp = false
  if (what === 'PARAM') param = tok.shift()
  else if (what === 'TEMP') temp = true
  else return null
  if (!param && !temp) return null
  const spec = mode ? [mode, ...tok] : tok
  const values = sweepValues(spec)
  if (!values.length) return null
  return { label: temp ? 'TEMP' : `PARAM ${param}`, param, temp, values }
}

/** The run's netlist: `.param name=value` set for stepped parameters (existing assignments of the name
 *  removed), `.temp` for a temperature step. */
function applyStep(lines: string[], set: [StepAxis, number][]): string {
  const params = new Map<string, number>()
  let temp: number | undefined
  for (const [ax, v] of set) {
    if (ax.temp) temp = v
    else if (ax.param) params.set(ax.param.toLowerCase(), v)
  }
  const out: string[] = []
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]
    const m = /^(\s*\.params?\b)(.*)$/i.exec(l)
    if (m && params.size && i > 0) {
      const toks = tokenize(collectArgs(lines, i, m[2])).filter((tk) => {
        const eq = tk.indexOf('=')
        return eq <= 0 || !params.has(tk.slice(0, eq).toLowerCase())
      })
      while (i + 1 < lines.length && lines[i + 1].trim().startsWith('+')) i++
      if (toks.length) out.push(`${m[1]} ${toks.join(' ')}`)
      continue
    }
    if (/^\s*\.end\s*$/i.test(l)) {
      for (const [k, v] of params) out.push(`.param ${k}=${v}`)
      if (temp !== undefined) out.push(`.temp ${temp}`)
      params.clear()
      temp = undefined
    }
    out.push(l)
  }
  for (const [k, v] of params) out.push(`.param ${k}=${v}`)
  if (temp !== undefined) out.push(`.temp ${temp}`)
  return out.join('\n') + '\n'
}

/** Where an included file is put in ngspice's file system: `/fp/inc/` + its path with `..`, drive letters
 *  and backslashes made safe (the same mapping the worker uses when it writes the file). */
export function fsPath(ref: string): string {
  const segs = ref
    .replace(/\\/g, '/')
    .replace(/^[a-z]:/i, '')
    .split('/')
    .filter((s) => s && s !== '.' && s !== '..')
    .map((s) => s.replace(/[^\w.\-+#@$ ]/g, '_'))
  return '/fp/inc/' + (segs.join('/') || 'unnamed')
}

/** Engineering notation with SPICE suffixes: 1.5k, 100n, 2.2MEG. */
export function formatEng(v: number, digits = 4): string {
  if (!Number.isFinite(v)) return String(v)
  if (v === 0) return '0'
  const a = Math.abs(v)
  const units: [number, string][] = [
    [1e12, 'T'],
    [1e9, 'G'],
    [1e6, 'MEG'],
    [1e3, 'k'],
    [1, ''],
    [1e-3, 'm'],
    [1e-6, 'u'],
    [1e-9, 'n'],
    [1e-12, 'p'],
    [1e-15, 'f']
  ]
  for (const [s, u] of units) if (a >= s * 0.9999999) return `${+(v / s).toPrecision(digits)}${u}`
  return v.toExponential(digits - 1)
}

const INCLUDE_LINE = /^(\s*\.(?:inc|include|lib)\s+)(["']?)([^"'\s]+)\2(.*)$/i

/** Whether `.lib X` in this text defines a library section (HSPICE `.lib name … .endl`) rather than naming a file. */
function isSection(text: string, ref: string): boolean {
  return /^\s*\.endl\b/im.test(text) && !/[./\\]/.test(ref)
}

/** Paths of the files a library or included file pulls in (`.inc`, `.include`, `.lib file [section]`). */
export function includeRefs(text: string): string[] {
  const out: string[] = []
  for (const l of text.split(/\r\n|\r|\n/)) {
    const m = INCLUDE_LINE.exec(l)
    if (m && !isSection(text, m[3])) out.push(m[3])
  }
  return out
}

/** The text with each include path replaced by `map(path)` (used for files included by included files). */
export function rewriteIncludes(text: string, map: (ref: string) => string): string {
  return text
    .split(/\r\n|\r|\n/)
    .map((l) => {
      const m = INCLUDE_LINE.exec(l)
      if (!m || isSection(text, m[3])) return l
      return `${m[1]}"${map(m[3])}"${m[4]}`
    })
    .join('\n')
}
