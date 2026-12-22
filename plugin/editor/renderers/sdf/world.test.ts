import { assert, test } from 'orca/testing'
import { addCompanions, clearCompanions } from '../../core/companions.ts'
import type { Robot } from '../urdf/model.ts'
import { actorDuration, actorPose } from './actor.ts'
import { flatParams, guiView, inertiaBox, paramTree, populationOffsets, populationSpec, principalAxes, sensorFacts, worldFacts } from './details.ts'
import { fetchInclude } from './include.ts'
import { loadSdf, type TreeNode } from './parse.ts'
import { fromOrigin, fromRpy, mul, rotate, toRpy } from './pose.ts'
import { parseXml } from '../urdf/xml.ts'

const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps
const nearV = (a: number[], b: number[], eps = 1e-6) => a.length === b.length && a.every((x, i) => near(x, b[i], eps))
const f = (path: string, body: string) => ({ path, file: new File([body], path.split('/').pop() ?? path) })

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
const walk = (nodes: TreeNode[], out: TreeNode[] = []): TreeNode[] => {
  for (const n of nodes) {
    out.push(n)
    if (n.children) walk(n.children, out)
  }
  return out
}

test('poses: degrees, quaternions, degrees ignored for quaternions, relative_to on sensors and lights', async () => {
  const { robot } = await loadSdf(`<sdf version="1.9"><model name="m">
    <link name="a"><pose degrees="true">0 0 0 90 0 0</pose></link>
    <link name="b"><pose rotation_format="quat_xyzw" degrees="true">1 2 3 0 0 0.3826834 0.9238795</pose></link>
    <frame name="f" attached_to="a"><pose>0 0 1 0 0 0</pose></frame>
    <link name="c">
      <sensor name="s" type="imu"><pose relative_to="f">0 0 0 0 0 0</pose></sensor>
      <light name="l" type="point"><pose relative_to="b">0 0 0 0 0 0</pose></light>
    </link>
  </model></sdf>`)
  assert.ok(nearV(toRpy(linkWorld(robot, 'a').q), [Math.PI / 2, 0, 0], 1e-6))
  const b = linkWorld(robot, 'b')
  assert.ok(nearV(b.p, [1, 2, 3]))
  assert.ok(nearV(toRpy(b.q), [0, 0, Math.PI / 4], 1e-6))
  const c = robot.links[robot.linkIndex.get('c')!]
  const sensor = c.gizmos!.find((g) => g.name === 's')!
  const light = c.gizmos!.find((g) => g.name === 'l')!
  // c sits at the origin: the sensor at frame f (1 m along a's z, which the roll turned to -y), the light at b
  assert.ok(nearV(sensor.origin.xyz, [0, -1, 0]), JSON.stringify(sensor.origin))
  assert.ok(nearV(sensor.origin.rpy, [Math.PI / 2, 0, 0]))
  assert.ok(nearV(light.origin.xyz, [1, 2, 3]), JSON.stringify(light.origin))
})

test('sensors: facts, topics (Gazebo Sim and Classic plugins), noise, frustum and scan details', async () => {
  const x = (s: string) => sensorFacts(parseXml(s))
  const cam = x(`<sensor name="c" type="camera"><update_rate>30</update_rate><topic>/cam</topic><camera><horizontal_fov>1.2</horizontal_fov>
    <image><width>640</width><height>480</height></image><clip><near>0.1</near><far>50</far></clip><noise><type>gaussian</type><stddev>0.007</stddev></noise></camera></sensor>`)
  assert.equal(cam.updateRate, 30)
  assert.equal(cam.topic, '/cam')
  assert.equal(cam.noise, 'gaussian σ 0.007')
  assert.ok(cam.facts.some(([k, v]) => k === 'image' && v === '640 × 480'))
  assert.ok(cam.facts.some(([k, v]) => k === 'clip' && v === '0.1 … 50 m'))
  const classic = x(`<sensor name="c" type="camera"><plugin name="p" filename="libgazebo_ros_camera.so"><cameraName>bot/cam</cameraName><imageTopicName>image_raw</imageTopicName></plugin></sensor>`)
  assert.equal(classic.topic, 'bot/cam/image_raw')
  const ros2 = x(`<sensor name="l" type="ray"><plugin name="p" filename="libgazebo_ros_ray_sensor.so"><ros><namespace>/bot</namespace><remapping>~/out:=scan</remapping></ros></plugin></sensor>`)
  assert.equal(ros2.topic, '/bot/scan')
  const imu = x(`<sensor name="i" type="imu"><imu><angular_velocity><x><noise type="gaussian"><stddev>2e-4</stddev></noise></x><y><noise type="gaussian"><stddev>2e-4</stddev></noise></y></angular_velocity></imu></sensor>`)
  assert.equal(imu.noise, 'gaussian σ 0.0002 (+1 more)')

  const { robot, sdf } = await loadSdf(`<sdf version="1.9"><model name="m"><link name="l">
    <sensor name="cam" type="depth_camera"><camera><horizontal_fov>1.5</horizontal_fov><image><width>640</width><height>320</height></image><clip><near>0.2</near><far>8</far></clip></camera></sensor>
    <sensor name="lidar" type="gpu_lidar"><lidar><scan><horizontal><samples>900</samples><min_angle>-3</min_angle><max_angle>3</max_angle></horizontal>
      <vertical><samples>16</samples><min_angle>-0.25</min_angle><max_angle>0.25</max_angle></vertical></scan><range><min>0.3</min><max>30</max></range></lidar></sensor>
    <sensor name="sonar" type="sonar"><sonar><min>0.1</min><max>3</max><radius>0.5</radius></sonar></sensor>
    <sensor name="lc" type="logical_camera"><logical_camera><near>0.5</near><far>4</far><horizontal_fov>0.9</horizontal_fov><aspect_ratio>2</aspect_ratio></logical_camera></sensor>
    <sensor name="gnss" type="navsat"/>
    <sensor name="cust" type="custom" gz:type="odometer"/>
    <light name="spot" type="spot"><cast_shadows>true</cast_shadows><attenuation><range>6</range></attenuation><spot><inner_angle>0.2</inner_angle><outer_angle>0.5</outer_angle></spot></light>
  </link></model></sdf>`)
  const gz = robot.links[robot.linkIndex.get('l')!].gizmos!
  const by = (n: string) => gz.find((g) => g.name === n)!
  assert.deepEqual([by('cam').kind, by('cam').near, by('cam').far, by('cam').aspect], ['camera', 0.2, 8, 2])
  assert.deepEqual([by('lidar').samples, by('lidar').vMin, by('lidar').vMax, by('lidar').vSamples, by('lidar').minRange, by('lidar').range], [900, -0.25, 0.25, 16, 0.3, 30])
  assert.deepEqual([by('sonar').kind, by('sonar').range, by('sonar').radius], ['sonar', 3, 0.5])
  assert.deepEqual([by('lc').near, by('lc').far, by('lc').fov, by('lc').aspect], [0.5, 4, 0.9, 2])
  assert.equal(by('gnss').kind, 'sensor')
  assert.equal(sdf.sensors.find((s) => s.name === 'cust')!.type, 'odometer')
  assert.deepEqual([by('spot').range, by('spot').innerAngle, by('spot').outerAngle, by('spot').castShadows], [6, 0.2, 0.5, true])
  // every sensor and light has a link and an id shared with its gizmo
  for (const s of sdf.sensors) assert.equal(s.link, 'l')
  for (const g of gz) assert.ok(g.id && (sdf.sensors.some((s) => s.id === g.id) || sdf.lights.some((l) => l.id === g.id)), g.name)
  assert.equal(sdf.dialect, 'Gazebo Sim')
})

test('world facts, GUI camera (Classic and Gazebo Sim), plugin parameter trees', async () => {
  const w = parseXml(`<world name="w">
    <physics name="a" type="ode"><max_step_size>0.01</max_step_size></physics>
    <physics name="b" type="dart" default="true"><max_step_size>0.004</max_step_size><real_time_factor>2</real_time_factor></physics>
    <gravity>0 0 -9.8</gravity><magnetic_field>1e-5 0 0</magnetic_field>
    <atmosphere type="adiabatic"><temperature>290</temperature></atmosphere><wind><linear_velocity>1 0 0</linear_velocity></wind>
    <scene><ambient>0.4 0.4 0.4 1</ambient><sky><time>10</time></sky><fog><type>linear</type><start>5</start><end>50</end></fog></scene>
    <spherical_coordinates><latitude_deg>-33.5</latitude_deg><longitude_deg>151.25</longitude_deg><elevation>20</elevation></spherical_coordinates>
    <gui><camera name="user_camera"><pose>1 2 3 0 0 1.5707963267948966</pose></camera></gui>
  </world>`)
  const groups = Object.fromEntries(worldFacts(w).map((g) => [g.title, Object.fromEntries(g.rows)]))
  assert.equal(groups.physics.engine, 'dart (“b”) · 2 profiles')
  assert.equal(groups.physics['real time factor'], '2')
  assert.equal(groups.environment.wind, '1 0 0 m/s')
  assert.equal(groups.scene.fog, 'linear · 5 … 50 m')
  assert.equal(groups['spherical coordinates']['geodetic origin'], '33.500000° S, 151.250000° E, 20 m')
  const v = guiView(w)!
  assert.ok(nearV(v.eye, [1, 2, 3]) && nearV(v.dir, [0, 1, 0]))
  const sim = guiView(parseXml('<world><gui><plugin filename="MinimalScene"><camera_pose>-6 0 6 0 0.5 0</camera_pose></plugin></gui></world>'))!
  assert.ok(nearV(sim.eye, [-6, 0, 6]) && sim.dir[2] < 0 && sim.dir[0] > 0)
  const params = paramTree(parseXml('<plugin name="p" filename="x"><ros><namespace>/a</namespace><remapping>b:=c</remapping></ros><gain k="1">2</gain></plugin>'))
  assert.deepEqual(flatParams(params), [['ros/namespace', '/a'], ['ros/remapping', 'b:=c'], ['gain', '[k="1"] 2']])
})

test('populations: Gazebo distributions, deterministic', async () => {
  const spec = (s: string) => populationSpec(parseXml(`<population name="p">${s}</population>`))
  const grid = populationOffsets(spec('<distribution><type>grid</type><rows>2</rows><cols>3</cols><step>1 2 0</step></distribution>'), 'g')
  assert.deepEqual(grid, [[-1, -1, 0], [0, -1, 0], [1, -1, 0], [-1, 1, 0], [0, 1, 0], [1, 1, 0]])
  const lin = populationOffsets(spec('<box><size>4 2 0</size></box><model_count>4</model_count><distribution><type>linear-x</type></distribution>'), 'l')
  assert.deepEqual(lin.map((p) => p[0]), [-2, -1, 0, 1])
  const r1 = populationOffsets(spec('<box><size>10 4 0</size></box><model_count>50</model_count><distribution><type>random</type></distribution>'), 'same')
  const r2 = populationOffsets(spec('<box><size>10 4 0</size></box><model_count>50</model_count><distribution><type>random</type></distribution>'), 'same')
  assert.deepEqual(r1, r2)
  assert.ok(r1.every((p) => Math.abs(p[0]) <= 5 && Math.abs(p[1]) <= 2))
  const cyl = populationOffsets(spec('<cylinder><radius>3</radius><length>1</length></cylinder><model_count>40</model_count><distribution><type>uniform</type></distribution>'), 'c')
  assert.equal(cyl.length, 40)
  assert.ok(cyl.every((p) => Math.hypot(p[0], p[1]) <= 3 + 1e-9 && p[2] >= 0 && p[2] <= 1))

  const { robot, sdf } = await loadSdf(`<sdf version="1.6"><world name="w">
    <population name="crates">
      <model name="crate"><link name="l"><visual name="v"><pose>0 0 0.2 0 0 0</pose><geometry><box><size>0.4 0.4 0.4</size></box></geometry></visual></link></model>
      <pose>10 0 0 0 0 0.7</pose>
      <distribution><type>grid</type><rows>25</rows><cols>40</cols><step>0.5 0.5 0</step></distribution>
    </population>
  </world></sdf>`)
  assert.deepEqual(sdf.populations.map((p) => [p.name, p.count, p.distribution, p.model]), [['crates', 1000, 'grid', 'crate']])
  const link = robot.links[robot.linkIndex.get('population:crates')!]
  assert.equal(link.visuals.length, 1000)
  // clones keep only the position (Gazebo): the grid centred on (10, 0), raised by the visual pose
  const xs = link.visuals.map((v) => v.origin.xyz[0])
  assert.ok(near(Math.min(...xs), 10 - 19.5 * 0.5) && near(Math.max(...xs), 10 + 19.5 * 0.5))
  assert.ok(link.visuals.every((v) => near(v.origin.xyz[2], 0.2) && nearV(v.origin.rpy, [0, 0, 0])))
  assert.equal(robot.joints[link.parentJoint].kind, 'static')
})

test('actors: skin, scripted trajectories one after another, looping, delay', async () => {
  const { robot, sdf } = await loadSdf(`<sdf version="1.6"><world name="w"><actor name="walker">
    <skin><filename>walk.dae</filename><scale>2</scale></skin>
    <animation name="walking"><filename>walk.dae</filename></animation>
    <script><loop>true</loop><delay_start>1</delay_start>
      <trajectory id="0" type="walking"><waypoint><time>0</time><pose>0 0 1 0 0 0</pose></waypoint><waypoint><time>4</time><pose>4 0 1 0 0 0</pose></waypoint></trajectory>
      <trajectory id="1" type="walking"><waypoint><time>0</time><pose>4 0 1 0 0 1.5707963267948966</pose></waypoint><waypoint><time>2</time><pose>4 2 1 0 0 1.5707963267948966</pose></waypoint></trajectory>
    </script></actor></world></sdf>`)
  const a = sdf.actors[0]
  assert.deepEqual([a.name, a.link, a.loop, a.delayStart, a.trajectories.length, a.animations[0].name], ['walker', 'actor:walker', true, 1, 2, 'walking'])
  assert.equal(actorDuration(a), 6)
  const link = robot.links[robot.linkIndex.get('actor:walker')!]
  const skin = link.visuals[0].geometry
  assert.ok(skin.type === 'mesh' && skin.filename === 'walk.dae' && nearV(skin.scale, [2, 2, 2]))
  // the figure starts at the first waypoint
  assert.ok(nearV(linkWorld(robot, 'actor:walker').p, [0, 0, 1]))
  assert.ok(nearV(actorPose(a, 0.5).p, [0, 0, 1]))
  assert.ok(nearV(actorPose(a, 3).p, [2, 0, 1]))
  assert.ok(nearV(actorPose(a, 6).p, [4, 1, 1]))
  assert.ok(nearV(toRpy(actorPose(a, 6).q), [0, 0, Math.PI / 2], 1e-6))
  // loops: 1 s delay + 6 s script → t = 8 is 1 s into the first trajectory
  assert.ok(nearV(actorPose(a, 8).p, [1, 0, 1]))
  assert.equal(walk(sdf.tree).find((n) => n.kind === 'actor')?.link, 'actor:walker')
})

test('roads, saved state (poses and insertions), stock materials, cone, not-drawn counts', async () => {
  const { robot, sdf } = await loadSdf(`<sdf version="1.6"><world name="w">
    <model name="box"><static>true</static><pose>1 1 0 0 0 0</pose><link name="l"><visual name="v"><geometry><cone><radius>0.5</radius><length>1</length></cone></geometry>
      <material><script><name>Gazebo/BlueGlow</name></script></material></visual>
      <visual name="t"><geometry><box><size>1 1 1</size></box></geometry><material><script><name>Gazebo/RedTransparent</name></script></material></visual>
      <visual name="p"><geometry><sphere><radius>1</radius></sphere></geometry><material><pbr><specular><glossiness>0.8</glossiness></specular></pbr></material><laser_retro>50</laser_retro></visual>
      <projector name="pr"/><battery name="b"/><unknown_one/></link><gripper name="g"/></model>
    <road name="r"><width>2</width><point>0 0 0</point><point>10 0 0</point><point>10 10 0</point></road>
    <audio><device>default</device></audio>
    <state world_name="w"><model name="box"><pose>5 6 0 0 0 0</pose></model>
      <insertions><model name="late"><link name="l"><visual name="v"><geometry><box><size>1 1 1</size></box></geometry></visual></link></model></insertions></state>
  </world></sdf>`)
  assert.ok(nearV(linkWorld(robot, 'box::l').p, [5, 6, 0]))
  assert.ok(robot.linkIndex.has('late::l'))
  const vis = robot.links[robot.linkIndex.get('box::l')!].visuals
  assert.equal(vis[0].geometry.type, 'cone')
  assert.ok(vis[0].material?.emissive && vis[0].material.rgba?.[2] === 1)
  assert.equal(vis[1].material?.rgba?.[3], 0.5)
  assert.ok(near(vis[2].material!.roughness!, 0.2) && vis[2].material!.metalness === 0)
  const road = robot.links[robot.linkIndex.get('road:r')!]
  assert.equal(road.visuals.length, 2)
  assert.ok(road.visuals.every((v) => v.geometry.type === 'box' && v.geometry.size[1] === 2))
  const nd = Object.fromEntries(sdf.notDrawn.map((x) => [x.tag, x.count]))
  assert.deepEqual(nd, { audio: 1, gripper: 1, projector: 1, battery: 1, unknown_one: 1 })
  assert.ok(robot.notes.some((n) => /saved state/.test(n.message)))
})

test('frames, placement_frame and merge-include; the info tree links rows to the scene', async () => {
  const PART = `<sdf version="1.9"><model name="part">
    <link name="body"><pose>0 0 0.5 0 0 0</pose></link>
    <frame name="bottom" attached_to="body"><pose relative_to="body">0 0 -0.5 0 0 0</pose></frame>
    <frame name="corner" attached_to="bottom"><pose relative_to="bottom">0.2 0 0 0 0 0</pose></frame>
  </model></sdf>`
  const WORLD = `<sdf version="1.9"><world name="w">
    <include><uri>model://part</uri><name>placed</name><pose>3 0 1 0 0 0</pose><placement_frame>corner</placement_frame></include>
    <model name="host"><link name="base"/>
      <include merge="true"><uri>model://part</uri><name>merged</name><pose>0 2 0 0 0 0</pose></include>
      <joint name="j" type="fixed"><parent>base</parent><child>body</child></joint>
    </model>
  </world></sdf>`
  clearCompanions()
  addCompanions([f('m/part/model.sdf', PART), f('m/part/model.config', '<model><name>part</name><sdf version="1.9">model.sdf</sdf></model>')])
  try {
    const { robot, sdf } = await loadSdf(WORLD, { fetch: fetchInclude })
    // placement: the corner frame lands at (3, 0, 1), so the body is at (2.8, 0, 1.5)
    assert.ok(nearV(linkWorld(robot, 'placed::body').p, [2.8, 0, 1.5]), JSON.stringify(linkWorld(robot, 'placed::body').p))
    // merged: the body is the host's own link (no merged:: prefix) and the host's joint finds it
    assert.ok(robot.linkIndex.has('host::body'), [...robot.linkIndex.keys()].join(','))
    assert.ok(nearV(linkWorld(robot, 'host::body').p, [0, 2, 0.5]))
    assert.equal(robot.joints[robot.links[robot.linkIndex.get('host::body')!].parentJoint].type, 'fixed')
    // frames are drawn on the link they are attached to (through the chain)
    const body = robot.links[robot.linkIndex.get('placed::body')!]
    const corner = body.gizmos!.find((g) => g.kind === 'frame' && g.name === 'corner')!
    assert.ok(nearV(corner.origin.xyz, [0.2, 0, -0.5]))
    // tree rows point at real links and gizmos
    const rows = walk(sdf.tree)
    for (const r of rows) if (r.link) assert.ok(robot.linkIndex.has(r.link), `tree row ${r.label} → ${r.link}`)
    assert.ok(rows.some((r) => r.kind === 'frame' && r.gizmo === corner.id))
    assert.equal(robot.notes.filter((n) => n.level === 'error').length, 0, JSON.stringify(robot.notes))
  } finally {
    clearCompanions()
  }
})

test('inertia: principal axes and the equivalent box', async () => {
  // a 2 × 1 × 0.5 box of 6 kg
  const m = 6
  const [a, b, c] = [2, 1, 0.5]
  const I: [number, number, number, number, number, number] = [(m / 12) * (b * b + c * c), (m / 12) * (a * a + c * c), (m / 12) * (a * a + b * b), 0, 0, 0]
  const pa = principalAxes(I)
  assert.ok(nearV(inertiaBox(m, pa.moments), [a, b, c], 1e-9))
  // the same box turned 30° about z: off-diagonal terms, same box, rotation found
  const t = Math.PI / 6
  const R = [[Math.cos(t), -Math.sin(t), 0], [Math.sin(t), Math.cos(t), 0], [0, 0, 1]]
  const D = [I[0], I[1], I[2]]
  const Iw = (i: number, j: number) => R[i][0] * D[0] * R[j][0] + R[i][1] * D[1] * R[j][1] + R[i][2] * D[2] * R[j][2]
  const pr = principalAxes([Iw(0, 0), Iw(1, 1), Iw(2, 2), Iw(0, 1), Iw(0, 2), Iw(1, 2)])
  const box = inertiaBox(m, pr.moments)
  assert.ok(nearV([...box].sort(), [a, b, c].sort(), 1e-6))
  // the long side lies along the rotated x axis
  const long = box.indexOf(Math.max(...box))
  const axis = rotate(pr.q, [long === 0 ? 1 : 0, long === 1 ? 1 : 0, long === 2 ? 1 : 0])
  assert.ok(near(Math.abs(axis[0]), Math.cos(t), 1e-6) && near(Math.abs(axis[1]), Math.sin(t), 1e-6))
  const { robot } = await loadSdf(`<sdf version="1.9"><model name="m"><link name="l"><inertial><pose>0.1 0 0 0 0 0</pose><mass>6</mass>
    <inertia><ixx>${I[0]}</ixx><iyy>${I[1]}</iyy><izz>${I[2]}</izz></inertia></inertial></link></model></sdf>`)
  const l = robot.links[robot.linkIndex.get('l')!]
  assert.equal(l.mass, 6)
  assert.ok(nearV(l.inertial!.box, [a, b, c], 1e-9) && nearV(l.inertial!.origin.xyz, [0.1, 0, 0]))
})
