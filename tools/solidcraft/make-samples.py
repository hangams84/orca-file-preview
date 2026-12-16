"""SolidCraft sample designs for the preview (samples/sample*.sc, samples/sample-legacy.solidcraft),
built from the command scripts beside this file with SolidCraft's own CLI (solidcraft-cli, from a
SolidCraft release; pass its path or set SOLIDCRAFT_CLI). The designs are our own.

  python tools/solidcraft/make-samples.py [path/to/solidcraft-cli]

Each container is saved with its model cache (the B-rep the preview meshes) and its thumbnail; the
legacy sample is the bracket as plain JSON (no cache), as releases before containers saved it.
Exported STLs and the CLI's own measurements go to .orca/solidcraft-truth/ for comparison."""
import json, os, subprocess, sys, pathlib

ROOT = pathlib.Path(__file__).resolve().parents[2]
HERE = pathlib.Path(__file__).resolve().parent
CLI = sys.argv[1] if len(sys.argv) > 1 else os.environ.get('SOLIDCRAFT_CLI', 'solidcraft-cli')
TRUTH = ROOT / '.orca' / 'solidcraft-truth'
TRUTH.mkdir(parents=True, exist_ok=True)

def build(script, saves):
    s = json.loads((HERE / script).read_text(encoding='utf-8'))
    for path, fmt in saves:
        s['commands'].append({'command': 'file.save', 'params': {'path': str(path), 'format': fmt}})
    tmp = TRUTH / ('run-' + script)
    tmp.write_text(json.dumps(s), encoding='utf-8')
    subprocess.run([CLI, 'run', str(tmp), '--quiet'], check=True)
    subprocess.run([CLI, 'eval', str(saves[0][0]), '--quiet', '--json-out', str(TRUTH / (script + '.measure.json'))], check=True)

build('bracket.json', [(ROOT / 'samples' / 'sample.sc', 'container'), (ROOT / 'samples' / 'sample-legacy.solidcraft', 'json')])
build('knob.json', [(ROOT / 'samples' / 'sample-knob.sc', 'container')])
for f in ['sample.sc', 'sample-knob.sc', 'sample-legacy.solidcraft']:
    print(f, (ROOT / 'samples' / f).stat().st_size)
