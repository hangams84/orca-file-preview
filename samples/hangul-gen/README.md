# Generated HWPX reproduction corpus

These files are made by the two scripts in this folder, without Hangul. They are not copies of
anyone's document. Each holds the same short fictitious report:

- a cover table (버전 / 작성일 / 작성자 / 작성 기관);
- a TOC with right-aligned dot-leader tabs;
- outline headings, some with their number typed in the text;
- a caption above a table whose rows wrap;
- tables between paragraphs;
- a floating table with outer margins;
- a table that runs over pages and repeats its header row.

| Script | Files | What it shows |
|---|---|---|
| `gen_pyhwpx.py` (python-hwpx 7.2.0, hwpx_automation 8.1.0) | `pyhwpx-api`, `pyhwpx-linecache`, `pyhwpx-markdown`, `pyhwpx-native-toc` | Files written as an LLM agent or the hwpx-mcp-server tools write them. `pyhwpx-linecache` has a line cache on some paragraphs only. |
| `gen_owpml.mjs` (Node, no dependencies) | `owpml-noseg`, `owpml-placeholder`, `owpml-naive`, `owpml-stale-rows`, `owpml-outline2` | Hand-written OWPML with a missing, placeholder or naive `<hp:linesegarray>`, a stale TOC tab width, template rows that keep their `rowAddr`, and an emptied outline numbering. |

```
node samples/hangul-gen/gen_owpml.mjs
python -m pip install python-hwpx==7.2.0 python-hwpx-automation==8.1.0
python samples/hangul-gen/gen_pyhwpx.py
```

The fixes and the before/after screenshots are in `docs/evidence/hwpx-fix/README.md`.
