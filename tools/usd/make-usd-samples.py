"""OpenUSD samples for the USD preview (plugin/editor/renderers/usd.ts), all synthetic.

Writes into samples/ (top level, opened by the harness):
  sample.usda          a small articulated arm (Z-up, metres): base, two links and a gripper made of
                       Cylinder/Cube/Mesh/Sphere prims, revolute and prismatic joints with limits and drives,
                       ArticulationRootAPI, rigid bodies, colliders, a physics scene, coloured materials
  sample.usdc          a four-wheeled rover as a binary crate (Z-up, centimetres), a colour variant set,
                       continuous wheel joints with velocity drives, a mesh chassis with normals
  sample.usdz          a textured crate (USDZ: a usdc root layer plus a PNG texture), Y-up
  sample-scene.usd     a binary .usd stage that sublayers usd/lights.usda, references usd/part.usda twice
                       and has a payload that is not shipped (usd/missing_fixture.usd) to show the note
  usd/part.usda        the referenced part, usd/lights.usda the sublayer
  broken.usdc          a crate whose table of contents points past the end
  broken.usda          a text layer that stops in the middle of a prim

Generator: Pixar's usd-core from PyPI (Modified Apache 2.0, only used here, never shipped). Run with a Python
that has usd-core installed, for example:

  py -3.13 -m venv .orca/usd-venv && .orca/usd-venv/Scripts/python -m pip install usd-core==26.11
  .orca/usd-venv/Scripts/python tools/usd/make-usd-samples.py

Samples written with usd-core 26.11 (Usd.GetVersion() == (0, 26, 11)).
"""
import math
import os
import struct
import zlib

from pxr import Gf, Kind, Sdf, Usd, UsdGeom, UsdPhysics, UsdShade, UsdUtils, Vt

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
OUT = os.path.join(ROOT, 'samples')
SUB = os.path.join(OUT, 'usd')
os.makedirs(SUB, exist_ok=True)
DOC = 'Synthetic sample written by tools/usd/make-usd-samples.py for the File Preview plugin.'


def material(stage, path, rgb, roughness=0.5, metallic=0.0):
    mat = UsdShade.Material.Define(stage, path)
    sh = UsdShade.Shader.Define(stage, path + '/PreviewSurface')
    sh.CreateIdAttr('UsdPreviewSurface')
    sh.CreateInput('diffuseColor', Sdf.ValueTypeNames.Color3f).Set(Gf.Vec3f(*rgb))
    sh.CreateInput('roughness', Sdf.ValueTypeNames.Float).Set(roughness)
    sh.CreateInput('metallic', Sdf.ValueTypeNames.Float).Set(metallic)
    mat.CreateSurfaceOutput().ConnectToSource(sh.ConnectableAPI(), 'surface')
    return mat


def bind(prim, mat):
    UsdShade.MaterialBindingAPI.Apply(prim).Bind(mat)


def collider(prim, approximation=None):
    UsdPhysics.CollisionAPI.Apply(prim)
    if approximation:
        UsdPhysics.MeshCollisionAPI.Apply(prim).CreateApproximationAttr(approximation)


def rigid(prim, mass):
    UsdPhysics.RigidBodyAPI.Apply(prim)
    UsdPhysics.MassAPI.Apply(prim).CreateMassAttr(mass)


def prism_mesh(stage, path, radius, height, sides=6):
    """A closed n-sided prism along Z, base at z=0."""
    pts, counts, idx = [], [], []
    for z in (0.0, height):
        for i in range(sides):
            a = 2 * math.pi * i / sides
            pts.append(Gf.Vec3f(radius * math.cos(a), radius * math.sin(a), z))
    for i in range(sides):
        j = (i + 1) % sides
        counts.append(4)
        idx += [i, j, sides + j, sides + i]
    counts.append(sides)
    idx += list(reversed(range(sides)))
    counts.append(sides)
    idx += [sides + i for i in range(sides)]
    mesh = UsdGeom.Mesh.Define(stage, path)
    mesh.CreatePointsAttr(pts)
    mesh.CreateFaceVertexCountsAttr(counts)
    mesh.CreateFaceVertexIndicesAttr(idx)
    mesh.CreateSubdivisionSchemeAttr('none')
    mesh.CreateExtentAttr([Gf.Vec3f(-radius, -radius, 0), Gf.Vec3f(radius, radius, height)])
    return mesh


def revolute(stage, path, body0, body1, axis, lower, upper, pos0, stiffness, damping, max_force):
    j = UsdPhysics.RevoluteJoint.Define(stage, path)
    j.CreateBody0Rel().SetTargets([body0])
    j.CreateBody1Rel().SetTargets([body1])
    j.CreateAxisAttr(axis)
    if lower is not None:
        j.CreateLowerLimitAttr(lower)
        j.CreateUpperLimitAttr(upper)
    j.CreateLocalPos0Attr(Gf.Vec3f(*pos0))
    j.CreateLocalPos1Attr(Gf.Vec3f(0, 0, 0))
    j.CreateLocalRot0Attr(Gf.Quatf(1, 0, 0, 0))
    j.CreateLocalRot1Attr(Gf.Quatf(1, 0, 0, 0))
    d = UsdPhysics.DriveAPI.Apply(j.GetPrim(), 'angular')
    d.CreateTypeAttr('force')
    d.CreateStiffnessAttr(stiffness)
    d.CreateDampingAttr(damping)
    d.CreateMaxForceAttr(max_force)
    return j


def physics_scene(stage, path, down):
    scene = UsdPhysics.Scene.Define(stage, path)
    scene.CreateGravityDirectionAttr(Gf.Vec3f(*down))
    scene.CreateGravityMagnitudeAttr(9.81)
    return scene


# ----------------------------------------------------------------------------------------------- sample.usda
def arm(path):
    layer = Sdf.Layer.CreateAnonymous('.usda')
    stage = Usd.Stage.Open(layer)
    UsdGeom.SetStageUpAxis(stage, UsdGeom.Tokens.z)
    UsdGeom.SetStageMetersPerUnit(stage, 1.0)
    stage.SetTimeCodesPerSecond(60)
    stage.SetStartTimeCode(0)
    stage.SetEndTimeCode(120)
    layer.documentation = DOC
    layer.customLayerData = {'generator': 'File Preview sample generator', 'sampleKind': 'articulated arm', 'revision': 3}

    robot = UsdGeom.Xform.Define(stage, '/Arm')
    stage.SetDefaultPrim(robot.GetPrim())
    Usd.ModelAPI(robot.GetPrim()).SetKind(Kind.Tokens.component)
    UsdPhysics.ArticulationRootAPI.Apply(robot.GetPrim())
    robot.GetPrim().AddAppliedSchema('PhysxArticulationAPI')
    robot.GetPrim().CreateAttribute('physxArticulation:solverPositionIterationCount', Sdf.ValueTypeNames.Int).Set(32)
    robot.GetPrim().CreateAttribute('physxArticulation:enabledSelfCollisions', Sdf.ValueTypeNames.Bool).Set(False)

    looks = '/Arm/Looks'
    orange = material(stage, looks + '/Orange', (0.95, 0.45, 0.1))
    grey = material(stage, looks + '/Grey', (0.35, 0.37, 0.4), 0.35, 0.6)
    blue = material(stage, looks + '/Blue', (0.15, 0.35, 0.85))
    rubber = UsdShade.Material.Define(stage, looks + '/Rubber')
    pm = UsdPhysics.MaterialAPI.Apply(rubber.GetPrim())
    pm.CreateStaticFrictionAttr(0.9)
    pm.CreateDynamicFrictionAttr(0.8)
    pm.CreateRestitutionAttr(0.1)

    # base: a cylinder 0.2 m wide, 0.1 m tall
    base = UsdGeom.Xform.Define(stage, '/Arm/base_link')
    rigid(base.GetPrim(), 4.0)
    cyl = UsdGeom.Cylinder.Define(stage, '/Arm/base_link/visual')
    cyl.CreateRadiusAttr(0.1)
    cyl.CreateHeightAttr(0.1)
    cyl.CreateAxisAttr('Z')
    cyl.AddTranslateOp().Set(Gf.Vec3d(0, 0, 0.05))
    bind(cyl.GetPrim(), grey)
    collider(cyl.GetPrim())

    # link1: a box 0.06 x 0.06 x 0.4 standing on the base
    l1 = UsdGeom.Xform.Define(stage, '/Arm/link1')
    l1.AddTranslateOp().Set(Gf.Vec3d(0, 0, 0.1))
    rigid(l1.GetPrim(), 1.2)
    box = UsdGeom.Cube.Define(stage, '/Arm/link1/visual')
    box.CreateSizeAttr(1.0)
    box.AddTranslateOp().Set(Gf.Vec3d(0, 0, 0.2))
    box.AddScaleOp().Set(Gf.Vec3f(0.06, 0.06, 0.4))
    bind(box.GetPrim(), orange)
    collider(box.GetPrim())
    UsdShade.MaterialBindingAPI(box.GetPrim()).Bind(rubber, UsdShade.Tokens.weakerThanDescendants, 'physics')

    # link2: a hexagonal prism mesh, tilted 30 degrees about Y
    l2 = UsdGeom.Xform.Define(stage, '/Arm/link2')
    l2.AddTranslateOp().Set(Gf.Vec3d(0, 0, 0.5))
    l2.AddRotateXYZOp().Set(Gf.Vec3f(0, 30, 0))
    rigid(l2.GetPrim(), 0.8)
    mesh = prism_mesh(stage, '/Arm/link2/visual', 0.035, 0.3)
    bind(mesh.GetPrim(), blue)
    collider(mesh.GetPrim(), 'convexHull')

    # gripper: a sphere at the end of link2
    gr = UsdGeom.Xform.Define(stage, '/Arm/gripper')
    gr.AddTranslateOp().Set(Gf.Vec3d(0.15, 0, 0.76))
    rigid(gr.GetPrim(), 0.2)
    sph = UsdGeom.Sphere.Define(stage, '/Arm/gripper/visual')
    sph.CreateRadiusAttr(0.045)
    bind(sph.GetPrim(), grey)
    collider(sph.GetPrim())

    joints = '/Arm/joints'
    UsdGeom.Scope.Define(stage, joints)
    fixed = UsdPhysics.FixedJoint.Define(stage, joints + '/root_joint')
    fixed.CreateBody1Rel().SetTargets(['/Arm/base_link'])
    revolute(stage, joints + '/shoulder', '/Arm/base_link', '/Arm/link1', 'Z', -170.0, 170.0, (0, 0, 0.1), 1000.0, 50.0, 200.0)
    elbow = revolute(stage, joints + '/elbow', '/Arm/link1', '/Arm/link2', 'Y', -90.0, 120.0, (0, 0, 0.4), 800.0, 40.0, 120.0)
    elbow.GetPrim().AddAppliedSchema('PhysxJointAPI')
    elbow.GetPrim().CreateAttribute('physxJoint:maxJointVelocity', Sdf.ValueTypeNames.Float).Set(180.0)
    UsdPhysics.DriveAPI(elbow.GetPrim(), 'angular').CreateTargetPositionAttr(45.0)
    slide = UsdPhysics.PrismaticJoint.Define(stage, joints + '/gripper_slide')
    slide.CreateBody0Rel().SetTargets(['/Arm/link2'])
    slide.CreateBody1Rel().SetTargets(['/Arm/gripper'])
    slide.CreateAxisAttr('X')
    slide.CreateLowerLimitAttr(0.0)
    slide.CreateUpperLimitAttr(0.05)
    d = UsdPhysics.DriveAPI.Apply(slide.GetPrim(), 'linear')
    d.CreateStiffnessAttr(5000.0)
    d.CreateDampingAttr(100.0)
    d.CreateMaxForceAttr(40.0)

    physics_scene(stage, '/physicsScene', (0, 0, -1))
    UsdGeom.Xform.Define(stage, '/Environment')
    ground = UsdGeom.Mesh.Define(stage, '/Environment/ground')
    ground.CreatePointsAttr([Gf.Vec3f(-0.6, -0.6, 0), Gf.Vec3f(0.6, -0.6, 0), Gf.Vec3f(0.6, 0.6, 0), Gf.Vec3f(-0.6, 0.6, 0)])
    ground.CreateFaceVertexCountsAttr([4])
    ground.CreateFaceVertexIndicesAttr([0, 1, 2, 3])
    ground.CreateDisplayColorAttr([Gf.Vec3f(0.55, 0.6, 0.55)])
    collider(ground.GetPrim())
    layer.Export(path)


# ----------------------------------------------------------------------------------------------- sample.usdc
def rover(path):
    layer = Sdf.Layer.CreateAnonymous('.usda')
    stage = Usd.Stage.Open(layer)
    UsdGeom.SetStageUpAxis(stage, UsdGeom.Tokens.z)
    UsdGeom.SetStageMetersPerUnit(stage, 0.01)
    layer.documentation = DOC
    layer.customLayerData = {'generator': 'File Preview sample generator', 'sampleKind': 'wheeled rover'}

    root = UsdGeom.Xform.Define(stage, '/Rover')
    stage.SetDefaultPrim(root.GetPrim())
    UsdPhysics.ArticulationRootAPI.Apply(root.GetPrim())
    looks = '/Rover/Looks'
    paint = {'yellow': (0.95, 0.75, 0.1), 'green': (0.2, 0.65, 0.3)}
    tyre = material(stage, looks + '/Tyre', (0.08, 0.08, 0.09), 0.9)

    chassis = UsdGeom.Xform.Define(stage, '/Rover/chassis')
    chassis.AddTranslateOp().Set(Gf.Vec3d(0, 0, 12))
    rigid(chassis.GetPrim(), 12.0)
    # a bevelled box body as a mesh with face normals (60 x 36 x 14 cm)
    hx, hy, hz, b = 30.0, 18.0, 7.0, 4.0
    pts = []
    for z in (-hz, hz):
        for (x, y) in ((-hx + b, -hy), (hx - b, -hy), (hx, -hy + b), (hx, hy - b), (hx - b, hy), (-hx + b, hy), (-hx, hy - b), (-hx, -hy + b)):
            pts.append(Gf.Vec3f(x, y, z))
    counts, idx = [], []
    for i in range(8):
        j = (i + 1) % 8
        counts.append(4)
        idx += [i, j, 8 + j, 8 + i]
    counts += [8, 8]
    idx += list(reversed(range(8))) + [8 + i for i in range(8)]
    body = UsdGeom.Mesh.Define(stage, '/Rover/chassis/body')
    body.CreatePointsAttr(pts)
    body.CreateFaceVertexCountsAttr(counts)
    body.CreateFaceVertexIndicesAttr(idx)
    body.CreateSubdivisionSchemeAttr('none')
    collider(body.GetPrim(), 'convexHull')
    # colour variant set on the chassis
    vset = chassis.GetPrim().GetVariantSets().AddVariantSet('paint')
    for name, rgb in paint.items():
        vset.AddVariant(name)
        vset.SetVariantSelection(name)
        with vset.GetVariantEditContext():
            m = material(stage, looks + '/Paint_' + name, rgb, 0.4, 0.2)
            bind(body.GetPrim(), m)
    vset.SetVariantSelection('yellow')
    mast = UsdGeom.Cylinder.Define(stage, '/Rover/chassis/mast')
    mast.CreateRadiusAttr(1.5)
    mast.CreateHeightAttr(30)
    mast.CreateAxisAttr('Z')
    mast.AddTranslateOp().Set(Gf.Vec3d(18, 0, 22))
    mast.CreateDisplayColorAttr([Gf.Vec3f(0.3, 0.3, 0.32)])
    cam = UsdGeom.Cube.Define(stage, '/Rover/chassis/camera_head')
    cam.CreateSizeAttr(8)
    cam.AddTranslateOp().Set(Gf.Vec3d(18, 0, 40))
    cam.CreateDisplayColorAttr([Gf.Vec3f(0.15, 0.15, 0.18)])

    UsdGeom.Scope.Define(stage, '/Rover/joints')
    for i, (x, y) in enumerate(((20, 22), (20, -22), (-20, 22), (-20, -22))):
        name = ('front' if x > 0 else 'rear') + '_' + ('left' if y > 0 else 'right')
        w = UsdGeom.Xform.Define(stage, f'/Rover/wheel_{name}')
        w.AddTranslateOp().Set(Gf.Vec3d(x, y, 9))
        rigid(w.GetPrim(), 1.5)
        c = UsdGeom.Cylinder.Define(stage, f'/Rover/wheel_{name}/tyre')
        c.CreateRadiusAttr(9)
        c.CreateHeightAttr(6)
        c.CreateAxisAttr('Y')
        bind(c.GetPrim(), tyre)
        collider(c.GetPrim())
        j = revolute(stage, f'/Rover/joints/wheel_{name}_joint', '/Rover/chassis', f'/Rover/wheel_{name}', 'Y', None, None, (x, y, -3), 0.0, 1500.0, 500.0)
        UsdPhysics.DriveAPI(j.GetPrim(), 'angular').CreateTargetVelocityAttr(90.0)
    physics_scene(stage, '/physicsScene', (0, 0, -1))
    layer.Export(path)


# ----------------------------------------------------------------------------------------------- sample.usdz
def png(width, height, pixel):
    raw = b''.join(b'\x00' + b''.join(bytes(pixel(x, y)) for x in range(width)) for y in range(height))

    def chunk(tag, data):
        return struct.pack('>I', len(data)) + tag + data + struct.pack('>I', zlib.crc32(tag + data) & 0xFFFFFFFF)

    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', width, height, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b'')


def fixed_zip_times(path):
    """Same bytes on every run: the zip entry times become 2026-01-01 00:00 (DOS format)."""
    import zipfile
    with open(path, 'rb') as f:
        data = bytearray(f.read())
    when = struct.pack('<HH', 0, ((2026 - 1980) << 9) | (1 << 5) | 1)
    with zipfile.ZipFile(path) as z:
        infos = z.infolist()
    for info in infos:
        data[info.header_offset + 10:info.header_offset + 14] = when
    at = 0
    while True:
        at = data.find(b'PK\x01\x02', at)
        if at < 0:
            break
        data[at + 12:at + 16] = when
        at += 4
    with open(path, 'wb') as f:
        f.write(bytes(data))


def crate(path):
    work = os.path.join(SUB, '_usdz_work')
    os.makedirs(os.path.join(work, 'textures'), exist_ok=True)

    def plank(x, y):
        board = (y // 16) % 2
        grain = ((x * 7 + y * 3) % 23) / 23.0
        base = (176, 124, 72) if board else (156, 106, 60)
        edge = y % 16 in (0, 15) or x % 64 in (0, 63)
        k = 0.55 if edge else 0.9 + 0.1 * grain
        return tuple(int(c * k) for c in base)

    with open(os.path.join(work, 'textures', 'planks.png'), 'wb') as f:
        f.write(png(64, 64, plank))
    root = os.path.join(work, 'crate.usdc')
    layer = Sdf.Layer.CreateNew(root)
    stage = Usd.Stage.Open(layer)
    UsdGeom.SetStageUpAxis(stage, UsdGeom.Tokens.y)
    UsdGeom.SetStageMetersPerUnit(stage, 1.0)
    layer.documentation = DOC
    xf = UsdGeom.Xform.Define(stage, '/Crate')
    stage.SetDefaultPrim(xf.GetPrim())
    s = 0.25
    faces = [  # (normal axis, sign) → four corners
        ((0, 0, 1), [(-s, -s, s), (s, -s, s), (s, s, s), (-s, s, s)]),
        ((0, 0, -1), [(s, -s, -s), (-s, -s, -s), (-s, s, -s), (s, s, -s)]),
        ((1, 0, 0), [(s, -s, s), (s, -s, -s), (s, s, -s), (s, s, s)]),
        ((-1, 0, 0), [(-s, -s, -s), (-s, -s, s), (-s, s, s), (-s, s, -s)]),
        ((0, 1, 0), [(-s, s, s), (s, s, s), (s, s, -s), (-s, s, -s)]),
        ((0, -1, 0), [(-s, -s, -s), (s, -s, -s), (s, -s, s), (-s, -s, s)]),
    ]
    pts, nrm, uv = [], [], []
    for n, quad in faces:
        for p in quad:
            pts.append(Gf.Vec3f(*p))
            nrm.append(Gf.Vec3f(*n))
        uv += [Gf.Vec2f(0, 0), Gf.Vec2f(1, 0), Gf.Vec2f(1, 1), Gf.Vec2f(0, 1)]
    mesh = UsdGeom.Mesh.Define(stage, '/Crate/box')
    mesh.CreatePointsAttr(pts)
    mesh.CreateFaceVertexCountsAttr([4] * 6)
    mesh.CreateFaceVertexIndicesAttr(list(range(24)))
    mesh.CreateNormalsAttr(nrm)
    mesh.SetNormalsInterpolation('vertex')
    mesh.CreateSubdivisionSchemeAttr('none')
    st = UsdGeom.PrimvarsAPI(mesh).CreatePrimvar('st', Sdf.ValueTypeNames.TexCoord2fArray, UsdGeom.Tokens.vertex)
    st.Set(uv)
    mat = UsdShade.Material.Define(stage, '/Crate/Looks/Wood')
    pbr = UsdShade.Shader.Define(stage, '/Crate/Looks/Wood/PreviewSurface')
    pbr.CreateIdAttr('UsdPreviewSurface')
    pbr.CreateInput('roughness', Sdf.ValueTypeNames.Float).Set(0.8)
    reader = UsdShade.Shader.Define(stage, '/Crate/Looks/Wood/stReader')
    reader.CreateIdAttr('UsdPrimvarReader_float2')
    reader.CreateInput('varname', Sdf.ValueTypeNames.Token).Set('st')
    tex = UsdShade.Shader.Define(stage, '/Crate/Looks/Wood/diffuseTexture')
    tex.CreateIdAttr('UsdUVTexture')
    tex.CreateInput('file', Sdf.ValueTypeNames.Asset).Set('textures/planks.png')
    tex.CreateInput('st', Sdf.ValueTypeNames.Float2).ConnectToSource(reader.ConnectableAPI(), 'result')
    tex.CreateInput('sourceColorSpace', Sdf.ValueTypeNames.Token).Set('sRGB')
    tex.CreateOutput('rgb', Sdf.ValueTypeNames.Float3)
    pbr.CreateInput('diffuseColor', Sdf.ValueTypeNames.Color3f).ConnectToSource(tex.ConnectableAPI(), 'rgb')
    mat.CreateSurfaceOutput().ConnectToSource(pbr.ConnectableAPI(), 'surface')
    bind(mesh.GetPrim(), mat)
    rigid(xf.GetPrim(), 6.0)
    collider(mesh.GetPrim())
    layer.Save()
    if os.path.exists(path):
        os.remove(path)
    UsdUtils.CreateNewUsdzPackage(Sdf.AssetPath(root), path)
    fixed_zip_times(path)
    for dirpath, dirnames, filenames in os.walk(work, topdown=False):
        for f in filenames:
            os.remove(os.path.join(dirpath, f))
        os.rmdir(dirpath)


# --------------------------------------------------------------------------------- sample-scene.usd + usd/
def scene(path):
    # the referenced part: a bracket mesh (an L profile extruded along Y), metres, Z-up
    part_path = os.path.join(SUB, 'part.usda')
    layer = Sdf.Layer.CreateAnonymous('.usda')
    stage = Usd.Stage.Open(layer)
    UsdGeom.SetStageUpAxis(stage, UsdGeom.Tokens.z)
    UsdGeom.SetStageMetersPerUnit(stage, 1.0)
    layer.documentation = DOC
    part = UsdGeom.Xform.Define(stage, '/Bracket')
    stage.SetDefaultPrim(part.GetPrim())
    profile = [(0, 0), (0.2, 0), (0.2, 0.03), (0.03, 0.03), (0.03, 0.15), (0, 0.15)]
    n = len(profile)
    pts = [Gf.Vec3f(x, y0, z) for y0 in (-0.05, 0.05) for (x, z) in profile]
    counts, idx = [], []
    for i in range(n):
        j = (i + 1) % n
        counts.append(4)
        idx += [i, n + i, n + j, j]  # outward: the profile runs counter-clockwise seen from -Y
    counts += [n, n]
    idx += list(range(n)) + list(reversed([n + i for i in range(n)]))
    mesh = UsdGeom.Mesh.Define(stage, '/Bracket/shape')
    mesh.CreatePointsAttr(pts)
    mesh.CreateFaceVertexCountsAttr(counts)
    mesh.CreateFaceVertexIndicesAttr(idx)
    mesh.CreateSubdivisionSchemeAttr('none')
    mesh.CreateDisplayColorAttr([Gf.Vec3f(0.7, 0.72, 0.75)])
    rigid(part.GetPrim(), 0.4)
    collider(mesh.GetPrim(), 'convexDecomposition')
    layer.Export(part_path)

    lights_path = os.path.join(SUB, 'lights.usda')
    layer = Sdf.Layer.CreateAnonymous('.usda')
    stage = Usd.Stage.Open(layer)
    UsdGeom.SetStageUpAxis(stage, UsdGeom.Tokens.z)
    from pxr import UsdLux
    sun = UsdLux.DistantLight.Define(stage, '/World/Sun')
    sun.CreateIntensityAttr(3000)
    sun.AddRotateXYZOp().Set(Gf.Vec3f(-45, 0, 30))
    table = UsdGeom.Cube.Define(stage, '/World/Table')
    table.CreateSizeAttr(1)
    table.AddTranslateOp().Set(Gf.Vec3d(0, 0, -0.02))
    table.AddScaleOp().Set(Gf.Vec3f(1.2, 0.8, 0.04))
    table.CreateDisplayColorAttr([Gf.Vec3f(0.45, 0.32, 0.22)])
    layer.Export(lights_path)

    layer = Sdf.Layer.CreateAnonymous('.usd')
    layer.subLayerPaths.append('./usd/lights.usda')
    stage = Usd.Stage.Open(layer)
    UsdGeom.SetStageUpAxis(stage, UsdGeom.Tokens.z)
    UsdGeom.SetStageMetersPerUnit(stage, 1.0)
    layer.documentation = DOC
    layer.customLayerData = {'generator': 'File Preview sample generator', 'sampleKind': 'assembly with references'}
    world = UsdGeom.Xform.Define(stage, '/World')
    stage.SetDefaultPrim(world.GetPrim())
    for k, (x, rz) in enumerate(((-0.3, 0), (0.3, 180))):
        p = UsdGeom.Xform.Define(stage, f'/World/bracket_{k + 1}')
        p.GetPrim().GetReferences().AddReference('./usd/part.usda')
        p.AddTranslateOp().Set(Gf.Vec3d(x, 0, 0))
        p.AddRotateZOp().Set(rz)
    fixture = UsdGeom.Xform.Define(stage, '/World/fixture')
    fixture.GetPrim().GetPayloads().AddPayload('./usd/missing_fixture.usd')
    fixture.AddTranslateOp().Set(Gf.Vec3d(0, 0.3, 0))
    j = UsdPhysics.FixedJoint.Define(stage, '/World/bracket_joint')
    j.CreateBody0Rel().SetTargets(['/World/bracket_1'])
    j.CreateBody1Rel().SetTargets(['/World/bracket_2'])
    physics_scene(stage, '/World/physicsScene', (0, 0, -1))
    # a crate (.usd suffix, binary)
    tmp = os.path.join(SUB, '_scene.usdc')
    layer.Export(tmp)
    if os.path.exists(path):
        os.remove(path)
    os.replace(tmp, path)


# ------------------------------------------------------------------------------------------------ broken
def broken():
    with open(os.path.join(OUT, 'sample.usdc'), 'rb') as f:
        data = bytearray(f.read())
    # the table-of-contents offset (bytes 16..24) points far past the end
    data[16:24] = struct.pack('<Q', len(data) * 64)
    with open(os.path.join(OUT, 'broken.usdc'), 'wb') as f:
        f.write(bytes(data[: len(data) // 2]))
    with open(os.path.join(OUT, 'sample.usda'), encoding='utf-8') as f:
        text = f.read()
    cut = text.index('def Xform "link2"')
    with open(os.path.join(OUT, 'broken.usda'), 'w', encoding='utf-8', newline='\n') as f:
        f.write(text[:cut] + 'def Xform "link2" (\n    prepend apiSchemas = ["PhysicsRigidBodyAPI", \n    {\n  float3 xformOp:translate = (0, 0, \n')


if __name__ == '__main__':
    arm(os.path.join(OUT, 'sample.usda'))
    rover(os.path.join(OUT, 'sample.usdc'))
    crate(os.path.join(OUT, 'sample.usdz'))
    scene(os.path.join(OUT, 'sample-scene.usd'))
    broken()
    for name in ('sample.usda', 'sample.usdc', 'sample.usdz', 'sample-scene.usd', 'usd/part.usda', 'usd/lights.usda', 'broken.usdc', 'broken.usda'):
        p = os.path.join(OUT, name)
        print(f'{name:22} {os.path.getsize(p):8d} bytes')
