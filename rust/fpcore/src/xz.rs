//! .xz (GIMP .xcf.xz): the xz container with the LZMA2 filter and the delta filter. Port of
//! `gimp/xz.ts` (same output, same errors). Errors carry the TypeScript `DecodeError` code:
//! the message is `code<TAB>text`; the cap error is `too-large<TAB>…`.

use crate::abi::{KResult, KernelError, finish, input};
use crate::lzma::copy_match;

const PROB_INIT: u16 = 1024;

fn derr(code: &str, msg: &str) -> KernelError {
    KernelError(format!("{code}\t{msg}"))
}

fn truncated_lzma() -> KernelError {
    derr("xz-truncated", "unexpected end of the LZMA data")
}

/// Output with the TypeScript `Sink`'s cap.
struct Sink {
    buf: Vec<u8>,
    cap: usize,
}

impl Sink {
    fn ensure(&mut self, n: usize) -> KResult<()> {
        // the TypeScript Sink starts at 16 bytes at least: below that the cap is 16
        if self.buf.len() + n > self.cap.max(16) {
            return Err(KernelError(format!("too-large\tthe decompressed data exceeds {} bytes", self.cap)));
        }
        Ok(())
    }
}

/// Range decoder: running out of input is the TypeScript `byte()` throwing. Here it sets `eof` and
/// feeds zeros; every place that could fail otherwise, and the chunk's end, checks `eof` first, so the
/// error reported is the same as the TypeScript one.
struct Rc<'a> {
    b: &'a [u8],
    pos: usize,
    end: usize,
    range: u32,
    code: u32,
    eof: bool,
}

impl<'a> Rc<'a> {
    fn new(b: &'a [u8], start: usize, end: usize) -> KResult<Self> {
        let mut rc = Rc { b, pos: start, end, range: 0xffff_ffff, code: 0, eof: false };
        let first = rc.byte();
        if rc.eof {
            return Err(truncated_lzma());
        }
        if first != 0 {
            return Err(derr("xz-range", "damaged LZMA data (range coder)"));
        }
        for _ in 0..4 {
            rc.code = (rc.code << 8) | rc.byte();
            if rc.eof {
                return Err(truncated_lzma());
            }
        }
        if rc.code == rc.range {
            return Err(derr("xz-range", "damaged LZMA data (range coder)"));
        }
        Ok(rc)
    }

    #[inline(always)]
    fn byte(&mut self) -> u32 {
        if self.pos < self.end {
            let v = self.b[self.pos] as u32;
            self.pos += 1;
            v
        } else {
            self.eof = true;
            0
        }
    }

    #[inline(always)]
    fn bit(&mut self, p: &mut u16) -> u32 {
        let pr = *p as u32;
        let bound = (self.range >> 11).wrapping_mul(pr);
        let bit = if self.code < bound {
            self.range = bound;
            *p = (pr + (2048u32.wrapping_sub(pr) >> 5)) as u16;
            0
        } else {
            self.code = self.code.wrapping_sub(bound);
            self.range = self.range.wrapping_sub(bound);
            *p = (pr - (pr >> 5)) as u16;
            1
        };
        if self.range < 0x0100_0000 {
            self.range <<= 8;
            self.code = (self.code << 8) | self.byte();
        }
        bit
    }

    fn direct(&mut self, n: u32) -> u32 {
        let mut res = 0u32;
        for _ in 0..n {
            self.range >>= 1;
            let mut b = 0;
            if self.code >= self.range {
                self.code = self.code.wrapping_sub(self.range);
                b = 1;
            }
            res = (res << 1) | b;
            if self.range < 0x0100_0000 {
                self.range <<= 8;
                self.code = (self.code << 8) | self.byte();
            }
        }
        res
    }

    #[inline]
    fn tree(&mut self, probs: &mut [u16], bits: u32) -> u32 {
        let mut m = 1usize;
        for _ in 0..bits {
            m = (m << 1) + self.bit(&mut probs[m]) as usize;
        }
        m as u32 - (1 << bits)
    }

    fn reverse(&mut self, probs: &mut [u16], bits: u32) -> u32 {
        let mut m = 1usize;
        let mut sym = 0u32;
        for i in 0..bits {
            let b = self.bit(&mut probs[m]);
            m = (m << 1) + b as usize;
            sym |= b << i;
        }
        sym
    }
}

struct LenDec {
    choice: [u16; 2],
    low: [u16; 128],
    mid: [u16; 128],
    high: [u16; 256],
}

impl LenDec {
    fn new() -> Self {
        LenDec { choice: [PROB_INIT; 2], low: [PROB_INIT; 128], mid: [PROB_INIT; 128], high: [PROB_INIT; 256] }
    }
    #[inline]
    fn decode(&mut self, rc: &mut Rc, pos_state: usize) -> u32 {
        if rc.bit(&mut self.choice[0]) == 0 {
            return rc.tree(&mut self.low[pos_state << 3..(pos_state << 3) + 8], 3);
        }
        if rc.bit(&mut self.choice[1]) == 0 {
            return 8 + rc.tree(&mut self.mid[pos_state << 3..(pos_state << 3) + 8], 3);
        }
        16 + rc.tree(&mut self.high, 8)
    }
}

/// LZMA state carried across LZMA2 chunks; the output is the dictionary.
struct Lzma {
    lc: u32,
    lp: u32,
    pb: u32,
    literal: Vec<u16>,
    is_match: [u16; 192],
    is_rep: [u16; 12],
    is_rep_g0: [u16; 12],
    is_rep_g1: [u16; 12],
    is_rep_g2: [u16; 12],
    is_rep0_long: [u16; 192],
    pos_slot: [u16; 256],
    pos_decoders: [u16; 115],
    align: [u16; 16],
    len: LenDec,
    rep_len: LenDec,
    state: usize,
    rep0: u32,
    rep1: u32,
    rep2: u32,
    rep3: u32,
    dict_start: usize,
}

impl Lzma {
    fn new() -> Self {
        Lzma {
            lc: 0,
            lp: 0,
            pb: 0,
            literal: vec![0; 0x300],
            is_match: [0; 192],
            is_rep: [0; 12],
            is_rep_g0: [0; 12],
            is_rep_g1: [0; 12],
            is_rep_g2: [0; 12],
            is_rep0_long: [0; 192],
            pos_slot: [0; 256],
            pos_decoders: [0; 115],
            align: [0; 16],
            len: LenDec::new(),
            rep_len: LenDec::new(),
            state: 0,
            rep0: 0,
            rep1: 0,
            rep2: 0,
            rep3: 0,
            dict_start: 0,
        }
    }

    fn set_props(&mut self, byte: u32) -> KResult<()> {
        if byte > 224 {
            return Err(derr("xz-props", "damaged LZMA2 data (properties)"));
        }
        self.lc = byte % 9;
        let b = byte / 9;
        self.lp = b % 5;
        self.pb = b / 5;
        if self.lc + self.lp > 4 {
            return Err(derr("xz-props", "damaged LZMA2 data (lc + lp > 4)"));
        }
        let n = 0x300usize << (self.lc + self.lp);
        if self.literal.len() != n {
            self.literal = vec![0; n];
        }
        Ok(())
    }

    fn reset_state(&mut self) {
        self.literal.fill(PROB_INIT);
        self.is_match.fill(PROB_INIT);
        self.is_rep.fill(PROB_INIT);
        self.is_rep_g0.fill(PROB_INIT);
        self.is_rep_g1.fill(PROB_INIT);
        self.is_rep_g2.fill(PROB_INIT);
        self.is_rep0_long.fill(PROB_INIT);
        self.pos_slot.fill(PROB_INIT);
        self.pos_decoders.fill(PROB_INIT);
        self.align.fill(PROB_INIT);
        self.len = LenDec::new();
        self.rep_len = LenDec::new();
        self.state = 0;
        self.rep0 = 0;
        self.rep1 = 0;
        self.rep2 = 0;
        self.rep3 = 0;
    }

    /// Decodes exactly `size` bytes of one LZMA2 chunk.
    fn chunk(&mut self, rc: &mut Rc, out: &mut Sink, size: usize) -> KResult<()> {
        out.ensure(size)?;
        let mut pos = out.buf.len();
        let end = pos + size;
        out.buf.resize(end, 0);
        let o = &mut out.buf[..];
        let pb_mask = (1usize << self.pb) - 1;
        let lp_mask = (1usize << self.lp) - 1;
        let lc = self.lc;
        let mut state = self.state;
        let (mut rep0, mut rep1, mut rep2, mut rep3) = (self.rep0, self.rep1, self.rep2, self.rep3);
        let dict_start = self.dict_start;
        let distance_err = || derr("xz-distance", "damaged LZMA data (distance)");
        while pos < end {
            if rc.eof {
                return Err(truncated_lzma());
            }
            let pos_state = (pos - dict_start) & pb_mask;
            if rc.bit(&mut self.is_match[(state << 4) + pos_state]) == 0 {
                let prev = if pos > dict_start { o[pos - 1] as u32 } else { 0 };
                let base = 0x300 * ((((pos - dict_start) & lp_mask) << lc) + (prev >> (8 - lc)) as usize);
                let lit = &mut self.literal[base..base + 0x300];
                let mut sym = 1usize;
                if state >= 7 {
                    if (pos as i64) - (rep0 as i64) - 1 < dict_start as i64 {
                        return Err(if rc.eof { truncated_lzma() } else { distance_err() });
                    }
                    let mut m = o[pos - rep0 as usize - 1] as u32;
                    while sym < 0x100 {
                        let mbit = ((m >> 7) & 1) as usize;
                        m <<= 1;
                        let bit = rc.bit(&mut lit[((1 + mbit) << 8) + sym]) as usize;
                        sym = (sym << 1) | bit;
                        if mbit != bit {
                            break;
                        }
                    }
                }
                while sym < 0x100 {
                    sym = (sym << 1) | rc.bit(&mut lit[sym]) as usize;
                }
                o[pos] = sym as u8;
                pos += 1;
                state = if state < 4 {
                    0
                } else if state < 10 {
                    state - 3
                } else {
                    state - 6
                };
                continue;
            }
            let mut len;
            if rc.bit(&mut self.is_rep[state]) != 0 {
                if pos == dict_start {
                    return Err(if rc.eof { truncated_lzma() } else { derr("xz-rep", "damaged LZMA data (repeat at start)") });
                }
                if rc.bit(&mut self.is_rep_g0[state]) == 0 {
                    if rc.bit(&mut self.is_rep0_long[(state << 4) + pos_state]) == 0 {
                        state = if state < 7 { 9 } else { 11 };
                        if (pos as i64) - (rep0 as i64) - 1 < dict_start as i64 {
                            return Err(if rc.eof { truncated_lzma() } else { distance_err() });
                        }
                        o[pos] = o[pos - rep0 as usize - 1];
                        pos += 1;
                        continue;
                    }
                } else {
                    let dist;
                    if rc.bit(&mut self.is_rep_g1[state]) == 0 {
                        dist = rep1;
                    } else {
                        if rc.bit(&mut self.is_rep_g2[state]) == 0 {
                            dist = rep2;
                        } else {
                            dist = rep3;
                            rep3 = rep2;
                        }
                        rep2 = rep1;
                    }
                    rep1 = rep0;
                    rep0 = dist;
                }
                len = self.rep_len.decode(rc, pos_state);
                state = if state < 7 { 8 } else { 11 };
            } else {
                rep3 = rep2;
                rep2 = rep1;
                rep1 = rep0;
                len = self.len.decode(rc, pos_state);
                state = if state < 7 { 7 } else { 10 };
                let len_state = len.min(3) as usize;
                let slot = rc.tree(&mut self.pos_slot[len_state << 6..(len_state << 6) + 64], 6);
                if slot < 4 {
                    rep0 = slot;
                } else {
                    let num_direct = (slot >> 1) - 1;
                    let mut dist = (2 | (slot & 1)) << num_direct;
                    if slot < 14 {
                        let base = (dist - slot) as usize;
                        dist = dist.wrapping_add(rc.reverse(&mut self.pos_decoders[base..], num_direct));
                    } else {
                        dist = dist.wrapping_add(rc.direct(num_direct - 4) << 4);
                        dist = dist.wrapping_add(rc.reverse(&mut self.align, 4));
                    }
                    if dist == 0xffff_ffff {
                        return Err(if rc.eof { truncated_lzma() } else { derr("xz-marker", "damaged LZMA2 data (end marker inside a chunk)") });
                    }
                    rep0 = dist;
                }
            }
            if rc.eof {
                return Err(truncated_lzma());
            }
            len += 2;
            let len = len as usize;
            let from = pos as i64 - rep0 as i64 - 1;
            if from < dict_start as i64 {
                return Err(distance_err());
            }
            if pos + len > end {
                return Err(derr("xz-length", "damaged LZMA data (match past the chunk)"));
            }
            copy_match(o, from as isize, pos, len);
            pos += len;
        }
        if rc.eof {
            return Err(truncated_lzma());
        }
        self.state = state;
        self.rep0 = rep0;
        self.rep1 = rep1;
        self.rep2 = rep2;
        self.rep3 = rep3;
        Ok(())
    }
}

fn truncated2() -> KernelError {
    derr("xz-truncated", "unexpected end of the LZMA2 data")
}

/// LZMA2 data at b[start..end); answers where it stopped (after the end byte 0x00).
fn lzma2(b: &[u8], start: usize, end: usize, out: &mut Sink) -> KResult<usize> {
    let mut lz = Lzma::new();
    let mut p = start;
    let mut need_dict_reset = true;
    let mut need_props = true;
    loop {
        if p >= end {
            return Err(truncated2());
        }
        let control = b[p] as usize;
        p += 1;
        if control == 0 {
            return Ok(p);
        }
        if control == 1 || control == 2 {
            if control == 1 {
                lz.dict_start = out.buf.len();
                need_dict_reset = false;
            } else if need_dict_reset {
                return Err(derr("xz-dict", "damaged LZMA2 data (no dictionary reset)"));
            }
            if p + 2 > end {
                return Err(truncated2());
            }
            let size = ((b[p] as usize) << 8 | b[p + 1] as usize) + 1;
            p += 2;
            if p + size > end {
                return Err(truncated2());
            }
            out.ensure(size)?;
            out.buf.extend_from_slice(&b[p..p + size]);
            p += size;
            continue;
        }
        if control < 0x80 {
            return Err(derr("xz-control", "damaged LZMA2 data (control byte)"));
        }
        if p + 4 > end {
            return Err(truncated2());
        }
        let unpacked = (control & 0x1f) * 65536 + ((b[p] as usize) << 8) + b[p + 1] as usize + 1;
        let packed = ((b[p + 2] as usize) << 8 | b[p + 3] as usize) + 1;
        p += 4;
        let reset = (control >> 5) & 3;
        if reset == 3 {
            lz.dict_start = out.buf.len();
            need_dict_reset = false;
        } else if need_dict_reset {
            return Err(derr("xz-dict", "damaged LZMA2 data (no dictionary reset)"));
        }
        if reset >= 2 {
            if p >= end {
                return Err(truncated2());
            }
            lz.set_props(b[p] as u32)?;
            p += 1;
            need_props = false;
        } else if need_props {
            return Err(derr("xz-props", "damaged LZMA2 data (no properties)"));
        }
        if reset >= 1 {
            lz.reset_state();
        }
        if p + packed > end {
            return Err(truncated2());
        }
        let mut rc = Rc::new(b, p, p + packed)?;
        lz.chunk(&mut rc, out, unpacked)?;
        p += packed;
    }
}

/// The TypeScript varint: a double, 7 bits at a time (exact up to 2^53, rounded above).
fn varint(b: &[u8], i: &mut usize, end: usize) -> KResult<f64> {
    let mut v = 0f64;
    let mut mul = 1f64;
    for _ in 0..9 {
        if *i >= end {
            return Err(derr("xz-truncated", "unexpected end of the xz data"));
        }
        let byte = b[*i];
        *i += 1;
        v += (byte & 0x7f) as f64 * mul;
        if byte & 0x80 == 0 {
            return Ok(v);
        }
        mul *= 128.0;
    }
    Err(derr("xz-varint", "damaged xz data (integer)"))
}

/// `n.toString(16)` for the integral doubles `varint` answers (below 2^63).
fn hex(n: f64) -> String {
    format!("{:x}", n as u64)
}

const XZ_MAGIC: [u8; 6] = [0xfd, 0x37, 0x7a, 0x58, 0x5a, 0x00];
const CHECK_SIZE: [usize; 16] = [0, 4, 4, 4, 8, 8, 8, 16, 16, 16, 32, 32, 32, 64, 64, 64];

/// Decodes an .xz file (concatenated streams and stream padding allowed), output capped at `cap`.
pub fn unxz(b: &[u8], cap: usize) -> KResult<Vec<u8>> {
    let n = b.len();
    let mut out = Sink { buf: Vec::with_capacity(cap.min((1 << 16).max(n.saturating_mul(4)))), cap };
    let mut p = 0usize;
    let mut streams = 0;
    let truncated = || derr("xz-truncated", "unexpected end of the xz data");
    while p < n {
        if streams > 0 && b[p] == 0 {
            p += 1;
            continue;
        }
        if p + 12 > n || b[p..p + 6] != XZ_MAGIC {
            if streams > 0 {
                break;
            }
            return Err(derr("xz-magic", "not xz data (no xz signature)"));
        }
        let check_type = (b[p + 7] & 0x0f) as usize;
        if b[p + 6] != 0 || b[p + 7] & 0xf0 != 0 {
            return Err(derr("xz-flags", "unsupported xz stream flags"));
        }
        p += 12;
        loop {
            if p >= n {
                return Err(truncated());
            }
            if b[p] == 0 {
                break;
            }
            let h_end = p + (b[p] as usize + 1) * 4;
            if h_end > n {
                return Err(truncated());
            }
            let flags = b[p + 1];
            let mut q = p + 2;
            if flags & 0x40 != 0 {
                varint(b, &mut q, h_end)?;
            }
            if flags & 0x80 != 0 {
                varint(b, &mut q, h_end)?;
            }
            let n_filters = (flags & 3) as usize + 1;
            let mut filters: Vec<(f64, Option<u8>)> = Vec::with_capacity(n_filters);
            for _ in 0..n_filters {
                let id = varint(b, &mut q, h_end)?;
                let size = varint(b, &mut q, h_end)?;
                if q as f64 + size > h_end as f64 {
                    return Err(derr("xz-header", "damaged xz block header"));
                }
                let size = size as usize;
                filters.push((id, if size > 0 { Some(b[q]) } else { None }));
                q += size;
            }
            let last = filters[filters.len() - 1].0;
            if last != 33.0 {
                return Err(derr("xz-filter", &format!("unsupported xz filter 0x{} (only LZMA2 and delta)", hex(last))));
            }
            for f in &filters[..filters.len() - 1] {
                if f.0 != 3.0 {
                    return Err(derr("xz-filter", &format!("unsupported xz filter 0x{} (only LZMA2 and delta)", hex(f.0))));
                }
            }
            p = h_end;
            let block_start = out.buf.len();
            p = lzma2(b, p, n, &mut out)?;
            for f in filters[..filters.len() - 1].iter().rev() {
                undelta(&mut out.buf, block_start, f.1.unwrap_or(0) as usize + 1);
            }
            p = p.next_multiple_of(4);
            p += CHECK_SIZE[check_type];
        }
        // index: skipped with its records, then the 12-byte footer
        let mut q = p + 1;
        let records = varint(b, &mut q, n)?;
        let mut r = 0f64;
        while r < records {
            varint(b, &mut q, n)?;
            varint(b, &mut q, n)?;
            r += 1.0;
        }
        p = q.next_multiple_of(4);
        p += 4 + 12;
        if p > n {
            return Err(truncated());
        }
        streams += 1;
    }
    Ok(out.buf)
}

fn undelta(buf: &mut [u8], start: usize, distance: usize) {
    for i in start + distance..buf.len() {
        buf[i] = buf[i].wrapping_add(buf[i - distance]);
    }
}

// ---- exports ----

/// # Safety
/// `src` / `len` from `fp_alloc`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn fp_xz_decode(src: *const u8, len: usize, cap: usize) -> i32 {
    finish(unxz(unsafe { input(src, len) }, cap))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn errors() {
        assert_eq!(unxz(&[1, 2, 3], 100).unwrap_err().0, "xz-magic\tnot xz data (no xz signature)");
        let mut h = XZ_MAGIC.to_vec();
        h.extend_from_slice(&[0, 1, 0, 0, 0, 0]);
        assert_eq!(unxz(&h, 100).unwrap_err().0, "xz-truncated\tunexpected end of the xz data");
    }
}
