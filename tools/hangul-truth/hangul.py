"""Small driver for Hangul's automation object (HWPFrame.HwpObject), shared by make-corpus.py and truth.py.

Needs Hangul (Hancom Office) with its automation object registered (tools/hangul-com/register-user.py) and
pywin32. The window is hidden and Hangul is always closed again (Quit), also on errors.
"""
import contextlib
import os
import subprocess
import time

import win32com.client as w32


@contextlib.contextmanager
def hangul():
    hwp = w32.Dispatch('HWPFrame.HwpObject')
    try:
        try:
            hwp.XHwpWindows.Item(0).Visible = False
        except Exception:
            pass
        yield Hangul(hwp)
    finally:
        try:
            hwp.Clear(1)
        except Exception:
            pass
        hwp.Quit()


class Hangul:
    def __init__(self, hwp):
        self.hwp = hwp
        self.H = hwp.HAction
        self.P = hwp.HParameterSet

    # ------------------------------------------------------------------ documents
    def new(self):
        self.hwp.Clear(1)

    def open(self, path):
        return self.hwp.Open(os.path.abspath(path), '', 'forceopen:true')

    def save(self, path, fmt):
        return self.hwp.SaveAs(os.path.abspath(path), fmt, '')

    @property
    def pages(self):
        return self.hwp.PageCount

    def page_image(self, path, page, dpi=72):
        """Page `page` (0-based) as a 24-bit bitmap file (Hangul writes BMP whatever the name)."""
        return self.hwp.CreatePageImage(os.path.abspath(path), page, dpi, 24, 'bmp')

    # ------------------------------------------------------------------ typing
    def run(self, action):
        return self.hwp.Run(action)

    def text(self, s):
        p = self.P.HInsertText
        self.H.GetDefault('InsertText', p.HSet)
        p.Text = s
        self.H.Execute('InsertText', p.HSet)

    def para(self, s=''):
        if s:
            self.text(s)
        self.run('BreakPara')

    def line(self):
        self.run('BreakLine')

    def rgb(self, r, g, b):
        return self.hwp.RGBColor(r, g, b)

    # ------------------------------------------------------------------ shapes
    def char_shape(self, **kw):
        """Changes the char shape at the caret (applies to the text typed next). Keys are HCharShape items;
        `Height` is HWPUNIT (1000 = 10 pt); `*All` keys set every script (Hangul, Latin, ...)."""
        cs = self.P.HCharShape
        self.H.GetDefault('CharShape', cs.HSet)
        for k, v in kw.items():
            if k.endswith('All'):
                base = k[:-3]
                for lang in ('Hangul', 'Latin', 'Hanja', 'Japanese', 'Other', 'Symbol', 'User'):
                    setattr(cs, base + lang, v)
            else:
                setattr(cs, k, v)
        self.H.Execute('CharShape', cs.HSet)

    def plain(self):
        self.char_shape(Bold=0, Italic=0, UnderlineType=0, StrikeOutType=0, SuperScript=0, SubScript=0, DiacSymMark=0,
                        OutLineType=0, ShadowType=0, Emboss=0, Engrave=0, SmallCaps=0, SpacingAll=0, RatioAll=100,
                        SizeAll=100, OffsetAll=0, TextColor=0, ShadeColor=0xFFFFFFFF, Height=1000)

    def para_shape(self, **kw):
        ps = self.P.HParaShape
        self.H.GetDefault('ParagraphShape', ps.HSet)
        for k, v in kw.items():
            setattr(ps, k, v)
        self.H.Execute('ParagraphShape', ps.HSet)

    def para_plain(self):
        self.para_shape(AlignType=0, LeftMargin=0, RightMargin=0, Indentation=0, PrevSpacing=0, NextSpacing=0,
                        LineSpacingType=0, LineSpacing=160, PagebreakBefore=0, KeepWithNext=0, KeepLinesTogether=0,
                        WidowOrphan=0, HeadingType=0)

    # ------------------------------------------------------------------ objects
    def memo(self, anchor, body_paras):
        """Types `anchor`, selects it and puts a memo on it holding `body_paras` (a list of strings)."""
        self.text(anchor)
        for _ in range(len(anchor)):
            self.run('MoveSelLeft')
        self.run('InsertFieldMemo')
        for i, b in enumerate(body_paras):
            if i:
                self.run('BreakPara')
            self.text(b)
        self.run('CloseEx')
        # CloseEx leaves the caret at the start of the field: continue after the anchor.
        self.run('MoveParaEnd')

    def table(self, rows, cols):
        t = self.P.HTableCreation
        self.H.GetDefault('TableCreate', t.HSet)
        t.Rows = rows
        t.Cols = cols
        t.WidthType = 2
        t.HeightType = 0
        self.H.Execute('TableCreate', t.HSet)

    def columns(self, n, gap=1134):
        c = self.P.HColDef
        self.H.GetDefault('MultiColumn', c.HSet)
        c.Count = n
        c.SameGap = gap
        c.SameSize = 1
        self.H.Execute('MultiColumn', c.HSet)


def automation_pids():
    """Process ids of Hangul instances started for automation (-Automation -Embedding)."""
    out = subprocess.run(['powershell', '-NoProfile', '-Command',
                          "Get-CimInstance Win32_Process -Filter \"Name='Hwp.exe'\" | "
                          "Where-Object { $_.CommandLine -like '*-Automation*' } | ForEach-Object { $_.ProcessId }"],
                         capture_output=True, text=True).stdout
    return {int(x) for x in out.split() if x.strip().isdigit()}


def run_limited(cmd, seconds):
    """Runs `cmd`; after `seconds` it is stopped together with the automation Hangul it started."""
    before = automation_pids()
    p = subprocess.Popen(cmd)
    try:
        p.wait(timeout=seconds)
        return p.returncode == 0
    except subprocess.TimeoutExpired:
        p.kill()
        for pid in automation_pids() - before:
            subprocess.run(['taskkill', '/PID', str(pid), '/F'], capture_output=True)
        print('  timed out:', ' '.join(cmd[2:]), flush=True)
        return False
