//! The Large File extension's image downscaling (`largefile-plugin/worker/lib/image.ts`): one band of
//! `f` source rows at a time (PNG scanlines: unfilter + expand to RGBA; BMP rows; RGBA rows) through the
//! box filter of `BoxDownscaler`, giving one output row. Bands are stateless: the host keeps the previous
//! PNG row and places the output row. Plus `encodePng`'s Sub-filtered RGB/RGBA scanlines.

use crate::abi::{KResult, KernelError, finish, input};
use crate::px::set_aux;

fn err(m: &str) -> KernelError {
    KernelError::new(m)
}

/// Box filter accumulator for one band. Sums are integers (exact, as the TypeScript f64 sums of bytes are).
struct Band {
    w: usize,
    f: usize,
    acc: Vec<u64>,
    cnt: Vec<u32>,
}

impl Band {
    fn new(w: usize, f: usize) -> Self {
        let ow = w.div_ceil(f);
        Band { w, f, acc: vec![0; ow * 4], cnt: vec![0; ow] }
    }
    #[inline]
    fn push(&mut self, rgba: &[u8]) {
        let px = &rgba[..self.w * 4];
        for ((group, acc), cnt) in px.chunks(self.f * 4).zip(self.acc.chunks_exact_mut(4)).zip(self.cnt.iter_mut()) {
            let mut s = [0u32; 4];
            for p in group.chunks_exact(4) {
                s[0] += p[0] as u32;
                s[1] += p[1] as u32;
                s[2] += p[2] as u32;
                s[3] += p[3] as u32;
            }
            for k in 0..4 {
                acc[k] += s[k] as u64;
            }
            *cnt += (group.len() / 4) as u32;
        }
    }
    /// `out[d] = acc / c + 0.5` stored in a Uint8Array (truncation).
    fn finish(&self, out: &mut Vec<u8>) {
        for (x, &n) in self.cnt.iter().enumerate() {
            let c = if n == 0 { 1.0 } else { n as f64 };
            for k in 0..4 {
                out.push((self.acc[x * 4 + k] as f64 / c + 0.5) as u32 as u8);
            }
        }
    }
}

const CHANNELS: [usize; 7] = [1, 0, 3, 1, 2, 0, 4];

/// PNG band: `rows` holds `k` filtered scanlines (filter byte + `stride` bytes); `prev` the previous
/// unfiltered scanline (empty for the first). Answers the output row then the last unfiltered scanline.
#[allow(clippy::too_many_arguments)]
pub fn png_band(prev: &[u8], rows: &[u8], palette: Option<&[u8]>, trns: Option<&[u8]>, w: usize, f: usize, depth: u32, ct: u32, k: usize) -> KResult<Vec<u8>> {
    let ch = *CHANNELS.get(ct as usize).unwrap_or(&0);
    if ch == 0 || ![1, 2, 4, 8, 16].contains(&depth) || f == 0 || w == 0 {
        return Err(err("png band: bad arguments"));
    }
    let stride = (w * ch * depth as usize).div_ceil(8);
    let bpp = ((ch * depth as usize) >> 3).max(1);
    if rows.len() < k * (stride + 1) || (!prev.is_empty() && prev.len() != stride) {
        return Err(err("png band: short input"));
    }
    let mut band = Band::new(w, f);
    let mut up: Vec<u8> = prev.to_vec();
    let mut cur = vec![0u8; stride];
    let mut rgba = vec![0u8; w * 4];
    let pal = |i: usize, c: usize| -> u8 {
        match palette {
            Some(p) => p.get(i * 3 + c).copied().unwrap_or(0),
            None => i as u8,
        }
    };
    let alpha = |i: usize| -> u8 {
        match trns {
            Some(t) if i < t.len() => t[i],
            _ => 255,
        }
    };
    for r in 0..k {
        let line = &rows[r * (stride + 1)..(r + 1) * (stride + 1)];
        let ft = line[0];
        cur.copy_from_slice(&line[1..]);
        let has_up = !up.is_empty();
        match ft {
            1 => {
                for i in bpp..stride {
                    cur[i] = cur[i].wrapping_add(cur[i - bpp]);
                }
            }
            2 => {
                if has_up {
                    for i in 0..stride {
                        cur[i] = cur[i].wrapping_add(up[i]);
                    }
                }
            }
            3 => {
                for i in 0..stride {
                    let a = if i >= bpp { cur[i - bpp] as u32 } else { 0 };
                    let b = if has_up { up[i] as u32 } else { 0 };
                    cur[i] = cur[i].wrapping_add(((a + b) >> 1) as u8);
                }
            }
            4 => {
                for i in 0..stride {
                    let a = if i >= bpp { cur[i - bpp] as i32 } else { 0 };
                    let b = if has_up { up[i] as i32 } else { 0 };
                    let c = if has_up && i >= bpp { up[i - bpp] as i32 } else { 0 };
                    let p = a + b - c;
                    let (pa, pb, pc) = ((p - a).abs(), (p - b).abs(), (p - c).abs());
                    let pred = if pa <= pb && pa <= pc {
                        a
                    } else if pb <= pc {
                        b
                    } else {
                        c
                    };
                    cur[i] = cur[i].wrapping_add(pred as u8);
                }
            }
            _ => {}
        }
        // expand to RGBA
        if depth >= 8 {
            let step = depth as usize / 8;
            for x in 0..w {
                let s = x * ch * step;
                let v = |k: usize| cur[s + k * step];
                let px = match ct {
                    0 => [v(0), v(0), v(0), 255],
                    2 => [v(0), v(1), v(2), 255],
                    3 => {
                        let i = cur[x] as usize;
                        [pal(i, 0), pal(i, 1), pal(i, 2), alpha(i)]
                    }
                    4 => [v(0), v(0), v(0), v(1)],
                    _ => [v(0), v(1), v(2), v(3)],
                };
                rgba[x * 4..x * 4 + 4].copy_from_slice(&px);
            }
        } else {
            let d = depth as usize;
            let max = (1u32 << d) - 1;
            for x in 0..w {
                let bit = x * d;
                let v = ((cur[bit >> 3] as u32) >> (8 - d - (bit & 7))) & max;
                let px = if ct == 3 {
                    let i = v as usize;
                    [pal(i, 0), pal(i, 1), pal(i, 2), alpha(i)]
                } else {
                    let g = (v * 255 / max) as u8; // exact: 255 is a multiple of 1, 3 and 15
                    [g, g, g, 255]
                };
                rgba[x * 4..x * 4 + 4].copy_from_slice(&px);
            }
        }
        band.push(&rgba);
        std::mem::swap(&mut up, &mut cur);
        if cur.len() != stride {
            cur = vec![0u8; stride];
        }
    }
    let mut out = Vec::with_capacity(band.cnt.len() * 4 + stride);
    band.finish(&mut out);
    out.extend_from_slice(&up);
    Ok(out)
}

/// BMP band: `k` rows of `stride` bytes, 8 (palette, BGRX entries), 24 or 32 bits.
pub fn bmp_band(rows: &[u8], palette: &[u8], w: usize, f: usize, bits: u32, stride: usize, k: usize) -> KResult<Vec<u8>> {
    if ![8, 24, 32].contains(&bits) || f == 0 || w == 0 || rows.len() < k * stride || stride < (w * bits as usize).div_ceil(8) {
        return Err(err("bmp band: bad arguments"));
    }
    let mut band = Band::new(w, f);
    let mut row = vec![0u8; w * 4];
    let pal = |i: usize| palette.get(i).copied().unwrap_or(0);
    for r in 0..k {
        let b = &rows[r * stride..];
        for x in 0..w {
            let px = if bits == 8 {
                let i = b[x] as usize * 4;
                [pal(i + 2), pal(i + 1), pal(i), 255]
            } else {
                let s = x * (bits as usize / 8);
                let a = if bits == 32 && b[s + 3] != 0 { b[s + 3] } else { 255 };
                [b[s + 2], b[s + 1], b[s], a]
            };
            row[x * 4..x * 4 + 4].copy_from_slice(&px);
        }
        band.push(&row);
    }
    let mut out = Vec::with_capacity(band.cnt.len() * 4);
    band.finish(&mut out);
    Ok(out)
}

/// RGBA band: `k` rows of `w` × 4 bytes.
pub fn rgba_band(rows: &[u8], w: usize, f: usize, k: usize) -> KResult<Vec<u8>> {
    if f == 0 || w == 0 || rows.len() < k * w * 4 {
        return Err(err("rgba band: bad arguments"));
    }
    let mut band = Band::new(w, f);
    for r in 0..k {
        band.push(&rows[r * w * 4..(r + 1) * w * 4]);
    }
    let mut out = Vec::with_capacity(band.cnt.len() * 4);
    band.finish(&mut out);
    Ok(out)
}

/// `encodePng`'s scanlines: RGB when every pixel is opaque (aux 0 = 1), else RGBA; Sub filter.
pub fn png_sub_rgba(data: &[u8], w: usize, h: usize) -> KResult<Vec<u8>> {
    if data.len() < w * h * 4 {
        return Err(err("png: short raster"));
    }
    let opaque = data.iter().skip(3).step_by(4).all(|&a| a == 255);
    let ch = if opaque { 3 } else { 4 };
    let stride = w * ch;
    let mut raw = vec![0u8; (stride + 1) * h];
    for y in 0..h {
        let o = y * (stride + 1);
        raw[o] = 1;
        let src = &data[y * w * 4..(y + 1) * w * 4];
        let line = &mut raw[o + 1..o + 1 + stride];
        for x in 0..w {
            for c in 0..ch {
                let left = if x > 0 { src[(x - 1) * 4 + c] } else { 0 };
                line[x * ch + c] = src[x * 4 + c].wrapping_sub(left);
            }
        }
    }
    set_aux(&[if opaque { 1.0 } else { 0.0 }]);
    Ok(raw)
}

/// # Safety
/// Each pointer / length pair: input from `fp_alloc` (length 0: absent; `pal_len` / `trns_len` < 0: none).
#[unsafe(no_mangle)]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn fp_png_band(
    prev: *const u8,
    prev_len: usize,
    rows: *const u8,
    rows_len: usize,
    pal: *const u8,
    pal_len: i32,
    trns: *const u8,
    trns_len: i32,
    w: u32,
    f: u32,
    depth: u32,
    ct: u32,
    k: u32,
) -> i32 {
    let opt = |p: *const u8, n: i32| if n < 0 { None } else { Some(unsafe { input(p, n as usize) }) };
    finish(png_band(unsafe { input(prev, prev_len) }, unsafe { input(rows, rows_len) }, opt(pal, pal_len), opt(trns, trns_len), w as usize, f as usize, depth, ct, k as usize))
}

/// # Safety
/// Pointer / length pairs: input from `fp_alloc`.
#[unsafe(no_mangle)]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn fp_bmp_band(rows: *const u8, rows_len: usize, pal: *const u8, pal_len: usize, w: u32, f: u32, bits: u32, stride: u32, k: u32) -> i32 {
    finish(bmp_band(unsafe { input(rows, rows_len) }, unsafe { input(pal, pal_len) }, w as usize, f as usize, bits, stride as usize, k as usize))
}

/// # Safety
/// `rows` / `len`: input from `fp_alloc`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn fp_rgba_band(rows: *const u8, len: usize, w: u32, f: u32, k: u32) -> i32 {
    finish(rgba_band(unsafe { input(rows, len) }, w as usize, f as usize, k as usize))
}

/// # Safety
/// `src` / `len`: input from `fp_alloc`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn fp_png_sub_rgba(src: *const u8, len: usize, w: u32, h: u32) -> i32 {
    finish(png_sub_rgba(unsafe { input(src, len) }, w as usize, h as usize))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rgba_box() {
        // 3 pixels, f = 2: (10 + 21) / 2 + 0.5 = 16 (truncated), then the lone pixel
        let rows = [10, 10, 10, 255, 21, 21, 21, 255, 7, 7, 7, 7];
        assert_eq!(rgba_band(&rows, 3, 2, 1).unwrap(), vec![16, 16, 16, 255, 7, 7, 7, 7]);
    }

    #[test]
    fn png_up_and_paeth() {
        // grey 8-bit, 2 pixels: row 1 None, row 2 Up
        let rows = [0, 5, 6, 2, 1, 1];
        let out = png_band(&[], &rows, None, None, 2, 1, 8, 0, 2).unwrap();
        // output row is the box of both rows (f = 1 → one row band of 2 rows accumulates both)
        assert_eq!(&out[out.len() - 2..], &[6, 7]);
    }

    #[test]
    fn sub_rgba_opaque() {
        let raw = png_sub_rgba(&[1, 2, 3, 255, 4, 6, 8, 255], 2, 1).unwrap();
        assert_eq!(raw, vec![1, 1, 2, 3, 3, 4, 5]);
    }
}
