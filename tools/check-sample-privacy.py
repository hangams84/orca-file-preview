"""Checks the files git tracks (and the members of zip-based files) for the author's identity before a
commit: the current Windows user name, and the terms listed one per line in `.orca/privacy-terms.txt`
(git-ignored, so the terms themselves never enter the repository), in UTF-8, UTF-16LE and EUC-KR.
Exit code 1 when something is found.

    python tools/check-sample-privacy.py [--all]   # --all: every tracked file, not only samples/ docs/ tools/
"""
import getpass, io, os, re, subprocess, sys, zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
terms = [getpass.getuser()]
local = os.path.join(ROOT, '.orca', 'privacy-terms.txt')
if os.path.exists(local):
    terms += [t.strip() for t in open(local, encoding='utf-8') if t.strip() and not t.startswith('#')]
terms = [t for t in dict.fromkeys(terms) if len(t) >= 3]

files = subprocess.run(['git', '-C', ROOT, 'ls-files', '-z'], capture_output=True).stdout.decode('utf-8').split('\0')
if '--all' not in sys.argv:
    files = [f for f in files if f.startswith(('samples/', 'docs/', 'tools/'))]
found = []


def scan(name, data):
    for t in terms:
        for enc in ('utf-8', 'utf-16-le', 'cp949'):
            try:
                b = t.encode(enc)
            except UnicodeEncodeError:
                continue
            # ASCII terms count as whole words only (a short acronym inside an identifier such as a TFLite op name is not a hit).
            hit = re.search(rb'(?<![A-Za-z])' + re.escape(b) + rb'(?![A-Za-z])', data) if t.isascii() and enc != 'utf-16-le' else b in data
            if hit:
                found.append(f'{name}: "{t}" ({enc})')
                break


def walk(name, data, depth=0):
    scan(name, data)
    if depth < 2 and data[:2] == b'PK':
        try:
            z = zipfile.ZipFile(io.BytesIO(data))
            for m in z.namelist():
                walk(f'{name}!{m}', z.read(m), depth + 1)
        except Exception:
            pass


for f in files:
    if f:
        try:
            walk(f, open(os.path.join(ROOT, f), 'rb').read())
        except OSError:
            pass
print('\n'.join(found) if found else f'clean: {len(files)} files, {len(terms)} terms')
sys.exit(1 if found else 0)
