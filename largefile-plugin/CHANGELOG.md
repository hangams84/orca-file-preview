# Changelog — File Preview Large File Extension

## 1.0.1

Version numbers restart at 1.0.1, together with File Preview 1.0.1.

- **Rust compute core.** The worker loads `vendor/fpcore/fpcore.wasm`, the same Rust core File Preview uses (MIT, no third-party crates). It runs:
  - LZ4 decoding and compression, and xxHash32;
  - bzip2 for ROS 1 bz2 chunks;
  - zstd, when Node has no built-in zstd;
  - image downscaling and PNG scanline packing;
  - PointCloud2 subsampling;
  - the PNG, BMP and JPEG reduction of large images.

  The output is byte-identical to the TypeScript code, which stays as the fallback. Overviews derived from the demo bags are identical with and without the core.
- **Fixed:** a PNG whose zlib stream fails at its end no longer hangs the image reduction. It is reported as damaged.

## 0.2.0

**ROS bags.** A built-in **ROS bag** engine turns multi-GB ROS 1 and ROS 2 recordings into one MCAP under
the size budget, which File Preview's ROS log viewer opens with synchronized playback.

- Inputs: ROS 1 `.bag` (uncompressed, bz2 or lz4 chunks; with or without index), `.mcap`, rosbag2 `.db3`
  (Humble files without stored definitions included), whole-file `.db3.zstd` / `.mcap.zstd`, and rosbag2
  bag folders (`metadata.yaml` or any split file: all splits merged into one timeline).
- Reading is streamed: indexes and chunk/message indexes when present, a linear scan otherwise. Only the
  messages that are kept are read. Progress and cancellation as for the other engines.
- The panel first shows the facts: format, duration, messages, notes, and per topic the type, count,
  rate and bytes. Then pick a mode and the topics:
  - **Overview** — the whole duration. Small topics in full when they fit, large ones thinned evenly;
    raw images box-downscaled and, if smaller, stored as PNG `CompressedImage` (8-bit only);
    `PointCloud2` thinned and its points subsampled. A per-topic report shows what was kept.
  - **Time window** — start and end in seconds or percent, every message byte for byte. When it does not
    fit, the message says how much would fit and which large topics to leave out.
  - **Topics** — checkboxes, in both modes.
- Output keeps encodings and schemas (`ros1`/`ros1msg`, `cdr`/`ros2msg`/`ros2idl`); for Humble `.db3`
  files the built-in ROS 2 definitions of common types are embedded. Chunked MCAP with summary, chunk
  indexes and statistics; lz4 chunks for the overview, zstd for windows (Node's zlib), stored when that
  is not smaller.
- Output names `name.overview.mcap`, `name.t120-300.mcap` (`.2of4` when topics were left out); mode,
  window and topics are part of the cache key.
- Measured on 2.3 GB synthetic bags: overview in about 1.5 s and under 160 MB memory for `.bag`, MCAP
  and `.db3` ([evidence](docs/evidence/README.md#ros-bags-020)).
- New vendored library: fzstd 0.1.1 (MIT), used when Node has no Zstandard.
- New tools: `tools/make-big-ros-bags.py` (synthetic bags), `tools/measure-ros.ts`.

## 0.1.0

First release: built-in and external engines for 3D, Office, PDF, images, video, audio, AI models and
KiCad; the Large Text viewer; the preview cache.
