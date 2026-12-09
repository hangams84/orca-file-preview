# HWP / HWPX formatting against Hangul

Corpus: `samples/hangul-truth` (built by Hangul through its automation object, `tools/hangul-truth/make-corpus.py`).
Each document is compared as `.hwpx` and `.hwp` saved by Hangul with its line layout, and as `.noseg.hwpx`
(saved without line layout, so the viewer breaks every line itself).

- **Pages**: Hangul's page count (`PageCount` after opening the file) against ours.
- **Lines**: share of the lines of Hangul's PDF export that we lay out with the same text on the same page.
- **Text recall**: share of the characters of Hangul's pages found on the same page of ours.
- **Visual F1**: ink of Hangul's page image (`CreatePageImage`, 72 dpi) found in our page view within 1 px, and the reverse
  (mean over pages, and the lowest page). Fonts differ (Hancom fonts are not used by the viewer), so 100% is not expected.

| Document | Pages (Hangul / ours) | Lines | Text recall | Visual F1 (mean / min) |
|---|---|---|---|---|
| `breaks-page.hwpx` | 9 / 9 ✅ | 100.0% | 100.0% | 74.2% / 60.4% |
| `breaks-page.hwp` | 9 / 9 ✅ | 100.0% | 100.0% | 74.2% / 60.4% |
| `breaks-page.noseg.hwpx` | 9 / 9 ✅ | 100.0% | 100.0% | 74.2% / 60.4% |
| `breaks-soft.hwpx` | 2 / 2 ✅ | 100.0% | 100.0% | 88.0% / 85.2% |
| `breaks-soft.hwp` | 2 / 2 ✅ | 100.0% | 100.0% | 88.0% / 85.2% |
| `breaks-soft.noseg.hwpx` | 2 / 2 ✅ | 100.0% | 100.0% | 88.0% / 85.2% |
| `char-format.hwpx` | 1 / 1 ✅ | 73.5% | 98.1% | 76.8% / 76.8% |
| `char-format.hwp` | 1 / 1 ✅ | 73.5% | 98.1% | 76.8% / 76.8% |
| `char-format.noseg.hwpx` | 1 / 1 ✅ | 67.7% | 98.1% | 73.7% / 73.7% |
| `memos-far.hwpx` | 1 / 1 ✅ | 100.0% | 100.0% | 74.4% / 74.4% |
| `memos-far.hwp` | 1 / 1 ✅ | 100.0% | 100.0% | 74.4% / 74.4% |
| `memos-far.noseg.hwpx` | 1 / 1 ✅ | 100.0% | 100.0% | 74.4% / 74.4% |
| `memos.hwpx` | 2 / 2 ✅ | 95.2% | 100.0% | 96.0% / 94.5% |
| `memos.hwp` | 2 / 2 ✅ | 95.2% | 100.0% | 96.0% / 94.5% |
| `memos.noseg.hwpx` | 2 / 2 ✅ | 95.2% | 100.0% | 96.0% / 94.5% |
| `para-format.hwpx` | 2 / 2 ✅ | 93.2% | 100.0% | 85.9% / 82.3% |
| `para-format.hwp` | 2 / 2 ✅ | 93.2% | 100.0% | 85.9% / 82.3% |
| `para-format.noseg.hwpx` | 2 / 2 ✅ | 93.2% | 100.0% | 85.9% / 82.3% |

## Memo balloons against Hangul

Balloon top relative to the first body line, and balloon height (mm on the page): Hangul's PDF export (memo pane) against our page view.

| Document | Page | Memo | Top: Hangul | Top: ours | Difference | Height: Hangul / ours |
|---|---|---|---|---|---|---|
| `memos-far.hwpx` | 1 | 1 | -6.1 mm | -6.1 mm | +0.0 mm | 11.2 / 10.9 mm |
| `memos-far.hwpx` | 1 | 2 | 69.8 mm | 70.7 mm | +0.9 mm | 11.2 / 10.9 mm |
| `memos-far.hwpx` | 1 | 3 | 81.9 mm | 82.6 mm | +0.7 mm | 11.1 / 10.9 mm |
| `memos-far.hwpx` | 1 | 4 | 158.3 mm | 159.2 mm | +0.9 mm | 15.2 / 15.2 mm |
| `memos-far.hwp` | 1 | 1 | -6.1 mm | -6.1 mm | +0.0 mm | 11.2 / 10.9 mm |
| `memos-far.hwp` | 1 | 2 | 69.8 mm | 70.7 mm | +0.9 mm | 11.2 / 10.9 mm |
| `memos-far.hwp` | 1 | 3 | 81.9 mm | 82.6 mm | +0.7 mm | 11.1 / 10.9 mm |
| `memos-far.hwp` | 1 | 4 | 158.3 mm | 159.2 mm | +0.9 mm | 15.2 / 15.2 mm |
| `memos-far.noseg.hwpx` | 1 | 1 | -6.1 mm | -6.1 mm | +0.0 mm | 11.2 / 10.9 mm |
| `memos-far.noseg.hwpx` | 1 | 2 | 69.8 mm | 70.7 mm | +0.9 mm | 11.2 / 10.9 mm |
| `memos-far.noseg.hwpx` | 1 | 3 | 81.9 mm | 82.6 mm | +0.7 mm | 11.1 / 10.9 mm |
| `memos-far.noseg.hwpx` | 1 | 4 | 158.3 mm | 159.2 mm | +0.9 mm | 15.2 / 15.2 mm |
| `memos.hwpx` | 1 | 1 | -6.1 mm | -6.1 mm | -0.0 mm | 11.1 / 10.9 mm |
| `memos.hwpx` | 1 | 2 | 6.1 mm | 5.8 mm | -0.2 mm | 11.1 / 10.9 mm |
| `memos.hwpx` | 1 | 3 | 18.2 mm | 17.8 mm | -0.4 mm | 11.1 / 10.9 mm |
| `memos.hwpx` | 1 | 4 | 30.3 mm | 29.7 mm | -0.5 mm | 44.0 / 39.9 mm |
| `memos.hwpx` | 1 | 5 | 75.2 mm | 70.6 mm | -4.6 mm | 11.1 / 10.9 mm |
| `memos.hwpx` | 2 | 6 | -6.1 mm | -6.1 mm | +0.0 mm | 11.2 / 10.9 mm |
| `memos.hwp` | 1 | 1 | -6.1 mm | -6.1 mm | -0.0 mm | 11.1 / 10.9 mm |
| `memos.hwp` | 1 | 2 | 6.1 mm | 5.8 mm | -0.2 mm | 11.1 / 10.9 mm |
| `memos.hwp` | 1 | 3 | 18.2 mm | 17.8 mm | -0.4 mm | 11.1 / 10.9 mm |
| `memos.hwp` | 1 | 4 | 30.3 mm | 29.7 mm | -0.5 mm | 44.0 / 39.9 mm |
| `memos.hwp` | 1 | 5 | 75.2 mm | 70.6 mm | -4.6 mm | 11.1 / 10.9 mm |
| `memos.hwp` | 2 | 6 | -6.1 mm | -6.1 mm | +0.0 mm | 11.2 / 10.9 mm |
| `memos.noseg.hwpx` | 1 | 1 | -6.1 mm | -6.1 mm | -0.0 mm | 11.1 / 10.9 mm |
| `memos.noseg.hwpx` | 1 | 2 | 6.1 mm | 5.8 mm | -0.2 mm | 11.1 / 10.9 mm |
| `memos.noseg.hwpx` | 1 | 3 | 18.2 mm | 17.8 mm | -0.4 mm | 11.1 / 10.9 mm |
| `memos.noseg.hwpx` | 1 | 4 | 30.3 mm | 29.7 mm | -0.5 mm | 44.0 / 39.9 mm |
| `memos.noseg.hwpx` | 1 | 5 | 75.2 mm | 70.6 mm | -4.6 mm | 11.1 / 10.9 mm |
| `memos.noseg.hwpx` | 2 | 6 | -6.1 mm | -6.1 mm | +0.0 mm | 11.2 / 10.9 mm |

Images: `img/<document>.pN.png` (ours), `img/<name>.pN.hangul.png` (Hangul), `img/<document>.pN.diff.png`,
`img/<document>.memo.pN.png` (ours with memos) and `img/<name>.pdf.pN.png` (Hangul's PDF with memos).
