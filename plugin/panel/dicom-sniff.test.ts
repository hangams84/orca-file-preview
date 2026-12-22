import { assert, test } from 'orca/testing'
import { fileTypeOf, isDicomHead } from './files.ts'

const KNOWN = ['dcm', 'nii', 'nii.gz', 'nrrd', 'mhd', 'txt']

/** An explicit (or implicit) VR little-endian element (0008,0016) UI. */
function element(explicit: boolean): Uint8Array {
  const uid = new TextEncoder().encode('1.2.840.10008.5.1.4.1.1.2\0')
  const head = explicit ? [0x08, 0, 0x16, 0, 0x55, 0x49, uid.length, 0] : [0x08, 0, 0x16, 0, uid.length, 0, 0, 0]
  const out = new Uint8Array(head.length + uid.length)
  out.set(head)
  out.set(uid, head.length)
  return out
}

test('panel: DICOMDIR opens as DICOM, compound suffixes win', () => {
  assert.equal(fileTypeOf('CD/DICOMDIR', KNOWN), 'dcm')
  assert.equal(fileTypeOf('dicomdir', KNOWN), 'dcm')
  assert.equal(fileTypeOf('DICOMDIR', ['txt']), '')
  assert.equal(fileTypeOf('brain.nii.gz', KNOWN), 'nii.gz')
  assert.equal(fileTypeOf('IM000001', KNOWN), '')
})

test('panel: extension-less DICOM is recognised by its first bytes', () => {
  const part10 = new Uint8Array(200)
  part10.set([0x44, 0x49, 0x43, 0x4d], 128)
  assert.ok(isDicomHead(part10))
  assert.ok(isDicomHead(element(true)))
  assert.ok(isDicomHead(element(false)))
  assert.ok(!isDicomHead(new TextEncoder().encode('hello world, plain text')))
  assert.ok(!isDicomHead(new Uint8Array(200)))
  assert.ok(!isDicomHead(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])))
})
