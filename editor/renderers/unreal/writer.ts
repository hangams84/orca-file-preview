/** Writes small synthetic Unreal packages (UE4 or UE5 summary layout) for the unit tests and for
 *  tools/unreal/make-samples.mjs. Not Unreal output: names, objects and data are made up; the layout
 *  follows the same field rules as package.ts reads (only erasable TypeScript, so Node can run it). */

export interface WriteEngineVersion {
  major: number
  minor: number
  patch: number
  changelist: number
  branch: string
}

export interface WriteSpec {
  legacy: number
  ue4: number
  ue5: number
  licensee?: number
  packageName: string
  flags: number
  customVersions?: { guid: string; version: number }[]
  imports: { classPackage: string; className: string; outer: number; objectName: string; packageName?: string }[]
  exports: { classIndex: number; superIndex?: number; templateIndex?: number; outer: number; objectName: string; objectFlags?: number; isAsset?: boolean; serial?: Uint8Array }[]
  thumbnails?: { className: string; objectPath: string; width: number; height: number; data: Uint8Array; jpeg?: boolean }[]
  registry?: { path: string; className: string; tags: [string, string][] }[]
  softObjectPaths?: [string, string, string][]
  softPackageRefs?: string[]
  savedBy: WriteEngineVersion
  extraNames?: string[]
  /** Overrides for damaged-file tests. */
  corrupt?: { nameCount?: number; exportOffset?: number }
}

class Out {
  parts: number[] = []
  get length(): number {
    return this.parts.length
  }
  u8(...v: number[]): void {
    for (const x of v) this.parts.push(x & 0xff)
  }
  i32(v: number): void {
    const b = new Uint8Array(4)
    new DataView(b.buffer).setInt32(0, v, true)
    this.u8(...b)
  }
  u32(v: number): void {
    const b = new Uint8Array(4)
    new DataView(b.buffer).setUint32(0, v >>> 0, true)
    this.u8(...b)
  }
  u16(v: number): void {
    this.u8(v & 0xff, (v >> 8) & 0xff)
  }
  i64(v: number): void {
    const b = new Uint8Array(8)
    new DataView(b.buffer).setBigInt64(0, BigInt(v), true)
    this.u8(...b)
  }
  bytes(b: Uint8Array): void {
    for (const x of b) this.parts.push(x)
  }
  fstring(s: string): void {
    if (s === '') {
      this.i32(0)
      return
    }
    // eslint-disable-next-line no-control-regex
    if (/^[\x00-\x7f]*$/.test(s)) {
      this.i32(s.length + 1)
      for (let i = 0; i < s.length; i++) this.parts.push(s.charCodeAt(i))
      this.parts.push(0)
    } else {
      this.i32(-(s.length + 1))
      for (let i = 0; i < s.length; i++) this.u16(s.charCodeAt(i))
      this.u16(0)
    }
  }
  guid(hex: string): void {
    for (let i = 0; i < 4; i++) this.u32(parseInt(hex.slice(i * 8, i * 8 + 8) || '0', 16))
  }
  engine(v: WriteEngineVersion): void {
    this.u16(v.major)
    this.u16(v.minor)
    this.u16(v.patch)
    this.u32(v.changelist)
    this.fstring(v.branch)
  }
}

export function writePackage(spec: WriteSpec): Uint8Array {
  // Name map: every FName the tables use.
  const names: string[] = ['None']
  const nameIndex = (s: string): number => {
    let i = names.indexOf(s)
    if (i < 0) {
      names.push(s)
      i = names.length - 1
    }
    return i
  }
  for (const n of spec.extraNames ?? []) nameIndex(n)
  for (const i of spec.imports) {
    nameIndex(i.classPackage)
    nameIndex(i.className)
    nameIndex(i.objectName)
    if (i.packageName) nameIndex(i.packageName)
  }
  for (const e of spec.exports) nameIndex(e.objectName)
  for (const [p, a] of spec.softObjectPaths ?? []) {
    nameIndex(p)
    nameIndex(a)
  }
  for (const r of spec.softPackageRefs ?? []) nameIndex(r)
  const fname = (o: Out, s: string) => {
    o.i32(nameIndex(s))
    o.i32(0)
  }
  const ue4 = spec.ue4
  const ue5 = spec.ue5
  const editor = (spec.flags & 0x80000000) === 0

  const sections = (offsets: Record<string, number>, base: number) => {
    const o = new Out()
    const mark = (k: string) => (offsets[k] = base + o.length)
    mark('names')
    for (const n of names) {
      o.fstring(n)
      if (ue4 >= 504) o.u32(0x5a5a5a5a)
    }
    mark('soft')
    for (const [p, a, sub] of spec.softObjectPaths ?? []) {
      fname(o, p)
      fname(o, a)
      o.fstring(sub)
    }
    mark('text')
    mark('imports')
    for (const i of spec.imports) {
      fname(o, i.classPackage)
      fname(o, i.className)
      o.i32(i.outer)
      fname(o, i.objectName)
      if (editor && ue4 >= 520) fname(o, i.packageName ?? 'None')
      if (ue5 >= 1003) o.i32(0)
    }
    mark('exports')
    const serialFix: number[] = []
    for (const e of spec.exports) {
      o.i32(e.classIndex)
      o.i32(e.superIndex ?? 0)
      if (ue4 >= 508) o.i32(e.templateIndex ?? 0)
      o.i32(e.outer)
      fname(o, e.objectName)
      o.u32(e.objectFlags ?? 0x1)
      if (ue4 < 511) {
        o.i32(e.serial?.length ?? 0)
        serialFix.push(o.length)
        o.i32(0)
      } else {
        o.i64(e.serial?.length ?? 0)
        serialFix.push(o.length)
        o.i64(0)
      }
      o.i32(0)
      o.i32(0)
      o.i32(0)
      if (ue5 < 1005) o.guid('00000000000000000000000000000000')
      if (ue5 >= 1006) o.i32(0)
      o.u32(0)
      if (ue4 >= 365) o.i32(0)
      if (ue4 >= 485) o.i32(e.isAsset ? 1 : 0)
      if (ue5 >= 1003) o.i32(0)
      if (ue4 >= 507) {
        o.i32(-1)
        for (let k = 0; k < 4; k++) o.i32(0)
      }
      if (ue5 >= 1010) {
        o.i64(0)
        o.i64(e.serial?.length ?? 0)
      }
    }
    mark('depends')
    for (let k = 0; k < spec.exports.length; k++) o.i32(0)
    mark('softpkg')
    for (const r of spec.softPackageRefs ?? []) {
      if (ue4 >= 514) fname(o, r)
      else o.fstring(r)
    }
    mark('thumbdata')
    const thumbOffsets: number[] = []
    for (const t of spec.thumbnails ?? []) {
      thumbOffsets.push(base + o.length)
      o.i32(t.width)
      o.i32(t.jpeg ? -t.height : t.height)
      o.i32(t.data.length)
      o.bytes(t.data)
    }
    mark('thumbs')
    if (spec.thumbnails?.length) {
      o.i32(spec.thumbnails.length)
      spec.thumbnails.forEach((t, k) => {
        o.fstring(t.className)
        o.fstring(t.objectPath)
        o.i32(thumbOffsets[k])
      })
    }
    mark('registry')
    if (editor && ue4 >= 520) o.i64(0)
    o.i32(spec.registry?.length ?? 0)
    for (const r of spec.registry ?? []) {
      o.fstring(r.path)
      o.fstring(r.className)
      o.i32(r.tags.length)
      for (const [k, v] of r.tags) {
        o.fstring(k)
        o.fstring(v)
      }
    }
    mark('world')
    mark('preload')
    mark('headerEnd')
    // export data
    const serialAt: number[] = []
    for (const e of spec.exports) {
      serialAt.push(base + o.length)
      if (e.serial) o.bytes(e.serial)
    }
    mark('end')
    // patch serial offsets
    const bytes = new Uint8Array(o.parts)
    const dv = new DataView(bytes.buffer)
    serialFix.forEach((at, k) => {
      if (ue4 < 511) dv.setInt32(at, serialAt[k], true)
      else dv.setBigInt64(at, BigInt(serialAt[k]), true)
    })
    return bytes
  }

  const summary = (off: Record<string, number>) => {
    const o = new Out()
    o.u32(0x9e2a83c1)
    o.i32(spec.legacy)
    if (spec.legacy !== -4) o.i32(864)
    o.i32(ue4)
    if (spec.legacy <= -8) o.i32(ue5)
    o.i32(spec.licensee ?? 0)
    if (ue5 >= 1016) {
      for (let k = 0; k < 20; k++) o.u8(k)
      o.i32(off.headerEnd ?? 0)
    }
    if (spec.legacy <= -2) {
      const cv = spec.customVersions ?? []
      o.i32(cv.length)
      for (const c of cv) {
        o.guid(c.guid)
        o.i32(c.version)
        if (spec.legacy >= -5 && spec.legacy <= -3) o.fstring('')
      }
    }
    if (ue5 < 1016) o.i32(off.headerEnd ?? 0)
    o.fstring(spec.packageName)
    o.u32(spec.flags)
    o.i32(spec.corrupt?.nameCount ?? names.length)
    o.i32(off.names ?? 0)
    if (ue5 >= 1008) {
      o.i32(spec.softObjectPaths?.length ?? 0)
      o.i32(spec.softObjectPaths?.length ? (off.soft ?? 0) : 0)
    }
    if (editor && ue4 >= 516) o.fstring('')
    if (ue4 >= 459) {
      o.i32(0)
      o.i32(off.text ?? 0)
    }
    if (ue5 >= 1014) o.i32(0)
    o.i32(spec.exports.length)
    o.i32(spec.corrupt?.exportOffset ?? off.exports ?? 0)
    o.i32(spec.imports.length)
    o.i32(off.imports ?? 0)
    if (ue5 >= 1015) for (let k = 0; k < 4; k++) o.i32(0)
    o.i32(off.depends ?? 0)
    if (ue4 >= 384) {
      o.i32(spec.softPackageRefs?.length ?? 0)
      o.i32(spec.softPackageRefs?.length ? (off.softpkg ?? 0) : 0)
    }
    if (ue4 >= 510) o.i32(0)
    o.i32(spec.thumbnails?.length ? (off.thumbs ?? 0) : 0)
    if (ue5 < 1016) o.guid('5EED0000C0FFEE0012345678ABCDEF01')
    if (editor && ue4 >= 518) {
      o.guid('0000000000000000000000000000AB01')
      if (ue4 < 520) o.guid('00000000000000000000000000000000')
    }
    o.i32(1)
    o.i32(spec.exports.length)
    o.i32(names.length)
    if (ue4 >= 336) o.engine(spec.savedBy)
    else o.i32(spec.savedBy.changelist)
    if (ue4 >= 444) o.engine(spec.savedBy)
    o.u32(0)
    o.i32(0)
    o.u32(0x51ab1e00)
    o.i32(0)
    if (spec.legacy > -7) o.i32(0)
    o.i32(off.registry ?? 0)
    o.i64(off.end ?? 0)
    if (ue4 >= 224) o.i32(0)
    if (ue4 >= 326) o.i32(0)
    else if (ue4 >= 278) o.i32(-1)
    if (ue4 >= 507) {
      o.i32(0)
      o.i32(off.preload ?? 0)
    }
    if (ue5 >= 1001) o.i32(names.length)
    if (ue5 >= 1002) o.i64(-1)
    if (ue5 >= 1009) o.i32(-1)
    return new Uint8Array(o.parts)
  }

  const size = summary({}).length
  const offsets: Record<string, number> = {}
  const body = sections(offsets, size)
  const head = summary(offsets)
  if (head.length !== size) throw new Error('summary size changed')
  const out = new Uint8Array(head.length + body.length)
  out.set(head)
  out.set(body, head.length)
  return out
}

/** Minimal tagged-property data for an export: the terminating `None` name and no object GUID. */
export function emptyObjectData(): Uint8Array {
  return new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])
}
