"""Large samples for the File Preview Large File Extension (largefile-plugin/), each over Orca's
50 MiB limit. They are written to .orca/largefile-samples/ (git-ignored) and never committed.
The content is neutral: generated text, numbers, shapes and noise.

    python tools/make-largefile-samples.py [--only log,csv,...] [--out DIR]

Needs numpy, Pillow and python-pptx; FreeCAD (freecadcmd) for the STEP sample and ffmpeg for the
video. Paths of those two can be given with FREECADCMD and FFMPEG.
"""
import argparse
import os
import shutil
import struct
import subprocess
import sys
import tempfile
import time
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
MB = 1024 * 1024


def log(msg):
    print(msg, flush=True)


def write_log(path, size=200 * MB):
    words = ['request', 'response', 'cache', 'worker', 'queue', 'session', 'render', 'upload', 'index', 'sync']
    levels = ['INFO', 'INFO', 'INFO', 'DEBUG', 'WARN', 'INFO', 'ERROR']
    rng = np.random.default_rng(1)
    n = 0
    t0 = 1767225600  # 2026-01-01
    with open(path, 'w', encoding='utf-8', newline='\n') as f:
        while f.tell() < size:
            lines = []
            r = rng.integers(0, 10_000, size=(20000, 4))
            for a, b, c, d in r:
                ts = time.strftime('%Y-%m-%dT%H:%M:%S', time.gmtime(t0 + n // 50))
                lines.append(f'{ts}.{n % 1000:03d}Z {levels[a % 7]:5} [{words[b % 10]}-{c % 16}] id={n} took={d % 900}ms {words[(a + b) % 10]} {words[(c + d) % 10]} ok\n')
                n += 1
            f.write(''.join(lines))
    return n


def write_csv(path, size=120 * MB):
    rng = np.random.default_rng(2)
    cities = ['Seoul', 'Busan', 'Incheon', 'Daegu', 'Daejeon', 'Gwangju', 'Ulsan', 'Suwon']
    n = 0
    with open(path, 'w', encoding='utf-8', newline='\n') as f:
        f.write('id,date,city,sensor,temperature,humidity,pressure,note\n')
        while f.tell() < size:
            k = 50000
            t = rng.normal(15, 8, k)
            h = rng.uniform(20, 95, k)
            p = rng.normal(1013, 6, k)
            c = rng.integers(0, len(cities), k)
            s = rng.integers(1, 400, k)
            out = []
            for i in range(k):
                note = '"calibrated, ok"' if (n + i) % 97 == 0 else 'ok'
                out.append(f'{n + i},2026-{1 + (n + i) // 900000 % 12:02d}-{1 + (n + i) // 30000 % 28:02d},{cities[c[i]]},S{s[i]:03d},{t[i]:.2f},{h[i]:.1f},{p[i]:.1f},{note}\n')
            f.write(''.join(out))
            n += k
    return n


def write_stl(path, grid=1100):
    """A heightfield terrain: 2 * grid^2 triangles (about 121 MB for 1100)."""
    x, y = np.meshgrid(np.linspace(0, 100, grid + 1), np.linspace(0, 100, grid + 1))
    z = 6 * np.sin(x / 7) * np.cos(y / 9) + 3 * np.sin((x + y) / 3.1) + np.random.default_rng(3).normal(0, 0.05, x.shape)
    v = np.stack([x, y, z], axis=-1).astype(np.float32)
    a = v[:-1, :-1].reshape(-1, 3)
    b = v[:-1, 1:].reshape(-1, 3)
    c = v[1:, :-1].reshape(-1, 3)
    d = v[1:, 1:].reshape(-1, 3)
    tri = np.concatenate([np.stack([a, b, c], 1), np.stack([b, d, c], 1)])
    n = len(tri)
    rec = np.zeros(n, dtype=[('n', '<f4', 3), ('v', '<f4', (3, 3)), ('attr', '<u2')])
    nrm = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0])
    nrm /= np.linalg.norm(nrm, axis=1, keepdims=True) + 1e-12
    rec['n'] = nrm
    rec['v'] = tri
    with open(path, 'wb') as f:
        f.write(b'terrain sample'.ljust(80, b' '))
        f.write(struct.pack('<I', n))
        rec.tofile(f)
    return n


FREECAD_STEP = r'''
import os, Part, FreeCAD
out = os.environ['LFX_OUT']; n = int(os.environ['LFX_N'])
shapes = []
base = Part.makeBox(8, 8, 4)
base = base.makeFillet(0.8, base.Edges)
hole = Part.makeCylinder(1.5, 10, FreeCAD.Vector(4, 4, -2))
base = base.cut(hole)
for i in range(n):
    for j in range(n):
        s = base.copy()
        s.translate(FreeCAD.Vector(i * 10, j * 10, 0))
        shapes.append(s)
Part.makeCompound(shapes).exportStep(out)
print('done', len(shapes))
'''


def write_step(path, n=64):
    exe = os.environ.get('FREECADCMD') or next((p for p in [r'C:\Program Files\FreeCAD 1.1\bin\freecadcmd.exe', shutil.which('freecadcmd') or ''] if p and os.path.exists(p)), None)
    if not exe:
        log('  skipped: freecadcmd not found (set FREECADCMD)')
        return None
    with tempfile.TemporaryDirectory() as d:
        script = Path(d) / 'make_step.py'
        script.write_text(FREECAD_STEP)
        env = dict(os.environ, LFX_OUT=str(path), LFX_N=str(n))
        subprocess.run([exe, str(script)], env=env, check=True, cwd=d)
    return n * n


def noise_image(w, h, seed):
    rng = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:h, 0:w]
    base = np.stack([(xx * 255 // max(1, w - 1)), (yy * 255 // max(1, h - 1)), ((xx + yy) * 127 // max(1, w + h))], -1).astype(np.int16)
    img = base + rng.integers(-40, 40, (h, w, 3))
    return np.clip(img, 0, 255).astype(np.uint8)


def write_pptx(path, slides=6):
    from io import BytesIO
    from PIL import Image
    from pptx import Presentation
    from pptx.util import Inches, Pt
    prs = Presentation()
    prs.core_properties.author = ''
    prs.core_properties.last_modified_by = ''
    prs.core_properties.title = 'Large images sample'
    for i in range(slides):
        s = prs.slides.add_slide(prs.slide_layouts[5])
        s.shapes.title.text = f'Slide {i + 1}: a 6000 x 4000 photo-like image'
        buf = BytesIO()
        Image.fromarray(noise_image(6000, 4000, 10 + i)).save(buf, 'JPEG', quality=92)
        buf.seek(0)
        s.shapes.add_picture(buf, Inches(0.5), Inches(1.5), width=Inches(9))
        tb = s.shapes.add_textbox(Inches(0.5), Inches(6.8), Inches(9), Inches(0.5))
        tb.text_frame.text = 'Generated sample for the large file extension.'
        tb.text_frame.paragraphs[0].runs[0].font.size = Pt(14)
    prs.save(path)
    return slides


def write_video(path, seconds=300):
    exe = os.environ.get('FFMPEG') or shutil.which('ffmpeg')
    if not exe:
        log('  skipped: ffmpeg not found (set FFMPEG)')
        return None
    subprocess.run([exe, '-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', f'testsrc2=s=1920x1080:r=30:d={seconds}',
                    '-f', 'lavfi', '-i', f'sine=f=440:d={seconds}', '-vf', 'noise=alls=12:allf=t',
                    '-c:v', 'libx264', '-preset', 'veryfast', '-b:v', '4M', '-minrate', '3M', '-maxrate', '5M', '-bufsize', '8M',
                    '-c:a', 'aac', '-b:a', '128k', '-shortest', str(path)], check=True)
    return seconds


def write_image(png, tif, side=15000):
    from PIL import Image
    Image.MAX_IMAGE_PIXELS = None
    rows = []
    rng = np.random.default_rng(5)
    img = np.empty((side, side, 3), np.uint8)
    xs = np.arange(side)
    for y0 in range(0, side, 1000):
        y = np.arange(y0, min(side, y0 + 1000))[:, None]
        r = (128 + 100 * np.sin(xs[None, :] / 300) * np.cos(y / 400)).astype(np.int16)
        g = (xs[None, :] * 255 // side + 0 * y).astype(np.int16)
        b = (y * 255 // side + 0 * xs[None, :]).astype(np.int16)
        blk = np.stack([r, g, b], -1) + rng.integers(-6, 6, (len(y), side, 3))
        img[y0:y0 + len(y)] = np.clip(blk, 0, 255)
    del rows
    im = Image.fromarray(img)
    im.save(png, optimize=False, compress_level=6)
    im.save(tif, compression='tiff_deflate')
    return side


def write_safetensors(path, layers=24, d=2048):
    import json
    rng = np.random.default_rng(6)
    header = {'__metadata__': {'format': 'pt', 'note': 'random sample weights'}}
    names = []
    off = 0
    for i in range(layers):
        for part, shape in [('self_attn.q_proj.weight', (d, d)), ('self_attn.k_proj.weight', (d // 4, d)), ('self_attn.v_proj.weight', (d // 4, d)),
                            ('self_attn.o_proj.weight', (d, d)), ('input_layernorm.weight', (d,))]:
            n = int(np.prod(shape)) * 2
            name = f'model.layers.{i}.{part}'
            header[name] = {'dtype': 'F16', 'shape': list(shape), 'data_offsets': [off, off + n]}
            names.append((name, n))
            off += n
    hb = json.dumps(header).encode()
    hb += b' ' * ((8 - len(hb) % 8) % 8)
    with open(path, 'wb') as f:
        f.write(struct.pack('<Q', len(hb)))
        f.write(hb)
        for _, n in names:
            f.write(rng.integers(0, 255, n, dtype=np.uint8).tobytes())
    return len(names)


def write_gguf(path, layers=16, d=2048):
    rng = np.random.default_rng(7)
    out = bytearray()
    u32 = lambda v: out.extend(struct.pack('<I', v))
    u64 = lambda v: out.extend(struct.pack('<Q', v))
    def s(t):
        b = t.encode()
        u64(len(b))
        out.extend(b)
    kv = [('general.architecture', 8, 'llama'), ('general.name', 8, 'sample-model'), ('general.alignment', 4, 32),
          ('llama.block_count', 4, layers), ('llama.embedding_length', 4, d), ('general.file_type', 4, 7)]
    tensors = []
    for i in range(layers):
        for part, shape in [('attn_q.weight', (d, d)), ('attn_k.weight', (d, d // 4)), ('attn_v.weight', (d, d // 4)), ('attn_output.weight', (d, d)), ('attn_norm.weight', (d,))]:
            tensors.append((f'blk.{i}.{part}', shape, 8 if len(shape) == 2 else 0))
    out.extend(b'GGUF')
    u32(3)
    u64(len(tensors))
    u64(len(kv))
    for k, t, v in kv:
        s(k)
        u32(t)
        s(v) if t == 8 else u32(v)
    offset = 0
    sizes = []
    for name, shape, typ in tensors:
        s(name)
        u32(len(shape))
        for dim in shape:
            u64(dim)
        u32(typ)
        u64(offset)
        n = int(np.prod(shape))
        size = n // 32 * 34 if typ == 8 else n * 4
        sizes.append(size)
        offset += (size + 31) // 32 * 32
    out.extend(b'\0' * ((32 - len(out) % 32) % 32))
    with open(path, 'wb') as f:
        f.write(out)
        for size in sizes:
            f.write(rng.integers(0, 255, size, dtype=np.uint8).tobytes())
            f.write(b'\0' * ((32 - size % 32) % 32))
    return len(tensors)


def write_pdf(path, pages=40):
    from PIL import Image
    imgs = [Image.fromarray(noise_image(2480, 3508, 100 + i)) for i in range(pages)]
    imgs[0].save(path, 'PDF', resolution=300, save_all=True, append_images=imgs[1:], quality=88, title='Large PDF sample', author='')
    return pages


SAMPLES = {
    'log': ('server.log', write_log),
    'csv': ('measurements.csv', write_csv),
    'stl': ('terrain.stl', write_stl),
    'step': ('bracket-grid.step', write_step),
    'pptx': ('large-images.pptx', write_pptx),
    'video': ('test-pattern.mp4', write_video),
    'safetensors': ('sample-model.safetensors', write_safetensors),
    'gguf': ('sample-model.gguf', write_gguf),
    'pdf': ('scanned-pages.pdf', write_pdf),
}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', default=str(ROOT / '.orca' / 'largefile-samples'))
    ap.add_argument('--only', default='')
    a = ap.parse_args()
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    only = set(filter(None, a.only.split(',')))
    for key, (name, fn) in [*SAMPLES.items(), ('image', ('big-image.png', None))]:
        if only and key not in only:
            continue
        t0 = time.time()
        log(f'{key}: {name}')
        if key == 'image':
            write_image(out / 'big-image.png', out / 'big-image.tif')
            files = [out / 'big-image.png', out / 'big-image.tif']
        else:
            r = fn(out / name)
            if r is None:
                continue
            files = [out / name]
        for f in files:
            size = f.stat().st_size
            flag = '' if size > 50 * MB else '   <-- NOT over 50 MB'
            log(f'  {f.name}: {size / MB:.1f} MB in {time.time() - t0:.0f} s{flag}')


if __name__ == '__main__':
    sys.exit(main())
