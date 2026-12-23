import { assert, test } from 'orca/testing'
import { RENDERERS, textType } from './app.ts'
import manifest from '../orca-plugin.json' with { type: 'json' }

const t = (family: string, text: string): string => textType(family, new TextEncoder().encode(text))

test('text documents: the suffix comes from the family and the content', () => {
  assert.equal(t('robot', '<?xml version="1.0"?>\n<robot name="arm"><link name="a"/></robot>'), 'urdf')
  assert.equal(t('robot', '<robot xmlns:xacro="http://www.ros.org/wiki/xacro" name="r">'), 'xacro')
  assert.equal(t('kicad', '(kicad_sch (version 20231120)'), 'kicad_sch')
  assert.equal(t('eplan', '<?xml version="1.0" encoding="utf-8" ?>\n<EplanPxfRoot Name="AI204_1" Type="WindowMacro">'), 'ema')
  assert.equal(t('eplan', '<EplanPxfRoot Name="P1" Type="PageMacro" Version="2.8">'), 'emp')
  assert.equal(t('kicad', '(kicad_pcb (version 20240108)'), 'kicad_pcb')
  assert.equal(t('kicad', '(kicad_wks (version 20231118)'), 'kicad_wks')
  assert.equal(t('kicad', '(kicad_symbol_lib (version 20231120)'), 'kicad_sym')
  assert.equal(t('kicad', '(footprint "R_0603"'), 'kicad_mod')
  assert.equal(t('kicad', '{ "board": {}, "meta": { "filename": "x.kicad_pro" } }'), 'kicad_pro')
  assert.equal(t('model3d', 'ISO-10303-21;\nHEADER;'), 'step')
  assert.equal(t('model3d', 'DBRep_DrawableShape\n'), 'brep')
  assert.equal(t('model3d', 'ply\nformat ascii 1.0\n'), 'ply')
  assert.equal(t('model3d', 'OFF\n8 6 0\n'), 'off')
  assert.equal(t('model3d', '<?xml version="1.0"?><COLLADA xmlns="x">'), 'dae')
  assert.equal(t('model3d', '{ "asset": { "version": "2.0" } }'), 'gltf')
  assert.equal(t('model3d', '; FBX 7.4.0 project file\n'), 'fbx')
  assert.equal(t('model3d', 'solid cube\n facet normal 0 0 1\n'), 'stl')
  assert.equal(t('model3d', 'v 0 0 0\nv 1 0 0\nf 1 2 3\n'), 'obj')
  assert.equal(t('model3d', `${'S'.padStart(73)}0000001\nG      1\n`.replace(/^ +S/, ' '.repeat(72) + 'S')), 'igs')
  assert.equal(t('model3d', '#usda 1.0\n(\n    upAxis = "Z"\n)\n'), 'usda')
  assert.equal(t('model3d', '# .PCD v0.7 - Point Cloud Data\nVERSION 0.7\nFIELDS x y z\nSIZE 4 4 4\nDATA ascii\n'), 'pcd')
  assert.equal(t('robot', '%YAML 1.1\n%TAG !u! tag:unity3d.com,2011:\n--- !u!1 &100\nGameObject:\n'), 'unity')
  assert.equal(t('robot', 'fileFormatVersion: 2\nguid: 0123456789abcdef0123456789abcdef\n'), 'meta')
  assert.equal(t('robot', '{\n\t"FileVersion": 3,\n\t"EngineAssociation": "5.4",\n\t"Modules": []\n}'), 'uproject')
  assert.equal(t('robot', '{\n\t"FileVersion": 3,\n\t"VersionName": "1.0",\n\t"FriendlyName": "Demo"\n}'), 'uplugin')
  assert.equal(t('web', '<!DOCTYPE html><html><body>x</body></html>'), 'html')
  assert.equal(t('web', '%PDF-1.6\n%\uFFFD\uFFFD\n1 0 obj\n<< /Type /Catalog >>'), 'ai')
  assert.equal(t('web', '%!PS-Adobe-3.0\n%%Creator: Adobe Illustrator(R) 8.0\n'), 'ai')
  assert.equal(t('web', 'GIMP Gradient\nName: Sunset\n2\n'), 'ggr')
  assert.equal(t('web', 'GIMP Palette\nName: Web\nColumns: 4\n#\n255 0 0\tRed\n'), 'gpl')
  assert.equal(t('web', 'GIMP-VBR\n1.0\nRound\n5.0\n'), 'vbr')
  assert.equal(t('diagram', '<?xml version="1.0"?>\n<kml xmlns="http://www.opengis.net/kml/2.2">'), 'kml')
  assert.equal(t('diagram', '<?xml version="1.0"?>\n<gpx version="1.1" creator="x">'), 'gpx')
  assert.equal(t('diagram', '<!DOCTYPE qgis PUBLIC \'http://mrcc.com/qgis.dtd\' \'SYSTEM\'>\n<qgis version="3.34.0">'), 'qgs')
  assert.equal(t('diagram', '{"type":"FeatureCollection","features":[]}'), 'geojson')
  assert.equal(t('diagram', '{"type":"Topology","objects":{},"arcs":[]}'), 'topojson')
  assert.equal(t('diagram', '<mxfile host="app.diagrams.net">'), 'drawio')
  assert.equal(t('csv', 'a,b,c\n1,2,3\n'), 'csv')
  assert.equal(t('csv', 'a\tb\tc\n1\t2\t3\n'), 'tsv')
  assert.equal(t('office', '{\\rtf1\\ansi Hello}'), 'doc')
  assert.equal(t('office', '<?xml version="1.0"?><?mso-application progid="Excel.Sheet"?><Workbook>'), 'xls')
  assert.equal(t('dxf', '  0\nSECTION\n'), 'dxf')
})

test('every editor suffix has a renderer, and every text family returns a registered suffix', () => {
  const editors = manifest.contributes.customEditors as { extensions: string[]; entry: string; contentKind?: string }[]
  assert.ok(editors.length <= 16, 'Orca allows at most 16 custom editors')
  for (const e of editors) for (const x of e.extensions) assert.ok(RENDERERS[x.slice(1)], `${x} has no renderer`)
  for (const e of editors.filter((x) => x.contentKind === 'text')) {
    const family = e.entry.match(/editor\/text\/(\w+)\.ts$/)?.[1]
    assert.ok(family, `text editor entry ${e.entry}`)
    const got = textType(family ?? '', new Uint8Array())
    assert.ok(e.extensions.includes(`.${got}`), `${family} falls back to .${got}, not one of ${e.extensions.join(' ')}`)
  }
})

test('text documents: Altium Designer text files share the KiCad family without taking SPICE netlists', () => {
  assert.equal(t('kicad', '|HEADER=Protel for Windows - Schematic Capture Ascii File Version 5.0|WEIGHT=12\r\n'), 'schdoc')
  assert.equal(t('kicad', '|RECORD=Board|VERSION=7|'), 'pcbdoc')
  assert.equal(t('kicad', '\uFEFF[Design]\r\nVersion=1.0\r\nHierarchyMode=0\r\n[Document1]\r\nDocumentPath=Main.SchDoc\r\n'), 'prjpcb')
  assert.equal(t('kicad', '[OutputJobFile]\r\nVersion=1.0\r\n'), 'outjob')
  assert.equal(t('kicad', 'Record=TopLevelDocument|FileName=Main.SchDoc\r\n'), 'prjpcbstructure')
  assert.equal(t('kicad', 'Bus A=TX,RX\r\nPower=VIN,GND\r\n'), 'harness')
  // SPICE: title line, elements and dot cards stay SPICE, also when a card holds "=" or ","
  assert.equal(t('kicad', 'RC filter\nR1 in out 1k\nC1 out 0 1u\n.tran 1u 1m\n.end\n'), 'cir')
  assert.equal(t('kicad', '* model\n.model D1N4148 D(Is=2.52n,Rs=.568)\n'), 'cir')
  assert.equal(t('kicad', 'title=a,b\nR1 1 0 1k\n'), 'cir')
  assert.equal(t('kicad', '(ExpressProject "demo"'), 'opj')
})
