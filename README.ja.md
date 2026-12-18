[한국어](README.md) · [English](README.en.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [Deutsch](README.de.md) · [Français](README.fr.md) · [Español](README.es.md) · [Português (Brasil)](README.pt-BR.md) · [Русский](README.ru.md) · [Türkçe](README.tr.md)

# File Preview for Orca

[![orca-compat](https://github.com/hangams84/orca-file-preview/actions/workflows/orca-compat.yml/badge.svg)](https://github.com/hangams84/orca-file-preview/actions/workflows/orca-compat.yml)

File Preview は、Office・ハングル（Hangul）・PDF・テキスト・画像・3D・CAD・電子設計ファイルを Orca の中で**読み取り専用でプレビュー**する [Orca](https://github.com/stablyai/orca) プラグインです。Orca のデスクトップ版（Windows・macOS・Linux）とブラウザー／モバイルクライアントで動作します。

- 最新リリース: **v0.4.0**。Orca **1.4.248** 以降が必要です（Git URL からのインストールには **1.4.252** 以降が必要）。
- 実行方式は `sandboxed-ui` のみです。追加の権限（capability）は要求せず、ネットワークにもアクセスせず、ファイルを変更することもありません。

## 対応形式

各形式のプレビュー画面は[サンプルギャラリー](samples/README.md)で見られます。

| 形式 | 拡張子 | エンジン・表示内容 |
| --- | --- | --- |
| Word | `.docx` `.doc` | docx-preview・独自の OLE/CFB パーサー（RTF・HTML・DOCX として保存された `.doc` を自動判別） |
| PowerPoint | `.pptx` `.ppt` | 独自の OOXML レンダラー・独自の PPT レコードパーサー |
| Excel | `.xlsx` `.xlsm` `.xls` `.ods` | SheetJS CE（Web Worker、数式計算のフォールバック、仮想スクロール） |
| ハングル文書 | `.hwp` `.hwpx` | HWP 5 と HWPX（OWPML）を、ハングルが保存した行レイアウトどおりに表示。配布用文書・パスワード付き文書・HWP 3 では案内メッセージを表示 |
| PDF | `.pdf` | pdf.js（遅延レンダリング、韓国語 CMap、パスワード入力） |
| 画像 | `.gif` `.bmp` `.svg` | ブラウザーのデコーダー（SVG のスクリプトをブロック、背景を選択可能） |
| Photoshop · Illustrator | `.psd` `.psb` `.ai` | ag-psd + 独自の合成：合成画像、レイヤーツリー（グループ、マスク、クリッピング、描画モード。表示の切り替えで再合成）、テキストレイヤーの内容、カラーモード（RGB・CMYK・Lab・グレースケール・インデックス）、ビット深度、解像度、ICC 名。AI：PDF 互換ファイルはアートボードを pdf.js で描画、PostScript AI は埋め込みプレビュー、XMP（フォント・スウォッチ）。Orca がテキストとして渡した AI は残った情報を表示し、元のファイルを開き直せます |
| GIMP · OpenRaster | `.xcf` `.xcf.gz` `.xcf.bz2` `.xcf.xz` `.ora` `.gbr` `.gih` `.pat` `.vbr` `.ggr` `.gpl` | 独自の XCF リーダー（全バージョン、RLE/zlib、8–32 ビットと浮動小数点、インデックス・グレースケール）：レイヤー合成（GIMP のレイヤーモード、マスク、グループ）、表示を切り替えられるレイヤーツリー、情報。圧縮 XCF（gzip・bzip2・xz を独自に展開）、ORA のレイヤースタック。ブラシ（GBR・GIH・VBR）、パターン（PAT）、グラデーション（GGR）、パレット（GPL）の描画と表 |
| テクスチャ · 写真 · RAW | `.dds` `.heic` `.heif` `.dng` | DDS：BC1–BC7（BC6H は HDR トーンマッピング）、非圧縮・浮動小数点形式、ミップマップ、キューブマップ、配列、ボリューム、チャンネル表示。HEIC/HEIF：ブラウザーのデコーダーまたは libheif（WebAssembly、LGPL、差し替え可能な別ファイル）：グリッド、回転、アルファ、補助画像、深度マップ、EXIF。DNG：埋め込みプレビューと RAW 現像（非圧縮・ロスレス JPEG・deflate、リニアライズ、ホワイトバランス、カラーマトリクス、デモザイク）、EXIF |
| Web | `.html` `.htm` `.xhtml` | DOMPurify + サンドボックス化された iframe（スクリプトは実行しません） |
| 表 | `.csv` `.tsv` | 独自の RFC 4180 パーサー（文字コード・区切り文字の判別、並べ替え、フィルター） |
| テキスト | `.txt` `.log` | 文字コード判別（UTF-8/16、EUC-KR など）、行番号、折り返し |
| ダイアグラム | `.drawio` `.dio` `.vsdx` `.vsdm` `.vstx` `.vssx` | 独自の SVG レンダラー: draw.io（圧縮・複数ページ、標準図形・コネクタ・スタイル、HTML ラベルは DOMPurify で無害化）、Visio（マスター・スタイルシートの継承、すべての Geometry 行、グループ・コネクタ・文字書式・塗りつぶしパターン・グラデーション・テーマ・EMF/WMF 画像・背景ページ）。ページ選択、移動・拡大・全体表示、ダークキャンバス、リンク |
| 3D モデル | `.stl` `.obj` `.ply` `.glb` `.gltf` `.3mf` `.off` `.fbx` `.dae` | three.js（WebGL、回転・拡大・移動、タッチ操作、Draco・meshopt、Web Worker で解析）。OBJ の `.mtl` とテクスチャ、glTF の外部 `.bin` と画像、DAE・FBX・3MF のテクスチャは関連ファイル（📁 またはドロップ）から読み込みます |
| CAD（B-rep） | `.step` `.stp` `.stpz` `.iges` `.igs` `.brep` | OpenCascade（occt-import-js、WebAssembly、Web Worker）: アセンブリ・部品リスト・色、テッセレーション品質の選択。`.stpz` は gzip 圧縮した STEP |
| 2D CAD 図面 | `.dxf` `.dwf` `.dwfx` | 独自の Canvas 2D レンダラー: DXF（ASCII・バイナリ、R12–2018+、ブロック・寸法・ハッチング・MTEXT・韓国語）、DWF（W2D ストリーム、シート、サムネイルへのフォールバック）、DWFx（XPS ページ、埋め込みフォント）。画層リスト、モデル／レイアウト（ビューポート）／シートの選択、明るい／暗い背景、情報バー。DXF の外部参照（xref）と IMAGE は関連ファイルから読み込みます（xref の画層は `XREF\|画層`） |
| AutoCAD 図面（別プラグイン） | `.dwg` `.dwt` | **File Preview DWG** — [別リポジトリ](https://github.com/hangams84/orca-file-preview-dwg)、GPL-3.0-or-later、個別にインストールします（Git URL `https://github.com/hangams84/orca-file-preview-dwg.git`、ソースは [dwg-plugin/](dwg-plugin/README.md)）。LibreDWG（WebAssembly、Web Worker）+ Canvas: モデル／レイアウト、画層、ブロック、韓国語の文字、寸法、ハッチング |
| ロボット記述（ROS） | `.urdf` `.xacro` | 独自の XML リーダー + xacro プロセッサー（ROS 2 xacro 2.x の規則に準拠、eval を使わない安全な式評価）+ three.js: キネマティックツリー、基本形状、原点・マテリアル、6 種類すべてのジョイント・可動範囲・mimic、ジョイントスライダー、外観／衝突／座標系／ジョイント軸の表示切り替え。`.urdf.xacro` も開けます。メッシュと `xacro:include` は関連ファイルから読み込みます |
| Gazebo ワールド・モデル（SDFormat） | `.sdf` `.world` | 独自の SDFormat 1.4–1.11 リーダー + ロボットシーン（three.js）：複数モデルのワールド、`<include>`、ライト、入れ子モデル、フレームと `relative_to`、基本形状・メッシュ・ポリライン・ハイトマップ、マテリアル（PBR）、全 9 種のジョイント（ball、universal、screw、gearbox を含む）、センサー・カメラ表示、プラグイン一覧。化学構造 SDF（MDL）はテキスト、バイナリ `.sdf` はファイル情報で表示 |
| SolidCraft 設計 | `.sc` `.solidcraft` | 独自リーダー：`.sc` パッケージ（ZIP）と JSON 設計のフィーチャー履歴、スケッチ（SVG）、パラメーター。3D モデルは保存された表示メッシュ、または正確な B-rep（平面・円柱・円錐・球・トーラス・NURBS）をここで三角形分割（ボディ色付き）。モデルなしで保存された設計は履歴のみを表示し、SolidCraft で再計算される旨を案内 |
| SPICE · OrCAD PSpice 回路 | `.cir` `.sp` `.spi` `.spice` `.ckt` `.net` `.lib` `.out` | 独自ネットリストリーダー + ngspice 46（WebAssembly、PSpice 互換モード）でプレビュー内シミュレーション：過渡・AC（dB/位相）・DC・動作点の波形、`.STEP PARAM/TEMP` スイープ、ngspice `.control` スクリプト、参照ライブラリは 📁 またはドロップで。部品・ノード・モデル・サブサーキット表、ソース強調表示。モデルライブラリ（`.lib`）と PSpice 出力（`.out`）も表示し、他ツールの同じ拡張子のファイルはテキスト表示 |
| OrCAD Capture · Allegro PCB | `.opj` `.dsn` `.olb` `.brd` | 独自リーダー：プロジェクト（`.opj`）の構成ツリーと設定、Capture 設計・ライブラリ（`.dsn` `.olb`、CFB）の回路図・ページ・配置部品・パッケージ（フットプリント・ピン）・シンボル・文字列、Allegro / OrCAD PCB ボード（`.brd`、16.x–19.0）のバージョン・単位・部品配置マップ・ネット・フットプリント・パッドスタック。回路図の配線、基板外形、配線パターンは描画しない。Specctra `.dsn` と Eagle `.brd` はその形式を表示 |
| KiCad | `.kicad_sch` `.kicad_pcb` `.kicad_mod` `.kicad_sym` `.kicad_pro` `.kicad_wks` | 独自の S 式パーサー + SVG レンダラー（KiCad 6–10、KiCad のストロークフォント newstroke）: 回路図、基板（レイヤーの表示／非表示、表裏の反転）、フットプリント、シンボルライブラリ、プロジェクト概要、パッド・ピン・ネットのツールチップ。プロジェクトフォルダーを渡すと階層シート間の移動とカスタム図枠の表示に対応 |
| SolidWorks | `.sldprt` `.sldasm` `.slddrw` `.slddrt` `.prtdot` `.asmdot` `.drwdot` | 独自のコンテナリーダー（2014 以前の OLE/CFB、2015 以降の形式）: 保存されたプレビュー画像、部品の表示メッシュ（3D）、**アセンブリ 3D**（保存された配置 + メッシュ、なければ 📁 で渡した部品ファイル）、プロパティ・コンフィギュレーション・参照ファイル・フィーチャー名・保存履歴 |
| EPLAN Electric P8 | `.edz` `.zw1` `.elk` `.ell` `.elr` `.els` `.ela` `.elp` `.elx` `.zx1` `.ema` `.emp` | 独自の 7z（LZMA/LZMA2）・ZIP リーダー: EDZ の部品データ・画像・PDF 文書、**マクロ図形**（PXF: 線・円弧・曲線・文字、バリアント別）、プロジェクトバックアップのプロパティ・ページ説明・**部品リスト**・画像・内容ツリー、リンクファイル + 📁 プロジェクトフォルダー（`.edb`） |
| AI モデル（PyTorch） | `.pt` `.pth` `.ckpt` `.chkpt` `.pt2` `.ptl` `.safetensors` | **コードを一切実行しない**独自の pickle インタープリター: state_dict、丸ごと保存したモジュール、TorchScript、torch.export、Lightning チェックポイント、旧形式の pickle、safetensors。7 種類のビュー（**計算グラフ**・モジュールツリー・レイヤー表・パラメーターマップ・推定アーキテクチャ図・**テンソルインスペクター**・チェックポイント情報）と SVG/PNG/JSON/Markdown への書き出し。File Preview パネルは範囲を指定して読み込むため、数 GB のファイルも開けます。内容から判別した bin・pkl ファイルも開けます |
| AI モデル（ONNX・TFLite・GGUF・Keras・NumPy） | `.onnx` `.tflite` `.gguf` `.keras` `.h5` `.hdf5` `.npy` `.npz` | 同じビューで表示: ONNX・TFLite・Keras の計算グラフ、GGUF のメタデータと量子化テンソル（Q4_K など）の値、HDF5・NumPy の配列。ONNX の外部データは 📁 フォルダーから読み込みます |
| OpenUSD（Isaac Sim） | `.usd` `.usda` `.usdc` `.usdz` | three.js USD ローダー（バイナリ USDC を含む）+ 独自の USDA パーサーとステージ合成（サブレイヤー、リファレンス、ペイロード、バリアント）：3D 表示（upAxis、metersPerUnit）、検索できるプリムツリー、物理（アーティキュレーション、剛体、コライダー、ジョイント制限、ドライブ、PhysX）、ステージのメタデータ。外部レイヤーとテクスチャは 📁 で |
| Unity | `.unity` `.prefab` `.asset` `.mat` `.anim` `.controller` `.meta` `.unitypackage` | 独自の Unity YAML リーダー：ヒエラルキーとインスペクター、トランスフォームの 3D 配置（組み込みプリミティブ、マテリアルの色、プレハブインスタンス）、マテリアル、アニメーションカーブのグラフ、ステートマシン図、`.meta` のインポート設定、バイナリ SerializedFile のヘッダー・型・オブジェクト、パッケージのファイルツリーとプレビュー画像、含まれるアセットをその場で開く、FBX・OBJ・DAE・glTF モデルファイルの実際のメッシュ（📁 またはパッケージ内。`.meta` の fileID でサブメッシュを選択） |
| Unreal Engine | `.uasset` `.umap` `.uproject` `.uplugin` | 独自のパッケージリーダー（UE4・UE5 のエディター保存ファイル）：パッケージ概要、サムネイル、名前・インポート・エクスポート表、レベル内のアクター、ソフト参照、アセットレジストリ。プロジェクト・プラグイン記述（モジュール、プラグイン）。クック済みパッケージと IoStore は案内のみ |
| 点群 | `.pcd` `.las` `.laz`（点だけの `.ply` を含む） | 独自の PCD（ascii・binary・binary_compressed）と LAS 1.0–1.4 リーダー + laz-perf（WebAssembly）：RGB・標高・反射強度・ASPRS 分類・リターン番号・GPS 時刻・追加フィールドで色分け、点サイズ、ヘッダー・VLR・座標系・フィールド統計、大きな点群は均等に間引いて表示 |
| ボクセル | `.vox` | MagicaVoxel：見える面だけを描くボクセルメッシュ、パレット・シーン配置・マテリアル・レイヤー |
| NumPy データ表示 | `.npy` `.npz` | 深度マップや 2 次元配列をカラーマップ画像で（値の範囲、0/NaN を無効、カーソル位置の値）、RGB(A) 画像、N×3+ の点群、D×H×W のボクセルと断面（テンソル表示と並んで） |
| 地図・GIS データ | `.geojson` `.topojson` `.kml` `.kmz` `.gpx` `.shp` `.dbf` `.gpkg` `.qgs` `.qgz` | 独自リーダー + proj4（座標系）+ sql.js（GeoPackage）：レイヤー別のベクター地図（移動・拡大、経緯線、縮尺）、クリックで属性ポップアップ、並べ替え・絞り込みできる属性表、GPX 標高断面、韓国の座標系（EPSG:5186 など）、CP949 の属性、QGIS プロジェクトのレイヤーとスタイル。シェープファイルの付属ファイルと QGIS のデータは 📁 で。背景地図なし（ネットワークなし） |
| ROS ログ (rosbag) | `.bag` `.mcap` `.db3` `.db3.zstd` `.mcap.zstd` | 独自のリーダー：ROS 1 bag（非圧縮・bz2・lz4 チャンク）、MCAP（lz4・zstd チャンク、ros1・CDR・JSON・Protobuf メッセージ）、ROS 2 rosbag2 SQLite（定義が保存されていない Iron 以前の bag は内蔵のメッセージ定義で解釈）。メッセージ型ごとのパネル：数値フィールドの時系列チャート、画像・圧縮画像・深度画像の再生（H.264 は WebCodecs）、LaserScan、PointCloud2 の 3D、経路・オドメトリの軌跡、OccupancyGrid 地図、tf ツリー、ログ・メッセージの表。1 本のタイムラインで**同期再生**（再生・コマ送り・速度・シーク、チャートや表の行をクリックして移動）。File Preview パネルは範囲読み込みで数 GB の bag も開けます。メッセージ定義は `.msg` 形式と ROS 2 IDL の両方を読み、ファイル全体が zstd 圧縮された `.db3.zstd` `.mcap.zstd` はメモリ上で展開して開きます（最大 2 GiB）。数 GB の bag は [Large File 拡張](https://github.com/hangams84/orca-file-preview-largefile-extention) が 45 MB 以下の要約 MCAP（全体の概要・時間範囲・トピック選択、rosbag2 の分割フォルダーを結合）を作り、このプレビューで開きます |
| （読み取れないファイル） | 上記すべての形式 | 汎用インスペクター: 形式の識別、サイズ、エントロピー、16 進ダンプ、文字列 |
| **File Preview パネル** | 上記すべての形式 | 右サイドバーのパネル。詳しくは下記の [File Preview パネル](#file-preview-パネル) を参照してください |

共通機能: Orca のダーク／ライトテーマへのリアルタイム追従、韓国語／英語の UI、Ctrl+ホイール・ピンチ・ボタンによる拡大縮小、スマートフォン画面での幅合わせ、ファイル変更時の自動更新、破損ファイルに対するわかりやすいエラー表示。

### テキスト形式もそのままプレビューで開きます（0.4.0）

URDF・xacro、KiCad、draw.io、ASCII DXF、STEP・IGES・BREP、OBJ などテキスト形式の 3D ファイル、RTF/HTML として保存された `.doc`、XML 形式の `.xls` は、Orca がテキストファイルと判定します。プラグインがこれらのファイル用のテキストエディターを別途登録しているため、既定でプレビューが開くようになりました。ただし、Orca 自身が開く形式（`.txt` `.csv` `.tsv` `.html` `.htm`）は、Orca の規則により「ソース」ビューで先に開きます。タブ右上の表示切り替えボタンで「プレビュー」を選んでください。

### 関連ファイル（📁 またはドロップ）

Orca がエディターに渡すのは、開いたファイル 1 つだけです。ツールバーの 📁 ボタンでフォルダーを選ぶか（Shift キーを押しながらクリックするとファイルを個別に選択）、ファイルをプレビューにドロップすると、プラグインがサンドボックス化されたフレーム内でそれらのファイルもあわせて読み込みます。

| プレビュー | フォルダーやファイルを渡すと追加されるもの |
| --- | --- |
| ロボット（URDF/xacro） | プレースホルダーがメッシュ（STL、テクスチャ付き DAE、`.mtl` 付き OBJ、glTF）に置き換わり、ジョイントの姿勢はそのまま維持。`xacro:include` を展開（`$(find pkg)`、相対パス、入れ子）. SDF：`<include>` のモデル（`model://`、相対パス、`model.config`）とハイトマップ画像。Fuel などの Web アドレスは一覧に出すだけで取得しない |
| 3D | OBJ のマテリアルとテクスチャ、glTF の外部 `.bin` と画像、DAE のテクスチャ |
| CAD 図面（DXF） | 外部参照（xref）を `XREF\|画層` として挿入、IMAGE エンティティを表示 |
| KiCad | サブシート間の移動（インスタンスごとのリファレンス指定子）、`.kicad_pro` → 回路図・基板、カスタム図枠（`.kicad_wks`） |
| SolidWorks | 保存された配置から**アセンブリ 3D** を表示（2015 以降のファイルは部品ファイル不要、2014 のファイルは渡された部品を使用） |
| EPLAN | マクロの描画（`.ema` `.emp`、`.edz` 内のマクロ）、`.elk` + `.edb` フォルダー → プロジェクトのプロパティ、ページ、部品リスト |

### File Preview パネル

右サイドバーの **File Preview** パネルで「Open file…」「Open folder…」を使うか、ファイルをドロップすると、同じレンダラーで表示します（プラグインの UI は韓国語と英語のみです）。Orca のエディターの 50 MB 上限は適用されず（上限はレンダラー自体のもので、最大 1 GB）、ワークスペース外のファイルも開けます。一緒に開いたファイルは関連ファイルとして使われます。追加の権限は必要ありません。

## インストール

### (a) Orca アプリでインストール（推奨）

Orca **1.4.252** 以降が必要です。

1. **設定** → **プラグイン** を開きます。
2. **プラグインを追加** → **Git URL から…** を選びます。
3. **リポジトリ URL** に `https://github.com/hangams84/orca-file-preview.git` を貼り付け、**続行** → **インストール** をクリックします。
4. Orca が表示する権限（サンドボックス化された UI のみ）を確認し、**プラグインを有効にする** をクリックします。

スクリーンショット付きの手順: [docs/install-guide/ja.md](docs/install-guide/ja.md)

<!-- install-guide-thumbs -->
<a href="docs/install-guide/ja.md"><img src="docs/install-guide/ja/05-from-git-url.png" width="32%" alt="5"><img src="docs/install-guide/ja/08-install.png" width="32%" alt="8"><img src="docs/install-guide/ja/10-enable.png" width="32%" alt="10"></a>

`.dwg`・`.dwt` が必要な場合は、同じ手順で `https://github.com/hangams84/orca-file-preview-dwg.git` もインストールしてください。

### (b) コマンドラインでインストール

```sh
# GitHub から最新版をインストール（Orca 1.4.252+）。Orca が要求する権限と承認用フィンガープリントを表示します。
orca plugin install https://github.com/hangams84/orca-file-preview
orca plugin install https://github.com/hangams84/orca-file-preview --approve <fingerprint>
# 特定のバージョン: https://github.com/hangams84/orca-file-preview#v0.12.0

# またはローカルフォルダーから
orca plugin install ./plugin
```

### (c) リリースパッケージ・実行ファイル・スクリプト

[GitHub Releases](https://github.com/hangams84/orca-file-preview/releases) からダウンロードします。Orca 1.4.248 以降がインストール済みで、少なくとも一度起動したことのある PC が必要です。管理者権限は必要ありません。どのインストーラーも、Orca が要求する権限を表示し、ユーザーが確認してから承認します。

| OS | 実行ファイル | スクリプト（zip・tar.gz パッケージ） |
| --- | --- | --- |
| Windows 10/11 | `FilePreviewSetup-<バージョン>.exe`（メニュー: インストール・更新・削除・状態） | `installer\windows\install.cmd` |
| macOS | `File-Preview-Setup-<バージョン>-macos.zip` → *File Preview Setup.app* | `installer/macos/Install File Preview.command` |
| macOS・Linux | `sh file-preview-setup-<バージョン>.run [install\|update\|uninstall\|status]` | `sh installer/linux/install.sh`（Linux） |

実行ファイルには署名がありません。Windows SmartScreen にブロックされた場合は *詳細情報* → *実行* を選び、macOS の Gatekeeper では Control キーを押しながらクリック → *開く* を選びます。Orca 1.4.248–1.4.251 には `plugin install` がないため、インストーラーは `plugin dev load` による開発フォルダー登録でインストールします。この場合、フォルダーは削除しないでください。Windows 7/8 は Orca が対応していないため、インストーラーが案内を表示してインストールを中止します（Windows 10 以降が必要）。オプションの詳細: [installer/README.md](installer/README.md)

### (d) 更新とアンインストール

- **Orca アプリまたは CLI でインストールした場合**: `orca plugin list` でプラグインのキーを確認し、`orca plugin update <キー>` で更新、`orca plugin uninstall <キー>` で削除します。Git URL からインストールしたものは、更新すると最新のバージョンタグに移行します。
- **実行ファイル**: `FilePreviewSetup-<バージョン>.exe` のメニュー（または `/update`・`/uninstall`）、`file-preview-setup-<バージョン>.run update|uninstall`、macOS では *File Preview Setup.app* から選びます。
- **スクリプト**: Windows は `installer\windows\update.cmd`・`uninstall.cmd`、macOS は `Update File Preview.command`・`Uninstall File Preview.command`、Linux は `sh installer/linux/update.sh`・`sh installer/linux/uninstall.sh` を使います。
- 更新では、このリポジトリの最新の GitHub リリースを確認してパッケージをダウンロードし、SHA-256 を検証したうえで、承認を経て再インストールします。以前のバージョンを 1 つ保持します。`--check`（Windows は `-Check`）は確認のみを行います。

## 制限事項

- **50 MB の読み込み上限**: Orca がプラグインのエディターに渡すファイルは最大 50 MB までです（画像と PDF は除く。プラグイン側では変更できません。[stablyai/orca#46775](https://github.com/stablyai/orca/issues/46775)）。プラグイン自体の上限は 1 GB です。これより大きいファイルは [File Preview パネル](#file-preview-パネル) で開いてください。STEP ファイルは gzip で圧縮して `.stpz` として開くこともできます（STEP は通常 5～8 分の 1 になります）: `gzip -c model.step > model.stpz`
- **CAD エンジンで扱えるサイズ**: OpenCascade（32 ビット WebAssembly、最大 4 GB のメモリ）の実用上の上限は、STEP の元ファイルで約 200 MB です。実測（部品数の多い合成アセンブリ）: 61 MB で 1.5 分、189 MB で 14 分、343 MB は 30 分以内に完了せず、412 MB はメモリ不足。
- **「ソース」ビューで先に開く形式**: `.txt` `.csv` `.tsv` `.html` `.htm` は Orca 自身が開く形式のため、「ソース」ビューが先に表示されます。「プレビュー」は表示切り替えボタンで選んでください。
- **UTF-8 以外のテキストファイル（EUC-KR など）**：Orca のエディタータブは、先頭 8 KB に NUL バイトがないファイルをテキストとみなし、UTF-8 でデコードして渡します。
  EUC-KR（CP949）や Shift_JIS などで保存された `.txt` `.csv` `.html` `.dxf`（R12）は、この時点で文字が � に置き換わり、プラグインでは復元できません。
  プレビュー上部の案内バーの **Open the original file…** で同じファイルを選ぶか、[File Preview パネル](#file-preview-パネル)で開くと元のエンコーディングで表示され、**Save as UTF-8…**（デスクトップ）で
  UTF-8 のコピーを作れます（CSV は Excel 用の BOM 付き、HTML は charset 宣言も変更、DXF はコードページを保つ必要があるため対象外）。
  コマンドライン：`iconv -f CP949 -t UTF-8 in.csv > out.csv` · PowerShell 7：`Get-Content in.csv -Encoding 949 | Set-Content out.csv -Encoding utf8BOM`。
- **描画しない内容**:
  - EPLAN: 回路図ページ（EPLAN 独自のバイナリオブジェクトストア `.eod`/`.eox`）とシンボルライブラリの図形。
  - SolidWorks: 正確な B-rep 形状と図面ビューは再描画せず、保存された画像を表示します。非表示・抑制された構成部品は一覧にのみ表示します。
  - draw.io: 同梱していないステンシルライブラリ（`mxgraph.aws4.*` など）は、ステンシル名を記した破線の枠で表示します。リモートの画像はプレースホルダーで表示します。
  - Visio: 数式は評価せず、保存された値を使います。バイナリ形式の `.vsd` には対応していません（案内メッセージを表示）。
  - DWF: リーダーが処理できない描画命令を含むシートは、パッケージに保存されたサムネイルと案内を表示します。
  - DWG（別プラグイン）: 3D ソリッド・リージョン（ACIS）、ラスター画像の内容、OLE オブジェクト、xref は描画せず、一覧で示します。
  - ROS：XCDR2/PL_CDR エンコーディング、IDL の union・map・`@mutable` 型、ROS 1 bag v1.2 は案内メッセージを表示します。チャートはトピックごとに最大 8,000 点をサンプリングします。
  - Office: PPTX のグラフ・SmartArt とシートのセルスタイルは簡略化して表示し、スプレッドシートは先頭の 20,000 行のみ表示します。`.hwp` の数式・グラフ・OLE オブジェクトは名前付きの枠で表示します。
- モバイルクライアントは実機ではなく、ブラウザーハーネス（スマートフォンのプロファイル、WebKit、旧エンジンモード）で検証しています。

## 互換性

Orca **1.4.248** 以降が必要です。Git URL からのインストールには **1.4.252** 以降が必要です。互換性 CI は Orca の各リリースを Ubuntu・macOS・Windows に新規インストールし、プラグインをインストールしてテストします。結果の表は韓国語の README にのみ掲載しています: [Orca の互換性（CI）](README.md#ci-matrix)。プラットフォーム別テストの記録: `docs/evidence/platforms/`

## 開発

```sh
npm ci
npm run vendor            # サードパーティライブラリを plugin/vendor にバンドル
orca plugin dev load plugin --approve <fingerprint>
npm run typecheck
node tools/harness/run.mjs --only docx,pdf --profiles desktop-dark,mobile-light
node tools/verify.mjs --round <n> && node tools/build-docs.mjs
node tools/check-readmes.mjs   # 11 言語の README の言語バー・リンク・形式表を検査
```

### リポジトリ構成

```text
plugin/            配布するプラグイン（orca-plugin.json、editor/、panel/、vendor/）
dwg-plugin/        File Preview DWG のソース（GPL-3.0-or-later、別プラグイン）
installer/         Windows・macOS・Linux 用インストールスクリプト
samples/           テスト用フィクスチャ（tools/make-samples.py など）
tools/harness/     Orca 相当の CSP とモックホストを備えたブラウザーハーネス（Playwright）
tools/verify.mjs   検証ラウンドの実行ツール（tsc、validate、単体テスト、ハーネス 4 プロファイル、ファジング、Orca アプリのキャプチャ）
docs/              開発・検証ドキュメント（README.md、index.html、evidence/、release-notes/）
```

検証記録とスクリーンショットは [docs/README.md](docs/README.md)・[docs/index.html](docs/index.html) に、変更履歴は [CHANGELOG.md](CHANGELOG.md) にあります。

## ライセンス

このプロジェクトのライセンスは MIT です（[LICENSE](LICENSE)）。同梱しているライブラリはそれぞれのライセンスに従います: [plugin/THIRD_PARTY_NOTICES.md](plugin/THIRD_PARTY_NOTICES.md)。
`.dwg`・`.dwt` 用の **File Preview DWG** は GPL-3.0-or-later の別プラグインであり、この MIT プラグインには含まれていません。
