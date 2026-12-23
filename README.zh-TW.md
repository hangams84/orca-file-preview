[한국어](README.md) · [English](README.en.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [Deutsch](README.de.md) · [Français](README.fr.md) · [Español](README.es.md) · [Português (Brasil)](README.pt-BR.md) · [Русский](README.ru.md) · [Türkçe](README.tr.md)

# File Preview for Orca

[![release](https://img.shields.io/github/v/release/hangams84/orca-file-preview)](https://github.com/hangams84/orca-file-preview/releases)
[![orca-compat](https://github.com/hangams84/orca-file-preview/actions/workflows/orca-compat.yml/badge.svg)](https://github.com/hangams84/orca-file-preview/actions/workflows/orca-compat.yml)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

一款 [Orca](https://github.com/stablyai/orca) 外掛程式，以**唯讀方式預覽** Office、Hangul（韓文文書處理器）、PDF、圖片、3D、CAD、
電子設計、機器人、模擬、化學、醫學影像與 AI 模型檔案。支援 Orca 桌面版（Windows · macOS · Linux）以及瀏覽器／行動用戶端。

- **最新版本 v1.0.2** · 需要 Orca **1.4.248** 以上版本（以 Git URL 安裝需要 **1.4.252** 以上）
- **沙箱、唯讀、無網路**：僅以 `sandboxed-ui` 方式執行，不要求額外權限、不存取網路，也不會修改您的檔案。
- **Rust 運算核心**：解壓縮、影像轉換與點雲處理在編譯為 WebAssembly 的 Rust 模組（`fpcore.wasm`）中執行（[Rust 核心](#rust-核心)）。

<a href="samples/README.md"><img src="samples/gallery/sample-shapes.pptx.jpg" width="24%" alt="PowerPoint"> <img src="samples/gallery/sample-arm.urdf.jpg" width="24%" alt="URDF 機器人"> <img src="samples/gallery/chem__protein.pdb.jpg" width="24%" alt="蛋白質（PDB）"> <img src="samples/gallery/ros-playing.jpg" width="24%" alt="ROS 日誌"></a>

各格式的截圖見[樣本畫廊](samples/README.md)。

## 快速開始

需要 Orca **1.4.252** 以上版本：

1. 開啟 **設定** → **外掛**。
2. 選擇 **新增外掛** → **從 Git URL…**。
3. 在 **存放庫 URL** 貼上 `https://github.com/hangams84/orca-file-preview.git`，然後按 **繼續** → **安裝**。
4. 確認 Orca 顯示的存取權限（僅在沙箱中顯示介面），再按 **啟用外掛**。

命令列：`orca plugin install https://github.com/hangams84/orca-file-preview`

附截圖的說明、執行檔與指令碼、更新與解除安裝：[安裝 · 更新 · 解除安裝](#安裝--更新--解除安裝)

## 支援的格式

| 領域 | 副檔名 | 顯示內容 |
| --- | --- | --- |
| 文件 | `.docx` `.doc` `.pptx` `.ppt` `.xlsx` `.xlsm` `.xls` `.ods` `.hwp` `.hwpx` `.pdf` `.html` `.htm` `.xhtml` `.csv` `.tsv` `.txt` `.log` | Word、PowerPoint、Excel、Hangul 與 PDF 依原版面顯示；網頁封鎖指令碼；可排序表格；自動偵測編碼的文字 |
| 影像與圖形 | `.gif` `.bmp` `.svg` `.psd` `.psb` `.ai` `.xcf` `.xcf.gz` `.xcf.bz2` `.xcf.xz` `.ora` `.gbr` `.gih` `.pat` `.vbr` `.ggr` `.gpl` `.dds` `.heic` `.heif` `.dng` | Photoshop 與 GIMP 圖層合成及圖層樹、Illustrator 工作區域、DDS 材質、HEIC 相片、DNG RAW 顯像 |
| 圖表 | `.drawio` `.dio` `.vsdx` `.vsdm` `.vstx` `.vssx` | draw.io 與 Visio 頁面以 SVG 顯示，頁面選擇、平移縮放、連結 |
| 3D 與 CAD | `.stl` `.obj` `.ply` `.glb` `.gltf` `.3mf` `.off` `.fbx` `.dae` `.step` `.stp` `.stpz` `.iges` `.igs` `.brep` `.dxf` `.dwf` `.dwfx` `.dwg` `.dwt` `.sc` `.solidcraft` `.sldprt` `.sldasm` `.slddrw` `.slddrt` `.prtdot` `.asmdot` `.drwdot` | 可旋轉縮放的 3D 模型、附零件清單的 STEP 組合件、分圖層的 2D 圖面、SolidWorks 與 SolidCraft 模型（DWG 為獨立外掛） |
| 電子設計 | `.cir` `.sp` `.spi` `.spice` `.ckt` `.net` `.lib` `.out` `.opj` `.dsn` `.olb` `.brd` `.kicad_sch` `.kicad_pcb` `.kicad_mod` `.kicad_sym` `.kicad_pro` `.kicad_wks` `.edz` `.zw1` `.elk` `.ell` `.elr` `.els` `.ela` `.elp` `.elx` `.zx1` `.ema` `.emp` `.prjpcb` `.schdoc` `.schdot` `.schlib` `.pcbdoc` `.pcblib` `.pcbdot` `.intlib` `.libpkg` `.outjob` `.prjpcbstructure` `.harness` | KiCad 電路圖與電路板、在預覽中模擬並顯示波形的 SPICE、OrCAD/Allegro 元件與網路、EPLAN 巨集與零件清單，Altium 電路圖、電路板、元件庫與專案 |
| 機器人與模擬 | `.urdf` `.xacro` `.sdf` `.world` `.usd` `.usda` `.usdc` `.usdz` `.bag` `.mcap` `.db3` `.db3.zstd` `.mcap.zstd` | 附關節滑桿的 URDF 機器人、含感測器、燈光與行走角色的 Gazebo 世界、含物理的 Isaac Sim USD 舞台、ROS 日誌同步播放 |
| 模擬與動力學 | `.mjcf` `.xml` `.slx` `.mdl` `.adm` `.rdyn` `.ttt` `.ttm` `.wbt` `.proto` | 附關節滑桿的 MuJoCo 模型、Simulink 方塊圖、Adams、CoppeliaSim 與 Webots 場景、Protocol Buffers 結構描述、XML 樹 |
| 遊戲引擎 | `.unity` `.prefab` `.asset` `.mat` `.anim` `.controller` `.meta` `.unitypackage` `.uasset` `.umap` `.uproject` `.uplugin` | Unity 階層、檢閱器、3D 配置與動畫；Unreal 套件摘要、縮圖與 Actor |
| 資料與 AI | `.pt` `.pth` `.ckpt` `.chkpt` `.pt2` `.ptl` `.safetensors` `.onnx` `.tflite` `.gguf` `.keras` `.h5` `.hdf5` `.npy` `.npz` `.pcd` `.las` `.laz` `.vox` `.geojson` `.topojson` `.kml` `.kmz` `.gpx` `.shp` `.dbf` `.gpkg` `.qgs` `.qgz` | 不執行程式碼的 AI 模型運算子圖與張量檢查器；陣列與深度圖、點雲、體素、附屬性表的 GIS 地圖 |
| 化學 | `.pdb` `.pdbqt` `.mol2` `.mol` `.sdf` `.smi` `.smiles` | 蛋白質與分子的 3D 顯示（球棍、卡通……）、2D 結構圖、對接姿態、原子/殘基/鍵表格、分子式與分子量 |
| 醫學影像 | `.dcm` `.nii` `.nii.gz` `.nrrd` `.nhdr` `.mha` `.mhd` | DICOM 序列、NIfTI、NRRD 與 MetaImage 體積資料的三個正交平面與 3D 顯示、窗寬/窗位、量測、DICOM 標籤表 |
| 3D 列印與 CNC | `.gcode` `.g` `.gco` `.bgcode` `.gcode.3mf` `.nc` `.ngc` `.mpt` `.mpf` `.spf` `.tap` `.cnc` | 按層顯示 G 碼刀具路徑，依類型、速度或工具著色，附與程式碼連動的播放/拖曳模擬；已切片 3MF 的各個列印板；切片專案；含刀具、循環與加工時間的 CNC 程式（Fanuc/ISO、LinuxCNC、Sinumerik） |
| 通用檢查器 | 以上所有格式 · 無法讀取的檔案 | 格式辨識、大小、熵、十六進位傾印、字串 |
| **File Preview 面板** | 以上所有格式 | 右側邊欄面板，用於大型檔案與工作區以外的檔案（[大型檔案](#大型檔案)） |

**所有預覽共通**：即時套用 Orca 的深色／淺色佈景主題，韓文／英文介面，Ctrl+滾輪、雙指縮放或按鈕縮放，在手機畫面上自動符合寬度，
檔案變更時自動重新整理，檔案損毀時顯示明確的說明。

**文字格式直接在預覽中開啟。** Orca 會把 URDF、xacro、KiCad、Altium、draw.io、ASCII DXF、STEP/IGES/BREP、OBJ 及其他文字格式的 3D 檔案、分子檔案（PDB、MOL2、SMILES……）、MuJoCo、Webots 與 Adams 模型、NRRD 與 MetaImage 標頭檔，
以及另存為 RTF/HTML 的 `.doc` 與 XML `.xls` 視為文字。外掛為這些檔案註冊了文字編輯器，因此預設會在預覽中開啟。
Orca 本身開啟的格式除外（[限制](#限制)）。

**G 碼與 CNC 程式**同樣是文字，會直接在預覽中開啟；檢視器依內容將它們與 OBJ 及其他 3D 文字格式區分開。

### 各格式詳情

<details><summary><b>文件</b> — Word · PowerPoint · Excel · Hangul · PDF · 網頁 · 表格 · 文字</summary>

| 格式 | 副檔名 | 引擎 · 顯示內容 |
| --- | --- | --- |
| Word | `.docx` `.doc` | docx-preview · 自行開發的 OLE/CFB 剖析器（自動辨識另存為 RTF、HTML 或 DOCX 的 `.doc`） |
| PowerPoint | `.pptx` `.ppt` | 自行開發的 OOXML 轉譯器 · 自行開發的 PPT 記錄剖析器 |
| Excel | `.xlsx` `.xlsm` `.xls` `.ods` | SheetJS CE（Web Worker、公式計算備援、虛擬捲動） |
| Hangul 文件 | `.hwp` `.hwpx` | HWP 5 與 HWPX（OWPML），依 Hangul 儲存時的分行版面顯示。發布用文件、加密文件與 HWP 3 會顯示提示訊息 |
| PDF | `.pdf` | pdf.js（延遲轉譯、韓文 CMap、密碼輸入） |
| 網頁 | `.html` `.htm` `.xhtml` | DOMPurify + 沙箱 iframe（不執行指令碼） |
| 表格 | `.csv` `.tsv` | 自行開發的 RFC 4180 剖析器（編碼與分隔符號偵測、排序、篩選） |
| 文字 | `.txt` `.log` | 編碼偵測（UTF-8/16、EUC-KR 等）、行號、自動換行 |

</details>

<details><summary><b>影像與圖形</b> — 圖片 · Photoshop · Illustrator · GIMP · 材質 · 相片 · RAW</summary>

| 格式 | 副檔名 | 引擎 · 顯示內容 |
| --- | --- | --- |
| 圖片 | `.gif` `.bmp` `.svg` | 瀏覽器解碼器（封鎖 SVG 指令碼、可選擇背景） |
| Photoshop · Illustrator | `.psd` `.psb` `.ai` | ag-psd + 自有合成：合成影像、圖層樹（群組、遮色片、剪裁、混合模式，切換顯示時重新合成）、文字圖層內容、色彩模式（RGB、CMYK、Lab、灰階、索引）、位元深度、解析度、ICC 名稱。AI：PDF 相容檔以 pdf.js 繪製工作區域，PostScript AI 顯示內嵌預覽，XMP（字型、色票）。Orca 以文字傳入的 AI 檔會顯示保留下來的資訊，並可重新開啟原始檔案 |
| GIMP · OpenRaster | `.xcf` `.xcf.gz` `.xcf.bz2` `.xcf.xz` `.ora` `.gbr` `.gih` `.pat` `.vbr` `.ggr` `.gpl` | 自有 XCF 讀取器（所有版本，RLE/zlib，8–32 位元與浮點，索引、灰階）：圖層合成（GIMP 圖層模式、遮色片、群組）、可切換顯示的圖層樹、資訊。壓縮 XCF（自有 gzip/bzip2/xz 解壓），ORA 圖層堆疊。筆刷（GBR、GIH、VBR）、圖樣（PAT）、漸層（GGR）與調色盤（GPL）的繪製與表格 |
| 材質 · 相片 · RAW | `.dds` `.heic` `.heif` `.dng` | DDS：BC1–BC7（BC6H HDR 色調對應）、未壓縮與浮點格式、Mipmap、立方體貼圖、陣列、體積、色版檢視。HEIC/HEIF：瀏覽器解碼器或 libheif（WebAssembly，LGPL，可替換的獨立檔案）：網格、旋轉、Alpha、輔助影像、深度圖、EXIF。DNG：內嵌預覽與 RAW 顯像（未壓縮、無損 JPEG、deflate；線性化、白平衡、色彩矩陣、去馬賽克）、EXIF |

</details>

<details><summary><b>圖表</b> — draw.io · Visio</summary>

| 格式 | 副檔名 | 引擎 · 顯示內容 |
| --- | --- | --- |
| 圖表 | `.drawio` `.dio` `.vsdx` `.vsdm` `.vstx` `.vssx` | 自行開發的 SVG 轉譯器：draw.io（壓縮與多頁檔案、內建圖形、連接線、樣式，HTML 格式的標籤文字經 DOMPurify 清理），Visio（主圖形與樣式表繼承、所有 Geometry 列、群組、連接線、文字格式、填滿圖樣、漸層、佈景主題、EMF/WMF 圖片、背景頁面）。頁面選擇、平移、縮放、符合視窗、深色畫布、連結 |

</details>

<details><summary><b>3D 與 CAD</b> — 3D 模型 · STEP/IGES · DXF/DWF · DWG · SolidCraft · SolidWorks</summary>

| 格式 | 副檔名 | 引擎 · 顯示內容 |
| --- | --- | --- |
| 3D 模型 | `.stl` `.obj` `.ply` `.glb` `.gltf` `.3mf` `.off` `.fbx` `.dae` | three.js（WebGL、旋轉、縮放、平移、觸控、Draco 與 meshopt、在 Web Worker 中剖析）。OBJ 的 `.mtl` 與紋理、glTF 的外部 `.bin` 與圖片、DAE/FBX/3MF 紋理從關聯檔案（📁 或拖放）讀取 |
| CAD（B-rep） | `.step` `.stp` `.stpz` `.iges` `.igs` `.brep` | OpenCascade（occt-import-js、WebAssembly、Web Worker）：組合件、零件清單、顏色、可選擇網格化（tessellation）品質。`.stpz` 為 gzip 壓縮的 STEP |
| 2D CAD 圖面 | `.dxf` `.dwf` `.dwfx` | 自行開發的 Canvas 2D 轉譯器：DXF（ASCII 與二進位、R12–2018+、圖塊、標註、填充線、MTEXT、韓文），DWF（W2D 串流、圖紙、縮圖備援），DWFx（XPS 頁面、內嵌字型）。圖層清單、模型／配置（視埠）／圖紙選擇、淺色／深色背景、資訊列。DXF 外部參考（xref）與 IMAGE 從關聯檔案讀取（xref 圖層顯示為 `XREF\|圖層`） |
| AutoCAD 圖面（獨立外掛） | `.dwg` `.dwt` | **File Preview DWG** —— [獨立存放庫](https://github.com/hangams84/orca-file-preview-dwg)，GPL-3.0-or-later，需另外安裝（Git URL `https://github.com/hangams84/orca-file-preview-dwg.git`，原始碼位於 [dwg-plugin/](dwg-plugin/README.md)）。LibreDWG（WebAssembly、Web Worker）+ Canvas：模型／配置、圖層、圖塊、韓文文字、標註、填充線 |
| SolidCraft 設計 | `.sc` `.solidcraft` | 自行開發的讀取器：`.sc` 套件（ZIP）與 JSON 設計的特徵時間軸、草圖（SVG）、參數；3D 模型取自儲存的顯示網格，或在此直接由精確 B-rep（平面、圓柱、圓錐、球、圓環、NURBS）三角化，含實體顏色。未儲存模型的設計只顯示時間軸，並說明需在 SolidCraft 中重建 |
| SolidWorks | `.sldprt` `.sldasm` `.slddrw` `.slddrt` `.prtdot` `.asmdot` `.drwdot` | 自行開發的容器讀取器（2014 以前的 OLE/CFB、2015 以後的格式）：儲存的預覽圖、零件的顯示網格（3D）、**組合件 3D**（儲存的位置 + 網格，若無則使用以 📁 提供的零件檔）、屬性、組態、參考檔案、特徵名稱、儲存記錄 |

</details>

<details><summary><b>電子設計</b> — SPICE · OrCAD · Allegro · KiCad · EPLAN · Altium</summary>

| 格式 | 副檔名 | 引擎 · 顯示內容 |
| --- | --- | --- |
| SPICE · OrCAD PSpice 電路 | `.cir` `.sp` `.spi` `.spice` `.ckt` `.net` `.lib` `.out` | 自行開發的網表讀取器 + ngspice 46（WebAssembly，PSpice 相容模式）在預覽中模擬：暫態、AC（dB/相位）、DC、工作點波形，`.STEP PARAM/TEMP` 掃描，ngspice `.control` 腳本，引用的程式庫透過 📁 或拖放提供。元件、節點、模型、子電路表，原始碼標示。也讀取模型庫（`.lib`）與 PSpice 輸出（`.out`）；其他工具的同副檔名檔案以文字顯示 |
| OrCAD Capture · Allegro PCB | `.opj` `.dsn` `.olb` `.brd` | 自行開發的讀取器：專案（`.opj`）結構樹與設定；Capture 設計與程式庫（`.dsn` `.olb`，CFB）的電路圖、頁面、放置的元件、封裝（包裝、腳位）、符號、字串；Allegro / OrCAD PCB 電路板（`.brd`，16.x–19.0）的版本、單位、元件配置圖、網路、包裝、焊墊堆疊。不繪製電路圖連線、板框與走線。Specctra `.dsn` 與 Eagle `.brd` 會註明其格式 |
| KiCad | `.kicad_sch` `.kicad_pcb` `.kicad_mod` `.kicad_sym` `.kicad_pro` `.kicad_wks` | 自行開發的 S-expression 剖析器 + SVG 轉譯器（KiCad 6–10，KiCad 筆畫字型 newstroke）：電路圖、電路板（圖層顯示／隱藏、正反面翻轉）、封裝、符號庫、專案摘要，以及焊墊、接腳與網路的工具提示。提供專案資料夾後可瀏覽階層圖頁並顯示自訂圖框 |
| EPLAN Electric P8 | `.edz` `.zw1` `.elk` `.ell` `.elr` `.els` `.ela` `.elp` `.elx` `.zx1` `.ema` `.emp` | 自行開發的 7z（LZMA/LZMA2）與 ZIP 讀取器：EDZ 零件資料、圖片與 PDF 文件，**巨集圖形**（PXF：線、弧、曲線、文字，依變體顯示），專案備份中的屬性、頁面描述、**零件清單**、圖片與內容樹，連結檔案 + 📁 專案資料夾（`.edb`） |
| Altium Designer 電路圖 | `.schdoc` `.schdot` `.schlib` | 自行開發的記錄讀取器（二進位與 ASCII 儲存格式）+ SVG 轉譯器：含圖框與標題欄的圖頁、導線、匯流排、網路標籤、電源埠、埠、圖頁符號、各部件與顯示模式下的元件、接腳、參數、註記與內嵌圖片。點選元件開啟檢視器；元件（BOM）表與網路表。元件庫：符號清單、部件與顯示模式切換、接腳表。提供專案資料夾後，圖頁符號可開啟子圖頁 |
| Altium Designer 電路板 · 元件庫 | `.pcbdoc` `.pcblib` `.pcbdot` `.intlib` | 自行開發的讀取器：具圖層清單與開關、正反面翻轉的 2D 電路板 — 走線、圓弧、焊墊（圓形、矩形、八角形、圓角、槽孔）、導通孔、填充、鋪銅區域、文字、板框與挖空。點選元件、焊墊或走線可查看詳細資料並醒目顯示網路；元件表與網路表。封裝庫與焊墊表。整合元件庫：符號、參數與連結的封裝 |
| Altium Designer 專案 | `.prjpcb` `.libpkg` `.outjob` `.prjpcbstructure` `.harness` | 專案概覽：依類型分組的文件、參數、變體、輸出群組、階層（來自 `.PrjPcbStructure` 或圖頁）；以 📁 提供資料夾後可在預覽中開啟文件。輸出工作、結構快取與線束定義以表格顯示 |

</details>

<details><summary><b>機器人與模擬</b> — URDF/xacro · Gazebo SDFormat · OpenUSD · ROS 日誌</summary>

| 格式 | 副檔名 | 引擎 · 顯示內容 |
| --- | --- | --- |
| 機器人描述（ROS） | `.urdf` `.xacro` | 自行開發的 XML 讀取器 + xacro 處理器（遵循 ROS 2 xacro 2.x 規則，不使用 eval 的安全運算式求值器）+ three.js：運動學樹、基本幾何形狀、原點與材質、全部 6 種關節、限制、mimic、關節滑桿，可切換外觀／碰撞／座標系／關節軸顯示。也能開啟 `.urdf.xacro`。網格與 `xacro:include` 檔案從關聯檔案讀取 |
| Gazebo 世界與模型（SDFormat） | `.sdf` `.world` | 自行開發的 SDFormat 1.4–1.11 讀取器 + 機器人場景（three.js）：含多個模型的世界、`<include>`（含 merge）、巢狀模型、座標系、`relative_to` 與 `placement_frame`、基本形狀（含圓錐）、網格、折線、高度圖與道路、材質（PBR 金屬與鏡面反射工作流程、Gazebo/* 材質）、全部 9 種關節（含 ball、universal、screw、gearbox）。依類型繪製的**感測器**（相機、深度、RGB-D、熱像、分割與邏輯相機的視錐，含垂直層的光達扇面，聲納錐，IMU、GNSS、高度計、磁力計、力/力矩與接觸標記）及感測器表（類型、頻率、主題、雜訊、連桿）；**燈光**（平行光射線、聚光燈錐、點光源範圍）及燈光表；世界設定（物理設定檔、重力、磁場、大氣、風、場景、大地原點，以 GUI 相機作為初始視角）；沿腳本軌跡行走的**角色（actor）**（播放、時間滑桿）；群體（grid、random、uniform、linear；1,000 個複本仍可流暢操作）；儲存的 `<state>` 姿勢；慣性顯示切換（質心 + 等效長方體）；外掛參數樹；辨識 Gazebo Classic 與 Gazebo Sim；與 3D 選取連動的可搜尋內容樹；未繪製元素的計數。化學 SD 檔透過[領域選單](#領域選單)開啟，二進位 `.sdf` 顯示檔案資訊 |
| OpenUSD（Isaac Sim） | `.usd` `.usda` `.usdc` `.usdz` | three.js USD 載入器（含二進位 USDC）+ 自有 USDA 解析器與舞台合成（子圖層、參考、酬載、變體）：3D 檢視（upAxis、metersPerUnit）、可搜尋的 prim 樹、物理（關節體、剛體、碰撞體、關節限制、驅動、PhysX）、舞台中繼資料；外部圖層與材質貼圖透過 📁 提供 |
| ROS 日誌 (rosbag) | `.bag` `.mcap` `.db3` `.db3.zstd` `.mcap.zstd` | 自有讀取器：ROS 1 bag（未壓縮、bz2、lz4 區塊）、MCAP（lz4、zstd 區塊；ros1、CDR、JSON、Protobuf 訊息）、ROS 2 rosbag2 SQLite（未儲存定義的 Iron 之前的 bag 以內建訊息定義解碼）。依訊息類型的面板：數值欄位時間序列圖表、影像·壓縮影像·深度影像播放（H.264 透過 WebCodecs）、LaserScan、PointCloud2 3D、路徑與里程計軌跡、OccupancyGrid 地圖、tf 樹、日誌與訊息表格。單一時間軸的**同步播放**（播放、逐步、倍速、拖曳；點選圖表或表格列即跳轉）。File Preview 面板以範圍讀取，可開啟數 GB 的 bag。訊息定義可讀取 `.msg` 形式與 ROS 2 IDL；整個檔案以 zstd 壓縮的 `.db3.zstd` `.mcap.zstd` 會在記憶體中解壓後開啟（最多 2 GiB）。數 GB 的 bag 可由 [Large File 擴充](https://github.com/hangams84/orca-file-preview-largefile-extention) 產生 45 MB 以內的摘要 MCAP（全程概覽、時間區間、主題選擇、合併 rosbag2 分割資料夾）並在此預覽中開啟 |

</details>

<details><summary><b>模擬與動力學</b> — MuJoCo · Simulink · Adams · RecurDyn · CoppeliaSim · Webots · Protocol Buffers · XML</summary>

| 格式 | 副檔名 | 引擎 · 顯示內容 |
| --- | --- | --- |
| MuJoCo（MJCF） | `.mjcf` `.xml` | 自行開發的 MJCF 讀取器 + 機器人場景（three.js）：body 樹、預設值與類別（`<default>`）、所有 geom 類型、`<include>`、透過 📁 提供的網格與紋理、關節滑桿、關鍵影格，致動器、感測器、肌腱、等式約束與接觸表格。不進行模擬 |
| MATLAB Simulink | `.slx` `.mdl` | 自行開發的讀取器（SLX 套件、文字 MDL）：SVG 方塊圖、附階層導覽列的子系統瀏覽、方塊檢查器（參數）、求解器設定、縮圖。Stateflow 圖只列出、不繪製。模型中的任何內容都不會執行 |
| Adams | `.adm` | 自行開發的 Adams/Solver 資料集讀取器：部件、marker、關節、運動與力，GRAPHICS 形狀的 3D 顯示，關節滑桿與表格。不對運算式（`FUNCTION=`）求值。Adams View 二進位檔（File Preview 面板中的 `.bin`）只顯示檔案資訊 |
| RecurDyn | `.rdyn` | 只顯示檔案資訊（容器、版本字串、內嵌圖片）：其檔案結構未公開 |
| CoppeliaSim | `.ttt` `.ttm` | 自行開發的讀取器：標頭資訊、物件樹、縮圖、可還原的形狀網格。關節顯示為固定座標系 |
| Webots | `.wbt` `.proto` | 自行開發的讀取器 + 機器人場景：場景樹、含限制的關節、裝置（相機、光達、感測器）、DEF/USE、透過 📁 展開的本機 PROTO，缺少或位於網路上的 PROTO 顯示為附標籤的預留方框。不執行 PROTO 範本程式碼 |
| Protocol Buffers · XML | `.proto` `.xml` | Protocol Buffers 結構描述樹（package、message、欄位、oneof、enum、service）；可搜尋的通用 XML 元素樹。使用相同副檔名的其他格式：[領域選單](#領域選單) |

</details>

<details><summary><b>遊戲引擎</b> — Unity · Unreal Engine</summary>

| 格式 | 副檔名 | 引擎 · 顯示內容 |
| --- | --- | --- |
| Unity | `.unity` `.prefab` `.asset` `.mat` `.anim` `.controller` `.meta` `.unitypackage` | 自有 Unity YAML 讀取器：階層與檢閱器、變換的 3D 配置（內建基本體、材質顏色、預製物件實例）、材質、動畫曲線圖、狀態機圖、`.meta` 匯入設定、二進位 SerializedFile 標頭/類型/物件、套件檔案樹與預覽圖，套件內資產可直接開啟；FBX、OBJ、DAE、glTF 模型檔中的實際網格（📁 或套件內；依 `.meta` 的 fileID 選擇子網格） |
| Unreal Engine | `.uasset` `.umap` `.uproject` `.uplugin` | 自有套件讀取器（UE4、UE5 編輯器儲存的檔案）：套件摘要、縮圖、名稱/匯入/匯出表、關卡中的 Actor、軟參考、資產登錄；專案/外掛描述（模組、外掛）。已烘焙的套件與 IoStore 僅顯示提示 |

</details>

<details><summary><b>資料與 AI</b> — AI 模型 · NumPy · 點雲 · 體素 · 地圖/GIS</summary>

| 格式 | 副檔名 | 引擎 · 顯示內容 |
| --- | --- | --- |
| AI 模型（PyTorch） | `.pt` `.pth` `.ckpt` `.chkpt` `.pt2` `.ptl` `.safetensors` | 自行開發的 pickle 直譯器，**絕不執行程式碼**：state_dict、完整儲存的模組、TorchScript、torch.export、Lightning 檢查點、舊版 pickle 與 safetensors。七種檢視（**運算子圖**、模組樹、層表、參數圖、推斷的架構圖、**張量檢查器**、檢查點資訊），可匯出 SVG/PNG/JSON/Markdown。File Preview 面板依位元組範圍分段讀取，可開啟數 GB 的檔案，也能開啟依內容辨識出的 bin、pkl 檔案 |
| AI 模型（ONNX、TFLite、GGUF、Keras、NumPy） | `.onnx` `.tflite` `.gguf` `.keras` `.h5` `.hdf5` `.npy` `.npz` | 以相同的檢視顯示：ONNX、TFLite、Keras 的運算子圖，GGUF 中繼資料與量化張量（Q4_K 等）的數值，HDF5 與 NumPy 陣列。ONNX 外部資料透過 📁 資料夾連結 |
| NumPy 資料檢視 | `.npy` `.npz` | 深度圖與二維陣列顯示為色圖影像（數值範圍、0/NaN 視為無效、滑鼠讀值）；RGB(A) 影像；N×3+ 點雲；D×H×W 體素與剖切滑桿及切片（與張量檢視並列） |
| 點雲 | `.pcd` `.las` `.laz`（含只有點的 `.ply`） | 自有 PCD（ascii、binary、binary_compressed）與 LAS 1.0–1.4 讀取器 + laz-perf（WebAssembly）：依 RGB、高程、強度、ASPRS 分類、回波序號、GPS 時間或附加欄位著色；點大小；標頭、VLR、座標系與欄位統計；大型點雲均勻抽樣顯示 |
| 體素 | `.vox` | MagicaVoxel：只繪製可見面的體素網格；調色盤、場景配置、材質與圖層 |
| 地圖 · GIS 資料 | `.geojson` `.topojson` `.kml` `.kmz` `.gpx` `.shp` `.dbf` `.gpkg` `.qgs` `.qgz` | 自有讀取器 + proj4（座標系）+ sql.js（GeoPackage）：分圖層向量地圖（平移/縮放、經緯網、比例尺）、點選顯示屬性彈窗、可排序篩選的屬性表、GPX 高程剖面、韓國座標系（EPSG:5186 等）、CP949 屬性、QGIS 專案的圖層與樣式。Shapefile 附屬檔與 QGIS 資料透過 📁 提供。無底圖（無網路） |

</details>

<details><summary><b>化學</b> — PDB/PDBQT · MOL2 · MDL molfile/SD · SMILES</summary>

| 格式 | 副檔名 | 引擎 · 顯示內容 |
| --- | --- | --- |
| PDB · PDBQT | `.pdb` `.pdbqt` | 自行開發的讀取器：模型、鏈、HELIX/SHEET 二級結構、由 CONECT 紀錄或原子間距決定的化學鍵、B 因子。PDBQT：部分電荷、AutoDock 原子類型、扭轉樹、附結合親和力的 Vina 姿態。Microsoft 二進位偵錯符號 `.pdb` 檔顯示檔案資訊 |
| MOL2 | `.mol2` | 含多個分子的 Tripos MOL2：原子類型、部分電荷、鍵級、殘基 |
| MDL molfile · SD 檔 | `.mol` `.sdf` | V2000 與 V3000 molfile、含資料項目的 SD 檔（紀錄表）。`.sdf` 與 Gazebo SDFormat 透過[領域選單](#領域選單)區分 |
| SMILES | `.smi` `.smiles` | 自行開發的 SMILES 解析器，附 2D 結構配置（自動產生座標） |

**檢視**：3D（球棍、棍狀、空間填充、線框、卡通；依元素、鏈、殘基、二級結構、B 因子、電荷或扭轉分支著色；滑鼠停留或點選原子查看詳細資訊；
距離量測）、2D SVG 結構圖、可排序表格（紀錄/姿態、原子、殘基、鏈、鍵、屬性）、資訊（Hill 分子式、分子量、數量、電荷）。

</details>

<details><summary><b>醫學影像</b> — DICOM · NIfTI · NRRD · MetaImage</summary>

| 格式 | 副檔名 | 引擎 · 顯示內容 |
| --- | --- | --- |
| DICOM | `.dcm` | 自行開發的讀取器：顯式與隱式 VR、大端序、deflate 壓縮、序列、私有標籤、字元集（含韓文）、多影格與增強型物件。可解碼的傳輸語法：未壓縮（LE、BE）、deflate、RLE 無損、JPEG 基線、JPEG 無損（JPEG 2000、JPEG-LS、HTJ2K 與 MPEG 顯示標頭與說明）。從 📁 資料夾依切片位置順序組成序列（序列選擇器），DICOMDIR 樹。File Preview 面板也能開啟 `DICOMDIR` 與無副檔名的 DICOM 檔 |
| NIfTI · ANALYZE | `.nii` `.nii.gz` | NIfTI-1/2、所有資料類型、sform/qform 方向、4D/5D。File Preview 面板也能開啟 `.hdr`/`.img` 檔案組（NIfTI、ANALYZE 7.5） |
| NRRD | `.nrrd` `.nhdr` | 內嵌與分離的資料（`.nhdr` + 透過 📁 提供的資料檔）；raw、gzip、bzip2、ascii、hex 編碼 |
| MetaImage | `.mha` `.mhd` | 單一檔案 `.mha`；`.mhd` + 其 `.raw`/`.zraw` 資料檔（透過 📁） |

**檢視**：三個正交平面、單一平面或含 3D 的 2×2 配置（切片或可旋轉的 MIP）；連動十字線；附預設值的窗寬/窗位
（檔案內設定、CT 腦、腹部、肺、骨、縱膈、自動、全範圍）；色圖；縮放與平移；指標位置的數值及 LPS/RAS 公釐座標；方位字母；時間滑桿；
距離量測；資訊（尺寸、間距、方向、直方圖）；可搜尋的標籤表（含 2,434 個標籤的字典）。範例皆為合成假體，不含病患資料。

</details>

<details><summary><b>3D 列印與 CNC</b> — G 碼 · 二進位 G 碼 · 已切片 3MF · CNC 程式</summary>

| 格式 | 副檔名 | 引擎 · 顯示內容 |
| --- | --- | --- |
| G 碼（3D 印表機） | `.gcode` `.g` `.gco` | 自製直譯器：G0/G1、G2/G3 圓弧（I/J 與 R）、絕對與相對的位置和擠出（G90/G91、M82/M83、G92）、英寸/公釐、韌體回抽（G10/G11）、換工具。層取自切片軟體註解或 Z，類型取自切片軟體註解（PrusaSlicer、Cura、Simplify3D、Bambu Studio/OrcaSlicer 風格）。依類型、速度、層高、線寬、擠出機、風扇、溫度或層著色；顯示/隱藏空移；層範圍滑桿；與程式碼列表雙向連動的播放/拖曳模擬（點選行或路徑）；內嵌縮圖（PNG、JPG、QOI）、切片設定與統計 |
| 二進位 G 碼 | `.bgcode` | 二進位 G 碼格式的自製讀取器：heatshrink 與 MeatPack 解碼、CRC 檢查、中繼資料與縮圖；以 G 碼方式繪製 |
| 已切片 3MF | `.gcode.3mf` | 每個列印板的 G 碼（`Metadata/plate_N.gcode`），附列印板選擇、列印板圖片與切片資訊中的線材顏色 |
| CNC 程式 | `.nc` `.ngc` `.mpt` `.mpf` `.spf` `.tap` `.cnc` | 自動辨識方言的自製直譯器：Fanuc/ISO（O 號、M98/M99 副程式、含 IF/GOTO/WHILE 的巨集變數、展開固定循環 G73/G81–G89、車床程式）、LinuxCNC（o-word 副程式與迴圈、編號與命名參數、運算式）、Sinumerik（R 參數、DEF 變數、IF/FOR/WHILE/REPEAT、CR= 圓弧、TRANS/ROT 座標框架、展開 CYCLE81–89，其他循環顯示為標記）。快速移動與切削分色，G17/G18/G19 平面圓弧，工件座標系，英寸/公釐，每把刀一種顏色的刀具列表，加工範圍，循環時間，醒目標示的程式碼列表，進度滑桿，並對每個未繪製的字發出警告。屬於 NetCDF 資料的 `.nc` 檔案顯示其維度、變數與屬性 |

**切片專案**（Bambu Studio、OrcaSlicer、PrusaSlicer 的 `.3mf`，見 3D 與 CAD 列）：含熱床的列印板（列印板選擇、全部列印板），物件及其零件、修改器、負零件與支撐阻擋器，擠出機分配與塗色（每個三角形占比最大的線材），線材，列印設定摘要與列印板縮圖。3MF 生產擴充檔案（`3D/Objects/*.model` 中的元件）會被組合。`.mpt` 沒有統一且有文件記載的歸屬：以 ISO G 碼程式讀取，方言由內容判斷。CNC 循環時間假設快速移動速度為 5,000 mm/min。

</details>

### 領域選單

當多個領域使用相同副檔名時，預覽會開啟內容所對應的領域，並在工具列的 **Field**（領域）下拉選單中提供其他領域。您的選擇會依檔案記住。

- `.sdf`：機器人 · Gazebo SDFormat / 化學 · MDL SD 檔
- `.xml`：MuJoCo MJCF / URDF / Gazebo SDFormat / XML 樹
- `.proto`：Webots PROTO / Protocol Buffers 結構描述
- `.mdl`：Simulink 模型 / 其他（Source 引擎模型等：檔案資訊）
- `.bin`（File Preview 面板）：AI 模型權重 / Adams View 二進位檔

## 大型檔案

Orca 最多只會把檔案的 **50 MB** 交給外掛編輯器（圖片與 PDF 除外；外掛無法變更，請見
[stablyai/orca#46775](https://github.com/stablyai/orca/issues/46775)）。更大的檔案請在 File Preview 面板中開啟，或使用獨立的
Large File 擴充。

| 開啟位置 | 大小 | 方式 |
| --- | --- | --- |
| Orca 編輯器分頁 | 最大 50 MB | 直接開啟檔案 |
| **File Preview 面板**（右側邊欄） | 最大 1 GB · 以範圍讀取的格式（ROS bag、AI 模型）不限大小 | 使用相同的轉譯器，只讀取需要的位元組範圍 |
| [Large File 擴充](https://github.com/hangams84/orca-file-preview-largefile-extention)（獨立外掛） | 數 GB | 產生最大 45 MB 的預覽檔（摘要 MCAP、簡化的 3D 等）並開啟 |

G 碼與 CNC 程式在 File Preview 面板中可開啟任何大小：依範圍讀取檔案，合併連續的短移動，程式碼列表保留前 50,000 行與後 20,000 行。

STEP 檔也可以用 gzip 壓縮後以 `.stpz` 開啟（STEP 通常可縮小為 1/5–1/8）：`gzip -c model.step > model.stpz`。

### File Preview 面板

在右側邊欄開啟 **File Preview** 面板，以「Open file…」「Open folder…」或拖放開啟檔案：檔案會以相同的轉譯器顯示，不受 Orca
編輯器 50 MB 上限的約束（只受轉譯器本身的限制，最大 1 GB），工作區以外的檔案也能開啟。一起開啟的檔案會當作關聯檔案使用。
面板不需要額外權限。

## 關聯檔案（📁 或拖放）

Orca 只會把您開啟的那一個檔案交給編輯器。按下工具列的 📁 按鈕選擇資料夾（按住 Shift 可選擇個別檔案），或將檔案拖放到
預覽上，外掛便會在沙箱框架內一併讀取這些檔案：

| 預覽 | 提供資料夾或檔案後增加的內容 |
| --- | --- |
| 機器人（URDF/xacro） | 網格（STL、含紋理的 DAE、含 `.mtl` 的 OBJ、glTF）取代預留位置，關節姿勢維持不變；解析 `xacro:include`（`$(find pkg)`、相對路徑、巢狀）。SDF：`<include>` 模型（`model://`、相對路徑、`model.config`）與高度圖影像。Fuel 等網路位址只列出，不下載 |
| 3D | OBJ 材質與紋理、glTF 外部 `.bin` 與圖片、DAE 紋理 |
| CAD 圖面（DXF） | 外部參考（xref）以 `XREF\|圖層` 插入，繪製 IMAGE 圖元 |
| KiCad | 子圖頁導覽（依實例顯示參考編號）、`.kicad_pro` → 電路圖與電路板、自訂 `.kicad_wks` |
| Altium | `.PrjPcb` → 電路圖、電路板與元件庫在預覽中開啟；圖頁符號開啟子圖頁；階層來自 `.PrjPcbStructure` |
| SolidWorks | 依儲存的位置顯示**組合件 3D**（2015 以後的檔案不需零件檔，2014 版檔案則使用您提供的零件檔） |
| EPLAN | 繪製巨集（`.ema` `.emp`、`.edz` 內的巨集）；`.elk` + `.edb` 資料夾 → 專案屬性、頁面、零件清單 |
| 醫學影像 | DICOM 序列資料夾 → 依切片位置堆疊的體積資料，附序列選擇器（最多 1 GB）；`.mhd`、`.nhdr`、`.hdr` 的資料檔（`.raw` `.zraw` `.img` …） |
| 模擬（MuJoCo · Webots） | MJCF `<include>` 檔案、網格（STL、OBJ）與紋理圖片；本機 Webots PROTO 檔會取代預留方框 |

## 安裝 · 更新 · 解除安裝

### 在 Orca 應用程式中安裝（建議）

依照[快速開始](#快速開始)的四個步驟操作（Orca **1.4.252** 以上）。附截圖的逐步說明：
[docs/install-guide/zh-TW.md](docs/install-guide/zh-TW.md)

<!-- install-guide-thumbs -->
<a href="docs/install-guide/zh-TW.md"><img src="docs/install-guide/zh-TW/05-from-git-url.png" width="32%" alt="5"><img src="docs/install-guide/zh-TW/08-install.png" width="32%" alt="8"><img src="docs/install-guide/zh-TW/10-enable.png" width="32%" alt="10"></a>

若需要預覽 `.dwg` 與 `.dwt`，請用相同方式安裝 `https://github.com/hangams84/orca-file-preview-dwg.git`。

### 使用命令列安裝

```sh
# 從 GitHub 安裝最新版本（Orca 1.4.252+）。Orca 會輸出要求的權限與核准指紋。
orca plugin install https://github.com/hangams84/orca-file-preview
orca plugin install https://github.com/hangams84/orca-file-preview --approve <fingerprint>
# 指定版本：https://github.com/hangams84/orca-file-preview#v1.0.2

# 或從本機資料夾安裝
orca plugin install ./plugin
```

### 執行檔與指令碼

請從 [GitHub Releases](https://github.com/hangams84/orca-file-preview/releases) 下載。電腦上須已安裝 Orca 1.4.248 以上版本並至少
執行過一次，不需要系統管理員權限。所有安裝程式都會顯示 Orca 要求您核准的權限，並且只在您確認後才核准。

| 作業系統 | 執行檔 | 指令碼（zip 或 tar.gz 套件） |
| --- | --- | --- |
| Windows 10/11 | `FilePreviewSetup-<版本>.exe`（選單：安裝 · 更新 · 解除安裝 · 狀態） | `installer\windows\install.cmd` |
| macOS | `File-Preview-Setup-<版本>-macos.zip` → *File Preview Setup.app* | `installer/macos/Install File Preview.command` |
| macOS · Linux | `sh file-preview-setup-<版本>.run [install\|update\|uninstall\|status]` | `sh installer/linux/install.sh`（Linux） |

- 這些執行檔未經簽署。若 Windows SmartScreen 加以封鎖，請選擇 *其他資訊* → *仍要執行*；在 macOS 上按住 Control 點按 → *打開* 以通過 Gatekeeper。
- Orca 1.4.248–1.4.251 沒有 `plugin install`，安裝程式會改以 `plugin dev load` 將資料夾註冊為開發外掛，請勿刪除該資料夾。
- Orca 需要 Windows 10 以上，因此安裝程式在 Windows 7/8 上會顯示明確說明並拒絕安裝。

所有選項：[installer/README.md](installer/README.md)

### 更新與解除安裝

| 安裝方式 | 更新 | 解除安裝 |
| --- | --- | --- |
| Orca 應用程式 · 命令列（以 `orca plugin list` 查詢鍵值） | `orca plugin update <鍵值>` | `orca plugin uninstall <鍵值>` |
| 執行檔 | `FilePreviewSetup-<版本>.exe` 選單或 `/update` · `file-preview-setup-<版本>.run update` · macOS 上的 *File Preview Setup.app* | 同上，使用 `/uninstall` · `uninstall` |
| 指令碼 | `installer\windows\update.cmd` · macOS `Update File Preview.command` · `sh installer/linux/update.sh` | `uninstall.cmd` · `Uninstall File Preview.command` · `sh installer/linux/uninstall.sh` |

以 Git URL 安裝的外掛更新時會移至最新的版本標籤。執行檔與指令碼會檢查本存放庫最新的 GitHub 發行版本，下載套件並驗證
SHA-256，經您核准後重新安裝，並保留前一個版本。`--check`（Windows 為 `-Check`）只檢查、不安裝。

## Rust 核心

File Preview 中運算量大的核心程式——LZ4、zstd、bzip2、xz 等解壓縮，材質與影像轉換，點雲——在編譯為 WebAssembly 的 Rust 模組
`fpcore.wasm` 中執行（原始碼位於 `rust/`）。File Preview 與 Large File 擴充共用同一個模組。

- 每個核心程式都保留 TypeScript 版本作為備援，兩者的輸出必須完全一致（以 `node tools/rust-parity.mjs` 檢查）。
- 核心程式清單與效能測試：[docs/rust-core.md](docs/rust-core.md)

## 限制

- **50 MB 編輯器上限**：Orca 最多只會把檔案的 50 MB 交給外掛編輯器。更大的檔案請在 [File Preview 面板](#file-preview-面板)中開啟，
  或使用 Large File 擴充（[大型檔案](#大型檔案)）。外掛本身最多接受 1 GB。
- **先在「原始碼」檢視中開啟的格式**：`.txt` `.csv` `.tsv` `.html` `.htm` 由 Orca 自行開啟，因此會先顯示其「原始碼」檢視。請用分頁
  右上角的檢視切換按鈕選擇預覽。
- **非 UTF-8 文字（EUC-KR 等）**：Orca 以 UTF-8 解碼後再交給外掛，字元會變成 �。在預覽上方提示列點 **Open the original file…**
  選擇同一檔案，或在 [File Preview 面板](#file-preview-面板)中開啟，即可依原編碼顯示。
- **CAD 引擎處理規模**：以 OpenCascade 開啟的 STEP 檔，實用上限約為 200 MB。

<details><summary>更多：編碼、CAD 實測、各格式不繪製的內容、測試範圍</summary>

- **非 UTF-8 文字檔**：Orca 編輯器分頁把前 8 KB 中沒有 NUL 位元組的檔案當作文字，以 UTF-8 解碼後再交給外掛。
  以 EUC-KR（CP949）、Shift_JIS 等編碼儲存的 `.txt` `.csv` `.html` `.dxf`（R12）檔案，字元在這一步變成 �，外掛無法復原。
  **Save as UTF-8…**（桌面版）可產生 UTF-8 副本（CSV 附 Excel 需要的 BOM，HTML 同時改寫 charset 宣告；DXF 須保留字碼頁，不提供）。
  命令列：`iconv -f CP949 -t UTF-8 in.csv > out.csv` · PowerShell 7：`Get-Content in.csv -Encoding 949 | Set-Content out.csv -Encoding utf8BOM`。
- **CAD 引擎處理規模**：OpenCascade（32 位元 WebAssembly，最多 4 GB 記憶體）。以含大量零件的合成組合件實測：
  61 MB 需 1.5 分鐘 · 189 MB 需 14 分鐘 · 343 MB 在 30 分鐘內未完成 · 412 MB 記憶體不足。
- **不繪製的內容**：
  - EPLAN：電路圖頁面（EPLAN 專有的二進位物件儲存區 `.eod`/`.eox`）與符號庫圖形。
  - Altium Designer：格式未公開；讀取器依據公開的格式說明撰寫，並以腳本產生的合成範例與 671 個公開檔案（零錯誤）測試。不繪製：3D 實體與 3D 檢視、未鋪銅的多邊形外框，以及較新記錄類型的電路圖物件（於提示中計數）。不支援 ASCII 格式的 PCB，網路按圖頁分別計算（不跨階層連接）。
  - SolidWorks：不重新繪製精確的 B-rep 幾何與工程圖視圖，而是顯示檔案中儲存的圖片。隱藏與抑制的零組件只列出、不繪製。
  - draw.io：未內建的圖形庫（`mxgraph.aws4.*` 等）顯示為標有名稱的虛線方框；遠端圖片顯示為預留位置。
  - Visio：不計算公式（使用檔案中儲存的值）。不支援二進位 `.vsd`（會顯示明確說明）。
  - DWF：含有讀取器無法處理之繪圖指令的圖紙，會顯示套件內儲存的縮圖並附上說明。
  - DWG（獨立外掛）：3D 實體與面域（ACIS）、點陣影像內容、OLE 物件與 xref 不繪製，會在說明中列出。
  - ROS：XCDR2/PL_CDR 編碼、IDL 的 union、map 與 `@mutable` 型別、ROS 1 bag v1.2 會顯示提示訊息。圖表每個主題最多取樣 8,000 點。
  - Office：PPTX 中的圖表與 SmartArt 以及試算表的儲存格樣式會簡化顯示；試算表只顯示前 20,000 列。`.hwp` 中的方程式、圖表與 OLE
    物件會顯示為附名稱的方框。
  - Gazebo SDFormat：不套用 `<state>` 中的關節角度，不播放角色的骨架動畫（角色只沿軌跡移動），不讀取 DEM 高度圖。檔案中的燈光會被繪製，
    但不會照亮 3D 檢視。Fuel 及其他網路 URI 上的模型只列出，不下載。
  - 化學：二級結構僅來自 HELIX/SHEET 紀錄（無 DSSP）。籠狀結構的 2D 配置為近似結果。
    超過 150 萬個 PDB 原子、50,000 筆 SD 紀錄或 100,000 行 SMILES 時只讀取前面部分，預覽中會註明。
  - 醫學影像：斜向體積資料以最接近的正交平面顯示。DICOM 序列上限為 1 GB，超過 1 GB 的 `.nii.gz` 檔會被拒絕。
    JPEG 2000、JPEG-LS、HTJ2K 與 MPEG 的 DICOM 只顯示標頭。
  - 模擬與動力學：不對任何模型進行模擬。Simulink 的 Stateflow 圖只列出，Webots PROTO 範本不執行，Adams View 二進位檔（`.bin`）與
    RecurDyn（`.rdyn`）只顯示檔案資訊。CoppeliaSim 關節顯示為固定座標系；`.ttt`/`.ttm` 的結構是依開源程式庫逆向分析而得，
    尚未以 CoppeliaSim 儲存的檔案驗證。
  - 3D 列印與 CNC：刀具半徑補正（G41/G42）、旋轉軸與車床粗加工循環（G70–G76、其他 Sinumerik 循環）不計算，繪製程式路徑或標記並發出警告。3MF 的塗色三角形顯示占比最大的顏色，而不是其內部的塗色圖案。加密的二進位 G 碼不繪製；Heidenhain 程式只繪製直線與圓。
- **測試範圍**：行動用戶端是以瀏覽器測試工具（手機設定檔、WebKit、舊版引擎模式）測試，未在實體裝置上測試。
  MuJoCo、Simulink、Adams、RecurDyn、CoppeliaSim 與 Webots 讀取器只以指令碼產生的合成範例測試，尚未以這些工具儲存的檔案測試。
  化學與醫學影像範例同樣是合成的（醫學影像為假體，不含病患資料）。

</details>

## 相容性（CI）

需要 Orca **1.4.248** 以上版本；以 Git URL 安裝需要 **1.4.252** 以上。相容性 CI 會在 Ubuntu、macOS 與 Windows 上全新安裝每個
Orca 版本，再安裝並測試本外掛。結果表（Orca 版本 × 作業系統）只保存在一處，即韓文 README：
[Orca 相容性（CI）](README.md#ci-matrix)。

### 各作業系統的測試

全新安裝實際的 Orca（1.4.258），接著依序進行外掛安裝 → 驗證 → 單元測試 → 掛載所有樣本 → 擷取轉譯結果。

| 環境 | 執行方式 | 結果 |
| --- | --- | --- |
| Ubuntu 22.04 / 24.04 / 26.04 | `bash tools/platform-test/run-docker.sh 22.04 24.04 26.04`（WSL2 或 Linux 上的 Docker，Xvfb） | 9/9 · 9/9 · 9/9（26.04.1，Orca 1.4.277） |
| macOS 15 (arm64) | GitHub Actions `platform-macos` 工作流程（`gh workflow run platform-macos --ref ci/macos-orca`） | 12/12 |
| Windows 11 | `node tools/verify.mjs --round <n>`（已安裝的 Orca 應用程式） | 10/10 |

證據：`docs/evidence/platforms/`（summary.md、contact-sheet.png、截圖、記錄）

## 開發

```sh
npm ci
npm run vendor                 # 將第三方函式庫打包到 plugin/vendor
node tools/build-rust.mjs      # rust/fpcore → plugin/vendor/fpcore 與 largefile-plugin/vendor/fpcore（需要 rustup）
node tools/rust-parity.mjs     # 檢查 Rust 核心程式與其 TypeScript 備援的輸出是否一致
orca plugin dev load plugin --approve <fingerprint>
npm run typecheck
node tools/harness/run.mjs --only docx,pdf --profiles desktop-dark,mobile-light
node tools/verify.mjs --round <n> && node tools/build-docs.mjs
node tools/check-readmes.mjs   # 檢查全部 11 種語言 README 的語言列、連結與格式表
```

### 存放庫結構

```text
plugin/            發佈的外掛（orca-plugin.json、editor/、panel/、vendor/）
rust/              Rust 運算核心 fpcore（由 tools/build-rust.mjs 建置為 WebAssembly）
largefile-plugin/  Large File 擴充原始碼（MIT，獨立外掛）
dwg-plugin/        File Preview DWG 原始碼（GPL-3.0-or-later，獨立外掛）
installer/         Windows · macOS · Linux 安裝指令碼
samples/           測試樣本與樣本畫廊（tools/make-samples.py 等）
tools/harness/     具備類 Orca CSP 與模擬主機的瀏覽器測試工具（Playwright）
tools/verify.mjs   驗證回合執行器（tsc、validate、單元測試、4 種測試設定檔、模糊測試、Orca 應用程式截圖）
docs/              開發與驗證文件（README.md、index.html、evidence/、release-notes/、rust-core.md）
```

驗證紀錄與截圖：[docs/README.md](docs/README.md) · [docs/index.html](docs/index.html)。變更紀錄：[CHANGELOG.md](CHANGELOG.md)。

## 授權

本專案採用 MIT 授權（[LICENSE](LICENSE)）。隨附的函式庫各自沿用其授權：
[plugin/THIRD_PARTY_NOTICES.md](plugin/THIRD_PARTY_NOTICES.md)。
用於 `.dwg` 與 `.dwt` 的 **File Preview DWG** 是採用 GPL-3.0-or-later 的獨立外掛，不屬於本 MIT 外掛。
Large File 擴充是獨立的 MIT 外掛。
