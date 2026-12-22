//! LZMA and LZMA2 for 7z archives (EPLAN .edz / .zw1): port of `prop/lzma.ts` (same output, same
//! messages). The output size is known, the output buffer is the dictionary. Past the end of its input
//! the range coder reads zeros (as the TypeScript code does); reads before the output start give 0 (a
//! JavaScript out-of-bounds read).

use crate::abi::{KResult, KernelError, finish, input};

const PROB_INIT: u16 = 1024;
const END_POS_MODEL_INDEX: u32 = 14;

fn err(msg: &str) -> KernelError {
    KernelError::new(msg)
}

/// Range decoder over `src[pos..end)`.
pub(crate) struct Rc<'a> {
    src: &'a [u8],
    pos: usize,
    end: usize,
    range: u32,
    code: u32,
}

impl<'a> Rc<'a> {
    fn new(src: &'a [u8]) -> Self {
        Rc { src, pos: 0, end: 0, range: 0, code: 0 }
    }

    fn init(&mut self, start: usize, end: usize) -> KResult<()> {
        self.pos = start;
        self.end = end;
        let first = self.src.get(self.pos).copied();
        self.pos += 1;
        if first != Some(0) {
            return Err(err("lzma: bad range coder start"));
        }
        self.range = 0xffff_ffff;
        self.code = 0;
        for _ in 0..4 {
            self.code = (self.code << 8) | self.byte();
        }
        if self.code == self.range {
            return Err(err("lzma: bad range coder code"));
        }
        Ok(())
    }

    #[inline(always)]
    fn byte(&mut self) -> u32 {
        let b = if self.pos < self.end { self.src[self.pos] as u32 } else { 0 };
        self.pos += 1;
        b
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

/// `parseLzmaPropsByte`: (lc, lp, pb).
pub fn parse_props_byte(d: u32) -> KResult<(u32, u32, u32)> {
    if d >= 9 * 5 * 5 {
        return Err(err("lzma: bad properties"));
    }
    Ok((d % 9, (d / 9) % 5, d / 45))
}

struct Dec {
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
    pos_special: [u16; 115],
    align: [u16; 16],
    len_dec: LenDec,
    rep_len_dec: LenDec,
    state: usize,
    rep0: u32,
    rep1: u32,
    rep2: u32,
    rep3: u32,
    dict_start: usize,
}

impl Dec {
    fn new() -> Self {
        Dec {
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
            pos_special: [0; 115],
            align: [0; 16],
            len_dec: LenDec::new(),
            rep_len_dec: LenDec::new(),
            state: 0,
            rep0: 0,
            rep1: 0,
            rep2: 0,
            rep3: 0,
            dict_start: 0,
        }
    }

    fn set_props(&mut self, (lc, lp, pb): (u32, u32, u32)) -> KResult<()> {
        if lc > 8 || lp > 4 || pb > 4 {
            return Err(err("lzma: bad properties"));
        }
        self.lc = lc;
        self.lp = lp;
        self.pb = pb;
        let n = 0x300usize << (lc + lp);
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
        self.pos_special.fill(PROB_INIT);
        self.align.fill(PROB_INIT);
        self.len_dec = LenDec::new();
        self.rep_len_dec = LenDec::new();
        self.state = 0;
        self.rep0 = 0;
        self.rep1 = 0;
        self.rep2 = 0;
        self.rep3 = 0;
    }

    fn distance(&mut self, rc: &mut Rc, len: u32) -> u32 {
        let len_state = len.min(3) as usize;
        let slot = rc.tree(&mut self.pos_slot[len_state << 6..(len_state << 6) + 64], 6);
        if slot < 4 {
            return slot;
        }
        let num_direct = (slot >> 1) - 1;
        let mut dist = (2 | (slot & 1)) << num_direct;
        if slot < END_POS_MODEL_INDEX {
            let base = (dist - slot) as usize;
            dist += rc.reverse(&mut self.pos_special[base..], num_direct);
        } else {
            dist = dist.wrapping_add(rc.direct(num_direct - 4) << 4);
            dist = dist.wrapping_add(rc.reverse(&mut self.align, 4));
        }
        dist
    }

    /// Decodes from `pos` until `end` (or an end marker); answers the new position.
    fn decode(&mut self, rc: &mut Rc, out: &mut [u8], mut pos: usize, end: usize, allow_end_marker: bool) -> KResult<usize> {
        let lc_shift = 8 - self.lc;
        let lp_mask = (1usize << self.lp) - 1;
        let pb_mask = (1usize << self.pb) - 1;
        let lc = self.lc;
        let mut state = self.state;
        let (mut rep0, mut rep1, mut rep2, mut rep3) = (self.rep0, self.rep1, self.rep2, self.rep3);
        let dict_start = self.dict_start;
        // a JavaScript read: out of bounds gives undefined → 0
        let at = |out: &[u8], i: isize| -> u8 { if i >= 0 && (i as usize) < out.len() { out[i as usize] } else { 0 } };
        while pos < end {
            let pos_state = pos & pb_mask;
            if rc.bit(&mut self.is_match[(state << 4) + pos_state]) == 0 {
                let prev = if pos > dict_start { out[pos - 1] as u32 } else { 0 };
                let base = 0x300 * (((pos & lp_mask) << lc) + (prev >> lc_shift) as usize);
                let lit = &mut self.literal[base..base + 0x300];
                let mut sym = 1usize;
                if state >= 7 {
                    let mut match_byte = at(out, pos as isize - rep0 as isize - 1) as u32;
                    while sym < 0x100 {
                        let match_bit = ((match_byte >> 7) & 1) as usize;
                        match_byte <<= 1;
                        let b = rc.bit(&mut lit[((1 + match_bit) << 8) + sym]) as usize;
                        sym = (sym << 1) | b;
                        if match_bit != b {
                            break;
                        }
                    }
                }
                while sym < 0x100 {
                    sym = (sym << 1) | rc.bit(&mut lit[sym]) as usize;
                }
                out[pos] = sym as u8;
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
                    return Err(err("lzma: repeat before any data"));
                }
                if rc.bit(&mut self.is_rep_g0[state]) == 0 {
                    if rc.bit(&mut self.is_rep0_long[(state << 4) + pos_state]) == 0 {
                        state = if state < 7 { 9 } else { 11 };
                        out[pos] = at(out, pos as isize - rep0 as isize - 1);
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
                len = self.rep_len_dec.decode(rc, pos_state);
                state = if state < 7 { 8 } else { 11 };
            } else {
                rep3 = rep2;
                rep2 = rep1;
                rep1 = rep0;
                len = self.len_dec.decode(rc, pos_state);
                state = if state < 7 { 7 } else { 10 };
                rep0 = self.distance(rc, len);
                if rep0 == 0xffff_ffff {
                    if !allow_end_marker && pos < end {
                        return Err(err("lzma: early end marker"));
                    }
                    self.state = state;
                    return Ok(pos);
                }
                if rep0 as usize >= pos - dict_start {
                    return Err(err("lzma: distance beyond the data"));
                }
            }
            len += 2;
            let len = len as usize;
            if len > end - pos {
                return Err(err("lzma: data past the declared size"));
            }
            let from = pos as isize - rep0 as isize - 1;
            copy_match(out, from, pos, len);
            pos += len;
        }
        self.state = state;
        self.rep0 = rep0;
        self.rep1 = rep1;
        self.rep2 = rep2;
        self.rep3 = rep3;
        Ok(pos)
    }
}

/// `for (i < len) out[pos + i] = out[from + i]` (forward, so overlaps repeat); `from` may be negative
/// (a JavaScript read before the buffer gives 0).
#[inline(always)]
pub(crate) fn copy_match(out: &mut [u8], from: isize, pos: usize, len: usize) {
    if from >= 0 {
        let from = from as usize;
        let dist = pos - from;
        if dist >= len {
            out.copy_within(from..from + len, pos);
        } else if dist == 1 {
            let b = out[from];
            out[pos..pos + len].fill(b);
        } else {
            // overlapping: copy in pieces of `dist`, each a copy of what is already written
            let mut done = 0;
            while done < len {
                let n = dist.min(len - done);
                out.copy_within(from + done..from + done + n, pos + done);
                done += n;
            }
        }
    } else {
        for i in 0..len {
            let s = from + i as isize;
            out[pos + i] = if s >= 0 { out[s as usize] } else { 0 };
        }
    }
}

/// Raw LZMA (7z coder 03 01 01): `props0` is the first of the `props_len` coder property bytes.
pub fn decode_lzma(src: &[u8], props0: u32, props_len: usize, out_size: usize) -> KResult<Vec<u8>> {
    if props_len < 5 {
        return Err(err("lzma: short properties"));
    }
    let mut out = vec![0u8; out_size];
    let mut rc = Rc::new(src);
    rc.init(0, src.len())?;
    let mut dec = Dec::new();
    dec.set_props(parse_props_byte(props0)?)?;
    dec.reset_state();
    let pos = dec.decode(&mut rc, &mut out, 0, out_size, true)?;
    if pos != out_size {
        return Err(err("lzma: stream ended early"));
    }
    Ok(out)
}

/// LZMA2 (7z coder 21).
pub fn decode_lzma2(src: &[u8], out_size: usize) -> KResult<Vec<u8>> {
    let mut out = vec![0u8; out_size];
    let mut rc = Rc::new(src);
    let mut dec = Dec::new();
    let g = |i: usize| -> usize { src.get(i).copied().unwrap_or(0) as usize };
    let mut p = 0usize;
    let mut pos = 0usize;
    let mut need_props = true;
    let mut need_dict_reset = true;
    loop {
        if p >= src.len() {
            return Err(err("lzma2: truncated"));
        }
        let c = src[p] as usize;
        p += 1;
        if c == 0 {
            break;
        }
        if c == 1 || c == 2 {
            if c == 2 && need_dict_reset {
                return Err(err("lzma2: missing dictionary reset"));
            }
            if c == 1 {
                dec.dict_start = pos;
                need_dict_reset = false;
            }
            let size = ((g(p) << 8) | g(p + 1)) + 1;
            p += 2;
            if p + size > src.len() || pos + size > out_size {
                return Err(err("lzma2: stored chunk overflows"));
            }
            out[pos..pos + size].copy_from_slice(&src[p..p + size]);
            p += size;
            pos += size;
            continue;
        }
        if c < 0x80 {
            return Err(err("lzma2: bad control byte"));
        }
        let unpacked = ((c & 0x1f) << 16) + ((g(p) << 8) | g(p + 1)) + 1;
        let packed = ((g(p + 2) << 8) | g(p + 3)) + 1;
        p += 4;
        let mode = (c >> 5) & 3;
        if mode == 3 {
            dec.dict_start = pos;
            need_dict_reset = false;
        } else if need_dict_reset {
            return Err(err("lzma2: missing dictionary reset"));
        }
        if mode >= 2 {
            if p >= src.len() {
                // TypeScript: the properties byte reads undefined (NaN lc, no error), the chunk then
                // cannot fit: "chunk overflows" below, whatever else
                return Err(err("lzma2: chunk overflows"));
            }
            dec.set_props(parse_props_byte(src[p] as u32)?)?;
            p += 1;
            if dec.lc + dec.lp > 4 {
                return Err(err("lzma2: lc + lp > 4"));
            }
            need_props = false;
        } else if need_props {
            return Err(err("lzma2: missing properties"));
        }
        if mode >= 1 {
            dec.reset_state();
        }
        if pos + unpacked > out_size || p + packed > src.len() {
            return Err(err("lzma2: chunk overflows"));
        }
        rc.init(p, p + packed)?;
        let end = dec.decode(&mut rc, &mut out, pos, pos + unpacked, false)?;
        if end != pos + unpacked {
            return Err(err("lzma2: chunk ended early"));
        }
        pos = end;
        p += packed;
    }
    if pos != out_size {
        return Err(err("lzma2: size mismatch"));
    }
    Ok(out)
}

// ---- exports ----

/// # Safety
/// `src` / `len` from `fp_alloc`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn fp_lzma_decode(src: *const u8, len: usize, props0: u32, props_len: usize, out_size: usize) -> i32 {
    finish(decode_lzma(unsafe { input(src, len) }, props0, props_len, out_size))
}

/// # Safety
/// `src` / `len` from `fp_alloc`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn fp_lzma2_decode(src: *const u8, len: usize, out_size: usize) -> i32 {
    finish(decode_lzma2(unsafe { input(src, len) }, out_size))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stored_chunks_and_errors() {
        let src = [0x01, 0x00, 0x04, b'h', b'e', b'l', b'l', b'o', 0x00];
        assert_eq!(decode_lzma2(&src, 5).unwrap(), b"hello");
        assert_eq!(decode_lzma2(&src, 6).unwrap_err().0, "lzma2: size mismatch");
        assert_eq!(decode_lzma2(&[0x02, 0, 0, 0x41, 0], 1).unwrap_err().0, "lzma2: missing dictionary reset");
        assert_eq!(decode_lzma2(&src[..4], 5).unwrap_err().0, "lzma2: stored chunk overflows");
        assert_eq!(decode_lzma(&[], 93, 5, 4).unwrap_err().0, "lzma: bad range coder start");
        assert_eq!(parse_props_byte(93).unwrap(), (3, 0, 2));
    }

    #[test]
    fn copy_overlaps() {
        let mut b = vec![1, 2, 3, 0, 0, 0, 0, 0, 0];
        copy_match(&mut b, 0, 3, 6);
        assert_eq!(b, [1, 2, 3, 1, 2, 3, 1, 2, 3]);
        let mut c = vec![7, 0, 0, 0];
        copy_match(&mut c, -2, 1, 3);
        assert_eq!(c, [7, 0, 0, 7]);
    }
}
