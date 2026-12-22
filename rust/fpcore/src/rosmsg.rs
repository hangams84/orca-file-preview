//! The Large File extension's ROS overview rewriting (`largefile-plugin/worker/lib/ros/msgs.ts`):
//! box-filter downscaling of raw images (`downscaleImage`), the filtered PNG scanlines of `imageToPng`
//! (before zlib, which stays Node's), and point subsampling (`subsampleCloud`).

use crate::abi::{KResult, KernelError, finish, input};
use crate::px::js_round;

/// Channel kind: 1 u8, 2 u16, 3 i16, 4 f32.
const U8: u32 = 1;
const U16: u32 = 2;
const I16: u32 = 3;
const F32: u32 = 4;

/// `downscaleImage`'s pixel loop: averages `f`×`f` blocks, little-endian output with a packed step.
/// Integer channels sum exactly in i64 (the TypeScript f64 sums of integers are exact too).
#[allow(clippy::too_many_arguments)]
pub fn downscale(src: &[u8], width: u64, height: u64, step: u64, f: u64, ch: usize, kind: u32, little: bool) -> KResult<Vec<u8>> {
    if f < 2 || !(1..=4).contains(&ch) || !(U8..=F32).contains(&kind) {
        return Err(KernelError::new("downscale: bad arguments"));
    }
    let depth = match kind {
        U8 => 1,
        U16 | I16 => 2,
        _ => 4,
    };
    let ow = (width / f).max(1) as usize;
    let oh = (height / f).max(1) as usize;
    let bpp = ch * depth;
    let mut out = vec![0u8; ow * oh * bpp];
    let len = src.len() as u64;
    let rd16 = |p: usize| -> u16 { if little { u16::from_le_bytes([src[p], src[p + 1]]) } else { u16::from_be_bytes([src[p], src[p + 1]]) } };
    let rd32 = |p: usize| -> f32 {
        let b = [src[p], src[p + 1], src[p + 2], src[p + 3]];
        f32::from_bits(if little { u32::from_le_bytes(b) } else { u32::from_be_bytes(b) })
    };
    for y in 0..oh {
        for x in 0..ow {
            let mut iacc = [0i64; 4];
            let mut facc = [0f64; 4];
            let mut valid: i64 = 0;
            let mut n: i64 = 0;
            let x0 = x as u64 * f;
            // columns inside the image; past the data, every later pixel of the row is too
            let cols = f.min(width.saturating_sub(x0));
            for dy in 0..f {
                let sy = y as u64 * f + dy;
                if sy >= height {
                    break;
                }
                let row = sy * step;
                for dx in 0..cols {
                    let p = row + (x0 + dx) * bpp as u64;
                    if p + bpp as u64 > len {
                        break;
                    }
                    let p = p as usize;
                    n += 1;
                    valid += 1;
                    match kind {
                        U8 => {
                            for c in 0..ch {
                                iacc[c] += src[p + c] as i64;
                            }
                        }
                        U16 => {
                            for c in 0..ch {
                                iacc[c] += rd16(p + c * 2) as i64;
                            }
                        }
                        I16 => {
                            for c in 0..ch {
                                iacc[c] += rd16(p + c * 2) as i16 as i64;
                            }
                        }
                        _ => {
                            for c in 0..ch {
                                let v = rd32(p + c * 4) as f64;
                                if v.is_finite() {
                                    facc[c] += v;
                                } else if ch == 1 {
                                    valid -= 1;
                                }
                            }
                        }
                    }
                }
            }
            let o = (y * ow + x) * bpp;
            for c in 0..ch {
                let avg = if n != 0 { js_round(iacc[c] as f64 / n as f64) } else { 0.0 };
                match kind {
                    U8 => out[o + c] = avg as i64 as u8,
                    U16 => out[o + c * 2..o + c * 2 + 2].copy_from_slice(&(avg as i64 as u16).to_le_bytes()),
                    I16 => out[o + c * 2..o + c * 2 + 2].copy_from_slice(&(avg as i64 as i16).to_le_bytes()),
                    _ => {
                        let v = if valid != 0 { (facc[c] / valid as f64) as f32 } else { f32::NAN };
                        out[o + c * 4..o + c * 4 + 4].copy_from_slice(&v.to_le_bytes());
                    }
                }
            }
        }
    }
    Ok(out)
}

/// `imageToPng`'s scanlines: each row in PNG order (R and B swapped for BGR, 16-bit big-endian), Sub
/// filter. Rows past the data stay zero, as in the TypeScript code.
#[allow(clippy::too_many_arguments)]
pub fn png_rows(src: &[u8], w: usize, h: usize, step: usize, ch: usize, depth: usize, swap: bool, big: bool) -> KResult<Vec<u8>> {
    let bpp = ch * depth;
    let stride = w * bpp;
    let mut raw = vec![0u8; (stride + 1) * h];
    let mut row = vec![0u8; stride];
    for y in 0..h {
        let s = y as u64 * step as u64;
        if s + stride as u64 > src.len() as u64 {
            break;
        }
        let s = s as usize;
        if depth == 1 {
            row.copy_from_slice(&src[s..s + stride]);
            if swap {
                for px in row.chunks_exact_mut(ch) {
                    px.swap(0, 2);
                }
            }
        } else {
            let mut i = 0;
            while i < stride {
                // an odd stride reads one byte past the row, as the TypeScript code does
                let a = src.get(s + i).copied().unwrap_or(0);
                let b = src.get(s + i + 1).copied().unwrap_or(0);
                row[i] = if big { a } else { b };
                if i + 1 < stride {
                    row[i + 1] = if big { b } else { a };
                }
                i += 2;
            }
        }
        let o = y * (stride + 1);
        raw[o] = 1;
        let line = &mut raw[o + 1..o + 1 + stride];
        line[..bpp.min(stride)].copy_from_slice(&row[..bpp.min(stride)]);
        for i in bpp..stride {
            line[i] = row[i].wrapping_sub(row[i - bpp]);
        }
    }
    Ok(raw)
}

/// `subsampleCloud`: every `k`-th point, packed.
pub fn subsample(data: &[u8], width: u64, height: u64, row_step: u64, ps: usize, k: u64) -> KResult<Vec<u8>> {
    if k < 2 || width == 0 {
        return Err(KernelError::new("subsample: bad arguments"));
    }
    let n = width * height;
    let keep = n.div_ceil(k) as usize;
    let mut out = Vec::with_capacity(keep * ps);
    let mut i = 0u64;
    while i < n {
        let y = i / width;
        let x = i - y * width;
        let p = y * row_step + x * ps as u64;
        if p + ps as u64 > data.len() as u64 {
            break;
        }
        let p = p as usize;
        out.extend_from_slice(&data[p..p + ps]);
        i += k;
    }
    Ok(out)
}

/// # Safety
/// `src` / `len`: input from `fp_alloc`.
#[unsafe(no_mangle)]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn fp_ros_downscale(src: *const u8, len: usize, w: f64, h: f64, step: f64, f: u32, ch: u32, kind: u32, little: u32) -> i32 {
    finish(downscale(unsafe { input(src, len) }, w as u64, h as u64, step as u64, f as u64, ch as usize, kind, little != 0))
}

/// # Safety
/// `src` / `len`: input from `fp_alloc`.
#[unsafe(no_mangle)]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn fp_ros_png_rows(src: *const u8, len: usize, w: u32, h: u32, step: f64, ch: u32, depth: u32, swap: u32, big: u32) -> i32 {
    finish(png_rows(unsafe { input(src, len) }, w as usize, h as usize, step as usize, ch as usize, depth as usize, swap != 0, big != 0))
}

/// # Safety
/// `src` / `len`: input from `fp_alloc`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn fp_ros_subsample(src: *const u8, len: usize, width: f64, height: f64, row_step: f64, ps: u32, k: u32) -> i32 {
    finish(subsample(unsafe { input(src, len) }, width as u64, height as u64, row_step as u64, ps as usize, k as u64))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn downscale_means() {
        // 2×2 mono8 → 1 pixel: (1+2+3+4)/4 = 2.5 → 3 (Math.round)
        assert_eq!(downscale(&[1, 2, 3, 4], 2, 2, 2, 2, 1, U8, true).unwrap(), vec![3]);
        // f32 with a NaN: mean of the finite values
        let mut b = Vec::new();
        for v in [1f32, f32::NAN, 3.0, 2.0] {
            b.extend_from_slice(&v.to_le_bytes());
        }
        assert_eq!(downscale(&b, 2, 2, 8, 2, 1, F32, true).unwrap(), 2f32.to_le_bytes().to_vec());
    }

    #[test]
    fn png_sub_filter() {
        let raw = png_rows(&[10, 20, 30, 40, 50, 60], 2, 1, 6, 3, 1, true, false).unwrap();
        assert_eq!(raw, vec![1, 30, 20, 10, 30, 30, 30]);
    }

    #[test]
    fn subsample_every_other() {
        let d: Vec<u8> = (0..10).collect();
        assert_eq!(subsample(&d, 5, 1, 10, 2, 2).unwrap(), vec![0, 1, 4, 5, 8, 9]);
    }
}
