"""Builds the Hangul truth corpus: test documents typed into the installed Hangul through its automation object
and saved by Hangul itself, so the files hold Hangul's own line layout.

    python tools/hangul-truth/make-corpus.py [--only name,name]   # writes samples/hangul-truth/<name>.hwpx|.hwp
    python tools/hangul-truth/truth.py                             # then the truth artefacts (pages, images, PDF)

Each document is saved three ways:
  <name>.hwpx / <name>.hwp   saved after Hangul opened the document again (laid out: line segments present)
  <name>.noseg.hwpx          saved straight from the automation session, as scripts that drive Hangul without
                             showing it write them (no line segments: the viewer lays the text out itself)
All text is fictitious and neutral. Memo authors are replaced by a neutral name before the final save.
"""
import argparse
import os
import shutil
import tempfile
import sys
import zipfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from hangul import hangul  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, 'samples', 'hangul-truth')
# Hangul asks before an automation client opens or saves a file outside the temp folder ("접근하려는 시도" prompt).
# All of Hangul's file I/O happens in %TEMP% (no prompt there) and the results are copied; no security module or
# setting is changed.
TMP = os.path.join(tempfile.gettempdir(), 'hangul-truth')
AUTHOR = '담당자 A'

WORDS = ('가상의 시험 문장은 줄 나눔과 쪽 나눔을 비교하기 위해 만든 것으로 실제 내용과 관계가 없다 '
         '각 문단은 일정한 길이를 가지며 한글 프로그램이 정한 위치에서 다음 줄로 넘어간다 '
         '표본 자료는 누구나 다시 만들 수 있도록 같은 순서로 입력된다').split()


def filler(n_words, seed=0):
    out = []
    for i in range(n_words):
        out.append(WORDS[(seed * 7 + i * 3) % len(WORDS)])
    s = ' '.join(out)
    return s[0] + s[1:] + '.'


# ---------------------------------------------------------------------------------------------- documents

def doc_breaks_soft(h):
    h.para('1. 문단 안 줄 바꿈(Shift+Enter) 시험')
    h.text('첫째 줄')
    h.line()
    h.text('둘째 줄')
    h.line()
    h.text('셋째 줄')
    h.para()
    h.text('연속 줄 바꿈 앞')
    h.line()
    h.line()
    h.line()
    h.text('연속 줄 바꿈 세 번 뒤')
    h.para()
    h.text('문단 끝 줄 바꿈')
    h.line()
    h.para()
    h.para('')
    h.para('')
    h.para('빈 문단 두 개 뒤의 문단.')
    for i in range(6):
        h.text(filler(28, i))
        h.line()
        h.text(filler(12, i + 3))
        h.para()
    for i in range(40):
        h.text(f'{i + 1}번째 짧은 줄')
        h.line() if i % 4 != 3 else h.para()
    h.para(filler(60, 9))


def doc_breaks_page(h):
    h.para('쪽 나눔 시험: 첫 쪽')
    h.para(filler(40, 1))
    h.run('BreakPage')
    h.para('둘째 쪽 (쪽 나누기 뒤)')
    h.para(filler(30, 2))
    h.para_shape(PagebreakBefore=1)
    h.para('셋째 쪽 (문단 앞에서 항상 쪽 나눔)')
    h.para_plain()
    h.para(filler(30, 3))
    # fill the page until near its bottom, then a keep-with-next heading
    for i in range(22):
        h.para(filler(26, i + 4))
    h.para_shape(KeepWithNext=1)
    h.para('다음 문단과 함께 (제목)')
    h.para_plain()
    h.para(filler(50, 5))
    for i in range(20):
        h.para(filler(24, i + 6))
    h.para_shape(KeepLinesTogether=1)
    h.para('문단 보호: ' + filler(90, 7))
    h.para_plain()
    for i in range(24):
        h.para(filler(25, i + 8))
    h.para_shape(WidowOrphan=1)
    h.para('외톨이줄 보호: ' + filler(70, 9))
    h.para_plain()
    h.para(filler(20, 10))
    h.run('BreakSection')
    h.para('새 구역 (구역 나누기 뒤)')
    h.para(filler(30, 11))
    h.columns(2)
    h.para('두 단 시작')
    for i in range(6):
        h.para(filler(30, i + 12))
    h.run('BreakColumn')
    h.para('단 나누기 뒤 (둘째 단)')
    h.para(filler(30, 13))
    h.run('BreakPage')
    h.para('마지막 쪽')


def doc_char_format(h):
    h.para('글자 모양 시험')
    items = [
        ('진하게', dict(Bold=1)),
        ('기울임', dict(Italic=1)),
        ('밑줄', dict(UnderlineType=1, UnderlineShape=0)),
        ('밑줄 점선 빨강', dict(UnderlineType=1, UnderlineShape=3, UnderlineColor=h.rgb(220, 0, 0))),
        ('밑줄 이중 파랑', dict(UnderlineType=1, UnderlineShape=8, UnderlineColor=h.rgb(0, 0, 220))),
        ('윗줄', dict(UnderlineType=3)),
        ('취소선', dict(StrikeOutType=1)),
        ('위 첨자', dict(SuperScript=1)),
        ('아래 첨자', dict(SubScript=1)),
        ('강조점', dict(DiacSymMark=1)),
        ('외곽선', dict(OutLineType=1)),
        ('그림자', dict(ShadowType=1, ShadowColor=h.rgb(160, 160, 160), ShadowOffsetX=10, ShadowOffsetY=10)),
        ('양각', dict(Emboss=1)),
        ('음각', dict(Engrave=1)),
        ('Small Caps', dict(SmallCaps=1)),
        ('자간 넓게', dict(SpacingAll=30)),
        ('자간 좁게', dict(SpacingAll=-20)),
        ('장평 좁게', dict(RatioAll=60)),
        ('장평 넓게', dict(RatioAll=150)),
        ('상대 크기 큼', dict(SizeAll=150)),
        ('글자 위치 위로', dict(OffsetAll=-30)),
        ('글자 위치 아래로', dict(OffsetAll=30)),
        ('형광펜 노랑', dict(ShadeColor=h.rgb(255, 255, 0))),
        ('글자색 초록', dict(TextColor=h.rgb(0, 140, 60))),
        ('16 포인트', dict(Height=1600)),
        ('진하게 기울임 밑줄', dict(Bold=1, Italic=1, UnderlineType=1)),
    ]
    for label, kw in items:
        h.text('보통 앞 ')
        h.char_shape(**kw)
        h.text(label)
        h.plain()
        h.para(' 보통 뒤')
    h.text('한 줄에 섞기: ')
    for label, kw in items[:10]:
        h.char_shape(**kw)
        h.text(label)
        h.plain()
        h.text(' ')
    h.para()


def doc_para_format(h):
    # ParagraphShape takes lengths at twice their HWPUNIT value (Hangul stores half): 4000 = 20 pt.
    h.para('문단 모양 시험')
    body = filler(45, 2)
    for name, kw in [
        ('양쪽 정렬', dict(AlignType=0)),
        ('왼쪽 정렬', dict(AlignType=1)),
        ('오른쪽 정렬', dict(AlignType=2)),
        ('가운데 정렬', dict(AlignType=3)),
        ('배분 정렬', dict(AlignType=4)),
        ('나눔 정렬', dict(AlignType=5)),
        ('들여쓰기 20pt', dict(Indentation=4000)),
        ('내어쓰기 20pt', dict(Indentation=-4000)),
        ('왼쪽 여백 30pt 오른쪽 여백 30pt', dict(LeftMargin=6000, RightMargin=6000)),
        ('문단 위 15pt 아래 15pt', dict(PrevSpacing=3000, NextSpacing=3000)),
        ('줄 간격 비율 250%', dict(LineSpacingType=0, LineSpacing=250)),
        ('줄 간격 고정값 12pt', dict(LineSpacingType=1, LineSpacing=2400)),
        ('줄 간격 여백만 8pt', dict(LineSpacingType=2, LineSpacing=1600)),
        ('줄 간격 최소 20pt', dict(LineSpacingType=3, LineSpacing=4000)),
    ]:
        h.para_shape(**kw)
        h.para(f'[{name}] {body}')
        h.para_plain()
    # tabs: default stops
    h.para('탭\t기본\t위치\t시험')
    # border and background on a paragraph
    ps = h.P.HParaShape
    h.H.GetDefault('ParagraphShape', ps.HSet)
    bf = ps.BorderFill
    try:
        bf.BorderTypeLeft = bf.BorderTypeRight = bf.BorderTypeTop = bf.BorderTypeBottom = 1
        bf.BorderWidthLeft = bf.BorderWidthRight = bf.BorderWidthTop = bf.BorderWidthBottom = 3
        fa = bf.FillAttr
        fa.type = 1
        fa.WinBrushFaceColor = h.rgb(230, 240, 255)
        fa.WinBrushHatchColor = h.rgb(0, 0, 0)
        fa.WinBrushFaceStyle = -1
        ps.BorderOffsetLeft = ps.BorderOffsetRight = ps.BorderOffsetTop = ps.BorderOffsetBottom = 300
        h.H.Execute('ParagraphShape', ps.HSet)
    except Exception as e:  # border items differ between versions
        print('  paragraph border:', e)
    h.para('[테두리와 배경] ' + filler(30, 5))
    h.para_plain()
    # numbering and bullets (paragraph heading types; dialogs-free)
    for i in range(3):
        h.para_shape(HeadingType=2, Level=0)
        h.para(f'번호 문단 {i + 1}: ' + filler(10, i))
    h.para_plain()
    for i in range(3):
        h.para_shape(HeadingType=1, Level=i)
        h.para(f'개요 문단 수준 {i + 1}: ' + filler(8, i + 2))
    h.para_plain()
    h.para('끝 문단')


def doc_memos(h):
    h.para('메모 시험 문서')
    h.text('첫 문단의 ')
    h.memo('표시어', ['짧은 메모'])
    h.text(' 다음에 ')
    h.memo('둘째 표시어', ['같은 쪽 둘째 메모'])
    h.text(' 그리고 ')
    h.memo('셋째', ['같은 쪽 셋째 메모'])
    h.para(' 로 끝난다.')
    h.text('긴 메모가 달린 ')
    h.memo('문장', [filler(40, 3), '둘째 문단도 있는 메모.'])
    h.para(' 이다.')
    for i in range(3):
        h.para(filler(30, i))
    h.para('표 안의 메모:')
    h.table(2, 2)
    h.text('칸 하나 ')
    h.memo('셀 표시어', ['표 셀 안 메모'])
    h.run('TableRightCell')
    h.text('칸 둘')
    h.run('TableRightCell')
    h.text('칸 셋')
    h.run('TableRightCell')
    h.text('칸 넷')
    h.run('Cancel')
    h.run('MoveDocEnd')
    h.para()
    h.run('BreakPage')
    h.text('둘째 쪽의 ')
    h.memo('메모', ['다른 쪽의 메모'])
    h.para(' 문단.')
    h.para(filler(30, 8))


def doc_memos_far(h):
    """Memos far apart on one page (top, middle, bottom) and two on one line: where Hangul puts
    balloons whose anchors are far below the previous one."""
    h.text('맨 위 ')
    h.memo('첫 메모', ['위쪽 메모'])
    h.para(' 문단.')
    for i in range(14):
        h.para(filler(12, 20 + i))
    h.text('가운데 ')
    h.memo('둘째', ['가운데 메모'])
    h.text(' 와 ')
    h.memo('셋째', ['같은 줄의 메모'])
    h.para(' 문단.')
    for i in range(14):
        h.para(filler(12, 40 + i))
    h.text('아래쪽 ')
    h.memo('넷째', ['아래쪽 메모', '두 줄로 된 본문.'])
    h.para(' 문단.')


DOCS = {
    'breaks-soft': doc_breaks_soft,
    'breaks-page': doc_breaks_page,
    'char-format': doc_char_format,
    'para-format': doc_para_format,
    'memos': doc_memos,
    'memos-far': doc_memos_far,
}


# ---------------------------------------------------------------------------------------------- authors

def neutral_author_hwpx(path):
    """Memo fields carry the Windows user name (Author, Command): replace it in a .hwpx."""
    import getpass
    user = getpass.getuser()
    tmp = path + '.tmp'
    with zipfile.ZipFile(path) as zin, zipfile.ZipFile(tmp, 'w') as zout:
        for it in zin.infolist():
            data = zin.read(it.filename)
            if it.filename.endswith('.xml'):
                s = data.decode('utf-8')
                if user:
                    s = s.replace('/' + user + '/', '/' + AUTHOR + '/').replace('>' + user + '<', '>' + AUTHOR + '<')
                data = s.encode('utf-8')
            zout.writestr(it, data)
    os.replace(tmp, path)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--only', default='')
    ap.add_argument('--one', action='store_true', help='build the --only documents in this process')
    a = ap.parse_args()
    only = [x for x in a.only.split(',') if x]
    if not a.one:
        # One process per document with a time limit: an action that opens a dialog in the hidden Hangul
        # would otherwise block forever. On a timeout the automation instance started for it is ended.
        from hangul import run_limited
        bad = []
        for name in DOCS:
            if only and name not in only:
                continue
            if not run_limited([sys.executable, os.path.abspath(__file__), '--only', name, '--one'], 180):
                bad.append(name)
        if bad:
            raise SystemExit('failed: ' + ', '.join(bad))
        return
    os.makedirs(OUT, exist_ok=True)
    os.makedirs(TMP, exist_ok=True)
    with hangul() as h:
        for name, build in DOCS.items():
            if only and name not in only:
                continue
            h.new()
            build(h)
            raw = os.path.join(TMP, f'{name}.{os.getpid()}.raw.hwpx')
            h.save(raw, 'HWPX')
            h.new()  # releases the file
            neutral_author_hwpx(raw)
            shutil.copyfile(raw, os.path.join(OUT, name + '.noseg.hwpx'))
            h.open(raw)
            pages = h.pages
            h.save(os.path.join(TMP, name + '.hwpx'), 'HWPX')
            h.save(os.path.join(TMP, name + '.hwp'), 'HWP')
            h.new()
            for ext in ('.hwpx', '.hwp'):
                shutil.copyfile(os.path.join(TMP, name + ext), os.path.join(OUT, name + ext))
            print(f'{name}: {pages} pages', flush=True)


if __name__ == '__main__':
    main()
