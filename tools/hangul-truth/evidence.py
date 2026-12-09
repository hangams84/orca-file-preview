"""Report for the Hangul-built corpus, after evidence.mjs.

Per document and variant: Hangul's page count against ours, line match and text recall (compare.mjs),
and a visual difference of each page against Hangul's own page image (truth/<name>.pN.png): ink
pixels of Hangul's page found in ours within 1 px (recall), ours found in Hangul's (precision) and
their F1, with a diff image (red: only Hangul, blue: only ours, black: both). For the memo document,
the balloon tops against Hangul's PDF export (memo pane), relative to the first body line.

    python tools/hangul-truth/evidence.py [--out docs/evidence/hangul-format]
"""
import argparse
import json
from pathlib import Path

from PIL import Image, ImageChops, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
TRUTH = ROOT / 'samples' / 'hangul-truth' / 'truth'
MM = 7200 / 25.4  # HWPUNIT per mm


def ink(img: Image.Image) -> Image.Image:
    """Mask of dark pixels (text, rules), 255 where ink."""
    return img.convert('L').point(lambda v: 255 if v < 170 else 0)


def count(mask: Image.Image) -> int:
    return mask.histogram()[255]


def visual(truth_png: Path, ours_png: Path, diff_png: Path) -> dict:
    t = Image.open(truth_png).convert('RGB')
    o = Image.open(ours_png).convert('RGB').resize(t.size, Image.LANCZOS)
    mt, mo = ink(t), ink(o)
    grow = ImageFilter.MaxFilter(3)
    dt, do = mt.filter(grow), mo.filter(grow)
    hit_t = count(ImageChops.multiply(mt, do))
    hit_o = count(ImageChops.multiply(mo, dt))
    nt, no = count(mt), count(mo)
    recall = hit_t / nt if nt else 1.0
    precision = hit_o / no if no else 1.0
    f1 = 2 * recall * precision / (recall + precision) if recall + precision else 0.0
    # Diff: red where only Hangul has ink, blue where only ours, black where both.
    w, h = t.size
    out = Image.new('RGB', (w, h), (255, 255, 255))
    only_t = ImageChops.subtract(mt, do)
    only_o = ImageChops.subtract(mo, dt)
    both = ImageChops.multiply(mt, do)
    out.paste((220, 40, 40), mask=only_t)
    out.paste((40, 90, 230), mask=only_o)
    out.paste((0, 0, 0), mask=both)
    out.save(diff_png, optimize=True)
    return {'recall': round(recall, 4), 'precision': round(precision, 4), 'f1': round(f1, 4)}


def hangul_memos(pdf: Path, page: int) -> dict | None:
    """Balloon header tops and the first / third body line of Hangul's PDF page (points)."""
    try:
        import pymupdf
    except ImportError:
        import fitz as pymupdf  # older PyMuPDF
    doc = pymupdf.open(pdf)
    if page >= len(doc):
        return None
    pg = doc[page]
    width = pg.rect.width
    heads, body = [], []
    # Balloons: the filled boxes of the memo pane.
    boxes = sorted((d['rect'].y0, d['rect'].height) for d in pg.get_drawings() if d.get('fill') and d['rect'].x0 > width * 0.6 and d['rect'].width > 50)
    for b in pg.get_text('dict')['blocks']:
        for line in b.get('lines', []):
            text = ''.join(s['text'] for s in line['spans']).strip()
            x0, y0 = line['bbox'][0], line['bbox'][1]
            if not text:
                continue
            if x0 > width * 0.72:
                if '담당자' in text:
                    heads.append(y0)
            else:
                body.append((y0, text))
    body.sort()
    return {'heads': sorted(heads), 'body': body, 'boxes': boxes}


def memo_placement(row: dict) -> list:
    pdf = TRUTH / f"{row['name']}.pdf"
    out = []
    for i, ours in enumerate(row.get('balloons') or []):
        h = hangul_memos(pdf, i)
        if not h or len(ours['lines']) < 3 or len(h['body']) < 3:
            continue
        # Scale: the distance between the first and third body lines in both.
        s = (h['body'][2][0] - h['body'][0][0]) / max(1, ours['lines'][2]['top'] - ours['lines'][0]['top'])
        for k, b in enumerate(sorted(ours['balloons'], key=lambda b: b['top'])):
            if k >= len(h['boxes']):
                break
            hangul_off = (h['boxes'][k][0] - h['body'][0][0]) / s
            ours_off = b['box'] - ours['lines'][0]['top']
            anchor = next((x['top'] for x in ours['anchors'] if x['memo'] == b['memo']), None)
            out.append({'page': i + 1, 'memo': b['memo'], 'hangul_mm': round(hangul_off / MM, 1), 'ours_mm': round(ours_off / MM, 1), 'diff_mm': round((ours_off - hangul_off) / MM, 1),
                        'hangul_h_mm': round(h['boxes'][k][1] / s / MM, 1), 'ours_h_mm': round(b['height'] / MM, 1),
                        'anchor_mm': None if anchor is None else round((anchor - ours['lines'][0]['top']) / MM, 1)})
    return out


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', default='docs/evidence/hangul-format')
    a = ap.parse_args()
    out = ROOT / a.out
    img = out / 'img'
    rows = json.loads((out / 'ours.json').read_text(encoding='utf8'))
    report = []
    for r in rows:
        pages = []
        for k, shot in enumerate(r['shots']):
            truth = TRUTH / f"{r['name']}.p{k + 1}.png"
            if not truth.exists():
                continue
            diff = f"{r['name']}{r['variant']}.p{k + 1}.diff.png"
            pages.append({'page': k + 1, 'ours': f'img/{shot}', 'truth': f"img/{r['name']}.p{k + 1}.hangul.png", 'diff': f'img/{diff}', **visual(truth, img / shot, img / diff)})
            dst = img / f"{r['name']}.p{k + 1}.hangul.png"
            if not dst.exists():
                Image.open(truth).save(dst, optimize=True)
        f1 = [p['f1'] for p in pages]
        report.append({
            'document': r['name'] + r['variant'],
            'hangulPages': r['hangulPages'],
            'ourPages': r['ourPages'],
            'pagesMatch': r['hangulPages'] == r['ourPages'],
            'lineMatch': round(r['lineMatch'], 4),
            'textRecall': round(r['textRecall'], 4),
            'visualF1': round(sum(f1) / len(f1), 4) if f1 else None,
            'visualMinF1': min(f1) if f1 else None,
            'pages': pages,
            'memoShots': [f'img/{m}' for m in r.get('memoShots', [])],
            'memoPlacement': memo_placement(r),
            'errors': r.get('errors', []),
        })
    for name in sorted({r['name'] for r in rows}):
        pdf_png = img / f'{name}.pdf.p1.png'
        if 'memo' in name and not pdf_png.exists():
            try:
                import pymupdf
            except ImportError:
                import fitz as pymupdf
            d = pymupdf.open(TRUTH / f'{name}.pdf')
            for i, pg in enumerate(d):
                pg.get_pixmap(dpi=96).save(str(img / f'{name}.pdf.p{i + 1}.png'))
    (out / 'report.json').write_text(json.dumps(report, ensure_ascii=False, indent=1), encoding='utf8')

    pct = lambda v: '–' if v is None else f'{v * 100:.1f}%'
    md = [
        '# HWP / HWPX formatting against Hangul',
        '',
        'Corpus: `samples/hangul-truth` (built by Hangul through its automation object, `tools/hangul-truth/make-corpus.py`).',
        'Each document is compared as `.hwpx` and `.hwp` saved by Hangul with its line layout, and as `.noseg.hwpx`',
        '(saved without line layout, so the viewer breaks every line itself).',
        '',
        '- **Pages**: Hangul\'s page count (`PageCount` after opening the file) against ours.',
        '- **Lines**: share of the lines of Hangul\'s PDF export that we lay out with the same text on the same page.',
        '- **Text recall**: share of the characters of Hangul\'s pages found on the same page of ours.',
        '- **Visual F1**: ink of Hangul\'s page image (`CreatePageImage`, 72 dpi) found in our page view within 1 px, and the reverse',
        '  (mean over pages, and the lowest page). Fonts differ (Hancom fonts are not used by the viewer), so 100% is not expected.',
        '',
        '| Document | Pages (Hangul / ours) | Lines | Text recall | Visual F1 (mean / min) |',
        '|---|---|---|---|---|',
    ]
    for r in report:
        md.append(f"| `{r['document']}` | {r['hangulPages']} / {r['ourPages']} {'✅' if r['pagesMatch'] else '❌'} | {pct(r['lineMatch'])} | {pct(r['textRecall'])} | {pct(r['visualF1'])} / {pct(r['visualMinF1'])} |")
    md += ['', '## Memo balloons against Hangul', '',
           'Balloon top relative to the first body line, and balloon height (mm on the page): Hangul\'s PDF export (memo pane) against our page view.', '',
           '| Document | Page | Memo | Top: Hangul | Top: ours | Difference | Height: Hangul / ours |', '|---|---|---|---|---|---|---|']
    for r in report:
        for m in r['memoPlacement']:
            md.append(f"| `{r['document']}` | {m['page']} | {m['memo']} | {m['hangul_mm']} mm | {m['ours_mm']} mm | {m['diff_mm']:+.1f} mm | {m['hangul_h_mm']} / {m['ours_h_mm']} mm |")
    md += ['', 'Images: `img/<document>.pN.png` (ours), `img/<name>.pN.hangul.png` (Hangul), `img/<document>.pN.diff.png`,',
           '`img/<document>.memo.pN.png` (ours with memos) and `img/<name>.pdf.pN.png` (Hangul\'s PDF with memos).', '']
    (out / 'report.md').write_text('\n'.join(md), encoding='utf8')
    for r in report:
        print(f"{r['document']:26} pages {r['hangulPages']}/{r['ourPages']} lines {pct(r['lineMatch'])} text {pct(r['textRecall'])} visual {pct(r['visualF1'])} / {pct(r['visualMinF1'])}")
    for r in report:
        for m in r['memoPlacement']:
            print(f"  {r['document']} p{m['page']} memo {m['memo']}: anchor {m['anchor_mm']} hangul {m['hangul_mm']} ours {m['ours_mm']} diff {m['diff_mm']:+.1f} mm  height {m['hangul_h_mm']} / {m['ours_h_mm']}")


if __name__ == '__main__':
    main()
