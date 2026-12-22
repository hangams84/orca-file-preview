# File Preview Large File Extension for Orca

[한국어](README.md)

[Orca](https://github.com/stablyai/orca) hands an editor **at most 50 MiB** of a file (64 MiB for custom editors); above that it only
shows "File too large". This plugin processes such files **outside Orca**, writes a **preview of at most 45 MB**, and opens it in Orca.

- **Multi-GB files**: 3D, CAD, documents, images, video, AI models and ROS bags are reduced; text, logs and CSV open whole in the plugin's own **Large Text viewer**.
- **Reads the source only**: previews are written only to the workspace's `.orca-preview-cache/`; no network.
- **Rust core**: decompression and image/point-cloud reduction run in the same Rust module as File Preview (`vendor/fpcore/fpcore.wasm`).

3D, document and AI-model previews are drawn by [File Preview](https://github.com/hangams84/orca-file-preview); install it too
(the Large Text viewer and outputs such as PNG, MP4 and PDF also open with Orca alone).

## Quick start

Orca **1.4.252** or later for Git URL installs (the plugin itself needs 1.4.248).

1. Open **Settings** → **Plugins**.
2. **Add plugin** → **From Git URL…**.
3. Paste `https://github.com/hangams84/orca-file-preview-largefile-extention.git`, then **Continue** → **Install**.
4. Check the permissions Orca shows (trusted-worker, [the four below](#safety-and-permissions-trusted-worker)) and press **Enable plugin**.

CLI: `orca plugin install <folder or Git URL>`.

## How it works

1. In the sidebar panel **대용량 파일 / Large Files**, scan the workspace (skips `.git`, `node_modules` and the cache; cancellable),
   or type the absolute path of any local file into the path box.
2. Each file shows its size, type and suggested engine. Pick an engine and press **Open**.
3. The plugin **only reads** the source and writes the preview into `<workspace>/.orca-preview-cache/`. That folder gets its own
   `.gitignore` containing `*`, so it is never committed (your `.gitignore` is not touched).
4. The result opens in an Orca editor. Opening the same file again (same path, size and mtime) uses the cache.

The command **Large File: Open the largest file of this workspace** opens the largest file the same way.

## What it does per file type

| Type | What it does | Result |
|---|---|---|
| 3D meshes · CAD · scenes | a simplified or converted 3D model | `.glb` |
| Office · Hangul · ODF documents | images downscaled, video/audio stripped, or a PDF | same / `.pdf` |
| PDF | split into page ranges | `.pdf` |
| Images | a downscaled image | `.png` / `.jpg` |
| Video · audio | low-resolution MP4 + contact sheet; AAC + waveform picture | `.mp4` / `.m4a`, `.png` |
| AI models | a skeleton with structure and metadata only | same |
| KiCad | printed to PDF | `.pdf` |
| ROS bags | overview, time window or topic selection ([ROS bags](#ros-bags)) | `.mcap` |
| Text · logs · CSV · anything else | Large Text viewer / hex viewer | `.lfview` |

<details><summary>Engine details: built-in and external engines</summary>

| Format | Built-in engine (always available) | External engine (when installed) | Result |
|---|---|---|---|
| STL · OBJ · PLY · 3MF | streaming read + vertex-clustering decimation | Blender | `.glb` |
| STEP · IGES · BREP | OpenCascade (WASM, occt-import-js) | **FreeCAD** (preferred) | `.glb` |
| FBX · DAE · USD · ABC | — | Blender | `.glb` |
| DOCX · PPTX · XLSX · HWPX · ODF | downscale images, strip video/audio (same format) | LibreOffice → PDF | same / `.pdf` |
| PDF | split into page ranges (range picker) | — | `.pdf` |
| PNG · BMP | streaming downscale | ffmpeg | `.png` |
| JPEG · TIFF · WebP … | — | ffmpeg | `.jpg` / `.png` |
| Video | — | ffmpeg: low-resolution MP4 + contact sheet | `.mp4`, `.png` |
| Audio | — | ffmpeg: AAC + waveform picture | `.m4a`, `.png` |
| safetensors · GGUF · PyTorch (zip) · ONNX · NPZ | model **skeleton** (structure and metadata, no tensor values) | — | same |
| KiCad PCB · schematic | (text viewer) | kicad-cli → PDF | `.pdf` |
| ROS 1 `.bag` · `.mcap` · rosbag2 `.db3` · `.db3.zstd` / `.mcap.zstd` · rosbag2 bag folder (`metadata.yaml`, split files) | **ROS bag**: overview of the whole recording, time window or topic selection | — | `.mcap` |
| Text · logs · CSV · anything else | Large Text viewer / hex viewer | — | `.lfview` |

External engines are found from **Settings → Plugins → File Preview Large File Extension** paths, then PATH, then the usual install
folders. The panel lists what was found under **Detected engines**. Without them only the built-in engines are used.

</details>

### Large Text viewer

- Builds the line index in chunks and shows the first page at once (200 MB log: about 20 ms).
- Jump to a line or percentage; streaming search (case, regex; cancellable) with a hit list.
- CSV/TSV table mode with sticky headers; encoding detection (UTF-8, UTF-16, EUC-KR); hex view for binary files.
- A `.lfview` file holds a **token**, not a path. Only tokens registered in this plugin's storage work, so a `.lfview` written by
  someone else cannot make it read arbitrary files.

## ROS bags

ROS 1 and ROS 2 recordings are often several GB. The **ROS bag** engine reads them in a stream (indexes when the file has them, a
linear scan otherwise) and writes **one MCAP** under the size budget, which File Preview's ROS log viewer opens with synchronized playback.

| Mode | What it keeps |
|---|---|
| **Overview** | the whole duration; small topics in full, large ones thinned evenly over time |
| **Time window** | every message between a start and end (seconds or percent), byte for byte |
| **Topics** | tick the topics to keep, in either mode |

Measured on 2.3 GB synthetic bags (75 s, 30 Hz 640×480 camera, 10 Hz 20k-point cloud, 100 Hz IMU): overview in about 1.5 s with under
160 MB memory, for ROS 1 `.bag`, MCAP and `.db3` alike ([evidence](docs/evidence/README.md#ros-bags-020)).

<details><summary>ROS bag details: inputs, overview rules, encodings, output names</summary>

- **Inputs:** ROS 1 `.bag` (uncompressed, bz2 or lz4 chunks; indexed or not), `.mcap`, rosbag2 `.db3` (Humble without stored
  definitions included), and whole-file `.db3.zstd` / `.mcap.zstd` (decompressed once into the cache). Picking a rosbag2
  `metadata.yaml`, or any split file (`name_0.db3`, `name_1.db3` …), also offers **ROS bag folder**: all split files merged into one timeline.
- **Facts first:** selecting the file shows the format, duration, message count, notes, and per topic the type, count, rate and bytes.
- **Overview** keeps the whole duration. Small topics (IMU, odometry, tf …) are kept in full when they fit; large ones are thinned
  evenly over time (about one frame per second at most). Raw images are box-downscaled and, when smaller, stored as PNG
  `CompressedImage` (8-bit only; depth stays raw so its range and colours stay right); `CompressedImage` is thinned only;
  `PointCloud2` is thinned and its points subsampled. The report lists what each topic kept (count, rate, size change).
- **Time window**: if it does not fit the budget, the plugin says so and suggests a shorter window or which large topics to leave out.
- Encodings and schemas are kept: `ros1` + `ros1msg`, `cdr` + `ros2msg`/`ros2idl`. For a Humble `.db3` without definitions, common
  types get the built-in ROS 2 definitions embedded in the MCAP.
- Output name: `name.overview.mcap` or `name.t120-300.mcap` (`.3of7` when topics were left out). The mode, window and topics are
  part of the cache key.

</details>

## Rust core

This plugin uses the same Rust compute core as File Preview (`vendor/fpcore/fpcore.wasm`, WebAssembly) for decompression (such as zstd
bags) and for image and point-cloud reduction. Source, kernel list and benchmarks: `rust/` and `docs/rust-core.md` in the File Preview repository.

## Safety and permissions (trusted-worker)

This plugin runs as an Orca **trusted-worker**: a separate Node process outside Orca, running **with your user rights**, with Node's
file system and process APIs. Orca shows this and asks for approval at install. It requests only these four capabilities:

| Capability | Used for |
|---|---|
| `workspace:read` | the current workspace and its path; scanning |
| `workspace:write` | opening the preview in an editor (`editor.open`) |
| `storage:own` | Large Text viewer tokens, job history |
| `settings:own` | this plugin's settings (sizes, engine paths) |

Rules the plugin keeps:

- **Reads only the chosen file and writes only in the cache folder.** Scanning looks at names and sizes.
- **No network.** Every library it needs is in `vendor/`.
- External programs run **with argument arrays, never a shell string** (`shell: false`). User paths go in as arguments or
  environment variables and are never parsed as a command line.
- Engines have a **timeout** (30 minutes by default), can be **cancelled**, and are killed together with their child processes
  (Windows `taskkill /T /F`, elsewhere the process group).
- **Open externally** happens only when you press its button, in the OS default app (`explorer.exe` / `open` / `xdg-open`).
  Executable and script extensions are refused.

`tools/check-largefile-plugin.mjs` checks in CI that there are no shell strings, network modules or `eval`.

## Settings

| Key | Default | Meaning |
|---|---|---|
| `thresholdMB` | 50 | files above this are listed in the panel |
| `targetMB` | 45 | maximum preview size (5–49) |
| `cacheMaxMB` | 4096 | cache cap; least recently used entries go first |
| `maxTriangles` | 1 500 000 | triangle cap for 3D previews |
| `engineTimeoutSec` | 1800 | external engine timeout |
| `scanMaxFiles` | 200 000 | scan limit |
| `freecadPath` … | (auto) | engine path overrides |

**Clear cache** in the panel removes `.orca-preview-cache/`.

## Limitations

- **Remote (SSH) workspaces are not supported yet.** In one, the plugin explains this and does nothing.
- Blender 5 has no Collada (DAE) importer; DAE fails with a message.
- Legacy (non-zip) PyTorch `.pt` files cannot be turned into a skeleton.
- ROS bags: transforms (downscale, PNG, point subsampling) are done for little-endian CDR and ROS 1 messages of `sensor_msgs/Image`,
  `CompressedImage` and `PointCloud2`; other types are thinned only. Bayer and YUV images are not downscaled. A time-window estimate
  assumes even rates. A `.zstd` bag is decompressed into the cache first, so it needs its full size in free disk space and counts
  toward the cache cap.
- Memory used by external programs depends on them (measurements: [docs/evidence](docs/evidence/README.md)).

Feasibility study: [docs/feasibility.md](docs/feasibility.md) · tests and measurements: [docs/evidence](docs/evidence/README.md)

## Development

```sh
orca plugin test largefile-plugin            # unit tests
orca plugin validate largefile-plugin
node tools/check-largefile-plugin.mjs        # size, licences, self-contained, CSP, no shell/network
node tools/build-rust.mjs                    # Rust core → largefile-plugin/vendor/fpcore (needs rustup)
python tools/make-largefile-samples.py       # large samples (.orca/largefile-samples/, never committed)
python largefile-plugin/tools/make-big-ros-bags.py --out .orca/bigbags   # 2.3 GB synthetic ROS bags (needs rosbags)
node --experimental-transform-types largefile-plugin/tools/measure-ros.ts <bag> <workspace> overview 45
node --experimental-transform-types largefile-plugin/tools/measure.ts <file> <engine> <workspace>
```

## License

MIT ([LICENSE](LICENSE)). Bundled third-party code: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)
(pdf-lib MIT, jpeg-js BSD-3-Clause/Apache-2.0, fzstd MIT, occt-import-js and Open CASCADE LGPL-2.1).
