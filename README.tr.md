[한국어](README.md) · [English](README.en.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [Deutsch](README.de.md) · [Français](README.fr.md) · [Español](README.es.md) · [Português (Brasil)](README.pt-BR.md) · [Русский](README.ru.md) · [Türkçe](README.tr.md)

# File Preview for Orca

[![release](https://img.shields.io/github/v/release/hangams84/orca-file-preview)](https://github.com/hangams84/orca-file-preview/releases)
[![orca-compat](https://github.com/hangams84/orca-file-preview/actions/workflows/orca-compat.yml/badge.svg)](https://github.com/hangams84/orca-file-preview/actions/workflows/orca-compat.yml)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Office, Hangul, PDF, görsel, 3D, CAD, elektronik, robotik, simülasyon, kimya, tıbbi görüntüleme ve yapay zekâ modeli dosyalarının **salt okunur önizlemesini** gösteren bir
[Orca](https://github.com/stablyai/orca) eklentisi. Masaüstü Orca'da (Windows · macOS · Linux) ve tarayıcı/mobil istemcilerde çalışır.

- **Son sürüm v1.0.2** · Orca **1.4.248** veya üzeri gerekir (Git URL'si ile kurulum için **1.4.252** veya üzeri)
- **Korumalı alan, salt okunur, ağ yok**: yalnızca `sandboxed-ui` olarak çalışır; ek izin istemez, ağa erişmez ve dosyalarınızı hiçbir zaman değiştirmez.
- **Rust hesaplama çekirdeği**: sıkıştırma açma, görüntü dönüştürme ve nokta bulutu işlemleri WebAssembly'ye derlenmiş bir Rust
  modülünde (`fpcore.wasm`) çalışır ([Rust çekirdeği](#rust-çekirdeği)).

<a href="samples/README.md"><img src="samples/gallery/sample-shapes.pptx.jpg" width="24%" alt="PowerPoint"> <img src="samples/gallery/sample-arm.urdf.jpg" width="24%" alt="URDF robot"> <img src="samples/gallery/chem__protein.pdb.jpg" width="24%" alt="Protein (PDB)"> <img src="samples/gallery/ros-playing.jpg" width="24%" alt="ROS log"></a>

Her biçimin ekran görüntüleri [örnek galerisinde](samples/README.md).

## Hızlı başlangıç

Orca **1.4.252** veya üzeri ile:

1. **Ayarlar** → **Eklentiler**'i açın.
2. **Eklenti ekle** → **Bir Git URL’sinden…** seçeneğini seçin.
3. **#ref içeren repository URL'si** alanına `https://github.com/hangams84/orca-file-preview.git` adresini yapıştırın, ardından **Devam** → **Yükle**'ye tıklayın.
4. Orca'nın gösterdiği izinleri (yalnızca korumalı alanda arayüz gösterimi) kontrol edin ve **Eklentiyi etkinleştir**'e tıklayın.

Komut satırı: `orca plugin install https://github.com/hangams84/orca-file-preview`

Ekran görüntülü kılavuz, yürütülebilir dosyalar ve betikler, güncelleme ve kaldırma: [Kurulum · güncelleme · kaldırma](#kurulum--güncelleme--kaldırma)

## Desteklenen biçimler

| Alan | Uzantılar | Gördükleriniz |
| --- | --- | --- |
| Belgeler | `.docx` `.doc` `.pptx` `.ppt` `.xlsx` `.xlsm` `.xls` `.ods` `.hwp` `.hwpx` `.pdf` `.html` `.htm` `.xhtml` `.csv` `.tsv` `.txt` `.log` | Özgün düzeniyle Word, PowerPoint, Excel, Hangul ve PDF; betikleri engellenmiş web sayfaları; sıralanabilir tablolar; kodlama algılamalı metin |
| Görseller ve grafikler | `.gif` `.bmp` `.svg` `.psd` `.psb` `.ai` `.xcf` `.xcf.gz` `.xcf.bz2` `.xcf.xz` `.ora` `.gbr` `.gih` `.pat` `.vbr` `.ggr` `.gpl` `.dds` `.heic` `.heif` `.dng` | Katman ağacıyla birleştirilmiş Photoshop ve GIMP katmanları, Illustrator çalışma yüzeyleri, DDS dokuları, HEIC fotoğrafları, DNG RAW banyosu |
| Diyagramlar | `.drawio` `.dio` `.vsdx` `.vsdm` `.vstx` `.vssx` | SVG olarak draw.io ve Visio sayfaları, sayfa seçimi, kaydırma ve yakınlaştırma, bağlantılar |
| 3D ve CAD | `.stl` `.obj` `.ply` `.glb` `.gltf` `.3mf` `.off` `.fbx` `.dae` `.step` `.stp` `.stpz` `.iges` `.igs` `.brep` `.dxf` `.dwf` `.dwfx` `.dwg` `.dwt` `.sc` `.solidcraft` `.sldprt` `.sldasm` `.slddrw` `.slddrt` `.prtdot` `.asmdot` `.drwdot` | Döndürülüp yakınlaştırılabilen 3D modeller, parça listeli STEP montajları, katmanlı 2D çizimler, SolidWorks ve SolidCraft modelleri (DWG ayrı eklentidir) |
| Elektronik | `.cir` `.sp` `.spi` `.spice` `.ckt` `.net` `.lib` `.out` `.opj` `.dsn` `.olb` `.brd` `.kicad_sch` `.kicad_pcb` `.kicad_mod` `.kicad_sym` `.kicad_pro` `.kicad_wks` `.edz` `.zw1` `.elk` `.ell` `.elr` `.els` `.ela` `.elp` `.elx` `.zx1` `.ema` `.emp` `.prjpcb` `.schdoc` `.schdot` `.schlib` `.pcbdoc` `.pcblib` `.pcbdot` `.intlib` `.libpkg` `.outjob` `.prjpcbstructure` `.harness` | KiCad şemaları ve kartları, önizlemede dalga biçimleriyle SPICE simülasyonu, OrCAD/Allegro parçaları ve netleri, EPLAN makroları ve parça listeleri, Altium şemaları, kartları, kütüphaneleri ve projeleri |
| Robotik ve simülasyon | `.urdf` `.xacro` `.sdf` `.world` `.usd` `.usda` `.usdc` `.usdz` `.bag` `.mcap` `.db3` `.db3.zstd` `.mcap.zstd` | Eklem kaydırıcılı URDF robotları, sensörlü, ışıklı ve yürüyen aktörlü Gazebo dünyaları, fizikli Isaac Sim USD sahneleri, ROS günlüklerinin eşzamanlı oynatımı |
| Simülasyon ve dinamik | `.mjcf` `.xml` `.slx` `.mdl` `.adm` `.rdyn` `.ttt` `.ttm` `.wbt` `.proto` | Eklem kaydırıcılı MuJoCo modelleri, Simulink blok diyagramları, Adams, CoppeliaSim ve Webots sahneleri, Protocol Buffers şemaları, XML ağaçları |
| Oyun motorları | `.unity` `.prefab` `.asset` `.mat` `.anim` `.controller` `.meta` `.unitypackage` `.uasset` `.umap` `.uproject` `.uplugin` | Unity hiyerarşisi, denetçisi, 3D yerleşimi ve animasyonları; Unreal paket özeti, küçük resimleri ve aktörleri |
| Veri ve yapay zekâ | `.pt` `.pth` `.ckpt` `.chkpt` `.pt2` `.ptl` `.safetensors` `.onnx` `.tflite` `.gguf` `.keras` `.h5` `.hdf5` `.npy` `.npz` `.pcd` `.las` `.laz` `.vox` `.geojson` `.topojson` `.kml` `.kmz` `.gpx` `.shp` `.dbf` `.gpkg` `.qgs` `.qgz` | Kod çalıştırmadan model operatör grafları ve tensör denetleyicisi; diziler ve derinlik haritaları, nokta bulutları, vokseller, öznitelik tablolu CBS haritaları |
| Kimya | `.pdb` `.pdbqt` `.mol2` `.mol` `.sdf` `.smi` `.smiles` | 3D proteinler ve moleküller (top-çubuk, cartoon …), 2D yapı çizimleri, docking pozları, atom/kalıntı/bağ tabloları, formül ve molekül ağırlığı |
| Tıbbi görüntüleme | `.dcm` `.nii` `.nii.gz` `.nrrd` `.nhdr` `.mha` `.mhd` | Üç dik düzlemde ve 3D'de DICOM serileri, NIfTI, NRRD ve MetaImage hacimleri, pencere/seviye, ölçümler, DICOM etiket tablosu |
| 3D baskı ve CNC | `.gcode` `.g` `.gco` `.bgcode` `.gcode.3mf` `.nc` `.ngc` `.mpt` `.mpf` `.spf` `.tap` `.cnc` | Katman katman G-code takım yolları; özellik, hız veya takım renkleri ve koda bağlı oynat/kaydır simülasyonu; dilimlenmiş 3MF plakaları; dilimleyici projeleri; takımlar, çevrimler ve işleme süresiyle CNC programları (Fanuc/ISO, LinuxCNC, Sinumerik) |
| Genel denetleyici | Yukarıdaki tüm biçimler · okunamayan dosyalar | Biçim tanıma, boyut, entropi, onaltılık döküm, dizeler |
| **File Preview paneli** | Yukarıdaki tüm biçimler | Büyük dosyalar ve çalışma alanı dışındaki dosyalar için sağ kenar çubuğunda bir panel ([Büyük dosyalar](#büyük-dosyalar)) |

**Her önizlemede**: koyu/açık tema Orca'yı anında izler, Korece/İngilizce arayüz, Ctrl+fare tekerleği, iki parmakla sıkıştırma veya
düğmelerle yakınlaştırma, telefonlarda genişliğe sığdırma, dosya değiştiğinde otomatik yenileme ve hasarlı dosyalar için anlaşılır bir mesaj.

**Metin biçimleri doğrudan önizlemede açılır.** URDF, xacro, KiCad, Altium, draw.io, ASCII DXF, STEP/IGES/BREP, OBJ ve diğer metin tabanlı 3D
biçimlerini, molekül dosyalarını (PDB, MOL2, SMILES …), MuJoCo, Webots ve Adams modellerini, NRRD ve MetaImage başlıklarını, RTF/HTML olarak kaydedilmiş `.doc` dosyalarını ve XML `.xls` dosyalarını Orca metin olarak algılar. Eklenti bunlar için
metin düzenleyicileri kaydettiğinden varsayılan olarak önizlemede açılırlar. Orca'nın kendisinin açtığı biçimler bunun istisnasıdır ([Sınırlamalar](#sınırlamalar)).

**G-code ve CNC programları** da metindir ve doğrudan önizlemede açılır; görüntüleyici bunları OBJ ve diğer 3D metin biçimlerinden içeriklerine göre ayırır.

### Biçime göre ayrıntılar

<details><summary><b>Belgeler</b> — Word · PowerPoint · Excel · Hangul · PDF · web · tablolar · metin</summary>

| Biçim | Uzantılar | Motor · gösterilenler |
| --- | --- | --- |
| Word | `.docx` `.doc` | docx-preview · kendi OLE/CFB ayrıştırıcımız (RTF, HTML veya DOCX olarak kaydedilmiş `.doc` dosyalarını otomatik algılar) |
| PowerPoint | `.pptx` `.ppt` | Kendi OOXML işleyicimiz · kendi PPT kayıt ayrıştırıcımız |
| Excel | `.xlsx` `.xlsm` `.xls` `.ods` | SheetJS CE (Web Worker, yedek formül hesaplama, sanal kaydırma) |
| Hangul | `.hwp` `.hwpx` | HWP 5 ve HWPX (OWPML), Hangul'un kaydettiği satır düzeniyle gösterilir. Dağıtım korumalı ve parolalı belgeler ile HWP 3 dosyaları için bilgilendirici bir mesaj gösterilir |
| PDF | `.pdf` | pdf.js (gecikmeli işleme, Korece CMap'ler, parola girişi) |
| Web | `.html` `.htm` `.xhtml` | DOMPurify + korumalı alan (sandbox) iframe'i (betikler hiçbir zaman çalıştırılmaz) |
| Tablolar | `.csv` `.tsv` | Kendi RFC 4180 ayrıştırıcımız (kodlama ve ayırıcı algılama, sıralama, filtreleme) |
| Metin | `.txt` `.log` | Kodlama algılama (UTF-8/16, EUC-KR vb.), satır numaraları, satır kaydırma |

</details>

<details><summary><b>Görseller ve grafikler</b> — görseller · Photoshop · Illustrator · GIMP · dokular · fotoğraflar · RAW</summary>

| Biçim | Uzantılar | Motor · gösterilenler |
| --- | --- | --- |
| Görseller | `.gif` `.bmp` `.svg` | Tarayıcı kod çözücüsü (SVG betikleri engellenir, arka plan seçilebilir) |
| Photoshop · Illustrator | `.psd` `.psb` `.ai` | ag-psd + kendi birleştirmemiz: birleşik görüntü, katman ağacı (gruplar, maskeler, kırpma, karışım modları; görünürlüğü değiştirmek yeniden birleştirir), metin katmanlarının içeriği, renk modu (RGB, CMYK, Lab, gri tonlama, indeksli), bit derinliği, çözünürlük, ICC adı. AI: PDF uyumlu dosyalar çalışma yüzeylerini pdf.js ile çizer, PostScript AI gömülü önizlemesini gösterir, XMP (yazı tipleri, renk örnekleri). Orca’nın metin olarak verdiği AI dosyası kalan bilgileri gösterir ve özgün dosyayı yeniden açmayı önerir |
| GIMP · OpenRaster | `.xcf` `.xcf.gz` `.xcf.bz2` `.xcf.xz` `.ora` `.gbr` `.gih` `.pat` `.vbr` `.ggr` `.gpl` | Kendi XCF okuyucumuz (tüm sürümler, RLE/zlib, 8–32 bit ve kayan nokta, indeksli, gri tonlama): katman birleştirme (GIMP katman modları, maskeler, gruplar), görünürlüğü değiştirilebilen katman ağacı, bilgiler. Sıkıştırılmış XCF (kendi gzip/bzip2/xz açıcımız), ORA katman yığınları. Fırçalar (GBR, GIH, VBR), desenler (PAT), gradyanlar (GGR) ve paletler (GPL) çizimli ve tablolu |
| Dokular · fotoğraflar · RAW | `.dds` `.heic` `.heif` `.dng` | DDS: BC1–BC7 (BC6H HDR ton eşlemeli), sıkıştırılmamış ve kayan noktalı biçimler, mipmap’ler, küp haritalar, diziler, hacimler, kanal görünümleri. HEIC/HEIF: tarayıcı kod çözücüsü veya libheif (WebAssembly, LGPL, değiştirilebilir ayrı dosya): ızgaralar, döndürme, alfa, yardımcı görüntüler, derinlik haritaları, EXIF. DNG: gömülü önizleme ve RAW banyosu (sıkıştırılmamış, kayıpsız JPEG, deflate; doğrusallaştırma, beyaz dengesi, renk matrisi, demozaik), EXIF |

</details>

<details><summary><b>Diyagramlar</b> — draw.io · Visio</summary>

| Biçim | Uzantılar | Motor · gösterilenler |
| --- | --- | --- |
| Diyagramlar | `.drawio` `.dio` `.vsdx` `.vsdm` `.vstx` `.vssx` | Kendi SVG işleyicimiz: draw.io (sıkıştırılmış ve çok sayfalı dosyalar, temel şekiller, bağlayıcılar, stiller, DOMPurify ile temizlenen HTML etiket metinleri), Visio (ana şekil ve stil sayfası kalıtımı, tüm Geometry satırları, gruplar, bağlayıcılar, metin biçimlendirme, dolgu desenleri, degradeler, temalar, EMF/WMF resimler, arka plan sayfaları). Sayfa seçimi, kaydırma, yakınlaştırma, sığdırma, koyu tuval, bağlantılar |

</details>

<details><summary><b>3D ve CAD</b> — 3D modeller · STEP/IGES · DXF/DWF · DWG · SolidCraft · SolidWorks</summary>

| Biçim | Uzantılar | Motor · gösterilenler |
| --- | --- | --- |
| 3D modeller | `.stl` `.obj` `.ply` `.glb` `.gltf` `.3mf` `.off` `.fbx` `.dae` | three.js (WebGL, döndürme, yakınlaştırma, kaydırma, dokunmatik kontrol, Draco ve meshopt, Web Worker'da ayrıştırma). OBJ'nin `.mtl` dosyaları ve dokuları, glTF'nin harici `.bin` dosyaları ve görselleri ile DAE/FBX/3MF dokuları eşlik eden dosyalardan (📁 veya sürükleyip bırakma) okunur |
| CAD (B-rep) | `.step` `.stp` `.stpz` `.iges` `.igs` `.brep` | OpenCascade (occt-import-js, WebAssembly, Web Worker): montajlar, parça listesi, renkler, seçilebilir üçgenleme (tessellation) kalitesi. `.stpz`, gzip ile sıkıştırılmış STEP'tir |
| 2D CAD çizimleri | `.dxf` `.dwf` `.dwfx` | Kendi Canvas 2D işleyicimiz: DXF (ASCII ve ikili, R12–2018+, bloklar, ölçülendirmeler, taramalar, MTEXT, Korece metin), DWF (W2D akışları, paftalar, yedek küçük resim), DWFx (XPS sayfaları, gömülü yazı tipleri). Katman listesi, model/yerleşim (görünüm pencereleri)/pafta seçimi, açık/koyu arka plan, bilgi çubuğu. DXF dış referansları (xref) ve IMAGE nesneleri eşlik eden dosyalardan okunur (xref katmanları `XREF\|katman` olarak görünür) |
| AutoCAD çizimleri (ayrı eklenti) | `.dwg` `.dwt` | **File Preview DWG**: [ayrı depo](https://github.com/hangams84/orca-file-preview-dwg), GPL-3.0-or-later, ayrıca kurulur (Git URL'si `https://github.com/hangams84/orca-file-preview-dwg.git`, kaynak kodu [dwg-plugin/](dwg-plugin/README.md) içinde). LibreDWG (WebAssembly, Web Worker) + Canvas: model/yerleşimler, katmanlar, bloklar, Korece metin, ölçülendirmeler, taramalar |
| SolidCraft tasarımları | `.sc` `.solidcraft` | Kendi okuyucusu: `.sc` paketleri (ZIP) ve JSON tasarımlarının özellik geçmişi, eskizleri (SVG) ve parametreleri; 3D model kaydedilmiş görüntü ağlarından ya da burada tam B-rep'ten (düzlem, silindir, koni, küre, torus, NURBS) gövde renkleriyle üçgenlenir. Modelsiz kaydedilen tasarım geçmişini gösterir ve SolidCraft'ın modeli yeniden hesapladığını belirtir |
| SolidWorks | `.sldprt` `.sldasm` `.slddrw` `.slddrt` `.prtdot` `.asmdot` `.drwdot` | Kendi kapsayıcı okuyucumuz (2014'e kadar OLE/CFB, 2015 ve sonrası biçim): kayıtlı önizleme resimleri, parçanın görüntü mesh'i (3D), **3D montaj** (kayıtlı yerleşimler + mesh'ler; yoksa 📁 ile verilen parça dosyaları), özellikler, yapılandırmalar, başvurulan dosyalar, unsur (feature) adları, kayıt geçmişi |

</details>

<details><summary><b>Elektronik</b> — SPICE · OrCAD · Allegro · KiCad · EPLAN · Altium</summary>

| Biçim | Uzantılar | Motor · gösterilenler |
| --- | --- | --- |
| SPICE · OrCAD PSpice devreleri | `.cir` `.sp` `.spi` `.spice` `.ckt` `.net` `.lib` `.out` | Kendi netlist okuyucusu + ngspice 46 (WebAssembly, PSpice uyumluluk modu) önizlemenin içinde simülasyon yapar: geçici, AC (dB/faz), DC ve çalışma noktası dalga biçimleri, `.STEP PARAM/TEMP` taramaları, ngspice `.control` betikleri, dahil edilen kütüphaneler 📁 ya da sürükle-bırak ile. Eleman, düğüm, model ve alt devre tabloları, vurgulu kaynak. Model kütüphaneleri (`.lib`) ve PSpice çıktıları (`.out`) da okunur; bu uzantılı başka araç dosyaları metin olarak gösterilir |
| OrCAD Capture · Allegro PCB | `.opj` `.dsn` `.olb` `.brd` | Kendi okuyucuları: proje (`.opj`) ağacı ve ayarları; Capture tasarımları ve kütüphaneleri (`.dsn` `.olb`, CFB): şemalar, sayfalar, yerleştirilmiş parçalar, paketler (footprint, pinler), semboller, metinler; Allegro / OrCAD PCB kartları (`.brd`, 16.x–19.0): sürüm, birimler, parça yerleşim haritası, netler, footprint'ler, padstack'ler. Şema telleri, kart dış hattı ve yollar çizilmez. Specctra `.dsn` ve Eagle `.brd` dosyaları olduğu gibi belirtilir |
| KiCad | `.kicad_sch` `.kicad_pcb` `.kicad_mod` `.kicad_sym` `.kicad_pro` `.kicad_wks` | Kendi S-ifadesi ayrıştırıcımız + SVG işleyicimiz (KiCad 6–10, KiCad'ın newstroke çizgi yazı tipi): şemalar, baskılı devre kartları (katman gösterme/gizleme, ön/arka yüz çevirme), ayak izleri (footprint), sembol kütüphaneleri, proje özeti, pad, pin ve net araç ipuçları. Proje klasörü verildiğinde: hiyerarşik sayfalar arasında gezinme ve özel çizim çerçevesi (antet) gösterimi |
| EPLAN Electric P8 | `.edz` `.zw1` `.elk` `.ell` `.elr` `.els` `.ela` `.elp` `.elx` `.zx1` `.ema` `.emp` | Kendi 7z (LZMA/LZMA2) ve ZIP okuyucumuz: EDZ parça verileri, resimler ve PDF belgeleri, **makro grafikleri** (PXF: çizgiler, yaylar, eğriler, metinler; varyant başına), proje yedekleri (özellikler, sayfa açıklamaları, **parça listesi**, resimler, içerik ağacı), bağlantı dosyaları + 📁 proje klasörü (`.edb`) |
| Altium Designer şemaları | `.schdoc` `.schdot` `.schlib` | Kendi kayıt okuyucumuz (ikili ve ASCII kayıt biçimleri) + SVG işleyici: çerçeve ve antetli sayfa, teller, veri yolları, net etiketleri, güç portları, portlar, sayfa sembolleri, her parça ve görüntü modunda bileşenler, pinler, parametreler, notlar ve gömülü resimler. Bir bileşene tıklayınca denetçi açılır; bileşen (BOM) ve net tabloları. Kütüphaneler: sembol listesi, parça ve görüntü modu değiştirme, pin tablosu. Proje klasörüyle sayfa sembolleri alt sayfalarını açar |
| Altium Designer kartları · kütüphaneleri | `.pcbdoc` `.pcblib` `.pcbdot` `.intlib` | Kendi okuyucumuz: katman listesi ve anahtarları, ön/arka çevirme olan 2D kart — yollar, yaylar, padler (yuvarlak, dikdörtgen, sekizgen, yuvarlatılmış, oluklu), vialar, dolgular, dökülmüş poligonlar, metinler, kart dış hattı ve kesimler. Bir bileşene, pade veya yola tıklayınca ayrıntılar ve net vurgusu; bileşen ve net tabloları. Pad tablolu footprint kütüphaneleri. Entegre kütüphaneler: semboller, parametreler ve bağlı footprintler |
| Altium Designer projeleri | `.prjpcb` `.libpkg` `.outjob` `.prjpcbstructure` `.harness` | Proje özeti: türe göre belgeler, parametreler, varyantlar, çıktı grupları, hiyerarşi (`.PrjPcbStructure` dosyasından veya sayfalardan); 📁 ile belgeler önizlemede açılır. Çıktı işleri, yapı önbellekleri ve kablo demeti tanımları tablo olarak |

</details>

<details><summary><b>Robotik ve simülasyon</b> — URDF/xacro · Gazebo SDFormat · OpenUSD · ROS günlükleri</summary>

| Biçim | Uzantılar | Motor · gösterilenler |
| --- | --- | --- |
| Robot tanımları (ROS) | `.urdf` `.xacro` | Kendi XML okuyucumuz ve xacro işlemcimiz (ROS 2 xacro 2.x kurallarına uygun, eval kullanmayan güvenli ifade değerlendirici) + three.js: kinematik ağaç, temel şekiller, orijinler ve malzemeler, altı eklem türünün tümü, sınırlar, mimic, eklem kaydırıcıları, görsel/çarpışma/koordinat çerçevesi/eklem ekseni gösterimi. `.urdf.xacro` dosyalarını da açar. Mesh'ler ve `xacro:include` dosyaları eşlik eden dosyalardan okunur |
| Gazebo dünyaları ve modelleri (SDFormat) | `.sdf` `.world` | Kendi SDFormat 1.4–1.11 okuyucusu + robot sahnesi (three.js): çok modelli dünyalar, `<include>` (merge dahil), iç içe modeller, çerçeveler, `relative_to` ve `placement_frame`, temel şekiller (koni dahil), mesh'ler, çoklu çizgiler, yükseklik haritaları ve yollar, malzemeler (PBR metal ve specular iş akışları, Gazebo/* malzemeleri), dokuz eklem türünün tümü (ball, universal, screw, gearbox dahil). Türüne göre çizilen **sensörler** (kamera, derinlik, RGB-D, termal, segmentasyon ve mantıksal kamera görüş hacimleri, dikey katmanlarıyla lidar yelpazeleri, sonar konisi, IMU, GNSS, altimetre, manyetometre, kuvvet-tork ve temas işaretleri) ve sensör tablosu (tür, hız, konu, gürültü, bağ); **ışıklar** (yönlü ışınlar, spot konileri, nokta ışık menzilleri) ve ışık tablosu; dünya ayarları (fizik profilleri, yerçekimi, manyetik alan, atmosfer, rüzgâr, sahne, jeodezik başlangıç noktası, açılış görünümü olarak GUI kamerası); betiklenmiş yörüngelerinde yürüyen **aktörler** (oynat, zaman kaydırıcısı); popülasyonlar (ızgara, rastgele, düzgün, doğrusal; 1.000 kopya akıcı kalır); kayıtlı `<state>` pozları; eylemsizlik gösterimi (kütle merkezi + eşdeğer kutu); eklenti parametre ağacı; Gazebo Classic ile Gazebo Sim ayrımı; 3D seçimle bağlantılı aranabilir içerik ağacı; çizilmeyen öğelerin sayısı. Kimya SD dosyaları [alan menüsüyle](#alan-menüsü), ikili `.sdf` dosyaları dosya bilgisi olarak açılır |
| OpenUSD (Isaac Sim) | `.usd` `.usda` `.usdc` `.usdz` | three.js USD yükleyicisi (ikili USDC dahil) + kendi USDA ayrıştırıcımız ve sahne birleştirme (alt katmanlar, referanslar, payload'lar, varyantlar): 3D görünüm (upAxis, metersPerUnit), aranabilir prim ağacı, fizik (artikülasyonlar, katı cisimler, çarpıştırıcılar, eklem sınırları, sürücüler, PhysX), sahne üst verileri; dış katmanlar ve dokular 📁 ile |
| ROS günlükleri (rosbag) | `.bag` `.mcap` `.db3` `.db3.zstd` `.mcap.zstd` | Kendi okuyucularımız: ROS 1 bag (sıkıştırılmamış, bz2 ve lz4 parçaları), MCAP (lz4 ve zstd parçaları; ros1, CDR, JSON ve Protobuf mesajları), ROS 2 rosbag2 SQLite (tanımları saklanmamış Iron öncesi bag dosyaları yerleşik mesaj tanımlarıyla çözülür). Mesaj türüne göre paneller: sayısal alanların zaman serisi grafikleri, görüntü, sıkıştırılmış görüntü ve derinlik oynatma (H.264 WebCodecs ile), LaserScan, 3B PointCloud2, yol ve odometri yörüngeleri, OccupancyGrid haritaları, tf ağacı, günlük ve mesaj tabloları. Tek zaman çizelgesinde **eşzamanlı oynatma** (oynat, adım, hız, sarma; bir grafiğe veya tablo satırına tıklamak oraya gider). File Preview paneli aralık okuyarak birkaç GB’lık bag dosyalarını da açar. Mesaj tanımları `.msg` biçiminde ve ROS 2 IDL olarak okunur; tamamı zstd ile sıkıştırılmış `.db3.zstd` ve `.mcap.zstd` bellekte açılır (en fazla 2 GiB). Birkaç GB’lık bag dosyaları: [Large File eklentisi](https://github.com/hangams84/orca-file-preview-largefile-extention) 45 MB altında bir özet MCAP (tüm süre özeti, zaman aralığı, konu seçimi, bölünmüş rosbag2 klasörleri birleştirilir) yazar ve bu önizlemede açılır |

</details>

<details><summary><b>Simülasyon ve dinamik</b> — MuJoCo · Simulink · Adams · RecurDyn · CoppeliaSim · Webots · Protocol Buffers · XML</summary>

| Biçim | Uzantılar | Motor · gösterilenler |
| --- | --- | --- |
| MuJoCo (MJCF) | `.mjcf` `.xml` | Kendi MJCF okuyucumuz + robot sahnesi (three.js): gövde ağacı, varsayılanlar ve sınıflar (`<default>`), tüm geom türleri, `<include>`, 📁 ile mesh'ler ve dokular, eklem kaydırıcıları, anahtar kareler, aktüatör, sensör, tendon, eşitlik ve temas tabloları. Hiçbir şey simüle edilmez |
| MATLAB Simulink | `.slx` `.mdl` | Kendi okuyucumuz (SLX paketleri, metin MDL): SVG blok diyagramları, iz menüsüyle (breadcrumb) alt sistemler arasında gezinme, blok denetleyicisi (parametreler), çözücü ayarları, küçük resim. Stateflow grafikleri listelenir, çizilmez. Modeldeki hiçbir şey çalıştırılmaz |
| Adams | `.adm` | Kendi Adams/Solver veri kümesi okuyucumuz: parçalar, işaretçiler, eklemler, hareketler ve kuvvetler, 3D GRAPHICS şekilleri, eklem kaydırıcıları ve tablolar. İfadeler (`FUNCTION=`) hesaplanmaz. Adams View ikili dosyaları (File Preview panelinde `.bin`) yalnızca dosya bilgisi gösterir |
| RecurDyn | `.rdyn` | Yalnızca dosya bilgisi (kapsayıcı, sürüm dizgeleri, gömülü resimler): düzeni yayımlanmamıştır |
| CoppeliaSim | `.ttt` `.ttm` | Kendi okuyucumuz: başlık bilgileri, nesne ağacı, küçük resim, kurtarılabildiği yerlerde şekil mesh'leri. Eklemler sabit çerçeveler olarak gösterilir |
| Webots | `.wbt` `.proto` | Kendi okuyucumuz + robot sahnesi: sahne ağacı, sınırlarıyla eklemler, cihazlar (kameralar, lidarlar, sensörler), DEF/USE, 📁 ile açılan yerel PROTO'lar, eksik veya web PROTO'ları etiketli yer tutucu kutular olarak. PROTO şablon kodu çalıştırılmaz |
| Protocol Buffers · XML | `.proto` `.xml` | Protocol Buffers şema ağacı (paket, mesajlar, alanlar, oneof'lar, enum'lar, servisler); aranabilir genel XML öğe ağacı. Aynı uzantıyı kullanan diğer biçimler: [alan menüsü](#alan-menüsü) |

</details>

<details><summary><b>Oyun motorları</b> — Unity · Unreal Engine</summary>

| Biçim | Uzantılar | Motor · gösterilenler |
| --- | --- | --- |
| Unity | `.unity` `.prefab` `.asset` `.mat` `.anim` `.controller` `.meta` `.unitypackage` | Kendi Unity YAML okuyucumuz: denetçili hiyerarşi, transform'ların 3D yerleşimi (yerleşik temel şekiller, malzeme renkleri, prefab örnekleri), malzemeler, animasyon eğrisi grafikleri, durum makinesi diyagramı, `.meta` içe aktarma ayarları, ikili SerializedFile başlığı/türleri/nesneleri, önizleme resimli paket dosya ağacı ve yerinde açılan içerilen varlıklar; FBX, OBJ, DAE ve glTF model dosyalarındaki gerçek ağlar (📁 veya paket içinde; alt ağ `.meta` fileID’sine göre seçilir) |
| Unreal Engine | `.uasset` `.umap` `.uproject` `.uplugin` | Kendi paket okuyucumuz (UE4 ve UE5 düzenleyicisinin kaydettiği dosyalar): paket özeti, küçük resimler, ad/içe aktarma/dışa aktarma tabloları, bir seviyedeki aktörler, yumuşak referanslar, varlık kaydı; proje ve eklenti tanımları (modüller, eklentiler). Pişirilmiş paketler ve IoStore yalnızca bildirilir |

</details>

<details><summary><b>Veri ve yapay zekâ</b> — yapay zekâ modelleri · NumPy · nokta bulutları · vokseller · haritalar/CBS</summary>

| Biçim | Uzantılar | Motor · gösterilenler |
| --- | --- | --- |
| Yapay zekâ modelleri (PyTorch) | `.pt` `.pth` `.ckpt` `.chkpt` `.pt2` `.ptl` `.safetensors` | **Hiçbir kodu çalıştırmayan** kendi pickle yorumlayıcımız: state_dict, bütün olarak kaydedilmiş modüller, TorchScript, torch.export, Lightning checkpoint'leri, eski pickle dosyaları ve safetensors. Yedi görünüm (**operatör grafı**, modül ağacı, katman tablosu, parametre haritası, çıkarsanan mimari diyagramı, **tensör denetleyicisi**, checkpoint bilgileri) ve SVG/PNG/JSON/Markdown dışa aktarma. File Preview paneli dosyaları bayt aralıkları hâlinde okur; birkaç GB'lık dosyaları ve içeriğinden tanınan bin ve pkl dosyalarını da açar |
| Yapay zekâ modelleri (ONNX, TFLite, GGUF, Keras, NumPy) | `.onnx` `.tflite` `.gguf` `.keras` `.h5` `.hdf5` `.npy` `.npz` | Aynı görünümler: ONNX, TFLite ve Keras operatör grafları, GGUF meta verileri ve kuantize edilmiş tensör değerleri (Q4_K vb.), HDF5 ve NumPy dizileri. ONNX harici verileri 📁 klasörüyle bağlanır |
| NumPy veri görünümleri | `.npy` `.npz` | Derinlik haritaları ve 2B diziler renk haritalı görüntü olarak (değer aralığı, geçersiz sayılan 0/NaN, işaretçi altındaki değer); RGB(A) görüntüler; N×3+ nokta bulutları; kesit kaydırıcısı ve dilimlerle D×H×W vokseller (tensör görünümlerinin yanında) |
| Nokta bulutları | `.pcd` `.las` `.laz` (ve yalnızca nokta içeren `.ply`) | Kendi PCD (ascii, binary, binary_compressed) ve LAS 1.0–1.4 okuyucularımız + laz-perf (WebAssembly): RGB, yükseklik, yoğunluk, ASPRS sınıfı, dönüş numarası, GPS zamanı veya ek alanlara göre renk; nokta boyutu; başlık, VLR'ler, koordinat sistemi ve alan istatistikleri; büyük bulutlar düzgün biçimde seyreltilir |
| Vokseller | `.vox` | MagicaVoxel: yalnızca görünen yüzleri çizilen voksel ağları; palet, sahne yerleşimleri, malzemeler ve katmanlar |
| Harita / CBS verileri | `.geojson` `.topojson` `.kml` `.kmz` `.gpx` `.shp` `.dbf` `.gpkg` `.qgs` `.qgz` | Kendi okuyucularımız + proj4 (koordinat sistemleri) + sql.js (GeoPackage): katman katman vektör harita (kaydırma/yakınlaştırma, koordinat ağı, ölçek çubuğu), tıklayınca öznitelik penceresi, sıralanabilir ve süzülebilir öznitelik tablosu, GPX yükseklik profili, Kore koordinat sistemleri (EPSG:5186 …), CP949 öznitelikleri, QGIS projelerinin katmanları ve stilleri. Shapefile yan dosyaları ve QGIS verileri 📁 ile. Altlık harita yok (ağ yok) |

</details>

<details><summary><b>Kimya</b> — PDB/PDBQT · MOL2 · MDL molfile/SD · SMILES</summary>

| Biçim | Uzantılar | Motor · gösterilenler |
| --- | --- | --- |
| PDB · PDBQT | `.pdb` `.pdbqt` | Kendi okuyucumuz: modeller, zincirler, HELIX/SHEET ikincil yapısı, CONECT kayıtlarından veya atom uzaklıklarından bağlar, B faktörleri. PDBQT: kısmi yükler, AutoDock atom türleri, torsiyon ağacı, bağlanma afiniteleriyle Vina pozları. İkili Microsoft hata ayıklama sembolü `.pdb` dosyaları dosya bilgisi gösterir |
| MOL2 | `.mol2` | Birden çok molekül içeren Tripos MOL2: atom türleri, kısmi yükler, bağ dereceleri, kalıntılar |
| MDL molfile · SD dosyası | `.mol` `.sdf` | V2000 ve V3000 molfile'lar, veri öğeli SD dosyaları (kayıt tablosu). `.sdf`, Gazebo SDFormat'tan [alan menüsüyle](#alan-menüsü) ayrılır |
| SMILES | `.smi` `.smiles` | 2D yapı yerleşimli (koordinatlar üretilir) kendi SMILES ayrıştırıcımız |

**Görünümler**: 3D (top-çubuk, çubuk, uzay dolgu, tel, cartoon; elemente, zincire, kalıntıya, ikincil yapıya, B faktörüne, yüke veya
torsiyon dalına göre renk; ayrıntılar için bir atomun üzerine gelin veya tıklayın; uzaklık ölçümü), 2D SVG yapı, sıralanabilir tablolar
(kayıtlar/pozlar, atomlar, kalıntılar, zincirler, bağlar, özellikler), bilgi (Hill formülü, molekül ağırlığı, sayılar, yük).

</details>

<details><summary><b>Tıbbi görüntüleme</b> — DICOM · NIfTI · NRRD · MetaImage</summary>

| Biçim | Uzantılar | Motor · gösterilenler |
| --- | --- | --- |
| DICOM | `.dcm` | Kendi okuyucumuz: açık ve örtük VR, big endian, deflated, diziler (sequence), özel etiketler, karakter kümeleri (Korece dahil), çok kareli ve enhanced nesneler. Çözülen aktarım sözdizimleri: sıkıştırılmamış (LE, BE), deflated, kayıpsız RLE, JPEG baseline, kayıpsız JPEG (JPEG 2000, JPEG-LS, HTJ2K ve MPEG başlığı ve bir mesajı gösterir). 📁 klasöründen kesit konumu sırasına göre birleştirilen seriler (seri seçici), DICOMDIR ağacı. File Preview paneli `DICOMDIR` ve uzantısız DICOM dosyalarını da açar |
| NIfTI · ANALYZE | `.nii` `.nii.gz` | NIfTI-1/2, tüm veri türleri, sform/qform yönelimi, 4D/5D. File Preview paneli `.hdr`/`.img` çiftlerini de açar (NIfTI, ANALYZE 7.5) |
| NRRD | `.nrrd` `.nhdr` | Ekli ve ayrık veri (`.nhdr` + 📁 ile veri dosyası); raw, gzip, bzip2, ascii ve hex kodlamaları |
| MetaImage | `.mha` `.mhd` | Tek dosyalı `.mha`; `.mhd` + `.raw`/`.zraw` veri dosyası (📁 ile) |

**Görünümler**: üç dik düzlem, tek düzlem veya 3D ile 2×2 (kesitler veya döndürülebilir MIP); bağlantılı artı imleci; ön ayarlı
pencere/seviye (dosyadan, BT beyin, karın, akciğer, kemik, mediasten, otomatik, tam); renk haritaları; yakınlaştırma ve kaydırma;
işaretçi altındaki değer ve LPS/RAS mm; yönelim harfleri; zaman kaydırıcısı; uzaklık ölçümü; bilgi (boyutlar, aralık, yönelim,
histogram); aranabilir etiket tablosu (2.434 etiketlik sözlük). Örnekler sentetik fantomlardır; hasta verisi yoktur.

</details>

<details><summary><b>3D baskı ve CNC</b> — G-code · ikili G-code · dilimlenmiş 3MF · CNC programları</summary>

| Biçim | Uzantılar | Motor · ne görürsünüz |
| --- | --- | --- |
| G-code (3D yazıcılar) | `.gcode` `.g` `.gco` | Kendi yorumlayıcı: G0/G1, G2/G3 yayları (I/J ve R), mutlak ve göreli konum ve ekstrüzyon (G90/G91, M82/M83, G92), inç/mm, firmware geri çekme (G10/G11), takım değişimi. Katmanlar dilimleyici yorumlarından veya Z’den, özellikler dilimleyici yorumlarından (PrusaSlicer, Cura, Simplify3D ve Bambu Studio/OrcaSlicer biçemleri). Özellik, hız, katman yüksekliği, genişlik, ekstruder, fan, sıcaklık veya katmana göre renk; boş hareketleri göster/gizle; katman aralığı kaydırıcıları; kod listesine iki yönlü bağlı oynat/kaydır simülasyonu (bir satıra veya takım yoluna tıklayın); gömülü küçük resimler (PNG, JPG, QOI), dilimleyici ayarları ve istatistikler |
| İkili G-code | `.bgcode` | İkili G-code biçimi için kendi okuyucu: heatshrink ve MeatPack çözme, CRC denetimi, meta veriler ve küçük resimler; G-code gibi çizilir |
| Dilimlenmiş 3MF | `.gcode.3mf` | Her plakanın G-code’u (`Metadata/plate_N.gcode`); plaka seçici, plaka resimleri ve dilimleme bilgisindeki filament renkleriyle |
| CNC programları | `.nc` `.ngc` `.mpt` `.mpf` `.spf` `.tap` `.cnc` | Lehçe algılamalı kendi yorumlayıcı: Fanuc/ISO (O numaraları, M98/M99 alt programları, IF/GOTO/WHILE içeren makro değişkenleri, açılmış sabit çevrimler G73/G81–G89, torna programları), LinuxCNC (o-word alt yordamları ve döngüleri, numaralı ve adlı parametreler, ifadeler), Sinumerik (R parametreleri, DEF değişkenleri, IF/FOR/WHILE/REPEAT, CR= yayları, TRANS/ROT çerçeveleri, açılmış CYCLE81–89, diğer çevrimler işaretçi olarak). Hızlı hareketler ve kesmeler ayrı renklerde, G17/G18/G19 düzlemlerinde yaylar, iş sıfırı kaydırmaları, inç/mm, her takıma bir renk veren takım listesi, işleme sınırları, çevrim süresi, vurgulu kod listesi, ilerleme kaydırıcısı ve çizilmeyen her sözcük için bir uyarı. NetCDF verisi olan bir `.nc` dosyası boyutlarını, değişkenlerini ve özniteliklerini gösterir |

**Dilimleyici projeleri** (Bambu Studio, OrcaSlicer ve PrusaSlicer `.3mf` dosyaları; 3D ve CAD satırı): tablalarıyla plakalar (plaka seçici, tüm plakalar), parçaları, değiştiricileri, negatif parçaları ve destek engelleyicileriyle nesneler, ekstruder ataması ve boyanmış renkler (her üçgenin baskın filamenti), filamentler, baskı ayarları özeti ve plaka küçük resimleri. 3MF Production Extension dosyaları (`3D/Objects/*.model` içindeki bileşenler) birleştirilir. `.mpt` için belgelenmiş tek bir sahip yoktur: ISO G-code programı olarak okunur, lehçe içerikten anlaşılır. CNC çevrim süreleri 5.000 mm/dk hızlı hareket varsayar.

</details>

### Alan menüsü

Aynı uzantıyı birden çok alan kullandığında önizleme, içeriğin işaret ettiği alanı açar ve diğerlerini araç çubuğundaki **Field**
(Alan) seçicisinde sunar. Seçiminiz her dosya için hatırlanır.

- `.sdf`: Robotik · Gazebo SDFormat / Kimya · MDL SD dosyası
- `.xml`: MuJoCo MJCF / URDF / Gazebo SDFormat / XML ağacı
- `.proto`: Webots PROTO / Protocol Buffers şeması
- `.mdl`: Simulink modeli / diğer (Source engine modeli ve benzerleri: dosya bilgisi)
- `.bin` (File Preview paneli): yapay zekâ modeli ağırlıkları / Adams View ikili dosyası

## Büyük dosyalar

Orca, bir eklenti düzenleyicisine bir dosyanın **en fazla 50 MB**'ını verir (görseller ve PDF'ler hariç; eklentiler bunu değiştiremez,
bkz. [stablyai/orca#46775](https://github.com/stablyai/orca/issues/46775)). Daha büyük dosyaları File Preview panelinde veya ayrı
Large File eklentisiyle açın.

| Nerede | Boyut | Nasıl |
| --- | --- | --- |
| Orca düzenleyici sekmesi | 50 MB'a kadar | dosya olduğu gibi açılır |
| **File Preview paneli** (sağ kenar çubuğu) | 1 GB'a kadar · aralık okunan biçimlerde (ROS bag dosyaları, yapay zekâ modelleri) boyut sınırı yok | aynı işleyiciler; yalnızca gereken bayt aralıkları okunur |
| [Large File eklentisi](https://github.com/hangams84/orca-file-preview-largefile-extention) (ayrı eklenti) | birkaç GB | en fazla 45 MB'lık bir önizleme (özet MCAP, sadeleştirilmiş 3D …) yazar ve onu açar |

G-code ve CNC programları File Preview panelinde her boyutta açılır: dosya aralıklar hâlinde okunur, art arda gelen kısa hareketler birleştirilir ve kod listesi ilk 50.000 ve son 20.000 satırı tutar.

STEP dosyaları gzip ile sıkıştırılıp `.stpz` olarak da açılabilir (STEP genellikle 5–8 kat küçülür): `gzip -c model.step > model.stpz`.

### File Preview paneli

Sağ kenar çubuğunda **File Preview** panelini açın ve "Open file…", "Open folder…" düğmelerini ya da sürükleyip bırakmayı kullanın:
dosya aynı işleyicilerle, Orca düzenleyicisinin 50 MB sınırı olmadan gösterilir (yalnızca işleyicilerin kendi sınırları geçerlidir,
en fazla 1 GB) ve çalışma alanı dışındaki dosyalar da açılabilir. Birlikte açılan dosyalar eşlik eden dosya olarak kullanılır. Panel ek izin gerektirmez.

## Eşlik eden dosyalar (📁 veya sürükleyip bırakma)

Orca, düzenleyiciye yalnızca açtığınız dosyayı verir. Araç çubuğundaki 📁 düğmesiyle bir klasör seçin (tek tek dosya seçmek için
Shift tuşunu basılı tutun) veya dosyaları önizlemenin üzerine bırakın; eklenti bu dosyaları korumalı alan çerçevesi içinde okur:

| Önizleme | Klasör veya bırakılan dosyalarla eklenenler |
| --- | --- |
| Robot (URDF/xacro) | Mesh'ler (STL, dokulu DAE, `.mtl` dosyalı OBJ, glTF) yer tutucuların yerini alır, eklem pozu korunur; `xacro:include` çözümlenir (`$(find pkg)`, göreli yollar, iç içe). SDF: `<include>` modelleri (`model://`, göreli yollar, `model.config`) ve yükseklik haritası görüntüleri. Fuel ve diğer web adresleri listelenir, asla indirilmez |
| 3D | OBJ malzemeleri ve dokuları, glTF'nin harici `.bin` dosyaları ve görselleri, DAE dokuları |
| CAD çizimi (DXF) | Dış referanslar (xref) `XREF\|katman` olarak eklenir, IMAGE nesneleri çizilir |
| KiCad | Örnek başına referans tanımlayıcılarıyla alt sayfalar arasında gezinme, `.kicad_pro` → şema ve kart, özel `.kicad_wks` çizim çerçevesi |
| Altium | `.PrjPcb` → şemalar, kartlar ve kütüphaneler önizlemede açılır; sayfa sembolleri alt sayfalarını açar; hiyerarşi `.PrjPcbStructure` dosyasından |
| SolidWorks | Kayıtlı yerleşimlerden **3D montaj** (2015 ve sonrası dosyalar parça dosyası gerektirmez; 2014 ve öncesi dosyalar verilen parçaları kullanır) |
| EPLAN | Makrolar çizilir (`.ema` `.emp`, `.edz` içindeki makrolar); `.elk` + `.edb` klasörü → proje özellikleri, sayfalar, parça listesi |
| Tıbbi görüntüleme | DICOM seri klasörü → kesit konumuna göre istiflenmiş, seri seçicili bir hacim (en fazla 1 GB); `.mhd`, `.nhdr` ve `.hdr` dosyalarının veri dosyaları (`.raw` `.zraw` `.img` …) |
| Simülasyon (MuJoCo · Webots) | MJCF `<include>` dosyaları, mesh'ler (STL, OBJ) ve doku görüntüleri; yerel Webots PROTO dosyaları yer tutucu kutuların yerini alır |

## Kurulum · güncelleme · kaldırma

### Orca uygulamasından (önerilen)

[Hızlı başlangıç](#hızlı-başlangıç) bölümündeki dört adımı izleyin (Orca **1.4.252** veya üzeri). Ekran görüntülü adım adım kılavuz:
[docs/install-guide/tr.md](docs/install-guide/tr.md)

<!-- install-guide-thumbs -->
<a href="docs/install-guide/tr.md"><img src="docs/install-guide/tr/05-from-git-url.png" width="32%" alt="5"><img src="docs/install-guide/tr/08-install.png" width="32%" alt="8"><img src="docs/install-guide/tr/10-enable.png" width="32%" alt="10"></a>

`.dwg` ve `.dwt` için `https://github.com/hangams84/orca-file-preview-dwg.git` adresini aynı yöntemle kurun.

### Komut satırından

```sh
# GitHub'dan en son sürümü kurun (Orca 1.4.252+). Orca istenen erişimi ve onay parmak izini yazdırır.
orca plugin install https://github.com/hangams84/orca-file-preview
orca plugin install https://github.com/hangams84/orca-file-preview --approve <fingerprint>
# Belirli bir sürüm: https://github.com/hangams84/orca-file-preview#v1.0.2

# Veya yerel bir klasörden
orca plugin install ./plugin
```

### Yürütülebilir dosyalar ve betikler

Bunları [GitHub Releases](https://github.com/hangams84/orca-file-preview/releases) sayfasından indirin. Orca 1.4.248 veya üzerinin
kurulu olduğu ve en az bir kez çalıştırılmış bir bilgisayar gerekir; yönetici hakları gerekmez. Tüm yükleyiciler Orca'nın istediği
izinleri gösterir ve onayı ancak siz kontrol ettikten sonra verir.

| İşletim sistemi | Yürütülebilir dosya | Betikler (zip veya tar.gz paketi) |
| --- | --- | --- |
| Windows 10/11 | `FilePreviewSetup-<sürüm>.exe` (menü: kur · güncelle · kaldır · durum) | `installer\windows\install.cmd` |
| macOS | `File-Preview-Setup-<sürüm>-macos.zip` → *File Preview Setup.app* | `installer/macos/Install File Preview.command` |
| macOS · Linux | `sh file-preview-setup-<sürüm>.run [install\|update\|uninstall\|status]` | `sh installer/linux/install.sh` (Linux) |

- Yürütülebilir dosyalar imzalı değildir. Windows SmartScreen dosyayı engellerse *Ek bilgi* → *Yine de çalıştır*'ı seçin; macOS'te
  Gatekeeper'ı aşmak için Control tuşu basılıyken tıklayıp *Aç*'ı seçin.
- Orca 1.4.248–1.4.251 sürümlerinde `plugin install` komutu yoktur; bu nedenle yükleyiciler klasörü `plugin dev load` ile geliştirme
  eklentisi olarak kaydeder. Bu klasörü silmeyin.
- Orca Windows 10 veya üzerini gerektirdiğinden yükleyiciler Windows 7/8'de kurulumu açıklayıcı bir mesajla reddeder.

Tüm seçenekler: [installer/README.md](installer/README.md)

### Güncelleme ve kaldırma

| Kurulum yolu | Güncelleme | Kaldırma |
| --- | --- | --- |
| Orca uygulaması · CLI (anahtarı `orca plugin list` ile bulun) | `orca plugin update <anahtar>` | `orca plugin uninstall <anahtar>` |
| Yürütülebilir dosyalar | `FilePreviewSetup-<sürüm>.exe` menüsü veya `/update` · `file-preview-setup-<sürüm>.run update` · macOS'te *File Preview Setup.app* | aynısı, `/uninstall` · `uninstall` ile |
| Betikler | `installer\windows\update.cmd` · macOS `Update File Preview.command` · `sh installer/linux/update.sh` | `uninstall.cmd` · `Uninstall File Preview.command` · `sh installer/linux/uninstall.sh` |

Git URL'si ile yapılan kurulum, güncellendiğinde en yeni sürüm etiketine geçer. Yürütülebilir dosyalar ve betikler bu deponun GitHub'daki
en son sürümünü denetler, paketi indirir, SHA-256 değerini doğrular ve onayınızdan sonra yeniden kurar; önceki sürüm saklanır. `--check`
(Windows'ta `-Check`) kurulum yapmadan yalnızca denetler.

## Rust çekirdeği

File Preview'un yoğun hesaplama çekirdekleri — LZ4, zstd, bzip2 ve xz gibi sıkıştırma açma işlemleri, doku ve görüntü dönüştürme,
nokta bulutları — WebAssembly'ye derlenmiş bir Rust modülünde, `fpcore.wasm` içinde çalışır (kaynak kodu `rust/` altında). File
Preview ve Large File eklentisi aynı modülü paylaşır.

- Her çekirdek TypeScript sürümünü yedek olarak korur ve ikisinin çıktısı birebir aynı olmalıdır (`node tools/rust-parity.mjs` ile denetlenir).
- Çekirdek listesi ve performans ölçümleri: [docs/rust-core.md](docs/rust-core.md)

## Sınırlamalar

- **50 MB düzenleyici sınırı**: Orca, bir eklenti düzenleyicisine bir dosyanın en fazla 50 MB'ını verir. Daha büyük dosyaları
  [File Preview paneli](#file-preview-paneli) ile veya Large File eklentisiyle açın ([Büyük dosyalar](#büyük-dosyalar)). Eklentinin
  kendisi 1 GB'a kadar kabul eder.
- **Önce Kaynak görünümünde açılan biçimler**: `.txt` `.csv` `.tsv` `.html` `.htm` dosyalarını Orca kendisi açtığı için önce **Kaynak**
  görünümü gelir. **Önizleme**'yi sekmenin sağ üst köşesindeki görünüm değiştiriciden seçin.
- **UTF-8 olmayan metin (EUC-KR …)**: Orca bunu UTF-8 olarak çözüp ilettiği için karakterler � olur. Önizlemenin üstündeki bildirim
  çubuğunda **Open the original file…** ile aynı dosyayı seçin ya da [File Preview paneli](#file-preview-paneli) içinde açın; dosya kendi kodlamasıyla görünür.
- **CAD motorunun kaldırabildiği boyut**: OpenCascade ile açılan STEP dosyalarında pratik üst sınır yaklaşık 200 MB'tır.

<details><summary>Daha fazlası: kodlamalar, CAD ölçümleri, biçime göre çizilmeyenler, test kapsamı</summary>

- **UTF-8 olmayan metin dosyaları**: Orca'nın düzenleyici sekmesi ilk 8 KB'ında NUL baytı olmayan bir dosyayı metin sayar ve UTF-8
  olarak çözüp iletir. EUC-KR (CP949), Shift_JIS vb. ile kaydedilmiş `.txt` `.csv` `.html` `.dxf` (R12) dosyalarında karakterler bu
  adımda � olur ve eklenti onları geri getiremez. **Save as UTF-8…** (masaüstü) bir UTF-8 kopyası yazar (CSV, Excel'in istediği BOM ile;
  HTML, charset bildirimi değiştirilerek; kod sayfasını koruması gereken DXF hariç). Komut satırında:
  `iconv -f CP949 -t UTF-8 in.csv > out.csv` · PowerShell 7: `Get-Content in.csv -Encoding 949 | Set-Content out.csv -Encoding utf8BOM`.
- **CAD motorunun kaldırabildiği boyut**: OpenCascade (32 bit WebAssembly, en fazla 4 GB bellek). Çok parçalı sentetik montajlarda
  ölçümler: 61 MB 1,5 dk · 189 MB 14 dk · 343 MB 30 dk içinde bitmez · 412 MB'ta bellek yetmez.
- **Çizilmeyenler**:
  - EPLAN: şema sayfaları (EPLAN'a özgü ikili nesne deposu, `.eod`/`.eox`) ve sembol kütüphanesi grafikleri.
  - Altium Designer: biçimler belgelenmemiştir; okuyucular kamuya açık biçim açıklamalarını izler ve bir betikle üretilen sentetik örneklerle ve 671 açık dosyayla (hatasız) test edildi. Çizilmeyenler: 3D gövdeler ve 3D görünüm, dökülmemiş poligon dış hatları ve yeni kayıt türlerindeki şema nesneleri (bir notta sayılır). ASCII PCB dosyaları desteklenmez ve netler sayfa başına hesaplanır (hiyerarşi boyunca bağlantı yok).
  - SolidWorks: kesin B-rep geometrisi ve çizim görünüşleri yeniden çizilmez, bunların yerine kayıtlı resimler gösterilir. Gizli ve
    bastırılmış bileşenler yalnızca listede gösterilir.
  - draw.io: pakete dahil olmayan şablon (stencil) kütüphaneleri (`mxgraph.aws4.*` vb.) şablon adını taşıyan kesik çizgili bir kutu
    olarak, uzak görseller ise yer tutucu olarak gösterilir.
  - Visio: formüller hesaplanmaz (kayıtlı değerler kullanılır). İkili `.vsd` desteklenmez (bilgilendirici bir mesaj gösterilir).
  - DWF: okuyucunun işleyemediği çizim komutları içeren paftalar için pakette kayıtlı küçük resim ve bir uyarı gösterilir.
  - DWG (ayrı eklenti): 3D katılar ve bölgeler (ACIS), raster görsel içeriği, OLE nesneleri ve xref'ler çizilmez; bir notta listelenir.
  - ROS: XCDR2/PL_CDR kodlamaları, IDL union, map ve `@mutable` türleri ile ROS 1 bag v1.2 bunun yerine bir uyarı gösterir. Grafikler konu başına en fazla 8.000 nokta örnekler.
  - Office: PPTX'teki grafikler ve SmartArt ile elektronik tablolardaki hücre stilleri basitleştirilir; elektronik tablolarda ilk
    20.000 satır gösterilir. `.hwp` içindeki denklemler, grafikler ve OLE nesneleri etiketli kutular olarak gösterilir.
  - Gazebo SDFormat: `<state>` içindeki eklem açıları uygulanmaz, aktörlerin iskelet animasyonları oynatılmaz (aktörler yalnızca
    yörüngeleri boyunca hareket eder) ve DEM yükseklik haritaları okunmaz. Dosyadaki ışıklar çizilir ancak 3D görünümü aydınlatmaz.
    Fuel ve diğer web URI'lerindeki modeller listelenir, asla indirilmez.
  - Kimya: ikincil yapı yalnızca HELIX/SHEET kayıtlarından gelir (DSSP yok). Kafes yapıların 2D yerleşimi yaklaşıktır. 1,5 milyon
    PDB atomu, 50.000 SD kaydı veya 100.000 SMILES satırının ötesinde yalnızca ilk bölüm okunur ve önizleme bunu belirtir.
  - Tıbbi görüntüleme: eğik hacimler en yakın dik düzlemlerde gösterilir. DICOM serileri 1 GB ile sınırlıdır ve 1 GB'ı aşan `.nii.gz`
    dosyaları reddedilir. JPEG 2000, JPEG-LS, HTJ2K ve MPEG DICOM dosyaları yalnızca başlığı gösterir.
  - Simülasyon ve dinamik: hiçbir model simüle edilmez. Simulink Stateflow grafikleri yalnızca listelenir, Webots PROTO şablonları
    çalıştırılmaz, Adams View ikili dosyaları (`.bin`) ve RecurDyn (`.rdyn`) yalnızca dosya bilgisi gösterir. CoppeliaSim eklemleri sabit
    çerçeveler olarak gösterilir; `.ttt`/`.ttm` düzeni açık kaynak kütüphaneden tersine mühendislikle çıkarılmıştır ve CoppeliaSim'in
    kaydettiği dosyalarla henüz doğrulanmamıştır.
  - 3D baskı ve CNC: takım yarıçapı telafisi (G41/G42), döner eksenler ve torna kaba işleme çevrimleri (G70–G76, diğer Sinumerik çevrimleri) hesaplanmaz; programlanan yol veya bir işaretçi uyarıyla çizilir. 3MF’teki boyanmış üçgenler içlerindeki deseni değil baskın rengi gösterir. Şifreli ikili G-code çizilmez; Heidenhain programları: yalnızca doğrular ve daireler.
- **Test kapsamı**: mobil istemciler gerçek cihazlarda değil, tarayıcı test düzeneğiyle (telefon profilleri, WebKit, eski motor modu) test edildi.
  MuJoCo, Simulink, Adams, RecurDyn, CoppeliaSim ve Webots okuyucuları henüz bu araçların kaydettiği dosyalarla değil, yalnızca
  betiklerle üretilmiş sentetik örneklerle test edildi. Kimya ve tıbbi görüntüleme örnekleri de sentetiktir (tıbbi görüntüler
  fantomdur, hasta verisi içermez).

</details>

## Uyumluluk (CI)

Orca **1.4.248** veya üzeri; Git URL'si ile kurulum için **1.4.252** veya üzeri. Uyumluluk CI'ı her Orca sürümünü Ubuntu, macOS ve
Windows'a sıfırdan kurar, ardından eklentiyi kurup test eder. Sonuç tablosu (Orca sürümü × işletim sistemi) yalnızca tek bir yerde,
Korece README'de tutulur: [Orca uyumluluğu (CI)](README.md#ci-matrix).

### İşletim sistemine göre testler

Gerçek Orca'nın (1.4.258) temiz kurulumu, ardından eklenti kurulumu → doğrulama → birim testleri → her test dosyasının açılması → görüntülerin yakalanması.

| Ortam | Çalıştırma | Sonuç |
| --- | --- | --- |
| Ubuntu 22.04 / 24.04 / 26.04 | `bash tools/platform-test/run-docker.sh 22.04 24.04 26.04` (WSL2 veya Linux üzerinde Docker, Xvfb) | 9/9 · 9/9 · 9/9 (26.04.1, Orca 1.4.277) |
| macOS 15 (arm64) | GitHub Actions `platform-macos` iş akışı (`gh workflow run platform-macos --ref ci/macos-orca`) | 12/12 |
| Windows 11 | `node tools/verify.mjs --round <n>` (kurulu Orca uygulaması) | 10/10 |

Kanıtlar: `docs/evidence/platforms/` (summary.md, contact-sheet.png, ekran görüntüleri, günlükler)

## Geliştirme

```sh
npm ci
npm run vendor                 # üçüncü taraf kütüphaneleri plugin/vendor içine paketle
node tools/build-rust.mjs      # rust/fpcore → plugin/vendor/fpcore ve largefile-plugin/vendor/fpcore (rustup gerekir)
node tools/rust-parity.mjs     # Rust çekirdeklerinin ve TypeScript yedeklerinin aynı çıktıyı verdiğini denetle
orca plugin dev load plugin --approve <fingerprint>
npm run typecheck
node tools/harness/run.mjs --only docx,pdf --profiles desktop-dark,mobile-light
node tools/verify.mjs --round <n> && node tools/build-docs.mjs
node tools/check-readmes.mjs   # 11 README'nin dil çubuğunu, bağlantılarını ve biçim tablolarını denetle
```

### Depo yapısı

```text
plugin/            dağıtılan eklenti (orca-plugin.json, editor/, panel/, vendor/)
rust/              Rust hesaplama çekirdeği fpcore (tools/build-rust.mjs ile WebAssembly'ye derlenir)
largefile-plugin/  Large File eklentisinin kaynak kodu (MIT, ayrı eklenti)
dwg-plugin/        File Preview DWG kaynak kodu (GPL-3.0-or-later, ayrı eklenti)
installer/         Windows · macOS · Linux kurulum betikleri
samples/           test dosyaları ve örnek galerisi (tools/make-samples.py vb.)
tools/harness/     Orca benzeri CSP ve sahte ana makineli tarayıcı test düzeneği (Playwright)
tools/verify.mjs   doğrulama turu çalıştırıcısı (tsc, validate, birim testleri, 4 düzenek profili, fuzzing, Orca uygulaması ekran görüntüleri)
docs/              geliştirme ve doğrulama belgeleri (README.md, index.html, evidence/, release-notes/, rust-core.md)
```

Doğrulama kayıtları ve ekran görüntüleri: [docs/README.md](docs/README.md) · [docs/index.html](docs/index.html). Değişiklikler:
[CHANGELOG.md](CHANGELOG.md).

## Lisans

Bu proje MIT lisansıyla dağıtılır ([LICENSE](LICENSE)). Pakete dahil edilen kütüphaneler kendi lisanslarına tabidir:
[plugin/THIRD_PARTY_NOTICES.md](plugin/THIRD_PARTY_NOTICES.md).
`.dwg` ve `.dwt` için **File Preview DWG**, GPL-3.0-or-later lisanslı ayrı bir eklentidir ve bu MIT eklentisinin parçası değildir.
Large File eklentisi ayrı bir MIT eklentisidir.
