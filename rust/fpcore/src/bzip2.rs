//! bzip2 decoding (GIMP .xcf.bz2, ROS 1 bag bz2 chunks): port of `gimp/bzip2.ts` (the Large File
//! extension's `ros/bzip2.ts` is the same code). Same output and the same error at the same point:
//! errors are reported as `code\nmessage` (the TypeScript DecodeError's code and message), or
//! `too-large\n<cap>` for the TooLargeError.
//!
//! Faster than the TypeScript version: 64-bit bit buffer, table-driven Huffman decoding (with the
//! bit-by-bit canonical decoder as the fallback for long codes and the stream's end), no per-byte
//! output growth checks.

use crate::abi::{KResult, KernelError, finish, input};

#[cold]
#[inline(never)]
fn derr(code: &str, msg: &str) -> KernelError {
    KernelError(format!("{code}\n{msg}"))
}

#[cold]
#[inline(never)]
fn truncated() -> KernelError {
    derr("bzip2-truncated", "unexpected end of the bzip2 data")
}

struct Bits<'a> {
    b: &'a [u8],
    pos: usize,
    buf: u64,
    /// valid bits in `buf` (the low `n` bits)
    n: u32,
}

impl<'a> Bits<'a> {
    fn new(b: &'a [u8]) -> Self {
        Bits { b, pos: 0, buf: 0, n: 0 }
    }
    #[inline(never)]
    fn refill(&mut self) {
        if self.pos + 8 <= self.b.len() && self.n <= 55 {
            // load whole bytes up to 56+ bits
            let w = u64::from_be_bytes(self.b[self.pos..self.pos + 8].try_into().unwrap());
            let take = (63 - self.n) >> 3; // bytes that fit
            self.buf = (self.buf << (take * 8)) | (w >> (64 - take * 8));
            self.n += take * 8;
            self.pos += take as usize;
        } else {
            while self.n <= 56 && self.pos < self.b.len() {
                self.buf = (self.buf << 8) | self.b[self.pos] as u64;
                self.pos += 1;
                self.n += 8;
            }
        }
    }
    #[inline(always)]
    fn bits(&mut self, count: u32) -> KResult<u32> {
        if self.n < count {
            self.refill();
            if self.n < count {
                return Err(truncated());
            }
        }
        self.n -= count;
        Ok(((self.buf >> self.n) & ((1u64 << count) - 1)) as u32)
    }
    #[inline(always)]
    fn bit(&mut self) -> KResult<u32> {
        self.bits(1)
    }
    /// Up to `count` (<= 32) bits without consuming them, when that many remain.
    #[inline(always)]
    fn peek(&mut self, count: u32) -> Option<u32> {
        if self.n < count {
            self.refill();
            if self.n < count {
                return None;
            }
        }
        Some(((self.buf >> (self.n - count)) & ((1u64 << count) - 1)) as u32)
    }
    #[inline(always)]
    fn skip(&mut self, count: u32) {
        self.n -= count;
    }
    fn align(&mut self) {
        self.n -= self.n % 8;
    }
    fn at_end(&self) -> bool {
        self.pos >= self.b.len() && self.n < 8
    }
}

const CRC_TABLE: [u32; 256] = {
    let mut t = [0u32; 256];
    let mut i = 0;
    while i < 256 {
        let mut c = (i as u32) << 24;
        let mut k = 0;
        while k < 8 {
            c = if c & 0x8000_0000 != 0 { (c << 1) ^ 0x04c1_1db7 } else { c << 1 };
            k += 1;
        }
        t[i] = c;
        i += 1;
    }
    t
};

const MAX_GROUPS: usize = 6;
const MAX_CODE_LEN: i32 = 20;
const GROUP_SIZE: u32 = 50;
/// first-level lookup table bits
const LOOKUP: u32 = 10;

/// One Huffman group: the canonical tables of the TypeScript code plus a lookup table.
struct Group {
    limit: [i32; 22],
    base: [i32; 22],
    perm: Vec<i32>,
    min_len: i32,
    /// lookup bits (0: none, always the slow path)
    tbits: u32,
    /// entry: 0 = slow path; else (len << 16) | symbol, or (len << 16) | 0xffff for a bad code
    table: Vec<u32>,
}

impl Group {
    /// The TypeScript decoder on a known bit string: Some((len, Ok(sym) | Err)) when it decides
    /// within `width` bits.
    fn decide(&self, v: u32, width: u32, alpha: usize) -> Option<(u32, Option<i32>)> {
        let mut zn = self.min_len;
        if zn as u32 > width {
            return None;
        }
        let mut zvec = (v >> (width - zn as u32)) as i32;
        while zvec > self.limit[zn as usize] {
            zn += 1;
            if zn > MAX_CODE_LEN || zn as u32 > width {
                return None;
            }
            zvec = (zvec << 1) | ((v >> (width - zn as u32)) & 1) as i32;
        }
        let k = zvec.wrapping_sub(self.base[zn as usize]);
        if k < 0 || k as usize >= alpha { Some((zn as u32, None)) } else { Some((zn as u32, Some(self.perm[k as usize]))) }
    }

    fn build_table(&mut self, max_len: i32, alpha: usize) {
        if self.min_len as u32 > LOOKUP {
            self.tbits = 0;
            return;
        }
        let tb = (max_len as u32).min(LOOKUP).max(self.min_len as u32);
        self.tbits = tb;
        let mut table = vec![0u32; 1 << tb];
        for (v, e) in table.iter_mut().enumerate() {
            if let Some((len, r)) = self.decide(v as u32, tb, alpha) {
                *e = (len << 16) | r.map(|s| s as u32 & 0xffff).unwrap_or(0xffff);
            }
        }
        self.table = table;
    }
}

#[cold]
#[inline(never)]
fn bad_code() -> KernelError {
    derr("bzip2-huffman", "damaged bzip2 block (Huffman code)")
}

/// The TypeScript nextSym's code reading, bit by bit (long codes, the end of the data).
fn slow_sym(r: &mut Bits, g: &Group, alpha: usize) -> KResult<i32> {
    let mut zn = g.min_len;
    let mut zvec = r.bits(zn as u32)? as i32;
    while zvec > g.limit[zn as usize] {
        zn += 1;
        if zn > MAX_CODE_LEN {
            return Err(bad_code());
        }
        zvec = (zvec << 1) | r.bit()? as i32;
    }
    let k = zvec.wrapping_sub(g.base[zn as usize]);
    if k < 0 || k as usize >= alpha {
        return Err(bad_code());
    }
    Ok(g.perm[k as usize])
}

#[inline(always)]
fn sym(r: &mut Bits, g: &Group, alpha: usize) -> KResult<i32> {
    if g.tbits != 0
        && let Some(v) = r.peek(g.tbits)
    {
        let e = g.table[v as usize];
        if e != 0 {
            r.skip(e >> 16);
            let s = e & 0xffff;
            if s == 0xffff {
                return Err(bad_code());
            }
            return Ok(s as i32);
        }
    }
    slow_sym(r, g, alpha)
}

struct Out {
    buf: Vec<u8>,
    /// the cap reported in the error
    cap: usize,
    /// bytes accepted: the TypeScript Sink's first buffer is at least 16 bytes and only growing it checks the cap
    limit: usize,
}

/// Decodes a .bz2 file (one or more concatenated streams), at most `cap` output bytes.
pub fn bunzip2(src: &[u8], cap: usize) -> KResult<Vec<u8>> {
    let mut r = Bits::new(src);
    let mut out = Out { buf: Vec::with_capacity(cap.min((1usize << 16).max(src.len().saturating_mul(4)))), cap, limit: cap.max(16) };
    let mut streams = 0;
    let mut tt: Vec<u32> = Vec::new();
    loop {
        if r.at_end() {
            break;
        }
        if r.bits(8)? != 0x42 || r.bits(8)? != 0x5a || r.bits(8)? != 0x68 {
            if streams > 0 {
                break;
            }
            return Err(derr("bzip2-magic", "not bzip2 data (no \"BZh\" signature)"));
        }
        let level = r.bits(8)? as i32 - 0x30;
        if !(1..=9).contains(&level) {
            return Err(derr("bzip2-level", "invalid bzip2 block size"));
        }
        let max_block = level as usize * 100_000;
        tt.clear();
        tt.resize(max_block, 0);
        loop {
            let hi = r.bits(24)?;
            let lo = r.bits(24)?;
            if hi == 0x314159 && lo == 0x265359 {
                decode_block(&mut r, &mut tt, max_block, &mut out)?;
                continue;
            }
            if hi == 0x177245 && lo == 0x385090 {
                r.bits(16)?;
                r.bits(16)?;
                r.align();
                break;
            }
            return Err(derr("bzip2-block", "damaged bzip2 data (bad block signature)"));
        }
        streams += 1;
        if r.at_end() {
            break;
        }
    }
    Ok(out.buf)
}

fn decode_block(r: &mut Bits, tt: &mut [u32], max_block: usize, out: &mut Out) -> KResult<()> {
    let block_crc = (r.bits(16)? << 16) | r.bits(16)?;
    if r.bit()? != 0 {
        return Err(derr("bzip2-randomised", "randomised bzip2 blocks (bzip2 0.9.0) are not supported"));
    }
    let orig_ptr = r.bits(24)? as usize;

    let used = r.bits(16)?;
    let mut seq_to_unseq = [0u8; 256];
    let mut n_in_use = 0usize;
    for i in 0..16 {
        if used & (0x8000 >> i) == 0 {
            continue;
        }
        let bits = r.bits(16)?;
        for j in 0..16 {
            if bits & (0x8000 >> j) != 0 {
                seq_to_unseq[n_in_use] = (i * 16 + j) as u8;
                n_in_use += 1;
            }
        }
    }
    if n_in_use == 0 {
        return Err(derr("bzip2-symbols", "damaged bzip2 block (no symbols)"));
    }
    let alpha = n_in_use + 2;

    let n_groups = r.bits(3)? as usize;
    if !(2..=MAX_GROUPS).contains(&n_groups) {
        return Err(derr("bzip2-groups", "damaged bzip2 block (Huffman groups)"));
    }
    let n_selectors = r.bits(15)? as usize;
    if n_selectors < 1 {
        return Err(derr("bzip2-selectors", "damaged bzip2 block (selectors)"));
    }
    let mut mtf_groups = [0u8, 1, 2, 3, 4, 5];
    let mut selectors = vec![0u8; n_selectors];
    for s in selectors.iter_mut() {
        let mut j = 0usize;
        while r.bit()? != 0 {
            j += 1;
            if j >= n_groups {
                return Err(derr("bzip2-selectors", "damaged bzip2 block (selector)"));
            }
        }
        let v = mtf_groups[j];
        while j > 0 {
            mtf_groups[j] = mtf_groups[j - 1];
            j -= 1;
        }
        mtf_groups[0] = v;
        *s = v;
    }

    let mut groups: Vec<Group> = Vec::with_capacity(n_groups);
    let mut len = vec![0u8; alpha];
    for _ in 0..n_groups {
        let mut curr = r.bits(5)? as i32;
        for l in len.iter_mut() {
            loop {
                if !(1..=MAX_CODE_LEN).contains(&curr) {
                    return Err(derr("bzip2-codes", "damaged bzip2 block (code lengths)"));
                }
                if r.bit()? == 0 {
                    break;
                }
                curr += if r.bit()? != 0 { -1 } else { 1 };
            }
            *l = curr as u8;
        }
        let mut min_len = 32i32;
        let mut max_len = 0i32;
        for &l in len.iter() {
            max_len = max_len.max(l as i32);
            min_len = min_len.min(l as i32);
        }
        let mut perm = vec![0i32; alpha];
        let mut base = [0i32; 22];
        let mut limit = [0i32; 22];
        let mut pp = 0;
        for i in min_len..=max_len {
            for (j, &l) in len.iter().enumerate() {
                if l as i32 == i {
                    perm[pp] = j as i32;
                    pp += 1;
                }
            }
        }
        for &l in len.iter() {
            base[l as usize + 1] += 1;
        }
        for i in 1..22 {
            base[i] += base[i - 1];
        }
        let mut vec = 0i32;
        for i in min_len..=max_len {
            vec = vec.wrapping_add(base[i as usize + 1] - base[i as usize]);
            limit[i as usize] = vec.wrapping_sub(1);
            vec = vec.wrapping_shl(1);
        }
        for l in limit.iter_mut().skip((max_len + 1) as usize) {
            *l = 0x7fff_ffff;
        }
        for i in (min_len + 1)..=max_len {
            base[i as usize] = (limit[i as usize - 1].wrapping_add(1)).wrapping_shl(1).wrapping_sub(base[i as usize]);
        }
        let mut g = Group { limit, base, perm, min_len, tbits: 0, table: Vec::new() };
        g.build_table(max_len, alpha);
        groups.push(g);
    }

    // MTF / RLE2 into tt
    let eob = n_in_use as i32 + 1;
    let mut mtf = [0u8; 256];
    for (i, m) in mtf.iter_mut().enumerate() {
        *m = i as u8;
    }
    let mut counts = [0i32; 256];
    let mut nblock = 0usize;
    let mut group_pos = 0u32;
    let mut group_no = 0usize; // next selector
    let mut g = &groups[0];
    macro_rules! next_sym {
        () => {{
            if group_pos == 0 {
                if group_no >= n_selectors {
                    return Err(derr("bzip2-selectors", "damaged bzip2 block (ran out of selectors)"));
                }
                group_pos = GROUP_SIZE;
                g = &groups[selectors[group_no] as usize];
                group_no += 1;
            }
            group_pos -= 1;
            sym(r, g, alpha)?
        }};
    }
    let mut s = next_sym!();
    loop {
        if s == eob {
            break;
        }
        if s <= 1 {
            let mut es = 0usize;
            let mut n = 1usize;
            loop {
                es += if s == 0 { n } else { 2 * n };
                n <<= 1;
                if n > 1 << 21 {
                    return Err(derr("bzip2-run", "damaged bzip2 block (run too long)"));
                }
                s = next_sym!();
                if s > 1 {
                    break;
                }
            }
            let uc = seq_to_unseq[mtf[0] as usize];
            if nblock + es > max_block {
                return Err(derr("bzip2-overflow", "damaged bzip2 block (block too long)"));
            }
            counts[uc as usize] += es as i32;
            tt[nblock..nblock + es].fill(uc as u32);
            nblock += es;
            continue;
        }
        let nn = (s - 1) as usize;
        if nn >= n_in_use {
            return Err(derr("bzip2-symbol", "damaged bzip2 block (symbol)"));
        }
        let v = mtf[nn];
        mtf.copy_within(0..nn, 1);
        mtf[0] = v;
        let uc = seq_to_unseq[v as usize];
        if nblock >= max_block {
            return Err(derr("bzip2-overflow", "damaged bzip2 block (block too long)"));
        }
        counts[uc as usize] += 1;
        tt[nblock] = uc as u32;
        nblock += 1;
        s = next_sym!();
    }
    if orig_ptr >= nblock {
        return Err(derr("bzip2-origptr", "damaged bzip2 block (origin pointer)"));
    }

    // inverse BWT
    let mut cftab = [0u32; 256];
    let mut sum = 0u32;
    for i in 0..256 {
        cftab[i] = sum;
        sum = sum.wrapping_add(counts[i] as u32);
    }
    let tt = &mut tt[..nblock];
    for i in 0..nblock {
        let uc = (tt[i] & 0xff) as usize;
        let at = cftab[uc] as usize;
        cftab[uc] += 1;
        tt[at] |= (i as u32) << 8;
    }

    // walk, undo the initial run-length stage, CRC
    let start = out.buf.len();
    let mut pos = (tt[orig_ptr] >> 8) as usize;
    let mut last: i32 = -1;
    let mut run = 0;
    // the output of a block is at most nblock * (1 + 255 / 5) bytes; reserve as it comes
    out.buf.reserve(nblock.min(out.limit.saturating_sub(start)) + 16);
    let mut k = 0usize;
    while k < nblock {
        let e = tt[pos];
        let ch = (e & 0xff) as u8;
        pos = (e >> 8) as usize;
        k += 1;
        if run == 4 {
            if ch > 0 {
                if out.buf.len() + ch as usize > out.limit {
                    return Err(KernelError(format!("too-large\n{}", out.cap)));
                }
                let n = out.buf.len();
                out.buf.resize(n + ch as usize, last as u8);
            }
            run = 0;
            last = -1;
            continue;
        }
        if ch as i32 == last {
            run += 1;
        } else {
            run = 1;
            last = ch as i32;
        }
        if out.buf.len() >= out.limit {
            return Err(KernelError(format!("too-large\n{}", out.cap)));
        }
        out.buf.push(ch);
    }
    let mut crc = 0xffff_ffffu32;
    for &b in &out.buf[start..] {
        crc = (crc << 8) ^ CRC_TABLE[((crc >> 24) as u8 ^ b) as usize];
    }
    if !crc != block_crc {
        return Err(derr("bzip2-crc", "damaged bzip2 data (block CRC mismatch)"));
    }
    Ok(())
}

// ---- exports ----

/// # Safety
/// `src` / `len` from `fp_alloc`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn fp_bzip2_decode(src: *const u8, len: usize, cap: usize) -> i32 {
    finish(bunzip2(unsafe { input(src, len) }, cap))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn b64(s: &str) -> Vec<u8> {
        let mut out = Vec::new();
        let mut acc = 0u32;
        let mut n = 0;
        for c in s.bytes() {
            let v = match c {
                b'A'..=b'Z' => c - b'A',
                b'a'..=b'z' => c - b'a' + 26,
                b'0'..=b'9' => c - b'0' + 52,
                b'+' => 62,
                b'/' => 63,
                _ => continue,
            } as u32;
            acc = (acc << 6) | v;
            n += 6;
            if n >= 8 {
                n -= 8;
                out.push((acc >> n) as u8);
            }
        }
        out
    }

    const BZ2: &str = "QlpoOTFBWSZTWVBRRKoAAEuXgMAgAKJAAD/zgFAACCAAcFGjIGjTI0ClVGgaNGE9Rwi0Rd0WNOsLui8Is0WW56mkwixrOyLzUtckW01m84n2dKLCLNFxftuZ/F3JFOFCQUFFEqg=";
    const BZ2X2: &str = "QlpoOTFBWSZTWaRjnbsAAACRgEAAASAcACAAIYAMAycu4u5IpwoSFIxzt2BCWmg5MUFZJlNZJooCNAAAAoGADgGIACAAIhhoMAcCmF3JFOFCQJooCNA=";

    #[test]
    fn decodes() {
        let want = format!("{}{}{}end", "GIMP xcf demo ".repeat(50), "abcdefghij".repeat(5), "z".repeat(300));
        assert_eq!(bunzip2(&b64(BZ2), 1 << 20).unwrap(), want.as_bytes());
        assert_eq!(bunzip2(&b64(BZ2X2), 1 << 20).unwrap(), b"first second");
    }

    #[test]
    fn errors() {
        let b = b64(BZ2);
        assert_eq!(bunzip2(&b, 100).unwrap_err().0, "too-large\n100");
        assert_eq!(bunzip2(&b[..40], 1 << 20).unwrap_err().0, "bzip2-truncated\nunexpected end of the bzip2 data");
        assert_eq!(bunzip2(b"not bzip2 at all", 100).unwrap_err().0, "bzip2-magic\nnot bzip2 data (no \"BZh\" signature)");
        assert_eq!(bunzip2(&[], 100).unwrap(), b"");
    }
}
