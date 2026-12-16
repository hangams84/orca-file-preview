#!/usr/bin/env bash
# Builds ngspice (the official ngspice-46 release, BSD-3-Clause) as WebAssembly for the PSpice
# preview: plugin/vendor/ngspice/ngspice.js (ES module glue) + ngspice.wasm. Runs inside the emscripten/emsdk Docker
# image, so the build needs nothing installed beyond Docker:
#
#   docker run --rm -v "$PWD":/src -w /src emscripten/emsdk:4.0.10 bash tools/spice/build-ngspice.sh
#
# The plugin frame refuses eval and blob: scripts, so the glue is built with DYNAMIC_EXECUTION=0
# and the .wasm is a separate file the worker fetches. ngspice runs its batch mode (`ngspice -b`)
# once per module instance; the worker makes a fresh instance from the compiled module per run.
set -euo pipefail
TAG=ngspice-46
REPO=https://git.code.sf.net/p/ngspice/ngspice
OUT="${OUT:-plugin/vendor/ngspice}"
WORK="${WORK:-/tmp/ngspice-build}"

apt-get update -qq >/dev/null && apt-get install -y -qq autoconf automake libtool bison flex >/dev/null
rm -rf "$WORK" && mkdir -p "$WORK"
git clone --branch "$TAG" --depth 1 "$REPO" "$WORK/ngspice"
cd "$WORK/ngspice"
git rev-parse HEAD > "$WORK/commit.txt"

# WebAssembly has no getrusage, dlopen or POSIX signals.
sed -i 's/AC_CHECK_FUNCS(\[time getrusage\])/AC_CHECK_FUNCS([time])/' configure.ac
sed -i 's/-Wno-unused-but-set-variable/-Wno-unused-const-variable/g' configure.ac
sed -i 's/sh_vecinit(void/sh_vecinit(int/' src/frontend/outitf.c || true
sed -i 's/#ifdef HAVE_DLFCN_H/#if 0 \/* no dlopen in WebAssembly *\//' src/main.c || true

./autogen.sh >/dev/null
mkdir -p build && cd build
CFLAGS="-O2 -DEMSCRIPTEN" LDFLAGS="-O2" emconfigure ../configure \
  --host=wasm32-unknown-emscripten --enable-static --disable-shared \
  --with-readline=no --without-x --disable-debug --disable-openmp --disable-xspice \
  --disable-cider --with-klu=yes --with-fftw=no --enable-osdi=no --enable-pthread=no \
  ac_cv_func_malloc_0_nonnull=yes ac_cv_func_realloc_0_nonnull=yes >/dev/null

LINK="-O2 -s MODULARIZE=1 -s EXPORT_ES6=1 -s EXPORT_NAME=createNgspice -s ENVIRONMENT=web,worker,node \
 -s INVOKE_RUN=0 -s EXIT_RUNTIME=0 -s ALLOW_MEMORY_GROWTH=1 -s INITIAL_MEMORY=64MB -s STACK_SIZE=8MB \
 -s SUPPORT_LONGJMP=emscripten -s ERROR_ON_UNDEFINED_SYMBOLS=0 -s DYNAMIC_EXECUTION=0 -s FILESYSTEM=1 \
 -s EXPORTED_RUNTIME_METHODS=FS,callMain -s ASSERTIONS=0"
emmake make -j"$(nproc)" LDFLAGS="$LINK" >/dev/null
cd /src
mkdir -p "$OUT"
JS="$WORK/ngspice/build/src/ngspice"
[ -f "$JS.js" ] && JS="$JS.js"
cp "$JS" "$OUT/ngspice.js"
cp "$WORK/ngspice/build/src/ngspice.wasm" "$OUT/ngspice.wasm"
cp "$WORK/ngspice/COPYING" "$OUT/license.ngspice.txt"
echo "ngspice $TAG, commit $(cat "$WORK/commit.txt"), emscripten $(emcc --version | head -1)" > "$OUT/BUILD.txt"
ls -la "$OUT"
