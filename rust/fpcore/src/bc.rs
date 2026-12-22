//! Block-compressed textures (BC1-BC7: S3TC, RGTC, BPTC), a whole surface at a time. Port of
//! `raster/bc.ts` `decodeSurface` (DDS, Unity textures): same pixels, same BC6H floats, same count of
//! missing (truncated) blocks.

use crate::abi::{KResult, KernelError, finish, input};
use crate::px::{put_f32, set_aux};

const BC1: u32 = 1;
const BC2: u32 = 2;
const BC3: u32 = 3;
const BC4: u32 = 4;
const BC4S: u32 = 5;
const BC5: u32 = 6;
const BC5S: u32 = 7;
const BC6H: u32 = 8;
const BC6HS: u32 = 9;
const BC7: u32 = 10;

fn block_bytes(f: u32) -> usize {
    match f {
        BC1 | BC4 | BC4S => 8,
        _ => 16,
    }
}

// ---- BC1-BC5 ----

fn rgb565(v: u32, out: &mut [i32; 16], o: usize) {
    let r = ((v >> 11) & 31) as i32;
    let g = ((v >> 5) & 63) as i32;
    let b = (v & 31) as i32;
    out[o] = (r << 3) | (r >> 2);
    out[o + 1] = (g << 2) | (g >> 4);
    out[o + 2] = (b << 3) | (b >> 2);
    out[o + 3] = 255;
}

fn colour_block(s: &[u8], p: usize, out: &mut [u8; 64], four: bool) {
    let c0 = s[p] as u32 | ((s[p + 1] as u32) << 8);
    let c1 = s[p + 2] as u32 | ((s[p + 3] as u32) << 8);
    let mut pal = [0i32; 16];
    rgb565(c0, &mut pal, 0);
    rgb565(c1, &mut pal, 4);
    if c0 > c1 || four {
        for k in 0..3 {
            pal[8 + k] = (2 * pal[k] + pal[4 + k]) / 3;
            pal[12 + k] = (pal[k] + 2 * pal[4 + k]) / 3;
        }
        pal[11] = 255;
        pal[15] = 255;
    } else {
        for k in 0..3 {
            pal[8 + k] = (pal[k] + pal[4 + k]) >> 1;
            pal[12 + k] = 0;
        }
        pal[11] = 255;
        pal[15] = 0;
    }
    for i in 0..16 {
        let idx = ((s[p + 4 + (i >> 2)] >> ((i & 3) * 2)) & 3) as usize;
        for c in 0..4 {
            out[i * 4 + c] = pal[idx * 4 + c] as u8;
        }
    }
}

/// Signed ramp values -127..127 → 0..255: Math.round((v + 127) * 255 / 254).
const fn snorm_table() -> [u8; 255] {
    let mut t = [0u8; 255];
    let mut i = 0;
    while i < 255 {
        // round half up of i*255/254 in exact integers
        t[i] = ((2 * i * 255 + 254) / 508) as u8;
        i += 1;
    }
    t
}
const SNORM: [u8; 255] = snorm_table();

fn ramp_block(s: &[u8], p: usize, out: &mut [u8; 64], ch: usize, signed: bool) {
    let mut a0 = s[p] as i32;
    let mut a1 = s[p + 1] as i32;
    if signed {
        a0 = if a0 > 127 { a0 - 256 } else { a0 };
        a1 = if a1 > 127 { a1 - 256 } else { a1 };
        if a0 == -128 {
            a0 = -127;
        }
        if a1 == -128 {
            a1 = -127;
        }
    }
    let mut ramp = [0i32; 8];
    ramp[0] = a0;
    ramp[1] = a1;
    if a0 > a1 {
        for i in 1..7 {
            ramp[i as usize + 1] = ((7 - i) * a0 + i * a1) / 7;
        }
    } else {
        for i in 1..5 {
            ramp[i as usize + 1] = ((5 - i) * a0 + i * a1) / 5;
        }
        ramp[6] = if signed { -127 } else { 0 };
        ramp[7] = if signed { 127 } else { 255 };
    }
    let lo = s[p + 2] as u32 | ((s[p + 3] as u32) << 8) | ((s[p + 4] as u32) << 16);
    let hi = s[p + 5] as u32 | ((s[p + 6] as u32) << 8) | ((s[p + 7] as u32) << 16);
    for i in 0..16 {
        let idx = if i < 8 { (lo >> (3 * i)) & 7 } else { (hi >> (3 * (i - 8))) & 7 } as usize;
        let v = ramp[idx];
        out[i * 4 + ch] = if signed { SNORM[(v + 127) as usize] } else { v as u8 };
    }
}

// ---- BPTC tables ----

const P2: [u32; 64] = [
    0xcccc, 0x8888, 0xeeee, 0xecc8, 0xc880, 0xfeec, 0xfec8, 0xec80, 0xc800, 0xffec, 0xfe80, 0xe800, 0xffe8, 0xff00, 0xfff0, 0xf000, 0xf710, 0x008e,
    0x7100, 0x08ce, 0x008c, 0x7310, 0x3100, 0x8cce, 0x088c, 0x3110, 0x6666, 0x366c, 0x17e8, 0x0ff0, 0x718e, 0x399c, 0xaaaa, 0xf0f0, 0x5a5a, 0x33cc,
    0x3c3c, 0x55aa, 0x9696, 0xa55a, 0x73ce, 0x13c8, 0x324c, 0x3bdc, 0x6996, 0xc33c, 0x9966, 0x0660, 0x0272, 0x04e4, 0x4e40, 0x2720, 0xc936, 0x936c,
    0x39c6, 0x639c, 0x9336, 0x9cc6, 0x817e, 0xe718, 0xccf0, 0x0fcc, 0x7744, 0xee22,
];
const P3: [u32; 64] = [
    0xaa685050, 0x6a5a5040, 0x5a5a4200, 0x5450a0a8, 0xa5a50000, 0xa0a05050, 0x5555a0a0, 0x5a5a5050, 0xaa550000, 0xaa555500, 0xaaaa5500, 0x90909090,
    0x94949494, 0xa4a4a4a4, 0xa9a59450, 0x2a0a4250, 0xa5945040, 0x0a425054, 0xa5a5a500, 0x55a0a0a0, 0xa8a85454, 0x6a6a4040, 0xa4a45000, 0x1a1a0500,
    0x0050a4a4, 0xaaa59090, 0x14696914, 0x69691400, 0xa08585a0, 0xaa821414, 0x50a4a450, 0x6a5a0200, 0xa9a58000, 0x5090a0a8, 0xa8a09050, 0x24242424,
    0x00aa5500, 0x24924924, 0x24499224, 0x50a50a50, 0x500aa550, 0xaaaa4444, 0x66660000, 0xa5a0a5a0, 0x50a050a0, 0x69286928, 0x44aaaa44, 0x66666600,
    0xaa444444, 0x54a854a8, 0x95809580, 0x96969600, 0xa85454a8, 0x80959580, 0xaa141414, 0x96960000, 0xaaaa1414, 0xa05050a0, 0xa0a5a5a0, 0x96000000,
    0x40804080, 0xa9a8a9a8, 0xaaaaaa44, 0x2a4a5254,
];
const A2: [usize; 64] = [
    15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 2, 8, 2, 2, 8, 8, 15, 2, 8, 2, 2, 8, 8, 2, 2, 15, 15, 6, 8, 2, 8, 15, 15, 2, 8,
    2, 2, 2, 15, 15, 6, 6, 2, 6, 8, 15, 15, 2, 2, 15, 15, 15, 15, 15, 2, 2, 15,
];
const A3A: [usize; 64] = [
    3, 3, 15, 15, 8, 3, 15, 15, 8, 8, 6, 6, 6, 5, 3, 3, 3, 3, 8, 15, 3, 3, 6, 10, 5, 8, 8, 6, 8, 5, 15, 15, 8, 15, 3, 5, 6, 10, 8, 15, 15, 3, 15, 5, 15,
    15, 15, 15, 3, 15, 5, 5, 5, 8, 5, 10, 5, 10, 8, 13, 15, 12, 3, 3,
];
const A3B: [usize; 64] = [
    15, 8, 8, 3, 15, 15, 3, 8, 15, 15, 15, 15, 15, 15, 15, 8, 15, 8, 15, 3, 15, 8, 15, 8, 3, 15, 6, 10, 15, 15, 10, 8, 15, 3, 15, 10, 10, 8, 9, 10, 6,
    15, 8, 15, 3, 6, 6, 8, 15, 3, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 3, 15, 15, 8,
];
const W2: [i32; 4] = [0, 21, 43, 64];
const W3: [i32; 8] = [0, 9, 18, 27, 37, 46, 55, 64];
const W4: [i32; 16] = [0, 4, 9, 13, 17, 21, 26, 30, 34, 38, 43, 47, 51, 55, 60, 64];

fn weights(bits: u32) -> &'static [i32] {
    match bits {
        2 => &W2,
        3 => &W3,
        _ => &W4,
    }
}

#[inline]
fn subset_of(ns: u32, partition: usize, i: usize) -> usize {
    match ns {
        2 => ((P2[partition] >> i) & 1) as usize,
        3 => ((P3[partition] >> (2 * i)) & 3) as usize,
        _ => 0,
    }
}

/// A 16-byte block as two little-endian 64-bit halves.
struct Blk<'a> {
    lo: u64,
    hi: u64,
    s: &'a [u8],
    p: usize,
}

impl<'a> Blk<'a> {
    fn new(s: &'a [u8], p: usize) -> Self {
        let mut b = [0u8; 16];
        for (k, x) in b.iter_mut().enumerate() {
            *x = s.get(p + k).copied().unwrap_or(0);
        }
        let lo = u64::from_le_bytes(b[..8].try_into().unwrap());
        let hi = u64::from_le_bytes(b[8..].try_into().unwrap());
        Blk { lo, hi, s, p }
    }
    /// `n` (≤ 16) bits at bit `at` (reads past the block, which valid modes never make, go byte by byte).
    #[inline]
    fn bits(&self, at: u32, n: u32) -> i32 {
        if n == 0 {
            return 0;
        }
        let mask = (1u64 << n) - 1;
        if at >= 64 {
            if at + n > 128 {
                return bits(self.s, self.p, at, n);
            }
            ((self.hi >> (at - 64)) & mask) as i32
        } else if at + n <= 64 {
            ((self.lo >> at) & mask) as i32
        } else {
            (((self.lo >> at) | (self.hi << (64 - at))) & mask) as i32
        }
    }
}

/// Little-endian bits of the block at `p`; bytes past the input read as 0 (as `undefined` does in JS).
fn bits(s: &[u8], p: usize, at: u32, n: u32) -> i32 {
    let mut v = 0i32;
    for k in 0..n {
        let b = at + k;
        let byte = s.get(p + (b >> 3) as usize).copied().unwrap_or(0);
        v |= (((byte >> (b & 7)) & 1) as i32) << k;
    }
    v
}

// ---- BC7 ----

const BC7_MODES: [[u32; 10]; 8] = [
    [3, 4, 0, 0, 4, 0, 1, 0, 3, 0],
    [2, 6, 0, 0, 6, 0, 0, 1, 3, 0],
    [3, 6, 0, 0, 5, 0, 0, 0, 2, 0],
    [2, 6, 0, 0, 7, 0, 1, 0, 2, 0],
    [1, 0, 2, 1, 5, 6, 0, 0, 2, 3],
    [1, 0, 2, 0, 7, 8, 0, 0, 2, 2],
    [1, 0, 0, 0, 7, 7, 1, 0, 4, 0],
    [2, 6, 0, 0, 5, 5, 1, 0, 2, 0],
];

fn bc7_block(s: &[u8], p: usize, out: &mut [u8; 64]) {
    let bk = Blk::new(s, p);
    let first = s[p];
    if first == 0 {
        out.fill(0);
        return;
    }
    let mut mode = 0usize;
    while first & (1 << mode) == 0 {
        mode += 1;
    }
    let [ns, pb, rb, isb, cb0, ab0, epb, spb, ib, ib2] = BC7_MODES[mode];
    let mut bit = mode as u32 + 1;
    let partition = bk.bits(bit, pb) as usize;
    bit += pb;
    let rotation = bk.bits(bit, rb);
    bit += rb;
    let index_sel = bk.bits(bit, isb);
    bit += isb;
    let numep = (ns * 2) as usize;
    let mut ep = [0i32; 24];
    for c in 0..3 {
        for i in 0..numep {
            ep[i * 4 + c] = bk.bits(bit, cb0);
            bit += cb0;
        }
    }
    for i in 0..numep {
        if ab0 != 0 {
            ep[i * 4 + 3] = bk.bits(bit, ab0);
            bit += ab0;
        } else {
            ep[i * 4 + 3] = 255;
        }
    }
    let mut cb = cb0;
    let mut ab = ab0;
    if epb != 0 {
        cb += 1;
        if ab != 0 {
            ab += 1;
        }
        for i in 0..numep {
            let v = bk.bits(bit, 1);
            bit += 1;
            for c in 0..(if ab != 0 { 4 } else { 3 }) {
                ep[i * 4 + c] = (ep[i * 4 + c] << 1) | v;
            }
        }
    }
    if spb != 0 {
        cb += 1;
        if ab != 0 {
            ab += 1;
        }
        let mut i = 0;
        while i < numep {
            let v = bk.bits(bit, 1);
            bit += 1;
            for j in 0..2 {
                for c in 0..(if ab != 0 { 4 } else { 3 }) {
                    ep[(i + j) * 4 + c] = (ep[(i + j) * 4 + c] << 1) | v;
                }
            }
            i += 2;
        }
    }
    for i in 0..numep {
        for c in 0..4 {
            let nb = if c < 3 { cb } else { ab };
            if c == 3 && ab == 0 {
                continue;
            }
            let v = (ep[i * 4 + c] << (8 - nb)) & 255;
            ep[i * 4 + c] = v | (v >> nb);
        }
    }
    let cw = weights(ib);
    let aw = weights(if ab0 != 0 && ib2 != 0 { ib2 } else { ib });
    let mut cbit = bit;
    let mut abit = cbit + 16 * ib - ns;
    for i in 0..16 {
        let e = subset_of(ns, partition, i) * 2;
        let mut n = ib;
        if i == 0 || (ns == 2 && i == A2[partition]) || (ns == 3 && (i == A3A[partition] || i == A3B[partition])) {
            n -= 1;
        }
        let i0 = bk.bits(cbit, n) as usize;
        cbit += n;
        let mut sc = cw[i0];
        let mut sa = sc;
        if ab0 != 0 && ib2 != 0 {
            let n2 = if i == 0 { ib2 - 1 } else { ib2 };
            let i1 = bk.bits(abit, n2) as usize;
            abit += n2;
            if index_sel != 0 {
                sc = aw[i1];
                sa = cw[i0];
            } else {
                sa = aw[i1];
            }
        }
        let o = i * 4;
        let a = e * 4;
        let b = a + 4;
        out[o] = (((64 - sc) * ep[a] + sc * ep[b] + 32) >> 6) as u8;
        out[o + 1] = (((64 - sc) * ep[a + 1] + sc * ep[b + 1] + 32) >> 6) as u8;
        out[o + 2] = (((64 - sc) * ep[a + 2] + sc * ep[b + 2] + 32) >> 6) as u8;
        out[o + 3] = (((64 - sa) * ep[a + 3] + sa * ep[b + 3] + 32) >> 6) as u8;
        if rotation != 0 {
            let k = (rotation - 1) as usize;
            out.swap(o + k, o + 3);
        }
    }
}

// ---- BC6H ----

const BC6_MODES: [[u32; 7]; 14] = [
    [2, 1, 5, 10, 5, 5, 5],
    [2, 1, 5, 7, 6, 6, 6],
    [2, 1, 5, 11, 5, 4, 4],
    [2, 1, 5, 11, 4, 5, 4],
    [2, 1, 5, 11, 4, 4, 5],
    [2, 1, 5, 9, 5, 5, 5],
    [2, 1, 5, 8, 6, 5, 5],
    [2, 1, 5, 8, 5, 6, 5],
    [2, 1, 5, 8, 5, 5, 6],
    [2, 0, 5, 6, 6, 6, 6],
    [1, 0, 0, 10, 10, 10, 10],
    [1, 1, 0, 11, 9, 9, 9],
    [1, 1, 0, 12, 8, 8, 8],
    [1, 1, 0, 16, 4, 4, 4],
];

const BC6_PACK: [&[u8]; 14] = [
    &[
        116, 132, 180, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 48, 49, 50, 51, 52,
        164, 112, 113, 114, 115, 64, 65, 66, 67, 68, 176, 160, 161, 162, 163, 80, 81, 82, 83, 84, 177, 128, 129, 130, 131, 96, 97, 98, 99, 100, 178,
        144, 145, 146, 147, 148, 179,
    ],
    &[
        117, 164, 165, 0, 1, 2, 3, 4, 5, 6, 176, 177, 132, 16, 17, 18, 19, 20, 21, 22, 133, 178, 116, 32, 33, 34, 35, 36, 37, 38, 179, 181, 180, 48,
        49, 50, 51, 52, 53, 112, 113, 114, 115, 64, 65, 66, 67, 68, 69, 160, 161, 162, 163, 80, 81, 82, 83, 84, 85, 128, 129, 130, 131, 96, 97, 98, 99,
        100, 101, 144, 145, 146, 147, 148, 149,
    ],
    &[
        0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 48, 49, 50, 51, 52, 10, 112, 113,
        114, 115, 64, 65, 66, 67, 26, 176, 160, 161, 162, 163, 80, 81, 82, 83, 42, 177, 128, 129, 130, 131, 96, 97, 98, 99, 100, 178, 144, 145, 146,
        147, 148, 179,
    ],
    &[
        0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 48, 49, 50, 51, 10, 164, 112, 113,
        114, 115, 64, 65, 66, 67, 68, 26, 160, 161, 162, 163, 80, 81, 82, 83, 42, 177, 128, 129, 130, 131, 96, 97, 98, 99, 176, 178, 144, 145, 146, 147,
        116, 179,
    ],
    &[
        0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 48, 49, 50, 51, 10, 132, 112, 113,
        114, 115, 64, 65, 66, 67, 26, 176, 160, 161, 162, 163, 80, 81, 82, 83, 84, 42, 128, 129, 130, 131, 96, 97, 98, 99, 177, 178, 144, 145, 146, 147,
        180, 179,
    ],
    &[
        0, 1, 2, 3, 4, 5, 6, 7, 8, 132, 16, 17, 18, 19, 20, 21, 22, 23, 24, 116, 32, 33, 34, 35, 36, 37, 38, 39, 40, 180, 48, 49, 50, 51, 52, 164, 112,
        113, 114, 115, 64, 65, 66, 67, 68, 176, 160, 161, 162, 163, 80, 81, 82, 83, 84, 177, 128, 129, 130, 131, 96, 97, 98, 99, 100, 178, 144, 145, 146,
        147, 148, 179,
    ],
    &[
        0, 1, 2, 3, 4, 5, 6, 7, 164, 132, 16, 17, 18, 19, 20, 21, 22, 23, 178, 116, 32, 33, 34, 35, 36, 37, 38, 39, 179, 180, 48, 49, 50, 51, 52, 53,
        112, 113, 114, 115, 64, 65, 66, 67, 68, 176, 160, 161, 162, 163, 80, 81, 82, 83, 84, 177, 128, 129, 130, 131, 96, 97, 98, 99, 100, 101, 144,
        145, 146, 147, 148, 149,
    ],
    &[
        0, 1, 2, 3, 4, 5, 6, 7, 176, 132, 16, 17, 18, 19, 20, 21, 22, 23, 117, 116, 32, 33, 34, 35, 36, 37, 38, 39, 165, 180, 48, 49, 50, 51, 52, 164,
        112, 113, 114, 115, 64, 65, 66, 67, 68, 69, 160, 161, 162, 163, 80, 81, 82, 83, 84, 177, 128, 129, 130, 131, 96, 97, 98, 99, 100, 178, 144, 145,
        146, 147, 148, 179,
    ],
    &[
        0, 1, 2, 3, 4, 5, 6, 7, 177, 132, 16, 17, 18, 19, 20, 21, 22, 23, 133, 116, 32, 33, 34, 35, 36, 37, 38, 39, 181, 180, 48, 49, 50, 51, 52, 164,
        112, 113, 114, 115, 64, 65, 66, 67, 68, 176, 160, 161, 162, 163, 80, 81, 82, 83, 84, 85, 128, 129, 130, 131, 96, 97, 98, 99, 100, 178, 144, 145,
        146, 147, 148, 179,
    ],
    &[
        0, 1, 2, 3, 4, 5, 164, 176, 177, 132, 16, 17, 18, 19, 20, 21, 117, 133, 178, 116, 32, 33, 34, 35, 36, 37, 165, 179, 181, 180, 48, 49, 50, 51,
        52, 53, 112, 113, 114, 115, 64, 65, 66, 67, 68, 69, 160, 161, 162, 163, 80, 81, 82, 83, 84, 85, 128, 129, 130, 131, 96, 97, 98, 99, 100, 101,
        144, 145, 146, 147, 148, 149,
    ],
    &[
        0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 48, 49, 50, 51, 52, 53, 54, 55, 56,
        57, 64, 65, 66, 67, 68, 69, 70, 71, 72, 73, 80, 81, 82, 83, 84, 85, 86, 87, 88, 89,
    ],
    &[
        0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 48, 49, 50, 51, 52, 53, 54, 55, 56,
        10, 64, 65, 66, 67, 68, 69, 70, 71, 72, 26, 80, 81, 82, 83, 84, 85, 86, 87, 88, 42,
    ],
    &[
        0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 48, 49, 50, 51, 52, 53, 54, 55, 11,
        10, 64, 65, 66, 67, 68, 69, 70, 71, 27, 26, 80, 81, 82, 83, 84, 85, 86, 87, 43, 42,
    ],
    &[
        0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 48, 49, 50, 51, 15, 14, 13, 12, 11,
        10, 64, 65, 66, 67, 31, 30, 29, 28, 27, 26, 80, 81, 82, 83, 47, 46, 45, 44, 43, 42,
    ],
];

#[inline]
fn sign_extend(v: i32, n: u32) -> i32 {
    if v & (1 << (n - 1)) != 0 { v | (-1i32).wrapping_shl(n) } else { v }
}

fn unquantize(v: i32, prec: u32, signed: bool) -> i32 {
    if !signed {
        if prec >= 15 || v == 0 {
            return v;
        }
        if v == (1 << prec) - 1 {
            return 0xffff;
        }
        return ((v << 15) + 0x4000) >> (prec - 1);
    }
    if prec >= 16 {
        return v;
    }
    let mut neg = false;
    let mut x = v;
    if x < 0 {
        neg = true;
        x = -x;
    }
    if x != 0 {
        x = if x >= (1 << (prec - 1)) - 1 { 0x7fff } else { ((x << 15) + 0x4000) >> (prec - 1) };
    }
    if neg { -x } else { x }
}

/// IEEE half (bits) to float, as `halfToFloat` stores it in a Float32Array.
pub fn half_to_float(h: i32) -> f32 {
    let e = (h >> 10) & 31;
    let m = h & 1023;
    let s: f64 = if h & 0x8000 != 0 { -1.0 } else { 1.0 };
    if e == 0 {
        return (s * m as f64 * 5.960464477539063e-8) as f32;
    }
    if e == 31 {
        return if m != 0 { f32::NAN } else { (s * f64::INFINITY) as f32 };
    }
    f32::from_bits(((((h & 0x8000) as u32) << 16) | (((e + 112) as u32) << 23) | ((m as u32) << 13)) as u32)
}

#[inline]
fn bc6_finish(v: i32, signed: bool) -> f32 {
    if signed {
        if v < 0 { half_to_float(0x8000 | (((-v) * 31) >> 5)) } else { half_to_float((v * 31) >> 5) }
    } else {
        half_to_float((v * 31) >> 6)
    }
}

fn bc6_block(s: &[u8], p: usize, out: &mut [f32; 64], signed: bool) {
    let bk = Blk::new(s, p);
    let mut mode = (s[p] & 0x1f) as u32;
    let mut bit = 5u32;
    let mut epbits = 75u32;
    let mut ib = 3u32;
    if (mode & 3) < 2 {
        mode &= 3;
        bit = 2;
    } else if (mode & 3) == 2 {
        mode = 2 + (mode >> 2);
        epbits = 72;
    } else {
        mode = 10 + (mode >> 2);
        epbits = 60;
        ib = 4;
    }
    if mode >= 14 {
        for i in 0..16 {
            out[i * 4..i * 4 + 4].copy_from_slice(&[0.0, 0.0, 0.0, 1.0]);
        }
        return;
    }
    let [ns, tr, pb, epb, rb, gb, bb] = BC6_MODES[mode as usize];
    let pack = BC6_PACK[mode as usize];
    let mut e6 = [0i32; 12];
    for i in 0..epbits {
        let d = pack[i as usize] as u32;
        e6[(d >> 4) as usize] |= bk.bits(bit + i, 1) << (d & 15);
    }
    bit += epbits;
    let partition = bk.bits(bit, pb) as usize;
    bit += pb;
    let numep = if ns == 2 { 12 } else { 6 };
    let mask = (1i32 << epb) - 1;
    if signed {
        for c in 0..3 {
            e6[c] = sign_extend(e6[c], epb);
        }
    }
    if signed || tr != 0 {
        let mut i = 3;
        while i < numep {
            e6[i] = sign_extend(e6[i], rb);
            e6[i + 1] = sign_extend(e6[i + 1], gb);
            e6[i + 2] = sign_extend(e6[i + 2], bb);
            i += 3;
        }
    }
    if tr != 0 {
        let mut i = 3;
        while i < numep {
            for c in 0..3 {
                let mut v = (e6[i + c] + e6[c]) & mask;
                if signed {
                    v = sign_extend(v, epb);
                }
                e6[i + c] = v;
            }
            i += 3;
        }
    }
    for v in e6.iter_mut().take(numep) {
        *v = unquantize(*v, epb, signed);
    }
    let w = weights(ib);
    for i in 0..16 {
        let sub = subset_of(ns, partition, i) * 6;
        let mut n = ib;
        if i == 0 || (ns == 2 && i == A2[partition]) {
            n -= 1;
        }
        let idx = bk.bits(bit, n) as usize;
        bit += n;
        let t = w[idx];
        let q = i * 4;
        for c in 0..3 {
            out[q + c] = bc6_finish((e6[sub + c] * (64 - t) + e6[sub + 3 + c] * t) >> 6, signed);
        }
        out[q + 3] = 1.0;
    }
}

// ---- surface ----

/// Decodes a `w`×`h` surface whose blocks start at `s[0]`. Answers the RGBA bytes (BC6H: little-endian
/// f32 RGBA) and the number of missing blocks.
pub fn decode_surface(format: u32, s: &[u8], w: usize, h: usize) -> KResult<(Vec<u8>, u32)> {
    if !(BC1..=BC7).contains(&format) {
        return Err(KernelError::new(format!("bc: unknown format {format}")));
    }
    let bw = w.div_ceil(4).max(1);
    let bh = h.div_ceil(4).max(1);
    let size = block_bytes(format);
    let hdr = format == BC6H || format == BC6HS;
    let px = if hdr { 16 } else { 4 };
    let mut data = vec![0u8; w * h * px];
    let mut blk8 = [0u8; 64];
    let mut blkf = [0f32; 64];
    let mut missing = 0u32;
    for by in 0..bh {
        for bx in 0..bw {
            let p = (by * bw + bx) * size;
            if p + size > s.len() {
                missing += 1;
                continue;
            }
            match format {
                BC1 => colour_block(s, p, &mut blk8, false),
                BC2 => {
                    colour_block(s, p + 8, &mut blk8, true);
                    for i in 0..16 {
                        let v = (s[p + (i >> 1)] >> ((i & 1) * 4)) & 15;
                        blk8[i * 4 + 3] = (v << 4) | v;
                    }
                }
                BC3 => {
                    colour_block(s, p + 8, &mut blk8, true);
                    ramp_block(s, p, &mut blk8, 3, false);
                }
                BC4 | BC4S => {
                    ramp_block(s, p, &mut blk8, 0, format == BC4S);
                    for i in 0..16 {
                        blk8[i * 4 + 1] = blk8[i * 4];
                        blk8[i * 4 + 2] = blk8[i * 4];
                        blk8[i * 4 + 3] = 255;
                    }
                }
                BC5 | BC5S => {
                    ramp_block(s, p, &mut blk8, 0, format == BC5S);
                    ramp_block(s, p + 8, &mut blk8, 1, format == BC5S);
                    for i in 0..16 {
                        blk8[i * 4 + 2] = 0;
                        blk8[i * 4 + 3] = 255;
                    }
                }
                BC7 => bc7_block(s, p, &mut blk8),
                _ => bc6_block(s, p, &mut blkf, format == BC6HS),
            }
            let x0 = bx * 4;
            let y0 = by * 4;
            let cols = 4.min(w.saturating_sub(x0));
            for y in 0..4 {
                let yy = y0 + y;
                if yy >= h {
                    break;
                }
                if hdr {
                    for x in 0..cols {
                        let d = (yy * w + x0 + x) * 4;
                        let q = (y * 4 + x) * 4;
                        for c in 0..4 {
                            put_f32(&mut data, d + c, blkf[q + c]);
                        }
                    }
                } else {
                    let d = (yy * w + x0) * 4;
                    let q = y * 16;
                    data[d..d + cols * 4].copy_from_slice(&blk8[q..q + cols * 4]);
                }
            }
        }
    }
    Ok((data, missing))
}

/// # Safety
/// `src` / `len`: input from `fp_alloc`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn fp_bc_surface(src: *const u8, len: usize, format: u32, w: u32, h: u32) -> i32 {
    let s = unsafe { input(src, len) };
    finish(decode_surface(format, s, w as usize, h as usize).map(|(d, missing)| {
        set_aux(&[missing as f64]);
        d
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bc1_two_colours() {
        // c0 = white, c1 = black, indices 0 / 1 alternating
        let blk = [0xff, 0xff, 0, 0, 0x44, 0x44, 0x44, 0x44];
        let (d, missing) = decode_surface(BC1, &blk, 4, 4).unwrap();
        assert_eq!(missing, 0);
        assert_eq!(&d[0..4], &[255, 255, 255, 255]);
        assert_eq!(&d[4..8], &[0, 0, 0, 255]);
    }

    #[test]
    fn truncated_and_partial() {
        let (d, missing) = decode_surface(BC1, &[0u8; 8], 6, 5).unwrap();
        assert_eq!(d.len(), 6 * 5 * 4);
        assert_eq!(missing, 3);
    }

    #[test]
    fn bc7_reserved_and_half() {
        let (d, _) = decode_surface(BC7, &[0u8; 16], 4, 4).unwrap();
        assert!(d.iter().all(|&b| b == 0));
        assert_eq!(half_to_float(0x3c00), 1.0);
        assert_eq!(half_to_float(0x7c00), f32::INFINITY);
        assert!(half_to_float(0x8000).is_sign_negative());
    }
}
