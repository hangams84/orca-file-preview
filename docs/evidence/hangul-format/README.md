# HWP/HWPX formatting, line breaks and memos against Hangul

The truth is Hangul 2024 itself, driven through its automation object (`tools/hangul-truth/`, see `make-corpus.py`
and `truth.py`). Corpus: `samples/hangul-truth/`. Each document is saved as `.hwpx` and `.hwp` with Hangul's line
layout, and as `.noseg.hwpx` without it. Truth for each document: page counts, the PDF export and page images.

- `report.md` / `report.json`: page counts, line match, text recall, visual F1 against Hangul's page images, and
  memo balloon placement against Hangul's PDF. Built by `node tools/hangul-truth/evidence.mjs` then
  `python tools/hangul-truth/evidence.py`. Images are in `img/`.
- `interact/`: `node tools/harness/hangul-interact.mjs`. Switches memos and formatting marks in the page and reading
  views (`results.json` plus screenshots).
- `harness/`: `node tools/harness/run.mjs --dir samples/hangul-truth --profiles desktop-dark,desktop-light,mobile-light,tablet-dark`.
  72/72 pass (`results.md`); selected screenshots.
- `orca/`: the plugin copy dev-loaded in Orca (`file-preview-hwpfmt`), captured with `orca plugin shot --window`
  and cropped to the editor.
- `fidelity-hwp.md` (23/23) and `fidelity-doc.md` (24/28): `node tools/fidelity/run.mjs --only hwp|doc` after the
  change.
