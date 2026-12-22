//! LZ4 block and frame formats (ROS 1 bag chunks, MCAP chunks): decoding with an output cap, xxHash32,
//! and the Large File extension's compressor. Port of `ros/lz4.ts` (same output, same messages).
//!
//! Speed: the decoder writes through raw pointers into a buffer kept `SLACK` bytes larger than the
//! data, so short literals and matches are copied 16 bytes at a time ("wild copies"); overlapping
//! matches copy their period doubling each step. The compressor makes the TypeScript one's choices.

use crate::abi::{KResult, KernelError, finish, input};

#[cold]
fn err(msg: &str) -> KernelError {
    KernelError::new(msg)
}

/// Spare bytes past the written data, for wild copies.
const SLACK: usize = 32;

/// Output buffer with the TypeScript version's cap (the growth rule is not observable).
struct Out {
    buf: Vec<u8>,
    /// bytes written (the Vec's length stays 0: its capacity is the storage)
    n: usize,
    cap: usize,
}

impl Out {
    fn new(size: usize, cap: usize) -> Self {
        Out { buf: Vec::with_capacity(size.min(cap).max(16) + SLACK), n: 0, cap }
    }
    #[inline(always)]
    fn ensure(&mut self, more: usize) -> KResult<()> {
        let need = self.n + more;
        if need + SLACK > self.buf.capacity() {
            self.grow(need)?;
        }
        Ok(())
    }
    #[cold]
    #[inline(never)]
    fn grow(&mut self, need: usize) -> KResult<()> {
        // as in TypeScript: the buffer is never under 16 bytes, so a cap under 16 allows 16
        if need > self.cap.max(16) {
            return Err(KernelError(format!("lz4: output larger than {} bytes", self.cap)));
        }
        let mut size = self.buf.capacity().max(16) * 2;
        while size < need + SLACK {
            size *= 2;
        }
        let size = size.min(self.cap.max(16) + SLACK);
        // SAFETY: the first n bytes were written
        unsafe { self.buf.set_len(self.n) };
        self.buf.reserve_exact(size - self.n);
        unsafe { self.buf.set_len(0) };
        Ok(())
    }
    fn into_vec(mut self) -> Vec<u8> {
        // SAFETY: the first n bytes were written
        unsafe { self.buf.set_len(self.n) };
        self.buf
    }
    /// Appends `src` (room already ensured).
    #[inline(always)]
    fn push_slice(&mut self, src: &[u8]) {
        unsafe { std::ptr::copy_nonoverlapping(src.as_ptr(), self.buf.as_mut_ptr().add(self.n), src.len()) };
        self.n += src.len();
    }
}

/// Copies `len` bytes from `offset` back (1 <= offset <= written, room ensured), LZ77 semantics.
#[inline(always)]
unsafe fn copy_match(base: *mut u8, to: usize, offset: usize, len: usize) {
    unsafe {
        let from = to - offset;
        if offset >= 16 {
            // 16 bytes at a time: a copy never reads what it writes (SLACK covers the overrun)
            let mut d = 0;
            while d < len {
                std::ptr::copy_nonoverlapping(base.add(from + d), base.add(to + d), 16);
                d += 16;
            }
        } else if offset >= len {
            std::ptr::copy_nonoverlapping(base.add(from), base.add(to), len);
        } else {
            // the `offset`-byte period, doubled each step: dst[i] = dst[i - k * offset]
            let mut done = 0;
            let mut chunk = offset;
            while done < len {
                let n = chunk.min(len - done);
                std::ptr::copy_nonoverlapping(base.add(from), base.add(to + done), n);
                done += n;
                chunk = offset + done; // a multiple of the period while chunks are whole
            }
        }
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
        if lit > end - i {
            return Err(err("lz4: truncated literals"));
        }
        out.ensure(lit)?;
        if lit <= 16 && i + 16 <= end {
            // wild copy (SLACK covers the overrun in the output)
            unsafe { std::ptr::copy_nonoverlapping(src.as_ptr().add(i), out.buf.as_mut_ptr().add(out.n), 16) };
            out.n += lit;
        } else {
            out.push_slice(&src[i..i + lit]);
        }
        i += lit;
        if i >= end {
            break;
        }
        if i + 2 > end {
            return Err(err("lz4: truncated match offset"));
        }
        let offset = src[i] as usize | ((src[i + 1] as usize) << 8);
        i += 2;
        let n = out.n;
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
        unsafe { copy_match(out.buf.as_mut_ptr(), n, offset, len) };
        out.n += len;
    }
    Ok(())
}

pub fn lz4_block(src: &[u8], size: usize, cap: usize) -> KResult<Vec<u8>> {
    let mut out = Out::new(size, cap);
    block(src, &mut out)?;
    Ok(out.into_vec())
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
                out.push_slice(data);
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
    Ok(out.into_vec())
}

const P1: u32 = 2654435761;
const P2: u32 = 2246822519;
const P3: u32 = 3266489917;
const P4: u32 = 668265263;
const P5: u32 = 374761393;

/// xxHash32 (the LZ4 frame format's checksum).
pub fn xxh32(b: &[u8], seed: u32) -> u32 {
    let n = b.len();
    #[inline(always)]
    fn round(acc: u32, x: u32) -> u32 {
        acc.wrapping_add(x.wrapping_mul(P2)).rotate_left(13).wrapping_mul(P1)
    }
    let mut stripes = b.chunks_exact(16);
    let mut h = if n >= 16 {
        let (mut v1, mut v2, mut v3, mut v4) = (seed.wrapping_add(P1).wrapping_add(P2), seed.wrapping_add(P2), seed, seed.wrapping_sub(P1));
        for s in &mut stripes {
            v1 = round(v1, u32::from_le_bytes([s[0], s[1], s[2], s[3]]));
            v2 = round(v2, u32::from_le_bytes([s[4], s[5], s[6], s[7]]));
            v3 = round(v3, u32::from_le_bytes([s[8], s[9], s[10], s[11]]));
            v4 = round(v4, u32::from_le_bytes([s[12], s[13], s[14], s[15]]));
        }
        v1.rotate_left(1).wrapping_add(v2.rotate_left(7)).wrapping_add(v3.rotate_left(12)).wrapping_add(v4.rotate_left(18))
    } else {
        seed.wrapping_add(P5)
    };
    h = h.wrapping_add(n as u32);
    let tail = if n >= 16 { stripes.remainder() } else { b };
    let mut words = tail.chunks_exact(4);
    for w in &mut words {
        h = h.wrapping_add(u32::from_le_bytes([w[0], w[1], w[2], w[3]]).wrapping_mul(P3)).rotate_left(17).wrapping_mul(P4);
    }
    for &x in words.remainder() {
        h = h.wrapping_add((x as u32).wrapping_mul(P5)).rotate_left(11).wrapping_mul(P1);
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

#[inline(always)]
fn hash(seq: u32) -> usize {
    (seq.wrapping_mul(2654435761) >> (32 - HASH_LOG)) as usize
}

#[inline(always)]
unsafe fn r32(p: *const u8, i: usize) -> u32 {
    u32::from_le(unsafe { std::ptr::read_unaligned(p.add(i) as *const u32) })
}

#[inline(always)]
unsafe fn r64(p: *const u8, i: usize) -> u64 {
    u64::from_le(unsafe { std::ptr::read_unaligned(p.add(i) as *const u64) })
}

/// Worst-case compressed size of an `n`-byte block (the TypeScript code's buffer size).
fn bound(n: usize) -> usize {
    n + n.div_ceil(255) + 16
}

/// Compresses one LZ4 block into `dst` (at least `bound(src.len())` bytes); answers the length.
/// Greedy, the same choices as the TypeScript compressor: byte-identical output.
fn compress_into(src: &[u8], dst: &mut [u8], table: &mut [i32]) -> usize {
    assert!(dst.len() >= bound(src.len()) && table.len() == 1 << HASH_LOG);
    let n = src.len();
    let s = src.as_ptr();
    let d = dst.as_mut_ptr();
    let mut o = 0usize;
    let mut anchor = 0usize;
    // SAFETY (all writes): o never exceeds the TypeScript buffer bound asserted above
    let length_bytes = |o: &mut usize, mut len: usize| unsafe {
        while len >= 255 {
            *d.add(*o) = 255;
            *o += 1;
            len -= 255;
        }
        *d.add(*o) = len as u8;
        *o += 1;
    };
    if n > MF_LIMIT {
        table.fill(-1);
        let t = table.as_mut_ptr();
        let match_limit = n - LAST_LITERALS;
        let ip_limit = n - MF_LIMIT;
        let mut ip = 0usize;
        unsafe {
            while ip < ip_limit {
                let seq = r32(s, ip);
                let h = hash(seq);
                let r = *t.add(h);
                *t.add(h) = ip as i32;
                if r < 0 || ip - r as usize > 65535 || r32(s, r as usize) != seq {
                    ip += 1 + ((ip - anchor) >> 6);
                    continue;
                }
                let r = r as usize;
                // extend 8 bytes at a time while 8 bytes stay below the limit, then byte by byte
                let mut len = MIN_MATCH;
                while ip + len + 8 <= match_limit {
                    let x = r64(s, r + len) ^ r64(s, ip + len);
                    if x != 0 {
                        len += (x.trailing_zeros() >> 3) as usize;
                        break;
                    }
                    len += 8;
                }
                if ip + len + 8 > match_limit {
                    while ip + len < match_limit && *s.add(r + len) == *s.add(ip + len) {
                        len += 1;
                    }
                }
                let lit = ip - anchor;
                let ml = len - MIN_MATCH;
                *d.add(o) = ((lit.min(15) as u8) << 4) | ml.min(15) as u8;
                o += 1;
                if lit >= 15 {
                    length_bytes(&mut o, lit - 15);
                }
                std::ptr::copy_nonoverlapping(s.add(anchor), d.add(o), lit);
                o += lit;
                let off = ip - r;
                *d.add(o) = (off & 255) as u8;
                *d.add(o + 1) = (off >> 8) as u8;
                o += 2;
                if ml >= 15 {
                    length_bytes(&mut o, ml - 15);
                }
                ip += len;
                anchor = ip;
                if ip >= 2 && ip - 2 < ip_limit {
                    *t.add(hash(r32(s, ip - 2))) = (ip - 2) as i32;
                }
            }
        }
    }
    let lit = n - anchor;
    unsafe {
        *d.add(o) = (lit.min(15) as u8) << 4;
    }
    o += 1;
    if lit >= 15 {
        length_bytes(&mut o, lit - 15);
    }
    unsafe { std::ptr::copy_nonoverlapping(s.add(anchor), d.add(o), lit) };
    o + lit
}

/// Compresses one LZ4 block (greedy, same choices as the TypeScript compressor: byte-identical output).
pub fn lz4_compress_block(src: &[u8]) -> Vec<u8> {
    let mut out = vec![0u8; bound(src.len())];
    let mut table = vec![-1i32; 1 << HASH_LOG];
    let n = compress_into(src, &mut out, &mut table);
    out.truncate(n);
    out
}

/// One LZ4 frame: independent 4 MB blocks, no checksums but the header's.
pub fn lz4_compress_frame(src: &[u8]) -> Vec<u8> {
    const BLOCK: usize = 4 << 20;
    let mut table = vec![-1i32; 1 << HASH_LOG];
    // room for the header, each block's worst case and size word, the end mark
    let blocks = src.len().div_ceil(BLOCK);
    let mut out = vec![0u8; 7 + blocks * (bound(BLOCK.min(src.len())) + 4) + 4];
    out[..4].copy_from_slice(&MAGIC.to_le_bytes());
    out[4] = 0x60;
    out[5] = 0x70;
    out[6] = ((xxh32(&[0x60, 0x70], 0) >> 8) & 255) as u8;
    let mut o = 7;
    for raw in src.chunks(BLOCK) {
        let c = compress_into(raw, &mut out[o + 4..], &mut table);
        if c >= raw.len() {
            out[o..o + 4].copy_from_slice(&((raw.len() as u32) | 0x8000_0000).to_le_bytes());
            out[o + 4..o + 4 + raw.len()].copy_from_slice(raw);
            o += 4 + raw.len();
        } else {
            out[o..o + 4].copy_from_slice(&(c as u32).to_le_bytes());
            o += 4 + c;
        }
    }
    out[o..o + 4].fill(0);
    out.truncate(o + 4);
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
