/** Altium integrated libraries (.IntLib): an OLE/CFB package of the compiled source libraries. Each embedded
 *  library (`SchLib/0.schlib`, `PCBLib/0.pcblib` …) and the `Parameters.bin` / `LibCrossRef.Txt` streams are
 *  a kind byte (2) followed by zlib data; the libraries inside are ordinary SchLib / PcbLib compound files. */
import { unzlibSync } from '../../../vendor/zip.js'
import { isCfb, readCfb, type Cfb } from '../legacy/cfb.ts'
import { readPcb, type Footprint } from './pcb.ts'
import { AltiumError, parseProps } from './records.ts'
import { readSchLib, type LibSymbol } from './schlib.ts'

export interface IntLibrary {
  version: string
  symbols: LibSymbol[]
  footprints: Footprint[]
  /** Parameter sets from Parameters.bin (component parameters carry `Library Reference`). */
  params: Map<string, string>[]
  /** Embedded libraries: kind, name, size, and an error when one could not be read. */
  parts: { kind: string; name: string; size: number; error?: string }[]
  /** Model kinds other than schematic and PCB (simulation, 3D …): their names. */
  otherModels: { kind: string; name: string }[]
}

/** Unpacks one embedded stream: a leading kind byte, then zlib. Plain data is returned as is. */
export function unpack(s: Uint8Array, max = 512 * 1024 * 1024): Uint8Array {
  for (const skip of [1, 0]) {
    const z = s.subarray(skip)
    if (z.length > 2 && z[0] === 0x78) {
      try {
        const out = unzlibSync(z)
        if (out.length > max) throw new AltiumError('unsupported', 'embedded library too large')
        return out
      } catch (e) {
        if (e instanceof AltiumError) throw e
      }
    }
  }
  return s
}

/** `u32 length` + `K=V|K=V` text records. */
export function readParamRecords(d: Uint8Array, limit = 200000): Map<string, string>[] {
  const out: Map<string, string>[] = []
  const dv = new DataView(d.buffer, d.byteOffset, d.byteLength)
  let o = 0
  while (o + 4 <= d.length && out.length < limit) {
    const len = dv.getUint32(o, true)
    o += 4
    if (len > d.length - o) break
    const body = d.subarray(o, o + len)
    o += len
    // keys here have spaces and mixed case: keep them as written
    const p = parseProps(body)
    const kept = new Map<string, string>()
    const text = new TextDecoder('windows-1252').decode(body).replace(/\0+$/, '')
    for (const part of text.split('|')) {
      const eq = part.indexOf('=')
      if (eq > 0) kept.set(part.slice(0, eq), part.slice(eq + 1))
    }
    out.push(kept.size ? kept : p)
  }
  return out
}

export function readIntLib(bytes: Uint8Array): IntLibrary {
  if (!isCfb(bytes)) throw new AltiumError('not-altium', 'not a compound file')
  let c: Cfb
  try {
    c = readCfb(bytes)
  } catch (e) {
    throw new AltiumError('damaged', (e as Error).message)
  }
  const lib: IntLibrary = { version: '', symbols: [], footprints: [], params: [], parts: [], otherModels: [] }
  const ver = c.stream('Version.Txt')
  if (ver) lib.version = ver.length >= 4 ? String(new DataView(ver.buffer, ver.byteOffset, ver.byteLength).getUint32(ver.length >= 5 ? 1 : 0, true)) : ''
  const root = c.rootNames()
  const paramName = root.find((n) => /^parameters\s*\.bin$/i.test(n.trim()) || /^parameters/i.test(n))
  if (paramName) {
    try {
      lib.params = readParamRecords(unpack(c.stream(paramName)!))
    } catch {
      // parameters are optional
    }
  }
  const storages = c.entries.filter((e) => e.type === 1).map((e) => e.name)
  if (!storages.some((s) => /^(SchLib|PCBLib)$/i.test(s)) && !paramName) throw new AltiumError('not-altium', 'no embedded libraries')
  for (const st of storages) {
    for (const name of c.list?.(st) ?? []) {
      const raw = c.open?.(`${st}/${name}`)
      if (!raw) continue
      const kind = st
      let data: Uint8Array
      try {
        data = unpack(raw)
      } catch (e) {
        lib.parts.push({ kind, name, size: raw.length, error: (e as Error).message })
        continue
      }
      const part: IntLibrary['parts'][number] = { kind, name, size: data.length }
      lib.parts.push(part)
      try {
        if (/^SchLib$/i.test(st)) lib.symbols.push(...readSchLib(data).symbols)
        else if (/^PCBLib$/i.test(st)) lib.footprints.push(...readPcb(data).footprints)
        else lib.otherModels.push({ kind: st, name })
      } catch (e) {
        part.error = (e as Error).message
      }
    }
  }
  if (!lib.symbols.length && !lib.footprints.length) {
    const bad = lib.parts.find((p) => p.error)
    throw new AltiumError(bad ? 'damaged' : 'empty', bad?.error ?? 'no components')
  }
  return lib
}

/** Parameters.bin entry for a component (by its library reference). */
export function componentParams(lib: IntLibrary, libRef: string): Map<string, string> | undefined {
  const k = libRef.toLowerCase()
  return lib.params.find((p) => (p.get('Library Reference') ?? '').toLowerCase() === k)
}
