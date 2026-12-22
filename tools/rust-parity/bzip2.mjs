// bzip2 (gimp/bzip2.ts in File Preview, ros/bzip2.ts in the Large File extension) against the core.
// Inputs: the repository's bzip2 data (sample.xcf.bz2, the bz2 chunks of demo-ros1-bz2.bag) and, when a
// `bzip2` command is on PATH, larger streams made from the samples (levels 1 and 9, several MB). Each is
// decoded whole, as two joined streams, cut short at many points, with bits flipped at many points, and
// under small caps; errors must match in class, code and message.
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

export default ({ register, imp, sampleBytes, ROOT }) =>
  register('bzip2', async () => {
    const pl = await imp('plugin/editor/renderers/gimp/bzip2.ts')
    const lf = await imp('largefile-plugin/worker/lib/ros/bzip2.ts')
    /** Outcome as a comparable value: the bytes, or the error's class, code, message and cap. */
    const outcome = (fn) => () => {
      try {
        return fn()
      } catch (e) {
        return { error: e?.constructor?.name, code: e?.code, message: e?.message, cap: e?.cap }
      }
    }
    const cases = []
    const inputs = [] // { name, bz }
    inputs.push({ name: 'sample.xcf.bz2', bz: new Uint8Array(readFileSync(join(ROOT, 'samples/sample.xcf.bz2'))) })
    // the bag's bz2 chunks: a record's data length (u32) sits right before "BZh"
    const bag = new Uint8Array(readFileSync(join(ROOT, 'samples/ros/demo-ros1-bz2.bag')))
    const dv = new DataView(bag.buffer, bag.byteOffset, bag.byteLength)
    let chunks = 0
    for (let i = 4; i + 10 < bag.length; i++) {
      if (bag[i] === 0x42 && bag[i + 1] === 0x5a && bag[i + 2] === 0x68 && bag[i + 4] === 0x31 && bag[i + 5] === 0x41 && bag[i + 6] === 0x59) {
        const len = dv.getUint32(i - 4, true)
        if (i + len > bag.length) continue
        inputs.push({ name: `demo-ros1-bz2.bag chunk ${chunks++}`, bz: bag.subarray(i, i + len) })
        i += len - 1
      }
    }
    // larger streams from the samples (needs the bzip2 command)
    const samples = sampleBytes(400, 12 << 20)
    const blob = (from, max) => {
      const parts = []
      let n = 0
      for (const s of samples.slice(from)) {
        if (n >= max) break
        parts.push(s.bytes.subarray(0, Math.min(s.bytes.length, max - n)))
        n += parts.at(-1).length
      }
      const b = new Uint8Array(n)
      let o = 0
      for (const p of parts) {
        b.set(p, o)
        o += p.length
      }
      return b
    }
    const bzip2 = (data, level) => {
      const r = spawnSync('bzip2', [`-${level}`, '-c'], { input: data, maxBuffer: 1 << 30 })
      return r.status === 0 ? new Uint8Array(r.stdout) : null
    }
    const big = blob(0, 8 << 20)
    const big9 = bzip2(big, 9)
    if (big9) {
      inputs.push({ name: `samples ${(big.length / 1048576).toFixed(1)} MB, -9`, bz: big9, raw: big, time: true })
      const mid = blob(40, 3 << 20)
      inputs.push({ name: `samples ${(mid.length / 1048576).toFixed(1)} MB, -1`, bz: bzip2(mid, 1), raw: mid, time: true })
      const runs = new Uint8Array(2 << 20)
      for (let i = 0; i < runs.length; i++) runs[i] = (i >> 12) % 3 === 0 ? 0 : (i * 31) >> 9
      inputs.push({ name: 'runs 2 MB, -9', bz: bzip2(runs, 9), raw: runs, time: true })
      for (const s of samples.filter((s) => s.bytes.length < 200000).slice(0, 60)) inputs.push({ name: `${s.name}, -9`, bz: bzip2(s.bytes, 9) })
      inputs.push({ name: 'empty input, -9', bz: bzip2(new Uint8Array(0), 9) })
      inputs.push({ name: 'one byte, -1', bz: bzip2(Uint8Array.of(7), 1) })
    } else console.log('  bzip2: no bzip2 command on PATH, generated streams skipped')

    for (const { name, bz, raw, time } of inputs) {
      const cap = raw ? raw.length + 16 : 1 << 30
      cases.push({ name: `decode ${name}`, bytes: raw?.length ?? bz.length * 4, time: !!time, run: outcome(() => pl.bunzip2(bz, cap)) })
      if (time) cases.push({ name: `decode ${name} (Large File copy)`, bytes: raw.length, run: outcome(() => lf.bunzip2(bz, cap)) })
      else cases.push({ name: `decode ${name} (Large File copy)`, bytes: 0, time: false, run: outcome(() => lf.bunzip2(bz, cap)) })
    }
    // damage: small and mid-size inputs get many points, large ones a few
    let seed = 12345
    const rnd = (n) => {
      seed = (Math.imul(seed, 1103515245) + 12345) >>> 0
      return seed % n
    }
    for (const { name, bz } of inputs) {
      const big = bz.length > 1 << 20
      const cuts = big ? 6 : bz.length < 2000 ? Math.min(bz.length, 40) : 20
      for (let k = 0; k < cuts; k++) {
        const at = k === 0 ? bz.length - 1 : rnd(bz.length)
        cases.push({ name: `cut at ${at} ${name}`, bytes: 0, time: false, run: outcome(() => pl.bunzip2(bz.subarray(0, at), 1 << 30)) })
      }
      const flips = big ? 6 : 30
      for (let k = 0; k < flips; k++) {
        // the first ~100 bytes hold the tables: flip there more often
        const at = k % 2 ? rnd(Math.min(bz.length, 120)) : rnd(bz.length)
        const bit = rnd(8)
        const bad = bz.slice()
        bad[at] ^= 1 << bit
        cases.push({ name: `flip ${at}.${bit} ${name}`, bytes: 0, time: false, run: outcome(() => (k & 4 ? lf : pl).bunzip2(bad, 1 << 30)) })
      }
      for (const cap of [0, 15, 16, 17, 100, 4096, 65537]) cases.push({ name: `cap ${cap} ${name}`, bytes: 0, time: false, run: outcome(() => pl.bunzip2(bz, cap)) })
    }
    // joined streams, trailing junk, odd inputs
    const a = inputs[0].bz
    const b = inputs[1]?.bz ?? a
    const join2 = (x, y) => {
      const j = new Uint8Array(x.length + y.length)
      j.set(x)
      j.set(y, x.length)
      return j
    }
    cases.push({ name: 'two streams', bytes: 0, time: false, run: outcome(() => pl.bunzip2(join2(a, b), 1 << 30)) })
    cases.push({ name: 'stream + junk', bytes: 0, time: false, run: outcome(() => lf.bunzip2(join2(a, new TextEncoder().encode('junk after the stream')), 1 << 30)) })
    cases.push({ name: 'stream + BZ', bytes: 0, time: false, run: outcome(() => pl.bunzip2(join2(a, Uint8Array.of(0x42, 0x5a)), 1 << 30)) })
    cases.push({ name: 'stream + BZh0', bytes: 0, time: false, run: outcome(() => pl.bunzip2(join2(a, Uint8Array.of(0x42, 0x5a, 0x68, 0x30)), 1 << 30)) })
    cases.push({ name: 'stream + 1 byte', bytes: 0, time: false, run: outcome(() => pl.bunzip2(join2(a, Uint8Array.of(0x42)), 1 << 30)) })
    for (const bad of [new Uint8Array(0), Uint8Array.of(0x42), Uint8Array.of(0x42, 0x5a, 0x68), Uint8Array.of(0x42, 0x5a, 0x68, 0x3a), new TextEncoder().encode('not bzip2 at all'), Uint8Array.of(0x42, 0x5a, 0x68, 0x39, 0x17, 0x72, 0x45, 0x38, 0x50, 0x90, 0, 0, 0, 0)])
      cases.push({ name: `odd input (${bad.length} B)`, bytes: 0, time: false, run: outcome(() => pl.bunzip2(bad, 1 << 20)) })
    return cases
  })
