//! GIMP / OpenRaster layer blending (`gimp/composite.ts` `blendLayer`): layer modes (legacy 0–22 and the
//! 2.10+ set), composite modes, masks and opacity on straight-alpha 8-bit RGBA, with the same f64
//! arithmetic and Uint8ClampedArray stores. The host passes the rows of the canvas the layer touches.

use crate::abi::{KResult, KernelError, finish, input};
use crate::px::{clamp_u8, js_max, js_min};

type Rgb = [f64; 3];

/// `v / 255` for every byte (the same f64 quotients, without a division per pixel).
const U8F: [f64; 256] = {
    let mut t = [0.0; 256];
    let mut i = 0;
    while i < 256 {
        t[i] = i as f64 / 255.0;
        i += 1;
    }
    t
};

#[inline]
fn clamp(v: f64) -> f64 {
    if v > 0.0 {
        if v < 1.0 { v } else { 1.0 }
    } else {
        0.0
    }
}
#[inline]
fn burn(a: f64, b: f64) -> f64 {
    if b <= 0.0 {
        if a >= 1.0 { 1.0 } else { 0.0 }
    } else {
        1.0 - (1.0 - a) / b
    }
}
#[inline]
fn dodge(a: f64, b: f64) -> f64 {
    if b >= 1.0 {
        if a <= 0.0 { 0.0 } else { 1.0 }
    } else {
        a / (1.0 - b)
    }
}
#[inline]
fn softlight(a: f64, b: f64) -> f64 {
    (1.0 - a) * a * b + a * (1.0 - (1.0 - a) * (1.0 - b))
}

fn has_channel(mode: i32) -> bool {
    matches!(mode, 3..=10 | 15..=21 | 23 | 30..=36 | 41..=53)
}

/// Per-channel blends: a = backdrop, b = layer.
#[inline]
fn channel(mode: i32, a: f64, b: f64) -> f64 {
    match mode {
        3 | 30 => a * b,
        4 | 31 => 1.0 - (1.0 - a) * (1.0 - b),
        5 => a * (a + 2.0 * b * (1.0 - a)),
        23 => {
            if a < 0.5 {
                2.0 * a * b
            } else {
                1.0 - 2.0 * (1.0 - a) * (1.0 - b)
            }
        }
        6 | 32 => (a - b).abs(),
        7 | 33 => a + b,
        8 | 34 => a - b,
        9 | 35 => js_min(a, b),
        10 | 36 => js_max(a, b),
        15 | 41 => {
            if b <= 0.0 {
                if a > 0.0 { 1.0 } else { 0.0 }
            } else {
                a / b
            }
        }
        16 | 42 => dodge(a, b),
        17 | 43 => burn(a, b),
        18 | 44 => {
            if b < 0.5 {
                2.0 * a * b
            } else {
                1.0 - 2.0 * (1.0 - a) * (1.0 - b)
            }
        }
        19 | 45 => softlight(a, b),
        20 | 46 => a - b + 0.5,
        21 | 47 => a + b - 0.5,
        48 => {
            if b <= 0.5 {
                burn(a, 2.0 * b)
            } else {
                dodge(a, 2.0 * (b - 0.5))
            }
        }
        49 => {
            if b > 0.5 {
                js_max(a, 2.0 * (b - 0.5))
            } else {
                js_min(a, 2.0 * b)
            }
        }
        50 => a + 2.0 * b - 1.0,
        51 => {
            if a + b >= 1.0 {
                1.0
            } else {
                0.0
            }
        }
        52 => a + b - 2.0 * a * b,
        _ => a + b - 1.0, // 53
    }
}

#[inline]
fn max3(r: f64, g: f64, b: f64) -> f64 {
    js_max(js_max(r, g), b)
}
#[inline]
fn min3(r: f64, g: f64, b: f64) -> f64 {
    js_min(js_min(r, g), b)
}

fn rgb_to_hsv(r: f64, g: f64, b: f64) -> Rgb {
    let max = max3(r, g, b);
    let min = min3(r, g, b);
    let d = max - min;
    let mut h = 0.0;
    if d > 0.0 {
        h = if max == r {
            ((g - b) / d) % 6.0
        } else if max == g {
            (b - r) / d + 2.0
        } else {
            (r - g) / d + 4.0
        };
        h /= 6.0;
        if h < 0.0 {
            h += 1.0;
        }
    }
    [h, if max > 0.0 { d / max } else { 0.0 }, max]
}

fn hsv_to_rgb(h: f64, s: f64, v: f64) -> Rgb {
    let h = ((h % 1.0) + 1.0) % 1.0;
    let i = (h * 6.0).floor();
    let f = h * 6.0 - i;
    let p = v * (1.0 - s);
    let q = v * (1.0 - f * s);
    let t = v * (1.0 - (1.0 - f) * s);
    let k = i % 6.0;
    if k == 0.0 {
        [v, t, p]
    } else if k == 1.0 {
        [q, v, p]
    } else if k == 2.0 {
        [p, v, t]
    } else if k == 3.0 {
        [p, q, v]
    } else if k == 4.0 {
        [t, p, v]
    } else {
        [v, p, q]
    }
}

fn rgb_to_hsl(r: f64, g: f64, b: f64) -> Rgb {
    let max = max3(r, g, b);
    let min = min3(r, g, b);
    let l = (max + min) / 2.0;
    let d = max - min;
    if d == 0.0 {
        return [0.0, 0.0, l];
    }
    let s = if l > 0.5 { d / (2.0 - max - min) } else { d / (max + min) };
    [rgb_to_hsv(r, g, b)[0], s, l]
}

fn hsl_to_rgb(h: f64, s: f64, l: f64) -> Rgb {
    if s == 0.0 {
        return [l, l, l];
    }
    let q = if l < 0.5 { l * (1.0 + s) } else { l + s - l * s };
    let p = 2.0 * l - q;
    let f = |t: f64| {
        let t = ((t % 1.0) + 1.0) % 1.0;
        if t < 1.0 / 6.0 {
            p + (q - p) * 6.0 * t
        } else if t < 1.0 / 2.0 {
            q
        } else if t < 2.0 / 3.0 {
            p + (q - p) * (2.0 / 3.0 - t) * 6.0
        } else {
            p
        }
    };
    [f(h + 1.0 / 3.0), f(h), f(h - 1.0 / 3.0)]
}

#[inline]
fn luma(r: f64, g: f64, b: f64) -> f64 {
    0.2126 * r + 0.7152 * g + 0.0722 * b
}

fn set_lum(c: Rgb, l: f64) -> Rgb {
    let d = l - luma(c[0], c[1], c[2]);
    let mut r = c[0] + d;
    let mut g = c[1] + d;
    let mut b = c[2] + d;
    let ll = luma(r, g, b);
    let n = min3(r, g, b);
    let x = max3(r, g, b);
    if n < 0.0 {
        r = ll + ((r - ll) * ll) / (ll - n);
        g = ll + ((g - ll) * ll) / (ll - n);
        b = ll + ((b - ll) * ll) / (ll - n);
    }
    if x > 1.0 {
        r = ll + ((r - ll) * (1.0 - ll)) / (x - ll);
        g = ll + ((g - ll) * (1.0 - ll)) / (x - ll);
        b = ll + ((b - ll) * (1.0 - ll)) / (x - ll);
    }
    [r, g, b]
}

fn has_pixel(mode: i32) -> bool {
    matches!(mode, 11..=14 | 24..=27 | 37..=40 | 54..=56)
}

/// Whole-pixel blends.
fn pixel(mode: i32, a: Rgb, b: Rgb) -> Rgb {
    match mode {
        11 | 37 | 24 => {
            let hb = rgb_to_hsv(b[0], b[1], b[2]);
            if hb[1] == 0.0 {
                return a;
            }
            let ha = rgb_to_hsv(a[0], a[1], a[2]);
            hsv_to_rgb(hb[0], ha[1], ha[2])
        }
        12 | 38 | 25 => {
            let ha = rgb_to_hsv(a[0], a[1], a[2]);
            hsv_to_rgb(ha[0], rgb_to_hsv(b[0], b[1], b[2])[1], ha[2])
        }
        14 | 40 => {
            let ha = rgb_to_hsv(a[0], a[1], a[2]);
            hsv_to_rgb(ha[0], ha[1], max3(b[0], b[1], b[2]))
        }
        13 | 39 | 26 => {
            let hb = rgb_to_hsl(b[0], b[1], b[2]);
            hsl_to_rgb(hb[0], hb[1], rgb_to_hsl(a[0], a[1], a[2])[2])
        }
        27 | 56 => set_lum(a, luma(b[0], b[1], b[2])),
        54 => {
            if luma(b[0], b[1], b[2]) < luma(a[0], a[1], a[2]) {
                b
            } else {
                a
            }
        }
        _ => {
            // 55
            if luma(b[0], b[1], b[2]) > luma(a[0], a[1], a[2]) {
                b
            } else {
                a
            }
        }
    }
}

fn hash(x: i64, y: i64) -> f64 {
    let mut h = (x.wrapping_mul(374761393).wrapping_add(y.wrapping_mul(668265263))) as i32;
    h = (h ^ ((h as u32 >> 13) as i32)).wrapping_mul(1274126177);
    ((h ^ ((h as u32 >> 16) as i32)) as u32) as f64 / 4294967296.0
}

pub struct Mask<'a> {
    pub data: &'a [u8],
    pub x: i64,
    pub y: i64,
    pub w: i64,
    pub h: i64,
}

/// Blends `src` (sw × sh at sx, sy) onto the canvas rows `band` (rows y0.., W wide) of a W × H canvas.
#[allow(clippy::too_many_arguments)]
pub fn blend_layer(band: &mut [u8], y_band: i64, big_w: i64, big_h: i64, src: &[u8], sx: i64, sy: i64, sw: i64, sh: i64, opacity: f64, mode: i32, composite: i32, mask: Option<Mask>) -> KResult<()> {
    let mut x0 = sx.max(0);
    let mut y0 = sy.max(0);
    let mut x1 = big_w.min(sx + sw);
    let mut y1 = big_h.min(sy + sh);
    if let Some(m) = &mask {
        x0 = x0.max(m.x);
        y0 = y0.max(m.y);
        x1 = x1.min(m.x + m.w);
        y1 = y1.min(m.y + m.h);
        if (m.data.len() as i64) < m.w * m.h {
            return Err(KernelError::new("blend: short mask"));
        }
    }
    if x0 >= x1 || y0 >= y1 || opacity <= 0.0 || opacity.is_nan() {
        return Ok(());
    }
    if y0 < y_band || (y1 - y_band) * big_w * 4 > band.len() as i64 || (src.len() as i64) < sw * sh * 4 {
        return Err(KernelError::new("blend: bad rows"));
    }
    let comp = if (1..=4).contains(&composite) {
        composite
    } else if (3..=22).contains(&mode) {
        2
    } else {
        1
    };
    let ch = has_channel(mode);
    let px = has_pixel(mode);
    let normal = matches!(mode, 0 | 28 | 59 | 1 | 62) || (!ch && !px && !matches!(mode, 2 | 29 | 22 | 57 | 58 | 60 | 63));
    let dst = band;
    for y in y0..y1 {
        let mut si = (((y - sy) * sw + (x0 - sx)) * 4) as usize;
        let mut di = (((y - y_band) * big_w + x0) * 4) as usize;
        let mut mi = mask.as_ref().map_or(0, |m| ((y - m.y) * m.w + (x0 - m.x)) as usize);
        for x in x0..x1 {
            let (s, d, m_i) = (si, di, mi);
            si += 4;
            di += 4;
            mi += 1;
            let mut a_s = (U8F[src[s + 3] as usize]) * opacity;
            if let Some(m) = &mask {
                a_s *= U8F[m.data[m_i] as usize];
            }
            if a_s <= 0.0 {
                continue;
            }
            let ab = U8F[dst[d + 3] as usize];
            if mode == 1 {
                a_s = if hash(x, y) < a_s { 1.0 } else { 0.0 };
            }
            if a_s <= 0.0 {
                continue;
            }
            if mode == 62 {
                let k = match &mask {
                    Some(m) => (U8F[m.data[m_i] as usize]) * opacity,
                    None => opacity,
                };
                for c in 0..4 {
                    let dv = dst[d + c] as f64;
                    dst[d + c] = clamp_u8(dv + (src[s + c] as f64 - dv) * k);
                }
                continue;
            }
            if mode == 58 || mode == 60 {
                dst[d + 3] = clamp_u8(ab * (1.0 - a_s) * 255.0);
                continue;
            }
            if mode == 63 {
                dst[d + 3] = clamp_u8((ab + a_s * (1.0 - ab)) * 255.0);
                continue;
            }
            if mode == 22 || mode == 57 {
                let diff = |c: usize| (dst[d + c] as f64 - src[s + c] as f64).abs();
                let sim = 1.0 - max3(diff(0), diff(1), diff(2)) / 255.0;
                dst[d + 3] = clamp_u8(ab * (1.0 - a_s * sim) * 255.0);
                continue;
            }
            if mode == 2 || mode == 29 {
                let ao = ab + a_s * (1.0 - ab);
                if ao <= 0.0 {
                    continue;
                }
                let ka = ab / ao;
                let ks = (a_s * (1.0 - ab)) / ao;
                for c in 0..3 {
                    dst[d + c] = clamp_u8(dst[d + c] as f64 * ka + src[s + c] as f64 * ks);
                }
                dst[d + 3] = clamp_u8(ao * 255.0);
                continue;
            }
            if normal && comp == 1 {
                let ao = a_s + ab * (1.0 - a_s);
                let ks = a_s / ao;
                let kb = 1.0 - ks;
                for c in 0..3 {
                    dst[d + c] = clamp_u8(src[s + c] as f64 * ks + dst[d + c] as f64 * kb);
                }
                dst[d + 3] = clamp_u8(ao * 255.0);
                continue;
            }
            let cb: Rgb = [U8F[dst[d] as usize], U8F[dst[d + 1] as usize], U8F[dst[d + 2] as usize]];
            let cs: Rgb = [U8F[src[s] as usize], U8F[src[s + 1] as usize], U8F[src[s + 2] as usize]];
            let bl: Rgb = if normal {
                cs
            } else if px {
                pixel(mode, cb, cs)
            } else {
                [clamp(channel(mode, cb[0], cs[0])), clamp(channel(mode, cb[1], cs[1])), clamp(channel(mode, cb[2], cs[2]))]
            };
            for c in 0..3 {
                let v = match comp {
                    2 => cb[c] + (bl[c] - cb[c]) * a_s,
                    3 => cs[c] + (bl[c] - cs[c]) * ab,
                    4 => bl[c],
                    _ => {
                        let u = a_s + ab - a_s * ab;
                        if u > 0.0 { (a_s * (1.0 - ab) * cs[c] + a_s * ab * bl[c] + (1.0 - a_s) * ab * cb[c]) / u } else { 0.0 }
                    }
                };
                dst[d + c] = clamp_u8(clamp(v) * 255.0);
            }
            let ao = match comp {
                2 => ab,
                3 => a_s,
                4 => a_s * ab,
                _ => a_s + ab - a_s * ab,
            };
            dst[d + 3] = clamp_u8(ao * 255.0);
        }
    }
    Ok(())
}

/// # Safety
/// Pointer / length pairs: input from `fp_alloc` (`mask_len` 0 with `has_mask` 0: no mask). The band is
/// blended in place and also left as the result.
#[unsafe(no_mangle)]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn fp_gimp_blend(
    band: *mut u8,
    band_len: usize,
    src: *const u8,
    src_len: usize,
    mask: *const u8,
    mask_len: usize,
    y_band: f64,
    w: f64,
    h: f64,
    sx: f64,
    sy: f64,
    sw: f64,
    sh: f64,
    opacity: f64,
    mode: i32,
    composite: i32,
    has_mask: i32,
    mx: f64,
    my: f64,
    mw: f64,
    mh: f64,
) -> i32 {
    let band = if band_len == 0 { &mut [][..] } else { unsafe { std::slice::from_raw_parts_mut(band, band_len) } };
    let m = if has_mask != 0 { Some(Mask { data: unsafe { input(mask, mask_len) }, x: mx as i64, y: my as i64, w: mw as i64, h: mh as i64 }) } else { None };
    let r = blend_layer(band, y_band as i64, w as i64, h as i64, unsafe { input(src, src_len) }, sx as i64, sy as i64, sw as i64, sh as i64, opacity, mode, composite, m);
    finish(r.map(|_| Vec::new()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normal_half_over_blue() {
        let mut dst = [0u8, 0, 255, 255];
        blend_layer(&mut dst, 0, 1, 1, &[255, 0, 0, 255], 0, 0, 1, 1, 0.5, 28, 0, None).unwrap();
        // ks = 0.5: 127.5 → 128 (half to even), 127.5 → 128
        assert_eq!(dst, [128, 0, 128, 255]);
    }

    #[test]
    fn hsv_round_trip() {
        let [h, s, v] = rgb_to_hsv(0.2, 0.4, 0.8);
        let back = hsv_to_rgb(h, s, v);
        assert!((back[0] - 0.2).abs() < 1e-12 && (back[2] - 0.8).abs() < 1e-12);
    }
}
