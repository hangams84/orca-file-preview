//! LZ4 block and frame formats (ROS 1 bag chunks, MCAP chunks): decoding with an output cap, xxHash32,
//! and the Large File extension's compressor. Port of `ros/lz4.ts` (same output, same messages).

use crate::abi::{KResult, KernelError, finish, input};

fn err(msg: &str) -> KernelError {
    KernelError::new(msg)
}

/// Output buffer with the TypeScript version's growth rule and cap.
struct Out {
    buf: Vec<u8>,
    cap: usize,
}

impl Out {
    fn new(size: usize, cap: usize) -> Self {
        Out { buf: Vec::with_capacity(size.min(cap).max(16)), cap }
    }
    #[inline]
    fn ensure(&mut self, more: usize) -> KResult<()> {
        let need = self.buf.len() + more;
        if need > self.cap {
            return Err(KernelError(format!("lz4: output larger than {} bytes", self.cap)));
        }
        if need > self.buf.capacity() {
            let mut size = self.buf.capacity().max(16) * 2;
            while size < need {
                size *= 2;
            }
            self.buf.reserve_exact(size.min(self.cap) - self.buf.len());
        }
        Ok(())
    }
}

fn block(src: &[u8], out: &mut Out) -> KResult<()> {
    let end = src.len();
    let mut i = 0usize;
    while i < end {
        let token = src[i];
        i += 1;
        let mut lit = (token >> 4) as usize;
        if lit == 15 {
            loop {
                if i >= end {
                    return Err(err("lz4: truncated literal length"));
                }
                let b = src[i];
                i += 1;
                lit += b as usize;
                if b != 255 {
                    break;
                }
            }
        }
        if i + lit > end {
            return Err(err("lz4: truncated literals"));
        }
        out.ensure(lit)?;
        out.buf.extend_from_slice(&src[i..i + lit]);
        i += lit;
        if i >= end {
            break;
        }
        if i + 2 > end {
            return Err(err("lz4: truncated match offset"));
        }
        let offset = src[i] as usize | ((src[i + 1] as usize) << 8);
        i += 2;
        let n = out.buf.len();
        if offset == 0 || offset > n {
            return Err(err("lz4: invalid match offset"));
        }
        let mut len = (token & 15) as usize;
        if len == 15 {
            loop {
                if i >= end {
                    return Err(err("lz4: truncated match length"));
                }
                let b = src[i];
                i += 1;
                len += b as usize;
                if b != 255 {
                    break;
                }
            }
        }
        len += 4;
        out.ensure(len)?;
        let from = n - offset;
        if offset >= len {
            out.buf.extend_from_within(from..from + len);
        } else {
            // overlapping copy (run-length style): repeat the `offset`-byte pattern
            let buf = &mut out.buf;
            buf.reserve(len);
            for k in 0..len {
                let b = buf[from + k];
                buf.push(b);
            }
        }
    }
    Ok(())
}

pub fn lz4_block(src: &[u8], size: usize, cap: usize) -> KResult<Vec<u8>> {
    let mut out = Out::new(size, cap);
    block(src, &mut out)?;
    Ok(out.buf)
}

const MAGIC: u32 = 0x184d_2204;

#[inline]
fn rd32(b: &[u8], i: usize) -> u32 {
    u32::from_le_bytes([b[i], b[i + 1], b[i + 2], b[i + 3]])
}

pub fn lz4_frame(src: &[u8], size: usize, cap: usize) -> KResult<Vec<u8>> {
    let mut out = Out::new(if size == 0 { src.len() * 4 } else { size }, cap);
    let n = src.len();
    let mut i = 0usize;
    let mut frames = 0;
    while i + 4 <= n {
        let magic = rd32(src, i);
        if magic & 0xffff_fff0 == 0x184d_2a50 {
            if i + 8 > n {
                break;
            }
            i += 8 + rd32(src, i + 4) as usize;
            continue;
        }
        if magic != MAGIC {
            if frames > 0 {
                break;
            }
            return Err(err("lz4: not an LZ4 frame (bad magic number)"));
        }
        i += 4;
        if i + 3 > n {
            return Err(err("lz4: truncated frame header"));
        }
        let flg = src[i];
        if flg >> 6 != 1 {
            return Err(err("lz4: unsupported frame version"));
        }
        let block_checksum = flg & 0x10 != 0;
        let content_size = flg & 0x08 != 0;
        let content_checksum = flg & 0x04 != 0;
        if flg & 0x01 != 0 {
            return Err(err("lz4: frames with a dictionary are not supported"));
        }
        i += 2 + if content_size { 8 } else { 0 } + 1;
        loop {
            if i + 4 > n {
                return Err(err("lz4: truncated block"));
            }
            let word = rd32(src, i);
            i += 4;
            if word == 0 {
                break;
            }
            let len = (word & 0x7fff_ffff) as usize;
            if i + len > n {
                return Err(err("lz4: truncated block data"));
            }
            let data = &src[i..i + len];
            if word & 0x8000_0000 != 0 {
                out.ensure(len)?;
                out.buf.extend_from_slice(data);
            } else {
                block(data, &mut out)?;
            }
            i += len + if block_checksum { 4 } else { 0 };
        }
        if content_checksum {
            i += 4;
        }
        frames += 1;
    }
    if frames == 0 {
        return Err(err("lz4: no frame"));
    }
    Ok(out.buf)
}

const P1: u32 = 2654435761;
const P2: u32 = 2246822519;
const P3: u32 = 3266489917;
const P4: u32 = 668265263;
const P5: u32 = 374761393;

/// xxHash32 (the LZ4 frame format's checksum).
pub fn xxh32(b: &[u8], seed: u32) -> u32 {
    let n = b.len();
    let mut i = 0;
    let round = |acc: u32, x: u32| acc.wrapping_add(x.wrapping_mul(P2)).rotate_left(13).wrapping_mul(P1);
    let mut h = if n >= 16 {
        let (mut v1, mut v2, mut v3, mut v4) = (seed.wrapping_add(P1).wrapping_add(P2), seed.wrapping_add(P2), seed, seed.wrapping_sub(P1));
        while i + 16 <= n {
            v1 = round(v1, rd32(b, i));
            v2 = round(v2, rd32(b, i + 4));
            v3 = round(v3, rd32(b, i + 8));
            v4 = round(v4, rd32(b, i + 12));
            i += 16;
        }
        v1.rotate_left(1).wrapping_add(v2.rotate_left(7)).wrapping_add(v3.rotate_left(12)).wrapping_add(v4.rotate_left(18))
    } else {
        seed.wrapping_add(P5)
    };
    h = h.wrapping_add(n as u32);
    while i + 4 <= n {
        h = h.wrapping_add(rd32(b, i).wrapping_mul(P3)).rotate_left(17).wrapping_mul(P4);
        i += 4;
    }
    while i < n {
        h = h.wrapping_add((b[i] as u32).wrapping_mul(P5)).rotate_left(11).wrapping_mul(P1);
        i += 1;
    }
    h ^= h >> 15;
    h = h.wrapping_mul(P2);
    h ^= h >> 13;
    h = h.wrapping_mul(P3);
    h ^= h >> 16;
    h
}

const MIN_MATCH: usize = 4;
const LAST_LITERALS: usize = 5;
const MF_LIMIT: usize = 12;
const HASH_LOG: u32 = 16;

#[inline]
fn hash(seq: u32) -> usize {
    (seq.wrapping_mul(2654435761) >> (32 - HASH_LOG)) as usize
}

/// Compresses one LZ4 block (greedy, same choices as the TypeScript compressor: byte-identical output).
pub fn lz4_compress_block(src: &[u8]) -> Vec<u8> {
    let n = src.len();
    let mut out: Vec<u8> = Vec::with_capacity(n + n.div_ceil(255) + 16);
    let mut anchor = 0usize;
    fn length_bytes(out: &mut Vec<u8>, mut len: usize) {
        while len >= 255 {
            out.push(255);
            len -= 255;
        }
        out.push(len as u8);
    }
    if n > MF_LIMIT {
        let mut table = vec![-1i32; 1 << HASH_LOG];
        let match_limit = n - LAST_LITERALS;
        let ip_limit = n - MF_LIMIT;
        let mut ip = 0usize;
        while ip < ip_limit {
            let seq = rd32(src, ip);
            let h = hash(seq);
            let r = table[h];
            table[h] = ip as i32;
            if r < 0 || ip - r as usize > 65535 || rd32(src, r as usize) != seq {
                ip += 1 + ((ip - anchor) >> 6);
                continue;
            }
            let r = r as usize;
            let mut len = MIN_MATCH;
            while ip + len < match_limit && src[r + len] == src[ip + len] {
                len += 1;
            }
            let lit = ip - anchor;
            let ml = len - MIN_MATCH;
            out.push(((lit.min(15) as u8) << 4) | ml.min(15) as u8);
            if lit >= 15 {
                length_bytes(&mut out, lit - 15);
            }
            out.extend_from_slice(&src[anchor..ip]);
            let off = ip - r;
            out.push((off & 255) as u8);
            out.push((off >> 8) as u8);
            if ml >= 15 {
                length_bytes(&mut out, ml - 15);
            }
            ip += len;
            anchor = ip;
            if ip >= 2 && ip - 2 < ip_limit {
                table[hash(rd32(src, ip - 2))] = (ip - 2) as i32;
            }
        }
    }
    let lit = n - anchor;
    out.push((lit.min(15) as u8) << 4);
    if lit >= 15 {
        length_bytes(&mut out, lit - 15);
    }
    out.extend_from_slice(&src[anchor..]);
    out
}

/// One LZ4 frame: independent 4 MB blocks, no checksums but the header's.
pub fn lz4_compress_frame(src: &[u8]) -> Vec<u8> {
    const BLOCK: usize = 4 << 20;
    let mut out = Vec::with_capacity(src.len() / 2 + 16);
    out.extend_from_slice(&MAGIC.to_le_bytes());
    out.push(0x60);
    out.push(0x70);
    out.push(((xxh32(&[0x60, 0x70], 0) >> 8) & 255) as u8);
    for raw in src.chunks(BLOCK) {
        let c = lz4_compress_block(raw);
        if c.len() >= raw.len() {
            out.extend_from_slice(&((raw.len() as u32) | 0x8000_0000).to_le_bytes());
            out.extend_from_slice(raw);
        } else {
            out.extend_from_slice(&(c.len() as u32).to_le_bytes());
            out.extend_from_slice(&c);
        }
    }
    out.extend_from_slice(&[0, 0, 0, 0]);
    out
}

// ---- exports ----

/// # Safety
/// `src` / `len` from `fp_alloc`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn fp_lz4_block(src: *const u8, len: usize, size: usize, cap: usize) -> i32 {
    finish(lz4_block(unsafe { input(src, len) }, size, cap))
}

/// # Safety
/// `src` / `len` from `fp_alloc`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn fp_lz4_frame(src: *const u8, len: usize, size: usize, cap: usize) -> i32 {
    finish(lz4_frame(unsafe { input(src, len) }, size, cap))
}

/// # Safety
/// `src` / `len` from `fp_alloc`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn fp_xxh32(src: *const u8, len: usize, seed: u32) -> u32 {
    xxh32(unsafe { input(src, len) }, seed)
}

/// # Safety
/// `src` / `len` from `fp_alloc`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn fp_lz4_compress_block(src: *const u8, len: usize) -> i32 {
    finish(Ok(lz4_compress_block(unsafe { input(src, len) })))
}

/// # Safety
/// `src` / `len` from `fp_alloc`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn fp_lz4_compress_frame(src: *const u8, len: usize) -> i32 {
    finish(Ok(lz4_compress_frame(unsafe { input(src, len) })))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn roundtrip() {
        let mut data = Vec::new();
        for i in 0..200_000u32 {
            data.extend_from_slice(format!("row {} value {}\n", i % 977, i % 13).as_bytes());
        }
        let f = lz4_compress_frame(&data);
        assert!(f.len() < data.len() / 2, "{} vs {}", f.len(), data.len());
        assert_eq!(lz4_frame(&f, 0, 1 << 30).unwrap(), data);
        let b = lz4_compress_block(&data[..5000]);
        assert_eq!(lz4_block(&b, 5000, 1 << 30).unwrap(), &data[..5000]);
    }

    #[test]
    fn overlap_and_errors() {
        // "a" then a match of 20 at offset 1
        let b = [0x1f, b'a', 1, 0, 1, 0x00];
        let mut want = vec![b'a'; 1 + 20];
        assert_eq!(lz4_block(&b[..5], 0, 1 << 20).unwrap(), want);
        want.truncate(0);
        assert_eq!(lz4_block(&b[..5], 0, 10).unwrap_err().0, "lz4: output larger than 10 bytes");
        assert_eq!(lz4_frame(&[1, 2, 3, 4], 0, 100).unwrap_err().0, "lz4: not an LZ4 frame (bad magic number)");
        assert_eq!(lz4_frame(&[], 0, 100).unwrap_err().0, "lz4: no frame");
    }

    #[test]
    fn xxh32_vectors() {
        assert_eq!(xxh32(b"", 0), 0x02cc5d05);
        assert_eq!(xxh32(b"abc", 0), 0x32d153ff);
        assert_eq!(xxh32(b"Nobody inspects the spammish repetition", 0), 0xe2293b2f);
    }
}
