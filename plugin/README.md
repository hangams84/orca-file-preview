# File Preview for Orca

[Orca](https://github.com/stablyai/orca) 안에서 Office · 한글 · PDF · 이미지 · 3D · CAD · 전자 설계 · 로봇 · 시뮬레이션 · 화학 · 의료 영상 · 3D 프린팅 · CNC · AI 모델 파일을
**읽기 전용으로 미리 보여 주는** 플러그인입니다 (v1.0.2). / An Orca plugin that shows **read-only previews** of Office, Hangul,
PDF, image, 3D, CAD, electronics, robotics, simulation, chemistry, medical-imaging, 3D-printing, CNC and AI-model files (v1.0.2).

전체 안내(지원 형식 · 설치 · 제한 사항)는 GitHub의 언어별 README를 보세요. / Full documentation (formats, install, limitations) in 11 languages on GitHub:
[한국어](https://github.com/hangams84/orca-file-preview/blob/main/README.md) ·
[English](https://github.com/hangams84/orca-file-preview/blob/main/README.en.md) ·
[简体中文](https://github.com/hangams84/orca-file-preview/blob/main/README.zh-CN.md) ·
[繁體中文](https://github.com/hangams84/orca-file-preview/blob/main/README.zh-TW.md) ·
[日本語](https://github.com/hangams84/orca-file-preview/blob/main/README.ja.md) ·
[Deutsch](https://github.com/hangams84/orca-file-preview/blob/main/README.de.md) ·
[Français](https://github.com/hangams84/orca-file-preview/blob/main/README.fr.md) ·
[Español](https://github.com/hangams84/orca-file-preview/blob/main/README.es.md) ·
[Português (Brasil)](https://github.com/hangams84/orca-file-preview/blob/main/README.pt-BR.md) ·
[Русский](https://github.com/hangams84/orca-file-preview/blob/main/README.ru.md) ·
[Türkçe](https://github.com/hangams84/orca-file-preview/blob/main/README.tr.md)

## 지원 형식 / Formats

| 분야 / Field | 형식 / Formats |
| --- | --- |
| 문서 / Documents | Word, PowerPoint, Excel, 한글 HWP/HWPX, PDF, HTML, CSV/TSV, text |
| 이미지 / Images & graphics | GIF, BMP, SVG, Photoshop, Illustrator, GIMP/OpenRaster, DDS, HEIC/HEIF, DNG |
| 다이어그램 / Diagrams | draw.io, Visio |
| 3D · CAD | STL, OBJ, PLY, glTF/GLB, 3MF, OFF, FBX, DAE, STEP/IGES/BREP, DXF, DWF/DWFx, SolidWorks, SolidCraft (DWG: separate plugin) |
| 전자 설계 / Electronics | SPICE/PSpice, OrCAD Capture, Allegro PCB, KiCad, Altium Designer, EPLAN |
| 로봇 / Robotics & simulation | URDF/xacro, Gazebo SDFormat (sensors, lights, actors), OpenUSD, ROS logs (`.bag` `.mcap` `.db3`) |
| 시뮬레이션 · 동역학 / Simulation & dynamics | MuJoCo MJCF, Simulink (`.slx` `.mdl`), Adams (`.adm`), CoppeliaSim (`.ttt` `.ttm`), Webots (`.wbt` `.proto`), RecurDyn (file facts), Protocol Buffers schemas, XML trees |
| 게임 엔진 / Game engines | Unity, Unreal Engine |
| 데이터 · AI / Data & AI | PyTorch, safetensors, ONNX, TFLite, GGUF, Keras/HDF5, NumPy, point clouds (PCD/LAS/LAZ), voxels, GIS |
| 화학 / Chemistry | PDB/PDBQT, MOL2, MDL molfile/SD (`.mol` `.sdf`), SMILES |
| 의료 영상 / Medical imaging | DICOM (series, DICOMDIR), NIfTI (`.nii` `.nii.gz`), NRRD, MetaImage (`.mha` `.mhd`) |
| 3D 프린팅 · CNC / 3D printing & CNC | G-code (`.gcode` `.g` `.gco`), binary G-code (`.bgcode`), sliced 3MF (`.gcode.3mf`), slicer 3MF projects, CNC programs (`.nc` `.ngc` `.mpt` `.mpf` `.spf` `.tap` `.cnc`; Fanuc/ISO, LinuxCNC, Sinumerik) |

읽을 수 없는 파일은 일반 검사기(16진수 덤프 등)로 보여 줍니다. 오른쪽 사이드바의 **File Preview** 패널은 Orca 편집기의 50 MB 한도 없이
(최대 1 GB, ROS bag · AI 모델 · G 코드는 범위 읽기) 파일을 엽니다. / Unreadable files get a generic inspector (hex dump and more). The **File
Preview** side panel opens files without Orca's 50 MB editor limit (up to 1 GB; ROS bags, AI models and G-code are read by range).

계산이 많은 작업(압축 해제, 이미지 변환, 점군)은 Rust 코어 `vendor/fpcore/fpcore.wasm`에서 실행되며 TypeScript 대체 구현이 있습니다. /
Compute-heavy kernels run in the Rust core `vendor/fpcore/fpcore.wasm`, with TypeScript fallbacks.

플러그인은 `sandboxed-ui` 권한만 사용합니다(추가 capability 없음, 네트워크 없음, 파일 수정 없음). / The plugin runs as `sandboxed-ui`
only: no extra capabilities, no network, no file changes.

## 설치 / Install

```sh
# Orca 설정 → 플러그인 → 플러그인 추가 → Git URL에서… 에 https://github.com/hangams84/orca-file-preview.git 을 붙여 넣거나 /
# or paste https://github.com/hangams84/orca-file-preview.git into Settings → Plugins → Add plugin → From a Git URL…
orca plugin install https://github.com/hangams84/orca-file-preview          # Orca 1.4.252+
# 특정 버전 / a specific version: https://github.com/hangams84/orca-file-preview#v1.0.2

# 로컬 폴더 / a local folder
orca plugin install ./plugin
```

## License

MIT (this project). Bundled libraries keep their own licenses: see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
