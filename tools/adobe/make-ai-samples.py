"""Synthetic Adobe Illustrator samples for the File Preview harness (Pillow for the thumbnails):

  samples/sample.ai            PDF-compatible, 2 artboards (pages), XMP (creator tool, page size, fonts,
                               swatches, JPEG thumbnail), Illustrator private-data dictionaries; a NUL byte in
                               the first 8 KB, so Orca sends it as bytes
  samples/sample-textroute.ai  the same document laid out with the XMP first and no NUL in the first 8 KB, so
                               Orca sends it as (lossy) UTF-8 text: exercises the "open the original file" path
  samples/sample-ps.ai         PostScript-only Illustrator 8 file with an RLE-compressed %AI7_Thumbnail,
                               two layers and DSC comments
  samples/broken.ai            a PDF header followed by a truncated body

No real names: creator metadata says "Demo".

  python tools/adobe/make-ai-samples.py
"""
import base64
import io
import os
import zlib

from PIL import Image, ImageDraw

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
SAMPLES = os.path.join(ROOT, 'samples')


def write(name, data):
    with open(os.path.join(SAMPLES, name), 'wb') as f:
        f.write(data)
    print(f'{name:28} {len(data) / 1024:.1f} KB')


# ---- artwork --------------------------------------------------------------------------------------

def k(r):
    """Bezier circle constant."""
    return 0.5523 * r


def circle(cx, cy, r):
    c = k(r)
    return (f'{cx + r} {cy} m {cx + r} {cy + c} {cx + c} {cy + r} {cx} {cy + r} c '
            f'{cx - c} {cy + r} {cx - r} {cy + c} {cx - r} {cy} c '
            f'{cx - r} {cy - c} {cx - c} {cy - r} {cx} {cy - r} c '
            f'{cx + c} {cy - r} {cx + r} {cy - c} {cx + r} {cy} c h')


PAGE1 = f"""q
0.93 0.95 1 rg 0 0 400 300 re f
0.2 0.55 0.85 rg 20 20 360 120 re f
1 0.8 0.1 rg {circle(300, 210, 50)} f
0.85 0.15 0.2 RG 6 w 40 170 m 140 260 l 240 170 l S
0 0 0 rg BT /F1 36 Tf 40 50 Td (DEMO) Tj ET
0.2 0.2 0.2 rg BT /F1 14 Tf 40 30 Td (Artboard 1 - synthetic sample) Tj ET
Q
"""

PAGE2 = f"""q
1 1 1 rg 0 0 300 300 re f
0.1 0.6 0.35 rg {circle(150, 150, 110)} f
1 1 1 rg {circle(150, 150, 60)} f
0.85 0.15 0.2 rg 120 120 60 60 re f
0 0 0 rg BT /F1 20 Tf 95 20 Td (Artboard 2) Tj ET
Q
"""


def thumbnail_jpeg():
    """A small JPEG of the first artboard, as Illustrator stores in xmpGImg:image."""
    im = Image.new('RGB', (256, 192), (237, 242, 255))
    d = ImageDraw.Draw(im)
    s = 256 / 400
    d.rectangle([20 * s, (300 - 140) * s, 380 * s, (300 - 20) * s], fill=(51, 140, 217))
    d.ellipse([(300 - 50) * s, (300 - 260) * s, (300 + 50) * s, (300 - 160) * s], fill=(255, 204, 26))
    d.line([(40 * s, (300 - 170) * s), (140 * s, (300 - 260) * s), (240 * s, (300 - 170) * s)], fill=(217, 38, 51), width=4)
    d.text((40 * s, (300 - 86) * s), 'DEMO', fill=(0, 0, 0))
    buf = io.BytesIO()
    im.save(buf, 'JPEG', quality=80)
    return buf.getvalue()


def xmp_packet():
    b64 = base64.b64encode(thumbnail_jpeg()).decode('ascii')
    # Illustrator wraps the base64 at 76 columns with &#xA; entities
    wrapped = '&#xA;'.join(b64[i:i + 76] for i in range(0, len(b64), 76))
    swatches = [
        ('White', 'RGB', 'PROCESS', {'red': 255, 'green': 255, 'blue': 255}),
        ('Black', 'RGB', 'PROCESS', {'red': 0, 'green': 0, 'blue': 0}),
        ('Demo Red', 'RGB', 'PROCESS', {'red': 217, 'green': 38, 'blue': 51}),
        ('Demo Sky', 'RGB', 'PROCESS', {'red': 51, 'green': 140, 'blue': 217}),
        ('Demo Leaf', 'CMYK', 'SPOT', {'cyan': 85, 'magenta': 10, 'yellow': 100, 'black': 0}),
    ]
    sw = ''.join(
        '<rdf:li rdf:parseType="Resource">'
        f'<xmpG:swatchName>{n}</xmpG:swatchName><xmpG:mode>{m}</xmpG:mode><xmpG:type>{t}</xmpG:type>'
        + ''.join(f'<xmpG:{key}>{v}</xmpG:{key}>' for key, v in vals.items())
        + '</rdf:li>'
        for n, m, t, vals in swatches)
    body = f"""<?xpacket begin="\ufeff" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/" x:xmptk="Demo XMP Core 1.0">
   <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
      <rdf:Description rdf:about=""
            xmlns:dc="http://purl.org/dc/elements/1.1/"
            xmlns:xmp="http://ns.adobe.com/xap/1.0/"
            xmlns:xmpGImg="http://ns.adobe.com/xap/1.0/g/img/"
            xmlns:xmpMM="http://ns.adobe.com/xap/1.0/mm/"
            xmlns:illustrator="http://ns.adobe.com/illustrator/1.0/"
            xmlns:xmpTPg="http://ns.adobe.com/xap/1.0/t/pg/"
            xmlns:stDim="http://ns.adobe.com/xap/1.0/sType/Dimensions#"
            xmlns:stFnt="http://ns.adobe.com/xap/1.0/sType/Font#"
            xmlns:xmpG="http://ns.adobe.com/xap/1.0/g/"
            xmlns:pdf="http://ns.adobe.com/pdf/1.3/">
         <dc:format>application/pdf</dc:format>
         <dc:title><rdf:Alt><rdf:li xml:lang="x-default">Demo poster</rdf:li></rdf:Alt></dc:title>
         <dc:creator><rdf:Seq><rdf:li>Demo</rdf:li></rdf:Seq></dc:creator>
         <xmp:CreatorTool>Demo Illustrator-compatible Writer 1.0</xmp:CreatorTool>
         <xmp:CreateDate>2026-12-17T10:00:00+09:00</xmp:CreateDate>
         <xmp:ModifyDate>2026-12-17T10:30:00+09:00</xmp:ModifyDate>
         <xmp:Thumbnails>
            <rdf:Alt>
               <rdf:li rdf:parseType="Resource">
                  <xmpGImg:width>256</xmpGImg:width>
                  <xmpGImg:height>192</xmpGImg:height>
                  <xmpGImg:format>JPEG</xmpGImg:format>
                  <xmpGImg:image>{wrapped}</xmpGImg:image>
               </rdf:li>
            </rdf:Alt>
         </xmp:Thumbnails>
         <xmpMM:DocumentID>xmp.did:00000000-0000-0000-0000-000000000001</xmpMM:DocumentID>
         <illustrator:StartupProfile>Print</illustrator:StartupProfile>
         <illustrator:Type>Document</illustrator:Type>
         <xmpTPg:NPages>2</xmpTPg:NPages>
         <xmpTPg:HasVisibleTransparency>False</xmpTPg:HasVisibleTransparency>
         <xmpTPg:HasVisibleOverprint>False</xmpTPg:HasVisibleOverprint>
         <xmpTPg:MaxPageSize rdf:parseType="Resource">
            <stDim:w>400.000000</stDim:w>
            <stDim:h>300.000000</stDim:h>
            <stDim:unit>Points</stDim:unit>
         </xmpTPg:MaxPageSize>
         <xmpTPg:Fonts>
            <rdf:Bag>
               <rdf:li rdf:parseType="Resource">
                  <stFnt:fontName>Helvetica</stFnt:fontName>
                  <stFnt:fontFamily>Helvetica</stFnt:fontFamily>
                  <stFnt:fontFace>Regular</stFnt:fontFace>
                  <stFnt:fontType>Type 1</stFnt:fontType>
               </rdf:li>
            </rdf:Bag>
         </xmpTPg:Fonts>
         <xmpTPg:PlateNames><rdf:Seq><rdf:li>Cyan</rdf:li><rdf:li>Magenta</rdf:li><rdf:li>Yellow</rdf:li><rdf:li>Black</rdf:li></rdf:Seq></xmpTPg:PlateNames>
         <xmpTPg:SwatchGroups>
            <rdf:Seq>
               <rdf:li rdf:parseType="Resource">
                  <xmpG:groupName>Default Swatch Group</xmpG:groupName>
                  <xmpG:groupType>0</xmpG:groupType>
                  <xmpG:Colorants><rdf:Seq>{sw}</rdf:Seq></xmpG:Colorants>
               </rdf:li>
            </rdf:Seq>
         </xmpTPg:SwatchGroups>
         <pdf:Producer>Demo PDF Library 1.0</pdf:Producer>
      </rdf:Description>
   </rdf:RDF>
</x:xmpmeta>
"""
    # Adobe pads the packet with whitespace so it can be edited in place
    pad = ('                                                                                                    \n' * 20)
    return (body + pad + '<?xpacket end="w"?>').encode('utf-8')


def pdf(objects, root=1):
    """objects: list of bytes bodies for objects 1..n (in file order given by `order`)."""
    out = bytearray(b'%PDF-1.6\n%\xe2\xe3\xcf\xd3\n')
    offsets = {}
    for num, body in objects:
        offsets[num] = len(out)
        out += f'{num} 0 obj\n'.encode() + body + b'\nendobj\n'
    n = max(offsets) + 1
    xref = len(out)
    out += f'xref\n0 {n}\n0000000000 65535 f \n'.encode()
    for i in range(1, n):
        out += f'{offsets.get(i, 0):010d} {"00000" if i in offsets else "65535"} {"n" if i in offsets else "f"} \n'.encode()
    out += f'trailer\n<< /Size {n} /Root {root} 0 R /Info 20 0 R >>\nstartxref\n{xref}\n%%EOF\n'.encode()
    return bytes(out)


def stream(data, extra=b'', compress=True):
    if compress:
        data = zlib.compress(data, 9)
        extra = b'/Filter /FlateDecode ' + extra
    return b'<< ' + extra + f'/Length {len(data)} >>\nstream\n'.encode() + data + b'\nendstream'


def ai_objects(private_binary_first):
    xmp = xmp_packet()
    # Illustrator's native artwork lives in /PieceInfo /Illustrator /Private /AIPrivateData<n> streams
    private = (b'%AI24_ZStandard_Data' + bytes(range(0, 64)) + b'synthetic private data\n') * 20
    objs = {
        1: b'<< /Type /Catalog /Pages 3 0 R /Metadata 2 0 R >>',
        2: b'<< /Type /Metadata /Subtype /XML ' + f'/Length {len(xmp)} >>\nstream\n'.encode() + xmp + b'\nendstream',
        3: b'<< /Type /Pages /Kids [4 0 R 5 0 R] /Count 2 >>',
        4: b'<< /Type /Page /Parent 3 0 R /MediaBox [0 0 400 300] /ArtBox [0 0 400 300] /Contents 6 0 R /Resources << /Font << /F1 8 0 R >> >> /PieceInfo << /Illustrator 9 0 R >> /LastModified (D:20261217103000+09\'00\') >>',
        5: b'<< /Type /Page /Parent 3 0 R /MediaBox [0 0 300 300] /ArtBox [0 0 300 300] /Contents 7 0 R /Resources << /Font << /F1 8 0 R >> >> >>',
        6: stream(PAGE1.encode()),
        7: stream(PAGE2.encode()),
        8: b'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
        9: b'<< /LastModified (D:20261217103000+09\'00\') /Private 10 0 R >>',
        10: b'<< /AIMetaData 11 0 R /AIPrivateData1 12 0 R /ContainerVersion 12 /CreatorVersion 28 /NumBlock 1 /RoundtripStreamType 2 /RoundtripVersion 24 >>',
        11: stream(b'%!PS-Adobe-3.0 \n%%Creator: Demo Illustrator-compatible Writer 1.0\n%%For: (Demo) ()\n%%Title: (sample.ai)\n%%BoundingBox: 0 0 400 300\n%%EndComments\n', compress=False),
        12: stream(private, compress=False),
        20: b'<< /Creator (Demo Illustrator-compatible Writer 1.0) /Producer (Demo PDF Library 1.0) /Title (Demo poster) /CreationDate (D:20261217100000+09\'00\') >>',
    }
    order = [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 20] if private_binary_first else [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 20]
    return [(n, objs[n]) for n in order]


# ---- PostScript Illustrator 8 --------------------------------------------------------------------

def palette():
    """256 colours: the 6x6x6 cube Illustrator uses, then greys."""
    pal = []
    for r in range(6):
        for g in range(6):
            for b in range(6):
                pal.append((r * 51, g * 51, b * 51))
    while len(pal) < 256:
        v = int((len(pal) - 216) * 255 / 39)
        pal.append((v, v, v))
    return pal


def rle(data):
    out = bytearray(b'RLE')
    i = 0
    while i < len(data):
        v = data[i]
        n = 1
        while i + n < len(data) and data[i + n] == v and n < 252:
            n += 1
        if n >= 3:
            out += bytes([0xFD, n, v])
            i += n
        else:
            for _ in range(n):
                out += b'\xfd\xfd' if v == 0xFD else bytes([v])
            i += n
    return bytes(out)


def ps_ai():
    w, h = 120, 90
    im = Image.new('RGB', (w, h), (255, 255, 255))
    d = ImageDraw.Draw(im)
    d.rectangle([6, 50, 114, 84], fill=(0, 102, 204))
    d.ellipse([70, 8, 104, 42], fill=(255, 204, 0))
    d.polygon([(10, 50), (40, 14), (70, 50)], fill=(204, 0, 51))
    pal = palette()
    px = []
    for y in range(h):
        for x in range(w):
            c = im.getpixel((x, y))
            px.append(min(range(256), key=lambda i: sum((a - b) ** 2 for a, b in zip(pal[i], c))))
    data = bytes(sum(pal, ())) + rle(bytes(px))
    hexd = data.hex().upper()
    lines = '\n'.join('%' + hexd[i:i + 128] for i in range(0, len(hexd), 128))
    body = f"""%!PS-Adobe-3.0 
%%Creator: Illustrator(R) 8.0 (Demo)
%%AI8_CreatorVersion: 8.0.1
%%For: (Demo) (Demo)
%%Title: (sample-ps.ai)
%%CreationDate: (12/17/26) (10:00 AM)
%%BoundingBox: 0 0 400 300
%%HiResBoundingBox: 0 0 400 300
%%DocumentProcessColors: Cyan Magenta Yellow Black
%%DocumentFonts: Helvetica
%%+ Helvetica-Bold
%%DocumentNeededFonts: Helvetica
%%+ Helvetica-Bold
%%DocumentSuppliedResources: procset Adobe_level2_AI5 1.2 0
%%DocumentCustomColors: (Demo Spot)
%AI5_FileFormat 4.0
%AI3_ColorUsage: Color
%AI7_ImageSettings: 0
%%CMYKCustomColor: 0 1 1 0 (Demo Spot)
%AI3_TemplateBox: 200.5 150.5 200.5 150.5
%AI3_TileBox: -106 -246 506 546
%AI3_DocumentPreview: None
%AI5_ArtSize: 400 300
%AI5_RulerUnits: 2
%AI5_ArtFlags: 0 0 0 1 0 0 1 0 0
%AI5_TargetResolution: 800
%AI5_NumLayers: 2
%AI8_OpenToView: -50 340 1 1029 732 18 0 0 6 43 0 0 1 1 1 0
%AI5_OpenViewLayers: 77
%%PageOrigin:-106 -246
%%AI3_PaperRect:-14 828 581 -14
%%AI3_Margin:14 -814 -14 14
%AI7_GridSettings: 72 8 72 8 1 0 0.8 0.8 0.8 0.9 0.9 0.9
%AI7_Thumbnail: {w} {h} 8
%%BeginData: {len(hexd)} Hex Bytes
{lines}
%%EndData
%%EndComments
%%BeginProlog
%%IncludeResource: procset Adobe_level2_AI5 1.2 0
%%EndProlog
%%BeginSetup
Adobe_level2_AI5 /initialize get exec
%%EndSetup
%AI5_BeginLayer
1 1 1 1 0 0 0 79 128 255 0 50 Lb
(Background) Ln
0 A
0 O
0 0.4 0.8 0 k
0 R
800 Ar
0 J 0 j 1 w 4 M []0 d
%AI3_Note:
0 D
0 XR
10 10 m
390 10 L
390 120 L
10 120 L
10 10 L
f
LB
%AI5_EndLayer--
%AI5_BeginLayer
1 1 1 1 0 0 1 255 79 79 0 50 Lb
(Artwork) Ln
0 A
0 1 1 0 k
40 160 m
140 260 L
240 160 L
f
0 To
1 0 0 1 40 60 0 Tp
TP
0 Tr
0 O
0 g
/_Helvetica-Bold 36 Tf
(DEMO) Tx
TO
LB
%AI5_EndLayer--
%%PageTrailer
gsave annotatepage grestore showpage
%%Trailer
Adobe_level2_AI5 /terminate get exec
%%EOF
"""
    return body.replace('\n', '\r\n').encode('latin-1')


def main():
    write('sample.ai', pdf(ai_objects(True)))
    text_route = pdf(ai_objects(False))
    assert 0 not in text_route[:8192], 'sample-textroute.ai: NUL in the first 8 KB'
    write('sample-textroute.ai', text_route)
    assert 0 in pdf(ai_objects(True))[:8192]
    write('sample-ps.ai', ps_ai())
    full = pdf(ai_objects(True))
    write('broken.ai', full[:1500])


if __name__ == '__main__':
    main()
