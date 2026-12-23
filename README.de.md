[한국어](README.md) · [English](README.en.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [Deutsch](README.de.md) · [Français](README.fr.md) · [Español](README.es.md) · [Português (Brasil)](README.pt-BR.md) · [Русский](README.ru.md) · [Türkçe](README.tr.md)

# File Preview for Orca

[![release](https://img.shields.io/github/v/release/hangams84/orca-file-preview)](https://github.com/hangams84/orca-file-preview/releases)
[![orca-compat](https://github.com/hangams84/orca-file-preview/actions/workflows/orca-compat.yml/badge.svg)](https://github.com/hangams84/orca-file-preview/actions/workflows/orca-compat.yml)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Ein [Orca](https://github.com/stablyai/orca)-Plugin, das Office-, Hangul-, PDF-, Bild-, 3D-, CAD-, Elektronik-, Robotik-, Simulations-, Chemie-,
Medizinbild- und KI-Modelldateien **schreibgeschützt in einer Vorschau** anzeigt. Es läuft in der Orca-Desktop-App (Windows · macOS · Linux) sowie in den Browser- und Mobil-Clients.

- **Aktuelle Version v1.0.2** · erfordert Orca **1.4.248** oder neuer (für die Installation über die Git-URL **1.4.252** oder neuer)
- **Sandbox, schreibgeschützt, kein Netzwerk**: läuft ausschließlich als `sandboxed-ui`, ohne zusätzliche Berechtigungen und ohne Netzwerkzugriff; Ihre Dateien werden nie verändert.
- **Rust-Rechenkern**: Dekomprimierung, Bildkonvertierung und Punktwolken-Verarbeitung laufen in einem nach WebAssembly kompilierten Rust-Modul (`fpcore.wasm`) ([Rust-Kern](#rust-kern)).

<a href="samples/README.md"><img src="samples/gallery/sample-shapes.pptx.jpg" width="24%" alt="PowerPoint"> <img src="samples/gallery/sample-arm.urdf.jpg" width="24%" alt="URDF-Roboter"> <img src="samples/gallery/chem__protein.pdb.jpg" width="24%" alt="Protein (PDB)"> <img src="samples/gallery/ros-playing.jpg" width="24%" alt="ROS-Log"></a>

Bildschirmfotos aller Formate zeigt die [Beispielgalerie](samples/README.md).

## Schnellstart

Mit Orca **1.4.252** oder neuer:

1. Öffnen Sie **Einstellungen** → **Plugins**.
2. Wählen Sie **Plugin hinzufügen** → **Aus einer Git-URL…**.
3. Fügen Sie `https://github.com/hangams84/orca-file-preview.git` in das Feld **Repository-URL** ein und klicken Sie auf **Weiter** → **Installieren**.
4. Prüfen Sie die von Orca angezeigten Berechtigungen (nur Sandbox-UI) und klicken Sie auf **Plugin aktivieren**.

Befehlszeile: `orca plugin install https://github.com/hangams84/orca-file-preview`

Anleitung mit Screenshots, ausführbare Dateien und Skripte, Aktualisieren und Entfernen: [Installation · Aktualisierung · Entfernen](#installation--aktualisierung--entfernen)

## Unterstützte Formate

| Bereich | Dateiendungen | Was Sie sehen |
| --- | --- | --- |
| Dokumente | `.docx` `.doc` `.pptx` `.ppt` `.xlsx` `.xlsm` `.xls` `.ods` `.hwp` `.hwpx` `.pdf` `.html` `.htm` `.xhtml` `.csv` `.tsv` `.txt` `.log` | Word, PowerPoint, Excel, Hangul und PDF im Originallayout; Webseiten ohne Skripte; sortierbare Tabellen; Text mit Kodierungserkennung |
| Bilder & Grafik | `.gif` `.bmp` `.svg` `.psd` `.psb` `.ai` `.xcf` `.xcf.gz` `.xcf.bz2` `.xcf.xz` `.ora` `.gbr` `.gih` `.pat` `.vbr` `.ggr` `.gpl` `.dds` `.heic` `.heif` `.dng` | Photoshop- und GIMP-Ebenen mit Ebenenbaum, Illustrator-Zeichenflächen, DDS-Texturen, HEIC-Fotos, DNG-Raw-Entwicklung |
| Diagramme | `.drawio` `.dio` `.vsdx` `.vsdm` `.vstx` `.vssx` | draw.io- und Visio-Seiten als SVG, Seitenauswahl, Verschieben und Zoomen, Links |
| 3D & CAD | `.stl` `.obj` `.ply` `.glb` `.gltf` `.3mf` `.off` `.fbx` `.dae` `.step` `.stp` `.stpz` `.iges` `.igs` `.brep` `.dxf` `.dwf` `.dwfx` `.dwg` `.dwt` `.sc` `.solidcraft` `.sldprt` `.sldasm` `.slddrw` `.slddrt` `.prtdot` `.asmdot` `.drwdot` | Drehbare 3D-Modelle, STEP-Baugruppen mit Teileliste, 2D-Zeichnungen mit Layern, SolidWorks- und SolidCraft-Modelle (DWG ist ein separates Plugin) |
| Elektronik | `.cir` `.sp` `.spi` `.spice` `.ckt` `.net` `.lib` `.out` `.opj` `.dsn` `.olb` `.brd` `.kicad_sch` `.kicad_pcb` `.kicad_mod` `.kicad_sym` `.kicad_pro` `.kicad_wks` `.edz` `.zw1` `.elk` `.ell` `.elr` `.els` `.ela` `.elp` `.elx` `.zx1` `.ema` `.emp` `.prjpcb` `.schdoc` `.schdot` `.schlib` `.pcbdoc` `.pcblib` `.pcbdot` `.intlib` `.libpkg` `.outjob` `.prjpcbstructure` `.harness` | KiCad-Schaltpläne und -Leiterplatten, SPICE-Simulation mit Kurven, OrCAD/Allegro-Bauteile und -Netze, EPLAN-Makros und Artikellisten, Altium-Schaltpläne, -Leiterplatten, -Bibliotheken und -Projekte |
| Robotik & Simulation | `.urdf` `.xacro` `.sdf` `.world` `.usd` `.usda` `.usdc` `.usdz` `.bag` `.mcap` `.db3` `.db3.zstd` `.mcap.zstd` | URDF-Roboter mit Gelenkschiebereglern, Gazebo-Welten mit Sensoren, Lichtern und gehenden Akteuren, Isaac-Sim-USD-Stages mit Physik, synchrone Wiedergabe von ROS-Logs |
| Simulation & Dynamik | `.mjcf` `.xml` `.slx` `.mdl` `.adm` `.rdyn` `.ttt` `.ttm` `.wbt` `.proto` | MuJoCo-Modelle mit Gelenkschiebereglern, Simulink-Blockdiagramme, Adams-, CoppeliaSim- und Webots-Szenen, Protocol-Buffers-Schemas, XML-Bäume |
| Game-Engines | `.unity` `.prefab` `.asset` `.mat` `.anim` `.controller` `.meta` `.unitypackage` `.uasset` `.umap` `.uproject` `.uplugin` | Unity-Hierarchie, Inspektor, 3D-Anordnung und Animationen; Unreal-Paketübersicht, Vorschaubilder und Actors |
| Daten & KI | `.pt` `.pth` `.ckpt` `.chkpt` `.pt2` `.ptl` `.safetensors` `.onnx` `.tflite` `.gguf` `.keras` `.h5` `.hdf5` `.npy` `.npz` `.pcd` `.las` `.laz` `.vox` `.geojson` `.topojson` `.kml` `.kmz` `.gpx` `.shp` `.dbf` `.gpkg` `.qgs` `.qgz` | Operatorgraphen und Tensor-Inspektor für KI-Modelle ohne Codeausführung; Arrays und Tiefenkarten, Punktwolken, Voxel, GIS-Karten mit Attributtabellen |
| Chemie | `.pdb` `.pdbqt` `.mol2` `.mol` `.sdf` `.smi` `.smiles` | Proteine und Moleküle in 3D (Kugel-Stab, Cartoon …), 2D-Strukturformeln, Docking-Posen, Atom-/Residuen-/Bindungstabellen, Summenformel und Molmasse |
| Medizinische Bildgebung | `.dcm` `.nii` `.nii.gz` `.nrrd` `.nhdr` `.mha` `.mhd` | DICOM-Serien, NIfTI-, NRRD- und MetaImage-Volumen in drei orthogonalen Ebenen und 3D, Fensterung (Window/Level), Messungen, DICOM-Tag-Tabelle |
| 3D-Druck & CNC | `.gcode` `.g` `.gco` `.bgcode` `.gcode.3mf` `.nc` `.ngc` `.mpt` `.mpf` `.spf` `.tap` `.cnc` | G-Code-Werkzeugwege nach Schichten in Feature-, Geschwindigkeits- oder Werkzeugfarben, mit dem Code verknüpfte Simulation zum Abspielen und Spulen; gesliced 3MF-Platten; Slicer-Projekte; CNC-Programme (Fanuc/ISO, LinuxCNC, Sinumerik) mit Werkzeugen, Zyklen und Laufzeit |
| Allgemeiner Inspektor | Alle oben genannten · nicht lesbare Dateien | Formaterkennung, Größe, Entropie, Hexdump, Zeichenketten |
| **File-Preview-Panel** | Alle oben genannten | Ein Panel in der rechten Seitenleiste für große Dateien und Dateien außerhalb eines Arbeitsbereichs ([Große Dateien](#große-dateien)) |

**In jeder Vorschau**: Helles/dunkles Design folgt Orca in Echtzeit, Benutzeroberfläche auf Koreanisch/Englisch, Zoom per Strg+Mausrad, Pinch-Geste
oder Schaltflächen, Anpassung an die Breite auf Smartphones, automatische Aktualisierung bei Dateiänderungen und ein verständlicher Hinweis bei beschädigten Dateien.

**Textformate öffnen direkt in der Vorschau.** Orca behandelt URDF, xacro, KiCad, Altium, draw.io, ASCII-DXF, STEP/IGES/BREP, OBJ und die anderen
textbasierten 3D-Formate, Moleküldateien (PDB, MOL2, SMILES …), MuJoCo-, Webots- und Adams-Modelle, NRRD- und MetaImage-Header sowie als RTF/HTML gespeicherte `.doc`-Dateien und XML-`.xls`-Dateien als Text. Das Plugin registriert dafür eigene
Texteditoren, sodass diese Dateien standardmäßig in der Vorschau geöffnet werden. Ausgenommen sind Formate, die Orca selbst öffnet ([Einschränkungen](#einschränkungen)).

**G-Code und CNC-Programme** sind ebenfalls Text und öffnen direkt in der Vorschau; der Viewer unterscheidet sie am Inhalt von OBJ und den anderen 3D-Textformaten.

### Details nach Format

<details><summary><b>Dokumente</b> — Word · PowerPoint · Excel · Hangul · PDF · Web · Tabellen · Text</summary>

| Format | Dateiendungen | Engine · Anzeige |
| --- | --- | --- |
| Word | `.docx` `.doc` | docx-preview · eigener OLE/CFB-Parser (erkennt `.doc`-Dateien, die als RTF, HTML oder DOCX gespeichert wurden) |
| PowerPoint | `.pptx` `.ppt` | Eigener OOXML-Renderer · eigener PPT-Record-Parser |
| Excel | `.xlsx` `.xlsm` `.xls` `.ods` | SheetJS CE (Web Worker, Formelberechnung als Fallback, virtuelles Scrollen) |
| Hangul | `.hwp` `.hwpx` | HWP 5 und HWPX (OWPML), dargestellt mit dem von Hangul gespeicherten Zeilenumbruch. Für verteilungs- und kennwortgeschützte Dokumente sowie HWP 3 erscheint ein verständlicher Hinweis |
| PDF | `.pdf` | pdf.js (verzögertes Rendern, koreanische CMaps, Kennworteingabe) |
| Web | `.html` `.htm` `.xhtml` | DOMPurify + Sandbox-iframe (Skripte werden nie ausgeführt) |
| Tabellen | `.csv` `.tsv` | Eigener RFC-4180-Parser (Erkennung von Zeichenkodierung und Trennzeichen, Sortieren, Filtern) |
| Text | `.txt` `.log` | Erkennung der Zeichenkodierung (UTF-8/16, EUC-KR u. a.), Zeilennummern, Zeilenumbruch |

</details>

<details><summary><b>Bilder & Grafik</b> — Bilder · Photoshop · Illustrator · GIMP · Texturen · Fotos · Raw</summary>

| Format | Dateiendungen | Engine · Anzeige |
| --- | --- | --- |
| Bilder | `.gif` `.bmp` `.svg` | Browser-Decoder (SVG-Skripte blockiert, Hintergrund wählbar) |
| Photoshop · Illustrator | `.psd` `.psb` `.ai` | ag-psd + eigenes Compositing: Gesamtbild, Ebenenbaum (Gruppen, Masken, Schnittmasken, Mischmodi; Umschalten der Sichtbarkeit setzt neu zusammen), Inhalt von Textebenen, Farbmodus (RGB, CMYK, Lab, Graustufen, indiziert), Farbtiefe, Auflösung, ICC-Name. AI: PDF-kompatible Dateien zeichnen ihre Zeichenflächen mit pdf.js, PostScript-AI zeigt die eingebettete Vorschau, XMP (Schriften, Farbfelder). Eine AI-Datei, die Orca als Text übergibt, zeigt, was erhalten blieb, und bietet an, die Originaldatei neu zu öffnen |
| GIMP · OpenRaster | `.xcf` `.xcf.gz` `.xcf.bz2` `.xcf.xz` `.ora` `.gbr` `.gih` `.pat` `.vbr` `.ggr` `.gpl` | Eigener XCF-Leser (alle Versionen, RLE/zlib, 8–32 Bit und Gleitkomma, indiziert, Graustufen): Ebenen-Compositing (GIMP-Ebenenmodi, Masken, Gruppen), Ebenenbaum mit Sichtbarkeitsschaltern, Infos. Komprimiertes XCF (eigene gzip/bzip2/xz-Dekodierung), ORA-Ebenenstapel. Pinsel (GBR, GIH, VBR), Muster (PAT), Verläufe (GGR) und Paletten (GPL) gezeichnet, mit Tabellen |
| Texturen · Fotos · Raw | `.dds` `.heic` `.heif` `.dng` | DDS: BC1–BC7 (BC6H-HDR mit Tone-Mapping), unkomprimierte und Gleitkommaformate, Mipmaps, Cubemaps, Arrays, Volumen, Kanalansichten. HEIC/HEIF: Browser-Decoder oder libheif (WebAssembly, LGPL, separate austauschbare Datei): Raster, Drehung, Alpha, Hilfsbilder, Tiefenkarten, EXIF. DNG: eingebettete Vorschau und Raw-Entwicklung (unkomprimiert, verlustfreies JPEG, Deflate; Linearisierung, Weißabgleich, Farbmatrix, Demosaicing), EXIF |

</details>

<details><summary><b>Diagramme</b> — draw.io · Visio</summary>

| Format | Dateiendungen | Engine · Anzeige |
| --- | --- | --- |
| Diagramme | `.drawio` `.dio` `.vsdx` `.vsdm` `.vstx` `.vssx` | Eigener SVG-Renderer: draw.io (komprimierte und mehrseitige Dateien, integrierte Formen, Verbinder, Stile, HTML-Beschriftungen mit DOMPurify bereinigt), Visio (Vererbung von Mastern und Formatvorlagen, alle Geometry-Zeilen, Gruppen, Verbinder, Textformatierung, Füllmuster, Farbverläufe, Designs, EMF/WMF-Grafiken, Hintergrundseiten). Seitenauswahl, Verschieben, Zoomen, Einpassen, dunkle Zeichenfläche, Links |

</details>

<details><summary><b>3D & CAD</b> — 3D-Modelle · STEP/IGES · DXF/DWF · DWG · SolidCraft · SolidWorks</summary>

| Format | Dateiendungen | Engine · Anzeige |
| --- | --- | --- |
| 3D-Modelle | `.stl` `.obj` `.ply` `.glb` `.gltf` `.3mf` `.off` `.fbx` `.dae` | three.js (WebGL, Drehen, Zoomen, Verschieben, Touch, Draco und meshopt, Parsen im Web Worker). `.mtl`-Dateien und Texturen zu OBJ, externe `.bin`-Dateien und Bilder zu glTF sowie DAE-/FBX-/3MF-Texturen werden aus Begleitdateien gelesen (📁 oder Ablegen) |
| CAD (B-Rep) | `.step` `.stp` `.stpz` `.iges` `.igs` `.brep` | OpenCascade (occt-import-js, WebAssembly, Web Worker): Baugruppen, Teileliste, Farben, Tessellierungsqualität wählbar. `.stpz` ist gzip-komprimiertes STEP |
| 2D-CAD-Zeichnungen | `.dxf` `.dwf` `.dwfx` | Eigener Canvas-2D-Renderer: DXF (ASCII und binär, R12–2018+, Blöcke, Bemaßungen, Schraffuren, MTEXT, koreanischer Text), DWF (W2D-Streams, Blätter, Miniaturansicht als Ersatz), DWFx (XPS-Seiten, eingebettete Schriftarten). Layerliste, Auswahl von Modell/Layout (Ansichtsfenster)/Blatt, heller/dunkler Hintergrund, Infoleiste. Externe DXF-Referenzen (Xrefs) und IMAGE-Objekte werden aus Begleitdateien gelesen (Xref-Layer erscheinen als `XREF\|Layer`) |
| AutoCAD-Zeichnungen (separates Plugin) | `.dwg` `.dwt` | **File Preview DWG** – [eigenes Repository](https://github.com/hangams84/orca-file-preview-dwg), GPL-3.0-or-later, wird separat installiert (Git-URL `https://github.com/hangams84/orca-file-preview-dwg.git`, Quellcode in [dwg-plugin/](dwg-plugin/README.md)). LibreDWG (WebAssembly, Web Worker) + Canvas: Modell/Layouts, Layer, Blöcke, koreanischer Text, Bemaßungen, Schraffuren |
| SolidCraft-Konstruktionen | `.sc` `.solidcraft` | Eigener Leser: Feature-Verlauf, Skizzen (SVG) und Parameter von `.sc`-Paketen (ZIP) und JSON-Konstruktionen; das 3D-Modell aus den gespeicherten Anzeigenetzen oder hier aus der exakten B-Rep (Ebenen, Zylinder, Kegel, Kugeln, Tori, NURBS) trianguliert, mit Körperfarben. Ohne Modell gespeicherte Konstruktionen zeigen den Verlauf und den Hinweis, dass SolidCraft sie neu berechnet |
| SolidWorks | `.sldprt` `.sldasm` `.slddrw` `.slddrt` `.prtdot` `.asmdot` `.drwdot` | Eigener Container-Leser (OLE/CFB bis 2014, Format ab 2015): gespeicherte Vorschaubilder, das Anzeige-Mesh eines Teils in 3D, **3D-Baugruppe** (gespeicherte Platzierungen + Meshes, sonst über 📁 übergebene Teiledateien), Eigenschaften, Konfigurationen, referenzierte Dateien, Feature-Namen, Speicherverlauf |

</details>

<details><summary><b>Elektronik</b> — SPICE · OrCAD · Allegro · KiCad · EPLAN · Altium</summary>

| Format | Dateiendungen | Engine · Anzeige |
| --- | --- | --- |
| SPICE · OrCAD-PSpice-Schaltungen | `.cir` `.sp` `.spi` `.spice` `.ckt` `.net` `.lib` `.out` | Eigener Netzlisten-Leser + ngspice 46 (WebAssembly, PSpice-Kompatibilitätsmodus) simuliert in der Vorschau: Transienten-, AC- (dB/Phase), DC- und Arbeitspunkt-Kurven, `.STEP PARAM/TEMP`-Sweeps, ngspice-`.control`-Skripte, eingebundene Bibliotheken per 📁 oder Ablegen. Tabellen für Bauteile, Knoten, Modelle und Subcircuits, hervorgehobener Quelltext. Auch Modellbibliotheken (`.lib`) und PSpice-Ausgaben (`.out`); Dateien anderer Werkzeuge mit diesen Endungen erscheinen als Text |
| OrCAD Capture · Allegro PCB | `.opj` `.dsn` `.olb` `.brd` | Eigene Leser: Projektbaum und Einstellungen (`.opj`); Capture-Designs und -Bibliotheken (`.dsn` `.olb`, CFB): Schaltpläne, Seiten, platzierte Bauteile, Packages (Footprint, Pins), Symbole, Zeichenketten; Allegro-/OrCAD-PCB-Boards (`.brd`, 16.x–19.0): Version, Einheiten, eine Bestückungskarte, Netze, Footprints, Padstacks. Leitungen im Schaltplan, Platinenumriss und Leiterbahnen werden nicht gezeichnet. Specctra-`.dsn`- und Eagle-`.brd`-Dateien werden als solche benannt |
| KiCad | `.kicad_sch` `.kicad_pcb` `.kicad_mod` `.kicad_sym` `.kicad_pro` `.kicad_wks` | Eigener S-Expression-Parser + SVG-Renderer (KiCad 6–10, KiCad-Strichschrift newstroke): Schaltpläne, Leiterplatten (Layer ein-/ausblenden, Vorder-/Rückseite spiegeln), Footprints, Symbolbibliotheken, Projektübersicht, Tooltips zu Pads, Pins und Netzen. Mit dem Projektordner: Navigation durch hierarchische Schaltplanblätter und benutzerdefinierte Zeichnungsvorlagen |
| EPLAN Electric P8 | `.edz` `.zw1` `.elk` `.ell` `.elr` `.els` `.ela` `.elp` `.elx` `.zx1` `.ema` `.emp` | Eigener Leser für 7z (LZMA/LZMA2) und ZIP: EDZ-Artikeldaten, Bilder und PDF-Dokumente, **Makrografik** (PXF: Linien, Bögen, Kurven, Texte, je Variante), Projektsicherungen mit Eigenschaften, Seitenbeschreibungen, **Artikelliste**, Bildern und Inhaltsbaum, Verknüpfungsdateien + 📁 Projektordner (`.edb`) |
| Altium Designer – Schaltpläne | `.schdoc` `.schdot` `.schlib` | Eigener Datensatzleser (binäres und ASCII-Speicherformat) + SVG-Renderer: Blatt mit Rahmen und Schriftfeld, Leitungen, Busse, Netzlabels, Power-Ports, Ports, Blattsymbole, Bauteile in jedem Teil und Darstellungsmodus, Pins, Parameter, Notizen und eingebettete Bilder. Klick auf ein Bauteil öffnet den Inspektor; Bauteil- (BOM) und Netztabellen. Bibliotheken: Symbolliste, Umschaltung von Teil und Darstellungsmodus, Pintabelle. Mit dem Projektordner öffnen Blattsymbole ihre Unterblätter |
| Altium Designer – Leiterplatten · Bibliotheken | `.pcbdoc` `.pcblib` `.pcbdot` `.intlib` | Eigener Leser: 2D-Leiterplatte mit Lagenliste und Schaltern, Ober-/Unterseite umdrehen — Leiterbahnen, Bögen, Pads (rund, rechteckig, achteckig, abgerundet, Langlöcher), Vias, Flächen, gegossene Polygone, Texte, Platinenumriss und Ausschnitte. Klick auf Bauteil, Pad oder Leiterbahn zeigt Details und hebt das Netz hervor; Bauteil- und Netztabellen. Footprint-Bibliotheken mit Padtabelle. Integrierte Bibliotheken: Symbole, Parameter und verknüpfte Footprints |
| Altium Designer – Projekte | `.prjpcb` `.libpkg` `.outjob` `.prjpcbstructure` `.harness` | Projektübersicht: Dokumente nach Art, Parameter, Varianten, Ausgabegruppen, Hierarchie (aus `.PrjPcbStructure` oder den Blättern); mit 📁 öffnen sich die Dokumente in der Vorschau. Output-Jobs, Strukturcaches und Kabelbaumdefinitionen als Tabellen |

</details>

<details><summary><b>Robotik & Simulation</b> — URDF/xacro · Gazebo SDFormat · OpenUSD · ROS-Logs</summary>

| Format | Dateiendungen | Engine · Anzeige |
| --- | --- | --- |
| Roboterbeschreibungen (ROS) | `.urdf` `.xacro` | Eigener XML-Leser + xacro-Prozessor (nach den Regeln von ROS 2 xacro 2.x, sicherer Ausdrucksauswerter ohne eval) + three.js: Kinematikbaum, Grundkörper, Ursprünge und Materialien, alle sechs Gelenktypen, Gelenkgrenzen, mimic, Gelenkschieberegler, Umschalter für Visual/Collision/Koordinatensysteme/Gelenkachsen. Öffnet auch `.urdf.xacro`. Meshes und `xacro:include`-Dateien werden aus Begleitdateien gelesen |
| Gazebo-Welten und -Modelle (SDFormat) | `.sdf` `.world` | Eigener SDFormat-1.4–1.11-Leser + die Roboterszene (three.js): Welten mit vielen Modellen, `<include>` (auch merge), verschachtelte Modelle, Frames, `relative_to` und `placement_frame`, Grundkörper (auch Kegel), Meshes, Polylinien, Höhenkarten und Straßen, Materialien (PBR-Metallic- und -Specular-Workflow, Gazebo/*-Materialien), alle neun Gelenktypen (auch ball, universal, screw, gearbox). **Sensoren** nach Art gezeichnet (Sichtkegel von Kamera, Tiefen-, RGB-D-, Wärmebild-, Segmentierungs- und logischer Kamera, Lidar-Fächer mit ihren vertikalen Ebenen, Sonarkegel, Markierungen für IMU, GNSS, Höhenmesser, Magnetometer, Kraft-Momenten- und Kontaktsensor) mit Sensortabelle (Typ, Rate, Topic, Rauschen, Link); **Lichter** (gerichtete Strahlen, Spot-Kegel, Punktlicht-Reichweiten) mit Lichttabelle; Welteinstellungen (Physikprofile, Schwerkraft, Magnetfeld, Atmosphäre, Wind, Szene, geodätischer Ursprung, die GUI-Kamera als Startansicht); **Akteure**, die ihre skriptgesteuerten Trajektorien abgehen (Abspielen, Zeitregler); Populationen (grid, random, uniform, linear; 1.000 Klone bleiben flüssig); gespeicherte `<state>`-Posen; Trägheits-Umschalter (Schwerpunkt + äquivalenter Quader); Baum der Plugin-Parameter; Erkennung von Gazebo Classic vs. Gazebo Sim; durchsuchbarer Inhaltsbaum, verknüpft mit der 3D-Auswahl; Anzahl der nicht gezeichneten Elemente. Chemische SD-Dateien öffnen über das [Menü „Fachgebiet“](#menü-fachgebiet), binäre `.sdf`-Dateien als Dateiinfo |
| OpenUSD (Isaac Sim) | `.usd` `.usda` `.usdc` `.usdz` | three.js-USD-Loader (auch binäres USDC) + eigener USDA-Parser und Stage-Komposition (Sublayer, Referenzen, Payloads, Varianten): 3D-Ansicht (upAxis, metersPerUnit), durchsuchbarer Prim-Baum, Physik (Artikulationen, Starrkörper, Kollider, Gelenkgrenzen, Antriebe, PhysX), Stage-Metadaten; externe Layer und Texturen über 📁 |
| ROS-Logs (rosbag) | `.bag` `.mcap` `.db3` `.db3.zstd` `.mcap.zstd` | Eigene Leser: ROS-1-Bag (unkomprimiert, bz2- und lz4-Chunks), MCAP (lz4- und zstd-Chunks; ros1-, CDR-, JSON- und Protobuf-Nachrichten), ROS-2-rosbag2-SQLite (Bags vor Iron ohne gespeicherte Definitionen werden mit eingebauten Nachrichtendefinitionen dekodiert). Panels je Nachrichtentyp: Zeitreihendiagramme numerischer Felder, Wiedergabe von Bildern, komprimierten Bildern und Tiefenbildern (H.264 über WebCodecs), LaserScan, PointCloud2 in 3D, Pfad- und Odometrie-Trajektorien, OccupancyGrid-Karten, tf-Baum, Log- und Nachrichtentabellen. **Synchrone Wiedergabe** auf einer Zeitleiste (Abspielen, Einzelschritt, Geschwindigkeit, Suchen; Klick in ein Diagramm oder eine Tabellenzeile springt dorthin). Das File-Preview-Panel liest bereichsweise und öffnet Bags mit mehreren GB. Nachrichtendefinitionen werden im `.msg`-Format und als ROS-2-IDL gelesen; vollständig zstd-komprimierte `.db3.zstd` und `.mcap.zstd` werden im Speicher entpackt (bis 2 GiB). Bags mit mehreren GB: Die [Large-File-Erweiterung](https://github.com/hangams84/orca-file-preview-largefile-extention) schreibt ein Übersichts-MCAP unter 45 MB (Gesamtübersicht, Zeitfenster, Topic-Auswahl, geteilte rosbag2-Ordner zusammengeführt), das in dieser Vorschau öffnet |

</details>

<details><summary><b>Simulation & Dynamik</b> — MuJoCo · Simulink · Adams · RecurDyn · CoppeliaSim · Webots · Protocol Buffers · XML</summary>

| Format | Dateiendungen | Engine · Anzeige |
| --- | --- | --- |
| MuJoCo (MJCF) | `.mjcf` `.xml` | Eigener MJCF-Leser + die Roboterszene (three.js): Körperbaum, Defaults und Klassen (`<default>`), alle Geom-Typen, `<include>`, Meshes und Texturen über 📁, Gelenkschieberegler, Keyframes, Tabellen für Aktoren, Sensoren, Tendons, Equality-Constraints und Kontakte. Es wird nichts simuliert |
| MATLAB Simulink | `.slx` `.mdl` | Eigener Leser (SLX-Pakete, Text-MDL): Blockdiagramme als SVG, Navigation durch Subsysteme mit Brotkrumenpfad, Block-Inspektor (Parameter), Solver-Einstellungen, Vorschaubild. Stateflow-Charts werden aufgelistet, nicht gezeichnet. Im Modell wird nichts ausgeführt |
| Adams | `.adm` | Eigener Leser für Adams/Solver-Datensätze: Parts, Marker, Gelenke, Bewegungen und Kräfte, GRAPHICS-Formen in 3D, Gelenkschieberegler und Tabellen. Ausdrücke (`FUNCTION=`) werden nicht ausgewertet. Adams-View-Binärdateien (`.bin` im File-Preview-Panel) zeigen nur Dateiinfos |
| RecurDyn | `.rdyn` | Nur Dateiinfos (Container, Versionszeichenketten, eingebettete Bilder): Das Format ist nicht veröffentlicht |
| CoppeliaSim | `.ttt` `.ttm` | Eigener Leser: Kopfdaten, Objektbaum, Vorschaubild, Form-Meshes, soweit sie sich rekonstruieren lassen. Gelenke werden als feste Frames dargestellt |
| Webots | `.wbt` `.proto` | Eigener Leser + die Roboterszene: Szenenbaum, Gelenke mit Grenzen, Geräte (Kameras, Lidars, Sensoren), DEF/USE, lokale PROTOs über 📁 aufgelöst, fehlende oder Web-PROTOs als beschriftete Platzhalterboxen. PROTO-Vorlagencode wird nicht ausgeführt |
| Protocol Buffers · XML | `.proto` `.xml` | Schemabaum für Protocol Buffers (Paket, Nachrichten, Felder, oneofs, Enums, Services); allgemeiner XML-Elementbaum mit Suche. Andere Formate mit derselben Endung: [Menü „Fachgebiet“](#menü-fachgebiet) |

</details>

<details><summary><b>Game-Engines</b> — Unity · Unreal Engine</summary>

| Format | Dateiendungen | Engine · Anzeige |
| --- | --- | --- |
| Unity | `.unity` `.prefab` `.asset` `.mat` `.anim` `.controller` `.meta` `.unitypackage` | Eigener Unity-YAML-Leser: Hierarchie mit Inspektor, 3D-Anordnung der Transforms (eingebaute Grundkörper, Materialfarben, Prefab-Instanzen), Materialien, Animationskurven, Zustandsautomat als Diagramm, `.meta`-Importeinstellungen, binäre SerializedFile-Kopfdaten/Typen/Objekte, Paket-Dateibaum mit Vorschaubildern und enthaltenen Assets, die sich direkt öffnen; echte Meshes aus FBX-, OBJ-, DAE- und glTF-Modelldateien (📁 oder im Paket; Teil-Mesh über die fileID der `.meta`) |
| Unreal Engine | `.uasset` `.umap` `.uproject` `.uplugin` | Eigener Paketleser (im Editor gespeicherte UE4- und UE5-Dateien): Paketübersicht, Vorschaubilder, Namen-/Import-/Exporttabellen, Actors eines Levels, Soft-Referenzen, Asset Registry; Projekt- und Plugin-Beschreibungen (Module, Plugins). Gecookte Pakete und IoStore werden nur gemeldet |

</details>

<details><summary><b>Daten & KI</b> — KI-Modelle · NumPy · Punktwolken · Voxel · Karten/GIS</summary>

| Format | Dateiendungen | Engine · Anzeige |
| --- | --- | --- |
| KI-Modelle (PyTorch) | `.pt` `.pth` `.ckpt` `.chkpt` `.pt2` `.ptl` `.safetensors` | Eigener Pickle-Interpreter, der **nie Code ausführt**: state_dict, komplett gespeicherte Module, TorchScript, torch.export, Lightning-Checkpoints, Legacy-Pickles, safetensors. Sieben Ansichten (**Operatorgraph**, Modulbaum, Layer-Tabelle, Parameterkarte, abgeleitetes Architekturdiagramm, **Tensor-Inspektor**, Checkpoint-Infos) und Export als SVG/PNG/JSON/Markdown. Das File-Preview-Panel liest Dateien abschnittsweise und öffnet daher auch Dateien mit mehreren GB sowie am Inhalt erkannte bin- und pkl-Dateien |
| KI-Modelle (ONNX, TFLite, GGUF, Keras, NumPy) | `.onnx` `.tflite` `.gguf` `.keras` `.h5` `.hdf5` `.npy` `.npz` | Dieselben Ansichten: Operatorgraphen für ONNX, TFLite und Keras, GGUF-Metadaten und Werte quantisierter Tensoren (Q4_K u. a.), HDF5- und NumPy-Arrays. Externe ONNX-Daten über den 📁-Ordner |
| NumPy-Datenansichten | `.npy` `.npz` | Tiefenkarten und 2D-Arrays als Farbskalen-Bild (Wertebereich, 0/NaN als ungültig, Wertanzeige unter dem Zeiger); RGB(A)-Bilder; N×3+-Punktwolken; D×H×W-Voxel mit Schnitt-Regler und Schichten (neben den Tensoransichten) |
| Punktwolken | `.pcd` `.las` `.laz` (und `.ply` nur mit Punkten) | Eigene PCD- (ascii, binary, binary_compressed) und LAS-1.0–1.4-Leser + laz-perf (WebAssembly): Färbung nach RGB, Höhe, Intensität, ASPRS-Klasse, Rückkehrnummer, GPS-Zeit oder Zusatzfeldern; Punktgröße; Header, VLRs, Koordinatensystem und Feldstatistik; große Wolken gleichmäßig ausgedünnt |
| Voxel | `.vox` | MagicaVoxel: Voxel-Netze nur mit sichtbaren Flächen; Palette, Szenenplatzierung, Materialien und Ebenen |
| Karten- und GIS-Daten | `.geojson` `.topojson` `.kml` `.kmz` `.gpx` `.shp` `.dbf` `.gpkg` `.qgs` `.qgz` | Eigene Leser + proj4 (Koordinatensysteme) + sql.js (GeoPackage): Vektorkarte nach Ebenen (Verschieben/Zoomen, Gradnetz, Maßstab), Attribut-Popup per Klick, sortier- und filterbare Attributtabelle, GPX-Höhenprofil, koreanische Koordinatensysteme (EPSG:5186 …), CP949-Attribute, Ebenen und Stile von QGIS-Projekten. Shapefile-Nebendateien und QGIS-Daten über 📁. Keine Hintergrundkarte (kein Netzwerk) |

</details>

<details><summary><b>Chemie</b> — PDB/PDBQT · MOL2 · MDL-Molfile/SD · SMILES</summary>

| Format | Dateiendungen | Engine · Anzeige |
| --- | --- | --- |
| PDB · PDBQT | `.pdb` `.pdbqt` | Eigener Leser: Modelle, Ketten, Sekundärstruktur aus HELIX/SHEET, Bindungen aus CONECT-Einträgen oder Atomabständen, B-Faktoren. PDBQT: Partialladungen, AutoDock-Atomtypen, Torsionsbaum, Vina-Posen mit ihrer Bindungsaffinität. Binäre Microsoft-Debugsymbol-`.pdb`-Dateien zeigen Dateiinfos |
| MOL2 | `.mol2` | Tripos MOL2 mit mehreren Molekülen: Atomtypen, Partialladungen, Bindungsordnungen, Residuen |
| MDL-Molfile · SD-Datei | `.mol` `.sdf` | V2000- und V3000-Molfiles, SD-Dateien mit Datenfeldern (Datensatztabelle). `.sdf` wird über das [Menü „Fachgebiet“](#menü-fachgebiet) von Gazebo SDFormat unterschieden |
| SMILES | `.smi` `.smiles` | Eigener SMILES-Parser mit 2D-Strukturlayout (Koordinaten werden erzeugt) |

**Ansichten**: 3D (Kugel-Stab, Stäbchen, Kalottenmodell, Draht, Cartoon; Färbung nach Element, Kette, Residuum, Sekundärstruktur, B-Faktor,
Ladung oder Torsionszweig; Details eines Atoms per Zeigen oder Klick; Abstandsmessung), 2D-Struktur als SVG, sortierbare Tabellen
(Datensätze/Posen, Atome, Residuen, Ketten, Bindungen, Eigenschaften), Infos (Hill-Formel, Molmasse, Anzahlen, Ladung).

</details>

<details><summary><b>Medizinische Bildgebung</b> — DICOM · NIfTI · NRRD · MetaImage</summary>

| Format | Dateiendungen | Engine · Anzeige |
| --- | --- | --- |
| DICOM | `.dcm` | Eigener Leser: explizite und implizite VR, Big Endian, deflated, Sequenzen, private Tags, Zeichensätze (auch Koreanisch), Multi-Frame- und Enhanced-Objekte. Dekodierte Transfer-Syntaxen: unkomprimiert (LE, BE), deflated, RLE lossless, JPEG Baseline, JPEG lossless (JPEG 2000, JPEG-LS, HTJ2K und MPEG zeigen den Header und einen Hinweis). Serien werden aus dem 📁-Ordner in der Reihenfolge der Schichtposition zusammengesetzt (Serienauswahl), DICOMDIR-Baum. Das File-Preview-Panel öffnet auch `DICOMDIR` und DICOM-Dateien ohne Endung |
| NIfTI · ANALYZE | `.nii` `.nii.gz` | NIfTI-1/2, alle Datentypen, sform/qform-Orientierung, 4D/5D. Das File-Preview-Panel öffnet auch `.hdr`/`.img`-Paare (NIfTI, ANALYZE 7.5) |
| NRRD | `.nrrd` `.nhdr` | Angehängte und getrennte Daten (`.nhdr` + seine Datendatei über 📁); Kodierungen raw, gzip, bzip2, ascii und hex |
| MetaImage | `.mha` `.mhd` | Einzeldatei `.mha`; `.mhd` + seine `.raw`/`.zraw`-Datendatei (über 📁) |

**Ansichten**: drei orthogonale Ebenen, eine einzelne Ebene oder 2×2 mit 3D (Schichten oder drehbare MIP); gekoppeltes Fadenkreuz;
Fensterung (Window/Level) mit Voreinstellungen (aus der Datei, CT Gehirn, Abdomen, Lunge, Knochen, Mediastinum, automatisch, voll); Farbtabellen;
Zoomen und Verschieben; Wert unter dem Zeiger mit LPS/RAS-mm; Orientierungsbuchstaben; Zeitregler; Abstandsmessung; Infos (Abmessungen,
Voxelabstand, Orientierung, Histogramm); durchsuchbare Tag-Tabelle (Wörterbuch mit 2.434 Tags). Die Beispiele sind synthetische Phantome; keine Patientendaten.

</details>

<details><summary><b>3D-Druck & CNC</b> — G-Code · Binär-G-Code · gesliced 3MF · CNC-Programme</summary>

| Format | Endungen | Engine · was du siehst |
| --- | --- | --- |
| G-Code (3D-Drucker) | `.gcode` `.g` `.gco` | Eigener Interpreter: G0/G1, G2/G3-Bögen (I/J und R), absolute und relative Positionen und Extrusion (G90/G91, M82/M83, G92), Zoll/mm, Firmware-Retract (G10/G11), Werkzeugwechsel. Schichten aus Slicer-Kommentaren oder Z, Features aus den Slicer-Kommentaren (Stile von PrusaSlicer, Cura, Simplify3D und Bambu Studio/OrcaSlicer). Farben nach Feature, Geschwindigkeit, Schichthöhe, Breite, Extruder, Lüfter, Temperatur oder Schicht; Leerfahrten ein/aus; Schichtbereich-Regler; Simulation zum Abspielen und Spulen, in beide Richtungen mit dem Code-Listing verknüpft (Zeile oder Werkzeugweg anklicken); eingebettete Vorschaubilder (PNG, JPG, QOI), Slicer-Einstellungen und Statistik |
| Binär-G-Code | `.bgcode` | Eigener Leser für das binäre G-Code-Format: heatshrink- und MeatPack-Dekodierung, CRC-Prüfung, Metadaten und Vorschaubilder; dargestellt wie G-Code |
| Gesliced 3MF | `.gcode.3mf` | Der G-Code jeder Platte (`Metadata/plate_N.gcode`) mit Plattenauswahl, Plattenbildern und Filamentfarben aus den Slice-Infos |
| CNC-Programme | `.nc` `.ngc` `.mpt` `.mpf` `.spf` `.tap` `.cnc` | Eigener Interpreter mit Dialekterkennung: Fanuc/ISO (O-Nummern, M98/M99-Unterprogramme, Makrovariablen mit IF/GOTO/WHILE, Bohrzyklen G73/G81–G89 aufgelöst, Drehprogramme), LinuxCNC (O-Word-Unterprogramme und Schleifen, nummerierte und benannte Parameter, Ausdrücke), Sinumerik (R-Parameter, DEF-Variablen, IF/FOR/WHILE/REPEAT, CR=-Bögen, TRANS/ROT-Frames, CYCLE81–89 aufgelöst, andere Zyklen als Marker). Eilgänge und Schnitte in eigenen Farben, Bögen in G17/G18/G19, Nullpunktverschiebungen, Zoll/mm, Werkzeugliste mit einer Farbe je Werkzeug, Bearbeitungsbereich, Laufzeit, hervorgehobenes Code-Listing, Fortschrittsregler und eine Warnung für jedes nicht gezeichnete Wort. Eine `.nc`-Datei mit NetCDF-Daten zeigt Dimensionen, Variablen und Attribute |

**Slicer-Projekte** (`.3mf` aus Bambu Studio, OrcaSlicer und PrusaSlicer; die Zeile unter 3D & CAD): Platten mit ihrem Druckbett (Plattenauswahl, alle Platten), Objekte mit Teilen, Modifikatoren, Negativteilen und Stützblockern, Extruder-Zuordnung und bemalte Farben (das überwiegende Filament jedes Dreiecks), Filamente, eine Zusammenfassung der Druckeinstellungen und Plattenbilder. Dateien der 3MF-Production-Extension (Komponenten in `3D/Objects/*.model`) werden zusammengesetzt. `.mpt` hat keinen eindeutig dokumentierten Urheber: Die Datei wird als ISO-G-Code-Programm gelesen, der Dialekt ergibt sich aus dem Inhalt. CNC-Laufzeiten nehmen einen Eilgang von 5.000 mm/min an.

</details>

### Menü „Fachgebiet“

Verwenden mehrere Fachgebiete dieselbe Dateiendung, öffnet die Vorschau das Fachgebiet, auf das der Inhalt hindeutet, und bietet die anderen
in der Auswahl **Field** (Fachgebiet) der Symbolleiste an. Ihre Wahl wird je Datei gespeichert.

- `.sdf`: Robotik · Gazebo SDFormat / Chemie · MDL-SD-Datei
- `.xml`: MuJoCo MJCF / URDF / Gazebo SDFormat / XML-Baum
- `.proto`: Webots PROTO / Protocol-Buffers-Schema
- `.mdl`: Simulink-Modell / Sonstiges (ein Source-Engine-Modell u. Ä.: Dateiinfos)
- `.bin` (File-Preview-Panel): KI-Modellgewichte / Adams-View-Binärdatei

## Große Dateien

Orca übergibt einem Plugin-Editor **höchstens 50 MB** einer Datei (ausgenommen Bilder und PDFs; ein Plugin kann das nicht ändern, siehe
[stablyai/orca#46775](https://github.com/stablyai/orca/issues/46775)). Größere Dateien öffnen Sie im File-Preview-Panel oder mit der separaten
Large-File-Erweiterung.

| Wo | Größe | Wie |
| --- | --- | --- |
| Orca-Editor-Tab | bis 50 MB | die Datei wird direkt geöffnet |
| **File-Preview-Panel** (rechte Seitenleiste) | bis 1 GB · beliebig groß für bereichsweise gelesene Formate (ROS-Bags, KI-Modelle) | dieselben Renderer; nur die benötigten Byte-Bereiche werden gelesen |
| [Large-File-Erweiterung](https://github.com/hangams84/orca-file-preview-largefile-extention) (separates Plugin) | mehrere GB | schreibt eine Vorschau von höchstens 45 MB (Übersichts-MCAP, vereinfachtes 3D …) und öffnet sie |

G-Code und CNC-Programme öffnen im File-Preview-Panel in jeder Größe: Die Datei wird abschnittsweise gelesen, kurze zusammenhängende Bewegungen werden zusammengefasst, und das Code-Listing behält die ersten 50.000 und die letzten 20.000 Zeilen.

STEP-Dateien lassen sich auch mit gzip komprimieren und als `.stpz` öffnen (STEP schrumpft meist auf ein Fünftel bis ein Achtel): `gzip -c model.step > model.stpz`.

### File-Preview-Panel

Öffnen Sie das Panel **File Preview** in der rechten Seitenleiste und verwenden Sie „Open file…“, „Open folder…“ oder Drag & Drop: Die Datei
wird mit denselben Renderern angezeigt, ohne die 50-MB-Grenze des Orca-Editors (es gelten nur die Grenzen der Renderer, bis 1 GB), und auch
Dateien außerhalb eines Arbeitsbereichs lassen sich öffnen. Gemeinsam geöffnete Dateien dienen als Begleitdateien. Das Panel benötigt keine
zusätzlichen Berechtigungen.

## Begleitdateien (📁 oder Ablegen)

Orca übergibt einem Editor nur die geöffnete Datei. Wählen Sie mit der Schaltfläche 📁 in der Symbolleiste einen Ordner (mit
gedrückter Umschalttaste einzelne Dateien) oder legen Sie Dateien auf der Vorschau ab – das Plugin liest sie dann innerhalb
seines Sandbox-Frames zusätzlich ein:

| Vorschau | Was ein Ordner oder abgelegte Dateien ergänzen |
| --- | --- |
| Roboter (URDF/xacro) | Meshes (STL, DAE mit Texturen, OBJ mit `.mtl`, glTF) ersetzen die Platzhalter, die Gelenkstellung bleibt erhalten; `xacro:include` wird aufgelöst (`$(find pkg)`, relativ, verschachtelt). SDF: `<include>`-Modelle (`model://`, relative Pfade, `model.config`) und Höhenkarten-Bilder. Fuel- und andere Web-URIs werden aufgelistet, nie geladen |
| 3D | OBJ-Materialien und -Texturen, externe glTF-`.bin`-Dateien und -Bilder, DAE-Texturen |
| CAD-Zeichnung (DXF) | Externe Referenzen (Xrefs) werden als `XREF\|Layer` eingefügt, IMAGE-Objekte werden gezeichnet |
| KiCad | Navigation durch Unterblätter mit Referenzbezeichnern je Instanz, `.kicad_pro` → Schaltplan und Leiterplatte, benutzerdefinierte `.kicad_wks` |
| Altium | `.PrjPcb` → Schaltpläne, Leiterplatten und Bibliotheken öffnen sich in der Vorschau; Blattsymbole öffnen ihre Unterblätter; Hierarchie aus `.PrjPcbStructure` |
| SolidWorks | **3D-Baugruppe** aus den gespeicherten Platzierungen (Dateien ab 2015 brauchen keine Teiledateien, Dateien bis 2014 verwenden die übergebenen Teile) |
| EPLAN | Makros werden gezeichnet (`.ema` `.emp`, Makros in `.edz`); `.elk` + `.edb`-Ordner → Projekteigenschaften, Seiten, Artikelliste |
| Medizinische Bildgebung | DICOM-Serienordner → ein nach Schichtposition gestapeltes Volumen mit Serienauswahl (bis 1 GB); die Datendateien von `.mhd`, `.nhdr` und `.hdr` (`.raw` `.zraw` `.img` …) |
| Simulation (MuJoCo · Webots) | MJCF-`<include>`-Dateien, Meshes (STL, OBJ) und Texturbilder; lokale Webots-PROTO-Dateien ersetzen die Platzhalterboxen |

## Installation · Aktualisierung · Entfernen

### In der Orca-App (empfohlen)

Folgen Sie den vier Schritten im [Schnellstart](#schnellstart) (Orca **1.4.252** oder neuer). Schritt-für-Schritt-Anleitung mit Screenshots:
[docs/install-guide/de.md](docs/install-guide/de.md)

<!-- install-guide-thumbs -->
<a href="docs/install-guide/de.md"><img src="docs/install-guide/de/05-from-git-url.png" width="32%" alt="5"><img src="docs/install-guide/de/08-install.png" width="32%" alt="8"><img src="docs/install-guide/de/10-enable.png" width="32%" alt="10"></a>

Für `.dwg` und `.dwt` installieren Sie auf dieselbe Weise zusätzlich `https://github.com/hangams84/orca-file-preview-dwg.git`.

### Über die Befehlszeile

```sh
# Neueste Version von GitHub installieren (Orca 1.4.252+). Orca gibt die angeforderten Rechte und einen Freigabe-Fingerabdruck aus.
orca plugin install https://github.com/hangams84/orca-file-preview
orca plugin install https://github.com/hangams84/orca-file-preview --approve <fingerprint>
# Eine bestimmte Version: https://github.com/hangams84/orca-file-preview#v1.0.2

# Oder aus einem lokalen Ordner
orca plugin install ./plugin
```

### Ausführbare Dateien und Skripte

Sie laden sie unter [GitHub Releases](https://github.com/hangams84/orca-file-preview/releases) herunter. Voraussetzung ist ein Rechner, auf
dem Orca 1.4.248 oder neuer installiert ist und mindestens einmal gestartet wurde; Administratorrechte sind nicht nötig. Jedes
Installationsprogramm zeigt die Berechtigungen an, die Orca zur Freigabe vorlegt, und erteilt die Freigabe erst nach Ihrer Bestätigung.

| Betriebssystem | Ausführbare Datei | Skripte (zip- oder tar.gz-Paket) |
| --- | --- | --- |
| Windows 10/11 | `FilePreviewSetup-<Version>.exe` (Menü: Installieren · Aktualisieren · Deinstallieren · Status) | `installer\windows\install.cmd` |
| macOS | `File-Preview-Setup-<Version>-macos.zip` → *File Preview Setup.app* | `installer/macos/Install File Preview.command` |
| macOS · Linux | `sh file-preview-setup-<Version>.run [install\|update\|uninstall\|status]` | `sh installer/linux/install.sh` (Linux) |

- Die ausführbaren Dateien sind nicht signiert. Blockiert Windows SmartScreen den Start, wählen Sie *Weitere Informationen* → *Trotzdem ausführen*; unter macOS umgehen Sie Gatekeeper mit Control-Klick → *Öffnen*.
- Orca 1.4.248–1.4.251 kennt den Befehl `plugin install` noch nicht; die Installationsprogramme registrieren den Ordner dort stattdessen mit `plugin dev load` – löschen Sie diesen Ordner dann nicht.
- Unter Windows 7/8 bricht das Installationsprogramm mit einem klaren Hinweis ab, da Orca Windows 10 oder neuer voraussetzt.

Alle Optionen: [installer/README.md](installer/README.md)

### Aktualisieren und deinstallieren

| Installiert über | Aktualisieren | Deinstallieren |
| --- | --- | --- |
| Orca-App · CLI (Schlüssel mit `orca plugin list` ermitteln) | `orca plugin update <Schlüssel>` | `orca plugin uninstall <Schlüssel>` |
| Ausführbare Dateien | Menü von `FilePreviewSetup-<Version>.exe` oder `/update` · `file-preview-setup-<Version>.run update` · *File Preview Setup.app* unter macOS | ebenso, mit `/uninstall` · `uninstall` |
| Skripte | `installer\windows\update.cmd` · macOS `Update File Preview.command` · `sh installer/linux/update.sh` | `uninstall.cmd` · `Uninstall File Preview.command` · `sh installer/linux/uninstall.sh` |

Eine Installation über die Git-URL wechselt beim Aktualisieren auf den neuesten Versions-Tag. Die ausführbaren Dateien und Skripte ermitteln
das neueste GitHub-Release dieses Repositorys, laden das Paket herunter, prüfen die SHA-256-Prüfsumme und installieren nach Ihrer Freigabe
neu; die vorherige Version wird aufbewahrt. `--check` (unter Windows `-Check`) prüft nur, ohne zu installieren.

## Rust-Kern

Die rechenintensiven Kernel von File Preview – Dekomprimierung wie LZ4, zstd, bzip2 und xz, Textur- und Bildkonvertierung, Punktwolken – laufen
in einem nach WebAssembly kompilierten Rust-Modul, `fpcore.wasm` (Quellcode in `rust/`). File Preview und die Large-File-Erweiterung nutzen dasselbe Modul.

- Jeder Kernel behält seine TypeScript-Version als Fallback, und beide müssen identische Ergebnisse liefern (geprüft mit `node tools/rust-parity.mjs`).
- Kernel-Liste und Benchmarks: [docs/rust-core.md](docs/rust-core.md)

## Einschränkungen

- **50-MB-Editorgrenze**: Orca übergibt einem Plugin-Editor höchstens 50 MB einer Datei. Öffnen Sie größere Dateien im [File-Preview-Panel](#file-preview-panel)
  oder mit der Large-File-Erweiterung ([Große Dateien](#große-dateien)). Das Plugin selbst akzeptiert bis zu 1 GB.
- **Formate, die zuerst in der Quelltextansicht geöffnet werden**: `.txt` `.csv` `.tsv` `.html` `.htm` öffnet Orca selbst, daher erscheint
  zuerst die Quelltextansicht. Die Vorschau wählen Sie über den Ansichtsumschalter oben rechts im Tab.
- **Text, der nicht UTF-8 ist (EUC-KR …)**: Orca übergibt ihn als UTF-8 dekodiert, sodass Zeichen zu � werden. Wählen Sie dieselbe Datei mit
  **Open the original file…** in der Hinweisleiste über der Vorschau oder öffnen Sie sie im [File-Preview-Panel](#file-preview-panel), dann erscheint sie in ihrer eigenen Kodierung.
- **Größe für die CAD-Engine**: Mit OpenCascade geöffnete STEP-Dateien sind in der Praxis bis etwa 200 MB handhabbar.

<details><summary>Mehr: Kodierungen, CAD-Messwerte, was je Format nicht gezeichnet wird, Testabdeckung</summary>

- **Textdateien, die nicht UTF-8 sind**: Der Editor-Tab von Orca behandelt eine Datei ohne NUL-Byte in den ersten 8 KB als Text und
  übergibt sie als UTF-8 dekodiert. In `.txt` `.csv` `.html` `.dxf` (R12), die als EUC-KR (CP949), Shift_JIS usw. gespeichert sind, werden die Zeichen
  dabei zu �, und das Plugin kann sie nicht wiederherstellen. **Save as UTF-8…** (Desktop) schreibt eine UTF-8-Kopie (CSV mit dem BOM, den Excel braucht,
  HTML mit geänderter charset-Angabe; nicht DXF, das seine Codepage behalten muss). Auf der Kommandozeile:
  `iconv -f CP949 -t UTF-8 in.csv > out.csv` · PowerShell 7: `Get-Content in.csv -Encoding 949 | Set-Content out.csv -Encoding utf8BOM`.
- **Größe für die CAD-Engine**: OpenCascade (32-Bit-WebAssembly, bis zu 4 GB Arbeitsspeicher). Gemessen an synthetischen Baugruppen mit vielen Teilen:
  61 MB in 1,5 Min. · 189 MB in 14 Min. · 343 MB nicht innerhalb von 30 Min. fertig · 412 MB: Arbeitsspeicher reicht nicht aus.
- **Was nicht gezeichnet wird**:
  - EPLAN: Schaltplanseiten (proprietärer binärer Objektspeicher von EPLAN, `.eod`/`.eox`) und Grafiken aus Symbolbibliotheken.
  - Altium Designer: Die Formate sind nicht dokumentiert; die Leser folgen öffentlichen Formatbeschreibungen und wurden mit per Skript erzeugten synthetischen Beispielen und 671 öffentlichen Dateien (ohne Fehler) getestet. Nicht gezeichnet: 3D-Körper und eine 3D-Ansicht, nicht gegossene Polygonumrisse und Schaltplanobjekte neuerer Datensatzarten (in einem Hinweis gezählt). ASCII-Leiterplatten werden nicht unterstützt, und Netze werden je Blatt ermittelt (keine Verbindung über die Hierarchie).
  - SolidWorks: Exakte B-Rep-Geometrie und Zeichnungsansichten werden nicht neu gezeichnet; stattdessen erscheinen die gespeicherten
    Bilder. Ausgeblendete und unterdrückte Komponenten werden nur aufgelistet, nicht gezeichnet.
  - draw.io: Nicht mitgelieferte Schablonenbibliotheken (`mxgraph.aws4.*` u. a.) erscheinen als gestrichelter Rahmen mit dem
    Schablonennamen, extern verlinkte Bilder als Platzhalter.
  - Visio: Formeln werden nicht ausgewertet (es gelten die gespeicherten Werte). Binäres `.vsd` wird nicht unterstützt (mit klarem Hinweis).
  - DWF: Ein Blatt mit Zeichenbefehlen, die der Leser nicht verarbeiten kann, zeigt die im Paket gespeicherte Miniaturansicht und einen Hinweis.
  - DWG (separates Plugin): 3D-Volumenkörper und Regionen (ACIS), Rasterbildinhalte, OLE-Objekte und Xrefs werden nicht gezeichnet,
    sondern in einem Hinweis aufgelistet.
  - ROS: XCDR2/PL_CDR-Kodierungen, IDL-Unions, -Maps und `@mutable`-Typen sowie ROS-1-Bag v1.2 zeigen stattdessen einen Hinweis. Diagramme verwenden höchstens 8.000 Stichprobenpunkte je Topic.
  - Office: Diagramme und SmartArt in PPTX sowie Zellenformatvorlagen in Tabellenblättern werden vereinfacht dargestellt;
    Tabellenkalkulationen zeigen nur die ersten 20.000 Zeilen. Formeln, Diagramme und OLE-Objekte in `.hwp` erscheinen als beschriftete Rahmen.
  - Gazebo SDFormat: Gelenkwinkel in `<state>` werden nicht angewendet, Skelettanimationen von Akteuren werden nicht abgespielt (Akteure bewegen sich
    nur entlang ihrer Trajektorien), und DEM-Höhenkarten werden nicht gelesen. Lichter aus der Datei werden gezeichnet, beleuchten die 3D-Ansicht aber nicht.
    Modelle unter Fuel- und anderen Web-URIs werden aufgelistet, nie geladen.
  - Chemie: Die Sekundärstruktur stammt nur aus HELIX/SHEET-Einträgen (kein DSSP). Das 2D-Layout von Käfigstrukturen ist eine Näherung.
    Über 1,5 Millionen PDB-Atome, 50.000 SD-Datensätze oder 100.000 SMILES-Zeilen hinaus wird nur der erste Teil gelesen, und die Vorschau weist darauf hin.
  - Medizinische Bildgebung: Schräg liegende Volumen werden in den nächstliegenden orthogonalen Ebenen gezeigt. DICOM-Serien sind auf 1 GB begrenzt,
    `.nii.gz`-Dateien über 1 GB werden abgelehnt. JPEG-2000-, JPEG-LS-, HTJ2K- und MPEG-DICOM zeigen nur den Header.
  - Simulation & Dynamik: Kein Modell wird simuliert. Simulink-Stateflow-Charts werden nur aufgelistet, Webots-PROTO-Vorlagen werden nicht ausgeführt, und
    Adams-View-Binärdateien (`.bin`) sowie RecurDyn (`.rdyn`) zeigen nur Dateiinfos. CoppeliaSim-Gelenke werden als feste Frames gezeigt; das Format von
    `.ttt`/`.ttm` wurde aus der Open-Source-Bibliothek rekonstruiert und noch nicht mit von CoppeliaSim gespeicherten Dateien geprüft.
  - 3D-Druck & CNC: Werkzeugradiuskorrektur (G41/G42), Drehachsen und Drehzyklen zum Schruppen (G70–G76, weitere Sinumerik-Zyklen) werden nicht berechnet; gezeichnet wird der programmierte Weg oder ein Marker, mit Warnung. Bemalte 3MF-Dreiecke zeigen ihre überwiegende Farbe, nicht das Muster darin. Verschlüsselter Binär-G-Code wird nicht gezeichnet; Heidenhain-Programme: nur Geraden und Kreise.
- **Testabdeckung**: Mobil-Clients wurden mit dem Browser-Testharness (Smartphone-Profile, WebKit, Modus für ältere Engines) geprüft, nicht auf echten Geräten.
  Die Leser für MuJoCo, Simulink, Adams, RecurDyn, CoppeliaSim und Webots wurden nur mit per Skript erzeugten synthetischen Beispielen getestet, noch nicht
  mit Dateien, die diese Werkzeuge gespeichert haben. Auch die Chemie- und Medizinbild-Beispiele sind synthetisch (die medizinischen Bilder sind Phantome, keine Patientendaten).

</details>

## Kompatibilität (CI)

Orca **1.4.248** oder neuer; für die Installation über die Git-URL **1.4.252** oder neuer. Die Kompatibilitäts-CI installiert jede
Orca-Version neu unter Ubuntu, macOS und Windows, installiert das Plugin und testet es. Die Ergebnistabelle (Orca-Version × Betriebssystem)
wird nur an einer Stelle gepflegt, im koreanischen README: [Orca-Kompatibilität (CI)](README.md#ci-matrix).

### Tests nach Betriebssystem

Eine frische Installation des echten Orca (1.4.258), dann Plugin-Installation → Validierung → Unit-Tests → Einbinden aller Testdateien → Aufnahme der Darstellungen.

| Umgebung | Ausführung | Ergebnis |
| --- | --- | --- |
| Ubuntu 22.04 / 24.04 / 26.04 | `bash tools/platform-test/run-docker.sh 22.04 24.04 26.04` (Docker unter WSL2 oder Linux, Xvfb) | 9/9 · 9/9 · 9/9 (26.04.1, Orca 1.4.277) |
| macOS 15 (arm64) | GitHub-Actions-Workflow `platform-macos` (`gh workflow run platform-macos --ref ci/macos-orca`) | 12/12 |
| Windows 11 | `node tools/verify.mjs --round <n>` (installierte Orca-App) | 10/10 |

Nachweise: `docs/evidence/platforms/` (summary.md, contact-sheet.png, Aufnahmen, Logs)

## Entwicklung

```sh
npm ci
npm run vendor                 # Bibliotheken von Drittanbietern nach plugin/vendor bündeln
node tools/build-rust.mjs      # rust/fpcore → plugin/vendor/fpcore und largefile-plugin/vendor/fpcore (erfordert rustup)
node tools/rust-parity.mjs     # prüfen, ob die Rust-Kernel und ihre TypeScript-Fallbacks identische Ergebnisse liefern
orca plugin dev load plugin --approve <fingerprint>
npm run typecheck
node tools/harness/run.mjs --only docx,pdf --profiles desktop-dark,mobile-light
node tools/verify.mjs --round <n> && node tools/build-docs.mjs
node tools/check-readmes.mjs   # Sprachleiste, Links und Formattabellen aller 11 READMEs prüfen
```

### Aufbau des Repositorys

```text
plugin/            das ausgelieferte Plugin (orca-plugin.json, editor/, panel/, vendor/)
rust/              der Rust-Rechenkern fpcore (von tools/build-rust.mjs nach WebAssembly gebaut)
largefile-plugin/  Quellcode der Large-File-Erweiterung (MIT, separates Plugin)
dwg-plugin/        Quellcode von File Preview DWG (GPL-3.0-or-later, separates Plugin)
installer/         Installationsskripte für Windows · macOS · Linux
samples/           Testdateien und die Beispielgalerie (tools/make-samples.py u. a.)
tools/harness/     Browser-Testharness mit Orca-ähnlicher CSP und simuliertem Host (Playwright)
tools/verify.mjs   Ausführung der Prüfrunden (tsc, validate, Unit-Tests, 4 Harness-Profile, Fuzzing, Aufnahmen aus der Orca-App)
docs/              Entwicklungs- und Prüfdokumentation (README.md, index.html, evidence/, release-notes/, rust-core.md)
```

Prüfprotokolle und Screenshots: [docs/README.md](docs/README.md) · [docs/index.html](docs/index.html). Änderungen:
[CHANGELOG.md](CHANGELOG.md).

## Lizenz

Dieses Projekt steht unter der MIT-Lizenz ([LICENSE](LICENSE)). Mitgelieferte Bibliotheken unterliegen ihren eigenen Lizenzen:
[plugin/THIRD_PARTY_NOTICES.md](plugin/THIRD_PARTY_NOTICES.md).
**File Preview DWG** für `.dwg` und `.dwt` ist ein separates Plugin unter GPL-3.0-or-later und nicht Teil dieses MIT-Plugins.
Die Large-File-Erweiterung ist ein separates MIT-Plugin.
