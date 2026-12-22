// Writes docs/rust-core.md (Korean + English) from a rust-parity result file:
//   node tools/rust-report.mjs docs/evidence/round-12/rust-parity.json
import { readFileSync, writeFileSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const src = process.argv[2]
if (!src) throw new Error('usage: node tools/rust-report.mjs <rust-parity.json>')
const data = JSON.parse(readFileSync(join(ROOT, src), 'utf8'))
const { node, results } = data
// older files list every case; compact ones carry per-group counts
const groups = data.groups ?? Object.fromEntries([...new Set(results.map((r) => r.group))].map((g) => [g, { cases: results.filter((r) => r.group === g).length, identical: results.filter((r) => r.group === g && r.ok).length }]))
const wasmKb = (statSync(join(ROOT, 'plugin/vendor/fpcore/fpcore.wasm')).size / 1024).toFixed(0)

const KERNELS = [
  ['lz4', 'lz4', 'LZ4 블록·프레임, xxHash32 · LZ4 block/frame, xxHash32', 'ROS 1 bag · MCAP 청크, Large File MCAP 쓰기 · chunks, Large File MCAP writer'],
  ['lz4-extra', 'lz4', 'LZ4 (추가 경계 사례 · edge cases)', ''],
  ['zstd', 'zstd', 'zstd (일괄·스트리밍 · one-shot and streaming)', 'MCAP 청크, `.db3.zstd` `.mcap.zstd`, Large File (Node 내장 zstd가 없을 때 · when Node has none)'],
  ['bzip2', 'bzip2', 'bzip2', 'ROS 1 bz2 청크 · chunks, `.xcf.bz2`'],
  ['xz', 'xz.rs, lzma.rs', 'xz, LZMA, LZMA2', '`.xcf.xz`, EPLAN 7z (`.edz` `.zw1`)'],
  ['bc', 'bc', 'BC1–BC7, BC6H (HDR)', 'DDS, Unity 텍스처 · textures'],
  ['rosview', 'rosview', 'ROS 영상 변환·점유 격자·PointCloud2 필드 · image conversion, occupancy grid, PointCloud2 fields', 'ROS 로그 패널 · ROS log panels'],
  ['rosmsg', 'rosmsg, boxscale', '영상 축소·PNG 스캔라인·점군 표본 추출 · downscale, PNG scanlines, cloud subsampling', 'Large File ROS 개요 · overview'],
  ['lfimage', 'boxscale, px', '큰 PNG·BMP·JPEG 축소 · large image reduction', 'Large File 이미지 · images'],
  ['gimp', 'blend', 'GIMP 레이어 혼합(채널별·픽셀 단위 모드) · layer blending', '`.xcf` `.ora`']
]

const fmt = (ms) => (ms >= 100 ? ms.toFixed(0) : ms.toFixed(1))
const rows = []
for (const [g, mod, what, where] of KERNELS) {
  const c = groups[g]
  if (!c) continue
  rows.push(`| ${what} | \`${mod}\` | ${where} | ${c.identical.toLocaleString('en')} / ${c.cases.toLocaleString('en')} |`)
}
const timed = results.filter((r) => r.tsMs && r.rsMs)
const bench = timed.map((r) => `| ${r.group} | ${r.name} | ${fmt(r.tsMs)} | ${fmt(r.rsMs)} | ×${r.speedup.toFixed(2)} |`)
const total = Object.values(groups).reduce((a, c) => a + c.cases, 0)
const same = Object.values(groups).reduce((a, c) => a + c.identical, 0)

const md = `# Rust 코어 (fpcore) · Rust core

File Preview와 Large File 확장의 계산이 많은 부분은 Rust로 작성해 WebAssembly로 컴파일한 모듈
\`fpcore.wasm\`(${wasmKb} KB, 외부 크레이트 없음)에서 실행됩니다. 소스는 [\`rust/fpcore\`](../rust/fpcore), 바인딩은
[\`rust/js/fpcore.ts\`](../rust/js/fpcore.ts)이며 \`node tools/build-rust.mjs\`가 두 플러그인에 같은 파일을 복사합니다.

The compute-heavy parts of File Preview and the Large File extension run in \`fpcore.wasm\` (${wasmKb} KB, no
third-party crates), Rust compiled to WebAssembly. Source: [\`rust/fpcore\`](../rust/fpcore); binding:
[\`rust/js/fpcore.ts\`](../rust/js/fpcore.ts); \`node tools/build-rust.mjs\` copies both into the two plugins.

## 동작 방식 · How it works

- 편집기 프레임은 렌더러와 함께 코어를 불러옵니다(\`plugin/editor/core/wasm.ts\`). Large File 워커는 처음 쓸 때 동기적으로 불러옵니다.
  The editor frame loads the core beside each renderer; the Large File worker loads it synchronously on first use.
- **모든 커널은 TypeScript 구현을 대체 경로로 유지합니다.** WebAssembly가 없거나, 코어를 불러오지 못했거나, 코어가 데이터 오류가
  아닌 이유로 실패하면 TypeScript 코드가 같은 결과를 냅니다. 데이터 오류 메시지는 TypeScript와 같습니다.
  **Every kernel keeps its TypeScript implementation as the fallback** (no WebAssembly, the module failed to load, or
  a failure other than a data error); data errors carry the TypeScript code's messages.
- 끄기 · Off switch: \`globalThis.__fpNoWasm = true\` (테스트용 · for tests). 편집기는 \`document.body.dataset.core\`에 상태(\`rust\` / \`off\` / 이유 · reason)를 남깁니다.

## 커널과 동일성 검사 · Kernels and parity

\`node tools/rust-parity.mjs\`는 각 입력(저장소 샘플, 합성 데이터, 손상·잘림·용량 초과 입력)을 TypeScript와 Rust로
모두 실행해 **출력 바이트 또는 오류 메시지가 같은지** 확인합니다. 이번 측정: **${same.toLocaleString('en')} / ${total.toLocaleString('en')} 동일**.
\`tools/rust-parity.mjs\` runs every input through both and requires identical bytes or the identical error:
**${same.toLocaleString('en')} / ${total.toLocaleString('en')} identical**.

| 커널 · Kernel | Rust 모듈 · module | 쓰는 곳 · Used by | 동일 · Identical |
| --- | --- | --- | --- |
${rows.join('\n')}

브라우저에서는 \`node tools/harness/rust-core.mjs [--engine webkit]\`가 샘플마다 코어를 켜고 끈 두 화면의 텍스트와 캔버스 픽셀이 같은지
확인합니다(Chromium · WebKit).
In the browser, \`tools/harness/rust-core.mjs\` renders each sample with and without the core and compares text and
canvas pixels (Chromium and WebKit).

TypeScript로 남긴 것 · Left on TypeScript: 일반 모드 GIMP 혼합과 일부 단순 모드(복사 비용 때문에 이득 없음 · no gain once copies count),
점군 파일 리더(PCD·LAS·PLY, 일반 JS 워커 · plain-JS worker), XCF RLE 타일(64×64 단위 · per tile).
PNG 인코딩은 zlib가 대부분의 시간을 차지해 차이가 거의 없습니다 · PNG encoding is dominated by zlib (about ×1.0).

## 속도 · Speed

${node}, 이 PC에서 측정(입력 복사 포함). 시간은 한 번 실행한 밀리초 · ms per run, copies in and out of the core included.

| 그룹 · Group | 입력 · Input | TypeScript ms | Rust ms | 배율 · Speed-up |
| --- | --- | ---: | ---: | ---: |
${bench.join('\n')}

## 빌드 · Build

\`\`\`sh
node tools/build-rust.mjs                # cargo test + wasm32 release build, copies into both plugins
node tools/build-rust.mjs --check        # committed copies in sync (no build)
node tools/build-rust.mjs --rebuild-check  # a fresh build equals the committed module byte for byte
node tools/rust-parity.mjs               # parity + timing
\`\`\`

툴체인은 \`rust/rust-toolchain.toml\`로 고정됩니다(rustup, \`wasm32-unknown-unknown\`). CI: \`.github/workflows/rust-core.yml\` (Ubuntu · Windows).
The toolchain is pinned by \`rust/rust-toolchain.toml\`; CI builds on Ubuntu and Windows and requires the same bytes.
`
writeFileSync(join(ROOT, 'docs/rust-core.md'), md)
console.log(`docs/rust-core.md: ${KERNELS.length} kernel groups, ${timed.length} timings, ${same}/${total} identical`)
