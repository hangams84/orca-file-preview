import { assert, test } from 'orca/testing'
import { after } from 'node:test'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { cacheKey, PreviewCache } from './cache.ts'
import { cleanup, tmp } from '../test/tmp.ts'

after(cleanup)

test('keys change with size, mtime, engine and options', () => {
  const s = { path: '/a/b.log', size: 10, mtimeMs: 1000 }
  const k = cacheKey(s, 'text')
  assert.match(k, /^[0-9a-f]{16}$/)
  assert.notEqual(k, cacheKey({ ...s, size: 11 }, 'text'))
  assert.notEqual(k, cacheKey({ ...s, mtimeMs: 2000 }, 'text'))
  assert.notEqual(k, cacheKey(s, 'hex'))
  assert.notEqual(k, cacheKey(s, 'text', 'x'))
  assert.equal(k, cacheKey({ ...s }, 'text'))
})

test('writes its own .gitignore, commits, looks up and evicts least recently used', () => {
  const ws = tmp()
  let now = 1
  const c = new PreviewCache(ws, 250, () => now++)
  const put = (key: string, bytes: number): void => {
    const d = c.prepare(key)
    writeFileSync(join(d, 'out.bin'), Buffer.alloc(bytes))
    c.commit({ key, source: { path: key, size: 1, mtimeMs: 1 }, engine: 'x', files: ['out.bin'], primary: 'out.bin' })
  }
  put('aaaa', 100)
  assert.equal(readFileSync(join(ws, '.orca-preview-cache', '.gitignore'), 'utf8').trim().split('\n').pop(), '*')
  put('bbbb', 100)
  assert.ok(c.lookup('aaaa')) // a is now the most recently used
  put('cccc', 100) // 300 > 250: b goes
  assert.equal(c.lookup('bbbb'), null)
  assert.ok(c.lookup('aaaa'))
  assert.ok(c.lookup('cccc'))
  assert.equal(c.stats().bytes, 200)
  assert.equal(c.relPath(join(c.dirFor('aaaa'), 'out.bin')), '.orca-preview-cache/aaaa/out.bin')
})

test('a missing file drops the entry; clear keeps only .gitignore', () => {
  const ws = tmp()
  const c = new PreviewCache(ws, 1e9)
  const d = c.prepare('k1')
  writeFileSync(join(d, 'f'), 'x')
  c.commit({ key: 'k1', source: { path: 'p', size: 1, mtimeMs: 1 }, engine: 'x', files: ['f'], primary: 'f' })
  const d2 = c.prepare('k2')
  writeFileSync(join(d2, 'g'), 'y')
  c.commit({ key: 'k2', source: { path: 'q', size: 1, mtimeMs: 1 }, engine: 'x', files: ['g'], primary: 'g' })
  rmSync(join(d, 'f'))
  assert.equal(c.lookup('k1'), null)
  assert.ok(!existsSync(d))
  // an orphan folder (crashed run) is swept by evict
  c.prepare('orphan')
  c.evict()
  assert.ok(!existsSync(c.dirFor('orphan')))
  assert.deepEqual(c.clear(), { removed: 1, bytes: 1 })
  assert.ok(existsSync(join(ws, '.orca-preview-cache', '.gitignore')))
  assert.equal(c.stats().entries, 0)
})
