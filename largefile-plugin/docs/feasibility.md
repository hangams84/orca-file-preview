# Feasibility study and design decisions

Orca 1.4.277 (Electron 43.8.10, worker Node v24.22.1), Windows 11, December 2026. Workspace paths and
names are placeholders.

## 1. What Orca allows

### Verified before this work

| Fact | Consequence |
|---|---|
| An editor gets at most **50 MiB** on the first read (`MAX_BINARY_BYTES`); a custom editor at most **64 MiB**. Both are hard-coded. | A preview must be a *different, smaller file*. Target: ≤ 45 MB, setting `targetMB`, 5–49. |
| Over the limit, Orca shows "File too large" and never starts a plugin editor. | Nothing can hook in at open time. |
| There is no file-open hook, and a custom editor never gets a file path. | The person starts from this plugin: its panel, path box or command. |
| A `trusted-worker` runs Node out of process; `node:fs` and `child_process` work. | It can read any local file and run engines. |
| `workspace.list` gives `{id, path, hostId}`; `workspace.readContext` gives the focused workspace. | The worker knows the workspace path, and whether it is local. |
| `editor.open` takes only a path relative to, and inside, the workspace; absolute paths get `invalid_params`. | Derivatives go *inside* the workspace: `<workspace>/.orca-preview-cache/`. |
| Worker ↔ frame: `plugin.request` with `timeoutMs` ≤ 120 s; answers ≤ 1 MiB; posts ≤ 256 KiB, at most 200 per 10 s; about 60 MB/s. | The text viewer pulls pages (200 lines, long lines cut at 16 KiB), never the file. |
| Frame CSP: `connect-src 'none'`, no eval, no `blob:` scripts; WASM is fine. | All heavy work stays in the worker. Frames only draw. |

### Added in this study

| Fact | Where it matters |
|---|---|
| Host API 1.3 (`editor.open`, `workspace.list`) arrived in Orca 1.4.248. | `engines.orca` is `>=1.4.248`; Git URL installs need 1.4.252. |
| Plugin ids starting with `orca-` are reserved. | The id is `file-preview-largefile`. |
| Orca refuses a handler answer or post containing an `undefined` field ("non-JSON value"). The test kit (`mountWorker`) accepts it. | Every handler answer goes through `plain()`, and a test checks it. |
| Inside the worker, the env object's key casing differs from an interactive Node (`ProgramFiles`). | Detection reads Windows env names case-insensitively. |
| An idle worker can be stopped. | The panel follows a job with a repeated `lf.wait` (100 s each; the request times out at 120 s). The status bar item was dropped: it would keep the worker running all the time. |
| A worker command cannot show a panel. | The command opens the workspace's largest file instead. |
| `soffice.exe --version` never returns on Windows (it is a GUI launcher). | LibreOffice's version is read from `program/version.ini`. |
| Blender 5 has no Collada importer. | DAE fails with a clear message. |
| occt-import-js 0.0.23 (WASM) answers `success` with **empty meshes** for STEP files from about 30 MB up. Tested: 0.4 and 7 MB mesh; 30, 60 and 120 MB do not. | FreeCAD is the preferred STEP engine. The built-in path says so clearly instead of producing an empty model. |
| File Preview's AI renderer accepts truncated files and warns: safetensors and GGUF warn; PyTorch-zip storages load lazily; ONNX shows `attrs.external`. NumPy (`.npy` inside `.npz`) throws on truncated data. | Skeletons keep the headers and drop the data. `.npz` becomes a safetensors skeleton. |
| The person can switch the focused workspace at any time, including mid-job. | Requests name their workspace (`workspaceId`), and the panel names the one it shows. |
| `orca plugin shot --editor` captures at first paint; `--act` needs Orca's window hidden. | Evidence uses editor shots plus File Preview's harness for slow renderers ([evidence](evidence/README.md)). |

## 2. Design

### Execution and access

The plugin uses a `trusted-worker` with exactly four capabilities:

| Capability | Why it is needed |
|---|---|
| `workspace:read` | `workspace.list` and `readContext`: the workspace's path and host |
| `workspace:write` | `editor.open` |
| `storage:own` | text viewer tokens and job history |
| `settings:own` | sizes and engine paths |

The folder check in CI fails if this list changes.

### Flow: derive, then open

1. The worker resolves the path. An absolute path may be any local file. A relative path must stay
   inside the workspace.
2. The planner picks an engine. The person can choose another one.
3. The engine writes into `.orca-preview-cache/<key>/`:
   - The key is sha1(path, size, mtime, engine, variant) cut to 16 hex characters. The variant covers
     budget, triangles and page range.
   - The cache folder gets its own `.gitignore` containing `*`. The person's `.gitignore` is never
     touched.
   - The cache has a size cap with LRU eviction. Folders the index does not know are swept. A
     **Clear cache** action removes it all.
4. The worker calls `editor.open` with the workspace-relative path.

### Engines

The registry lists engines in a fixed order: built-in Node engines first, external engines as options.
STEP-type files and PNG/BMP are the exceptions:
- STEP-type files: FreeCAD comes first, with OCCT as the fallback, because of the empty-mesh finding.
- PNG/BMP: the built-in streaming engine comes first, with ffmpeg as the option.

External engines are looked up in this order:
1. the `…Path` setting;
2. PATH;
3. the usual install folders (version folders newest first).

A version check follows; a program that does not run is ignored.

Engines that load the whole file are offered only when there is enough free memory (OCCT 12×, PDF 4×).

| Input | Route |
|---|---|
| STL / OBJ / PLY / 3MF | Streaming parse, vertex clustering, then GLB (positions + uint32 indices). The grid is refined until the triangle budget and the byte budget both fit. |
| STEP / IGES / BREP | FreeCAD tessellates (`Part.read`, `MeshPart`) to a temporary STL, which then goes through the same decimation. This is more robust than asking FreeCAD for a size. |
| FBX / DAE / USD / ABC (and the mesh formats) | Blender, headless, with a decimate modifier, exported as GLB. Retried smaller if over budget. |
| Office (OOXML, HWPX, ODF) | Built-in zip rewrite: images downscaled in rounds (2048, 1024 and 512 px, then placeholders), media emptied. Or LibreOffice → PDF, chained into a PDF range when still too big. |
| PDF | pdf-lib page ranges sized to the budget. The panel has a range navigator. |
| Video / audio | ffmpeg: H.264 (falling back to MPEG-4) at a bitrate from the budget, plus a key-frame contact sheet. Audio: AAC plus a waveform picture. MP4 is what opens; Orca shows it natively. |
| Images | Built-in streaming PNG/BMP downscale (inflate, unfilter, box filter; never the whole image in memory). Other formats through ffmpeg. |
| AI models | Skeletons: headers and metadata, no tensor bytes, plus an `lfx.skeleton` marker. Legacy pickle `.pt` is unsupported. |
| KiCad | `kicad-cli` → PDF (PCB layers on one page; retried for older versions). |
| Text, logs, CSV, anything else | A `.lfview` pointer opened by this plugin's Large Text viewer, or the hex view. |

### Large Text viewer

- **Line index:** checkpoints every 128 lines, read in 1 MiB blocks behind a lock so concurrent calls
  cannot double-count.
- **Pages:** the first page shows before indexing ends. Jump to a line or a percentage.
- **Search:** streamed, with regex and case options and a cancel; hits are posted in batches.
- **Modes:** CSV/TSV table with a sniffed delimiter and a sticky header; hex for binary files.
- **Encodings:** BOM, UTF-16 heuristics, UTF-8 validity, EUC-KR fallback.
- **Pointer token:**
  - The `.lfview` file holds only a random token, never a path.
  - The worker keeps token → `{path, size, mtime}` in its own storage, with at most 300 entries.
  - A `.lfview` file from elsewhere (a commit, a download) cannot point the worker at other files.

### Safety

| Rule | How it is enforced |
|---|---|
| No shell strings with user paths | `spawn(file, args, { shell: false })` everywhere. FreeCAD's inputs go in through env variables read by a fixed script. Open externally uses `explorer.exe`, `open` or `xdg-open` with one argument; `cmd /c start` was rejected because it re-parses the line and expands `%VAR%`. CI greps for `shell: true`, `exec` and `execSync`. |
| Read only the chosen file; write only in the cache | Engines get the one source path; outputs go to the entry's folder. The scan reads names and sizes only. |
| No network | No network modules; libraries are vendored. CI greps for `node:http(s)`, `net`, `tls`, `dgram` and `fetch`. |
| Timeouts, cancel, kill the tree | `engineTimeoutSec` (1800 s by default). Cancel goes through `AbortController`. The kill is `taskkill /T /F` on Windows and a detached process group elsewhere. `deactivate` aborts every job. Verified in Orca: cancelling Blender left no `blender.exe` running. |
| Open externally only on request | Only from an explicit button. Executable and script extensions are refused. |
| Remote workspaces | Refused with a message ("not supported yet"); nothing is attempted. |

## 3. Limitations

- SSH and remote workspaces are not supported. The worker can read only this computer's files, and
  derivatives would have to be copied to the remote side.
- The built-in OCCT cannot mesh large STEP files (see above). Without FreeCAD, those open as text.
- External engines' memory use is theirs. The built-in mesh engine peaked at about 1.1 GB for a 121 MB
  STL; it keeps the welded vertices in memory.
- Tabs opened by `editor.open` stay open: there is no host call to close them.
- MP4, PNG and JPEG are shown by Orca's own viewers. Whether a codec plays depends on Chromium: H.264
  and AAC do.
