//! Memory exchange with the JavaScript host.

use std::cell::RefCell;

thread_local! {
    static RESULT: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
    static ERROR: RefCell<String> = const { RefCell::new(String::new()) };
}

/// A kernel failure: the message the host shows (same text as the TypeScript implementation).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct KernelError(pub String);

impl KernelError {
    pub fn new(msg: impl Into<String>) -> Self {
        KernelError(msg.into())
    }
}

impl std::fmt::Display for KernelError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}

pub type KResult<T> = Result<T, KernelError>;

/// Stores a kernel's outcome: the bytes in the result buffer (0) or the message (1).
pub fn finish(r: KResult<Vec<u8>>) -> i32 {
    match r {
        Ok(v) => {
            RESULT.with(|b| *b.borrow_mut() = v);
            0
        }
        Err(e) => fail(e),
    }
}

pub fn fail(e: KernelError) -> i32 {
    RESULT.with(|b| *b.borrow_mut() = Vec::new());
    ERROR.with(|m| *m.borrow_mut() = e.0);
    1
}

/// # Safety
/// `ptr` / `len` must describe memory obtained from `fp_alloc` that the host filled.
pub unsafe fn input<'a>(ptr: *const u8, len: usize) -> &'a [u8] {
    if len == 0 { &[] } else { unsafe { std::slice::from_raw_parts(ptr, len) } }
}

#[unsafe(no_mangle)]
pub extern "C" fn fp_alloc(len: usize) -> *mut u8 {
    let mut v = Vec::<u8>::with_capacity(len.max(1));
    let p = v.as_mut_ptr();
    std::mem::forget(v);
    p
}

/// # Safety
/// `ptr` must come from `fp_alloc(len)` and not have been freed.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn fp_free(ptr: *mut u8, len: usize) {
    if !ptr.is_null() {
        drop(unsafe { Vec::from_raw_parts(ptr, 0, len.max(1)) });
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn fp_result_ptr() -> *const u8 {
    RESULT.with(|b| b.borrow().as_ptr())
}

#[unsafe(no_mangle)]
pub extern "C" fn fp_result_len() -> usize {
    RESULT.with(|b| b.borrow().len())
}

#[unsafe(no_mangle)]
pub extern "C" fn fp_result_clear() {
    RESULT.with(|b| *b.borrow_mut() = Vec::new());
}

#[unsafe(no_mangle)]
pub extern "C" fn fp_error_ptr() -> *const u8 {
    ERROR.with(|m| m.borrow().as_ptr())
}

#[unsafe(no_mangle)]
pub extern "C" fn fp_error_len() -> usize {
    ERROR.with(|m| m.borrow().len())
}

/// ABI version: the host refuses a core whose version it does not know.
#[unsafe(no_mangle)]
pub extern "C" fn fp_abi_version() -> u32 {
    1
}
