# Gazebo SDFormat (`.sdf`, `.world`) — evidence

What: `.sdf` and `.world` files open in the robot scene used for URDF and xacro. The plugin reads the content first, because the `.sdf` suffix is also used by two other formats:

| Content of the file | What the preview shows |
| --- | --- |
| XML with an `<sdf>` root (or the old `<gazebo>` root) | the world or model in 3D: tree, joint sliders, frames, visual or collision, sensors |
| MDL chemical structure data (V2000/V3000, `M  END`, `$$$$`) | the text, with a note "chemical SDF" and the list of records (name, atoms, bonds, data items) |
| Binary data (for example a SQL Server Compact database) | size, page count and a hex dump of the first 256 bytes; no crash |
| Other XML or text | the text, with a note |
| `model.config` (Gazebo model metadata) | the name, versions, authors and description; with its folder chosen, the model it points to |

Code: `plugin/editor/renderers/sdf.ts` (routing), `sdf/sniff.ts`, `sdf/parse.ts` (SDFormat → robot model), `sdf/pose.ts`, `sdf/include.ts` (companion files), and new shapes in `urdf/shapes.ts` (plane, polyline, heightmap, submesh). The scene, the panel and the companion loader are the URDF ones (`urdf.ts`, exported as `mountRobot`). No new library was added.

## 1. Features

| Feature | Status | Notes |
| --- | --- | --- |
| SDFormat 1.4 – 1.11, also the `<gazebo>` root from before 1.4 | ✅ | other versions are read with the nearest rules and a note |
| `<world>` with several models, lights, ground plane, physics, gravity, scene colours | ✅ | lights as gizmos (bulb, arrow); only the first `<world>` is drawn |
| `<include>` with `model://name`, relative and `file://` URIs, `<name>`, `<pose>`, `<static>` | ✅ | read from the companion folder (📁 or drag and drop), by folder name or by the `<name>` in `model.config`; at most 200 includes, depth 16 |
| Fuel and other web URIs | listed | never fetched: shown under "web address, not fetched" |
| Nested models, links, `<frame>`, `canonical_link` | ✅ | names scoped with `::` |
| `<pose relative_to>`, `degrees="true"`, `rotation_format="quat_xyzw"` | ✅ | frame graph with loop detection |
| Visual and collision with a toggle | ✅ | |
| Geometry: box, cylinder, sphere, capsule, ellipsoid, plane, mesh (`scale`, `submesh` with `center`), polyline, heightmap | ✅ | polyline: ear clipping and extrusion; heightmap from a PNG companion (at most 257 × 257 samples); without the image, a box of its size |
| Materials: ambient, diffuse, emissive, specular; PBR albedo map, roughness, metalness | ✅ | |
| Script materials (`Gazebo/Red` …) | colour fallback | the common Gazebo names map to their colours; other names are neutral grey, with a note |
| Joints: revolute, prismatic, continuous, fixed, ball, universal, revolute2, screw, gearbox | ✅ | ball = roll/pitch/yaw sliders; universal and revolute2 = two sliders; screw moves along its axis by `thread_pitch`; gearbox makes the second joint follow the first (× −ratio) |
| Limits, axis `expressed_in`, `use_parent_model_frame` | ✅ | the axis frame follows the version: 1.4 model frame, 1.5/1.6 joint frame (or model frame), 1.7+ `expressed_in` |
| `static`, `self_collide` | ✅ | shown as tags in the tree and the model list |
| Plugins | listed | name and file; never run |
| Sensors: camera (frustum), depth/RGBD, lidar/ray (fan), others (marker) | ✅ | "Sensors" toggle |
| Companion meshes `.dae` `.stl` `.obj` (+ `.mtl`) `.glb` `.gltf`, textures | ✅ | missing meshes are labelled placeholders, listed with their line |
| `model.config` | ✅ | opened from File Preview's panel: metadata, and the model when its folder is chosen |
| Actors, populations, roads, projectors, particle emitters, `<image>` geometry, saved `<state>` | listed | a note says they are not drawn |

## 2. Tests

| Check | Result |
| --- | --- |
| Unit tests (`orca plugin test`, from a C: copy) | **340 / 340** — 10 of them for SDF: poses, sniffing (including UTF-16), text routing, chemistry records, the feature model, the axis rules by version, quaternions and `relative_to` loops, errors, world includes through companions, `model.config`, polyline |
| Browser harness (`tools/harness/run.mjs`), 6 SDF samples × 4 profiles | **24 / 24** — [results.md](harness/results.md) |
| Interaction checks (`tools/harness/sdf-interact.mjs`) | **30 / 30** — [results.json](interact/results.json) |
| URDF interaction checks (`tools/harness/urdf-interact.mjs`), to make sure the shared scene did not regress | 19 / 19 |
| Companion checks (`tools/harness/companions.mjs --no-large`) | 28 / 28 |
| `npx tsc --noEmit -p plugin`, `orca plugin validate plugin`, `node tools/gen-text-editors.mjs --check` (16 editors), `python tools/check-sample-privacy.py --all` | pass |

The interaction checks cover the following:
- The world without files: 5 includes are listed as not loaded, and the idle scene draws nothing. [before](interact/world-folder-before.png)
- After its `gazebo/` folder is chosen: 4 includes load, the Fuel URI stays unfetched, 7 of 7 meshes and the heightmap load, and no request leaves the page. [after](interact/world-folder-after.png), [home](interact/world-folder-home.png), [posed](interact/world-folder-posed.png)
- The feature model: joint sliders (screw, gearbox, ball, universal), the collision toggle, the sensor toggle and selection. [home](interact/model-home.png), [posed](interact/model-posed.png), [collision](interact/model-collision.png), [no sensors](interact/model-no-sensors.png), [panel](interact/model-panel.png)
- SDFormat 1.4 axis rules. [home](interact/sdf14-home.png), [posed](interact/sdf14-posed.png)
- Chemical SDF ([shot](interact/chemical.png)) and binary SDF ([shot](interact/binary.png)).
- `model.config`, before and after its folder is chosen. [before](interact/model-config-before.png), [after](interact/model-config-after.png)

## 3. Real Orca (1.4.277, Windows)

A copy of `plugin/` with the id `file-preview-sdf` was dev-loaded. Each file was opened with `orca plugin open local.file-preview-sdf --editor …` and captured with `orca plugin shot --window`; the sidebars and the path bar were cropped out. The copy was then unloaded. `orca plugin logs` showed one line, the expected `preview refused: sdf-xml` for `broken.sdf`.

Screenshots:
- [Feature model (SDF 1.11)](orca/model.png)
- [World without its folder](orca/world.png) (the includes are listed in the panel)
- [SDF 1.4 model](orca/sdf14.png)
- [diff_bot (1.9) with placeholders](orca/diff_bot.png)
- [arm_bot (1.6)](orca/arm_bot.png)
- [Chemical SDF](orca/chemical.png)
- [Binary SDF](orca/binary.png)
- [broken.sdf](orca/broken.png)

**The Source view comes first.** SDFormat and chemical SDF files are text, so Orca opens them in its own Source view first. The preview is behind the view toggle (`<>` / preview) at the right of the tab bar. Binary `.sdf` files have a NUL byte, so they open in the preview directly. To capture without clicking in the user's window, the copies were saved as UTF-16 (Orca hands those to the plugin editor directly; the decoder reads the BOM), as for URDF and KiCad.

## 4. Samples

All of them were written for this repo (MIT) by `tools/sdf/make-sdf-samples.mjs`. The shared mesh writers are in `tools/sample-meshes.mjs`.
- `samples/sample-world.world` (1.8 world: ground plane, shelf with nested models, lights, plugins, 4 `model://` includes, a Fuel URI, a missing model)
- `sample-model.sdf` (1.11 feature test: all geometry and joint types, `relative_to`, `degrees`, frames, sensors, PBR, script material)
- `sample-sdf14.sdf` (1.4 axis rules)
- `sample-chemical.sdf` (3 V2000 records and a V3000 record)
- `sample-binary.sdf` (8 KB binary)
- `broken.sdf`
- `samples/gazebo/`:
  - `worlds/sample_world.world`
  - `models/diff_bot` (1.9, STL + DAE)
  - `models/arm_bot` (1.6, OBJ + MTL, GLB)
  - `models/terrain` (heightmap PNG), each with its `model.config`

## 5. Limitations

- Nothing is simulated: no physics, no plugins, no sensor data. Joints move only through the sliders.
- Only files given as companions are read. Fuel and other `http(s)` URIs are listed, not fetched. `GZ_SIM_RESOURCE_PATH` and the user's model cache are not searched.
- Script materials (OGRE scripts) are not read. Known Gazebo colour names map to their colour, and others are grey.
- Heightmaps are read from PNG and other images the browser decodes. DEM files (`.tif`, `.dem`) and the heightmap textures and blends are not read, so terrain is drawn in one colour.
- `placement_frame` and `merge="true"` are noted, and the model pose is drawn as written.
- Only the first `<world>` is drawn. The saved `<state>`, actors, populations and roads are listed, not drawn.
- `model.config` is a panel-only type, like `.bin` and `.pkl`. Orca does not route it to the plugin, because `.config` is too generic and the manifest is at its limit of 16 editors. It opens from File Preview's panel.
