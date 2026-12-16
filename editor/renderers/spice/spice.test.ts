import { assert, test } from 'orca/testing'
import { textType } from '../../app.ts'
import { classify, formatEng, fsPath, includeRefs, parseNetlist, prepareRuns, rewriteIncludes, spiceNumber, stripComment, sweepValues, tokenize } from './netlist.ts'
import { logTicks, nearest, niceTicks } from './plot.ts'
import { magDb, parseRaw, phaseDeg, RawError } from './raw.ts'

/** ngspice 46 rawfile of an RC low-pass (1k, 159.155n: corner at 1 kHz), `.ac dec 1 100 10k` and `.op`;
 *  the Date and Command lines were removed. */
const RC_RAW = 'VGl0bGU6IHJjIGZpeHR1cmUKUGxvdG5hbWU6IEFDIEFuYWx5c2lzCkZsYWdzOiBjb21wbGV4Ck5vLiBWYXJpYWJsZXM6IDQKTm8uIFBvaW50czogMyAgICAgICAKVmFyaWFibGVzOgoJMAlmcmVxdWVuY3kJZnJlcXVlbmN5CWdyaWQ9MwoJMQl2KGluKQl2b2x0YWdlCgkyCXYob3V0KQl2b2x0YWdlCgkzCWkodjEpCWN1cnJlbnQKQmluYXJ5OgoAAAAAAABZQOjo+AMBAAAAAAAAAAAA8D8AAAAAAAAAAOv0phrkru8/ixvGE7dYub+A2liujsPkvo6AO75x9Bm/AgAAAABAj0Do6PgDAQAAAAAAAAAAAPA/AAAAAAAAAACLwwhA///fP8L9/////9+/PAA7NU5iQL/WqPHSTWJAvwIAAAAAiMNA6Oj4AwEAAAAAAAAAAADwPwAAAAAAAAAAo/mCdPdGhD+uCLHptVi5v5qXb7nGOFC/vwL/jHD0Gb9UaXRsZTogcmMgZml4dHVyZQpEYXRlOiBXZWQgRGVjIDE2IDE4OjI0OjUzICAyMDI2CkNvbW1hbmQ6IG5nc3BpY2UtNDYsIEJ1aWxkIFdlZCBEZWMgMTYgMDg6NDg6MTcgVVRDIDIwMjYKUGxvdG5hbWU6IE9wZXJhdGluZyBQb2ludApGbGFnczogcmVhbApOby4gVmFyaWFibGVzOiAzCk5vLiBQb2ludHM6IDEgICAgICAgClZhcmlhYmxlczoKCTAJdihpbikJdm9sdGFnZQoJMQl2KG91dCkJdm9sdGFnZQoJMglpKHYxKQljdXJyZW50CkJpbmFyeToKAAAAAAAA8D8AAAAAAADwPwAAAAAAAAAA'

const bytes = (b64: string): Uint8Array => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))

test('reads an ngspice binary rawfile with a complex and a real plot', () => {
  const plots = parseRaw(bytes(RC_RAW))
  assert.equal(plots.length, 2)
  const ac = plots[0]
  assert.equal(ac.plotname, 'AC Analysis')
  assert.ok(ac.complex)
  assert.deepEqual(ac.variables.map((v) => v.name), ['frequency', 'v(in)', 'v(out)', 'i(v1)'])
  assert.equal(ac.points, 3)
  assert.deepEqual([...ac.re[0]].map((f) => Math.round(f)), [100, 1000, 10000])
  const db = magDb(ac.re[2], ac.im[2])
  const ph = phaseDeg(ac.re[2], ac.im[2])
  assert.ok(Math.abs(db[1] + 3.0103) < 0.01, `-3 dB at the corner, got ${db[1]}`)
  assert.ok(Math.abs(ph[1] + 45) < 0.1, `-45° at the corner, got ${ph[1]}`)
  const op = plots[1]
  assert.equal(op.plotname, 'Operating Point')
  assert.ok(!op.complex)
  assert.equal(op.points, 1)
  const vout = op.variables.findIndex((v) => v.name === 'v(out)')
  assert.ok(Math.abs(op.re[vout][0] - 1) < 1e-9)
})

test('reads ASCII rawfiles and refuses broken ones', () => {
  const text = 'Title: t\nPlotname: Transient Analysis\nFlags: real\nNo. Variables: 2\nNo. Points: 2\nVariables:\n\t0\ttime\ttime\n\t1\tv(a)\tvoltage\nValues:\n 0\t0\n\t1\n 1\t1e-3\n\t2.5\n'
  const [p] = parseRaw(new TextEncoder().encode(text))
  assert.deepEqual([...p.re[1]], [1, 2.5])
  assert.throws(() => parseRaw(new TextEncoder().encode('Title: x\nNo. Variables: 1\n')), (e: unknown) => e instanceof RawError)
  // cut short: fewer points than announced are kept, not read past the end
  const raw = bytes(RC_RAW)
  const cut = parseRaw(raw.subarray(0, raw.length - 200))
  assert.ok(cut[0].points <= 3)
})

test('tokenizes SPICE statements and strips comments', () => {
  assert.deepEqual(tokenize('V1 in 0 PULSE(0 5 0 1u) AC 1'), ['V1', 'in', '0', 'PULSE(0 5 0 1u)', 'AC', '1'])
  assert.deepEqual(tokenize('R1 a b {R * 2} TC = 0,0'), ['R1', 'a', 'b', '{R * 2}', 'TC=0', '0'])
  assert.equal(stripComment('R1 a b 1k ; load').trim(), 'R1 a b 1k')
  assert.equal(stripComment('R1 $N_0001 b 1k $ comment').trim(), 'R1 $N_0001 b 1k')
  assert.equal(stripComment('E1 a 0 VALUE={V(x);2}'), 'E1 a 0 VALUE={V(x);2}')
})

test('parses numbers, sweeps and engineering notation', () => {
  assert.equal(spiceNumber('4.7k'), 4700)
  assert.equal(spiceNumber('1MEG'), 1e6)
  assert.ok(Math.abs(spiceNumber('10uF') - 1e-5) < 1e-18)
  assert.equal(spiceNumber('2m'), 0.002)
  assert.deepEqual(sweepValues(['LIST', '1k', '2k']), [1000, 2000])
  assert.deepEqual(sweepValues(['1', '2', '0.5']), [1, 1.5, 2])
  assert.deepEqual(sweepValues(['DEC', '1', '100', '1']), [1, 10, 100])
  assert.equal(formatEng(4700), '4.7k')
  assert.equal(formatEng(2.2e6), '2.2MEG')
  assert.equal(formatEng(1e-7), '100n')
})

const PSPICE = `* Filter test
.PARAM RVAL=1k
V_V1 IN 0 AC 1
R_R1 IN OUT {RVAL}
C_C1 OUT 0 100n
Q_Q1 C B E QN
X_U1 OUT FB OPOUT OPAMP PARAMS: GAIN=1e5
E_E1 AMP 0 VALUE={V(OUT)*2}
+ ; continued
.SUBCKT OPAMP INP INN OUT PARAMS: GAIN=1e5
E1 OUT 0 INP INN {GAIN}
.ENDS
.MODEL QN NPN(BF=100)
.lib "nom.lib"
.TRAN 0 2ms
.DC LIN V_V1 0 5 0.5
.STEP PARAM RVAL LIST 1k 2k
.PROBE
.END
`

test('parses a PSpice netlist', () => {
  const n = parseNetlist(PSPICE)
  assert.equal(n.kind, 'netlist')
  assert.equal(n.title, 'Filter test')
  assert.deepEqual(n.elements.map((e) => e.name), ['V_V1', 'R_R1', 'C_C1', 'Q_Q1', 'X_U1', 'E_E1'])
  const q = n.elements.find((e) => e.kind === 'Q')!
  assert.deepEqual(q.nodes, ['C', 'B', 'E'])
  assert.equal(q.ref, 'QN')
  const x = n.elements.find((e) => e.kind === 'X')!
  assert.deepEqual(x.nodes, ['OUT', 'FB', 'OPOUT'])
  assert.equal(x.ref, 'OPAMP')
  assert.equal(x.value, 'PARAMS: GAIN=1e5')
  const e = n.elements.find((e) => e.name === 'E_E1')!
  assert.deepEqual(e.nodes, ['AMP', '0'])
  assert.equal(n.subckts[0].name, 'OPAMP')
  assert.deepEqual(n.subckts[0].ports, ['INP', 'INN', 'OUT'])
  assert.equal(n.subckts[0].elements.length, 1)
  assert.deepEqual(n.models.map((m) => [m.name, m.type]), [['QN', 'NPN']])
  assert.deepEqual(n.analyses.map((a) => a.name), ['.tran', '.dc'])
  assert.deepEqual(n.params, [{ name: 'RVAL', expr: '1k', line: 2 }])
  assert.ok(n.nodes.includes('OPOUT') && n.nodes[0] === '0')
})

test('prepares PSpice netlists for ngspice', () => {
  const p = prepareRuns(PSPICE)
  assert.equal(p.runs.length, 2)
  assert.deepEqual(p.runs.map((r) => r.label), ['RVAL=1k', 'RVAL=2k'])
  const t = p.runs[1].text
  assert.ok(/^\.param rval=2000$/m.test(t), 'stepped value set')
  assert.ok(!/^\.PARAM RVAL=1k/m.test(t), 'original assignment removed')
  assert.ok(/^\.tran 2u 2ms$/m.test(t), 'zero print step replaced')
  assert.ok(/^\.dc V_V1 0 5 0\.5$/m.test(t), 'LIN dropped')
  assert.ok(/^\* \(preview\) \.PROBE/m.test(t) && /^\* \(preview\) \.lib "nom\.lib"/m.test(t))
  assert.deepEqual(p.notes.map((n) => n.code).sort(), ['nom-lib', 'tran-step'])
  // the title line stays the first line
  assert.ok(t.startsWith('* Filter test\n'))
})

test('includes map into the engine file system, also from included files', () => {
  const p = prepareRuns('title\n.INC "..\\models\\parts.lib"\n.lib C:/x/y.lib TT\n.op\n.end\n')
  assert.deepEqual(p.needs, ['..\\models\\parts.lib', 'C:/x/y.lib'])
  assert.ok(p.runs[0].text.includes('.INC "/fp/inc/models/parts.lib"'))
  assert.ok(p.runs[0].text.includes('.lib "/fp/inc/x/y.lib" TT'))
  assert.equal(fsPath('a b/c.lib'), '/fp/inc/a b/c.lib')
  const lib = '.lib TT\n.model a d\n.endl\n.inc "sub/b.lib"\n'
  assert.deepEqual(includeRefs(lib), ['sub/b.lib'])
  assert.ok(rewriteIncludes(lib, (r) => '/x/' + r).includes('.lib TT\n'))
  assert.ok(rewriteIncludes(lib, (r) => '/x/' + r).includes('.inc "/x/sub/b.lib"'))
})

test('ngspice .control scripts write each analysis to the raw file', () => {
  const p = prepareRuns('amp\nR1 a 0 1k\n.control\nop\nac dec 10 1 1k\nplot v(a)\n.endc\n.end\n')
  const t = p.runs[0].text
  assert.ok(/^op\nwrite \/fp\/out\.raw all$/m.test(t))
  assert.ok(/^ac dec 10 1 1k\nwrite \/fp\/out\.raw all$/m.test(t))
  assert.ok(/^\* \(preview\) plot v\(a\)$/m.test(t))
  assert.ok(t.includes('set appendwrite'))
})

test('tells netlists, libraries, output listings and other files apart', () => {
  assert.equal(classify(PSPICE), 'netlist')
  assert.equal(classify('* models\n.MODEL D1 D(IS=1n)\n.SUBCKT X A B\nR1 A B 1\n.ENDS\n'), 'library')
  assert.equal(classify('**** 12/16/26 10:00:00 ****** PSpice 23.1.0 ****\n\n**** CIRCUIT DESCRIPTION\n'), 'output')
  assert.equal(classify('(export (version "E")\n(components))'), 'other')
  assert.equal(classify('EESchema-LIBRARY Version 2.4\n#\nDEF R R 0 0 N Y 1 F N\n'), 'other')
  assert.equal(classify('library (cells) {\n  cell (INV) {}\n}\n'), 'other')
  assert.equal(parseNetlist('* lib\n.MODEL D1 D(IS=1n)\n').kind, 'library')
})

test('routes text documents of the shared KiCad family by content', () => {
  const enc = (s: string) => new TextEncoder().encode(s)
  assert.equal(textType('kicad', enc('(kicad_sch (version 1))')), 'kicad_sch')
  assert.equal(textType('kicad', enc('(footprint "R" (layer F.Cu))')), 'kicad_mod')
  assert.equal(textType('kicad', enc('(ExpressProject "demo"\n  (ProjectVersion "19981106"))')), 'opj')
  assert.equal(textType('kicad', enc('* RC\nR1 a 0 1k\n.end\n')), 'cir')
  assert.equal(textType('kicad', enc('EESchema Schematic File Version 4\n')), 'kicad_mod')
  assert.equal(textType('model3d', enc('{"format":"solidcraft/93","name":"x"}')), 'solidcraft')
  assert.equal(textType('model3d', enc('{"asset":{"version":"2.0"}}')), 'gltf')
})

test('plot ticks and lookup', () => {
  assert.deepEqual(niceTicks(0, 1, 5), [0, 0.2, 0.4, 0.6, 0.8, 1])
  assert.deepEqual(logTicks(10, 1000), [10, 20, 50, 100, 200, 500, 1000])
  assert.equal(logTicks(1, 1e6).length, 7)
  const xs = Float64Array.from([0, 1, 2, 3])
  assert.equal(nearest(xs, 1.4), 1)
  assert.equal(nearest(xs, 9), 3)
})
