"""Hangul's page count for HWP / HWPX files (any folder), as JSON {path: pages}. Files are copied to the temp
folder first (no file-access prompt there).
    python tools/hangul-truth/pagecounts.py <file-or-dir> ... [--out counts.json]
"""
import glob
import json
import os
import shutil
import sys
import tempfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from hangul import hangul, run_limited  # noqa: E402


def main():
    args = [a for a in sys.argv[1:] if a != '--one']
    out = None
    if '--out' in args:
        i = args.index('--out')
        out = args[i + 1]
        del args[i:i + 2]
    files = []
    for a in args:
        if os.path.isdir(a):
            files += sorted(glob.glob(os.path.join(a, '*.hwp')) + glob.glob(os.path.join(a, '*.hwpx')))
        else:
            files.append(a)
    if '--one' not in sys.argv:
        # one process per file with a time limit (a file Hangul asks about would block)
        res = {}
        for f in files:
            j = os.path.join(tempfile.gettempdir(), 'hangul-truth', 'count.json')
            if os.path.exists(j):
                os.remove(j)
            ok = run_limited([sys.executable, os.path.abspath(__file__), f, '--one', '--out', j], 60)
            key = f.replace(os.sep, '/')
            res[key] = json.load(open(j, encoding='utf-8')).popitem()[1] if ok and os.path.exists(j) else 'timeout'
            print(key, res[key], flush=True)
        if out:
            with open(out, 'w', encoding='utf-8') as fh:
                json.dump(res, fh, ensure_ascii=False, indent=1)
        return
    tmp = os.path.join(tempfile.gettempdir(), 'hangul-truth')
    os.makedirs(tmp, exist_ok=True)
    res = {}
    with hangul() as h:
        for f in files:
            t = os.path.join(tmp, 'count-' + os.path.basename(f))
            shutil.copyfile(f, t)
            h.new()
            ok = h.open(t)
            res[f.replace('\\', '/')] = h.pages if ok else None

            h.new()
    if out:
        with open(out, 'w', encoding='utf-8') as fh:
            json.dump(res, fh, ensure_ascii=False, indent=1)


if __name__ == '__main__':
    main()
