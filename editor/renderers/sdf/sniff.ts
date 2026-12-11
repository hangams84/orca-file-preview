/** `.sdf` means three unrelated things: SDFormat (Gazebo robots and worlds, XML), MDL structure-data
 *  files (chemistry, text records ending in `$$$$`) and SQL Server Compact databases (binary). This
 *  tells them apart from the content, and reads the record list of a chemical file. No DOM here. */
import { decodeText, looksBinary } from '../../core/encoding.ts'

export type SdfKind = 'sdformat' | 'modelconfig' | 'chemical' | 'binary' | 'xml' | 'text'

export function sniffSdf(bytes: Uint8Array): SdfKind {
  // UTF-16 text (with or without a BOM) holds NUL bytes but is text.
  if (looksBinary(bytes)) return 'binary'
  const head = decodeText(bytes.subarray(0, 65536)).text.replace(/^﻿/, '')
  const start = head.replace(/^\s*(<\?xml[\s\S]*?\?>\s*)?((<!--[\s\S]*?-->|<!DOCTYPE[^>]*>)\s*)*/i, '')
  if (/^<(sdf|gazebo)[\s>/]/.test(start)) return 'sdformat'
  if (/^<model[\s>]/.test(start)) {
    // model.config: <model><name/><sdf version="…">model.sdf</sdf>…; a bare SDF model has links.
    return /<sdf[\s>]/.test(head) && !/<link[\s>]/.test(head) ? 'modelconfig' : 'sdformat'
  }
  if (/^<world[\s>]/.test(start)) return 'sdformat'
  if (start.startsWith('<')) return 'xml'
  if (/^M {2}END\s*$/m.test(head) || /^\$\$\$\$\s*$/m.test(head) || /^.{30,39}V[23]000\s*$/m.test(head)) return 'chemical'
  return 'text'
}

export interface ChemRecord {
  name: string
  atoms: number
  bonds: number
  format: 'V2000' | 'V3000' | '?'
  /** Data items (`> <NAME>`) of the record. */
  fields: string[]
}

/** The records of an MDL SD file: name (header line 1), atom and bond counts, data item names. */
export function chemRecords(text: string, max = 10000): { records: ChemRecord[]; truncated: boolean } {
  const records: ChemRecord[] = []
  const parts = text.split(/^\$\$\$\$[^\n]*\n?/m)
  let truncated = false
  for (const part of parts) {
    if (!part.trim()) continue
    if (records.length >= max) {
      truncated = true
      break
    }
    const lines = part.split(/\r?\n/)
    const counts = lines[3] ?? ''
    let format: ChemRecord['format'] = '?'
    let atoms = 0
    let bonds = 0
    if (/V3000/.test(counts)) {
      format = 'V3000'
      const m = /^M {2}V30 COUNTS\s+(\d+)\s+(\d+)/m.exec(part)
      if (m) {
        atoms = Number(m[1])
        bonds = Number(m[2])
      }
    } else if (/V2000/.test(counts) || /^\s*\d+\s+\d+/.test(counts)) {
      format = /V2000/.test(counts) ? 'V2000' : '?'
      atoms = Number(counts.slice(0, 3).trim()) || 0
      bonds = Number(counts.slice(3, 6).trim()) || 0
    }
    const fields = [...part.matchAll(/^>\s*.*?<([^>]+)>/gm)].map((m) => m[1])
    records.push({ name: (lines[0] ?? '').trim(), atoms, bonds, format, fields })
  }
  return { records, truncated }
}
