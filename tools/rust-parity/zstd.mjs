// zstd (fzstd ported to Rust): one-shot and streaming, both plugins' wrappers, against fzstd itself.
// Inputs: the repository's zstd samples (whole-file .db3.zstd, MCAP zstd chunks, per-message zstd in
// .db3, broken.db3.zstd), streams made with Node's zstd (levels, checksums, unknown content size, small
// windows, long-distance matching, several / skippable / empty frames), wrong output sizes, and damaged
// copies (cut short, bits flipped, bytes zeroed). Streaming is fed in pieces of several sizes and, like
// ros/zstdfile.ts, decodes again with fzstd when the core answers ZstdFallback.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import * as zlib from 'node:zlib'

export default ({ register, imp, sampleBytes, setTs, ROOT }) =>
  register('zstd', async () => {
    const pl = await imp('plugin/editor/renderers/ros/zstd.ts')
    const lf = await imp('largefile-plugin/worker/lib/ros/zstd.ts')
    const plVendor = await imp('plugin/vendor/zstd.js')
    const lfVendor = await imp('largefile-plugin/vendor/fzstd/fzstd.js')
    const cases = []
    let seed = 0x2545f491
    const rnd = (n) => {
      seed ^= seed << 13
      seed ^= seed >>> 17
      seed ^= seed << 5
      return (seed >>> 0) % n
    }
    const cat = (...parts) => {
      const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0))
      let o = 0
      for (const p of parts) out.set(p, o), (o += p.length)
      return out
    }
    const C = zlib.constants
    const z = (data, params = {}) => new Uint8Array(zlib.zstdCompressSync(data, { params }))
    /** Without a content size: the streaming compressor never pledges one. */
    const zNoSize = (data, params = {}) => new Uint8Array(zlib.zstdCompressSync(data, { params: { [C.ZSTD_c_contentSizeFlag]: 0, ...params } }))
    const skippable = (n) => {
      const b = new Uint8Array(8 + n)
      new DataView(b.buffer).setUint32(0, 0x184d2a5a, true)
      new DataView(b.buffer).setUint32(4, n, true)
      for (let i = 0; i < n; i++) b[8 + i] = i & 255
      return b
    }
    const errText = (e) => `${e?.code ?? '-'}:${e?.message}`
    /** One-shot through a wrapper; the error text carries fzstd's code. */
    const once = (m, data, size) => () => {
      try {
        return m.zstdDecompress(data, size, 1 << 30)
      } catch (e) {
        throw new Error(errText(e))
      }
    }
    /** Streaming as ros/zstdfile.ts drives it: pieces of `step`, output capped, fzstd again on ZstdFallback. */
    const stream = (m, Vendor, data, step, cap = 1 << 30) => () => {
      const run = (useCore) => {
        const parts = []
        let total = 0
        const ondata = (d) => {
          if (!d.byteLength) return
          if (total + d.byteLength > cap) throw new RangeError('too large')
          parts.push(d.slice())
          total += d.byteLength
        }
        const s = useCore ? new m.ZstdStream(ondata) : new Vendor.Decompress(ondata)
        try {
          for (let pos = 0; ; pos += step) {
            const final = pos + step >= data.length
            s.push(data.subarray(pos, Math.min(data.length, pos + step)), final)
            if (final) break
          }
        } catch (e) {
          if (e instanceof m.ZstdFallback) return null
          throw new Error(errText(e))
        } finally {
          s.close?.()
        }
        return cat(...parts)
      }
      return run(true) ?? run(false)
    }

    // FP_ZSTD_STATS=1: count the core's outcomes (decoded / fzstd error code / fallback) per kind of call
    const stats = {}
    if (process.env.FP_ZSTD_STATS) {
      const { FpCore } = await imp('plugin/editor/core/fpcore.ts')
      for (const k of ['zstdDecompress', 'zstdStreamPush']) {
        const orig = FpCore.prototype[k]
        FpCore.prototype[k] = function (...a) {
          const key = (r) => ((stats[k] ??= {})[r] = (stats[k][r] ?? 0) + 1)
          try {
            const v = orig.apply(this, a)
            key('ok')
            return v
          } catch (e) {
            key(e?.name === 'CoreError' ? e.message.split('\t')[0] : 'other')
            throw e
          }
        }
      }
    }

    // ---- inputs ----
    const samples = sampleBytes()
    const blob = (n) => {
      const out = new Uint8Array(n)
      let o = 0
      for (const s of samples) {
        if (o >= n) break
        out.set(s.bytes.subarray(0, n - o), o)
        o += s.bytes.length
      }
      return out
    }
    const text = new TextEncoder().encode('ROS 2 message, field value 0.125, header stamp 1700000000\n'.repeat(4000))
    const b8 = blob(8 << 20)
    const b1 = blob(1 << 20)
    const b200 = blob(200 << 10)
    const inputs = [] // [name, compressed, size (0 or the exact output size)]
    inputs.push(['8 MB level 3', z(b8), b8.length])
    inputs.push(['8 MB level 19', z(b8, { [C.ZSTD_c_compressionLevel]: 19 }), b8.length])
    inputs.push(['8 MB level 1, no content size, checksum', zNoSize(b8, { [C.ZSTD_c_compressionLevel]: 1, [C.ZSTD_c_checksumFlag]: 1 }), 0])
    inputs.push(['8 MB long-distance matching, window 2^24', z(b8, { [C.ZSTD_c_enableLongDistanceMatching]: 1, [C.ZSTD_c_windowLog]: 24 }), b8.length])
    inputs.push(['1 MB window 2^10, no content size', zNoSize(b1, { [C.ZSTD_c_windowLog]: 10, [C.ZSTD_c_compressionLevel]: 9 }), 0])
    inputs.push(['1 MB window 2^17', z(b1, { [C.ZSTD_c_windowLog]: 17 }), b1.length])
    inputs.push(['text level 22', z(text, { [C.ZSTD_c_compressionLevel]: 22 }), text.length])
    inputs.push(['text level -5 (fast)', z(text, { [C.ZSTD_c_compressionLevel]: -5 }), text.length])
    inputs.push(['zeros 3 MB', z(new Uint8Array(3 << 20)), 3 << 20])
    inputs.push(['zeros 300 KB, no content size', zNoSize(new Uint8Array(300 << 10)), 0])
    inputs.push(['empty', z(new Uint8Array(0)), 0])
    inputs.push(['one byte', z(Uint8Array.of(42)), 1])
    const noise = Uint8Array.from({ length: 150000 }, () => rnd(256))
    inputs.push(['noise (raw blocks)', z(noise), noise.length])
    const multi = cat(skippable(5), z(b200), skippable(0), zNoSize(text), z(new Uint8Array(0)), z(b200.subarray(0, 77777), { [C.ZSTD_c_checksumFlag]: 1 }), skippable(40))
    inputs.push(['several frames, skippable frames, an empty frame', multi, 0])
    // the repository's samples
    const dbz = new Uint8Array(readFileSync(join(ROOT, 'samples/ros/demo-ros2.db3.zstd')))
    inputs.push(['samples/ros/demo-ros2.db3.zstd', dbz, 0])
    inputs.push(['samples/broken.db3.zstd', new Uint8Array(readFileSync(join(ROOT, 'samples/broken.db3.zstd'))), 0])
    const mcap = new Uint8Array(readFileSync(join(ROOT, 'samples/ros/demo-ros2-zstd.mcap')))
    const mcapChunks = []
    {
      const dv = new DataView(mcap.buffer, mcap.byteOffset, mcap.byteLength)
      let p = 8
      while (p + 9 <= mcap.length) {
        const op = mcap[p]
        const len = Number(dv.getBigUint64(p + 1, true))
        const c = p + 9
        if (op === 0x06) {
          const usize = Number(dv.getBigUint64(c + 16, true))
          const clen = dv.getUint32(c + 28, true)
          const comp = new TextDecoder().decode(mcap.subarray(c + 32, c + 32 + clen))
          const rlen = Number(dv.getBigUint64(c + 32 + clen, true))
          const recs = mcap.subarray(c + 40 + clen, c + 40 + clen + rlen)
          if (comp === 'zstd') mcapChunks.push([recs, usize])
        }
        p = c + len
      }
    }
    if (!mcapChunks.length) throw new Error('zstd parity: no zstd chunk found in demo-ros2-zstd.mcap')
    for (const [i, [c, usize]] of mcapChunks.entries()) inputs.push([`demo-ros2-zstd.mcap chunk ${i}`, c, usize])
    // per-message zstd in a .db3 (SQLite blobs): from each frame start to the next one
    const db = new Uint8Array(readFileSync(join(ROOT, 'samples/ros/demo-ros2-zstd-msg.db3')))
    const starts = []
    for (let i = 0; i + 4 <= db.length; i++) if (db[i] === 0x28 && db[i + 1] === 0xb5 && db[i + 2] === 0x2f && db[i + 3] === 0xfd) starts.push(i)
    for (const [k, s] of starts.entries()) if (k % 7 === 0) inputs.push([`demo-ros2-zstd-msg.db3 blob @${s}`, db.subarray(s, Math.min(db.length, starts[k + 1] ?? s + 65536, s + 65536)), 0])

    // ---- cases ----
    const both = (name, data, size, time = false) => {
      cases.push({ name: `one-shot ${name}${size ? ' (sized)' : ''}`, bytes: time ? size || 0 : 0, time, run: once(pl, data, size) })
      cases.push({ name: `one-shot ${name}${size ? ' (sized)' : ''} · Large File`, bytes: 0, time: false, run: once(lf, data, size) })
    }
    for (const [name, data, size] of inputs) {
      const big = data.length > 1 << 20
      both(name, data, 0, false)
      if (size) both(name, data, size, false)
      for (const step of big ? [4 << 20, 1 << 20] : [1, 7, 17, 18, 19, 1000, 65536, 4 << 20]) {
        if (step === 1 && data.length > 4000) continue
        cases.push({ name: `stream ${name} · ${step} B pieces`, bytes: 0, time: false, run: stream(pl, plVendor, data, step) })
      }
      cases.push({ name: `stream ${name} · Large File`, bytes: 0, time: false, run: stream(lf, lfVendor, data, 1 << 20) })
    }
    // wrong output sizes for the caller's buffer
    const t1 = z(b200)
    for (const size of [1, 1000, b200.length - 1, b200.length + 1, b200.length * 2]) both(`200 KB, buffer of ${size}`, t1, size)
    both('several frames into one buffer', multi, 300000)
    // output caps in streaming (as zstdfile's cap)
    for (const cap of [0, 1000, 131072, b200.length - 1, b200.length]) cases.push({ name: `stream cap ${cap}`, bytes: 0, time: false, run: stream(pl, plVendor, t1, 4096, cap) })

    // damaged copies of the smaller inputs: cut short, bits flipped, bytes zeroed, chunks dropped
    const damageBases = inputs.filter(([, d]) => d.length <= 600000)
    let n = 0
    for (const [name, data, size] of damageBases) {
      const cuts = new Set([1, 3, 4, 5, 6, 9, 12, 17, 18, 19, 25, data.length - 1, data.length - 2, data.length - 4, data.length - 5])
      for (let k = 0; k < 14; k++) cuts.add(rnd(data.length))
      for (const cut of cuts) {
        if (cut <= 0 || cut >= data.length) continue
        const d = data.subarray(0, cut)
        both(`${name} cut at ${cut}`, d, size)
        if (n++ % 3 === 0) cases.push({ name: `stream ${name} cut at ${cut}`, bytes: 0, time: false, run: stream(pl, plVendor, d, 4096) })
      }
      for (let k = 0; k < 40; k++) {
        const d = data.slice()
        const at = k < 10 ? rnd(Math.min(64, d.length)) : rnd(d.length)
        if (k % 3 === 2) d[at] = 0
        else d[at] ^= 1 << rnd(8)
        if (k % 5 === 4) d[rnd(d.length)] ^= 0xff
        both(`${name} damaged #${k} @${at}`, d, size)
        if (k % 4 === 0) cases.push({ name: `stream ${name} damaged #${k} @${at}`, bytes: 0, time: false, run: stream(pl, plVendor, d, k % 8 === 0 ? 777 : 65536) })
      }
    }

    // timing (realistic sizes): one-shot, and streaming in zstdfile's 4 MB reads
    for (const [name, data, size] of inputs.slice(0, 4)) {
      const out = (setTs(true), pl.zstdDecompress(data, 0))
      setTs(false)
      cases.push({ name: `time one-shot ${name}`, bytes: out.length, run: once(pl, data, 0) })
      if (size) cases.push({ name: `time one-shot ${name} (sized)`, bytes: out.length, run: once(pl, data, size) })
      cases.push({ name: `time stream ${name}`, bytes: out.length, run: stream(pl, plVendor, data, 4 << 20) })
    }
    const out = pl.zstdDecompress(dbz, 0)
    cases.push({ name: 'time stream demo-ros2.db3.zstd', bytes: out.length, run: stream(pl, plVendor, dbz, 4 << 20) })
    const chunkBytes = mcapChunks.reduce((a, [, u]) => a + u, 0)
    cases.push({ name: `time one-shot all MCAP chunks (${mcapChunks.length})`, bytes: chunkBytes, run: () => mcapChunks.map(([c, u]) => pl.zstdDecompress(c, u)) })
    if (process.env.FP_ZSTD_STATS) cases.push({ name: 'stats', bytes: 0, time: false, run: () => (globalThis.__fpNoWasm ? 0 : (console.log('zstd core outcomes', JSON.stringify(stats)), 0)) })
    return cases
  })
