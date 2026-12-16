# ngspice (SPICE / PSpice circuit simulation)

- `ngspice.js` (Emscripten ES-module glue) and `ngspice.wasm` are **ngspice 46**, the official release
  (tag `ngspice-46`, commit recorded in `BUILD.txt`), compiled to WebAssembly by `tools/spice/build-ngspice.sh`
  inside the `emscripten/emsdk:4.0.10` Docker image. Source code: https://sourceforge.net/p/ngspice/ngspice/ci/ngspice-46/tree/
  - Build changes, all in the build script: WebAssembly has no `getrusage`, `dlopen` or signals, so those
    checks are switched off; XSPICE, CIDER, OSDI and readline are not built. The glue is linked with
    `-sDYNAMIC_EXECUTION=0` (no `eval`), because Orca's plugin frames forbid evaluating strings as code.
- **Licences** (`license.ngspice.txt`): ngspice is under the Modified BSD licence (BSD-3-Clause), except
  - `src/frontend/numparam` (parameter expressions) and `src/maths/KLU` (sparse solver): LGPL-2.1 or later,
  - `src/maths/sparse`: an MIT-style licence,
  - `src/spicelib/devices/ndev`: public domain.
  XSPICE (and its GPL `table` code model) is not part of this build.
- **Replacing the engine:** both files are separate and replaceable. Rebuild them with
  `docker run --rm -v "$PWD":/src -w /src emscripten/emsdk:4.0.10 bash tools/spice/build-ngspice.sh`
  (or put your own compatible build here). The plugin loads them at run time in a worker
  (`editor/renderers/spice/worker.js`); nothing is linked into the plugin's own code.
