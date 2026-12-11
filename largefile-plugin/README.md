# File Preview Large File Extension for Orca

[English](README.en.md)

[Orca](https://github.com/stablyai/orca)는 편집기에 파일을 **최대 50 MiB**(사용자 정의 편집기는 64 MiB)까지만
넘기고, 그보다 크면 "File too large"만 보여 줍니다. 이 플러그인은 그런 큰 파일을 **Orca 밖에서**(내장
Node 엔진이나 설치된 외부 프로그램으로) 처리해 **45 MB 이하의 미리보기 파일**을 만들고, 그 파일을 Orca에서
엽니다. 텍스트·로그·CSV는 처음부터 끝까지 페이지 단위로 읽는 자체 **대용량 텍스트 뷰어**로 엽니다.

3D·문서·AI 모델 미리보기는 [File Preview](https://github.com/hangams84/orca-file-preview)가 그립니다. 함께
설치하세요(대용량 텍스트 뷰어와 분할 결과 중 PNG·MP4·PDF 등은 Orca 기본 기능만으로도 열립니다).

## 동작 방식

1. 사이드바의 **대용량 파일 / Large Files** 패널에서 작업 공간을 검색하거나(`.git`, `node_modules`, 캐시는
   건너뜀, 취소 가능), 경로 상자에 아무 로컬 파일의 절대 경로를 넣습니다.
2. 파일마다 크기·형식·추천 엔진이 보입니다. 엔진을 고르고 **열기**를 누릅니다.
3. 플러그인이 원본을 **읽기만** 하고, 미리보기를 `<작업 공간>/.orca-preview-cache/`에 씁니다. 이 폴더에는
   `*`만 든 자체 `.gitignore`가 생겨 Git에 올라가지 않습니다(사용자의 `.gitignore`는 건드리지 않습니다).
4. 만든 파일을 Orca 편집기로 엽니다. 같은 파일(경로·크기·수정 시각)을 다시 열면 캐시를 씁니다.

명령 팔레트의 **Large File: Open the largest file of this workspace**는 작업 공간에서 가장 큰 파일을 같은 방식으로
엽니다.

## 형식과 엔진

| 형식 | 내장 엔진(항상 사용 가능) | 외부 엔진(설치되어 있으면) | 결과 |
|---|---|---|---|
| STL · OBJ · PLY · 3MF | 스트리밍 읽기 + 정점 군집 단순화 | Blender | `.glb` |
| STEP · IGES · BREP | OpenCascade(WASM, occt-import-js) | **FreeCAD** (우선) | `.glb` |
| FBX · DAE · USD · ABC | — | Blender | `.glb` |
| DOCX · PPTX · XLSX · HWPX · ODF | 이미지 축소, 동영상·음성 제거(같은 형식) | LibreOffice → PDF | 같은 형식 / `.pdf` |
| PDF | 페이지 범위로 분할(범위 선택기) | — | `.pdf` |
| PNG · BMP | 스트리밍 축소 | ffmpeg | `.png` |
| JPEG · TIFF · WebP 등 | — | ffmpeg | `.jpg` / `.png` |
| 동영상 | — | ffmpeg: 저해상도 MP4 + 썸네일 시트 | `.mp4`, `.png` |
| 오디오 | — | ffmpeg: AAC + 파형 그림 | `.m4a`, `.png` |
| safetensors · GGUF · PyTorch(zip) · ONNX · NPZ | 모델 **골격**(구조·메타데이터만, 텐서 값 제외) | — | 같은 형식 |
| KiCad PCB · 회로도 | (텍스트 뷰어) | kicad-cli → PDF | `.pdf` |
| 텍스트 · 로그 · CSV · 그 밖의 모든 파일 | 대용량 텍스트 뷰어 / 16진수 뷰어 | — | `.lfview` |

외부 엔진은 **설정 → 플러그인 → File Preview Large File Extension**의 경로 → PATH → 일반적인 설치 폴더
순서로 찾습니다. 찾은 엔진과 버전은 패널 아래 **감지된 엔진**에 나옵니다. 없으면 내장 엔진만 씁니다.

### 대용량 텍스트 뷰어

- 줄 색인을 조각 단위로 만들며 바로 첫 페이지를 보여 줍니다(200 MB 로그: 첫 화면 약 20 ms).
- 줄 번호나 백분율로 이동, 스트리밍 검색(대소문자·정규식, 취소 가능), 검색 결과 목록.
- CSV/TSV 표 보기(머리글 고정), 인코딩 감지(UTF-8, UTF-16, EUC-KR), 이진 파일은 16진수 보기.
- `.lfview` 파일은 경로가 아닌 **토큰**만 담습니다. 토큰은 이 플러그인의 저장소에 등록된 것만 통하므로,
  다른 사람이 만든 `.lfview`로 임의의 파일을 읽게 할 수 없습니다.

## 이 플러그인이 할 수 있는 일 (trusted-worker)

이 플러그인은 Orca의 **trusted-worker**로 실행됩니다. 즉 Orca 밖의 별도 Node 프로세스에서 **사용자 권한으로**
돌아가며, Node의 파일 시스템과 프로세스 실행 기능을 쓸 수 있습니다. 설치할 때 Orca가 이를 보여 주고
승인을 받습니다. 요청하는 권한은 다음 네 가지뿐입니다.

| 권한 | 쓰는 곳 |
|---|---|
| `workspace:read` | 현재 작업 공간과 그 경로 알기, 검색 |
| `workspace:write` | 미리보기 파일을 편집기로 열기(`editor.open`) |
| `storage:own` | 텍스트 뷰어 토큰, 작업 기록 |
| `settings:own` | 이 플러그인 설정(크기, 엔진 경로) |

이 플러그인이 지키는 규칙:

- **고른 파일만 읽고, 캐시 폴더에만 씁니다.** 검색은 파일 이름과 크기만 봅니다.
- **네트워크를 쓰지 않습니다.** 필요한 라이브러리는 모두 `vendor/`에 들어 있습니다.
- 외부 프로그램은 **셸 문자열 없이 인자 배열로만** 실행합니다(`shell: false`). 사용자 경로는 인자나 환경
  변수로 넘기며 명령줄로 해석되지 않습니다.
- 엔진에는 **시간 제한**(기본 30분)이 있고 **취소**할 수 있으며, 끝내면 자식 프로세스까지 함께 종료합니다
  (Windows `taskkill /T /F`, 그 밖에는 프로세스 그룹).
- **외부 앱으로 열기**는 사용자가 버튼을 눌렀을 때만, OS 기본 앱(`explorer.exe` / `open` / `xdg-open`)으로
  엽니다. 실행 파일·스크립트 확장자는 거부합니다.
- SSH 등 **원격 작업 공간은 아직 지원하지 않습니다.** 원격 작업 공간에서는 안내만 하고 아무것도 하지 않습니다.

`tools/check-largefile-plugin.mjs`가 CI에서 셸 문자열·네트워크 모듈·`eval` 사용이 없는지 확인합니다.

## 설치

Orca **1.4.252** 이상(Git URL 설치), 플러그인 자체는 1.4.248 이상.

1. **설정** → **플러그인**을 엽니다.
2. **플러그인 추가** → **Git URL에서…**를 선택합니다.
3. `https://github.com/hangams84/orca-file-preview-largefile-extention.git`을 붙여 넣고 **계속** → **설치**.
4. Orca가 보여 주는 권한(trusted-worker, 위 네 가지)을 확인하고 **플러그인 활성화**를 누릅니다.

CLI: `orca plugin install <폴더 또는 Git URL>`.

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

- 원격(SSH) 작업 공간은 지원하지 않습니다.
- Blender 5에는 Collada(DAE) 가져오기가 없어 DAE는 실패하며 안내를 보여 줍니다.
- 구형(zip이 아닌) PyTorch `.pt`는 골격을 만들 수 없습니다.
- 외부 프로그램이 쓰는 메모리는 그 프로그램에 달렸습니다(측정값: [docs/evidence](docs/evidence/README.md)).

자세한 사전 검토: [docs/feasibility.md](docs/feasibility.md) · 시험과 측정: [docs/evidence](docs/evidence/README.md)

## 개발

```sh
orca plugin test largefile-plugin            # 단위 테스트
orca plugin validate largefile-plugin
node tools/check-largefile-plugin.mjs        # 크기, 라이선스, 자체 포함, CSP, 셸·네트워크 금지
python tools/make-largefile-samples.py       # 큰 샘플(.orca/largefile-samples/, 커밋하지 않음)
node --experimental-transform-types largefile-plugin/tools/measure.ts <파일> <엔진> <작업공간>
```

## 라이선스

MIT ([LICENSE](LICENSE)). 포함된 서드파티 코드: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)
(pdf-lib MIT, jpeg-js BSD-3-Clause/Apache-2.0, occt-import-js·Open CASCADE LGPL-2.1).
