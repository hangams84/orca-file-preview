# 샘플 갤러리 · Sample gallery

이 폴더의 샘플 파일을 File Preview로 연 화면입니다. 파일 이름을 누르면 샘플 파일로, 그림을 누르면 원본 크기 화면으로 갑니다.
그림 아래 작은 글씨는 미리보기 도구 모음에 표시되는 파일 정보입니다. 직접 열어 보려면 파일을 내려받아 Orca에서 여세요.

*These are the sample files in this folder as File Preview shows them. Click a file name for the sample, or a picture for the full-size screenshot.*

> 화면은 `node tools/make-sample-gallery.mjs`로 만들었습니다 (1280 × 800, 한국어 UI, 문서는 밝은 테마 · 나머지는 어두운 테마). 플러그인을 바꾼 뒤에는 이 명령과 `node tools/make-sample-page.mjs`로 갤러리와 이 페이지를 다시 만드세요.

## 목차 · Contents

- [문서 · Office documents](#office)
- [텍스트 · 웹 · 이미지 · Text, web and images](#text)
- [Photoshop · Illustrator](#adobe)
- [GIMP · OpenRaster](#gimp)
- [텍스처 · 사진 · RAW · DDS, HEIC, DNG](#raster)
- [다이어그램 · Diagrams](#diagram)
- [3D 모델 · CAD · 3D models and CAD](#cad3d)
- [SolidCraft](#solidcraft)
- [로봇 · Robots (URDF · xacro · SDF)](#robot)
- [시뮬레이션 · 동역학 · Simulation and dynamics](#sim)
- [2D CAD · DXF · DWF](#cad2d)
- [KiCad · SolidWorks · EPLAN](#ecad)
- [SPICE · PSpice 시뮬레이션](#spice)
- [OrCAD](#orcad)
- [Altium Designer](#altium)
- [Isaac Sim · OpenUSD](#usd)
- [Unity · Unreal Engine](#engine)
- [점군 · 복셀 · 깊이 맵 · Point clouds, voxels, depth maps](#pointcloud)
- [지도 데이터 · Map / GIS data](#gis)
- [ROS 로그 · ROS bags, MCAP, db3](#ros)
- [AI 모델 · AI models](#ai)
- [화학 · Chemistry (PDB · PDBQT · MOL2 · MOL/SDF · SMILES)](#chem)
- [의료 영상 · Medical imaging (DICOM · NIfTI · NRRD · MetaImage)](#medical)
- [3D 프린팅 · CNC · 3D printing and CNC (G-code · bgcode · 3MF · NC)](#print)
- [오류 처리 샘플 · Error handling](#errors)
- [하위 폴더 · Subfolders](#folders)

<a id="office"></a>

## 문서 · Office documents

Word, PowerPoint, Excel, PDF, 한글 문서. 쪽 넘김·확대·검색은 미리보기 도구 모음에서 합니다.

<table>
<tr>
<td width="50%" valign="top"><a href="gallery/sample.docx.jpg"><img src="gallery/sample.docx.jpg" alt="sample.docx" width="100%"></a><br><a href="sample.docx"><code>sample.docx</code></a> — Word 문서<br><sub>2 쪽</sub></td>
<td width="50%" valign="top"><a href="gallery/sample-links.docx.jpg"><img src="gallery/sample-links.docx.jpg" alt="sample-links.docx" width="100%"></a><br><a href="sample-links.docx"><code>sample-links.docx</code></a> — 하이퍼링크가 있는 Word 문서<br><sub>1 쪽</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample.doc.jpg"><img src="gallery/sample.doc.jpg" alt="sample.doc" width="100%"></a><br><a href="sample.doc"><code>sample.doc</code></a> — Word 97-2003 바이너리 문서<br><sub>Word 97-2003 · 3 쪽 · 216×279 mm</sub></td>
<td width="50%" valign="top"><a href="gallery/sample-word97.doc.jpg"><img src="gallery/sample-word97.doc.jpg" alt="sample-word97.doc" width="100%"></a><br><a href="sample-word97.doc"><code>sample-word97.doc</code></a> — Word 97 형식 문서<br><sub>Word 97-2003 · 3 쪽 · 216×279 mm</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample-large.doc.jpg"><img src="gallery/sample-large.doc.jpg" alt="sample-large.doc" width="100%"></a><br><a href="sample-large.doc"><code>sample-large.doc</code></a> — 100쪽이 넘는 큰 .doc<br><sub>Word 97-2003 · 126+ 쪽 · 210×297 mm</sub></td>
<td width="50%" valign="top"><a href="gallery/sample-docx.doc.jpg"><img src="gallery/sample-docx.doc.jpg" alt="sample-docx.doc" width="100%"></a><br><a href="sample-docx.doc"><code>sample-docx.doc</code></a> — 확장자는 .doc이지만 실제로는 DOCX인 파일 (자동 감지)<br><sub>2 쪽</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample-rtf.doc.jpg"><img src="gallery/sample-rtf.doc.jpg" alt="sample-rtf.doc" width="100%"></a><br><a href="sample-rtf.doc"><code>sample-rtf.doc</code></a> — RTF로 저장된 .doc (자동 감지)<br><sub>RTF · 3 쪽 · 216×279 mm</sub></td>
<td width="50%" valign="top"><a href="gallery/sample-html.doc.jpg"><img src="gallery/sample-html.doc.jpg" alt="sample-html.doc" width="100%"></a><br><a href="sample-html.doc"><code>sample-html.doc</code></a> — HTML로 저장된 .doc (자동 감지)<br><sub>HTML · 1 쪽 · 5 문단</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample.pptx.jpg"><img src="gallery/sample.pptx.jpg" alt="sample.pptx" width="100%"></a><br><a href="sample.pptx"><code>sample.pptx</code></a> — PowerPoint 프레젠테이션<br><sub>1 / 3</sub></td>
<td width="50%" valign="top"><a href="gallery/sample-shapes.pptx.jpg"><img src="gallery/sample-shapes.pptx.jpg" alt="sample-shapes.pptx" width="100%"></a><br><a href="sample-shapes.pptx"><code>sample-shapes.pptx</code></a> — 도형 40종 슬라이드 (자체 OOXML 렌더러)<br><sub>1 / 40</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample.ppt.jpg"><img src="gallery/sample.ppt.jpg" alt="sample.ppt" width="100%"></a><br><a href="sample.ppt"><code>sample.ppt</code></a> — PowerPoint 97-2003 프레젠테이션<br><sub>1 / 3 · 502.0 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/sample-ppt97.ppt.jpg"><img src="gallery/sample-ppt97.ppt.jpg" alt="sample-ppt97.ppt" width="100%"></a><br><a href="sample-ppt97.ppt"><code>sample-ppt97.ppt</code></a> — PowerPoint 97 형식<br><sub>1 / 3 · 140.5 KB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample-large.ppt.jpg"><img src="gallery/sample-large.ppt.jpg" alt="sample-large.ppt" width="100%"></a><br><a href="sample-large.ppt"><code>sample-large.ppt</code></a> — 120장짜리 큰 .ppt<br><sub>1 / 120 · 767.5 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/sample-pptx.ppt.jpg"><img src="gallery/sample-pptx.ppt.jpg" alt="sample-pptx.ppt" width="100%"></a><br><a href="sample-pptx.ppt"><code>sample-pptx.ppt</code></a> — 확장자는 .ppt이지만 실제로는 PPTX인 파일<br><sub>1 / 3</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample.xlsx.jpg"><img src="gallery/sample.xlsx.jpg" alt="sample.xlsx" width="100%"></a><br><a href="sample.xlsx"><code>sample.xlsx</code></a> — Excel 통합 문서<br><sub>매출 · 6 × 5 · 11.0 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/sample-large.xlsx.jpg"><img src="gallery/sample-large.xlsx.jpg" alt="sample-large.xlsx" width="100%"></a><br><a href="sample-large.xlsx"><code>sample-large.xlsx</code></a> — 6,000행 × 12열 큰 시트<br><sub>큰 데이터 · 6,001 × 12 · 462.6 KB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample.xls.jpg"><img src="gallery/sample.xls.jpg" alt="sample.xls" width="100%"></a><br><a href="sample.xls"><code>sample.xls</code></a> — Excel 97-2003 통합 문서<br><sub>매출 · 6 × 5 · 23.5 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/sample.ods.jpg"><img src="gallery/sample.ods.jpg" alt="sample.ods" width="100%"></a><br><a href="sample.ods"><code>sample.ods</code></a> — OpenDocument 스프레드시트<br><sub>매출 · 6 × 5 · 105.0 KB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample.pdf.jpg"><img src="gallery/sample.pdf.jpg" alt="sample.pdf" width="100%"></a><br><a href="sample.pdf"><code>sample.pdf</code></a> — PDF 문서 (pdf.js)<br><sub>112.8 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/sample-slides.pdf.jpg"><img src="gallery/sample-slides.pdf.jpg" alt="sample-slides.pdf" width="100%"></a><br><a href="sample-slides.pdf"><code>sample-slides.pdf</code></a> — 슬라이드를 PDF로 내보낸 문서<br><sub>93.8 KB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample-large.pdf.jpg"><img src="gallery/sample-large.pdf.jpg" alt="sample-large.pdf" width="100%"></a><br><a href="sample-large.pdf"><code>sample-large.pdf</code></a> — 여러 쪽 PDF<br><sub>261.8 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/sample-password.pdf.jpg"><img src="gallery/sample-password.pdf.jpg" alt="sample-password.pdf" width="100%"></a><br><a href="sample-password.pdf"><code>sample-password.pdf</code></a> — 암호가 걸린 PDF — 암호 입력 화면</td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample.hwp.jpg"><img src="gallery/sample.hwp.jpg" alt="sample.hwp" width="100%"></a><br><a href="sample.hwp"><code>sample.hwp</code></a> — 한글 HWP 5.0 문서<br><sub>HWP 5.0.3.4 · 1 쪽</sub></td>
<td width="50%" valign="top"><a href="gallery/sample.hwpx.jpg"><img src="gallery/sample.hwpx.jpg" alt="sample.hwpx" width="100%"></a><br><a href="sample.hwpx"><code>sample.hwpx</code></a> — 한글 HWPX 문서 (16쪽)<br><sub>HWPX · 16 쪽</sub></td>
</tr>
</table>

<a id="text"></a>

## 텍스트 · 웹 · 이미지 · Text, web and images

표 형식 텍스트는 정렬·검색이 되는 표로, HTML·SVG는 스크립트를 막은 샌드박스에서 보여 줍니다.

<table>
<tr>
<td width="50%" valign="top"><a href="gallery/sample.csv.jpg"><img src="gallery/sample.csv.jpg" alt="sample.csv" width="100%"></a><br><a href="sample.csv"><code>sample.csv</code></a> — CSV 표 (502행)<br><sub>502 × 4 · UTF-8 · 15.8 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/sample-large.csv.jpg"><img src="gallery/sample-large.csv.jpg" alt="sample-large.csv" width="100%"></a><br><a href="sample-large.csv"><code>sample-large.csv</code></a> — 50,000행 CSV<br><sub>50,000 × 7 · UTF-8 · 2.3 MB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample-semicolon.csv.jpg"><img src="gallery/sample-semicolon.csv.jpg" alt="sample-semicolon.csv" width="100%"></a><br><a href="sample-semicolon.csv"><code>sample-semicolon.csv</code></a> — 세미콜론 구분 CSV (구분자 자동 감지)<br><sub>2 × 3 · UTF-8 · 20 B</sub></td>
<td width="50%" valign="top"><a href="gallery/sample-longcell.csv.jpg"><img src="gallery/sample-longcell.csv.jpg" alt="sample-longcell.csv" width="100%"></a><br><a href="sample-longcell.csv"><code>sample-longcell.csv</code></a> — 아주 긴 셀이 있는 CSV<br><sub>2 × 2 · UTF-8 · 48.9 KB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample-euckr.csv.jpg"><img src="gallery/sample-euckr.csv.jpg" alt="sample-euckr.csv" width="100%"></a><br><a href="sample-euckr.csv"><code>sample-euckr.csv</code></a> — EUC-KR 인코딩 CSV ¹<br><sub>502 × 4 · EUC-KR · 13.8 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/sample.tsv.jpg"><img src="gallery/sample.tsv.jpg" alt="sample.tsv" width="100%"></a><br><a href="sample.tsv"><code>sample.tsv</code></a> — 탭 구분 TSV<br><sub>49 × 4 · UTF-8 · 1.4 KB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample.txt.jpg"><img src="gallery/sample.txt.jpg" alt="sample.txt" width="100%"></a><br><a href="sample.txt"><code>sample.txt</code></a> — 일반 텍스트<br><sub>UTF-8 · 305 줄 · 2.9 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/sample-euckr.txt.jpg"><img src="gallery/sample-euckr.txt.jpg" alt="sample-euckr.txt" width="100%"></a><br><a href="sample-euckr.txt"><code>sample-euckr.txt</code></a> — EUC-KR 인코딩 텍스트 ¹<br><sub>EUC-KR · 2 줄 · 80 B</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample.log.jpg"><img src="gallery/sample.log.jpg" alt="sample.log" width="100%"></a><br><a href="sample.log"><code>sample.log</code></a> — 로그 파일<br><sub>UTF-8 · 120 줄 · 4.1 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/sample.html.jpg"><img src="gallery/sample.html.jpg" alt="sample.html" width="100%"></a><br><a href="sample.html"><code>sample.html</code></a> — HTML 문서<br><sub>UTF-8 · 926 B</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample-euckr.html.jpg"><img src="gallery/sample-euckr.html.jpg" alt="sample-euckr.html" width="100%"></a><br><a href="sample-euckr.html"><code>sample-euckr.html</code></a> — EUC-KR로 선언된 HTML ¹<br><sub>EUC-KR · 1.0 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/sample-utf16.xhtml.jpg"><img src="gallery/sample-utf16.xhtml.jpg" alt="sample-utf16.xhtml" width="100%"></a><br><a href="sample-utf16.xhtml"><code>sample-utf16.xhtml</code></a> — UTF-16LE XHTML<br><sub>UTF-16LE · 1.7 KB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample.svg.jpg"><img src="gallery/sample.svg.jpg" alt="sample.svg" width="100%"></a><br><a href="sample.svg"><code>sample.svg</code></a> — SVG 그림<br><sub>400 × 240 · 639 B · SVG · UTF-8</sub></td>
<td width="50%" valign="top"><a href="gallery/sample-viewbox.svg.jpg"><img src="gallery/sample-viewbox.svg.jpg" alt="sample-viewbox.svg" width="100%"></a><br><a href="sample-viewbox.svg"><code>sample-viewbox.svg</code></a> — viewBox만 있는 SVG<br><sub>120 × 60 · 558 B · SVG · UTF-8</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample.bmp.jpg"><img src="gallery/sample.bmp.jpg" alt="sample.bmp" width="100%"></a><br><a href="sample.bmp"><code>sample.bmp</code></a> — BMP 이미지<br><sub>640 × 360 · 675.1 KB · BMP</sub></td>
<td width="50%" valign="top"><a href="gallery/sample.gif.jpg"><img src="gallery/sample.gif.jpg" alt="sample.gif" width="100%"></a><br><a href="sample.gif"><code>sample.gif</code></a> — 움직이는 GIF (프레임 정보)<br><sub>160 × 120 · 64.0 KB · GIF · 12프레임</sub></td>
</tr>
</table>

¹ EUC-KR 같은 한국어 레거시 인코딩 파일은 **File Preview 패널**에서 연 화면입니다. Orca 편집기 탭은 텍스트 파일 내용을 UTF-8로 디코딩해 플러그인에 넘기므로 편집기 탭에서는 글자가 �로 바뀝니다. 이때 미리보기 위에 안내 막대가 나타나며, **원본 파일 열기…**로 같은 파일을 고르면 원래 인코딩으로 다시 열고 **UTF-8로 저장…**으로 UTF-8 사본을 만들 수 있습니다 (아래 그림). 패널은 파일 바이트를 그대로 받아 인코딩을 감지합니다.

<table>
<tr>
<td width="50%" valign="top"><a href="gallery/encoding-notice.jpg"><img src="gallery/encoding-notice.jpg" alt="encoding-notice.jpg" width="100%"></a><br>편집기 탭: EUC-KR CSV가 UTF-8로 넘어와 깨진 상태와 안내 막대</td>
<td width="50%" valign="top"><a href="gallery/encoding-recovered.jpg"><img src="gallery/encoding-recovered.jpg" alt="encoding-recovered.jpg" width="100%"></a><br><b>원본 파일 열기…</b>로 같은 파일을 고른 뒤 — EUC-KR로 다시 읽고 <b>UTF-8로 저장…</b> 버튼 표시</td>
</tr>
</table>

<a id="adobe"></a>

## Photoshop · Illustrator

PSD/PSB는 저장된 합성 이미지와 레이어 트리(보이기 전환 시 다시 합성)를, AI는 아트보드와 XMP 정보를 보여 줍니다. 모든 그림은 가상의 데모입니다.

<table>
<tr>
<td width="50%" valign="top"><a href="gallery/sample.psd.jpg"><img src="gallery/sample.psd.jpg" alt="sample.psd" width="100%"></a><br><a href="sample.psd"><code>sample.psd</code></a> — PSD (RGB 8비트, 그룹·숨긴 레이어·텍스트·곱하기 레이어)<br><sub>480 × 320 · RGB 8-bit · 레이어 8개 · 122.4 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/sample-no-composite.psd.jpg"><img src="gallery/sample-no-composite.psd.jpg" alt="sample-no-composite.psd" width="100%"></a><br><a href="sample-no-composite.psd"><code>sample-no-composite.psd</code></a> — 합성 이미지 없이 저장된 PSD (레이어로 직접 합성)<br><sub>480 × 320 · RGB 8-bit · 레이어 8개 · 92.7 KB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample-16bit.psd.jpg"><img src="gallery/sample-16bit.psd.jpg" alt="sample-16bit.psd" width="100%"></a><br><a href="sample-16bit.psd"><code>sample-16bit.psd</code></a> — 16비트 PSD<br><sub>240 × 150 · RGB 16-bit · 레이어 8개 · 230.7 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/sample-cmyk.psd.jpg"><img src="gallery/sample-cmyk.psd.jpg" alt="sample-cmyk.psd" width="100%"></a><br><a href="sample-cmyk.psd"><code>sample-cmyk.psd</code></a> — CMYK PSD (sRGB로 근사 변환)<br><sub>320 × 200 · CMYK 8-bit · 레이어 8개 · 81.3 KB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample-lab.psd.jpg"><img src="gallery/sample-lab.psd.jpg" alt="sample-lab.psd" width="100%"></a><br><a href="sample-lab.psd"><code>sample-lab.psd</code></a> — Lab PSD<br><sub>256 × 160 · Lab 8-bit · 레이어 2개 · 87.0 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/sample.psb.jpg"><img src="gallery/sample.psb.jpg" alt="sample.psb" width="100%"></a><br><a href="sample.psb"><code>sample.psb</code></a> — 큰 문서 형식 PSB<br><sub>640 × 400 · RGB 8-bit · PSB · 레이어 8개 · 192.3 KB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample.ai.jpg"><img src="gallery/sample.ai.jpg" alt="sample.ai" width="100%"></a><br><a href="sample.ai"><code>sample.ai</code></a> — PDF 호환 Illustrator 파일 (아트보드 2개)<br><sub>대지 2개 · PDF 1.6 · 18.5 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/sample-textroute.ai.jpg"><img src="gallery/sample-textroute.ai.jpg" alt="sample-textroute.ai" width="100%"></a><br><a href="sample-textroute.ai"><code>sample-textroute.ai</code></a> — 처음 8 KB에 NUL이 없어 Orca가 텍스트로 넘기는 AI ²<br><sub>Illustrator (PDF 호환) · 텍스트로 받음 · 18.8 KB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample-ps.ai.jpg"><img src="gallery/sample-ps.ai.jpg" alt="sample-ps.ai" width="100%"></a><br><a href="sample-ps.ai"><code>sample-ps.ai</code></a> — PostScript 방식 Illustrator 8 파일 (내장 미리보기)<br><sub>Illustrator (PostScript) · v8 · 4.7 KB</sub></td>
<td width="50%"></td>
</tr>
</table>

**조작 화면 · Interaction**

<table>
<tr>
<td width="50%" valign="top"><a href="gallery/psd-toggled.jpg"><img src="gallery/psd-toggled.jpg" alt="psd-toggled.jpg" width="100%"></a><br><code>sample.psd</code> 레이어 패널에서 숨긴 레이어를 켜서 다시 합성</td>
<td width="50%" valign="top"><a href="gallery/ai-textroute-recovered.jpg"><img src="gallery/ai-textroute-recovered.jpg" alt="ai-textroute-recovered.jpg" width="100%"></a><br><code>sample-textroute.ai</code>에서 "원본 파일 열기…"로 아트보드를 되살린 화면</td>
</tr>
</table>

² Orca는 처음 8 KB에 NUL 바이트가 없는 파일을 텍스트(UTF-8)로 디코딩해 넘기므로, 이런 AI 파일은 편집기 탭에서 바이너리 부분이 �로 바뀐 채 도착합니다. 미리보기는 살아남은 XMP 정보와 썸네일을 보여 주고, **원본 파일 열기…**로 같은 파일을 고르면 실제 바이트로 아트보드를 그립니다.

<a id="gimp"></a>

## GIMP · OpenRaster

XCF에는 합성 이미지가 없어 레이어를 GIMP 레이어 모드로 직접 합성합니다. 브러시·패턴·그라디언트·팔레트도 그림과 표로 보여 줍니다.

<table>
<tr>
<td width="50%" valign="top"><a href="gallery/sample.xcf.jpg"><img src="gallery/sample.xcf.jpg" alt="sample.xcf" width="100%"></a><br><a href="sample.xcf"><code>sample.xcf</code></a> — XCF (v11, RLE, 그룹·마스크·곱하기·숨긴 레이어)<br><sub>320 × 240 · RGB · 8-bit · 레이어 6개 · XCF v11 · 256.4 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/sample-16bit.xcf.jpg"><img src="gallery/sample-16bit.xcf.jpg" alt="sample-16bit.xcf" width="100%"></a><br><a href="sample-16bit.xcf"><code>sample-16bit.xcf</code></a> — 16비트 half float, 선형 XCF (zlib)<br><sub>256 × 160 · RGB · 16-bit float linear · 레이어 2개 · XCF v12 · 5.7 KB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample-indexed.xcf.jpg"><img src="gallery/sample-indexed.xcf.jpg" alt="sample-indexed.xcf" width="100%"></a><br><a href="sample-indexed.xcf"><code>sample-indexed.xcf</code></a> — 인덱스 색 XCF (v3)<br><sub>160 × 120 · Indexed · 8-bit · 레이어 2개 · XCF v3 · 3.3 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/sample-gray.xcf.jpg"><img src="gallery/sample-gray.xcf.jpg" alt="sample-gray.xcf" width="100%"></a><br><a href="sample-gray.xcf"><code>sample-gray.xcf</code></a> — 회색조 XCF (v0, 비압축)<br><sub>128 × 96 · Grayscale · 8-bit · 레이어 2개 · XCF v0 · 21.7 KB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample.xcf.gz.jpg"><img src="gallery/sample.xcf.gz.jpg" alt="sample.xcf.gz" width="100%"></a><br><a href="sample.xcf.gz"><code>sample.xcf.gz</code></a> — gzip 압축 XCF<br><sub>320 × 240 · RGB · 8-bit · 레이어 6개 · XCF v11 (gzip) · 21.3 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/sample.xcf.bz2.jpg"><img src="gallery/sample.xcf.bz2.jpg" alt="sample.xcf.bz2" width="100%"></a><br><a href="sample.xcf.bz2"><code>sample.xcf.bz2</code></a> — bzip2 압축 XCF<br><sub>320 × 240 · RGB · 8-bit · 레이어 6개 · XCF v11 (bzip2) · 17.8 KB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample.xcf.xz.jpg"><img src="gallery/sample.xcf.xz.jpg" alt="sample.xcf.xz" width="100%"></a><br><a href="sample.xcf.xz"><code>sample.xcf.xz</code></a> — xz 압축 XCF<br><sub>320 × 240 · RGB · 8-bit · 레이어 6개 · XCF v11 (xz) · 14.4 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/sample.ora.jpg"><img src="gallery/sample.ora.jpg" alt="sample.ora" width="100%"></a><br><a href="sample.ora"><code>sample.ora</code></a> — OpenRaster (중첩 스택)<br><sub>320 × 240 · 레이어 6개 · OpenRaster · 14.7 KB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample.gbr.jpg"><img src="gallery/sample.gbr.jpg" alt="sample.gbr" width="100%"></a><br><a href="sample.gbr"><code>sample.gbr</code></a> — GIMP 브러시<br><sub>Demo Star · 64 × 64 · 회색조 (마스크) · 간격 25%</sub></td>
<td width="50%" valign="top"><a href="gallery/sample.gih.jpg"><img src="gallery/sample.gih.jpg" alt="sample.gih" width="100%"></a><br><a href="sample.gih"><code>sample.gih</code></a> — GIMP 이미지 파이프 브러시 (셀 시트)<br><sub>Demo Pipe · 셀 4개 · 32 × 32 · 4 incremental</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample.vbr.jpg"><img src="gallery/sample.vbr.jpg" alt="sample.vbr" width="100%"></a><br><a href="sample.vbr"><code>sample.vbr</code></a> — GIMP 매개변수 브러시<br><sub>Demo Star 5 · 원 · 반지름 40 · 경도 0.75 · 가시 5 · 종횡비 1.5 · 20°</sub></td>
<td width="50%" valign="top"><a href="gallery/sample.pat.jpg"><img src="gallery/sample.pat.jpg" alt="sample.pat" width="100%"></a><br><a href="sample.pat"><code>sample.pat</code></a> — GIMP 패턴 (바둑판 배열)<br><sub>Demo Bricks · 48 × 48 · RGB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample.ggr.jpg"><img src="gallery/sample.ggr.jpg" alt="sample.ggr" width="100%"></a><br><a href="sample.ggr"><code>sample.ggr</code></a> — GIMP 그라디언트 (구간 표)<br><sub>Demo Sunset · 구간 4개 · 462 B</sub></td>
<td width="50%" valign="top"><a href="gallery/sample.gpl.jpg"><img src="gallery/sample.gpl.jpg" alt="sample.gpl" width="100%"></a><br><a href="sample.gpl"><code>sample.gpl</code></a> — GIMP 팔레트<br><sub>Demo Palette · 색 24개 · 511 B</sub></td>
</tr>
</table>

**조작 화면 · Interaction**

<table>
<tr>
<td width="50%" valign="top"><a href="gallery/xcf-hidden-shown.jpg"><img src="gallery/xcf-hidden-shown.jpg" alt="xcf-hidden-shown.jpg" width="100%"></a><br><code>sample.xcf</code> 숨긴 레이어를 켜서 다시 합성</td>
<td width="50%"></td>
</tr>
</table>

<a id="raster"></a>

## 텍스처 · 사진 · RAW · DDS, HEIC, DNG

DDS는 밉맵·큐브맵·채널을, HEIC는 보조 이미지와 EXIF를, DNG는 내장 미리보기와 RAW 현상을 고를 수 있습니다. 모든 그림은 합성한 테스트 카드입니다.

<table>
<tr>
<td width="50%" valign="top"><a href="gallery/sample.dds.jpg"><img src="gallery/sample.dds.jpg" alt="sample.dds" width="100%"></a><br><a href="sample.dds"><code>sample.dds</code></a> — DDS BC1 (밉맵)<br><sub>256 × 256 · DXT1 (BC1) · 42.8 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/sample-bc7.dds.jpg"><img src="gallery/sample-bc7.dds.jpg" alt="sample-bc7.dds" width="100%"></a><br><a href="sample-bc7.dds"><code>sample-bc7.dds</code></a> — DDS BC7<br><sub>256 × 256 · BC7_UNORM_SRGB · 84.1 KB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample-cube.dds.jpg"><img src="gallery/sample-cube.dds.jpg" alt="sample-cube.dds" width="100%"></a><br><a href="sample-cube.dds"><code>sample-cube.dds</code></a> — DDS 큐브맵 (펼친 십자)<br><sub>128 × 128 · DXT1 (BC1) · 64.2 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/sample-rgba.dds.jpg"><img src="gallery/sample-rgba.dds.jpg" alt="sample-rgba.dds" width="100%"></a><br><a href="sample-rgba.dds"><code>sample-rgba.dds</code></a> — DDS 비압축 RGBA (DX10 헤더)<br><sub>128 × 128 · R8G8B8A8_UNORM · 64.1 KB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample-hdr.dds.jpg"><img src="gallery/sample-hdr.dds.jpg" alt="sample-hdr.dds" width="100%"></a><br><a href="sample-hdr.dds"><code>sample-hdr.dds</code></a> — DDS BC6H HDR (톤 매핑)<br><sub>64 × 64 · R16G16B16A16_FLOAT · 값 0.00…16.0 · 32.1 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/sample.heic.jpg"><img src="gallery/sample.heic.jpg" alt="sample.heic" width="100%"></a><br><a href="sample.heic"><code>sample.heic</code></a> — HEIC (깊이 맵·썸네일 포함)<br><sub>640 × 480 · 기본 이미지 · HEIF · 이미지 2개 · 22.0 KB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample-grid.heic.jpg"><img src="gallery/sample-grid.heic.jpg" alt="sample-grid.heic" width="100%"></a><br><a href="sample-grid.heic"><code>sample-grid.heic</code></a> — 타일 그리드 HEIC<br><sub>480 × 400 · 기본 이미지 · HEIF · 이미지 1개 · 13.1 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/sample.dng.jpg"><img src="gallery/sample.dng.jpg" alt="sample.dng" width="100%"></a><br><a href="sample.dng"><code>sample.dng</code></a> — DNG (비압축 베이어 + JPEG 미리보기)<br><sub>미리보기 320 × 213 · JPEG · Demo Camera · 323.9 KB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample-ljpeg.dng.jpg"><img src="gallery/sample-ljpeg.dng.jpg" alt="sample-ljpeg.dng" width="100%"></a><br><a href="sample-ljpeg.dng"><code>sample-ljpeg.dng</code></a> — DNG (무손실 JPEG)<br><sub>raw 현상 476 × 316 · Demo Camera · 140.2 KB</sub></td>
<td width="50%"></td>
</tr>
</table>

**조작 화면 · Interaction**

<table>
<tr>
<td width="50%" valign="top"><a href="gallery/dng-raw.jpg"><img src="gallery/dng-raw.jpg" alt="dng-raw.jpg" width="100%"></a><br><code>sample.dng</code> RAW 현상 보기</td>
<td width="50%" valign="top"><a href="gallery/heic-depth.jpg"><img src="gallery/heic-depth.jpg" alt="heic-depth.jpg" width="100%"></a><br><code>sample.heic</code> 깊이 맵 보조 이미지</td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/dds-mip3.jpg"><img src="gallery/dds-mip3.jpg" alt="dds-mip3.jpg" width="100%"></a><br><code>sample.dds</code> 밉맵 3단계</td>
<td width="50%"></td>
</tr>
</table>

<a id="diagram"></a>

## 다이어그램 · Diagrams

draw.io와 Visio 파일. 여러 페이지는 페이지 선택으로 바꿉니다.

<table>
<tr>
<td width="50%" valign="top"><a href="gallery/sample.drawio.jpg"><img src="gallery/sample.drawio.jpg" alt="sample.drawio" width="100%"></a><br><a href="sample.drawio"><code>sample.drawio</code></a> — draw.io 다이어그램 (2페이지)<br><sub>draw.io · 페이지 1/2 · 350 × 570 · 도형 16개 · 1.5 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/sample.dio.jpg"><img src="gallery/sample.dio.jpg" alt="sample.dio" width="100%"></a><br><a href="sample.dio"><code>sample.dio</code></a> — draw.io (.dio)<br><sub>draw.io · 340 × 80 · 도형 3개 · 786 B</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample.vsdx.jpg"><img src="gallery/sample.vsdx.jpg" alt="sample.vsdx" width="100%"></a><br><a href="sample.vsdx"><code>sample.vsdx</code></a> — Visio 그림<br><sub>Visio · 페이지 1/2 · 633 × 1008 · 도형 12개 · 9.5 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/sample.vssx.jpg"><img src="gallery/sample.vssx.jpg" alt="sample.vssx" width="100%"></a><br><a href="sample.vssx"><code>sample.vssx</code></a> — Visio 스텐실 (마스터 도형)<br><sub>Visio · 페이지 1/4 · 152 × 80 · 도형 1개 · 6.4 KB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample.vstx.jpg"><img src="gallery/sample.vstx.jpg" alt="sample.vstx" width="100%"></a><br><a href="sample.vstx"><code>sample.vstx</code></a> — Visio 서식 파일<br><sub>Visio · 633 × 1008 · 도형 12개 · 8.5 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/diagram__masters.vsdx.jpg"><img src="gallery/diagram__masters.vsdx.jpg" alt="diagram/masters.vsdx" width="100%"></a><br><a href="diagram/masters.vsdx"><code>diagram/masters.vsdx</code></a> — 마스터 도형을 쓰는 Visio 그림<br><sub>Visio · 1056 × 816 · 도형 14개 · 8.1 KB</sub></td>
</tr>
</table>

<a id="cad3d"></a>

## 3D 모델 · CAD · 3D models and CAD

STEP·IGES·BREP은 OpenCascade(WebAssembly)로 삼각화하고, 메시 형식은 three.js로 보여 줍니다. 마우스로 돌리고 확대합니다.

<table>
<tr>
<td width="50%" valign="top"><a href="gallery/sample.step.jpg"><img src="gallery/sample.step.jpg" alt="sample.step" width="100%"></a><br><a href="sample.step"><code>sample.step</code></a> — STEP 어셈블리 (부품 6개, 부품 트리)<br><sub>STEP · 삼각형 1,868 · 정점 1,794 · 부품 6 · 120 × 80 × 70 mm · 163.6 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/sample-ap203.stp.jpg"><img src="gallery/sample-ap203.stp.jpg" alt="sample-ap203.stp" width="100%"></a><br><a href="sample-ap203.stp"><code>sample-ap203.stp</code></a> — STEP AP203<br><sub>STEP · 삼각형 1,700 · 정점 1,328 · 90 × 60 × 14 mm · 93.0 KB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample-ap242.step.jpg"><img src="gallery/sample-ap242.step.jpg" alt="sample-ap242.step" width="100%"></a><br><a href="sample-ap242.step"><code>sample-ap242.step</code></a> — STEP AP242<br><sub>STEP · 삼각형 164 · 정점 190 · 40 × 30 × 40 mm · 38.8 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/sample-ap242.stpz.jpg"><img src="gallery/sample-ap242.stpz.jpg" alt="sample-ap242.stpz" width="100%"></a><br><a href="sample-ap242.stpz"><code>sample-ap242.stpz</code></a> — gzip으로 압축한 STEP (.stpz)<br><sub>STEP · 삼각형 164 · 정점 190 · 40 × 30 × 40 mm · 38.8 KB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample.igs.jpg"><img src="gallery/sample.igs.jpg" alt="sample.igs" width="100%"></a><br><a href="sample.igs"><code>sample.igs</code></a> — IGES<br><sub>IGES · 삼각형 460 · 정점 468 · 39.98 × 39.99 × 40 mm · 13.8 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/sample.brep.jpg"><img src="gallery/sample.brep.jpg" alt="sample.brep" width="100%"></a><br><a href="sample.brep"><code>sample.brep</code></a> — OpenCascade BREP<br><sub>BREP (OpenCascade) · 삼각형 1,292 · 정점 1,043 · 28 × 28 × 80 (저장된 단위) · 3.9 KB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample.stl.jpg"><img src="gallery/sample.stl.jpg" alt="sample.stl" width="100%"></a><br><a href="sample.stl"><code>sample.stl</code></a> — STL (바이너리)<br><sub>STL (binary) · 삼각형 1,536 · 정점 4,608 · 70 × 70 × 100 (저장된 단위) · 75.1 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/sample-ascii.stl.jpg"><img src="gallery/sample-ascii.stl.jpg" alt="sample-ascii.stl" width="100%"></a><br><a href="sample-ascii.stl"><code>sample-ascii.stl</code></a> — STL (ASCII)<br><sub>STL (ASCII) · 삼각형 768 · 정점 2,304 · 32.51 × 34.07 × 15.85 (저장된 단위) · 161.2 KB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample.obj.jpg"><img src="gallery/sample.obj.jpg" alt="sample.obj" width="100%"></a><br><a href="sample.obj"><code>sample.obj</code></a> — Wavefront OBJ<br><sub>OBJ · 삼각형 3,380 · 정점 10,140 · 2.078 × 2.078 × 2.078 (저장된 단위) · 119.9 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/sample.ply.jpg"><img src="gallery/sample.ply.jpg" alt="sample.ply" width="100%"></a><br><a href="sample.ply"><code>sample.ply</code></a> — PLY<br><sub>PLY · 삼각형 6,144 · 정점 3,201 · 2.76 × 2.76 × 0.76 (저장된 단위) · 125.2 KB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample.off.jpg"><img src="gallery/sample.off.jpg" alt="sample.off" width="100%"></a><br><a href="sample.off"><code>sample.off</code></a> — OFF<br><sub>OFF · 삼각형 36 · 정점 108 · 1.868 × 1.868 × 1.868 (저장된 단위) · 1.3 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/sample.3mf.jpg"><img src="gallery/sample.3mf.jpg" alt="sample.3mf" width="100%"></a><br><a href="sample.3mf"><code>sample.3mf</code></a> — 3MF<br><sub>3MF · 삼각형 20 · 정점 60 · 40.45 × 30.52 × 40 (저장된 단위) · 1.3 KB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample.dae.jpg"><img src="gallery/sample.dae.jpg" alt="sample.dae" width="100%"></a><br><a href="sample.dae"><code>sample.dae</code></a> — COLLADA<br><sub>COLLADA · 삼각형 3,072 · 정점 9,216 · 2.8 × 2.8 × 0.8 (저장된 단위) · 142.9 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/sample.fbx.jpg"><img src="gallery/sample.fbx.jpg" alt="sample.fbx" width="100%"></a><br><a href="sample.fbx"><code>sample.fbx</code></a> — FBX (ASCII)<br><sub>FBX (ASCII) · 삼각형 2,304 · 정점 6,912 · 98.37 × 102.2 × 47.99 (저장된 단위) · 57.0 KB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample.glb.jpg"><img src="gallery/sample.glb.jpg" alt="sample.glb" width="100%"></a><br><a href="sample.glb"><code>sample.glb</code></a> — glTF 바이너리 (GLB)<br><sub>glTF (GLB) · 삼각형 2,400 · 정점 1,517 · 2.8 × 2.2 × 2.8 (저장된 단위) · 78.2 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/sample-embedded.gltf.jpg"><img src="gallery/sample-embedded.gltf.jpg" alt="sample-embedded.gltf" width="100%"></a><br><a href="sample-embedded.gltf"><code>sample-embedded.gltf</code></a> — 버퍼를 내장한 glTF<br><sub>glTF (JSON) · 삼각형 2,400 · 정점 1,517 · 2.8 × 2.2 × 2.8 (저장된 단위) · 103.5 KB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample-draco.glb.jpg"><img src="gallery/sample-draco.glb.jpg" alt="sample-draco.glb" width="100%"></a><br><a href="sample-draco.glb"><code>sample-draco.glb</code></a> — Draco 압축 GLB<br><sub>glTF (GLB) · 삼각형 2,400 · 정점 1,423 · 2.8 × 2.2 × 2.8 (저장된 단위) · 23.2 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/sample-meshopt.glb.jpg"><img src="gallery/sample-meshopt.glb.jpg" alt="sample-meshopt.glb" width="100%"></a><br><a href="sample-meshopt.glb"><code>sample-meshopt.glb</code></a> — meshopt 압축 GLB<br><sub>glTF (GLB) · 삼각형 2,400 · 정점 1,517 · 2.8 × 2.2 × 2.8 (저장된 단위) · 34.4 KB</sub></td>
</tr>
</table>

<a id="solidcraft"></a>

## SolidCraft

SolidCraft 설계 파일. B-rep 면을 삼각화해 3D로 보여 주고, 형상 트리와 속성을 함께 표시합니다.

<table>
<tr>
<td width="50%" valign="top"><a href="gallery/sample.sc.jpg"><img src="gallery/sample.sc.jpg" alt="sample.sc" width="100%"></a><br><a href="sample.sc"><code>sample.sc</code></a> — SolidCraft 부품<br><sub>SolidCraft · sample · format 93 · mm · 51.9 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/sample-knob.sc.jpg"><img src="gallery/sample-knob.sc.jpg" alt="sample-knob.sc" width="100%"></a><br><a href="sample-knob.sc"><code>sample-knob.sc</code></a> — 곡면이 많은 노브 부품<br><sub>SolidCraft · sample-knob · format 93 · mm · 143.2 KB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample-legacy.solidcraft.jpg"><img src="gallery/sample-legacy.solidcraft.jpg" alt="sample-legacy.solidcraft" width="100%"></a><br><a href="sample-legacy.solidcraft"><code>sample-legacy.solidcraft</code></a> — 예전 확장자 .solidcraft<br><sub>SolidCraft · sample-legacy · format 93 · mm · 7.9 KB</sub></td>
<td width="50%"></td>
</tr>
</table>

<a id="robot"></a>

## 로봇 · Robots (URDF · xacro · SDF)

링크·조인트 트리와 3D 모델. 조인트 슬라이더로 자세를 바꿀 수 있고, 문제가 있는 모델은 진단 목록을 보여 줍니다.

<table>
<tr>
<td width="50%" valign="top"><a href="gallery/sample-arm.urdf.jpg"><img src="gallery/sample-arm.urdf.jpg" alt="sample-arm.urdf" width="100%"></a><br><a href="sample-arm.urdf"><code>sample-arm.urdf</code></a> — 6축 로봇 팔<br><sub>URDF · six_axis_arm · 링크 9 · 조인트 8 · 자유도 6 · 0.680 × 0.280 × 0.835 m · 4.7 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/sample-mobile.urdf.jpg"><img src="gallery/sample-mobile.urdf.jpg" alt="sample-mobile.urdf" width="100%"></a><br><a href="sample-mobile.urdf"><code>sample-mobile.urdf</code></a> — 차동 구동 이동 로봇<br><sub>URDF · diff_drive_base · 링크 9 · 조인트 8 · 자유도 5 · 0.545 × 0.476 × 0.440 m · 4.7 KB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample-gripper.urdf.jpg"><img src="gallery/sample-gripper.urdf.jpg" alt="sample-gripper.urdf" width="100%"></a><br><a href="sample-gripper.urdf"><code>sample-gripper.urdf</code></a> — mimic 조인트 그리퍼<br><sub>URDF · mimic_gripper · 링크 6 · 조인트 5 · 자유도 1 · ≈ 0.120 × 0.080 × 0.190 m · 3.4 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/sample-large.urdf.jpg"><img src="gallery/sample-large.urdf.jpg" alt="sample-large.urdf" width="100%"></a><br><a href="sample-large.urdf"><code>sample-large.urdf</code></a> — 링크 141개 큰 모델<br><sub>URDF · large_test_robot · 링크 141 · 조인트 140 · 자유도 132 · 3.40 × 1.27 × 3.48 m · 62.5 KB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample-problems.urdf.jpg"><img src="gallery/sample-problems.urdf.jpg" alt="sample-problems.urdf" width="100%"></a><br><a href="sample-problems.urdf"><code>sample-problems.urdf</code></a> — 오류가 있는 URDF — 진단 표시<br><sub>URDF · needs_fixing · 링크 5 · 조인트 7 · 자유도 2 · 0.600 × 0.340 × 0.520 m · 2.4 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/sample-robot.urdf.xacro.jpg"><img src="gallery/sample-robot.urdf.xacro.jpg" alt="sample-robot.urdf.xacro" width="100%"></a><br><a href="sample-robot.urdf.xacro"><code>sample-robot.urdf.xacro</code></a> — xacro 로버 (매크로 전개)<br><sub>xacro · xacro_rover · 링크 12 · 조인트 11 · 자유도 9 · ≈ 0.677 × 0.498 × 0.380 m · 9.0 KB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample-include.xacro.jpg"><img src="gallery/sample-include.xacro.jpg" alt="sample-include.xacro" width="100%"></a><br><a href="sample-include.xacro"><code>sample-include.xacro</code></a> — include를 쓰는 xacro<br><sub>xacro · sensor_tower · 링크 3 · 조인트 2 · 자유도 0 · 0.400 × 0.400 × 1.30 m · 2.0 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/sample-macros.xacro.jpg"><img src="gallery/sample-macros.xacro.jpg" alt="sample-macros.xacro" width="100%"></a><br><a href="sample-macros.xacro"><code>sample-macros.xacro</code></a> — 매크로만 정의한 xacro<br><sub>xacro · 매크로 3 · include 0 · 링크 없음 · 1.2 KB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample-model.sdf.jpg"><img src="gallery/sample-model.sdf.jpg" alt="sample-model.sdf" width="100%"></a><br><a href="sample-model.sdf"><code>sample-model.sdf</code></a> — Gazebo SDF 1.11 모델<br><sub>SDF 1.11 · feature_test · 링크 13 · 조인트 12 · 자유도 12 · ≈ 1.20 × 0.800 × 0.380 m · 9.6 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/sample-sdf14.sdf.jpg"><img src="gallery/sample-sdf14.sdf.jpg" alt="sample-sdf14.sdf" width="100%"></a><br><a href="sample-sdf14.sdf"><code>sample-sdf14.sdf</code></a> — SDF 1.4 진자<br><sub>SDF 1.4 · pendulum_14 · 링크 2 · 조인트 2 · 자유도 1 · 0.400 × 0.400 × 1.00 m · 1.5 KB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample-world.world.jpg"><img src="gallery/sample-world.world.jpg" alt="sample-world.world" width="100%"></a><br><a href="sample-world.world"><code>sample-world.world</code></a> — SDF 월드<br><sub>SDF 1.8 월드 · sample_world · 링크 5 · 조인트 0 · 자유도 0 · 0.300 × 0.840 × 0.800 m · 3.9 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/sdf-sensors-world.world.jpg"><img src="gallery/sdf-sensors-world.world.jpg" alt="sdf-sensors-world.world" width="100%"></a><br><a href="sdf-sensors-world.world"><code>sdf-sensors-world.world</code></a> — SDF 1.9 월드 — 센서(카메라·라이다·소나·IMU 등)와 조명을 종류별로, 센서·조명 표와 구성 트리<br><sub>SDF 1.9 월드 · sensor_yard · 링크 6 · 조인트 2 · 자유도 2 · 3.67 × 3.67 × 2.20 m · 14.2 KB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sdf-actors-world.world.jpg"><img src="gallery/sdf-actors-world.world.jpg" alt="sdf-actors-world.world" width="100%"></a><br><a href="sdf-actors-world.world"><code>sdf-actors-world.world</code></a> — SDF 1.6 월드 — 궤적을 걷는 액터, 개체군, 도로<br><sub>SDF 1.6 월드 · plaza · 링크 12 · 조인트 0 · 자유도 0 · ≈ 72.0 × 28.4 × 3.20 m · 10.6 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/sdf-classic-robot.sdf.jpg"><img src="gallery/sdf-classic-robot.sdf.jpg" alt="sdf-classic-robot.sdf" width="100%"></a><br><a href="sdf-classic-robot.sdf"><code>sdf-classic-robot.sdf</code></a> — Gazebo Classic 로봇 모델 (플러그인 매개변수, 센서)<br><sub>SDF 1.6 · patrol_bot · 링크 4 · 조인트 3 · 자유도 5 · 0.850 × 0.600 × 0.690 m · 7.3 KB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample-chemical.sdf.jpg"><img src="gallery/sample-chemical.sdf.jpg" alt="sample-chemical.sdf" width="100%"></a><br><a href="sample-chemical.sdf"><code>sample-chemical.sdf</code></a> — 같은 확장자의 화학 SD 파일 — 내용으로 판별해 분자 보기로 열고 툴바의 <b>분야</b> 메뉴로 전환<br><sub>MDL SD file · 1 / 4 · H₂O · 18.02 g/mol · 원자 3 · 1.9 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/sample-binary.sdf.jpg"><img src="gallery/sample-binary.sdf.jpg" alt="sample-binary.sdf" width="100%"></a><br><a href="sample-binary.sdf"><code>sample-binary.sdf</code></a> — 같은 확장자의 바이너리 .sdf — 파일 정보<br><sub>바이너리 .sdf · 8.0 KB</sub></td>
</tr>
</table>

<a id="sim"></a>

## 시뮬레이션 · 동역학 · Simulation and dynamics

MuJoCo · Webots · Adams · CoppeliaSim 모델은 로봇 장면(조인트 슬라이더)으로, Simulink는 블록 다이어그램으로 보여 줍니다. 어떤 모델도 시뮬레이션하지 않습니다. `.xml` `.proto` `.mdl`처럼 여러 분야가 쓰는 확장자는 내용으로 판별하고 툴바의 **분야** 메뉴로 바꿉니다. 모든 샘플은 스크립트로 만든 합성 파일입니다.

<table>
<tr>
<td width="50%" valign="top"><a href="gallery/sample-mujoco.mjcf.jpg"><img src="gallery/sample-mujoco.mjcf.jpg" alt="sample-mujoco.mjcf" width="100%"></a><br><a href="sample-mujoco.mjcf"><code>sample-mujoco.mjcf</code></a> — MuJoCo 로봇 팔 (기본값 클래스, 메시는 📁로 <code>sim/</code>, 액추에이터·센서 표)<br><sub>MJCF · sample_arm · 링크 10 · 조인트 8 · 자유도 15 · ≈ 1.04 × 0.570 × 0.830 m · 4.8 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/sample-mujoco-cartpole.xml.jpg"><img src="gallery/sample-mujoco-cartpole.xml.jpg" alt="sample-mujoco-cartpole.xml" width="100%"></a><br><a href="sample-mujoco-cartpole.xml"><code>sample-mujoco-cartpole.xml</code></a> — <code>.xml</code>로 저장된 MuJoCo 카트-폴 — 내용으로 MJCF 판별<br><sub>MJCF · cart_pole · 링크 2 · 조인트 2 · 자유도 2 · 3.04 × 0.300 × 1.02 m · 1000 B</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample-pid.slx.jpg"><img src="gallery/sample-pid.slx.jpg" alt="sample-pid.slx" width="100%"></a><br><a href="sample-pid.slx"><code>sample-pid.slx</code></a> — Simulink 모델 (.slx) — 블록 다이어그램, 솔버 정보, 썸네일, Stateflow 목록<br><sub>SLX · sample_loop · 블록 8 / 전체 19 · 4.5 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/sample-pid-textpkg.mdl.jpg"><img src="gallery/sample-pid-textpkg.mdl.jpg" alt="sample-pid-textpkg.mdl" width="100%"></a><br><a href="sample-pid-textpkg.mdl"><code>sample-pid-textpkg.mdl</code></a> — OPC 텍스트 패키지로 저장된 Simulink .mdl<br><sub>MDL (OPC 텍스트 패키지) · sample_loop · 블록 8 / 전체 19 · 9.1 KB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample-spring-mass.mdl.jpg"><img src="gallery/sample-spring-mass.mdl.jpg" alt="sample-spring-mass.mdl" width="100%"></a><br><a href="sample-spring-mass.mdl"><code>sample-spring-mass.mdl</code></a> — 텍스트 형식 Simulink .mdl (스프링-질량계)<br><sub>MDL · spring_mass · 블록 7 / 전체 13 · 3.9 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/sample-source-engine.mdl.jpg"><img src="gallery/sample-source-engine.mdl.jpg" alt="sample-source-engine.mdl" width="100%"></a><br><a href="sample-source-engine.mdl"><code>sample-source-engine.mdl</code></a> — Simulink가 아닌 .mdl (게임 엔진 모델) — 파일 정보<br><sub>Unknown binary data · 472 B</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample-pendulum.adm.jpg"><img src="gallery/sample-pendulum.adm.jpg" alt="sample-pendulum.adm" width="100%"></a><br><a href="sample-pendulum.adm"><code>sample-pendulum.adm</code></a> — Adams/Solver 데이터셋 — 이중 진자, GRAPHICS 형상, 조인트 슬라이더<br><sub>Adams · ADAMS/View model: double pendulum with a sliding base (synthetic sample) · 링크 4 · 조인트 3 · 자유도 3 · 0.800 × 0.110 × 0.610 m · 3.8 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/sample-recurdyn.rdyn.jpg"><img src="gallery/sample-recurdyn.rdyn.jpg" alt="sample-recurdyn.rdyn" width="100%"></a><br><a href="sample-recurdyn.rdyn"><code>sample-recurdyn.rdyn</code></a> — RecurDyn 모델 — 공개되지 않은 형식이라 파일 정보와 내장 그림만<br><sub>Unknown binary data · 579 B</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample-scene.ttt.jpg"><img src="gallery/sample-scene.ttt.jpg" alt="sample-scene.ttt" width="100%"></a><br><a href="sample-scene.ttt"><code>sample-scene.ttt</code></a> — CoppeliaSim 장면 — 오브젝트 트리, 셰이프 메시<br><sub>CoppeliaSim .ttt · CoppeliaSim scene · 링크 11 · 조인트 2 · 자유도 0 · 2.00 × 2.00 × 0.670 m · 11.3 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/sample-gripper.ttm.jpg"><img src="gallery/sample-gripper.ttm.jpg" alt="sample-gripper.ttm" width="100%"></a><br><a href="sample-gripper.ttm"><code>sample-gripper.ttm</code></a> — CoppeliaSim 모델 — 그리퍼<br><sub>CoppeliaSim .ttm · CoppeliaSim model · 링크 6 · 조인트 2 · 자유도 0 · 0.100 × 0.040 × 0.090 m · 66.3 KB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample-rover.wbt.jpg"><img src="gallery/sample-rover.wbt.jpg" alt="sample-rover.wbt" width="100%"></a><br><a href="sample-rover.wbt"><code>sample-rover.wbt</code></a> — Webots 월드 (R2023b) — 장치, 조인트, PROTO 자리 표시 상자 (📁로 <code>sim/protos/</code>)<br><sub>Webots R2023b · rover · 링크 8 · 조인트 3 · 자유도 3 · ≈ 3.00 × 3.00 × 0.390 m · 4.3 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/sample-yup-r2021b.wbt.jpg"><img src="gallery/sample-yup-r2021b.wbt.jpg" alt="sample-yup-r2021b.wbt" width="100%"></a><br><a href="sample-yup-r2021b.wbt"><code>sample-yup-r2021b.wbt</code></a> — Webots R2021b 월드 (Y-up → Z-up 변환)<br><sub>Webots R2021b · pendulum · 링크 3 · 조인트 1 · 자유도 1 · 0.360 × 0.120 × 0.660 m · 1019 B</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample-gripper-arm.proto.jpg"><img src="gallery/sample-gripper-arm.proto.jpg" alt="sample-gripper-arm.proto" width="100%"></a><br><a href="sample-gripper-arm.proto"><code>sample-gripper-arm.proto</code></a> — Webots PROTO 파일 — 인터페이스 필드와 기본값의 본체<br><sub>Webots PROTO R2023b · SampleGripperArm · 링크 3 · 조인트 2 · 자유도 2 · 0.080 × 0.080 × 0.275 m · 2.3 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/sample-telemetry.proto.jpg"><img src="gallery/sample-telemetry.proto.jpg" alt="sample-telemetry.proto" width="100%"></a><br><a href="sample-telemetry.proto"><code>sample-telemetry.proto</code></a> — Protocol Buffers 스키마 — 내용으로 판별해 스키마 트리로<br><sub>Protocol Buffers · proto3 · 메시지 5 · 1.1 KB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample-generic.xml.jpg"><img src="gallery/sample-generic.xml.jpg" alt="sample-generic.xml" width="100%"></a><br><a href="sample-generic.xml"><code>sample-generic.xml</code></a> — 일반 XML — 요소 트리와 검색<br><sub>XML · &lt;benchConfig&gt; · 요소 16 · 926 B</sub></td>
<td width="50%"></td>
</tr>
</table>

<a id="cad2d"></a>

## 2D CAD · DXF · DWF

모형·배치 보기, 레이어 켜고 끄기, 선 굵기(LW) 표시.

<table>
<tr>
<td width="50%" valign="top"><a href="gallery/sample.dxf.jpg"><img src="gallery/sample.dxf.jpg" alt="sample.dxf" width="100%"></a><br><a href="sample.dxf"><code>sample.dxf</code></a> — DXF (AutoCAD 2018, 보기 3개)<br><sub>DXF · AutoCAD 2018 (AC1032) · 보기 3개 · 96.9 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/sample-binary.dxf.jpg"><img src="gallery/sample-binary.dxf.jpg" alt="sample-binary.dxf" width="100%"></a><br><a href="sample-binary.dxf"><code>sample-binary.dxf</code></a> — 바이너리 DXF<br><sub>DXF · AutoCAD 2013 (AC1027) · 46.0 KB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample-r12.dxf.jpg"><img src="gallery/sample-r12.dxf.jpg" alt="sample-r12.dxf" width="100%"></a><br><a href="sample-r12.dxf"><code>sample-r12.dxf</code></a> — R12 DXF, 한글 코드페이지 949 ¹<br><sub>DXF · R11/R12 (AC1009) · 보기 2개 · 20.5 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/cad2d__dimensions.dxf.jpg"><img src="gallery/cad2d__dimensions.dxf.jpg" alt="cad2d/dimensions.dxf" width="100%"></a><br><a href="cad2d/dimensions.dxf"><code>cad2d/dimensions.dxf</code></a> — 치수<br><sub>DXF · AutoCAD 2018 (AC1032) · 76.5 KB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/cad2d__hatches.dxf.jpg"><img src="gallery/cad2d__hatches.dxf.jpg" alt="cad2d/hatches.dxf" width="100%"></a><br><a href="cad2d/hatches.dxf"><code>cad2d/hatches.dxf</code></a> — 해치<br><sub>DXF · AutoCAD 2018 (AC1032) · 70.0 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/sample.dwf.jpg"><img src="gallery/sample.dwf.jpg" alt="sample.dwf" width="100%"></a><br><a href="sample.dwf"><code>sample.dwf</code></a> — DWF 6 패키지<br><sub>DWF · DWF 06.00 package · 보기 2개 · 16.3 KB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample.dwfx.jpg"><img src="gallery/sample.dwfx.jpg" alt="sample.dwfx" width="100%"></a><br><a href="sample.dwfx"><code>sample.dwfx</code></a> — DWFx (XPS)<br><sub>DWFx · DWFx (XPS) · 보기 2개 · 10.2 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/sample-legacy.dwf.jpg"><img src="gallery/sample-legacy.dwf.jpg" alt="sample-legacy.dwf" width="100%"></a><br><a href="sample-legacy.dwf"><code>sample-legacy.dwf</code></a> — 예전 DWF 0.55<br><sub>DWF · DWF V00.55 · 272 B</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample-thumbonly.dwf.jpg"><img src="gallery/sample-thumbonly.dwf.jpg" alt="sample-thumbonly.dwf" width="100%"></a><br><a href="sample-thumbonly.dwf"><code>sample-thumbonly.dwf</code></a> — 썸네일만 있는 DWF<br><sub>DWF · DWF 06.00 package · 8.3 KB</sub></td>
<td width="50%"></td>
</tr>
</table>

¹ EUC-KR 같은 한국어 레거시 인코딩 파일은 **File Preview 패널**에서 연 화면입니다. Orca 편집기 탭은 텍스트 파일 내용을 UTF-8로 디코딩해 플러그인에 넘기므로 편집기 탭에서는 글자가 �로 바뀝니다. 이때 미리보기 위에 안내 막대가 나타나며, **원본 파일 열기…**로 같은 파일을 고르면 원래 인코딩으로 다시 열고 **UTF-8로 저장…**으로 UTF-8 사본을 만들 수 있습니다 (아래 그림). 패널은 파일 바이트를 그대로 받아 인코딩을 감지합니다.

<a id="ecad"></a>

## KiCad · SolidWorks · EPLAN

KiCad는 회로도·PCB를 직접 그리고, SolidWorks·EPLAN은 파일 안의 미리보기와 정보를 보여 줍니다.

<table>
<tr>
<td width="50%" valign="top"><a href="gallery/sample.kicad_sch.jpg"><img src="gallery/sample.kicad_sch.jpg" alt="sample.kicad_sch" width="100%"></a><br><a href="sample.kicad_sch"><code>sample.kicad_sch</code></a> — KiCad 회로도<br><sub>회로도 · KiCad 8 · 심볼 19개 · A4 · KiCad Preview test · 41.0 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/sample-power.kicad_sch.jpg"><img src="gallery/sample-power.kicad_sch.jpg" alt="sample-power.kicad_sch" width="100%"></a><br><a href="sample-power.kicad_sch"><code>sample-power.kicad_sch</code></a> — 전원 회로도<br><sub>회로도 · KiCad 8 · 심볼 2개 · A5 · Power supply · 5.5 KB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/kicad-project__demo.kicad_sch.jpg"><img src="gallery/kicad-project__demo.kicad_sch.jpg" alt="kicad-project/demo.kicad_sch" width="100%"></a><br><a href="kicad-project/demo.kicad_sch"><code>kicad-project/demo.kicad_sch</code></a> — 계층 시트가 있는 회로도<br><sub>회로도 · KiCad 8 · 심볼 0개 · A4 · Hierarchy demo · 3.9 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/sample.kicad_pcb.jpg"><img src="gallery/sample.kicad_pcb.jpg" alt="sample.kicad_pcb" width="100%"></a><br><a href="sample.kicad_pcb"><code>sample.kicad_pcb</code></a> — KiCad PCB (구리 4층)<br><sub>PCB · KiCad 8 · 구리 4층 · 풋프린트 8개 · 트랙 14 · 비아 4 · 넷 5개 · 22.6 KB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample.kicad_mod.jpg"><img src="gallery/sample.kicad_mod.jpg" alt="sample.kicad_mod" width="100%"></a><br><a href="sample.kicad_mod"><code>sample.kicad_mod</code></a> — 풋프린트<br><sub>풋프린트 QFN-16-1EP_3x3mm_P0.65mm · 패드 25개 · 7.0 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/sample.kicad_sym.jpg"><img src="gallery/sample.kicad_sym.jpg" alt="sample.kicad_sym" width="100%"></a><br><a href="sample.kicad_sym"><code>sample.kicad_sym</code></a> — 심볼 라이브러리<br><sub>R · Resistor · 라이브러리 9개 심볼</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample.kicad_pro.jpg"><img src="gallery/sample.kicad_pro.jpg" alt="sample.kicad_pro" width="100%"></a><br><a href="sample.kicad_pro"><code>sample.kicad_pro</code></a> — 프로젝트 파일<br><sub>sample.kicad_pro · 시트 2개 · 넷 클래스 2개 · 4.3 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/sample.sldprt.jpg"><img src="gallery/sample.sldprt.jpg" alt="sample.sldprt" width="100%"></a><br><a href="sample.sldprt"><code>sample.sldprt</code></a> — SolidWorks 파트<br><sub>SolidWorks 파트 · SolidWorks 2024 · 4.2 KB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample-2014.sldprt.jpg"><img src="gallery/sample-2014.sldprt.jpg" alt="sample-2014.sldprt" width="100%"></a><br><a href="sample-2014.sldprt"><code>sample-2014.sldprt</code></a> — SolidWorks 2014 파트<br><sub>SolidWorks 파트 · SolidWorks 2014 · 6.5 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/sample.sldasm.jpg"><img src="gallery/sample.sldasm.jpg" alt="sample.sldasm" width="100%"></a><br><a href="sample.sldasm"><code>sample.sldasm</code></a> — SolidWorks 어셈블리<br><sub>SolidWorks 어셈블리 · SolidWorks 2025 · 3.9 KB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample.slddrw.jpg"><img src="gallery/sample.slddrw.jpg" alt="sample.slddrw" width="100%"></a><br><a href="sample.slddrw"><code>sample.slddrw</code></a> — SolidWorks 도면<br><sub>SolidWorks 도면 · SolidWorks 2024 · 3.5 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/sample.elk.jpg"><img src="gallery/sample.elk.jpg" alt="sample.elk" width="100%"></a><br><a href="sample.elk"><code>sample.elk</code></a> — EPLAN 프로젝트<br><sub>EPLAN 프로젝트 · DB 18.0 · 44 B</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample.zw1.jpg"><img src="gallery/sample.zw1.jpg" alt="sample.zw1" width="100%"></a><br><a href="sample.zw1"><code>sample.zw1</code></a> — EPLAN 프로젝트 백업<br><sub>EPLAN 프로젝트 백업 · EPLAN 2026.0.3 · 1.0 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/sample.edz.jpg"><img src="gallery/sample.edz.jpg" alt="sample.edz" width="100%"></a><br><a href="sample.edz"><code>sample.edz</code></a> — EPLAN Data Portal 부품 패키지<br><sub>EPLAN Data Portal 부품 패키지 · 부품 1개 · 2.6 KB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample-zip.edz.jpg"><img src="gallery/sample-zip.edz.jpg" alt="sample-zip.edz" width="100%"></a><br><a href="sample-zip.edz"><code>sample-zip.edz</code></a> — ZIP으로 묶은 .edz<br><sub>EPLAN Data Portal 부품 패키지 · 부품 1개 · 2.8 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/sample-terminal.ema.jpg"><img src="gallery/sample-terminal.ema.jpg" alt="sample-terminal.ema" width="100%"></a><br><a href="sample-terminal.ema"><code>sample-terminal.ema</code></a> — EPLAN 윈도우 매크로<br><sub>EPLAN WindowMacro · Orca-Terminal · EPLAN 2.9.0 · 표현 형식 1 · 변형 A · 선 8 · 호 3 · 곡선 1 · 문자 4 · 3.1 KB</sub></td>
</tr>
</table>

<a id="spice"></a>

## SPICE · PSpice 시뮬레이션

ngspice(WebAssembly)로 회로를 실제로 시뮬레이션합니다. PSpice 문법(.STEP, .PROBE, .LIB nom.lib 등)은 실행 전에 ngspice 형식으로 바꿉니다. 그래프에 마우스를 올리면 값이 나옵니다.

<table>
<tr>
<td width="50%" valign="top"><a href="gallery/sample.cir.jpg"><img src="gallery/sample.cir.jpg" alt="sample.cir" width="100%"></a><br><a href="sample.cir"><code>sample.cir</code></a> — PSpice 회로 — 과도·AC 해석<br><sub>SPICE 회로 · PSpice · 소자 8 · 노드 6 · 719 B</sub></td>
<td width="50%" valign="top"><a href="gallery/sample-ngspice.sp.jpg"><img src="gallery/sample-ngspice.sp.jpg" alt="sample-ngspice.sp" width="100%"></a><br><a href="sample-ngspice.sp"><code>sample-ngspice.sp</code></a> — .control 스크립트가 있는 ngspice 회로<br><sub>SPICE 회로 · ngspice · 소자 11 · 노드 7 · 388 B</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample-rectifier.cir.jpg"><img src="gallery/sample-rectifier.cir.jpg" alt="sample-rectifier.cir" width="100%"></a><br><a href="sample-rectifier.cir"><code>sample-rectifier.cir</code></a> — 외부 모델 라이브러리가 필요한 정류 회로 — 라이브러리를 고르기 전 화면<br><sub>SPICE 회로 · PSpice · 소자 10 · 노드 5 · 368 B</sub></td>
<td width="50%" valign="top"><a href="gallery/sample-models.lib.jpg"><img src="gallery/sample-models.lib.jpg" alt="sample-models.lib" width="100%"></a><br><a href="sample-models.lib"><code>sample-models.lib</code></a> — PSpice 모델 라이브러리 (모델 4 · 서브회로 1)<br><sub>SPICE 모델 라이브러리 · PSpice · 모델 4 · 서브회로 1 · 501 B</sub></td>
</tr>
</table>

**시뮬레이션 결과 · Simulation results**

<table>
<tr>
<td width="50%" valign="top"><a href="gallery/spice-ac-hover.jpg"><img src="gallery/spice-ac-hover.jpg" alt="spice-ac-hover.jpg" width="100%"></a><br><code>sample.cir</code> AC 해석 — <code>.STEP PARAM GAIN</code> 3회 스윕, 이득(dB)·위상 패널과 마우스 위치의 값</td>
<td width="50%" valign="top"><a href="gallery/spice-rectifier-library.jpg"><img src="gallery/spice-rectifier-library.jpg" alt="spice-rectifier-library.jpg" width="100%"></a><br><code>sample-rectifier.cir</code>에 <code>sample-models.lib</code>를 지정해 시뮬레이션한 결과 (과도 해석)</td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/spice-operating-point.jpg"><img src="gallery/spice-operating-point.jpg" alt="spice-operating-point.jpg" width="100%"></a><br><code>sample-ngspice.sp</code> 동작점(.OP) 결과 표</td>
<td width="50%"></td>
</tr>
</table>

<a id="orcad"></a>

## OrCAD

OrCAD Capture 프로젝트(.opj)는 프로젝트 트리와 연결된 파일 목록을 보여 줍니다. Capture 회로도(.dsn)와 Allegro 보드(.brd) 정보도 읽습니다.

<table>
<tr>
<td width="50%" valign="top"><a href="gallery/sample.opj.jpg"><img src="gallery/sample.opj.jpg" alt="sample.opj" width="100%"></a><br><a href="sample.opj"><code>sample.opj</code></a> — OrCAD Capture 프로젝트<br><sub>OrCAD Capture · 프로젝트 · DEMO · 파일 10개</sub></td>
<td width="50%"></td>
</tr>
</table>

<a id="altium"></a>

## Altium Designer

`altium/`의 합성 예제(스크립트 `tools/make-altium-samples.mjs`로 생성, 일반적인 이름만 사용)입니다. 회로도는 부품을 누르면 속성이, ☰ 패널에 부품(BOM)·넷 표가 나오고, 📁로 `altium/` 폴더를 주면 시트 심볼로 하위 시트를 엽니다. 보드는 레이어를 켜고 끄고 뒤집어 볼 수 있습니다.

<table>
<tr>
<td width="50%" valign="top"><a href="gallery/altium__Top.SchDoc.jpg"><img src="gallery/altium__Top.SchDoc.jpg" alt="altium/Top.SchDoc" width="100%"></a><br><a href="altium/Top.SchDoc"><code>altium/Top.SchDoc</code></a> — 최상위 시트 — 시트 심볼 2개, 포트, 버스, 노트, 내장 이미지<br><sub>회로도 · Altium · A4 · 부품 1개 · 넷 8개 · 10.0 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/altium__Sensor.SchDoc.jpg"><img src="gallery/altium__Sensor.SchDoc.jpg" alt="altium/Sensor.SchDoc" width="100%"></a><br><a href="altium/Sensor.SchDoc"><code>altium/Sensor.SchDoc</code></a> — 하위 시트 — 2파트 OP 앰프(U3A·U3B), 버스 엔트리, 한국어 텍스트<br><sub>회로도 · Altium · A3 · 부품 5개 · 넷 13개 · 16.5 KB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/altium__Demo.SchLib.jpg"><img src="gallery/altium__Demo.SchLib.jpg" alt="altium/Demo.SchLib" width="100%"></a><br><a href="altium/Demo.SchLib"><code>altium/Demo.SchLib</code></a> — 회로도 라이브러리 — 부품 6개, 파트·표시 모드 전환, 핀 표<br><sub>Resistor · Resistor · 라이브러리 부품 6개</sub></td>
<td width="50%" valign="top"><a href="gallery/altium__Demo.IntLib.jpg"><img src="gallery/altium__Demo.IntLib.jpg" alt="altium/Demo.IntLib" width="100%"></a><br><a href="altium/Demo.IntLib"><code>altium/Demo.IntLib</code></a> — 통합 라이브러리 — 심볼, 파라미터, 연결된 풋프린트<br><sub>Resistor · Resistor · 통합 라이브러리 · 부품 6개</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/altium__Demo.PcbDoc.jpg"><img src="gallery/altium__Demo.PcbDoc.jpg" alt="altium/Demo.PcbDoc" width="100%"></a><br><a href="altium/Demo.PcbDoc"><code>altium/Demo.PcbDoc</code></a> — 4층 보드 — 레이어 목록, 패드·비아·폴리곤, 부품·넷 표<br><sub>PCB · Altium · 구리 4층 · 부품 7개 · 트랙 47 · 비아 7 · 넷 7개 · 33.5 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/altium__Demo.PcbLib.jpg"><img src="gallery/altium__Demo.PcbLib.jpg" alt="altium/Demo.PcbLib" width="100%"></a><br><a href="altium/Demo.PcbLib"><code>altium/Demo.PcbLib</code></a> — 풋프린트 라이브러리 — 8개, 패드 표<br><sub>테스트_패드 · 패드 2개 · PCB 라이브러리 · 풋프린트 8개</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/altium__Demo.PrjPcb.jpg"><img src="gallery/altium__Demo.PrjPcb.jpg" alt="altium/Demo.PrjPcb" width="100%"></a><br><a href="altium/Demo.PrjPcb"><code>altium/Demo.PrjPcb</code></a> — 프로젝트 — 문서, 파라미터, 변형, 출력, 계층<br><sub>Altium 프로젝트 · 문서 10개 · 2.4 KB</sub></td>
<td width="50%"></td>
</tr>
</table>

<a id="usd"></a>

## Isaac Sim · OpenUSD

USDA·USDC(바이너리)·USDZ 스테이지를 합성해 3D로 보여 주고, 프림 트리, 물리(아티큘레이션·조인트·드라이브·콜라이더), 스테이지 정보, 참조 레이어를 탭으로 나눠 표시합니다.

<table>
<tr>
<td width="50%" valign="top"><a href="gallery/sample.usda.jpg"><img src="gallery/sample.usda.jpg" alt="sample.usda" width="100%"></a><br><a href="sample.usda"><code>sample.usda</code></a> — 관절 로봇 팔 (Z-up, 회전 조인트·드라이브, Isaac Sim 형식)<br><sub>USD · usda 1.0 · Z-up · m · 프림 25개 · Isaac Sim · 8.2 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/sample.usdc.jpg"><img src="gallery/sample.usdc.jpg" alt="sample.usdc" width="100%"></a><br><a href="sample.usdc"><code>sample.usdc</code></a> — 바이너리 크레이트(USDC) 스테이지<br><sub>USD · crate 0.8.0 · Z-up · cm · 프림 26개 · 관절 4개 · 4.2 KB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample.usdz.jpg"><img src="gallery/sample.usdz.jpg" alt="sample.usdz" width="100%"></a><br><a href="sample.usdz"><code>sample.usdz</code></a> — USDZ 패키지<br><sub>USD · USDZ (crate 0.8.0) · Y-up · m · 프림 7개 · 3.7 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/sample-scene.usd.jpg"><img src="gallery/sample-scene.usd.jpg" alt="sample-scene.usd" width="100%"></a><br><a href="sample-scene.usd"><code>sample-scene.usd</code></a> — 다른 레이어(<code>usd/</code>)를 참조하는 장면 — 📁로 폴더를 지정하면 함께 표시<br><sub>USD · crate 0.8.0 · Z-up · m · 프림 6개 · 관절 1개 · 1.8 KB</sub></td>
</tr>
</table>

**조작 화면 · Interaction**

<table>
<tr>
<td width="50%" valign="top"><a href="gallery/usd-scene-loaded.jpg"><img src="gallery/usd-scene-loaded.jpg" alt="usd-scene-loaded.jpg" width="100%"></a><br><code>sample-scene.usd</code>에 📁로 <code>usd/</code> 폴더를 지정해 참조 레이어까지 합성한 화면</td>
<td width="50%" valign="top"><a href="gallery/usd-physics.jpg"><img src="gallery/usd-physics.jpg" alt="usd-physics.jpg" width="100%"></a><br><code>sample.usda</code> 물리 탭 — 아티큘레이션·조인트 한계·드라이브</td>
</tr>
</table>

<a id="engine"></a>

## Unity · Unreal Engine

Unity YAML 에셋은 계층·인스펙터·3D 배치로, Unreal 패키지는 요약·썸네일·익스포트/임포트 표로 보여 줍니다.

<table>
<tr>
<td width="50%" valign="top"><a href="gallery/sample.unity.jpg"><img src="gallery/sample.unity.jpg" alt="sample.unity" width="100%"></a><br><a href="sample.unity"><code>sample.unity</code></a> — Unity 씬 (기본 도형·조명·카메라·프리팹 인스턴스·FBX 메시)<br><sub>Unity · 씬 · 객체 63개</sub></td>
<td width="50%" valign="top"><a href="gallery/sample.prefab.jpg"><img src="gallery/sample.prefab.jpg" alt="sample.prefab" width="100%"></a><br><a href="sample.prefab"><code>sample.prefab</code></a> — Unity 프리팹<br><sub>Unity · 프리팹 · 객체 11개</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample.mat.jpg"><img src="gallery/sample.mat.jpg" alt="sample.mat" width="100%"></a><br><a href="sample.mat"><code>sample.mat</code></a> — Unity 머티리얼<br><sub>Unity · 머티리얼 · 객체 1개</sub></td>
<td width="50%" valign="top"><a href="gallery/sample.mat.meta.jpg"><img src="gallery/sample.mat.meta.jpg" alt="sample.mat.meta" width="100%"></a><br><a href="sample.mat.meta"><code>sample.mat.meta</code></a> — .meta 파일 (GUID·임포터 설정)<br><sub>Unity .meta · NativeFormatImporter · 44ad1de41e91ae1b5ff18983a6e29c29</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample.anim.jpg"><img src="gallery/sample.anim.jpg" alt="sample.anim" width="100%"></a><br><a href="sample.anim"><code>sample.anim</code></a> — 애니메이션 클립 (커브 그래프)<br><sub>Unity · 애니메이션 클립 · 객체 1개</sub></td>
<td width="50%" valign="top"><a href="gallery/sample.controller.jpg"><img src="gallery/sample.controller.jpg" alt="sample.controller" width="100%"></a><br><a href="sample.controller"><code>sample.controller</code></a> — 애니메이터 컨트롤러 (상태 머신)<br><sub>Unity · 애니메이터 컨트롤러 · 객체 16개</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample-binary.asset.jpg"><img src="gallery/sample-binary.asset.jpg" alt="sample-binary.asset" width="100%"></a><br><a href="sample-binary.asset"><code>sample-binary.asset</code></a> — 바이너리 직렬화 Unity 에셋<br><sub>Unity · 바이너리 직렬화 파일 · 2022.3.1f1 · 객체 4개</sub></td>
<td width="50%" valign="top"><a href="gallery/sample.unitypackage.jpg"><img src="gallery/sample.unitypackage.jpg" alt="sample.unitypackage" width="100%"></a><br><a href="sample.unitypackage"><code>sample.unitypackage</code></a> — Unity 패키지 (파일 트리·미리보기 그림)<br><sub>Unity package · 에셋 16개 · 65.4 KB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample.uasset.jpg"><img src="gallery/sample.uasset.jpg" alt="sample.uasset" width="100%"></a><br><a href="sample.uasset"><code>sample.uasset</code></a> — Unreal 에셋 (UE5 형식, 썸네일)<br><sub>Unreal 에셋 · SM_DemoCrate (StaticMesh) · UE 5.4.4</sub></td>
<td width="50%" valign="top"><a href="gallery/sample.umap.jpg"><img src="gallery/sample.umap.jpg" alt="sample.umap" width="100%"></a><br><a href="sample.umap"><code>sample.umap</code></a> — Unreal 레벨 (UE4 형식, 액터 목록)<br><sub>Unreal 맵 · Courtyard (World) · UE 4.27.2</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample.uproject.jpg"><img src="gallery/sample.uproject.jpg" alt="sample.uproject" width="100%"></a><br><a href="sample.uproject"><code>sample.uproject</code></a> — Unreal 프로젝트 파일<br><sub>Unreal 프로젝트 · UE 5.4</sub></td>
<td width="50%" valign="top"><a href="gallery/sample.uplugin.jpg"><img src="gallery/sample.uplugin.jpg" alt="sample.uplugin" width="100%"></a><br><a href="sample.uplugin"><code>sample.uplugin</code></a> — Unreal 플러그인 설명 파일<br><sub>Unreal 플러그인 · Demo Tools · 1.3.0 · UE 5.4.0</sub></td>
</tr>
</table>

**조작 화면 · Interaction**

<table>
<tr>
<td width="50%" valign="top"><a href="gallery/unity-3d-folder.jpg"><img src="gallery/unity-3d-folder.jpg" alt="unity-3d-folder.jpg" width="100%"></a><br><code>sample.unity</code>에 📁로 <code>unity/</code> 프로젝트 폴더를 지정 — 머티리얼 색과 FBX 모델(<code>Demo.fbx</code>)의 실제 메시까지 푼 3D 배치</td>
<td width="50%" valign="top"><a href="gallery/unity-package-previews.jpg"><img src="gallery/unity-package-previews.jpg" alt="unity-package-previews.jpg" width="100%"></a><br><code>sample.unitypackage</code> 미리보기 그림 목록</td>
</tr>
</table>

<a id="pointcloud"></a>

## 점군 · 복셀 · 깊이 맵 · Point clouds, voxels, depth maps

점군은 RGB·높이·반사 강도·분류 등으로 색을 바꾸고 점 크기를 조절할 수 있습니다. NumPy 배열은 모양에 따라 깊이 맵 이미지·점군·복셀로 보여 줍니다.

<table>
<tr>
<td width="50%" valign="top"><a href="gallery/sample.pcd.jpg"><img src="gallery/sample.pcd.jpg" alt="sample.pcd" width="100%"></a><br><a href="sample.pcd"><code>sample.pcd</code></a> — PCD (ascii, RGB)<br><sub>PCD v0.7 · ascii · 점 5,777개 · 119.9 × 120 × 43.66 (저장된 단위) · 215.6 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/sample-binary.pcd.jpg"><img src="gallery/sample-binary.pcd.jpg" alt="sample-binary.pcd" width="100%"></a><br><a href="sample-binary.pcd"><code>sample-binary.pcd</code></a> — PCD (binary)<br><sub>PCD v0.7 · binary · 점 11,996개 · 8.467 × 4.6 × 3.5 (저장된 단위) · 192.2 KB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample-compressed.pcd.jpg"><img src="gallery/sample-compressed.pcd.jpg" alt="sample-compressed.pcd" width="100%"></a><br><a href="sample-compressed.pcd"><code>sample-compressed.pcd</code></a> — PCD (binary_compressed)<br><sub>PCD v0.7 · binary_compressed · 점 5,777개 · 119.9 × 120 × 43.66 (저장된 단위) · 162.7 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/sample.las.jpg"><img src="gallery/sample.las.jpg" alt="sample.las" width="100%"></a><br><a href="sample.las"><code>sample.las</code></a> — LAS 1.2 지형 (분류·강도·RGB)<br><sub>LAS 1.2 · format 3 · 점 11,554개 · 120 × 120 × 46.99 m · 384.2 KB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample.laz.jpg"><img src="gallery/sample.laz.jpg" alt="sample.laz" width="100%"></a><br><a href="sample.laz"><code>sample.laz</code></a> — LAZ (같은 점군을 압축)<br><sub>LAZ 1.2 · format 3 · 점 11,554개 · 120 × 120 × 46.99 m · 128.7 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/sample-v14.las.jpg"><img src="gallery/sample-v14.las.jpg" alt="sample-v14.las" width="100%"></a><br><a href="sample-v14.las"><code>sample-v14.las</code></a> — LAS 1.4 형식 7 (좌표계 WKT·추가 필드)<br><sub>LAS 1.4 · format 7 · 점 2,889개 · 119.9 × 119.9 × 43.67 m · 108.0 KB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample-points.ply.jpg"><img src="gallery/sample-points.ply.jpg" alt="sample-points.ply" width="100%"></a><br><a href="sample-points.ply"><code>sample-points.ply</code></a> — 점만 있는 PLY<br><sub>PLY · binary LE · 점 6,000개 · 29.6 × 32.69 × 1.632 (저장된 단위) · 111.6 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/sample.vox.jpg"><img src="gallery/sample.vox.jpg" alt="sample.vox" width="100%"></a><br><a href="sample.vox"><code>sample.vox</code></a> — MagicaVoxel 복셀 모델<br><sub>MagicaVoxel v200 · 모델 2 · 복셀 1,666 · 삼각형 2,784 · 정점 5,568 · 부품 2 · 25 × 11 × 24 복셀 · 8.1 KB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample-depth.npy.jpg"><img src="gallery/sample-depth.npy.jpg" alt="sample-depth.npy" width="100%"></a><br><a href="sample-depth.npy"><code>sample-depth.npy</code></a> — 깊이 맵 (H×W float32)<br><sub>NumPy .npy · v1.0 · 76.8 K params · 300.1 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/sample-voxels.npy.jpg"><img src="gallery/sample-voxels.npy.jpg" alt="sample-voxels.npy" width="100%"></a><br><a href="sample-voxels.npy"><code>sample-voxels.npy</code></a> — 점유 격자 (D×H×W bool)<br><sub>NumPy .npy · v1.0 · 32.8 K params · 32.1 KB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample-points.npy.jpg"><img src="gallery/sample-points.npy.jpg" alt="sample-points.npy" width="100%"></a><br><a href="sample-points.npy"><code>sample-points.npy</code></a> — 점군 배열 (N×6)<br><sub>NumPy .npy · v1.0 · 15.3 K params · 59.8 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/sample-scene.npz.jpg"><img src="gallery/sample-scene.npz.jpg" alt="sample-scene.npz" width="100%"></a><br><a href="sample-scene.npz"><code>sample-scene.npz</code></a> — 깊이·RGB·점군을 묶은 .npz<br><sub>NumPy .npz · 3 arrays · compressed · 85.3 K params · 70.5 KB</sub></td>
</tr>
</table>

**조작 화면 · Interaction**

<table>
<tr>
<td width="50%" valign="top"><a href="gallery/las-classification.jpg"><img src="gallery/las-classification.jpg" alt="las-classification.jpg" width="100%"></a><br><code>sample.las</code>를 ASPRS 분류 색으로 (범례·점 수)</td>
<td width="50%" valign="top"><a href="gallery/npy-voxels.jpg"><img src="gallery/npy-voxels.jpg" alt="npy-voxels.jpg" width="100%"></a><br><code>sample-voxels.npy</code> 복셀 보기</td>
</tr>
</table>

<a id="gis"></a>

## 지도 데이터 · Map / GIS data

레이어별 벡터 지도(이동·확대, 경위선, 축척), 클릭하면 속성 팝업, 정렬·필터되는 속성 표. 배경 지도는 없습니다(미리보기에 네트워크가 없음). 모든 지형지물은 가상의 데이터입니다.

<table>
<tr>
<td width="50%" valign="top"><a href="gallery/sample.geojson.jpg"><img src="gallery/sample.geojson.jpg" alt="sample.geojson" width="100%"></a><br><a href="sample.geojson"><code>sample.geojson</code></a> — GeoJSON (점·선·면, 한글 속성)<br><sub>GeoJSON · 7.1 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/sample.topojson.jpg"><img src="gallery/sample.topojson.jpg" alt="sample.topojson" width="100%"></a><br><a href="sample.topojson"><code>sample.topojson</code></a> — TopoJSON<br><sub>TopoJSON · 799 B</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample.kml.jpg"><img src="gallery/sample.kml.jpg" alt="sample.kml" width="100%"></a><br><a href="sample.kml"><code>sample.kml</code></a> — KML (폴더·스타일)<br><sub>KML · 샘플 지도 Sample Map · 4.0 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/sample.kmz.jpg"><img src="gallery/sample.kmz.jpg" alt="sample.kmz" width="100%"></a><br><a href="sample.kmz"><code>sample.kmz</code></a> — KMZ (아이콘·이미지 오버레이)<br><sub>KMZ · 샘플 지도 Sample Map · 3.8 KB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample.gpx.jpg"><img src="gallery/sample.gpx.jpg" alt="sample.gpx" width="100%"></a><br><a href="sample.gpx"><code>sample.gpx</code></a> — GPX 트랙·경로·웨이포인트 (고도 프로파일)<br><sub>GPX · 샘플 산행 Sample Hike · 15.2 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/sample.shp.jpg"><img src="gallery/sample.shp.jpg" alt="sample.shp" width="100%"></a><br><a href="sample.shp"><code>sample.shp</code></a> — 셰이프파일 (EPSG:5186, CP949 속성 — 부속 파일은 📁로)<br><sub>Shapefile · 1000 B</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample.dbf.jpg"><img src="gallery/sample.dbf.jpg" alt="sample.dbf" width="100%"></a><br><a href="sample.dbf"><code>sample.dbf</code></a> — dBase 속성 표만 열기<br><sub>dBase · 706 B</sub></td>
<td width="50%" valign="top"><a href="gallery/sample.gpkg.jpg"><img src="gallery/sample.gpkg.jpg" alt="sample.gpkg" width="100%"></a><br><a href="sample.gpkg"><code>sample.gpkg</code></a> — GeoPackage (두 좌표계의 레이어)<br><sub>GeoPackage · 24.0 KB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/sample.qgs.jpg"><img src="gallery/sample.qgs.jpg" alt="sample.qgs" width="100%"></a><br><a href="sample.qgs"><code>sample.qgs</code></a> — QGIS 프로젝트 (레이어 트리·분류 스타일, 데이터는 <code>gis/</code>)<br><sub>QGIS · 샘플 지도 프로젝트 Sample Map Project · 12.4 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/sample.qgz.jpg"><img src="gallery/sample.qgz.jpg" alt="sample.qgz" width="100%"></a><br><a href="sample.qgz"><code>sample.qgz</code></a> — QGIS 압축 프로젝트<br><sub>QGIS (.qgz) · 샘플 지도 프로젝트 (qgz) · 2.3 KB</sub></td>
</tr>
</table>

**조작 화면 · Interaction**

<table>
<tr>
<td width="50%" valign="top"><a href="gallery/gis-qgs-with-data.jpg"><img src="gallery/gis-qgs-with-data.jpg" alt="gis-qgs-with-data.jpg" width="100%"></a><br><code>sample.qgs</code>에 📁로 <code>gis/</code> 폴더를 지정 — 레이어·분류 스타일·속성 팝업</td>
<td width="50%" valign="top"><a href="gallery/gis-shp-with-sidecars.jpg"><img src="gallery/gis-shp-with-sidecars.jpg" alt="gis-shp-with-sidecars.jpg" width="100%"></a><br><code>sample.shp</code>에 .dbf·.prj·.cpg를 함께 지정 — EPSG:5186 → 경위도, CP949 속성</td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/gis-gpx-profile.jpg"><img src="gallery/gis-gpx-profile.jpg" alt="gis-gpx-profile.jpg" width="100%"></a><br><code>sample.gpx</code> 트랙과 고도 프로파일</td>
<td width="50%" valign="top"><a href="gallery/gis-geojson-table.jpg"><img src="gallery/gis-geojson-table.jpg" alt="gis-geojson-table.jpg" width="100%"></a><br><code>sample.geojson</code> 속성 표</td>
</tr>
</table>

<a id="ros"></a>

## ROS 로그 · ROS bags, MCAP, db3

토픽의 메시지 타입에 맞춰 차트·이미지·깊이 영상·레이저 스캔·점군·궤적·지도·로그 표 패널을 자동으로 배치하고, 아래 타임라인으로 모든 패널을 동기화해 재생합니다(재생·단계 이동·배속·탐색, 차트나 표를 클릭하면 그 시각으로 이동). 모든 데이터는 합성한 가상 로봇(`demo_robot`)입니다.

<table>
<tr>
<td width="50%" valign="top"><a href="gallery/ros__demo-ros2-zstd.mcap.jpg"><img src="gallery/ros__demo-ros2-zstd.mcap.jpg" alt="ros/demo-ros2-zstd.mcap" width="100%"></a><br><a href="ros/demo-ros2-zstd.mcap"><code>ros/demo-ros2-zstd.mcap</code></a> — MCAP (ROS 2 CDR, zstd 청크, H.264 영상 토픽 포함)<br><sub>MCAP · 21 토픽 · 1,424 메시지 · 5.99 s · 834.0 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/ros__demo-ros1-lz4.mcap.jpg"><img src="gallery/ros__demo-ros1-lz4.mcap.jpg" alt="ros/demo-ros1-lz4.mcap" width="100%"></a><br><a href="ros/demo-ros1-lz4.mcap"><code>ros/demo-ros1-lz4.mcap</code></a> — MCAP (ROS 1 인코딩, lz4 청크)<br><sub>MCAP · 19 토픽 · 1,352 메시지 · 5.99 s · 1.0 MB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/ros__demo-ros1.bag.jpg"><img src="gallery/ros__demo-ros1.bag.jpg" alt="ros/demo-ros1.bag" width="100%"></a><br><a href="ros/demo-ros1.bag"><code>ros/demo-ros1.bag</code></a> — ROS 1 bag (비압축)<br><sub>ROS1 bag 2.0 · 19 토픽 · 1,352 메시지 · 5.99 s · 2.5 MB</sub></td>
<td width="50%" valign="top"><a href="gallery/ros__demo-ros1-bz2.bag.jpg"><img src="gallery/ros__demo-ros1-bz2.bag.jpg" alt="ros/demo-ros1-bz2.bag" width="100%"></a><br><a href="ros/demo-ros1-bz2.bag"><code>ros/demo-ros1-bz2.bag</code></a> — ROS 1 bag (bz2 청크)<br><sub>ROS1 bag 2.0 · 19 토픽 · 1,352 메시지 · 5.99 s · 957.4 KB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/ros__demo-ros2-jazzy.db3.jpg"><img src="gallery/ros__demo-ros2-jazzy.db3.jpg" alt="ros/demo-ros2-jazzy.db3" width="100%"></a><br><a href="ros/demo-ros2-jazzy.db3"><code>ros/demo-ros2-jazzy.db3</code></a> — ROS 2 rosbag2 SQLite (메시지 정의 포함)<br><sub>rosbag2 SQLite (.db3) · 19 토픽 · 1,352 메시지 · 5.99 s · 2.5 MB</sub></td>
<td width="50%" valign="top"><a href="gallery/ros__demo-ros2-humble.db3.jpg"><img src="gallery/ros__demo-ros2-humble.db3.jpg" alt="ros/demo-ros2-humble.db3" width="100%"></a><br><a href="ros/demo-ros2-humble.db3"><code>ros/demo-ros2-humble.db3</code></a> — ROS 2 Humble 방식 db3 (정의 없음 → 내장 정의로 해석, ⚠ 안내)<br><sub>rosbag2 SQLite (.db3) · 19 토픽 · 1,352 메시지 · 5.99 s · 2.4 MB · ⚠</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/ros__demo-ros2-idl.mcap.jpg"><img src="gallery/ros__demo-ros2-idl.mcap.jpg" alt="ros/demo-ros2-idl.mcap" width="100%"></a><br><a href="ros/demo-ros2-idl.mcap"><code>ros/demo-ros2-idl.mcap</code></a> — MCAP (ROS 2 IDL 메시지 정의, union 토픽은 바이트와 이유 표시)<br><sub>MCAP · 20 토픽 · 1,358 메시지 · 5.99 s · 838.8 KB · ⚠</sub></td>
<td width="50%" valign="top"><a href="gallery/ros__demo-ros2-idl.db3.jpg"><img src="gallery/ros__demo-ros2-idl.db3.jpg" alt="ros/demo-ros2-idl.db3" width="100%"></a><br><a href="ros/demo-ros2-idl.db3"><code>ros/demo-ros2-idl.db3</code></a> — rosbag2 db3 (IDL 메시지 정의, 메시지별 zstd)<br><sub>rosbag2 SQLite (.db3) · 19 토픽 · 1,352 메시지 · 5.99 s · 1.2 MB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/ros__demo-ros2.db3.zstd.jpg"><img src="gallery/ros__demo-ros2.db3.zstd.jpg" alt="ros/demo-ros2.db3.zstd" width="100%"></a><br><a href="ros/demo-ros2.db3.zstd"><code>ros/demo-ros2.db3.zstd</code></a> — 파일 전체를 zstd로 압축한 rosbag2 (.db3.zstd)<br><sub>rosbag2 SQLite (.db3) · zstd · 19 토픽 · 1,352 메시지 · 5.99 s · 2.5 MB</sub></td>
<td width="50%"></td>
</tr>
</table>

**조작 화면 · Interaction**

<table>
<tr>
<td width="50%" valign="top"><a href="gallery/ros-playing.jpg"><img src="gallery/ros-playing.jpg" alt="ros-playing.jpg" width="100%"></a><br>재생 중 — 모든 패널이 같은 시각(차트 커서·레이저 스캔·궤적·로그)을 보여 줌</td>
<td width="50%" valign="top"><a href="gallery/ros-overview.jpg"><img src="gallery/ros-overview.jpg" alt="ros-overview.jpg" width="100%"></a><br>개요 — 파일 정보와 토픽 표(개수·주파수·인코딩), 타입별 패널 추가 버튼</td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/ros-chart-hover.jpg"><img src="gallery/ros-chart-hover.jpg" alt="ros-chart-hover.jpg" width="100%"></a><br>IMU 차트 — 필드 선택, 십자선과 값 표시</td>
<td width="50%" valign="top"><a href="gallery/ros-video.jpg"><img src="gallery/ros-video.jpg" alt="ros-video.jpg" width="100%"></a><br>H.264 <code>CompressedVideo</code> 토픽을 WebCodecs로 재생</td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/ros-largefile-overview.jpg"><img src="gallery/ros-largefile-overview.jpg" alt="ros-largefile-overview.jpg" width="100%"></a><br>Large File 확장이 2.3 GB 합성 bag(75초)에서 만든 36.8 MB 전체 개요 MCAP — 영상·점군은 줄이고 IMU·Odometry는 그대로</td>
<td width="50%"></td>
</tr>
</table>

<a id="ai"></a>

## AI 모델 · AI models

모델 그래프와 텐서 목록(이름·모양·자료형·매개변수 수)을 보여 줍니다. 가중치는 실행하지 않고 읽기만 합니다.

<table>
<tr>
<td width="50%" valign="top"><a href="gallery/ai-formats__onnx-transformer.onnx.jpg"><img src="gallery/ai-formats__onnx-transformer.onnx.jpg" alt="ai-formats/onnx-transformer.onnx" width="100%"></a><br><a href="ai-formats/onnx-transformer.onnx"><code>ai-formats/onnx-transformer.onnx</code></a> — ONNX 트랜스포머 블록<br><sub>ONNX · opset 17 · IR 8 · 11.7 K params · 56.4 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/ai-formats__gguf-tiny-llama.gguf.jpg"><img src="gallery/ai-formats__gguf-tiny-llama.gguf.jpg" alt="ai-formats/gguf-tiny-llama.gguf" width="100%"></a><br><a href="ai-formats/gguf-tiny-llama.gguf"><code>ai-formats/gguf-tiny-llama.gguf</code></a> — GGUF (llama, Q8_0)<br><sub>GGUF v3 · llama · Q8_0 · 96.4 K params · 64.9 KB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/ai-formats__keras-functional.keras.jpg"><img src="gallery/ai-formats__keras-functional.keras.jpg" alt="ai-formats/keras-functional.keras" width="100%"></a><br><a href="ai-formats/keras-functional.keras"><code>ai-formats/keras-functional.keras</code></a> — Keras 3 함수형 모델<br><sub>Keras v3 (.keras) · Keras 3.15.1 · 106 params · 35.8 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/ai-formats__tflite-int8.tflite.jpg"><img src="gallery/ai-formats__tflite-int8.tflite.jpg" alt="ai-formats/tflite-int8.tflite" width="100%"></a><br><a href="ai-formats/tflite-int8.tflite"><code>ai-formats/tflite-int8.tflite</code></a> — TensorFlow Lite int8<br><sub>TensorFlow Lite · schema v3 · int8 · 90 params · 3.5 KB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/ai-formats__np-struct.npy.jpg"><img src="gallery/ai-formats__np-struct.npy.jpg" alt="ai-formats/np-struct.npy" width="100%"></a><br><a href="ai-formats/np-struct.npy"><code>ai-formats/np-struct.npy</code></a> — NumPy 구조체 배열<br><sub>NumPy .npy · v1.0 · 2 params · 216 B</sub></td>
<td width="50%" valign="top"><a href="gallery/aimodel__cnn.export.pt2.jpg"><img src="gallery/aimodel__cnn.export.pt2.jpg" alt="aimodel/cnn.export.pt2" width="100%"></a><br><a href="aimodel/cnn.export.pt2"><code>aimodel/cnn.export.pt2</code></a> — PyTorch torch.export (.pt2)<br><sub>torch.export ExportedProgram (torch 2.15.0) · 8,842 params · 101.9 KB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/aimodel__gpt.bf16.safetensors.jpg"><img src="gallery/aimodel__gpt.bf16.safetensors.jpg" alt="aimodel/gpt.bf16.safetensors" width="100%"></a><br><a href="aimodel/gpt.bf16.safetensors"><code>aimodel/gpt.bf16.safetensors</code></a> — safetensors (bf16)<br><sub>safetensors · 64.3 K params · 127.9 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/aimodel__mlp.torchscript.pt.jpg"><img src="gallery/aimodel__mlp.torchscript.pt.jpg" alt="aimodel/mlp.torchscript.pt" width="100%"></a><br><a href="aimodel/mlp.torchscript.pt"><code>aimodel/mlp.torchscript.pt</code></a> — TorchScript<br><sub>TorchScript archive · 5,018 params · 29.8 KB</sub></td>
</tr>
</table>

<a id="chem"></a>

## 화학 · Chemistry (PDB · PDBQT · MOL2 · MOL/SDF · SMILES)

단백질과 분자를 3D(볼앤스틱·막대·공간 채움·와이어·카툰)와 2D 구조식으로 보여 주고, 원자·잔기·사슬·결합·속성 표와 분자식·분자량을 함께 표시합니다. 모든 분자는 스크립트로 만든 합성 데이터입니다.

<table>
<tr>
<td width="50%" valign="top"><a href="gallery/chem__protein.pdb.jpg"><img src="gallery/chem__protein.pdb.jpg" alt="chem/protein.pdb" width="100%"></a><br><a href="chem/protein.pdb"><code>chem/protein.pdb</code></a> — 단백질 (카툰, 이차 구조 색, 리간드와 물)<br><sub>PDB · C₁₅₆₇H₁₁N₄₃₃O₆₅₁SZn · 35410.14 g/mol · 원자 2,664 · 210.1 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/chem__peptide-models.pdb.jpg"><img src="gallery/chem__peptide-models.pdb.jpg" alt="chem/peptide-models.pdb" width="100%"></a><br><a href="chem/peptide-models.pdb"><code>chem/peptide-models.pdb</code></a> — 여러 모델(MODEL)이 든 펩타이드<br><sub>PDB · 1 / 6 · C₇₅N₂₁O₂₄S · 1611.01 g/mol · 원자 121 · 56.5 KB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/chem__ligand.pdbqt.jpg"><img src="gallery/chem__ligand.pdbqt.jpg" alt="chem/ligand.pdbqt" width="100%"></a><br><a href="chem/ligand.pdbqt"><code>chem/ligand.pdbqt</code></a> — AutoDock 리간드 (부분 전하, 비틀림 트리)<br><sub>PDBQT · C₁₃HO₂ · 189.15 g/mol · 원자 16 · 1.7 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/chem__vina-out.pdbqt.jpg"><img src="gallery/chem__vina-out.pdbqt.jpg" alt="chem/vina-out.pdbqt" width="100%"></a><br><a href="chem/vina-out.pdbqt"><code>chem/vina-out.pdbqt</code></a> — Vina 도킹 결과 — 포즈 9개와 결합 친화도<br><sub>PDBQT · 1 / 9 · C₁₂H₃N₃O₃S · 269.23 g/mol · 원자 22 · -8.6 kcal/mol · 19.1 KB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/chem__molecules.mol2.jpg"><img src="gallery/chem__molecules.mol2.jpg" alt="chem/molecules.mol2" width="100%"></a><br><a href="chem/molecules.mol2"><code>chem/molecules.mol2</code></a> — 분자 3개가 든 Tripos MOL2<br><sub>Tripos MOL2 · 1 / 3 · C₈H₉NO₂ · 151.17 g/mol · 원자 20 · 5.8 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/chem__nitrobenzyl-alcohol-v2000.mol.jpg"><img src="gallery/chem__nitrobenzyl-alcohol-v2000.mol.jpg" alt="chem/nitrobenzyl-alcohol-v2000.mol" width="100%"></a><br><a href="chem/nitrobenzyl-alcohol-v2000.mol"><code>chem/nitrobenzyl-alcohol-v2000.mol</code></a> — MDL molfile V2000<br><sub>MDL molfile · C₇H₇NO₃ · 154.13 g/mol · 원자 18 · 1.6 KB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/chem__ibuprofen-sodium-v3000.mol.jpg"><img src="gallery/chem__ibuprofen-sodium-v3000.mol.jpg" alt="chem/ibuprofen-sodium-v3000.mol" width="100%"></a><br><a href="chem/ibuprofen-sodium-v3000.mol"><code>chem/ibuprofen-sodium-v3000.mol</code></a> — MDL molfile V3000 (이온)<br><sub>MDL molfile · C₁₃H₁₇NaO₂ · 229.26 g/mol · 원자 16 · 1.1 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/chem__drugs.sdf.jpg"><img src="gallery/chem__drugs.sdf.jpg" alt="chem/drugs.sdf" width="100%"></a><br><a href="chem/drugs.sdf"><code>chem/drugs.sdf</code></a> — SD 파일 — 레코드 23개와 데이터 항목 (2D 구조식)<br><sub>MDL SD file · 1 / 23 · C₉H₈O₄ · 180.16 g/mol · 원자 13 · 42.2 KB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/chem__library.smi.jpg"><img src="gallery/chem__library.smi.jpg" alt="chem/library.smi" width="100%"></a><br><a href="chem/library.smi"><code>chem/library.smi</code></a> — SMILES 목록 30줄 — 자체 파서와 2D 배치<br><sub>SMILES · 1 / 30 · C₉H₈O₄ · 180.16 g/mol · 원자 13 · 1.1 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/chem__debug-symbols.pdb.jpg"><img src="gallery/chem__debug-symbols.pdb.jpg" alt="chem/debug-symbols.pdb" width="100%"></a><br><a href="chem/debug-symbols.pdb"><code>chem/debug-symbols.pdb</code></a> — 같은 확장자의 Microsoft 디버그 기호 .pdb — 파일 정보<br><sub>Microsoft 디버그 기호 (PDB) · 분자 아님</sub></td>
</tr>
</table>

<a id="medical"></a>

## 의료 영상 · Medical imaging (DICOM · NIfTI · NRRD · MetaImage)

볼륨을 직교 3단면·단일 단면·3D를 포함한 2×2로 보여 주고, 창 너비/레벨 프리셋, 색 지도, 십자선, 측정, 태그 표를 제공합니다. DICOM 시리즈는 📁로 폴더를 지정하면 한 볼륨으로 쌓습니다. 모든 영상은 합성 팬텀이며 환자 데이터는 없습니다.

<table>
<tr>
<td width="50%" valign="top"><a href="gallery/medical__ct-series__ct-0020.dcm.jpg"><img src="gallery/medical__ct-series__ct-0020.dcm.jpg" alt="medical/ct-series/ct-0020.dcm" width="100%"></a><br><a href="medical/ct-series/ct-0020.dcm"><code>medical/ct-series/ct-0020.dcm</code></a> — CT 시리즈의 한 장 — 📁로 <code>ct-series/</code>를 지정하면 40장 볼륨<br><sub>DICOM · CT · CT Image · 128×128×1 · 33.3 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/medical__mr-slice.dcm.jpg"><img src="gallery/medical__mr-slice.dcm.jpg" alt="medical/mr-slice.dcm" width="100%"></a><br><a href="medical/mr-slice.dcm"><code>medical/mr-slice.dcm</code></a> — MR 단일 영상<br><sub>DICOM · MR · MR Image · 192×160×1 · 61.0 KB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/medical__mr-multiframe.dcm.jpg"><img src="gallery/medical__mr-multiframe.dcm.jpg" alt="medical/mr-multiframe.dcm" width="100%"></a><br><a href="medical/mr-multiframe.dcm"><code>medical/mr-multiframe.dcm</code></a> — Enhanced MR 다중 프레임 (12장 × 2 시점)<br><sub>DICOM · MR · Enhanced MR Image · 96×96×12×2 · 435.9 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/medical__us-cine-rgb.dcm.jpg"><img src="gallery/medical__us-cine-rgb.dcm.jpg" alt="medical/us-cine-rgb.dcm" width="100%"></a><br><a href="medical/us-cine-rgb.dcm"><code>medical/us-cine-rgb.dcm</code></a> — 초음파 RGB 시네 (8 프레임)<br><sub>DICOM · US · Ultrasound Multi-frame Image · 160×120×1×8 · 450.9 KB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/medical__xa-jpeg-baseline.dcm.jpg"><img src="gallery/medical__xa-jpeg-baseline.dcm.jpg" alt="medical/xa-jpeg-baseline.dcm" width="100%"></a><br><a href="medical/xa-jpeg-baseline.dcm"><code>medical/xa-jpeg-baseline.dcm</code></a> — JPEG 기준선으로 압축한 XA<br><sub>DICOM · XA · X-Ray Angiographic Image · 256×256×1×2 · 9.5 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/medical__ct-j2k.dcm.jpg"><img src="gallery/medical__ct-j2k.dcm.jpg" alt="medical/ct-j2k.dcm" width="100%"></a><br><a href="medical/ct-j2k.dcm"><code>medical/ct-j2k.dcm</code></a> — JPEG 2000 DICOM — 디코딩하지 않고 헤더와 안내 메시지<br><sub>DICOM · CT · 1.2.840.10008.1.2.4.90 · 2.5 KB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/medical__phantom.nii.gz.jpg"><img src="gallery/medical__phantom.nii.gz.jpg" alt="medical/phantom.nii.gz" width="100%"></a><br><a href="medical/phantom.nii.gz"><code>medical/phantom.nii.gz</code></a> — NIfTI-1 (gzip) 머리 팬텀 — 직교 3단면<br><sub>NIfTI-1 · 80×96×64 · 23.0 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/medical__fmri-4d.nii.gz.jpg"><img src="gallery/medical__fmri-4d.nii.gz.jpg" alt="medical/fmri-4d.nii.gz" width="100%"></a><br><a href="medical/fmri-4d.nii.gz"><code>medical/fmri-4d.nii.gz</code></a> — 4D NIfTI (시간 6단계, 시간 슬라이더)<br><sub>NIfTI-1 · 48×48×24×6 · 15.4 KB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/medical__rgb.nii.jpg"><img src="gallery/medical__rgb.nii.jpg" alt="medical/rgb.nii" width="100%"></a><br><a href="medical/rgb.nii"><code>medical/rgb.nii</code></a> — RGB NIfTI<br><sub>NIfTI-1 · 32×32×16 · 48.3 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/medical__phantom-gzip.nrrd.jpg"><img src="gallery/medical__phantom-gzip.nrrd.jpg" alt="medical/phantom-gzip.nrrd" width="100%"></a><br><a href="medical/phantom-gzip.nrrd"><code>medical/phantom-gzip.nrrd</code></a> — NRRD (gzip 인코딩)<br><sub>NRRD · gzip · 64×64×48 · 4.5 KB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/medical__phantom.mha.jpg"><img src="gallery/medical__phantom.mha.jpg" alt="medical/phantom.mha" width="100%"></a><br><a href="medical/phantom.mha"><code>medical/phantom.mha</code></a> — MetaImage (.mha)<br><sub>MetaImage · 64×64×48 · 384.3 KB</sub></td>
<td width="50%"></td>
</tr>
</table>

<a id="print"></a>

## 3D 프린팅 · CNC · 3D printing and CNC (G-code · bgcode · 3MF · NC)

G 코드는 레이어별 공구 경로를 기능·속도·공구 색으로 그리고, 코드 목록과 연결된 재생/탐색 시뮬레이션을 제공합니다. 슬라이서 3MF 프로젝트는 플레이트·객체·필라멘트를, CNC 프로그램은 방언(Fanuc·LinuxCNC·Sinumerik)을 알아보고 공구·사이클·가공 시간을 보여 줍니다. 모든 샘플은 `tools/make-print-samples.mjs`가 만든 합성 파일입니다.

<table>
<tr>
<td width="50%" valign="top"><a href="gallery/print__calibration-cube.gcode.jpg"><img src="gallery/print__calibration-cube.gcode.jpg" alt="print/calibration-cube.gcode" width="100%"></a><br><a href="print/calibration-cube.gcode"><code>print/calibration-cube.gcode</code></a> — PrusaSlicer 형식 큐브 — 레이어·기능 주석, PNG·QOI 미리보기 그림<br><sub>3D 프린터 G 코드 (PrusaSlicer / SuperSlicer 형식) · 레이어 100 · ⏱ 15 m 29 s · 선분 4,114 · 138.4 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/print__two-colour-part.gcode.jpg"><img src="gallery/print__two-colour-part.gcode.jpg" alt="print/two-colour-part.gcode" width="100%"></a><br><a href="print/two-colour-part.gcode"><code>print/two-colour-part.gcode</code></a> — Bambu Studio/OrcaSlicer 형식 2색 출력 — 공구 교환, 프라임 타워, 원호<br><sub>3D 프린터 G 코드 (Bambu Studio / OrcaSlicer 형식) · 레이어 40 · ⏱ 34 m 21 s · 선분 22,937 · 256.1 KB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/print__spiral-vase.gcode.jpg"><img src="gallery/print__spiral-vase.gcode.jpg" alt="print/spiral-vase.gcode" width="100%"></a><br><a href="print/spiral-vase.gcode"><code>print/spiral-vase.gcode</code></a> — Cura 형식 나선 꽃병 (Z가 계속 오름)<br><sub>3D 프린터 G 코드 (Cura 형식) · 레이어 100 · ⏱ 11 m 55 s · 선분 5,474 · 207.1 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/print__arcs-retract.g.jpg"><img src="gallery/print__arcs-retract.g.jpg" alt="print/arcs-retract.g" width="100%"></a><br><a href="print/arcs-retract.g"><code>print/arcs-retract.g</code></a> — 주석 없는 G 코드 — I/J·R 원호, 펌웨어 리트랙션<br><sub>3D 프린터 G 코드 · 레이어 12 · ⏱ 6 m 30 s · 선분 6,666 · 55.2 KB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/print__bracket-inch.gco.jpg"><img src="gallery/print__bracket-inch.gco.jpg" alt="print/bracket-inch.gco" width="100%"></a><br><a href="print/bracket-inch.gco"><code>print/bracket-inch.gco</code></a> — Simplify3D 형식, 인치 단위<br><sub>3D 프린터 G 코드 (Simplify3D 형식) · 레이어 16 · ⏱ 7 m 34 s · 선분 6,043 · 168.5 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/print__sample.bgcode.jpg"><img src="gallery/print__sample.bgcode.jpg" alt="print/sample.bgcode" width="100%"></a><br><a href="print/sample.bgcode"><code>print/sample.bgcode</code></a> — 바이너리 G 코드 (heatshrink · MeatPack)<br><sub>바이너리 G 코드 v1 (3D 프린터 G 코드 (PrusaSlicer / SuperSlicer 형식)) · 레이어 50 · ⏱ 4 m 27 s · 선분 8,670 · 57.0 KB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/print__sliced-plates.gcode.3mf.jpg"><img src="gallery/print__sliced-plates.gcode.3mf.jpg" alt="print/sliced-plates.gcode.3mf" width="100%"></a><br><a href="print/sliced-plates.gcode.3mf"><code>print/sliced-plates.gcode.3mf</code></a> — 슬라이스된 3MF — 플레이트 2개의 G 코드<br><sub>슬라이스된 3MF · 플레이트 1/2 · 3D 프린터 G 코드 (Bambu Studio / OrcaSlicer 형식) · 레이어 10 · ⏱ 6 m 33 s · 선분 3,085 · 41.0 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/print__multi-plate-project.3mf.jpg"><img src="gallery/print__multi-plate-project.3mf.jpg" alt="print/multi-plate-project.3mf" width="100%"></a><br><a href="print/multi-plate-project.3mf"><code>print/multi-plate-project.3mf</code></a> — 슬라이서 프로젝트 — 플레이트 2개, 부품·수정자·빼기 부품, 칠한 색<br><sub>3MF · Bambu Studio / OrcaSlicer · 플레이트 1/2 · 객체 4 · 삼각형 428 · 칠한 삼각형 8 · 16.7 KB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/print__volume-ranges-project.3mf.jpg"><img src="gallery/print__volume-ranges-project.3mf.jpg" alt="print/volume-ranges-project.3mf" width="100%"></a><br><a href="print/volume-ranges-project.3mf"><code>print/volume-ranges-project.3mf</code></a> — PrusaSlicer 형식 프로젝트 — 볼륨 범위, 다색 칠<br><sub>3MF · PrusaSlicer · 객체 1 · 삼각형 36 · 칠한 삼각형 7 · 4.8 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/cnc__pocket-subs.ngc.jpg"><img src="gallery/cnc__pocket-subs.ngc.jpg" alt="cnc/pocket-subs.ngc" width="100%"></a><br><a href="cnc/pocket-subs.ngc"><code>cnc/pocket-subs.ngc</code></a> — LinuxCNC — o-word 서브루틴, while 반복, 이름 매개변수, G18/G19 원호<br><sub>LinuxCNC RS274NGC · 공구 2 · ⏱ 4 m 17 s · 선분 1,859 · ⚠ 1 · 2.3 KB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/cnc__drill-plate.nc.jpg"><img src="gallery/cnc__drill-plate.nc.jpg" alt="cnc/drill-plate.nc" width="100%"></a><br><a href="cnc/drill-plate.nc"><code>cnc/drill-plate.nc</code></a> — Fanuc — 고정 사이클 G81/G83/G73, M98 보조 프로그램, 매크로 반복<br><sub>ISO/Fanuc 방식 NC 프로그램 · 공구 3 · ⏱ 5 m 04 s · 선분 453 · ⚠ 2 · 1.6 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/cnc__face-contour.mpf.jpg"><img src="gallery/cnc__face-contour.mpf.jpg" alt="cnc/face-contour.mpf" width="100%"></a><br><a href="cnc/face-contour.mpf"><code>cnc/face-contour.mpf</code></a> — Sinumerik — R 매개변수, CR= 원호, TRANS/AROT, CYCLE81/83<br><sub>Sinumerik NC 프로그램 · 공구 3 · ⏱ 2 m 40 s · 선분 220 · ⚠ 2 · 1.2 KB</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/cnc__lathe-shaft.nc.jpg"><img src="gallery/cnc__lathe-shaft.nc.jpg" alt="cnc/lathe-shaft.nc" width="100%"></a><br><a href="cnc/lathe-shaft.nc"><code>cnc/lathe-shaft.nc</code></a> — Fanuc 선반 — X 지름 지령, G71/G70/G76 표시점<br><sub>ISO/Fanuc 방식 NC 프로그램 · 공구 3 · ⏱ 59 s · 선분 91 · ⚠ 3 · 1.0 KB</sub></td>
<td width="50%" valign="top"><a href="gallery/cnc__adapter.mpt.jpg"><img src="gallery/cnc__adapter.mpt.jpg" alt="cnc/adapter.mpt" width="100%"></a><br><a href="cnc/adapter.mpt"><code>cnc/adapter.mpt</code></a> — <code>.mpt</code> ISO 밀링 프로그램<br><sub>ISO/Fanuc 방식 NC 프로그램 · 공구 2 · ⏱ 1 m 28 s · 선분 234 · ⚠ 1 · 644 B</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="gallery/cnc__climate-grid.nc.jpg"><img src="gallery/cnc__climate-grid.nc.jpg" alt="cnc/climate-grid.nc" width="100%"></a><br><a href="cnc/climate-grid.nc"><code>cnc/climate-grid.nc</code></a> — 같은 확장자의 NetCDF 데이터 — 차원·변수·속성<br><sub>NetCDF classic (CDF-1) · 변수 4 · 1.5 KB</sub></td>
<td width="50%"></td>
</tr>
</table>

<a id="errors"></a>

## 오류 처리 샘플 · Error handling

일부러 망가뜨린 파일과 악성 코드 흉내를 낸 파일입니다. 미리보기는 멈추거나 스크립트를 실행하지 않고 아래처럼 안내합니다. (`samples/fuzz/`의 변형 파일 수백 개는 `node tools/make-fuzz.mjs`로 만들며 저장소에 올리지 않습니다.)

| 파일 | 결과 |
| --- | --- |
| [`broken.adm`](broken.adm) | 오류 화면: XML 형식이 올바르지 않습니다: text before the root element (line 1, column 1) |
| [`broken.ai`](broken.ai) | 오류 화면: Illustrator 파일의 PDF 부분이 손상되어 대지를 그릴 수 없습니다. |
| [`broken.bag`](broken.bag) | 오류 화면: bag에서 읽을 수 있는 메시지가 없습니다. 파일이 잘렸거나 손상되었습니다. |
| [`broken.bomb.docx`](broken.bomb.docx) | 오류 화면: 압축 해제 크기가 비정상적으로 큰 파일이라 열지 않습니다. |
| [`broken.clx-loop.doc`](broken.clx-loop.doc) | 오류 화면: Word 문서 구조를 읽을 수 없습니다. 파일이 손상되었을 수 있습니다. |
| [`broken.db3`](broken.db3) | 오류 화면: rosbag2 데이터베이스를 읽지 못했습니다. 파일이 잘렸거나 손상되었습니다. (page 3 is not a table b-tree page (type 0)) |
| [`broken.db3.zstd`](broken.db3.zstd) | 오류 화면: zstd 압축 파일이 중간에 잘렸습니다. |
| [`broken.dds`](broken.dds) | 오류 화면: DDS 헤더 크기가 99입니다 (124여야 함). 파일이 손상되었습니다. |
| [`broken.dng`](broken.dng) | 오류 화면: 첫 TIFF 디렉터리를 읽을 수 없습니다. 파일이 손상되었습니다. |
| [`broken.doc`](broken.doc) | 오류 화면: Word 문서가 아니라 Excel 통합 문서입니다. 확장자를 .xls로 바꿔 열어 보세요. |
| [`broken.docx`](broken.docx) | 오류 화면: Word 문서를 읽을 수 없습니다. 파일이 손상되었거나 지원하지 않는 변형일 수 있습니다. |
| [`broken.drawio`](broken.drawio) | 오류 화면: "Broken" 페이지의 압축을 풀 수 없습니다. |
| [`broken.dwf`](broken.dwf) | 오류 화면: .dwf 도면을 읽을 수 없습니다. 파일이 손상되었거나 다른 형식입니다. (damaged package (invalid zip data)) |
| [`broken.dwfx`](broken.dwfx) | 오류 화면: .dwfx 도면을 읽을 수 없습니다. 파일이 손상되었거나 다른 형식입니다. (damaged package (invalid zip data)) |
| [`broken.dxf`](broken.dxf) | 오류 화면: .dxf 도면을 읽을 수 없습니다. 파일이 손상되었거나 다른 형식입니다. (bad group code "xyz" at tag 321) |
| [`broken.encrypted.doc`](broken.encrypted.doc) | 오류 화면: 암호로 보호된 문서입니다. 미리보기를 지원하지 않습니다. |
| [`broken.encrypted.ppt`](broken.encrypted.ppt) | 오류 화면: 암호로 보호된 프레젠테이션입니다. 미리보기를 지원하지 않습니다. |
| [`broken.gbr`](broken.gbr) | 오류 화면: 파일이 손상되었거나 지원하지 않는 변형입니다: the brush file ends early (truncated or damaged). |
| [`broken.geojson`](broken.geojson) | 오류 화면: JSON 구문 오류: Expected ',' or ']' after array element in JSON at position 900 (line 1 column 901) |
| [`broken.glb`](broken.glb) | 오류 화면: glTF (GLB) 파일을 읽을 수 없습니다. 파일이 손상되었거나 지원하지 않는 변형입니다. |
| [`broken.gpkg`](broken.gpkg) | 오류 화면: GeoPackage를 열 수 없습니다: database disk image is malformed |
| [`broken.heic`](broken.heic) | 오류 화면: "meta" 상자(항목 표)가 없습니다. 파일이 손상되었거나 정지 이미지가 아닙니다. |
| [`broken.kicad_mod`](broken.kicad_mod) | 오류 화면: KiCad 파일을 읽을 수 없습니다 (unbalanced parentheses (truncated file?)). |
| [`broken.kicad_pcb`](broken.kicad_pcb) | 오류 화면: KiCad 파일을 읽을 수 없습니다 (atom outside a list). |
| [`broken.kicad_pro`](broken.kicad_pro) | 오류 화면: 프로젝트 파일(JSON)을 읽을 수 없습니다: Expected double-quoted property name in JSON at position 44 (line 1 column 45) |
| [`broken.kicad_sch`](broken.kicad_sch) | 오류 화면: KiCad 파일을 읽을 수 없습니다 (unbalanced parentheses (truncated file?)). |
| [`broken.kicad_sym`](broken.kicad_sym) | 오류 화면: 라이브러리에 심볼이 없습니다. |
| [`broken.kml`](broken.kml) | 오류 화면: XML 구문 오류: expected "&gt;" (line 23, column 1) |
| [`broken.las`](broken.las) | 오류 화면: LAS 파일이 점 데이터 앞에서 끝납니다. |
| [`broken.laz`](broken.laz) | 오류 화면: LAZ 파일이 잘렸습니다 (청크 표가 없음). |
| [`broken.mcap`](broken.mcap) | 오류 화면: MCAP 파일에서 읽을 수 있는 메시지가 없습니다. 파일이 잘렸거나 손상되었습니다. |
| [`broken.mjcf`](broken.mjcf) | 오류 화면: XML 형식이 올바르지 않습니다: unterminated start tag &lt;geom&gt; (line 4, column 7) |
| [`broken.ora`](broken.ora) | 오류 화면: 파일이 손상되었거나 지원하지 않는 변형입니다: the zip archive is damaged (invalid zip data). |
| [`broken.pcd`](broken.pcd) | 오류 화면: PCD 데이터가 잘렸습니다 (196608바이트 중 49016바이트). |
| [`broken.pdf`](broken.pdf) | 오류 화면: 파일이 손상되었거나 PDF 형식이 아닙니다. |
| [`broken.ppt`](broken.ppt) | 오류 화면: OLE 복합 문서 구조가 손상되었습니다. |
| [`broken.pptx`](broken.pptx) | 오류 화면: 올바른 PowerPoint(.pptx) 파일이 아닙니다. 파일이 손상되었을 수 있습니다. |
| [`broken.psd`](broken.psd) | 오류 화면: Photoshop 파일을 읽을 수 없습니다. 파일이 손상되었거나 지원하지 않는 변형입니다. (Section exceeds file size) |
| [`broken.sdf`](broken.sdf) | 오류 화면: XML 형식이 올바르지 않습니다: closing tag &lt;/model&gt; does not match &lt;visual&gt; (line 6) (line 7, column 11) |
| [`broken.shp`](broken.shp) | 오류 화면: .shp 레코드를 읽을 수 없습니다 (손상됨). |
| [`broken.slx`](broken.slx) | 오류 화면: Simulink 모델로 읽을 수 없습니다: zip: no end of central directory |
| [`broken.step`](broken.step) | 오류 화면: STEP 파일을 읽을 수 없습니다. 손상되었거나 지원하지 않는 변형입니다 (도형이 없는 파일일 수도 있습니다). |
| [`broken.stl`](broken.stl) | 오류 화면: .stl 파일의 내용이 3D 모델이 아니거나 잘려 있거나 손상되었습니다. |
| [`broken.uasset`](broken.uasset) | 오류 화면: 패키지 머리말이 잘렸거나 손상되었습니다: the file ends early (at byte 136, 25 more needed) |
| [`broken.unity`](broken.unity) | 오류 화면: Unity YAML 파일이 아닙니다: `%TAG !u! tag:unity3d.com,2011:` 머리말이나 `--- !u!&lt;클래스 ID&gt;` 문서가 없습니다. |
| [`broken.unitypackage`](broken.unitypackage) | 오류 화면: Unity 패키지의 압축(gzip)이 손상되었습니다. |
| [`broken.urdf`](broken.urdf) | 오류 화면: XML 형식이 올바르지 않습니다: closing tag &lt;/robot&gt; does not match &lt;link&gt; (line 7) (line 13, column 9) |
| [`broken.usda`](broken.usda) | 오류 화면: USD 파일을 읽을 수 없습니다. 손상되었거나 지원하지 않는 변형입니다 (unexpected end of file (line 125)). |
| [`broken.usdc`](broken.usdc) | 오류 화면: USD 파일을 읽을 수 없습니다. 손상되었거나 지원하지 않는 변형입니다 (crate: the table of contents lies outside the file (truncated?)). |
| [`broken.vox`](broken.vox) | 오류 화면: .vox 청크 "MAIN"가 파일 끝을 넘어갑니다. |
| [`broken.vsdx`](broken.vsdx) | 오류 화면: Visio 문서 파트(visio/document.xml)가 없습니다. |
| [`broken.wbt`](broken.wbt) | 오류 화면: Webots 파일을 읽을 수 없습니다 (8행): "Shape" (line 7) is not closed |
| [`broken.xacro`](broken.xacro) | 오류 화면: xacro 매크로 호출이 100단계보다 깊어져 멈췄습니다 (7행): xacro:chain 매크로가 끝없이 자기 자신을 부르는 것 같습니다. |
| [`broken.xcf`](broken.xcf) | 오류 화면: 파일이 손상되었거나 지원하지 않는 변형입니다: damaged file (pointer outside the file). |
| [`broken.xcf.gz`](broken.xcf.gz) | 오류 화면: 압축된 데이터가 손상되었습니다: damaged gzip data (Compressed input was truncated). |
| [`damaged.edz`](damaged.edz) | 형식을 확인할 수 없어 파일 정보만 표시 (7z archive · 400 B) |
| [`damaged.sldprt`](damaged.sldprt) | 형식을 확인할 수 없어 파일 정보만 표시 (OLE compound file (CFB) · 750 B) |
| [`damaged.ttt`](damaged.ttt) | 형식을 확인할 수 없어 파일 정보만 표시 (Unknown binary data · 1.3 KB) |
| [`damaged.zx1`](damaged.zx1) | 형식을 확인할 수 없어 파일 정보만 표시 (Unknown binary data · 848 B) |
| [`xss-cells.csv`](xss-cells.csv) | 스크립트·외부 요청 없이 내용만 표시 (보안 테스트) |
| [`xss-css-escapes.html`](xss-css-escapes.html) | 스크립트·외부 요청 없이 내용만 표시 (보안 테스트) |
| [`xss-fragments.html`](xss-fragments.html) | 스크립트·외부 요청 없이 내용만 표시 (보안 테스트) |
| [`xss-html.doc`](xss-html.doc) | 스크립트·외부 요청 없이 내용만 표시 (보안 테스트) |
| [`xss-rtf.doc`](xss-rtf.doc) | 스크립트·외부 요청 없이 내용만 표시 (보안 테스트) |
| [`xss-vectors-utf16.xhtml`](xss-vectors-utf16.xhtml) | 스크립트·외부 요청 없이 내용만 표시 (보안 테스트) |
| [`xss-vectors.html`](xss-vectors.html) | 스크립트·외부 요청 없이 내용만 표시 (보안 테스트) |
| [`xss-vectors.svg`](xss-vectors.svg) | 스크립트·외부 요청 없이 내용만 표시 (보안 테스트) |

<a id="folders"></a>

## 하위 폴더 · Subfolders

| 폴더 | 내용 |
| --- | --- |
| [`ai-formats/`](ai-formats/) | ONNX·GGUF·Keras·TFLite·NumPy 등 AI 모델 형식과 손상 파일 |
| [`aimodel/`](aimodel/) | PyTorch(.pt·.pth·.pt2)·safetensors 모델과 손상 파일 |
| [`cad2d/`](cad2d/) | DXF 개체 종류별 도면 (선·곡선, 폴리선, 블록, 치수, 해치 등) |
| [`chem/`](chem/) | PDB·PDBQT·MOL2·MOL·SDF·SMILES 분자 파일과 손상 파일 (`tools/chem/make-chem-samples.mjs`) |
| [`cnc/`](cnc/) | CNC 프로그램 (Fanuc·LinuxCNC·Sinumerik·.mpt·.tap·.cnc), NetCDF .nc, 손상 파일 (`tools/make-print-samples.mjs`) |
| [`companions/`](companions/) | 참조 파일(텍스처·외부 버퍼·XREF·ROS 패키지)이 필요한 모델 — 📁 버튼이나 끌어 놓기로 폴더를 지정 |
| [`diagram/`](diagram/) | draw.io·Visio 기능별 다이어그램 |
| [`dwg/`](dwg/) | DWG R14–2018 도면 (별도 DWG 플러그인용) |
| [`eplan-project/`](eplan-project/) | EPLAN 프로젝트 폴더 (.elk + .edb) |
| [`fidelity/`](fidelity/) | Word·한글 문서 충실도 비교용 파일 |
| [`gazebo/`](gazebo/) | Gazebo 모델·월드 (model:// 참조) |
| [`gis/`](gis/) | QGIS 프로젝트가 참조하는 지도 데이터 (셰이프파일·GeoJSON·GeoPackage) |
| [`hangul-gen/`](hangul-gen/) | 스크립트로 만든 HWPX 재현 문서 |
| [`hangul-truth/`](hangul-truth/) | 쪽·줄 나눔 검증용 HWP/HWPX |
| [`kicad-project/`](kicad-project/) | 계층 시트가 있는 KiCad 프로젝트 |
| [`medical/`](medical/) | DICOM(시리즈 폴더, DICOMDIR, 전송 구문별)·NIfTI·ANALYZE·NRRD·MetaImage 합성 팬텀 (`tools/make-medical-samples.py`) |
| [`print/`](print/) | 3D 프린터 G 코드·바이너리 G 코드·슬라이서 3MF와 손상 파일 (`tools/make-print-samples.mjs`) |
| [`pptx-images/`](pptx-images/) | 이미지 형식·배치별 PowerPoint·Word 문서 |
| [`sw-assembly/`](sw-assembly/) | 여러 부품을 참조하는 SolidWorks 어셈블리·도면 |
| [`sim/`](sim/) | MuJoCo 모델이 참조하는 메시·include 파일과 Webots 로컬 PROTO (📁로 지정) |
| [`unity/`](unity/) | Unity 프로젝트 폴더 (Assets: 머티리얼·프리팹·FBX 모델과 .meta — 씬의 색과 실제 메시를 풀 때 사용) |
| [`usd/`](usd/) | `sample-scene.usd`가 참조하는 USD 레이어 |
