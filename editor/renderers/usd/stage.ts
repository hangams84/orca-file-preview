/** A USD stage for the preview: the root layer with its sublayers, references, payloads, inherits and
 *  selected variants flattened into one set of specs (USD's strength order, simplified: local opinions over
 *  inherits over variants over references and payloads; sublayers below the layer that names them), plus
 *  what the page lists: the prim tree, stage metadata, composition arcs (loaded or missing), and a physics
 *  summary for simulation assets (UsdPhysics, PhysX schemas, Isaac Sim). Layers come from the file itself,
 *  a USDZ package or the folder the user handed over (`LayerSource`). */
import type { Layer, Spec, UsdRef } from './layers.js'

export const SpecType = { Attribute: 1, Prim: 6, PseudoRoot: 7, Relationship: 8, Variant: 10, VariantSet: 11 } as const

export type Specs = Record<string, Spec>

export type ArcKind = 'sublayer' | 'reference' | 'payload' | 'inherits' | 'specializes'
export type ArcStatus = 'loaded' | 'packaged' | 'internal' | 'missing' | 'failed' | 'cycle' | 'skipped'

export interface Arc {
  kind: ArcKind
  /** The asset path as written (empty for an internal reference). */
  asset: string
  /** Target prim (`@a.usd@</Robot>`), if any. */
  target?: string
  /** Prim the arc is on (none for sublayers). */
  prim?: string
  /** Layer that has the arc. */
  layer: string
  status: ArcStatus
  /** The layer name it resolved to (relative to the root layer's folder, or a package entry). */
  resolved?: string
  note?: string
}

export interface LayerEntry {
  name: string
  format: string
  version: string
  specs: number
  role: 'root' | ArcKind
  source: 'file' | 'package' | 'folder'
}

/** Where referenced layers come from. `name` is the logical path (relative to the root layer's folder). */
export type LayerSource = (name: string) => Promise<{ layer: Layer; source: 'package' | 'folder'; name?: string } | { missing: true } | { failed: string }>

export interface StageLimits {
  maxLayers: number
  maxSpecs: number
  maxDepth: number
}
export const DEFAULT_LIMITS: StageLimits = { maxLayers: 256, maxSpecs: 4_000_000, maxDepth: 24 }

export interface Composed {
  specs: Specs
  arcs: Arc[]
  layers: LayerEntry[]
  problems: string[]
  /** Variant selections applied: prim → set → choice (and the options). */
  variants: { prim: string; set: string; selection: string; options: string[] }[]
}

// --------------------------------------------------------------------------------------------- helpers

/** Items of a list-edited value (explicit, else prepended + added + appended − deleted); arrays pass through. */
export function flat<T = unknown>(v: unknown): T[] {
  if (v === null || v === undefined) return []
  if (Array.isArray(v)) return v as T[]
  if (typeof v !== 'object' || !(v as { listOp?: boolean }).listOp) return [v as T]
  const o = v as { explicit?: T[]; prepended?: T[]; added?: T[]; appended?: T[]; deleted?: T[] }
  if (o.explicit) return o.explicit.slice()
  const del = new Set((o.deleted ?? []).map((x) => JSON.stringify(x)))
  return [...(o.prepended ?? []), ...(o.added ?? []), ...(o.appended ?? [])].filter((x) => !del.has(JSON.stringify(x)))
}

function refsOf(v: unknown): UsdRef[] {
  return flat<UsdRef | string>(v).map((r) => (typeof r === 'string' ? parseRefString(r) : r)).filter((r): r is UsdRef => !!r)
}

/** `@a.usd@</P>` (three.js style strings) → { assetPath, primPath }. */
function parseRefString(s: string): UsdRef | null {
  const m = /@([^@]*)@(?:<([^>]*)>)?/.exec(s)
  if (m) return { assetPath: m[1], primPath: m[2] || undefined }
  if (s.startsWith('/')) return { assetPath: '', primPath: s }
  return null
}

/** `ref` joined with the folder of the layer `from` (both relative to the root layer's folder). */
export function joinAsset(ref: string, from: string): string {
  const r = ref.trim().replace(/\\/g, '/')
  if (/^[a-z][a-z0-9+.-]*:/i.test(r) || r.startsWith('/')) return r
  const parts = from.replace(/\\/g, '/').split('/').filter(Boolean)
  parts.pop()
  for (const seg of r.split('/')) {
    if (seg === '..') {
      if (parts.length && parts[parts.length - 1] !== '..') parts.pop()
      else parts.push('..')
    } else if (seg && seg !== '.') parts.push(seg)
  }
  return parts.join('/')
}

const parentOf = (p: string): string => {
  const k = p.lastIndexOf('/')
  return k <= 0 ? '/' : p.slice(0, k)
}
const nameOf = (p: string): string => p.slice(p.lastIndexOf('/') + 1)
const isPrimSpec = (s: Spec | undefined): boolean => !!s && (s.specType === SpecType.Prim || s.specType === SpecType.Variant)

/** Re-roots a path from under `from` to under `to` (`from` itself, its descendants and properties). */
function reroot(p: string, from: string, to: string): string | null {
  if (p === from) return to
  if (p.startsWith(from + '/') || p.startsWith(from + '.')) return to + p.slice(from.length)
  if (from === '/' && p.startsWith('/')) return to === '/' ? p : to + p
  return null
}

const ARC_FIELDS = ['references', 'payload', 'inherits', 'specializes']
const LIST_FIELDS = ['apiSchemas', 'variantSetNames']

function cloneSpec(s: Spec, mapPath?: (p: string) => string): Spec {
  const fields: Record<string, unknown> = {}
  for (const k in s.fields) {
    let v = s.fields[k]
    if (LIST_FIELDS.includes(k)) v = flat(v)
    if (mapPath && (k === 'targetPaths' || k === 'connectionPaths') && Array.isArray(v)) v = v.map((p) => (typeof p === 'string' ? mapPath(p) : p))
    fields[k] = v
  }
  return { specType: s.specType, fields }
}

/** Adds the weaker opinions of `src` to `dst` (stronger): missing specs are copied, missing fields filled in,
 *  child and property lists and applied schemas unioned. */
function mergeWeaker(dst: Spec, src: Spec): void {
  const d = dst.fields
  for (const k in src.fields) {
    const v = src.fields[k]
    if (k === 'primChildren' || k === 'properties' || LIST_FIELDS.includes(k)) {
      const have = flat<string>(d[k])
      const add = flat<string>(v).filter((x) => !have.includes(x))
      if (k === 'primChildren' || k === 'properties') d[k] = [...have, ...add]
      else d[k] = [...have, ...add]
      continue
    }
    if (!(k in d)) d[k] = v
  }
}

// --------------------------------------------------------------------------------------------- composition

class Composer {
  readonly arcs: Arc[] = []
  readonly layers: LayerEntry[] = []
  readonly problems: string[] = []
  readonly variants: Composed['variants'] = []
  private specCount = 0
  private readonly cache = new Map<string, Promise<{ specs: Specs | null; status: ArcStatus; note?: string }>>()

  constructor(
    private readonly source: LayerSource,
    private readonly limits: StageLimits
  ) {}

  private budget(n: number): void {
    this.specCount += n
    if (this.specCount > this.limits.maxSpecs) throw new StageLimitError(`more than ${this.limits.maxSpecs.toLocaleString('en')} specs after composition`)
  }

  /** Loads and flattens the layer `name` (once), or records why not. */
  private async load(name: string, arc: Arc, stack: string[], role: ArcKind): Promise<Specs | null> {
    if (stack.includes(name)) {
      arc.status = 'cycle'
      return null
    }
    if (stack.length >= this.limits.maxDepth) {
      arc.status = 'skipped'
      arc.note = 'nested too deeply'
      return null
    }
    let p = this.cache.get(name)
    if (!p) {
      if (this.layers.length >= this.limits.maxLayers) {
        arc.status = 'skipped'
        arc.note = `more than ${this.limits.maxLayers} layers`
        return null
      }
      p = this.fetch(name, stack, role)
      this.cache.set(name, p)
    }
    const r = await p
    arc.status = r.status
    if (r.note) arc.note = r.note
    return r.specs
  }

  private async fetch(name: string, stack: string[], role: ArcKind): Promise<{ specs: Specs | null; status: ArcStatus; note?: string }> {
    const got = await this.source(name)
    if ('missing' in got) return { specs: null, status: 'missing' }
    if ('failed' in got) return { specs: null, status: 'failed', note: got.failed }
    const real = got.name ?? name
    this.layers.push({ name: real, format: got.layer.format, version: got.layer.version, specs: Object.keys(got.layer.specsByPath).length, role, source: got.source })
    const specs = await this.flatten(real, got.layer, [...stack, name])
    return { specs, status: got.source === 'package' ? 'packaged' : 'loaded' }
  }

  /** The layer's specs with its own sublayers, variants and arcs resolved. Asset paths are re-anchored
   *  to the root layer's folder so they resolve from anywhere. */
  async flatten(name: string, layer: Layer, stack: string[]): Promise<Specs> {
    const specs: Specs = Object.create(null)
    const src = layer.specsByPath
    const keys = Object.keys(src)
    this.budget(keys.length)
    for (const p of keys) {
      const s = cloneSpec(src[p])
      if (s.specType === SpecType.Attribute && /^asset(\[\])?$/.test(String(s.fields.typeName ?? ''))) {
        const v = s.fields.default
        if (typeof v === 'string' && v) s.fields.default = joinAsset(v, name)
        else if (Array.isArray(v)) s.fields.default = v.map((x) => (typeof x === 'string' && x ? joinAsset(x, name) : x))
      }
      if (isPrimSpec(s)) s.fields._layer = name
      specs[p] = s
    }
    if (!specs['/']) specs['/'] = { specType: SpecType.PseudoRoot, fields: {} }

    // sublayers: weaker than this layer, the first listed strongest
    const subs = flat<string>(specs['/'].fields.subLayers)
    for (const sub of subs) {
      const resolved = joinAsset(sub, name)
      const arc: Arc = { kind: 'sublayer', asset: sub, layer: name, status: 'missing', resolved }
      this.arcs.push(arc)
      const subSpecs = await this.load(resolved, arc, stack, 'sublayer')
      if (subSpecs) this.mergeLayer(specs, subSpecs)
    }

    this.applyVariants(specs)

    // arcs on prims, outermost first (an arc on a parent brings children the inner arcs then see)
    const withArcs = Object.keys(specs)
      .filter((p) => specs[p].specType === SpecType.Prim && ARC_FIELDS.some((f) => specs[p].fields[f] !== undefined))
      .sort((a, b) => a.split('/').length - b.split('/').length)
    for (const prim of withArcs) {
      const spec = specs[prim]
      if (!spec) continue
      await this.resolveArcs(specs, prim, spec, name, stack)
    }
    return specs
  }

  private mergeLayer(dst: Specs, src: Specs): void {
    for (const p in src) {
      if (p === '/') {
        // layer metadata stays the root layer's; only the root prims are unioned
        const have = flat<string>(dst['/'].fields.primChildren)
        dst['/'].fields.primChildren = [...have, ...flat<string>(src['/'].fields.primChildren).filter((c) => !have.includes(c))]
        continue
      }
      const d = dst[p]
      if (!d) {
        dst[p] = cloneSpec(src[p])
        this.budget(1)
      } else mergeWeaker(d, src[p])
    }
  }

  /** Copies the subtree `from` of `src` under `to` in `dst`, as weaker opinions. */
  private graft(dst: Specs, src: Specs, from: string, to: string, origin: string | null): void {
    const map = (p: string) => reroot(p, from, to) ?? p
    for (const p of Object.keys(src)) {
      if (p === '/') continue
      const q = reroot(p, from, to)
      if (q === null) continue
      const s = cloneSpec(src[p], map)
      if (q === to) for (const f of ARC_FIELDS) delete s.fields[f]
      if (isPrimSpec(s) && q !== to && origin) s.fields._from = origin
      const d = dst[q]
      if (!d) {
        dst[q] = s
        this.budget(1)
      } else mergeWeaker(d, s)
      if (q !== to && isPrimSpec(s)) {
        // make sure the parent lists it
        const parent = dst[parentOf(q)]
        if (parent && parentOf(q) !== to) {
          const kids = flat<string>(parent.fields.primChildren)
          if (!kids.includes(nameOf(q))) parent.fields.primChildren = [...kids, nameOf(q)]
        }
      }
    }
  }

  private async resolveArcs(specs: Specs, prim: string, spec: Spec, layerName: string, stack: string[]): Promise<void> {
    const f = spec.fields
    // inherits and specializes: classes in the same (flattened) layer
    for (const kind of ['inherits', 'specializes'] as const) {
      for (const t of flat<string | { path?: string }>(f[kind])) {
        const target = typeof t === 'string' ? t : (t?.path ?? '')
        const arc: Arc = { kind, asset: '', target, prim, layer: layerName, status: 'internal' }
        this.arcs.push(arc)
        if (!specs[target] || target === prim || prim.startsWith(target + '/')) {
          arc.status = 'missing'
          continue
        }
        this.graft(specs, specs, target, prim, null)
      }
    }
    for (const kind of ['references', 'payload'] as const) {
      for (const ref of refsOf(f[kind])) {
        const arc: Arc = { kind: kind === 'payload' ? 'payload' : 'reference', asset: ref.assetPath, target: ref.primPath, prim, layer: layerName, status: 'missing' }
        this.arcs.push(arc)
        let src: Specs | null
        if (!ref.assetPath) {
          arc.status = 'internal'
          src = specs
        } else {
          const resolved = joinAsset(ref.assetPath, layerName)
          arc.resolved = resolved
          if (!/\.(usd|usda|usdc|usdz)$/i.test(resolved.replace(/[?#].*$/, ''))) {
            arc.status = 'skipped'
            arc.note = 'not a USD layer'
            continue
          }
          src = await this.load(resolved, arc, stack, arc.kind)
        }
        if (!src) continue
        let target = ref.primPath
        if (!target) {
          const dp = src['/']?.fields.defaultPrim
          const first = flat<string>(src['/']?.fields.primChildren)[0]
          target = dp ? `/${String(dp).replace(/^\//, '')}` : first ? `/${first}` : undefined
        }
        if (!target || !src[target]) {
          arc.status = 'failed'
          arc.note = target ? `no prim ${target}` : 'no default prim'
          continue
        }
        if (src === specs && (target === prim || prim.startsWith(target + '/') || target.startsWith(prim + '/'))) {
          arc.status = 'cycle'
          continue
        }
        this.graft(specs, src, target, prim, src === specs ? null : (arc.resolved ?? layerName))
      }
    }
    for (const k of ARC_FIELDS) {
      if (k in f) {
        f[`_${k}`] = f[k]
        delete f[k]
      }
    }
  }

  /** Applies the selected variant of every variant set (selection, else the first variant) and removes
   *  the variant specs. Nested variant sets are applied in later rounds. */
  private applyVariants(specs: Specs): void {
    for (let round = 0; round < 8; round++) {
      const prims = Object.keys(specs).filter((p) => isPrimSpec(specs[p]) && Array.isArray(specs[p].fields.variantSetChildren) && !p.includes('{'))
      if (!prims.length) break
      for (const prim of prims) {
        const f = specs[prim].fields
        const sets = f.variantSetChildren as string[]
        delete f.variantSetChildren
        for (const set of sets) {
          const options = flat<string>(specs[`${prim}/{${set}=}`]?.fields.variantChildren)
          const sel = (f.variantSelection as Record<string, string> | undefined)?.[set] ?? options[0]
          this.variants.push({ prim, set, selection: sel ?? '', options })
          if (!sel) continue
          const vpath = `${prim}/{${set}=${sel}}`
          if (!specs[vpath]) continue
          // variant contents: children and properties of the variant spec land on the prim
          const sub: Specs = Object.create(null)
          for (const p in specs) {
            if (p === vpath) sub[p] = specs[p]
            else if (p.startsWith(vpath + '/') || p.startsWith(vpath + '.')) sub[p] = specs[p]
          }
          // a variant set nested in the variant comes along and is applied in the next round
          this.graft(specs, sub, vpath, prim, null)
        }
        for (const p of Object.keys(specs)) if (p.startsWith(prim + '/{')) delete specs[p]
      }
    }
    // variant specs left over (sets on prims inside variants beyond the rounds)
    for (const p of Object.keys(specs)) if (p.includes('{')) delete specs[p]
  }
}

export class StageLimitError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'StageLimitError'
  }
}

/** Flattens the root layer and everything it pulls in. */
export async function composeStage(rootName: string, root: Layer, source: LayerSource, limits: StageLimits = DEFAULT_LIMITS, rootSource: 'file' | 'package' = 'file'): Promise<Composed> {
  const c = new Composer(source, limits)
  c.layers.push({ name: rootName, format: root.format, version: root.version, specs: Object.keys(root.specsByPath).length, role: 'root', source: rootSource })
  const specs = await c.flatten(rootName, root, [rootName])
  return { specs, arcs: c.arcs, layers: c.layers, problems: c.problems, variants: c.variants }
}

// --------------------------------------------------------------------------------------------- reading

/** An attribute's value: its default, else its first time sample. */
export function attr(specs: Specs, prim: string, name: string): unknown {
  const s = specs[`${prim}.${name}`]
  if (!s) return undefined
  if (s.fields.default !== undefined) return s.fields.default
  const ts = s.fields.timeSamples as { values?: unknown[] } | undefined
  return ts?.values?.[0]
}

export function rel(specs: Specs, prim: string, name: string): string[] {
  const s = specs[`${prim}.${name}`]
  return s ? flat<string>(s.fields.targetPaths) : []
}

export interface StageMeta {
  defaultPrim?: string
  upAxis: 'Y' | 'Z'
  upAxisAuthored: boolean
  metersPerUnit: number
  metersPerUnitAuthored: boolean
  timeCodesPerSecond?: number
  framesPerSecond?: number
  startTimeCode?: number
  endTimeCode?: number
  documentation?: string
  comment?: string
  customLayerData?: Record<string, unknown>
  subLayers: string[]
}

export function stageMeta(root: Layer): StageMeta {
  const f = root.specsByPath['/']?.fields ?? {}
  const up = String(f.upAxis ?? '').toUpperCase()
  const mpu = Number(f.metersPerUnit)
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)
  return {
    defaultPrim: f.defaultPrim ? String(f.defaultPrim) : undefined,
    upAxis: up === 'Z' ? 'Z' : 'Y',
    upAxisAuthored: up === 'Y' || up === 'Z',
    metersPerUnit: Number.isFinite(mpu) && mpu > 0 ? mpu : 0.01,
    metersPerUnitAuthored: Number.isFinite(mpu) && mpu > 0,
    timeCodesPerSecond: num(f.timeCodesPerSecond),
    framesPerSecond: num(f.framesPerSecond),
    startTimeCode: num(f.startTimeCode),
    endTimeCode: num(f.endTimeCode),
    documentation: typeof f.documentation === 'string' ? f.documentation : undefined,
    comment: typeof f.comment === 'string' ? f.comment : undefined,
    customLayerData: f.customLayerData && typeof f.customLayerData === 'object' ? (f.customLayerData as Record<string, unknown>) : undefined,
    subLayers: flat<string>(f.subLayers).map(String)
  }
}

/** A unit name for metersPerUnit. */
export function unitName(mpu: number): string {
  const known: [number, string][] = [
    [1, 'm'],
    [0.01, 'cm'],
    [0.001, 'mm'],
    [0.1, 'dm'],
    [1000, 'km'],
    [0.0254, 'in'],
    [0.3048, 'ft'],
    [0.9144, 'yd']
  ]
  for (const [v, n] of known) if (Math.abs(mpu - v) <= v * 1e-6) return n
  return `× ${mpu} m`
}

export interface PrimNode {
  path: string
  name: string
  type: string
  specifier: 'def' | 'over' | 'class'
  apis: string[]
  kind?: string
  active: boolean
  instanceable: boolean
  /** Layer the prim came from when it is not the root layer (reference, payload, sublayer). */
  from?: string
  children: PrimNode[]
}

/** The prim hierarchy (variant contents applied). At most `max` prims; `total` counts them all. */
export function primTree(specs: Specs, max = 50_000): { roots: PrimNode[]; total: number; shown: number } {
  let total = 0
  let shown = 0
  const build = (path: string, depth: number): PrimNode | null => {
    const s = specs[path]
    if (!s || !isPrimSpec(s)) return null
    total++
    const f = s.fields
    const node: PrimNode = {
      path,
      name: nameOf(path),
      type: String(f.typeName ?? ''),
      specifier: f.specifier === 1 ? 'over' : f.specifier === 2 ? 'class' : 'def',
      apis: flat<string>(f.apiSchemas).map(String),
      kind: f.kind ? String(f.kind) : undefined,
      active: f.active !== false,
      instanceable: f.instanceable === true,
      from: f._from ? String(f._from) : undefined,
      children: []
    }
    if (shown < max) shown++
    if (depth > 400) return node
    for (const c of flat<string>(f.primChildren)) {
      const child = build(path === '/' ? `/${c}` : `${path}/${c}`, depth + 1)
      if (child && shown <= max) node.children.push(child)
    }
    return node
  }
  const roots: PrimNode[] = []
  for (const c of flat<string>(specs['/']?.fields.primChildren)) {
    const n = build(`/${c}`, 0)
    if (n) roots.push(n)
  }
  return { roots, total, shown }
}

// --------------------------------------------------------------------------------------------- physics

export interface Drive {
  axis: string
  type?: string
  stiffness?: number
  damping?: number
  maxForce?: number
  targetPosition?: number
  targetVelocity?: number
}

export interface JointInfo {
  path: string
  type: string
  body0?: string
  body1?: string
  axis?: string
  lower?: number
  upper?: number
  /** 'deg' for angular limits, 'distance' for prismatic limits in stage units. */
  limitUnit?: 'deg' | 'distance'
  drives: Drive[]
  enabled: boolean
  excludeFromArticulation: boolean
  apis: string[]
  /** physxJoint:… attributes. */
  physx: Record<string, unknown>
}

export interface Physics {
  scenes: { path: string; gravityDirection?: number[]; gravityMagnitude?: number }[]
  articulations: { path: string; apis: string[]; attrs: Record<string, unknown> }[]
  bodies: { path: string; mass?: number; kinematic: boolean; enabled: boolean; apis: string[] }[]
  colliders: { path: string; type: string; approximation?: string; enabled: boolean }[]
  joints: JointInfo[]
  materials: { path: string; staticFriction?: number; dynamicFriction?: number; restitution?: number; density?: number }[]
  /** Distinct PhysX / Isaac schema names applied anywhere. */
  physxApis: string[]
  /** Why the stage looks like an Isaac Sim asset (empty: it does not). */
  isaac: { what: 'schemas' | 'attributes' | 'types' | 'layerData'; items: string[] }[]
}

const JOINT_TYPES = /^(Physics(Revolute|Prismatic|Fixed|Spherical|Distance)?Joint|PhysxPhysics\w*Joint|Physx\w*Joint)$/
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)

export function physicsSummary(specs: Specs, meta?: StageMeta): Physics {
  const out: Physics = { scenes: [], articulations: [], bodies: [], colliders: [], joints: [], materials: [], physxApis: [], isaac: [] }
  const physx = new Set<string>()
  const isaacTypes = new Set<string>()
  const physxAttrs = new Set<string>()
  for (const path in specs) {
    const s = specs[path]
    if (s.specType === SpecType.Attribute || s.specType === SpecType.Relationship) {
      const n = path.slice(path.lastIndexOf('.') + 1)
      if (/^(physx|isaac)\w*:/i.test(n)) physxAttrs.add(n.split(':')[0])
      continue
    }
    if (!isPrimSpec(s)) continue
    const f = s.fields
    const type = String(f.typeName ?? '')
    const apis = flat<string>(f.apiSchemas).map(String)
    for (const a of apis) if (/^(Physx|Isaac)/.test(a)) physx.add(a.split(':')[0])
    if (/^(Isaac|Physx|OmniGraph)/.test(type)) isaacTypes.add(type)
    if (type === 'PhysicsScene') {
      const g = attr(specs, path, 'physics:gravityDirection')
      out.scenes.push({ path, gravityDirection: Array.isArray(g) || ArrayBuffer.isView(g) ? Array.from(g as ArrayLike<number>) : undefined, gravityMagnitude: num(attr(specs, path, 'physics:gravityMagnitude')) })
    }
    if (apis.includes('PhysicsArticulationRootAPI') || apis.includes('PhysxArticulationAPI')) {
      const attrs: Record<string, unknown> = {}
      for (const k of ['physxArticulation:solverPositionIterationCount', 'physxArticulation:solverVelocityIterationCount', 'physxArticulation:enabledSelfCollisions', 'physxArticulation:articulationEnabled']) {
        const v = attr(specs, path, k)
        if (v !== undefined) attrs[k.split(':')[1]] = v
      }
      out.articulations.push({ path, apis: apis.filter((a) => /Articulation/.test(a)), attrs })
    }
    if (apis.includes('PhysicsRigidBodyAPI')) {
      out.bodies.push({
        path,
        mass: num(attr(specs, path, 'physics:mass')),
        kinematic: attr(specs, path, 'physics:kinematicEnabled') === true,
        enabled: attr(specs, path, 'physics:rigidBodyEnabled') !== false,
        apis: apis.filter((a) => /RigidBody|Mass/.test(a))
      })
    }
    if (apis.includes('PhysicsCollisionAPI')) {
      const appr = attr(specs, path, 'physics:approximation')
      out.colliders.push({ path, type: type || 'Xform', approximation: apis.includes('PhysicsMeshCollisionAPI') && typeof appr === 'string' ? appr : undefined, enabled: attr(specs, path, 'physics:collisionEnabled') !== false })
    }
    if (apis.includes('PhysicsMaterialAPI')) {
      out.materials.push({
        path,
        staticFriction: num(attr(specs, path, 'physics:staticFriction')),
        dynamicFriction: num(attr(specs, path, 'physics:dynamicFriction')),
        restitution: num(attr(specs, path, 'physics:restitution')),
        density: num(attr(specs, path, 'physics:density'))
      })
    }
    if (JOINT_TYPES.test(type)) {
      const j: JointInfo = {
        path,
        type: type.replace(/^Physics/, ''),
        body0: rel(specs, path, 'physics:body0')[0],
        body1: rel(specs, path, 'physics:body1')[0],
        axis: typeof attr(specs, path, 'physics:axis') === 'string' ? String(attr(specs, path, 'physics:axis')) : undefined,
        lower: num(attr(specs, path, 'physics:lowerLimit')),
        upper: num(attr(specs, path, 'physics:upperLimit')),
        limitUnit: /Revolute/.test(type) ? 'deg' : /Prismatic/.test(type) ? 'distance' : undefined,
        drives: [],
        enabled: attr(specs, path, 'physics:jointEnabled') !== false,
        excludeFromArticulation: attr(specs, path, 'physics:excludeFromArticulation') === true,
        apis,
        physx: {}
      }
      if (/Revolute|Prismatic/.test(type) && j.axis === undefined) j.axis = 'X'
      // drives: DriveAPI:<axis> (angular, linear, rotX … transZ)
      const driveAxes = new Set(apis.filter((a) => a.startsWith('PhysicsDriveAPI:')).map((a) => a.split(':')[1]))
      for (const k in specs) {
        const m = k.startsWith(path + '.drive:') ? /^drive:([^:]+):physics:/.exec(k.slice(path.length + 1)) : null
        if (m) driveAxes.add(m[1])
      }
      for (const a of driveAxes) {
        const g = (n: string) => attr(specs, path, `drive:${a}:physics:${n}`)
        j.drives.push({ axis: a, type: typeof g('type') === 'string' ? String(g('type')) : undefined, stiffness: num(g('stiffness')), damping: num(g('damping')), maxForce: num(g('maxForce')), targetPosition: num(g('targetPosition')), targetVelocity: num(g('targetVelocity')) })
      }
      // limits on a D6 joint: limit:<axis>:physics:low/high
      for (const k in specs) {
        if (!k.startsWith(path + '.')) continue
        const n = k.slice(path.length + 1)
        if (/^physxJoint:/.test(n)) j.physx[n.slice(11)] = attr(specs, path, n)
        const lm = /^limit:([^:]+):physics:(low|high)$/.exec(n)
        if (lm && j.lower === undefined && j.upper === undefined) {
          const lo = num(attr(specs, path, `limit:${lm[1]}:physics:low`))
          const hi = num(attr(specs, path, `limit:${lm[1]}:physics:high`))
          if (lo !== undefined || hi !== undefined) {
            j.lower = lo
            j.upper = hi
            j.axis = j.axis ?? lm[1]
          }
        }
      }
      out.joints.push(j)
    }
  }
  out.physxApis = [...physx].sort()
  if (out.physxApis.length) out.isaac.push({ what: 'schemas', items: out.physxApis })
  if (physxAttrs.size) out.isaac.push({ what: 'attributes', items: [...physxAttrs].sort() })
  if (isaacTypes.size) out.isaac.push({ what: 'types', items: [...isaacTypes].sort() })
  const cld = meta?.customLayerData
  if (cld) {
    const keys = Object.keys(cld).filter((k) => /^(isaac|omni|cameraSettings|renderSettings|navmesh|physicsSettings)/i.test(k))
    if (keys.length) out.isaac.push({ what: 'layerData', items: keys })
  }
  return out
}

// --------------------------------------------------------------------------------------------- statistics

export interface StageStats {
  prims: number
  meshes: number
  gprims: number
  materials: number
  lights: number
  cameras: number
  points: number
  faces: number
  types: [string, number][]
}

export function stageStats(specs: Specs): StageStats {
  const st: StageStats = { prims: 0, meshes: 0, gprims: 0, materials: 0, lights: 0, cameras: 0, points: 0, faces: 0, types: [] }
  const types = new Map<string, number>()
  for (const p in specs) {
    const s = specs[p]
    if (!isPrimSpec(s)) continue
    st.prims++
    const t = String(s.fields.typeName ?? '')
    types.set(t || '(typeless)', (types.get(t || '(typeless)') ?? 0) + 1)
    if (t === 'Mesh') {
      st.meshes++
      const pts = attr(specs, p, 'points') as ArrayLike<number> | undefined
      const fc = attr(specs, p, 'faceVertexCounts') as ArrayLike<number> | undefined
      if (pts && typeof pts.length === 'number') st.points += Math.floor(pts.length / 3)
      if (fc && typeof fc.length === 'number') st.faces += fc.length
    } else if (/^(Cube|Sphere|Cylinder|Cone|Capsule|Plane|Points|BasisCurves|NurbsPatch)$/.test(t)) st.gprims++
    else if (t === 'Material') st.materials++
    else if (/Light$/.test(t)) st.lights++
    else if (t === 'Camera') st.cameras++
  }
  st.types = [...types.entries()].sort((a, b) => b[1] - a[1])
  return st
}

/** Image files the stage's shaders use (anchored asset paths), and which of them are UDIM sets. */
export function textureAssets(specs: Specs): string[] {
  const out = new Set<string>()
  for (const p in specs) {
    const s = specs[p]
    if (s.specType !== SpecType.Attribute || !/^asset$/.test(String(s.fields.typeName ?? ''))) continue
    const v = s.fields.default
    if (typeof v === 'string' && /\.(png|jpe?g|avif|webp|gif|bmp|tga|tiff?|exr|hdr|dds|ktx2?)$/i.test(v)) out.add(v)
  }
  return [...out]
}
