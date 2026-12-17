/** Builds the three.js scene of a flattened stage with three.js's USDComposer (vendor/usd.js), after
 *  preparing the specs for it: class prims, inactive and invisible prims and guide geometry (collision
 *  shapes, helpers) are left out, MDL "OmniPBR" materials (common in Isaac Sim assets) get an equivalent
 *  UsdPreviewSurface colour, and gprims without a material take their displayColor. The composer's own
 *  up-axis turn and unit scale are undone: the viewer turns Z-up itself and labels the units. */
import * as THREE from '../../../vendor/three.js'
import { USDComposer } from '../../../vendor/usd.js'
import { attr, flat, rel, SpecType, type Specs } from './stage.ts'
import type { Spec } from './layers.js'

export interface Built {
  object: THREE.Group
  /** Prim path → object (for the parts list). */
  byPath: Map<string, THREE.Object3D>
  /** Texture files the shaders use that are not available. */
  missingTextures: string[]
  /** Resolves when every texture has decoded (or failed). */
  textures: Promise<void>
  hidden: { inactive: number; invisible: number; guides: number; classes: number }
}

const GPRIMS = /^(Cube|Sphere|Cylinder|Cone|Capsule)$/

/** Specs for the composer: same objects where unchanged, shallow copies where adapted. */
export function prepareSpecs(specs: Specs): { out: Specs; hidden: Built['hidden'] } {
  const hidden = { inactive: 0, invisible: 0, guides: 0, classes: 0 }
  const drop: string[] = []
  for (const p in specs) {
    const s = specs[p]
    if (s.specType !== SpecType.Prim) continue
    const f = s.fields
    if (f.specifier === 2) {
      hidden.classes++
      drop.push(p)
    } else if (f.active === false) {
      hidden.inactive++
      drop.push(p)
    } else if (attr(specs, p, 'visibility') === 'invisible') {
      hidden.invisible++
      drop.push(p)
    } else if (attr(specs, p, 'purpose') === 'guide') {
      hidden.guides++
      drop.push(p)
    }
  }
  const dropSet = new Set(drop)
  const dropped = (p: string): boolean => {
    const dot = p.indexOf('.')
    for (let q = dot < 0 ? p : p.slice(0, dot); q.length > 1; q = q.slice(0, q.lastIndexOf('/')) || '/') if (dropSet.has(q)) return true
    return false
  }
  const out: Specs = Object.create(null)
  for (const p in specs) {
    if (p !== '/' && dropSet.size && dropped(p)) continue
    const s = specs[p]
    if (s.specType === SpecType.Prim || s.specType === SpecType.PseudoRoot) {
      const f = { ...s.fields }
      delete f.references
      delete f.payload
      delete f.variantSetChildren
      if (f.primChildren) f.primChildren = flat<string>(f.primChildren)
      out[p] = { specType: s.specType === SpecType.PseudoRoot ? SpecType.Prim : s.specType, fields: f }
    } else out[p] = s
  }
  // OmniPBR (MDL) shaders → a UsdPreviewSurface the composer understands
  for (const p in out) {
    const s = out[p]
    if (s.specType !== SpecType.Prim || s.fields.typeName !== 'Shader') continue
    if (attr(out, p, 'info:id') !== undefined) continue
    const diffuse = attr(out, p, 'inputs:diffuse_color_constant') ?? attr(out, p, 'inputs:diffuseColor') ?? attr(out, p, 'inputs:base_color')
    if (diffuse === undefined && attr(out, p, 'info:mdl:sourceAsset') === undefined) continue
    const set = (name: string, typeName: string, value: unknown) => {
      if (value === undefined) return
      out[`${p}.${name}`] = { specType: SpecType.Attribute, fields: { typeName, default: value } } as Spec
    }
    set('info:id', 'token', 'UsdPreviewSurface')
    set('inputs:diffuseColor', 'color3f', diffuse)
    set('inputs:roughness', 'float', attr(out, p, 'inputs:reflection_roughness_constant'))
    set('inputs:metallic', 'float', attr(out, p, 'inputs:metallic_constant'))
    const emissive = attr(out, p, 'inputs:enable_emission') ? attr(out, p, 'inputs:emissive_color') : undefined
    set('inputs:emissiveColor', 'color3f', emissive)
    const opacity = attr(out, p, 'inputs:enable_opacity') ? attr(out, p, 'inputs:opacity_constant') : undefined
    set('inputs:opacity', 'float', opacity)
    const tex = attr(out, p, 'inputs:diffuse_texture')
    if (typeof tex === 'string' && tex) {
      // a texture node the composer follows from diffuseColor
      const tp = `${p}_fpDiffuseTexture`
      out[tp] = { specType: SpecType.Prim, fields: { typeName: 'Shader', specifier: 0 } }
      out[`${tp}.info:id`] = { specType: SpecType.Attribute, fields: { typeName: 'token', default: 'UsdUVTexture' } }
      out[`${tp}.inputs:file`] = { specType: SpecType.Attribute, fields: { typeName: 'asset', default: tex } }
      out[`${tp}.inputs:sourceColorSpace`] = { specType: SpecType.Attribute, fields: { typeName: 'token', default: 'sRGB' } }
      const dc = out[`${p}.inputs:diffuseColor`] ?? { specType: SpecType.Attribute, fields: { typeName: 'color3f' } }
      out[`${p}.inputs:diffuseColor`] = { specType: SpecType.Attribute, fields: { ...dc.fields, connectionPaths: [`${tp}.outputs:rgb`] } }
      const parent = p.slice(0, p.lastIndexOf('/'))
      const ps = out[parent]
      if (ps) ps.fields = { ...ps.fields, primChildren: [...flat<string>(ps.fields.primChildren), tp.slice(parent.length + 1)] }
    }
  }
  return { out, hidden }
}

/** True when the prim or an ancestor binds a material. */
function hasBinding(specs: Specs, path: string): boolean {
  for (let p = path; p && p !== '/'; p = p.slice(0, p.lastIndexOf('/')) || '/') {
    if (rel(specs, p, 'material:binding').length) return true
  }
  return false
}

/** Composes the scene. `images` maps anchored texture paths (as in the specs) to their bytes. */
export function buildScene(specs: Specs, images: Record<string, Uint8Array>, wanted: string[]): Built {
  const { out, hidden } = prepareSpecs(specs)
  const composer = new USDComposer()
  const warn = console.warn
  // the composer warns per missing texture; the page lists them instead
  console.warn = () => {}
  let group: THREE.Group
  try {
    group = composer.compose({ specsByPath: out }, { ...images }, {}, '')
  } finally {
    console.warn = warn
  }
  group.rotation.set(0, 0, 0)
  group.scale.set(1, 1, 1)
  // prim paths: the composer names objects after prims and mirrors the hierarchy
  const byPath = new Map<string, THREE.Object3D>()
  const walk = (o: THREE.Object3D, parentPath: string) => {
    for (const c of o.children) {
      const path = parentPath === '/' ? `/${c.name}` : `${parentPath}/${c.name}`
      if (out[path] && !byPath.has(path)) byPath.set(path, c)
      c.userData.usdPath = path
      walk(c, path)
    }
  }
  walk(group, '/')
  // Unbound geometry: its displayColor, else a neutral grey (the composer would use white, or guess a material
  // from a Looks scope, which USD does not do). Per-vertex colours stay as the composer set them.
  for (const [path, o] of byPath) {
    const t = String(out[path]?.fields.typeName ?? '')
    if (!(GPRIMS.test(t) || t === 'Mesh') || !(o instanceof THREE.Mesh) || hasBinding(out, path)) continue
    if (o.geometry?.getAttribute('color')) continue
    const dc = attr(out, path, 'primvars:displayColor') as ArrayLike<number> | undefined
    const rgb = dc && dc.length >= 3 ? [dc[0], dc[1], dc[2]] : [0.5, 0.52, 0.55]
    const old = o.material as THREE.Material | THREE.Material[]
    for (const m of Array.isArray(old) ? old : [old]) m.dispose()
    o.material = new THREE.MeshStandardMaterial({ color: new THREE.Color().setRGB(rgb[0], rgb[1], rgb[2], 'srgb-linear' as never), roughness: 0.6, metalness: 0 })
  }
  // doubleSided meshes (the composer draws front faces only)
  for (const [path, o] of byPath) {
    if (attr(out, path, 'doubleSided') !== true) continue
    o.traverse((m) => {
      const mat = (m as THREE.Mesh).isMesh ? ((m as THREE.Mesh).material as THREE.Material | THREE.Material[]) : null
      for (const x of Array.isArray(mat) ? mat : mat ? [mat] : []) x.side = THREE.DoubleSide
    })
  }
  const have = new Set(Object.keys(images))
  const missingTextures = wanted.filter((w) => !have.has(w) && !Object.keys(images).some((k) => k.endsWith('/' + w.split('/').pop())))
  const textures = Promise.all(composer.texturePromises).then(() => undefined)
  return { object: group, byPath, missingTextures, textures, hidden }
}
