# Test inputs for tools/rust-parity/xz.mjs: compresses one file with Python's lzma module (liblzma).
#   python xz-gen.py <input> <out-dir>
# Writes <name>.xz variants (check types, delta filter, two streams with padding), raw LZMA2, and raw
# LZMA (7z style: <name>.props holds the 5 property bytes, <name>.lzma the data).
import lzma
import sys
from pathlib import Path

src = Path(sys.argv[1]).read_bytes()
out = Path(sys.argv[2])
out.mkdir(parents=True, exist_ok=True)


def put(name, data):
    (out / name).write_bytes(data)


put("p6.xz", lzma.compress(src, format=lzma.FORMAT_XZ, check=lzma.CHECK_CRC64, preset=6))
put("p1-sha.xz", lzma.compress(src, format=lzma.FORMAT_XZ, check=lzma.CHECK_SHA256, preset=1))
put("lc0lp2-none.xz", lzma.compress(src, format=lzma.FORMAT_XZ, check=lzma.CHECK_NONE, filters=[{"id": lzma.FILTER_LZMA2, "preset": 3, "lc": 0, "lp": 2, "pb": 0}]))
put("delta.xz", lzma.compress(src, format=lzma.FORMAT_XZ, check=lzma.CHECK_CRC32, filters=[{"id": lzma.FILTER_DELTA, "dist": 4}, {"id": lzma.FILTER_LZMA2, "preset": 2}]))
half = len(src) // 2
put("two.xz", lzma.compress(src[:half], format=lzma.FORMAT_XZ) + b"\0" * 8 + lzma.compress(src[half:], format=lzma.FORMAT_XZ, check=lzma.CHECK_CRC32))
put("raw.lzma2", lzma.compress(src, format=lzma.FORMAT_RAW, filters=[{"id": lzma.FILTER_LZMA2, "preset": 6}]))
put("raw-lc4.lzma2", lzma.compress(src, format=lzma.FORMAT_RAW, filters=[{"id": lzma.FILTER_LZMA2, "preset": 1, "lc": 4, "lp": 0, "pb": 1}]))
# .lzma (alone): props byte, dictionary size (4), size (8), then the data with an end marker
alone = lzma.compress(src, format=lzma.FORMAT_ALONE, preset=6)
put("raw.props", alone[:5])
put("raw.lzma", alone[13:])
alone = lzma.compress(src, format=lzma.FORMAT_ALONE, filters=[{"id": lzma.FILTER_LZMA1, "preset": 2, "lc": 1, "lp": 3, "pb": 3}])
put("lp3.props", alone[:5])
put("lp3.lzma", alone[13:])
