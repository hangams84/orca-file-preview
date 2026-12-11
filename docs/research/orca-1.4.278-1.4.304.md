# Orca 1.4.278 – 1.4.304: plugin-host changes and what they mean for File Preview

Sources:
- The release notes of every desktop release from v1.4.278 to v1.4.304 (`gh release view -R stablyai/orca`). There are 25 releases; 1.4.289 and 1.4.303 were not published.
- The pull requests behind the plugin entries.
- The plugin manifest schema (`docs/schemas/plugins/orca-plugin.v2.schema.json`), `docs/reference/plugin-manifest.md` and `docs/reference/plugin-authoring.md`, each compared between the tags v1.4.277 and v1.4.304.
- The commit history (2026-11-26 – 2026-12-10) of the custom-editor code: `src/renderer/src/components/editor/plugin-editors`, `view-mode/custom-editor-toggle.ts`, `store/plugins/file-editors`, `plugin-custom-editor-core-file-types.ts`, `src/shared/plugins/frames`, `src/main/plugins/panels`, `src/renderer/src/components/plugins/frames`.

The CI matrix stopped at 1.4.277. The plugin was last checked by hand in Orca 1.4.277 on Windows 11, and the SDF work in this branch was also checked there.

## Summary for File Preview

| Area | 1.4.277 | 1.4.304 | Effect on File Preview |
| --- | --- | --- | --- |
| Plugin API / manifest format | `manifestVersion` 2, schema v2 | the same: additive fields only (`contributes.mcpServers` 1.4.276/278, `panels[].whenHidden` 1.4.291, `statusBarItems[].alignment` 1.4.300) | none. The manifest uses none of the new fields, and `engines.orca` stays `>=1.4.248` |
| Manifest validation | — | `orca-plugin.json` with a UTF-8 BOM is read (1.4.290); authoring checks still warn about it | none (the manifest is written without a BOM) |
| Custom editors: limit and contribution | at most 16 `customEditors` | at most 16 | none: the manifest has exactly 16 (6 bytes + 10 text) |
| Bytes/text editor routing (NUL in the first 8 KB → bytes editors; text otherwise) | — | no commit touched the editor routing, the view toggle or the core file-type list in this range | none. Text formats (URDF, SDF, KiCad …) still open in the Source view first, behind the view toggle |
| Custom-editor frame | — | tab drags pass through plugin frames so editor tabs can split the pane (1.4.281); the frame host was reworked for retained panels (1.4.291), crash remount (1.4.299) and focus (1.4.304); the panel controller is lazy-loaded on the first panel or editor open (1.4.282) | dropped files still reach the frame (stated in #50971); the 📁 / drop companion flow needs a re-check, which the CI does |
| CSP of plugin frames | — | unchanged (the authoring guide's CSP text is identical) | none: no `eval`, no network, no new vendor bundle |
| File-size limits | editor 64 MiB (text or bytes, every route), note at 16 MiB, plugin folder 50 MiB | unchanged | none. The SDF code adds about 85 KB of TypeScript; the plugin stays far below 50 MiB |
| Plugin images | — | JPEG with fill bytes accepted (1.4.299) | none (the plugin has PNG icons) |
| Workers | — | env: `USER`/`LOGNAME`/`USERNAME` (1.4.278), `APPDATA`/`LOCALAPPDATA` on Windows (1.4.280), TLS CA variables (1.4.280, 1.4.295); `deactivate` bounded to 2 s | none: File Preview has no worker (`sandboxed-ui` only) |
| CLI | — | `orca plugin shot` keeps the positional after its switches (1.4.287) | the CI captures with `plugin shot`; covered by the Windows 1.4.287 job |
| Install | — | Git installs accept fully qualified branch and tag refs (1.4.299) | `#v0.6.0` style installs keep working; nothing to change |

No breakage was found: not in the notes, not in the schema, not in the code history, and not in a real run of Orca 1.4.304 (9 / 9, see *Local check*). The CI matrix below repeats the checks on every OS.

## Releases with plugin-host changes

| Release | Plugin-host change (PR) | Relevant to File Preview? |
| --- | --- | --- |
| 1.4.278 | Plugins can contribute MCP servers (`contributes.mcpServers`, schema since 1.4.276, #48659); retry a plugin file after a transient transpile timeout (#48910); pass `USER`/`LOGNAME`/`USERNAME` to workers (#49069) | manifest schema changed → **Windows job** |
| 1.4.280 | `APPDATA` for Windows workers (#49355); dev-folder edits no longer re-ask approval with shortcuts or recipes (#49448); TLS CA variables to workers (#47599); lazy-loaded plugin dialogs (#50630) | workers only |
| 1.4.281 | Tab drags pass through plugin frames, so custom-editor tabs can split the pane (#50971); Plugins app-rail page, off by default (#51180); lazy-loaded plugin IPC groups and manifest Zod schemas (#50886, #50831, #51043, #50800, #50860) | custom-editor frame → **Windows job** |
| 1.4.282 | The `PluginPanelController` (panels **and custom editors**) is lazy-loaded on first open (#51940); frame guest sessions, host-call adapter and panel bridge are lazy-loaded (#51950, #51929, #51977); dev-watch frame log dedupe is bounded (#51568) | editor open path → **all OSes** (the most significant release in the range: it contains #50971 too) |
| 1.4.283 | Lazy plugin frame entry IPC, auto-updater, marketplace (#52049, #52093, #52116) | startup only |
| 1.4.284 | A cancelled activation no longer sticks as the plugin's error (#52726); plugin theme colours (#52430) | workers / themes only |
| 1.4.285 | Rolled-back plugins do not auto-update to the same release (#53096); idle transpile worker retired after 60 s (#52904) | install flow only |
| 1.4.287 | `orca plugin shot` keeps the positional after its switches (#53738) | the CI's capture command → **Windows job** |
| 1.4.288 | Plugin page Alpha tag; CLI singulars | UI text only |
| 1.4.290 | Plugin JSON with a UTF-8 BOM is read (#56197); catalog refresh fetches less (#55071); a background terminal gets its own tab (#54637) | manifest reading → **Windows job** |
| 1.4.291 | `panels[].whenHidden: "keep"` (#57067) reworks the frame host shared by panels and editors; plugin artifact files with a BOM (#56836); bounded `deactivate` (#56947) | frame host → **Windows job** |
| 1.4.292 | Narrower plugin page (#58298); dev-folder test fix (#58168) | UI only |
| 1.4.294 | "Show newer" moves to the newer catalog release (#58644) | catalog only |
| 1.4.295 | Git and curl CA bundles to workers (#58746); Git errors reported (#58784); the update review names content-kind (text ↔ bytes) changes of editors (#57541) | install/update review only |
| 1.4.299 | Crashed declarative panels are remounted, and the watchdog drops pings while the window is hidden (#60328); queued storage edits kept (#60337); Git installs from full refs (#60315); plugin JPEG reader (#60295); hidden-panel docs (#60353) | panel health and frames → **Windows job** |
| 1.4.300 | `statusBarItems[].alignment` (#61193) | manifest schema changed → **Windows job** |
| 1.4.304 | Plugin focus decoupled from the PR diff cache (#61502), touching the frame element; status bar alignment shipped | **all OSes** (latest) |

The releases 1.4.279, 1.4.286, 1.4.293, 1.4.296, 1.4.297, 1.4.298, 1.4.301 and 1.4.302 have no plugin-host change. Their notes mention plugins only in section titles, translations, or plugins of other agents (Codex, OpenCode, Hermes status plugins).

Other changes in the range that are close to File Preview but do not change its behaviour:
- The Files preview can edit and save workspace text files (1.4.282). This is Orca's own Source view.
- File previews use the diff screen's code view (1.4.287).
- Mobile caps long lines in large file previews (1.4.304, #61973). This is Orca's own mobile preview, not plugin editors.
- UTF-16 is decoded in Drive, CLI flags, stdin and readers (1.4.288, 1.4.293, 1.4.295). This does not change how Orca routes a UTF-16 file to editors.

## CI matrix (`.github/workflows/orca-compat.yml`)

| Job | Before | Added |
| --- | --- | --- |
| Linux (Ubuntu 24.04, Docker) | 1.4.247 – 1.4.258, 1.4.277 | 1.4.282, 1.4.304 |
| Ubuntu 26.04 | 1.4.248, 253, 258, 277 | 1.4.282, 1.4.304 |
| macOS 15 | 1.4.248, 253, 258, 277 | 1.4.282, 1.4.304 |
| Windows Server 2022 + 2025 | 1.4.248, 253, 258, 277 | 1.4.282, 1.4.304 on both |
| Windows Server 2025 only | — | 1.4.278, 1.4.281, 1.4.287, 1.4.290, 1.4.291, 1.4.299, 1.4.300 |

This adds 17 jobs (2 + 2 + 2 + 4 + 7). A Windows job took 10–12 minutes in run 48260844564, and the jobs run in parallel, so the wall-clock time of a run stays about the same as before. The intermediate releases run on one Windows image only, because the change in each one is in Orca's own code and does not depend on the OS. The report job already prints "—" for a version/OS pair that was not run.

## Local check

Docker in WSL2, Ubuntu 24.04.5, Orca 1.4.304, using `tools/platform-test/run-tests.sh`, the same script as the Linux CI job. Result: **9 / 9**.

| Check | Result |
| --- | --- |
| Orca 1.4.304 desktop starts (Xvfb) | ✅ |
| plugin install (folder, approval) | ✅ |
| plugin listed and enabled | ✅ 16 editors |
| plugin validate | ✅ |
| plugin test (unit) | ✅ 340 / 340 |
| plugin check (static) | ✅ |
| editors mount in Orca without errors | ✅ 115 / 115, including the 6 SDF samples; 19 open in Orca's own view first, as in 1.4.277 |
| finished renders captured from open tabs | ✅ 8 / 8 |
| no error lines in the plugin log | ✅ 0 |

Packaging note: the 1.4.304 `.deb` depends on `libglib2.0-bin`, which the 1.4.258 image did not have. Installing the `.deb` with `dpkg -i` alone fails. The CI Dockerfile installs it with `apt-get install /tmp/orca.deb`, which pulls in the new dependency, so nothing changes there. For this local run, the 1.4.304 `.deb` was installed with apt on top of the cached 1.4.258 image, because plain-HTTP package downloads on this network fail with "Hash Sum mismatch" (the reason the Dockerfile uses an HTTPS mirror).
