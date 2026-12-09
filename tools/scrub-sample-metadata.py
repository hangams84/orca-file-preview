"""Removes the author's identity from generated sample files before they are committed.

Office (Word/PowerPoint COM), CAD exporters and other tools write the Windows user name into document
properties, file headers and paths. This replaces the current user name (and any terms given with --term)
by a placeholder of the same length, so binary layouts stay valid: OLE offsets in .doc/.ppt and the fixed
80-column records of IGES. Zip-based files (.docx .pptx .xlsx .hwpx …) are rewritten member by member, with
the member order and compression kept.

    python tools/scrub-sample-metadata.py samples/foo.doc samples/bar.pptx [--term OLD=NEW ...]
    python tools/check-sample-privacy.py          # then confirm nothing is left
"""
import argparse, getpass, io, os, zipfile


def placeholder(word: str) -> str:
    base = 'example'
    return (base * (len(word) // len(base) + 1))[: len(word)]


def pairs(terms):
    out = []
    user = getpass.getuser()
    if user:
        out.append((user, placeholder(user)))
    for t in terms:
        old, new = t.split('=', 1)
        out.append((old, new))
    return out


def raw(data: bytes, reps) -> bytes:
    for a, b in reps:
        for enc in ('utf-8', 'utf-16-le'):
            x, y = a.encode(enc), b.encode(enc)
            if len(x) != len(y):
                raise SystemExit(f'"{a}" and "{b}" differ in length in {enc}; give a replacement of the same length')
            data = data.replace(x, y)
    return data


def rezip(data: bytes, reps) -> bytes:
    src = zipfile.ZipFile(io.BytesIO(data))
    out = io.BytesIO()
    with zipfile.ZipFile(out, 'w') as dst:
        for info in src.infolist():
            zi = zipfile.ZipInfo(info.filename, date_time=info.date_time)
            zi.compress_type = info.compress_type
            zi.external_attr = info.external_attr
            zi.create_system = info.create_system
            dst.writestr(zi, raw(src.read(info.filename), reps))
    return out.getvalue()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('files', nargs='+')
    ap.add_argument('--term', action='append', default=[], help='OLD=NEW, same length in UTF-8 and UTF-16')
    a = ap.parse_args()
    reps = pairs(a.term)
    for f in a.files:
        data = open(f, 'rb').read()
        new = rezip(data, reps) if data[:2] == b'PK' else raw(data, reps)
        if new != data:
            open(f, 'wb').write(new)
            print('scrubbed', f)


if __name__ == '__main__':
    main()
