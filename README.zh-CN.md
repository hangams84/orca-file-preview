[한국어](README.md) · [English](README.en.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [Deutsch](README.de.md) · [Français](README.fr.md) · [Español](README.es.md) · [Português (Brasil)](README.pt-BR.md) · [Русский](README.ru.md) · [Türkçe](README.tr.md)

# File Preview for Orca

[![release](https://img.shields.io/github/v/release/hangams84/orca-file-preview)](https://github.com/hangams84/orca-file-preview/releases)
[![orca-compat](https://github.com/hangams84/orca-file-preview/actions/workflows/orca-compat.yml/badge.svg)](https://github.com/hangams84/orca-file-preview/actions/workflows/orca-compat.yml)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

一款 [Orca](https://github.com/stablyai/orca) 插件，以**只读方式预览** Office、韩文（Hangul）文档、PDF、图片、3D、CAD、
电子设计、机器人、仿真、化学、医学影像和 AI 模型文件。可在 Orca 桌面版（Windows · macOS · Linux）以及浏览器/移动客户端中运行。

- **最新版本 v1.0.2** · 需要 Orca **1.4.248** 或更高版本（通过 Git URL 安装需要 **1.4.252** 或更高版本）
- **沙盒、只读、无网络**：仅以 `sandboxed-ui` 方式运行，不申请额外权限，不访问网络，也不会修改您的文件。
- **Rust 计算核心**：解压、图像转换和点云处理在编译为 WebAssembly 的 Rust 模块（`fpcore.wasm`）中运行（[Rust 核心](#rust-核心)）。

<a href="samples/README.md"><img src="samples/gallery/sample-shapes.pptx.jpg" width="24%" alt="PowerPoint"> <img src="samples/gallery/sample-arm.urdf.jpg" width="24%" alt="URDF 机器人"> <img src="samples/gallery/chem__protein.pdb.jpg" width="24%" alt="蛋白质（PDB）"> <img src="samples/gallery/ros-playing.jpg" width="24%" alt="ROS 日志"></a>

各格式的截图见[样例画廊](samples/README.md)。

## 快速开始

需要 Orca **1.4.252** 或更高版本：

1. 打开 **设置** → **插件**。
2. 选择 **添加插件** → **从 Git URL…**。
3. 在 **仓库 URL** 中粘贴 `https://github.com/hangams84/orca-file-preview.git`，然后点击 **继续** → **安装**。
4. 确认 Orca 显示的访问权限（仅沙盒界面），然后点击 **启用插件**。

命令行：`orca plugin install https://github.com/hangams84/orca-file-preview`

带截图的指南、可执行文件和脚本、更新与卸载：[安装 · 更新 · 卸载](#安装--更新--卸载)

## 支持的格式

| 领域 | 扩展名 | 显示内容 |
| --- | --- | --- |
| 文档 | `.docx` `.doc` `.pptx` `.ppt` `.xlsx` `.xlsm` `.xls` `.ods` `.hwp` `.hwpx` `.pdf` `.html` `.htm` `.xhtml` `.csv` `.tsv` `.txt` `.log` | Word、PowerPoint、Excel、韩文文档和 PDF 按原版式显示；网页阻止脚本；可排序表格；自动识别编码的文本 |
| 图像与图形 | `.gif` `.bmp` `.svg` `.psd` `.psb` `.ai` `.xcf` `.xcf.gz` `.xcf.bz2` `.xcf.xz` `.ora` `.gbr` `.gih` `.pat` `.vbr` `.ggr` `.gpl` `.dds` `.heic` `.heif` `.dng` | Photoshop 与 GIMP 图层合成及图层树、Illustrator 画板、DDS 纹理、HEIC 照片、DNG RAW 显影 |
| 图表 | `.drawio` `.dio` `.vsdx` `.vsdm` `.vstx` `.vssx` | draw.io 与 Visio 页面以 SVG 显示，页面选择、平移缩放、链接 |
| 3D 与 CAD | `.stl` `.obj` `.ply` `.glb` `.gltf` `.3mf` `.off` `.fbx` `.dae` `.step` `.stp` `.stpz` `.iges` `.igs` `.brep` `.dxf` `.dwf` `.dwfx` `.dwg` `.dwt` `.sc` `.solidcraft` `.sldprt` `.sldasm` `.slddrw` `.slddrt` `.prtdot` `.asmdot` `.drwdot` | 可旋转缩放的 3D 模型、带零件列表的 STEP 装配体、分图层的 2D 图纸、SolidWorks 与 SolidCraft 模型（DWG 为独立插件） |
| 电子设计 | `.cir` `.sp` `.spi` `.spice` `.ckt` `.net` `.lib` `.out` `.opj` `.dsn` `.olb` `.brd` `.kicad_sch` `.kicad_pcb` `.kicad_mod` `.kicad_sym` `.kicad_pro` `.kicad_wks` `.edz` `.zw1` `.elk` `.ell` `.elr` `.els` `.ela` `.elp` `.elx` `.zx1` `.ema` `.emp` `.prjpcb` `.schdoc` `.schdot` `.schlib` `.pcbdoc` `.pcblib` `.pcbdot` `.intlib` `.libpkg` `.outjob` `.prjpcbstructure` `.harness` | KiCad 原理图与 PCB、在预览中仿真并显示波形的 SPICE、OrCAD/Allegro 元件与网络、EPLAN 宏与部件列表，Altium 原理图、PCB、库与工程 |
| 机器人与仿真 | `.urdf` `.xacro` `.sdf` `.world` `.usd` `.usda` `.usdc` `.usdz` `.bag` `.mcap` `.db3` `.db3.zstd` `.mcap.zstd` | 带关节滑块的 URDF 机器人、带传感器、灯光和行走角色的 Gazebo 世界、带物理的 Isaac Sim USD 舞台、ROS 日志同步回放 |
| 仿真与动力学 | `.mjcf` `.xml` `.slx` `.mdl` `.adm` `.rdyn` `.ttt` `.ttm` `.wbt` `.proto` | 带关节滑块的 MuJoCo 模型、Simulink 框图、Adams、CoppeliaSim 与 Webots 场景、Protocol Buffers 模式、XML 树 |
| 游戏引擎 | `.unity` `.prefab` `.asset` `.mat` `.anim` `.controller` `.meta` `.unitypackage` `.uasset` `.umap` `.uproject` `.uplugin` | Unity 层级、检查器、3D 布局与动画；Unreal 包摘要、缩略图与 Actor |
| 数据与 AI | `.pt` `.pth` `.ckpt` `.chkpt` `.pt2` `.ptl` `.safetensors` `.onnx` `.tflite` `.gguf` `.keras` `.h5` `.hdf5` `.npy` `.npz` `.pcd` `.las` `.laz` `.vox` `.geojson` `.topojson` `.kml` `.kmz` `.gpx` `.shp` `.dbf` `.gpkg` `.qgs` `.qgz` | 不运行代码的 AI 模型算子图与张量检查器；数组与深度图、点云、体素、带属性表的 GIS 地图 |
| 化学 | `.pdb` `.pdbqt` `.mol2` `.mol` `.sdf` `.smi` `.smiles` | 蛋白质和分子的 3D 显示（球棍、卡通……）、2D 结构图、对接构象、原子/残基/键表格、分子式与分子量 |
| 医学影像 | `.dcm` `.nii` `.nii.gz` `.nrrd` `.nhdr` `.mha` `.mhd` | DICOM 序列、NIfTI、NRRD 与 MetaImage 体数据的三个正交平面与 3D 显示、窗宽/窗位、测量、DICOM 标签表 |
| 3D 打印与 CNC | `.gcode` `.g` `.gco` `.bgcode` `.gcode.3mf` `.nc` `.ngc` `.mpt` `.mpf` `.spf` `.tap` `.cnc` | 按层显示 G 代码刀路，按类型、速度或工具着色，带与代码联动的播放/拖动模拟；已切片 3MF 的各个盘；切片工程；带刀具、循环和加工时间的 CNC 程序（Fanuc/ISO、LinuxCNC、Sinumerik） |
| 通用检查器 | 以上全部格式 · 无法读取的文件 | 格式识别、大小、熵、十六进制转储、字符串 |
| **File Preview 面板** | 以上全部格式 | 右侧边栏面板，用于大文件和工作区以外的文件（[大文件](#大文件)） |

**所有预览通用**：实时跟随 Orca 的深色/浅色主题，韩语/英语界面，Ctrl+滚轮、双指捏合或按钮缩放，在手机屏幕上自适应宽度，
文件变化时自动刷新，文件损坏时显示明确的提示。

**文本格式直接在预览中打开。** Orca 会把 URDF、xacro、KiCad、Altium、draw.io、ASCII DXF、STEP/IGES/BREP、OBJ 及其他文本 3D 格式、分子文件（PDB、MOL2、SMILES……）、MuJoCo、Webots 和 Adams 模型、NRRD 与 MetaImage 头文件，
以及另存为 RTF/HTML 的 `.doc` 和 XML `.xls` 视为文本。插件为这些文件注册了文本编辑器，因此它们默认在预览中打开。
Orca 自身打开的格式除外（[限制](#限制)）。

**G 代码和 CNC 程序**同样是文本，会直接在预览中打开；查看器根据内容把它们与 OBJ 和其他 3D 文本格式区分开。

### 各格式详情

<details><summary><b>文档</b> — Word · PowerPoint · Excel · 韩文文档 · PDF · 网页 · 表格 · 文本</summary>

| 格式 | 扩展名 | 引擎 · 显示内容 |
| --- | --- | --- |
| Word | `.docx` `.doc` | docx-preview · 自研 OLE/CFB 解析器（自动识别另存为 RTF、HTML 或 DOCX 的 `.doc`） |
| PowerPoint | `.pptx` `.ppt` | 自研 OOXML 渲染器 · 自研 PPT 记录解析器 |
| Excel | `.xlsx` `.xlsm` `.xls` `.ods` | SheetJS CE（Web Worker、公式计算回退、虚拟滚动） |
| 韩文文档（Hangul） | `.hwp` `.hwpx` | HWP 5 和 HWPX（OWPML），按 Hangul 保存时的分行排版显示。分发用文档、加密文档和 HWP 3 会显示提示信息 |
| PDF | `.pdf` | pdf.js（延迟渲染、韩文 CMap、密码输入） |
| 网页 | `.html` `.htm` `.xhtml` | DOMPurify + 沙盒 iframe（不执行脚本） |
| 表格 | `.csv` `.tsv` | 自研 RFC 4180 解析器（编码与分隔符检测、排序、筛选） |
| 文本 | `.txt` `.log` | 编码检测（UTF-8/16、EUC-KR 等）、行号、自动换行 |

</details>

<details><summary><b>图像与图形</b> — 图片 · Photoshop · Illustrator · GIMP · 纹理 · 照片 · RAW</summary>

| 格式 | 扩展名 | 引擎 · 显示内容 |
| --- | --- | --- |
| 图片 | `.gif` `.bmp` `.svg` | 浏览器解码器（阻止 SVG 脚本、可选择背景） |
| Photoshop · Illustrator | `.psd` `.psb` `.ai` | ag-psd + 自有合成：合成图像、图层树（组、蒙版、剪贴、混合模式，切换可见性时重新合成）、文字图层内容、颜色模式（RGB、CMYK、Lab、灰度、索引）、位深、分辨率、ICC 名称。AI：PDF 兼容文件用 pdf.js 绘制画板，PostScript AI 显示内嵌预览，XMP（字体、色板）。Orca 以文本形式传入的 AI 文件显示保留下来的信息，并可重新打开原始文件 |
| GIMP · OpenRaster | `.xcf` `.xcf.gz` `.xcf.bz2` `.xcf.xz` `.ora` `.gbr` `.gih` `.pat` `.vbr` `.ggr` `.gpl` | 自有 XCF 读取器（所有版本，RLE/zlib，8–32 位与浮点，索引、灰度）：图层合成（GIMP 图层模式、蒙版、组）、可切换可见性的图层树、信息。压缩 XCF（自有 gzip/bzip2/xz 解压），ORA 图层栈。画笔（GBR、GIH、VBR）、图案（PAT）、渐变（GGR）与调色板（GPL）的绘制和表格 |
| 纹理 · 照片 · RAW | `.dds` `.heic` `.heif` `.dng` | DDS：BC1–BC7（BC6H HDR 色调映射）、未压缩与浮点格式、Mipmap、立方体贴图、数组、体积、通道视图。HEIC/HEIF：浏览器解码器或 libheif（WebAssembly，LGPL，可替换的独立文件）：网格、旋转、Alpha、辅助图像、深度图、EXIF。DNG：内嵌预览与 RAW 显影（未压缩、无损 JPEG、deflate；线性化、白平衡、颜色矩阵、去马赛克）、EXIF |

</details>

<details><summary><b>图表</b> — draw.io · Visio</summary>

| 格式 | 扩展名 | 引擎 · 显示内容 |
| --- | --- | --- |
| 图表 | `.drawio` `.dio` `.vsdx` `.vsdm` `.vstx` `.vssx` | 自研 SVG 渲染器：draw.io（压缩及多页文件、内置图形、连接线、样式，HTML 标签经 DOMPurify 清理），Visio（主控形状与样式表继承、全部 Geometry 行、组合、连接线、文本格式、填充图案、渐变、主题、EMF/WMF 图片、背景页）。页面选择、平移、缩放、适应窗口、深色画布、链接 |

</details>

<details><summary><b>3D 与 CAD</b> — 3D 模型 · STEP/IGES · DXF/DWF · DWG · SolidCraft · SolidWorks</summary>

| 格式 | 扩展名 | 引擎 · 显示内容 |
| --- | --- | --- |
| 3D 模型 | `.stl` `.obj` `.ply` `.glb` `.gltf` `.3mf` `.off` `.fbx` `.dae` | three.js（WebGL、旋转、缩放、平移、触控、Draco 与 meshopt、在 Web Worker 中解析）。OBJ 的 `.mtl` 与纹理、glTF 的外部 `.bin` 与图片、DAE/FBX/3MF 纹理从关联文件（📁 或拖放）读取 |
| CAD（B-rep） | `.step` `.stp` `.stpz` `.iges` `.igs` `.brep` | OpenCascade（occt-import-js、WebAssembly、Web Worker）：装配体、零件列表、颜色、可选网格化质量。`.stpz` 即 gzip 压缩的 STEP |
| 2D CAD 图纸 | `.dxf` `.dwf` `.dwfx` | 自研 Canvas 2D 渲染器：DXF（ASCII 与二进制、R12–2018+、块、标注、图案填充、MTEXT、韩文），DWF（W2D 流、图纸、缩略图回退），DWFx（XPS 页面、嵌入字体）。图层列表、模型/布局（视口）/图纸选择、浅色/深色背景、信息栏。DXF 外部参照（xref）和 IMAGE 从关联文件读取（xref 图层显示为 `XREF\|图层`） |
| AutoCAD 图纸（独立插件） | `.dwg` `.dwt` | **File Preview DWG** —— [独立仓库](https://github.com/hangams84/orca-file-preview-dwg)，GPL-3.0-or-later，需单独安装（Git URL `https://github.com/hangams84/orca-file-preview-dwg.git`，源码见 [dwg-plugin/](dwg-plugin/README.md)）。LibreDWG（WebAssembly、Web Worker）+ Canvas：模型/布局、图层、块、韩文文字、标注、图案填充 |
| SolidCraft 设计 | `.sc` `.solidcraft` | 自研读取器：`.sc` 包（ZIP）和 JSON 设计的特征时间线、草图（SVG）、参数；3D 模型来自保存的显示网格，或在此直接由精确 B-rep（平面、圆柱、圆锥、球、圆环、NURBS）三角化，含实体颜色。未保存模型的设计只显示时间线，并说明需在 SolidCraft 中重建 |
| SolidWorks | `.sldprt` `.sldasm` `.slddrw` `.slddrt` `.prtdot` `.asmdot` `.drwdot` | 自研容器读取器（2014 及更早的 OLE/CFB、2015 及以后的格式）：保存的预览图、零件的显示网格（3D）、**装配体 3D**（保存的位置 + 网格，若无则使用通过 📁 提供的零件文件）、属性、配置、参考文件、特征名称、保存记录 |

</details>

<details><summary><b>电子设计</b> — SPICE · OrCAD · Allegro · KiCad · EPLAN · Altium</summary>

| 格式 | 扩展名 | 引擎 · 显示内容 |
| --- | --- | --- |
| SPICE · OrCAD PSpice 电路 | `.cir` `.sp` `.spi` `.spice` `.ckt` `.net` `.lib` `.out` | 自研网表读取器 + ngspice 46（WebAssembly，PSpice 兼容模式）在预览中仿真：瞬态、AC（dB/相位）、DC、工作点波形，`.STEP PARAM/TEMP` 扫描，ngspice `.control` 脚本，引用的库通过 📁 或拖放提供。元件、节点、模型、子电路表，源码高亮。也读取模型库（`.lib`）和 PSpice 输出（`.out`）；其他工具的同后缀文件以文本显示 |
| OrCAD Capture · Allegro PCB | `.opj` `.dsn` `.olb` `.brd` | 自研读取器：项目（`.opj`）结构树与设置；Capture 设计与库（`.dsn` `.olb`，CFB）的原理图、页面、放置的元件、封装（封装形式、引脚）、符号、字符串；Allegro / OrCAD PCB 板（`.brd`，16.x–19.0）的版本、单位、元件布局图、网络、封装、焊盘栈。不绘制原理图连线、板框和走线。Specctra `.dsn` 与 Eagle `.brd` 会注明其格式 |
| KiCad | `.kicad_sch` `.kicad_pcb` `.kicad_mod` `.kicad_sym` `.kicad_pro` `.kicad_wks` | 自研 S-expression 解析器 + SVG 渲染器（KiCad 6–10，KiCad 笔画字体 newstroke）：原理图、PCB（图层显示/隐藏、正反面翻转）、封装、符号库、项目摘要，焊盘、引脚与网络信息提示。提供项目文件夹后可浏览层次图纸并显示自定义图框 |
| EPLAN Electric P8 | `.edz` `.zw1` `.elk` `.ell` `.elr` `.els` `.ela` `.elp` `.elx` `.zx1` `.ema` `.emp` | 自研 7z（LZMA/LZMA2）与 ZIP 读取器：EDZ 部件数据、图片与 PDF 文档，**宏图形**（PXF：直线、圆弧、曲线、文字，按宏变量分别显示），项目备份中的属性、页描述、**部件列表**、图片与目录树，链接文件 + 📁 项目文件夹（`.edb`） |
| Altium Designer 原理图 | `.schdoc` `.schdot` `.schlib` | 自研记录读取器（二进制与 ASCII 保存格式）+ SVG 渲染器：带边框和标题栏的图纸、导线、总线、网络标签、电源端口、端口、图纸符号、各部件与显示模式下的元件、引脚、参数、注释和嵌入图片。点击元件打开检查器；元件（BOM）表与网络表。库：符号列表、部件与显示模式切换、引脚表。提供工程文件夹后，图纸符号可打开子图纸 |
| Altium Designer PCB · 库 | `.pcbdoc` `.pcblib` `.pcbdot` `.intlib` | 自研读取器：带图层列表与开关、正反面翻转的 2D 电路板 — 走线、圆弧、焊盘（圆形、矩形、八边形、圆角、槽孔）、过孔、填充、灌铜区域、文字、板框与挖空。点击元件、焊盘或走线查看详情并高亮网络；元件表与网络表。封装库及焊盘表。集成库：符号、参数和关联封装 |
| Altium Designer 工程 | `.prjpcb` `.libpkg` `.outjob` `.prjpcbstructure` `.harness` | 工程概览：按类型分组的文档、参数、变体、输出组、层次结构（来自 `.PrjPcbStructure` 或图纸）；通过 📁 提供文件夹后可在预览中打开文档。输出任务、结构缓存和线束定义以表格显示 |

</details>

<details><summary><b>机器人与仿真</b> — URDF/xacro · Gazebo SDFormat · OpenUSD · ROS 日志</summary>

| 格式 | 扩展名 | 引擎 · 显示内容 |
| --- | --- | --- |
| 机器人描述（ROS） | `.urdf` `.xacro` | 自研 XML 读取器 + xacro 处理器（遵循 ROS 2 xacro 2.x 规则，不使用 eval 的安全表达式求值器）+ three.js：运动学树、基本几何体、原点与材质、全部 6 种关节、限位、mimic、关节滑块，可切换外观/碰撞/坐标系/关节轴显示。也可打开 `.urdf.xacro`。网格和 `xacro:include` 文件从关联文件读取 |
| Gazebo 世界与模型（SDFormat） | `.sdf` `.world` | 自研 SDFormat 1.4–1.11 读取器 + 机器人场景（three.js）：含多个模型的世界、`<include>`（含 merge）、嵌套模型、坐标系、`relative_to` 与 `placement_frame`、基本形状（含圆锥）、网格、折线、高度图与道路、材质（PBR 金属与高光工作流、Gazebo/* 材质）、全部 9 种关节（含 ball、universal、screw、gearbox）。按类型绘制的**传感器**（相机、深度、RGB-D、热成像、分割与逻辑相机的视锥，带垂直层的激光雷达扇面，声呐锥，IMU、GNSS、高度计、磁力计、力/力矩与接触标记）及传感器表（类型、频率、话题、噪声、连杆）；**灯光**（平行光射线、聚光灯锥、点光源范围）及灯光表；世界设置（物理配置、重力、磁场、大气、风、场景、大地原点，以 GUI 相机作为初始视角）；沿脚本轨迹行走的**角色（actor）**（播放、时间滑块）；群体（grid、random、uniform、linear；1,000 个副本仍可流畅操作）；保存的 `<state>` 位姿；惯性显示开关（质心 + 等效长方体）；插件参数树；识别 Gazebo Classic 与 Gazebo Sim；与 3D 选择联动的可搜索内容树；未绘制元素的计数。化学 SD 文件通过[领域菜单](#领域菜单)打开，二进制 `.sdf` 显示文件信息 |
| OpenUSD（Isaac Sim） | `.usd` `.usda` `.usdc` `.usdz` | three.js USD 加载器（含二进制 USDC）+ 自有 USDA 解析器与舞台合成（子层、引用、载荷、变体）：3D 视图（upAxis、metersPerUnit）、可搜索的 prim 树、物理（关节体、刚体、碰撞体、关节限位、驱动、PhysX）、舞台元数据；外部层和纹理通过 📁 提供 |
| ROS 日志 (rosbag) | `.bag` `.mcap` `.db3` `.db3.zstd` `.mcap.zstd` | 自有读取器：ROS 1 bag（未压缩、bz2、lz4 块）、MCAP（lz4、zstd 块；ros1、CDR、JSON、Protobuf 消息）、ROS 2 rosbag2 SQLite（未存储定义的 Iron 之前的 bag 使用内置消息定义解码）。按消息类型的面板：数值字段时间序列图表、图像·压缩图像·深度图回放（H.264 通过 WebCodecs）、LaserScan、PointCloud2 三维、路径与里程计轨迹、OccupancyGrid 地图、tf 树、日志与消息表格。一条时间轴上的**同步回放**（播放、单步、倍速、拖动；点击图表或表格行即跳转）。File Preview 面板按范围读取，可打开数 GB 的 bag。消息定义可读取 `.msg` 形式与 ROS 2 IDL；整个文件经 zstd 压缩的 `.db3.zstd` `.mcap.zstd` 在内存中解压后打开（最多 2 GiB）。数 GB 的 bag 可由 [Large File 扩展](https://github.com/hangams84/orca-file-preview-largefile-extention) 生成 45 MB 以内的摘要 MCAP（全程概览、时间段、话题选择、合并 rosbag2 分割文件夹）并在此预览中打开 |

</details>

<details><summary><b>仿真与动力学</b> — MuJoCo · Simulink · Adams · RecurDyn · CoppeliaSim · Webots · Protocol Buffers · XML</summary>

| 格式 | 扩展名 | 引擎 · 显示内容 |
| --- | --- | --- |
| MuJoCo（MJCF） | `.mjcf` `.xml` | 自研 MJCF 读取器 + 机器人场景（three.js）：body 树、默认值与类（`<default>`）、全部 geom 类型、`<include>`、通过 📁 提供的网格与纹理、关节滑块、关键帧，执行器、传感器、肌腱、等式约束与接触表格。不进行仿真 |
| MATLAB Simulink | `.slx` `.mdl` | 自研读取器（SLX 包、文本 MDL）：SVG 框图、带面包屑导航的子系统浏览、模块检查器（参数）、求解器设置、缩略图。Stateflow 图只列出，不绘制。模型中的任何内容都不会运行 |
| Adams | `.adm` | 自研 Adams/Solver 数据集读取器：部件、marker、关节、运动与力，GRAPHICS 形状的 3D 显示，关节滑块与表格。不对表达式（`FUNCTION=`）求值。Adams View 二进制文件（File Preview 面板中的 `.bin`）只显示文件信息 |
| RecurDyn | `.rdyn` | 只显示文件信息（容器、版本字符串、内嵌图片）：其文件结构未公开 |
| CoppeliaSim | `.ttt` `.ttm` | 自研读取器：头部信息、对象树、缩略图、可恢复的形状网格。关节显示为固定坐标系 |
| Webots | `.wbt` `.proto` | 自研读取器 + 机器人场景：场景树、带限位的关节、设备（相机、激光雷达、传感器）、DEF/USE、通过 📁 展开的本地 PROTO，缺失或网络上的 PROTO 显示为带标签的占位方框。不运行 PROTO 模板代码 |
| Protocol Buffers · XML | `.proto` `.xml` | Protocol Buffers 模式树（package、message、字段、oneof、enum、service）；可搜索的通用 XML 元素树。使用相同后缀的其他格式：[领域菜单](#领域菜单) |

</details>

<details><summary><b>游戏引擎</b> — Unity · Unreal Engine</summary>

| 格式 | 扩展名 | 引擎 · 显示内容 |
| --- | --- | --- |
| Unity | `.unity` `.prefab` `.asset` `.mat` `.anim` `.controller` `.meta` `.unitypackage` | 自有 Unity YAML 读取器：层级与检查器、变换的 3D 布局（内置基本体、材质颜色、预制件实例）、材质、动画曲线图、状态机图、`.meta` 导入设置、二进制 SerializedFile 头/类型/对象、包文件树及预览图，包内资源可直接打开；FBX、OBJ、DAE、glTF 模型文件中的真实网格（📁 或包内；按 `.meta` 的 fileID 选择子网格） |
| Unreal Engine | `.uasset` `.umap` `.uproject` `.uplugin` | 自有包读取器（UE4、UE5 编辑器保存的文件）：包摘要、缩略图、名称/导入/导出表、关卡中的 Actor、软引用、资产注册表；项目/插件描述（模块、插件）。已烘焙的包和 IoStore 仅给出提示 |

</details>

<details><summary><b>数据与 AI</b> — AI 模型 · NumPy · 点云 · 体素 · 地图/GIS</summary>

| 格式 | 扩展名 | 引擎 · 显示内容 |
| --- | --- | --- |
| AI 模型（PyTorch） | `.pt` `.pth` `.ckpt` `.chkpt` `.pt2` `.ptl` `.safetensors` | 自研 pickle 解释器，**绝不执行代码**：state_dict、完整保存的模块、TorchScript、torch.export、Lightning 检查点、旧版 pickle 以及 safetensors。七种视图（**算子图**、模块树、层表、参数图、推断的架构图、**张量检查器**、检查点信息），可导出 SVG/PNG/JSON/Markdown。File Preview 面板按字节范围分段读取，可打开数 GB 的文件，也能打开根据内容识别出的 bin、pkl 文件 |
| AI 模型（ONNX、TFLite、GGUF、Keras、NumPy） | `.onnx` `.tflite` `.gguf` `.keras` `.h5` `.hdf5` `.npy` `.npz` | 以相同的视图显示：ONNX、TFLite、Keras 的算子图，GGUF 元数据与量化张量（Q4_K 等）的数值，HDF5 与 NumPy 数组。ONNX 外部数据通过 📁 文件夹关联 |
| NumPy 数据视图 | `.npy` `.npz` | 深度图和二维数组显示为色图图像（数值范围、0/NaN 视为无效、悬停读数）；RGB(A) 图像；N×3+ 点云；D×H×W 体素及剖切滑块和切片（与张量视图并列） |
| 点云 | `.pcd` `.las` `.laz`（含仅有点的 `.ply`） | 自有 PCD（ascii、binary、binary_compressed）与 LAS 1.0–1.4 读取器 + laz-perf（WebAssembly）：按 RGB、高程、强度、ASPRS 分类、回波序号、GPS 时间或附加字段着色；点大小；文件头、VLR、坐标系与字段统计；大点云均匀抽样显示 |
| 体素 | `.vox` | MagicaVoxel：只绘制可见面的体素网格；调色板、场景放置、材质与图层 |
| 地图 · GIS 数据 | `.geojson` `.topojson` `.kml` `.kmz` `.gpx` `.shp` `.dbf` `.gpkg` `.qgs` `.qgz` | 自有读取器 + proj4（坐标系）+ sql.js（GeoPackage）：分图层矢量地图（平移/缩放、经纬网、比例尺）、点击显示属性弹窗、可排序筛选的属性表、GPX 高程剖面、韩国坐标系（EPSG:5186 等）、CP949 属性、QGIS 工程的图层与样式。Shapefile 附属文件和 QGIS 数据通过 📁 提供。无底图（无网络） |

</details>

<details><summary><b>化学</b> — PDB/PDBQT · MOL2 · MDL molfile/SD · SMILES</summary>

| 格式 | 扩展名 | 引擎 · 显示内容 |
| --- | --- | --- |
| PDB · PDBQT | `.pdb` `.pdbqt` | 自研读取器：模型、链、HELIX/SHEET 二级结构、由 CONECT 记录或原子间距确定的化学键、B 因子。PDBQT：部分电荷、AutoDock 原子类型、扭转树、带结合亲和力的 Vina 构象。Microsoft 二进制调试符号 `.pdb` 文件显示文件信息 |
| MOL2 | `.mol2` | 含多个分子的 Tripos MOL2：原子类型、部分电荷、键级、残基 |
| MDL molfile · SD 文件 | `.mol` `.sdf` | V2000 与 V3000 molfile、带数据项的 SD 文件（记录表）。`.sdf` 与 Gazebo SDFormat 通过[领域菜单](#领域菜单)区分 |
| SMILES | `.smi` `.smiles` | 自研 SMILES 解析器，带 2D 结构布局（自动生成坐标） |

**视图**：3D（球棍、棍状、空间填充、线框、卡通；按元素、链、残基、二级结构、B 因子、电荷或扭转分支着色；悬停或点击原子查看详情；
距离测量）、2D SVG 结构图、可排序表格（记录/构象、原子、残基、链、键、属性）、信息（Hill 分子式、分子量、计数、电荷）。

</details>

<details><summary><b>医学影像</b> — DICOM · NIfTI · NRRD · MetaImage</summary>

| 格式 | 扩展名 | 引擎 · 显示内容 |
| --- | --- | --- |
| DICOM | `.dcm` | 自研读取器：显式与隐式 VR、大端序、deflate 压缩、序列、私有标签、字符集（含韩文）、多帧与增强型对象。可解码的传输语法：未压缩（LE、BE）、deflate、RLE 无损、JPEG 基线、JPEG 无损（JPEG 2000、JPEG-LS、HTJ2K 和 MPEG 显示头部信息与提示）。从 📁 文件夹按切片位置顺序组装序列（序列选择器），DICOMDIR 树。File Preview 面板还能打开 `DICOMDIR` 和无扩展名的 DICOM 文件 |
| NIfTI · ANALYZE | `.nii` `.nii.gz` | NIfTI-1/2、全部数据类型、sform/qform 方向、4D/5D。File Preview 面板还能打开 `.hdr`/`.img` 文件对（NIfTI、ANALYZE 7.5） |
| NRRD | `.nrrd` `.nhdr` | 内嵌与分离的数据（`.nhdr` + 通过 📁 提供的数据文件）；raw、gzip、bzip2、ascii、hex 编码 |
| MetaImage | `.mha` `.mhd` | 单文件 `.mha`；`.mhd` + 其 `.raw`/`.zraw` 数据文件（通过 📁） |

**视图**：三个正交平面、单一平面或带 3D 的 2×2 布局（切片或可旋转的 MIP）；联动十字线；带预设的窗宽/窗位
（文件内设定、CT 脑、腹部、肺、骨、纵隔、自动、全范围）；色图；缩放与平移；指针处的数值及 LPS/RAS 毫米坐标；方位字母；时间滑块；
距离测量；信息（尺寸、间距、方向、直方图）；可搜索的标签表（含 2,434 个标签的字典）。示例均为合成体模，不含患者数据。

</details>

<details><summary><b>3D 打印与 CNC</b> — G 代码 · 二进制 G 代码 · 已切片 3MF · CNC 程序</summary>

| 格式 | 扩展名 | 引擎 · 显示内容 |
| --- | --- | --- |
| G 代码（3D 打印机） | `.gcode` `.g` `.gco` | 自研解释器：G0/G1、G2/G3 圆弧（I/J 与 R）、绝对与相对的位置和挤出（G90/G91、M82/M83、G92）、英寸/毫米、固件回抽（G10/G11）、换工具。层来自切片软件注释或 Z，类型来自切片软件注释（PrusaSlicer、Cura、Simplify3D、Bambu Studio/OrcaSlicer 风格）。按类型、速度、层高、线宽、挤出机、风扇、温度或层着色；显示/隐藏空驶；层范围滑块；与代码列表双向联动的播放/拖动模拟（点击行或刀路）；内嵌缩略图（PNG、JPG、QOI）、切片设置和统计 |
| 二进制 G 代码 | `.bgcode` | 二进制 G 代码格式的自研读取器：heatshrink 与 MeatPack 解码、CRC 校验、元数据和缩略图；按 G 代码绘制 |
| 已切片 3MF | `.gcode.3mf` | 每个盘的 G 代码（`Metadata/plate_N.gcode`），带盘选择、盘图片以及切片信息中的耗材颜色 |
| CNC 程序 | `.nc` `.ngc` `.mpt` `.mpf` `.spf` `.tap` `.cnc` | 自动识别方言的自研解释器：Fanuc/ISO（O 号、M98/M99 子程序、带 IF/GOTO/WHILE 的宏变量、展开固定循环 G73/G81–G89、车床程序）、LinuxCNC（o-word 子程序与循环、编号和命名参数、表达式）、Sinumerik（R 参数、DEF 变量、IF/FOR/WHILE/REPEAT、CR= 圆弧、TRANS/ROT 框架、展开 CYCLE81–89，其他循环显示为标记）。快移与切削分色显示，G17/G18/G19 平面圆弧，工件坐标系，英寸/毫米，每把刀一种颜色的刀具列表，加工范围，循环时间，高亮代码列表，进度滑块，并对每个未绘制的字给出警告。属于 NetCDF 数据的 `.nc` 文件显示其维度、变量和属性 |

**切片工程**（Bambu Studio、OrcaSlicer、PrusaSlicer 的 `.3mf`，见 3D 与 CAD 行）：带热床的盘（盘选择、全部盘），对象及其零件、修改器、负零件和支撑阻断器，挤出机分配与涂色（每个三角形占比最大的耗材），耗材，打印设置摘要和盘缩略图。3MF 生产扩展文件（`3D/Objects/*.model` 中的组件）会被组装。`.mpt` 没有统一的文档化归属：按 ISO G 代码程序读取，方言由内容判断。CNC 循环时间假定快移速度为 5,000 mm/min。

</details>

### 领域菜单

当多个领域使用相同后缀时，预览会打开内容所对应的领域，并在工具栏的 **Field**（领域）下拉框中提供其他领域。您的选择会按文件记住。

- `.sdf`：机器人 · Gazebo SDFormat / 化学 · MDL SD 文件
- `.xml`：MuJoCo MJCF / URDF / Gazebo SDFormat / XML 树
- `.proto`：Webots PROTO / Protocol Buffers 模式
- `.mdl`：Simulink 模型 / 其他（Source 引擎模型等：文件信息）
- `.bin`（File Preview 面板）：AI 模型权重 / Adams View 二进制文件

## 大文件

Orca 最多只把文件的 **50 MB** 交给插件编辑器（图片和 PDF 除外；插件无法更改，见
[stablyai/orca#46775](https://github.com/stablyai/orca/issues/46775)）。更大的文件请在 File Preview 面板中打开，或使用独立的
Large File 扩展。

| 打开位置 | 大小 | 方式 |
| --- | --- | --- |
| Orca 编辑器标签页 | 最大 50 MB | 直接打开文件 |
| **File Preview 面板**（右侧边栏） | 最大 1 GB · 按范围读取的格式（ROS bag、AI 模型）不限大小 | 使用相同的渲染器，只读取需要的字节范围 |
| [Large File 扩展](https://github.com/hangams84/orca-file-preview-largefile-extention)（独立插件） | 数 GB | 生成最大 45 MB 的预览文件（摘要 MCAP、简化的 3D 等）并打开 |

G 代码和 CNC 程序在 File Preview 面板中可打开任意大小：按范围读取文件，合并连续的短移动，代码列表保留前 50,000 行和后 20,000 行。

STEP 文件也可以用 gzip 压缩后以 `.stpz` 打开（STEP 通常可缩小到 1/5–1/8）：`gzip -c model.step > model.stpz`。

### File Preview 面板

在右侧边栏打开 **File Preview** 面板，通过“Open file…”“Open folder…”或拖放打开文件：文件使用相同的渲染器显示，不受 Orca
编辑器 50 MB 上限的限制（仅受渲染器自身限制，最大 1 GB），工作区以外的文件也能打开。一起打开的文件会用作关联文件。面板不需要
额外权限。

## 关联文件（📁 或拖放）

Orca 只把您打开的那一个文件交给编辑器。点击工具栏中的 📁 按钮选择文件夹（按住 Shift 可改为选择文件），或把文件拖放到
预览上，插件就会在沙盒框架内一并读取这些文件：

| 预览 | 提供文件夹或文件后增加的内容 |
| --- | --- |
| 机器人（URDF/xacro） | 网格（STL、带纹理的 DAE、带 `.mtl` 的 OBJ、glTF）替换占位符，关节姿态保持不变；解析 `xacro:include`（`$(find pkg)`、相对路径、嵌套）。SDF：`<include>` 模型（`model://`、相对路径、`model.config`）和高度图图像。Fuel 等网络地址只列出，不下载 |
| 3D | OBJ 材质与纹理、glTF 外部 `.bin` 与图片、DAE 纹理 |
| CAD 图纸（DXF） | 外部参照（xref）以 `XREF\|图层` 插入，绘制 IMAGE 实体 |
| KiCad | 子图纸导航（按实例显示位号）、`.kicad_pro` → 原理图与 PCB、自定义 `.kicad_wks` |
| Altium | `.PrjPcb` → 原理图、PCB 和库在预览中打开；图纸符号打开子图纸；层次结构来自 `.PrjPcbStructure` |
| SolidWorks | 根据保存的位置显示**装配体 3D**（2015 及以后的文件无需零件文件，2014 的文件使用您提供的零件） |
| EPLAN | 绘制宏（`.ema` `.emp`、`.edz` 中的宏）；`.elk` + `.edb` 文件夹 → 项目属性、页、部件列表 |
| 医学影像 | DICOM 序列文件夹 → 按切片位置堆叠的体数据，带序列选择器（最多 1 GB）；`.mhd`、`.nhdr`、`.hdr` 的数据文件（`.raw` `.zraw` `.img` …） |
| 仿真（MuJoCo · Webots） | MJCF `<include>` 文件、网格（STL、OBJ）与纹理图片；本地 Webots PROTO 文件替换占位方框 |

## 安装 · 更新 · 卸载

### 在 Orca 应用中安装（推荐）

按照[快速开始](#快速开始)的四个步骤操作（Orca **1.4.252** 或更高版本）。带截图的分步指南：
[docs/install-guide/zh-CN.md](docs/install-guide/zh-CN.md)

<!-- install-guide-thumbs -->
<a href="docs/install-guide/zh-CN.md"><img src="docs/install-guide/zh-CN/05-from-git-url.png" width="32%" alt="5"><img src="docs/install-guide/zh-CN/08-install.png" width="32%" alt="8"><img src="docs/install-guide/zh-CN/10-enable.png" width="32%" alt="10"></a>

如需预览 `.dwg` 和 `.dwt`，请用同样的方法安装 `https://github.com/hangams84/orca-file-preview-dwg.git`。

### 通过命令行安装

```sh
# 从 GitHub 安装最新版本（Orca 1.4.252+）。Orca 会输出所请求的权限和批准指纹。
orca plugin install https://github.com/hangams84/orca-file-preview
orca plugin install https://github.com/hangams84/orca-file-preview --approve <fingerprint>
# 指定版本：https://github.com/hangams84/orca-file-preview#v1.0.2

# 或从本地文件夹安装
orca plugin install ./plugin
```

### 可执行文件和脚本

请从 [GitHub Releases](https://github.com/hangams84/orca-file-preview/releases) 下载。电脑上需已安装 Orca 1.4.248 或更高
版本并至少运行过一次，无需管理员权限。所有安装程序都会显示 Orca 请求您批准的权限，并且只在您确认后才批准。

| 操作系统 | 可执行文件 | 脚本（zip 或 tar.gz 包） |
| --- | --- | --- |
| Windows 10/11 | `FilePreviewSetup-<版本>.exe`（菜单：安装 · 更新 · 卸载 · 状态） | `installer\windows\install.cmd` |
| macOS | `File-Preview-Setup-<版本>-macos.zip` → *File Preview Setup.app* | `installer/macos/Install File Preview.command` |
| macOS · Linux | `sh file-preview-setup-<版本>.run [install\|update\|uninstall\|status]` | `sh installer/linux/install.sh`（Linux） |

- 这些可执行文件未经签名。如果 Windows SmartScreen 阻止运行，请选择 *更多信息* → *仍要运行*；在 macOS 上按住 Control 点按 → *打开* 以通过 Gatekeeper。
- Orca 1.4.248–1.4.251 没有 `plugin install`，安装程序会改用 `plugin dev load` 将文件夹注册为开发插件，请勿删除该文件夹。
- Orca 需要 Windows 10 或更高版本，因此安装程序在 Windows 7/8 上会给出明确提示并拒绝安装。

全部选项：[installer/README.md](installer/README.md)

### 更新与卸载

| 安装方式 | 更新 | 卸载 |
| --- | --- | --- |
| Orca 应用 · 命令行（用 `orca plugin list` 查看键） | `orca plugin update <键>` | `orca plugin uninstall <键>` |
| 可执行文件 | `FilePreviewSetup-<版本>.exe` 菜单或 `/update` · `file-preview-setup-<版本>.run update` · macOS 上的 *File Preview Setup.app* | 同上，使用 `/uninstall` · `uninstall` |
| 脚本 | `installer\windows\update.cmd` · macOS `Update File Preview.command` · `sh installer/linux/update.sh` | `uninstall.cmd` · `Uninstall File Preview.command` · `sh installer/linux/uninstall.sh` |

通过 Git URL 安装的插件在更新时会切换到最新的版本标签。可执行文件和脚本会检查本仓库最新的 GitHub 发行版，下载安装包并校验
SHA-256，经您批准后重新安装，并保留上一个版本。`--check`（Windows 为 `-Check`）只检查不安装。

## Rust 核心

File Preview 中计算量大的内核——LZ4、zstd、bzip2、xz 等解压，纹理与图像转换，点云——运行在编译为 WebAssembly 的 Rust 模块
`fpcore.wasm` 中（源码在 `rust/`）。File Preview 与 Large File 扩展共用同一个模块。

- 每个内核都保留 TypeScript 版本作为回退，两者的输出必须完全一致（用 `node tools/rust-parity.mjs` 检查）。
- 内核列表与基准测试：[docs/rust-core.md](docs/rust-core.md)

## 限制

- **50 MB 编辑器上限**：Orca 最多只把文件的 50 MB 交给插件编辑器。更大的文件请在 [File Preview 面板](#file-preview-面板)中打开，
  或使用 Large File 扩展（[大文件](#大文件)）。插件自身最多接受 1 GB。
- **先在“源码”视图中打开的格式**：`.txt` `.csv` `.tsv` `.html` `.htm` 由 Orca 自行打开，因此先显示其“源码”视图。请通过标签页
  右上角的视图切换按钮选择预览。
- **非 UTF-8 文本（EUC-KR 等）**：Orca 按 UTF-8 解码后再交给插件，字符会变成 �。在预览上方提示栏点 **Open the original file…**
  选择同一文件，或在 [File Preview 面板](#file-preview-面板)中打开，即可按原编码显示。
- **CAD 引擎规模**：用 OpenCascade 打开的 STEP 文件，实用上限约为 200 MB。

<details><summary>更多：编码、CAD 实测、各格式不绘制的内容、测试范围</summary>

- **非 UTF-8 文本文件**：Orca 编辑器标签页把前 8 KB 中没有 NUL 字节的文件当作文本，按 UTF-8 解码后再交给插件。
  以 EUC-KR（CP949）、Shift_JIS 等编码保存的 `.txt` `.csv` `.html` `.dxf`（R12）文件，字符在这一步变成 �，插件无法恢复。
  **Save as UTF-8…**（桌面版）可生成 UTF-8 副本（CSV 带 Excel 需要的 BOM，HTML 同时改写 charset 声明；DXF 须保留代码页，不提供）。
  命令行：`iconv -f CP949 -t UTF-8 in.csv > out.csv` · PowerShell 7：`Get-Content in.csv -Encoding 949 | Set-Content out.csv -Encoding utf8BOM`。
- **CAD 引擎规模**：OpenCascade（32 位 WebAssembly，最多 4 GB 内存）。在包含大量零件的合成装配体上实测：
  61 MB 用时 1.5 分钟 · 189 MB 用时 14 分钟 · 343 MB 在 30 分钟内未完成 · 412 MB 内存不足。
- **不绘制的内容**：
  - EPLAN：原理图页（EPLAN 专有的二进制对象存储 `.eod`/`.eox`）和符号库图形。
  - Altium Designer：格式未公开；读取器依据公开的格式说明编写，并用脚本生成的合成样例和 671 个公开文件（零错误）测试。不绘制：3D 实体与 3D 视图、未灌注的多边形轮廓，以及较新记录类型的原理图对象（在提示中计数）。不支持 ASCII 格式的 PCB，网络按图纸分别计算（不跨层次连接）。
  - SolidWorks：不重新绘制精确的 B-rep 几何和工程图视图，而是显示文件中保存的图片。隐藏和压缩的零部件只列出，不绘制。
  - draw.io：未内置的形状库（`mxgraph.aws4.*` 等）显示为标有形状名称的虚线框；远程图片显示为占位符。
  - Visio：不计算公式（使用文件中保存的值）。不支持二进制 `.vsd`（会显示明确提示）。
  - DWF：含有读取器无法处理的绘图命令的图纸，显示包内保存的缩略图并附提示。
  - DWG（独立插件）：3D 实体与面域（ACIS）、光栅图像内容、OLE 对象和 xref 不绘制，会在说明中列出。
  - ROS：XCDR2/PL_CDR 编码、IDL 的 union、map 与 `@mutable` 类型、ROS 1 bag v1.2 显示提示信息。图表每个话题最多采样 8,000 个点。
  - Office：PPTX 中的图表和 SmartArt 以及电子表格的单元格样式会简化显示；电子表格只显示前 20,000 行。`.hwp` 中的公式、图表和 OLE
    对象显示为带名称的方框。
  - Gazebo SDFormat：不应用 `<state>` 中的关节角度，不播放角色的骨骼动画（角色只沿轨迹移动），不读取 DEM 高度图。文件中的灯光会被绘制，
    但不照亮 3D 视图。Fuel 及其他网络 URI 上的模型只列出，不下载。
  - 化学：二级结构仅来自 HELIX/SHEET 记录（无 DSSP）。笼状结构的 2D 布局为近似结果。
    超过 150 万个 PDB 原子、50,000 条 SD 记录或 100,000 行 SMILES 时只读取前面部分，预览中会注明。
  - 医学影像：斜向体数据以最接近的正交平面显示。DICOM 序列上限为 1 GB，超过 1 GB 的 `.nii.gz` 文件会被拒绝。
    JPEG 2000、JPEG-LS、HTJ2K 和 MPEG 的 DICOM 只显示头部信息。
  - 仿真与动力学：不对任何模型进行仿真。Simulink 的 Stateflow 图只列出，Webots PROTO 模板不运行，Adams View 二进制文件（`.bin`）和
    RecurDyn（`.rdyn`）只显示文件信息。CoppeliaSim 关节显示为固定坐标系；`.ttt`/`.ttm` 的结构是根据开源库逆向分析得出的，
    尚未用 CoppeliaSim 保存的文件验证。
  - 3D 打印与 CNC：刀具半径补偿（G41/G42）、旋转轴和车床粗加工循环（G70–G76、其他 Sinumerik 循环）不计算，绘制编程路径或标记并给出警告。3MF 的涂色三角形显示占比最大的颜色，而不是其内部的涂色图案。加密的二进制 G 代码不绘制；Heidenhain 程序只绘制直线和圆。
- **测试范围**：移动客户端仅在浏览器测试工具（手机配置、WebKit、旧引擎模式）中测试过，未在真机上测试。
  MuJoCo、Simulink、Adams、RecurDyn、CoppeliaSim 和 Webots 读取器只用脚本生成的合成样本测试过，尚未用这些工具保存的文件测试。
  化学和医学影像样本同样是合成的（医学影像为体模，不含患者数据）。

</details>

## 兼容性（CI）

需要 Orca **1.4.248** 或更高版本；通过 Git URL 安装需要 **1.4.252** 或更高版本。兼容性 CI 会在 Ubuntu、macOS 和 Windows 上全新
安装每个 Orca 版本，再安装并测试本插件。结果表（Orca 版本 × 操作系统）只在一处维护，即韩文 README：
[Orca 兼容性（CI）](README.md#ci-matrix)。

### 各操作系统的测试

全新安装真实的 Orca（1.4.258），然后依次进行插件安装 → 验证 → 单元测试 → 挂载全部样例 → 截取渲染结果。

| 环境 | 运行方式 | 结果 |
| --- | --- | --- |
| Ubuntu 22.04 / 24.04 / 26.04 | `bash tools/platform-test/run-docker.sh 22.04 24.04 26.04`（WSL2 或 Linux 上的 Docker，Xvfb） | 9/9 · 9/9 · 9/9（26.04.1，Orca 1.4.277） |
| macOS 15 (arm64) | GitHub Actions `platform-macos` 工作流（`gh workflow run platform-macos --ref ci/macos-orca`） | 12/12 |
| Windows 11 | `node tools/verify.mjs --round <n>`（已安装的 Orca 应用） | 10/10 |

证据：`docs/evidence/platforms/`（summary.md、contact-sheet.png、截图、日志）

## 开发

```sh
npm ci
npm run vendor                 # 将第三方库打包到 plugin/vendor
node tools/build-rust.mjs      # rust/fpcore → plugin/vendor/fpcore 和 largefile-plugin/vendor/fpcore（需要 rustup）
node tools/rust-parity.mjs     # 检查 Rust 内核与其 TypeScript 回退的输出是否一致
orca plugin dev load plugin --approve <fingerprint>
npm run typecheck
node tools/harness/run.mjs --only docx,pdf --profiles desktop-dark,mobile-light
node tools/verify.mjs --round <n> && node tools/build-docs.mjs
node tools/check-readmes.mjs   # 检查全部 11 种语言 README 的语言栏、链接和格式表
```

### 仓库结构

```text
plugin/            发布的插件（orca-plugin.json、editor/、panel/、vendor/）
rust/              Rust 计算核心 fpcore（由 tools/build-rust.mjs 构建为 WebAssembly）
largefile-plugin/  Large File 扩展源码（MIT，独立插件）
dwg-plugin/        File Preview DWG 源码（GPL-3.0-or-later，独立插件）
installer/         Windows · macOS · Linux 安装脚本
samples/           测试样例与样例画廊（tools/make-samples.py 等）
tools/harness/     带有类 Orca CSP 和模拟宿主的浏览器测试工具（Playwright）
tools/verify.mjs   验证轮次运行器（tsc、validate、单元测试、4 种测试配置、模糊测试、Orca 应用截图）
docs/              开发与验证文档（README.md、index.html、evidence/、release-notes/、rust-core.md）
```

验证记录与截图：[docs/README.md](docs/README.md) · [docs/index.html](docs/index.html)。变更记录：[CHANGELOG.md](CHANGELOG.md)。

## 许可证

本项目采用 MIT 许可证（[LICENSE](LICENSE)）。打包的第三方库遵循各自的许可证：
[plugin/THIRD_PARTY_NOTICES.md](plugin/THIRD_PARTY_NOTICES.md)。
用于 `.dwg` 和 `.dwt` 的 **File Preview DWG** 是采用 GPL-3.0-or-later 的独立插件，不属于本 MIT 插件。
Large File 扩展是独立的 MIT 插件。
