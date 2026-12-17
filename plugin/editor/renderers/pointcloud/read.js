// Picks the reader for a point-cloud file and decompresses LAZ with laz-perf. Runs in worker.js, or on the
// main thread when module workers are unavailable. Plain JavaScript (types in read.d.ts).
import { CloudError, decodeLasPoints, parseLAS, parseLasHeader, parseLasVlrs, parsePCD, parsePLY } from './parse.js'

let lazModule = null

/** laz-perf, compiled once per worker. `base` is the URL of vendor/lazperf/ (its .wasm). */
async function lazPerf(base) {
  lazModule ??= (async () => {
    const [{ default: create }, wasm] = await Promise.all([
      import('../../../vendor/lazperf.js'),
      fetch(base + 'laz-perf.wasm').then((r) => {
        if (!r.ok) throw new CloudError('laz-engine', `The LAZ decoder could not be loaded (HTTP ${r.status}).`, `LAZ 압축 해제 모듈을 불러오지 못했습니다 (HTTP ${r.status}).`)
        return r.arrayBuffer()
      })
    ])
    return create({ wasmBinary: wasm, locateFile: (p) => base + p, print: () => {}, printErr: () => {} })
  })()
  try {
    return await lazModule
  } catch (e) {
    lazModule = null
    throw e
  }
}

/** Reads a whole LAZ file: header and VLRs as for LAS, point records from laz-perf. */
export async function parseLAZ(bytes, { maxPoints = 3_000_000, base, onProgress } = {}) {
  const h = parseLasHeader(bytes)
  const info = parseLasVlrs(bytes, h)
  if (!h.compressed && !info.laszip) return parseLAS(bytes, maxPoints, onProgress) // a plain LAS named .laz
  if (!info.laszip) throw new CloudError('laz-vlr', 'This LAZ file has no LASzip record (VLR 22204).', '이 LAZ 파일에는 LASzip 레코드(VLR 22204)가 없습니다.')
  if (h.pointOffset < h.headerSize || h.pointOffset + 8 > bytes.length) throw new CloudError('laz-truncated', 'The LAZ file ends before its point data.', 'LAZ 파일이 점 데이터 앞에서 끝납니다.')
  // The chunk table's position comes first in the point data; a cut-short file loses it (and laz-perf would
  // read past the end).
  const dv0 = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
  const table = Number(dv0.getBigInt64(h.pointOffset, true))
  if (table !== -1 && (table <= h.pointOffset || table + 8 > bytes.length))
    throw new CloudError('laz-truncated', 'The LAZ file is cut short (its chunk table is missing).', 'LAZ 파일이 잘렸습니다 (청크 표가 없음).')
  const mod = await lazPerf(base)
  let filePtr = 0
  let pointPtr = 0
  let laszip = null
  try {
    filePtr = mod._malloc(bytes.length)
    if (!filePtr) throw new CloudError('laz-memory', 'Not enough memory to decompress this LAZ file.', '이 LAZ 파일을 풀 메모리가 부족합니다.')
    mod.HEAPU8.set(bytes, filePtr)
    laszip = new mod.LASZip()
    laszip.open(filePtr, bytes.length)
    const count = laszip.getCount()
    const length = laszip.getPointLength()
    const format = laszip.getPointFormat() & 0x3f
    if (format !== h.format || length !== h.recordLength) throw new CloudError('laz-format', 'The LAZ header and its compressed data disagree.', 'LAZ 헤더와 압축 데이터가 맞지 않습니다.')
    pointPtr = mod._malloc(length)
    let dv = new DataView(mod.HEAPU8.buffer)
    const pair = [dv, pointPtr]
    const record = () => {
      laszip.getPoint(pointPtr)
      if (dv.buffer !== mod.HEAPU8.buffer) pair[0] = dv = new DataView(mod.HEAPU8.buffer)
      return pair
    }
    return decodeLasPoints(h, info, Math.min(count, h.count || count), record, maxPoints, `LAZ ${h.major}.${h.minor} · format ${h.format}`, onProgress)
  } catch (e) {
    if (e instanceof CloudError) throw e
    // laz-perf aborts on corrupt data; the module cannot be trusted afterwards
    lazModule = null
    throw new CloudError('laz-damaged', `The compressed point data is damaged (${String(e?.message ?? e).slice(0, 120)}).`, '압축된 점 데이터가 손상되었습니다.')
  } finally {
    try {
      laszip?.delete()
      if (pointPtr) mod._free(pointPtr)
      if (filePtr) mod._free(filePtr)
    } catch {
      // the module aborted
    }
  }
}

export async function parseFile(kind, bytes, opts = {}) {
  const maxPoints = opts.maxPoints ?? 3_000_000
  switch (kind) {
    case 'pcd':
      return parsePCD(bytes, maxPoints)
    case 'las':
      // a LAZ file named .las is decompressed too
      if (bytes.length > 104 && bytes[104] & 0x80) return parseLAZ(bytes, opts)
      return parseLAS(bytes, maxPoints, opts.onProgress)
    case 'laz':
      return parseLAZ(bytes, opts)
    case 'ply':
      return parsePLY(bytes, maxPoints)
  }
  throw new CloudError('pointcloud-kind', `Unknown point-cloud type ${kind}.`)
}
