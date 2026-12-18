"""Synthetic ROS log samples for the File Preview ROS bag viewer (samples/ros/ and samples/broken.*).

Every message is computed here: a demo robot drives a circle in an 8 m x 6 m room, with an IMU, odometry,
wheel and arm joints, a laser scanner, a small point cloud, a camera (raw RGB, JPEG and H.264 of a moving
test pattern), a depth camera, a map, a planned path, a battery, diagnostics, chat and log lines, markers and tf.
No recorded data, no real robot, organisation, person or place names.

  samples/ros/demo-ros1.bag            ROS1 bag v2.0, uncompressed chunks
  samples/ros/demo-ros1-bz2.bag        ROS1 bag v2.0, bz2 chunks
  samples/ros/demo-ros1-lz4.bag        ROS1 bag v2.0, lz4 chunks
  samples/ros/demo-ros1-unindexed.bag  the lz4 bag cut before its index (as left by a crashed recorder)
  samples/ros/demo-ros2-zstd.mcap      MCAP, ros2msg schemas + CDR, zstd chunks, with a JSON channel and H.264 video
  samples/ros/demo-ros1-lz4.mcap       MCAP, ros1msg schemas + ROS1 serialization, lz4 chunks
  samples/ros/demo-ros2-jazzy.db3      rosbag2 SQLite (schema 4+): message definitions stored in the file
  samples/ros/demo-ros2-humble.db3     rosbag2 SQLite as written by Humble: type names only, no definitions
  samples/ros/demo-ros2-zstd-msg.db3   rosbag2 SQLite with zstd message compression
  samples/ros/demo-ros2-idl.mcap       MCAP whose schemas are ROS 2 IDL (ros2idl, as rosidl_adapter writes it),
                                       plus a topic whose IDL uses a union (shown as bytes with a notice)
  samples/ros/demo-ros2-idl.db3        demo-ros2-zstd-msg.db3 with its message_definitions as ros2idl
  samples/ros/demo-ros2.db3.zstd       demo-ros2-jazzy.db3 zstd-compressed whole (rosbag2 --compression-mode file)
  samples/broken.bag, samples/broken.mcap, samples/broken.db3   damaged files (the preview must explain)
  samples/broken.db3.zstd              a .db3.zstd cut short

Run with a venv that has rosbags, mcap, zstandard, lz4, numpy and Pillow, and ffmpeg (libx264) on PATH:
  py -3.13 -m venv .orca/rosvenv && .orca/rosvenv/Scripts/pip install rosbags mcap zstandard lz4 numpy pillow
  .orca/rosvenv/Scripts/python tools/ros/make-ros-samples.py          every sample
  .orca/rosvenv/Scripts/python tools/ros/make-ros-samples.py idl zstd only the IDL / .db3.zstd samples (from the others)
"""
import io
import math
import os
import re
import shutil
import sqlite3
import struct
import subprocess
import sys
import tempfile

import numpy as np
import zstandard
from PIL import Image, ImageDraw

from mcap.writer import CompressionType, Writer as McapWriter
from rosbags.rosbag1 import Writer as Bag1Writer
from rosbags.rosbag2 import StoragePlugin, Writer as Bag2Writer
from rosbags.rosbag2.enums import CompressionFormat, CompressionMode
from rosbags.interfaces import Nodetype
from rosbags.typesys import Stores, get_types_from_idl, get_types_from_msg, get_typestore

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, 'samples', 'ros')
T0 = 1_704_067_200 * 10**9  # 2024-01-01 00:00:00 UTC
DURATION = 6.0  # seconds

VIDEO_MSG = """builtin_interfaces/Time timestamp
string frame_id
uint8[] data
string format
"""


def stores():
    ros1 = get_typestore(Stores.ROS1_NOETIC)
    ros1.register(get_types_from_msg('geometry_msgs/TransformStamped[] transforms', 'tf2_msgs/msg/TFMessage'))
    ros2 = get_typestore(Stores.ROS2_JAZZY)
    ros2.register(get_types_from_msg(VIDEO_MSG, 'foxglove_msgs/msg/CompressedVideo'))
    return ros1, ros2


# ---------------------------------------------------------------------------------------------
# The scene


def pose_at(t):
    """Circle of radius 2 m around (0, 0), 0.6 rad/s."""
    w = 0.6
    a = w * t - math.pi / 2
    x, y = 2.0 * math.cos(a), 2.0 * math.sin(a)
    yaw = a + math.pi / 2
    return x, y, yaw, 1.2, w  # x, y, yaw, linear speed, angular speed


def pattern(t, w, h):
    """The camera test pattern: hue bands scrolling right, a white disc circling, a frame bar."""
    xs = np.arange(w)[None, :].repeat(h, 0)
    ys = np.arange(h)[:, None].repeat(w, 1)
    phase = (xs / w + t * 0.25) % 1.0
    r = (np.clip(np.abs(phase * 6 - 3) - 1, 0, 1) * 255)
    g = (np.clip(2 - np.abs(phase * 6 - 2), 0, 1) * 255)
    b = (np.clip(2 - np.abs(phase * 6 - 4), 0, 1) * 255)
    img = np.stack([r, g, b], -1)
    img *= (0.55 + 0.45 * ys / h)[..., None]
    cx = w / 2 + w * 0.3 * math.cos(t * 2.0)
    cy = h / 2 + h * 0.3 * math.sin(t * 2.0)
    disc = (xs - cx) ** 2 + (ys - cy) ** 2 < (min(w, h) * 0.12) ** 2
    img[disc] = 255
    bar = int((t / DURATION) * w)
    img[h - max(2, h // 20):, :bar] = [20, 20, 20]
    return img.astype(np.uint8)


def depth_at(t, w, h):
    """Metres: a tilted floor plane with a box moving across."""
    ys = np.arange(h)[:, None].repeat(w, 1)
    xs = np.arange(w)[None, :].repeat(h, 0)
    d = 1.0 + 3.0 * (1 - ys / h)
    bx = (t / DURATION) * w
    box = (np.abs(xs - bx) < w * 0.12) & (np.abs(ys - h * 0.5) < h * 0.2)
    d = np.where(box, 0.8 + 0.1 * math.sin(t), d)
    return d.astype(np.float32)


def scan_at(t, n=360):
    """Ranges from the robot in the room (walls at x=±4, y=±3) with a pillar at (1, 0.5)."""
    x, y, yaw, _, _ = pose_at(t)
    out = []
    for i in range(n):
        a = yaw - math.pi + 2 * math.pi * i / n
        dx, dy = math.cos(a), math.sin(a)
        best = 12.0
        for wall, d, p in ((4 - x, dx, 1), (-4 - x, dx, 1), (3 - y, dy, 1), (-3 - y, dy, 1)):
            if d != 0:
                s = wall / d
                if s > 0:
                    best = min(best, s)
        # pillar radius 0.3
        px, py = 1.0 - x, 0.5 - y
        b = px * dx + py * dy
        c = px * px + py * py - 0.09
        disc = b * b - c
        if disc > 0 and b - math.sqrt(disc) > 0:
            best = min(best, b - math.sqrt(disc))
        out.append(best)
    return np.array(out, dtype=np.float32)


def cloud_at(t, n=1200):
    """A wavy 40 x 30 sheet of points, xyz + intensity (float32 each)."""
    k = np.arange(n)
    u = (k % 40) / 39.0
    v = (k // 40) / 29.0
    x = (u - 0.5) * 4
    y = (v - 0.5) * 3
    z = 0.4 * np.sin(x * 2 + t * 1.5) * np.cos(y * 2)
    inten = (z + 0.4) / 0.8 * 100
    return np.stack([x, y, z, inten], -1).astype(np.float32)


def grid_map(w=100, h=80):
    g = np.zeros((h, w), dtype=np.int8)
    g[0, :] = g[-1, :] = 100
    g[:, 0] = g[:, -1] = 100
    yy, xx = np.mgrid[0:h, 0:w]
    g[(xx - 50) ** 2 + (yy - 35) ** 2 < 9] = 100
    g[60:75, 10:25] = -1  # unknown
    return g


def jpeg(img, w, h):
    buf = io.BytesIO()
    Image.fromarray(img).resize((w, h), Image.NEAREST).save(buf, 'JPEG', quality=70)
    return np.frombuffer(buf.getvalue(), dtype=np.uint8)


def h264_frames(times):
    """H.264 (Annex B, baseline, no B-frames, keyframe every 10 frames): one access unit per time."""
    exe = shutil.which('ffmpeg')
    if not exe:
        return None
    w, h = 160, 120
    raw = b''.join(pattern(t, w, h).tobytes() for t in times)
    cmd = [exe, '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{w}x{h}', '-r', '10', '-i', '-',
           '-c:v', 'libx264', '-profile:v', 'baseline', '-bf', '0', '-g', '10', '-pix_fmt', 'yuv420p',
           '-x264-params', 'slices=1:aud=0', '-fflags', '+bitexact', '-flags', '+bitexact', '-f', 'h264', '-']
    stream = subprocess.run(cmd, input=raw, capture_output=True, check=True).stdout
    # split into NAL units, then access units (a new one at SPS or at a slice when the unit has one)
    starts = []
    i = 0
    while i < len(stream) - 3:
        if stream[i] == 0 and stream[i + 1] == 0 and stream[i + 2] == 1:
            starts.append(i - 1 if i > 0 and stream[i - 1] == 0 else i)
            i += 3
        else:
            i += 1
    nals = [stream[s:e] for s, e in zip(starts, starts[1:] + [len(stream)])]
    units, cur, has_slice = [], b'', False
    for n in nals:
        off = 4 if n[2] == 0 else 3
        typ = n[off] & 0x1F
        if (typ in (7, 9) or (typ in (1, 5) and has_slice)) and cur:
            if has_slice:
                units.append(cur)
                cur, has_slice = b'', False
        if typ == 6:  # SEI (x264 writes its settings there): drop
            continue
        cur += n
        if typ in (1, 5):
            has_slice = True
    if cur:
        units.append(cur)
    return units[: len(times)]


# ---------------------------------------------------------------------------------------------
# Messages: (topic, type, rate or explicit times, builder(t, i))


def build_messages(ts, ros1, video=False, depth16=False):
    """Returns ([(topic, msgtype)], [(time_ns, topic, message)]) for one typestore."""
    T = ts.types
    Time = T['builtin_interfaces/msg/Time']
    Header = T['std_msgs/msg/Header']
    seq = {}

    def stamp(t):
        ns = T0 + int(round(t * 1e9))
        return Time(sec=ns // 10**9, nanosec=ns % 10**9)

    def header(t, frame, topic):
        seq[topic] = seq.get(topic, -1) + 1
        if ros1:
            return Header(seq=seq[topic], stamp=stamp(t), frame_id=frame)
        return Header(stamp=stamp(t), frame_id=frame)

    V3, Q = T['geometry_msgs/msg/Vector3'], T['geometry_msgs/msg/Quaternion']
    Pt, Pose = T['geometry_msgs/msg/Point'], T['geometry_msgs/msg/Pose']

    def quat(yaw):
        return Q(x=0.0, y=0.0, z=math.sin(yaw / 2), w=math.cos(yaw / 2))

    def pose(x, y, yaw):
        return Pose(position=Pt(x=x, y=y, z=0.0), orientation=quat(yaw))

    cov9 = np.zeros(9, dtype=np.float64)
    cov36 = np.zeros(36, dtype=np.float64)

    def imu(t, i):
        _, _, yaw, v, w = pose_at(t)
        return T['sensor_msgs/msg/Imu'](
            header=header(t, 'imu_link', '/imu'), orientation=quat(yaw), orientation_covariance=cov9,
            angular_velocity=V3(x=0.02 * math.sin(t * 7), y=0.01 * math.cos(t * 5), z=w + 0.05 * math.sin(t * 3)),
            angular_velocity_covariance=cov9,
            linear_acceleration=V3(x=0.3 * math.sin(t * 2.5), y=v * w + 0.1 * math.cos(t * 4), z=9.81 + 0.05 * math.sin(t * 11)),
            linear_acceleration_covariance=cov9)

    def odom(t, i):
        x, y, yaw, v, w = pose_at(t)
        Tw, TwC, PoseC = T['geometry_msgs/msg/Twist'], T['geometry_msgs/msg/TwistWithCovariance'], T['geometry_msgs/msg/PoseWithCovariance']
        return T['nav_msgs/msg/Odometry'](
            header=header(t, 'odom', '/odom'), child_frame_id='base_link',
            pose=PoseC(pose=pose(x, y, yaw), covariance=cov36),
            twist=TwC(twist=Tw(linear=V3(x=v, y=0.0, z=0.0), angular=V3(x=0.0, y=0.0, z=w)), covariance=cov36))

    def pose_stamped(t, i):
        x, y, yaw, _, _ = pose_at(t)
        return T['geometry_msgs/msg/PoseStamped'](header=header(t, 'odom', '/pose'), pose=pose(x, y, yaw))

    def joints(t, i):
        return T['sensor_msgs/msg/JointState'](
            header=header(t, 'base_link', '/joint_states'), name=['wheel_left', 'wheel_right', 'arm_joint'],
            position=np.array([t * 6.0 % (2 * math.pi), t * 5.2 % (2 * math.pi), 0.8 * math.sin(t * 1.3)], dtype=np.float64),
            velocity=np.array([6.0, 5.2, 0.8 * 1.3 * math.cos(t * 1.3)], dtype=np.float64),
            effort=np.array([1.5, 1.4, 0.2 * math.sin(t)], dtype=np.float64))

    def cmd_vel(t, i):
        _, _, _, v, w = pose_at(t)
        return T['geometry_msgs/msg/Twist'](linear=V3(x=v, y=0.0, z=0.0), angular=V3(x=0.0, y=0.0, z=w))

    def battery(t, i):
        B = T['sensor_msgs/msg/BatteryState']
        return B(header=header(t, 'base_link', '/battery'), voltage=24.6 - 0.05 * t, temperature=31.0, current=-3.2,
                 charge=8.0 - 0.01 * t, capacity=10.0, design_capacity=10.0, percentage=0.8 - 0.001 * t,
                 power_supply_status=2, power_supply_health=1, power_supply_technology=2, present=True,
                 cell_voltage=np.array([4.1, 4.1, 4.1, 4.1, 4.1, 4.1], dtype=np.float32),
                 cell_temperature=np.array([31.0] * 6, dtype=np.float32), location='rear', serial_number='DEMO-0001')

    def scan(t, i):
        r = scan_at(t)
        return T['sensor_msgs/msg/LaserScan'](
            header=header(t, 'laser', '/scan'), angle_min=-math.pi, angle_max=math.pi - 2 * math.pi / 360,
            angle_increment=2 * math.pi / 360, time_increment=0.0, scan_time=0.1, range_min=0.1, range_max=12.0,
            ranges=r, intensities=(100 / (1 + r)).astype(np.float32))

    PF = T['sensor_msgs/msg/PointField']

    def points(t, i):
        c = cloud_at(t)
        fields = [PF(name=n, offset=o, datatype=7, count=1) for n, o in (('x', 0), ('y', 4), ('z', 8), ('intensity', 12))]
        return T['sensor_msgs/msg/PointCloud2'](
            header=header(t, 'base_link', '/points'), height=1, width=len(c), fields=fields, is_bigendian=False,
            point_step=16, row_step=16 * len(c), data=np.frombuffer(c.tobytes(), dtype=np.uint8), is_dense=True)

    def image(t, i):
        w, h = 96, 72
        px = pattern(t, w, h)
        return T['sensor_msgs/msg/Image'](header=header(t, 'camera', '/camera/image_raw'), height=h, width=w, encoding='rgb8',
                                          is_bigendian=0, step=w * 3, data=px.reshape(-1))

    def compressed(t, i):
        return T['sensor_msgs/msg/CompressedImage'](header=header(t, 'camera', '/camera/image_raw/compressed'), format='jpeg',
                                                    data=jpeg(pattern(t, 160, 120), 160, 120))

    def depth(t, i):
        w, h = 64, 48
        d = depth_at(t, w, h)
        if depth16:
            raw, enc, step = (d * 1000).astype(np.uint16).tobytes(), '16UC1', w * 2
        else:
            raw, enc, step = d.tobytes(), '32FC1', w * 4
        return T['sensor_msgs/msg/Image'](header=header(t, 'camera_depth', '/camera/depth/image_raw'), height=h, width=w, encoding=enc,
                                          is_bigendian=0, step=step, data=np.frombuffer(raw, dtype=np.uint8))

    def occ(t, i):
        g = grid_map()
        MI = T['nav_msgs/msg/MapMetaData']
        info = MI(map_load_time=stamp(t), resolution=0.1, width=g.shape[1], height=g.shape[0], origin=pose(-5.0, -4.0, 0.0))
        return T['nav_msgs/msg/OccupancyGrid'](header=header(t, 'map', '/map'), info=info, data=g.reshape(-1))

    def path(t, i):
        PS = T['geometry_msgs/msg/PoseStamped']
        poses = []
        for k in range(30):
            x, y, yaw, _, _ = pose_at(t + k * 0.2)
            poses.append(PS(header=header(t, 'odom', '/plan/pose'), pose=pose(x, y, yaw)))
        return T['nav_msgs/msg/Path'](header=header(t, 'odom', '/plan'), poses=poses)

    def chatter(t, i):
        return T['std_msgs/msg/String'](data=f'demo_robot status {i}: driving the circle')

    LEVELS = [(1, 10, 'DEBUG'), (2, 20, 'INFO'), (4, 30, 'WARN'), (8, 40, 'ERROR')]
    TEXTS = ['planner: new path (30 poses)', 'driver: wheel speeds ok', 'battery below 80 %', 'camera: frame dropped']

    def log(t, i):
        ros1lvl, ros2lvl, _ = LEVELS[i % 4]
        if ros1:
            return T['rosgraph_msgs/msg/Log'](header=header(t, '', '/rosout'), level=ros1lvl, name='/demo_robot', msg=TEXTS[i % 4],
                                              file='demo_node.cpp', function='tick', line=40 + i, topics=['/odom', '/scan'])
        return T['rcl_interfaces/msg/Log'](stamp=stamp(t), level=ros2lvl, name='demo_robot', msg=TEXTS[i % 4], file='demo_node.cpp',
                                           function='tick', line=40 + i)

    TS, TT, Tr = T['geometry_msgs/msg/TransformStamped'], T['geometry_msgs/msg/Transform'], T['tf2_msgs/msg/TFMessage']

    def tf_one(t, parent, child, x, y, z, yaw, topic):
        return TS(header=header(t, parent, topic), child_frame_id=child, transform=TT(translation=V3(x=x, y=y, z=z), rotation=quat(yaw)))

    def tf(t, i):
        x, y, yaw, _, _ = pose_at(t)
        return Tr(transforms=[tf_one(t, 'map', 'odom', 0.0, 0.0, 0.0, 0.0, '/tf'), tf_one(t, 'odom', 'base_link', x, y, 0.0, yaw, '/tf')])

    def tf_static(t, i):
        return Tr(transforms=[tf_one(t, 'base_link', 'laser', 0.2, 0.0, 0.3, 0.0, '/tf_static'),
                              tf_one(t, 'base_link', 'camera', 0.25, 0.0, 0.4, 0.0, '/tf_static'),
                              tf_one(t, 'camera', 'camera_depth', 0.0, 0.02, 0.0, 0.0, '/tf_static'),
                              tf_one(t, 'base_link', 'imu_link', 0.0, 0.0, 0.1, 0.0, '/tf_static')])

    def diag(t, i):
        DS, KV = T['diagnostic_msgs/msg/DiagnosticStatus'], T['diagnostic_msgs/msg/KeyValue']
        lv = 1 if i % 3 == 2 else 0
        st = [DS(level=0, name='demo_robot: motors', message='ok', hardware_id='motor_board', values=[KV(key='temperature', value=f'{40 + t:.1f}')]),
              DS(level=lv, name='demo_robot: battery', message='low' if lv else 'ok', hardware_id='bms', values=[])]
        return T['diagnostic_msgs/msg/DiagnosticArray'](header=header(t, '', '/diagnostics'), status=st)

    def markers(t, i):
        M = T['visualization_msgs/msg/Marker']
        Col = T['std_msgs/msg/ColorRGBA']
        Dur = T['builtin_interfaces/msg/Duration']
        extra = {} if ros1 else {'texture_resource': '', 'texture': T['sensor_msgs/msg/CompressedImage'](header=header(t, '', '/markers/tex'), format='', data=np.zeros(0, dtype=np.uint8)),
                                'uv_coordinates': [], 'mesh_file': T['visualization_msgs/msg/MeshFile'](filename='', data=np.zeros(0, dtype=np.uint8))}
        m = M(header=header(t, 'map', '/markers'), ns='goals', id=i, type=2, action=0, pose=pose(1.0, 0.5, 0.0),
              scale=V3(x=0.3, y=0.3, z=0.3), color=Col(r=1.0, g=0.5, b=0.0, a=1.0), lifetime=Dur(sec=0, nanosec=0),
              frame_locked=False, points=[], colors=[], text='', mesh_resource='', mesh_use_embedded_materials=False, **extra)
        return T['visualization_msgs/msg/MarkerArray'](markers=[m])

    def video_unit(t, i):
        return None  # filled below

    spec = [
        ('/imu', 'sensor_msgs/msg/Imu', 100, imu),
        ('/odom', 'nav_msgs/msg/Odometry', 20, odom),
        ('/pose', 'geometry_msgs/msg/PoseStamped', 10, pose_stamped),
        ('/joint_states', 'sensor_msgs/msg/JointState', 20, joints),
        ('/cmd_vel', 'geometry_msgs/msg/Twist', 10, cmd_vel),
        ('/battery', 'sensor_msgs/msg/BatteryState', 1, battery),
        ('/scan', 'sensor_msgs/msg/LaserScan', 10, scan),
        ('/points', 'sensor_msgs/msg/PointCloud2', 2, points),
        ('/camera/image_raw', 'sensor_msgs/msg/Image', 10, image),
        ('/camera/image_raw/compressed', 'sensor_msgs/msg/CompressedImage', 10, compressed),
        ('/camera/depth/image_raw', 'sensor_msgs/msg/Image', 5, depth),
        ('/map', 'nav_msgs/msg/OccupancyGrid', [0.0], occ),
        ('/plan', 'nav_msgs/msg/Path', 1, path),
        ('/chatter', 'std_msgs/msg/String', 2, chatter),
        ('/rosout', 'rosgraph_msgs/msg/Log' if ros1 else 'rcl_interfaces/msg/Log', 2, log),
        ('/tf', 'tf2_msgs/msg/TFMessage', 20, tf),
        ('/tf_static', 'tf2_msgs/msg/TFMessage', [0.0], tf_static),
        ('/diagnostics', 'diagnostic_msgs/msg/DiagnosticArray', 1, diag),
        ('/markers', 'visualization_msgs/msg/MarkerArray', 1, markers),
    ]
    topics = []
    msgs = []
    for topic, typ, rate, fn in spec:
        topics.append((topic, typ))
        times = rate if isinstance(rate, list) else [k / rate for k in range(int(DURATION * rate))]
        for i, t in enumerate(times):
            msgs.append((T0 + int(round(t * 1e9)), topic, fn(t, i)))
    if video:
        times = [k / 10 for k in range(int(DURATION * 10))]
        units = h264_frames(times)
        if units:
            topics.append(('/camera/h264', 'foxglove_msgs/msg/CompressedVideo'))
            V = T['foxglove_msgs/msg/CompressedVideo']
            for t, u in zip(times, units):
                msgs.append((T0 + int(round(t * 1e9)), '/camera/h264', V(timestamp=stamp(t), frame_id='camera', data=np.frombuffer(u, dtype=np.uint8), format='h264')))
    msgs.sort(key=lambda m: (m[0], m[1]))
    return topics, msgs


# ---------------------------------------------------------------------------------------------
# Writers


def fresh(path):
    if os.path.isdir(path):
        shutil.rmtree(path)
    elif os.path.exists(path):
        os.remove(path)


def write_bag1(ts, name, fmt=None):
    path = os.path.join(OUT, name)
    fresh(path)
    topics, msgs = build_messages(ts, ros1=True)
    w = Bag1Writer(path)
    w.chunk_threshold = 256 * 1024
    if fmt:
        w.set_compression(fmt)
    w.open()
    conns = {t: w.add_connection(t, typ, typestore=ts, callerid='/demo_robot', latching=1 if t in ('/map', '/tf_static') else None) for t, typ in topics}
    types = dict(topics)
    for stamp, topic, msg in msgs:
        w.write(conns[topic], stamp, ts.serialize_ros1(msg, types[topic]))
    w.close()
    return path


def cut_index(src, name):
    """The bag without its index: data up to index_pos, and index_pos set to 0 in the bag header."""
    data = bytearray(open(src, 'rb').read())
    hlen = struct.unpack_from('<I', data, 13)[0]
    hdr = data[17:17 + hlen]
    k = hdr.find(b'index_pos=')
    pos = struct.unpack_from('<Q', hdr, k + 10)[0]
    struct.pack_into('<Q', data, 17 + k + 10, 0)
    open(os.path.join(OUT, name), 'wb').write(bytes(data[:pos]))


def write_mcap(ts, name, ros1):
    path = os.path.join(OUT, name)
    fresh(path)
    topics, msgs = build_messages(ts, ros1=ros1, video=not ros1)
    with open(path, 'wb') as f:
        w = McapWriter(f, compression=CompressionType.LZ4 if ros1 else CompressionType.ZSTD, chunk_size=256 * 1024)
        w.start(profile='ros1' if ros1 else 'ros2', library='make-ros-samples')
        chans, types = {}, dict(topics)
        for topic, typ in topics:
            msgdef, _ = ts.generate_msgdef(typ, ros_version=1 if ros1 else 2)
            sid = w.register_schema(typ.replace('/msg/', '/') if ros1 else typ, 'ros1msg' if ros1 else 'ros2msg', msgdef.encode())
            chans[topic] = w.register_channel(topic, 'ros1' if ros1 else 'cdr', sid)
        if not ros1:
            schema = b'{"type":"object","properties":{"mode":{"type":"string"},"speed":{"type":"number"},"ok":{"type":"boolean"}}}'
            sid = w.register_schema('demo.Status', 'jsonschema', schema)
            chans['/status'] = w.register_channel('/status', 'json', sid)
            for k in range(int(DURATION * 2)):
                t = k / 2
                msgs.append((T0 + int(t * 1e9), '/status', ('{"mode":"%s","speed":%.2f,"ok":%s}' % ('circle' if k % 4 else 'turn', 1.2 + 0.1 * math.sin(t), 'true' if k % 5 else 'false')).encode()))
            msgs.sort(key=lambda m: (m[0], m[1]))
        seqs = {}
        for stamp, topic, msg in msgs:
            seqs[topic] = seqs.get(topic, 0) + 1
            data = msg if isinstance(msg, bytes) else (ts.serialize_ros1(msg, types[topic]) if ros1 else ts.serialize_cdr(msg, types[topic]))
            w.add_message(chans[topic], log_time=stamp, data=bytes(data), publish_time=stamp, sequence=seqs[topic])
        w.finish()
    return path


def write_db3(ts, name, compress=False, depth16=True):
    tmp = tempfile.mkdtemp(prefix='rosbag2-')
    bag = os.path.join(tmp, 'bag')
    topics, msgs = build_messages(ts, ros1=False, depth16=depth16)
    w = Bag2Writer(bag, version=9, storage_plugin=StoragePlugin.SQLITE3)
    if compress:
        w.set_compression(CompressionMode.MESSAGE, CompressionFormat.ZSTD)
    w.open()
    conns = {t: w.add_connection(t, typ, typestore=ts) for t, typ in topics}
    types = dict(topics)
    for stamp, topic, msg in msgs:
        w.write(conns[topic], stamp, ts.serialize_cdr(msg, types[topic]))
    w.close()
    db = [f for f in os.listdir(bag) if f.endswith('.db3')][0]
    path = os.path.join(OUT, name)
    fresh(path)
    shutil.copyfile(os.path.join(bag, db), path)
    shutil.rmtree(tmp, ignore_errors=True)
    return path


def humble_copy(src, name):
    """Rewrites a rosbag2 SQLite file the way Humble wrote it: schema version 3, topics without
    type_description_hash, no message_definitions and no metadata tables."""
    path = os.path.join(OUT, name)
    fresh(path)
    s = sqlite3.connect(src)
    d = sqlite3.connect(path)
    d.executescript("""
        CREATE TABLE schema(schema_version INTEGER PRIMARY KEY,ros_distro TEXT NOT NULL);
        CREATE TABLE topics(id INTEGER PRIMARY KEY,name TEXT NOT NULL,type TEXT NOT NULL,serialization_format TEXT NOT NULL,offered_qos_profiles TEXT NOT NULL);
        CREATE TABLE messages(id INTEGER PRIMARY KEY,topic_id INTEGER NOT NULL,timestamp INTEGER NOT NULL, data BLOB NOT NULL);
        CREATE INDEX timestamp_idx ON messages (timestamp ASC);
    """)
    d.execute("INSERT INTO schema VALUES (3, 'humble')")
    for row in s.execute('SELECT id, name, type, serialization_format, offered_qos_profiles FROM topics ORDER BY id'):
        d.execute('INSERT INTO topics VALUES (?,?,?,?,?)', row)
    d.executemany('INSERT INTO messages VALUES (?,?,?,?)', s.execute('SELECT id, topic_id, timestamp, data FROM messages ORDER BY id'))
    d.commit()
    d.execute('VACUUM')
    d.close()
    s.close()
    return path


def broken():
    root = os.path.join(ROOT, 'samples')
    good = open(os.path.join(OUT, 'demo-ros1.bag'), 'rb').read()
    # a bag header, then the first record's header length points past the end
    bad = bytearray(good[:4200])
    struct.pack_into('<I', bad, 4117, 0x7FFFFFF0)
    open(os.path.join(root, 'broken.bag'), 'wb').write(bytes(bad))
    mc = open(os.path.join(OUT, 'demo-ros2-zstd.mcap'), 'rb').read()
    # the magic and header, then a chunk record cut short and its length field damaged
    bad = bytearray(mc[:3000])
    open(os.path.join(root, 'broken.mcap'), 'wb').write(bytes(bad[:8]) + b'\x06' + struct.pack('<Q', 1 << 40) + bytes(bad[17:]))
    db = open(os.path.join(OUT, 'demo-ros2-humble.db3'), 'rb').read()
    # the SQLite header survives, every page after the first is zeroed
    page = struct.unpack('>H', db[16:18])[0]
    open(os.path.join(root, 'broken.db3'), 'wb').write(db[:page] + bytes(min(len(db) - page, page * 4)))


# ---------------------------------------------------------------------------------------------
# ROS 2 IDL (the form rosidl_adapter's msg.idl.em writes) and whole-file zstd

IDL_BASE = {'bool': 'boolean', 'byte': 'octet', 'char': 'uint8', 'float32': 'float', 'float64': 'double'}
SEPARATOR = '=' * 80


def idl_scoped(typ):
    return '::'.join(typ.split('/'))


def idl_base(name, bound):
    if name in ('string', 'wstring'):
        return f'{name}<{bound}>' if bound else name
    return IDL_BASE.get(name, name)


def idl_of(ts, typ):
    """One type as rosidl_adapter writes its .idl: includes, typedefs for arrays, <Type>_Constants,
    @verbatim comments, @default where the .msg has one (none here), members separated by blank lines."""
    consts, fields = ts.fielddefs[typ]
    pkg, sub, name = typ.split('/')
    includes, typedefs, members = set(), [], []

    def elem(node):
        kind, desc = node
        if kind == Nodetype.BASE:
            return idl_base(*desc), None
        includes.add(desc)
        return idl_scoped(desc), desc

    for fname, (kind, desc) in fields:
        if kind in (Nodetype.BASE, Nodetype.NAME):
            t, _ = elem((kind, desc))
            members.append(f'{t} {fname};')
        elif kind == Nodetype.ARRAY:
            (inner, n) = desc
            t, ref = elem(inner)
            alias = f"{(ref.replace('/', '__') if ref else t.replace('<', '').replace('>', '').replace(' ', '_'))}__{n}"
            td = f'typedef {t} {alias}[{n}];'
            if td not in typedefs:
                typedefs.append(td)
            members.append(f'{alias} {fname};')
        elif kind == Nodetype.SEQUENCE:
            (inner, bound) = desc
            t, _ = elem(inner)
            members.append(f'sequence<{t}, {bound}> {fname};' if bound else f'sequence<{t}> {fname};')
    lines = ['// generated from rosidl_adapter/resource/msg.idl.em', f'// with input from {typ}.msg', '// generated code does not contain a copyright notice', '']
    lines += [f'#include "{d}.idl"' for d in sorted(includes)]
    lines += ['', f'module {pkg} {{', f'  module {sub} {{']
    if consts:
        lines.append(f'    module {name}_Constants {{')
        for cname, ctype, value in consts:
            if ctype == 'string':
                v = '"' + str(value).replace('\\', '\\\\').replace('"', '\\"') + '"'
            elif ctype == 'bool':
                v = 'TRUE' if value else 'FALSE'
            else:
                v = repr(value)
            lines.append(f'      const {idl_base(ctype, 0)} {cname} = {v};')
        lines.append('    };')
    lines += [f'    {t}' for t in typedefs]
    lines += ['    @verbatim (language="comment", text=', f'      "Synthetic sample definition of {name}." "\\n"', '      "Written for the File Preview ROS samples.")', f'    struct {name} {{']
    for k, m in enumerate(members):
        if k:
            lines.append('')
        lines.append(f'      {m}')
    lines += ['    };', '  };', '};', '']
    return '\n'.join(lines)


def idl_concat(ts, root):
    """The main type's IDL, then every dependency once: a line of "=", "IDL: pkg/msg/Type" and its IDL."""
    order, seen = [], set()

    def walk(t):
        if t in seen:
            return
        seen.add(t)
        order.append(t)
        for _, (kind, desc) in ts.fielddefs[t][1]:
            node = (kind, desc) if kind in (Nodetype.BASE, Nodetype.NAME) else desc[0]
            if node[0] == Nodetype.NAME:
                walk(node[1])

    walk(root)
    out = idl_of(ts, root)
    for t in order[1:]:
        out += f'{SEPARATOR}\nIDL: {t}\n{idl_of(ts, t)}'
    # every section must parse back to the same fields (rosbags' own IDL parser, which skips no #include)
    for t in order:
        parsed = get_types_from_idl(re.sub(r'(?m)^#include .*$', '', idl_of(ts, t)))
        got = [(n, d[0]) for n, d in parsed[t][1]]
        want = [(n, d[0]) for n, d in ts.fielddefs[t][1]]
        assert got == want, (t, got, want)
    return out


TAGGED_IDL = """// a hand-written interface whose union the preview cannot read: shown as bytes, with a notice
module demo_msgs {
  module msg {
    union Reading switch (int32) {
      case 0: double value;
      case 1: string text;
    };
    struct Tagged {
      demo_msgs::msg::Reading reading;
    };
  };
};
"""


def write_mcap_idl(ts, name):
    """MCAP with ros2idl schemas (the concatenated IDL of each type) and CDR messages, zstd chunks."""
    path = os.path.join(OUT, name)
    fresh(path)
    topics, msgs = build_messages(ts, ros1=False)
    with open(path, 'wb') as f:
        w = McapWriter(f, compression=CompressionType.ZSTD, chunk_size=256 * 1024)
        w.start(profile='ros2', library='make-ros-samples')
        chans, types = {}, dict(topics)
        for topic, typ in topics:
            sid = w.register_schema(typ, 'ros2idl', idl_concat(ts, typ).encode())
            chans[topic] = w.register_channel(topic, 'cdr', sid)
        sid = w.register_schema('demo_msgs/msg/Tagged', 'ros2idl', TAGGED_IDL.encode())
        chans['/demo/tagged'] = w.register_channel('/demo/tagged', 'cdr', sid)
        for k in range(6):
            # CDR of the union: discriminator 0, padding, then a float64
            msgs.append((T0 + k * 10**9, '/demo/tagged', b'\x00\x01\x00\x00' + struct.pack('<iI', 0, 0) + struct.pack('<d', 0.5 * k)))
        msgs.sort(key=lambda m: (m[0], m[1]))
        seqs = {}
        for stamp, topic, msg in msgs:
            seqs[topic] = seqs.get(topic, 0) + 1
            data = msg if isinstance(msg, bytes) else ts.serialize_cdr(msg, types[topic])
            w.add_message(chans[topic], log_time=stamp, data=bytes(data), publish_time=stamp, sequence=seqs[topic])
        w.finish()
    return path


def idl_db3(ts, src, name):
    """A copy of a rosbag2 SQLite file whose message_definitions hold ROS 2 IDL (encoding ros2idl)."""
    path = os.path.join(OUT, name)
    fresh(path)
    shutil.copyfile(src, path)
    d = sqlite3.connect(path)
    rows = list(d.execute('SELECT id, topic_type FROM message_definitions'))
    for rid, typ in rows:
        d.execute("UPDATE message_definitions SET encoding = 'ros2idl', encoded_message_definition = ? WHERE id = ?", (idl_concat(ts, typ), rid))
    d.commit()
    d.execute('VACUUM')
    d.close()
    return path


def zstd_file(src, name):
    """rosbag2 file compression: the whole storage file as one zstd frame (with its content size)."""
    path = os.path.join(OUT, name)
    data = open(src, 'rb').read()
    open(path, 'wb').write(zstandard.ZstdCompressor(level=3, write_content_size=True).compress(data))
    return path


def broken_zstd(src):
    """A .db3.zstd cut short (a copy interrupted mid-way)."""
    data = open(src, 'rb').read()
    open(os.path.join(ROOT, 'samples', 'broken.db3.zstd'), 'wb').write(data[: min(len(data) // 3, 20000)])


def make_idl_and_zstd(ros2, which):
    if 'idl' in which:
        write_mcap_idl(ros2, 'demo-ros2-idl.mcap')
        idl_db3(ros2, os.path.join(OUT, 'demo-ros2-zstd-msg.db3'), 'demo-ros2-idl.db3')
    if 'zstd' in which:
        z = zstd_file(os.path.join(OUT, 'demo-ros2-jazzy.db3'), 'demo-ros2.db3.zstd')
        broken_zstd(z)


def main():
    which = set(sys.argv[1:])
    if which:
        _, ros2 = stores()
        make_idl_and_zstd(ros2, which)
        for f in sorted(os.listdir(OUT)):
            print(f'{f:32s} {os.path.getsize(os.path.join(OUT, f)) / 1024:8.0f} KB')
        return
    os.makedirs(OUT, exist_ok=True)
    ros1, ros2 = stores()
    write_bag1(ros1, 'demo-ros1.bag')
    write_bag1(ros1, 'demo-ros1-bz2.bag', Bag1Writer.CompressionFormat.BZ2)
    lz4 = write_bag1(ros1, 'demo-ros1-lz4.bag', Bag1Writer.CompressionFormat.LZ4)
    cut_index(lz4, 'demo-ros1-unindexed.bag')
    write_mcap(ros2, 'demo-ros2-zstd.mcap', ros1=False)
    write_mcap(ros1, 'demo-ros1-lz4.mcap', ros1=True)
    jazzy = write_db3(ros2, 'demo-ros2-jazzy.db3')
    humble_copy(jazzy, 'demo-ros2-humble.db3')
    write_db3(ros2, 'demo-ros2-zstd-msg.db3', compress=True)
    broken()
    make_idl_and_zstd(ros2, {'idl', 'zstd'})
    for f in sorted(os.listdir(OUT)):
        print(f'{f:32s} {os.path.getsize(os.path.join(OUT, f)) / 1024:8.0f} KB')


if __name__ == '__main__':
    sys.exit(main())
