# Vendored libraries

Copied unmodified from their npm packages (see [`../THIRD_PARTY_NOTICES.md`](../THIRD_PARTY_NOTICES.md)
for versions and licences). Everything is loaded from this folder; nothing is downloaded.

| Folder | Package | Files | Change |
|---|---|---|---|
| `pdf-lib/` | `pdf-lib@1.17.1` | `dist/pdf-lib.esm.min.js` | none; `pdf-lib.esm.min.d.ts` is a hand-written type stub |
| `jpeg-js/` | `jpeg-js@0.4.4` | `lib/decoder.js`, `lib/encoder.js` | renamed to `.cjs` |
| `fzstd/` | `fzstd@0.1.1` | `esm/index.mjs`, `lib/index.d.ts` | renamed to `fzstd.js`, `fzstd.d.ts` |
| `occt/` | `occt-import-js@0.0.23` | `dist/occt-import-js.js`, `dist/occt-import-js.wasm` | `.js` renamed to `.cjs` |

The renames make Node load the CommonJS files with `createRequire` from the plugin's ES modules.
The vendored code runs only in the trusted worker (Node), never in the panel or viewer frames.
