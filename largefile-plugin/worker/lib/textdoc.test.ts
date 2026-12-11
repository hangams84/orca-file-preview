import { assert, test } from 'orca/testing'
import { after } from 'node:test'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { MAX_LINE_BYTES, STEP, TextDoc } from './textdoc.ts'
import { sniffEncoding } from './encoding.ts'
import { cleanup, tmp } from '../test/tmp.ts'

after(cleanup)

const file = (name: string, data: string | Buffer): string => {
  const p = join(tmp(), name)
  writeFileSync(p, data)
  return p
}

test('indexes in chunks and pages lines from checkpoints (UTF-8, CRLF)', async () => {
  const N = STEP * 30 + 7
  const text = Array.from({ length: N }, (_, i) => `line ${i} ${'x'.repeat(i % 50)}`).join('\r\n') + '\r\n'
  const doc = await TextDoc.open(file('a.log', text))
  try {
    assert.equal(doc.encoding, 'utf-8')
    // a small budget forces several chunks
    while (!doc.done) await doc.indexMore(4096)
    assert.equal(doc.lineCount(), N)
    assert.equal(doc.checkpoints.length, Math.floor(N / STEP) + 1)
    const page = await doc.lines(STEP * 7 + 3, 5)
    assert.deepEqual(page.map((l) => l.n), [899, 900, 901, 902, 903].map((x) => x + (STEP * 7 + 3 - 899)))
    assert.equal(page[0].text, `line ${STEP * 7 + 3} ${'x'.repeat((STEP * 7 + 3) % 50)}`)
    const last = await doc.lines(N - 2, 10)
    assert.deepEqual(last.map((l) => l.text.split(' ')[1]), [String(N - 2), String(N - 1)])
    assert.equal(doc.lineAtFraction(0.5), Math.floor(N / 2))
  } finally {
    await doc.close()
  }
})

test('a file without a final newline counts its last line; long lines are cut', async () => {
  const long = 'y'.repeat(MAX_LINE_BYTES + 5000)
  const doc = await TextDoc.open(file('b.txt', `first\n${long}\nlast`))
  try {
    await doc.indexAll()
    assert.equal(doc.lineCount(), 3)
    const l = await doc.lines(0, 3)
    assert.equal(l[1].text.length, MAX_LINE_BYTES)
    assert.equal(l[1].cut, 5000)
    assert.equal(l[2].text, 'last')
  } finally {
    await doc.close()
  }
})

test('UTF-16LE with a BOM and EUC-KR are detected and decoded', async () => {
  const lines = ['첫째 줄', 'second', '셋째']
  const u16 = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(lines.join('\n') + '\n', 'utf16le')])
  const d1 = await TextDoc.open(file('u16.txt', u16))
  try {
    assert.equal(d1.encoding, 'utf-16le')
    await d1.indexAll()
    assert.equal(d1.lineCount(), 3)
    assert.deepEqual((await d1.lines(0, 5)).map((l) => l.text), lines)
  } finally {
    await d1.close()
  }
  // 안녕하세요 in EUC-KR
  const euc = Buffer.from([0xbe, 0xc8, 0xb3, 0xe7, 0xc7, 0xcf, 0xbc, 0xbc, 0xbf, 0xe4, 0x0a, 0x61, 0x62, 0x63, 0x0a])
  assert.equal(sniffEncoding(euc).encoding, 'euc-kr')
  const d2 = await TextDoc.open(file('euc.csv', euc))
  try {
    assert.deepEqual((await d2.lines(0, 2)).map((l) => l.text), ['안녕하세요', 'abc'])
  } finally {
    await d2.close()
  }
  assert.equal(sniffEncoding(Buffer.from([0, 1, 2, 3, 0, 0, 9])).binary, true)
})

test('UTF-16BE without a BOM', async () => {
  const b = Buffer.from('ab\ncd\n', 'utf16le').swap16()
  const d = await TextDoc.open(file('be.txt', b))
  try {
    assert.equal(d.encoding, 'utf-16be')
    await d.indexAll()
    assert.deepEqual((await d.lines(0, 5)).map((l) => l.text), ['ab', 'cd'])
  } finally {
    await d.close()
  }
})

test('search streams hits, honours case, regex, max and cancellation', async () => {
  const text = Array.from({ length: 20000 }, (_, i) => (i % 1000 === 0 ? `ERROR at ${i}` : `ok ${i}`)).join('\n')
  const doc = await TextDoc.open(file('s.log', text))
  try {
    const got: number[] = []
    const r = await doc.search({ text: 'error' }, 0, 100, (h) => got.push(...h.map((x) => x.n)))
    assert.equal(r.hits, 20)
    assert.equal(r.complete, true)
    assert.deepEqual(got.slice(0, 3), [0, 1000, 2000])
    assert.equal((await doc.search({ text: 'error', caseSensitive: true }, 0, 100, () => {})).hits, 0)
    assert.equal((await doc.search({ text: 'ERROR at \\d+000$', regex: true }, 0, 100, () => {})).hits, 19)
    assert.equal((await doc.search({ text: 'ok' }, 5000, 3, () => {})).complete, false)
    const ac = new AbortController()
    ac.abort()
    await assert.rejects(doc.search({ text: 'ok' }, 0, 100, () => {}, ac.signal), /cancelled/)
    const hx = await doc.bytes(0, 5)
    assert.equal(hx.toString(), 'ERROR')
  } finally {
    await doc.close()
  }
})

test('concurrent indexing calls do not double count', async () => {
  const text = Array.from({ length: 50000 }, (_, i) => `row ${i}`).join('\n')
  const doc = await TextDoc.open(file('c.log', text))
  try {
    await Promise.all([doc.indexAll(), doc.indexMore(1 << 20), doc.offsetOfLine(40000), doc.indexMore(4096)])
    await doc.indexAll()
    assert.equal(doc.lineCount(), 50000)
    assert.equal((await doc.lines(49999, 1))[0].text, 'row 49999')
  } finally {
    await doc.close()
  }
})
