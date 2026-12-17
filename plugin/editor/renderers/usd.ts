/** OpenUSD stages (.usd .usda .usdc .usdz), as used by NVIDIA Isaac Sim, Omniverse and Pixar's USD tools.
 *
 *  The content decides the encoding (a `.usd` file may be text or binary): text layers (`#usda`) are read by
 *  usd/usda.js, binary "crate" layers (`PXR-USDC`, LZ4-compressed sections) by three.js's USDCParser with the
 *  value types a stage summary needs added (usd/crate.js), USDZ packages are unzipped (their first entry is
 *  the root layer, the rest are layers and textures). Parsing runs in a module worker (usd/worker.js) with a
 *  time limit. usd/stage.ts then flattens the stage: sublayers, references, payloads, inherits and the
 *  selected variants; three.js's USDComposer (vendor/usd.js, sharing vendor/three.js) builds the scene the
 *  3D viewer (model3d.ts) shows, Z-up turned and labelled in the stage's units.
 *
 *  Beside the 3D view: the prim tree (types, applied API schemas, where a prim came from), stage metadata,
 *  a physics summary for simulation assets (articulation roots, rigid bodies, colliders, revolute/prismatic/
 *  fixed joints with their bodies, limits and drives, PhysX/Isaac schemas), and the composition arcs. Layers
 *  and textures outside the file load from the folder the user hands over (📁 or drop, core/companions.ts);
 *  what is still missing is listed. */
import { formatBytes } from '../core/i18n.ts'
import { companionControls, companionFiles } from '../core/companions.ts'
import { locateSelf, resolveRef } from '../core/refs.ts'
import { PreviewError, type PreviewContext } from '../core/types.ts'
import { h, showLoading } from '../core/ui.ts'
import { adoptStyle } from './media/styles.ts'
import { createPage, embed, heading, kvTable, note, type Tab } from './prop/view.ts'
import type { Layer, ParsedFile } from './usd/layers.js'
import {
  composeStage,
  flat,
  physicsSummary,
  primTree,
  stageMeta,
  stageStats,
  StageLimitError,
  textureAssets,
  unitName,
  joinAsset,
  type Arc,
  type Composed,
  type LayerSource,
  type Physics,
  type PrimNode,
  type StageMeta
} from './usd/stage.ts'

const MAX_BYTES = 512 * 1024 * 1024
const MAX_SIDE_BYTES = 512 * 1024 * 1024
const PARSE_TIMEOUT_MS = 60_000
const COMPOSE_TIMEOUT_MS = 90_000

type Tr = PreviewContext['tr']

export async function render(ctx: PreviewContext): Promise<void | (() => void)> {
  const { tr, bytes, signal } = ctx
  if (bytes.byteLength > MAX_BYTES) throw new PreviewError('too-large', tr(`파일이 너무 큽니다 (${formatBytes(bytes.byteLength)}).`, `This file is too large (${formatBytes(bytes.byteLength)}).`))
  if (bytes.byteLength === 0) throw new PreviewError('empty', tr('빈 파일입니다.', 'The file is empty.'))
  showLoading(ctx.root, tr('USD 스테이지를 읽는 중…', 'Reading the USD stage…'))
  const parser = new Parser(signal)
  signal.addEventListener('abort', () => parser.close(), { once: true })
  try {
    const name = `stage.${ctx.fileType || 'usd'}`
    const file = await parser.parse(bytes, name, tr)
    if (signal.aborted) return
    const rootLayer = file.layers[file.root]
    const selfPath = companionFiles().length ? await locateSelf(bytes, /\.usd[acz]?$/i) : undefined
    const images: Record<string, Uint8Array> = { ...file.images }
    let sideBytes = 0
    const source: LayerSource = async (logical) => {
      if (signal.aborted) return { failed: 'aborted' }
      if (file.kind === 'usdz') {
        const key = packageKey(file, logical)
        if (key) return { layer: file.layers[key], source: 'package', name: key }
      }
      const c = resolveRef(logical, selfPath)
      if (!c) return { missing: true }
      if (c.file.size > MAX_SIDE_BYTES || sideBytes + c.file.size > MAX_SIDE_BYTES * 2) return { failed: tr('파일이 너무 큽니다', 'too large') }
      sideBytes += c.file.size
      let b: Uint8Array
      try {
        b = new Uint8Array(await c.file.arrayBuffer())
      } catch {
        return { failed: tr('읽을 수 없습니다', 'unreadable') }
      }
      try {
        const sub = await parser.parse(b, c.path, tr)
        // a referenced package: its root layer, and its images as if it were a folder
        for (const [k, v] of Object.entries(sub.images)) images[joinAsset(k, logical)] = v
        return { layer: sub.layers[sub.root], source: 'folder' }
      } catch (e) {
        return { failed: (e as Error & { hint?: string }).hint ?? (e as Error).message }
      }
    }
    let composed: Composed
    try {
      composed = await withTimeout(composeStage(file.root, rootLayer, source, undefined, 'file'), COMPOSE_TIMEOUT_MS, () =>
        tr('스테이지 구성이 너무 오래 걸려 중지했습니다.', 'Composing the stage took too long and was stopped.')
      )
    } catch (e) {
      if (e instanceof StageLimitError) throw new PreviewError('too-large', tr(`스테이지가 너무 큽니다: ${e.message}.`, `The stage is too large: ${e.message}.`))
      throw e
    }
    if (signal.aborted) return
    // textures in the folder the user handed over
    const wanted = textureAssets(composed.specs)
    for (const t of wanted) {
      if (images[t] || Object.keys(images).some((k) => k.endsWith('/' + t) || t.endsWith('/' + k))) continue
      const c = resolveRef(t, selfPath)
      if (!c || c.file.size > 64 * 1024 * 1024) continue
      try {
        images[t] = new Uint8Array(await c.file.arrayBuffer())
      } catch {
        // unreadable: listed as missing
      }
    }
    parser.close()
    return showStage(ctx, file, rootLayer, composed, images, wanted)
  } catch (err) {
    parser.close()
    if (signal.aborted) return
    throw err
  }
}

/** The package entry for a logical layer path: exact, then by path tail. */
function packageKey(file: ParsedFile, logical: string): string | null {
  const want = logical.replace(/^\.\//, '').toLowerCase()
  const keys = Object.keys(file.layers)
  return keys.find((k) => k.toLowerCase() === want) ?? keys.find((k) => k.toLowerCase().endsWith('/' + want) || want.endsWith('/' + k.toLowerCase())) ?? null
}

function withTimeout<T>(p: Promise<T>, ms: number, message: () => string): Promise<T> {
  let timer: ReturnType<typeof setTimeout>
  return Promise.race([
    p.finally(() => clearTimeout(timer)),
    new Promise<T>((_, reject) => {
      timer = setTimeout(() => reject(new PreviewError('timeout', message())), ms)
    })
  ])
}

// --------------------------------------------------------------------------------------------- parsing

/** Parses files in a module worker (one per preview), or on this thread when workers are unavailable. */
class Parser {
  private worker: Worker | null = null
  private ready: Promise<boolean> | null = null
  private seq = 0
  private readonly pending = new Map<number, { resolve: (f: ParsedFile) => void; reject: (e: Error) => void }>()

  constructor(private readonly signal: AbortSignal) {}

  private start(): Promise<boolean> {
    if (this.ready) return this.ready
    this.ready = new Promise<boolean>((resolve) => {
      let w: Worker
      try {
        w = new Worker(new URL('./usd/worker.js', import.meta.url), { type: 'module' })
      } catch (err) {
        console.warn('usd: worker unavailable, parsing on the main thread', err)
        resolve(false)
        return
      }
      this.worker = w
      let loaded = false
      w.onmessage = (e: MessageEvent<{ loaded?: boolean; id?: number; ok?: boolean; file?: ParsedFile; code?: string; message?: string }>) => {
        const d = e.data
        if (d.loaded) {
          loaded = true
          resolve(true)
          return
        }
        const p = this.pending.get(d.id ?? -1)
        if (!p) return
        this.pending.delete(d.id!)
        if (d.ok && d.file) p.resolve(d.file)
        else p.reject(Object.assign(new Error(d.message ?? 'parse failed'), { code: d.code ?? 'damaged' }))
      }
      w.onerror = (e) => {
        e.preventDefault()
        if (!loaded) {
          // module workers unavailable: parse here
          this.worker = null
          w.terminate()
          resolve(false)
          return
        }
        this.fail(new Error(e.message || 'the parser stopped (out of memory?)'))
      }
    })
    return this.ready
  }

  private fail(err: Error): void {
    for (const p of this.pending.values()) p.reject(err)
    this.pending.clear()
    this.worker?.terminate()
    this.worker = null
    this.ready = null
  }

  async parse(bytes: Uint8Array, name: string, tr: Tr): Promise<ParsedFile> {
    let file: ParsedFile
    try {
      file = (await this.start()) && this.worker ? await this.viaWorker(bytes, name) : await parseHere(bytes, name)
    } catch (err) {
      throw toPreviewError(err as Error & { code?: string }, tr)
    }
    if (!file.layers[file.root]) throw new PreviewError('damaged', tr('루트 레이어를 읽을 수 없습니다.', 'The root layer could not be read.'))
    return file
  }

  private viaWorker(bytes: Uint8Array, name: string): Promise<ParsedFile> {
    const id = ++this.seq
    return new Promise<ParsedFile>((resolve, reject) => {
      const timer = setTimeout(() => this.fail(Object.assign(new Error('timeout'), { code: 'timeout' })), PARSE_TIMEOUT_MS)
      this.pending.set(id, {
        resolve: (f) => {
          clearTimeout(timer)
          resolve(f)
        },
        reject: (e) => {
          clearTimeout(timer)
          reject(e)
        }
      })
      // a copy: the caller keeps its bytes (ctx.bytes must stay intact)
      this.worker!.postMessage({ id, bytes: bytes.slice(), name })
    })
  }

  close(): void {
    this.fail(Object.assign(new Error('closed'), { code: 'aborted' }))
  }
}

async function parseHere(bytes: Uint8Array, name: string): Promise<ParsedFile> {
  await new Promise((r) => setTimeout(r, 0))
  const { parseFile } = await import('./usd/layers.js')
  return parseFile(bytes, name)
}

function toPreviewError(err: Error & { code?: string }, tr: Tr): Error {
  if (err instanceof PreviewError) return err
  const msg = err.message ?? String(err)
  switch (err.code) {
    case 'not-usd':
      return new PreviewError('not-usd', tr('USD 파일이 아닙니다: 바이너리(PXR-USDC), 텍스트(#usda), USDZ(zip) 어느 형식도 아닙니다.', 'This is not a USD file: it is neither binary (PXR-USDC), text (#usda) nor a USDZ package (zip).'))
    case 'too-large':
      return new PreviewError('too-large', tr(`파일이 너무 큽니다: ${msg}.`, `This file is too large: ${msg}.`))
    case 'timeout':
      return new PreviewError('timeout', tr('USD 파일을 읽는 데 너무 오래 걸려 중지했습니다. 파일이 손상되었을 수 있습니다.', 'Reading this USD file took too long and was stopped. It may be damaged.'))
    case 'unsupported':
      return new PreviewError('unsupported', tr(`지원하지 않는 USD 변형입니다: ${msg}.`, `This USD variant is not supported: ${msg}.`))
    case 'aborted':
      return err
    default:
      return new PreviewError('damaged', tr(`USD 파일을 읽을 수 없습니다. 손상되었거나 지원하지 않는 변형입니다 (${msg}).`, `Cannot read this USD file. It is damaged or uses an unsupported variant (${msg}).`))
  }
}

// --------------------------------------------------------------------------------------------- page

const CSS = `
.fp-usd-table-wrap { overflow-x: auto; margin: 0 0 8px; }
.fp-usd-table { border-collapse: collapse; font-size: 12.5px; min-width: 100%; }
.fp-usd-table th, .fp-usd-table td { text-align: left; vertical-align: top; padding: 4px 8px; border-bottom: 1px solid var(--orca-border, #e5e5e5); }
.fp-usd-table th { font-weight: 500; color: var(--orca-muted-foreground, #666); white-space: nowrap; position: sticky; top: 0; background: var(--orca-background, #fff); }
.fp-usd-table td { white-space: nowrap; }
.fp-usd-table td.wrap { white-space: normal; overflow-wrap: anywhere; min-width: 200px; }
.fp-usd-table td.num { font-variant-numeric: tabular-nums; white-space: nowrap; }
.fp-usd-table td.path { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 12px; }
.fp-usd-chip { display: inline-block; margin: 1px 4px 1px 0; padding: 0 6px; border-radius: 9px; font-size: 11px; line-height: 17px;
  background: var(--orca-muted, #f1f1f3); color: var(--orca-muted-foreground, #555); border: 1px solid var(--orca-border, #e2e2e2); white-space: nowrap; }
.fp-usd-chip.physx { border-color: #c2410c55; color: #c2410c; }
.fp-usd-chip.physics { border-color: #2563eb55; color: #2563eb; }
.fp-usd-chip.ok { border-color: #15803d55; color: #15803d; }
.fp-usd-chip.warn { border-color: #b4530955; color: #b45309; }
.fp-usd-tree { font-size: 12.5px; }
.fp-usd-tree details { margin-left: 14px; }
.fp-usd-tree > details, .fp-usd-tree > .fp-usd-row { margin-left: 0; }
.fp-usd-tree summary { cursor: pointer; padding: 2px 0; list-style-position: outside; }
.fp-usd-row { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 8px; padding: 2px 0; }
.fp-usd-tree .leaf { margin-left: 14px; padding-left: 14px; }
.fp-usd-name { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; overflow-wrap: anywhere; }
.fp-usd-name.inactive { text-decoration: line-through; opacity: .6; }
.fp-usd-type { color: var(--orca-muted-foreground, #666); }
.fp-usd-from { color: var(--orca-muted-foreground, #777); font-size: 11px; font-style: italic; }
.fp-usd-search { width: 100%; max-width: 420px; box-sizing: border-box; font: inherit; font-size: 12.5px; padding: 5px 8px; margin: 0 0 10px;
  border: 1px solid var(--orca-input, var(--orca-border, #ccc)); border-radius: var(--orca-radius, 6px); background: var(--orca-background, #fff); color: inherit; }
.fp-usd-banner { display: flex; gap: 8px; align-items: flex-start; }
.fp-usd-3d { position: absolute; inset: 0; }
.fp-usd-pre { font: 12px/1.45 ui-monospace, SFMono-Regular, Consolas, monospace; white-space: pre-wrap; overflow-wrap: anywhere; margin: 0 0 8px; padding: 8px;
  background: var(--orca-muted, #f4f4f5); border-radius: var(--orca-radius, 6px); max-height: 320px; overflow: auto; }
@media (max-width: 600px) {
  .fp-usd-table { font-size: 12px; }
  .fp-usd-table th, .fp-usd-table td { padding: 3px 6px; }
  .fp-usd-tree details { margin-left: 10px; }
}
`

function showStage(ctx: PreviewContext, file: ParsedFile, root: Layer, composed: Composed, images: Record<string, Uint8Array>, wanted: string[]): () => void {
  const { tr, signal } = ctx
  adoptStyle('usd', CSS)
  const meta = stageMeta(root)
  const physics = physicsSummary(composed.specs, meta)
  const stats = stageStats(composed.specs)
  const tree = primTree(composed.specs)
  const external = composed.arcs.filter((a) => a.asset && a.status !== 'packaged')
  const missingArcs = composed.arcs.filter((a, k, all) => (a.status === 'missing' || a.status === 'failed') && all.findIndex((b) => b.resolved === a.resolved && b.asset === a.asset) === k)
  const missingTex = wanted.filter((w) => !images[w] && !Object.keys(images).some((k) => k.endsWith('/' + w) || w.endsWith('/' + k)))
  const encoding = file.kind === 'usdz' ? `USDZ (${root.format === 'usdc' ? 'crate' : 'text'} ${root.version})` : root.format === 'usdc' ? `crate ${root.version}` : `usda ${root.version}`
  ctx.toolbar.info(
    [
      'USD',
      encoding,
      `${meta.upAxis}-up`,
      unitName(meta.metersPerUnit),
      tr(`프림 ${stats.prims.toLocaleString()}개`, `${stats.prims.toLocaleString()} prims`),
      physics.isaac.length ? 'Isaac Sim' : physics.joints.length ? tr(`관절 ${physics.joints.length}개`, physics.joints.length === 1 ? '1 joint' : `${physics.joints.length} joints`) : '',
      formatBytes(ctx.bytes.byteLength)
    ]
      .filter(Boolean)
      .join(' · ')
  )
  // 📁: referenced layers and textures from the user's folder
  const cleanups: (() => void)[] = []
  if (external.length || wanted.some((w) => !file.images[w])) {
    cleanups.push(companionControls(ctx, () => ctx.rerender?.(), { what: { ko: 'USD가 참조하는 레이어·텍스처', en: 'layers and textures the stage refers to' } }))
  }
  const hasGeometry = stats.meshes + stats.gprims > 0
  const tabs: Tab[] = [
    { id: '3d', label: tr('3D', '3D'), build: (panel) => view3d(panel, ctx, composed, meta, physics, images, wanted, missingArcs) },
    { id: 'prims', label: tr(`프림 (${tree.total.toLocaleString()})`, `Prims (${tree.total.toLocaleString()})`), build: (panel) => primsPanel(panel, tr, tree) },
    { id: 'physics', label: tr(`물리 (${physics.joints.length + physics.bodies.length})`, `Physics (${physics.joints.length + physics.bodies.length})`), build: (panel) => physicsPanel(panel, tr, physics, meta) },
    { id: 'stage', label: tr('스테이지', 'Stage'), build: (panel) => stagePanel(panel, tr, meta, stats, composed, file) },
    {
      id: 'refs',
      label: tr(`참조 (${composed.arcs.filter((a) => a.asset).length + wanted.length})`, `References (${composed.arcs.filter((a) => a.asset).length + wanted.length})`),
      build: (panel) => refsPanel(panel, tr, composed.arcs, wanted, missingTex, file)
    }
  ]
  createPage(ctx, tabs, hasGeometry || missingArcs.length ? '3d' : 'prims')
  return () => {
    for (const c of cleanups) c()
    void signal
  }
}

// --------------------------------------------------------------------------------------------- 3D

async function view3d(panel: HTMLElement, ctx: PreviewContext, composed: Composed, meta: StageMeta, physics: Physics, images: Record<string, Uint8Array>, wanted: string[], missingArcs: Arc[]): Promise<void> {
  const { tr } = ctx
  panel.style.cssText = 'position:absolute;inset:0;padding:0;max-width:none'
  const host = h('div', 'fp-usd-3d')
  panel.append(host)
  host.append(h('div', 'fp-state', tr('장면을 만드는 중…', 'Building the scene…')))
  await new Promise((r) => setTimeout(r, 0))
  const { buildScene } = await import('./usd/compose.ts')
  let built
  try {
    built = buildScene(composed.specs, images, wanted)
  } catch (err) {
    console.warn('usd: compose failed', err)
    host.replaceChildren(boxed(note(tr(`3D 장면을 만들지 못했습니다: ${(err as Error).message}`, `The 3D scene could not be built: ${(err as Error).message}`), 'warn')))
    return
  }
  let meshes = 0
  built.object.traverse((o) => {
    if ((o as { isMesh?: boolean }).isMesh) meshes++
  })
  if (!meshes) {
    const why = missingArcs.length
      ? tr(
          `표시할 도형이 없습니다. 도형은 참조된 레이어 ${missingArcs.length}개에 있을 수 있습니다: 📁로 폴더를 주면 불러옵니다 ("참조" 탭 참고).`,
          `Nothing to draw here. The geometry may live in ${missingArcs.length} referenced layer(s): hand over the folder with 📁 to load them (see the References tab).`
        )
      : tr('이 스테이지에는 표시할 도형(Mesh, Cube, Sphere …)이 없습니다.', 'This stage has no geometry to draw (Mesh, Cube, Sphere …).')
    host.replaceChildren(boxed(note(why, missingArcs.length ? 'warn' : 'info')))
    return
  }
  const notes: string[] = []
  if (missingArcs.length) notes.push(tr(`참조 레이어 ${missingArcs.length}개 없음 (📁로 폴더 선택)`, `${missingArcs.length} referenced layer(s) missing (pick the folder with 📁)`))
  if (built.missingTextures.length) notes.push(tr(`텍스처 ${built.missingTextures.length}개 없음`, `${built.missingTextures.length} texture(s) missing`))
  if (built.hidden.guides) notes.push(tr(`가이드(충돌 형상 등) ${built.hidden.guides}개 숨김`, `${built.hidden.guides} guide prim(s) (collision shapes …) hidden`))
  if (built.hidden.invisible) notes.push(tr(`보이지 않음 ${built.hidden.invisible}개`, `${built.hidden.invisible} invisible prim(s)`))
  // parts: rigid bodies (robot links), else the default prim's children
  const parts: { name: string; object: import('../../vendor/three.js').Object3D }[] = []
  const bodies = physics.bodies.map((b) => b.path)
  const pick = bodies.length ? bodies : flat<string>(composed.specs[meta.defaultPrim ? `/${meta.defaultPrim}` : '']?.fields.primChildren).map((c) => `/${meta.defaultPrim}/${c}`)
  for (const p of pick.slice(0, 400)) {
    const o = built.byPath.get(p)
    if (o) parts.push({ name: p.slice(p.lastIndexOf('/') + 1), object: o })
  }
  const object = built.object
  await embed(
    ctx,
    host,
    {
      title: tr('USD 스테이지', 'USD stage'),
      bytes: ctx.bytes,
      ext: 'usd',
      render: async (sub) => {
        const { renderObject } = await import('./model3d.ts')
        const close = await renderObject(sub, object, { label: 'USD', units: unitName(meta.metersPerUnit), zUp: meta.upAxis === 'Z', notes: notes.length ? [notes.join(' · ')] : [], parts: parts.length > 1 ? parts : undefined })
        // textures decode after the first frame: draw again when they are in
        void built.textures.then(() => window.dispatchEvent(new Event('resize')))
        return close
      }
    },
    false
  ).ready
}

function boxed(el: HTMLElement): HTMLElement {
  const d = h('div')
  d.style.cssText = 'padding:12px 16px'
  d.append(el)
  return d
}

// --------------------------------------------------------------------------------------------- prims

function chip(text: string, cls = ''): HTMLElement {
  return h('span', `fp-usd-chip${cls ? ' ' + cls : ''}`, text)
}

function apiChip(a: string): HTMLElement {
  return chip(a, /^(Physx|Isaac)/.test(a) ? 'physx' : /^Physics/.test(a) ? 'physics' : '')
}

function primRow(n: PrimNode, tr: Tr): HTMLElement {
  const row = h('span', 'fp-usd-row')
  const name = h('span', `fp-usd-name${n.active ? '' : ' inactive'}`, n.name)
  name.title = n.path
  row.append(name)
  if (n.type) row.append(h('span', 'fp-usd-type', n.type))
  if (n.specifier !== 'def') row.append(chip(n.specifier))
  if (n.kind) row.append(chip(`kind: ${n.kind}`))
  if (n.instanceable) row.append(chip(tr('인스턴스', 'instanceable')))
  if (!n.active) row.append(chip(tr('비활성', 'inactive'), 'warn'))
  for (const a of n.apis) row.append(apiChip(a))
  if (n.from) row.append(h('span', 'fp-usd-from', `← ${n.from}`))
  return row
}

function primsPanel(panel: HTMLElement, tr: Tr, tree: { roots: PrimNode[]; total: number; shown: number }): void {
  if (!tree.roots.length) {
    panel.append(note(tr('스테이지에 프림이 없습니다.', 'The stage has no prims.')))
    return
  }
  const search = h('input', 'fp-usd-search')
  search.type = 'search'
  search.placeholder = tr('이름, 형식, API 스키마로 찾기', 'Filter by name, type or API schema')
  search.setAttribute('aria-label', search.placeholder)
  const box = h('div', 'fp-usd-tree')
  box.setAttribute('role', 'tree')
  panel.append(search, box)
  if (tree.shown < tree.total) panel.prepend(note(tr(`프림 ${tree.total.toLocaleString()}개 중 ${tree.shown.toLocaleString()}개만 표시합니다.`, `Showing ${tree.shown.toLocaleString()} of ${tree.total.toLocaleString()} prims.`), 'warn'))
  const draw = (nodes: PrimNode[], into: HTMLElement, depth: number) => {
    for (const n of nodes) {
      if (!n.children.length) {
        const leaf = primRow(n, tr)
        leaf.classList.add('leaf')
        into.append(leaf)
        continue
      }
      const d = h('details')
      d.open = depth < 2
      const s = h('summary')
      s.append(primRow(n, tr))
      d.append(s)
      let drawn = false
      const fill = () => {
        if (drawn) return
        drawn = true
        draw(n.children, d, depth + 1)
      }
      if (d.open) fill()
      else d.addEventListener('toggle', fill, { once: true })
      into.append(d)
    }
  }
  draw(tree.roots, box, 0)
  const all: PrimNode[] = []
  const collect = (ns: PrimNode[]) => {
    for (const n of ns) {
      all.push(n)
      collect(n.children)
    }
  }
  collect(tree.roots)
  let timer: ReturnType<typeof setTimeout> | undefined
  search.addEventListener('input', () => {
    clearTimeout(timer)
    timer = setTimeout(() => {
      const q = search.value.trim().toLowerCase()
      box.replaceChildren()
      if (!q) {
        draw(tree.roots, box, 0)
        return
      }
      const hits = all.filter((n) => n.path.toLowerCase().includes(q) || n.type.toLowerCase().includes(q) || n.apis.some((a) => a.toLowerCase().includes(q)))
      for (const n of hits.slice(0, 1000)) {
        const row = primRow({ ...n, name: n.path }, tr)
        row.classList.add('leaf')
        row.style.marginLeft = '0'
        row.style.paddingLeft = '0'
        box.append(row)
      }
      if (!hits.length) box.append(note(tr('일치하는 프림이 없습니다.', 'No prim matches.')))
      else if (hits.length > 1000) box.append(note(tr(`… 외 ${hits.length - 1000}개`, `… and ${hits.length - 1000} more`)))
    }, 150)
  })
}

// --------------------------------------------------------------------------------------------- physics

const fmt = (v: number | undefined, digits = 4): string => {
  if (v === undefined || !Number.isFinite(v)) return v === Infinity ? '∞' : v === -Infinity ? '−∞' : ''
  if (Math.abs(v) >= 1e15) return v > 0 ? '∞' : '−∞'
  return String(Number(v.toPrecision(digits)))
}
const short = (p: string | undefined): string => (p ? p.slice(p.lastIndexOf('/') + 1) || p : '—')

function table(headers: string[], rows: (string | HTMLElement)[][], classes: string[] = []): HTMLElement {
  const wrap = h('div', 'fp-usd-table-wrap')
  const t = h('table', 'fp-usd-table')
  const head = h('tr')
  for (const x of headers) {
    const th = h('th', undefined, x)
    th.scope = 'col'
    head.append(th)
  }
  const thead = h('thead')
  thead.append(head)
  const tb = h('tbody')
  for (const r of rows.slice(0, 5000)) {
    const tr = h('tr')
    r.forEach((c, k) => {
      const td = h('td', classes[k] || undefined)
      if (typeof c === 'string') td.textContent = c
      else td.append(c)
      tr.append(td)
    })
    tb.append(tr)
  }
  t.append(thead, tb)
  wrap.append(t)
  if (rows.length > 5000) wrap.append(h('div', undefined, `… +${rows.length - 5000}`))
  return wrap
}

function pathCell(p: string | undefined): HTMLElement {
  const s = h('span', undefined, short(p))
  if (p) s.title = p
  return s
}

function physicsPanel(panel: HTMLElement, tr: Tr, ph: Physics, meta: StageMeta): void {
  const unit = unitName(meta.metersPerUnit)
  const any = ph.scenes.length + ph.articulations.length + ph.bodies.length + ph.colliders.length + ph.joints.length + ph.materials.length
  if (ph.isaac.length) {
    const list = (items: string[]) => `${items.slice(0, 8).join(', ')}${items.length > 8 ? ' …' : ''}`
    const why = ph.isaac
      .map((r) =>
        r.what === 'schemas'
          ? tr(`PhysX 스키마: ${list(r.items)}`, `PhysX schemas: ${list(r.items)}`)
          : r.what === 'attributes'
            ? tr(`PhysX/Isaac 속성: ${list(r.items)}`, `PhysX/Isaac attributes: ${list(r.items)}`)
            : r.what === 'types'
              ? tr(`Isaac/Omniverse 프림 형식: ${list(r.items)}`, `Isaac/Omniverse prim types: ${list(r.items)}`)
              : tr(`customLayerData 항목: ${list(r.items)}`, `customLayerData entries: ${list(r.items)}`)
      )
      .join(' · ')
    panel.append(note(tr(`Isaac Sim(Omniverse PhysX) 자산으로 보입니다 — ${why}.`, `This looks like an Isaac Sim (Omniverse PhysX) asset — ${why}.`)))
  } else if (any) {
    panel.append(note(tr('UsdPhysics 스키마로 기술된 시뮬레이션 자산입니다 (PhysX/Isaac 전용 스키마는 없음).', 'A simulation asset described with UsdPhysics schemas (no PhysX/Isaac-specific schemas).')))
  }
  if (!any) {
    panel.append(note(tr('이 스테이지에는 물리 정보(UsdPhysics: 강체, 충돌체, 관절)가 없습니다.', 'This stage has no physics (UsdPhysics rigid bodies, colliders or joints).')))
    return
  }
  const counts: [string, string | number][] = [
    [tr('관절', 'Joints'), ph.joints.length],
    [tr('강체', 'Rigid bodies'), ph.bodies.length],
    [tr('충돌체', 'Colliders'), ph.colliders.length],
    [tr('관절 구조 루트', 'Articulation roots'), ph.articulations.map((a) => a.path).join(', ') || '—'],
    [tr('물리 재질', 'Physics materials'), ph.materials.length],
    ['PhysX / Isaac', ph.physxApis.join(', ') || '—']
  ]
  panel.append(kvTable(counts))
  if (ph.joints.length) {
    panel.append(heading(tr(`관절 (${ph.joints.length})`, `Joints (${ph.joints.length})`)))
    const rows = ph.joints.map((j) => {
      const limit = j.lower === undefined && j.upper === undefined ? (/(Revolute|Prismatic)/.test(j.type) ? tr('없음 (연속)', 'none (continuous)') : '') : `${fmt(j.lower) || '−∞'} … ${fmt(j.upper) || '∞'} ${j.limitUnit === 'deg' ? '°' : j.limitUnit === 'distance' ? unit : ''}`
      const drives = j.drives
        .map((d) => {
          const parts = [
            d.stiffness !== undefined ? `K=${fmt(d.stiffness)}` : '',
            d.damping !== undefined ? `D=${fmt(d.damping)}` : '',
            d.maxForce !== undefined ? `max ${fmt(d.maxForce)}` : '',
            d.targetPosition !== undefined ? tr(`목표 위치 ${fmt(d.targetPosition)}`, `target pos ${fmt(d.targetPosition)}`) : '',
            d.targetVelocity !== undefined ? tr(`목표 속도 ${fmt(d.targetVelocity)}`, `target vel ${fmt(d.targetVelocity)}`) : ''
          ].filter(Boolean)
          return `${d.axis}${d.type ? ` (${d.type})` : ''}: ${parts.join(', ')}`
        })
        .join('; ')
      const name = pathCell(j.path)
      const flags = h('span')
      flags.append(name)
      if (!j.enabled) flags.append(' ', chip(tr('꺼짐', 'disabled'), 'warn'))
      if (j.excludeFromArticulation) flags.append(' ', chip(tr('관절 구조 제외', 'excluded'), 'warn'))
      for (const a of j.apis.filter((x) => /^Physx/.test(x))) flags.append(' ', apiChip(a))
      return [flags, j.type, `${short(j.body0)} → ${short(j.body1)}`, j.axis ?? '', limit, drives || '—']
    })
    panel.append(table([tr('이름', 'Name'), tr('형식', 'Type'), 'body0 → body1', tr('축', 'Axis'), tr('한계', 'Limits'), tr('구동', 'Drive')], rows, ['path', '', '', '', 'num', 'wrap']))
  }
  if (ph.articulations.length) {
    panel.append(heading(tr('관절 구조 (Articulation)', 'Articulations')))
    panel.append(
      table(
        [tr('루트 프림', 'Root prim'), tr('스키마', 'Schemas'), tr('설정', 'Settings')],
        ph.articulations.map((a) => {
          const apis = h('span')
          for (const x of a.apis) apis.append(apiChip(x))
          return [pathCell(a.path), apis, Object.entries(a.attrs).map(([k, v]) => `${k} = ${String(v)}`).join(', ') || '—']
        }),
        ['path', '', 'wrap']
      )
    )
  }
  if (ph.bodies.length) {
    panel.append(heading(tr(`강체 (${ph.bodies.length})`, `Rigid bodies (${ph.bodies.length})`)))
    panel.append(
      table(
        [tr('프림', 'Prim'), tr('질량', 'Mass'), tr('상태', 'State')],
        ph.bodies.map((b) => [pathCell(b.path), b.mass !== undefined ? `${fmt(b.mass)} kg` : '—', [b.kinematic ? tr('키네마틱', 'kinematic') : '', b.enabled ? '' : tr('꺼짐', 'disabled')].filter(Boolean).join(', ') || tr('동적', 'dynamic')]),
        ['path', 'num', '']
      )
    )
  }
  if (ph.colliders.length) {
    panel.append(heading(tr(`충돌체 (${ph.colliders.length})`, `Colliders (${ph.colliders.length})`)))
    panel.append(
      table(
        [tr('프림', 'Prim'), tr('형상', 'Shape'), tr('근사', 'Approximation')],
        ph.colliders.map((c) => [pathCell(c.path), c.type + (c.enabled ? '' : ` (${tr('꺼짐', 'disabled')})`), c.approximation ?? (c.type === 'Mesh' ? tr('없음 (삼각형)', 'none (triangles)') : '—')]),
        ['path']
      )
    )
  }
  if (ph.materials.length) {
    panel.append(heading(tr('물리 재질', 'Physics materials')))
    panel.append(
      table(
        [tr('재질', 'Material'), tr('정지 마찰', 'Static friction'), tr('동 마찰', 'Dynamic friction'), tr('반발', 'Restitution'), tr('밀도', 'Density')],
        ph.materials.map((m) => [pathCell(m.path), fmt(m.staticFriction), fmt(m.dynamicFriction), fmt(m.restitution), fmt(m.density)]),
        ['path', 'num', 'num', 'num', 'num']
      )
    )
  }
  if (ph.scenes.length) {
    panel.append(heading(tr('물리 장면', 'Physics scenes')))
    panel.append(
      table(
        [tr('프림', 'Prim'), tr('중력 방향', 'Gravity direction'), tr('중력 크기', 'Gravity magnitude')],
        ph.scenes.map((s) => [pathCell(s.path), s.gravityDirection ? `(${s.gravityDirection.map((x) => fmt(x)).join(', ')})` : tr('기본 (−up)', 'default (−up)'), s.gravityMagnitude !== undefined && s.gravityMagnitude > -1e30 ? `${fmt(s.gravityMagnitude)} ${unit}/s²` : tr('기본 (9.81 m/s²)', 'default (9.81 m/s²)')]),
        ['path', 'num', 'num']
      )
    )
  }
}

// --------------------------------------------------------------------------------------------- stage

function valueText(v: unknown, depth = 0): string {
  if (v === null || v === undefined) return 'None'
  if (typeof v === 'string') return v
  if (typeof v === 'number' || typeof v === 'boolean') return String(v)
  if (ArrayBuffer.isView(v)) return `[${Array.from(v as unknown as ArrayLike<number>).slice(0, 16).join(', ')}${(v as unknown as ArrayLike<number>).length > 16 ? ', …' : ''}]`
  if (Array.isArray(v)) return `[${v.slice(0, 16).map((x) => valueText(x, depth + 1)).join(', ')}${v.length > 16 ? ', …' : ''}]`
  if (typeof v === 'object' && depth < 4) return `{ ${Object.entries(v as Record<string, unknown>).slice(0, 30).map(([k, x]) => `${k}: ${valueText(x, depth + 1)}`).join(', ')} }`
  return '…'
}

function stagePanel(panel: HTMLElement, tr: Tr, meta: StageMeta, stats: ReturnType<typeof stageStats>, composed: Composed, file: ParsedFile): void {
  const time =
    meta.startTimeCode !== undefined || meta.endTimeCode !== undefined
      ? `${fmt(meta.startTimeCode) || '0'} … ${fmt(meta.endTimeCode) || '0'}${meta.timeCodesPerSecond ? ` @ ${fmt(meta.timeCodesPerSecond)} ${tr('코드/초', 'codes/s')}` : ''}`
      : meta.timeCodesPerSecond
        ? `${fmt(meta.timeCodesPerSecond)} ${tr('코드/초', 'codes/s')}`
        : ''
  panel.append(heading(tr('스테이지 메타데이터', 'Stage metadata')))
  panel.append(
    kvTable([
      ['defaultPrim', meta.defaultPrim ?? tr('(없음)', '(none)')],
      ['upAxis', meta.upAxisAuthored ? meta.upAxis : tr(`${meta.upAxis} (기록 없음, 기본값)`, `${meta.upAxis} (not authored: default)`)],
      ['metersPerUnit', meta.metersPerUnitAuthored ? `${meta.metersPerUnit} (${unitName(meta.metersPerUnit)})` : tr('0.01 (기록 없음, 기본값 cm)', '0.01 (not authored: default, cm)')],
      [tr('시간 코드', 'Time codes'), time],
      ['framesPerSecond', meta.framesPerSecond !== undefined ? fmt(meta.framesPerSecond) : ''],
      ['doc', meta.documentation ?? ''],
      [tr('주석', 'Comment'), meta.comment ?? ''],
      ['subLayers', meta.subLayers.join(', ')]
    ])
  )
  if (meta.customLayerData && Object.keys(meta.customLayerData).length) {
    panel.append(heading('customLayerData'))
    panel.append(kvTable(Object.entries(meta.customLayerData).slice(0, 200).map(([k, v]) => [k, valueText(v)])))
  }
  panel.append(heading(tr('구성', 'Contents')))
  panel.append(
    kvTable([
      [tr('프림', 'Prims'), stats.prims.toLocaleString()],
      ['Mesh', stats.meshes ? tr(`${stats.meshes.toLocaleString()}개 · 점 ${stats.points.toLocaleString()} · 면 ${stats.faces.toLocaleString()}`, `${stats.meshes.toLocaleString()} · ${stats.points.toLocaleString()} points · ${stats.faces.toLocaleString()} faces`) : '0'],
      [tr('기본 도형', 'Primitive shapes'), stats.gprims.toLocaleString()],
      [tr('재질', 'Materials'), stats.materials.toLocaleString()],
      [tr('조명', 'Lights'), stats.lights.toLocaleString()],
      [tr('카메라', 'Cameras'), stats.cameras.toLocaleString()],
      [tr('프림 형식', 'Prim types'), stats.types.slice(0, 30).map(([t, n]) => `${t} ×${n}`).join(', ')]
    ])
  )
  if (composed.variants.length) {
    panel.append(heading(tr('변형 (Variant) 선택', 'Variant selections')))
    panel.append(
      table(
        [tr('프림', 'Prim'), tr('변형 세트', 'Variant set'), tr('선택', 'Selection'), tr('선택지', 'Options')],
        composed.variants.map((v) => [pathCell(v.prim), v.set, v.selection, v.options.join(', ')]),
        ['path', '', '', 'wrap']
      )
    )
    panel.append(note(tr('선택된 변형(없으면 첫 변형)으로 보여 줍니다.', 'Shown with the selected variant (or the first one when none is selected).')))
  }
  panel.append(heading(tr('레이어', 'Layers')))
  panel.append(
    table(
      [tr('레이어', 'Layer'), tr('역할', 'Role'), tr('인코딩', 'Encoding'), 'specs', tr('출처', 'Source')],
      composed.layers.map((l) => [
        l.name,
        roleText(l.role, tr),
        `${l.format} ${l.version}`,
        l.specs.toLocaleString(),
        l.source === 'file' ? tr('이 파일', 'this file') : l.source === 'package' ? tr('USDZ 패키지', 'USDZ package') : tr('선택한 폴더', 'picked folder')
      ]),
      ['path', '', '', 'num', '']
    )
  )
  if (file.kind === 'usdz') {
    panel.append(heading(tr(`USDZ 패키지 내용 (${file.entries.length})`, `USDZ package contents (${file.entries.length})`)))
    panel.append(table([tr('항목', 'Entry'), tr('크기', 'Size')], file.entries.map((e) => [e.name, formatBytes(e.size)]), ['path', 'num']))
    for (const p of file.problems) panel.append(note(p, 'warn'))
  }
  const skipped = Object.values(file.layers).flatMap((l) => l.skipped ?? [])
  if (skipped.length) panel.append(note(tr(`읽지 못한 값 형식이 있습니다: ${skipped.slice(0, 3).join('; ')}`, `Some value encodings were skipped: ${skipped.slice(0, 3).join('; ')}`), 'warn'))
  panel.append(
    note(
      tr(
        '미리보기의 구성은 단순화되어 있습니다: 서브레이어·참조·페이로드·상속·변형을 펼치지만, 레이어 오프셋, 값 클립, 재배치, 인스턴스 프로토타입 공유와 애니메이션 재생은 반영하지 않으며, 시간에 따라 바뀌는 값은 기본값(없으면 첫 샘플)으로 보여 줍니다. MDL 재질은 OmniPBR 색만 근사합니다.',
        'Composition here is simplified: sublayers, references, payloads, inherits and variants are flattened, but layer offsets, value clips, relocates, instancing prototypes and animation playback are not applied; time-varying values show their default (else the first sample). MDL materials approximate OmniPBR colours only.'
      )
    )
  )
}

function roleText(role: string, tr: Tr): string {
  switch (role) {
    case 'root':
      return tr('루트', 'root')
    case 'sublayer':
      return tr('서브레이어', 'sublayer')
    case 'reference':
      return tr('참조', 'reference')
    case 'payload':
      return tr('페이로드', 'payload')
    default:
      return role
  }
}

// --------------------------------------------------------------------------------------------- references

function statusChip(a: Arc, tr: Tr): HTMLElement {
  switch (a.status) {
    case 'loaded':
      return chip(tr('불러옴', 'loaded'), 'ok')
    case 'packaged':
      return chip(tr('패키지 안', 'in package'), 'ok')
    case 'internal':
      return chip(tr('파일 안', 'internal'), 'ok')
    case 'missing':
      return chip(tr('없음', 'missing'), 'warn')
    case 'cycle':
      return chip(tr('순환 참조', 'cycle'), 'warn')
    case 'skipped':
      return chip(tr('건너뜀', 'skipped'), 'warn')
    default:
      return chip(tr('읽기 실패', 'failed'), 'warn')
  }
}

function refsPanel(panel: HTMLElement, tr: Tr, arcs: Arc[], wanted: string[], missingTex: string[], file: ParsedFile): void {
  const ext = arcs.filter((a) => a.asset)
  const missing = ext.filter((a) => a.status === 'missing' || a.status === 'failed')
  if (!ext.length && !wanted.length) {
    panel.append(note(tr('이 스테이지는 다른 파일을 참조하지 않습니다 (서브레이어·참조·페이로드·텍스처 없음).', 'This stage refers to no other files (no sublayers, references, payloads or textures).')))
  }
  if (missing.length || missingTex.length) {
    const names = [...new Set([...missing.map((a) => a.asset), ...missingTex])]
    panel.append(
      note(
        tr(
          `다음 파일이 없어 그 내용은 빠져 있습니다: ${names.slice(0, 8).join(', ')}${names.length > 8 ? ' …' : ''}. 미리보기는 열린 파일만 받으므로, 📁 버튼으로 스테이지가 있는 폴더를 고르거나 파일·폴더를 끌어다 놓으면 불러옵니다.`,
          `These files are not available, so their content is left out: ${names.slice(0, 8).join(', ')}${names.length > 8 ? ' …' : ''}. The preview only receives the opened file: pick the stage's folder with 📁, or drop the files or folder here, to load them.`
        ),
        'warn'
      )
    )
  }
  if (ext.length) {
    panel.append(heading(tr(`레이어 참조 (${ext.length})`, `Layer references (${ext.length})`)))
    panel.append(
      table(
        [tr('종류', 'Kind'), tr('자산 경로', 'Asset path'), tr('대상 프림', 'Target prim'), tr('위치', 'On'), tr('상태', 'Status')],
        ext.map((a) => {
          const st = h('span')
          st.append(statusChip(a, tr))
          if (a.note) st.append(' ', a.note)
          return [roleText(a.kind, tr), a.asset, a.target ?? tr('(기본 프림)', '(default prim)'), a.prim ?? a.layer, st]
        }),
        ['', 'path', 'path', 'path', 'wrap']
      )
    )
  }
  const internal = arcs.filter((a) => !a.asset)
  if (internal.length) {
    panel.append(heading(tr(`파일 안 참조·상속 (${internal.length})`, `Internal references and inherits (${internal.length})`)))
    panel.append(table([tr('종류', 'Kind'), tr('대상', 'Target'), tr('위치', 'On'), tr('상태', 'Status')], internal.map((a) => [a.kind, a.target ?? '', a.prim ?? '', statusChip(a, tr)]), ['', 'path', 'path', '']))
  }
  if (wanted.length) {
    panel.append(heading(tr(`텍스처 (${wanted.length})`, `Textures (${wanted.length})`)))
    panel.append(
      table(
        [tr('파일', 'File'), tr('상태', 'Status')],
        wanted.map((w) => [w, missingTex.includes(w) ? chip(tr('없음', 'missing'), 'warn') : chip(file.kind === 'usdz' && file.images[w] ? tr('패키지 안', 'in package') : tr('불러옴', 'loaded'), 'ok')]),
        ['path', '']
      )
    )
  }
}
