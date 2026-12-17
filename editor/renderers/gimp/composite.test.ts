import { assert, test } from 'orca/testing'
import { compositeNodes, type CNode } from './composite.ts'

const solid = (w: number, h: number, c: number[]) => {
  const p = new Uint8ClampedArray(w * h * 4)
  for (let i = 0; i < w * h; i++) p.set(c, i * 4)
  return p
}
const layer = (c: number[], o: Partial<CNode> = {}): CNode => {
  const w = o.w ?? 2
  const h = o.h ?? 2
  const px = solid(w, h, c)
  return { visible: true, opacity: 1, mode: 28, composite: 0, x: 0, y: 0, w, h, pixels: () => px, ...o }
}
const at = (p: Uint8ClampedArray, w: number, x: number, y: number) => [...p.subarray((y * w + x) * 4, (y * w + x) * 4 + 4)]
const close = (a: number[], b: number[], eps = 1) => a.every((v, i) => Math.abs(v - b[i]) <= eps)

test('composite: normal with opacity, hidden layers, offsets', () => {
  const out = compositeNodes(2, 2, [layer([255, 0, 0, 255], { opacity: 0.5 }), layer([0, 255, 0, 255], { visible: false }), layer([0, 0, 255, 255])])
  assert.ok(close(at(out, 2, 0, 0), [128, 0, 128, 255]), String(at(out, 2, 0, 0)))
  const off = compositeNodes(3, 1, [layer([255, 255, 255, 255], { w: 1, h: 1, x: 2, y: 0 })])
  assert.deepEqual(at(off, 3, 1, 0), [0, 0, 0, 0])
  assert.deepEqual(at(off, 3, 2, 0), [255, 255, 255, 255])
})

test('composite: multiply, screen and difference over an opaque backdrop', () => {
  const bg = layer([200, 100, 50, 255])
  assert.ok(close(at(compositeNodes(2, 2, [layer([128, 255, 0, 255], { mode: 30 }), bg]), 2, 0, 0), [100, 100, 0, 255]))
  assert.ok(close(at(compositeNodes(2, 2, [layer([128, 0, 255, 255], { mode: 31 }), bg]), 2, 0, 0), [228, 100, 255, 255]))
  assert.ok(close(at(compositeNodes(2, 2, [layer([255, 100, 0, 255], { mode: 32 }), bg]), 2, 0, 0), [55, 0, 50, 255]))
})

test('composite: masks cut the layer; legacy modes clip to the backdrop', () => {
  const mask = new Uint8Array([255, 0, 128, 0])
  const out = compositeNodes(2, 2, [layer([255, 255, 255, 255], { mask: () => mask }), layer([0, 0, 0, 255])])
  assert.deepEqual(at(out, 2, 0, 0), [255, 255, 255, 255])
  assert.deepEqual(at(out, 2, 1, 0), [0, 0, 0, 255])
  assert.ok(close(at(out, 2, 0, 1), [128, 128, 128, 255]))
  // GIMP 2.8 multiply on an empty canvas paints nothing; 2.10 multiply (union) paints the layer
  assert.deepEqual(at(compositeNodes(2, 2, [layer([90, 90, 90, 255], { mode: 3 })]), 2, 0, 0), [0, 0, 0, 0])
  assert.deepEqual(at(compositeNodes(2, 2, [layer([90, 90, 90, 255], { mode: 30 })]), 2, 0, 0), [90, 90, 90, 255])
})

test('composite: isolated groups vs pass-through groups', () => {
  const child = () => layer([128, 128, 128, 255], { mode: 30 })
  const bg = () => layer([200, 0, 100, 255])
  const group = (mode: number, opacity = 1): CNode => ({ visible: true, opacity, mode, composite: 0, x: 0, y: 0, w: 2, h: 2, children: [child()] })
  // isolated: the multiply child lands on an empty group, so it shows as is
  assert.ok(close(at(compositeNodes(2, 2, [group(28), bg()]), 2, 0, 0), [128, 128, 128, 255]))
  // pass-through: the child multiplies with what is below the group
  assert.ok(close(at(compositeNodes(2, 2, [group(61), bg()]), 2, 0, 0), [100, 0, 50, 255]))
  // pass-through at half opacity: half way between before and after
  assert.ok(close(at(compositeNodes(2, 2, [group(61, 0.5), bg()]), 2, 0, 0), [150, 0, 75, 255]))
  // hidden group: nothing
  const hidden = group(28)
  hidden.visible = false
  assert.deepEqual(at(compositeNodes(2, 2, [hidden]), 2, 0, 0), [0, 0, 0, 0])
})

test('composite: behind, erase and HSV value', () => {
  const half = layer([0, 0, 255, 128])
  const behind = compositeNodes(2, 2, [layer([255, 0, 0, 255], { mode: 29 }), half])
  assert.ok(close(at(behind, 2, 0, 0), [127, 0, 128, 255], 2), String(at(behind, 2, 0, 0)))
  const erased = compositeNodes(2, 2, [layer([0, 0, 0, 255], { mode: 58, opacity: 0.5 }), layer([10, 20, 30, 255])])
  assert.ok(close(at(erased, 2, 0, 0), [10, 20, 30, 128]))
  const value = compositeNodes(2, 2, [layer([255, 255, 255, 255], { mode: 40 }), layer([100, 50, 0, 255])])
  assert.ok(close(at(value, 2, 0, 0), [255, 128, 0, 255]))
})
