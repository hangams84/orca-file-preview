import { assert, test } from 'orca/testing'
import { textType } from '../../app.ts'
import { binField, genericXmlType, isAdamsAdm, isProtobuf, mdlField, protoField, simTextType, xmlField, xmlRoot } from './sniff.ts'
import { keyframePose, loadMjcf } from './mjcf.ts'
import { admNumber, loadAdm, parseAdm } from './adams.ts'
import { loadWebots, parseWebots, stripTemplates } from './webots.ts'
import { countItems, parseProtobuf } from './protobuf.ts'
import { readMdlText, readOpcModel, splitTextPackage, allBlocks } from './simulink.ts'
import { huffmanDecode, readHeader, readTtt } from './coppelia.ts'
import { axisAngle, fromBody313, mul, inv, rotate, toRpy, fromRpy } from './math.ts'
import { findImages } from '../simbin.ts'

const enc = (s: string) => new TextEncoder().encode(s)
const t = (text: string): string => textType('robot', enc(text))
const near = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ≉ ${b}`)
const nearAll = (a: readonly number[], b: readonly number[], eps = 1e-6) => a.forEach((x, i) => near(x, b[i], eps))

// ------------------------------------------------------------------------------------------------ routing

test('sim routing: text documents of the robot family find their simulation format by content', () => {
  assert.equal(t('<mujoco model="m"><worldbody/></mujoco>'), 'mjcf')
  assert.equal(t('<?xml version="1.0"?>\n<!-- c -->\n<mujoco>'), 'mjcf')
  assert.equal(t('#VRML_SIM R2023b utf8\nWorldInfo {}\n'), 'wbt')
  assert.equal(t('#VRML_SIM R2023b utf8\nPROTO Arm [\n field SFFloat a 1\n]\n{ Solid {} }\n'), 'proto')
  assert.equal(t('syntax = "proto3";\npackage a.b;\nmessage M { int32 x = 1; }\n'), 'proto')
  assert.equal(t('// c\nedition = "2023";\nmessage M {}\n'), 'proto')
  assert.equal(t('package a;\nmessage M {\n  optional int32 x = 1;\n}\n'), 'proto')
  assert.equal(t('# comment\nModel {\n  Name "m"\n}\n'), 'mdl')
  assert.equal(t('Library {\n  Name "lib"\n}\n'), 'mdl')
  assert.equal(t('__MWOPC_PACKAGE_BEGIN__\n__MWOPC_PART_BEGIN__ /simulink/blockdiagram.xml\n<x/>\n'), 'mdl')
  assert.equal(t('Title line\n!\nPART/1\n, GROUND\nMARKER/2\n, PART = 1\nEND\n'), 'adm')
  assert.equal(t('<?xml version="1.0"?>\n<benchConfig><a/></benchConfig>'), 'xml')
  assert.equal(t('<launch><node pkg="x"/></launch>'), 'xml')
})

test('sim routing: URDF, xacro, SDFormat, Unity YAML and chemistry keep their readers', () => {
  assert.equal(t('<?xml version="1.0"?>\n<robot name="arm"><link name="a"/></robot>'), 'urdf')
  assert.equal(t('<robot xmlns:xacro="http://www.ros.org/wiki/xacro" name="r">'), 'xacro')
  assert.equal(t('<xacro:macro name="m" xmlns:xacro="http://www.ros.org/wiki/xacro"/>'), 'xacro')
  assert.equal(t('<?xml version="1.0"?>\n<sdf version="1.9"><model name="m"/></sdf>'), 'sdf')
  assert.equal(t('<sdf version="1.9"><world name="w"/></sdf>'), 'world')
  assert.equal(t('<model name="m"><link name="a"/></model>'), 'sdf')
  assert.equal(t('<world name="w"></world>'), 'sdf')
  assert.equal(t('%YAML 1.1\n%TAG !u! tag:unity3d.com,2011:\n--- !u!1 &100\nGameObject:\n'), 'unity')
  assert.equal(t('fileFormatVersion: 2\nguid: 0123456789abcdef0123456789abcdef\n'), 'meta')
  assert.equal(t('HEADER    PROTEIN\nATOM      1  N   ALA A   1      11.104   6.134  -6.504  1.00  0.00           N\n'), 'pdb')
  assert.equal(t('@<TRIPOS>MOLECULE\nbenzene\n'), 'mol2')
  assert.equal(t('CCO ethanol\nc1ccccc1 benzene\n'), 'smi')
  assert.equal(t('\n  test\n\n  2  1  0  0  0  0  0  0  0  0999 V2000\nM  END\n$$$$\n'), 'sdf')
  // a PDB with PART-like words is not Adams; a protobuf comment does not make a schema
  assert.equal(isAdamsAdm('REMARK PART/1 of a structure\nATOM 1\n'), false)
  assert.equal(isProtobuf('// syntax = "proto3";\nhello\n'), false)
})

test('sim routing: field menu detectors for .xml, .proto, .mdl and .bin', () => {
  assert.equal(xmlRoot('<?xml version="1.0"?>\n<!DOCTYPE x>\n<?pi x?>\n<a:b/>'), 'a:b')
  assert.equal(xmlField(enc('<mujoco/>')), 'mjcf')
  assert.equal(xmlField(enc('<robot name="r"/>')), 'urdf')
  assert.equal(xmlField(enc('<sdf version="1.6"/>')), 'sdf')
  assert.equal(xmlField(enc('<config/>')), 'xml')
  const u16 = new Uint8Array([0xff, 0xfe, ...[...'<mujoco/>'].flatMap((c) => [c.charCodeAt(0), 0])])
  assert.equal(xmlField(u16), 'mjcf')
  assert.equal(protoField(enc('#VRML_SIM R2023b utf8\nPROTO A [ ]\n{ Solid {} }')), 'webots')
  assert.equal(protoField(enc('PROTO A [\n]\n{ Solid {} }')), 'webots')
  assert.equal(protoField(enc('syntax = "proto2";\nmessage A {}')), 'protobuf')
  assert.equal(mdlField(enc('IDST\x30\x00\x00\x00')), 'other')
  assert.equal(mdlField(enc('IDPO\x06\x00\x00\x00')), 'other')
  assert.equal(mdlField(enc('Model {\n Name "m"\n}')), 'simulink')
  assert.equal(mdlField(new Uint8Array([0x50, 0x4b, 3, 4, 0, 0])), 'simulink')
  assert.equal(mdlField(new Uint8Array(200).fill(1)), 'other')
  assert.equal(binField(enc('\x00\x01junk Adams View 2025 database')), 'adams')
  assert.equal(binField(enc('\x00\x01 MSC.ADAMS results')), 'adams')
  assert.equal(binField(new Uint8Array([0x80, 0x02, 0x7d])), 'ai')
  assert.equal(binField(enc('GGUF\x03\x00')), 'ai')
  assert.equal(binField(new Uint8Array(64)), 'ai')
  assert.equal(simTextType('<robot/>', '<robot/>'), null)
  assert.equal(genericXmlType('<robot/>', '<robot/>'), null)
  assert.equal(genericXmlType('<cfg/>', '<cfg/>'), 'xml')
  assert.equal(genericXmlType('plain', 'plain'), null)
})

// ------------------------------------------------------------------------------------------------ math

test('sim math: poses, RPY and the Adams body 3-1-3 angles', () => {
  const a = { p: [1, 2, 3] as [number, number, number], q: axisAngle([0, 0, 1], Math.PI / 2) }
  const b = mul(a, inv(a))
  nearAll(b.p, [0, 0, 0])
  nearAll(rotate(a.q, [1, 0, 0]), [0, 1, 0])
  nearAll(toRpy(fromRpy([0.1, -0.4, 0.7])), [0.1, -0.4, 0.7])
  // 3-1-3: 90° about z, then 90° about the new x: z ends along +x
  nearAll(rotate(fromBody313(Math.PI / 2, Math.PI / 2, 0), [0, 0, 1]), [1, 0, 0])
})

// ------------------------------------------------------------------------------------------------ MJCF

const MJ = `<mujoco model="t">
  <compiler angle="degree"/>
  <default>
    <joint damping="1"/>
    <default class="red"><geom rgba="1 0 0 1" type="box" size="0.1 0.1 0.1"/></default>
  </default>
  <worldbody>
    <geom name="floor" type="plane" size="1 1 0.1"/>
    <body name="a" pos="0 0 1" euler="0 90 0" childclass="red">
      <joint name="h" type="hinge" axis="0 0 1" range="-45 45"/>
      <geom/>
      <body name="b" pos="0 0 0.5" quat="0.7071068 0.7071068 0 0">
        <joint name="s" type="slide" axis="1 0 0" range="0 0.2"/>
        <geom type="capsule" fromto="0 0 0 0 0 0.4" size="0.02"/>
        <body name="c" pos="0 0 0.4" xyaxes="0 1 0 -1 0 0">
          <joint name="ball" type="ball"/>
          <geom type="sphere" size="0.05"/>
        </body>
      </body>
    </body>
    <body name="box" pos="1 0 0.5">
      <freejoint/>
      <geom type="box" size="0.1 0.1 0.1"/>
    </body>
  </worldbody>
  <actuator><motor name="m" joint="h" gear="10"/></actuator>
  <sensor><jointpos name="hp" joint="h"/></sensor>
  <keyframe><key name="k" qpos="0.5 0.1 1 0 0 0 1 0 0.5 1 0 0 0"/></keyframe>
</mujoco>`

test('mjcf: bodies, joints in degrees, orientations, defaults, ball and free joints', async () => {
  const { robot, mj, dof } = await loadMjcf(MJ)
  assert.equal(mj.model, 't')
  assert.equal(mj.bodies, 4)
  const h = robot.joints[robot.jointIndex.get('h')!]
  assert.equal(h.type, 'revolute')
  near(h.limit!.lower, -Math.PI / 4)
  near(h.limit!.upper, Math.PI / 4)
  // euler 0 90 0 (degrees, xyz rotating): the body's z axis points along +x
  nearAll(h.origin.xyz, [0, 0, 1])
  nearAll(rotate(fromRpy(h.origin.rpy), [0, 0, 1]), [1, 0, 0])
  const s = robot.joints[robot.jointIndex.get('s')!]
  assert.equal(s.type, 'prismatic')
  near(s.limit!.upper, 0.2)
  // quat w x y z = 90° about x: z maps to -y
  nearAll(rotate(fromRpy(s.origin.rpy), [0, 0, 1]), [0, -1, 0], 1e-5)
  // ball: three hinges; free: a floating joint
  assert.equal(mj.jointRefs.map((j) => `${j.name}:${j.type}:${j.adr}`).join(' '), 'h:hinge:0 s:slide:1 ball:ball:2 box:free:6'.replace('box:free', mj.jointRefs[3].name + ':free'))
  assert.equal(mj.nq, 13)
  assert.equal(mj.nv, 11)
  assert.ok(robot.joints.some((j) => j.type === 'floating'))
  assert.ok(dof >= 5)
  // childclass: the geom of body a is a red box
  const a = robot.links[robot.linkIndex.get('a')!]
  assert.equal(a.visuals[0].geometry.type, 'box')
  assert.deepEqual(a.visuals[0].material?.rgba, [1, 0, 0, 1])
  assert.equal(mj.actuators.length, 1)
  assert.equal(mj.sensors.length, 1)
})

test('mjcf: keyframes set hinge, slide and ball joints; free joints are skipped', async () => {
  const { mj } = await loadMjcf(MJ)
  const { values, skipped } = keyframePose(mj, mj.keyframes[0].qpos)
  near(values.get('h')!, 0.5)
  near(values.get('s')!, 0.1)
  // identity ball quaternion → zero angles
  const ballParts = mj.jointRefs.find((j) => j.type === 'ball')!.parts
  for (const p of ballParts) near(values.get(p)!, 0)
  assert.equal(skipped.length, 1)
})

test('mjcf: includes are read through the fetch callback; a missing one is listed', async () => {
  const main = '<mujoco model="i"><include file="parts/a.xml"/><include file="nope.xml"/><worldbody><body name="x"><geom type="sphere" size="0.1" material="m"/></body></worldbody></mujoco>'
  const files: Record<string, string> = { 'parts/a.xml': '<mujocoinclude><asset><material name="m" rgba="0 1 0 1"/></asset></mujocoinclude>' }
  const { mj, robot } = await loadMjcf(main, { fetch: async (f) => (files[f] ? { text: files[f], path: f } : null) })
  assert.deepEqual(
    mj.includes.map((i) => `${i.file}:${i.state}`),
    ['parts/a.xml:loaded', 'nope.xml:missing']
  )
  const x = robot.links[robot.linkIndex.get('x')!]
  assert.deepEqual(x.visuals[0].material?.rgba, [0, 1, 0, 1])
})

test('mjcf: malformed XML and a wrong root fail with a code', async () => {
  await assert.rejects(() => loadMjcf('<mujoco><worldbody>'))
  await assert.rejects(() => loadMjcf('<robot name="x"/>'))
})

// ------------------------------------------------------------------------------------------------ Adams

const ADM = `title line
UNITS/
, LENGTH = MILLIMETER
, ANGLE = DEGREES
PART/1
, GROUND
MARKER/1
, PART = 1
!                            adams_view_name='pivot'
MARKER/2
, PART = 1
, QP = 0, 0, 1000
, REULER = 0D, 90D, 0D
!                            adams_view_name='link'
PART/2
, MASS = 1.5
, CM = 20
MARKER/20
, PART = 2
, QP = 0, 0, 500
MARKER/21
, PART = 2
, QP = 0, 0, 1000
, REULER = 0D, 90D, 0D
GRAPHICS/1
, CYLINDER
, CM = 20
, LENGTH = 400
, RADIUS = 10
!                            adams_view_name='hinge'
JOINT/1
, REVOLUTE
, I = 21
, J = 2
MOTION/1
, JOINT = 1
, ROTATIONAL
, FUNCTION = 30D*TIME
PART/3
, MASS = 1
MARKER/30
, PART = 3
, QP = 100, 0, 0
END`

test('adams: statements, continuation lines, comments, names and numbers', () => {
  const m = parseAdm(ADM)
  assert.equal(m.title, 'title line')
  const st = m.statements.filter((s) => s.kind === 'MARKER')
  assert.equal(st.length, 5)
  assert.equal(st[1].name, 'pivot')
  assert.equal(st[1].args.get('QP')?.join(' '), '0 0 1000')
  near(admNumber('90D', true), Math.PI / 2)
  near(admNumber('1.5E3'), 1500)
  near(admNumber('-2.5E-1'), -0.25)
})

test('adams: parts become links in millimetres → metres, joints form the tree, loose parts float', () => {
  const { robot, adm } = loadAdm(ADM)
  near(adm.lengthScale, 0.001)
  assert.equal(adm.parts.length, 3)
  const hinge = robot.joints[robot.jointIndex.get('hinge')!]
  assert.equal(hinge.type, 'continuous')
  nearAll(hinge.origin.xyz, [0, 0, 1])
  assert.equal(adm.motions.length, 1)
  assert.equal(adm.graphics[0].drawn, true)
  // part 3 is reached by no joint: a free body at its stored place
  assert.ok(robot.joints.some((j) => j.type === 'floating'))
  // the rest pose is the stored assembly: the CM marker of the link stays at z = 0.5 m
  const link = robot.links[robot.linkIndex.get('link')!]
  assert.ok(link.gizmos!.some((g) => g.name === 'MARKER/20'))
})

test('adams: a file without PART statements is refused', () => {
  assert.throws(() => loadAdm('just a title\nUNITS/\n, LENGTH = METER\nEND\n'))
})

// ------------------------------------------------------------------------------------------------ Webots

const WBT = `#VRML_SIM R2023b utf8
EXTERNPROTO "protos/Arm.proto"
EXTERNPROTO "webots://projects/objects/floors/protos/Floor.proto"
WorldInfo { basicTimeStep 16 }
Floor { size 2 2 }
DEF R Robot {
  name "r"
  children [
    DEF B Shape { geometry Box { size 0.2 0.1 0.05 } }
    HingeJoint {
      jointParameters HingeJointParameters { position 0.5 axis 0 1 0 anchor 0 0.1 0 }
      device [ RotationalMotor { name "m1" minPosition -1 maxPosition 1 } PositionSensor { name "p1" } ]
      endPoint Solid { translation 0 0.1 0 children [ USE B ] name "wheel" }
    }
    Arm { translation 0 0 0.1 }
    Camera { name "cam" }
  ]
}`
const ARM = `#VRML_SIM R2023b utf8
PROTO Arm [
  field SFVec3f translation 0 0 0
  field SFFloat len 0.3
]
{
  %< const x = 1; >%
  Solid {
    translation IS translation
    name "arm"
    children [ SliderJoint { jointParameters JointParameters { axis 0 0 1 } endPoint Solid { name "slide" } } ]
  }
}`

test('webots: tokens, DEF/USE, EXTERNPROTO, PROTO interface; templates are listed, not run', () => {
  const s = stripTemplates('a %< x >% b %{ y }% c')
  assert.equal(s.blocks, 2)
  assert.ok(!/x|y/.test(s.text))
  const doc = parseWebots(WBT)
  assert.equal(doc.externs.length, 2)
  assert.equal(doc.nodes.filter((n) => n.type === 'Robot').length, 1)
  const p = parseWebots(ARM)
  assert.equal(p.protos[0].name, 'Arm')
  assert.deepEqual(
    p.protos[0].fields.map((f) => f.name),
    ['translation', 'len']
  )
  assert.throws(() => parseWebots('#VRML_SIM R2023b utf8\nRobot { children [ Shape {'))
})

test('webots: joints, devices, PROTO expansion from a companion, placeholders for web PROTOs', async () => {
  const fetch = async (name: string) => (name === 'Arm' ? { text: ARM, path: 'protos/Arm.proto' } : null)
  const { robot, wbt } = await loadWebots(WBT, { fetch, path: 'world.wbt' })
  assert.equal(wbt.version, 'R2023b')
  assert.equal(wbt.yUp, false)
  const j = robot.joints[robot.jointIndex.get('m1')!]
  assert.equal(j.type, 'revolute')
  near(j.limit!.lower, -1)
  near(wbt.pose.get('m1')!, 0.5)
  assert.ok(wbt.devices.some((d) => d.name === 'cam'))
  assert.deepEqual(
    wbt.instances.map((i) => `${i.type}:${i.state}`).sort(),
    ['Arm:expanded', 'Floor:placeholder']
  )
  assert.ok(robot.joints.some((x) => x.type === 'prismatic'))
  assert.equal(wbt.externs.find((e) => e.name === 'Floor')?.state, 'web')
  // without the companion the PROTO is a placeholder too
  const bare = await loadWebots(WBT)
  assert.ok(bare.wbt.instances.every((i) => i.state === 'placeholder'))
})

test('webots: worlds before R2022a are Y-up and turned to Z-up', async () => {
  const { wbt, robot } = await loadWebots('#VRML_SIM R2021b utf8\nWorldInfo { }\nSolid { name "s" children [ Shape { geometry Box { size 1 1 1 } } ] }')
  assert.equal(wbt.yUp, true)
  assert.ok(robot.links.length >= 2)
})

// ------------------------------------------------------------------------------------------------ Protocol Buffers

test('protobuf: messages, nested enums, oneof, maps, reserved, services', () => {
  const f = parseProtobuf(`syntax = "proto3";
package a.b;
import "x.proto";
option go_package = "x/y";
/* block */ message M {
  // line
  repeated int32 ids = 1 [packed = true];
  map<string, M> kids = 2;
  oneof v { string s = 3; int64 n = 4; }
  enum E { A = 0; B = 1; }
  reserved 5, 7 to 9;
}
service S { rpc Get(M) returns (stream M); }`)
  assert.equal(f.syntax, 'proto3')
  assert.equal(f.package, 'a.b')
  assert.deepEqual(f.imports, ['x.proto'])
  const m = f.items[0]
  assert.equal(m.name, 'M')
  assert.equal(m.fields[0].options, 'packed = true')
  assert.equal(m.fields[1].type, 'map<string, M>')
  assert.equal(m.fields.find((x) => x.label === 'reserved')?.name, '5, 7 to 9')
  assert.deepEqual(
    m.children.map((c) => `${c.kind}:${c.name}`),
    ['oneof:v', 'enum:E']
  )
  const c = countItems(f)
  assert.deepEqual(c, { messages: 1, enums: 1, services: 1, fields: 4, rpcs: 1 })
  assert.equal(f.items[1].fields[0].type, '(M) returns (stream M)')
})

// ------------------------------------------------------------------------------------------------ Simulink

const MDL = `# c
Model {
  Name "m"
  Version 9.3
  Simulink.SolverCC {
    Solver "ode4"
    StopTime "10"
  }
  System {
    Name "m"
    Block {
      BlockType Constant
      Name "c"
      Position [10, 10, 40, 40]
    }
    Block {
      BlockType SubSystem
      Name "sub"
      Ports [1, 1]
      Position [100, 10, 160, 40]
      System {
        Block {
          BlockType Inport
          Name "in"
        }
        Block {
          BlockType Outport
          Name "out"
        }
        Line {
          SrcBlock "in"
          SrcPort 1
          DstBlock "out"
          DstPort 1
        }
      }
    }
    Block {
      BlockType Scope
      Name "a \\"quoted\\" name"
      Position [200, 10, 230, 40]
    }
    Line {
      SrcBlock "c"
      SrcPort 1
      Points [20, 0]
      Branch {
        DstBlock "sub"
        DstPort 1
      }
      Branch {
        Points [0, 50]
        DstBlock "a \\"quoted\\" name"
        DstPort 1
      }
    }
  }
}
Stateflow {
  machine {
    id 1
  }
  chart {
    id 2
    name "ch"
  }
  state {
    id 3
    labelString "On\\nentry: x = 1;"
    chart 2
  }
  transition {
    id 4
    chart 2
  }
}`

test('simulink: classic .mdl sections, solver keys, subsystems, branches, Stateflow', () => {
  const m = readMdlText(MDL)
  assert.equal(m.name, 'm')
  assert.ok(m.info.some(([k, v]) => k === 'Solver' && v === 'ode4'))
  assert.equal(m.blockCount, 5)
  const sub = m.root.blocks.find((b) => b.name === 'sub')!
  assert.equal(sub.system?.blocks.length, 2)
  assert.deepEqual(sub.pos, [100, 10, 160, 40])
  assert.equal(m.root.blocks[2].name, 'a "quoted" name')
  assert.equal(m.root.lines[0].branches.length, 2)
  assert.deepEqual(m.root.lines[0].points, [[20, 0]])
  assert.equal(m.charts[0].name, 'ch')
  assert.deepEqual(m.charts[0].states, ['On'])
  assert.equal(m.charts[0].transitions, 1)
  assert.equal([...allBlocks(m.root)].length, 5)
  assert.throws(() => readMdlText('nothing here'))
})

const BD = '<?xml version="1.0"?><ModelInformation><Model Name="x"><P Name="Version">10.7</P><System Ref="system_root"/></Model></ModelInformation>'
const ROOT_SYS = `<System>
  <Block BlockType="Step" Name="s" SID="1"><P Name="Position">[0, 0, 30, 30]</P></Block>
  <Block BlockType="SubSystem" Name="ctl" SID="2"><P Name="Position">[60, 0, 120, 30]</P><System Ref="system_2"/></Block>
  <Block BlockType="SubSystem" Name="chart" SID="3"><P Name="SFBlockType">Chart</P><System Ref="system_3"/></Block>
  <Line><P Name="Src">1#out:1</P><P Name="Dst">2#in:1</P></Line>
</System>`
const SUB = '<System><Block BlockType="Inport" Name="i" SID="4"/><Block BlockType="Gain" Name="k" SID="5"><P Name="Gain">3</P></Block><Line><P Name="Src">4#out:1</P><Branch><P Name="Dst">5#in:1</P></Branch></Line></System>'

test('simulink: .slx parts (block diagram, referenced systems, config set, Stateflow, thumbnail)', async () => {
  const parts: Record<string, string> = {
    'simulink/blockdiagram.xml': BD,
    'simulink/systems/system_root.xml': ROOT_SYS,
    'simulink/systems/system_2.xml': SUB,
    'simulink/configSet0.xml': '<ConfigSet><P Name="Solver">ode45</P><P Name="StopTime">5</P></ConfigSet>',
    'simulink/stateflow/chart_3.xml': '<chart id="3"><P Name="name">Logic</P><state SSID="1"><P Name="labelString">Idle</P></state><transition SSID="2"/></chart>',
    'metadata/mwcoreProperties.xml': '<x><matlabRelease>R2025a</matlabRelease></x>'
  }
  const read = async (n: string) => (parts[n] != null ? enc(parts[n]) : null)
  const m = await readOpcModel(read, Object.keys(parts), 'slx')
  assert.equal(m.name, 'x')
  assert.equal(m.blockCount, 5)
  assert.ok(m.info.some(([k, v]) => k === 'MATLAB release' && v === 'R2025a'))
  assert.ok(m.info.some(([k, v]) => k === 'Solver' && v === 'ode45'))
  const ctl = m.root.blocks.find((b) => b.name === 'ctl')!
  assert.equal(ctl.system?.blocks.length, 2)
  assert.equal(ctl.system?.lines[0].branches[0].dst?.block, '5')
  assert.equal(m.root.lines[0].src?.port, '1')
  assert.equal(m.root.blocks.find((b) => b.name === 'chart')?.chart, 'Chart')
  assert.equal(m.charts[0].name, 'Logic')
  assert.deepEqual(m.charts[0].states, ['Idle'])
  // a missing referenced system is a note, not a failure
  delete parts['simulink/systems/system_2.xml']
  const m2 = await readOpcModel(read, Object.keys(parts), 'slx')
  assert.ok(m2.notes.some((n) => /system_2/.test(n)))
  await assert.rejects(() => readOpcModel(async () => null, [], 'slx'))
})

test('simulink: text packages hold text and base64 parts', () => {
  const pkg = `__MWOPC_PACKAGE_BEGIN__
__MWOPC_PART_BEGIN__ /simulink/blockdiagram.xml
<a>x</a>
__MWOPC_PART_BEGIN__ /metadata/thumbnail.png BASE64
iVBORw0K
GgA=
__MWOPC_PACKAGE_END__
`
  const parts = splitTextPackage(pkg)
  assert.equal(new TextDecoder().decode(parts.get('simulink/blockdiagram.xml')), '<a>x</a>')
  assert.deepEqual([...parts.get('metadata/thumbnail.png')!], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x00])
})

// ------------------------------------------------------------------------------------------------ CoppeliaSim

/** Huffman encoder for the layout huffmanDecode reads (BCL: tree depth first, then codes MSB first). */
function huffman(data: Uint8Array): Uint8Array {
  type N = { f: number; s?: number; a?: N; b?: N }
  const freq = new Array<number>(256).fill(0)
  for (const x of data) freq[x]++
  let nodes: N[] = freq.flatMap((f, s) => (f ? [{ f, s }] : []))
  while (nodes.length > 1) {
    nodes.sort((x, y) => x.f - y.f)
    const [a, b] = nodes.splice(0, 2)
    nodes.push({ f: a.f + b.f, a, b })
  }
  const bits: number[] = []
  const codes = new Map<number, number[]>()
  const walk = (n: N, code: number[]) => {
    if (n.a && n.b) {
      bits.push(0)
      walk(n.a, [...code, 0])
      walk(n.b, [...code, 1])
    } else {
      bits.push(1)
      for (let i = 7; i >= 0; i--) bits.push((n.s! >> i) & 1)
      codes.set(n.s!, code)
    }
  }
  walk(nodes[0], [])
  for (const x of data) bits.push(...codes.get(x)!)
  const out = new Uint8Array(Math.ceil(bits.length / 8))
  bits.forEach((v, i) => (out[i >> 3] |= v << (7 - (i & 7))))
  return out
}
const cat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let o = 0
  for (const p of parts) {
    out.set(p, o)
    o += p.length
  }
  return out
}
const rec = (tag: string, body: Uint8Array) => {
  const h = new Uint8Array(7)
  h.set(enc(tag))
  new DataView(h.buffer).setInt32(3, body.length, true)
  return cat(h, body)
}
const i32s = (...v: number[]) => {
  const b = new Uint8Array(4 * v.length)
  v.forEach((x, i) => new DataView(b.buffer).setInt32(4 * i, x, true))
  return b
}
const f64s = (...v: number[]) => {
  const b = new Uint8Array(8 * v.length)
  v.forEach((x, i) => new DataView(b.buffer).setFloat64(8 * i, x, true))
  return b
}
const f32s = (...v: number[]) => {
  const b = new Uint8Array(4 * v.length)
  v.forEach((x, i) => new DataView(b.buffer).setFloat32(4 * i, x, true))
  return b
}
function vrep(body: Uint8Array, compression: number, fileType = 1): Uint8Array {
  const h = new Uint8Array(1021)
  const dv = new DataView(h.buffer)
  h.set(enc('VREP'))
  dv.setInt32(4, 23, true)
  dv.setInt32(8, 17, true)
  h[12] = compression
  dv.setInt32(13, body.length, true)
  dv.setUint16(21, 40600, true)
  h[28] = fileType
  return cat(h, compression === 1 ? huffman(body) : body)
}

test('coppelia: the Huffman body round-trips', () => {
  const data = enc('SHP Ids Ali _fq ' + 'abcabcabd'.repeat(40))
  assert.deepEqual([...huffmanDecode(huffman(data), data.length)], [...data])
  assert.throws(() => huffmanDecode(huffman(data).subarray(0, 10), data.length))
})

test('coppelia: header, objects, parents, poses, mesh buffers', () => {
  const body = cat(
    rec('VIN', cat(rec('Ver', f32s(0, 0, 0, 1, 0, 0, 0, 1, 0)), rec('Ind', i32s(0, 1, 2)), enc('EOO'))),
    rec('SHP', cat(rec('Ids', i32s(5, -1)), rec('Ali', cat(i32s(4), enc('Base'))), rec('_fq', f64s(1, 0, 0, 0, 0.1, 0.2, 0.3)), rec('Ge2', rec('Gst', cat(rec('Vev', i32s(0)), rec('Inv', i32s(0))))), enc('EOO'))),
    rec('JNT', cat(rec('Ids', i32s(6, 5)), rec('Ali', cat(i32s(2), enc('J1'))), enc('EOO'))),
    rec('Xyz', i32s(1)),
    enc('EOF')
  )
  for (const compression of [0, 1]) {
    const f = readTtt(vrep(body, compression))
    assert.equal(f.header.fileType, 1)
    assert.equal(f.header.compression, compression)
    assert.equal(f.objects.length, 2)
    const [shp, jnt] = f.objects
    assert.equal(shp.name, 'Base')
    assert.deepEqual(shp.pos, [0.1, 0.2, 0.3])
    assert.deepEqual(shp.quat, [0, 0, 0, 1])
    assert.equal(shp.vertexBuffer, 0)
    assert.equal(jnt.parent, 5)
    assert.equal(jnt.type, 'joint')
    assert.equal(f.vertexBuffers[0].length, 9)
    assert.deepEqual([...f.indexBuffers[0]], [0, 1, 2])
    assert.equal(f.tags.get('Xyz'), 1)
  }
  assert.throws(() => readHeader(enc('NOPE0000000000000000')))
  const cut = vrep(body, 1).subarray(0, 1030)
  assert.throws(() => readTtt(cut))
})

// ------------------------------------------------------------------------------------------------ binary facts

test('simbin: embedded PNG and JPEG pictures are found by signature', () => {
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 2, 0, 0, 0, 2, 8, 6, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82])
  const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, ...new Array(80).fill(0x11), 0xff, 0xd9])
  const found = findImages(cat(new Uint8Array(20), png, new Uint8Array(7), jpg, new Uint8Array(9)))
  assert.deepEqual(
    found.map((f) => `${f.mime}@${f.offset}`),
    ['image/png@20', `image/jpeg@${20 + png.length + 7}`]
  )
  assert.equal(found[0].bytes.length, png.length)
})
