import { assert, test } from 'orca/testing'
import { win32 } from 'node:path'

const join = win32.join
import { detectTools, knownLocations, onPath, type DetectEnv } from './engines.ts'

function fakeEnv(platform: NodeJS.Platform, files: string[], dirs: Record<string, string[]>, env: Record<string, string> = {}): DetectEnv & { calls: string[] } {
  const calls: string[] = []
  return {
    calls,
    platform,
    env,
    isFile: (p) => files.includes(p),
    listDirs: (d) => dirs[d] ?? [],
    version: async (p) => {
      calls.push(p)
      return p.includes('broken') ? null : `v-${p.length}`
    }
  }
}

test('Windows: environment names in any case (the worker gets a plain env object)', async () => {
  const PF = 'D:\\Apps'
  const bl = join(PF, 'Blender Foundation', 'Blender 5.2', 'blender.exe')
  const ff = join('C:\\bin', 'ffmpeg.exe')
  const de = fakeEnv('win32', [bl, ff], { [join(PF, 'Blender Foundation')]: ['Blender 5.2'] }, { PROGRAMFILES: PF, Path: 'C:\\bin', PATHEXT: '.EXE' })
  const t = await detectTools(de, {})
  assert.equal(t.blender?.path, bl)
  assert.equal(t.ffmpeg?.path, ff)
  // without any ProgramFiles variable, the system drive's Program Files is still searched
  const lo = join('C:\\Program Files', 'LibreOffice', 'program', 'soffice.exe')
  const t2 = await detectTools(fakeEnv('win32', [lo], {}, {}), {})
  assert.equal(t2.libreoffice?.path, lo)
})

test('Windows: finds tools in version folders, newest first, and on PATH', async () => {
  const PF = 'C:\\Program Files'
  const fc = join(PF, 'FreeCAD 1.1', 'bin', 'freecadcmd.exe')
  const ki = join(PF, 'KiCad', '10.0', 'bin', 'kicad-cli.exe')
  const bl = join(PF, 'Blender Foundation', 'Blender 5.2', 'blender.exe')
  const lo = join(PF, 'LibreOffice', 'program', 'soffice.exe')
  const ff = join('C:\\tools\\ffmpeg', 'ffmpeg.exe')
  const de = fakeEnv('win32', [fc, join(PF, 'FreeCAD 0.21', 'bin', 'freecadcmd.exe'), ki, bl, lo, ff], {
    [PF]: ['FreeCAD 0.21', 'FreeCAD 1.1', 'Other'],
    [join(PF, 'KiCad')]: ['9.0', '10.0'],
    [join(PF, 'Blender Foundation')]: ['Blender 5.2']
  }, { ProgramFiles: PF, PATH: 'C:\\tools\\ffmpeg;C:\\Windows', PATHEXT: '.COM;.EXE;.BAT' })
  assert.equal(knownLocations('freecad', de)[0], fc)
  const t = await detectTools(de, {})
  assert.equal(t.freecad?.path, fc)
  assert.equal(t.freecad?.source, 'known')
  assert.equal(t.kicad?.path, ki)
  assert.equal(t.blender?.path, bl)
  assert.equal(t.libreoffice?.path, lo)
  assert.equal(t.ffmpeg?.path, ff)
  assert.equal(t.ffmpeg?.source, 'path')
  assert.ok(t.ffmpeg?.version)
})

test('a Settings path overrides detection; a tool that does not run is left out', async () => {
  const de = fakeEnv('linux', ['/opt/fc/freecadcmd', '/usr/bin/broken/ffmpeg', '/usr/bin/ffmpeg'], {}, { PATH: '/usr/bin/broken:/usr/bin' })
  const t = await detectTools(de, { freecad: '/opt/fc/freecadcmd', ffmpeg: '/does/not/exist' })
  assert.equal(t.freecad?.source, 'setting')
  // PATH order: the broken one first; it fails its version check, so ffmpeg is left out
  assert.equal(t.ffmpeg, undefined)
  assert.equal(t.blender, undefined)
  assert.equal(onPath(['ffmpeg'], de), '/usr/bin/broken/ffmpeg')
})

test('macOS: application bundles', async () => {
  const de = fakeEnv('darwin', ['/Applications/Blender.app/Contents/MacOS/Blender', '/Applications/LibreOffice.app/Contents/MacOS/soffice'], {}, { PATH: '' })
  const t = await detectTools(de, {})
  assert.equal(t.blender?.source, 'known')
  assert.equal(t.libreoffice?.path, '/Applications/LibreOffice.app/Contents/MacOS/soffice')
  assert.equal(Object.keys(t).length, 2)
})
