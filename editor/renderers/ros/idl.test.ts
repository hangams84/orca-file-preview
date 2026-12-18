import { assert, test } from 'orca/testing'
import { bytesSource } from '../aimodel/bytes.ts'
import { PreviewError } from '../../core/types.ts'
import { sniffRos } from '../ros.ts'
import { openDb3 } from './db3.ts'
import { decoderFor } from './decode.ts'
import { makeDecoder, type Msg } from './deserialize.ts'
import { buildIdlRegistry, IdlError, idlNote, idlRegistry } from './idl.ts'
import type { Topic } from './model.ts'
import { EXPECT, FILES, MSGS } from './testdata.ts'
import { inflateZstdFile, isZstdStart, SlabSource } from './zstdfile.ts'

const b64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
const tr = (_ko: string, en: string) => en
const noop = () => {}
const signal = new AbortController().signal
const SEP = '='.repeat(80)

function plain(v: unknown): unknown {
  if (ArrayBuffer.isView(v)) return Array.from(v as unknown as ArrayLike<number>)
  if (Array.isArray(v)) return v.map(plain)
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)]))
  return v
}
const close = (a: unknown, b: unknown): boolean => {
  if (typeof a === 'number' && typeof b === 'number') return a === b || Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(b))
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => close(x, b[i]))
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const ka = Object.keys(a)
    const kb = Object.keys(b)
    return ka.length === kb.length && kb.every((k) => close((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]))
  }
  return a === b
}
const withoutConstants = (v: unknown) => {
  const { ANSWER: _a, GREETING: _g, ...rest } = v as Record<string, unknown>
  return rest
}

// ---- fixtures in the form rosidl_adapter writes (msg.idl.em), concatenated as MCAP / rosbag2 store them ----

const IMU_IDL = `// generated from rosidl_adapter/resource/msg.idl.em
// with input from sensor_msgs/msg/Imu.msg
// generated code does not contain a copyright notice

#include "geometry_msgs/msg/Quaternion.idl"
#include "geometry_msgs/msg/Vector3.idl"
#include "std_msgs/msg/Header.idl"

module sensor_msgs {
  module msg {
    typedef double double__9[9];
    @verbatim (language="comment", text=
      "This is a message to hold data from an IMU (Inertial Measurement Unit)" "\\n"
      "" "\\n"
      "Accelerations should be in m/s^2 (not in g's), and rotational velocity should be in rad/sec")
    struct Imu {
      std_msgs::msg::Header header;

      geometry_msgs::msg::Quaternion orientation;

      @verbatim (language="comment", text=
        "Row major about x, y, z axes")
      double__9 orientation_covariance;

      geometry_msgs::msg::Vector3 angular_velocity;

      @verbatim (language="comment", text=
        "Row major about x, y, z axes")
      double__9 angular_velocity_covariance;

      geometry_msgs::msg::Vector3 linear_acceleration;

      @verbatim (language="comment", text=
        "Row major x, y z")
      double__9 linear_acceleration_covariance;
    };
  };
};
`
const HEADER_IDL = `// generated from rosidl_adapter/resource/msg.idl.em
// with input from std_msgs/msg/Header.msg
// generated code does not contain a copyright notice

#include "builtin_interfaces/msg/Time.idl"

module std_msgs {
  module msg {
    @verbatim (language="comment", text=
      "Standard metadata for higher-level stamped data types." "\\n"
      "This is generally used to communicate timestamped data" "\\n"
      "in a particular coordinate frame.")
    struct Header {
      @verbatim (language="comment", text=
        "Two-integer timestamp that is expressed as seconds and nanoseconds.")
      builtin_interfaces::msg::Time stamp;

      @verbatim (language="comment", text=
        "Transform frame with which this data is associated.")
      string frame_id;
    };
  };
};
`
const TIME_IDL = `// generated from rosidl_adapter/resource/msg.idl.em
// with input from builtin_interfaces/msg/Time.msg
// generated code does not contain a copyright notice


module builtin_interfaces {
  module msg {
    @verbatim (language="comment", text=
      "This message communicates ROS Time defined here:" "\\n"
      "https://design.ros2.org/articles/clock_and_time.html")
    struct Time {
      @verbatim (language="comment", text=
        "The seconds component, valid over all int32 values.")
      int32 sec;

      @verbatim (language="comment", text=
        "The nanoseconds component, valid in the range [0, 10e9).")
      uint32 nanosec;
    };
  };
};
`
const QUAT_IDL = `module geometry_msgs {
  module msg {
    @verbatim (language="comment", text=
      "This represents an orientation in free space in quaternion form.")
    struct Quaternion {
      @default (value=0.0)
      double x;

      @default (value=0.0)
      double y;

      @default (value=0.0)
      double z;

      @default (value=1.0)
      double w;
    };
  };
};
`
const VEC3_IDL = `module geometry_msgs {
  module msg {
    struct Vector3 {
      double x;

      double y;

      double z;
    };
  };
};
`
const concat = (main: string, deps: [string, string][]) => main + deps.map(([n, t]) => `${SEP}\nIDL: ${n}\n${t}`).join('')
const IMU_FULL = concat(IMU_IDL, [
  ['std_msgs/msg/Header', HEADER_IDL],
  ['builtin_interfaces/msg/Time', TIME_IDL],
  ['geometry_msgs/msg/Quaternion', QUAT_IDL],
  ['geometry_msgs/msg/Vector3', VEC3_IDL]
])

const MIXED_IDL = `// generated from rosidl_adapter/resource/msg.idl.em
// with input from test_msgs/msg/Mixed.msg

#include "test_msgs/msg/Inner.idl"

module test_msgs {
  module msg {
    module Mixed_Constants {
      const int32 ANSWER = 42;
      const string GREETING = "hello # world";
    };
    typedef double double__3[3];
    typedef test_msgs::msg::Inner test_msgs__msg__Inner__2[2];
    struct Mixed {
      boolean b;

      int8 i8;

      uint16 u16;

      int64 i64;

      uint64 u64;

      float f32;

      double__3 fixed;

      sequence<int32> seq;

      string s;

      sequence<string> names;

      test_msgs__msg__Inner__2 inners;

      sequence<test_msgs::msg::Inner> dyn;

      sequence<uint8> blob;

      string<10> bounded;

      sequence<int16, 4> bnd;
    };
  };
};
${SEP}
IDL: test_msgs/msg/Inner
module test_msgs {
  module msg {
    struct Inner {
      uint8 a;

      double d;
    };
  };
};
`

// ---- parsing and decoding --------------------------------------------------------------------------------

test('IDL: rosidl sensor_msgs/msg/Imu (typedef arrays, nested modules, @verbatim, @default) decodes like .msg', () => {
  const reg = buildIdlRegistry('sensor_msgs/msg/Imu', IMU_FULL, false)
  assert.ok(reg.complete, `missing ${[...reg.missing]} ${reg.unsupported}`)
  assert.deepEqual([...reg.defs.keys()].sort(), ['builtin_interfaces/Time', 'geometry_msgs/Quaternion', 'geometry_msgs/Vector3', 'sensor_msgs/Imu', 'std_msgs/Header'])
  const cov = reg.get('sensor_msgs/Imu')!.fields.find((f) => f.name === 'orientation_covariance')!
  assert.deepEqual({ ...cov }, { name: 'orientation_covariance', type: 'float64', complex: false, array: 'fixed', length: 9 })
  assert.equal(reg.get('geometry_msgs/Quaternion')!.fields[3].default, '1.0')
  assert.equal(reg.get('std_msgs/Header')!.fields[0].type, 'builtin_interfaces/Time')
  for (const k of ['cdrLE', 'cdrBE'] as const) {
    const m = makeDecoder(reg, 'cdr')(b64(MSGS.imu[k]))
    assert.ok(close(plain(m), MSGS.imu.value2), `${k}: ${JSON.stringify(plain(m)).slice(0, 200)}`)
  }
  // the rosbag2 form puts a separator and "IDL: …" before the main type too
  const headed = buildIdlRegistry('sensor_msgs/msg/Imu', `${SEP}\nIDL: sensor_msgs/msg/Imu\n${IMU_FULL}`, false)
  assert.ok(headed.complete)
})

test('IDL: constants modules, bounded strings and sequences, arrays of structs; spelled-out primitive names', () => {
  for (const text of [MIXED_IDL, MIXED_IDL.replace('uint16 u16', 'unsigned short u16').replace('int64 i64', 'long long i64').replace('uint64 u64', 'unsigned long long u64').replace('int8 i8', 'int8 i8')]) {
    const reg = buildIdlRegistry('test_msgs/msg/Mixed', text, false)
    assert.ok(reg.complete, `${[...reg.missing]} ${reg.unsupported}`)
    const def = reg.get('test_msgs/Mixed')!
    assert.deepEqual(def.constants, [
      { type: 'int32', name: 'ANSWER', value: '42' },
      { type: 'string', name: 'GREETING', value: 'hello # world' }
    ])
    const by = Object.fromEntries(def.fields.map((f) => [f.name, `${f.type}${f.array === 'fixed' ? `[${f.length}]` : f.array === 'var' ? '[]' : ''}`]))
    assert.deepEqual(by, {
      b: 'bool',
      i8: 'int8',
      u16: 'uint16',
      i64: 'int64',
      u64: 'uint64',
      f32: 'float32',
      fixed: 'float64[3]',
      seq: 'int32[]',
      s: 'string',
      names: 'string[]',
      inners: 'test_msgs/Inner[2]',
      dyn: 'test_msgs/Inner[]',
      blob: 'uint8[]',
      bounded: 'string',
      bnd: 'int16[]'
    })
    for (const k of ['cdrLE', 'cdrBE'] as const) {
      const m = makeDecoder(reg, 'cdr')(b64(MSGS.mixed[k])) as Msg
      assert.ok(close(plain(m), withoutConstants(MSGS.mixed.value2)), `${k}: ${JSON.stringify(plain(m)).slice(0, 300)}`)
    }
  }
})

test('IDL: enums, constant expressions, multi-dimensional arrays, typedef sequences, nested modules, every primitive', () => {
  const text = `#include "geometry_msgs/msg/Point.idl"
/* a hand-written interface (not from a .msg file) */
module demo_pkg {
  module msg {
    module Status_Constants {
      const uint8 LEVEL_OK = 0;
      const uint8 LEVEL_WARN = LEVEL_OK + 1;
      const int16 MASK = (1 << 4) | 0x3;
      const double SCALE = 1.5e-3;
      const boolean ENABLED = TRUE;
      const string NAME = "demo" "_robot";
    };
    enum Mode { IDLE, DRIVING, DOCKED };
    typedef sequence<geometry_msgs::msg::Point, 16> PointList;
    const uint32 GRID = 2 * 3;
    struct Status {
      Mode mode;  // an enum: uint32 in CDR
      @key unsigned long long id;
      short s; long l; long long ll; unsigned short us; unsigned long ul;
      octet o; char c; wchar wc; boolean flag; float f; double d;
      int8 i8; uint8 u8; int16 i16; uint16 u16; int32 i32; uint32 u32; int64 i64; uint64 u64;
      int32 grid[2][3];
      double cells[GRID];
      PointList waypoints;
      sequence<geometry_msgs::msg::Point> path;
      wstring<8> label;
      string<32> names[2];
      sequence<string<5>, 3> tags;
      nested::Inner inner;
      @unit (value="m") @range (min=0.0, max=10.0) float range;
    };
    module nested {
      struct Inner {
        uint8 x;
      };
    };
  };
};
`
  const reg = buildIdlRegistry('demo_pkg/msg/Status', text, true)
  assert.ok(reg.complete, `${[...reg.missing]} ${reg.unsupported}`)
  const def = reg.get('demo_pkg/Status')!
  const by = Object.fromEntries(def.fields.map((f) => [f.name, `${f.type}${f.array === 'fixed' ? `[${f.length}]` : f.array === 'var' ? '[]' : ''}`]))
  assert.deepEqual(by, {
    mode: 'uint32',
    id: 'uint64',
    s: 'int16',
    l: 'int32',
    ll: 'int64',
    us: 'uint16',
    ul: 'uint32',
    o: 'byte',
    c: 'char',
    wc: 'wchar',
    flag: 'bool',
    f: 'float32',
    d: 'float64',
    i8: 'int8',
    u8: 'uint8',
    i16: 'int16',
    u16: 'uint16',
    i32: 'int32',
    u32: 'uint32',
    i64: 'int64',
    u64: 'uint64',
    grid: 'int32[6]',
    cells: 'float64[6]',
    waypoints: 'geometry_msgs/Point[]',
    path: 'geometry_msgs/Point[]',
    label: 'wstring',
    names: 'string[2]',
    tags: 'string[]',
    inner: 'demo_pkg/nested/Inner',
    range: 'float32'
  })
  assert.deepEqual(
    def.constants.map((c) => `${c.type} ${c.name}=${c.value}`),
    ['uint8 LEVEL_OK=0', 'uint8 LEVEL_WARN=1', 'int16 MASK=19', 'float64 SCALE=0.0015', 'bool ENABLED=true', 'string NAME=demo_robot']
  )
  // geometry_msgs/Point is not in the text: it comes from the built-in set
  assert.ok(reg.get('geometry_msgs/Point'))
  assert.ok(reg.get('demo_pkg/nested/Inner'))
  // a hand-built little-endian CDR message for a small struct with an enum, a wchar and a 2x2 array
  const small = buildIdlRegistry('demo_pkg/msg/Small', 'module demo_pkg { module msg { enum E { A, B, C }; struct Small { E e; wchar w; octet o; int16 m[2][2]; }; }; };', false)
  const bytes = new Uint8Array([0, 1, 0, 0, 2, 0, 0, 0, 0x41, 0, 0, 0, 7, 0, 1, 0, 2, 0, 3, 0, 4, 0])
  assert.deepEqual(plain(makeDecoder(small, 'cdr')(bytes)), { e: 2, w: 'A', o: 7, m: [1, 2, 3, 4] })
})

test('IDL: refused constructs give a reason for the topics that use them, never a crash', () => {
  const unionText = `module demo_pkg { module msg {
    union Value switch (int32) { case 0: double d; case 1: string s; };
    struct Tagged { demo_pkg::msg::Value v; };
    struct Plain { int32 x; };
  }; };`
  const tagged = buildIdlRegistry('demo_pkg/msg/Tagged', unionText, false)
  assert.ok(!tagged.complete && /union/.test(tagged.unsupported), tagged.unsupported)
  assert.ok(buildIdlRegistry('demo_pkg/msg/Plain', unionText, false).complete, 'an unused union does not matter')
  const cases: [string, RegExp][] = [
    ['@mutable struct T { int32 x; };', /mutable/],
    ['@extensibility(MUTABLE) struct T { int32 x; };', /mutable/],
    ['struct T { long double x; };', /long double/],
    ['struct T { @optional int32 x; };', /optional/],
    ['struct T { sequence<sequence<int32, 2>> x; };', /sequence of sequences/],
    ['typedef double d3[3]; struct T { sequence<d3> x; };', /sequence of arrays/],
    ['struct T { sequence<int32> x[2]; };', /array of sequences/],
    ['struct B { int32 y; }; struct T : B { int32 x; };', /inheritance/],
    ['struct T { map<string, int32> x; };', /map/],
    ['struct T { fixed<5, 2> x; };', /fixed/]
  ]
  for (const [body, why] of cases) {
    const reg = buildIdlRegistry('demo_pkg/msg/T', `module demo_pkg { module msg { ${body} }; };`, false)
    assert.ok(!reg.complete && why.test(reg.unsupported), `${body}: "${reg.unsupported}"`)
  }
  assert.throws(() => buildIdlRegistry('demo_pkg/msg/T', 'module demo_pkg { struct ; };', false), (e) => e instanceof IdlError)
  assert.throws(() => buildIdlRegistry('demo_pkg/msg/T', 'module demo_pkg { struct T { int32 x[N]; }; };', false), (e) => e instanceof IdlError && /unknown constant N/.test(e.message))
  assert.throws(() => buildIdlRegistry('demo_pkg/msg/T', 'interface_x foo;', false), (e) => e instanceof IdlError)

  // idlRegistry: a known type falls back to the built-in definition, an unknown one is shown as bytes
  const imuUnion = IMU_FULL.replace('struct Imu {', 'union U switch (int32) { case 0: double d; };\n    struct Imu {\n      sensor_msgs::msg::U u;')
  const known = idlRegistry('sensor_msgs/msg/Imu', imuUnion, true)
  assert.equal(known.source, 'builtin')
  assert.ok(/union/.test(known.problem) && known.reg.complete)
  const garbage = idlRegistry('sensor_msgs/msg/Imu', 'module {', true)
  assert.equal(garbage.source, 'builtin')
  assert.ok(garbage.problem.length > 0)
  const unknown = idlRegistry('demo_pkg/msg/Tagged', unionText, true)
  assert.equal(unknown.source, 'none')
  assert.ok(!unknown.reg.complete && /union/.test(unknown.reg.unsupported))
  // the decoder shows such a topic as bytes, with the reason
  const topic = { id: 0, name: '/tagged', type: 'demo_pkg/msg/Tagged', key: 'demo_pkg/Tagged', encoding: 'cdr', defSource: 'none', schemaEncoding: 'ros2idl', registry: unknown.reg } as unknown as Topic
  const raw = decoderFor(topic)(new Uint8Array([0, 1, 0, 0, 1, 2])) as unknown as { __why: string }
  assert.ok(/^idl:.*union/.test(raw.__why), raw.__why)
  const note = idlNote([{ topic: '/tagged', problem: unknown.problem, source: 'none' }])!
  assert.ok(/\/tagged/.test(note.en) && /shown as bytes/.test(note.en) && /바이트로 표시/.test(note.ko))
  assert.equal(idlNote([]), null)
})

test('IDL: types missing from the text come from the built-in set (and MSG sections in the same text)', () => {
  const reg = buildIdlRegistry('sensor_msgs/msg/Imu', IMU_IDL, true)
  assert.ok(reg.complete, [...reg.missing].join())
  assert.ok(close(plain(makeDecoder(reg, 'cdr')(b64(MSGS.imu.cdrLE))), MSGS.imu.value2))
  assert.ok(!buildIdlRegistry('sensor_msgs/msg/Imu', IMU_IDL, false).complete)
  const mixed = `module demo_pkg { module msg { struct M { demo_pkg::msg::Part p; }; }; };\n${SEP}\nMSG: demo_pkg/Part\nint32 a\nfloat64 b\n`
  const r = buildIdlRegistry('demo_pkg/msg/M', mixed, false)
  assert.ok(r.complete, [...r.missing].join())
  assert.deepEqual(
    r.get('demo_pkg/Part')!.fields.map((f) => f.type),
    ['int32', 'float64']
  )
})

// ---- whole-file zstd (.db3.zstd) --------------------------------------------------------------------------

/** A zstd frame of raw (stored) blocks, or RLE blocks when the data is one repeated byte. */
function zstdFrame(data: Uint8Array, block = 100_000): Uint8Array {
  const out: number[] = [0x28, 0xb5, 0x2f, 0xfd, 0x00, 0x38] // no content size, no checksum, window 128 KiB
  if (!data.length) out.push(1, 0, 0)
  for (let at = 0; at < data.length; at += block) {
    const part = data.subarray(at, at + block)
    const last = at + block >= data.length ? 1 : 0
    const rle = part.length > 1 && part.every((x) => x === part[0])
    const h = (part.length << 3) | ((rle ? 1 : 0) << 1) | last
    out.push(h & 255, (h >> 8) & 255, (h >> 16) & 255)
    if (rle) out.push(part[0])
    else for (const x of part) out.push(x)
  }
  return Uint8Array.from(out)
}
const skippable = (n: number) => Uint8Array.from([0x5a, 0x2a, 0x4d, 0x18, n & 255, (n >> 8) & 255, 0, 0, ...new Uint8Array(n).fill(9)])
const cat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}

test('zstd file: several frames, skippable frames and slab boundaries come back byte for byte', async () => {
  const data = new Uint8Array(3 * 1024 * 1024 + 12345)
  let x = 1
  for (let i = 0; i < data.length; i++) {
    x = (Math.imul(x, 1103515245) + 12345) >>> 0
    data[i] = i % 70000 < 30000 ? 7 : x >>> 24
  }
  const packed = cat(zstdFrame(data.subarray(0, 1_500_000)), skippable(40), zstdFrame(data.subarray(1_500_000)), zstdFrame(new Uint8Array(0)))
  assert.ok(isZstdStart(packed) && isZstdStart(skippable(1)) && !isZstdStart(new Uint8Array([1, 2, 3, 4])))
  let seen = 0
  const src = await inflateZstdFile(bytesSource(packed), tr, (f) => (seen = Math.max(seen, f)), signal, { chunk: 333_333 })
  assert.equal(src.size, data.length)
  assert.equal(seen, 1)
  const all = await src.read(0, src.size)
  assert.ok(all.every((v, i) => v === data[i]), 'same bytes')
  for (const [o, n] of [
    [1024 * 1024 - 5, 10],
    [3 * 1024 * 1024 - 3, 1000],
    [0, 1],
    [src.size - 1, 50]
  ]) {
    const part = await src.read(o, n)
    assert.deepEqual(Array.from(part), Array.from(data.subarray(o, Math.min(data.length, o + n))), `read ${o}+${n}`)
  }
  assert.ok(src instanceof SlabSource)
})

test('zstd file: a .db3.zstd opens through the db3 reader with the counts of the plain .db3', async () => {
  const db3 = b64(FILES.db3)
  const packed = zstdFrame(db3)
  assert.equal(await sniffRos(bytesSource(packed), 'db3.zstd'), 'zstd')
  assert.equal(await sniffRos(bytesSource(new Uint8Array(32)), 'db3.zstd'), 'zstd')
  const src = await inflateZstdFile(bytesSource(packed), tr, noop, signal, { chunk: 4096 })
  assert.equal(await sniffRos(src, 'db3'), 'db3')
  const bag = await openDb3(src, tr, noop, signal)
  const plainBag = await openDb3(bytesSource(db3), tr, noop, signal)
  assert.equal(bag.messageCount, plainBag.messageCount)
  const counts = Object.fromEntries(bag.topics.filter((t) => t.count).map((t) => [t.name, t.count]))
  for (const [k, v] of Object.entries(EXPECT.counts)) assert.equal(counts[k], v, k)
})

test('zstd file: not zstd, cut short, damaged and too large give a clear PreviewError', async () => {
  const data = new Uint8Array(300_000).map((_, i) => (i * 31) & 255)
  const packed = zstdFrame(data)
  const code = (c: string) => (e: unknown) => e instanceof PreviewError && e.message === c
  await assert.rejects(inflateZstdFile(bytesSource(new TextEncoder().encode('SQLite format 3\u0000')), tr, noop, signal), code('zstd-not-zstd'))
  await assert.rejects(inflateZstdFile(bytesSource(packed.subarray(0, 150_000)), tr, noop, signal), code('zstd-damaged'))
  const bad = packed.slice()
  bad[6] = 0xff
  bad[7] = 0xff
  bad[8] = 0xff
  await assert.rejects(inflateZstdFile(bytesSource(bad), tr, noop, signal), code('zstd-damaged'))
  await assert.rejects(inflateZstdFile(bytesSource(packed), tr, noop, signal, { cap: 100_000 }), (e) => code('zstd-too-large')(e) && /larger than/.test((e as PreviewError).hint ?? ''))
  const aborted = new AbortController()
  aborted.abort()
  await assert.rejects(inflateZstdFile(bytesSource(packed), tr, noop, aborted.signal), (e) => (e as Error)?.name === 'AbortError')
})
