import { assert, test } from 'orca/testing'
import { gradientAt, parseGbr, parseGgr, parseGih, parseGihHeader, parseGpl, parsePat, parseVbr, ResourceError, vbrMask, type Gradient } from './resources.ts'

const be32 = (v: number) => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255]
const ascii = (s: string) => [...new TextEncoder().encode(s)]

function gbr(name: string, w: number, h: number, bpp: number, data: number[], version = 2, spacing = 25): number[] {
  const nb = [...ascii(name), 0]
  if (version === 1) return [...be32(20 + nb.length), ...be32(1), ...be32(w), ...be32(h), ...be32(bpp), ...nb, ...data]
  return [...be32(28 + nb.length), ...be32(2), ...be32(w), ...be32(h), ...be32(bpp), ...ascii('GIMP'), ...be32(spacing), ...nb, ...data]
}

test('gbr: grey (mask) and colour brushes, v1 and v2', () => {
  const grey = parseGbr(new Uint8Array(gbr('Demo', 2, 1, 1, [0, 200])))
  assert.equal(grey.name, 'Demo')
  assert.equal(grey.spacing, 25)
  assert.deepEqual([...grey.rgba], [0, 0, 0, 0, 0, 0, 0, 200])
  const colour = parseGbr(new Uint8Array(gbr('C', 1, 1, 4, [10, 20, 30, 40])))
  assert.deepEqual([...colour.rgba], [10, 20, 30, 40])
  const v1 = parseGbr(new Uint8Array(gbr('Old', 1, 1, 1, [255], 1)))
  assert.equal(v1.version, 1)
  assert.equal(v1.spacing, null)
  assert.equal(v1.name, 'Old')
  assert.throws(() => parseGbr(new Uint8Array(gbr('Cut', 8, 8, 1, [1, 2, 3]))), (e) => (e as ResourceError).code === 'gbr-truncated')
})

test('gih: the header gives the name, the cell count and the parameters; the cells follow', () => {
  const head = 'Demo Pipe\n2 ncells:2 cellwidth:1 cellheight:1 step:100 dim:1 cols:2 rows:1 placement:constant rank0:2 sel0:incremental\n'
  const h = parseGihHeader(new Uint8Array(ascii(head)))
  assert.equal(h.name, 'Demo Pipe')
  assert.equal(h.ncells, 2)
  assert.equal(h.params.placement, 'constant')
  assert.equal(h.params.sel0, 'incremental')
  assert.equal(h.offset, head.length)
  const pipe = parseGih(new Uint8Array([...ascii(head), ...gbr('a', 1, 1, 4, [1, 2, 3, 4]), ...gbr('b', 1, 1, 4, [5, 6, 7, 8])]))
  assert.equal(pipe.cells.length, 2)
  assert.deepEqual([...pipe.cells[1].rgba], [5, 6, 7, 8])
  assert.deepEqual(pipe.dims, [{ rank: 2, selection: 'incremental' }])
  assert.throws(() => parseGihHeader(new Uint8Array(ascii('name\nnot-a-number\n'))), (e) => (e as ResourceError).code === 'gih-ncells')
})

test('pat: patterns of 1 to 4 bytes per pixel', () => {
  const nb = [...ascii('Demo Bricks'), 0]
  const pat = (bpp: number, data: number[]) => new Uint8Array([...be32(24 + nb.length), ...be32(1), ...be32(1), ...be32(1), ...be32(bpp), ...ascii('GPAT'), ...nb, ...data])
  assert.equal(parsePat(pat(3, [1, 2, 3])).name, 'Demo Bricks')
  assert.deepEqual([...parsePat(pat(3, [1, 2, 3])).rgba], [1, 2, 3, 255])
  assert.deepEqual([...parsePat(pat(2, [9, 99])).rgba], [9, 9, 9, 99])
  assert.deepEqual([...parsePat(pat(1, [7])).rgba], [7, 7, 7, 255])
  assert.throws(() => parsePat(pat(3, [1])), (e) => (e as ResourceError).code === 'pat-truncated')
})

test('vbr: versions 1.0 and 1.5, and the generated mask', () => {
  const v10 = parseVbr('GIMP-VBR\n1.0\nRound\n10.0\n5.0\n1.0\n1.0\n0.0\n')
  assert.deepEqual([v10.shape, v10.spikes, v10.radius, v10.hardness, v10.spacing], ['circle', 2, 5, 1, 10])
  const v15 = parseVbr('GIMP-VBR\n1.5\nDemo Star\ndiamond\n20\n5\n40\n0.75\n1.5\n20\n')
  assert.deepEqual([v15.shape, v15.spikes, v15.radius, v15.aspect, v15.angle], ['diamond', 5, 40, 1.5, 20])
  const m = vbrMask(v10)
  const c = m.data[((m.height - 1) / 2) * m.width + (m.width - 1) / 2]
  assert.equal(c, 255)
  assert.equal(m.data[0], 0)
  // a hard round brush is symmetric
  for (let y = 0; y < m.height; y++) for (let x = 0; x < m.width; x++) assert.equal(m.data[y * m.width + x], m.data[y * m.width + (m.width - 1 - x)])
  assert.throws(() => parseVbr('GIMP-VBR\n2.0\n'), (e) => (e as ResourceError).code === 'vbr-version')
})

const near = (a: number[], b: number[], eps = 0.002) => a.every((v, i) => Math.abs(v - b[i]) <= eps)

test('ggr: segments, blending functions and colouring', () => {
  const g = parseGgr('GIMP Gradient\nName: Demo\n2\n0 0.25 0.5 0 0 0 1 1 1 1 1 0 0\n0.5 0.75 1 1 0 0 1 0 0 1 0 5 0 0 0\n')
  assert.equal(g.name, 'Demo')
  assert.equal(g.segments.length, 2)
  // linear with the midpoint at 0.25: half way at 0.25
  assert.ok(near(gradientAt(g, 0.25), [0.5, 0.5, 0.5, 1]))
  assert.ok(near(gradientAt(g, 0), [0, 0, 0, 1]))
  // step at its midpoint
  assert.ok(near(gradientAt(g, 0.74), [1, 0, 0, 1]))
  assert.ok(near(gradientAt(g, 0.76), [0, 0, 1, 0]))

  const seg = (blend: number, coloring: number, extra = '') => parseGgr(`GIMP Gradient\nName: x\n1\n0 0.5 1 1 0 0 1 0 0 1 1 ${blend} ${coloring}${extra}\n`)
  // sine and spheres at the midpoint are 0.5 / 1-√.75 / √.75
  assert.ok(near(gradientAt(seg(2, 0), 0.5), [0.5, 0, 0.5, 1]))
  const inc = gradientAt(seg(3, 0), 0.5)
  assert.ok(Math.abs(inc[2] - Math.sqrt(0.75)) < 0.002)
  const dec = gradientAt(seg(4, 0), 0.5)
  assert.ok(Math.abs(dec[2] - (1 - Math.sqrt(0.75))) < 0.002)
  // curved with the midpoint in the middle is linear
  assert.ok(near(gradientAt(seg(1, 0), 0.3), [0.7, 0, 0.3, 1]))
  // red → blue: counter-clockwise hue passes green, clockwise passes magenta
  assert.ok(near(gradientAt(seg(0, 1), 0.5), [0, 1, 0, 1]))
  assert.ok(near(gradientAt(seg(0, 2), 0.5), [1, 0, 1, 1]))
  // endpoint types: foreground black, background (transparent) white
  const fgbg = gradientAt(seg(0, 0, ' 1 4'), 0.5)
  assert.ok(near(fgbg, [0.5, 0.5, 0.5, 0.5]))
  assert.throws(() => parseGgr('GIMP Gradient\nName: x\n2\n0 0.5 1\n'), (e) => (e as ResourceError).code === 'ggr-segment')
})

test('ggr: evaluation covers the whole range without gaps', () => {
  const g: Gradient = parseGgr('GIMP Gradient\n3\n0 0.1 0.2 0 0 0 1 1 1 1 1 0 0\n0.2 0.5 0.7 1 1 1 1 0 0 0 1 0 0\n0.7 0.8 1 0 0 0 1 1 0 0 1 0 0\n')
  assert.equal(g.name, '')
  for (let i = 0; i <= 100; i++) assert.ok(gradientAt(g, i / 100).every((v) => v >= 0 && v <= 1))
})

test('gpl: name, columns, comments and colours with and without names', () => {
  const p = parseGpl('GIMP Palette\nName: Demo Palette\nColumns: 4\n#\n# made for tests\n255   0   0\tRed\n  0 128 255 Sky blue\n 10 20 30\nnot a colour\n')
  assert.equal(p.name, 'Demo Palette')
  assert.equal(p.columns, 4)
  assert.deepEqual(p.comments, ['made for tests'])
  assert.deepEqual(p.entries, [
    { r: 255, g: 0, b: 0, name: 'Red' },
    { r: 0, g: 128, b: 255, name: 'Sky blue' },
    { r: 10, g: 20, b: 30, name: '' }
  ])
  assert.throws(() => parseGpl('JASC-PAL\n'), (e) => (e as ResourceError).code === 'gpl-magic')
})
