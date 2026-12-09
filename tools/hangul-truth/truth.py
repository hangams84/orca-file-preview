"""Truth artefacts for the Hangul corpus (samples/hangul-truth), made by the installed Hangul:

  truth/<name>.json     page count of every variant (.hwpx, .hwp, .noseg.hwpx) as Hangul opens it, and the
                        text lines of every page from Hangul's PDF export (text, x, y, size in pt)
  truth/<name>.pdf      Hangul's PDF export (memos printed in the right margin, as Hangul shows them)
  truth/<name>.pN.png   page images from CreatePageImage (no memos), 72 dpi

    python tools/hangul-truth/truth.py [--only name,name]
"""
import argparse
import glob
import json
import os
import shutil
import sys
import tempfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from hangul import hangul, run_limited  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
DIR = os.path.join(ROOT, 'samples', 'hangul-truth')
OUT = os.path.join(DIR, 'truth')
TMP = os.path.join(tempfile.gettempdir(), 'hangul-truth')  # see make-corpus.py: no access prompt there


def save_pdf_without_author(src, dst):
    """Copies Hangul's PDF without its Author (Hangul writes the Windows user name there)."""
    import pymupdf
    with pymupdf.open(src) as d:
        meta = d.metadata
        meta['author'] = ''
        d.set_metadata(meta)
        d.del_xml_metadata()
        d.save(dst, garbage=3, deflate=True)


def pdf_lines(path):
    import pymupdf
    pages = []
    with pymupdf.open(path) as d:
        for p in d:
            lines = []
            for b in p.get_text('dict')['blocks']:
                for ln in b.get('lines', []):
                    t = ''.join(s['text'] for s in ln['spans'])
                    if not t.strip():
                        continue
                    x0, y0, x1, y1 = ln['bbox']
                    lines.append({'text': t, 'x': round(x0, 1), 'y': round(y0, 1), 'w': round(x1 - x0, 1),
                                  'size': round(max(s['size'] for s in ln['spans']), 2)})
            pages.append({'width': round(p.rect.width, 1), 'height': round(p.rect.height, 1), 'lines': lines})
    return pages


def one(name):
    from PIL import Image
    os.makedirs(TMP, exist_ok=True)
    os.makedirs(OUT, exist_ok=True)
    data = {'name': name, 'pages': {}}
    with hangul() as h:
        for ext in ('.hwpx', '.hwp', '.noseg.hwpx'):
            src = os.path.join(DIR, name + ext)
            if not os.path.exists(src):
                continue
            tmp = os.path.join(TMP, 'truth-' + name + ext)
            shutil.copyfile(src, tmp)
            h.new()
            h.open(tmp)
            data['pages'][ext] = h.pages
            if ext == '.hwpx':
                for i in range(h.pages):
                    bmp = os.path.join(TMP, f'{name}.p{i + 1}.bmp')
                    h.page_image(bmp, i, 72)
                    Image.open(bmp).convert('RGB').save(os.path.join(OUT, f'{name}.p{i + 1}.png'), optimize=True)
                pdf = os.path.join(TMP, name + '.pdf')
                h.save(pdf, 'PDF')
                h.new()
                save_pdf_without_author(pdf, os.path.join(OUT, name + '.pdf'))
                data['pdf'] = pdf_lines(pdf)
            h.new()
    with open(os.path.join(OUT, name + '.json'), 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, indent=1)
    print(name, data['pages'], flush=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--only', default='')
    ap.add_argument('--one', action='store_true')
    a = ap.parse_args()
    names = sorted({os.path.basename(f)[:-5] for f in glob.glob(os.path.join(DIR, '*.hwpx')) if not f.endswith('.noseg.hwpx')})
    only = [x for x in a.only.split(',') if x]
    names = [n for n in names if not only or n in only]
    if a.one:
        for n in names:
            one(n)
        return
    bad = [n for n in names if not run_limited([sys.executable, os.path.abspath(__file__), '--only', n, '--one'], 240)]
    if bad:
        raise SystemExit('failed: ' + ', '.join(bad))


if __name__ == '__main__':
    main()
