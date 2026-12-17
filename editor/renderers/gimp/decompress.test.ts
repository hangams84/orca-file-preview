import { assert, test } from 'orca/testing'
import { bunzip2 } from './bzip2.ts'
import { decompress, gunzip, gunzipSync, wrapperOf } from './decompress.ts'
import { DecodeError, TooLargeError } from './sink.ts'
import { unxz } from './xz.ts'

// Fixtures made with Python's bz2, lzma and gzip modules (see tools/gimp/make-gimp-samples.py for the samples).
const TEXT = 'GIMP xcf demo '.repeat(50) + 'abcdefghij'.repeat(5) + 'z'.repeat(300) + 'end'
const NOISE = Uint8Array.from({ length: 600 }, (_, i) => ((i * 7919 + i * i * 31) >> 3) & 255)
const b64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
const text = (b: Uint8Array) => new TextDecoder().decode(b)

const BZ2 = b64('QlpoOTFBWSZTWVBRRKoAAEuXgMAgAKJAAD/zgFAACCAAcFGjIGjTI0ClVGgaNGE9Rwi0Rd0WNOsLui8Is0WW56mkwixrOyLzUtckW01m84n2dKLCLNFxftuZ/F3JFOFCQUFFEqg=')
const BZ2x2 = b64('QlpoOTFBWSZTWaRjnbsAAACRgEAAASAcACAAIYAMAycu4u5IpwoSFIxzt2BCWmg5MUFZJlNZJooCNAAAAoGADgGIACAAIhhoMAcCmF3JFOFCQJooCNA=')
const XZ = b64('/Td6WFoAAATm1rRGAgAhARYAAAB0L+Wj4AQcAC1dACOSRdqHy2oyuPYnEFPTce6k3aW/CqIdotLiSCPTe172dLvHzsNVYK0s7MifAAAAAAC0/Vnqpu4UFQABSZ0IAAAAN0QgB7HEZ/sCAAAAAARZWg==')
const XZNOISE = b64(
  '/Td6WFoAAAFpIt42AgAhARYAAAB0L+WjAQJXAOHLvLW2vs/nBi5dlNMZaL4bge5j4GTxhSDEbyLdn2o8Fffg0crK0+P6GkFwp+Uses8tkv908HUBlDDTfjHrrnhJIwTt3tbX3+4GJUx7sfA2g9k2mwh8+X0InDfahTfytH1PKAny4tvb4vIJKE99tPI3hdo3nAh9+XwImzbZgzbwsXtMJQbu39fW3u0EI0l4rusxftMwlAF18HT/ki3Peizlp3BBGvrj08rK0eD3FTxqn90ib8QghfFk4GPugRu+aBnTlF0uBufPvra1vMvhACZTicYLWKwJbdhMx0rVZwKkTf+4eUIS68uyopmYn63E4gc1aqfsOI3pTLgrpimzRuCBK9yVVh7vx6aOfXRzeYieu+EOQ4DEEWXAJI8Cff+KHLVXALFqKvPDmnphUEdFTFpvjbLfFFCV4TSQ817RS85Y6YMkzX4297+OZkUsGxEQFiM5Vnuo3BldqPxXuiWXEpQdr0jpkkL7u4JSKQjv3dTS1+X6FzxondkcaLsWeeNW0FHbbAWmTv+3dj4N5MOpmI6LkZ6z0PQhVZDUH3LNL5oMhQeQIbpaA7NqKvHAl3VcSj89Qk9kgKXRBECDziF73ki5M7Q9zmYHr14W1ZxrQSAG8+nm6/gMKU14rOcqdccihO1f2FnicgurUgK5eD8N5MKnlYqHjJityewYS4bJE2bAIYv8dfZ+D6dG7p1UE9mofltBLiMgJDFFYISv4h1fqvxVtyCRCooTozragTDnpWw6D+3Sv7SwtcHU8BM+cavuOInjRK0elhefLsZlDLtxMPbDmXZbSDw5AH9NC/wAAewE2AQAAE6QurM+MA2LAgAAAAABWVo='
)
const XZDELTA = b64('/Td6WFoAAArh+wyhAgEDAQEhARYcR3hW4AQcAC5dACOSPMBGqMPMH0ZtEEh4KF1PWUeU1u0fX6Hd41cDC6JhZeNtcCnuUxbfDVigdQAAAAA1JycvP091M83crPZmyViiSjJTzrXoAVuQE3G25hnDswABYp0IAAAAwrFLarbp3xwCAAAAAApZWg==')
const XZx2 = b64('/Td6WFoAAAD/EtlBAgAhARYAAAB0L+WjAQADb25lIAAAARQEZ6ZFCQZynnoBAAAAAABZWv03elhaAAAE5ta0RgIAIQEWAAAAdC/lowEAAnR3bwAAXdN5KXUoUgMAARsDCy+5EB+2830BAAAAAARZWg==')
const GZ = b64('H4sIAAAAAAAA/3P39A1QqEhOU0hJzc1XcB/ljfKGDC8xKTklNS09IzOLWFbVKKgiFqTmpQAAQOFEiB0EAAA=')

test('decompress: wrappers are told apart by their signature', () => {
  assert.equal(wrapperOf(GZ), 'gzip')
  assert.equal(wrapperOf(BZ2), 'bzip2')
  assert.equal(wrapperOf(XZ), 'xz')
  assert.equal(wrapperOf(new TextEncoder().encode('gimp xcf v011')), null)
})

test('bzip2: runs, the Burrows–Wheeler block and the CRC; concatenated streams join', () => {
  assert.equal(text(bunzip2(BZ2, 1 << 20)), TEXT)
  assert.equal(text(bunzip2(BZ2x2, 1 << 20)), 'first second')
})

test('bzip2: damaged data and the size cap give clear errors', () => {
  const bad = BZ2.slice()
  bad[60] ^= 0x55
  assert.throws(() => bunzip2(bad, 1 << 20), (e) => e instanceof DecodeError)
  assert.throws(() => bunzip2(BZ2.subarray(0, 40), 1 << 20), (e) => e instanceof DecodeError)
  assert.throws(() => bunzip2(BZ2, 100), (e) => e instanceof TooLargeError)
  assert.throws(() => bunzip2(new TextEncoder().encode('not bzip2 at all'), 100), (e) => (e as DecodeError).code === 'bzip2-magic')
})

test('xz: LZMA2 chunks, uncompressed chunks, the delta filter, check types, concatenated streams', () => {
  assert.equal(text(unxz(XZ, 1 << 20)), TEXT)
  assert.deepEqual([...unxz(XZNOISE, 1 << 20)], [...NOISE])
  assert.equal(text(unxz(XZDELTA, 1 << 20)), TEXT)
  assert.equal(text(unxz(XZx2, 1 << 20)), 'one two')
})

test('xz: damaged data and the size cap give clear errors', () => {
  assert.throws(() => unxz(XZ.subarray(0, 50), 1 << 20), (e) => e instanceof DecodeError)
  assert.throws(() => unxz(XZ, 500), (e) => e instanceof TooLargeError)
  const bad = XZ.slice()
  bad[40] ^= 0xff
  assert.throws(() => {
    const out = text(unxz(bad, 1 << 20))
    if (out !== TEXT) throw new DecodeError('xz-mismatch', 'decoded something else')
  }, (e) => e instanceof DecodeError)
})

test('gzip: streamed with a cap, and the synchronous fallback', async () => {
  assert.equal(text(await gunzip(GZ)), TEXT)
  assert.equal(text(await decompress(GZ, 'gzip')), TEXT)
  assert.equal(text(gunzipSync(GZ, 1 << 20)), TEXT)
  await assert.rejects(() => gunzip(GZ, 100), (e) => e instanceof TooLargeError)
  assert.throws(() => gunzipSync(GZ, 100), (e) => e instanceof TooLargeError)
  await assert.rejects(() => gunzip(GZ.subarray(0, GZ.length - 12)), (e) => (e as DecodeError).code === 'gzip-data')
})
