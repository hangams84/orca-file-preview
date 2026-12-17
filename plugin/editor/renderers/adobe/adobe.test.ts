import { assert, test } from 'orca/testing'
import { initializeCanvas, readPsd } from '../../../vendor/agpsd.js'
import { textType } from '../../app.ts'
import { decodeAiThumbnail, detectAi, isLossy, readLayers, readPsAi, readThumbnail, replacementCount } from './ai-parse.ts'
import { decodeMode, iccDescription, ppi, readPsdHeader, withDecodeMode } from './psd-header.ts'
import { allLayers, approximatedModes, buildLayers, canvasBlend, clipUnits, layerKind } from './psd-layers.ts'
import { isUniform, labToSrgb, linearToSrgb, maskToAlpha, toRgba8, workingFactor } from './psd-pixels.ts'
import { cmykCss, documentXmp, findXmpPackets, readXmp } from './xmp.ts'

const enc = (s: string) => new TextEncoder().encode(s)

/** A minimal PSD: header, empty colour-mode data, resources and layer sections, raw composite. */
function tinyPsd(o: { width: number; height: number; depth?: number; mode?: number; channels: number[][]; version?: 1 | 2 }): Uint8Array {
  const depth = o.depth ?? 8
  const version = o.version ?? 1
  const bpv = depth / 8
  const parts: number[] = []
  const u16 = (v: number) => parts.push((v >> 8) & 255, v & 255)
  const u32 = (v: number) => parts.push((v >>> 24) & 255, (v >> 16) & 255, (v >> 8) & 255, v & 255)
  parts.push(0x38, 0x42, 0x50, 0x53)
  u16(version)
  parts.push(0, 0, 0, 0, 0, 0)
  u16(o.channels.length)
  u32(o.height)
  u32(o.width)
  u16(depth)
  u16(o.mode ?? 3)
  u32(0) // colour mode data
  u32(0) // image resources
  if (version === 2) {
    u32(0)
    u32(0)
  } else u32(0) // layer and mask info
  u16(0) // raw composite
  for (const ch of o.channels) for (const v of ch) bpv === 2 ? u16(v) : parts.push(v)
  return new Uint8Array(parts)
}

initializeCanvas(
  () => {
    throw new Error('no canvas in tests')
  },
  (w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) })
)

// ---- PSD header ------------------------------------------------------------------------------------

test('PSD header: version, size, depth and mode; damaged headers are refused', () => {
  const b = tinyPsd({ width: 3, height: 2, channels: [[1, 2, 3, 4, 5, 6], [0, 0, 0, 0, 0, 0], [9, 9, 9, 9, 9, 9]] })
  const h = readPsdHeader(b)
  assert.equal(h.version, 1)
  assert.equal(h.width, 3)
  assert.equal(h.height, 2)
  assert.equal(h.depth, 8)
  assert.equal(h.mode, 3)
  assert.equal(h.channels, 3)
  assert.equal(readPsdHeader(tinyPsd({ width: 1, height: 1, version: 2, channels: [[0], [0], [0]] })).version, 2)
  assert.throws(() => readPsdHeader(enc('8BPX' + '\0'.repeat(30))))
  const bad = b.slice()
  bad[5] = 7
  assert.throws(() => readPsdHeader(bad))
  const zero = b.slice()
  zero[21] = 0
  assert.throws(() => readPsdHeader(zero))
})

test('Lab, Duotone and Multichannel are read as RGB / Grayscale channel data', () => {
  assert.equal(decodeMode(9), 3)
  assert.equal(decodeMode(8), 1)
  assert.equal(decodeMode(7), 1)
  assert.equal(decodeMode(4), 4)
  const lab = tinyPsd({ width: 1, height: 1, mode: 9, channels: [[255], [128], [128]] })
  const h = readPsdHeader(lab)
  const patched = withDecodeMode(lab, h)
  assert.equal(patched[25], 3)
  assert.equal(lab[25], 9) // the original stays intact
  const rgb = tinyPsd({ width: 1, height: 1, channels: [[1], [2], [3]] })
  assert.equal(withDecodeMode(rgb, readPsdHeader(rgb)), rgb)
})

test('vendor ag-psd reads a raw composite (8-bit RGB, 16-bit, PSB) and a patched Lab document', () => {
  const psd = readPsd(tinyPsd({ width: 2, height: 1, channels: [[255, 0], [0, 128], [0, 255]] }), { useImageData: true })
  assert.equal(psd.width, 2)
  assert.deepEqual(Array.from(psd.imageData!.data), [255, 0, 0, 255, 0, 128, 255, 255])
  const p16 = readPsd(tinyPsd({ width: 1, height: 1, depth: 16, channels: [[65535], [32768], [0]] }), { useImageData: true })
  assert.ok(p16.imageData!.data instanceof Uint16Array)
  const rgba = toRgba8(p16.imageData!, { depth: 16 })
  assert.deepEqual(Array.from(rgba.data), [255, 128, 0, 255])
  const psb = readPsd(tinyPsd({ width: 1, height: 1, version: 2, channels: [[10], [20], [30]] }), { useImageData: true })
  assert.deepEqual(Array.from(psb.imageData!.data), [10, 20, 30, 255])
  const lab = tinyPsd({ width: 1, height: 1, mode: 9, channels: [[255], [128], [128]] })
  const read = readPsd(withDecodeMode(lab, readPsdHeader(lab)), { useImageData: true })
  const white = toRgba8(read.imageData!, { depth: 8, lab: true })
  assert.ok(white.data[0] >= 253 && white.data[1] >= 253 && white.data[2] >= 253)
})

test('ICC profile description: v2 desc and v4 mluc', () => {
  const v2 = new Uint8Array(200)
  const dv = new DataView(v2.buffer)
  v2.set(enc('acsp'), 36)
  dv.setUint32(128, 1)
  v2.set(enc('desc'), 132)
  dv.setUint32(136, 144)
  dv.setUint32(140, 40)
  v2.set(enc('desc'), 144)
  dv.setUint32(152, 10)
  v2.set(enc('Demo RGB\0'), 156)
  assert.equal(iccDescription(v2), 'Demo RGB')
  const v4 = new Uint8Array(220)
  const d4 = new DataView(v4.buffer)
  v4.set(enc('acsp'), 36)
  d4.setUint32(128, 1)
  v4.set(enc('desc'), 132)
  d4.setUint32(136, 144)
  d4.setUint32(140, 60)
  v4.set(enc('mluc'), 144)
  d4.setUint32(152, 1)
  d4.setUint32(156, 12)
  d4.setUint32(164, 8) // length in bytes
  d4.setUint32(168, 28) // offset from the tag start
  'Demo'.split('').forEach((c, i) => d4.setUint16(144 + 28 + i * 2, c.charCodeAt(0)))
  assert.equal(iccDescription(v4), 'Demo')
  assert.equal(iccDescription(new Uint8Array(10)), null)
  assert.equal(iccDescription(undefined), null)
})

test('resolution in pixels per inch', () => {
  assert.equal(ppi({ horizontalResolution: 300, horizontalResolutionUnit: 'PPI' }), 300)
  assert.ok(Math.abs(ppi({ horizontalResolution: 100, horizontalResolutionUnit: 'PPCM' })! - 254) < 1e-9)
  assert.equal(ppi(undefined), null)
})

// ---- pixels ------------------------------------------------------------------------------------------

test('pixel conversion: 8/16/32-bit, Lab, downscale with alpha weighting', () => {
  const p8 = toRgba8({ width: 1, height: 1, data: [10, 20, 30, 40] }, { depth: 8 })
  assert.deepEqual(Array.from(p8.data), [10, 20, 30, 40])
  const p32 = toRgba8({ width: 1, height: 1, data: new Float32Array([1, 0.5, 0, 1]) }, { depth: 32 })
  assert.deepEqual(Array.from(p32.data), [255, 188, 0, 255])
  // a 2×2 block: one opaque red pixel, three transparent → red at quarter alpha (not darkened)
  const block = toRgba8({ width: 2, height: 2, data: [255, 0, 0, 255, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, { depth: 8, k: 2 })
  assert.deepEqual(Array.from(block.data), [255, 0, 0, 64])
  const odd = toRgba8({ width: 3, height: 1, data: new Array(12).fill(255) }, { depth: 8, k: 2 })
  assert.equal(odd.width, 2)
  assert.equal(linearToSrgb(0), 0)
  assert.equal(linearToSrgb(2), 1)
  const black = labToSrgb(0, 0, 0)
  assert.deepEqual(black, [0, 0, 0])
  const red = labToSrgb(53.24, 80.09, 67.2)
  assert.ok(red[0] > 240 && red[1] < 30 && red[2] < 40, `sRGB red from Lab: ${red}`)
  const mask = maskToAlpha({ width: 2, height: 1, data: [255, 255, 255, 255, 0, 0, 0, 255] }, 8, 2)
  assert.equal(mask.data[3], 128)
})

test('uniform (placeholder) composites and working scale', () => {
  assert.ok(isUniform({ width: 2, height: 1, data: new Uint8ClampedArray([255, 255, 255, 255, 254, 255, 255, 255]) }))
  assert.ok(!isUniform({ width: 2, height: 1, data: new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 255]) }))
  assert.equal(workingFactor(1000, 1000, 12_000_000), 1)
  assert.equal(workingFactor(10000, 10000, 12_000_000), 3)
})

// ---- layers ----------------------------------------------------------------------------------------------

test('blend modes: exact canvas operations and approximations', () => {
  assert.deepEqual(canvasBlend('multiply'), { op: 'multiply', exact: true })
  assert.deepEqual(canvasBlend('linear dodge'), { op: 'lighter', exact: true })
  assert.equal(canvasBlend('normal').op, 'source-over')
  assert.equal(canvasBlend(undefined).op, 'source-over')
  assert.equal(canvasBlend('vivid light').exact, false)
  assert.equal(canvasBlend('dissolve').exact, false)
})

test('layer kinds, tree, visibility and clipping units', () => {
  assert.equal(layerKind({ children: [] }), 'group')
  assert.equal(layerKind({ text: { text: 'x' } }), 'text')
  assert.equal(layerKind({ adjustment: { type: 'levels' } }), 'adjustment')
  assert.equal(layerKind({ placedLayer: {} }), 'smart')
  assert.equal(layerKind({ vectorFill: {}, vectorMask: {} }), 'shape')
  assert.equal(layerKind({ vectorFill: {} }), 'fill')
  assert.equal(layerKind({ left: 0, top: 0, right: 4, bottom: 4 }), 'pixel')
  assert.equal(layerKind({}), 'empty')
  const nodes = buildLayers(
    [
      { name: 'bg', left: 0, top: 0, right: 2, bottom: 2 },
      {
        name: 'grp',
        opened: true,
        children: [
          { name: 'base', left: 0, top: 0, right: 2, bottom: 2, blendMode: 'vivid light' },
          { name: 'clip', clipping: true, left: 0, top: 0, right: 2, bottom: 2, opacity: 0.5 },
          { name: 'off', hidden: true, left: 0, top: 0, right: 1, bottom: 1 }
        ]
      },
      { name: 'T', text: { text: 'Hello\rWorld' } }
    ],
    { depth: 8 }
  )
  assert.equal(nodes.length, 3)
  assert.equal(nodes[1].blend, 'pass through')
  assert.equal(nodes[1].children!.length, 3)
  assert.equal(nodes[2].text, 'Hello\nWorld')
  const all = allLayers(nodes)
  assert.deepEqual(all.map((n) => n.key), [0, 1, 2, 3, 4, 5])
  assert.equal(all.find((n) => n.name === 'off')!.visible, false)
  assert.equal(all.find((n) => n.name === 'clip')!.opacity, 0.5)
  const units = clipUnits(nodes[1].children!)
  assert.equal(units.length, 2)
  assert.deepEqual(units[0].clipped.map((n) => n.name), ['clip'])
  assert.deepEqual(approximatedModes(nodes), ['vivid light'])
  // a clipping layer with nothing below draws on its own
  assert.equal(clipUnits(buildLayers([{ name: 'c', clipping: true }], { depth: 8 })).length, 1)
})

// ---- XMP -------------------------------------------------------------------------------------------------

const XMP = `<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF>
<rdf:Description rdf:about="" xmp:CreateDate="2026-01-02T03:04:05Z">
<xmp:CreatorTool>Demo Tool &amp; Co</xmp:CreatorTool>
<dc:title><rdf:Alt><rdf:li xml:lang="x-default">Poster</rdf:li></rdf:Alt></dc:title>
<xmp:Thumbnails><rdf:Alt><rdf:li rdf:parseType="Resource"><xmpGImg:width>256</xmpGImg:width><xmpGImg:height>128</xmpGImg:height>
<xmpGImg:format>JPEG</xmpGImg:format><xmpGImg:image>/9j/4AAQSkZJRgABAgEASABIAAD/&#xA;7QAsUGhvdG9zaG9w</xmpGImg:image></rdf:li></rdf:Alt></xmp:Thumbnails>
<xmpTPg:NPages>3</xmpTPg:NPages>
<xmpTPg:MaxPageSize rdf:parseType="Resource"><stDim:w>595.28</stDim:w><stDim:h>841.89</stDim:h><stDim:unit>Points</stDim:unit></xmpTPg:MaxPageSize>
<xmpTPg:Fonts><rdf:Bag><rdf:li rdf:parseType="Resource"><stFnt:fontName>DemoSans-Bold</stFnt:fontName><stFnt:fontFamily>Demo Sans</stFnt:fontFamily><stFnt:fontFace>Bold</stFnt:fontFace><stFnt:fontType>Open Type</stFnt:fontType></rdf:li></rdf:Bag></xmpTPg:Fonts>
<xmpTPg:PlateNames><rdf:Seq><rdf:li>Cyan</rdf:li><rdf:li>Black</rdf:li></rdf:Seq></xmpTPg:PlateNames>
<xmpTPg:SwatchGroups><rdf:Seq>
<rdf:li rdf:parseType="Resource"><xmpG:groupName>Default</xmpG:groupName><xmpG:Colorants><rdf:Seq>
<rdf:li rdf:parseType="Resource"><xmpG:swatchName>Red</xmpG:swatchName><xmpG:mode>RGB</xmpG:mode><xmpG:type>PROCESS</xmpG:type><xmpG:red>255</xmpG:red><xmpG:green>0</xmpG:green><xmpG:blue>0</xmpG:blue></rdf:li>
<rdf:li xmpG:swatchName="Leaf" xmpG:mode="CMYK" xmpG:type="SPOT" xmpG:cyan="100" xmpG:magenta="0" xmpG:yellow="100" xmpG:black="0"/>
</rdf:Seq></xmpG:Colorants></rdf:li>
<rdf:li rdf:parseType="Resource"><xmpG:groupName>Greys</xmpG:groupName><xmpG:Colorants><rdf:Seq>
<rdf:li rdf:parseType="Resource"><xmpG:swatchName>Half</xmpG:swatchName><xmpG:mode>GRAY</xmpG:mode><xmpG:gray>50</xmpG:gray></rdf:li>
</rdf:Seq></xmpG:Colorants></rdf:li>
</rdf:Seq></xmpTPg:SwatchGroups>
</rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>`

test('XMP: creator, dates, pages, size, fonts, swatches, plates and thumbnail', () => {
  const x = readXmp(XMP)
  assert.equal(x.creatorTool, 'Demo Tool & Co')
  assert.equal(x.createDate, '2026-01-02T03:04:05Z')
  assert.equal(x.title, 'Poster')
  assert.equal(x.nPages, 3)
  assert.deepEqual(x.maxPageSize, { w: 595.28, h: 841.89, unit: 'Points' })
  assert.deepEqual(x.fonts, [{ name: 'DemoSans-Bold', family: 'Demo Sans', face: 'Bold', type: 'Open Type' }])
  assert.deepEqual(x.plates, ['Cyan', 'Black'])
  assert.equal(x.swatches.length, 3)
  assert.equal(x.swatches[0].css, '#ff0000')
  assert.equal(x.swatches[0].group, 'Default')
  assert.equal(x.swatches[1].name, 'Leaf')
  assert.equal(x.swatches[1].css, '#00ff00')
  assert.equal(x.swatches[2].group, 'Greys')
  assert.equal(x.swatches[2].css, '#808080')
  assert.equal(x.thumbnails.length, 1)
  assert.equal(x.thumbnails[0].width, 256)
  assert.equal(x.thumbnails[0].base64, '/9j/4AAQSkZJRgABAgEASABIAAD/7QAsUGhvdG9zaG9w')
  assert.equal(cmykCss(0, 0, 0, 100), '#000000')
})

test('XMP packets are found in file bytes; the document packet wins', () => {
  const img = '<x:xmpmeta><rdf:Description xmp:CreatorTool="Image"/></x:xmpmeta>'
  const bytes = enc(`%PDF-1.6\n${img}\nstream\n${XMP}\nendstream`)
  const packets = findXmpPackets(bytes)
  assert.equal(packets.length, 2)
  assert.equal(readXmp(documentXmp(packets)!).nPages, 3)
  assert.equal(documentXmp([]), null)
})

// ---- Illustrator -------------------------------------------------------------------------------------------

test('Illustrator kinds: PDF-compatible, PostScript, DOS EPS wrapper', () => {
  assert.equal(detectAi(enc('%PDF-1.6\n%âãÏÓ')).kind, 'pdf')
  assert.equal(detectAi(enc('%!PS-Adobe-3.0\n%%Creator: x')).kind, 'ps')
  assert.equal(detectAi(enc('hello')).kind, 'unknown')
  const ps = enc('%!PS-Adobe-3.0 EPSF-3.0\n')
  const eps = new Uint8Array(30 + ps.length)
  const dv = new DataView(eps.buffer)
  eps.set([0xc5, 0xd0, 0xd3, 0xc6])
  dv.setUint32(4, 30, true)
  dv.setUint32(8, ps.length, true)
  eps.set(ps, 30)
  assert.deepEqual(detectAi(eps), { kind: 'ps', offset: 30, length: ps.length })
})

test('lossy text route: replacement characters are counted', () => {
  const lossy = enc('%PDF-1.6\n%\uFFFD\uFFFD\uFFFD\uFFFD\n')
  assert.equal(replacementCount(lossy), 4)
  assert.ok(isLossy(lossy))
  assert.ok(!isLossy(new Uint8Array([0x25, 0x50, 0xef, 0xbf, 0x00, 0xe2, 0xe3])))
  // the text family routes such a document here
  assert.equal(textType('web', lossy), 'ai')
})

test('PostScript Illustrator: DSC comments, continued font lists and layers', () => {
  const text = [
    '%!PS-Adobe-3.0 ',
    '%%Creator: Illustrator(R) 8.0 (Demo)',
    '%%Title: (poster \\(v2\\).ai)',
    '%%CreationDate: (12/17/26) (10:00 AM)',
    '%%For: (Demo) (Demo)',
    '%%BoundingBox: 0 0 400 300',
    '%%HiResBoundingBox: 0.5 0 400.25 300',
    '%%DocumentFonts: Helvetica',
    '%%+ Helvetica-Bold',
    '%%DocumentProcessColors: Cyan Black',
    '%%DocumentCustomColors: (Demo Spot)',
    '%AI5_FileFormat 4.0',
    '%AI5_ArtSize: 612 792',
    '%%EndComments',
    '%AI5_BeginLayer',
    '1 1 1 1 0 0 0 79 128 255 0 50 Lb',
    '(Background) Ln',
    '%AI5_EndLayer--',
    '%AI5_BeginLayer',
    '0 1 0 0 0 0 1 255 79 79 0 50 Lb',
    '(Hidden \\(old\\)) Ln',
    '%AI5_EndLayer--'
  ].join('\r\n')
  const ai = readPsAi(text)
  assert.equal(ai.version, 8)
  assert.equal(ai.title, 'poster (v2).ai')
  assert.equal(ai.creationDate, '12/17/26 10:00 AM')
  assert.deepEqual(ai.boundingBox, [0, 0, 400, 300])
  assert.deepEqual(ai.hiResBoundingBox, [0.5, 0, 400.25, 300])
  assert.deepEqual(ai.fonts, ['Helvetica', 'Helvetica-Bold'])
  assert.deepEqual(ai.processColors, ['Cyan', 'Black'])
  assert.deepEqual(ai.customColors, ['Demo Spot'])
  assert.deepEqual(ai.artSize, [612, 792])
  assert.equal(ai.fileFormat, '4.0')
  const layers = readLayers(text)
  assert.equal(layers.length, 2)
  assert.deepEqual(layers[0], { name: 'Background', visible: true, printing: true, locked: false, colour: 'rgb(79, 128, 255)' })
  assert.equal(layers[1].name, 'Hidden (old)')
  assert.equal(layers[1].visible, false)
  assert.equal(layers[1].locked, true)
})

test('%AI7_Thumbnail: colour table, RLE runs and the 0xFD escape', () => {
  const pal = new Uint8Array(768)
  pal.set([255, 0, 0], 1 * 3)
  pal.set([0, 0, 255], 0xfd * 3)
  // RLE: 3 × index 1, a literal 0xFD, one index 0
  const data = new Uint8Array([...pal, 0x52, 0x4c, 0x45, 0xfd, 3, 1, 0xfd, 0xfd, 0])
  const t = decodeAiThumbnail(data, 5, 1, 8)!
  assert.deepEqual(Array.from(t.rgba.subarray(0, 4)), [255, 0, 0, 255])
  assert.deepEqual(Array.from(t.rgba.subarray(8, 12)), [255, 0, 0, 255])
  assert.deepEqual(Array.from(t.rgba.subarray(12, 16)), [0, 0, 255, 255])
  assert.deepEqual(Array.from(t.rgba.subarray(16, 20)), [0, 0, 0, 255])
  // the hex form inside the PostScript comments
  const hex = Array.from(data, (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase()
  const lines = hex.match(/.{1,64}/g)!.map((l) => '%' + l).join('\n')
  const parsed = readThumbnail(`%AI7_Thumbnail: 5 1 8\n%%BeginData: ${hex.length} Hex Bytes\n${lines}\n%%EndData\n`)!
  assert.equal(parsed.width, 5)
  assert.deepEqual(Array.from(parsed.rgba), Array.from(t.rgba))
  assert.equal(readThumbnail('%AI7_Thumbnail: 0 0 8'), null)
})
