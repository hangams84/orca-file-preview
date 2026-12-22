//! Zstandard decoding: a port of fzstd 0.1.1 (the decoder both plugins vendor: plugin/vendor/zstd.js,
//! largefile-plugin/vendor/fzstd/fzstd.js), one-shot with an output cap, and streaming.
//!
//! The output equals fzstd's, byte for byte, and fzstd's own errors come back with the same code and
//! message. fzstd reads past the end of its input as JavaScript does (`undefined`, which its bit
//! operations turn into 0): this port reads 0 there too. Where damaged data would lead fzstd into
//! JavaScript-specific territory (undefined in arithmetic, NaN, typed-array exceptions or writes that
//! JavaScript silently drops), the kernel stops with `Fail::Fallback` and the host reruns fzstd on the
//! whole input, so even garbage comes out as fzstd makes it. Valid data never takes that path.

use crate::abi::{KResult, KernelError, finish, input};
use std::rc::Rc;

/// fzstd's error messages (index = its error code).
const MSG: [&str; 6] = [
    "invalid zstd data",
    "window size too large (>2046MB)",
    "invalid block type",
    "FSE accuracy too high",
    "match distance too far back",
    "unexpected EOF",
];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Fail {
    /// fzstd's error `code` (same message)
    Err(u8),
    /// the host has to run fzstd itself (JavaScript-specific behaviour on damaged data)
    Fallback,
}

type R<T> = Result<T, Fail>;

impl Fail {
    /// Host message: `<code>\t<fzstd message>` or `fallback`.
    pub fn message(self) -> String {
        match self {
            Fail::Err(c) => format!("{c}\t{}", MSG[c as usize]),
            Fail::Fallback => "fallback".into(),
        }
    }
}

#[cold]
fn fallback<T>() -> R<T> {
    Err(Fail::Fallback)
}

#[cold]
fn ferr<T>(code: u8) -> R<T> {
    Err(Fail::Err(code))
}

/// `dat[i]` as fzstd sees it: 0 outside the array.
#[inline(always)]
fn g(d: &[u8], i: i64) -> u32 {
    if (i as u64) < d.len() as u64 { d[i as usize] as u32 } else { 0 }
}

/// Four bytes little-endian from `c` (0 outside the array); callers mask to the bytes fzstd reads.
#[inline(always)]
fn rd(d: &[u8], c: i64) -> u32 {
    if c >= 0 && (c as u64) + 4 <= d.len() as u64 {
        u32::from_le_bytes([d[c as usize], d[c as usize + 1], d[c as usize + 2], d[c as usize + 3]])
    } else {
        g(d, c) | (g(d, c + 1) << 8) | (g(d, c + 2) << 16) | (g(d, c + 3) << 24)
    }
}

/// JavaScript `subarray(a, b)` for 0 <= a: clamped to the array, empty when b < a.
fn sub(d: &[u8], a: i64, b: i64) -> &[u8] {
    let n = d.len() as i64;
    let a = a.clamp(0, n);
    let b = b.clamp(a, n);
    &d[a as usize..b as usize]
}

fn sub_mut(d: &mut [u8], a: i64, b: i64) -> &mut [u8] {
    let n = d.len() as i64;
    let a = a.clamp(0, n);
    let b = b.clamp(a, n);
    &mut d[a as usize..b as usize]
}

/// Native `TypedArray.prototype.fill(v, s, e)` for s, e >= 0.
fn fill(d: &mut [u8], v: u8, s: i64, e: i64) {
    let n = d.len() as i64;
    let s = s.clamp(0, n);
    let e = e.clamp(0, n);
    if s < e {
        d[s as usize..e as usize].fill(v);
    }
}

/// fzstd's msb: the highest set bit, -1 for 0.
#[inline(always)]
fn msb(v: i64) -> i64 {
    if v <= 0 { -1 } else { 63 - v.leading_zeros() as i64 }
}

/// A finite-state-entropy decoding table.
pub struct Fse {
    b: i64,
    s: Vec<u8>,
    n: Vec<u8>,
    t: Vec<u16>,
}

/// A Huffman decoding table.
pub struct Huf {
    n: Vec<u8>,
    b: i64,
    s: Vec<u8>,
}

/// fzstd's `rfse`: reads an FSE table description at byte `bt`; answers the next byte and the table.
fn rfse(dat: &[u8], bt: i64, mal: i64) -> R<(i64, Fse)> {
    let mut tpos = (bt << 3) + 4;
    let al = (g(dat, bt) & 15) as i64 + 5;
    if al > mal {
        return ferr(3);
    }
    let sz = 1i64 << al;
    let (mut probs, mut sym, mut ht) = (sz, -1i64, sz);
    // freq (i16) and dstate (u16) share their memory in fzstd: one u16 array
    let mut fr = [0u16; 256];
    let mut syms = vec![0u8; sz as usize];
    while sym < 255 && probs > 0 {
        let bits = msb(probs + 1);
        let cbt = tpos >> 3;
        let msk = (1i64 << (bits + 1)) - 1;
        let mut val = (((rd(dat, cbt) & 0xff_ffff) >> (tpos & 7)) as i64) & msk;
        let msk1fb = (1i64 << bits) - 1;
        let msv = msk - probs - 1;
        let sval = val & msk1fb;
        if sval < msv {
            tpos += bits;
            val = sval;
        } else {
            tpos += bits + 1;
            if val > msk1fb {
                val -= msv;
            }
        }
        sym += 1;
        val -= 1;
        if sym < 256 {
            fr[sym as usize] = val as i16 as u16;
        }
        if val == -1 {
            probs += val;
            ht -= 1;
            if ht < 0 {
                return fallback();
            }
            syms[ht as usize] = sym as u8;
        } else {
            probs -= val;
        }
        if val == 0 {
            loop {
                let rbt = tpos >> 3;
                let re = (((rd(dat, rbt) & 0xffff) >> (tpos & 7)) & 3) as i64;
                tpos += 2;
                sym += re;
                if re != 3 {
                    break;
                }
            }
        }
    }
    if sym > 255 || probs != 0 {
        return ferr(0);
    }
    let mut sympos = 0i64;
    let sstep = (sz >> 1) + (sz >> 3) + 3;
    let smask = sz - 1;
    for s in 0..=sym {
        let sf = fr[s as usize] as i16 as i64;
        if sf < 1 {
            fr[s as usize] = (-sf) as u16;
            continue;
        }
        if ht <= 0 {
            return fallback(); // fzstd would loop forever
        }
        for _ in 0..sf {
            syms[sympos as usize] = s as u8;
            loop {
                sympos = (sympos + sstep) & smask;
                if sympos < ht {
                    break;
                }
            }
        }
    }
    if sympos != 0 {
        return ferr(0);
    }
    let mut nbits = vec![0u8; sz as usize];
    let mut nstate = vec![0u16; sz as usize];
    for i in 0..sz as usize {
        let sy = syms[i] as usize;
        let ns = fr[sy] as i64;
        fr[sy] = fr[sy].wrapping_add(1);
        let nb = al - msb(ns);
        if !(0..32).contains(&nb) {
            return fallback();
        }
        nbits[i] = nb as u8;
        nstate[i] = (((ns << nb) as i32).wrapping_sub(sz as i32)) as u16;
    }
    Ok(((tpos + 7) >> 3, Fse { b: al, s: syms, n: nbits, t: nstate }))
}

/// fzstd's `rhu`: a Huffman tree description at byte `bt`; answers the next byte and the table.
fn rhu(dat: &[u8], mut bt: i64) -> R<(i64, Huf)> {
    if bt < 0 || bt >= dat.len() as i64 {
        return fallback(); // header byte undefined: NaN arithmetic in fzstd
    }
    let hb = dat[bt as usize] as i64;
    let mut wc: i64 = -1;
    let mut hw = [0u8; 256];
    let mut rc = [0u8; 12];
    let mut ri = [0u16; 12];
    if hb < 128 {
        let (ebt, fdt) = rfse(dat, bt + 1, 6)?;
        bt += hb;
        let epos = ebt << 3;
        let lb = g(dat, bt) as i64;
        if lb == 0 {
            return ferr(0);
        }
        let sz = fdt.s.len();
        let (mut st1, mut st2, mut btr1, mut btr2) = (0usize, 0usize, fdt.b, fdt.b);
        bt += 1;
        let mut fpos = (bt << 3) - 8 + msb(lb);
        loop {
            fpos -= btr1;
            if fpos < epos {
                break;
            }
            let cbt = fpos >> 3;
            st1 += (((rd(dat, cbt) & 0xffff) >> (fpos & 7)) & ((1u32 << btr1) - 1)) as usize;
            if st1 >= sz {
                return fallback();
            }
            wc += 1;
            if wc < 256 {
                hw[wc as usize] = fdt.s[st1];
            }
            fpos -= btr2;
            if fpos < epos {
                break;
            }
            let cbt = fpos >> 3;
            st2 += (((rd(dat, cbt) & 0xffff) >> (fpos & 7)) & ((1u32 << btr2) - 1)) as usize;
            if st2 >= sz {
                return fallback();
            }
            wc += 1;
            if wc < 256 {
                hw[wc as usize] = fdt.s[st2];
            }
            btr1 = fdt.n[st1] as i64;
            st1 = fdt.t[st1] as usize;
            btr2 = fdt.n[st2] as i64;
            st2 = fdt.t[st2] as usize;
            if btr1 > 16 || btr2 > 16 {
                return fallback();
            }
        }
        wc += 1;
        if wc > 255 {
            return ferr(0);
        }
    } else {
        wc = hb - 127;
        let mut i = 0;
        while i < wc {
            bt += 1;
            let byte = g(dat, bt) as u8;
            hw[i as usize] = byte >> 4;
            hw[i as usize + 1] = byte & 15;
            i += 2;
        }
        bt += 1;
    }
    let mut wes = 0i64;
    for &wt in &hw[..wc as usize] {
        if wt > 11 {
            return ferr(0);
        }
        if wt != 0 {
            wes += 1 << (wt - 1);
        }
    }
    let mb = msb(wes) + 1;
    let ts = 1i64 << mb;
    let rem = ts - wes;
    if rem & (rem - 1) != 0 {
        return ferr(0);
    }
    if mb > 11 {
        return fallback(); // rank arrays overflow in fzstd
    }
    hw[wc as usize] = (msb(rem) + 1) as u8;
    wc += 1;
    for w in hw[..wc as usize].iter_mut() {
        let wt = *w as i64;
        let v = if wt != 0 { mb + 1 - wt } else { 0 };
        *w = v as u8;
        rc[v as usize] = rc[v as usize].wrapping_add(1);
    }
    let mut nb = vec![0u8; ts as usize];
    let mut syms = vec![0u8; ts as usize];
    ri[mb as usize] = 0;
    let mut i = mb;
    while i > 0 {
        let pv = ri[i as usize] as i64;
        let end = pv + rc[i as usize] as i64 * (1i64 << (mb - i));
        ri[i as usize - 1] = end as u16;
        fill(&mut nb, i as u8, pv, end);
        i -= 1;
    }
    if ri[0] as i64 != ts {
        return ferr(0);
    }
    for (i, &bits) in hw[..wc as usize].iter().enumerate() {
        if bits != 0 {
            let code = ri[bits as usize] as i64;
            let end = code + (1i64 << (mb - bits as i64));
            ri[bits as usize] = end as u16;
            fill(&mut syms, i as u8, code, end);
        }
    }
    Ok((bt, Huf { n: nb, b: mb, s: syms }))
}

/// fzstd's `dhu`: one Huffman stream into `out`.
fn dhu(dat: &[u8], out: &mut [u8], hu: &Huf) -> R<()> {
    let len = dat.len() as i64;
    let ss = out.len() as i64;
    let lb = g(dat, len - 1) as i64;
    let msk = (1u32 << hu.b) - 1;
    let eb = -hu.b;
    if lb == 0 {
        return ferr(0);
    }
    let mut st = 0u32;
    let mut btr = hu.b;
    let mut pos = (len << 3) - 8 + msb(lb) - btr;
    let mut i: i64 = -1;
    let fast_end = len - 4; // a whole 4-byte read from cbt fits below this
    while pos > eb && i < ss {
        let cbt = pos >> 3;
        let word = if cbt >= 0 && cbt <= fast_end {
            // SAFETY: 0 <= cbt and cbt + 4 <= len
            unsafe { u32::from_le_bytes(*(dat.as_ptr().add(cbt as usize) as *const [u8; 4])) }
        } else {
            rd(dat, cbt)
        };
        let val = (word & 0xff_ffff) >> (pos & 7);
        st = ((st << btr) | val) & msk;
        i += 1;
        let sym = hu.s[st as usize];
        if i < ss {
            out[i as usize] = sym;
        }
        btr = hu.n[st as usize] as i64;
        pos -= btr;
    }
    if pos != eb || i + 1 != ss {
        return ferr(0);
    }
    Ok(())
}

/// fzstd's `dhu4`: four Huffman streams with a jump table.
fn dhu4(dat: &[u8], out: &mut [u8], hu: &Huf) -> R<()> {
    let ss = out.len() as i64;
    let sz1 = (ss + 3) >> 2;
    let sz2 = sz1 << 1;
    let sz3 = sz1 + sz2;
    let mut bt = 6i64;
    let l1 = (g(dat, 0) | (g(dat, 1) << 8)) as i64;
    let l2 = (g(dat, 2) | (g(dat, 3) << 8)) as i64;
    let l3 = (g(dat, 4) | (g(dat, 5) << 8)) as i64;
    dhu(sub(dat, bt, bt + l1), sub_mut(out, 0, sz1), hu)?;
    bt += l1;
    dhu(sub(dat, bt, bt + l2), sub_mut(out, sz1, sz2), hu)?;
    bt += l2;
    dhu(sub(dat, bt, bt + l3), sub_mut(out, sz2, sz3), hu)?;
    bt += l3;
    dhu(sub(dat, bt, dat.len() as i64), sub_mut(out, sz3, ss), hu)
}

thread_local! {
    /// fzstd's predefined tables: match lengths, offsets, literal lengths (its `dts` order).
    static DEFAULTS: [Rc<Fse>; 3] = {
        let t = |b: &[u8], al| Rc::new(rfse(b, 0, al).ok().expect("predefined table").1);
        [
            t(&[33, 20, 196, 24, 99, 140, 33, 132, 16, 66, 8, 33, 132, 16, 66, 8, 33, 68, 68, 68, 68, 68, 68, 68, 68, 36, 9], 6),
            t(&[32, 132, 16, 66, 102, 70, 68, 68, 68, 68, 36, 73, 2], 5),
            t(&[81, 16, 99, 140, 49, 198, 24, 99, 12, 33, 196, 24, 99, 102, 102, 134, 70, 146, 4], 6),
        ]
    };
}

/// Literal length extra bits and baselines; match length ones.
const LLB: [u8; 36] = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 3, 3, 4, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16];
const MLB: [u8; 53] = [
    0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 3, 3, 4, 4, 5, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16,
];

const fn baselines<const N: usize>(b: [u8; N], mut s: u32) -> [u32; N] {
    let mut out = [0u32; N];
    let mut i = 0;
    while i < N {
        out[i] = s;
        s += 1 << b[i];
        i += 1;
    }
    out
}
const LLBL: [u32; 36] = baselines(LLB, 0);
const MLBL: [u32; 53] = baselines(MLB, 3);

/// How a frame's output is held (fzstd's `out` modes).
#[derive(Clone, Copy, PartialEq, Eq)]
enum Mode {
    /// streaming, or one-shot without a known size: blocks returned one by one, a `ws`-byte window
    Window,
    /// one-shot with the frame content size known: written in place into a `fss`-byte buffer
    Known,
    /// one-shot into the caller's buffer
    User,
}

/// fzstd's frame state (`st`).
pub struct Frame {
    /// next block's position in the data
    b: i64,
    /// last block seen
    l: bool,
    ws: i64,
    /// largest block output
    m: i64,
    /// checksum bytes after the frame (0 or 4)
    c: i64,
    fss: i64,
    o: [i32; 3],
    t: Option<[Rc<Fse>; 3]>,
    h: Option<Rc<Huf>>,
    mode: Mode,
    /// out modes: the buffer's size
    out_len: i64,
    /// no block decoded yet
    first: bool,
}

enum Header {
    Skip(i64),
    Frame(Box<Frame>),
}

/// fzstd's `rzfh`: a frame header (or a skippable frame's total size).
fn rzfh(dat: &[u8]) -> R<Header> {
    let n3 = g(dat, 0) | (g(dat, 1) << 8) | (g(dat, 2) << 16);
    if n3 == 0x2f_b528 && g(dat, 3) == 253 {
        let flg = g(dat, 4) as i64;
        let (ss, cc, df, fcf) = ((flg >> 5) & 1, (flg >> 2) & 1, flg & 3, flg >> 6);
        if flg & 8 != 0 {
            return ferr(0);
        }
        let mut bt = 6 - ss;
        let db = if df == 3 { 4 } else { df };
        bt += db;
        let fsb = if fcf != 0 { 1i64 << fcf } else { ss };
        // rb(): `o |= d[b++] << (i << 3)` in 32-bit arithmetic (shift counts wrap)
        let mut o = 0i32;
        for i in 0..fsb {
            o |= (g(dat, bt + i) as i32).wrapping_shl((i << 3) as u32);
        }
        let fss = o as i64 + if fcf == 1 { 256 } else { 0 };
        let mut ws = fss;
        if ss == 0 {
            let d5 = g(dat, 5);
            let wb = 1i32.wrapping_shl(10 + (d5 >> 3)) as i64;
            ws = wb + (wb >> 3) * (d5 & 7) as i64;
        }
        if ws > 2_145_386_496 {
            return ferr(1);
        }
        if ws < 0 || fss < 0 {
            return fallback(); // a negative typed-array length in fzstd
        }
        Ok(Header::Frame(Box::new(Frame {
            b: bt + fsb,
            l: false,
            ws,
            m: ws.min(131072),
            c: cc * 4,
            fss,
            o: [1, 4, 8],
            t: None,
            h: None,
            mode: Mode::Window,
            out_len: 0,
            first: true,
        })))
    } else if ((n3 >> 4) | (g(dat, 3) << 20)) == 0x184_d2a5 {
        Ok(Header::Skip(rd(dat, 4) as i64 + 8))
    } else {
        ferr(0)
    }
}

/// Output of a frame: `fo[f0 + p]` is the frame's byte `p` (f0 < 0 once a stream trimmed its history).
struct FrameOut<'a> {
    fo: &'a mut Vec<u8>,
    f0: i64,
}

/// Copies `len` bytes from `dist` back in `p` (LZ77 semantics; `dist` >= 1, room for 16 more bytes).
#[inline(always)]
unsafe fn lz_copy(p: *mut u8, to: usize, dist: usize, len: usize) {
    unsafe {
        let from = to - dist;
        if dist >= 16 {
            let mut d = 0;
            while d < len {
                std::ptr::copy_nonoverlapping(p.add(from + d), p.add(to + d), 16);
                d += 16;
            }
        } else if dist >= len {
            std::ptr::copy_nonoverlapping(p.add(from), p.add(to), len);
        } else {
            let mut done = 0;
            let mut chunk = dist;
            while done < len {
                let n = chunk.min(len - done);
                std::ptr::copy_nonoverlapping(p.add(from), p.add(to + done), n);
                done += n;
                chunk = dist + done;
            }
        }
    }
}

/// fzstd's `rzb`: one block from `st.b`, appended to the frame output. Ok(false): the data ends first.
fn rzb(dat: &[u8], st: &mut Frame, out: &mut FrameOut, lits_buf: &mut Vec<u8>) -> R<bool> {
    let n = dat.len() as i64;
    let mut bt = st.b;
    let b0 = g(dat, bt) as i64;
    let btype = (b0 >> 1) & 3;
    st.l = b0 & 1 != 0;
    let sz = b0 >> 3 | (g(dat, bt + 1) as i64) << 5 | (g(dat, bt + 2) as i64) << 13;
    bt += 3;
    let ebt = bt + sz;
    // frame bytes before this block
    let y = out.fo.len() as i64 - out.f0;
    let raw_room = |st: &Frame| if st.mode == Mode::Window { sz <= st.ws } else { y + sz <= st.out_len };
    if btype == 1 {
        if bt >= n {
            return Ok(false);
        }
        st.b = bt + 1;
        if !raw_room(st) {
            return fallback();
        }
        let v = dat[bt as usize];
        out.fo.resize(out.fo.len() + sz as usize, v);
        return Ok(true);
    }
    if ebt > n {
        return Ok(false);
    }
    if btype == 0 {
        st.b = ebt;
        if !raw_room(st) {
            return fallback();
        }
        out.fo.extend_from_slice(&dat[bt as usize..ebt as usize]);
        return Ok(true);
    }
    if btype != 2 {
        return ferr(2);
    }
    // ---- literals section ----
    let b3 = g(dat, bt) as i64;
    let (lbt, sf) = (b3 & 3, (b3 >> 2) & 3);
    let mut lss = b3 >> 4;
    let mut lcs = 0i64;
    let mut s4 = 0;
    if lbt < 2 {
        if sf & 1 != 0 {
            bt += 1;
            lss |= (g(dat, bt) as i64) << 4;
            if sf & 2 != 0 {
                bt += 1;
                lss |= (g(dat, bt) as i64) << 12;
            }
        } else {
            lss = b3 >> 3;
        }
    } else {
        s4 = sf;
        if sf < 2 {
            bt += 1;
            lss |= (g(dat, bt) as i64 & 63) << 4;
            lcs = (g(dat, bt) as i64 >> 6) | (g(dat, bt + 1) as i64) << 2;
            bt += 1;
        } else if sf == 2 {
            lss |= (g(dat, bt + 1) as i64) << 4 | (g(dat, bt + 2) as i64 & 3) << 12;
            bt += 2;
            lcs = (g(dat, bt) as i64 >> 2) | (g(dat, bt + 1) as i64) << 6;
            bt += 1;
        } else {
            lss |= (g(dat, bt + 1) as i64) << 4 | (g(dat, bt + 2) as i64 & 63) << 12;
            bt += 2;
            lcs = (g(dat, bt) as i64 >> 6) | (g(dat, bt + 1) as i64) << 2 | (g(dat, bt + 2) as i64) << 10;
            bt += 2;
        }
    }
    bt += 1;
    // the block's buffer: st.m bytes, or what is left of the frame's buffer (subarray clamping)
    let buflen = match st.mode {
        Mode::Window => st.m,
        _ => (y + st.m).min(st.out_len) - y.min(st.out_len),
    }
    .max(0);
    let spl = buflen - lss;
    if spl < 0 {
        return fallback(); // a negative typed-array offset in fzstd
    }
    // literals: kept apart from the output (equivalent while the output never overtakes them, checked below)
    let lits: &[u8] = if lbt == 0 {
        let a = bt;
        bt += lss;
        if bt > n {
            return fallback(); // fzstd would keep stale bytes
        }
        &dat[a as usize..bt as usize]
    } else if lbt == 1 {
        let v = g(dat, bt) as u8;
        bt += 1;
        lits_buf.clear();
        lits_buf.resize(lss as usize, v);
        lits_buf
    } else {
        if lbt == 2 {
            let (nbt, hu) = rhu(dat, bt)?;
            lcs += bt - nbt;
            bt = nbt;
            st.h = Some(Rc::new(hu));
        } else if st.h.is_none() {
            return ferr(0);
        }
        let hu = st.h.clone().unwrap();
        let a = bt;
        bt += lcs;
        lits_buf.clear();
        lits_buf.resize(lss as usize, 0);
        if s4 != 0 {
            dhu4(sub(dat, a, a + lcs), lits_buf, &hu)?;
        } else {
            dhu(sub(dat, a, a + lcs), lits_buf, &hu)?;
        }
        lits_buf
    };
    // ---- sequences ----
    let mut ns = g(dat, bt) as i64;
    bt += 1;
    let base = out.fo.len();
    if ns == 0 {
        out.fo.extend_from_slice(lits);
        st.b = ebt;
        return Ok(true);
    }
    if ns == 255 {
        ns = (g(dat, bt) | (g(dat, bt + 1) << 8)) as i64 + 0x7f00;
        bt += 2;
    } else if ns > 127 {
        ns = ((ns - 128) << 8) | g(dat, bt) as i64;
        bt += 1;
    }
    let scm = g(dat, bt) as i64;
    bt += 1;
    if scm & 3 != 0 {
        return ferr(0);
    }
    let mut dts: [Rc<Fse>; 3] = DEFAULTS.with(|d| d.clone());
    for i in (0..3).rev() {
        let md = (scm >> ((i << 1) + 2)) & 3;
        if md == 1 {
            let v = g(dat, bt) as u8;
            bt += 1;
            dts[i as usize] = Rc::new(Fse { b: 0, s: vec![v], n: vec![0], t: vec![0] });
        } else if md == 2 {
            let (nbt, t) = rfse(dat, bt, 9 - (i & 1))?;
            bt = nbt;
            dts[i as usize] = Rc::new(t);
        } else if md == 3 {
            match &st.t {
                None => return ferr(0),
                Some(t) => dts[i as usize] = t[i as usize].clone(),
            }
        }
    }
    st.t = Some(dts.clone());
    let [mlt, oct, llt] = &dts;
    let lb = g(dat, ebt - 1) as i64;
    if lb == 0 {
        return ferr(0);
    }
    let mut spos = (ebt << 3) - 8 + msb(lb) - llt.b;
    let rd2 = |c: i64, s: i64| ((rd(dat, c) & 0xffff) >> (s & 7)) as i64;
    let mut lst = rd2(spos >> 3, spos) & ((1 << llt.b) - 1);
    spos -= oct.b;
    let mut ost = rd2(spos >> 3, spos) & ((1 << oct.b) - 1);
    spos -= mlt.b;
    let mut mst = rd2(spos >> 3, spos) & ((1 << mlt.b) - 1);

    // window: frame bytes before the block; out modes have no limit but the frame start
    let wlim = if st.mode == Mode::Window { st.ws } else { i64::MAX };
    let lo = (y - wlim).max(0); // first frame byte a reference can reach (earlier ones read 0)
    out.fo.reserve(buflen as usize + 32);
    let p = out.fo.as_mut_ptr();
    let blk = base; // block start in fo
    let mut oubt = 0i64;
    let mut lp = 0i64; // literals consumed (fzstd: spl advanced by lp)
    let nl = lits.len() as i64;
    for _ in 0..ns {
        if lst as usize >= llt.s.len() || mst as usize >= mlt.s.len() || ost as usize >= oct.s.len() {
            return fallback();
        }
        let (llc, lbtr) = (llt.s[lst as usize] as usize, llt.n[lst as usize] as i64);
        let (mlc, mbtr) = (mlt.s[mst as usize] as usize, mlt.n[mst as usize] as i64);
        let (ofc, obtr) = (oct.s[ost as usize] as i64, oct.n[ost as usize] as i64);
        if llc > 35 || mlc > 52 || ofc > 30 {
            return fallback(); // undefined table entries / sign bits in fzstd
        }
        spos -= ofc;
        let ofp = 1i64 << ofc;
        let mut off = ofp + (((rd(dat, spos >> 3) >> (spos & 7)) as i64) & (ofp - 1));
        let mb = MLB[mlc] as i64;
        spos -= mb;
        let mut ml = MLBL[mlc] as i64 + ((((rd(dat, spos >> 3) & 0xff_ffff) >> (spos & 7)) as i64) & ((1 << mb) - 1));
        let lbb = LLB[llc] as i64;
        spos -= lbb;
        let ll = LLBL[llc] as i64 + ((((rd(dat, spos >> 3) & 0xff_ffff) >> (spos & 7)) as i64) & ((1 << lbb) - 1));
        if lbtr > 16 || mbtr > 16 || obtr > 16 {
            return fallback();
        }
        spos -= lbtr;
        lst = llt.t[lst as usize] as i64 + (rd2(spos >> 3, spos) & ((1 << lbtr) - 1));
        spos -= mbtr;
        mst = mlt.t[mst as usize] as i64 + (rd2(spos >> 3, spos) & ((1 << mbtr) - 1));
        spos -= obtr;
        ost = oct.t[ost as usize] as i64 + (rd2(spos >> 3, spos) & ((1 << obtr) - 1));
        let o = &mut st.o;
        if off > 3 {
            o[2] = o[1];
            o[1] = o[0];
            off -= 3;
            o[0] = off as i32;
        } else {
            let idx = off - (ll != 0) as i64;
            if idx != 0 {
                off = if idx == 3 { o[0] as i64 - 1 } else { o[idx as usize] as i64 };
                if idx > 1 {
                    o[2] = o[1];
                }
                o[1] = o[0];
                o[0] = off as i32;
            } else {
                off = o[0] as i64;
            }
        }
        if off <= 0 || lp + ll > nl {
            return fallback(); // zero distance / literals past the buffer in fzstd
        }
        // SAFETY: fo has room for buflen + 32 bytes past blk; oubt + ll <= spl + lp <= buflen
        unsafe {
            if ll <= 16 && lp + 16 <= nl {
                std::ptr::copy_nonoverlapping(lits.as_ptr().add(lp as usize), p.add(blk + oubt as usize), 16);
            } else {
                std::ptr::copy_nonoverlapping(lits.as_ptr().add(lp as usize), p.add(blk + oubt as usize), ll as usize);
            }
        }
        oubt += ll;
        lp += ll;
        if oubt + ml > spl + lp {
            return fallback(); // the output would overwrite unread literals in fzstd
        }
        let mut stin = oubt - off;
        if stin < 0 {
            if st.mode == Mode::Known && st.first {
                return fallback(); // fzstd reads its half-written buffer here
            }
            let len = (-stin).min(ml);
            let from = y + stin; // frame position
            // SAFETY: frame bytes [lo, y) are in fo (streams keep at least the window); writes stay in room
            unsafe {
                if from >= lo {
                    std::ptr::copy_nonoverlapping(p.add((out.f0 + from) as usize), p.add(blk + oubt as usize), len as usize);
                } else {
                    for i in 0..len {
                        let q = from + i;
                        *p.add(blk + (oubt + i) as usize) = if q >= lo { *p.add((out.f0 + q) as usize) } else { 0 };
                    }
                }
            }
            oubt += len;
            ml -= len;
            stin = 0;
        }
        if ml > 0 {
            // SAFETY: as above; dist >= 1
            unsafe { lz_copy(p.add(blk), oubt as usize, (oubt - stin) as usize, ml as usize) };
            oubt += ml;
        }
    }
    // the literals left
    let rest = (nl - lp) as usize;
    unsafe {
        std::ptr::copy_nonoverlapping(lits.as_ptr().add(lp as usize), p.add(blk + oubt as usize), rest);
        out.fo.set_len(blk + oubt as usize + rest);
    }
    st.b = ebt;
    Ok(true)
}

/// One-shot decompression, fzstd's `decompress(dat, buf)`: `size` > 0 is the caller's buffer size
/// (`decompress(dat, new Uint8Array(size))`), 0 none. Output over `cap` bytes: Fallback.
pub fn decompress(src: &[u8], size: usize, cap: usize) -> R<Vec<u8>> {
    let mut res: Vec<u8> = Vec::with_capacity(if size > 0 { size } else { (src.len() * 4).min(cap).min(64 << 20) });
    let mut lits = Vec::new();
    let mut dat = src;
    let mut frames = 0;
    while !dat.is_empty() {
        let bt = match rzfh(dat)? {
            Header::Skip(n) => n,
            Header::Frame(mut st) => {
                if size > 0 {
                    frames += 1;
                    if frames > 1 {
                        return fallback(); // fzstd writes every frame from the buffer's start
                    }
                    st.mode = Mode::User;
                    st.out_len = size as i64;
                } else if st.fss != 0 || st.ws == 0 {
                    st.mode = Mode::Known;
                    st.out_len = st.fss;
                    if res.len() as i64 + st.fss > cap as i64 {
                        return fallback();
                    }
                }
                let f0 = res.len();
                while !st.l {
                    let mut out = FrameOut { fo: &mut res, f0: f0 as i64 };
                    if !rzb(dat, &mut st, &mut out, &mut lits)? {
                        return ferr(5);
                    }
                    st.first = false;
                    if res.len() > cap {
                        return fallback();
                    }
                }
                if st.mode != Mode::Window && (res.len() - f0) as i64 != st.out_len {
                    return fallback(); // fzstd answers its buffer with stale or zero bytes
                }
                st.b + st.c
            }
        };
        dat = if bt >= dat.len() as i64 { &[] } else { &dat[bt as usize..] };
    }
    Ok(res)
}

/// fzstd's streaming `Decompress`: the same buffering, the same blocks, the same errors.
pub struct Stream {
    /// fzstd's `s`: nothing yet / bytes to skip / the frame being decoded
    s: SState,
    /// buffered input (fzstd's `c`, concatenated) and its length `l`
    c: Vec<u8>,
    z: i64,
    /// the current frame's output, trimmed to its window
    hist: Vec<u8>,
    f0: i64,
    lits: Vec<u8>,
    /// output of the current push
    emit: Vec<u8>,
    /// the failure of the last push, reported by `fp_zstd_stream_check`
    failed: Option<Fail>,
}

enum SState {
    None,
    Skip(i64),
    Frame(Box<Frame>),
}

impl Default for Stream {
    fn default() -> Self {
        Self::new()
    }
}

impl Stream {
    pub fn new() -> Self {
        Stream { s: SState::None, c: Vec::new(), z: 0, hist: Vec::new(), f0: 0, lits: Vec::new(), emit: Vec::new(), failed: None }
    }

    /// fzstd's `push(chunk, final)`; output goes to `emit`.
    pub fn push(&mut self, input: &[u8], fin: bool) -> R<()> {
        let mut cur: Vec<u8> = Vec::new();
        let mut owned = false; // cur holds the chunk (else the chunk is input)
        let mut off = 0usize;
        loop {
            // the chunk is (owned ? cur : input)[off..]
            macro_rules! chunk {
                () => {
                    if owned { &cur[off..] } else { &input[off..] }
                };
            }
            if let SState::Skip(s) = self.s {
                let sub = (chunk!().len() as i64).min(s);
                off += sub as usize;
                self.s = SState::Skip(s - sub);
            }
            let sl = chunk!().len();
            let ncs = (sl + self.c.len()) as i64;
            if matches!(self.s, SState::None | SState::Skip(0)) {
                if fin {
                    if ncs == 0 {
                        return Ok(());
                    }
                    if ncs < 5 {
                        return ferr(5);
                    }
                } else if ncs < 18 {
                    let d = chunk!().to_vec();
                    self.c.extend_from_slice(&d);
                    return Ok(());
                }
                if !self.c.is_empty() {
                    let d = chunk!().to_vec();
                    self.c.extend_from_slice(&d);
                    cur = std::mem::take(&mut self.c);
                    owned = true;
                    off = 0;
                }
                match rzfh(chunk!())? {
                    Header::Skip(n) => {
                        self.s = SState::Skip(n);
                        continue;
                    }
                    Header::Frame(f) => {
                        self.s = SState::Frame(f);
                        self.hist.clear();
                        self.f0 = 0;
                    }
                }
            }
            if !matches!(self.s, SState::Frame(_)) {
                if fin {
                    return ferr(5);
                }
                return Ok(());
            }
            let need = if self.z != 0 { self.z } else { 3 };
            if ncs < need {
                if fin {
                    return ferr(5);
                }
                let d = chunk!().to_vec();
                self.c.extend_from_slice(&d);
                return Ok(());
            }
            if !self.c.is_empty() {
                let d = chunk!().to_vec();
                self.c.extend_from_slice(&d);
                cur = std::mem::take(&mut self.c);
                owned = true;
                off = 0;
            }
            let SState::Frame(st) = &mut self.s else { unreachable!() };
            if self.z == 0 {
                let d = chunk!();
                let b = st.b;
                self.z = if g(d, b) & 2 != 0 { 4 } else { 3 + (g(d, b) >> 3 | g(d, b + 1) << 5 | g(d, b + 2) << 13) as i64 };
                if ncs < self.z {
                    if fin {
                        return ferr(5);
                    }
                    let d = d.to_vec();
                    self.c.extend_from_slice(&d);
                    return Ok(());
                }
            }
            self.z = 0;
            loop {
                let d = chunk!();
                let start = self.hist.len();
                let mut out = FrameOut { fo: &mut self.hist, f0: self.f0 };
                if !rzb(d, st, &mut out, &mut self.lits)? {
                    if fin {
                        return ferr(5);
                    }
                    let b = (st.b.max(0) as usize).min(d.len());
                    st.b = 0;
                    let adc = d[b..].to_vec();
                    self.c.extend_from_slice(&adc);
                    return Ok(());
                }
                st.first = false;
                self.emit.extend_from_slice(&self.hist[start..]);
                // keep the window (and no more than twice it)
                let keep = st.ws.max(0) as usize;
                if self.hist.len() > keep + keep.max(4 << 20) {
                    let drop = self.hist.len() - keep;
                    self.hist.drain(..drop);
                    self.f0 -= drop as i64;
                }
                if st.l {
                    let b = (st.b.max(0) as usize).min(d.len());
                    let c = st.c;
                    off += b;
                    self.s = SState::Skip(c);
                    break;
                }
            }
        }
    }
}

// ---- exports ----

fn host(r: R<Vec<u8>>) -> KResult<Vec<u8>> {
    r.map_err(|f| KernelError(f.message()))
}

/// One-shot: `size` the caller's buffer size (0 none), `cap` the most output before falling back.
///
/// # Safety
/// `src` / `len` from `fp_alloc`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn fp_zstd_decompress(src: *const u8, len: usize, size: usize, cap: usize) -> i32 {
    finish(host(decompress(unsafe { input(src, len) }, size, cap)))
}

/// A new streaming decoder (free with `fp_zstd_stream_free`).
#[unsafe(no_mangle)]
pub extern "C" fn fp_zstd_stream_new() -> *mut Stream {
    Box::into_raw(Box::new(Stream::new()))
}

/// Pushes a chunk; the result buffer holds the output (also when the push failed: then
/// `fp_zstd_stream_check` reports the failure, after the host has taken the output).
///
/// # Safety
/// `h` from `fp_zstd_stream_new`, not freed; `src` / `len` from `fp_alloc`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn fp_zstd_stream_push(h: *mut Stream, src: *const u8, len: usize, fin: u32) -> i32 {
    let s = unsafe { &mut *h };
    s.emit.clear();
    s.failed = s.push(unsafe { input(src, len) }, fin != 0).err();
    let out = std::mem::take(&mut s.emit);
    if s.failed.is_some() && out.capacity() > (64 << 20) {
        // keep memory low after a failure
        s.hist = Vec::new();
    }
    finish(Ok(out))
}

/// The last push's outcome: 0, or 1 with the message (`<code>\t<text>` or `fallback`).
///
/// # Safety
/// `h` from `fp_zstd_stream_new`, not freed.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn fp_zstd_stream_check(h: *mut Stream) -> i32 {
    let s = unsafe { &mut *h };
    match s.failed {
        None => 0,
        Some(f) => finish(Err(KernelError(f.message()))),
    }
}

/// # Safety
/// `h` from `fp_zstd_stream_new`, freed once.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn fp_zstd_stream_free(h: *mut Stream) {
    if !h.is_null() {
        drop(unsafe { Box::from_raw(h) });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A frame of raw blocks (or one RLE block), with a content size.
    fn frame(data: &[u8], rle: bool) -> Vec<u8> {
        let mut f = vec![0x28, 0xb5, 0x2f, 0xfd, 0xa0 /* FCS 4 bytes, single segment */];
        f.extend_from_slice(&(data.len() as u32).to_le_bytes());
        if rle {
            let h = 1 | (1 << 1) | ((data.len() as u32) << 3);
            f.extend_from_slice(&h.to_le_bytes()[..3]);
            f.push(data[0]);
        } else {
            let mut chunks = data.chunks(1000).peekable();
            if chunks.peek().is_none() {
                f.extend_from_slice(&[1, 0, 0]);
            }
            while let Some(c) = chunks.next() {
                let last = chunks.peek().is_none() as u32;
                let h = last | ((c.len() as u32) << 3);
                f.extend_from_slice(&h.to_le_bytes()[..3]);
                f.extend_from_slice(c);
            }
        }
        f
    }

    #[test]
    fn raw_rle_skippable_and_errors() {
        let data: Vec<u8> = (0..5000u32).map(|i| (i * 7 % 251) as u8).collect();
        let mut all = frame(&data, false);
        all.extend_from_slice(&[0x50, 0x2a, 0x4d, 0x18, 3, 0, 0, 0, 9, 9, 9]);
        all.extend_from_slice(&frame(&[7u8; 300], true));
        let mut want = data.clone();
        want.extend_from_slice(&[7u8; 300]);
        assert_eq!(decompress(&all, 0, 1 << 30).unwrap(), want);
        // streaming, in pieces of every size
        for step in [1usize, 2, 7, 17, 18, 100, 4096] {
            let mut s = Stream::new();
            let mut got = Vec::new();
            for (i, c) in all.chunks(step).enumerate() {
                let fin = (i + 1) * step >= all.len();
                s.push(c, fin).unwrap();
                got.extend_from_slice(&s.emit);
                s.emit.clear();
            }
            assert_eq!(got, want, "step {step}");
        }
        assert_eq!(decompress(&all[..all.len() - 1], 0, 1 << 30), Err(Fail::Err(5)));
        assert_eq!(decompress(b"not zstd", 0, 1 << 30), Err(Fail::Err(0)));
        let mut s = Stream::new();
        assert_eq!(s.push(&all[..30], true), Err(Fail::Err(5)));
        // a caller buffer of the right size; two frames into one buffer is fzstd's business
        let one = frame(&data, false);
        assert_eq!(decompress(&one, data.len(), 1 << 30).unwrap(), data);
        assert_eq!(decompress(&all, want.len(), 1 << 30), Err(Fail::Fallback));
    }
}
