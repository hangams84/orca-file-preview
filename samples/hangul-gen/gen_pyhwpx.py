"""Reproduction corpus for the HWPX page-view fixes, written with python-hwpx (no Hangul needed).

    python -m pip install python-hwpx==7.2.0 python-hwpx-automation==8.1.0
    python samples/hangul-gen/gen_pyhwpx.py

Writes, next to this script:
  pyhwpx-api.hwpx        python-hwpx's document API as an LLM agent uses it: cover table, a TOC typed
                         as text with right dot-leader tabs, outline headings with and without their
                         number typed in the text, a caption + wrapping table, tables between
                         paragraphs, a table running over pages. No line layout cache (Hangul lays
                         it out when it opens the file).
  pyhwpx-linecache.hwpx  the same document after python-hwpx's write_line_caches (experimental):
                         the paragraphs it is sure of get a cache, the others none (a mixed file).
  pyhwpx-markdown.hwpx   the same report through hwpx_automation.from_markdown (the path of the
                         hwpx-mcp-server tools): headings carry their number as text, the outline
                         numbering is emptied, the table header row repeats on each page.
  pyhwpx-native-toc.hwpx python-hwpx's own add_native_toc (a Hangul TOC field with inline tabs).
Contents are fictitious. Fixed seeds keep the outputs stable.
"""
from __future__ import annotations

import os
import warnings

from hwpx import HwpxDocument

HERE = os.path.dirname(os.path.abspath(__file__))

COVER = [("버전", "0.01"), ("작성일", "2026년 12월 8일"), ("작성자", "담당자 A, 담당자 B"), ("작성 기관", "AI 에이전트 전문 기업")]
TOC = [("1. 개요", "2"), ("2. 공개 조작 벤치마크 분석", "2"), ("3. 평가 방법", "3"), ("4. 데이터셋", "4"), ("4.1 데이터셋 구성", "5"), ("4.2 수집 절차", "6"), ("5. 결론", "7")]
BENCH = [
    ("벤치마크", "과제 구성", "평가 지표", "제조 조건 반영"),
    ("RLBench", "100개 과제로 구성되며 시뮬레이션 기반의 다양한 조작 과제와 시연 데이터를 함께 제공한다", "성공률", "낮음"),
    ("ManiSkill", "물리 시뮬레이션 기반의 조립·삽입 과제", "성공률, 소요 시간", "중간"),
    ("FurnitureBench", "실제 가구 조립 과제 8종, 장기 과제와 정밀 삽입을 포함한다", "완료 단계 수", "높음"),
]
BODY = "공개된 로봇 조작 벤치마크를 과제 구성, 평가 지표, 제조 현장 조건의 반영 정도에 따라 비교하고 본 과제의 데이터셋 설계에 필요한 시사점을 정리한다."


def fill(table, rows) -> None:
    for r, row in enumerate(rows):
        for c, v in enumerate(row):
            table.set_cell_text(r, c, v)


def build_api(seed: int = 7) -> HwpxDocument:
    doc = HwpxDocument.new(seed=seed) if "seed" in HwpxDocument.new.__code__.co_varnames else HwpxDocument.new()
    doc.add_paragraph("공개 조작 벤치마크 분석 보고서")
    fill(doc.add_table(len(COVER), 2), COVER)
    doc.add_paragraph("")
    doc.add_paragraph("목차")
    first = len(doc.paragraphs)
    for title, page in TOC:
        doc.add_paragraph(f"{title}\t{page}")
    toc = list(range(first, len(doc.paragraphs)))
    # A right tab at the text edge with a dot leader, as Hangul's own TOC paragraphs have.
    doc.styles.apply_paragraph_format(paragraphs=toc, tab_stops=[{"pos_mm": 170.0, "type": "RIGHT", "leader": "DOT"}])
    p = doc.add_paragraph("")
    p.page_break = False
    h = doc.add_heading("개요", 1)  # number from the outline numbering only
    h.page_break = True
    doc.add_paragraph("본 문서는 공개 조작 벤치마크를 정리한다. " + BODY)
    doc.add_heading("2. 공개 조작 벤치마크 분석", 1)  # number typed in the text as well
    doc.add_paragraph(BODY)
    doc.add_paragraph("<표 1> 공개 조작 벤치마크 비교")
    fill(doc.add_table(len(BENCH), 4), BENCH)
    doc.add_paragraph("표 다음 문단: " + BODY)
    doc.add_heading("평가 방법", 1)
    doc.add_paragraph("표 사이의 문단이다. " + BODY)
    fill(doc.add_table(2, 3), [("항목", "값", "비고"), ("성공률", "82%", "10회 평균")])
    doc.add_paragraph("두 표 사이의 문단.")
    fill(doc.add_table(2, 2), [("구분", "내용"), ("환경", "시뮬레이션")])
    doc.add_paragraph("표 다음 문단.")
    doc.add_heading("4. 데이터셋", 1)
    doc.add_heading("4.1 데이터셋 구성", 2)
    doc.add_paragraph("<표 2> 수집 데이터 목록 (여러 쪽에 걸친 표)")
    rows = [("번호", "과제", "설명")] + [(str(i), f"과제 {i}", "부품을 집어 지그에 삽입한 뒤 체결 상태를 확인한다" if i % 3 == 0 else "집기와 놓기") for i in range(1, 46)]
    fill(doc.add_table(len(rows), 3, treat_as_char=False, page_split="CELL", header_rows=1), rows)
    doc.add_paragraph("긴 표 다음 문단.")
    doc.add_heading("5. 결론", 1)
    doc.add_paragraph(BODY)
    return doc


def main() -> None:
    build_api().save(os.path.join(HERE, "pyhwpx-api.hwpx"))

    doc = build_api()
    from hwpx.layout.line_cache import write_line_caches

    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        report = write_line_caches(doc)
    print("line caches:", getattr(report, "written", report))
    doc.save(os.path.join(HERE, "pyhwpx-linecache.hwpx"))

    from hwpx.tools.toc_author import add_native_toc

    doc = build_api()
    add_native_toc(doc, at_index=3, dirty=False)
    doc.save(os.path.join(HERE, "pyhwpx-native-toc.hwpx"))

    from hwpx_automation.markdown import from_markdown

    md = ["# 공개 조작 벤치마크 분석 보고서", "", "| 항목 | 내용 |", "|---|---|"]
    md += [f"| {a} | {b} |" for a, b in COVER]
    md += ["", "## 1. 개요", "", "본 문서는 공개 조작 벤치마크를 정리한다. " + BODY, "", "## 2. 공개 조작 벤치마크 분석", "", BODY, "", "<표 1> 공개 조작 벤치마크 비교", ""]
    md += ["| " + " | ".join(BENCH[0]) + " |", "|---|---|---|---|"] + ["| " + " | ".join(r) + " |" for r in BENCH[1:]]
    md += ["", "표 다음 문단: " + BODY, "", "### 4.1 데이터셋 구성", "", "| 번호 | 과제 | 설명 |", "|---|---|---|"]
    md += [f"| {i} | 과제 {i} | {'부품을 집어 지그에 삽입한 뒤 체결 상태를 확인한다' if i % 3 == 0 else '집기와 놓기'} |" for i in range(1, 46)]
    md += ["", "긴 표 다음 문단."]
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        try:
            doc = from_markdown("\n".join(md), seed=7)
        except TypeError:
            doc = from_markdown("\n".join(md))
    doc.save(os.path.join(HERE, "pyhwpx-markdown.hwpx"))


if __name__ == "__main__":
    main()
