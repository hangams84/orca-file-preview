#!/usr/bin/env node
// Writes samples/README.md, the sample gallery page, from samples/gallery/gallery.json
// (made by tools/make-sample-gallery.mjs) and the descriptions below.
// Every gallery entry must appear in exactly one group; the script fails otherwise,
// so a new sample cannot silently drop off the page.
// Usage: node tools/make-sample-page.mjs
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const SAMPLES = join(ROOT, 'samples')
const gallery = JSON.parse(readFileSync(join(SAMPLES, 'gallery', 'gallery.json'), 'utf8'))
const byFile = new Map(gallery.map((e) => [e.file, e]))

// [file, description]. Order is the order on the page.
const GROUPS = [
  {
    id: 'office', title: '문서 · Office documents',
    intro: 'Word, PowerPoint, Excel, PDF, 한글 문서. 쪽 넘김·확대·검색은 미리보기 도구 모음에서 합니다.',
    items: [
      ['sample.docx', 'Word 문서'],
      ['sample-links.docx', '하이퍼링크가 있는 Word 문서'],
      ['sample.doc', 'Word 97-2003 바이너리 문서'],
      ['sample-word97.doc', 'Word 97 형식 문서'],
      ['sample-large.doc', '100쪽이 넘는 큰 .doc'],
      ['sample-docx.doc', '확장자는 .doc이지만 실제로는 DOCX인 파일 (자동 감지)'],
      ['sample-rtf.doc', 'RTF로 저장된 .doc (자동 감지)'],
      ['sample-html.doc', 'HTML로 저장된 .doc (자동 감지)'],
      ['sample.pptx', 'PowerPoint 프레젠테이션'],
      ['sample-shapes.pptx', '도형 40종 슬라이드 (자체 OOXML 렌더러)'],
      ['sample.ppt', 'PowerPoint 97-2003 프레젠테이션'],
      ['sample-ppt97.ppt', 'PowerPoint 97 형식'],
      ['sample-large.ppt', '120장짜리 큰 .ppt'],
      ['sample-pptx.ppt', '확장자는 .ppt이지만 실제로는 PPTX인 파일'],
      ['sample.xlsx', 'Excel 통합 문서'],
      ['sample-large.xlsx', '6,000행 × 12열 큰 시트'],
      ['sample.xls', 'Excel 97-2003 통합 문서'],
      ['sample.ods', 'OpenDocument 스프레드시트'],
      ['sample.pdf', 'PDF 문서 (pdf.js)'],
      ['sample-slides.pdf', '슬라이드를 PDF로 내보낸 문서'],
      ['sample-large.pdf', '여러 쪽 PDF'],
      ['sample-password.pdf', '암호가 걸린 PDF — 암호 입력 화면'],
      ['sample.hwp', '한글 HWP 5.0 문서'],
      ['sample.hwpx', '한글 HWPX 문서 (16쪽)']
    ]
  },
  {
    id: 'text', title: '텍스트 · 웹 · 이미지 · Text, web and images',
    intro: '표 형식 텍스트는 정렬·검색이 되는 표로, HTML·SVG는 스크립트를 막은 샌드박스에서 보여 줍니다.',
    items: [
      ['sample.csv', 'CSV 표 (502행)'],
      ['sample-large.csv', '50,000행 CSV'],
      ['sample-semicolon.csv', '세미콜론 구분 CSV (구분자 자동 감지)'],
      ['sample-longcell.csv', '아주 긴 셀이 있는 CSV'],
      ['sample-euckr.csv', 'EUC-KR 인코딩 CSV ¹'],
      ['sample.tsv', '탭 구분 TSV'],
      ['sample.txt', '일반 텍스트'],
      ['sample-euckr.txt', 'EUC-KR 인코딩 텍스트 ¹'],
      ['sample.log', '로그 파일'],
      ['sample.html', 'HTML 문서'],
      ['sample-euckr.html', 'EUC-KR로 선언된 HTML ¹'],
      ['sample-utf16.xhtml', 'UTF-16LE XHTML'],
      ['sample.svg', 'SVG 그림'],
      ['sample-viewbox.svg', 'viewBox만 있는 SVG'],
      ['sample.bmp', 'BMP 이미지'],
      ['sample.gif', '움직이는 GIF (프레임 정보)']
    ]
  },
  {
    id: 'adobe', title: 'Photoshop · Illustrator',
    intro: 'PSD/PSB는 저장된 합성 이미지와 레이어 트리(보이기 전환 시 다시 합성)를, AI는 아트보드와 XMP 정보를 보여 줍니다. 모든 그림은 가상의 데모입니다.',
    items: [
      ['sample.psd', 'PSD (RGB 8비트, 그룹·숨긴 레이어·텍스트·곱하기 레이어)'],
      ['sample-no-composite.psd', '합성 이미지 없이 저장된 PSD (레이어로 직접 합성)'],
      ['sample-16bit.psd', '16비트 PSD'],
      ['sample-cmyk.psd', 'CMYK PSD (sRGB로 근사 변환)'],
      ['sample-lab.psd', 'Lab PSD'],
      ['sample.psb', '큰 문서 형식 PSB'],
      ['sample.ai', 'PDF 호환 Illustrator 파일 (아트보드 2개)'],
      ['sample-textroute.ai', '처음 8 KB에 NUL이 없어 Orca가 텍스트로 넘기는 AI ²'],
      ['sample-ps.ai', 'PostScript 방식 Illustrator 8 파일 (내장 미리보기)']
    ],
    extraTitle: '조작 화면 · Interaction',
    extra: [
      ['psd-toggled.jpg', '`sample.psd` 레이어 패널에서 숨긴 레이어를 켜서 다시 합성'],
      ['ai-textroute-recovered.jpg', '`sample-textroute.ai`에서 "원본 파일 열기…"로 아트보드를 되살린 화면']
    ]
  },
  {
    id: 'gimp', title: 'GIMP · OpenRaster',
    intro: 'XCF에는 합성 이미지가 없어 레이어를 GIMP 레이어 모드로 직접 합성합니다. 브러시·패턴·그라디언트·팔레트도 그림과 표로 보여 줍니다.',
    items: [
      ['sample.xcf', 'XCF (v11, RLE, 그룹·마스크·곱하기·숨긴 레이어)'],
      ['sample-16bit.xcf', '16비트 half float, 선형 XCF (zlib)'],
      ['sample-indexed.xcf', '인덱스 색 XCF (v3)'],
      ['sample-gray.xcf', '회색조 XCF (v0, 비압축)'],
      ['sample.xcf.gz', 'gzip 압축 XCF'],
      ['sample.xcf.bz2', 'bzip2 압축 XCF'],
      ['sample.xcf.xz', 'xz 압축 XCF'],
      ['sample.ora', 'OpenRaster (중첩 스택)'],
      ['sample.gbr', 'GIMP 브러시'],
      ['sample.gih', 'GIMP 이미지 파이프 브러시 (셀 시트)'],
      ['sample.vbr', 'GIMP 매개변수 브러시'],
      ['sample.pat', 'GIMP 패턴 (바둑판 배열)'],
      ['sample.ggr', 'GIMP 그라디언트 (구간 표)'],
      ['sample.gpl', 'GIMP 팔레트']
    ],
    extraTitle: '조작 화면 · Interaction',
    extra: [
      ['xcf-hidden-shown.jpg', '`sample.xcf` 숨긴 레이어를 켜서 다시 합성']
    ]
  },
  {
    id: 'raster', title: '텍스처 · 사진 · RAW · DDS, HEIC, DNG',
    intro: 'DDS는 밉맵·큐브맵·채널을, HEIC는 보조 이미지와 EXIF를, DNG는 내장 미리보기와 RAW 현상을 고를 수 있습니다. 모든 그림은 합성한 테스트 카드입니다.',
    items: [
      ['sample.dds', 'DDS BC1 (밉맵)'],
      ['sample-bc7.dds', 'DDS BC7'],
      ['sample-cube.dds', 'DDS 큐브맵 (펼친 십자)'],
      ['sample-rgba.dds', 'DDS 비압축 RGBA (DX10 헤더)'],
      ['sample-hdr.dds', 'DDS BC6H HDR (톤 매핑)'],
      ['sample.heic', 'HEIC (깊이 맵·썸네일 포함)'],
      ['sample-grid.heic', '타일 그리드 HEIC'],
      ['sample.dng', 'DNG (비압축 베이어 + JPEG 미리보기)'],
      ['sample-ljpeg.dng', 'DNG (무손실 JPEG)']
    ],
    extraTitle: '조작 화면 · Interaction',
    extra: [
      ['dng-raw.jpg', '`sample.dng` RAW 현상 보기'],
      ['heic-depth.jpg', '`sample.heic` 깊이 맵 보조 이미지'],
      ['dds-mip3.jpg', '`sample.dds` 밉맵 3단계']
    ]
  },
  {
    id: 'diagram', title: '다이어그램 · Diagrams',
    intro: 'draw.io와 Visio 파일. 여러 페이지는 페이지 선택으로 바꿉니다.',
    items: [
      ['sample.drawio', 'draw.io 다이어그램 (2페이지)'],
      ['sample.dio', 'draw.io (.dio)'],
      ['sample.vsdx', 'Visio 그림'],
      ['sample.vssx', 'Visio 스텐실 (마스터 도형)'],
      ['sample.vstx', 'Visio 서식 파일'],
      ['diagram/masters.vsdx', '마스터 도형을 쓰는 Visio 그림']
    ]
  },
  {
    id: 'cad3d', title: '3D 모델 · CAD · 3D models and CAD',
    intro: 'STEP·IGES·BREP은 OpenCascade(WebAssembly)로 삼각화하고, 메시 형식은 three.js로 보여 줍니다. 마우스로 돌리고 확대합니다.',
    items: [
      ['sample.step', 'STEP 어셈블리 (부품 6개, 부품 트리)'],
      ['sample-ap203.stp', 'STEP AP203'],
      ['sample-ap242.step', 'STEP AP242'],
      ['sample-ap242.stpz', 'gzip으로 압축한 STEP (.stpz)'],
      ['sample.igs', 'IGES'],
      ['sample.brep', 'OpenCascade BREP'],
      ['sample.stl', 'STL (바이너리)'],
      ['sample-ascii.stl', 'STL (ASCII)'],
      ['sample.obj', 'Wavefront OBJ'],
      ['sample.ply', 'PLY'],
      ['sample.off', 'OFF'],
      ['sample.3mf', '3MF'],
      ['sample.dae', 'COLLADA'],
      ['sample.fbx', 'FBX (ASCII)'],
      ['sample.glb', 'glTF 바이너리 (GLB)'],
      ['sample-embedded.gltf', '버퍼를 내장한 glTF'],
      ['sample-draco.glb', 'Draco 압축 GLB'],
      ['sample-meshopt.glb', 'meshopt 압축 GLB']
    ]
  },
  {
    id: 'solidcraft', title: 'SolidCraft',
    intro: 'SolidCraft 설계 파일. B-rep 면을 삼각화해 3D로 보여 주고, 형상 트리와 속성을 함께 표시합니다.',
    items: [
      ['sample.sc', 'SolidCraft 부품'],
      ['sample-knob.sc', '곡면이 많은 노브 부품'],
      ['sample-legacy.solidcraft', '예전 확장자 .solidcraft']
    ]
  },
  {
    id: 'robot', title: '로봇 · Robots (URDF · xacro · SDF)',
    intro: '링크·조인트 트리와 3D 모델. 조인트 슬라이더로 자세를 바꿀 수 있고, 문제가 있는 모델은 진단 목록을 보여 줍니다.',
    items: [
      ['sample-arm.urdf', '6축 로봇 팔'],
      ['sample-mobile.urdf', '차동 구동 이동 로봇'],
      ['sample-gripper.urdf', 'mimic 조인트 그리퍼'],
      ['sample-large.urdf', '링크 141개 큰 모델'],
      ['sample-problems.urdf', '오류가 있는 URDF — 진단 표시'],
      ['sample-robot.urdf.xacro', 'xacro 로버 (매크로 전개)'],
      ['sample-include.xacro', 'include를 쓰는 xacro'],
      ['sample-macros.xacro', '매크로만 정의한 xacro'],
      ['sample-model.sdf', 'Gazebo SDF 1.11 모델'],
      ['sample-sdf14.sdf', 'SDF 1.4 진자'],
      ['sample-world.world', 'SDF 월드'],
      ['sdf-sensors-world.world', 'SDF 1.9 월드 — 센서(카메라·라이다·소나·IMU 등)와 조명을 종류별로, 센서·조명 표와 구성 트리'],
      ['sdf-actors-world.world', 'SDF 1.6 월드 — 궤적을 걷는 액터, 개체군, 도로'],
      ['sdf-classic-robot.sdf', 'Gazebo Classic 로봇 모델 (플러그인 매개변수, 센서)'],
      ['sample-chemical.sdf', '같은 확장자의 화학 SD 파일 — 내용으로 판별해 분자 보기로 열고 툴바의 **분야** 메뉴로 전환'],
      ['sample-binary.sdf', '같은 확장자의 바이너리 .sdf — 파일 정보']
    ]
  },
  {
    id: 'sim', title: '시뮬레이션 · 동역학 · Simulation and dynamics',
    intro: 'MuJoCo · Webots · Adams · CoppeliaSim 모델은 로봇 장면(조인트 슬라이더)으로, Simulink는 블록 다이어그램으로 보여 줍니다. 어떤 모델도 시뮬레이션하지 않습니다. ' +
      '`.xml` `.proto` `.mdl`처럼 여러 분야가 쓰는 확장자는 내용으로 판별하고 툴바의 **분야** 메뉴로 바꿉니다. 모든 샘플은 스크립트로 만든 합성 파일입니다.',
    items: [
      ['sample-mujoco.mjcf', 'MuJoCo 로봇 팔 (기본값 클래스, 메시는 📁로 `sim/`, 액추에이터·센서 표)'],
      ['sample-mujoco-cartpole.xml', '`.xml`로 저장된 MuJoCo 카트-폴 — 내용으로 MJCF 판별'],
      ['sample-pid.slx', 'Simulink 모델 (.slx) — 블록 다이어그램, 솔버 정보, 썸네일, Stateflow 목록'],
      ['sample-pid-textpkg.mdl', 'OPC 텍스트 패키지로 저장된 Simulink .mdl'],
      ['sample-spring-mass.mdl', '텍스트 형식 Simulink .mdl (스프링-질량계)'],
      ['sample-source-engine.mdl', 'Simulink가 아닌 .mdl (게임 엔진 모델) — 파일 정보'],
      ['sample-pendulum.adm', 'Adams/Solver 데이터셋 — 이중 진자, GRAPHICS 형상, 조인트 슬라이더'],
      ['sample-recurdyn.rdyn', 'RecurDyn 모델 — 공개되지 않은 형식이라 파일 정보와 내장 그림만'],
      ['sample-scene.ttt', 'CoppeliaSim 장면 — 오브젝트 트리, 셰이프 메시'],
      ['sample-gripper.ttm', 'CoppeliaSim 모델 — 그리퍼'],
      ['sample-rover.wbt', 'Webots 월드 (R2023b) — 장치, 조인트, PROTO 자리 표시 상자 (📁로 `sim/protos/`)'],
      ['sample-yup-r2021b.wbt', 'Webots R2021b 월드 (Y-up → Z-up 변환)'],
      ['sample-gripper-arm.proto', 'Webots PROTO 파일 — 인터페이스 필드와 기본값의 본체'],
      ['sample-telemetry.proto', 'Protocol Buffers 스키마 — 내용으로 판별해 스키마 트리로'],
      ['sample-generic.xml', '일반 XML — 요소 트리와 검색']
    ]
  },
  {
    id: 'cad2d', title: '2D CAD · DXF · DWF',
    intro: '모형·배치 보기, 레이어 켜고 끄기, 선 굵기(LW) 표시.',
    items: [
      ['sample.dxf', 'DXF (AutoCAD 2018, 보기 3개)'],
      ['sample-binary.dxf', '바이너리 DXF'],
      ['sample-r12.dxf', 'R12 DXF, 한글 코드페이지 949 ¹'],
      ['cad2d/dimensions.dxf', '치수'],
      ['cad2d/hatches.dxf', '해치'],
      ['sample.dwf', 'DWF 6 패키지'],
      ['sample.dwfx', 'DWFx (XPS)'],
      ['sample-legacy.dwf', '예전 DWF 0.55'],
      ['sample-thumbonly.dwf', '썸네일만 있는 DWF']
    ]
  },
  {
    id: 'ecad', title: 'KiCad · SolidWorks · EPLAN',
    intro: 'KiCad는 회로도·PCB를 직접 그리고, SolidWorks·EPLAN은 파일 안의 미리보기와 정보를 보여 줍니다.',
    items: [
      ['sample.kicad_sch', 'KiCad 회로도'],
      ['sample-power.kicad_sch', '전원 회로도'],
      ['kicad-project/demo.kicad_sch', '계층 시트가 있는 회로도'],
      ['sample.kicad_pcb', 'KiCad PCB (구리 4층)'],
      ['sample.kicad_mod', '풋프린트'],
      ['sample.kicad_sym', '심볼 라이브러리'],
      ['sample.kicad_pro', '프로젝트 파일'],
      ['sample.sldprt', 'SolidWorks 파트'],
      ['sample-2014.sldprt', 'SolidWorks 2014 파트'],
      ['sample.sldasm', 'SolidWorks 어셈블리'],
      ['sample.slddrw', 'SolidWorks 도면'],
      ['sample.elk', 'EPLAN 프로젝트'],
      ['sample.zw1', 'EPLAN 프로젝트 백업'],
      ['sample.edz', 'EPLAN Data Portal 부품 패키지'],
      ['sample-zip.edz', 'ZIP으로 묶은 .edz'],
      ['sample-terminal.ema', 'EPLAN 윈도우 매크로']
    ]
  },
  {
    id: 'spice', title: 'SPICE · PSpice 시뮬레이션',
    intro: 'ngspice(WebAssembly)로 회로를 실제로 시뮬레이션합니다. PSpice 문법(.STEP, .PROBE, .LIB nom.lib 등)은 실행 전에 ngspice 형식으로 바꿉니다. ' +
      '그래프에 마우스를 올리면 값이 나옵니다.',
    items: [
      ['sample.cir', 'PSpice 회로 — 과도·AC 해석'],
      ['sample-ngspice.sp', '.control 스크립트가 있는 ngspice 회로'],
      ['sample-rectifier.cir', '외부 모델 라이브러리가 필요한 정류 회로 — 라이브러리를 고르기 전 화면'],
      ['sample-models.lib', 'PSpice 모델 라이브러리 (모델 4 · 서브회로 1)']
    ],
    extra: [
      ['spice-ac-hover.jpg', '`sample.cir` AC 해석 — `.STEP PARAM GAIN` 3회 스윕, 이득(dB)·위상 패널과 마우스 위치의 값'],
      ['spice-rectifier-library.jpg', '`sample-rectifier.cir`에 `sample-models.lib`를 지정해 시뮬레이션한 결과 (과도 해석)'],
      ['spice-operating-point.jpg', '`sample-ngspice.sp` 동작점(.OP) 결과 표']
    ]
  },
  {
    id: 'orcad', title: 'OrCAD',
    intro: 'OrCAD Capture 프로젝트(.opj)는 프로젝트 트리와 연결된 파일 목록을 보여 줍니다. Capture 회로도(.dsn)와 Allegro 보드(.brd) 정보도 읽습니다.',
    items: [
      ['sample.opj', 'OrCAD Capture 프로젝트']
    ]
  },
  {
    id: 'altium', title: 'Altium Designer',
    intro: '`altium/`의 합성 예제(스크립트 `tools/make-altium-samples.mjs`로 생성, 일반적인 이름만 사용)입니다. 회로도는 부품을 누르면 속성이, ☰ 패널에 부품(BOM)·넷 표가 나오고, 📁로 `altium/` 폴더를 주면 시트 심볼로 하위 시트를 엽니다. 보드는 레이어를 켜고 끄고 뒤집어 볼 수 있습니다.',
    items: [
      ['altium/Top.SchDoc', '최상위 시트 — 시트 심볼 2개, 포트, 버스, 노트, 내장 이미지'],
      ['altium/Sensor.SchDoc', '하위 시트 — 2파트 OP 앰프(U3A·U3B), 버스 엔트리, 한국어 텍스트'],
      ['altium/Demo.SchLib', '회로도 라이브러리 — 부품 6개, 파트·표시 모드 전환, 핀 표'],
      ['altium/Demo.IntLib', '통합 라이브러리 — 심볼, 파라미터, 연결된 풋프린트'],
      ['altium/Demo.PcbDoc', '4층 보드 — 레이어 목록, 패드·비아·폴리곤, 부품·넷 표'],
      ['altium/Demo.PcbLib', '풋프린트 라이브러리 — 8개, 패드 표'],
      ['altium/Demo.PrjPcb', '프로젝트 — 문서, 파라미터, 변형, 출력, 계층']
    ]
  },
  {
    id: 'usd', title: 'Isaac Sim · OpenUSD',
    intro: 'USDA·USDC(바이너리)·USDZ 스테이지를 합성해 3D로 보여 주고, 프림 트리, 물리(아티큘레이션·조인트·드라이브·콜라이더), 스테이지 정보, 참조 레이어를 탭으로 나눠 표시합니다.',
    items: [
      ['sample.usda', '관절 로봇 팔 (Z-up, 회전 조인트·드라이브, Isaac Sim 형식)'],
      ['sample.usdc', '바이너리 크레이트(USDC) 스테이지'],
      ['sample.usdz', 'USDZ 패키지'],
      ['sample-scene.usd', '다른 레이어(`usd/`)를 참조하는 장면 — 📁로 폴더를 지정하면 함께 표시']
    ],
    extraTitle: '조작 화면 · Interaction',
    extra: [
      ['usd-scene-loaded.jpg', '`sample-scene.usd`에 📁로 `usd/` 폴더를 지정해 참조 레이어까지 합성한 화면'],
      ['usd-physics.jpg', '`sample.usda` 물리 탭 — 아티큘레이션·조인트 한계·드라이브']
    ]
  },
  {
    id: 'engine', title: 'Unity · Unreal Engine',
    intro: 'Unity YAML 에셋은 계층·인스펙터·3D 배치로, Unreal 패키지는 요약·썸네일·익스포트/임포트 표로 보여 줍니다.',
    items: [
      ['sample.unity', 'Unity 씬 (기본 도형·조명·카메라·프리팹 인스턴스·FBX 메시)'],
      ['sample.prefab', 'Unity 프리팹'],
      ['sample.mat', 'Unity 머티리얼'],
      ['sample.mat.meta', '.meta 파일 (GUID·임포터 설정)'],
      ['sample.anim', '애니메이션 클립 (커브 그래프)'],
      ['sample.controller', '애니메이터 컨트롤러 (상태 머신)'],
      ['sample-binary.asset', '바이너리 직렬화 Unity 에셋'],
      ['sample.unitypackage', 'Unity 패키지 (파일 트리·미리보기 그림)'],
      ['sample.uasset', 'Unreal 에셋 (UE5 형식, 썸네일)'],
      ['sample.umap', 'Unreal 레벨 (UE4 형식, 액터 목록)'],
      ['sample.uproject', 'Unreal 프로젝트 파일'],
      ['sample.uplugin', 'Unreal 플러그인 설명 파일']
    ],
    extraTitle: '조작 화면 · Interaction',
    extra: [
      ['unity-3d-folder.jpg', '`sample.unity`에 📁로 `unity/` 프로젝트 폴더를 지정 — 머티리얼 색과 FBX 모델(`Demo.fbx`)의 실제 메시까지 푼 3D 배치'],
      ['unity-package-previews.jpg', '`sample.unitypackage` 미리보기 그림 목록']
    ]
  },
  {
    id: 'pointcloud', title: '점군 · 복셀 · 깊이 맵 · Point clouds, voxels, depth maps',
    intro: '점군은 RGB·높이·반사 강도·분류 등으로 색을 바꾸고 점 크기를 조절할 수 있습니다. NumPy 배열은 모양에 따라 깊이 맵 이미지·점군·복셀로 보여 줍니다.',
    items: [
      ['sample.pcd', 'PCD (ascii, RGB)'],
      ['sample-binary.pcd', 'PCD (binary)'],
      ['sample-compressed.pcd', 'PCD (binary_compressed)'],
      ['sample.las', 'LAS 1.2 지형 (분류·강도·RGB)'],
      ['sample.laz', 'LAZ (같은 점군을 압축)'],
      ['sample-v14.las', 'LAS 1.4 형식 7 (좌표계 WKT·추가 필드)'],
      ['sample-points.ply', '점만 있는 PLY'],
      ['sample.vox', 'MagicaVoxel 복셀 모델'],
      ['sample-depth.npy', '깊이 맵 (H×W float32)'],
      ['sample-voxels.npy', '점유 격자 (D×H×W bool)'],
      ['sample-points.npy', '점군 배열 (N×6)'],
      ['sample-scene.npz', '깊이·RGB·점군을 묶은 .npz']
    ],
    extraTitle: '조작 화면 · Interaction',
    extra: [
      ['las-classification.jpg', '`sample.las`를 ASPRS 분류 색으로 (범례·점 수)'],
      ['npy-voxels.jpg', '`sample-voxels.npy` 복셀 보기']
    ]
  },
  {
    id: 'gis', title: '지도 데이터 · Map / GIS data',
    intro: '레이어별 벡터 지도(이동·확대, 경위선, 축척), 클릭하면 속성 팝업, 정렬·필터되는 속성 표. 배경 지도는 없습니다(미리보기에 네트워크가 없음). 모든 지형지물은 가상의 데이터입니다.',
    items: [
      ['sample.geojson', 'GeoJSON (점·선·면, 한글 속성)'],
      ['sample.topojson', 'TopoJSON'],
      ['sample.kml', 'KML (폴더·스타일)'],
      ['sample.kmz', 'KMZ (아이콘·이미지 오버레이)'],
      ['sample.gpx', 'GPX 트랙·경로·웨이포인트 (고도 프로파일)'],
      ['sample.shp', '셰이프파일 (EPSG:5186, CP949 속성 — 부속 파일은 📁로)'],
      ['sample.dbf', 'dBase 속성 표만 열기'],
      ['sample.gpkg', 'GeoPackage (두 좌표계의 레이어)'],
      ['sample.qgs', 'QGIS 프로젝트 (레이어 트리·분류 스타일, 데이터는 `gis/`)'],
      ['sample.qgz', 'QGIS 압축 프로젝트']
    ],
    extraTitle: '조작 화면 · Interaction',
    extra: [
      ['gis-qgs-with-data.jpg', '`sample.qgs`에 📁로 `gis/` 폴더를 지정 — 레이어·분류 스타일·속성 팝업'],
      ['gis-shp-with-sidecars.jpg', '`sample.shp`에 .dbf·.prj·.cpg를 함께 지정 — EPSG:5186 → 경위도, CP949 속성'],
      ['gis-gpx-profile.jpg', '`sample.gpx` 트랙과 고도 프로파일'],
      ['gis-geojson-table.jpg', '`sample.geojson` 속성 표']
    ]
  },
  {
    id: 'ros', title: 'ROS 로그 · ROS bags, MCAP, db3',
    intro: '토픽의 메시지 타입에 맞춰 차트·이미지·깊이 영상·레이저 스캔·점군·궤적·지도·로그 표 패널을 자동으로 배치하고, 아래 타임라인으로 모든 패널을 동기화해 재생합니다(재생·단계 이동·배속·탐색, 차트나 표를 클릭하면 그 시각으로 이동). 모든 데이터는 합성한 가상 로봇(`demo_robot`)입니다.',
    items: [
      ['ros/demo-ros2-zstd.mcap', 'MCAP (ROS 2 CDR, zstd 청크, H.264 영상 토픽 포함)'],
      ['ros/demo-ros1-lz4.mcap', 'MCAP (ROS 1 인코딩, lz4 청크)'],
      ['ros/demo-ros1.bag', 'ROS 1 bag (비압축)'],
      ['ros/demo-ros1-bz2.bag', 'ROS 1 bag (bz2 청크)'],
      ['ros/demo-ros2-jazzy.db3', 'ROS 2 rosbag2 SQLite (메시지 정의 포함)'],
      ['ros/demo-ros2-humble.db3', 'ROS 2 Humble 방식 db3 (정의 없음 → 내장 정의로 해석, ⚠ 안내)'],
      ['ros/demo-ros2-idl.mcap', 'MCAP (ROS 2 IDL 메시지 정의, union 토픽은 바이트와 이유 표시)'],
      ['ros/demo-ros2-idl.db3', 'rosbag2 db3 (IDL 메시지 정의, 메시지별 zstd)'],
      ['ros/demo-ros2.db3.zstd', '파일 전체를 zstd로 압축한 rosbag2 (.db3.zstd)']
    ],
    extraTitle: '조작 화면 · Interaction',
    extra: [
      ['ros-playing.jpg', '재생 중 — 모든 패널이 같은 시각(차트 커서·레이저 스캔·궤적·로그)을 보여 줌'],
      ['ros-overview.jpg', '개요 — 파일 정보와 토픽 표(개수·주파수·인코딩), 타입별 패널 추가 버튼'],
      ['ros-chart-hover.jpg', 'IMU 차트 — 필드 선택, 십자선과 값 표시'],
      ['ros-video.jpg', 'H.264 `CompressedVideo` 토픽을 WebCodecs로 재생'],
      ['ros-largefile-overview.jpg', 'Large File 확장이 2.3 GB 합성 bag(75초)에서 만든 36.8 MB 전체 개요 MCAP — 영상·점군은 줄이고 IMU·Odometry는 그대로']
    ]
  },
  {
    id: 'ai', title: 'AI 모델 · AI models',
    intro: '모델 그래프와 텐서 목록(이름·모양·자료형·매개변수 수)을 보여 줍니다. 가중치는 실행하지 않고 읽기만 합니다.',
    items: [
      ['ai-formats/onnx-transformer.onnx', 'ONNX 트랜스포머 블록'],
      ['ai-formats/gguf-tiny-llama.gguf', 'GGUF (llama, Q8_0)'],
      ['ai-formats/keras-functional.keras', 'Keras 3 함수형 모델'],
      ['ai-formats/tflite-int8.tflite', 'TensorFlow Lite int8'],
      ['ai-formats/np-struct.npy', 'NumPy 구조체 배열'],
      ['aimodel/cnn.export.pt2', 'PyTorch torch.export (.pt2)'],
      ['aimodel/gpt.bf16.safetensors', 'safetensors (bf16)'],
      ['aimodel/mlp.torchscript.pt', 'TorchScript']
    ]
  },
  {
    id: 'chem', title: '화학 · Chemistry (PDB · PDBQT · MOL2 · MOL/SDF · SMILES)',
    intro: '단백질과 분자를 3D(볼앤스틱·막대·공간 채움·와이어·카툰)와 2D 구조식으로 보여 주고, 원자·잔기·사슬·결합·속성 표와 분자식·분자량을 함께 표시합니다. ' +
      '모든 분자는 스크립트로 만든 합성 데이터입니다.',
    items: [
      ['chem/protein.pdb', '단백질 (카툰, 이차 구조 색, 리간드와 물)'],
      ['chem/peptide-models.pdb', '여러 모델(MODEL)이 든 펩타이드'],
      ['chem/ligand.pdbqt', 'AutoDock 리간드 (부분 전하, 비틀림 트리)'],
      ['chem/vina-out.pdbqt', 'Vina 도킹 결과 — 포즈 9개와 결합 친화도'],
      ['chem/molecules.mol2', '분자 3개가 든 Tripos MOL2'],
      ['chem/nitrobenzyl-alcohol-v2000.mol', 'MDL molfile V2000'],
      ['chem/ibuprofen-sodium-v3000.mol', 'MDL molfile V3000 (이온)'],
      ['chem/drugs.sdf', 'SD 파일 — 레코드 23개와 데이터 항목 (2D 구조식)'],
      ['chem/library.smi', 'SMILES 목록 30줄 — 자체 파서와 2D 배치'],
      ['chem/debug-symbols.pdb', '같은 확장자의 Microsoft 디버그 기호 .pdb — 파일 정보']
    ]
  },
  {
    id: 'medical', title: '의료 영상 · Medical imaging (DICOM · NIfTI · NRRD · MetaImage)',
    intro: '볼륨을 직교 3단면·단일 단면·3D를 포함한 2×2로 보여 주고, 창 너비/레벨 프리셋, 색 지도, 십자선, 측정, 태그 표를 제공합니다. ' +
      'DICOM 시리즈는 📁로 폴더를 지정하면 한 볼륨으로 쌓습니다. 모든 영상은 합성 팬텀이며 환자 데이터는 없습니다.',
    items: [
      ['medical/ct-series/ct-0020.dcm', 'CT 시리즈의 한 장 — 📁로 `ct-series/`를 지정하면 40장 볼륨'],
      ['medical/mr-slice.dcm', 'MR 단일 영상'],
      ['medical/mr-multiframe.dcm', 'Enhanced MR 다중 프레임 (12장 × 2 시점)'],
      ['medical/us-cine-rgb.dcm', '초음파 RGB 시네 (8 프레임)'],
      ['medical/xa-jpeg-baseline.dcm', 'JPEG 기준선으로 압축한 XA'],
      ['medical/ct-j2k.dcm', 'JPEG 2000 DICOM — 디코딩하지 않고 헤더와 안내 메시지'],
      ['medical/phantom.nii.gz', 'NIfTI-1 (gzip) 머리 팬텀 — 직교 3단면'],
      ['medical/fmri-4d.nii.gz', '4D NIfTI (시간 6단계, 시간 슬라이더)'],
      ['medical/rgb.nii', 'RGB NIfTI'],
      ['medical/phantom-gzip.nrrd', 'NRRD (gzip 인코딩)'],
      ['medical/phantom.mha', 'MetaImage (.mha)']
    ]
  },
  {
    id: 'print', title: '3D 프린팅 · CNC · 3D printing and CNC (G-code · bgcode · 3MF · NC)',
    intro: 'G 코드는 레이어별 공구 경로를 기능·속도·공구 색으로 그리고, 코드 목록과 연결된 재생/탐색 시뮬레이션을 제공합니다. ' +
      '슬라이서 3MF 프로젝트는 플레이트·객체·필라멘트를, CNC 프로그램은 방언(Fanuc·LinuxCNC·Sinumerik)을 알아보고 공구·사이클·가공 시간을 보여 줍니다. ' +
      '모든 샘플은 `tools/make-print-samples.mjs`가 만든 합성 파일입니다.',
    items: [
      ['print/calibration-cube.gcode', 'PrusaSlicer 형식 큐브 — 레이어·기능 주석, PNG·QOI 미리보기 그림'],
      ['print/two-colour-part.gcode', 'Bambu Studio/OrcaSlicer 형식 2색 출력 — 공구 교환, 프라임 타워, 원호'],
      ['print/spiral-vase.gcode', 'Cura 형식 나선 꽃병 (Z가 계속 오름)'],
      ['print/arcs-retract.g', '주석 없는 G 코드 — I/J·R 원호, 펌웨어 리트랙션'],
      ['print/bracket-inch.gco', 'Simplify3D 형식, 인치 단위'],
      ['print/sample.bgcode', '바이너리 G 코드 (heatshrink · MeatPack)'],
      ['print/sliced-plates.gcode.3mf', '슬라이스된 3MF — 플레이트 2개의 G 코드'],
      ['print/multi-plate-project.3mf', '슬라이서 프로젝트 — 플레이트 2개, 부품·수정자·빼기 부품, 칠한 색'],
      ['print/volume-ranges-project.3mf', 'PrusaSlicer 형식 프로젝트 — 볼륨 범위, 다색 칠'],
      ['cnc/pocket-subs.ngc', 'LinuxCNC — o-word 서브루틴, while 반복, 이름 매개변수, G18/G19 원호'],
      ['cnc/drill-plate.nc', 'Fanuc — 고정 사이클 G81/G83/G73, M98 보조 프로그램, 매크로 반복'],
      ['cnc/face-contour.mpf', 'Sinumerik — R 매개변수, CR= 원호, TRANS/AROT, CYCLE81/83'],
      ['cnc/lathe-shaft.nc', 'Fanuc 선반 — X 지름 지령, G71/G70/G76 표시점'],
      ['cnc/adapter.mpt', '`.mpt` ISO 밀링 프로그램'],
      ['cnc/climate-grid.nc', '같은 확장자의 NetCDF 데이터 — 차원·변수·속성']
    ]
  }
]

const FOLDERS = [
  ['ai-formats', 'ONNX·GGUF·Keras·TFLite·NumPy 등 AI 모델 형식과 손상 파일'],
  ['aimodel', 'PyTorch(.pt·.pth·.pt2)·safetensors 모델과 손상 파일'],
  ['cad2d', 'DXF 개체 종류별 도면 (선·곡선, 폴리선, 블록, 치수, 해치 등)'],
  ['chem', 'PDB·PDBQT·MOL2·MOL·SDF·SMILES 분자 파일과 손상 파일 (`tools/chem/make-chem-samples.mjs`)'],
  ['cnc', 'CNC 프로그램 (Fanuc·LinuxCNC·Sinumerik·.mpt·.tap·.cnc), NetCDF .nc, 손상 파일 (`tools/make-print-samples.mjs`)'],
  ['companions', '참조 파일(텍스처·외부 버퍼·XREF·ROS 패키지)이 필요한 모델 — 📁 버튼이나 끌어 놓기로 폴더를 지정'],
  ['diagram', 'draw.io·Visio 기능별 다이어그램'],
  ['dwg', 'DWG R14–2018 도면 (별도 DWG 플러그인용)'],
  ['eplan-project', 'EPLAN 프로젝트 폴더 (.elk + .edb)'],
  ['fidelity', 'Word·한글 문서 충실도 비교용 파일'],
  ['gazebo', 'Gazebo 모델·월드 (model:// 참조)'],
  ['gis', 'QGIS 프로젝트가 참조하는 지도 데이터 (셰이프파일·GeoJSON·GeoPackage)'],
  ['hangul-gen', '스크립트로 만든 HWPX 재현 문서'],
  ['hangul-truth', '쪽·줄 나눔 검증용 HWP/HWPX'],
  ['kicad-project', '계층 시트가 있는 KiCad 프로젝트'],
  ['medical', 'DICOM(시리즈 폴더, DICOMDIR, 전송 구문별)·NIfTI·ANALYZE·NRRD·MetaImage 합성 팬텀 (`tools/make-medical-samples.py`)'],
  ['print', '3D 프린터 G 코드·바이너리 G 코드·슬라이서 3MF와 손상 파일 (`tools/make-print-samples.mjs`)'],
  ['pptx-images', '이미지 형식·배치별 PowerPoint·Word 문서'],
  ['sw-assembly', '여러 부품을 참조하는 SolidWorks 어셈블리·도면'],
  ['sim', 'MuJoCo 모델이 참조하는 메시·include 파일과 Webots 로컬 PROTO (📁로 지정)'],
  ['unity', 'Unity 프로젝트 폴더 (Assets: 머티리얼·프리팹·FBX 모델과 .meta — 씬의 색과 실제 메시를 풀 때 사용)'],
  ['usd', '`sample-scene.usd`가 참조하는 USD 레이어']
]

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const md = (s) => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
const href = (f) => f.split('/').map(encodeURIComponent).join('/')

const used = new Set()
function cell (file, desc) {
  const e = byFile.get(file)
  if (!e) throw new Error(`not in gallery.json: ${file}`)
  if (!e.image) throw new Error(`no image for ${file}`)
  if (!existsSync(join(SAMPLES, 'gallery', e.image))) throw new Error(`missing image gallery/${e.image}`)
  used.add(file)
  const info = e.info ? `<br><sub>${esc(e.info)}</sub>` : ''
  return `<td width="50%" valign="top"><a href="gallery/${href(e.image)}"><img src="gallery/${href(e.image)}" alt="${esc(file)}" width="100%"></a><br>` +
    `<a href="${href(file)}"><code>${esc(file)}</code></a> — ${md(desc)}${info}</td>`
}
function extraCell (image, desc) {
  if (!existsSync(join(SAMPLES, 'gallery', image))) throw new Error(`missing image gallery/${image}`)
  return `<td width="50%" valign="top"><a href="gallery/${image}"><img src="gallery/${image}" alt="${esc(image)}" width="100%"></a><br>${md(desc)}</td>`
}
function grid (cells) {
  const rows = []
  for (let i = 0; i < cells.length; i += 2) rows.push(`<tr>\n${cells[i]}\n${cells[i + 1] ?? '<td width="50%"></td>'}\n</tr>`)
  return `<table>\n${rows.join('\n')}\n</table>`
}

const out = []
out.push('# 샘플 갤러리 · Sample gallery', '')
out.push('이 폴더의 샘플 파일을 File Preview로 연 화면입니다. 파일 이름을 누르면 샘플 파일로, 그림을 누르면 원본 크기 화면으로 갑니다.')
out.push('그림 아래 작은 글씨는 미리보기 도구 모음에 표시되는 파일 정보입니다. 직접 열어 보려면 파일을 내려받아 Orca에서 여세요.', '')
out.push('*These are the sample files in this folder as File Preview shows them. Click a file name for the sample, or a picture for the full-size screenshot.*', '')
out.push('> 화면은 `node tools/make-sample-gallery.mjs`로 만들었습니다 (1280 × 800, 한국어 UI, 문서는 밝은 테마 · 나머지는 어두운 테마). ' +
  '플러그인을 바꾼 뒤에는 이 명령과 `node tools/make-sample-page.mjs`로 갤러리와 이 페이지를 다시 만드세요.', '')

out.push('## 목차 · Contents', '')
for (const g of GROUPS) out.push(`- [${g.title}](#${g.id})`)
out.push('- [오류 처리 샘플 · Error handling](#errors)', '- [하위 폴더 · Subfolders](#folders)', '')

for (const g of GROUPS) {
  out.push(`<a id="${g.id}"></a>`, '', `## ${g.title}`, '', g.intro, '')
  out.push(grid(g.items.map(([f, d]) => cell(f, d))), '')
  if (g.extra) {
    out.push(`**${g.extraTitle ?? '시뮬레이션 결과 · Simulation results'}**`, '')
    out.push(grid(g.extra.map(([f, d]) => extraCell(f, d))), '')
  }
  if (g.id === 'adobe') {
    out.push('² Orca는 처음 8 KB에 NUL 바이트가 없는 파일을 텍스트(UTF-8)로 디코딩해 넘기므로, 이런 AI 파일은 편집기 탭에서 바이너리 부분이 �로 ' +
      '바뀐 채 도착합니다. 미리보기는 살아남은 XMP 정보와 썸네일을 보여 주고, **원본 파일 열기…**로 같은 파일을 고르면 실제 바이트로 아트보드를 그립니다.', '')
  }
  if (g.id === 'text' || g.id === 'cad2d') {
    out.push('¹ EUC-KR 같은 한국어 레거시 인코딩 파일은 **File Preview 패널**에서 연 화면입니다. Orca 편집기 탭은 텍스트 파일 내용을 UTF-8로 ' +
      '디코딩해 플러그인에 넘기므로 편집기 탭에서는 글자가 �로 바뀝니다. 이때 미리보기 위에 안내 막대가 나타나며, **원본 파일 열기…**로 같은 ' +
      '파일을 고르면 원래 인코딩으로 다시 열고 **UTF-8로 저장…**으로 UTF-8 사본을 만들 수 있습니다 (아래 그림). ' +
      '패널은 파일 바이트를 그대로 받아 인코딩을 감지합니다.', '')
    if (g.id === 'text') {
      out.push(grid([
        extraCell('encoding-notice.jpg', '편집기 탭: EUC-KR CSV가 UTF-8로 넘어와 깨진 상태와 안내 막대'),
        extraCell('encoding-recovered.jpg', '**원본 파일 열기…**로 같은 파일을 고른 뒤 — EUC-KR로 다시 읽고 **UTF-8로 저장…** 버튼 표시')
      ]), '')
    }
  }
}

// Error-handling samples: no pictures, just what the preview says.
const errs = gallery.filter((e) => /^(broken\.|damaged\.|xss-)/.test(e.file))
for (const e of errs) used.add(e.file)
const reason = (e) => {
  if (e.state === 'error') {
    const m = e.message.replace(/^미리보기를 표시할 수 없습니다/, '').replace(/자세히.*$/s, '').trim()
    return `오류 화면: ${m}`
  }
  if (e.file.startsWith('xss-')) return '스크립트·외부 요청 없이 내용만 표시 (보안 테스트)'
  return `형식을 확인할 수 없어 파일 정보만 표시 (${e.info})`
}
out.push('<a id="errors"></a>', '', '## 오류 처리 샘플 · Error handling', '')
out.push('일부러 망가뜨린 파일과 악성 코드 흉내를 낸 파일입니다. 미리보기는 멈추거나 스크립트를 실행하지 않고 아래처럼 안내합니다. ' +
  '(`samples/fuzz/`의 변형 파일 수백 개는 `node tools/make-fuzz.mjs`로 만들며 저장소에 올리지 않습니다.)', '')
out.push('| 파일 | 결과 |', '| --- | --- |')
for (const e of errs) out.push(`| [\`${e.file}\`](${href(e.file)}) | ${esc(reason(e)).replace(/\|/g, '\\|')} |`)
out.push('')

out.push('<a id="folders"></a>', '', '## 하위 폴더 · Subfolders', '')
out.push('| 폴더 | 내용 |', '| --- | --- |')
for (const [d, t] of FOLDERS) {
  if (!existsSync(join(SAMPLES, d))) throw new Error(`missing folder ${d}`)
  out.push(`| [\`${d}/\`](${d}/) | ${t} |`)
}
out.push('')

const left = gallery.filter((e) => !used.has(e.file)).map((e) => e.file)
if (left.length) throw new Error(`gallery entries not on the page: ${left.join(', ')}`)
writeFileSync(join(SAMPLES, 'README.md'), out.join('\n'))
console.log(`samples/README.md: ${GROUPS.reduce((n, g) => n + g.items.length, 0)} pictures, ${errs.length} error samples`)
