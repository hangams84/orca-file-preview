# Rust 코어 (fpcore) · Rust core

File Preview와 Large File 확장의 계산이 많은 부분은 Rust로 작성해 WebAssembly로 컴파일한 모듈
`fpcore.wasm`(176 KB, 외부 크레이트 없음)에서 실행됩니다. 소스는 [`rust/fpcore`](../rust/fpcore), 바인딩은
[`rust/js/fpcore.ts`](../rust/js/fpcore.ts)이며 `node tools/build-rust.mjs`가 두 플러그인에 같은 파일을 복사합니다.

The compute-heavy parts of File Preview and the Large File extension run in `fpcore.wasm` (176 KB, no
third-party crates), Rust compiled to WebAssembly. Source: [`rust/fpcore`](../rust/fpcore); binding:
[`rust/js/fpcore.ts`](../rust/js/fpcore.ts); `node tools/build-rust.mjs` copies both into the two plugins.

## 동작 방식 · How it works

- 편집기 프레임은 렌더러와 함께 코어를 불러옵니다(`plugin/editor/core/wasm.ts`). Large File 워커는 처음 쓸 때 동기적으로 불러옵니다.
  The editor frame loads the core beside each renderer; the Large File worker loads it synchronously on first use.
- **모든 커널은 TypeScript 구현을 대체 경로로 유지합니다.** WebAssembly가 없거나, 코어를 불러오지 못했거나, 코어가 데이터 오류가
  아닌 이유로 실패하면 TypeScript 코드가 같은 결과를 냅니다. 데이터 오류 메시지는 TypeScript와 같습니다.
  **Every kernel keeps its TypeScript implementation as the fallback** (no WebAssembly, the module failed to load, or
  a failure other than a data error); data errors carry the TypeScript code's messages.
- 끄기 · Off switch: `globalThis.__fpNoWasm = true` (테스트용 · for tests). 편집기는 `document.body.dataset.core`에 상태(`rust` / `off` / 이유 · reason)를 남깁니다.

## 커널과 동일성 검사 · Kernels and parity

`node tools/rust-parity.mjs`는 각 입력(저장소 샘플, 합성 데이터, 손상·잘림·용량 초과 입력)을 TypeScript와 Rust로
모두 실행해 **출력 바이트 또는 오류 메시지가 같은지** 확인합니다. 이번 측정: **44,805 / 44,805 동일**.
`tools/rust-parity.mjs` runs every input through both and requires identical bytes or the identical error:
**44,805 / 44,805 identical**.

| 커널 · Kernel | Rust 모듈 · module | 쓰는 곳 · Used by | 동일 · Identical |
| --- | --- | --- | --- |
| LZ4 블록·프레임, xxHash32 · LZ4 block/frame, xxHash32 | `lz4` | ROS 1 bag · MCAP 청크, Large File MCAP 쓰기 · chunks, Large File MCAP writer | 488 / 488 |
| LZ4 (추가 경계 사례 · edge cases) | `lz4` |  | 1,438 / 1,438 |
| zstd (일괄·스트리밍 · one-shot and streaming) | `zstd` | MCAP 청크, `.db3.zstd` `.mcap.zstd`, Large File (Node 내장 zstd가 없을 때 · when Node has none) | 35,248 / 35,248 |
| bzip2 | `bzip2` | ROS 1 bz2 청크 · chunks, `.xcf.bz2` | 5,050 / 5,050 |
| xz, LZMA, LZMA2 | `xz.rs, lzma.rs` | `.xcf.xz`, EPLAN 7z (`.edz` `.zw1`) | 979 / 979 |
| BC1–BC7, BC6H (HDR) | `bc` | DDS, Unity 텍스처 · textures | 517 / 517 |
| ROS 영상 변환·점유 격자·PointCloud2 필드 · image conversion, occupancy grid, PointCloud2 fields | `rosview` | ROS 로그 패널 · ROS log panels | 373 / 373 |
| 영상 축소·PNG 스캔라인·점군 표본 추출 · downscale, PNG scanlines, cloud subsampling | `rosmsg, boxscale` | Large File ROS 개요 · overview | 206 / 206 |
| 큰 PNG·BMP·JPEG 축소 · large image reduction | `boxscale, px` | Large File 이미지 · images | 144 / 144 |
| GIMP 레이어 혼합(채널별·픽셀 단위 모드) · layer blending | `blend` | `.xcf` `.ora` | 362 / 362 |

브라우저에서는 `node tools/harness/rust-core.mjs [--engine webkit]`가 샘플마다 코어를 켜고 끈 두 화면의 텍스트와 캔버스 픽셀이 같은지
확인합니다(Chromium · WebKit).
In the browser, `tools/harness/rust-core.mjs` renders each sample with and without the core and compares text and
canvas pixels (Chromium and WebKit).

TypeScript로 남긴 것 · Left on TypeScript: 일반 모드 GIMP 혼합과 일부 단순 모드(복사 비용 때문에 이득 없음 · no gain once copies count),
점군 파일 리더(PCD·LAS·PLY, 일반 JS 워커 · plain-JS worker), XCF RLE 타일(64×64 단위 · per tile).
PNG 인코딩은 zlib가 대부분의 시간을 차지해 차이가 거의 없습니다 · PNG encoding is dominated by zlib (about ×1.0).

## 속도 · Speed

v24.22.0, 이 PC에서 측정(입력 복사 포함). 시간은 한 번 실행한 밀리초 · ms per run, copies in and out of the core included.

| 그룹 · Group | 입력 · Input | TypeScript ms | Rust ms | 배율 · Speed-up |
| --- | --- | ---: | ---: | ---: |
| lz4 | frame decode, samples 20.9 MB | 22.0 | 7.2 | ×3.05 |
| lz4 | frame decode (Large File copy) | 21.1 | 7.2 | ×2.94 |
| lz4 | frame compress | 39.3 | 16.5 | ×2.38 |
| lz4 | xxh32 | 22.1 | 3.8 | ×5.85 |
| bzip2 | decode samples 8.0 MB, -9 | 355 | 142 | ×2.50 |
| bzip2 | decode samples 8.0 MB, -9 (Large File copy) | 356 | 142 | ×2.50 |
| bzip2 | decode samples 3.0 MB, -1 | 207 | 136 | ×1.52 |
| bzip2 | decode samples 3.0 MB, -1 (Large File copy) | 209 | 76.7 | ×2.73 |
| bzip2 | decode runs 2 MB, -9 | 22.9 | 10.7 | ×2.15 |
| bzip2 | decode runs 2 MB, -9 (Large File copy) | 22.5 | 10.7 | ×2.10 |
| gimp | 3000×2000, five layers (soft light, hue, multiply, normal) | 982 | 623 | ×1.58 |
| gimp | 2000×1500, mode 28 over normal | 78.4 | 79.6 | ×0.99 |
| gimp | 2000×1500, mode 3 over normal | 197 | 192 | ×1.02 |
| gimp | 2000×1500, mode 30 over normal | 202 | 119 | ×1.70 |
| gimp | 2000×1500, mode 23 over normal | 241 | 147 | ×1.64 |
| gimp | 2000×1500, mode 45 over normal | 212 | 119 | ×1.79 |
| gimp | 2000×1500, mode 37 over normal | 293 | 198 | ×1.48 |
| gimp | 2000×1500, mode 39 over normal | 435 | 247 | ×1.76 |
| lfimage | png RGB 4000×3000 /2 (with inflate) | 427 | 234 | ×1.83 |
| lfimage | png RGBA 4000×3000 Paeth /4 (with inflate) | 696 | 309 | ×2.26 |
| lfimage | bmp 24 bit 4000×3000 /2 (with file reads) | 120 | 94.5 | ×1.27 |
| lfimage | encodePng 2000×2000 (with zlib) | 210 | 195 | ×1.08 |
| lfimage | jpeg 3000×2000 → 1000 (with jpeg-js) | 855 | 824 | ×1.04 |
| lz4-extra | compress frame 4.3 MB, two blocks | 3.8 | 0.9 | ×4.34 |
| lz4-extra | compress block 1 MB of samples | 2.3 | 0.9 | ×2.68 |
| lz4-extra | decode block 1 MB of samples | 1.5 | 0.4 | ×3.85 |
| bc | bc7 2048×2048 | 147 | 53.8 | ×2.74 |
| bc | bc1 2048×2048 | 67.3 | 17.5 | ×3.85 |
| bc | bc3 2048×2048 | 252 | 81.8 | ×3.09 |
| bc | bc5 2048×2048 | 94.9 | 20.4 | ×4.66 |
| bc | bc6h 1024×1024 | 84.3 | 23.1 | ×3.65 |
| rosview | bayer_rggb8 1920×1080 | 158 | 15.5 | ×10.23 |
| rosview | bayer_grbg16 1920×1080 | 156 | 16.5 | ×9.41 |
| rosview | yuv422 1920×1080 | 71.7 | 35.2 | ×2.04 |
| rosview | rgb8 1920×1080 | 7.0 | 3.8 | ×1.87 |
| rosview | bgra8 1920×1080 | 7.3 | 4.0 | ×1.82 |
| rosview | mono8 1920×1080 | 5.1 | 2.7 | ×1.89 |
| rosview | 16UC1 1920×1080 | 72.7 | 50.2 | ×1.45 |
| rosview | 32FC1 1920×1080 | 69.1 | 47.2 | ×1.46 |
| rosview | mono16 1920×1080 | 45.7 | 33.3 | ×1.37 |
| rosview | occupancy 4000×4000 | 160 | 19.3 | ×8.31 |
| rosview | cloud 1M points, intensity | 17.2 | 11.8 | ×1.45 |
| rosview | cloud 1M points, rgb | 12.8 | 8.0 | ×1.60 |
| rosview | cloud 250k points, z colour | 14.7 | 10.0 | ×1.47 |
| rosmsg | downscale rgb8 1920×1080 /2 | 38.3 | 29.1 | ×1.32 |
| rosmsg | downscale bgr8 1920×1080 /4 | 27.0 | 20.4 | ×1.32 |
| rosmsg | downscale 16UC1 1920×1080 /2 | 306 | 33.5 | ×9.12 |
| rosmsg | downscale 32FC1 1920×1080 /2 | 35.8 | 17.6 | ×2.03 |
| rosmsg | downscale mono8 1920×1080 /3 | 21.7 | 12.6 | ×1.73 |
| rosmsg | png bgr8 960×540 (with zlib) | 28.7 | 28.7 | ×1.00 |
| rosmsg | png mono8 960×540 (with zlib) | 9.7 | 9.9 | ×0.98 |
| rosmsg | subsample 1M points (16 B) /4 | 13.4 | 3.3 | ×4.09 |
| rosmsg | subsample 1M points (48 B) /2 | 27.9 | 19.6 | ×1.43 |
| xz | xz p6.xz, 8.0 MB | 268 | 100 | ×2.67 |
| xz | xz p1-sha.xz, 8.0 MB | 308 | 116 | ×2.65 |
| xz | xz lc0lp2-none.xz, 8.0 MB | 278 | 102 | ×2.72 |
| xz | xz delta.xz, 8.0 MB | 298 | 111 | ×2.69 |
| xz | xz two.xz, 8.0 MB | 286 | 113 | ×2.53 |
| xz | lzma2 raw, 8.0 MB | 243 | 101 | ×2.40 |
| xz | lzma2 raw lc=4 | 270 | 126 | ×2.15 |
| xz | lzma raw, 8.0 MB | 244 | 104 | ×2.34 |
| xz | lzma raw lc=1 lp=3 pb=3 | 257 | 111 | ×2.31 |
| zstd | time one-shot 8 MB level 3 | 200 | 10.2 | ×19.58 |
| zstd | time one-shot 8 MB level 3 (sized) | 296 | 10.7 | ×27.74 |
| zstd | time stream 8 MB level 3 | 227 | 15.0 | ×15.13 |
| zstd | time one-shot 8 MB level 19 | 196 | 20.7 | ×9.46 |
| zstd | time one-shot 8 MB level 19 (sized) | 305 | 13.9 | ×21.93 |
| zstd | time stream 8 MB level 19 | 325 | 18.0 | ×18.07 |
| zstd | time one-shot 8 MB level 1, no content size, checksum | 253 | 13.3 | ×19.05 |
| zstd | time stream 8 MB level 1, no content size, checksum | 253 | 22.2 | ×11.40 |
| zstd | time one-shot 8 MB long-distance matching, window 2^24 | 216 | 11.1 | ×19.44 |
| zstd | time one-shot 8 MB long-distance matching, window 2^24 (sized) | 344 | 12.2 | ×28.21 |
| zstd | time stream 8 MB long-distance matching, window 2^24 | 259 | 16.4 | ×15.75 |
| zstd | time stream demo-ros2.db3.zstd | 93.7 | 6.2 | ×15.17 |
| zstd | time one-shot all MCAP chunks (10) | 153 | 5.6 | ×27.25 |

## 빌드 · Build

```sh
node tools/build-rust.mjs                # cargo test + wasm32 release build, copies into both plugins
node tools/build-rust.mjs --check        # committed copies in sync (no build)
node tools/build-rust.mjs --rebuild-check  # a fresh build equals the committed module byte for byte
node tools/rust-parity.mjs               # parity + timing
```

툴체인은 `rust/rust-toolchain.toml`로 고정됩니다(rustup, `wasm32-unknown-unknown`). CI: `.github/workflows/rust-core.yml` (Ubuntu · Windows).
The toolchain is pinned by `rust/rust-toolchain.toml`; CI builds on Ubuntu and Windows and requires the same bytes.
