//! ROS viewer panels, per frame: raw sensor_msgs/Image → RGBA (`ros/view/image.ts` `rawImage`: RGB/BGR(A),
//! mono, 16/32-bit scalars and depth with the turbo map, YUV 4:2:2, Bayer), nav_msgs/OccupancyGrid →
//! grey map (`occupancy`), and PointCloud2 → positions and colours (`ros/view/cloud.ts` `readCloud`).
//! Validation and messages stay in TypeScript; these kernels get checked arguments.

use crate::abi::{KResult, KernelError, finish, input};
use crate::px::{clamp_u8, js_round, put_f32, rd_f64, rd_u16, rd_u32, set_aux, turbo};

fn err(m: &str) -> KernelError {
    KernelError::new(m)
}

// encodings (the binding maps names to these)
const RGB8: u32 = 1;
const BGR8: u32 = 2;
const RGBA8: u32 = 3;
const BGRA8: u32 = 4;
const MONO8: u32 = 5;
const MONO16: u32 = 6;
const U16_DEPTH: u32 = 7;
const S16: u32 = 8;
const F32_DEPTH: u32 = 9;
const S32: u32 = 10;
const F64: u32 = 11;
const UYVY: u32 = 12;
const YUYV: u32 = 13;
/// 14 + pattern (rggb, bggr, gbrg, grbg) + 4 × 16-bit.
const BAYER: u32 = 14;

fn bpp_of(enc: u32) -> usize {
    match enc {
        RGB8 | BGR8 => 3,
        RGBA8 | BGRA8 => 4,
        MONO8 => 1,
        MONO16 | U16_DEPTH | S16 | UYVY | YUYV => 2,
        F32_DEPTH | S32 => 4,
        F64 => 8,
        _ => {
            if enc >= BAYER + 4 {
                2
            } else {
                1
            }
        }
    }
}

/// RGBA pixels of a raw image; `s` is the row step TypeScript validated. Scalar encodings leave
/// their range (lo, hi) in the aux slots.
pub fn raw_image(data: &[u8], enc: u32, w: usize, h: usize, s: usize, big: bool) -> KResult<Vec<u8>> {
    if !(RGB8..BAYER + 8).contains(&enc) {
        return Err(err("ros image: unknown encoding"));
    }
    let bpp = bpp_of(enc);
    if w == 0 || h == 0 || (s as u64) * (h as u64 - 1) + (w * bpp) as u64 > data.len() as u64 {
        return Err(err("ros image: data too short"));
    }
    let n = w.checked_mul(h).and_then(|n| n.checked_mul(4)).ok_or_else(|| err("ros image: too large"))?;
    let mut px = vec![0u8; n];
    let little = !big;
    match enc {
        RGB8 | BGR8 | RGBA8 | BGRA8 => {
            let order: [usize; 3] = if enc == RGB8 || enc == RGBA8 { [0, 1, 2] } else { [2, 1, 0] };
            let alpha = bpp == 4;
            for y in 0..h {
                let row = &data[y * s..y * s + w * bpp];
                let out = &mut px[y * w * 4..(y + 1) * w * 4];
                for (o, i) in out.chunks_exact_mut(4).zip(row.chunks_exact(bpp)) {
                    o[0] = i[order[0]];
                    o[1] = i[order[1]];
                    o[2] = i[order[2]];
                    o[3] = if alpha { i[3] } else { 255 };
                }
            }
        }
        MONO8 => {
            for y in 0..h {
                let row = &data[y * s..y * s + w];
                for (o, &v) in px[y * w * 4..(y + 1) * w * 4].chunks_exact_mut(4).zip(row) {
                    o.copy_from_slice(&[v, v, v, 255]);
                }
            }
        }
        MONO16 | U16_DEPTH | S16 | F32_DEPTH | S32 | F64 => {
            let depth = enc == U16_DEPTH || enc == F32_DEPTH;
            let get = |i: usize| -> f64 {
                match enc {
                    MONO16 | U16_DEPTH => rd_u16(data, i, little) as f64,
                    S16 => rd_u16(data, i, little) as i16 as f64,
                    F32_DEPTH => f32::from_bits(rd_u32(data, i, little)) as f64,
                    S32 => rd_u32(data, i, little) as i32 as f64,
                    _ => rd_f64(data, i, little),
                }
            };
            let mut vals = vec![0f32; w * h];
            let mut lo = f64::INFINITY;
            let mut hi = f64::NEG_INFINITY;
            for y in 0..h {
                for x in 0..w {
                    let v = get(y * s + x * bpp);
                    vals[y * w + x] = v as f32;
                    if v.is_finite() && (!depth || v > 0.0) {
                        if v < lo {
                            lo = v;
                        }
                        if v > hi {
                            hi = v;
                        }
                    }
                }
            }
            if !lo.is_finite() {
                lo = 0.0;
                hi = 1.0;
            }
            let d = hi - lo;
            let span = if d == 0.0 || d.is_nan() { 1.0 } else { d };
            for (k, &vf) in vals.iter().enumerate() {
                let v = vf as f64;
                let o = k * 4;
                if !v.is_finite() || (depth && v <= 0.0) {
                    px[o..o + 4].copy_from_slice(&[0, 0, 0, if depth { 0 } else { 255 }]);
                    continue;
                }
                let f = (v - lo) / span;
                if depth {
                    let [r, g, b] = turbo(1.0 - f);
                    px[o] = clamp_u8(r);
                    px[o + 1] = clamp_u8(g);
                    px[o + 2] = clamp_u8(b);
                } else {
                    let g = clamp_u8(js_round(f * 255.0));
                    px[o] = g;
                    px[o + 1] = g;
                    px[o + 2] = g;
                }
                px[o + 3] = 255;
            }
            set_aux(&[lo, hi]);
        }
        UYVY | YUYV => {
            let yuy2 = enc == YUYV;
            // a byte past the data reads as undefined in TypeScript: NaN, stored as 0
            let at = |i: usize| -> f64 { data.get(i).map_or(f64::NAN, |&b| b as f64) };
            for y in 0..h {
                let mut x = 0;
                while x < w {
                    let i = y * s + x * 2;
                    let (u, y0, v, y1) = if yuy2 { (at(i + 1), at(i), at(i + 3), at(i + 2)) } else { (at(i), at(i + 1), at(i + 2), at(i + 3)) };
                    for (k, yy) in [(0usize, y0), (1, y1)] {
                        if x + k >= w {
                            continue;
                        }
                        let o = (y * w + x + k) * 4;
                        let c = yy - 16.0;
                        px[o] = clamp_u8(1.164 * c + 1.596 * (v - 128.0));
                        px[o + 1] = clamp_u8(1.164 * c - 0.392 * (u - 128.0) - 0.813 * (v - 128.0));
                        px[o + 2] = clamp_u8(1.164 * c + 2.017 * (u - 128.0));
                        px[o + 3] = 255;
                    }
                    x += 2;
                }
            }
        }
        _ => {
            let b16 = enc >= BAYER + 4;
            let pat: &[u8; 4] = match (enc - BAYER) % 4 {
                0 => b"rggb",
                1 => b"bggr",
                2 => b"gbrg",
                _ => b"grbg",
            };
            let ch = |x: usize, y: usize| -> usize {
                match pat[(y & 1) * 2 + (x & 1)] {
                    b'r' => 0,
                    b'g' => 1,
                    _ => 2,
                }
            };
            let at = |x: usize, y: usize| -> u32 { if b16 { (rd_u16(data, y * s + x * 2, little) >> 8) as u32 } else { data[y * s + x] as u32 } };
            let mut by = 0;
            while by < h {
                let mut bx = 0;
                while bx < w {
                    let mut acc = [0u32; 3];
                    let mut cnt = [0u32; 3];
                    for dy in 0..2 {
                        for dx in 0..2 {
                            if bx + dx >= w || by + dy >= h {
                                continue;
                            }
                            let c = ch(bx + dx, by + dy);
                            acc[c] += at(bx + dx, by + dy);
                            cnt[c] += 1;
                        }
                    }
                    let rgb = [0, 1, 2].map(|c| clamp_u8(acc[c] as f64 / cnt[c].max(1) as f64));
                    for y in by..(by + 2).min(h) {
                        for x in bx..(bx + 2).min(w) {
                            let o = (y * w + x) * 4;
                            px[o..o + 4].copy_from_slice(&[rgb[0], rgb[1], rgb[2], 255]);
                        }
                    }
                    bx += 2;
                }
                by += 2;
            }
        }
    }
    Ok(px)
}

/// Occupancy grid (int8 cells) → grey RGBA: free white, occupied black, unknown mid grey.
pub fn occupancy(data: &[u8], n: usize) -> KResult<Vec<u8>> {
    if data.len() < n {
        return Err(err("occupancy grid data does not match its size"));
    }
    let mut lut = [[0u8; 4]; 256];
    for (b, e) in lut.iter_mut().enumerate() {
        let v = b as u8 as i8 as f64;
        let unknown = !(0.0..=100.0).contains(&v);
        let g = if unknown { 160 } else { js_round(255.0 - (v / 100.0) * 255.0) as u8 };
        *e = [g, g, if unknown { 175 } else { g }, 255];
    }
    let mut px = vec![0u8; n * 4];
    for (o, &v) in px.chunks_exact_mut(4).zip(&data[..n]) {
        o.copy_from_slice(&lut[v as usize]);
    }
    Ok(px)
}

/// A PointCloud2 field reader: (byte offset, datatype 1-8); datatype 0 = absent.
#[derive(Clone, Copy)]
pub struct Field(pub usize, pub u32);

#[inline]
fn read_field(d: &[u8], o: usize, f: Field, little: bool) -> f64 {
    let i = o + f.0;
    match f.1 {
        1 => d[i] as i8 as f64,
        2 => d[i] as f64,
        3 => rd_u16(d, i, little) as i16 as f64,
        4 => rd_u16(d, i, little) as f64,
        5 => rd_u32(d, i, little) as i32 as f64,
        6 => rd_u32(d, i, little) as f64,
        7 => f32::from_bits(rd_u32(d, i, little)) as f64,
        _ => rd_f64(d, i, little),
    }
}

const MAX_POINTS: f64 = 300_000.0;

/// `readCloud`'s loop: little-endian f32 positions (cap × 3) then colours (cap × 3). Aux: n, then the
/// bounds (min x y z, max x y z), then 1 when a colour scalar was not finite (the host then runs the
/// TypeScript code, whose NaN colours this kernel does not reproduce bit for bit).
#[allow(clippy::too_many_arguments)]
pub fn cloud(data: &[u8], width: f64, height: f64, step: usize, row: f64, little: bool, fx: Field, fy: Field, fz: Field, rgb_off: i64, fi: Field) -> KResult<Vec<u8>> {
    let total = width * height;
    let stride = (total / MAX_POINTS).ceil().max(1.0);
    let cap = (total / stride).ceil() as usize;
    let mut out = vec![0u8; cap * 24];
    let (pos, col) = out.split_at_mut(cap * 12);
    let mut scal = vec![0f32; if rgb_off < 0 { cap } else { 0 }];
    let mut n = 0usize;
    let mut b = [f64::INFINITY, f64::INFINITY, f64::INFINITY, f64::NEG_INFINITY, f64::NEG_INFINITY, f64::NEG_INFINITY];
    let mut k = 0f64;
    while k < total {
        let o = (k / width).floor() * row + (k % width) * step as f64;
        if o + step as f64 > data.len() as f64 {
            break;
        }
        let o = o as usize;
        let x = read_field(data, o, fx, little);
        let y = read_field(data, o, fy, little);
        let z = read_field(data, o, fz, little);
        k += stride;
        if !x.is_finite() || !y.is_finite() || !z.is_finite() {
            continue;
        }
        put_f32(pos, n * 3, x as f32);
        put_f32(pos, n * 3 + 1, y as f32);
        put_f32(pos, n * 3 + 2, z as f32);
        if x < b[0] {
            b[0] = x;
        }
        if y < b[1] {
            b[1] = y;
        }
        if z < b[2] {
            b[2] = z;
        }
        if x > b[3] {
            b[3] = x;
        }
        if y > b[4] {
            b[4] = y;
        }
        if z > b[5] {
            b[5] = z;
        }
        if rgb_off >= 0 {
            let r = o + rgb_off as usize;
            let (ri, gi, bi) = if little { (2, 1, 0) } else { (1, 2, 3) };
            put_f32(col, n * 3, (data[r + ri] as f64 / 255.0) as f32);
            put_f32(col, n * 3 + 1, (data[r + gi] as f64 / 255.0) as f32);
            put_f32(col, n * 3 + 2, (data[r + bi] as f64 / 255.0) as f32);
        } else {
            scal[n] = if fi.1 != 0 { read_field(data, o, fi, little) } else { z } as f32;
        }
        n += 1;
    }
    let mut fallback = 0.0;
    if rgb_off < 0 {
        let mut lo = f64::INFINITY;
        let mut hi = f64::NEG_INFINITY;
        for &s in &scal[..n] {
            let s = s as f64;
            if !s.is_finite() {
                fallback = 1.0;
            }
            if s < lo {
                lo = s;
            }
            if s > hi {
                hi = s;
            }
        }
        let d = hi - lo;
        let span = if d == 0.0 || d.is_nan() { 1.0 } else { d };
        for (k, &s) in scal[..n].iter().enumerate() {
            let [r, g, bl] = turbo((s as f64 - lo) / span);
            put_f32(col, k * 3, (r / 255.0) as f32);
            put_f32(col, k * 3 + 1, (g / 255.0) as f32);
            put_f32(col, k * 3 + 2, (bl / 255.0) as f32);
        }
    }
    set_aux(&[n as f64, b[0], b[1], b[2], b[3], b[4], b[5], fallback]);
    Ok(out)
}

/// # Safety
/// `src` / `len`: input from `fp_alloc`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn fp_ros_image(src: *const u8, len: usize, enc: u32, w: u32, h: u32, step: u32, big: u32) -> i32 {
    finish(raw_image(unsafe { input(src, len) }, enc, w as usize, h as usize, step as usize, big != 0))
}

/// # Safety
/// `src` / `len`: input from `fp_alloc`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn fp_ros_occupancy(src: *const u8, len: usize, n: u32) -> i32 {
    finish(occupancy(unsafe { input(src, len) }, n as usize))
}

/// # Safety
/// `src` / `len`: input from `fp_alloc`. Field offsets plus sizes must fit in `step` (the binding checks).
#[unsafe(no_mangle)]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn fp_ros_cloud(
    src: *const u8,
    len: usize,
    width: f64,
    height: f64,
    step: u32,
    row: f64,
    little: u32,
    xo: u32,
    xt: u32,
    yo: u32,
    yt: u32,
    zo: u32,
    zt: u32,
    rgb_off: i32,
    io: u32,
    it: u32,
) -> i32 {
    let d = unsafe { input(src, len) };
    let f = |o: u32, t: u32| Field(o as usize, t);
    finish(cloud(d, width, height, step as usize, row, little != 0, f(xo, xt), f(yo, yt), f(zo, zt), rgb_off as i64, f(io, it)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bayer_and_yuv() {
        // 2×2 rggb: r=10, g=20 and 31, b=40 → g averages to 25.5 → 26 (half to even)
        let px = raw_image(&[10, 20, 31, 40], BAYER, 2, 2, 2, false).unwrap();
        assert_eq!(&px[0..4], &[10, 26, 40, 255]);
        // odd width: the last UYVY pair reads past the data (NaN → 0)
        let px = raw_image(&[128, 16, 128], UYVY, 1, 1, 0, false).unwrap();
        assert_eq!(px[3], 255);
    }

    #[test]
    fn occupancy_lut() {
        let px = occupancy(&[0, 100, 255, 50], 4).unwrap();
        assert_eq!(&px[0..4], &[255, 255, 255, 255]);
        assert_eq!(&px[4..8], &[0, 0, 0, 255]);
        assert_eq!(&px[8..12], &[160, 160, 175, 255]);
        assert_eq!(px[12], 128);
    }
}
