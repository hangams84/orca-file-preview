import { assert, test } from 'orca/testing'
import { after } from 'node:test'
import { join } from 'node:path'
import { slimOffice } from './office.ts'
import { encodePng } from './image.ts'
import { ZipReader, ZipWriter } from './zip.ts'
import { cleanup, tmp } from '../test/tmp.ts'

after(cleanup)

const noise = (w: number, h: number): Buffer => {
  const data = new Uint8Array(w * h * 4)
  let s = 1
  for (let i = 0; i < data.length; i++) data[i] = i % 4 === 3 ? 255 : (s = (Math.imul(s, 1103515245) + 12345) >>> 0) >>> 24
  return encodePng({ width: w, height: h, data })
}

test('downscales large images, empties media, copies the rest unchanged', async () => {
  const d = tmp()
  const src = join(d, 'deck.pptx')
  const z = new ZipWriter(src)
  await z.add('[Content_Types].xml', Buffer.from('<Types/>'))
  await z.add('ppt/presentation.xml', Buffer.from('<p:presentation/>'.repeat(100)))
  await z.add('ppt/media/image1.png', noise(3000, 2000), false)
  await z.add('ppt/media/small.png', noise(20, 20), false)
  await z.add('ppt/media/media1.mp4', Buffer.alloc(500000, 9), false)
  await z.close()
  const dst = join(d, 'out.pptx')
  const r = await slimOffice(src, dst, 50 * 2 ** 20, () => {})
  assert.equal(r.imagesScaled, 1)
  assert.equal(r.mediaStripped, 1)
  assert.equal(r.maxSide, 2048)
  const a = await ZipReader.open(src)
  const b = await ZipReader.open(dst)
  assert.deepEqual(b.entries.map((e) => e.name), a.entries.map((e) => e.name))
  assert.equal(b.get('ppt/media/media1.mp4')!.size, 0)
  const img = await b.read(b.get('ppt/media/image1.png')!)
  assert.deepEqual([img.readUInt32BE(16), img.readUInt32BE(20)], [1500, 1000])
  assert.deepEqual(await b.read(b.get('ppt/presentation.xml')!), await a.read(a.get('ppt/presentation.xml')!))
  assert.deepEqual(await b.read(b.get('ppt/media/small.png')!), await a.read(a.get('ppt/media/small.png')!))
  await a.close()
  await b.close()
})

test('shrinks harder, then drops images, until the budget fits', async () => {
  const d = tmp()
  const src = join(d, 'doc.docx')
  const z = new ZipWriter(src)
  await z.add('word/document.xml', Buffer.from('<w:document/>'))
  for (let i = 0; i < 3; i++) await z.add(`word/media/image${i}.png`, noise(1500, 1500), false)
  await z.close()
  const r = await slimOffice(src, join(d, 'o.docx'), 20000, () => {})
  assert.equal(r.maxSide, 0)
  assert.equal(r.imagesDropped, 3)
  assert.ok(r.bytes < 20000)
})
