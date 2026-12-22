// Writes the simulation and dynamics fixtures: MuJoCo MJCF, Simulink .slx/.mdl, Adams .adm, Webots
// .wbt/.proto, Protocol Buffers .proto, CoppeliaSim .ttt/.ttm, and stubs for the formats without a
// published layout (RecurDyn .rdyn, Adams binary .bin, Source-engine .mdl). Fixtures go to samples/
// (the harness opens every top-level file); the files they reference go to samples/sim/.
// Everything is authored here, synthetic and deterministic (no real models, people or organisations).
//
//   node tools/make-sim-samples.mjs
//
// Stubs, and what they match:
//  - sample-scene.ttt / sample-gripper.ttm: CoppeliaSim's layout as read by plugin/editor/renderers/sim/coppelia.ts
//    (after the open-source coppeliaSimLib): the 1021-byte "VREP" header, then the record body (3-letter tag +
//    int32 size), Huffman-coded in the Basic Compression Library layout (.ttt) or stored (.ttm). The object
//    records hold only the sub-records the reader uses (Ids, Ali, _fq, Ge2/Gst → Vev/Inv); CoppeliaSim itself
//    writes many more, so these files are not loadable by CoppeliaSim.
//  - damaged.ttt: a valid header with a cut-off compressed body (the preview falls back to file facts).
//  - sample-recurdyn.rdyn: RecurDyn's layout is not published. The stub only carries what the preview looks
//    for in any binary: version strings, an embedded PNG preview, and a zlib stream. Not a RecurDyn model.
//  - sample-adams-results.bin: Adams binary files (.bin) have no published layout either; the stub carries
//    "Adams View" strings (what the field menu's detector keys on) and a zlib stream.
//  - sample-source-engine.mdl: the "IDST" header of a Source-engine studio model (magic, int32 version 48,
//    int32 checksum, char[64] name, int32 length): what the .mdl field menu tells apart from Simulink.
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { crc32, deflateSync } from 'node:zlib'
import { strToU8, zipSync } from 'fflate'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const OUT = join(ROOT, 'samples')
let total = 0
const out = (name, data) => {
  const path = join(OUT, name)
  mkdirSync(dirname(path), { recursive: true })
  const buf = typeof data === 'string' ? Buffer.from(data, 'utf8') : Buffer.from(data)
  writeFileSync(path, buf)
  total += buf.length
  console.log(`${name.padEnd(44)} ${(buf.length / 1024).toFixed(1).padStart(8)} KB`)
}

// ------------------------------------------------------------------------------------------------ helpers

/** PNG (RGBA, 8 bit) from a pixel function. */
function png(w, h, px) {
  const raw = Buffer.alloc((w * 4 + 1) * h)
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0
    for (let x = 0; x < w; x++) {
      const [r, g, b, a = 255] = px(x, y)
      raw.set([r, g, b, a], y * (w * 4 + 1) + 1 + x * 4)
    }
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
  ihdr.set([8, 6, 0, 0, 0], 8)
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}

/** A small "block diagram" picture (thumbnails). */
function diagramPicture(w, h, bg = [250, 250, 250]) {
  const boxes = [
    [0.08, 0.4, 0.22, 0.6],
    [0.36, 0.35, 0.56, 0.65],
    [0.7, 0.4, 0.9, 0.6]
  ]
  return png(w, h, (x, y) => {
    const u = x / w
    const v = y / h
    for (const [l, t, r, b] of boxes) {
      const edge = Math.min(Math.abs(u - l), Math.abs(u - r)) * w < 1.5 || Math.min(Math.abs(v - t), Math.abs(v - b)) * h < 1.5
      if (u >= l && u <= r && v >= t && v <= b) return edge ? [40, 60, 90] : [220, 232, 245]
    }
    if (Math.abs(v - 0.5) * h < 1 && u > 0.22 && u < 0.7) return [40, 60, 90]
    return bg
  })
}

/** Binary STL of a tapered block (a gripper finger), millimetres → metres scale in the MJCF. */
function fingerStl() {
  const v = [
    [-0.01, -0.006, 0], [0.01, -0.006, 0], [0.01, 0.006, 0], [-0.01, 0.006, 0],
    [-0.004, -0.004, 0.06], [0.004, -0.004, 0.06], [0.004, 0.004, 0.06], [-0.004, 0.004, 0.06]
  ]
  const f = [
    [0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4],
    [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]
  ]
  const buf = Buffer.alloc(84 + 50 * f.length)
  buf.write('synthetic finger', 0, 'latin1')
  buf.writeUInt32LE(f.length, 80)
  f.forEach((t, i) => {
    const o = 84 + 50 * i
    const [a, b, c] = t.map((k) => v[k])
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
    const w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]]
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]
    const l = Math.hypot(...n) || 1
    ;[n[0] / l, n[1] / l, n[2] / l, ...a, ...b, ...c].forEach((x, k) => buf.writeFloatLE(x, o + 4 * k))
  })
  return buf
}

// ------------------------------------------------------------------------------------------------ MuJoCo

const MJCF_ARM = `<!-- Synthetic MuJoCo model: a two-finger arm on a turntable, a free box, a pendulum. -->
<mujoco model="sample_arm">
  <compiler angle="degree" meshdir="sim/meshes" autolimits="true"/>
  <option timestep="0.002" gravity="0 0 -9.81" integrator="implicitfast"/>
  <size memory="2M"/>

  <default>
    <joint damping="0.5" armature="0.01"/>
    <geom contype="1" conaffinity="1" friction="1 0.005 0.0001" rgba="0.7 0.7 0.75 1"/>
    <default class="link">
      <geom type="capsule" size="0.035" material="metal"/>
    </default>
    <default class="finger">
      <joint type="slide" range="0 0.04"/>
      <geom type="mesh" mesh="finger" material="rubber"/>
    </default>
    <default class="collision">
      <geom group="3" rgba="0.2 0.8 0.2 0.4"/>
    </default>
  </default>

  <asset>
    <texture name="grid" type="2d" builtin="checker" rgb1="0.2 0.25 0.3" rgb2="0.3 0.35 0.4" width="256" height="256" mark="edge" markrgb="0.6 0.6 0.6"/>
    <texture name="sky" type="skybox" builtin="gradient" rgb1="0.4 0.6 0.8" rgb2="0 0 0" width="128" height="128"/>
    <material name="floor" texture="grid" texrepeat="4 4" reflectance="0.1"/>
    <material name="metal" rgba="0.75 0.77 0.8 1" specular="0.6"/>
    <material name="accent" rgba="0.95 0.55 0.15 1"/>
    <material name="rubber" rgba="0.15 0.15 0.17 1"/>
    <mesh name="finger" file="finger.stl"/>
  </asset>

  <worldbody>
    <light name="sun" pos="0 0 3" dir="0 0 -1" directional="true"/>
    <light name="spot" pos="1 -1 2" dir="-1 1 -2" cutoff="40"/>
    <camera name="overview" pos="1.6 -1.6 1.2" xyaxes="0.707 0.707 0 -0.35 0.35 0.87"/>
    <geom name="floor" type="plane" size="2 2 0.05" material="floor"/>

    <body name="base" pos="0 0 0.05">
      <geom name="base_plate" type="cylinder" size="0.12 0.05" material="accent"/>
      <body name="turntable" pos="0 0 0.06">
        <joint name="yaw" type="hinge" axis="0 0 1" range="-170 170"/>
        <geom type="cylinder" size="0.08 0.02"/>
        <body name="upper_arm" pos="0 0 0.02" childclass="link">
          <joint name="shoulder" type="hinge" axis="0 1 0" range="-90 90"/>
          <geom fromto="0 0 0 0 0 0.35"/>
          <geom class="collision" type="capsule" fromto="0 0 0 0 0 0.35" size="0.045"/>
          <site name="elbow_site" pos="0 0 0.35" size="0.02" rgba="1 0 0 1"/>
          <body name="forearm" pos="0 0 0.35" euler="0 30 0">
            <joint name="elbow" type="hinge" axis="0 1 0" range="-135 135"/>
            <geom fromto="0 0 0 0 0 0.3" size="0.03"/>
            <body name="wrist" pos="0 0 0.3" quat="0.924 0 0 0.383">
              <joint name="wrist_roll" type="hinge" axis="0 0 1"/>
              <geom type="box" size="0.04 0.06 0.02" material="accent"/>
              <camera name="wrist_cam" pos="0.05 0 0.02" zaxis="1 0 0" fovy="60"/>
              <body name="left_finger" pos="0 0.02 0.02" childclass="finger">
                <joint name="left_slide" axis="0 1 0"/>
                <geom/>
              </body>
              <body name="right_finger" pos="0 -0.02 0.02" euler="0 0 180" childclass="finger">
                <joint name="right_slide" axis="0 1 0"/>
                <geom/>
              </body>
            </body>
          </body>
        </body>
      </body>
    </body>

    <body name="payload" pos="0.45 0.2 0.3">
      <freejoint name="payload_free"/>
      <geom type="box" size="0.04 0.04 0.04" rgba="0.2 0.5 0.9 1" mass="0.2"/>
    </body>

    <body name="pendulum_mount" pos="-0.5 0.4 0.8">
      <geom type="sphere" size="0.03" material="accent"/>
      <body name="bob">
        <joint name="swing" type="ball"/>
        <geom type="capsule" fromto="0 0 0 0 0 -0.4" size="0.012"/>
        <geom type="ellipsoid" pos="0 0 -0.42" size="0.05 0.05 0.035" rgba="0.8 0.2 0.3 1"/>
      </body>
    </body>
  </worldbody>

  <tendon>
    <fixed name="grip">
      <joint joint="left_slide" coef="1"/>
      <joint joint="right_slide" coef="1"/>
    </fixed>
  </tendon>

  <equality>
    <joint name="fingers_equal" joint1="left_slide" joint2="right_slide"/>
  </equality>

  <contact>
    <exclude body1="base" body2="turntable"/>
  </contact>

  <actuator>
    <motor name="yaw_motor" joint="yaw" gear="50" ctrlrange="-1 1"/>
    <position name="shoulder_pos" joint="shoulder" kp="200" ctrlrange="-1.5 1.5"/>
    <position name="elbow_pos" joint="elbow" kp="150" ctrlrange="-2.3 2.3"/>
    <velocity name="wrist_vel" joint="wrist_roll" kv="5"/>
    <general name="gripper" tendon="grip" gainprm="80" ctrlrange="0 0.08"/>
  </actuator>

  <sensor>
    <jointpos name="yaw_pos" joint="yaw"/>
    <jointvel name="elbow_vel" joint="elbow"/>
    <framepos name="elbow_xyz" objtype="site" objname="elbow_site"/>
    <touch name="elbow_touch" site="elbow_site"/>
  </sensor>

  <keyframe>
    <key name="home" qpos="0 0 0 0 0 0 0.45 0.2 0.3 1 0 0 0 1 0 0 0"/>
    <key name="reach" qpos="0.8 0.6 -1.1 0.4 0.03 0.03 0.45 0.2 0.04 1 0 0 0 0.966 0.259 0 0"/>
  </keyframe>
</mujoco>
`

// An .xml MJCF with an include (the include sits in samples/sim/ and loads once the folder is given).
const MJCF_XML = `<?xml version="1.0" encoding="utf-8"?>
<mujoco model="cart_pole">
  <compiler angle="radian" eulerseq="xyz"/>
  <option timestep="0.01"/>
  <include file="sim/mjcf_cart_assets.xml"/>
  <worldbody>
    <light pos="0 0 4" dir="0 0 -1"/>
    <geom name="ground" type="plane" size="3 1 0.1" material="ground"/>
    <geom name="rail" type="capsule" fromto="-1.5 0 1 1.5 0 1" size="0.02" material="rail"/>
    <body name="cart" pos="0 0 1">
      <joint name="slider" type="slide" axis="1 0 0" limited="true" range="-1.4 1.4"/>
      <geom name="cart" type="box" size="0.2 0.15 0.1" material="cart"/>
      <body name="pole" euler="0 0.15 0">
        <joint name="hinge" type="hinge" axis="0 1 0"/>
        <geom name="pole" type="capsule" fromto="0 0 0 0 0 0.9" size="0.025" material="pole"/>
      </body>
    </body>
  </worldbody>
  <actuator>
    <motor name="push" joint="slider" gear="10" ctrlrange="-1 1"/>
  </actuator>
  <keyframe>
    <key name="tilted" qpos="0.4 0.6"/>
  </keyframe>
</mujoco>
`
const MJCF_INCLUDE = `<mujocoinclude>
  <asset>
    <material name="ground" rgba="0.25 0.28 0.3 1"/>
    <material name="rail" rgba="0.6 0.6 0.6 1"/>
    <material name="cart" rgba="0.2 0.45 0.8 1"/>
    <material name="pole" rgba="0.9 0.6 0.2 1"/>
  </asset>
</mujocoinclude>
`

// A generic XML document: neither MJCF, URDF nor SDFormat (the searchable XML tree).
const GENERIC_XML = `<?xml version="1.0" encoding="utf-8"?>
<!-- A synthetic test-bench configuration: generic XML, shown as a collapsible tree. -->
<benchConfig version="2.1" xmlns:x="urn:example:bench">
  <station id="A1" kind="dynamometer">
    <channel name="torque" unit="N*m" rate="1000"/>
    <channel name="speed" unit="rpm" rate="1000"/>
    <limits><max channel="torque">250</max><max channel="speed">6000</max></limits>
  </station>
  <station id="B2" kind="shaker">
    <channel name="accel_x" unit="m/s^2" rate="5000"/>
    <channel name="accel_y" unit="m/s^2" rate="5000"/>
    <channel name="accel_z" unit="m/s^2" rate="5000"/>
    <profile type="sine-sweep" from="5" to="2000" octavesPerMinute="1"/>
  </station>
  <schedule>
    <run station="A1" start="08:00" duration="PT2H"/>
    <run station="B2" start="10:30" duration="PT45M"/>
    <x:note><![CDATA[Runs are placeholders <not real>.]]></x:note>
  </schedule>
</benchConfig>
`

// ------------------------------------------------------------------------------------------------ Simulink

const xmlEsc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const P = (name, value) => `      <P Name="${name}">${xmlEsc(value)}</P>`
const block = (type, name, sid, pos, params = {}, inner = '') =>
  `    <Block BlockType="${type}" Name="${xmlEsc(name)}" SID="${sid}">\n${P('Position', pos)}\n${Object.entries(params)
    .map(([k, v]) => P(k, v))
    .join('\n')}${inner ? '\n' + inner : ''}\n    </Block>`
const line = (src, dst, extra = {}, branches = '') =>
  `    <Line>\n${Object.entries({ Src: src, ...(dst ? { Dst: dst } : {}), ...extra })
    .map(([k, v]) => P(k, v))
    .join('\n')}${branches ? '\n' + branches : ''}\n    </Line>`
const branch = (dst, points) => `      <Branch>\n  ${P('Points', points)}\n  ${P('Dst', dst)}\n      </Branch>`
const system = (body) => `<?xml version="1.0" encoding="utf-8"?>\n<System>\n${body}\n</System>\n`

const SL_ROOT = system(
  [
    block('Step', 'Setpoint', 1, '[40, 98, 70, 132]', { Time: '1', After: '1' }),
    block('Sum', 'Error', 2, '[120, 105, 140, 125]', { IconShape: 'round', Inputs: '|+-', Ports: '[2, 1]' }),
    block('SubSystem', 'Controller', 3, '[185, 90, 285, 140]', { Ports: '[1, 1]' }, '      <System Ref="system_3"/>'),
    block('TransferFcn', 'Plant', 4, '[335, 92, 435, 138]', { Numerator: '[1]', Denominator: '[0.5 1.5 1]' }),
    block('Scope', 'Response', 5, '[500, 99, 530, 131]', { NumInputPorts: '1' }),
    block('SubSystem', 'Mode Logic', 6, '[185, 200, 285, 250]', { Ports: '[1, 1]', SFBlockType: 'Chart' }, '      <System Ref="system_6"/>'),
    block('Display', 'Mode', 7, '[335, 210, 405, 240]'),
    block('Saturate', 'Limiter', 8, '[300, 300, 330, 330]', { UpperLimit: '10', LowerLimit: '-10', Orientation: 'left' })
  ].join('\n') +
    '\n' +
    [
      line('1#out:1', '2#in:1'),
      line('2#out:1', '3#in:1'),
      line('3#out:1', '4#in:1'),
      line('4#out:1', null, { Points: '[25, 0]' }, [branch('5#in:1', '[0, 0]'), branch('2#in:2', '[0, 70; -320, 0; 0, -55]'), branch('6#in:1', '[0, 150; -300, 0; 0, -40]')].join('\n')),
      line('6#out:1', '7#in:1')
    ].join('\n')
)
const SL_CONTROLLER = system(
  [
    block('Inport', 'e', 9, '[20, 98, 50, 112]'),
    block('Gain', 'Kp', 10, '[110, 40, 150, 70]', { Gain: '2.4' }),
    block('Gain', 'Ki', 11, '[110, 90, 150, 120]', { Gain: '0.8' }),
    block('Integrator', 'Integral', 12, '[190, 90, 220, 120]', { InitialCondition: '0' }),
    block('Derivative', 'Rate', 13, '[110, 145, 150, 175]'),
    block('Gain', 'Kd', 14, '[190, 145, 230, 175]', { Gain: '0.05' }),
    block('Sum', 'Combine', 15, '[280, 95, 300, 115]', { Inputs: '+++', Ports: '[3, 1]' }),
    block('Outport', 'u', 16, '[350, 98, 380, 112]')
  ].join('\n') +
    '\n' +
    [
      line('9#out:1', null, { Points: '[20, 0]' }, [branch('10#in:1', '[0, -50]'), branch('11#in:1', '[0, 0]'), branch('13#in:1', '[0, 55]')].join('\n')),
      line('10#out:1', '15#in:1'),
      line('11#out:1', '12#in:1'),
      line('12#out:1', '15#in:2'),
      line('13#out:1', '14#in:1'),
      line('14#out:1', '15#in:3'),
      line('15#out:1', '16#in:1')
    ].join('\n')
)
const SL_CHART_SYS = system(
  [
    block('Inport', 'y', 17, '[20, 98, 50, 112]'),
    block('S-Function', ' SFunction ', 18, '[180, 95, 230, 135]', { FunctionName: 'sf_sfun', Ports: '[1, 1]' }),
    block('Outport', 'mode', 19, '[300, 98, 330, 112]')
  ].join('\n') +
    '\n' +
    [line('17#out:1', '18#in:1'), line('18#out:1', '19#in:1')].join('\n')
)
const SL_BLOCKDIAGRAM = `<?xml version="1.0" encoding="utf-8"?>
<ModelInformation Version="1.0">
  <Model Name="sample_loop">
    <P Name="Version">10.7</P>
    <P Name="SavedCharacterEncoding">UTF-8</P>
    <System Ref="system_root"/>
  </Model>
</ModelInformation>
`
const SL_CONFIG = `<?xml version="1.0" encoding="utf-8"?>
<ConfigSet>
  <Object ClassName="Simulink.ConfigSet">
    <Object ClassName="Simulink.SolverCC">
      <P Name="StartTime">0.0</P>
      <P Name="StopTime">20</P>
      <P Name="SolverType">Variable-step</P>
      <P Name="Solver">ode45</P>
      <P Name="RelTol">1e-3</P>
      <P Name="MaxStep">auto</P>
    </Object>
  </Object>
</ConfigSet>
`
const SL_CHART = `<?xml version="1.0" encoding="utf-8"?>
<chart id="6">
  <P Name="name">Mode Logic</P>
  <P Name="chartType">Chart</P>
  <Children>
    <state SSID="2"><P Name="labelString">Idle
entry: mode = 0;</P></state>
    <state SSID="3"><P Name="labelString">Tracking
entry: mode = 1;</P></state>
    <state SSID="4"><P Name="labelString">Saturated</P></state>
    <transition SSID="5"><P Name="labelString">[y &gt; 0.1]</P></transition>
    <transition SSID="6"><P Name="labelString">[abs(y) &gt; 9]</P></transition>
    <transition SSID="7"><P Name="labelString">[abs(y) &lt; 8]</P></transition>
    <data SSID="8" name="y"><P Name="scope">INPUT_DATA</P></data>
    <data SSID="9" name="mode"><P Name="scope">OUTPUT_DATA</P></data>
  </Children>
</chart>
`
const SL_CORE = `<?xml version="1.0" encoding="UTF-8" standalone="no"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <cp:category>model</cp:category>
  <dcterms:modified xsi:type="dcterms:W3CDTF">2026-01-15T09:30:00Z</dcterms:modified>
  <cp:version>R2025a</cp:version>
</cp:coreProperties>
`
const SL_MWCORE = `<?xml version="1.0" encoding="UTF-8" standalone="no"?>
<mwcoreProperties xmlns="http://schemas.mathworks.com/package/2012/coreProperties">
  <contentType>application/vnd.mathworks.simulink.model</contentType>
  <matlabRelease>R2025a</matlabRelease>
</mwcoreProperties>
`
const SL_CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="png" ContentType="image/png"/>
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
</Types>
`
const SL_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Target="simulink/blockdiagram.xml" Type="http://schemas.mathworks.com/simulink/2010/relationships/blockDiagram"/>
  <Relationship Id="rId2" Target="metadata/coreProperties.xml" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties"/>
  <Relationship Id="rId3" Target="metadata/thumbnail.png" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/thumbnail"/>
</Relationships>
`
const slThumb = diagramPicture(160, 96)
const slParts = {
  '[Content_Types].xml': SL_CONTENT_TYPES,
  '_rels/.rels': SL_RELS,
  'metadata/coreProperties.xml': SL_CORE,
  'metadata/mwcoreProperties.xml': SL_MWCORE,
  'metadata/thumbnail.png': slThumb,
  'simulink/blockdiagram.xml': SL_BLOCKDIAGRAM,
  'simulink/configSet0.xml': SL_CONFIG,
  'simulink/systems/system_root.xml': SL_ROOT,
  'simulink/systems/system_3.xml': SL_CONTROLLER,
  'simulink/systems/system_6.xml': SL_CHART_SYS,
  'simulink/stateflow/chart_6.xml': SL_CHART
}
const zipOf = (parts) => zipSync(Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, [typeof v === 'string' ? strToU8(v) : new Uint8Array(v), { mtime: new Date('2026-01-15T09:30:00Z') }]])))

// The same model as a "text package" .mdl (R2023b+ can save .mdl this way): parts between markers.
function textPackage(parts) {
  let s = '__MWOPC_PACKAGE_BEGIN__\n'
  for (const [name, v] of Object.entries(parts)) {
    if (typeof v === 'string') s += `__MWOPC_PART_BEGIN__ /${name}\n${v}\n`
    else s += `__MWOPC_PART_BEGIN__ /${name} BASE64\n${Buffer.from(v).toString('base64').replace(/.{76}/g, '$&\n')}\n`
  }
  return s + '__MWOPC_PACKAGE_END__\n'
}

// Classic text .mdl (sections in braces).
const MDL_CLASSIC = `# Synthetic Simulink model: a mass-spring-damper with a parameter subsystem
Model {
  Name			  "spring_mass"
  Version		  9.3
  SavedCharacterEncoding  "UTF-8"
  Array {
    Type		    "Handle"
    Dimension		    1
    Simulink.ConfigSet {
      $ObjectID		      1
      Name		      "Configuration"
      Array {
	Type			"Handle"
	Dimension		1
	Simulink.SolverCC {
	  $ObjectID		  2
	  StartTime		  "0.0"
	  StopTime		  "15"
	  SolverType		  "Fixed-step"
	  Solver		  "ode4"
	  FixedStep		  "0.001"
	}
      }
    }
  }
  BlockDefaults {
    ForegroundColor	    "black"
  }
  System {
    Name		    "spring_mass"
    Location		    [100, 100, 900, 520]
    Block {
      BlockType		      Step
      Name		      "Force"
      SID		      "1"
      Position		      [30, 83, 60, 117]
      Time		      "0.5"
    }
    Block {
      BlockType		      Sum
      Name		      "Net force"
      SID		      "2"
      Ports		      [3, 1]
      Position		      [110, 80, 130, 120]
      Inputs		      "+--"
    }
    Block {
      BlockType		      Gain
      Name		      "1/m"
      SID		      "3"
      Position		      [165, 85, 205, 115]
      Gain		      "1/2.0"
    }
    Block {
      BlockType		      Integrator
      Name		      "v"
      SID		      "4"
      Position		      [245, 85, 275, 115]
    }
    Block {
      BlockType		      Integrator
      Name		      "x"
      SID		      "5"
      Position		      [330, 85, 360, 115]
    }
    Block {
      BlockType		      SubSystem
      Name		      "Spring and damper"
      SID		      "6"
      Ports		      [2, 2]
      Position		      [230, 170, 330, 230]
      Orientation	      "left"
      System {
	Name			"Spring and damper"
	Block {
	  BlockType		  Inport
	  Name			  "x"
	  SID			  "7"
	  Position		  [25, 43, 55, 57]
	}
	Block {
	  BlockType		  Inport
	  Name			  "v"
	  SID			  "8"
	  Position		  [25, 113, 55, 127]
	  Port			  "2"
	}
	Block {
	  BlockType		  Gain
	  Name			  "k"
	  SID			  "9"
	  Position		  [100, 35, 140, 65]
	  Gain			  "40"
	}
	Block {
	  BlockType		  Gain
	  Name			  "c"
	  SID			  "10"
	  Position		  [100, 105, 140, 135]
	  Gain			  "1.2"
	}
	Block {
	  BlockType		  Outport
	  Name			  "Fk"
	  SID			  "11"
	  Position		  [200, 43, 230, 57]
	}
	Block {
	  BlockType		  Outport
	  Name			  "Fc"
	  SID			  "12"
	  Position		  [200, 113, 230, 127]
	  Port			  "2"
	}
	Line {
	  SrcBlock		  "x"
	  SrcPort		  1
	  DstBlock		  "k"
	  DstPort		  1
	}
	Line {
	  SrcBlock		  "v"
	  SrcPort		  1
	  DstBlock		  "c"
	  DstPort		  1
	}
	Line {
	  SrcBlock		  "k"
	  SrcPort		  1
	  DstBlock		  "Fk"
	  DstPort		  1
	}
	Line {
	  SrcBlock		  "c"
	  SrcPort		  1
	  DstBlock		  "Fc"
	  DstPort		  1
	}
      }
    }
    Block {
      BlockType		      Scope
      Name		      "Position"
      SID		      "13"
      Position		      [420, 84, 450, 116]
    }
    Line {
      SrcBlock		      "Force"
      SrcPort		      1
      DstBlock		      "Net force"
      DstPort		      1
    }
    Line {
      SrcBlock		      "Net force"
      SrcPort		      1
      DstBlock		      "1/m"
      DstPort		      1
    }
    Line {
      SrcBlock		      "1/m"
      SrcPort		      1
      DstBlock		      "v"
      DstPort		      1
    }
    Line {
      SrcBlock		      "v"
      SrcPort		      1
      Points		      [15, 0]
      Branch {
	DstBlock		"x"
	DstPort			1
      }
      Branch {
	Points			[0, 105]
	DstBlock		"Spring and damper"
	DstPort			2
      }
    }
    Line {
      SrcBlock		      "x"
      SrcPort		      1
      Points		      [25, 0]
      Branch {
	DstBlock		"Position"
	DstPort			1
      }
      Branch {
	Points			[0, 85]
	DstBlock		"Spring and damper"
	DstPort			1
      }
    }
    Line {
      SrcBlock		      "Spring and damper"
      SrcPort		      1
      Points		      [-115, 0; 0, -100]
      DstBlock		      "Net force"
      DstPort		      2
    }
    Line {
      SrcBlock		      "Spring and damper"
      SrcPort		      2
      Points		      [-125, 0; 0, -100]
      DstBlock		      "Net force"
      DstPort		      3
    }
  }
}
`

// Source-engine studio model header ("IDST"): the other common .mdl.
function sourceEngineMdl() {
  const b = Buffer.alloc(408 + 64)
  b.write('IDST', 0, 'latin1')
  b.writeInt32LE(48, 4) // version
  b.writeInt32LE(0x2a5c11d3, 8) // checksum
  b.write('models/props/sample_crate.mdl', 12, 'latin1') // char[64] name
  b.writeInt32LE(b.length, 76) // file length
  // eye position, illumination position, hull min/max (floats)
  ;[0, 0, 32, 0, 0, 16, -16, -16, 0, 16, 16, 32].forEach((x, i) => b.writeFloatLE(x, 80 + 4 * i))
  return b
}

// ------------------------------------------------------------------------------------------------ Adams

const ADM = `ADAMS/View model: double pendulum with a sliding base (synthetic sample)
!
!-------------------------------- SYSTEM UNITS ---------------------------------
!
UNITS/
, FORCE = NEWTON
, MASS = KILOGRAM
, LENGTH = MILLIMETER
, TIME = SECOND
!
ACCGRAV/
, KGRAV = -9806.65
!
!----------------------------------- PARTS -------------------------------------
!
!                            adams_view_name='ground'
PART/1
, GROUND
!
!                            adams_view_name='MARKER_1'
MARKER/1
, PART = 1
!                            adams_view_name='rail_start'
MARKER/2
, PART = 1
, QP = -400, 0, 600
, REULER = 90D, 90D, 0D
!                            adams_view_name='rail_end'
MARKER/3
, PART = 1
, QP = 400, 0, 600
!
!                            adams_view_name='carriage'
PART/2
, MASS = 2.5
, CM = 20
, IP = 4000, 4000, 4000
!
MARKER/20
, PART = 2
, QP = 0, 0, 600
!                            adams_view_name='slide_j'
MARKER/21
, PART = 2
, QP = 0, 0, 600
, REULER = 90D, 90D, 0D
!                            adams_view_name='hinge_top'
MARKER/22
, PART = 2
, QP = 0, -40, 600
, REULER = 0D, 90D, 0D
!                            adams_view_name='carriage_box'
MARKER/23
, PART = 2
, QP = -60, -30, 570
!
!                            adams_view_name='upper_link'
PART/3
, MASS = 1.2
, CM = 30
, IP = 9000, 9000, 300
!
MARKER/30
, PART = 3
, QP = 0, -40, 450
!                            adams_view_name='hinge_top_i'
MARKER/31
, PART = 3
, QP = 0, -40, 600
, REULER = 0D, 90D, 0D
!                            adams_view_name='upper_cyl'
MARKER/32
, PART = 3
, QP = 0, -40, 600
, REULER = 0D, 180D, 0D
!                            adams_view_name='hinge_mid'
MARKER/33
, PART = 3
, QP = 0, -50, 300
, REULER = 0D, 90D, 0D
!
!                            adams_view_name='lower_link'
PART/4
, MASS = 0.8
, CM = 40
, IP = 4000, 4000, 200
, QG = 0, 0, 0
!
MARKER/40
, PART = 4
, QP = 0, -50, 175
!                            adams_view_name='hinge_mid_j'
MARKER/41
, PART = 4
, QP = 0, -50, 300
, REULER = 0D, 90D, 0D
!                            adams_view_name='lower_cyl'
MARKER/42
, PART = 4
, QP = 0, -50, 300
, REULER = 0D, 180D, 0D
!                            adams_view_name='bob'
MARKER/43
, PART = 4
, QP = 0, -50, 50
!
!------------------------------ GRAPHICS -------------------------------------
!
!                            adams_view_name='rail'
GRAPHICS/1
, CYLINDER
, CM = 2
, LENGTH = 800
, RADIUS = 8
!                            adams_view_name='carriage_shape'
GRAPHICS/2
, BOX
, CORNER = 23
, X = 120
, Y = 60
, Z = 60
!                            adams_view_name='upper_shape'
GRAPHICS/3
, CYLINDER
, CM = 32
, LENGTH = 300
, RADIUS = 12
!                            adams_view_name='lower_shape'
GRAPHICS/4
, FRUSTUM
, CM = 42
, LENGTH = 250
, TOP = 6
, BOTTOM = 10
!                            adams_view_name='bob_shape'
GRAPHICS/5
, ELLIPSOID
, CM = 43
, XSCALE = 60
, YSCALE = 60
, ZSCALE = 60
!
!------------------------------- CONSTRAINTS ------------------------------------
!
!                            adams_view_name='slide'
JOINT/1
, TRANSLATIONAL
, I = 21
, J = 2
!                            adams_view_name='shoulder'
JOINT/2
, REVOLUTE
, I = 31
, J = 22
!                            adams_view_name='elbow'
JOINT/3
, REVOLUTE
, I = 41
, J = 33
!
!                            adams_view_name='drive'
MOTION/1
, JOINT = 1
, TRANSLATIONAL
, FUNCTION = 150*SIN(2*PI*0.5*TIME)
!
!------------------------------- FORCES -----------------------------------------
!
!                            adams_view_name='elbow_damper'
SFORCE/1
, ROTATION
, I = 41
, J = 33
, FUNCTION = -50*WZ(41,33)
!
!------------------------------- OUTPUT -----------------------------------------
!
!                            adams_view_name='bob_motion'
REQUEST/1
, DISPLACEMENT
, I = 43
, J = 1
!
OUTPUT/
, REQSAVE
, GRSAVE
!
RESULTS/
, XRF
!
END
`

// ------------------------------------------------------------------------------------------------ Webots

const WBT = `#VRML_SIM R2023b utf8
# Synthetic Webots world: a two-wheeled robot with an arm (a local PROTO), a lift on a slider, sensors,
# DEF/USE, an indexed face set, an elevation grid and a web PROTO (shown as a placeholder).

EXTERNPROTO "sim/protos/SampleGripperArm.proto"
EXTERNPROTO "webots://projects/objects/floors/protos/RectangleArena.proto"

WorldInfo {
  info [
    "Synthetic sample world"
  ]
  basicTimeStep 16
  coordinateSystem "ENU"
}
Viewpoint {
  orientation -0.25 0.2 0.95 1.9
  position 1.4 -1.6 1.2
}
DirectionalLight {
  direction -0.4 0.3 -1
  color 1 0.98 0.9
}
RectangleArena {
  floorSize 3 3
}
DEF RAMP Solid {
  translation 0.9 0.6 0
  name "ramp"
  children [
    Shape {
      appearance PBRAppearance {
        baseColor 0.55 0.5 0.45
        roughness 1
      }
      geometry IndexedFaceSet {
        coord Coordinate {
          point [ 0 0 0, 0.4 0 0, 0.4 0.3 0, 0 0.3 0, 0 0 0.15, 0 0.3 0.15 ]
        }
        coordIndex [ 0 1 2 3 -1, 0 4 1 -1, 3 2 5 -1, 0 3 5 4 -1, 1 4 5 2 -1 ]
      }
    }
  ]
  boundingObject Box { size 0.4 0.3 0.15 }
}
Solid {
  translation -0.8 0.8 0
  name "hills"
  children [
    Shape {
      appearance PBRAppearance {
        baseColor 0.35 0.55 0.3
        roughness 1
      }
      geometry ElevationGrid {
        xDimension 5
        yDimension 5
        xSpacing 0.15
        ySpacing 0.15
        height [ 0 0 0 0 0, 0 0.05 0.08 0.05 0, 0 0.08 0.14 0.08 0, 0 0.05 0.08 0.05 0, 0 0 0 0 0 ]
      }
    }
  ]
}
DEF ROVER Robot {
  translation 0 0 0.06
  name "rover"
  controller "<generic>"
  children [
    DEF BODY Pose {
      translation 0 0 0.03
      children [
        Shape {
          appearance DEF BLUE PBRAppearance {
            baseColor 0.2 0.4 0.85
            roughness 0.5
            metalness 0
          }
          geometry Box {
            size 0.3 0.2 0.08
          }
        }
      ]
    }
    HingeJoint {
      jointParameters HingeJointParameters {
        axis 0 1 0
        anchor 0 0.12 0
      }
      device [
        RotationalMotor {
          name "left wheel motor"
          maxVelocity 12
        }
        PositionSensor {
          name "left wheel sensor"
        }
      ]
      endPoint Solid {
        translation 0 0.12 0
        rotation 1 0 0 1.5708
        children [
          DEF WHEEL Shape {
            appearance PBRAppearance {
              baseColor 0.1 0.1 0.1
              roughness 1
            }
            geometry Cylinder {
              height 0.03
              radius 0.06
            }
          }
        ]
        name "left wheel"
        boundingObject USE WHEEL
        physics Physics {
        }
      }
    }
    HingeJoint {
      jointParameters HingeJointParameters {
        axis 0 1 0
        anchor 0 -0.12 0
      }
      device [
        RotationalMotor {
          name "right wheel motor"
          maxVelocity 12
        }
      ]
      endPoint Solid {
        translation 0 -0.12 0
        rotation 1 0 0 1.5708
        children [
          USE WHEEL
        ]
        name "right wheel"
        boundingObject USE WHEEL
        physics Physics {
        }
      }
    }
    SliderJoint {
      jointParameters JointParameters {
        position 0.04
        axis 0 0 1
      }
      device [
        LinearMotor {
          name "lift motor"
          minPosition 0
          maxPosition 0.12
        }
      ]
      endPoint Solid {
        translation -0.08 0 0.11
        children [
          Shape {
            appearance USE BLUE
            geometry Box {
              size 0.06 0.12 0.04
            }
          }
          SampleGripperArm {
            translation 0 0 0.02
            reach 0.22
            color 0.9 0.6 0.1
          }
        ]
        name "lift"
      }
    }
    DistanceSensor {
      translation 0.15 0.05 0.03
      rotation 0 0 1 0.3
      name "ds left"
    }
    DistanceSensor {
      translation 0.15 -0.05 0.03
      rotation 0 0 1 -0.3
      name "ds right"
    }
    Camera {
      translation 0.14 0 0.09
      name "front camera"
      width 160
      height 120
    }
    Lidar {
      translation 0 0 0.1
      name "lidar"
      horizontalResolution 256
      fieldOfView 6.28
      numberOfLayers 1
      maxRange 4
    }
    InertialUnit {
      name "imu"
    }
  ]
  boundingObject USE BODY
  physics Physics {
    density -1
    mass 2.5
  }
}
`
const ARM_PROTO = `#VRML_SIM R2023b utf8
# Synthetic PROTO: a two-joint gripper arm. The template block below is listed, never run.
# template language: javascript

PROTO SampleGripperArm [
  field SFVec3f    translation 0 0 0
  field SFRotation rotation    0 0 1 0
  field SFString   name        "gripper arm"
  field SFFloat    reach       0.2            # length of the upper segment
  field SFColor    color       0.8 0.8 0.8
  hiddenField SFFloat shoulderPosition 0.3
]
{
  %< const half = fields.reach.value / 2; >%
  Solid {
    translation IS translation
    rotation IS rotation
    name IS name
    children [
      Shape {
        appearance PBRAppearance {
          baseColor IS color
          roughness 0.4
        }
        geometry Cylinder {
          height 0.02
          radius 0.04
        }
      }
      HingeJoint {
        jointParameters HingeJointParameters {
          position IS shoulderPosition
          axis 0 1 0
          anchor 0 0 0.01
        }
        device [
          RotationalMotor {
            name "arm shoulder"
            minPosition -1.5
            maxPosition 1.5
          }
        ]
        endPoint Solid {
          translation 0 0 0.11
          children [
            Shape {
              appearance PBRAppearance {
                baseColor IS color
              }
              geometry Capsule {
                height 0.2
                radius 0.015
              }
            }
            HingeJoint {
              jointParameters HingeJointParameters {
                axis 0 1 0
                anchor 0 0 0.1
              }
              device [
                RotationalMotor {
                  name "arm wrist"
                  minPosition -2
                  maxPosition 2
                }
              ]
              endPoint Solid {
                translation 0 0 0.13
                children [
                  Shape {
                    appearance PBRAppearance {
                      baseColor 0.15 0.15 0.15
                    }
                    geometry Box {
                      size 0.03 0.06 0.05
                    }
                  }
                  TouchSensor {
                    name "grip touch"
                  }
                ]
                name "hand"
              }
            }
          ]
          name "segment"
        }
      }
    ]
  }
}
`
// A Y-up (NUE) world from before R2022a: Transform nodes, rotation about Y.
const WBT_NUE = `#VRML_SIM R2021b utf8
WorldInfo {
  title "Synthetic Y-up world"
}
Viewpoint {
  orientation -0.6 0.75 0.3 1.2
  position 1.2 1.1 1.4
}
PointLight {
  location 0 1.5 0
}
Solid {
  name "floor"
  children [
    Shape {
      appearance PBRAppearance { baseColor 0.6 0.6 0.6 roughness 1 }
      geometry Plane { size 2 2 }
    }
  ]
}
Robot {
  translation 0 0.1 0
  name "pendulum"
  children [
    Transform {
      translation 0 0.3 0
      children [
        Shape {
          appearance PBRAppearance { baseColor 0.8 0.3 0.3 }
          geometry Box { size 0.1 0.6 0.1 }
        }
      ]
    }
    HingeJoint {
      jointParameters HingeJointParameters {
        axis 0 0 1
        anchor 0 0.6 0
      }
      device [ RotationalMotor { name "swing" } ]
      endPoint Solid {
        translation 0.25 0.6 0
        children [
          Shape {
            appearance PBRAppearance { baseColor 0.3 0.5 0.9 }
            geometry Sphere { radius 0.06 }
          }
        ]
        name "bob"
      }
    }
  ]
}
`

// ------------------------------------------------------------------------------------------------ Protobuf

const PROTOBUF = `// Synthetic Protocol Buffers schema for a telemetry service.
syntax = "proto3";

package sample.telemetry.v1;

import "google/protobuf/timestamp.proto";

option java_multiple_files = true;
option go_package = "example.com/sample/telemetry/v1;telemetryv1";

// One joint reading.
message JointState {
  string name = 1;
  double position = 2;   // rad or m
  double velocity = 3;
  double effort = 4;
}

message RobotState {
  google.protobuf.Timestamp stamp = 1;
  repeated JointState joints = 2;
  map<string, double> scalars = 3;
  Mode mode = 4;
  oneof pose {
    Pose2D planar = 5;
    Pose3D spatial = 6;
  }
  reserved 7, 9 to 11;
  reserved "legacy_flags";

  enum Mode {
    MODE_UNSPECIFIED = 0;
    MODE_IDLE = 1;
    MODE_RUNNING = 2;
    MODE_FAULT = 3;
  }
}

message Pose2D {
  double x = 1;
  double y = 2;
  double theta = 3;
}

message Pose3D {
  repeated double position = 1 [packed = true];
  repeated double orientation = 2 [packed = true];
}

message StreamRequest {
  string robot = 1;
  uint32 rate_hz = 2;
}

service Telemetry {
  rpc GetState(StreamRequest) returns (RobotState);
  rpc Stream(StreamRequest) returns (stream RobotState);
}
`

// ------------------------------------------------------------------------------------------------ CoppeliaSim

/** BCL Huffman encoder (the layout plugin/editor/renderers/sim/coppelia.ts decodes): the tree written
 *  depth first (1 + 8 symbol bits for a leaf, 0 + child A + child B for a node), then each symbol's
 *  code (0 = A, 1 = B), MSB first. */
function huffmanEncode(data) {
  const freq = new Array(256).fill(0)
  for (const b of data) freq[b]++
  let nodes = freq.map((f, s) => ({ f, s })).filter((n) => n.f > 0)
  if (nodes.length === 1) nodes.push({ f: 0, s: (nodes[0].s + 1) & 255 })
  while (nodes.length > 1) {
    nodes.sort((a, b) => a.f - b.f || (a.s ?? 999) - (b.s ?? 999))
    const [a, b] = nodes.splice(0, 2)
    nodes.push({ f: a.f + b.f, a, b })
  }
  const codes = new Map()
  const bits = []
  const tree = (n, code) => {
    if (n.a) {
      bits.push(0)
      tree(n.a, code + '0')
      tree(n.b, code + '1')
    } else {
      bits.push(1)
      for (let i = 7; i >= 0; i--) bits.push((n.s >> i) & 1)
      codes.set(n.s, code)
    }
  }
  tree(nodes[0], '')
  for (const b of data) for (const c of codes.get(b)) bits.push(c === '1' ? 1 : 0)
  const outb = Buffer.alloc(Math.ceil(bits.length / 8))
  bits.forEach((v, i) => {
    if (v) outb[i >> 3] |= 0x80 >> (i & 7)
  })
  return outb
}

const rec = (tag, body) => {
  const h = Buffer.alloc(7)
  h.write(tag, 0, 'latin1')
  h.writeInt32LE(body.length, 3)
  return Buffer.concat([h, body])
}
const marker = (tag) => Buffer.from(tag, 'latin1')
const i32 = (...v) => {
  const b = Buffer.alloc(4 * v.length)
  v.forEach((x, i) => b.writeInt32LE(x, 4 * i))
  return b
}
const f32 = (v) => {
  const b = Buffer.alloc(4 * v.length)
  v.forEach((x, i) => b.writeFloatLE(x, 4 * i))
  return b
}
const f64 = (v) => {
  const b = Buffer.alloc(8 * v.length)
  v.forEach((x, i) => b.writeDoubleLE(x, 8 * i))
  return b
}
const str = (s) => {
  const t = Buffer.from(s, 'utf8')
  return Buffer.concat([i32(t.length), t])
}
/** Box mesh centred at the origin: vertices (float32 xyz) and triangle indices. */
function boxMesh(sx, sy, sz) {
  const v = []
  for (const z of [-sz / 2, sz / 2]) for (const [x, y] of [[-sx / 2, -sy / 2], [sx / 2, -sy / 2], [sx / 2, sy / 2], [-sx / 2, sy / 2]]) v.push(x, y, z)
  const i = [0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7]
  return { v, i }
}
function cylinderMesh(r, h, n = 24) {
  const v = [0, 0, -h / 2, 0, 0, h / 2]
  for (let k = 0; k < n; k++) {
    const a = (2 * Math.PI * k) / n
    v.push(r * Math.cos(a), r * Math.sin(a), -h / 2, r * Math.cos(a), r * Math.sin(a), h / 2)
  }
  const i = []
  for (let k = 0; k < n; k++) {
    const a = 2 + 2 * k
    const b = 2 + 2 * ((k + 1) % n)
    i.push(0, b, a, 1, a + 1, b + 1, a, b, b + 1, a, b + 1, a + 1)
  }
  return { v, i }
}
/** Quaternion [w, x, y, z] of a rotation about an axis. */
const quat = (axis, deg) => {
  const h = (deg * Math.PI) / 360
  const l = Math.hypot(...axis)
  return [Math.cos(h), ...axis.map((x) => (x / l) * Math.sin(h))]
}
function object(tag, handle, parent, name, pos, q = [1, 0, 0, 0], mesh = null) {
  const parts = [rec('Ids', i32(handle, parent)), rec('Ali', str(name)), rec('_fq', f64([...q, ...pos]))]
  if (mesh != null) parts.push(rec('Ge2', rec('Gst', Buffer.concat([rec('Vev', i32(mesh)), rec('Inv', i32(mesh)), marker('EOO')]))))
  parts.push(rec('Var', i32(0)), marker('EOO'))
  return rec(tag, Buffer.concat(parts))
}
/** The 128×128 thumbnail, nibble-packed (two pixels in three bytes; (0, 240, 0) is transparent). */
function packedThumb() {
  const out = Buffer.alloc(128 * 64 * 3)
  const px = (x, y) => {
    const cx = x - 64
    if (y > 100 && y < 110 && Math.abs(cx) < 50) return [8, 8, 9] // base
    if (Math.abs(cx) < 6 && y > 40 && y <= 100) return [14, 9, 2] // column
    if (y > 34 && y <= 42 && cx > -6 && cx < 40) return [14, 9, 2] // arm
    if ((cx - 40) ** 2 + (y - 38) ** 2 < 49) return [3, 5, 12] // joint
    return [0, 15, 0] // transparent
  }
  for (let i = 0; i < 128 * 64; i++) {
    const x = (2 * i) % 128
    const y = Math.floor((2 * i) / 128)
    const [a, b] = [px(x, y), px(x + 1, y)]
    out[3 * i] = a[0] | (a[1] << 4)
    out[3 * i + 1] = a[2] | (b[0] << 4)
    out[3 * i + 2] = b[1] | (b[2] << 4)
  }
  return out
}
function vrepHeader({ compression, bodySize, fileType }) {
  const h = Buffer.alloc(1021)
  h.write('VREP', 0, 'latin1')
  h.writeInt32LE(23, 4) // serialization version
  h.writeInt32LE(17, 8) // minimum reader version
  h[12] = compression
  h.writeInt32LE(bodySize, 13)
  h.writeInt32LE(0, 17) // flavor
  h.writeUInt16LE(40600, 21) // program version
  h.writeUInt32LE(0, 23) // licence
  h[27] = 1 // revision
  h[28] = fileType
  return h
}
function vin(meshes) {
  return rec('VIN', Buffer.concat(meshes.flatMap((m) => [rec('Ver', f32(m.v)), rec('Ind', i32(...m.i))]).concat([marker('EOO')])))
}
function sceneBody() {
  const meshes = [boxMesh(2, 2, 0.01), cylinderMesh(0.12, 0.1), boxMesh(0.06, 0.06, 0.3), boxMesh(0.05, 0.05, 0.25)]
  const objs = [
    object('SHP', 1, -1, 'Floor', [0, 0, -0.005], undefined, 0),
    object('SHP', 2, -1, 'Base', [0, 0, 0.05], undefined, 1),
    object('JNT', 3, 2, 'Joint1', [0, 0, 0.06]),
    object('SHP', 4, 3, 'Link1', [0, 0, 0.15], undefined, 2),
    object('JNT', 5, 4, 'Joint2', [0, 0, 0.15], quat([1, 0, 0], 90)),
    object('SHP', 6, 5, 'Link2', [0, 0.125, 0], quat([1, 0, 0], -90), 3),
    object('DMY', 7, 6, 'Tip', [0, 0, 0.125]),
    object('FSE', 8, 2, 'ForceSensor', [0, 0, 0.055]),
    object('SNR', 9, 6, 'Proximity', [0, 0, 0.13]),
    object('CMA', 10, -1, 'DefaultCamera', [1.2, -1.2, 1], quat([0.6, 0.25, 0.75], 120)),
    object('LGT', 11, -1, 'DefaultLight', [0.5, 0.5, 1.5])
  ]
  return Buffer.concat([
    rec('MTC', Buffer.concat([rec('Tm2', Buffer.concat([Buffer.from([1, 1]), packedThumb()])), marker('EOO')])),
    rec('Env', i32(1, 2, 3)),
    vin(meshes),
    ...objs,
    marker('EOF')
  ])
}
function modelBody() {
  const meshes = [boxMesh(0.1, 0.04, 0.03), boxMesh(0.015, 0.01, 0.06)]
  const thumb = Buffer.alloc(128 * 128 * 4)
  for (let y = 0; y < 128; y++)
    for (let x = 0; x < 128; x++) {
      const inside = Math.abs(x - 64) < 40 && y > 50 && y < 70
      const finger = (Math.abs(x - 34) < 6 || Math.abs(x - 94) < 6) && y >= 70 && y < 110
      thumb.set(inside || finger ? [90, 90, 100, 255] : [0, 0, 0, 0], 4 * (y * 128 + x))
    }
  return Buffer.concat([
    rec('MTC', Buffer.concat([rec('Tm2', Buffer.concat([Buffer.from([1, 0]), thumb])), marker('EOO')])),
    vin(meshes),
    object('SHP', 20, -1, 'GripperBody', [0, 0, 0], undefined, 0),
    object('JNT', 21, 20, 'FingerJointL', [-0.03, 0, -0.015]),
    object('SHP', 22, 21, 'FingerL', [0, 0, -0.03], undefined, 1),
    object('JNT', 23, 20, 'FingerJointR', [0.03, 0, -0.015], quat([0, 0, 1], 180)),
    object('SHP', 24, 23, 'FingerR', [0, 0, -0.03], undefined, 1),
    object('DMY', 25, 20, 'AttachPoint', [0, 0, 0.015]),
    marker('EOF')
  ])
}

// ------------------------------------------------------------------------------------------------ stubs

function zlibBlock(text) {
  return deflateSync(Buffer.from(text, 'utf8'))
}
function recurdynStub() {
  const preview = png(96, 64, (x, y) => (Math.abs(y - 40 + 0.2 * x) < 3 || (x > 30 && x < 60 && y > 15 && y < 30) ? [60, 90, 140] : [235, 238, 242]))
  const head = Buffer.alloc(64)
  head.write('RDYN', 0, 'latin1') // placeholder tag (the real layout is not published)
  head.writeInt32LE(1, 4)
  return Buffer.concat([
    head,
    Buffer.from('\0RecurDyn V9R5 synthetic stub\0Model1\0Ground\0Body1\0RevJoint1\0', 'latin1'),
    Buffer.alloc(32),
    preview,
    Buffer.alloc(16),
    zlibBlock('Body1 mass=1.0 inertia=0.1,0.1,0.1\nRevJoint1 Body1 Ground\n'.repeat(4)),
    Buffer.alloc(64, 0xcd)
  ])
}
function adamsBinStub() {
  const head = Buffer.alloc(48)
  head.writeInt32LE(0x0000adb1, 0)
  head.writeInt32LE(3, 4)
  return Buffer.concat([
    head,
    Buffer.from('\0Adams View 2025 database\0model_1\0PART_2\0JOINT_1\0MOTION_1\0', 'latin1'),
    Buffer.alloc(40),
    zlibBlock('analysis Last_Run: 200 steps\n'.repeat(6)),
    Buffer.alloc(32, 0xee)
  ])
}

// ------------------------------------------------------------------------------------------------ write

out('sim/meshes/finger.stl', fingerStl())
out('sample-mujoco.mjcf', MJCF_ARM)
out('sample-mujoco-cartpole.xml', MJCF_XML)
out('sim/mjcf_cart_assets.xml', MJCF_INCLUDE)
out('sample-generic.xml', GENERIC_XML)
out('broken.mjcf', '<mujoco model="cut">\n  <worldbody>\n    <body name="a">\n      <geom type="box" size="0.1 0.1 0.1"\n')

out('sample-pid.slx', zipOf(slParts))
out('sample-pid-textpkg.mdl', textPackage(slParts))
out('sample-spring-mass.mdl', MDL_CLASSIC)
out('sample-source-engine.mdl', sourceEngineMdl())
out('broken.slx', Buffer.concat([Buffer.from('PK\x03\x04', 'latin1'), Buffer.alloc(40, 0x11)]))

out('sample-pendulum.adm', ADM)
out('broken.adm', 'Not an Adams dataset\n!\nUNITS/\n, LENGTH = METER\n!\nEND\n')

out('sample-rover.wbt', WBT)
out('sim/protos/SampleGripperArm.proto', ARM_PROTO)
out('sample-gripper-arm.proto', ARM_PROTO)
out('sample-yup-r2021b.wbt', WBT_NUE)
out('broken.wbt', '#VRML_SIM R2023b utf8\nWorldInfo {\n  basicTimeStep 16\n}\nRobot {\n  children [\n    Shape {\n      geometry Box { size 1 1 1 }\n')
out('sample-telemetry.proto', PROTOBUF)

{
  const body = sceneBody()
  out('sample-scene.ttt', Buffer.concat([vrepHeader({ compression: 1, bodySize: body.length, fileType: 1 }), huffmanEncode(body)]))
  const cut = huffmanEncode(body).subarray(0, 300)
  out('damaged.ttt', Buffer.concat([vrepHeader({ compression: 1, bodySize: body.length, fileType: 1 }), cut]))
}
{
  const body = modelBody()
  out('sample-gripper.ttm', Buffer.concat([vrepHeader({ compression: 0, bodySize: body.length, fileType: 2 }), body]))
}
out('sample-recurdyn.rdyn', recurdynStub())
out('sample-adams-results.bin', adamsBinStub())
console.log(`${'total'.padEnd(44)} ${(total / 1024).toFixed(1).padStart(8)} KB`)
