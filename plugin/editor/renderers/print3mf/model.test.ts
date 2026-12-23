import { assert, test } from 'orca/testing'
import { iniPairs, paintState, parseModelXml, plateColumns } from './model.ts'

test('print3mf: paint codes give the dominant filament of a triangle', () => {
  assert.equal(paintState('4'), 1) // a leaf in state 1
  assert.equal(paintState('8'), 2)
  assert.equal(paintState('0C'), 3) // state 3 + the next nibble (0)
  assert.equal(paintState('1C'), 4)
  // split in two (code 1): children state 1 and state 1 (read from the end)
  assert.equal(paintState('441'), 1)
  assert.equal(paintState(''), 0)
  assert.equal(paintState('zz'), 0)
})

test('print3mf: model parts with units, colours, paint and Production Extension components', () => {
  const xml = `<?xml version="1.0"?>
<model unit="inch" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06">
 <metadata name="Title">Bracket &amp; nut</metadata>
 <resources>
  <basematerials id="5"><base name="red" displaycolor="#FF0000"/><base name="blue" displaycolor="#0000FFFF"/></basematerials>
  <object id="1" type="model" name="tri" pid="5" pindex="1">
   <mesh><vertices><vertex x="0" y="0" z="0"/><vertex x="1" y="0" z="0"/><vertex x="0" y="1" z="0"/></vertices>
   <triangles><triangle v1="0" v2="1" v3="2" paint_color="8"/><triangle v1="0" v2="2" v3="1" p1="0"/></triangles></mesh>
  </object>
  <object id="2" type="model"><components><component p:path="/3D/Objects/object_1.model" objectid="1" transform="1 0 0 0 1 0 0 0 1 10 0 0"/></components></object>
 </resources>
 <build><item objectid="2" transform="1 0 0 0 1 0 0 0 1 5 5 0" printable="1"/><item objectid="2"/></build>
</model>`
  const m = parseModelXml(xml, '3D/3dmodel.model')
  assert.equal(m.unit, 25.4)
  assert.deepEqual(m.metadata, [['Title', 'Bracket & nut']])
  const o = m.objects.get('1')!
  assert.equal(o.mesh!.tri.length, 6)
  assert.deepEqual(Array.from(o.mesh!.paint!), [2, 0])
  assert.deepEqual(Array.from(o.mesh!.color!), [0x0000ff, 0xff0000])
  assert.equal(m.paintedTriangles, 1)
  const c = m.objects.get('2')!.components[0]
  assert.equal(c.path, '3D/Objects/object_1.model')
  assert.deepEqual(c.transform, [1, 0, 0, 0, 1, 0, 0, 0, 1, 10, 0, 0])
  assert.equal(m.build.length, 2)
  assert.equal(m.build[1].path, '3D/3dmodel.model')
  assert.throws(() => parseModelXml('<notamodel/>', 'x'))
})

test('print3mf: plate grid columns and INI settings', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 9, 10].map(plateColumns), [1, 2, 2, 2, 3, 3, 4])
  assert.deepEqual(iniPairs('; layer_height = 0.2\nbed_shape = 0x0,250x0\n[section]\nbad line\n'), [
    ['layer_height', '0.2'],
    ['bed_shape', '0x0,250x0']
  ])
})
