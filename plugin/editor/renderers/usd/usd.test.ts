import { assert, test } from 'orca/testing'
import { parseUsda } from './usda.js'
import { parseCrate } from './crate.js'
import { parseFile, sniff } from './layers.js'
import type { Layer } from './layers.js'
import { composeStage, flat, joinAsset, physicsSummary, primTree, stageMeta, stageStats, textureAssets, unitName, type LayerSource } from './stage.ts'
import { prepareSpecs } from './compose.ts'
import { ROVER_USDC, SCENE_USD } from './fixtures.ts'

const b64 = (s: string): Uint8Array => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
const text = (s: string): Uint8Array => new TextEncoder().encode(s)

const ARM = `#usda 1.0
(
    """Two-link test arm"""
    customLayerData = {
        string generator = "test"
        dictionary nested = {
            int n = 2
        }
    }
    defaultPrim = "Arm"
    metersPerUnit = 0.001
    upAxis = "Z"
    subLayers = [@./env.usda@ (offset = 10; scale = 2)]
)

def Xform "Arm" (
    prepend apiSchemas = ["PhysicsArticulationRootAPI", "PhysxArticulationAPI"]
    kind = "component" # a comment
)
{
    custom int physxArticulation:solverPositionIterationCount = 16
    def Xform "base" (prepend apiSchemas = ["PhysicsRigidBodyAPI", "PhysicsMassAPI"])
    {
        float physics:mass = 2.5
        def Cube "box" (apiSchemas = ["PhysicsCollisionAPI"])
        {
            double size = 2
            color3f[] primvars:displayColor = [(1, 0, 0)]
            float3 xformOp:translate.timeSamples = {
                0: (0, 0, 0),
                10: (0, 0, 1),
            }
            uniform token[] xformOpOrder = ["xformOp:translate"]
        }
    }
    def Xform "link" (prepend references = @parts/link.usda@</Link>)
    {
        quatf xformOp:orient = (0.7071, 0, 0.7071, 0)
        point3f[] extra = [(1, 2, 3), (4, 5, 6)]
    }
    def PhysicsRevoluteJoint "j1" (
        prepend apiSchemas = ["PhysicsDriveAPI:angular"]
    )
    {
        rel physics:body0 = </Arm/base>
        rel physics:body1 = <../link>
        uniform token physics:axis = "Y"
        float physics:lowerLimit = -45
        float physics:upperLimit = 90.5
        float drive:angular:physics:stiffness = 100
        float drive:angular:physics:damping = 5
    }
    def Xform "painted" (
        variants = {
            string color = "blue"
        }
        prepend variantSets = "color"
    )
    {
        variantSet "color" = {
            "red" {
                def Sphere "ball" { color3f[] primvars:displayColor = [(1, 0, 0)] }
            }
            "blue" (doc = "the blue one") {
                def Cone "cone" {
                }
            }
        }
    }
    class "Template" { double radius = 3 }
    def Sphere "inherited" (inherits = </Arm/Template>) {}
}
`

test('usda: layer metadata, prims, list-edited schemas, comments and dictionaries', () => {
  const l = parseUsda(ARM)
  const root = l.specsByPath['/'].fields
  assert.equal(root.documentation ?? root.comment, 'Two-link test arm')
  assert.equal(root.defaultPrim, 'Arm')
  assert.equal(root.metersPerUnit, 0.001)
  assert.deepEqual(root.subLayers, ['./env.usda'])
  assert.equal(root.customLayerData.generator, 'test')
  assert.equal(root.customLayerData.nested.n, 2)
  const arm = l.specsByPath['/Arm'].fields
  assert.equal(arm.typeName, 'Xform')
  assert.equal(arm.kind, 'component')
  assert.deepEqual(flat(arm.apiSchemas), ['PhysicsArticulationRootAPI', 'PhysxArticulationAPI'])
  assert.deepEqual(arm.primChildren, ['base', 'link', 'j1', 'painted', 'Template', 'inherited'])
  assert.equal(l.specsByPath['/Arm.physxArticulation:solverPositionIterationCount'].fields.default, 16)
  assert.equal(l.specsByPath['/Arm.physxArticulation:solverPositionIterationCount'].fields.custom, true)
  assert.deepEqual(flat(l.specsByPath['/Arm/base/box'].fields.apiSchemas), ['PhysicsCollisionAPI'])
  assert.equal(l.specsByPath['/Arm/Template'].fields.specifier, 2)
})

test('usda: typed values (arrays, quaternions as x y z w, time samples, relative paths)', () => {
  const s = parseUsda(ARM).specsByPath
  const color = s['/Arm/base/box.primvars:displayColor'].fields.default
  assert.ok(color instanceof Float32Array)
  assert.deepEqual(Array.from(color), [1, 0, 0])
  assert.deepEqual(Array.from(s['/Arm/link.extra'].fields.default), [1, 2, 3, 4, 5, 6])
  assert.deepEqual(s['/Arm/link.xformOp:orient'].fields.default, [0, 0.7071, 0, 0.7071])
  const ts = s['/Arm/base/box.xformOp:translate'].fields.timeSamples
  assert.deepEqual(ts.times, [0, 10])
  assert.deepEqual(ts.values[1], [0, 0, 1])
  assert.deepEqual(s['/Arm/base/box.xformOpOrder'].fields.default, ['xformOp:translate'])
  assert.deepEqual(s['/Arm/j1.physics:body1'].fields.targetPaths, ['/Arm/link'])
  const refs = flat<{ assetPath: string; primPath?: string }>(s['/Arm/link'].fields.references)
  assert.equal(refs[0].assetPath, 'parts/link.usda')
  assert.equal(refs[0].primPath, '/Link')
})

test('usda: variant sets use three.js paths (/Prim/{set=name})', () => {
  const s = parseUsda(ARM).specsByPath
  assert.deepEqual(s['/Arm/painted'].fields.variantSetChildren, ['color'])
  assert.deepEqual(s['/Arm/painted'].fields.variantSelection, { color: 'blue' })
  assert.deepEqual(s['/Arm/painted/{color=}'].fields.variantChildren, ['red', 'blue'])
  assert.equal(s['/Arm/painted/{color=red}/ball'].fields.typeName, 'Sphere')
  assert.equal(s['/Arm/painted/{color=blue}'].fields.documentation, 'the blue one')
})

test('usda: damage is reported with a line number, never loops', () => {
  assert.throws(() => parseUsda('def Xform "A" {}'), /header/)
  assert.throws(() => parseUsda('#usda 1.0\ndef Xform "A" {\n  float x = \n'), /line/)
  assert.throws(() => parseUsda('#usda 1.0\ndef Xform "A" (\n'), /line/)
  assert.throws(() => parseUsda('#usda 1.0\n' + '('.repeat(5000)), /./)
  assert.throws(() => parseUsda('#usda 1.0\ndef Mesh "m" { point3f[] points = [(1, 2, 3), (4, 5'), /./)
})

test('crate: the rover sample (list ops, dictionaries, variants, typed arrays)', () => {
  const l = parseCrate(b64(ROVER_USDC))
  const s = l.specsByPath
  const root = s['/'].fields
  assert.equal(root.defaultPrim, 'Rover')
  assert.equal(root.upAxis, 'Z')
  assert.equal(root.metersPerUnit, 0.01)
  assert.equal(root.customLayerData.sampleKind, 'wheeled rover')
  assert.deepEqual(flat(s['/Rover'].fields.apiSchemas), ['PhysicsArticulationRootAPI'])
  assert.deepEqual(s['/Rover/chassis'].fields.variantSelection, { paint: 'yellow' })
  assert.deepEqual(flat(s['/Rover/chassis'].fields.variantSetNames), ['paint'])
  assert.deepEqual(s['/Rover/chassis/{paint=}'].fields.variantChildren, ['yellow', 'green'])
  assert.equal(s['/Rover/chassis/body.faceVertexIndices'].fields.default.length, 48)
  assert.deepEqual(s['/Rover/joints/wheel_rear_left_joint.physics:body0'].fields.targetPaths, ['/Rover/chassis'])
  assert.equal(s['/Rover/joints/wheel_rear_left_joint.drive:angular:physics:targetVelocity'].fields.default, 90)
})

test('crate: references, payloads and sublayers', () => {
  const s = parseCrate(b64(SCENE_USD)).specsByPath
  assert.deepEqual(s['/'].fields.subLayers, ['./usd/lights.usda'])
  const refs = flat<{ assetPath: string }>(s['/World/bracket_1'].fields.references)
  assert.equal(refs[0].assetPath, './usd/part.usda')
  const pl = flat<{ assetPath: string }>(s['/World/fixture'].fields.payload)
  assert.equal(pl[0].assetPath, './usd/missing_fixture.usd')
})

test('crate: damaged files throw quickly', () => {
  const good = b64(ROVER_USDC)
  assert.throws(() => parseCrate(good.slice(0, 40)))
  assert.throws(() => parseCrate(good.slice(0, good.length >> 1)))
  // scramble every 7th byte after the header: must throw or return, not hang
  for (let seed = 1; seed < 40; seed++) {
    const b = good.slice()
    for (let k = 88 + seed; k < b.length; k += 7 + (seed % 5)) b[k] ^= 0x5a + seed
    try {
      parseCrate(b)
    } catch {
      // fine
    }
  }
})

test('sniff: content decides, not the suffix', () => {
  assert.equal(sniff(b64(ROVER_USDC)), 'usdc')
  assert.equal(sniff(text('\ufeff\n#usda 1.0\n')), 'usda')
  assert.equal(sniff(Uint8Array.from([0x50, 0x4b, 3, 4, 0, 0])), 'usdz')
  assert.equal(sniff(text('solid cube\n')), null)
  assert.throws(() => parseFile(text('hello')), /neither/)
  const f = parseFile(b64(SCENE_USD), 'scene.usd')
  assert.equal(f.kind, 'usdc')
  assert.equal(f.root, 'scene.usd')
})

test('paths: assets anchor to the referring layer', () => {
  assert.equal(joinAsset('./usd/part.usda', 'scene.usd'), 'usd/part.usda')
  assert.equal(joinAsset('../tex/a.png', 'usd/part.usda'), 'tex/a.png')
  assert.equal(joinAsset('b.usda', 'a/b/c.usda'), 'a/b/b.usda')
  assert.equal(joinAsset('omniverse://server/x.usd', 'a.usd'), 'omniverse://server/x.usd')
  assert.equal(unitName(0.01), 'cm')
  assert.equal(unitName(1), 'm')
  assert.equal(unitName(0.0254), 'in')
})

const PART = `#usda 1.0
(
    defaultPrim = "Part"
)
def Xform "Part" (prepend apiSchemas = ["PhysicsRigidBodyAPI"])
{
    def Mesh "shape" {
        point3f[] points = [(0,0,0), (1,0,0), (0,1,0)]
        int[] faceVertexCounts = [3]
        int[] faceVertexIndices = [0, 1, 2]
        rel material:binding = </Part/Looks/M>
        asset inputs:file = @tex/a.png@
    }
}
def Xform "Link" { def Cube "c" {} }
`
const ENV = `#usda 1.0
def Xform "Env" { def Cube "floor" {} }
def Xform "Arm" { def Xform "fromSublayer" {} }
`

test('compose: sublayers, references (default prim and target), variants, inherits, missing layers', async () => {
  const arm = parseUsda(ARM)
  const files: Record<string, string> = { 'env.usda': ENV, 'parts/link.usda': PART }
  const asked: string[] = []
  const source: LayerSource = async (name) => {
    asked.push(name)
    const t = files[name]
    return t ? { layer: { format: 'usda', ...parseUsda(t) } as Layer, source: 'folder' } : { missing: true }
  }
  const c = await composeStage('arm.usda', { ...arm, format: 'usda' } as Layer, source)
  const s = c.specs
  assert.deepEqual(asked.sort(), ['env.usda', 'parts/link.usda'])
  // sublayer content is weaker but present
  assert.ok(s['/Env/floor'])
  assert.ok(s['/Arm/fromSublayer'])
  assert.deepEqual(flat(s['/Arm'].fields.apiSchemas), ['PhysicsArticulationRootAPI', 'PhysxArticulationAPI'])
  // reference with a target prim
  assert.equal(s['/Arm/link/c'].fields.typeName, 'Cube')
  assert.equal(s['/Arm/link/c'].fields._from, 'parts/link.usda')
  assert.equal(s['/Arm/link'].fields.typeName, 'Xform')
  // the selected variant (blue) is applied, the other is not, variant specs are gone
  assert.equal(s['/Arm/painted/cone'].fields.typeName, 'Cone')
  assert.equal(s['/Arm/painted/ball'], undefined)
  assert.ok(!Object.keys(s).some((p) => p.includes('{')))
  assert.deepEqual(c.variants.map((v) => `${v.prim}:${v.set}=${v.selection}`), ['/Arm/painted:color=blue'])
  // inherits from a class
  assert.equal(s['/Arm/inherited.radius'].fields.default, 3)
  assert.equal(c.arcs.find((a) => a.kind === 'sublayer')?.status, 'loaded')
  assert.equal(c.arcs.find((a) => a.kind === 'reference')?.status, 'loaded')
  assert.equal(c.layers.length, 3)
  const tree = primTree(s)
  assert.equal(tree.roots.map((r) => r.name).join(','), 'Arm,Env')
})

test('compose: references re-anchor assets and relationship targets; a missing layer is listed', async () => {
  const scene = `#usda 1.0
def Xform "W" {
    def "a" (references = @sub/part.usda@) {}
    def "b" (references = [@sub/part.usda@, @gone.usd@]) {}
}
`
  const source: LayerSource = async (name) => (name === 'sub/part.usda' ? { layer: { format: 'usda', ...parseUsda(PART) } as Layer, source: 'folder' } : { missing: true })
  const c = await composeStage('scene.usda', { format: 'usda', ...parseUsda(scene) } as Layer, source)
  assert.equal(c.specs['/W/a/shape.inputs:file'].fields.default, 'sub/tex/a.png')
  assert.deepEqual(c.specs['/W/b/shape.material:binding'].fields.targetPaths, ['/W/b/Looks/M'])
  assert.deepEqual(flat(c.specs['/W/a'].fields.apiSchemas), ['PhysicsRigidBodyAPI'])
  assert.deepEqual(textureAssets(c.specs), ['sub/tex/a.png'])
  const missing = c.arcs.filter((a) => a.status === 'missing')
  assert.equal(missing.length, 1)
  assert.equal(missing[0].asset, 'gone.usd')
  // the part layer is read once
  assert.equal(c.layers.filter((l) => l.name === 'sub/part.usda').length, 1)
})

test('compose: reference cycles stop', async () => {
  const a = `#usda 1.0\n(\n defaultPrim = "A"\n)\ndef Xform "A" (references = @b.usda@) {}\n`
  const b = `#usda 1.0\n(\n defaultPrim = "B"\n)\ndef Xform "B" (references = @a.usda@) { def Cube "c" {} }\n`
  const source: LayerSource = async (name) => ({ layer: { format: 'usda', ...parseUsda(name === 'a.usda' ? a : b) } as Layer, source: 'folder' })
  const c = await composeStage('a.usda', { format: 'usda', ...parseUsda(a) } as Layer, source)
  assert.ok(c.arcs.some((x) => x.status === 'cycle'))
  assert.equal(c.specs['/A/c'].fields.typeName, 'Cube')
  // an internal reference to itself
  const self = `#usda 1.0\ndef Xform "A" (references = </A>) {}\n`
  const c2 = await composeStage('s.usda', { format: 'usda', ...parseUsda(self) } as Layer, source)
  assert.equal(c2.arcs[0].status, 'cycle')
})

test('physics: joints, bodies, colliders, drives and the Isaac Sim verdict', async () => {
  const arm = parseUsda(ARM)
  const c = await composeStage('arm.usda', { ...arm, format: 'usda' } as Layer, async () => ({ missing: true }))
  const meta = stageMeta({ ...arm, format: 'usda' } as Layer)
  assert.equal(meta.upAxis, 'Z')
  assert.equal(meta.metersPerUnit, 0.001)
  const ph = physicsSummary(c.specs, meta)
  assert.equal(ph.joints.length, 1)
  const j = ph.joints[0]
  assert.equal(j.type, 'RevoluteJoint')
  assert.equal(j.body0, '/Arm/base')
  assert.equal(j.body1, '/Arm/link')
  assert.equal(j.axis, 'Y')
  assert.equal(j.lower, -45)
  assert.equal(j.upper, 90.5)
  assert.equal(j.limitUnit, 'deg')
  assert.equal(j.drives[0].axis, 'angular')
  assert.equal(j.drives[0].stiffness, 100)
  assert.equal(ph.bodies[0].mass, 2.5)
  assert.equal(ph.colliders[0].type, 'Cube')
  assert.equal(ph.articulations[0].attrs.solverPositionIterationCount, 16)
  assert.deepEqual(ph.physxApis, ['PhysxArticulationAPI'])
  assert.ok(ph.isaac.length > 0)
  const rover = parseCrate(b64(ROVER_USDC))
  const cr = await composeStage('r.usdc', { ...rover, format: 'usdc' } as Layer, async () => ({ missing: true }))
  const pr = physicsSummary(cr.specs, stageMeta({ ...rover, format: 'usdc' } as Layer))
  assert.equal(pr.joints.length, 4)
  assert.equal(pr.isaac.length, 0)
  assert.equal(pr.joints[0].lower, undefined)
  const st = stageStats(cr.specs)
  assert.equal(st.meshes, 1)
  // the yellow paint binding from the variant landed on the body
  assert.deepEqual(cr.specs['/Rover/chassis/body.material:binding'].fields.targetPaths, ['/Rover/Looks/Paint_yellow'])
})

test('compose input: classes, inactive, invisible and guide prims are left out; OmniPBR gets a preview surface', () => {
  const l = parseUsda(`#usda 1.0
def Xform "W" {
    def Cube "shown" {}
    def Cube "off" (active = false) { def Cube "child" {} }
    def Cube "hidden" { token visibility = "invisible" }
    def Cube "guide" { uniform token purpose = "guide" }
    class "C" {}
    def Material "M" {
        def Shader "Omni" {
            uniform asset info:mdl:sourceAsset = @OmniPBR.mdl@
            color3f inputs:diffuse_color_constant = (0.2, 0.4, 0.6)
            float inputs:reflection_roughness_constant = 0.3
        }
    }
}
`)
  const { out, hidden } = prepareSpecs(l.specsByPath)
  assert.ok(out['/W/shown'])
  assert.equal(out['/W/off'], undefined)
  assert.equal(out['/W/off/child'], undefined)
  assert.equal(out['/W/hidden'], undefined)
  assert.equal(out['/W/guide'], undefined)
  assert.equal(out['/W/C'], undefined)
  assert.deepEqual(hidden, { inactive: 1, invisible: 1, guides: 1, classes: 1 })
  assert.equal(out['/W/M/Omni.info:id'].fields.default, 'UsdPreviewSurface')
  assert.deepEqual(out['/W/M/Omni.inputs:diffuseColor'].fields.default, [0.2, 0.4, 0.6])
  assert.equal(out['/W/M/Omni.inputs:roughness'].fields.default, 0.3)
})
