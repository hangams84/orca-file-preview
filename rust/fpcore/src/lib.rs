//! File Preview compute core, compiled to `wasm32-unknown-unknown` and shared by both Orca plugins
//! (File Preview in the browser frame, the Large File extension in its Node worker).
//!
//! ABI (plain C, no wasm-bindgen): the host copies input into memory from `fp_alloc`, calls a kernel,
//! which answers 0 on success or a non-zero error code. A kernel's output is left in one result buffer
//! (`fp_result_ptr` / `fp_result_len`) until the next kernel call or `fp_result_clear`; an error's
//! message is at `fp_error_ptr` / `fp_error_len` (UTF-8).
//!
//! Every kernel is a port of the plugin's TypeScript implementation with the same output and the same
//! error messages; the TypeScript code stays as the fallback when WebAssembly is unavailable.

pub mod abi;
// ---- lz4 ----
pub mod lz4;
// ---- pixel and point kernels ----
pub mod px;
pub mod bc;
pub mod rosview;
pub mod rosmsg;
pub mod boxscale;
pub mod blend;

// ---- bzip2 ----
pub mod bzip2;

// ---- xz / lzma ----
pub mod lzma;
pub mod xz;

// ---- zstd ----
pub mod zstd;
