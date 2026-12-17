import { assert, test } from 'orca/testing'
import { declaredCharset, encodingLabel, lostBytes, sameSource, sourceEncoding, toUtf8, utf8Name } from './recode.ts'

// "한글 표" in EUC-KR / CP949
const EUCKR = new Uint8Array([0xc7, 0xd1, 0xb1, 0xdb, 0x20, 0xc7, 0xa5])
const latin = (s: string) => new Uint8Array([...s].map((c) => c.charCodeAt(0)))
const concat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let i = 0
  for (const p of parts) {
    out.set(p, i)
    i += p.length
  }
  return out
}

test('Orca-decoded EUC-KR text shows lost bytes; UTF-8 text does not', () => {
  const asOrcaSendsIt = new TextDecoder('utf-8').decode(EUCKR)
  assert.ok(lostBytes(asOrcaSendsIt) > 0)
  assert.equal(lostBytes('한글 표'), 0)
})

test('the picked file matches the document it came from, line endings aside', () => {
  const file = concat(latin('a,b\r\n'), EUCKR)
  const doc = new TextDecoder('utf-8').decode(file).replace(/\r\n/g, '\n')
  assert.ok(sameSource(file, doc))
  assert.ok(!sameSource(latin('other'), doc))
})

test('a UTF-8 copy of EUC-KR text, CSV with a BOM for Excel', () => {
  const txt = toUtf8(EUCKR, 'txt')
  assert.ok(txt)
  assert.equal(txt!.from, 'euc-kr')
  assert.equal(new TextDecoder().decode(txt!.data), '한글 표')
  const csv = toUtf8(EUCKR, 'csv')
  assert.deepEqual([...csv!.data.subarray(0, 3)], [0xef, 0xbb, 0xbf])
  assert.equal(new TextDecoder().decode(csv!.data), '한글 표') // TextDecoder drops the BOM
})

test('no copy for Unicode text or for types that keep their code page', () => {
  assert.equal(toUtf8(new TextEncoder().encode('한글'), 'txt'), null)
  assert.equal(toUtf8(EUCKR, 'dxf'), null)
})

test('HTML: the declared charset wins and the copy declares UTF-8', () => {
  const html = concat(latin('<html><head><meta charset="euc-kr"></head><body>'), EUCKR, latin('</body></html>'))
  assert.equal(declaredCharset(html), 'euc-kr')
  assert.equal(sourceEncoding(html, 'html'), 'euc-kr')
  const copy = new TextDecoder().decode(toUtf8(html, 'html')!.data)
  assert.ok(copy.includes('<meta charset="utf-8">'))
  assert.ok(copy.includes('한글 표'))
  const xml = concat(latin('<?xml version="1.0" encoding="EUC-KR"?><html>'), EUCKR, latin('</html>'))
  assert.ok(new TextDecoder().decode(toUtf8(xml, 'xhtml')!.data).startsWith('<?xml version="1.0" encoding="UTF-8"?>'))
})

test('names and labels', () => {
  assert.equal(utf8Name('보고서.csv'), '보고서.utf8.csv')
  assert.equal(utf8Name('README'), 'README.utf8')
  assert.equal(encodingLabel('euc-kr'), 'EUC-KR')
  assert.equal(encodingLabel('shift_jis'), 'Shift_JIS')
})
