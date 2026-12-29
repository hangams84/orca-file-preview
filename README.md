[한국어](README.md) · [English](README.en.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [Deutsch](README.de.md) · [Français](README.fr.md) · [Español](README.es.md) · [Português (Brasil)](README.pt-BR.md) · [Русский](README.ru.md) · [Türkçe](README.tr.md)

# File Preview for Orca

[![release](https://img.shields.io/github/v/release/hangams84/orca-file-preview)](https://github.com/hangams84/orca-file-preview/releases)
[![orca-compat](https://github.com/hangams84/orca-file-preview/actions/workflows/orca-compat.yml/badge.svg)](https://github.com/hangams84/orca-file-preview/actions/workflows/orca-compat.yml)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

[Orca](https://github.com/stablyai/orca) 안에서 Office · 한글 · PDF · 이미지 · 3D · CAD · 전자 설계 · 로봇 · 시뮬레이션 · 화학 · 의료 영상 · AI 모델 파일을 **읽기 전용으로 미리 보여 주는** 플러그인입니다.
Orca 데스크톱(Windows · macOS · Linux)과 브라우저/모바일 클라이언트에서 동작합니다.

- **최신 릴리스 v1.0.2** · Orca **1.4.248** 이상 필요 (Git URL 설치는 **1.4.252** 이상)
- **샌드박스 · 읽기 전용 · 네트워크 없음**: `sandboxed-ui` 방식으로만 실행되며, 추가 권한(capability)이나 네트워크를 쓰지 않고 파일을 수정하지 않습니다.
- **Rust 계산 코어**: 압축 해제 · 이미지 변환 · 점군 처리는 WebAssembly로 컴파일한 Rust 모듈(`fpcore.wasm`)에서 실행됩니다 ([Rust 코어](#rust-코어)).

<a href="samples/README.md"><img src="samples/gallery/sample-shapes.pptx.jpg" width="24%" alt="PowerPoint"> <img src="samples/gallery/sample-arm.urdf.jpg" width="24%" alt="URDF 로봇"> <img src="samples/gallery/chem__protein.pdb.jpg" width="24%" alt="단백질 (PDB)"> <img src="samples/gallery/ros-playing.jpg" width="24%" alt="ROS 로그"></a>

모든 형식을 연 화면은 [샘플 갤러리](samples/README.md)에 있습니다.

## 빠른 시작

Orca **1.4.252** 이상에서:

1. **설정** → **플러그인**을 엽니다.
2. **플러그인 추가** → **Git URL에서…**를 선택합니다.
3. **저장소 URL**에 `https://github.com/hangams84/orca-file-preview.git`을 붙여 넣고 **계속** → **설치**를 누릅니다.
4. Orca가 보여 주는 권한(샌드박스 화면 표시만)을 확인하고 **플러그인 활성화**를 누릅니다.

명령줄: `orca plugin install https://github.com/hangams84/orca-file-preview`

화면별 안내, 실행 파일 · 스크립트 설치, 업데이트와 제거: [설치 · 업데이트 · 제거](#설치--업데이트--제거)

## 지원 형식

| 분야 | 확장자 | 보이는 내용 |
| --- | --- | --- |
| 문서 | `.docx` `.doc` `.pptx` `.ppt` `.xlsx` `.xlsm` `.xls` `.ods` `.hwp` `.hwpx` `.pdf` `.html` `.htm` `.xhtml` `.csv` `.tsv` `.txt` `.log` | Word · PowerPoint · Excel · 한글 · PDF를 저장된 배치대로, 웹 페이지(스크립트 차단), 정렬·필터되는 표, 인코딩을 감지하는 텍스트 |
| 이미지 · 그래픽 | `.gif` `.bmp` `.svg` `.psd` `.psb` `.ai` `.xcf` `.xcf.gz` `.xcf.bz2` `.xcf.xz` `.ora` `.gbr` `.gih` `.pat` `.vbr` `.ggr` `.gpl` `.dds` `.heic` `.heif` `.dng` | Photoshop · GIMP 레이어 합성과 레이어 트리, Illustrator 아트보드, DDS 텍스처, HEIC 사진, DNG RAW 현상 |
| 다이어그램 | `.drawio` `.dio` `.vsdx` `.vsdm` `.vstx` `.vssx` | draw.io · Visio 페이지를 SVG로, 페이지 선택, 이동·확대, 링크 |
| 3D · CAD | `.stl` `.obj` `.ply` `.glb` `.gltf` `.3mf` `.off` `.fbx` `.dae` `.step` `.stp` `.stpz` `.iges` `.igs` `.brep` `.dxf` `.dwf` `.dwfx` `.dwg` `.dwt` `.sc` `.solidcraft` `.sldprt` `.sldasm` `.slddrw` `.slddrt` `.prtdot` `.asmdot` `.drwdot` | 회전·확대되는 3D 모델, STEP 어셈블리와 부품 목록, 레이어가 있는 2D 도면, SolidWorks · SolidCraft 모델 (DWG는 별도 플러그인) |
| 전자 설계 | `.cir` `.sp` `.spi` `.spice` `.ckt` `.net` `.lib` `.out` `.opj` `.dsn` `.olb` `.brd` `.kicad_sch` `.kicad_pcb` `.kicad_mod` `.kicad_sym` `.kicad_pro` `.kicad_wks` `.edz` `.zw1` `.elk` `.ell` `.elr` `.els` `.ela` `.elp` `.elx` `.zx1` `.ema` `.emp` `.prjpcb` `.schdoc` `.schdot` `.schlib` `.pcbdoc` `.pcblib` `.pcbdot` `.intlib` `.libpkg` `.outjob` `.prjpcbstructure` `.harness` | KiCad 회로도·PCB, 미리보기 안 SPICE 시뮬레이션 파형, OrCAD · Allegro 부품·넷, EPLAN 매크로와 부품 목록, Altium 회로도·보드·라이브러리·프로젝트 |
| 로봇 · 시뮬레이션 | `.urdf` `.xacro` `.sdf` `.world` `.usd` `.usda` `.usdc` `.usdz` `.bag` `.mcap` `.db3` `.db3.zstd` `.mcap.zstd` | 조인트 슬라이더가 있는 URDF 로봇, 센서·조명·걷는 액터가 있는 Gazebo 월드, Isaac Sim USD 스테이지와 물리, ROS 로그의 동기화 재생 |
| 시뮬레이션 · 동역학 | `.mjcf` `.xml` `.slx` `.mdl` `.adm` `.rdyn` `.ttt` `.ttm` `.wbt` `.proto` | MuJoCo 모델과 조인트 슬라이더, Simulink 블록 다이어그램, Adams · CoppeliaSim · Webots 장면, Protocol Buffers 스키마, XML 트리 |
| 게임 엔진 | `.unity` `.prefab` `.asset` `.mat` `.anim` `.controller` `.meta` `.unitypackage` `.uasset` `.umap` `.uproject` `.uplugin` | Unity 계층 구조·인스펙터·3D 배치·애니메이션, Unreal 패키지 요약·썸네일·액터 |
| 데이터 · AI | `.pt` `.pth` `.ckpt` `.chkpt` `.pt2` `.ptl` `.safetensors` `.onnx` `.tflite` `.gguf` `.keras` `.h5` `.hdf5` `.npy` `.npz` `.pcd` `.las` `.laz` `.vox` `.geojson` `.topojson` `.kml` `.kmz` `.gpx` `.shp` `.dbf` `.gpkg` `.qgs` `.qgz` | 코드를 실행하지 않는 AI 모델 연산 그래프·텐서 검사기, 배열·깊이 지도, 점군, 복셀, GIS 지도와 속성 표 |
| 화학 | `.pdb` `.pdbqt` `.mol2` `.mol` `.sdf` `.smi` `.smiles` | 단백질·분자 3D(볼앤스틱·카툰 등), 2D 구조식, 도킹 포즈, 원자·잔기·결합 표, 분자식·분자량 |
| 의료 영상 | `.dcm` `.nii` `.nii.gz` `.nrrd` `.nhdr` `.mha` `.mhd` | DICOM 시리즈 · NIfTI · NRRD · MetaImage 볼륨의 직교 3단면과 3D, 창 너비/레벨, 측정, DICOM 태그 표 |
| 3D 프린팅 · CNC | `.gcode` `.g` `.gco` `.bgcode` `.gcode.3mf` `.nc` `.ngc` `.mpt` `.mpf` `.spf` `.tap` `.cnc` | G 코드 공구 경로를 레이어별로 기능·속도·공구 색으로 표시, 코드와 연결된 재생/탐색 시뮬레이션; 슬라이스된 3MF 플레이트; 슬라이서 프로젝트; 공구·사이클·가공 시간이 있는 CNC 프로그램(Fanuc/ISO, LinuxCNC, Sinumerik) |
| 일반 검사기 | 위 형식 전체 · 읽을 수 없는 파일 | 형식 식별, 크기, 엔트로피, 16진수 덤프, 문자열 |
| **File Preview 패널** | 위 형식 전체 | 오른쪽 사이드바 패널: 큰 파일, 워크스페이스 밖 파일 ([큰 파일](#큰-파일)) |

**모든 미리보기 공통**: 다크/라이트 테마 실시간 반영, 한국어/영어 UI, Ctrl+휠 · 핀치 · 버튼으로 확대/축소, 휴대폰 화면 폭 맞춤,
파일이 바뀌면 자동 갱신, 손상된 파일은 친절한 오류 안내.

**텍스트 형식도 미리보기로 바로 열립니다.** URDF·xacro, KiCad, Altium, draw.io, ASCII DXF, STEP·IGES·BREP, OBJ 등 텍스트로 된 3D 형식,
분자 파일(PDB·MOL2·SMILES 등), MuJoCo·Webots·Adams 모델, NRRD·MetaImage 헤더,
RTF/HTML로 저장된 `.doc`, XML `.xls`는 Orca가 텍스트 파일로 인식하므로, 플러그인이 이러한 파일용 텍스트 편집기를 따로 등록해
기본으로 미리보기로 엽니다. Orca가 직접 여는 형식은 예외입니다([제한 사항](#제한-사항)).

**G 코드와 CNC 프로그램**도 텍스트 파일이라 바로 미리보기로 열립니다. OBJ 등 다른 3D 텍스트 형식과는 내용으로 구분합니다.

### 형식별 자세히

<details><summary><b>문서</b> — Word · PowerPoint · Excel · 한글 · PDF · 웹 · 표 · 텍스트</summary>

| 형식 | 확장자 | 엔진 · 표시 내용 |
| --- | --- | --- |
| Word | `.docx` `.doc` | docx-preview · 자체 OLE/CFB 파서 (RTF·HTML·DOCX로 저장된 `.doc` 자동 감지) |
| PowerPoint | `.pptx` `.ppt` | 자체 OOXML 렌더러 · 자체 PPT 레코드 파서 |
| Excel | `.xlsx` `.xlsm` `.xls` `.ods` | SheetJS CE (Web Worker, 수식 계산 대체, 가상 스크롤) |
| 한글 문서 | `.hwp` `.hwpx` | HWP 5 · HWPX(OWPML)를 한글이 저장한 줄 배치대로 표시. 배포용·암호 문서와 HWP 3은 안내 메시지 표시 |
| PDF | `.pdf` | pdf.js (지연 렌더링, 한글 CMap, 암호 입력) |
| 웹 | `.html` `.htm` `.xhtml` | DOMPurify + 샌드박스 iframe (스크립트 미실행) |
| 표 | `.csv` `.tsv` | 자체 RFC 4180 파서 (인코딩·구분자 감지, 정렬, 필터) |
| 텍스트 | `.txt` `.log` | 인코딩 감지 (UTF-8/16, EUC-KR 등), 줄 번호, 자동 줄바꿈 |

</details>

<details><summary><b>이미지 · 그래픽</b> — 이미지 · Photoshop · Illustrator · GIMP · 텍스처 · 사진 · RAW</summary>

| 형식 | 확장자 | 엔진 · 표시 내용 |
| --- | --- | --- |
| 이미지 | `.gif` `.bmp` `.svg` | 브라우저 디코더 (SVG 스크립트 차단, 배경 선택) |
| Photoshop · Illustrator | `.psd` `.psb` `.ai` | ag-psd + 자체 합성: 합성 이미지, 레이어 트리(그룹·마스크·클리핑·블렌드 모드, 보이기 전환 시 다시 합성), 텍스트 레이어 내용, 색상 모드(RGB·CMYK·Lab·회색조·인덱스)·비트 깊이·해상도·ICC 이름. AI: PDF 호환 파일은 아트보드를 pdf.js로, PostScript AI는 내장 미리보기, XMP(글꼴·견본). Orca가 텍스트로 넘긴 AI는 남은 정보를 보여 주고 원본 파일 다시 열기 제공 |
| GIMP · OpenRaster | `.xcf` `.xcf.gz` `.xcf.bz2` `.xcf.xz` `.ora` `.gbr` `.gih` `.pat` `.vbr` `.ggr` `.gpl` | 자체 XCF 리더(모든 버전, RLE·zlib, 8–32비트·부동소수, 인덱스·회색조): 레이어 합성(GIMP 레이어 모드, 마스크, 그룹), 레이어 트리 보이기 전환, 정보. 압축된 XCF(gzip·bzip2·xz 자체 해제), ORA 레이어 스택. 브러시(GBR·GIH·VBR), 패턴(PAT), 그라디언트(GGR), 팔레트(GPL) 그림과 표 |
| 텍스처 · 사진 · RAW | `.dds` `.heic` `.heif` `.dng` | DDS: BC1–BC7(BC6H HDR 톤 매핑), 비압축·부동소수 형식, 밉맵·큐브맵·배열·볼륨, 채널 보기. HEIC/HEIF: 브라우저 디코더 또는 libheif(WebAssembly, LGPL, 교체 가능한 별도 파일): 그리드·회전·알파·보조 이미지·깊이 맵, EXIF. DNG: 내장 미리보기와 RAW 현상(비압축·무손실 JPEG·deflate, 선형화·화이트 밸런스·색 행렬·디모자이크), EXIF |

</details>

<details><summary><b>다이어그램</b> — draw.io · Visio</summary>

| 형식 | 확장자 | 엔진 · 표시 내용 |
| --- | --- | --- |
| 다이어그램 | `.drawio` `.dio` `.vsdx` `.vsdm` `.vstx` `.vssx` | 자체 SVG 렌더러: draw.io(압축·여러 페이지, 기본 도형·연결선·스타일, HTML 레이블은 DOMPurify로 정제), Visio(마스터·스타일 시트 상속, Geometry 행 전체, 그룹·연결선·텍스트 서식·채우기 패턴·그라데이션·테마·EMF/WMF 그림·배경 페이지). 페이지 선택, 이동·확대·맞춤, 어두운 캔버스, 링크 |

</details>

<details><summary><b>3D · CAD</b> — 3D 모델 · STEP/IGES · DXF/DWF · DWG · SolidCraft · SolidWorks</summary>

| 형식 | 확장자 | 엔진 · 표시 내용 |
| --- | --- | --- |
| 3D 모델 | `.stl` `.obj` `.ply` `.glb` `.gltf` `.3mf` `.off` `.fbx` `.dae` | three.js (WebGL, 회전·확대·이동, 터치, Draco·meshopt, Web Worker 파싱). OBJ의 `.mtl`·텍스처, glTF의 외부 `.bin`·이미지, DAE·FBX·3MF 텍스처는 참조 파일(📁 · 끌어 놓기)에서 읽음 |
| CAD (B-rep) | `.step` `.stp` `.stpz` `.iges` `.igs` `.brep` | OpenCascade (occt-import-js, WebAssembly, Web Worker): 어셈블리·부품 목록·색상, 테셀레이션 품질 선택. `.stpz`는 gzip으로 압축한 STEP |
| CAD 2D 도면 | `.dxf` `.dwf` `.dwfx` | 자체 Canvas 2D 렌더러: DXF(ASCII·바이너리, R12–2018+, 블록·치수·해치·MTEXT·한글), DWF(W2D 스트림, 시트, 썸네일 대체), DWFx(XPS 페이지, 내장 글꼴). 레이어 목록, 모형·배치(뷰포트)·시트 선택, 밝은/어두운 배경, 정보 표시줄. DXF 외부 참조(xref)와 IMAGE 엔터티는 참조 파일에서 읽음 (xref 레이어는 `XREF\|레이어`) |
| AutoCAD 도면 (별도 플러그인) | `.dwg` `.dwt` | **File Preview DWG** — [별도 저장소](https://github.com/hangams84/orca-file-preview-dwg), GPL-3.0-or-later, 따로 설치합니다 (Git URL `https://github.com/hangams84/orca-file-preview-dwg.git`, 소스 [dwg-plugin/](dwg-plugin/README.md)). LibreDWG (WebAssembly, Web Worker) + Canvas: 모형/배치, 레이어, 블록, 한글 문자, 치수, 해치 |
| SolidCraft 설계 | `.sc` `.solidcraft` | 자체 리더: `.sc` 패키지(ZIP)·JSON 설계의 피처 타임라인, 스케치(SVG), 매개변수, 저장된 표시 메시 또는 정확한 B-rep(평면·원통·원뿔·구·토러스·NURBS)을 직접 삼각분할한 3D 모델(바디 색상 포함). 모델 없이 저장된 설계는 타임라인만 보여 주고 SolidCraft에서 다시 계산된다고 안내 |
| SolidWorks | `.sldprt` `.sldasm` `.slddrw` `.slddrt` `.prtdot` `.asmdot` `.drwdot` | 자체 컨테이너 리더 (2014 이전 OLE/CFB, 2015 이후 형식): 저장된 미리보기 그림, 파트의 표시 메시(3D), **어셈블리 3D**(저장된 배치 + 메시, 없으면 📁로 지정한 파트 파일), 속성·구성·참조 파일·피처 이름·저장 기록 |

</details>

<details><summary><b>전자 설계</b> — SPICE · OrCAD · Allegro · KiCad · EPLAN · Altium</summary>

| 형식 | 확장자 | 엔진 · 표시 내용 |
| --- | --- | --- |
| SPICE · OrCAD PSpice 회로 | `.cir` `.sp` `.spi` `.spice` `.ckt` `.net` `.lib` `.out` | 자체 넷리스트 리더 + ngspice 46(WebAssembly, PSpice 호환 모드)로 미리보기 안에서 시뮬레이션: 과도·AC(dB/위상)·DC·동작점 파형, `.STEP PARAM/TEMP` 스윕, ngspice `.control` 스크립트, 포함 라이브러리는 📁/끌어 놓기로. 소자·노드·모델·서브회로 표, 원본 강조. 모델 라이브러리(`.lib`)와 PSpice 출력(`.out`)도 읽고, 다른 도구의 같은 확장자 파일은 텍스트로 표시 |
| OrCAD Capture · Allegro PCB | `.opj` `.dsn` `.olb` `.brd` | 자체 리더: 프로젝트(`.opj`) 구성 트리·설정, Capture 설계·라이브러리(`.dsn` `.olb`, CFB)의 회로도·페이지·배치 부품·패키지(풋프린트·핀)·심볼·문자열, Allegro/OrCAD PCB 보드(`.brd`, 16.x–19.0)의 버전·단위·부품 배치 지도·넷·풋프린트·패드스택. 회로도 선·보드 외곽선·배선은 그리지 않음. Specctra `.dsn`, Eagle `.brd`는 형식을 알려 줌 |
| KiCad | `.kicad_sch` `.kicad_pcb` `.kicad_mod` `.kicad_sym` `.kicad_pro` `.kicad_wks` | 자체 S-expression 파서 + SVG 렌더러 (KiCad 6–10, 스트로크 글꼴 newstroke): 회로도, PCB(레이어 표시/숨김, 앞/뒷면 뒤집기), 풋프린트, 심볼 라이브러리, 프로젝트 요약, 패드·핀·넷 정보 툴팁. 프로젝트 폴더를 지정하면 계층 시트 탐색과 사용자 도면 틀 표시 |
| EPLAN Electric P8 | `.edz` `.zw1` `.elk` `.ell` `.elr` `.els` `.ela` `.elp` `.elx` `.zx1` `.ema` `.emp` | 자체 7z(LZMA/LZMA2)·ZIP 리더: EDZ 부품 데이터·그림·PDF 문서, **매크로 그래픽**(PXF: 선·호·곡선·문자, 변형별), 프로젝트 백업의 속성·페이지 설명·**부품 목록**·그림·내용 트리, 링크 파일 + 📁 프로젝트 폴더(`.edb`) |
| Altium Designer 회로도 | `.schdoc` `.schdot` `.schlib` | 자체 레코드 리더(바이너리·ASCII 저장 형식) + SVG 렌더러: 테두리와 표제란이 있는 시트, 와이어·버스·넷 라벨·전원 포트·포트·시트 심볼, 모든 파트와 표시 모드의 부품, 핀, 파라미터, 노트, 내장 이미지. 부품을 누르면 속성 패널, 부품(BOM)·넷 표. 라이브러리: 심볼 목록, 파트·표시 모드 전환, 핀 표. 프로젝트 폴더를 주면 시트 심볼로 하위 시트를 엽니다 |
| Altium Designer 보드·라이브러리 | `.pcbdoc` `.pcblib` `.pcbdot` `.intlib` | 자체 리더: 레이어 목록과 켜기/끄기, 앞/뒤 뒤집기가 있는 2D 보드 — 트랙, 원호, 패드(원·사각·팔각·둥근 사각·슬롯), 비아, 채움, 폴리곤 영역, 글자, 보드 외곽과 컷아웃. 부품·패드·트랙을 누르면 정보와 넷 강조, 부품·넷 표. 풋프린트 라이브러리와 패드 표. 통합 라이브러리: 심볼, 파라미터, 연결된 풋프린트 |
| Altium Designer 프로젝트 | `.prjpcb` `.libpkg` `.outjob` `.prjpcbstructure` `.harness` | 프로젝트 개요: 종류별 문서, 파라미터, 변형(variant), 출력 그룹, 계층(`.PrjPcbStructure` 또는 시트에서). 📁로 폴더를 주면 문서를 미리보기 안에서 엽니다. 출력 작업, 구조 캐시, 하네스 정의는 표로 |

</details>

<details><summary><b>로봇 · 시뮬레이션</b> — URDF/xacro · Gazebo SDFormat · OpenUSD · ROS 로그</summary>

| 형식 | 확장자 | 엔진 · 표시 내용 |
| --- | --- | --- |
| 로봇 모델 (ROS) | `.urdf` `.xacro` | 자체 XML 리더 + xacro 처리기(ROS 2 xacro 2.x 규칙, eval 없는 안전한 식 계산기) + three.js: 기구학 트리, 기본 형상, 원점·재질, 조인트 6종·한계·mimic, 조인트 슬라이더, 외형/충돌/좌표계/조인트 축 표시. `.urdf.xacro`도 엽니다. 메시와 `xacro:include`는 참조 파일에서 읽음 |
| Gazebo 월드·모델 (SDFormat) | `.sdf` `.world` | 자체 SDFormat 1.4–1.11 리더 + 로봇 장면(three.js): 월드의 여러 모델, `<include>`(merge 포함), 중첩 모델, 프레임·`relative_to`·`placement_frame`, 기본 형상(원뿔 포함)·메시·폴리라인·높이맵·도로, 재질(PBR 금속·스페큘러 방식, Gazebo/* 재질), 조인트 9종(ball, universal, screw, gearbox 포함). **센서**를 종류별로 그림(카메라·깊이·RGB-D·열화상·세그멘테이션·논리 카메라 시야, 수직 층이 있는 라이다 부채꼴, 소나 원뿔, IMU·GNSS·고도계·자력계·힘-토크·접촉 표시)과 센서 표(종류·주기·토픽·노이즈·링크), **조명**(방향광 광선·스폿 원뿔·점광원 범위)과 조명 표, 월드 설정(물리 프로필·중력·자기장·대기·바람·장면·측지 원점, GUI 카메라를 첫 시점으로), 스크립트 궤적을 걷는 **액터**(재생·시간 슬라이더), 개체군(grid·random·uniform·linear, 복제 1,000개도 원활), 저장된 `<state>` 자세, 관성 표시(질량 중심 + 등가 상자), 플러그인 매개변수 트리, Gazebo Classic / Gazebo Sim 판별, 3D 선택과 연결된 검색 가능한 내용 트리, 그리지 않은 요소 수. 화학 SD 파일은 [분야 메뉴](#분야-메뉴)로, 바이너리 `.sdf`는 파일 정보로 보여 줌 |
| OpenUSD (Isaac Sim) | `.usd` `.usda` `.usdc` `.usdz` | three.js USD 로더(USDC 바이너리 포함) + 자체 USDA 파서·스테이지 합성(서브레이어·참조·페이로드·변형): 3D 보기(upAxis·metersPerUnit), 프림 트리와 검색, 물리(아티큘레이션·강체·콜라이더·조인트 한계·드라이브, PhysX), 스테이지 메타데이터, 외부 레이어·텍스처는 📁로 |
| ROS 로그 (rosbag) | `.bag` `.mcap` `.db3` `.db3.zstd` `.mcap.zstd` | 자체 리더: ROS 1 bag(비압축·bz2·lz4 청크), MCAP(lz4·zstd 청크, ros1·CDR·JSON·Protobuf 메시지), ROS 2 rosbag2 SQLite(정의가 저장되지 않은 Humble 이전 bag은 내장 메시지 정의로 해석). 메시지 타입별 패널: 숫자 필드 시계열 차트, 이미지·압축 이미지·깊이 영상 재생(H.264는 WebCodecs), LaserScan, PointCloud2 3D, 경로·Odometry 궤적, OccupancyGrid 지도, tf 트리, 로그·메시지 표. 하나의 타임라인으로 **동기화 재생**(재생·단계 이동·배속·탐색, 차트·표 클릭으로 이동). File Preview 패널은 범위 읽기로 GB 단위 bag도 엽니다. 메시지 정의는 `.msg` 형식과 ROS 2 IDL을 모두 읽고, 파일 전체가 zstd로 압축된 `.db3.zstd` `.mcap.zstd`는 메모리에서 풀어 엽니다(최대 2 GiB). 수 GB bag은 [Large File 확장](https://github.com/hangams84/orca-file-preview-largefile-extention)이 45 MB 이하의 요약 MCAP(전체 개요·시간 구간·토픽 선택, rosbag2 분할 폴더 병합)으로 만들어 이 미리보기로 엽니다 |

</details>

<details><summary><b>시뮬레이션 · 동역학</b> — MuJoCo · Simulink · Adams · RecurDyn · CoppeliaSim · Webots · Protocol Buffers · XML</summary>

| 형식 | 확장자 | 엔진 · 표시 내용 |
| --- | --- | --- |
| MuJoCo (MJCF) | `.mjcf` `.xml` | 자체 MJCF 리더 + 로봇 장면(three.js): 바디 트리, 기본값·클래스(`<default>`), 모든 geom 형상, `<include>`, 메시·텍스처는 📁로, 조인트 슬라이더, 키프레임, 액추에이터·센서·텐던·등식 제약·접촉 표. 시뮬레이션은 실행하지 않음 |
| MATLAB Simulink | `.slx` `.mdl` | 자체 리더(SLX 패키지, 텍스트 MDL): 블록 다이어그램을 SVG로, 서브시스템 탐색과 경로 표시줄, 블록 인스펙터(매개변수), 솔버 설정, 썸네일. Stateflow 차트는 목록만 표시. 모델은 실행하지 않음 |
| Adams | `.adm` | 자체 Adams/Solver 데이터셋 리더: 파트·마커·조인트·모션·힘, GRAPHICS 형상을 3D로, 조인트 슬라이더와 표. 식(`FUNCTION=`)은 계산하지 않음. Adams View 바이너리(File Preview 패널의 `.bin`)는 파일 정보만 |
| RecurDyn | `.rdyn` | 파일 정보만(컨테이너, 버전 문자열, 들어 있는 그림): 구조가 공개되지 않은 형식 |
| CoppeliaSim | `.ttt` `.ttm` | 자체 리더: 헤더 정보, 오브젝트 트리, 썸네일, 복원할 수 있는 셰이프 메시. 조인트는 고정 좌표계로 표시 |
| Webots | `.wbt` `.proto` | 자체 리더 + 로봇 장면: 장면 트리, 조인트와 한계, 장치(카메라·라이다·센서), DEF/USE, 로컬 PROTO는 📁로 펼침, 없거나 웹에 있는 PROTO는 이름이 붙은 자리 표시 상자. PROTO 템플릿 코드는 실행하지 않음 |
| Protocol Buffers · XML | `.proto` `.xml` | Protocol Buffers 스키마 트리(패키지·메시지·필드·oneof·열거형·서비스), 일반 XML 요소 트리와 검색. 같은 확장자의 다른 형식은 [분야 메뉴](#분야-메뉴)로 |

</details>

<details><summary><b>게임 엔진</b> — Unity · Unreal Engine</summary>

| 형식 | 확장자 | 엔진 · 표시 내용 |
| --- | --- | --- |
| Unity | `.unity` `.prefab` `.asset` `.mat` `.anim` `.controller` `.meta` `.unitypackage` | 자체 Unity YAML 리더: 계층 구조와 인스펙터, 트랜스폼 3D 배치(기본 도형, 머티리얼 색, 프리팹 인스턴스), 머티리얼, 애니메이션 커브 그래프, 상태 머신 다이어그램, `.meta` 임포터 설정, 바이너리 SerializedFile 헤더·타입·오브젝트, 패키지 파일 트리와 미리보기 그림 및 포함된 에셋 열기, FBX·OBJ·DAE·glTF 모델 파일의 실제 메시(📁 또는 패키지 안, `.meta`의 fileID로 하위 메시 선택) |
| Unreal Engine | `.uasset` `.umap` `.uproject` `.uplugin` | 자체 패키지 리더(UE4·UE5 에디터 저장 파일): 패키지 요약, 썸네일, 이름·임포트·익스포트 표, 레벨의 액터, 소프트 참조, 에셋 레지스트리; 프로젝트·플러그인 설명(모듈, 플러그인). 쿠킹된 패키지·IoStore는 안내만 |

</details>

<details><summary><b>데이터 · AI</b> — AI 모델 · NumPy · 점군 · 복셀 · 지도/GIS</summary>

| 형식 | 확장자 | 엔진 · 표시 내용 |
| --- | --- | --- |
| AI 모델 (PyTorch) | `.pt` `.pth` `.ckpt` `.chkpt` `.pt2` `.ptl` `.safetensors` | 코드를 **실행하지 않는** 자체 pickle 해석기: state_dict·통째 저장한 모듈·TorchScript·torch.export·Lightning 체크포인트·레거시 pickle, safetensors. 보기 7종(**연산 그래프**·모듈 트리·레이어 표·파라미터 맵·아키텍처 도식(추론)·**텐서 검사기**·체크포인트 정보)과 SVG/PNG/JSON/Markdown 내보내기. File Preview 패널은 범위 읽기로 GB 단위 파일도 열고, 내용으로 판별한 bin·pkl 파일도 엽니다 |
| AI 모델 (ONNX·TFLite·GGUF·Keras·NumPy) | `.onnx` `.tflite` `.gguf` `.keras` `.h5` `.hdf5` `.npy` `.npz` | 같은 보기로 표시: ONNX·TFLite·Keras 연산 그래프, GGUF 메타데이터와 양자화 텐서(Q4_K 등) 값, HDF5·NumPy 배열. ONNX 외부 데이터는 📁 폴더로 연결 |
| NumPy 데이터 보기 | `.npy` `.npz` | 깊이 지도·2D 배열을 색 지도 이미지로(값 범위, 0/NaN 무효, 값 읽기), RGB(A) 이미지, N×3+ 점군, D×H×W 복셀과 단면 (텐서 보기와 함께) |
| 점군 | `.pcd` `.las` `.laz` (점만 있는 `.ply` 포함) | 자체 PCD(ascii·binary·binary_compressed)·LAS 1.0–1.4 리더 + laz-perf(WebAssembly): 색 기준(RGB·높이·반사 강도·ASPRS 분류·반사 순번·GPS 시각·추가 필드), 점 크기, 헤더·VLR·좌표계·필드 통계, 큰 점군은 고르게 골라 표시 |
| 복셀 | `.vox` | MagicaVoxel: 보이는 면만 그린 복셀 메시, 팔레트·장면 배치·재질·레이어 |
| 지도 · GIS 데이터 | `.geojson` `.topojson` `.kml` `.kmz` `.gpx` `.shp` `.dbf` `.gpkg` `.qgs` `.qgz` | 자체 리더 + proj4(좌표계) + sql.js(GeoPackage): 레이어별 벡터 지도(이동·확대, 경위선, 축척), 클릭하면 속성 팝업, 정렬·필터되는 속성 표, GPX 고도 프로파일, 한국 좌표계(EPSG:5186 등) 변환, CP949 속성, QGIS 프로젝트 레이어·스타일. 셰이프파일 부속 파일·QGIS 데이터는 📁로. 배경 지도는 없음(네트워크 없음) |

</details>

<details><summary><b>화학</b> — PDB/PDBQT · MOL2 · MDL molfile/SD · SMILES</summary>

| 형식 | 확장자 | 엔진 · 표시 내용 |
| --- | --- | --- |
| PDB · PDBQT | `.pdb` `.pdbqt` | 자체 리더: 모델, 사슬, HELIX/SHEET 이차 구조, CONECT 또는 원자 거리로 정한 결합, B-인자. PDBQT: 부분 전하, AutoDock 원자 형식, 비틀림 트리, 결합 친화도가 있는 Vina 포즈. 바이너리 Microsoft 디버그 기호 `.pdb`는 파일 정보로 보여 줌 |
| MOL2 | `.mol2` | 여러 분자가 든 Tripos MOL2: 원자 형식, 부분 전하, 결합 차수, 잔기 |
| MDL molfile · SD 파일 | `.mol` `.sdf` | V2000 · V3000 molfile, 데이터 항목이 있는 SD 파일(레코드 표). `.sdf`는 Gazebo SDFormat과 [분야 메뉴](#분야-메뉴)로 구분 |
| SMILES | `.smi` `.smiles` | 자체 SMILES 파서와 2D 구조식 배치(좌표 생성) |

**보기**: 3D(볼앤스틱 · 막대 · 공간 채움 · 와이어 · 카툰, 원소 · 사슬 · 잔기 · 이차 구조 · B-인자 · 전하 · 비틀림 가지별 색, 원자에 마우스를 올리거나
눌러 정보 보기, 거리 측정), 2D SVG 구조식, 정렬되는 표(레코드 · 포즈, 원자, 잔기, 사슬, 결합, 속성), 정보(Hill 분자식, 분자량, 개수, 전하).

</details>

<details><summary><b>의료 영상</b> — DICOM · NIfTI · NRRD · MetaImage</summary>

| 형식 | 확장자 | 엔진 · 표시 내용 |
| --- | --- | --- |
| DICOM | `.dcm` | 자체 리더: 명시적 · 암시적 VR, 빅 엔디언, deflate, 시퀀스, 사설 태그, 문자 집합(한국어 포함), 다중 프레임 · Enhanced. 디코딩하는 전송 구문: 비압축(LE · BE), deflate, RLE 무손실, JPEG 기준선, JPEG 무손실 (JPEG 2000 · JPEG-LS · HTJ2K · MPEG은 헤더와 안내 메시지). 📁 폴더에서 시리즈를 위치 순으로 조립(시리즈 선택), DICOMDIR 트리. File Preview 패널은 `DICOMDIR`과 확장자 없는 DICOM 파일도 엶 |
| NIfTI · ANALYZE | `.nii` `.nii.gz` | NIfTI-1/2, 모든 자료형, sform/qform 방향, 4D/5D. File Preview 패널은 `.hdr`/`.img` 쌍(NIfTI, ANALYZE 7.5)도 엶 |
| NRRD | `.nrrd` `.nhdr` | 붙은 데이터와 분리된 데이터(`.nhdr` + 데이터 파일은 📁로), raw · gzip · bzip2 · ascii · hex 인코딩 |
| MetaImage | `.mha` `.mhd` | 단일 파일 `.mha`, `.mhd` + `.raw`/`.zraw` 데이터 파일(📁로) |

**보기**: 직교 3단면 · 단일 단면 · 3D를 포함한 2×2(단면 또는 회전하는 MIP), 연결된 십자선, 창 너비/레벨과 프리셋(파일 값, CT 뇌 · 복부 · 폐 · 뼈 · 종격동,
자동, 전체), 색 지도, 확대 · 이동, 마우스 위치의 값과 LPS/RAS mm 좌표, 방향 글자, 시간 슬라이더, 거리 측정, 정보(크기 · 간격 · 방향 · 히스토그램),
검색되는 태그 표(태그 2,434개 사전). 샘플은 모두 합성 팬텀이며 환자 데이터는 없습니다.

</details>

<details><summary><b>3D 프린팅 · CNC</b> — G 코드 · 바이너리 G 코드 · 슬라이스된 3MF · CNC 프로그램</summary>

| 형식 | 확장자 | 엔진 · 표시 내용 |
| --- | --- | --- |
| G 코드 (3D 프린터) | `.gcode` `.g` `.gco` | 자체 해석기: G0/G1, G2/G3 원호(I/J, R), 절대·상대 좌표와 압출(G90/G91, M82/M83, G92), 인치/mm, 펌웨어 리트랙션(G10/G11), 공구 교환. 레이어는 슬라이서 주석 또는 Z로, 기능(벽·채움·서포트 등)은 슬라이서 주석으로 구분(PrusaSlicer, Cura, Simplify3D, Bambu Studio/OrcaSlicer 형식). 기능·속도·레이어 높이·선폭·익스트루더·팬·온도·레이어 순서별 색, 이동 경로 표시 전환, 레이어 범위 슬라이더, 코드 목록과 양방향으로 연결된 재생/탐색 시뮬레이션(줄이나 경로를 누르면 서로 찾아감), 내장 미리보기 그림(PNG, JPG, QOI), 슬라이서 설정과 통계 |
| 바이너리 G 코드 | `.bgcode` | 바이너리 G 코드 형식 자체 리더: heatshrink·MeatPack 해제, CRC 검사, 메타데이터와 미리보기 그림; G 코드처럼 그림 |
| 슬라이스된 3MF | `.gcode.3mf` | 플레이트마다 들어 있는 G 코드(`Metadata/plate_N.gcode`)를 플레이트 선택, 플레이트 그림, 슬라이스 정보의 필라멘트 색과 함께 표시 |
| CNC 프로그램 | `.nc` `.ngc` `.mpt` `.mpf` `.spf` `.tap` `.cnc` | 방언을 자동으로 알아보는 자체 해석기: Fanuc/ISO(O 번호, M98/M99 보조 프로그램, IF/GOTO/WHILE 매크로 변수, 고정 사이클 G73/G81–G89 전개, 선반 프로그램), LinuxCNC(o-word 서브루틴·반복, 번호·이름 매개변수, 수식), Sinumerik(R 매개변수, DEF 변수, IF/FOR/WHILE/REPEAT, CR= 원호, TRANS/ROT 프레임, CYCLE81–89 전개, 그 밖의 사이클은 표시점). 급속 이송과 절삭을 다른 색으로, G17/G18/G19 평면의 원호, 공작물 좌표계, 인치/mm, 공구별 색이 있는 공구 목록, 가공 범위 상자, 가공 시간, 강조 표시된 코드 목록, 진행 슬라이더, 그리지 못한 모든 단어에 대한 경고. NetCDF 데이터인 `.nc` 파일은 차원·변수·속성을 보여 줌 |

**슬라이서 프로젝트**(Bambu Studio, OrcaSlicer, PrusaSlicer의 `.3mf`, 3D · CAD 행): 베드가 있는 플레이트(플레이트 선택, 모든 플레이트), 객체와 그 부품·수정자·빼기 부품·서포트 차단, 익스트루더 지정과 칠한 색(삼각형마다 가장 많이 칠한 필라멘트), 필라멘트, 출력 설정 요약, 플레이트 미리보기 그림을 보여 줍니다. 3MF 생산 확장 파일(`3D/Objects/*.model`의 구성 요소)도 조립합니다. `.mpt`는 문서로 정해진 소유 프로그램이 없어 ISO G 코드 프로그램으로 읽고 방언은 내용으로 정합니다. CNC 가공 시간은 급속 이송 속도를 5,000 mm/min으로 가정합니다.

</details>

### 분야 메뉴

같은 확장자를 여러 분야에서 쓰면, 미리보기는 내용으로 판단한 분야로 파일을 열고 툴바의 **분야** 선택 상자에 다른 분야를 보여 줍니다.
고른 분야는 파일별로 기억합니다.

- `.sdf`: 로봇 · Gazebo SDFormat / 화학 · MDL SD 파일
- `.xml`: MuJoCo MJCF / URDF / Gazebo SDFormat / XML 트리
- `.proto`: Webots PROTO / Protocol Buffers 스키마
- `.mdl`: Simulink 모델 / 기타(Source 엔진 모델 등, 파일 정보)
- `.bin`(File Preview 패널): AI 모델 가중치 / Adams View 바이너리

## 큰 파일

Orca 편집기는 플러그인에 파일을 **최대 50 MB**까지만 넘깁니다(이미지·PDF 제외, 플러그인에서 바꿀 수 없음,
[stablyai/orca#46775](https://github.com/stablyai/orca/issues/46775)). 더 큰 파일은 File Preview 패널이나 별도의 Large File 확장으로 엽니다.

| 여는 곳 | 크기 | 방식 |
| --- | --- | --- |
| Orca 편집기 탭 | 최대 50 MB | 파일을 그대로 엽니다 |
| **File Preview 패널** (오른쪽 사이드바) | 최대 1 GB · 범위 읽기 형식(ROS bag, AI 모델)은 크기 제한 없음 | 같은 렌더러로 표시, 필요한 부분만 읽음 |
| [Large File 확장](https://github.com/hangams84/orca-file-preview-largefile-extention) (별도 플러그인) | 수 GB | 45 MB 이하의 미리보기 파일(요약 MCAP, 단순화한 3D 등)을 만들어 엶 |

G 코드와 CNC 프로그램은 File Preview 패널에서 크기 제한 없이 열립니다. 파일을 범위로 나눠 읽고 이어지는 짧은 이동은 합치며, 코드 목록은 처음 50,000줄과 마지막 20,000줄을 보여 줍니다.

STEP 파일은 gzip으로 압축해 `.stpz`로 열 수도 있습니다(보통 5–8배 줄어듭니다): `gzip -c model.step > model.stpz`.

### File Preview 패널

오른쪽 사이드바의 **File Preview** 패널에서 "파일 열기…", "폴더 열기…" 또는 끌어 놓기로 파일을 열면 같은 렌더러로 표시합니다.
Orca 편집기의 50 MB 한도가 적용되지 않으며(렌더러 자체 한도만 적용, 최대 1 GB) 워크스페이스 밖의 파일도 열 수 있습니다. 함께 연 파일은
참조 파일로 사용됩니다. 추가 권한은 필요하지 않습니다.

## 참조 파일 (📁 · 끌어 놓기)

Orca는 편집기에 연 파일 하나만 플러그인에 전달합니다. 툴바의 📁 버튼으로 폴더를 선택하거나(Shift를 누른 채 누르면 파일 선택)
파일을 미리보기에 끌어다 놓으면, 플러그인이 샌드박스 프레임 안에서 그 파일들을 함께 읽습니다.

| 미리보기 | 폴더나 파일을 지정하면 추가되는 기능 |
| --- | --- |
| 로봇 (URDF/xacro) | 메시(STL, 텍스처가 있는 DAE, `.mtl`이 있는 OBJ, glTF)가 자리 표시자를 대체하고 조인트 자세는 유지. `xacro:include` 처리(`$(find pkg)`, 상대 경로, 중첩). SDF: `<include>` 모델(`model://`, 상대 경로, `model.config`)과 높이맵 이미지. Fuel 등 웹 주소는 받지 않고 목록으로 표시 |
| 3D | OBJ 재질과 텍스처, glTF 외부 `.bin`과 이미지, DAE 텍스처 |
| CAD 도면 (DXF) | 외부 참조(xref)를 `XREF\|레이어`로 삽입, IMAGE 엔터티 표시 |
| KiCad | 하위 시트 탐색(인스턴스별 참조 기호), `.kicad_pro` → 회로도·보드, 사용자 `.kicad_wks` |
| Altium | `.PrjPcb` → 회로도·보드·라이브러리를 미리보기 안에서 열기, 시트 심볼 → 하위 시트, `.PrjPcbStructure`로 계층 |
| SolidWorks | 저장된 배치로 **어셈블리 3D** 표시 (2015 이후 파일은 파트 파일 불필요, 2014 파일은 지정한 파트 파일 사용) |
| EPLAN | 매크로 그래픽 표시(`.ema` `.emp`, `.edz` 안의 매크로), `.elk` + `.edb` 폴더 → 프로젝트 속성, 페이지, 부품 목록 |
| 의료 영상 | DICOM 시리즈 폴더 → 위치 순으로 쌓은 볼륨과 시리즈 선택(최대 1 GB). `.mhd` · `.nhdr` · `.hdr`의 데이터 파일(`.raw` `.zraw` `.img` 등) |
| 시뮬레이션 (MuJoCo · Webots) | MJCF `<include>` 파일, 메시(STL · OBJ)와 텍스처 그림. Webots 로컬 PROTO 파일이 자리 표시 상자를 대체 |

## 설치 · 업데이트 · 제거

### Orca 앱에서 (권장)

[빠른 시작](#빠른-시작)의 네 단계를 따릅니다(Orca **1.4.252** 이상). 화면별 안내: [docs/install-guide/ko.md](docs/install-guide/ko.md)

<!-- install-guide-thumbs -->
<a href="docs/install-guide/ko.md"><img src="docs/install-guide/ko/05-from-git-url.png" width="32%" alt="5"><img src="docs/install-guide/ko/08-install.png" width="32%" alt="8"><img src="docs/install-guide/ko/10-enable.png" width="32%" alt="10"></a>

`.dwg` · `.dwt` 미리보기가 필요하면 같은 방법으로 `https://github.com/hangams84/orca-file-preview-dwg.git`도 설치합니다.

### 명령줄 (CLI)

```sh
# GitHub에서 최신 버전 설치 (Orca 1.4.252+). Orca가 요청 권한과 승인 지문을 출력합니다.
orca plugin install https://github.com/hangams84/orca-file-preview
orca plugin install https://github.com/hangams84/orca-file-preview --approve <fingerprint>
# 특정 버전: https://github.com/hangams84/orca-file-preview#v1.0.2

# 또는 로컬 폴더
orca plugin install ./plugin
```

### 실행 파일 · 스크립트

[GitHub Releases](https://github.com/hangams84/orca-file-preview/releases)에서 내려받습니다. Orca 1.4.248 이상이 설치되어 한 번 이상
실행된 PC가 필요하며 관리자 권한은 필요 없습니다. 모든 설치 프로그램은 Orca가 요청하는 권한을 보여 주고, 사용자가 확인한 뒤에만 승인합니다.

| OS | 실행 파일 | 스크립트 (zip · tar.gz 패키지) |
| --- | --- | --- |
| Windows 10/11 | `FilePreviewSetup-<버전>.exe` (메뉴: 설치 · 업데이트 · 제거 · 상태) | `installer\windows\install.cmd` |
| macOS | `File-Preview-Setup-<버전>-macos.zip` → *File Preview Setup.app* | `installer/macos/Install File Preview.command` |
| macOS · Linux | `sh file-preview-setup-<버전>.run [install\|update\|uninstall\|status]` | `sh installer/linux/install.sh` (Linux) |

- 실행 파일은 코드 서명이 되어 있지 않습니다. Windows SmartScreen이 막으면 *추가 정보* → *실행*, macOS Gatekeeper가 막으면 Control-클릭 → *열기*.
- Orca 1.4.248–1.4.251에는 `plugin install`이 없어 개발 폴더 등록(`plugin dev load`)으로 설치합니다. 이 경우 그 폴더를 삭제하지 마세요.
- Windows 7/8은 Orca가 지원하지 않아 설치 프로그램이 안내 메시지를 보여 주고 설치를 거부합니다(Windows 10 이상 필요).

자세한 옵션: [installer/README.md](installer/README.md)

### 업데이트와 제거

| 설치 방법 | 업데이트 | 제거 |
| --- | --- | --- |
| Orca 앱 · CLI (키는 `orca plugin list`로 확인) | `orca plugin update <키>` | `orca plugin uninstall <키>` |
| 실행 파일 | `FilePreviewSetup-<버전>.exe` 메뉴 또는 `/update` · `file-preview-setup-<버전>.run update` · macOS *File Preview Setup.app* | 같은 곳에서 `/uninstall` · `uninstall` |
| 스크립트 | `installer\windows\update.cmd` · macOS `Update File Preview.command` · `sh installer/linux/update.sh` | `uninstall.cmd` · `Uninstall File Preview.command` · `sh installer/linux/uninstall.sh` |

Git URL로 설치한 플러그인은 업데이트하면 최신 버전 태그로 이동합니다. 실행 파일과 스크립트의 업데이트는 이 저장소의 최신 GitHub 릴리스를
확인하고, 패키지를 내려받아 SHA-256을 검증한 뒤 승인을 거쳐 다시 설치하며, 직전 버전 하나를 보관합니다. `--check`(Windows `-Check`)는
업데이트 여부만 확인합니다.

## Rust 코어

File Preview에서 계산이 많은 커널 — LZ4 · zstd · bzip2 · xz 같은 압축 해제, 텍스처 · 이미지 변환, 점군 처리 — 은 WebAssembly로
컴파일한 Rust 모듈 `fpcore.wasm`(소스는 `rust/`)에서 실행됩니다. 같은 모듈을 File Preview와 Large File 확장이 함께 씁니다.

- 모든 커널은 TypeScript 구현을 대체 경로로 유지하며, 두 구현은 같은 결과를 내야 합니다(`node tools/rust-parity.mjs`로 확인).
- 커널 목록과 벤치마크: [docs/rust-core.md](docs/rust-core.md)

## 제한 사항

- **편집기 50 MB 한도**: Orca는 플러그인 편집기에 파일을 최대 50 MB까지만 넘깁니다. 더 큰 파일은 [File Preview 패널](#file-preview-패널)이나
  Large File 확장으로 여세요([큰 파일](#큰-파일)). 플러그인 자체 한도는 1 GB입니다.
- **‘소스’ 보기로 먼저 열리는 형식**: `.txt` `.csv` `.tsv` `.html` `.htm`은 Orca가 직접 여는 형식이라 ‘소스’ 보기가 먼저 열립니다.
  탭 오른쪽 위의 보기 전환 버튼에서 미리보기를 선택합니다.
- **UTF-8이 아닌 텍스트(EUC-KR 등)**: Orca가 UTF-8로 디코딩해 넘기므로 글자가 �로 바뀝니다. 안내 막대의 **원본 파일 열기…**로 같은 파일을
  고르거나 [File Preview 패널](#file-preview-패널)로 열면 원래 인코딩으로 보입니다.
- **CAD 엔진 크기**: OpenCascade로 여는 STEP 파일은 원본 기준 약 200 MB가 실질적인 상한입니다.

<details><summary>자세히: 인코딩, CAD 측정값, 형식별로 표시하지 않는 내용, 테스트 범위</summary>

- **UTF-8이 아닌 텍스트 파일**: Orca 편집기 탭은 첫 8 KB에 NUL 바이트가 없는 파일을 텍스트로 보고 UTF-8로 디코딩해 넘깁니다.
  EUC-KR(CP949)·Shift_JIS 등으로 저장된 `.txt` `.csv` `.html` `.dxf`(R12) 같은 파일은 이때 글자가 �로 바뀌어 플러그인이 되살릴 수 없습니다.
  **UTF-8로 저장…**(데스크톱)으로 UTF-8 사본을 만들 수 있습니다(CSV는 Excel용 BOM 포함, HTML은 charset 선언도 바꿈, DXF는 코드 페이지를 유지해야 해서 제외).
  명령줄 변환: `iconv -f CP949 -t UTF-8 in.csv > out.csv` · PowerShell 7: `Get-Content in.csv -Encoding 949 | Set-Content out.csv -Encoding utf8BOM`.
- **CAD 엔진 크기**: OpenCascade(32비트 WebAssembly, 최대 4 GB 메모리). 실측(부품이 많은 합성 어셈블리): 61 MB 1.5분 · 189 MB 14분 ·
  343 MB는 30분 안에 끝나지 않음 · 412 MB는 메모리 부족.
- **표시하지 않는 내용**:
  - EPLAN: 회로도 페이지(EPLAN 고유 바이너리 객체 저장소 `.eod`/`.eox`)와 심볼 라이브러리 그래픽.
  - Altium Designer: 공개 문서가 없는 형식이라 공개된 형식 설명을 바탕으로 읽으며, 스크립트로 만든 합성 샘플과 공개 파일 671개(오류 0)로 시험했습니다. 3D 바디와 3D 보기, 붓지 않은 폴리곤 외곽, 새 레코드 종류의 회로도 개체(노트로 개수 표시)는 그리지 않습니다. ASCII 형식 PCB는 지원하지 않고, 넷은 시트마다 따로 계산합니다(계층 전체 연결 없음).
  - SolidWorks: 정확한 B-rep 형상과 도면 뷰는 다시 그리지 않고 저장된 그림을 보여 줍니다. 숨김·억제된 구성 요소는 목록에만 표시됩니다.
  - draw.io: 내장되지 않은 스텐실 라이브러리(`mxgraph.aws4.*` 등)는 이름이 적힌 점선 상자로, 원격 그림은 자리 표시자로 표시됩니다.
  - Visio: 수식은 계산하지 않고 저장된 값을 씁니다. 바이너리 `.vsd`는 지원하지 않습니다(안내 메시지).
  - DWF: 해석할 수 없는 명령이 포함된 시트는 패키지에 저장된 썸네일과 안내 메시지를 보여 줍니다.
  - DWG(별도 플러그인): 3D 솔리드·영역(ACIS), 래스터 이미지 내용, OLE, xref는 그리지 않고 목록으로 알립니다.
  - ROS: XCDR2·PL_CDR 인코딩, IDL의 union·map·`@mutable` 형식, ROS 1 bag v1.2는 안내 메시지로 대신합니다. 차트는 토픽당 최대 8,000점을 표본으로 그립니다.
  - Office: PPTX의 차트·SmartArt와 스프레드시트의 셀 스타일은 단순화해 표시하며, 스프레드시트는 처음 20,000행만 보여 줍니다.
    `.hwp`의 수식·차트·OLE 개체는 이름이 붙은 상자로 표시합니다.
  - Gazebo SDFormat: `<state>`의 조인트 각도는 적용하지 않고, 액터의 골격 애니메이션은 재생하지 않으며(궤적만 이동), DEM 높이맵은 읽지 않습니다.
    파일의 조명은 표시만 하고 3D 보기를 비추지 않습니다. Fuel 등 웹 주소의 모델은 받지 않고 목록으로 보여 줍니다.
  - 화학: 이차 구조는 HELIX/SHEET 레코드에서만 가져옵니다(DSSP 계산 없음). 케이지 구조의 2D 배치는 근사입니다. PDB 원자 150만 개,
    SD 레코드 5만 개, SMILES 10만 줄을 넘으면 앞부분만 읽고 그렇다고 알립니다.
  - 의료 영상: 비스듬한(oblique) 볼륨은 가장 가까운 직교 단면으로 보여 줍니다. DICOM 시리즈는 최대 1 GB, 1 GB가 넘는 `.nii.gz`는 열지 않습니다.
    JPEG 2000 · JPEG-LS · HTJ2K · MPEG 압축 DICOM은 헤더만 보여 줍니다.
  - 시뮬레이션 · 동역학: 어떤 모델도 시뮬레이션하지 않습니다. Simulink의 Stateflow 차트는 목록만, Webots PROTO 템플릿은 실행하지 않고, Adams View
    바이너리(`.bin`)와 RecurDyn(`.rdyn`)은 파일 정보만 보여 줍니다. CoppeliaSim 조인트는 고정 좌표계로 표시하며, `.ttt`/`.ttm` 구조는 오픈 소스
    라이브러리를 보고 역설계한 것이라 CoppeliaSim이 저장한 파일로는 검증하지 않았습니다.
  - 3D 프린팅 · CNC: 공구 반경 보정(G41/G42), 회전축, 선반 황삭 사이클(G70–G76, 그 밖의 Sinumerik 사이클)은 계산하지 않고 프로그램 경로나 표시점을 경고와 함께 그립니다. 3MF의 칠한 삼각형은 안쪽 무늬가 아니라 가장 많이 칠한 색 하나로 보여 줍니다. 암호화된 바이너리 G 코드는 그리지 않으며, Heidenhain 프로그램은 직선과 원만 그립니다.
- **테스트 범위**: 모바일 클라이언트는 실제 기기가 아니라 브라우저 하네스(휴대폰 프로필, WebKit, 구형 엔진 모드)로 테스트했습니다.
  MuJoCo · Simulink · Adams · RecurDyn · CoppeliaSim · Webots 리더는 스크립트로 만든 합성 샘플로만 테스트했고, 각 도구가 저장한 실제 파일로는
  아직 테스트하지 않았습니다. 화학 · 의료 영상 샘플도 모두 합성 파일입니다(의료 영상은 환자 데이터가 없는 팬텀).

</details>

<a id="ci-matrix"></a>

## Orca 버전별 호환성 (CI)

`.github/workflows/orca-compat.yml`이 각 Orca 릴리스를 Ubuntu · macOS · Windows에 새로 설치한 뒤 플러그인을 설치하고 테스트합니다.
플러그인, 설치 스크립트, 테스트 도구의 변경 사항이 `main`에 푸시될 때와 매주 월요일(09:00 KST)에 자동으로 실행되고 아래 표도 갱신됩니다. 실행할 때마다 최신 Orca 릴리스를 찾아 함께 테스트하고, 새 릴리스는 테스트 대상 목록(`.github/orca-versions.json`)에 추가됩니다. 맨 윗줄이 최신 결과 요약입니다.

<details><summary>Orca 버전 × OS 결과 표</summary>

<!-- ci-matrix:start -->
**Orca compatibility CI** — ⏸ 8 job(s) not run, the rest passing · 2026-12-29 12:07 UTC · [run](https://github.com/hangams84/orca-file-preview/actions/runs/52508970724)

| Orca | Ubuntu 24.04 (Docker) | Ubuntu 26.04 (Docker) | macOS 15 arm64 | Windows 10 kernel (Server 2022) | Windows 11 kernel (Server 2025) |
| --- | --- | --- | --- | --- | --- |
| 1.4.326 | ✅ 9/9 | ✅ 9/9 | ⏸ not run | ✅ 10/10 | ✅ 10/10 |
| 1.4.311 | ✅ 9/9 | ✅ 9/9 | ⏸ not run | ✅ 10/10 | ✅ 10/10 |
| 1.4.304 | ✅ 9/9 | ✅ 9/9 | ⏸ not run | ✅ 10/10 | ✅ 10/10 |
| 1.4.300 | — | — | — | — | ✅ 10/10 |
| 1.4.299 | — | — | — | — | ✅ 10/10 |
| 1.4.291 | — | — | — | — | ✅ 10/10 |
| 1.4.290 | — | — | — | — | ✅ 10/10 |
| 1.4.287 | — | — | — | — | ✅ 10/10 |
| 1.4.282 | ✅ 9/9 | ✅ 9/9 | ⏸ not run | ✅ 10/10 | ✅ 10/10 |
| 1.4.281 | — | — | — | — | ✅ 10/10 |
| 1.4.278 | — | — | — | — | ✅ 10/10 |
| 1.4.277 | ✅ 9/9 | ✅ 9/9 | ✅ 12/12 | ⏸ not run | ✅ 10/10 |
| 1.4.258 | ✅ 9/9 | ✅ 9/9 | ⏸ not run | ✅ 10/10 | ✅ 10/10 |
| 1.4.257 | ✅ 9/9 | — | — | — | — |
| 1.4.256 | ✅ 9/9 | — | — | — | — |
| 1.4.255 | ✅ 9/9 | — | — | — | — |
| 1.4.254 | ✅ 9/9 | — | — | — | — |
| 1.4.253 | ✅ 9/9 | ✅ 9/9 | ⏸ not run | ✅ 10/10 | ✅ 10/10 |
| 1.4.252 | ✅ 9/9 | — | — | — | — |
| 1.4.251 | ✅ 9/9 | — | — | — | — |
| 1.4.250 | ✅ 9/9 | — | — | — | — |
| 1.4.249 | ✅ 9/9 | — | — | — | — |
| 1.4.248 | ✅ 9/9 | ✅ 9/9 | ⏸ not run | ✅ 10/10 | ✅ 10/10 |
| 1.4.247 (below min, informational) | ✅ 9/9 | — | — | — | — |

Windows 7: ✅ the installer refuses with a clear message — Orca (Electron 23+) needs Windows 10 or later, and no Windows 7 CI runners exist. Windows 10/11 columns run on GitHub's Windows Server images, which share the Windows 10 (build 20348) and Windows 11 24H2 (build 26100) kernels; Windows 11 Pro 26200 was also tested on a real PC.

Each cell: a fresh Orca install of that version → plugin install with approval → validate · unit tests · static check → every fixture opened in the plugin editor → finished renders captured → plugin log free of errors (Windows also installs and removes through `installer/windows`). 1.4.247 is below the declared minimum (`engines.orca` >=1.4.248): Orca does not enforce that for folder installs, so its row is informational.

<details><summary>Not run (job cancelled, e.g. no free runner)</summary>

- macos · Orca 1.4.248
- macos · Orca 1.4.253
- macos · Orca 1.4.258
- macos · Orca 1.4.282
- macos · Orca 1.4.304
- macos · Orca 1.4.311
- macos · Orca 1.4.326
- windows-2022 · Orca 1.4.277

</details>
<!-- ci-matrix:end -->

</details>

### 운영체제별 테스트

실제 Orca(1.4.258)를 새로 설치하고 플러그인 설치 → 검사 → 단위 테스트 → 전체 픽스처 마운트 → 렌더 캡처를 수행합니다.

| 환경 | 실행 | 결과 |
| --- | --- | --- |
| Ubuntu 22.04 / 24.04 / 26.04 | `bash tools/platform-test/run-docker.sh 22.04 24.04 26.04` (WSL2 또는 Linux의 Docker, Xvfb) | 9/9 · 9/9 · 9/9 (26.04.1, Orca 1.4.277) |
| macOS 15 (arm64) | GitHub Actions `platform-macos` 워크플로 (`gh workflow run platform-macos --ref ci/macos-orca`) | 12/12 |
| Windows 11 | `node tools/verify.mjs --round <n>` (설치된 Orca 앱) | 10/10 |

증빙: `docs/evidence/platforms/` (summary.md, contact-sheet.png, 캡처, 로그)

## 개발

```sh
npm ci
npm run vendor                 # 서드파티 라이브러리를 plugin/vendor로 번들
node tools/build-rust.mjs      # rust/fpcore → plugin/vendor/fpcore, largefile-plugin/vendor/fpcore (rustup 필요)
node tools/rust-parity.mjs     # Rust 커널과 TypeScript 대체 구현의 결과가 같은지 확인
orca plugin dev load plugin --approve <fingerprint>
npm run typecheck
node tools/harness/run.mjs --only docx,pdf --profiles desktop-dark,mobile-light
node tools/verify.mjs --round <n> && node tools/build-docs.mjs
node tools/check-readmes.mjs   # README 11개 언어의 언어 표시줄·링크·형식 표 검사
```

### 저장소 구조

```text
plugin/            배포되는 플러그인 (orca-plugin.json, editor/, panel/, vendor/)
rust/              Rust 계산 코어 fpcore (WebAssembly로 빌드, tools/build-rust.mjs)
largefile-plugin/  Large File 확장 소스 (MIT, 별도 플러그인)
dwg-plugin/        File Preview DWG 소스 (GPL-3.0-or-later, 별도 플러그인)
installer/         Windows · macOS · Linux 설치 스크립트
samples/           테스트 픽스처와 샘플 갤러리 (tools/make-samples.py 등)
tools/harness/     Orca와 같은 CSP + 모의 호스트 브라우저 하네스 (Playwright)
tools/verify.mjs   검증 라운드 실행기 (tsc, validate, 단위 테스트, 하네스 4종, fuzz, Orca 앱 캡처)
docs/              개발·검증 문서 (README.md, index.html, evidence/, release-notes/, rust-core.md)
```

검증 기록과 스크린샷은 [docs/README.md](docs/README.md) · [docs/index.html](docs/index.html)에, 변경 내역은 [CHANGELOG.md](CHANGELOG.md)에 있습니다.

## 라이선스

이 프로젝트는 MIT 라이선스로 배포됩니다([LICENSE](LICENSE)). 번들된 라이브러리는 각각의 라이선스를 따릅니다:
[plugin/THIRD_PARTY_NOTICES.md](plugin/THIRD_PARTY_NOTICES.md).
`.dwg` · `.dwt`용 **File Preview DWG**는 GPL-3.0-or-later인 별도 플러그인이며 이 MIT 플러그인에 포함되지 않습니다.
Large File 확장도 별도의 MIT 플러그인입니다.
