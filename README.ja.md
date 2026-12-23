[한국어](README.md) · [English](README.en.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [Deutsch](README.de.md) · [Français](README.fr.md) · [Español](README.es.md) · [Português (Brasil)](README.pt-BR.md) · [Русский](README.ru.md) · [Türkçe](README.tr.md)

# File Preview for Orca

[![release](https://img.shields.io/github/v/release/hangams84/orca-file-preview)](https://github.com/hangams84/orca-file-preview/releases)
[![orca-compat](https://github.com/hangams84/orca-file-preview/actions/workflows/orca-compat.yml/badge.svg)](https://github.com/hangams84/orca-file-preview/actions/workflows/orca-compat.yml)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Office・ハングル（Hangul）・PDF・画像・3D・CAD・電子設計・ロボット・シミュレーション・化学・医用画像・AI モデルのファイルを**読み取り専用でプレビュー**する
[Orca](https://github.com/stablyai/orca) プラグインです。Orca のデスクトップ版（Windows・macOS・Linux）とブラウザー／モバイルクライアントで動作します。

- **最新リリース v1.0.2** ・ Orca **1.4.248** 以降が必要（Git URL からのインストールには **1.4.252** 以降）
- **サンドボックス・読み取り専用・ネットワークなし**: 実行方式は `sandboxed-ui` のみ。追加の権限は要求せず、ネットワークにもアクセスせず、ファイルを変更することもありません。
- **Rust 演算コア**: 展開、画像変換、点群処理は WebAssembly にコンパイルした Rust モジュール（`fpcore.wasm`）で実行します（[Rust コア](#rust-コア)）。

<a href="samples/README.md"><img src="samples/gallery/sample-shapes.pptx.jpg" width="24%" alt="PowerPoint"> <img src="samples/gallery/sample-arm.urdf.jpg" width="24%" alt="URDF ロボット"> <img src="samples/gallery/chem__protein.pdb.jpg" width="24%" alt="タンパク質（PDB）"> <img src="samples/gallery/ros-playing.jpg" width="24%" alt="ROS ログ"></a>

各形式のスクリーンショットは[サンプルギャラリー](samples/README.md)にあります。

## クイックスタート

Orca **1.4.252** 以降で:

1. **設定** → **プラグイン** を開きます。
2. **プラグインを追加** → **Git URL から…** を選びます。
3. **リポジトリ URL** に `https://github.com/hangams84/orca-file-preview.git` を貼り付け、**続行** → **インストール** をクリックします。
4. Orca が表示する権限（サンドボックス化された UI のみ）を確認し、**プラグインを有効にする** をクリックします。

コマンドライン: `orca plugin install https://github.com/hangams84/orca-file-preview`

スクリーンショット付きガイド、実行ファイルとスクリプト、更新と削除: [インストール・更新・削除](#インストール更新削除)

## 対応形式

| 分野 | 拡張子 | 表示内容 |
| --- | --- | --- |
| 文書 | `.docx` `.doc` `.pptx` `.ppt` `.xlsx` `.xlsm` `.xls` `.ods` `.hwp` `.hwpx` `.pdf` `.html` `.htm` `.xhtml` `.csv` `.tsv` `.txt` `.log` | Word・PowerPoint・Excel・ハングル・PDF を保存時のレイアウトで、スクリプトを止めた Web ページ、並べ替えできる表、文字コード判別付きテキスト |
| 画像・グラフィックス | `.gif` `.bmp` `.svg` `.psd` `.psb` `.ai` `.xcf` `.xcf.gz` `.xcf.bz2` `.xcf.xz` `.ora` `.gbr` `.gih` `.pat` `.vbr` `.ggr` `.gpl` `.dds` `.heic` `.heif` `.dng` | Photoshop・GIMP のレイヤー合成とレイヤーツリー、Illustrator のアートボード、DDS テクスチャ、HEIC 写真、DNG の RAW 現像 |
| ダイアグラム | `.drawio` `.dio` `.vsdx` `.vsdm` `.vstx` `.vssx` | draw.io・Visio のページを SVG で、ページ選択、移動・拡大、リンク |
| 3D・CAD | `.stl` `.obj` `.ply` `.glb` `.gltf` `.3mf` `.off` `.fbx` `.dae` `.step` `.stp` `.stpz` `.iges` `.igs` `.brep` `.dxf` `.dwf` `.dwfx` `.dwg` `.dwt` `.sc` `.solidcraft` `.sldprt` `.sldasm` `.slddrw` `.slddrt` `.prtdot` `.asmdot` `.drwdot` | 回転・拡大できる 3D モデル、部品リスト付き STEP アセンブリ、画層付き 2D 図面、SolidWorks・SolidCraft モデル（DWG は別プラグイン） |
| 電子設計 | `.cir` `.sp` `.spi` `.spice` `.ckt` `.net` `.lib` `.out` `.opj` `.dsn` `.olb` `.brd` `.kicad_sch` `.kicad_pcb` `.kicad_mod` `.kicad_sym` `.kicad_pro` `.kicad_wks` `.edz` `.zw1` `.elk` `.ell` `.elr` `.els` `.ela` `.elp` `.elx` `.zx1` `.ema` `.emp` `.prjpcb` `.schdoc` `.schdot` `.schlib` `.pcbdoc` `.pcblib` `.pcbdot` `.intlib` `.libpkg` `.outjob` `.prjpcbstructure` `.harness` | KiCad の回路図・基板、プレビュー内で SPICE をシミュレーションした波形、OrCAD/Allegro の部品・ネット、EPLAN のマクロと部品リスト、Altium の回路図・基板・ライブラリ・プロジェクト |
| ロボット・シミュレーション | `.urdf` `.xacro` `.sdf` `.world` `.usd` `.usda` `.usdc` `.usdz` `.bag` `.mcap` `.db3` `.db3.zstd` `.mcap.zstd` | ジョイントスライダー付き URDF ロボット、センサー・ライト・歩くアクター付きの Gazebo ワールド、物理付き Isaac Sim USD ステージ、ROS ログの同期再生 |
| シミュレーション・動力学 | `.mjcf` `.xml` `.slx` `.mdl` `.adm` `.rdyn` `.ttt` `.ttm` `.wbt` `.proto` | ジョイントスライダー付き MuJoCo モデル、Simulink のブロック線図、Adams・CoppeliaSim・Webots のシーン、Protocol Buffers のスキーマ、XML ツリー |
| ゲームエンジン | `.unity` `.prefab` `.asset` `.mat` `.anim` `.controller` `.meta` `.unitypackage` `.uasset` `.umap` `.uproject` `.uplugin` | Unity のヒエラルキー・インスペクター・3D 配置・アニメーション、Unreal のパッケージ概要・サムネイル・アクター |
| データ・AI | `.pt` `.pth` `.ckpt` `.chkpt` `.pt2` `.ptl` `.safetensors` `.onnx` `.tflite` `.gguf` `.keras` `.h5` `.hdf5` `.npy` `.npz` `.pcd` `.las` `.laz` `.vox` `.geojson` `.topojson` `.kml` `.kmz` `.gpx` `.shp` `.dbf` `.gpkg` `.qgs` `.qgz` | コードを実行しない AI モデルの計算グラフとテンソルインスペクター、配列・深度マップ、点群、ボクセル、属性表付き GIS 地図 |
| 化学 | `.pdb` `.pdbqt` `.mol2` `.mol` `.sdf` `.smi` `.smiles` | タンパク質・分子の 3D 表示（球棒・リボンなど）、2D 構造式、ドッキングポーズ、原子・残基・結合の表、分子式と分子量 |
| 医用画像 | `.dcm` `.nii` `.nii.gz` `.nrrd` `.nhdr` `.mha` `.mhd` | DICOM シリーズ、NIfTI・NRRD・MetaImage のボリュームを直交 3 断面と 3D で、ウィンドウ／レベル、計測、DICOM タグ表 |
| 3D プリント・CNC | `.gcode` `.g` `.gco` `.bgcode` `.gcode.3mf` `.nc` `.ngc` `.mpt` `.mpf` `.spf` `.tap` `.cnc` | G コードのツールパスをレイヤーごとに種類・速度・ツール別の色で表示、コードと連動する再生/スクラブのシミュレーション; スライス済み 3MF のプレート; スライサーのプロジェクト; ツール・サイクル・加工時間付きの CNC プログラム (Fanuc/ISO、LinuxCNC、Sinumerik) |
| 汎用インスペクター | 上記すべての形式・読み取れないファイル | 形式の識別、サイズ、エントロピー、16 進ダンプ、文字列 |
| **File Preview パネル** | 上記すべての形式 | 大きなファイルやワークスペース外のファイル用の右サイドバーパネル（[大きなファイル](#大きなファイル)） |

**すべてのプレビュー共通**: Orca のダーク／ライトテーマへのリアルタイム追従、韓国語／英語の UI、Ctrl+ホイール・ピンチ・ボタンによる拡大縮小、
スマートフォン画面での幅合わせ、ファイル変更時の自動更新、破損ファイルに対するわかりやすいメッセージ。

**テキスト形式もそのままプレビューで開きます。** URDF・xacro、KiCad、Altium、draw.io、ASCII DXF、STEP・IGES・BREP、OBJ などテキスト形式の 3D ファイル、分子ファイル（PDB・MOL2・SMILES など）、MuJoCo・Webots・Adams のモデル、NRRD・MetaImage のヘッダー、
RTF/HTML として保存された `.doc`、XML 形式の `.xls` は、Orca がテキストとして扱います。プラグインがこれらのファイル用のテキストエディターを
登録しているため、既定でプレビューが開きます。Orca 自身が開く形式は例外です（[制限事項](#制限事項)）。

**G コードと CNC プログラム**もテキストで、そのままプレビューで開きます。OBJ などほかの 3D テキスト形式とは内容で区別します。

### 形式別の詳細

<details><summary><b>文書</b> — Word・PowerPoint・Excel・ハングル・PDF・Web・表・テキスト</summary>

| 形式 | 拡張子 | エンジン・表示内容 |
| --- | --- | --- |
| Word | `.docx` `.doc` | docx-preview・独自の OLE/CFB パーサー（RTF・HTML・DOCX として保存された `.doc` を自動判別） |
| PowerPoint | `.pptx` `.ppt` | 独自の OOXML レンダラー・独自の PPT レコードパーサー |
| Excel | `.xlsx` `.xlsm` `.xls` `.ods` | SheetJS CE（Web Worker、数式計算のフォールバック、仮想スクロール） |
| ハングル文書 | `.hwp` `.hwpx` | HWP 5 と HWPX（OWPML）を、ハングルが保存した行レイアウトどおりに表示。配布用文書・パスワード付き文書・HWP 3 では案内メッセージを表示 |
| PDF | `.pdf` | pdf.js（遅延レンダリング、韓国語 CMap、パスワード入力） |
| Web | `.html` `.htm` `.xhtml` | DOMPurify + サンドボックス化された iframe（スクリプトは実行しません） |
| 表 | `.csv` `.tsv` | 独自の RFC 4180 パーサー（文字コード・区切り文字の判別、並べ替え、フィルター） |
| テキスト | `.txt` `.log` | 文字コード判別（UTF-8/16、EUC-KR など）、行番号、折り返し |

</details>

<details><summary><b>画像・グラフィックス</b> — 画像・Photoshop・Illustrator・GIMP・テクスチャ・写真・RAW</summary>

| 形式 | 拡張子 | エンジン・表示内容 |
| --- | --- | --- |
| 画像 | `.gif` `.bmp` `.svg` | ブラウザーのデコーダー（SVG のスクリプトをブロック、背景を選択可能） |
| Photoshop · Illustrator | `.psd` `.psb` `.ai` | ag-psd + 独自の合成：合成画像、レイヤーツリー（グループ、マスク、クリッピング、描画モード。表示の切り替えで再合成）、テキストレイヤーの内容、カラーモード（RGB・CMYK・Lab・グレースケール・インデックス）、ビット深度、解像度、ICC 名。AI：PDF 互換ファイルはアートボードを pdf.js で描画、PostScript AI は埋め込みプレビュー、XMP（フォント・スウォッチ）。Orca がテキストとして渡した AI は残った情報を表示し、元のファイルを開き直せます |
| GIMP · OpenRaster | `.xcf` `.xcf.gz` `.xcf.bz2` `.xcf.xz` `.ora` `.gbr` `.gih` `.pat` `.vbr` `.ggr` `.gpl` | 独自の XCF リーダー（全バージョン、RLE/zlib、8–32 ビットと浮動小数点、インデックス・グレースケール）：レイヤー合成（GIMP のレイヤーモード、マスク、グループ）、表示を切り替えられるレイヤーツリー、情報。圧縮 XCF（gzip・bzip2・xz を独自に展開）、ORA のレイヤースタック。ブラシ（GBR・GIH・VBR）、パターン（PAT）、グラデーション（GGR）、パレット（GPL）の描画と表 |
| テクスチャ · 写真 · RAW | `.dds` `.heic` `.heif` `.dng` | DDS：BC1–BC7（BC6H は HDR トーンマッピング）、非圧縮・浮動小数点形式、ミップマップ、キューブマップ、配列、ボリューム、チャンネル表示。HEIC/HEIF：ブラウザーのデコーダーまたは libheif（WebAssembly、LGPL、差し替え可能な別ファイル）：グリッド、回転、アルファ、補助画像、深度マップ、EXIF。DNG：埋め込みプレビューと RAW 現像（非圧縮・ロスレス JPEG・deflate、リニアライズ、ホワイトバランス、カラーマトリクス、デモザイク）、EXIF |

</details>

<details><summary><b>ダイアグラム</b> — draw.io・Visio</summary>

| 形式 | 拡張子 | エンジン・表示内容 |
| --- | --- | --- |
| ダイアグラム | `.drawio` `.dio` `.vsdx` `.vsdm` `.vstx` `.vssx` | 独自の SVG レンダラー: draw.io（圧縮・複数ページ、標準図形・コネクタ・スタイル、HTML ラベルは DOMPurify で無害化）、Visio（マスター・スタイルシートの継承、すべての Geometry 行、グループ・コネクタ・文字書式・塗りつぶしパターン・グラデーション・テーマ・EMF/WMF 画像・背景ページ）。ページ選択、移動・拡大・全体表示、ダークキャンバス、リンク |

</details>

<details><summary><b>3D・CAD</b> — 3D モデル・STEP/IGES・DXF/DWF・DWG・SolidCraft・SolidWorks</summary>

| 形式 | 拡張子 | エンジン・表示内容 |
| --- | --- | --- |
| 3D モデル | `.stl` `.obj` `.ply` `.glb` `.gltf` `.3mf` `.off` `.fbx` `.dae` | three.js（WebGL、回転・拡大・移動、タッチ操作、Draco・meshopt、Web Worker で解析）。OBJ の `.mtl` とテクスチャ、glTF の外部 `.bin` と画像、DAE・FBX・3MF のテクスチャは関連ファイル（📁 またはドロップ）から読み込みます |
| CAD（B-rep） | `.step` `.stp` `.stpz` `.iges` `.igs` `.brep` | OpenCascade（occt-import-js、WebAssembly、Web Worker）: アセンブリ・部品リスト・色、テッセレーション品質の選択。`.stpz` は gzip 圧縮した STEP |
| 2D CAD 図面 | `.dxf` `.dwf` `.dwfx` | 独自の Canvas 2D レンダラー: DXF（ASCII・バイナリ、R12–2018+、ブロック・寸法・ハッチング・MTEXT・韓国語）、DWF（W2D ストリーム、シート、サムネイルへのフォールバック）、DWFx（XPS ページ、埋め込みフォント）。画層リスト、モデル／レイアウト（ビューポート）／シートの選択、明るい／暗い背景、情報バー。DXF の外部参照（xref）と IMAGE は関連ファイルから読み込みます（xref の画層は `XREF\|画層`） |
| AutoCAD 図面（別プラグイン） | `.dwg` `.dwt` | **File Preview DWG** — [別リポジトリ](https://github.com/hangams84/orca-file-preview-dwg)、GPL-3.0-or-later、個別にインストールします（Git URL `https://github.com/hangams84/orca-file-preview-dwg.git`、ソースは [dwg-plugin/](dwg-plugin/README.md)）。LibreDWG（WebAssembly、Web Worker）+ Canvas: モデル／レイアウト、画層、ブロック、韓国語の文字、寸法、ハッチング |
| SolidCraft 設計 | `.sc` `.solidcraft` | 独自リーダー：`.sc` パッケージ（ZIP）と JSON 設計のフィーチャー履歴、スケッチ（SVG）、パラメーター。3D モデルは保存された表示メッシュ、または正確な B-rep（平面・円柱・円錐・球・トーラス・NURBS）をここで三角形分割（ボディ色付き）。モデルなしで保存された設計は履歴のみを表示し、SolidCraft で再計算される旨を案内 |
| SolidWorks | `.sldprt` `.sldasm` `.slddrw` `.slddrt` `.prtdot` `.asmdot` `.drwdot` | 独自のコンテナリーダー（2014 以前の OLE/CFB、2015 以降の形式）: 保存されたプレビュー画像、部品の表示メッシュ（3D）、**アセンブリ 3D**（保存された配置 + メッシュ、なければ 📁 で渡した部品ファイル）、プロパティ・コンフィギュレーション・参照ファイル・フィーチャー名・保存履歴 |

</details>

<details><summary><b>電子設計</b> — SPICE・OrCAD・Allegro・KiCad・EPLAN・Altium</summary>

| 形式 | 拡張子 | エンジン・表示内容 |
| --- | --- | --- |
| SPICE · OrCAD PSpice 回路 | `.cir` `.sp` `.spi` `.spice` `.ckt` `.net` `.lib` `.out` | 独自ネットリストリーダー + ngspice 46（WebAssembly、PSpice 互換モード）でプレビュー内シミュレーション：過渡・AC（dB/位相）・DC・動作点の波形、`.STEP PARAM/TEMP` スイープ、ngspice `.control` スクリプト、参照ライブラリは 📁 またはドロップで。部品・ノード・モデル・サブサーキット表、ソース強調表示。モデルライブラリ（`.lib`）と PSpice 出力（`.out`）も表示し、他ツールの同じ拡張子のファイルはテキスト表示 |
| OrCAD Capture · Allegro PCB | `.opj` `.dsn` `.olb` `.brd` | 独自リーダー：プロジェクト（`.opj`）の構成ツリーと設定、Capture 設計・ライブラリ（`.dsn` `.olb`、CFB）の回路図・ページ・配置部品・パッケージ（フットプリント・ピン）・シンボル・文字列、Allegro / OrCAD PCB ボード（`.brd`、16.x–19.0）のバージョン・単位・部品配置マップ・ネット・フットプリント・パッドスタック。回路図の配線、基板外形、配線パターンは描画しない。Specctra `.dsn` と Eagle `.brd` はその形式を表示 |
| KiCad | `.kicad_sch` `.kicad_pcb` `.kicad_mod` `.kicad_sym` `.kicad_pro` `.kicad_wks` | 独自の S 式パーサー + SVG レンダラー（KiCad 6–10、KiCad のストロークフォント newstroke）: 回路図、基板（レイヤーの表示／非表示、表裏の反転）、フットプリント、シンボルライブラリ、プロジェクト概要、パッド・ピン・ネットのツールチップ。プロジェクトフォルダーを渡すと階層シート間の移動とカスタム図枠の表示に対応 |
| EPLAN Electric P8 | `.edz` `.zw1` `.elk` `.ell` `.elr` `.els` `.ela` `.elp` `.elx` `.zx1` `.ema` `.emp` | 独自の 7z（LZMA/LZMA2）・ZIP リーダー: EDZ の部品データ・画像・PDF 文書、**マクロ図形**（PXF: 線・円弧・曲線・文字、バリアント別）、プロジェクトバックアップのプロパティ・ページ説明・**部品リスト**・画像・内容ツリー、リンクファイル + 📁 プロジェクトフォルダー（`.edb`） |
| Altium Designer 回路図 | `.schdoc` `.schdot` `.schlib` | 独自のレコードリーダー（バイナリ・ASCII 保存形式）+ SVG レンダラー: 枠と表題欄のあるシート、ワイヤー、バス、ネットラベル、電源ポート、ポート、シートシンボル、すべてのパートと表示モードの部品、ピン、パラメータ、ノート、埋め込み画像。部品をクリックするとインスペクター、部品（BOM）表とネット表。ライブラリ: シンボル一覧、パートと表示モードの切り替え、ピン表。プロジェクトフォルダーがあればシートシンボルからサブシートを開けます |
| Altium Designer 基板・ライブラリ | `.pcbdoc` `.pcblib` `.pcbdot` `.intlib` | 独自リーダー: レイヤー一覧と表示切り替え、表裏反転のある 2D 基板 — トラック、円弧、パッド（丸・角・八角・角丸・スロット）、ビア、フィル、ポリゴン領域、文字、基板外形と切り欠き。部品・パッド・トラックをクリックすると詳細とネットのハイライト、部品表とネット表。フットプリントライブラリとパッド表。統合ライブラリ: シンボル、パラメータ、リンクされたフットプリント |
| Altium Designer プロジェクト | `.prjpcb` `.libpkg` `.outjob` `.prjpcbstructure` `.harness` | プロジェクト概要: 種類別のドキュメント、パラメータ、バリアント、出力グループ、階層（`.PrjPcbStructure` またはシートから）。📁 でフォルダーを渡すとドキュメントをプレビュー内で開けます。出力ジョブ、構造キャッシュ、ハーネス定義は表で表示 |

</details>

<details><summary><b>ロボット・シミュレーション</b> — URDF/xacro・Gazebo SDFormat・OpenUSD・ROS ログ</summary>

| 形式 | 拡張子 | エンジン・表示内容 |
| --- | --- | --- |
| ロボット記述（ROS） | `.urdf` `.xacro` | 独自の XML リーダー + xacro プロセッサー（ROS 2 xacro 2.x の規則に準拠、eval を使わない安全な式評価）+ three.js: キネマティックツリー、基本形状、原点・マテリアル、6 種類すべてのジョイント・可動範囲・mimic、ジョイントスライダー、外観／衝突／座標系／ジョイント軸の表示切り替え。`.urdf.xacro` も開けます。メッシュと `xacro:include` は関連ファイルから読み込みます |
| Gazebo ワールド・モデル（SDFormat） | `.sdf` `.world` | 独自の SDFormat 1.4–1.11 リーダー + ロボットシーン（three.js）：複数モデルのワールド、`<include>`（merge を含む）、入れ子モデル、フレーム・`relative_to`・`placement_frame`、基本形状（円錐を含む）・メッシュ・ポリライン・ハイトマップ・道路、マテリアル（PBR のメタリック／スペキュラーワークフロー、Gazebo/* マテリアル）、全 9 種のジョイント（ball、universal、screw、gearbox を含む）。種類別に描く**センサー**（カメラ・深度・RGB-D・サーマル・セグメンテーション・論理カメラの視錐台、垂直レイヤー付きの LiDAR の扇形、ソナーの円錐、IMU・GNSS・高度計・磁力計・力覚・接触のマーカー）とセンサー表（種類、レート、トピック、ノイズ、リンク）、**ライト**（平行光の光線、スポットライトの円錐、点光源の範囲）とライト表、ワールド設定（物理プロファイル、重力、磁場、大気、風、シーン、測地原点、GUI カメラを初期視点に）、スクリプトの軌跡を歩く**アクター**（再生、時間スライダー）、ポピュレーション（grid・random・uniform・linear、1,000 体の複製でも軽快）、保存された `<state>` の姿勢、慣性の表示切り替え（重心 + 等価な箱）、プラグインのパラメーターツリー、Gazebo Classic と Gazebo Sim の判別、3D の選択と連動する検索可能な内容ツリー、描画しなかった要素の数。化学の SD ファイルは[分野メニュー](#分野メニュー)から開き、バイナリ `.sdf` はファイル情報で表示 |
| OpenUSD（Isaac Sim） | `.usd` `.usda` `.usdc` `.usdz` | three.js USD ローダー（バイナリ USDC を含む）+ 独自の USDA パーサーとステージ合成（サブレイヤー、リファレンス、ペイロード、バリアント）：3D 表示（upAxis、metersPerUnit）、検索できるプリムツリー、物理（アーティキュレーション、剛体、コライダー、ジョイント制限、ドライブ、PhysX）、ステージのメタデータ。外部レイヤーとテクスチャは 📁 で |
| ROS ログ (rosbag) | `.bag` `.mcap` `.db3` `.db3.zstd` `.mcap.zstd` | 独自のリーダー：ROS 1 bag（非圧縮・bz2・lz4 チャンク）、MCAP（lz4・zstd チャンク、ros1・CDR・JSON・Protobuf メッセージ）、ROS 2 rosbag2 SQLite（定義が保存されていない Iron 以前の bag は内蔵のメッセージ定義で解釈）。メッセージ型ごとのパネル：数値フィールドの時系列チャート、画像・圧縮画像・深度画像の再生（H.264 は WebCodecs）、LaserScan、PointCloud2 の 3D、経路・オドメトリの軌跡、OccupancyGrid 地図、tf ツリー、ログ・メッセージの表。1 本のタイムラインで**同期再生**（再生・コマ送り・速度・シーク、チャートや表の行をクリックして移動）。File Preview パネルは範囲読み込みで数 GB の bag も開けます。メッセージ定義は `.msg` 形式と ROS 2 IDL の両方を読み、ファイル全体が zstd 圧縮された `.db3.zstd` `.mcap.zstd` はメモリ上で展開して開きます（最大 2 GiB）。数 GB の bag は [Large File 拡張](https://github.com/hangams84/orca-file-preview-largefile-extention) が 45 MB 以下の要約 MCAP（全体の概要・時間範囲・トピック選択、rosbag2 の分割フォルダーを結合）を作り、このプレビューで開きます |

</details>

<details><summary><b>シミュレーション・動力学</b> — MuJoCo・Simulink・Adams・RecurDyn・CoppeliaSim・Webots・Protocol Buffers・XML</summary>

| 形式 | 拡張子 | エンジン・表示内容 |
| --- | --- | --- |
| MuJoCo（MJCF） | `.mjcf` `.xml` | 独自の MJCF リーダー + ロボットシーン（three.js）：body ツリー、デフォルトとクラス（`<default>`）、すべての geom 種別、`<include>`、📁 で渡すメッシュとテクスチャ、ジョイントスライダー、キーフレーム、アクチュエーター・センサー・テンドン・等式拘束・接触の表。シミュレーションは行いません |
| MATLAB Simulink | `.slx` `.mdl` | 独自リーダー（SLX パッケージ、テキスト MDL）：SVG のブロック線図、パンくずリスト付きのサブシステム移動、ブロックインスペクター（パラメーター）、ソルバー設定、サムネイル。Stateflow チャートは一覧のみで描画しません。モデル内のものは何も実行しません |
| Adams | `.adm` | 独自の Adams/Solver データセットリーダー：パーツ、マーカー、ジョイント、モーションと力、GRAPHICS 形状の 3D 表示、ジョイントスライダーと表。式（`FUNCTION=`）は評価しません。Adams View のバイナリ（File Preview パネルの `.bin`）はファイル情報のみ |
| RecurDyn | `.rdyn` | ファイル情報のみ（コンテナー、バージョン文字列、埋め込み画像）：構造が公開されていないため |
| CoppeliaSim | `.ttt` `.ttm` | 独自リーダー：ヘッダー情報、オブジェクトツリー、サムネイル、復元できる場合は形状メッシュ。ジョイントは固定フレームとして表示 |
| Webots | `.wbt` `.proto` | 独自リーダー + ロボットシーン：シーンツリー、可動範囲付きのジョイント、デバイス（カメラ、LiDAR、センサー）、DEF/USE、📁 で展開するローカル PROTO、見つからない PROTO や Web 上の PROTO はラベル付きのプレースホルダー箱。PROTO のテンプレートコードは実行しません |
| Protocol Buffers・XML | `.proto` `.xml` | Protocol Buffers のスキーマツリー（package、message、フィールド、oneof、enum、service）、検索できる汎用 XML 要素ツリー。同じ拡張子の別形式: [分野メニュー](#分野メニュー) |

</details>

<details><summary><b>ゲームエンジン</b> — Unity・Unreal Engine</summary>

| 形式 | 拡張子 | エンジン・表示内容 |
| --- | --- | --- |
| Unity | `.unity` `.prefab` `.asset` `.mat` `.anim` `.controller` `.meta` `.unitypackage` | 独自の Unity YAML リーダー：ヒエラルキーとインスペクター、トランスフォームの 3D 配置（組み込みプリミティブ、マテリアルの色、プレハブインスタンス）、マテリアル、アニメーションカーブのグラフ、ステートマシン図、`.meta` のインポート設定、バイナリ SerializedFile のヘッダー・型・オブジェクト、パッケージのファイルツリーとプレビュー画像、含まれるアセットをその場で開く、FBX・OBJ・DAE・glTF モデルファイルの実際のメッシュ（📁 またはパッケージ内。`.meta` の fileID でサブメッシュを選択） |
| Unreal Engine | `.uasset` `.umap` `.uproject` `.uplugin` | 独自のパッケージリーダー（UE4・UE5 のエディター保存ファイル）：パッケージ概要、サムネイル、名前・インポート・エクスポート表、レベル内のアクター、ソフト参照、アセットレジストリ。プロジェクト・プラグイン記述（モジュール、プラグイン）。クック済みパッケージと IoStore は案内のみ |

</details>

<details><summary><b>データ・AI</b> — AI モデル・NumPy・点群・ボクセル・地図/GIS</summary>

| 形式 | 拡張子 | エンジン・表示内容 |
| --- | --- | --- |
| AI モデル（PyTorch） | `.pt` `.pth` `.ckpt` `.chkpt` `.pt2` `.ptl` `.safetensors` | **コードを一切実行しない**独自の pickle インタープリター: state_dict、丸ごと保存したモジュール、TorchScript、torch.export、Lightning チェックポイント、旧形式の pickle、safetensors。7 種類のビュー（**計算グラフ**・モジュールツリー・レイヤー表・パラメーターマップ・推定アーキテクチャ図・**テンソルインスペクター**・チェックポイント情報）と SVG/PNG/JSON/Markdown への書き出し。File Preview パネルは範囲を指定して読み込むため、数 GB のファイルも開けます。内容から判別した bin・pkl ファイルも開けます |
| AI モデル（ONNX・TFLite・GGUF・Keras・NumPy） | `.onnx` `.tflite` `.gguf` `.keras` `.h5` `.hdf5` `.npy` `.npz` | 同じビューで表示: ONNX・TFLite・Keras の計算グラフ、GGUF のメタデータと量子化テンソル（Q4_K など）の値、HDF5・NumPy の配列。ONNX の外部データは 📁 フォルダーから読み込みます |
| NumPy データ表示 | `.npy` `.npz` | 深度マップや 2 次元配列をカラーマップ画像で（値の範囲、0/NaN を無効、カーソル位置の値）、RGB(A) 画像、N×3+ の点群、D×H×W のボクセルと断面（テンソル表示と並んで） |
| 点群 | `.pcd` `.las` `.laz`（点だけの `.ply` を含む） | 独自の PCD（ascii・binary・binary_compressed）と LAS 1.0–1.4 リーダー + laz-perf（WebAssembly）：RGB・標高・反射強度・ASPRS 分類・リターン番号・GPS 時刻・追加フィールドで色分け、点サイズ、ヘッダー・VLR・座標系・フィールド統計、大きな点群は均等に間引いて表示 |
| ボクセル | `.vox` | MagicaVoxel：見える面だけを描くボクセルメッシュ、パレット・シーン配置・マテリアル・レイヤー |
| 地図・GIS データ | `.geojson` `.topojson` `.kml` `.kmz` `.gpx` `.shp` `.dbf` `.gpkg` `.qgs` `.qgz` | 独自リーダー + proj4（座標系）+ sql.js（GeoPackage）：レイヤー別のベクター地図（移動・拡大、経緯線、縮尺）、クリックで属性ポップアップ、並べ替え・絞り込みできる属性表、GPX 標高断面、韓国の座標系（EPSG:5186 など）、CP949 の属性、QGIS プロジェクトのレイヤーとスタイル。シェープファイルの付属ファイルと QGIS のデータは 📁 で。背景地図なし（ネットワークなし） |

</details>

<details><summary><b>化学</b> — PDB/PDBQT・MOL2・MDL molfile/SD・SMILES</summary>

| 形式 | 拡張子 | エンジン・表示内容 |
| --- | --- | --- |
| PDB・PDBQT | `.pdb` `.pdbqt` | 独自リーダー：モデル、鎖、HELIX/SHEET の二次構造、CONECT レコードまたは原子間距離からの結合、B 因子。PDBQT：部分電荷、AutoDock 原子タイプ、ねじれツリー、結合親和性付きの Vina ポーズ。Microsoft のバイナリデバッグシンボル `.pdb` はファイル情報を表示 |
| MOL2 | `.mol2` | 複数分子の Tripos MOL2：原子タイプ、部分電荷、結合次数、残基 |
| MDL molfile・SD ファイル | `.mol` `.sdf` | V2000・V3000 の molfile、データ項目付きの SD ファイル（レコード表）。`.sdf` と Gazebo SDFormat は[分野メニュー](#分野メニュー)で切り替え |
| SMILES | `.smi` `.smiles` | 独自の SMILES パーサーと 2D 構造レイアウト（座標を生成） |

**ビュー**: 3D（球棒・スティック・空間充填・ワイヤー・リボン、元素・鎖・残基・二次構造・B 因子・電荷・ねじれ分岐による色分け、
原子にカーソルを合わせるかクリックで詳細、距離計測）、2D SVG 構造式、並べ替えできる表（レコード／ポーズ、原子、残基、鎖、結合、プロパティ）、
情報（Hill 式、分子量、個数、電荷）。

</details>

<details><summary><b>医用画像</b> — DICOM・NIfTI・NRRD・MetaImage</summary>

| 形式 | 拡張子 | エンジン・表示内容 |
| --- | --- | --- |
| DICOM | `.dcm` | 独自リーダー：明示的・暗黙的 VR、ビッグエンディアン、deflate、シーケンス、プライベートタグ、文字セット（韓国語を含む）、マルチフレーム・エンハンスドオブジェクト。デコードできる転送構文：非圧縮（LE、BE）、deflate、RLE ロスレス、JPEG ベースライン、JPEG ロスレス（JPEG 2000・JPEG-LS・HTJ2K・MPEG はヘッダーと案内を表示）。📁 のフォルダーからスライス位置順にシリーズを組み立て（シリーズ選択）、DICOMDIR ツリー。File Preview パネルでは `DICOMDIR` や拡張子のない DICOM ファイルも開けます |
| NIfTI・ANALYZE | `.nii` `.nii.gz` | NIfTI-1/2、すべてのデータ型、sform/qform の向き、4D/5D。File Preview パネルでは `.hdr`/`.img` の組（NIfTI、ANALYZE 7.5）も開けます |
| NRRD | `.nrrd` `.nhdr` | 一体型と分離型のデータ（`.nhdr` + 📁 で渡すデータファイル）、raw・gzip・bzip2・ascii・hex エンコーディング |
| MetaImage | `.mha` `.mhd` | 単一ファイルの `.mha`、`.mhd` + その `.raw`/`.zraw` データファイル（📁 で） |

**ビュー**: 直交 3 断面、単一断面、または 3D 付きの 2×2（スライスまたは回転できる MIP）、連動するクロスヘア、プリセット付きのウィンドウ／レベル
（ファイルの値、CT 脳・腹部・肺・骨・縦隔、自動、全範囲）、カラーマップ、拡大・移動、カーソル位置の値と LPS/RAS の mm 座標、
方向を示す文字、時間スライダー、距離計測、情報（サイズ、間隔、向き、ヒストグラム）、検索できるタグ表（2,434 タグの辞書）。サンプルは合成ファントムで、患者データは含みません。

</details>

<details><summary><b>3D プリント・CNC</b> — G コード・バイナリ G コード・スライス済み 3MF・CNC プログラム</summary>

| 形式 | 拡張子 | エンジン・表示内容 |
| --- | --- | --- |
| G コード (3D プリンター) | `.gcode` `.g` `.gco` | 独自のインタープリター: G0/G1、G2/G3 円弧 (I/J と R)、絶対・相対の位置と押し出し (G90/G91、M82/M83、G92)、インチ/mm、ファームウェアリトラクト (G10/G11)、ツール交換。レイヤーはスライサーのコメントまたは Z から、種類 (壁・インフィル・サポートなど) はスライサーのコメントから判別 (PrusaSlicer、Cura、Simplify3D、Bambu Studio/OrcaSlicer の形式)。種類・速度・レイヤー高さ・線幅・エクストルーダー・ファン・温度・レイヤー順の色分け、移動経路の表示切り替え、レイヤー範囲スライダー、コード一覧と双方向に連動する再生/スクラブのシミュレーション (行またはツールパスをクリック)、埋め込みサムネイル (PNG、JPG、QOI)、スライサー設定と統計 |
| バイナリ G コード | `.bgcode` | バイナリ G コード形式の独自リーダー: heatshrink・MeatPack の展開、CRC チェック、メタデータとサムネイル; G コードと同じように描画 |
| スライス済み 3MF | `.gcode.3mf` | 各プレートの G コード (`Metadata/plate_N.gcode`) を、プレート選択、プレート画像、スライス情報のフィラメント色とともに表示 |
| CNC プログラム | `.nc` `.ngc` `.mpt` `.mpf` `.spf` `.tap` `.cnc` | 方言を自動判別する独自のインタープリター: Fanuc/ISO (O 番号、M98/M99 サブプログラム、IF/GOTO/WHILE 付きマクロ変数、固定サイクル G73/G81–G89 の展開、旋盤プログラム)、LinuxCNC (o-word のサブルーチンとループ、番号付き・名前付きパラメーター、式)、Sinumerik (R パラメーター、DEF 変数、IF/FOR/WHILE/REPEAT、CR= 円弧、TRANS/ROT フレーム、CYCLE81–89 の展開、その他のサイクルはマーカー)。早送りと切削を別の色で、G17/G18/G19 平面の円弧、ワーク座標系、インチ/mm、ツールごとの色付きツール一覧、加工範囲、加工時間、ハイライト付きコード一覧、進行スライダー、描画できないすべてのワードへの警告。NetCDF データの `.nc` ファイルは次元・変数・属性を表示 |

**スライサーのプロジェクト** (Bambu Studio、OrcaSlicer、PrusaSlicer の `.3mf`、3D・CAD の行): ベッド付きのプレート (プレート選択、すべてのプレート)、オブジェクトとその部品・モディファイア・ネガティブパーツ・サポートブロッカー、エクストルーダーの割り当てとペイント色 (三角形ごとに最も多く塗られたフィラメント)、フィラメント、印刷設定の要約、プレートのサムネイル。3MF Production Extension のファイル (`3D/Objects/*.model` のコンポーネント) も組み立てます。`.mpt` には文書化された所有者がないため、ISO G コードのプログラムとして読み、方言は内容から判断します。CNC の加工時間は早送り速度 5,000 mm/min を仮定しています。

</details>

### 分野メニュー

同じ拡張子を複数の分野が使う場合、プレビューは内容から推定した分野で開き、ほかの分野をツールバーの **Field**（分野）セレクトで選べるようにします。選択はファイルごとに記憶されます。

- `.sdf`: ロボット・Gazebo SDFormat / 化学・MDL SD ファイル
- `.xml`: MuJoCo MJCF / URDF / Gazebo SDFormat / XML ツリー
- `.proto`: Webots PROTO / Protocol Buffers スキーマ
- `.mdl`: Simulink モデル / その他（Source エンジンのモデルなど: ファイル情報）
- `.bin`（File Preview パネル）: AI モデルの重み / Adams View バイナリ

## 大きなファイル

Orca がプラグインのエディターに渡すのはファイルの**最大 50 MB** までです（画像と PDF は除く。プラグイン側では変更できません。
[stablyai/orca#46775](https://github.com/stablyai/orca/issues/46775) を参照）。これより大きいファイルは File Preview パネルか、
別プラグインの Large File 拡張で開いてください。

| 開く場所 | サイズ | 方式 |
| --- | --- | --- |
| Orca のエディタータブ | 最大 50 MB | ファイルをそのまま開く |
| **File Preview パネル**（右サイドバー） | 最大 1 GB・範囲読み込みに対応した形式（ROS bag、AI モデル）はサイズ無制限 | 同じレンダラーで表示し、必要なバイト範囲だけを読み込む |
| [Large File 拡張](https://github.com/hangams84/orca-file-preview-largefile-extention)（別プラグイン） | 数 GB | 最大 45 MB のプレビュー（要約 MCAP、簡略化した 3D など）を作って開く |

G コードと CNC プログラムは File Preview パネルでサイズに関係なく開けます。ファイルを範囲ごとに読み、連続する短い移動はまとめ、コード一覧は最初の 50,000 行と最後の 20,000 行を保持します。

STEP ファイルは gzip で圧縮して `.stpz` として開くこともできます（STEP は通常 5～8 分の 1 になります）: `gzip -c model.step > model.stpz`

### File Preview パネル

右サイドバーの **File Preview** パネルで「Open file…」「Open folder…」を使うか、ファイルをドロップすると、同じレンダラーで表示します。
Orca のエディターの 50 MB 上限は適用されず（上限はレンダラー自体のもので、最大 1 GB）、ワークスペース外のファイルも開けます。
一緒に開いたファイルは関連ファイルとして使われます。追加の権限は必要ありません。

## 関連ファイル（📁 またはドロップ）

Orca がエディターに渡すのは、開いたファイル 1 つだけです。ツールバーの 📁 ボタンでフォルダーを選ぶか（Shift キーを押しながらクリックすると
ファイルを個別に選択）、ファイルをプレビューにドロップすると、プラグインがサンドボックス化されたフレーム内でそれらのファイルもあわせて読み込みます。

| プレビュー | フォルダーやファイルを渡すと追加されるもの |
| --- | --- |
| ロボット（URDF/xacro） | プレースホルダーがメッシュ（STL、テクスチャ付き DAE、`.mtl` 付き OBJ、glTF）に置き換わり、ジョイントの姿勢はそのまま維持。`xacro:include` を展開（`$(find pkg)`、相対パス、入れ子）。SDF：`<include>` のモデル（`model://`、相対パス、`model.config`）とハイトマップ画像。Fuel などの Web アドレスは一覧に出すだけで取得しない |
| 3D | OBJ のマテリアルとテクスチャ、glTF の外部 `.bin` と画像、DAE のテクスチャ |
| CAD 図面（DXF） | 外部参照（xref）を `XREF\|画層` として挿入、IMAGE エンティティを表示 |
| KiCad | サブシート間の移動（インスタンスごとのリファレンス指定子）、`.kicad_pro` → 回路図・基板、カスタム図枠（`.kicad_wks`） |
| Altium | `.PrjPcb` → 回路図・基板・ライブラリをプレビュー内で開く、シートシンボル → サブシート、`.PrjPcbStructure` から階層 |
| SolidWorks | 保存された配置から**アセンブリ 3D** を表示（2015 以降のファイルは部品ファイル不要、2014 のファイルは渡された部品を使用） |
| EPLAN | マクロの描画（`.ema` `.emp`、`.edz` 内のマクロ）、`.elk` + `.edb` フォルダー → プロジェクトのプロパティ、ページ、部品リスト |
| 医用画像 | DICOM シリーズのフォルダー → スライス位置順に積み重ねたボリューム、シリーズ選択付き（最大 1 GB）、`.mhd`・`.nhdr`・`.hdr` のデータファイル（`.raw` `.zraw` `.img` …） |
| シミュレーション（MuJoCo・Webots） | MJCF の `<include>` ファイル、メッシュ（STL、OBJ）とテクスチャ画像、ローカルの Webots PROTO ファイルでプレースホルダー箱を置き換え |

## インストール・更新・削除

### Orca アプリで（推奨）

[クイックスタート](#クイックスタート)の 4 つの手順に従ってください（Orca **1.4.252** 以降）。スクリーンショット付きの手順:
[docs/install-guide/ja.md](docs/install-guide/ja.md)

<!-- install-guide-thumbs -->
<a href="docs/install-guide/ja.md"><img src="docs/install-guide/ja/05-from-git-url.png" width="32%" alt="5"><img src="docs/install-guide/ja/08-install.png" width="32%" alt="8"><img src="docs/install-guide/ja/10-enable.png" width="32%" alt="10"></a>

`.dwg`・`.dwt` が必要な場合は、同じ手順で `https://github.com/hangams84/orca-file-preview-dwg.git` もインストールしてください。

### コマンドラインで

```sh
# GitHub から最新版をインストール（Orca 1.4.252+）。Orca が要求する権限と承認用フィンガープリントを表示します。
orca plugin install https://github.com/hangams84/orca-file-preview
orca plugin install https://github.com/hangams84/orca-file-preview --approve <fingerprint>
# 特定のバージョン: https://github.com/hangams84/orca-file-preview#v1.0.2

# またはローカルフォルダーから
orca plugin install ./plugin
```

### 実行ファイルとスクリプト

[GitHub Releases](https://github.com/hangams84/orca-file-preview/releases) からダウンロードします。Orca 1.4.248 以降がインストール済みで、
少なくとも一度起動したことのある PC が必要です。管理者権限は必要ありません。どのインストーラーも、Orca が要求する権限を表示し、
ユーザーが確認してから承認します。

| OS | 実行ファイル | スクリプト（zip・tar.gz パッケージ） |
| --- | --- | --- |
| Windows 10/11 | `FilePreviewSetup-<バージョン>.exe`（メニュー: インストール・更新・削除・状態） | `installer\windows\install.cmd` |
| macOS | `File-Preview-Setup-<バージョン>-macos.zip` → *File Preview Setup.app* | `installer/macos/Install File Preview.command` |
| macOS・Linux | `sh file-preview-setup-<バージョン>.run [install\|update\|uninstall\|status]` | `sh installer/linux/install.sh`（Linux） |

- 実行ファイルには署名がありません。Windows SmartScreen にブロックされた場合は *詳細情報* → *実行* を選び、macOS の Gatekeeper では Control キーを押しながらクリック → *開く* を選びます。
- Orca 1.4.248–1.4.251 には `plugin install` がないため、インストーラーは `plugin dev load` でフォルダーを開発プラグインとして登録します。このフォルダーは削除しないでください。
- Orca は Windows 10 以降が必要なため、Windows 7/8 ではインストーラーが案内を表示してインストールを中止します。

すべてのオプション: [installer/README.md](installer/README.md)

### 更新とアンインストール

| インストール方法 | 更新 | アンインストール |
| --- | --- | --- |
| Orca アプリ・CLI（キーは `orca plugin list` で確認） | `orca plugin update <キー>` | `orca plugin uninstall <キー>` |
| 実行ファイル | `FilePreviewSetup-<バージョン>.exe` のメニューまたは `/update`・`file-preview-setup-<バージョン>.run update`・macOS では *File Preview Setup.app* | 同様に `/uninstall`・`uninstall` |
| スクリプト | `installer\windows\update.cmd`・macOS `Update File Preview.command`・`sh installer/linux/update.sh` | `uninstall.cmd`・`Uninstall File Preview.command`・`sh installer/linux/uninstall.sh` |

Git URL からインストールしたものは、更新すると最新のバージョンタグに移行します。実行ファイルとスクリプトは、このリポジトリの最新の GitHub
リリースを確認してパッケージをダウンロードし、SHA-256 を検証したうえで、承認を経て再インストールします。以前のバージョンは保持されます。
`--check`（Windows は `-Check`）は確認のみを行い、インストールはしません。

## Rust コア

File Preview の計算負荷の高いカーネル（LZ4・zstd・bzip2・xz などの展開、テクスチャと画像の変換、点群）は、WebAssembly にコンパイルした
Rust モジュール `fpcore.wasm` で実行します（ソースは `rust/`）。File Preview と Large File 拡張は同じモジュールを共有します。

- どのカーネルも TypeScript 版をフォールバックとして残しており、両者の出力は完全に一致しなければなりません（`node tools/rust-parity.mjs` で検査）。
- カーネル一覧とベンチマーク: [docs/rust-core.md](docs/rust-core.md)

## 制限事項

- **50 MB のエディター上限**: Orca がプラグインのエディターに渡すのはファイルの最大 50 MB までです。これより大きいファイルは
  [File Preview パネル](#file-preview-パネル)か Large File 拡張で開いてください（[大きなファイル](#大きなファイル)）。プラグイン自体は最大 1 GB まで扱えます。
- **「ソース」ビューで先に開く形式**: `.txt` `.csv` `.tsv` `.html` `.htm` は Orca 自身が開く形式のため、「ソース」ビューが先に表示されます。
  タブ右上の表示切り替えボタンで「プレビュー」を選んでください。
- **UTF-8 以外のテキスト（EUC-KR など）**: Orca が UTF-8 としてデコードして渡すため、文字が � に置き換わります。プレビュー上部の案内バーの
  **Open the original file…** で同じファイルを選ぶか、[File Preview パネル](#file-preview-パネル)で開くと、元のエンコーディングで表示されます。
- **CAD エンジンで扱えるサイズ**: OpenCascade で開く STEP ファイルの実用上の上限は約 200 MB です。

<details><summary>詳細: エンコーディング、CAD の実測値、形式別に描画しない内容、テスト範囲</summary>

- **UTF-8 以外のテキストファイル**: Orca のエディタータブは、先頭 8 KB に NUL バイトがないファイルをテキストとみなし、UTF-8 でデコードして渡します。
  EUC-KR（CP949）や Shift_JIS などで保存された `.txt` `.csv` `.html` `.dxf`（R12）は、この時点で文字が � に置き換わり、プラグインでは復元できません。
  **Save as UTF-8…**（デスクトップ）で UTF-8 のコピーを作れます（CSV は Excel 用の BOM 付き、HTML は charset 宣言も変更、DXF はコードページを保つ必要があるため対象外）。
  コマンドライン: `iconv -f CP949 -t UTF-8 in.csv > out.csv` · PowerShell 7: `Get-Content in.csv -Encoding 949 | Set-Content out.csv -Encoding utf8BOM`。
- **CAD エンジンで扱えるサイズ**: OpenCascade（32 ビット WebAssembly、最大 4 GB のメモリ）。部品数の多い合成アセンブリでの実測:
  61 MB で 1.5 分・189 MB で 14 分・343 MB は 30 分以内に完了せず・412 MB はメモリ不足。
- **描画しない内容**:
  - EPLAN: 回路図ページ（EPLAN 独自のバイナリオブジェクトストア `.eod`/`.eox`）とシンボルライブラリの図形。
  - Altium Designer: 形式は非公開のため、公開されている形式の説明に基づいて読み取り、スクリプトで作った合成サンプルと公開ファイル 671 件（エラー 0）で試験しました。3D ボディと 3D 表示、未充填のポリゴン外形、新しいレコード種別の回路図オブジェクト（ノートに件数を表示）は描画しません。ASCII 形式の PCB には対応せず、ネットはシートごとに求めます（階層をまたいだ接続はありません）。
  - SolidWorks: 正確な B-rep 形状と図面ビューは再描画せず、保存された画像を表示します。非表示・抑制された構成部品は一覧にのみ表示します。
  - draw.io: 同梱していないステンシルライブラリ（`mxgraph.aws4.*` など）は、ステンシル名を記した破線の枠で表示します。リモートの画像はプレースホルダーで表示します。
  - Visio: 数式は評価せず、保存された値を使います。バイナリ形式の `.vsd` には対応していません（案内メッセージを表示）。
  - DWF: リーダーが処理できない描画命令を含むシートは、パッケージに保存されたサムネイルと案内を表示します。
  - DWG（別プラグイン）: 3D ソリッド・リージョン（ACIS）、ラスター画像の内容、OLE オブジェクト、xref は描画せず、一覧で示します。
  - ROS: XCDR2/PL_CDR エンコーディング、IDL の union・map・`@mutable` 型、ROS 1 bag v1.2 は案内メッセージを表示します。チャートはトピックごとに最大 8,000 点をサンプリングします。
  - Office: PPTX のグラフ・SmartArt とシートのセルスタイルは簡略化して表示し、スプレッドシートは先頭の 20,000 行のみ表示します。`.hwp` の数式・グラフ・OLE オブジェクトは名前付きの枠で表示します。
  - Gazebo SDFormat: `<state>` のジョイント角度は適用せず、アクターのスケルトンアニメーションは再生しません（アクターは軌跡に沿って移動するのみ）。DEM ハイトマップは読み込みません。ファイル内のライトは描画しますが、3D ビューの照明には使いません。Fuel などの Web URI にあるモデルは一覧に出すだけで取得しません。
  - 化学: 二次構造は HELIX/SHEET レコードからのみ取得します（DSSP なし）。かご型構造の 2D レイアウトは近似です。PDB の原子 150 万個、SD レコード 50,000 件、SMILES 100,000 行を超える分は先頭部分のみ読み込み、プレビューにその旨を表示します。
  - 医用画像: 斜めのボリュームは最も近い直交断面で表示します。DICOM シリーズの上限は 1 GB で、1 GB を超える `.nii.gz` ファイルは開きません。JPEG 2000・JPEG-LS・HTJ2K・MPEG の DICOM はヘッダーのみ表示します。
  - シミュレーション・動力学: モデルのシミュレーションは行いません。Simulink の Stateflow チャートは一覧のみ、Webots の PROTO テンプレートは実行せず、Adams View のバイナリ（`.bin`）と RecurDyn（`.rdyn`）はファイル情報のみ表示します。CoppeliaSim のジョイントは固定フレームとして表示します。`.ttt`/`.ttm` の構造はオープンソースのライブラリから解析したもので、CoppeliaSim で保存したファイルではまだ検証していません。
  - 3D プリント・CNC: 工具径補正 (G41/G42)、回転軸、旋盤の荒加工サイクル (G70–G76、その他の Sinumerik サイクル) は計算せず、プログラムどおりの経路またはマーカーを警告付きで描きます。3MF のペイントされた三角形は、内部の塗り分けではなく最も多い色で表示します。暗号化されたバイナリ G コードは描画しません。Heidenhain のプログラムは直線と円のみです。
- **テスト範囲**: モバイルクライアントは実機ではなく、ブラウザーハーネス（スマートフォンのプロファイル、WebKit、旧エンジンモード）で検証しています。
  MuJoCo・Simulink・Adams・RecurDyn・CoppeliaSim・Webots のリーダーは、スクリプトで作った合成サンプルでのみテストしており、それらのツールで保存したファイルではまだ検証していません。
  化学と医用画像のサンプルも合成データです（医用画像はファントムで、患者データは含みません）。

</details>

## 互換性（CI）

Orca **1.4.248** 以降が必要です。Git URL からのインストールには **1.4.252** 以降が必要です。互換性 CI は Orca の各リリースを
Ubuntu・macOS・Windows に新規インストールし、プラグインをインストールしてテストします。結果の表（Orca バージョン × OS）は韓国語の README の
1 か所にのみ掲載しています: [Orca の互換性（CI）](README.md#ci-matrix)。

### OS 別のテスト

実際の Orca（1.4.258）を新規インストールし、プラグインのインストール → 検証 → 単体テスト → 全フィクスチャのマウント → レンダリング結果のキャプチャを行います。

| 環境 | 実行方法 | 結果 |
| --- | --- | --- |
| Ubuntu 22.04 / 24.04 / 26.04 | `bash tools/platform-test/run-docker.sh 22.04 24.04 26.04`（WSL2 または Linux 上の Docker、Xvfb） | 9/9・9/9・9/9（26.04.1、Orca 1.4.277） |
| macOS 15 (arm64) | GitHub Actions の `platform-macos` ワークフロー（`gh workflow run platform-macos --ref ci/macos-orca`） | 12/12 |
| Windows 11 | `node tools/verify.mjs --round <n>`（インストール済みの Orca アプリ） | 10/10 |

記録: `docs/evidence/platforms/`（summary.md、contact-sheet.png、キャプチャ、ログ）

## 開発

```sh
npm ci
npm run vendor                 # サードパーティライブラリを plugin/vendor にバンドル
node tools/build-rust.mjs      # rust/fpcore → plugin/vendor/fpcore と largefile-plugin/vendor/fpcore（rustup が必要）
node tools/rust-parity.mjs     # Rust カーネルと TypeScript フォールバックの出力が一致するか検査
orca plugin dev load plugin --approve <fingerprint>
npm run typecheck
node tools/harness/run.mjs --only docx,pdf --profiles desktop-dark,mobile-light
node tools/verify.mjs --round <n> && node tools/build-docs.mjs
node tools/check-readmes.mjs   # 11 言語すべての README の言語バー・リンク・形式表を検査
```

### リポジトリ構成

```text
plugin/            配布するプラグイン（orca-plugin.json、editor/、panel/、vendor/）
rust/              Rust 演算コア fpcore（tools/build-rust.mjs で WebAssembly にビルド）
largefile-plugin/  Large File 拡張のソース（MIT、別プラグイン）
dwg-plugin/        File Preview DWG のソース（GPL-3.0-or-later、別プラグイン）
installer/         Windows・macOS・Linux 用インストールスクリプト
samples/           テスト用フィクスチャとサンプルギャラリー（tools/make-samples.py など）
tools/harness/     Orca 相当の CSP とモックホストを備えたブラウザーハーネス（Playwright）
tools/verify.mjs   検証ラウンドの実行ツール（tsc、validate、単体テスト、ハーネス 4 プロファイル、ファジング、Orca アプリのキャプチャ）
docs/              開発・検証ドキュメント（README.md、index.html、evidence/、release-notes/、rust-core.md）
```

検証記録とスクリーンショットは [docs/README.md](docs/README.md)・[docs/index.html](docs/index.html) に、変更履歴は [CHANGELOG.md](CHANGELOG.md) にあります。

## ライセンス

このプロジェクトのライセンスは MIT です（[LICENSE](LICENSE)）。同梱しているライブラリはそれぞれのライセンスに従います: [plugin/THIRD_PARTY_NOTICES.md](plugin/THIRD_PARTY_NOTICES.md)。
`.dwg`・`.dwt` 用の **File Preview DWG** は GPL-3.0-or-later の別プラグインであり、この MIT プラグインには含まれていません。
Large File 拡張は別の MIT プラグインです。
