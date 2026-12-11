// Mesh and image writers for the generated samples (MIT like the repo): PNG, a box mesh, binary/ASCII STL,
// OBJ, COLLADA and glTF. Shared by tools/make-companion-samples.mjs and tools/sdf/make-sdf-samples.mjs.
import { deflateSync } from 'node:zlib'

// ---- PNG -----------------------------------------------------------------------------------------
export const CRC = new Uint32Array(256).map((_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
export const crc32 = (buf) => {
  let c = 0xffffffff
  for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
export function png(w, h, pixel) {
  const raw = Buffer.alloc((w * 3 + 1) * h)
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0
    for (let x = 0; x < w; x++) raw.set(pixel(x, y), y * (w * 3 + 1) + 1 + x * 3)
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4)
    len.writeUInt32BE(data.length)
    const td = Buffer.concat([Buffer.from(type, 'latin1'), data])
    const crc = Buffer.alloc(4)
    crc.writeUInt32BE(crc32(td))
    return Buffer.concat([len, td, crc])
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(w, 0)
  ihdr.writeUInt32BE(h, 4)
  ihdr.set([8, 2, 0, 0, 0], 8)
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}
// A small logo: a filled circle with a bar, on white.

// ---- box mesh (24 vertices, per-face normals and UVs) ---------------------------------------------
export function box(sx, sy, sz, cx = 0, cy = 0, cz = 0) {
  const faces = [
    [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
    [[-1, 0, 0], [0, -1, 0], [0, 0, 1]],
    [[0, 1, 0], [-1, 0, 0], [0, 0, 1]],
    [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
    [[0, 0, 1], [1, 0, 0], [0, 1, 0]],
    [[0, 0, -1], [-1, 0, 0], [0, 1, 0]]
  ]
  const pos = []
  const nor = []
  const uv = []
  const idx = []
  const h = [sx / 2, sy / 2, sz / 2]
  for (const [n, u, v] of faces) {
    const base = pos.length / 3
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      for (let k = 0; k < 3; k++) pos.push([cx, cy, cz][k] + (n[k] + u[k] * a + v[k] * b) * h[k])
      nor.push(...n)
      uv.push((a + 1) / 2, (b + 1) / 2)
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3)
  }
  return { pos, nor, uv, idx }
}
export const fmt = (x) => String(Number(x.toFixed(5)))

export function stlBinary(m) {
  const n = m.idx.length / 3
  const buf = Buffer.alloc(84 + n * 50)
  buf.write(m.header ?? 'File Preview sample (tools/make-companion-samples.mjs)', 0, 'latin1')
  buf.writeUInt32LE(n, 80)
  for (let t = 0; t < n; t++) {
    const o = 84 + t * 50
    const [a, b, c] = [m.idx[t * 3], m.idx[t * 3 + 1], m.idx[t * 3 + 2]]
    for (let k = 0; k < 3; k++) buf.writeFloatLE(m.nor[a * 3 + k], o + k * 4)
    ;[a, b, c].forEach((v, j) => {
      for (let k = 0; k < 3; k++) buf.writeFloatLE(m.pos[v * 3 + k], o + 12 + j * 12 + k * 4)
    })
  }
  return buf
}
export function stlAscii(m, name) {
  let s = `solid ${name}\n`
  for (let t = 0; t < m.idx.length / 3; t++) {
    const [a, b, c] = [m.idx[t * 3], m.idx[t * 3 + 1], m.idx[t * 3 + 2]]
    s += `  facet normal ${m.nor.slice(a * 3, a * 3 + 3).map(fmt).join(' ')}\n    outer loop\n`
    for (const v of [a, b, c]) s += `      vertex ${m.pos.slice(v * 3, v * 3 + 3).map(fmt).join(' ')}\n`
    s += '    endloop\n  endfacet\n'
  }
  return s + `endsolid ${name}\n`
}
export function obj(m, mtllib, material) {
  let s = `# File Preview sample (tools/make-companion-samples.mjs)\nmtllib ${mtllib}\no part\n`
  for (let i = 0; i < m.pos.length; i += 3) s += `v ${m.pos.slice(i, i + 3).map(fmt).join(' ')}\n`
  for (let i = 0; i < m.uv.length; i += 2) s += `vt ${m.uv.slice(i, i + 2).map(fmt).join(' ')}\n`
  for (let i = 0; i < m.nor.length; i += 3) s += `vn ${m.nor.slice(i, i + 3).map(fmt).join(' ')}\n`
  s += `usemtl ${material}\n`
  for (let t = 0; t < m.idx.length; t += 3) s += `f ${[0, 1, 2].map((j) => m.idx[t + j] + 1).map((v) => `${v}/${v}/${v}`).join(' ')}\n`
  return s
}
export function dae(m, { image, color = [0.8, 0.8, 0.8], upAxis = 'Z_UP', name = 'part' }) {
  const n = m.pos.length / 3
  const p = []
  for (const i of m.idx) p.push(i, i, i)
  const diffuse = image
    ? '<diffuse><texture texture="tex-sampler" texcoord="UVSET0"/></diffuse>'
    : `<diffuse><color>${color.join(' ')} 1</color></diffuse>`
  const params = image
    ? `<newparam sid="tex-surface"><surface type="2D"><init_from>tex-image</init_from></surface></newparam>
      <newparam sid="tex-sampler"><sampler2D><source>tex-surface</source></sampler2D></newparam>`
    : ''
  return `<?xml version="1.0" encoding="utf-8"?>
<COLLADA xmlns="http://www.collada.org/2005/11/COLLADASchema" version="1.4.1">
  <asset><contributor><authoring_tool>File Preview tools/make-companion-samples.mjs</authoring_tool></contributor><unit name="meter" meter="1"/><up_axis>${upAxis}</up_axis></asset>
  ${image ? `<library_images><image id="tex-image" name="tex-image"><init_from>${image}</init_from></image></library_images>` : ''}
  <library_effects><effect id="fx"><profile_COMMON>${params}<technique sid="common"><phong>${diffuse}<specular><color>0.3 0.3 0.3 1</color></specular><shininess><float>20</float></shininess></phong></technique></profile_COMMON></effect></library_effects>
  <library_materials><material id="mat" name="${name}-material"><instance_effect url="#fx"/></material></library_materials>
  <library_geometries><geometry id="geo" name="${name}"><mesh>
    <source id="pos"><float_array id="pos-a" count="${n * 3}">${m.pos.map(fmt).join(' ')}</float_array><technique_common><accessor source="#pos-a" count="${n}" stride="3"><param name="X" type="float"/><param name="Y" type="float"/><param name="Z" type="float"/></accessor></technique_common></source>
    <source id="nor"><float_array id="nor-a" count="${n * 3}">${m.nor.map(fmt).join(' ')}</float_array><technique_common><accessor source="#nor-a" count="${n}" stride="3"><param name="X" type="float"/><param name="Y" type="float"/><param name="Z" type="float"/></accessor></technique_common></source>
    <source id="uv"><float_array id="uv-a" count="${n * 2}">${m.uv.map(fmt).join(' ')}</float_array><technique_common><accessor source="#uv-a" count="${n}" stride="2"><param name="S" type="float"/><param name="T" type="float"/></accessor></technique_common></source>
    <vertices id="verts"><input semantic="POSITION" source="#pos"/></vertices>
    <triangles material="mat" count="${m.idx.length / 3}"><input semantic="VERTEX" source="#verts" offset="0"/><input semantic="NORMAL" source="#nor" offset="1"/><input semantic="TEXCOORD" source="#uv" offset="2" set="0"/><p>${p.join(' ')}</p></triangles>
  </mesh></geometry></library_geometries>
  <library_visual_scenes><visual_scene id="scene"><node id="node" name="${name}"><instance_geometry url="#geo"><bind_material><technique_common><instance_material symbol="mat" target="#mat"><bind_vertex_input semantic="UVSET0" input_semantic="TEXCOORD" input_set="0"/></instance_material></technique_common></bind_material></instance_geometry></node></visual_scene></library_visual_scenes>
  <scene><instance_visual_scene url="#scene"/></scene>
</COLLADA>
`
}
export function gltf(m, binName, imageName) {
  const f32 = (a) => Buffer.from(new Float32Array(a).buffer)
  const parts = [f32(m.pos), f32(m.nor), f32(m.uv), Buffer.from(new Uint16Array(m.idx).buffer)]
  const views = []
  let off = 0
  for (const p of parts) {
    views.push({ buffer: 0, byteOffset: off, byteLength: p.length })
    off += p.length
    while (off % 4) off++
  }
  const bin = Buffer.alloc(off)
  parts.forEach((p, i) => p.copy(bin, views[i].byteOffset))
  const min = [0, 1, 2].map((k) => Math.min(...m.pos.filter((_, i) => i % 3 === k)))
  const max = [0, 1, 2].map((k) => Math.max(...m.pos.filter((_, i) => i % 3 === k)))
  const json = {
    asset: { version: '2.0', generator: 'File Preview tools/make-companion-samples.mjs' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, name: 'box' }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 }, indices: 3, material: 0 }] }],
    materials: [{ name: 'checker', pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicFactor: 0, roughnessFactor: 0.6 } }],
    textures: [{ source: 0, sampler: 0 }],
    samplers: [{ magFilter: 9728, minFilter: 9728 }],
    images: [{ uri: imageName }],
    buffers: [{ uri: binName, byteLength: bin.length }],
    bufferViews: views.map((v, i) => ({ ...v, target: i === 3 ? 34963 : 34962 })),
    accessors: [
      { bufferView: 0, componentType: 5126, count: m.pos.length / 3, type: 'VEC3', min, max },
      { bufferView: 1, componentType: 5126, count: m.nor.length / 3, type: 'VEC3' },
      { bufferView: 2, componentType: 5126, count: m.uv.length / 2, type: 'VEC2' },
      { bufferView: 3, componentType: 5123, count: m.idx.length, type: 'SCALAR' }
    ]
  }
  return { json: JSON.stringify(json, null, 1), bin }
}

