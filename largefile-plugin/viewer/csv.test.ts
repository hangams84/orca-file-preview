import { assert, test } from 'orca/testing'
import { parseCsvLine, sniffDelimiter } from './csv.ts'

test('parses quoted fields and sniffs the delimiter', () => {
  assert.deepEqual(parseCsvLine('a,"b,c","say ""hi""",', ','), ['a', 'b,c', 'say "hi"', ''])
  assert.deepEqual(parseCsvLine('x\ty', '\t'), ['x', 'y'])
  assert.equal(sniffDelimiter(['a;b;c', '1;2;3', '4;5,5;6']), ';')
  assert.equal(sniffDelimiter(['a,b', '1,2']), ',')
  assert.equal(sniffDelimiter(['a b'], 'x.tsv'), '\t')
})
