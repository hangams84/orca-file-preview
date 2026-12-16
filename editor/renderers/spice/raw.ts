/** SPICE raw files (the result format of SPICE3 / ngspice / LTspice): one or more plots, each an ASCII header
 *  (`Title:`, `Plotname:`, `Flags: real|complex`, `No. Variables:`, `No. Points:`, `Variables:`) followed by
 *  `Binary:` (little-endian doubles, point by point) or `Values:` (text). The first variable is the scale
 *  (time, frequency, the swept source). Complex plots keep the real and imaginary parts. */

export interface RawVariable {
  name: string
  /** voltage, current, time, frequency, … as the simulator wrote it. */
  type: string
}

export interface RawPlot {
  title: string
  plotname: string
  complex: boolean
  variables: RawVariable[]
  points: number
  /** Real parts (or values), one array per variable. */
  re: Float64Array[]
  /** Imaginary parts for complex plots (else empty). */
  im: Float64Array[]
}

export class RawError extends Error {}

const MAX_PLOT_VALUES = 64 * 1024 * 1024

export function parseRaw(bytes: Uint8Array): RawPlot[] {
  const plots: RawPlot[] = []
  let pos = 0
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  while (pos < bytes.length) {
    // skip blank bytes between plots
    while (pos < bytes.length && (bytes[pos] === 10 || bytes[pos] === 13 || bytes[pos] === 32)) pos++
    if (pos >= bytes.length) break
    const header: Record<string, string> = {}
    const variables: RawVariable[] = []
    let mode: 'binary' | 'values' | null = null
    let inVars = false
    let nVars = 0
    while (pos < bytes.length) {
      let end = bytes.indexOf(10, pos)
      if (end < 0) end = bytes.length
      const line = latin1(bytes, pos, end).replace(/\r$/, '')
      pos = end + 1
      if (/^Binary:/i.test(line)) {
        mode = 'binary'
        break
      }
      if (/^Values:/i.test(line)) {
        mode = 'values'
        break
      }
      if (inVars && /^\s/.test(line) && line.trim()) {
        const f = line.trim().split(/\s+/)
        variables.push({ name: f[1] ?? '?', type: f[2] ?? '' })
        continue
      }
      const m = /^([^:]+):\s*(.*)$/.exec(line)
      if (!m) continue
      const key = m[1].trim().toLowerCase()
      inVars = key === 'variables'
      header[key] = m[2].trim()
      if (key === 'no. variables') nVars = parseInt(m[2], 10)
    }
    if (!mode) {
      if (plots.length) break
      throw new RawError('no data section (Binary: or Values:)')
    }
    if (!variables.length || (nVars && variables.length !== nVars)) throw new RawError('variable list does not match its count')
    const complex = /complex/i.test(header['flags'] ?? '')
    let points = parseInt(header['no. points'] ?? '0', 10) || 0
    const nv = variables.length
    const step = complex ? 2 : 1
    if (mode === 'binary') {
      const avail = Math.floor((bytes.length - pos) / (8 * nv * step))
      // ngspice writes the final count over the header; a run cut short has fewer points than announced
      if (!points || points > avail) points = avail
      if (points * nv * step > MAX_PLOT_VALUES) throw new RawError('too many values')
      const re = variables.map(() => new Float64Array(points))
      const im = complex ? variables.map(() => new Float64Array(points)) : []
      for (let p = 0; p < points; p++) {
        for (let v = 0; v < nv; v++) {
          re[v][p] = dv.getFloat64(pos, true)
          pos += 8
          if (complex) {
            im[v][p] = dv.getFloat64(pos, true)
            pos += 8
          }
        }
      }
      plots.push({ title: header['title'] ?? '', plotname: header['plotname'] ?? '', complex, variables, points, re, im })
    } else {
      // Values: "<index> <value>" for the first variable, then one value per line; complex as "re,im"
      const nextPlot = findText(bytes, pos, '\nTitle:')
      const body = latin1(bytes, pos, nextPlot < 0 ? bytes.length : nextPlot)
      pos = nextPlot < 0 ? bytes.length : nextPlot + 1
      const nums = body.split(/\s+/).filter(Boolean)
      const per = nv + 1
      if (!points) points = Math.floor(nums.length / per)
      points = Math.min(points, Math.floor(nums.length / per))
      if (points * nv * step > MAX_PLOT_VALUES) throw new RawError('too many values')
      const re = variables.map(() => new Float64Array(points))
      const im = complex ? variables.map(() => new Float64Array(points)) : []
      for (let p = 0; p < points; p++) {
        for (let v = 0; v < nv; v++) {
          const s = nums[p * per + 1 + v]
          const [a, b] = s.split(',')
          re[v][p] = parseFloat(a)
          if (complex) im[v][p] = parseFloat(b ?? '0')
        }
      }
      plots.push({ title: header['title'] ?? '', plotname: header['plotname'] ?? '', complex, variables, points, re, im })
    }
  }
  return plots
}

function latin1(b: Uint8Array, from: number, to: number): string {
  let s = ''
  for (let i = from; i < to; i += 8192) s += String.fromCharCode(...b.subarray(i, Math.min(to, i + 8192)))
  return s
}

function findText(b: Uint8Array, from: number, text: string): number {
  const first = text.charCodeAt(0)
  outer: for (let i = b.indexOf(first, from); i >= 0 && i < b.length; i = b.indexOf(first, i + 1)) {
    for (let k = 1; k < text.length; k++) if (b[i + k] !== text.charCodeAt(k)) continue outer
    return i
  }
  return -1
}

/** Magnitude in dB and phase in degrees of a complex trace. */
export function magDb(re: Float64Array, im: Float64Array): Float64Array {
  const out = new Float64Array(re.length)
  for (let i = 0; i < re.length; i++) out[i] = 20 * Math.log10(Math.max(Math.hypot(re[i], im[i]), 1e-300))
  return out
}

export function phaseDeg(re: Float64Array, im: Float64Array): Float64Array {
  const out = new Float64Array(re.length)
  let prev = 0
  for (let i = 0; i < re.length; i++) {
    let p = (Math.atan2(im[i], re[i]) * 180) / Math.PI
    // unwrap so a phase that keeps turning does not jump by 360°
    if (i > 0) while (p - prev > 180) p -= 360
    if (i > 0) while (p - prev < -180) p += 360
    out[i] = p
    prev = p
  }
  return out
}
