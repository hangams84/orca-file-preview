/** 3MF model parts (3D/3dmodel.model, Production Extension object files) and slicer project details that need
 *  no DOM or three.js: read by print3mf.ts, tested in print3mf.test.ts. */


export interface Mesh3mf {
  pos: Float32Array
  tri: Uint32Array
  /** Painted filament state per triangle (0: none, n: filament n), or null. */
  paint: Uint8Array | null
  /** Colour per triangle from base materials / colour groups (0xRRGGBB, -1 none), or null. */
  color: Int32Array | null
}
export interface Object3mf {
  id: string
  name: string
  type: string
  mesh: Mesh3mf | null
  components: { path: string; objectId: string; transform: number[] | null }[]
  meta: Record<string, string>
}
export interface ModelFile {
  unit: number
  objects: Map<string, Object3mf>
  build: { objectId: string; path: string; transform: number[] | null; printable: boolean }[]
  metadata: [string, string][]
  paintedTriangles: number
}

const UNITS: Record<string, number> = { micron: 0.001, millimeter: 1, centimeter: 10, inch: 25.4, foot: 304.8, meter: 1000 }

function attrs(s: string): Record<string, string> {
  const out: Record<string, string> = {}
  const re = /([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g
  let m: RegExpExecArray | null
  while ((m = re.exec(s))) out[m[1]] = m[2] ?? m[3] ?? ''
  return out
}

/** Reads a 3MF model part (3D/3dmodel.model or a Production Extension object file) with one pass over its tags. */
export function parseModelXml(xml: string, path: string): ModelFile {
  const model: ModelFile = { unit: 1, objects: new Map(), build: [], metadata: [], paintedTriangles: 0 }
  const tag = /<(\/?)([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g
  let obj: Object3mf | null = null
  let verts: number[] = []
  let tris: number[] = []
  let paint: number[] | null = null
  let triColor: number[] | null = null
  let metaName = ''
  let metaStart = 0
  const bases = new Map<string, number[]>()
  let groupId = ''
  let groupColors: number[] = []
  let objPid = ''
  let objPindex = 0
  let sawModel = false
  let m: RegExpExecArray | null
  while ((m = tag.exec(xml))) {
    const close = m[1] === '/'
    const name = m[2].replace(/^\w+:/, '')
    const self = m[4] === '/'
    if (close) {
      if (name === 'object' && obj) {
        if (verts.length || tris.length) {
          obj.mesh = {
            pos: Float32Array.from(verts),
            tri: Uint32Array.from(tris),
            paint: paint ? Uint8Array.from(paint) : null,
            color: triColor ? Int32Array.from(triColor) : null
          }
        }
        model.objects.set(obj.id, obj)
        obj = null
      } else if (name === 'metadata' && metaName) {
        const text = xml.slice(metaStart, m.index).replace(/<[^>]*>/g, '').trim()
        if (!obj) model.metadata.push([metaName, decodeEntities(text)])
        else obj.meta[metaName] = decodeEntities(text)
        metaName = ''
      } else if ((name === 'colorgroup' || name === 'basematerials') && groupId) {
        bases.set(groupId, groupColors)
        groupId = ''
      }
      continue
    }
    const a = attrs(m[3])
    switch (name) {
      case 'model':
        sawModel = true
        model.unit = UNITS[a.unit ?? 'millimeter'] ?? 1
        break
      case 'metadata':
        if (!self) {
          metaName = a.name ?? ''
          metaStart = tag.lastIndex
        }
        break
      case 'basematerials':
      case 'colorgroup':
        groupId = a.id ?? ''
        groupColors = []
        break
      case 'base':
        groupColors.push(parseColor(a.displaycolor))
        break
      case 'color':
        if (groupId) groupColors.push(parseColor(a.color))
        break
      case 'object':
        obj = { id: a.id ?? '', name: a.name ?? '', type: a.type ?? 'model', mesh: null, components: [], meta: {} }
        verts = []
        tris = []
        paint = null
        triColor = null
        objPid = a.pid ?? ''
        objPindex = Number(a.pindex ?? 0)
        break
      case 'vertex':
        verts.push(Number(a.x), Number(a.y), Number(a.z))
        break
      case 'triangle': {
        const ti = tris.length / 3
        tris.push(Number(a.v1), Number(a.v2), Number(a.v3))
        const code = a.paint_color ?? a.mmu_segmentation ?? a['slic3rpe:mmu_segmentation']
        if (code) {
          if (!paint) paint = new Array(ti).fill(0)
          paint.push(paintState(code))
          model.paintedTriangles++
        } else if (paint) paint.push(0)
        const pid = a.pid ?? objPid
        if (pid && bases.has(pid)) {
          if (!triColor) triColor = new Array(ti).fill(-1)
          const idx = a.p1 !== undefined ? Number(a.p1) : a.pid ? 0 : objPindex
          triColor.push(bases.get(pid)![idx] ?? -1)
        } else if (triColor) triColor.push(-1)
        break
      }
      case 'component':
        if (obj) obj.components.push({ path: normPath(a['p:path'] ?? a.path ?? path), objectId: a.objectid ?? '', transform: parseTransform(a.transform) })
        break
      case 'item':
        model.build.push({ objectId: a.objectid ?? '', path: normPath(a['p:path'] ?? a.path ?? path), transform: parseTransform(a.transform), printable: a.printable !== '0' })
        break
    }
  }
  if (!sawModel) throw new Error('3mf: no <model> element')
  return model
}

function decodeEntities(s: string): string {
  return s.replace(/&(lt|gt|amp|quot|apos|#\d+|#x[0-9a-f]+);/gi, (_, e: string) => {
    const k = e.toLowerCase()
    if (k === 'lt') return '<'
    if (k === 'gt') return '>'
    if (k === 'amp') return '&'
    if (k === 'quot') return '"'
    if (k === 'apos') return "'"
    const n = k.startsWith('#x') ? parseInt(k.slice(2), 16) : Number(k.slice(1))
    return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ''
  })
}

export function normPath(p: string): string {
  return p.replace(/\\/g, '/').replace(/^\/+/, '')
}

function parseColor(c: string | undefined): number {
  const m = /^#?([0-9a-f]{6})/i.exec(c ?? '')
  return m ? parseInt(m[1], 16) : -1
}

/** 3MF transforms: 12 numbers m00 m01 m02 m10 m11 m12 m20 m21 m22 m30 m31 m32 (rows of a 4×3 matrix). */
function parseTransform(t: string | undefined): number[] | null {
  if (!t) return null
  const v = t.trim().split(/\s+/).map(Number)
  return v.length === 12 && v.every(Number.isFinite) ? v : null
}

/** The dominant filament of a painted triangle. The paint code (PrusaSlicer's TriangleSelector serialisation,
 *  also Bambu Studio's paint_color) is a hex string read from its end, one nibble at a time: the low two bits
 *  are the number of split sides (0: a leaf), the high two bits the state (3: the next nibble + 3) or, for a
 *  split triangle, the special side; children follow depth-first. Sub-triangles are weighted by their share
 *  of the parent (an approximation: the split geometry itself is not rebuilt). */
export function paintState(code: string): number {
  const nib: number[] = []
  for (let i = code.length - 1; i >= 0; i--) {
    const c = code.charCodeAt(i)
    const v = c >= 48 && c <= 57 ? c - 48 : c >= 65 && c <= 70 ? c - 55 : c >= 97 && c <= 102 ? c - 87 : -1
    if (v >= 0) nib.push(v)
  }
  let p = 0
  const weights = new Map<number, number>()
  const walk = (w: number, depth: number): void => {
    if (p >= nib.length || depth > 30) return
    const code_ = nib[p++]
    const split = code_ & 3
    if (split === 0) {
      let state = code_ >> 2
      if (state === 3) state = p < nib.length ? nib[p++] + 3 : 3
      weights.set(state, (weights.get(state) ?? 0) + w)
      return
    }
    const children = split + 1
    for (let k = 0; k < children; k++) walk(w / children, depth + 1)
  }
  walk(1, 0)
  let best = 0
  let bw = -1
  for (const [s, w] of weights) {
    if (w > bw + 1e-9) {
      bw = w
      best = s
    }
  }
  return Math.min(255, best)
}

/** Bambu Studio arranges plates in a grid of ⌈√n⌉ (rounded) columns. */
export function plateColumns(n: number): number {
  const v = Math.sqrt(n)
  const r = Math.round(v)
  return Math.max(1, v > r ? r + 1 : r)
}

export function iniPairs(text: string): [string, string][] {
  const out: [string, string][] = []
  for (const l of text.split(/\r?\n/)) {
    const m = /^\s*;?\s*([A-Za-z_][\w.-]*)\s*=\s*(.*)$/.exec(l)
    if (m && out.length < 5000) out.push([m[1], m[2].trim()])
  }
  return out
}
