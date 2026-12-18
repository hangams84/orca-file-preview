"""Writes plugin/editor/renderers/ros/testdata.ts: small ROS fixtures (base64) for the unit tests, made with
independent writers (rosbags, mcap, Python's sqlite3, bz2, lz4, zstandard):

  - messages serialized as ROS1, CDR little-endian and CDR big-endian, with their definitions and the values
    they hold (a type with every field shape: fixed / unbounded / bounded arrays, nested arrays, strings,
    64-bit integers, bools, bytes);
  - tiny ROS1 bags (uncompressed, bz2, lz4, and without index), MCAP files (zstd + summary, lz4 + summary,
    and without a summary), rosbag2 SQLite files (with definitions, Humble-style without, a message larger
    than a page so overflow pages are followed, 1 KiB pages);
  - LZ4 frames and blocks.

  .orca/rosvenv/Scripts/python tools/ros/make-ros-testdata.py
"""
import base64
import bz2 as _bz2
import io
import json
import os
import shutil
import sqlite3
import struct
import tempfile

import lz4.block
import lz4.frame
import numpy as np
from mcap.writer import CompressionType, IndexType, Writer as McapWriter
from rosbags.rosbag1 import Writer as Bag1Writer
from rosbags.rosbag2 import StoragePlugin, Writer as Bag2Writer
from rosbags.typesys import Stores, get_types_from_msg, get_typestore

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, 'plugin', 'editor', 'renderers', 'ros', 'testdata.ts')
b64 = lambda b: base64.b64encode(bytes(b)).decode()

INNER = 'uint8 a\nfloat64 d\n'
MIXED = """# every field shape
int32 ANSWER=42
string GREETING=hello # world
bool b
int8 i8
uint16 u16
int64 i64
uint64 u64
float32 f32
float64[3] fixed
int32[] seq
string s
string[] names
test_msgs/Inner[2] inners
test_msgs/Inner[] dyn
uint8[] blob
string<=10 bounded
int16[<=4] bnd
"""


def stores():
    r1 = get_typestore(Stores.ROS1_NOETIC)
    r2 = get_typestore(Stores.ROS2_JAZZY)
    for ts in (r1, r2):
        ts.register(get_types_from_msg(INNER, 'test_msgs/msg/Inner'))
        ts.register(get_types_from_msg(MIXED, 'test_msgs/msg/Mixed'))
    r1.register(get_types_from_msg('geometry_msgs/TransformStamped[] transforms', 'tf2_msgs/msg/TFMessage'))
    return r1, r2


def plain(v):
    if isinstance(v, np.ndarray):
        return [float(x) if v.dtype.kind == 'f' else int(x) for x in v.tolist()]
    if isinstance(v, (list, tuple)):
        return [plain(x) for x in v]
    if hasattr(v, '__dataclass_fields__'):
        return {k: plain(getattr(v, k)) for k in v.__dataclass_fields__ if k != '__msgtype__'}
    if isinstance(v, (np.integer,)):
        return int(v)
    if isinstance(v, (np.floating,)):
        return float(v)
    return v


def mixed(ts):
    T = ts.types
    In = T['test_msgs/msg/Inner']
    return T['test_msgs/msg/Mixed'](
        b=True, i8=-5, u16=65000, i64=-1234567890123, u64=9007199254740991, f32=1.5,
        fixed=np.array([1.0, -2.5, 3.25]), seq=np.array([7, -8, 9], dtype=np.int32), s='héllo', names=['a', 'bc', ''],
        inners=[In(a=1, d=0.5), In(a=2, d=-0.25)], dyn=[In(a=3, d=1e10)], blob=np.array([0, 255, 16], dtype=np.uint8),
        bounded='short', bnd=np.array([1, -1], dtype=np.int16))


def imu(ts, t, ros1, k=0):
    T = ts.types
    Time = T['builtin_interfaces/msg/Time']
    H = T['std_msgs/msg/Header']
    V3, Q = T['geometry_msgs/msg/Vector3'], T['geometry_msgs/msg/Quaternion']
    sec, ns = divmod(t, 10**9)
    hdr = H(seq=k, stamp=Time(sec=sec, nanosec=ns), frame_id='imu') if ros1 else H(stamp=Time(sec=sec, nanosec=ns), frame_id='imu')
    z9 = np.zeros(9)
    return T['sensor_msgs/msg/Imu'](header=hdr, orientation=Q(x=0.0, y=0.0, z=0.0, w=1.0), orientation_covariance=z9,
                                    angular_velocity=V3(x=0.1 * k, y=0.0, z=0.0), angular_velocity_covariance=z9,
                                    linear_acceleration=V3(x=float(k), y=-1.0, z=9.81), linear_acceleration_covariance=z9)


def stringmsg(ts, k):
    return ts.types['std_msgs/msg/String'](data=f'msg {k}')


def big(ts, ros1, k):
    T = ts.types
    Time = T['builtin_interfaces/msg/Time']
    H = T['std_msgs/msg/Header']
    hdr = H(seq=k, stamp=Time(sec=1, nanosec=0), frame_id='cam') if ros1 else H(stamp=Time(sec=1, nanosec=0), frame_id='cam')
    data = np.array([(i * 7 + k) & 255 for i in range(3000)], dtype=np.uint8)
    return T['sensor_msgs/msg/CompressedImage'](header=hdr, format='raw', data=data)


T0 = 1_700_000_000 * 10**9
SCHEDULE = [(T0 + k * 10_000_000, '/imu', k) for k in range(6)] + [(T0 + 5_000_000 + k * 20_000_000, '/chatter', k) for k in range(3)] + [(T0 + 15_000_000 + k * 30_000_000, '/blob', k) for k in range(2)]
SCHEDULE.sort()
TYPES = {'/imu': 'sensor_msgs/msg/Imu', '/chatter': 'std_msgs/msg/String', '/blob': 'sensor_msgs/msg/CompressedImage'}


def build(ts, topic, k, ros1):
    if topic == '/imu':
        return imu(ts, T0 + k * 10_000_000, ros1, k)
    if topic == '/chatter':
        return stringmsg(ts, k)
    return big(ts, ros1, k)


def bag1(ts, fmt=None):
    tmp = tempfile.mkdtemp()
    p = os.path.join(tmp, 'x.bag')
    w = Bag1Writer(p)
    w.chunk_threshold = 3000
    if fmt:
        w.set_compression(fmt)
    w.open()
    conns = {t: w.add_connection(t, TYPES[t], typestore=ts) for t in TYPES}
    for stamp, topic, k in SCHEDULE:
        w.write(conns[topic], stamp, ts.serialize_ros1(build(ts, topic, k, True), TYPES[topic]))
    w.close()
    data = open(p, 'rb').read()
    shutil.rmtree(tmp)
    return data


def unindexed(data):
    data = bytearray(data)
    hlen = struct.unpack_from('<I', data, 13)[0]
    hdr = data[17:17 + hlen]
    k = hdr.find(b'index_pos=')
    pos = struct.unpack_from('<Q', hdr, k + 10)[0]
    struct.pack_into('<Q', data, 17 + k + 10, 0)
    return bytes(data[:pos])


def mcap(ts, ros1, compression, summary=True):
    f = io.BytesIO()
    kw = {} if summary else dict(index_types=IndexType.NONE, repeat_channels=False, repeat_schemas=False, use_statistics=False, use_summary_offsets=False)
    w = McapWriter(f, compression=compression, chunk_size=2500, **kw)
    w.start(profile='ros1' if ros1 else 'ros2', library='testdata')
    ch = {}
    for t, typ in TYPES.items():
        msgdef, _ = ts.generate_msgdef(typ, ros_version=1 if ros1 else 2)
        sid = w.register_schema(typ.replace('/msg/', '/') if ros1 else typ, 'ros1msg' if ros1 else 'ros2msg', msgdef.encode())
        ch[t] = w.register_channel(t, 'ros1' if ros1 else 'cdr', sid)
    if not ros1:
        sid = w.register_schema('demo.Json', 'jsonschema', b'{"type":"object"}')
        ch['/json'] = w.register_channel('/json', 'json', sid)
    rows = list(SCHEDULE) + ([] if ros1 else [(T0 + 1, '/json', 0)])
    rows.sort()
    for stamp, topic, k in rows:
        if topic == '/json':
            data = b'{"speed": 1.5, "ok": true}'
        else:
            m = build(ts, topic, k, ros1)
            data = bytes(ts.serialize_ros1(m, TYPES[topic]) if ros1 else ts.serialize_cdr(m, TYPES[topic]))
        w.add_message(ch[topic], log_time=stamp, data=data, publish_time=stamp)
    w.finish()
    return f.getvalue()


def db3(ts, humble=False):
    tmp = tempfile.mkdtemp()
    bag = os.path.join(tmp, 'bag')
    w = Bag2Writer(bag, version=9, storage_plugin=StoragePlugin.SQLITE3)
    w.open()
    conns = {t: w.add_connection(t, TYPES[t], typestore=ts) for t in TYPES}
    for stamp, topic, k in SCHEDULE:
        w.write(conns[topic], stamp, ts.serialize_cdr(build(ts, topic, k, False), TYPES[topic]))
    w.close()
    src = os.path.join(bag, [f for f in os.listdir(bag) if f.endswith('.db3')][0])
    out = os.path.join(tmp, 'small.db3')
    s = sqlite3.connect(src)
    d = sqlite3.connect(out)
    d.execute('PRAGMA page_size=1024')
    if humble:
        d.executescript("""
            CREATE TABLE schema(schema_version INTEGER PRIMARY KEY,ros_distro TEXT NOT NULL);
            CREATE TABLE topics(id INTEGER PRIMARY KEY,name TEXT NOT NULL,type TEXT NOT NULL,serialization_format TEXT NOT NULL,offered_qos_profiles TEXT NOT NULL);
            CREATE TABLE messages(id INTEGER PRIMARY KEY,topic_id INTEGER NOT NULL,timestamp INTEGER NOT NULL, data BLOB NOT NULL);
        """)
        d.execute("INSERT INTO schema VALUES (3, 'humble')")
        for row in s.execute('SELECT id, name, type, serialization_format, offered_qos_profiles FROM topics'):
            d.execute('INSERT INTO topics VALUES (?,?,?,?,?)', row)
    else:
        for (sql,) in s.execute("SELECT sql FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'"):
            d.execute(sql)
        for (name,) in s.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT IN ('messages') AND name NOT LIKE 'sqlite_%'"):
            rows = s.execute(f'SELECT * FROM "{name}"').fetchall()
            if rows:
                d.executemany(f'INSERT INTO "{name}" VALUES ({",".join("?" * len(rows[0]))})', rows)
    d.executemany('INSERT INTO messages VALUES (?,?,?,?)', s.execute('SELECT id, topic_id, timestamp, data FROM messages ORDER BY id'))
    d.commit()
    d.close()
    s.close()
    data = open(out, 'rb').read()
    shutil.rmtree(tmp, ignore_errors=True)
    return data


def main():
    r1, r2 = stores()
    msgs = {}
    for name, typ in [('mixed', 'test_msgs/msg/Mixed'), ('imu', 'sensor_msgs/msg/Imu'), ('string', 'std_msgs/msg/String')]:
        m1 = mixed(r1) if name == 'mixed' else imu(r1, T0, True, 3) if name == 'imu' else stringmsg(r1, 1)
        m2 = mixed(r2) if name == 'mixed' else imu(r2, T0, False, 3) if name == 'imu' else stringmsg(r2, 1)
        msgs[name] = {
            'type': typ.replace('/msg/', '/'),
            'def1': r1.generate_msgdef(typ, ros_version=1)[0],
            'def2': r2.generate_msgdef(typ, ros_version=2)[0],
            'ros1': b64(r1.serialize_ros1(m1, typ)),
            'cdrLE': b64(r2.serialize_cdr(m2, typ)),
            'cdrBE': b64(r2.serialize_cdr(m2, typ, little_endian=False)),
            'value1': plain(m1),
            'value2': plain(m2),
        }
    text = (b'ROS log preview lz4 test ' * 40) + bytes(range(256)) + b'tail'
    files = {
        'bag': b64(bag1(r1)),
        'bagBz2': b64(bag1(r1, Bag1Writer.CompressionFormat.BZ2)),
        'bagLz4': b64(bag1(r1, Bag1Writer.CompressionFormat.LZ4)),
        'mcapZstd': b64(mcap(r2, False, CompressionType.ZSTD)),
        'mcapLz4Ros1': b64(mcap(r1, True, CompressionType.LZ4)),
        'mcapNoSummary': b64(mcap(r2, False, CompressionType.ZSTD, summary=False)),
        'db3': b64(db3(r2)),
        'db3Humble': b64(db3(r2, humble=True)),
        'lz4Text': b64(text),
        'lz4Frame': b64(lz4.frame.compress(text)),
        'lz4FrameLinked': b64(lz4.frame.compress(text * 3, block_size=lz4.frame.BLOCKSIZE_MAX64KB, block_linked=True, content_checksum=True)),
        'lz4FrameStored': b64(lz4.frame.compress(os.urandom(0) + bytes((i * 131 + 7) & 255 for i in range(300)), compression_level=0)),
        'lz4Block': b64(lz4.block.compress(text, store_size=False)),
        'bz2Text': b64(_bz2.compress(text)),
    }
    files['bagUnindexed'] = b64(unindexed(base64.b64decode(files['bagLz4'])))
    expect = {'counts': {'/imu': 6, '/chatter': 3, '/blob': 2}, 't0': T0 / 1e9, 'lz4Stored': list((i * 131 + 7) & 255 for i in range(300))[:8]}
    lines = [
        '// Generated by tools/ros/make-ros-testdata.py (rosbags, mcap, sqlite3, lz4, bz2, zstandard). Do not edit by hand.',
        f'export const MSGS = {json.dumps(msgs, ensure_ascii=False)} as const',
        f'export const FILES: Record<string, string> = {json.dumps(files)}',
        f'export const EXPECT = {json.dumps(expect)}',
    ]
    open(OUT, 'w', encoding='utf-8', newline='\n').write('\n'.join(lines) + '\n')
    print(f'{os.path.getsize(OUT)} bytes → {OUT}')


if __name__ == '__main__':
    main()
