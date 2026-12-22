// Parity group "xz": GIMP's .xz decoder (gimp/xz.ts) and the 7z LZMA / LZMA2 decoders (prop/lzma.ts,
// through prop/sevenzip.ts for the archives). Realistic inputs come from Python's lzma module
// (tools/rust-parity/xz-gen.py) over the repository's samples; without Python those cases are skipped.
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/** A deterministic pseudo-random sequence (damage positions). */
function rng(seed) {
  let s = seed >>> 0
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 4294967296
  }
}

function generate(ROOT, data) {
  const dir = mkdtempSync(join(tmpdir(), 'fp-xz-'))
  try {
    writeFileSync(join(dir, 'in.bin'), data)
    for (const py of ['python', 'python3', 'py']) {
      const r = spawnSync(py, [join(ROOT, 'tools/rust-parity/xz-gen.py'), join(dir, 'in.bin'), join(dir, 'out')], { stdio: ['ignore', 'ignore', 'pipe'] })
      if (r.status === 0) {
        const f = (n) => new Uint8Array(readFileSync(join(dir, 'out', n)))
        return Object.fromEntries(['p6.xz', 'p1-sha.xz', 'lc0lp2-none.xz', 'delta.xz', 'two.xz', 'raw.lzma2', 'raw-lc4.lzma2', 'raw.props', 'raw.lzma', 'lp3.props', 'lp3.lzma'].map((n) => [n, f(n)]))
      }
    }
    console.log('  xz: no Python with lzma: generated inputs skipped')
    return null
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

export default ({ register, imp, sampleBytes, ROOT }) =>
  register('xz', async () => {
    const xz = await imp('plugin/editor/renderers/gimp/xz.ts')
    const lz = await imp('plugin/editor/renderers/prop/lzma.ts')
    const sz = await imp('plugin/editor/renderers/prop/sevenzip.ts')
    const cases = []
    const concat = (limit) => {
      const out = new Uint8Array(limit)
      let o = 0
      for (const s of sampleBytes()) {
        const n = Math.min(s.bytes.length, limit - o)
        out.set(s.bytes.subarray(0, n), o)
        o += n
        if (o >= limit) break
      }
      return out.subarray(0, o)
    }
    const big = concat(8 << 20)
    const small = concat(384 << 10)
    const genBig = generate(ROOT, big)
    const genSmall = genBig && generate(ROOT, small)
    const file = (rel) => new Uint8Array(readFileSync(join(ROOT, rel)))
    const xcf = file('samples/sample.xcf.xz')

    /** Truncations and bit flips of `bytes`, each run through `run`. */
    const damage = (label, bytes, run, cuts = 30, flips = 50, seed = 1) => {
      const r = rng(seed)
      for (let k = 0; k < cuts; k++) {
        const at = k < 12 ? k : Math.floor(r() * bytes.length)
        cases.push({ name: `${label} cut at ${at}`, bytes: 0, time: false, run: () => run(bytes.subarray(0, at)) })
      }
      for (let k = 0; k < flips; k++) {
        const at = Math.floor(r() * bytes.length)
        const bit = 1 << Math.floor(r() * 8)
        const bad = bytes.slice()
        bad[at] ^= bit
        cases.push({ name: `${label} flip ${at}:${bit}`, bytes: 0, time: false, run: () => run(bad) })
      }
    }

    // ---- xz ----
    const unxz = (b, cap = 1 << 30) => xz.unxz(b, cap)
    cases.push({ name: 'sample.xcf.xz', bytes: 0, time: false, run: () => unxz(xcf) })
    for (const cap of [0, 10, 16, 17, 1000, 65536, 100000]) cases.push({ name: `sample.xcf.xz capped ${cap}`, bytes: 0, time: false, run: () => unxz(xcf, cap) })
    damage('sample.xcf.xz', xcf, (b) => unxz(b), 40, 120, 7)
    for (const bad of [new Uint8Array(0), Uint8Array.of(0xfd, 0x37, 0x7a, 0x58, 0x5a, 0), xcf.subarray(0, 12)]) cases.push({ name: `bad xz (${bad.length} B)`, bytes: 0, time: false, run: () => unxz(bad) })
    if (genBig) {
      for (const n of ['p6.xz', 'p1-sha.xz', 'lc0lp2-none.xz', 'delta.xz', 'two.xz']) cases.push({ name: `xz ${n}, ${(big.length / 1048576).toFixed(1)} MB`, bytes: big.length, run: () => unxz(genBig[n]) })
      cases.push({ name: 'xz p6.xz capped 5 MB', bytes: 0, time: false, run: () => unxz(genBig['p6.xz'], 5 << 20) })
      for (const n of ['p6.xz', 'delta.xz', 'two.xz', 'lc0lp2-none.xz']) damage(`xz ${n} (384 KB)`, genSmall[n], (b) => unxz(b), 20, 40, n.length)
    }

    // ---- raw LZMA / LZMA2 (7z coders) ----
    if (genBig) {
      cases.push({ name: `lzma2 raw, ${(big.length / 1048576).toFixed(1)} MB`, bytes: big.length, run: () => lz.decodeLzma2(genBig['raw.lzma2'], big.length) })
      cases.push({ name: 'lzma2 raw lc=4', bytes: big.length, run: () => lz.decodeLzma2(genBig['raw-lc4.lzma2'], big.length) })
      cases.push({ name: `lzma raw, ${(big.length / 1048576).toFixed(1)} MB`, bytes: big.length, run: () => lz.decodeLzma(genBig['raw.lzma'], genBig['raw.props'], big.length) })
      cases.push({ name: 'lzma raw lc=1 lp=3 pb=3', bytes: big.length, run: () => lz.decodeLzma(genBig['lp3.lzma'], genBig['lp3.props'], big.length) })
      const n = small.length
      for (const size of [0, 1, n - 1, n + 1, n * 2]) {
        cases.push({ name: `lzma2 size ${size}`, bytes: 0, time: false, run: () => lz.decodeLzma2(genSmall['raw.lzma2'], size) })
        cases.push({ name: `lzma size ${size}`, bytes: 0, time: false, run: () => lz.decodeLzma(genSmall['raw.lzma'], genSmall['raw.props'], size) })
      }
      cases.push({ name: 'lzma short props', bytes: 0, time: false, run: () => lz.decodeLzma(genSmall['raw.lzma'], genSmall['raw.props'].subarray(0, 4), n) })
      cases.push({ name: 'lzma bad props', bytes: 0, time: false, run: () => lz.decodeLzma(genSmall['raw.lzma'], Uint8Array.of(225, 0, 0, 1, 0), n) })
      damage('lzma2 raw (384 KB)', genSmall['raw.lzma2'], (b) => lz.decodeLzma2(b, n), 25, 60, 3)
      damage('lzma2 raw lc=4 (384 KB)', genSmall['raw-lc4.lzma2'], (b) => lz.decodeLzma2(b, n), 10, 30, 4)
      damage('lzma raw (384 KB)', genSmall['raw.lzma'], (b) => lz.decodeLzma(b, genSmall['raw.props'], n), 25, 60, 5)
      damage('lzma raw lp=3 (384 KB)', genSmall['lp3.lzma'], (b) => lz.decodeLzma(b, genSmall['lp3.props'], n), 10, 30, 6)
    }
    for (const bad of [new Uint8Array(0), Uint8Array.of(0), Uint8Array.of(1), Uint8Array.of(0x80), Uint8Array.of(0xe0, 0, 0, 0, 1), Uint8Array.of(0xe0, 0, 0, 0, 1, 93), Uint8Array.of(2, 0, 0, 65, 0), Uint8Array.of(0x60, 0, 0, 0, 1, 0)])
      cases.push({ name: `bad lzma2 [${[...bad].join(',')}]`, bytes: 0, time: false, run: () => lz.decodeLzma2(bad, 4) })

    // ---- 7z archives (headers may be LZMA-encoded) ----
    const unpackAll = (b) => {
      const z = sz.readSevenZip(b)
      return z.entries.map((e) => {
        try {
          return [e.path, e.dir ? null : z.read(e)]
        } catch (x) {
          return [e.path, `${x?.message}`]
        }
      })
    }
    for (const rel of ['samples/sample.edz', 'samples/sample.zw1', 'samples/damaged.edz']) {
      const b = file(rel)
      cases.push({ name: rel, bytes: 0, time: false, run: () => unpackAll(b) })
      damage(rel, b, unpackAll, 15, 80, rel.length)
    }
    return cases
  })
