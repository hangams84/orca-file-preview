// LZ4 edge cases beyond the main lz4 group: overlapping matches of every short period, wild-copy
// boundaries, caps under 16 bytes, the compressor on edge sizes and incompressible data, and both
// plugins' copies (the Large File one also compresses and hashes in the core).
export default ({ register, imp, sampleBytes, setTs }) =>
  register('lz4-extra', async () => {
    const pl = await imp('plugin/editor/renderers/ros/lz4.ts')
    const lf = await imp('largefile-plugin/worker/lib/ros/lz4.ts')
    const cases = []
    let seed = 12345
    const rnd = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) >>> 8) & 255

    // hand-made blocks: `lit` literal bytes, then one match of `len` at `offset`, then 5 literal bytes
    const seq = (lit, offset, len) => {
      const out = []
      const ml = len - 4
      out.push((Math.min(lit, 15) << 4) | Math.min(ml, 15))
      if (lit >= 15) {
        let r = lit - 15
        while (r >= 255) out.push(255), (r -= 255)
        out.push(r)
      }
      for (let i = 0; i < lit; i++) out.push(97 + (i % 26))
      out.push(offset & 255, offset >> 8)
      if (ml >= 15) {
        let r = ml - 15
        while (r >= 255) out.push(255), (r -= 255)
        out.push(r)
      }
      out.push(0x50, 1, 2, 3, 4, 5)
      return Uint8Array.from(out)
    }
    for (const offset of [1, 2, 3, 4, 5, 7, 8, 9, 15, 16, 17, 31, 32, 33])
      for (const len of [4, 5, 15, 16, 17, 18, 19, 31, 32, 33, 100, 300, 4000]) {
        const lit = Math.max(offset, 20)
        const b = seq(lit, offset, len)
        for (const [name, m] of [['plugin', pl], ['largefile', lf]]) cases.push({ name: `${name} overlap off=${offset} len=${len}`, bytes: 0, time: false, run: () => m.lz4Block(b, 0, 1 << 20) })
        cases.push({ name: `bad offset ${offset + lit} len=${len}`, bytes: 0, time: false, run: () => pl.lz4Block(seq(lit, lit + 1, len), 0, 1 << 20) })
      }
    // literal-only blocks of every length around the wild-copy boundary, as the last sequence and not
    for (let lit = 0; lit <= 40; lit++) {
      const b = seq(lit, 1, 4).subarray(0, lit >= 15 ? lit + 2 : lit + 1)
      cases.push({ name: `literals only ${lit}`, bytes: 0, time: false, run: () => lf.lz4Block(b, 0, 1 << 20) })
      const m = seq(lit, Math.max(1, lit), 6)
      if (lit) cases.push({ name: `literals ${lit} + match`, bytes: 0, time: false, run: () => lf.lz4Block(m, lit, 1 << 20) })
    }
    // caps around the 16-byte minimum buffer (TypeScript never allocates under 16 bytes)
    const run40 = seq(20, 1, 40)
    for (const cap of [0, 1, 15, 16, 17, 19, 20, 21, 24, 59, 60, 61, 64, 65, 66])
      for (const size of [0, 8, 16, 100]) {
        cases.push({ name: `cap ${cap} size ${size}`, bytes: 0, time: false, run: () => pl.lz4Block(run40, size, cap) })
        cases.push({ name: `largefile cap ${cap} size ${size}`, bytes: 0, time: false, run: () => lf.lz4Block(run40, size, cap) })
      }

    // compressor: edge sizes, runs, noise, text
    const inputs = []
    for (const n of [0, 1, 4, 11, 12, 13, 14, 16, 17, 20, 64, 255, 256, 270, 1000, 65535, 65536, 70000]) {
      const zeros = new Uint8Array(n)
      const noise = Uint8Array.from({ length: n }, rnd)
      const text = new TextEncoder().encode('ROS message field '.repeat(Math.ceil(n / 18) + 1).slice(0, n))
      const mixed = Uint8Array.from({ length: n }, (_, i) => ((i >> 7) & 1 ? rnd() : i & 3))
      inputs.push([`zeros ${n}`, zeros], [`noise ${n}`, noise], [`text ${n}`, text], [`mixed ${n}`, mixed])
    }
    const samples = sampleBytes()
    for (const s of samples.slice(120, 220)) inputs.push([s.name, s.bytes])
    for (const [name, b] of inputs) {
      cases.push({ name: `compress block ${name}`, bytes: 0, time: false, run: () => lf.lz4CompressBlock(b) })
      cases.push({ name: `compress frame ${name}`, bytes: 0, time: false, run: () => lf.lz4CompressFrame(b) })
      cases.push({ name: `xxh32 ${name}`, bytes: 0, time: false, run: () => [lf.xxh32(b), lf.xxh32(b, 0x9e3779b1), lf.xxh32(b, 0xffffffff)] })
      setTs(true)
      const f = lf.lz4CompressFrame(b)
      setTs(false)
      cases.push({ name: `frame round trip ${name}`, bytes: 0, time: false, run: () => lf.lz4Frame(f, b.length, 1 << 30) })
    }
    // a frame larger than one 4 MB block (two blocks, one stored)
    const big = new Uint8Array(4 * 1048576 + 300000)
    for (let i = 0; i < big.length; i++) big[i] = i < 4 * 1048576 ? (i * 7) & 63 : rnd()
    cases.push({ name: 'compress frame 4.3 MB, two blocks', bytes: big.length, run: () => lf.lz4CompressFrame(big) })
    // MCAP-sized chunks (the Large File extension's writer): 1 MB of samples
    const all = new Uint8Array(1 << 20)
    let o = 0
    for (const s of samples) {
      if (o >= all.length) break
      all.set(s.bytes.subarray(0, all.length - o), o)
      o += s.bytes.length
    }
    cases.push({ name: 'compress block 1 MB of samples', bytes: all.length, run: () => lf.lz4CompressBlock(all) })
    setTs(true)
    const blk = lf.lz4CompressBlock(all)
    setTs(false)
    cases.push({ name: 'decode block 1 MB of samples', bytes: all.length, run: () => lf.lz4Block(blk, all.length, 1 << 30) })
    return cases
  })
