import { assert, test } from 'orca/testing'
import { after } from 'node:test'
import { readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseNpyHeader, writeSkeleton } from './ai.ts'
import { ZipReader, ZipWriter } from './zip.ts'
import { cleanup, tmp } from '../test/tmp.ts'

after(cleanup)

function safetensors(tensors: Record<string, [string, number[], number]>): Buffer {
  const h: Record<string, unknown> = { __metadata__: { format: 'pt' } }
  let off = 0
  for (const [k, [dt, shape, item]] of Object.entries(tensors)) {
    const n = shape.reduce((a, b) => a * b, 1) * item
    h[k] = { dtype: dt, shape, data_offsets: [off, off + n] }
    off += n
  }
  let j = Buffer.from(JSON.stringify(h))
  if (j.length % 8) j = Buffer.concat([j, Buffer.alloc(8 - (j.length % 8), 32)])
  const len = Buffer.alloc(8)
  len.writeBigUInt64LE(BigInt(j.length))
  return Buffer.concat([len, j, Buffer.alloc(off, 7)])
}

test('safetensors: same header, no data, a note in __metadata__', async () => {
  const d = tmp()
  const src = join(d, 'm.safetensors')
  writeFileSync(src, safetensors({ 'a.weight': ['F32', [256, 1024], 4], 'a.bias': ['F16', [1024], 2] }))
  const r = await writeSkeleton(src, join(d, 'out'), 'safetensors')
  const b = readFileSync(r.path)
  const n = Number(b.readBigUInt64LE(0))
  assert.equal(b.length, 8 + n)
  const h = JSON.parse(b.toString('utf8', 8))
  assert.deepEqual(h['a.weight'], { dtype: 'F32', shape: [256, 1024], data_offsets: [0, 1048576] })
  assert.equal(h.__metadata__.format, 'pt')
  assert.match(h.__metadata__['lfx.skeleton'], /tensor data removed/)
  assert.equal(r.tensors, 2)
  assert.equal(r.dropped, 1048576 + 2048)
})

function gguf(): Buffer {
  const parts: Buffer[] = []
  const u32 = (v: number) => { const b = Buffer.alloc(4); b.writeUInt32LE(v); parts.push(b) }
  const u64 = (v: number) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(v)); parts.push(b) }
  const str = (s: string) => { const b = Buffer.from(s); u64(b.length); parts.push(b) }
  parts.push(Buffer.from('GGUF'))
  u32(3)
  u64(2) // tensors
  u64(3) // kv
  str('general.architecture'); u32(8); str('llama')
  str('general.alignment'); u32(4); u32(64)
  str('tokenizer.ggml.tokens'); u32(9); u32(8); u64(2); str('a'); str('b')
  str('blk.0.attn_q.weight'); u32(2); u64(64); u64(64); u32(0); u64(0)
  str('output.weight'); u32(1); u64(64); u32(1); u64(16384)
  const head = Buffer.concat(parts)
  const pad = Math.ceil(head.length / 64) * 64 - head.length
  return Buffer.concat([head, Buffer.alloc(pad), Buffer.alloc(16384 + 128, 1)])
}

test('GGUF: header, key-values and tensor infos kept, data cut, one key-value added', async () => {
  const d = tmp()
  const src = join(d, 'm.gguf')
  const g = gguf()
  writeFileSync(src, g)
  const r = await writeSkeleton(src, join(d, 'out'), 'gguf')
  const b = readFileSync(r.path)
  assert.equal(b.toString('latin1', 0, 4), 'GGUF')
  assert.equal(Number(b.readBigUInt64LE(8)), 2)
  assert.equal(Number(b.readBigUInt64LE(16)), 4) // 3 + lfx.skeleton
  assert.ok(b.includes(Buffer.from('lfx.skeleton')))
  assert.ok(b.includes(Buffer.from('output.weight')))
  assert.ok(b.length < g.length - 16000)
  assert.equal(r.tensors, 2)
  // the infos follow the added key-value unchanged
  assert.equal(b.subarray(b.length - 60).toString('latin1').includes('output.weight'), true)
})

test('PyTorch zip: storages dropped, everything else copied', async () => {
  const d = tmp()
  const src = join(d, 'm.pt')
  const z = new ZipWriter(src)
  await z.add('archive/data.pkl', Buffer.from([0x80, 2, 0x7d, 0x2e]), false)
  await z.add('archive/version', Buffer.from('3\n'), false)
  await z.add('archive/data/0', Buffer.alloc(100000, 1), false)
  await z.add('archive/data/1', Buffer.alloc(50000, 2), false)
  await z.close()
  const r = await writeSkeleton(src, join(d, 'out'), 'pt')
  const zr = await ZipReader.open(r.path)
  assert.deepEqual(zr.entries.map((e) => e.name), ['archive/data.pkl', 'archive/version'])
  assert.deepEqual([...(await zr.read(zr.entries[0]))], [0x80, 2, 0x7d, 0x2e])
  await zr.close()
  assert.equal(r.dropped, 150000)
  const legacy = join(d, 'old.pt')
  writeFileSync(legacy, Buffer.from([0x80, 2, 0x8a, 0x0a]))
  await assert.rejects(writeSkeleton(legacy, join(d, 'o2'), 'pt'), /legacy/)
})

// minimal protobuf writer for an ONNX ModelProto
const vint = (v: number): number[] => { const o: number[] = []; while (v >= 128) { o.push((v % 128) | 128); v = Math.floor(v / 128) } o.push(v); return o }
const fld = (no: number, payload: Buffer): Buffer => Buffer.concat([Buffer.from([...vint(no * 8 + 2), ...vint(payload.length)]), payload])
const num = (no: number, v: number): Buffer => Buffer.from([...vint(no * 8), ...vint(v)])

test('ONNX: initializer data replaced by an external-data marker; nodes kept', async () => {
  const d = tmp()
  const tensor = Buffer.concat([num(1, 4), num(1, 1000), num(2, 1), fld(8, Buffer.from('W')), fld(9, Buffer.alloc(16000, 3))])
  const node = Buffer.concat([fld(1, Buffer.from('X')), fld(1, Buffer.from('W')), fld(2, Buffer.from('Y')), fld(4, Buffer.from('MatMul'))])
  const graph = Buffer.concat([fld(1, node), fld(2, Buffer.from('g')), fld(5, tensor)])
  const model = Buffer.concat([num(1, 8), fld(2, Buffer.from('test')), fld(7, graph), fld(8, Buffer.concat([fld(1, Buffer.from('')), num(2, 17)]))])
  const src = join(d, 'm.onnx')
  writeFileSync(src, model)
  const r = await writeSkeleton(src, join(d, 'out'), 'onnx')
  const b = readFileSync(r.path)
  assert.ok(b.length < 400, `skeleton is ${b.length} bytes`)
  assert.ok(b.includes(Buffer.from('MatMul')))
  assert.ok(b.includes(Buffer.from('lfx-skeleton-removed')))
  assert.ok(b.includes(Buffer.from('16000')))
  assert.equal(r.tensors, 1)
  assert.equal(r.dropped, 16000)
})

test('NumPy .npz → safetensors skeleton (names, dtypes, shapes)', async () => {
  const d = tmp()
  const npy = (descr: string, shape: string, bytes: number): Buffer => {
    let h = `{'descr': '${descr}', 'fortran_order': False, 'shape': (${shape}), }`
    h = h.padEnd(Math.ceil((h.length + 11) / 64) * 64 - 11) + '\n'
    const head = Buffer.alloc(10)
    head[0] = 0x93
    head.write('NUMPY', 1, 'latin1')
    head[6] = 1
    head.writeUInt16LE(h.length, 8)
    return Buffer.concat([head, Buffer.from(h, 'latin1'), Buffer.alloc(bytes)])
  }
  assert.deepEqual(parseNpyHeader(npy('<f4', '3, 4', 48)).shape, [3, 4])
  const src = join(d, 'a.npz')
  const z = new ZipWriter(src)
  await z.add('x.npy', npy('<f4', '100, 10', 4000))
  await z.add('y.npy', npy('|u1', '7,', 7))
  await z.close()
  const r = await writeSkeleton(src, join(d, 'out'), 'npz')
  assert.ok(r.path.endsWith('.safetensors'))
  const b = readFileSync(r.path)
  const h = JSON.parse(b.toString('utf8', 8).trim())
  assert.deepEqual(h.x, { dtype: 'F32', shape: [100, 10], data_offsets: [0, 4000] })
  assert.deepEqual(h.y, { dtype: 'U8', shape: [7], data_offsets: [4000, 4007] })
  assert.equal(h.__metadata__.format, 'numpy')
  assert.ok(statSync(r.path).size < 1000)
})
