# File Preview Large File Extension for Orca

[English](README.en.md)

[Orca](https://github.com/stablyai/orca)는 편집기에 파일을 **최대 50 MiB**(사용자 정의 편집기는 64 MiB)까지만 넘기고, 그보다 크면
"File too large"만 보여 줍니다. 이 플러그인은 그런 큰 파일을 **Orca 밖에서** 처리해 **45 MB 이하의 미리보기 파일**을 만들고 Orca에서 엽니다.

- **수 GB 파일**: 3D · CAD · 문서 · 이미지 · 동영상 · AI 모델 · ROS bag을 줄여서, 텍스트 · 로그 · CSV는 자체 **대용량 텍스트 뷰어**로 처음부터 끝까지 엽니다.
- **원본은 읽기만**: 미리보기는 작업 공간의 `.orca-preview-cache/`에만 쓰고, 네트워크를 쓰지 않습니다.
- **Rust 코어**: File Preview와 같은 Rust 모듈(`vendor/fpcore/fpcore.wasm`)로 압축 해제와 이미지 · 점군 축소를 합니다.

3D · 문서 · AI 모델 미리보기는 [File Preview](https://github.com/hangams84/orca-file-preview)가 그립니다. 함께 설치하세요
(대용량 텍스트 뷰어와 분할 결과 중 PNG · MP4 · PDF 등은 Orca 기본 기능만으로도 열립니다).

## 빠른 시작

Orca **1.4.252** 이상(Git URL 설치), 플러그인 자체는 1.4.248 이상.

1. **설정** → **플러그인**을 엽니다.
2. **플러그인 추가** → **Git URL에서…**를 선택합니다.
3. `https://github.com/hangams84/orca-file-preview-largefile-extention.git`을 붙여 넣고 **계속** → **설치**.
4. Orca가 보여 주는 권한(trusted-worker, [아래 네 가지](#안전과-권한-trusted-worker))을 확인하고 **플러그인 활성화**를 누릅니다.

CLI: `orca plugin install <폴더 또는 Git URL>`.

## 사용 방법

1. 사이드바의 **대용량 파일 / Large Files** 패널에서 작업 공간을 검색하거나(`.git`, `node_modules`, 캐시는 건너뜀, 취소 가능),
   경로 상자에 아무 로컬 파일의 절대 경로를 넣습니다.
2. 파일마다 크기 · 형식 · 추천 엔진이 보입니다. 엔진을 고르고 **열기**를 누릅니다.
3. 플러그인이 원본을 **읽기만** 하고, 미리보기를 `<작업 공간>/.orca-preview-cache/`에 씁니다. 이 폴더에는 `*`만 든 자체 `.gitignore`가
   생겨 Git에 올라가지 않습니다(사용자의 `.gitignore`는 건드리지 않습니다).
4. 만든 파일을 Orca 편집기로 엽니다. 같은 파일(경로 · 크기 · 수정 시각)을 다시 열면 캐시를 씁니다.

명령 팔레트의 **Large File: Open the largest file of this workspace**는 작업 공간에서 가장 큰 파일을 같은 방식으로 엽니다.

## 형식별 동작

| 형식 | 하는 일 | 결과 |
|---|---|---|
| 3D 메시 · CAD · 장면 | 단순화하거나 변환한 3D 모델 | `.glb` |
| Office · 한글 · ODF 문서 | 이미지 축소, 동영상 · 음성 제거, 또는 PDF 변환 | 같은 형식 / `.pdf` |
| PDF | 페이지 범위로 분할 | `.pdf` |
| 이미지 | 축소한 이미지 | `.png` / `.jpg` |
| 동영상 · 오디오 | 저해상도 MP4 + 썸네일 시트, AAC + 파형 그림 | `.mp4` / `.m4a`, `.png` |
| AI 모델 | 구조와 메타데이터만 남긴 골격 | 같은 형식 |
| KiCad | PDF로 출력 | `.pdf` |
| ROS bag | 전체 개요 · 시간 구간 · 토픽 선택 ([ROS bag](#ros-bag)) | `.mcap` |
| 텍스트 · 로그 · CSV · 그 밖의 파일 | 대용량 텍스트 뷰어 / 16진수 뷰어 | `.lfview` |

<details><summary>엔진 자세히: 내장 엔진과 외부 엔진</summary>

| 형식 | 내장 엔진(항상 사용 가능) | 외부 엔진(설치되어 있으면) | 결과 |
|---|---|---|---|
| STL · OBJ · PLY · 3MF | 스트리밍 읽기 + 정점 군집 단순화 | Blender | `.glb` |
| STEP · IGES · BREP | OpenCascade(WASM, occt-import-js) | **FreeCAD** (우선) | `.glb` |
| FBX · DAE · USD · ABC | — | Blender | `.glb` |
| DOCX · PPTX · XLSX · HWPX · ODF | 이미지 축소, 동영상 · 음성 제거(같은 형식) | LibreOffice → PDF | 같은 형식 / `.pdf` |
| PDF | 페이지 범위로 분할(범위 선택기) | — | `.pdf` |
| PNG · BMP | 스트리밍 축소 | ffmpeg | `.png` |
| JPEG · TIFF · WebP 등 | — | ffmpeg | `.jpg` / `.png` |
| 동영상 | — | ffmpeg: 저해상도 MP4 + 썸네일 시트 | `.mp4`, `.png` |
| 오디오 | — | ffmpeg: AAC + 파형 그림 | `.m4a`, `.png` |
| safetensors · GGUF · PyTorch(zip) · ONNX · NPZ | 모델 **골격**(구조 · 메타데이터만, 텐서 값 제외) | — | 같은 형식 |
| KiCad PCB · 회로도 | (텍스트 뷰어) | kicad-cli → PDF | `.pdf` |
| ROS 1 `.bag` · `.mcap` · rosbag2 `.db3` · `.db3.zstd` / `.mcap.zstd` · rosbag2 bag 폴더(`metadata.yaml`, 분할 파일) | **ROS bag**: 전체 개요, 시간 구간, 토픽 선택 | — | `.mcap` |
| 텍스트 · 로그 · CSV · 그 밖의 모든 파일 | 대용량 텍스트 뷰어 / 16진수 뷰어 | — | `.lfview` |

외부 엔진은 **설정 → 플러그인 → File Preview Large File Extension**의 경로 → PATH → 일반적인 설치 폴더 순서로 찾습니다.
찾은 엔진과 버전은 패널 아래 **감지된 엔진**에 나옵니다. 없으면 내장 엔진만 씁니다.

</details>

### 대용량 텍스트 뷰어

- 줄 색인을 조각 단위로 만들며 바로 첫 페이지를 보여 줍니다(200 MB 로그: 첫 화면 약 20 ms).
- 줄 번호나 백분율로 이동, 스트리밍 검색(대소문자 · 정규식, 취소 가능), 검색 결과 목록.
- CSV/TSV 표 보기(머리글 고정), 인코딩 감지(UTF-8, UTF-16, EUC-KR), 이진 파일은 16진수 보기.
- `.lfview` 파일은 경로가 아닌 **토큰**만 담습니다. 토큰은 이 플러그인의 저장소에 등록된 것만 통하므로, 다른 사람이 만든 `.lfview`로
  임의의 파일을 읽게 할 수 없습니다.

## ROS bag

ROS 1 · ROS 2 기록은 몇 GB인 경우가 많습니다. **ROS bag** 엔진은 파일을 스트리밍으로 읽고(색인이 있으면 색인을, 없으면 처음부터 끝까지
훑어서) 크기 예산 안의 **MCAP 하나**를 씁니다. 이 MCAP은 File Preview의 ROS 로그 뷰어가 동기화 재생으로 엽니다.

| 모드 | 내용 |
|---|---|
| **개요(Overview)** | 전체 길이 유지, 작은 토픽은 모두, 큰 토픽은 시간에 고르게 솎아 냄 |
| **시간 구간(Time window)** | 시작과 끝(초 또는 백분율) 사이의 메시지를 바이트 그대로 모두 |
| **토픽** | 두 모드 모두 넣을 토픽을 체크해서 선택 |

2.3 GB 합성 bag(75초, 30 Hz 640×480 카메라, 10 Hz 2만 점 클라우드, 100 Hz IMU)에서 개요는 ROS 1 `.bag`, MCAP, `.db3` 모두
약 1.5초, 메모리 160 MB 미만이었습니다([측정](docs/evidence/README.md#ros-bags-020)).

<details><summary>ROS bag 자세히: 입력, 개요 규칙, 인코딩, 결과 이름</summary>

- **입력:** ROS 1 `.bag`(무압축 · bz2 · lz4 청크, 색인 유무 무관), `.mcap`, rosbag2 `.db3`(정의가 저장되지 않은 Humble 포함),
  파일 전체를 압축한 `.db3.zstd` / `.mcap.zstd`(캐시에 한 번 풀어 둠). rosbag2 `metadata.yaml`이나 분할 파일(`name_0.db3`,
  `name_1.db3` …)을 고르면 **ROS bag 폴더**도 제안합니다. 분할 파일을 모두 하나의 타임라인으로 합칩니다.
- **먼저 정보:** 파일을 고르면 형식, 길이, 메시지 수, 참고 사항과 토픽마다 형식 · 개수 · 주기 · 바이트를 보여 줍니다.
- **개요(Overview)**는 전체 길이를 유지합니다. 작은 토픽(IMU, 오도메트리, tf 등)은 들어가면 모두 넣고, 큰 토픽은 시간에 고르게
  솎아 냅니다(많아야 초당 한 프레임 정도). 원본(raw) 이미지는 박스 필터로 줄이고, 더 작으면 PNG `CompressedImage`로 저장합니다
  (8비트만. 깊이 영상은 값 범위와 색이 맞도록 raw로 둡니다). `CompressedImage`는 솎아 내기만 하고, `PointCloud2`는 솎아 내고 점도
  줄입니다. 결과 보고에 토픽마다 남긴 개수, 주기, 크기 변화가 나옵니다.
- **시간 구간(Time window)**은 예산을 넘으면 그렇다고 알리고, 더 짧은 구간이나 뺄 만한 큰 토픽을 제안합니다.
- 인코딩과 스키마를 유지합니다: `ros1` + `ros1msg`, `cdr` + `ros2msg`/`ros2idl`. 정의가 없는 Humble `.db3`는 흔한 형식에 한해
  내장 ROS 2 정의를 MCAP에 넣어 둡니다.
- 결과 이름: `name.overview.mcap` 또는 `name.t120-300.mcap`(토픽을 뺐으면 `.3of7`). 모드 · 구간 · 토픽이 캐시 키에 들어갑니다.

</details>

## Rust 코어

이 플러그인은 File Preview와 같은 Rust 계산 코어(`vendor/fpcore/fpcore.wasm`, WebAssembly)로 압축 해제(예: zstd bag)와 이미지 · 점군 축소를
합니다. 소스, 커널 목록, 벤치마크는 File Preview 저장소의 `rust/`와 `docs/rust-core.md`에 있습니다.

## 안전과 권한 (trusted-worker)

이 플러그인은 Orca의 **trusted-worker**로 실행됩니다. 즉 Orca 밖의 별도 Node 프로세스에서 **사용자 권한으로** 돌아가며, Node의 파일
시스템과 프로세스 실행 기능을 쓸 수 있습니다. 설치할 때 Orca가 이를 보여 주고 승인을 받습니다. 요청하는 권한은 다음 네 가지뿐입니다.

| 권한 | 쓰는 곳 |
|---|---|
| `workspace:read` | 현재 작업 공간과 그 경로 알기, 검색 |
| `workspace:write` | 미리보기 파일을 편집기로 열기(`editor.open`) |
| `storage:own` | 텍스트 뷰어 토큰, 작업 기록 |
| `settings:own` | 이 플러그인 설정(크기, 엔진 경로) |

이 플러그인이 지키는 규칙:

- **고른 파일만 읽고, 캐시 폴더에만 씁니다.** 검색은 파일 이름과 크기만 봅니다.
- **네트워크를 쓰지 않습니다.** 필요한 라이브러리는 모두 `vendor/`에 들어 있습니다.
- 외부 프로그램은 **셸 문자열 없이 인자 배열로만** 실행합니다(`shell: false`). 사용자 경로는 인자나 환경 변수로 넘기며 명령줄로
  해석되지 않습니다.
- 엔진에는 **시간 제한**(기본 30분)이 있고 **취소**할 수 있으며, 끝내면 자식 프로세스까지 함께 종료합니다(Windows `taskkill /T /F`,
  그 밖에는 프로세스 그룹).
- **외부 앱으로 열기**는 사용자가 버튼을 눌렀을 때만, OS 기본 앱(`explorer.exe` / `open` / `xdg-open`)으로 엽니다. 실행 파일 ·
  스크립트 확장자는 거부합니다.

`tools/check-largefile-plugin.mjs`가 CI에서 셸 문자열 · 네트워크 모듈 · `eval` 사용이 없는지 확인합니다.

## 설정

| 키 | 기본값 | 뜻 |
|---|---|---|
| `thresholdMB` | 50 | 이보다 큰 파일을 패널에 표시 |
| `targetMB` | 45 | 미리보기 파일 최대 크기(5–49) |
| `cacheMaxMB` | 4096 | 캐시 최대 크기; 넘으면 오래 안 쓴 것부터 삭제 |
| `maxTriangles` | 1 500 000 | 3D 미리보기 삼각형 수 상한 |
| `engineTimeoutSec` | 1800 | 외부 엔진 시간 제한 |
| `scanMaxFiles` | 200 000 | 검색할 파일 수 상한 |
| `freecadPath` 등 | (자동) | 엔진 경로 직접 지정 |

패널의 **캐시 비우기**로 `.orca-preview-cache/`를 지울 수 있습니다.

## 한계

- SSH 등 **원격 작업 공간은 아직 지원하지 않습니다.** 원격 작업 공간에서는 안내만 하고 아무것도 하지 않습니다.
- Blender 5에는 Collada(DAE) 가져오기가 없어 DAE는 실패하며 안내를 보여 줍니다.
- 구형(zip이 아닌) PyTorch `.pt`는 골격을 만들 수 없습니다.
- ROS bag: 변환(축소, PNG, 점 줄이기)은 little-endian CDR과 ROS 1의 `sensor_msgs/Image`, `CompressedImage`, `PointCloud2`에만 합니다.
  다른 형식은 솎아 내기만 합니다. Bayer · YUV 영상은 줄이지 않습니다. 시간 구간의 크기 추정은 주기가 고르다고 가정합니다. `.zstd` bag은
  먼저 캐시에 풀기 때문에 원래 크기만큼 디스크 공간이 필요하고 캐시 상한에도 들어갑니다.
- 외부 프로그램이 쓰는 메모리는 그 프로그램에 달렸습니다(측정값: [docs/evidence](docs/evidence/README.md)).

자세한 사전 검토: [docs/feasibility.md](docs/feasibility.md) · 시험과 측정: [docs/evidence](docs/evidence/README.md)

## 개발

```sh
orca plugin test largefile-plugin            # 단위 테스트
orca plugin validate largefile-plugin
node tools/check-largefile-plugin.mjs        # 크기, 라이선스, 자체 포함, CSP, 셸·네트워크 금지
node tools/build-rust.mjs                    # Rust 코어 → largefile-plugin/vendor/fpcore (rustup 필요)
python tools/make-largefile-samples.py       # 큰 샘플(.orca/largefile-samples/, 커밋하지 않음)
python largefile-plugin/tools/make-big-ros-bags.py --out .orca/bigbags   # 2.3 GB 합성 ROS bag(rosbags 필요)
node --experimental-transform-types largefile-plugin/tools/measure-ros.ts <bag> <작업공간> overview 45
node --experimental-transform-types largefile-plugin/tools/measure.ts <파일> <엔진> <작업공간>
```

## 라이선스

MIT ([LICENSE](LICENSE)). 포함된 서드파티 코드: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)
(pdf-lib MIT, jpeg-js BSD-3-Clause/Apache-2.0, fzstd MIT, occt-import-js · Open CASCADE LGPL-2.1).
