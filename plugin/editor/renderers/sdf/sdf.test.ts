import { assert, test } from 'orca/testing'
import { addCompanions, clearCompanions } from '../../core/companions.ts'
import { textType } from '../../app.ts'
import { resolvePositions, jointRange, type Robot } from '../urdf/model.ts'
import { signedArea, triangulate } from '../urdf/shapes.ts'
import { fetchInclude } from './include.ts'
import { loadSdf, parseModelConfig, SdfError, versionNumber } from './parse.ts'
import { fromOrigin, fromRpy, inv, isIdentity, mul, rotate, toRpy } from './pose.ts'
import { chemRecords, sniffSdf } from './sniff.ts'

const enc = (s: string) => new TextEncoder().encode(s)
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps
const nearV = (a: number[], b: number[], eps = 1e-6) => a.length === b.length && a.every((x, i) => near(x, b[i], eps))
const f = (path: string, body: string | Uint8Array) => ({ path, file: new File([body as BlobPart], path.split('/').pop() ?? path) })

/** World position of a link: compose joint origins from the root (home pose). */
function linkWorld(robot: Robot, name: string) {
  let k = robot.linkIndex.get(name)!
  let pose = fromRpy([0, 0, 0], [0, 0, 0])
  const chain = []
  while (robot.links[k].parentJoint >= 0) {
    const j = robot.joints[robot.links[k].parentJoint]
    chain.unshift(j)
    k = robot.linkIndex.get(j.parent)!
  }
  for (const j of chain) pose = mul(pose, fromOrigin(j.origin))
  const off = robot.links[robot.linkIndex.get(name)!].frameOffset
  return off ? mul(pose, fromOrigin(off)) : pose
}

test('pose: rpy round trip, composition and inverse', () => {
  const rpys: [number, number, number][] = [[0.3, -0.4, 1.2], [0, Math.PI / 2 - 1e-3, 0], [-2.5, 0.1, -3]]
  for (const rpy of rpys) assert.ok(nearV(toRpy(fromRpy([0, 0, 0], rpy).q), rpy, 1e-6), `rpy ${rpy}`)
  const a = fromRpy([1, 2, 3], [0.1, 0.2, 0.3])
  const b = fromRpy([-0.5, 0.4, 0.2], [-0.3, 0.5, 1.1])
  assert.ok(isIdentity(mul(a, inv(a))))
  const ab = mul(a, b)
  assert.ok(nearV(mul(inv(a), ab).p, b.p))
  // yaw 90°: x → y
  assert.ok(nearV(rotate(fromRpy([0, 0, 0], [0, 0, Math.PI / 2]).q, [1, 0, 0]), [0, 1, 0]))
  // fixed-axis XYZ: roll then yaw. Roll 90° then yaw 90° takes z to x.
  assert.ok(nearV(rotate(fromRpy([0, 0, 0], [Math.PI / 2, 0, Math.PI / 2]).q, [0, 0, 1]), [1, 0, 0]))
})

test('sniff: SDFormat, model.config, chemistry, binary, other', () => {
  assert.equal(sniffSdf(enc('<?xml version="1.0"?>\n<!-- c -->\n<sdf version="1.9"><model name="m"/></sdf>')), 'sdformat')
  assert.equal(sniffSdf(enc('<gazebo version="1.0"><world name="w"/></gazebo>')), 'sdformat')
  assert.equal(sniffSdf(enc('<?xml version="1.0"?>\n<model><name>m</name><sdf version="1.6">model.sdf</sdf></model>')), 'modelconfig')
  assert.equal(sniffSdf(enc('<model name="m"><link name="a"/></model>')), 'sdformat')
  assert.equal(sniffSdf(enc('water\n  prog\n\n  3  2  0  0  0  0  0  0  0  0999 V2000\nM  END\n$$$$\n')), 'chemical')
  assert.equal(sniffSdf(new Uint8Array([1, 0, 0, 0, 0x46, 0x50, 0, 0])), 'binary')
  assert.equal(sniffSdf(enc('<robot name="r"/>')), 'xml')
  assert.equal(sniffSdf(enc('hello world\n')), 'text')
  // UTF-16 (Orca hands those to the bytes editor): text, not binary
  const u16 = (t: string) => new Uint8Array([0xff, 0xfe, ...[...t].flatMap((c) => [c.charCodeAt(0) & 255, c.charCodeAt(0) >> 8])])
  assert.equal(sniffSdf(u16('<sdf version="1.9"><model name="m"/></sdf>')), 'sdformat')
})

test('text routing: .sdf/.world in the robot family', () => {
  const t = (s: string) => textType('robot', enc(s))
  assert.equal(t('<?xml version="1.0"?>\n<sdf version="1.8"><world name="w"/></sdf>'), 'world')
  assert.equal(t('<sdf version="1.8"><model name="m"/></sdf>'), 'sdf')
  assert.equal(t('methane\n  x\n\n  5  4  0  0  0  0  0  0  0  0999 V2000\nM  END\n$$$$\n'), 'sdf')
  assert.equal(t('<robot name="r"><link name="a"/></robot>'), 'urdf')
  assert.equal(t('<robot xmlns:xacro="http://www.ros.org/wiki/xacro" name="r"/>'), 'xacro')
})

test('chemistry: records, counts, data items', () => {
  const v2000 = (name: string, a: number, b: number) => `${name}\n  prog\n\n${String(a).padStart(3)}${String(b).padStart(3)}  0  0  0  0  0  0  0  0999 V2000\nM  END\n>  <FORMULA>\nX\n\n$$$$\n`
  const v3000 = 'nh3\n  prog\n\n  0  0  0     0  0            999 V3000\nM  V30 BEGIN CTAB\nM  V30 COUNTS 4 3 0 0 0\nM  V30 END CTAB\nM  END\n$$$$\n'
  const { records } = chemRecords(v2000('water', 3, 2) + v2000('', 5, 4) + v3000)
  assert.equal(records.length, 3)
  assert.equal(records[0].name, 'water')
  assert.equal(records[0].atoms, 3)
  assert.equal(records[0].bonds, 2)
  assert.deepEqual(records[0].fields, ['FORMULA'])
  assert.equal(records[1].name, '')
  assert.equal(records[2].format, 'V3000')
  assert.equal(records[2].atoms, 4)
})

const MODEL = `<?xml version="1.0"?>
<sdf version="1.11">
  <model name="m" canonical_link="base">
    <pose>5 0 0 0 0 0</pose>
    <link name="base">
      <visual name="v"><geometry><box><size>1 1 0.1</size></box></geometry><material><script><name>Gazebo/Red</name></script></material></visual>
      <visual name="e"><pose degrees="true">0 0 1 0 0 90</pose><geometry><ellipsoid><radii>1 2 3</radii></ellipsoid></geometry><material><diffuse>0 0 1 1</diffuse><emissive>0.5 0 0 1</emissive></material></visual>
      <visual name="p"><geometry><polyline><point>0 0</point><point>1 0</point><point>0 1</point><height>0.2</height></polyline></geometry></visual>
      <visual name="h"><geometry><heightmap><uri>t.png</uri><size>2 2 0.5</size></heightmap></geometry></visual>
      <visual name="mesh"><geometry><mesh><uri>model://m/meshes/a.dae</uri><submesh><name>Part</name><center>true</center></submesh></mesh></geometry></visual>
      <sensor name="cam" type="camera"><pose>0.1 0 0 0 0 0</pose><camera><horizontal_fov>1</horizontal_fov><image><width>200</width><height>100</height></image></camera></sensor>
      <sensor name="lidar" type="gpu_lidar"><lidar><scan><horizontal><min_angle>-1</min_angle><max_angle>1</max_angle></horizontal></scan><range><max>7</max></range></lidar></sensor>
    </link>
    <frame name="f" attached_to="base"><pose degrees="true">1 0 0 0 0 90</pose></frame>
    <link name="a"><pose relative_to="f">1 0 0 0 0 0</pose></link>
    <joint name="ja" type="revolute"><pose relative_to="f"/><parent>base</parent><child>a</child>
      <axis><xyz expressed_in="__model__">1 0 0</xyz><limit><lower>-1</lower><upper>1</upper></limit></axis></joint>
    <link name="b"><pose>0 2 0 0 0 0</pose></link>
    <joint name="jb" type="universal"><parent>base</parent><child>b</child><axis><xyz>1 0 0</xyz></axis><axis2><xyz>0 1 0</xyz><limit><lower>-0.5</lower><upper>0.5</upper></limit></axis2></joint>
    <link name="c"><pose>0 3 0 0 0 0</pose></link>
    <joint name="jc" type="ball"><parent>base</parent><child>c</child></joint>
    <link name="d"><pose>0 4 0 0 0 0</pose></link>
    <joint name="jd" type="screw"><parent>base</parent><child>d</child><screw_thread_pitch>0.1</screw_thread_pitch><axis><xyz>0 0 1</xyz></axis></joint>
    <link name="g1"/><link name="g2"/>
    <joint name="j1" type="revolute"><parent>base</parent><child>g1</child><axis><xyz>0 0 1</xyz></axis></joint>
    <joint name="j2" type="revolute"><parent>base</parent><child>g2</child><axis><xyz>0 0 1</xyz></axis></joint>
    <joint name="gb" type="gearbox"><parent>g1</parent><child>g2</child><gearbox_reference_body>base</gearbox_reference_body><gearbox_ratio>3</gearbox_ratio></joint>
    <link name="s"/>
    <joint name="js" type="prismatic"><parent>base</parent><child>s</child><axis><xyz>1 0 0</xyz><mimic joint="ja"><multiplier>2</multiplier><offset>0.1</offset></mimic></axis></joint>
    <model name="inner"><pose relative_to="a">0 0 1 0 0 0</pose><link name="l"/></model>
    <joint name="ji" type="fixed"><parent>a</parent><child>inner::l</child></joint>
    <link name="free"><pose>0 0 9 0 0 0</pose></link>
    <plugin filename="libx.so" name="x::Y"/>
  </model>
</sdf>`

test('sdf: frames, relative_to, degrees, nested models, joints', async () => {
  const { robot, sdf, dof } = await loadSdf(MODEL)
  assert.equal(sdf.kind, 'model')
  assert.equal(sdf.version, '1.11')
  assert.equal(robot.links[0].name, 'world')
  // single model: link names are not prefixed; nested ones are
  assert.ok(robot.linkIndex.has('base') && robot.linkIndex.has('inner::l'))
  // base at the model pose (5 0 0); frame f: 1 0 0 then yaw 90 → a at (6, 1, 0)
  assert.ok(nearV(linkWorld(robot, 'base').p, [5, 0, 0]))
  assert.ok(nearV(linkWorld(robot, 'a').p, [6, 1, 0]))
  // inner::l: 1 m above a, attached through a fixed joint
  assert.ok(nearV(linkWorld(robot, 'inner::l').p, [6, 1, 1]))
  // free body hangs from the world, static models too
  const free = robot.joints[robot.links[robot.linkIndex.get('free')!].parentJoint]
  assert.equal(free.kind, 'free')
  assert.ok(nearV(linkWorld(robot, 'free').p, [5, 0, 9]))
  // axis expressed in the model frame (x), joint frame turned 90° about z → axis -y in the joint frame
  const ja = robot.joints[robot.jointIndex.get('ja')!]
  assert.ok(nearV(ja.axis, [0, -1, 0]), `ja axis ${ja.axis}`)
  assert.deepEqual(jointRange(ja), [-1, 1])
  // universal: two joints through a hidden link; ball: three
  assert.equal(robot.joints[robot.jointIndex.get('jb')!].kind, 'universal · axis 1')
  assert.ok(robot.jointIndex.has('jb::axis2'))
  assert.ok(robot.links[robot.linkIndex.get('jb::axis1')!].virtual)
  assert.ok(robot.jointIndex.has('jc::pitch') && robot.jointIndex.has('jc::yaw'))
  // screw: metres per radian
  const jd = robot.joints[robot.jointIndex.get('jd')!]
  assert.equal(jd.type, 'screw')
  assert.ok(near(jd.pitch!, 0.1 / (2 * Math.PI)))
  // gearbox: j2 follows j1 × −3; SDF 1.11 mimic on js
  const pos = resolvePositions(robot, new Map([['j1', 0.5], ['ja', 0.25]]))
  assert.ok(near(pos.get('j2')!, -1.5))
  assert.ok(near(pos.get('js')!, 0.6))
  // DOF: ja, jb(2), jc(3), jd, j1, (j2 mimic), (js mimic) = 8
  assert.equal(dof, 8)
  // geometry and materials
  const base = robot.links[robot.linkIndex.get('base')!]
  assert.deepEqual(base.visuals.map((v) => v.geometry.type), ['box', 'ellipsoid', 'polyline', 'heightmap', 'mesh'])
  assert.deepEqual(base.visuals[0].material?.rgba, [0.9, 0.1, 0.1, 1])
  assert.deepEqual(base.visuals[1].material?.emissive, [0.5, 0, 0])
  assert.ok(nearV(base.visuals[1].origin.rpy, [0, 0, Math.PI / 2]))
  const mesh = base.visuals[4].geometry
  assert.ok(mesh.type === 'mesh' && mesh.submesh?.name === 'Part' && mesh.submesh.center)
  // sensors: camera aspect, lidar sweep
  const cam = base.gizmos!.find((g) => g.name === 'cam')!
  assert.equal(cam.kind, 'camera')
  assert.equal(cam.aspect, 2)
  assert.ok(nearV(cam.origin.xyz, [0.1, 0, 0]))
  const lidar = base.gizmos!.find((g) => g.name === 'lidar')!
  assert.deepEqual([lidar.minAngle, lidar.maxAngle, lidar.range], [-1, 1, 7])
  assert.deepEqual(sdf.plugins.map((p) => p.filename), ['libx.so'])
  assert.equal(robot.notes.filter((n) => n.level === 'error').length, 0, JSON.stringify(robot.notes))
})

test('sdf: joint axis frame by version (1.4 model frame, 1.6 joint frame or use_parent_model_frame)', async () => {
  const file = (v: string, extra = '') => `<sdf version="${v}"><model name="p">
    <link name="s"/>
    <link name="arm"><pose>0 0 1 1.5707963267948966 0 0</pose></link>
    <joint name="hinge" type="revolute"><parent>s</parent><child>arm</child><axis><xyz>0 1 0</xyz>${extra}<limit><lower>-1</lower><upper>1</upper></limit></axis></joint>
  </model></sdf>`
  const axis = async (src: string) => (await loadSdf(src)).robot.joints.find((j) => j.name === 'hinge')!.axis
  assert.ok(nearV(await axis(file('1.4')), [0, 0, -1]))
  assert.ok(nearV(await axis(file('1.6')), [0, 1, 0]))
  assert.ok(nearV(await axis(file('1.6', '<use_parent_model_frame>true</use_parent_model_frame>')), [0, 0, -1]))
  assert.ok(nearV(await axis(file('1.9')), [0, 1, 0]))
  // the 1.4 joint pose is relative to the child link: the arm stays where its pose puts it
  const { robot } = await loadSdf(file('1.4'))
  assert.ok(nearV(linkWorld(robot, 'arm').p, [0, 0, 1]))
})

test('sdf: quaternion poses and relative_to loops', async () => {
  const { robot } = await loadSdf(`<sdf version="1.9"><model name="q">
    <link name="a"><pose rotation_format="quat_xyzw">1 0 0 0 0 0.7071068 0.7071068</pose></link>
    <link name="b"><pose relative_to="c">0 0 0 0 0 0</pose></link>
    <link name="c"><pose relative_to="b">0 0 0 0 0 0</pose></link>
  </model></sdf>`)
  const a = robot.links[robot.linkIndex.get('a')!]
  assert.ok(a.parentJoint >= 0)
  assert.ok(nearV(toRpy(linkWorld(robot, 'a').q), [0, 0, Math.PI / 2], 1e-5))
  assert.ok(robot.notes.some((n) => /relative_to loop/.test(n.message)))
})

test('sdf: errors and edge cases never throw past SdfError', async () => {
  await assert.rejects(() => loadSdf('<sdf version="1.9"><model name="x">'), (e: unknown) => e instanceof SdfError && e.code === 'sdf-xml')
  await assert.rejects(() => loadSdf('<robot name="r"><link name="a"/></robot>'), (e: unknown) => e instanceof SdfError && e.code === 'sdf-root')
  await assert.rejects(() => loadSdf('<sdf version="1.9"><world name="w"/></sdf>'), (e: unknown) => e instanceof SdfError && e.code === 'sdf-empty')
  // bad numbers, unknown joint types, missing links: notes, not failures
  const { robot } = await loadSdf(`<sdf version="1.7"><model name="x">
    <link name="a"><pose>1 two 3 0 0 0</pose></link>
    <joint name="j" type="warp"><parent>a</parent><child>nope</child></joint>
    <joint name="k" type="slide"><parent>a</parent><child>a</child></joint>
  </model></sdf>`)
  assert.ok(robot.notes.some((n) => /not a list of numbers/.test(n.message)))
  assert.ok(robot.notes.some((n) => /"nope" not found/.test(n.message)))
  assert.ok(robot.notes.some((n) => /unknown type "slide"/.test(n.message)))
  assert.equal(versionNumber('1.10'), 110)
})

const WORLD = `<sdf version="1.8"><world name="w">
  <light type="directional" name="sun"><pose>0 0 10 0 0 0</pose><direction>0 0 -1</direction></light>
  <model name="ground_plane"><static>true</static><link name="link"><visual name="v"><geometry><plane><normal>0 0 1</normal><size>50 50</size></plane></geometry></visual></link></model>
  <frame name="table"><pose>1 2 0 0 0 0</pose></frame>
  <include><uri>model://bot</uri><name>bot_a</name><pose>0 -1 0 0 0 0</pose></include>
  <include><uri>model://bot</uri><name>bot_b</name><pose relative_to="table">0 0 0 0 0 0</pose></include>
  <include><uri>../models/cfg_named</uri></include>
  <include><uri>https://fuel.gazebosim.org/1.0/owner/models/thing</uri></include>
  <include><uri>model://absent</uri></include>
</world></sdf>`
const BOT = `<sdf version="1.9"><model name="bot"><link name="body"><pose>0 0 0.5 0 0 0</pose><visual name="v"><geometry><mesh><uri>meshes/body.stl</uri></mesh></geometry></visual></link></model></sdf>`

test('sdf: world, includes through companions (model://, relative, model.config names), Fuel never fetched', async () => {
  clearCompanions()
  addCompanions([
    f('res/worlds/w.world', WORLD),
    f('res/models/bot/model.config', '<model><name>bot</name><sdf version="1.6">old.sdf</sdf><sdf version="1.9">bot.sdf</sdf></model>'),
    f('res/models/bot/bot.sdf', BOT),
    f('res/models/bot/old.sdf', '<sdf version="1.6"><model name="old"><link name="x"/></model></sdf>'),
    f('res/models/cfg_named/model.config', '<model><name>other_name</name><sdf version="1.8">model.sdf</sdf></model>'),
    f('res/models/cfg_named/model.sdf', '<sdf version="1.8"><model name="crate"><static>true</static><link name="l"/></model></sdf>')
  ])
  try {
    const { robot, sdf } = await loadSdf(WORLD, { fetch: fetchInclude, path: 'res/worlds/w.world' })
    assert.equal(sdf.kind, 'world')
    assert.deepEqual(
      sdf.includes.map((i) => i.state),
      ['loaded', 'loaded', 'loaded', 'web', 'missing']
    )
    assert.equal(sdf.includes[0].path, 'res/models/bot/bot.sdf')
    assert.ok(robot.linkIndex.has('bot_a::body') && robot.linkIndex.has('bot_b::body') && robot.linkIndex.has('crate::l'))
    assert.ok(nearV(linkWorld(robot, 'bot_a::body').p, [0, -1, 0.5]))
    assert.ok(nearV(linkWorld(robot, 'bot_b::body').p, [1, 2, 0.5]))
    assert.equal(robot.joints[robot.links[robot.linkIndex.get('crate::l')!].parentJoint].kind, 'static')
    assert.equal(robot.joints[robot.links[robot.linkIndex.get('ground_plane::link')!].parentJoint].kind, 'static')
    // the mesh of an included model resolves from the included file's folder
    const mesh = robot.links[robot.linkIndex.get('bot_a::body')!].visuals[0].geometry
    assert.ok(mesh.type === 'mesh' && mesh.filename === 'res/models/bot/meshes/body.stl', JSON.stringify(mesh))
    assert.deepEqual(sdf.web, ['https://fuel.gazebosim.org/1.0/owner/models/thing'])
    assert.equal(sdf.lights[0].name, 'sun')
    assert.equal(robot.links[0].gizmos?.[0].kind, 'light')
  } finally {
    clearCompanions()
  }
  // without companions: listed as missing, the rest still drawn
  const { sdf } = await loadSdf(WORLD, { fetch: fetchInclude })
  assert.equal(sdf.includes.filter((i) => i.state === 'missing').length, 4)
})

test('model.config: name, versions sorted, authors', () => {
  const c = parseModelConfig('<?xml version="1.0"?><model><name>x</name><version>2</version><sdf version="1.5">a.sdf</sdf><sdf version="1.10">b.sdf</sdf><author><name>Someone</name></author><description> two\n lines </description></model>')!
  assert.equal(c.name, 'x')
  assert.deepEqual(c.sdf.map((s) => s.file), ['b.sdf', 'a.sdf'])
  assert.deepEqual(c.authors, ['Someone'])
  assert.equal(c.description, 'two lines')
  assert.equal(parseModelConfig('<sdf/>'), null)
})

test('polyline: ear clipping covers the polygon area', () => {
  const L: [number, number][] = [[0, 0], [2, 0], [2, 1], [1, 1], [1, 2], [0, 2]]
  const tris = triangulate(L)
  assert.equal(tris.length, 4)
  const area = tris.reduce((s, t) => s + Math.abs(signedArea(t.map((i) => L[i]))), 0)
  assert.ok(near(area, signedArea(L)))
})
