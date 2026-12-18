"""Large synthetic ROS logs for measuring the ROS bag engine (not committed; write them under a temp
folder or the git-ignored .orca/ folder).

A demo robot drives a circle for SECONDS seconds with
  /imu                 sensor_msgs/Imu          100 Hz
  /camera/image_raw    sensor_msgs/Image         30 Hz, 640 x 480 rgb8 (a moving pattern with noise)
  /points              sensor_msgs/PointCloud2   10 Hz, 20,000 points x y z intensity (float32)
  /odom                nav_msgs/Odometry         50 Hz
written as
  demo_robot.bag              ROS 1 bag v2.0, uncompressed 768 KB chunks with index (rosbags)
  demo_robot_mcap/            rosbag2 bag folder, MCAP storage, metadata.yaml (rosbags)
  demo_robot_db3/             rosbag2 bag folder, SQLite storage, metadata.yaml (rosbags)
  demo_robot.db3.zstd         the .db3 compressed as a whole (rosbag2 "file" compression), with --zstd
75 s make about 2.3 GB per format. Every value is computed here; nothing is recorded.

  py -3.13 -m venv .orca/rosvenv && .orca/rosvenv/Scripts/pip install rosbags numpy zstandard
  .orca/rosvenv/Scripts/python largefile-plugin/tools/make-big-ros-bags.py --out .orca/bigbags [--seconds 75] [--zstd]
"""
import argparse
import math
import os
import shutil
import time

import numpy as np
from rosbags.rosbag1 import Writer as Bag1Writer
from rosbags.rosbag2 import StoragePlugin, Writer as Bag2Writer
from rosbags.typesys import Stores, get_typestore

T0 = 1_704_067_200 * 10**9  # 2024-01-01 00:00:00 UTC
W, H = 640, 480
POINTS = 20000


def frames():
    """A colour pattern and 8 noise tiles: frame k is the pattern moved by k plus a noise tile."""
    y, x = np.mgrid[0:H, 0:W]
    base = np.stack([(x * 255 // W), (y * 255 // H), ((x // 40 + y // 40) % 2) * 160 + 40], axis=-1).astype(np.uint8)
    rng = np.random.default_rng(7)
    noise = [rng.integers(0, 12, size=(H, W, 3), dtype=np.uint8) for _ in range(8)]
    return base, noise


def messages(ts, ros1, seconds):
    """(time_ns, topic, msgtype, message) in time order."""
    T = ts.types
    Time, Header = T['builtin_interfaces/msg/Time'], T['std_msgs/msg/Header']
    V3, Q = T['geometry_msgs/msg/Vector3'], T['geometry_msgs/msg/Quaternion']
    seq = {}

    def header(ns, frame, topic):
        st = Time(sec=ns // 10**9, nanosec=ns % 10**9)
        seq[topic] = seq.get(topic, -1) + 1
        return Header(seq=seq[topic], stamp=st, frame_id=frame) if ros1 else Header(stamp=st, frame_id=frame)

    base, noise = frames()
    cov9, cov36 = np.zeros(9), np.zeros(36)
    ang = np.linspace(0, 2 * math.pi, POINTS, endpoint=False, dtype=np.float32)
    PF = T['sensor_msgs/msg/PointField']
    fields = [PF(name=n, offset=4 * k, datatype=7, count=1) for k, n in enumerate(['x', 'y', 'z', 'intensity'])]
    rates = [('/imu', 100), ('/odom', 50), ('/camera/image_raw', 30), ('/points', 10)]
    events = sorted((T0 + i * 10**9 // hz, topic, i) for topic, hz in rates for i in range(seconds * hz))
    for ns, topic, i in events:
        t = (ns - T0) / 1e9
        yaw = 0.3 * t
        q = Q(x=0.0, y=0.0, z=math.sin(yaw / 2), w=math.cos(yaw / 2))
        if topic == '/imu':
            msg = T['sensor_msgs/msg/Imu'](header=header(ns, 'imu_link', topic), orientation=q, orientation_covariance=cov9,
                                           angular_velocity=V3(x=0.02 * math.sin(t * 7), y=0.01 * math.cos(t * 5), z=0.3),
                                           angular_velocity_covariance=cov9,
                                           linear_acceleration=V3(x=0.3 * math.sin(t * 2.5), y=0.36, z=9.81 + 0.05 * math.sin(t * 11)),
                                           linear_acceleration_covariance=cov9)
            yield ns, topic, 'sensor_msgs/msg/Imu', msg
        elif topic == '/odom':
            P, Pose, PoseC = T['geometry_msgs/msg/Point'], T['geometry_msgs/msg/Pose'], T['geometry_msgs/msg/PoseWithCovariance']
            Tw, TwC = T['geometry_msgs/msg/Twist'], T['geometry_msgs/msg/TwistWithCovariance']
            msg = T['nav_msgs/msg/Odometry'](header=header(ns, 'odom', topic), child_frame_id='base_link',
                                             pose=PoseC(pose=Pose(position=P(x=4 * math.cos(yaw), y=4 * math.sin(yaw), z=0.0), orientation=q), covariance=cov36),
                                             twist=TwC(twist=Tw(linear=V3(x=1.2, y=0.0, z=0.0), angular=V3(x=0.0, y=0.0, z=0.3)), covariance=cov36))
            yield ns, topic, 'nav_msgs/msg/Odometry', msg
        elif topic == '/camera/image_raw':
            img = np.roll(base, i * 4, axis=1) + noise[i % 8]
            msg = T['sensor_msgs/msg/Image'](header=header(ns, 'camera', topic), height=H, width=W, encoding='rgb8', is_bigendian=0, step=W * 3, data=img.reshape(-1))
            yield ns, topic, 'sensor_msgs/msg/Image', msg
        else:
            r = 6 + 0.5 * np.sin(ang * 9 + t)
            pts = np.stack([r * np.cos(ang), r * np.sin(ang), 0.5 * np.sin(ang * 3 + t), (ang * 40) % 100], axis=-1).astype(np.float32)
            msg = T['sensor_msgs/msg/PointCloud2'](header=header(ns, 'lidar', topic), height=1, width=POINTS, fields=fields, is_bigendian=False,
                                                   point_step=16, row_step=16 * POINTS, data=pts.view(np.uint8).reshape(-1), is_dense=True)
            yield ns, topic, 'sensor_msgs/msg/PointCloud2', msg


def write_bag1(out, seconds):
    ts = get_typestore(Stores.ROS1_NOETIC)
    path = os.path.join(out, 'demo_robot.bag')
    if os.path.exists(path):
        os.remove(path)
    w = Bag1Writer(path)
    w.open()
    conns = {}
    for ns, topic, typ, msg in messages(ts, True, seconds):
        if topic not in conns:
            conns[topic] = w.add_connection(topic, typ, typestore=ts, callerid='/demo_robot')
        w.write(conns[topic], ns, ts.serialize_ros1(msg, typ))
    w.close()
    return path


def write_bag2(out, seconds, storage, name):
    ts = get_typestore(Stores.ROS2_HUMBLE)
    path = os.path.join(out, name)
    shutil.rmtree(path, ignore_errors=True)
    w = Bag2Writer(path, version=9, storage_plugin=storage)
    w.open()
    conns = {}
    for ns, topic, typ, msg in messages(ts, False, seconds):
        if topic not in conns:
            conns[topic] = w.add_connection(topic, typ, typestore=ts)
        w.write(conns[topic], ns, ts.serialize_cdr(msg, typ))
    w.close()
    return path


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', required=True)
    ap.add_argument('--seconds', type=int, default=75)
    ap.add_argument('--only', default='bag,mcap,db3')
    ap.add_argument('--zstd', action='store_true')
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    only = a.only.split(',')
    for kind in only:
        t = time.time()
        if kind == 'bag':
            p = write_bag1(a.out, a.seconds)
        elif kind == 'mcap':
            p = write_bag2(a.out, a.seconds, StoragePlugin.MCAP, 'demo_robot_mcap')
        else:
            p = write_bag2(a.out, a.seconds, StoragePlugin.SQLITE3, 'demo_robot_db3')
        size = os.path.getsize(p) if os.path.isfile(p) else sum(os.path.getsize(os.path.join(p, f)) for f in os.listdir(p))
        print(f'{p}: {size / 2**30:.2f} GiB in {time.time() - t:.0f} s', flush=True)
    if a.zstd:
        import zstandard
        src = os.path.join(a.out, 'demo_robot_db3')
        db = [f for f in os.listdir(src) if f.endswith('.db3')][0]
        dst = os.path.join(a.out, 'demo_robot.db3.zstd')
        t = time.time()
        with open(os.path.join(src, db), 'rb') as fi, open(dst, 'wb') as fo:
            zstandard.ZstdCompressor(level=3, threads=-1).copy_stream(fi, fo)
        print(f'{dst}: {os.path.getsize(dst) / 2**30:.2f} GiB in {time.time() - t:.0f} s', flush=True)


if __name__ == '__main__':
    main()
