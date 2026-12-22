//! Shared helpers of the pixel and point kernels: JavaScript number semantics (Math.round, Math.min/max
//! with NaN, Uint8ClampedArray stores, Uint8Array stores), the turbo colour map, little-endian f32
//! output, and a few numeric side results a kernel can leave for the host (`fp_px_aux`).

use std::cell::RefCell;

thread_local! {
    static AUX: RefCell<[f64; 8]> = const { RefCell::new([0.0; 8]) };
}

/// Stores side results of the last pixel kernel (counts, ranges, bounds) for `fp_px_aux`.
pub fn set_aux(v: &[f64]) {
    AUX.with(|a| {
        let mut a = a.borrow_mut();
        *a = [0.0; 8];
        a[..v.len()].copy_from_slice(v);
    });
}

#[unsafe(no_mangle)]
pub extern "C" fn fp_px_aux(i: u32) -> f64 {
    AUX.with(|a| a.borrow().get(i as usize).copied().unwrap_or(0.0))
}

/// `Math.round`: the nearest integer, halves toward +Infinity (NaN and infinities unchanged).
#[inline]
pub fn js_round(x: f64) -> f64 {
    if !x.is_finite() {
        return x;
    }
    let f = x.floor();
    let r = if x - f >= 0.5 { f + 1.0 } else { f };
    // Math.round(-0.4) is -0
    if r == 0.0 && x < 0.0 { -0.0 } else { r }
}

/// `Math.max(a, b)` (NaN wins, +0 over -0).
#[inline]
pub fn js_max(a: f64, b: f64) -> f64 {
    if a.is_nan() || b.is_nan() {
        f64::NAN
    } else if a == b {
        if a == 0.0 && (a.is_sign_negative() && !b.is_sign_negative()) { b } else { a }
    } else if a > b {
        a
    } else {
        b
    }
}

/// `Math.min(a, b)` (NaN wins, -0 over +0).
#[inline]
pub fn js_min(a: f64, b: f64) -> f64 {
    if a.is_nan() || b.is_nan() {
        f64::NAN
    } else if a == b {
        if a == 0.0 && b.is_sign_negative() { b } else { a }
    } else if a < b {
        a
    } else {
        b
    }
}

/// A store into a Uint8ClampedArray: NaN → 0, clamped to 0…255, halves to even.
#[inline]
pub fn clamp_u8(x: f64) -> u8 {
    if !(x > 0.0) {
        0
    } else if x >= 255.0 {
        255
    } else {
        x.round_ties_even() as u8
    }
}

/// A store into a Uint8Array / Int16Array etc.: ToInt32-style truncation modulo 2^32 (low bits kept).
#[inline]
pub fn to_int32(x: f64) -> i32 {
    if !x.is_finite() {
        return 0;
    }
    let t = x.trunc();
    let m = t.rem_euclid(4294967296.0);
    m as u64 as u32 as i32
}

/// The turbo-like colour map of `ros/view/image.ts` (`turbo`), same f64 arithmetic.
#[inline]
pub fn turbo(t: f64) -> [f64; 3] {
    let x = js_min(1.0, js_max(0.0, t));
    let r = 34.61 + x * (1172.33 - x * (10793.56 - x * (33300.12 - x * (38394.49 - x * 14825.05))));
    let g = 23.31 + x * (557.33 + x * (1225.33 - x * (3574.96 - x * (1073.77 + x * 707.56))));
    let b = 27.2 + x * (3211.1 - x * (15327.97 - x * (27814.0 - x * (22569.18 - x * 6838.66))));
    [js_max(0.0, js_min(255.0, r)), js_max(0.0, js_min(255.0, g)), js_max(0.0, js_min(255.0, b))]
}

#[inline]
pub fn put_f32(out: &mut [u8], i: usize, v: f32) {
    out[i * 4..i * 4 + 4].copy_from_slice(&v.to_le_bytes());
}

#[inline]
pub fn rd_u16(b: &[u8], i: usize, little: bool) -> u16 {
    let v = [b[i], b[i + 1]];
    if little { u16::from_le_bytes(v) } else { u16::from_be_bytes(v) }
}

#[inline]
pub fn rd_u32(b: &[u8], i: usize, little: bool) -> u32 {
    let v = [b[i], b[i + 1], b[i + 2], b[i + 3]];
    if little { u32::from_le_bytes(v) } else { u32::from_be_bytes(v) }
}

#[inline]
pub fn rd_f64(b: &[u8], i: usize, little: bool) -> f64 {
    let mut v = [0u8; 8];
    v.copy_from_slice(&b[i..i + 8]);
    if little { f64::from_le_bytes(v) } else { f64::from_be_bytes(v) }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rounding() {
        assert_eq!(js_round(2.5), 3.0);
        assert_eq!(js_round(-2.5), -2.0);
        assert_eq!(js_round(0.49999999999999994), 0.0);
        assert!(js_round(-0.3).is_sign_negative());
        assert_eq!(clamp_u8(2.5), 2);
        assert_eq!(clamp_u8(3.5), 4);
        assert_eq!(clamp_u8(f64::NAN), 0);
        assert_eq!(clamp_u8(300.0), 255);
        assert_eq!(to_int32(-1.0) as u8, 255);
        assert_eq!(to_int32(256.7) as u8, 0);
    }
}
