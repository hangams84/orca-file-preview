[한국어](README.md) · [English](README.en.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [Deutsch](README.de.md) · [Français](README.fr.md) · [Español](README.es.md) · [Português (Brasil)](README.pt-BR.md) · [Русский](README.ru.md) · [Türkçe](README.tr.md)

# File Preview for Orca

[![release](https://img.shields.io/github/v/release/hangams84/orca-file-preview)](https://github.com/hangams84/orca-file-preview/releases)
[![orca-compat](https://github.com/hangams84/orca-file-preview/actions/workflows/orca-compat.yml/badge.svg)](https://github.com/hangams84/orca-file-preview/actions/workflows/orca-compat.yml)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Un plugin pour [Orca](https://github.com/stablyai/orca) qui affiche des **aperçus en lecture seule** de fichiers Office, Hangul, PDF, image,
3D, CAO, électronique, robotique, simulation, chimie, imagerie médicale et modèles d’IA. Il fonctionne dans la version de bureau d’Orca (Windows · macOS · Linux) ainsi que dans les clients navigateur et mobiles.

- **Dernière version v1.0.2** · nécessite Orca **1.4.248** ou version ultérieure (**1.4.252** ou version ultérieure pour l’installation par URL Git)
- **En bac à sable, en lecture seule, sans réseau** : s’exécute uniquement en mode `sandboxed-ui`, sans autorisation supplémentaire ni accès réseau, et ne modifie jamais vos fichiers.
- **Cœur de calcul en Rust** : la décompression, la conversion d’images et le traitement des nuages de points s’exécutent dans un module Rust compilé en WebAssembly (`fpcore.wasm`) ([Cœur Rust](#cœur-rust)).

<a href="samples/README.md"><img src="samples/gallery/sample-shapes.pptx.jpg" width="24%" alt="PowerPoint"> <img src="samples/gallery/sample-arm.urdf.jpg" width="24%" alt="Robot URDF"> <img src="samples/gallery/chem__protein.pdb.jpg" width="24%" alt="Protéine (PDB)"> <img src="samples/gallery/ros-playing.jpg" width="24%" alt="Journal ROS"></a>

Des captures d’écran de chaque format sont dans la [galerie d’exemples](samples/README.md).

## Démarrage rapide

Avec Orca **1.4.252** ou version ultérieure :

1. Ouvrez **Paramètres** → **Plugins**.
2. Choisissez **Ajouter un plugin** → **Depuis une URL Git…**.
3. Collez `https://github.com/hangams84/orca-file-preview.git` dans le champ **URL du dépôt**, puis cliquez sur **Continuer** → **Installer**.
4. Vérifiez les accès affichés par Orca (interface en bac à sable uniquement) et cliquez sur **Activer le plugin**.

En ligne de commande : `orca plugin install https://github.com/hangams84/orca-file-preview`

Guide illustré, exécutables et scripts, mise à jour et suppression : [Installation · mise à jour · suppression](#installation--mise-à-jour--suppression)

## Formats pris en charge

| Domaine | Extensions | Ce que vous voyez |
| --- | --- | --- |
| Documents | `.docx` `.doc` `.pptx` `.ppt` `.xlsx` `.xlsm` `.xls` `.ods` `.hwp` `.hwpx` `.pdf` `.html` `.htm` `.xhtml` `.csv` `.tsv` `.txt` `.log` | Word, PowerPoint, Excel, Hangul et PDF mis en page ; pages web sans scripts ; tableaux triables ; texte avec détection de l’encodage |
| Images et graphisme | `.gif` `.bmp` `.svg` `.psd` `.psb` `.ai` `.xcf` `.xcf.gz` `.xcf.bz2` `.xcf.xz` `.ora` `.gbr` `.gih` `.pat` `.vbr` `.ggr` `.gpl` `.dds` `.heic` `.heif` `.dng` | Calques Photoshop et GIMP composés avec arbre des calques, plans de travail Illustrator, textures DDS, photos HEIC, développement DNG |
| Diagrammes | `.drawio` `.dio` `.vsdx` `.vsdm` `.vstx` `.vssx` | Pages draw.io et Visio en SVG, choix de la page, déplacement et zoom, liens |
| 3D et CAO | `.stl` `.obj` `.ply` `.glb` `.gltf` `.3mf` `.off` `.fbx` `.dae` `.step` `.stp` `.stpz` `.iges` `.igs` `.brep` `.dxf` `.dwf` `.dwfx` `.dwg` `.dwt` `.sc` `.solidcraft` `.sldprt` `.sldasm` `.slddrw` `.slddrt` `.prtdot` `.asmdot` `.drwdot` | Modèles 3D orientables, assemblages STEP avec liste des pièces, dessins 2D par calques, modèles SolidWorks et SolidCraft (DWG : plugin distinct) |
| Électronique | `.cir` `.sp` `.spi` `.spice` `.ckt` `.net` `.lib` `.out` `.opj` `.dsn` `.olb` `.brd` `.kicad_sch` `.kicad_pcb` `.kicad_mod` `.kicad_sym` `.kicad_pro` `.kicad_wks` `.edz` `.zw1` `.elk` `.ell` `.elr` `.els` `.ela` `.elp` `.elx` `.zx1` `.ema` `.emp` `.prjpcb` `.schdoc` `.schdot` `.schlib` `.pcbdoc` `.pcblib` `.pcbdot` `.intlib` `.libpkg` `.outjob` `.prjpcbstructure` `.harness` | Schémas et circuits KiCad, SPICE simulé avec courbes, composants et réseaux OrCAD/Allegro, macros et listes d’articles EPLAN, schémas, circuits imprimés, bibliothèques et projets Altium |
| Robotique et simulation | `.urdf` `.xacro` `.sdf` `.world` `.usd` `.usda` `.usdc` `.usdz` `.bag` `.mcap` `.db3` `.db3.zstd` `.mcap.zstd` | Robots URDF avec curseurs d’articulation, mondes Gazebo avec capteurs, lumières et acteurs qui marchent, scènes USD Isaac Sim avec physique, lecture synchronisée des journaux ROS |
| Simulation et dynamique | `.mjcf` `.xml` `.slx` `.mdl` `.adm` `.rdyn` `.ttt` `.ttm` `.wbt` `.proto` | Modèles MuJoCo avec curseurs d’articulation, schémas-blocs Simulink, scènes Adams, CoppeliaSim et Webots, schémas Protocol Buffers, arbres XML |
| Moteurs de jeu | `.unity` `.prefab` `.asset` `.mat` `.anim` `.controller` `.meta` `.unitypackage` `.uasset` `.umap` `.uproject` `.uplugin` | Hiérarchie, inspecteur, disposition 3D et animations Unity ; résumé, vignettes et acteurs des paquets Unreal |
| Données et IA | `.pt` `.pth` `.ckpt` `.chkpt` `.pt2` `.ptl` `.safetensors` `.onnx` `.tflite` `.gguf` `.keras` `.h5` `.hdf5` `.npy` `.npz` `.pcd` `.las` `.laz` `.vox` `.geojson` `.topojson` `.kml` `.kmz` `.gpx` `.shp` `.dbf` `.gpkg` `.qgs` `.qgz` | Graphes d’opérateurs et inspecteur de tenseurs sans exécuter de code ; tableaux, cartes de profondeur, nuages de points, voxels, cartes SIG |
| Chimie | `.pdb` `.pdbqt` `.mol2` `.mol` `.sdf` `.smi` `.smiles` | Protéines et molécules en 3D (boules et bâtonnets, cartoon …), formules développées 2D, poses de docking, tableaux d’atomes/résidus/liaisons, formule brute et masse molaire |
| Imagerie médicale | `.dcm` `.nii` `.nii.gz` `.nrrd` `.nhdr` `.mha` `.mhd` | Séries DICOM, volumes NIfTI, NRRD et MetaImage en trois plans orthogonaux et en 3D, fenêtrage (window/level), mesures, table des tags DICOM |
| Impression 3D et CNC | `.gcode` `.g` `.gco` `.bgcode` `.gcode.3mf` `.nc` `.ngc` `.mpt` `.mpf` `.spf` `.tap` `.cnc` | Trajectoires G-code par couche, colorées par type, vitesse ou outil, avec une simulation lecture/défilement liée au code ; plateaux de 3MF tranchés ; projets de trancheur ; programmes CNC (Fanuc/ISO, LinuxCNC, Sinumerik) avec outils, cycles et temps d’usinage |
| Inspecteur générique | Tous les formats ci-dessus · fichiers illisibles | Identification du format, taille, entropie, vidage hexadécimal, chaînes |
| **Panneau File Preview** | Tous les formats ci-dessus | Un panneau de la barre latérale droite pour les gros fichiers et ceux hors d’un espace de travail ([Fichiers volumineux](#fichiers-volumineux)) |

**Dans chaque aperçu** : le thème sombre ou clair suit Orca en direct, interface en coréen ou en anglais, zoom avec Ctrl+molette, pincement ou
boutons, ajustement à la largeur sur téléphone, actualisation automatique quand le fichier change, et message explicite pour les fichiers endommagés.

**Les formats texte s’ouvrent directement dans l’aperçu.** Orca considère comme du texte les fichiers URDF, xacro, KiCad, Altium, draw.io, DXF ASCII,
STEP/IGES/BREP, OBJ et les autres formats 3D textuels, les fichiers de molécules (PDB, MOL2, SMILES …), les modèles MuJoCo, Webots et
Adams, les en-têtes NRRD et MetaImage, ainsi que les `.doc` enregistrés en RTF/HTML et les `.xls` XML. Le plugin enregistre des
éditeurs de texte pour ces fichiers, qui s’ouvrent donc dans l’aperçu par défaut. Les formats qu’Orca ouvre lui-même font exception ([Limites](#limites)).

**Le G-code et les programmes CNC** sont aussi du texte et s’ouvrent directement dans l’aperçu ; la visionneuse les distingue d’OBJ et des autres formats 3D texte par leur contenu.

### Détails par format

<details><summary><b>Documents</b> — Word · PowerPoint · Excel · Hangul · PDF · web · tableaux · texte</summary>

| Format | Extensions | Moteur · affichage |
| --- | --- | --- |
| Word | `.docx` `.doc` | docx-preview · analyseur OLE/CFB maison (détecte les `.doc` enregistrés en RTF, HTML ou DOCX) |
| PowerPoint | `.pptx` `.ppt` | Moteur de rendu OOXML maison · analyseur d’enregistrements PPT maison |
| Excel | `.xlsx` `.xlsm` `.xls` `.ods` | SheetJS CE (Web Worker, calcul de repli des formules, défilement virtuel) |
| Hangul | `.hwp` `.hwpx` | HWP 5 et HWPX (OWPML), mis en page selon le découpage des lignes enregistré par Hangul. Les documents protégés pour la distribution ou par mot de passe et les fichiers HWP 3 affichent un message explicite |
| PDF | `.pdf` | pdf.js (rendu différé, CMap coréennes, saisie du mot de passe) |
| Web | `.html` `.htm` `.xhtml` | DOMPurify + iframe en bac à sable (les scripts ne sont jamais exécutés) |
| Tableaux | `.csv` `.tsv` | Analyseur RFC 4180 maison (détection de l’encodage et du séparateur, tri, filtre) |
| Texte | `.txt` `.log` | Détection de l’encodage (UTF-8/16, EUC-KR, etc.), numéros de ligne, retour automatique à la ligne |

</details>

<details><summary><b>Images et graphisme</b> — images · Photoshop · Illustrator · GIMP · textures · photos · RAW</summary>

| Format | Extensions | Moteur · affichage |
| --- | --- | --- |
| Images | `.gif` `.bmp` `.svg` | Décodeur du navigateur (scripts SVG bloqués, choix de l’arrière-plan) |
| Photoshop · Illustrator | `.psd` `.psb` `.ai` | ag-psd + composition maison : image composite, arbre des calques (groupes, masques, écrêtage, modes de fusion ; basculer la visibilité recompose), contenu des calques de texte, mode colorimétrique (RVB, CMJN, Lab, niveaux de gris, indexé), profondeur, résolution, nom ICC. AI : les fichiers compatibles PDF affichent leurs plans de travail avec pdf.js, l’AI PostScript son aperçu intégré, XMP (polices, nuancier). Un fichier AI qu’Orca transmet comme texte montre ce qui a survécu et propose de rouvrir le fichier d’origine |
| GIMP · OpenRaster | `.xcf` `.xcf.gz` `.xcf.bz2` `.xcf.xz` `.ora` `.gbr` `.gih` `.pat` `.vbr` `.ggr` `.gpl` | Lecteur XCF maison (toutes versions, RLE/zlib, 8–32 bits et flottant, indexé, niveaux de gris) : composition des calques (modes de calque GIMP, masques, groupes), arbre des calques avec visibilité, infos. XCF compressé (décodage gzip/bzip2/xz maison), piles de calques ORA. Brosses (GBR, GIH, VBR), motifs (PAT), dégradés (GGR) et palettes (GPL) dessinés, avec tableaux |
| Textures · photos · RAW | `.dds` `.heic` `.heif` `.dng` | DDS : BC1–BC7 (BC6H HDR avec tone mapping), formats non compressés et flottants, mipmaps, cubemaps, tableaux, volumes, vues par canal. HEIC/HEIF : décodeur du navigateur ou libheif (WebAssembly, LGPL, fichier séparé remplaçable) : grilles, rotation, alpha, images auxiliaires, cartes de profondeur, EXIF. DNG : aperçu intégré et développement RAW (non compressé, JPEG sans perte, deflate ; linéarisation, balance des blancs, matrice de couleur, dématriçage), EXIF |

</details>

<details><summary><b>Diagrammes</b> — draw.io · Visio</summary>

| Format | Extensions | Moteur · affichage |
| --- | --- | --- |
| Diagrammes | `.drawio` `.dio` `.vsdx` `.vsdm` `.vstx` `.vssx` | Moteur de rendu SVG maison : draw.io (fichiers compressés et multipages, formes intégrées, connecteurs, styles, libellés HTML nettoyés par DOMPurify), Visio (héritage des formes maîtres et des feuilles de style, toutes les lignes Geometry, groupes, connecteurs, mise en forme du texte, motifs de remplissage, dégradés, thèmes, images EMF/WMF, pages d’arrière-plan). Choix de la page, déplacement, zoom, ajustement, canevas sombre, liens |

</details>

<details><summary><b>3D et CAO</b> — modèles 3D · STEP/IGES · DXF/DWF · DWG · SolidCraft · SolidWorks</summary>

| Format | Extensions | Moteur · affichage |
| --- | --- | --- |
| Modèles 3D | `.stl` `.obj` `.ply` `.glb` `.gltf` `.3mf` `.off` `.fbx` `.dae` | three.js (WebGL, rotation, zoom, déplacement, tactile, Draco et meshopt, analyse dans un Web Worker). Les fichiers `.mtl` et textures des OBJ, les `.bin` externes et images des glTF, et les textures DAE/FBX/3MF sont lus depuis les fichiers associés (📁 ou glisser-déposer) |
| CAO (B-rep) | `.step` `.stp` `.stpz` `.iges` `.igs` `.brep` | OpenCascade (occt-import-js, WebAssembly, Web Worker) : assemblages, liste des pièces, couleurs, qualité de tessellation au choix. `.stpz` désigne un STEP compressé avec gzip |
| Dessins CAO 2D | `.dxf` `.dwf` `.dwfx` | Moteur de rendu Canvas 2D maison : DXF (ASCII et binaire, R12–2018+, blocs, cotes, hachures, MTEXT, texte coréen), DWF (flux W2D, feuilles, vignette de repli), DWFx (pages XPS, polices incorporées). Liste des calques, choix objet/présentation (fenêtres)/feuille, fond clair ou sombre, barre d’informations. Les références externes DXF (xrefs) et les entités IMAGE sont lues depuis les fichiers associés (calques des xrefs sous la forme `XREF\|calque`) |
| Dessins AutoCAD (plugin distinct) | `.dwg` `.dwt` | **File Preview DWG** — [dépôt distinct](https://github.com/hangams84/orca-file-preview-dwg), GPL-3.0-or-later, à installer séparément (URL Git `https://github.com/hangams84/orca-file-preview-dwg.git`, sources dans [dwg-plugin/](dwg-plugin/README.md)). LibreDWG (WebAssembly, Web Worker) + Canvas : espace objet et présentations, calques, blocs, texte coréen, cotes, hachures |
| Conceptions SolidCraft | `.sc` `.solidcraft` | Lecteur maison : historique des fonctions, esquisses (SVG) et paramètres des paquets `.sc` (ZIP) et des conceptions JSON ; le modèle 3D depuis les maillages d'affichage enregistrés, ou maillé ici depuis la B-rep exacte (plans, cylindres, cônes, sphères, tores, NURBS) avec les couleurs des corps. Une conception enregistrée sans modèle montre son historique et indique que SolidCraft le recalcule |
| SolidWorks | `.sldprt` `.sldasm` `.slddrw` `.slddrt` `.prtdot` `.asmdot` `.drwdot` | Lecteur de conteneur maison (OLE/CFB jusqu’à 2014, nouveau format depuis 2015) : images d’aperçu enregistrées, maillage d’affichage de la pièce en 3D, **assemblage 3D** (positions enregistrées + maillages, sinon fichiers de pièces fournis via 📁), propriétés, configurations, fichiers référencés, noms des fonctions, historique d’enregistrement |

</details>

<details><summary><b>Électronique</b> — SPICE · OrCAD · Allegro · KiCad · EPLAN · Altium</summary>

| Format | Extensions | Moteur · affichage |
| --- | --- | --- |
| Circuits SPICE · OrCAD PSpice | `.cir` `.sp` `.spi` `.spice` `.ckt` `.net` `.lib` `.out` | Lecteur de netlist maison + ngspice 46 (WebAssembly, mode de compatibilité PSpice) qui simule dans l'aperçu : courbes transitoires, AC (dB/phase), DC et point de fonctionnement, balayages `.STEP PARAM/TEMP`, scripts ngspice `.control`, bibliothèques incluses via 📁 ou glisser-déposer. Tables des composants, nœuds, modèles et sous-circuits, source mise en évidence. Lit aussi les bibliothèques de modèles (`.lib`) et les sorties PSpice (`.out`) ; les fichiers d'autres outils avec ces suffixes s'affichent en texte |
| OrCAD Capture · Allegro PCB | `.opj` `.dsn` `.olb` `.brd` | Lecteurs maison : arborescence et réglages du projet (`.opj`) ; conceptions et bibliothèques Capture (`.dsn` `.olb`, CFB) : schémas, pages, composants placés, boîtiers (empreinte, broches), symboles, chaînes ; cartes Allegro / OrCAD PCB (`.brd`, 16.x–19.0) : version, unités, carte de placement des composants, équipotentielles, empreintes, padstacks. Les fils du schéma, le contour de la carte et le routage ne sont pas dessinés. Les fichiers Specctra `.dsn` et Eagle `.brd` sont signalés comme tels |
| KiCad | `.kicad_sch` `.kicad_pcb` `.kicad_mod` `.kicad_sym` `.kicad_pro` `.kicad_wks` | Analyseur d’expressions S et moteur de rendu SVG maison (KiCad 6–10, police filaire newstroke de KiCad) : schémas, circuits imprimés (affichage des couches, retournement recto/verso), empreintes, bibliothèques de symboles, résumé du projet, infobulles sur les pastilles, broches et réseaux. Avec le dossier du projet : navigation dans les feuilles hiérarchiques et cartouches personnalisés |
| EPLAN Electric P8 | `.edz` `.zw1` `.elk` `.ell` `.elr` `.els` `.ela` `.elp` `.elx` `.zx1` `.ema` `.emp` | Lecteur 7z (LZMA/LZMA2) et ZIP maison : données d’articles EDZ, images et documents PDF, **graphismes des macros** (PXF : lignes, arcs, courbes, textes, par variante), sauvegardes de projet avec propriétés, descriptions de pages, **liste des articles**, images et arborescence du contenu, fichiers de liaison + dossier de projet 📁 (`.edb`) |
| Altium Designer : schémas | `.schdoc` `.schdot` `.schlib` | Lecteur d’enregistrements propre (formats d’enregistrement binaire et ASCII) + moteur de rendu SVG : feuille avec cadre et cartouche, fils, bus, étiquettes de réseau, ports d’alimentation, ports, symboles de feuille, composants dans chaque partie et mode d’affichage, broches, paramètres, notes et images incorporées. Un clic sur un composant ouvre son inspecteur ; tables des composants (nomenclature) et des réseaux. Bibliothèques : liste des symboles, choix de la partie et du mode d’affichage, table des broches. Avec le dossier du projet, les symboles de feuille ouvrent leurs sous-feuilles |
| Altium Designer : circuits imprimés · bibliothèques | `.pcbdoc` `.pcblib` `.pcbdot` `.intlib` | Lecteur propre : circuit imprimé 2D avec liste des couches et interrupteurs, retournement dessus/dessous — pistes, arcs, pastilles (rondes, rectangulaires, octogonales, arrondies, oblongues), vias, remplissages, polygones coulés, textes, contour de la carte et découpes. Un clic sur un composant, une pastille ou une piste affiche les détails et met le réseau en évidence ; tables des composants et des réseaux. Bibliothèques d’empreintes avec table des pastilles. Bibliothèques intégrées : symboles, paramètres et empreintes liées |
| Altium Designer : projets | `.prjpcb` `.libpkg` `.outjob` `.prjpcbstructure` `.harness` | Vue d’ensemble du projet : documents par type, paramètres, variantes, groupes de sorties, hiérarchie (depuis `.PrjPcbStructure` ou les feuilles) ; avec 📁 les documents s’ouvrent dans l’aperçu. Travaux de sortie, caches de structure et définitions de faisceaux sous forme de tables |

</details>

<details><summary><b>Robotique et simulation</b> — URDF/xacro · Gazebo SDFormat · OpenUSD · journaux ROS</summary>

| Format | Extensions | Moteur · affichage |
| --- | --- | --- |
| Descriptions de robots (ROS) | `.urdf` `.xacro` | Lecteur XML et processeur xacro maison (règles de ROS 2 xacro 2.x, évaluateur d’expressions sûr sans eval) + three.js : arbre cinématique, formes primitives, origines et matériaux, les six types d’articulations, limites, mimic, curseurs d’articulation, affichage visuel/collision/repères/axes au choix. Ouvre aussi les `.urdf.xacro`. Les maillages et les fichiers `xacro:include` sont lus depuis les fichiers associés |
| Mondes et modèles Gazebo (SDFormat) | `.sdf` `.world` | Lecteur SDFormat 1.4–1.11 maison + la scène robot (three.js) : mondes à plusieurs modèles, `<include>` (merge compris), modèles imbriqués, repères, `relative_to` et `placement_frame`, primitives (cône compris), maillages, polylignes, cartes de hauteur et routes, matériaux (flux PBR métal et spéculaire, matériaux Gazebo/*), les neuf types d’articulations (dont ball, universal, screw, gearbox). **Capteurs** dessinés selon leur type (champs de vision des caméras standard, de profondeur, RGB-D, thermiques, de segmentation et logiques, éventails lidar avec leurs nappes verticales, cône sonar, repères IMU, GNSS, altimètre, magnétomètre, force-couple et contact) avec un tableau des capteurs (type, fréquence, topic, bruit, lien) ; **lumières** (rayons directionnels, cônes de spots, portées des sources ponctuelles) avec un tableau des lumières ; réglages du monde (profils physiques, gravité, champ magnétique, atmosphère, vent, scène, origine géodésique, la caméra de l’interface comme vue initiale) ; **acteurs** qui parcourent leurs trajectoires scriptées (lecture, curseur temporel) ; populations (grid, random, uniform, linear ; 1 000 clones restent fluides) ; poses `<state>` enregistrées ; affichage de l’inertie (centre de masse + boîte équivalente) ; arbre des paramètres des plugins ; détection Gazebo Classic ou Gazebo Sim ; arbre du contenu avec recherche, lié à la sélection 3D ; nombre d’éléments non dessinés. Les fichiers SD de chimie s’ouvrent via le [menu des domaines](#menu-des-domaines), les `.sdf` binaires en informations de fichier |
| OpenUSD (Isaac Sim) | `.usd` `.usda` `.usdc` `.usdz` | Chargeur USD de three.js (USDC binaire compris) + analyseur USDA et composition de scène maison (sous-calques, références, payloads, variantes) : vue 3D (upAxis, metersPerUnit), arbre des prims avec recherche, physique (articulations, corps rigides, collisionneurs, limites et moteurs des liaisons, PhysX), métadonnées de la scène ; calques et textures externes via 📁 |
| Journaux ROS (rosbag) | `.bag` `.mcap` `.db3` `.db3.zstd` `.mcap.zstd` | Lecteurs maison : bag ROS 1 (non compressé, blocs bz2 et lz4), MCAP (blocs lz4 et zstd ; messages ros1, CDR, JSON et Protobuf), SQLite rosbag2 de ROS 2 (les bags antérieurs à Iron sans définitions enregistrées sont décodés avec des définitions de messages intégrées). Panneaux selon le type de message : graphiques temporels des champs numériques, lecture d’images, d’images compressées et de profondeur (H.264 via WebCodecs), LaserScan, PointCloud2 en 3D, trajectoires de chemin et d’odométrie, cartes OccupancyGrid, arbre tf, tableaux de journaux et de messages. **Lecture synchronisée** sur une seule frise (lecture, pas à pas, vitesse, recherche ; un clic sur un graphique ou une ligne de tableau s’y place). Le panneau File Preview lit par plages et ouvre des bags de plusieurs Go. Les définitions de messages sont lues au format `.msg` et en IDL ROS 2 ; les `.db3.zstd` et `.mcap.zstd` compressés en entier par zstd sont décompressés en mémoire (jusqu’à 2 Gio). Bags de plusieurs Go : l’[extension Large File](https://github.com/hangams84/orca-file-preview-largefile-extention) écrit un MCAP de synthèse de moins de 45 Mo (vue d’ensemble, fenêtre temporelle, choix des topics, dossiers rosbag2 découpés fusionnés) qui s’ouvre dans cet aperçu |

</details>

<details><summary><b>Simulation et dynamique</b> — MuJoCo · Simulink · Adams · RecurDyn · CoppeliaSim · Webots · Protocol Buffers · XML</summary>

| Format | Extensions | Moteur · affichage |
| --- | --- | --- |
| MuJoCo (MJCF) | `.mjcf` `.xml` | Lecteur MJCF maison + la scène robot (three.js) : arbre des corps, valeurs par défaut et classes (`<default>`), tous les types de geom, `<include>`, maillages et textures via 📁, curseurs d’articulation, keyframes, tableaux des actionneurs, capteurs, tendons, contraintes d’égalité et contacts. Rien n’est simulé |
| MATLAB Simulink | `.slx` `.mdl` | Lecteur maison (paquets SLX, MDL texte) : schémas-blocs en SVG, navigation dans les sous-systèmes avec fil d’Ariane, inspecteur de blocs (paramètres), réglages du solveur, vignette. Les diagrammes Stateflow sont listés, pas dessinés. Rien n’est exécuté dans le modèle |
| Adams | `.adm` | Lecteur maison de jeux de données Adams/Solver : pièces, marqueurs, liaisons, mouvements et forces, formes GRAPHICS en 3D, curseurs d’articulation et tableaux. Les expressions (`FUNCTION=`) ne sont pas évaluées. Les binaires Adams View (`.bin` dans le panneau File Preview) n’affichent que les informations de fichier |
| RecurDyn | `.rdyn` | Informations de fichier uniquement (conteneur, chaînes de version, images intégrées) : le format n’est pas publié |
| CoppeliaSim | `.ttt` `.ttm` | Lecteur maison : informations d’en-tête, arbre des objets, vignette, maillages des formes quand ils peuvent être récupérés. Les articulations sont affichées comme des repères fixes |
| Webots | `.wbt` `.proto` | Lecteur maison + la scène robot : arbre de la scène, articulations avec limites, périphériques (caméras, lidars, capteurs), DEF/USE, PROTO locaux développés via 📁, PROTO manquants ou web affichés comme boîtes de remplacement étiquetées. Le code des modèles PROTO n’est pas exécuté |
| Protocol Buffers · XML | `.proto` `.xml` | Arbre de schéma Protocol Buffers (package, messages, champs, oneofs, enums, services) ; arbre d’éléments XML générique avec recherche. Autres formats de même suffixe : [menu des domaines](#menu-des-domaines) |

</details>

<details><summary><b>Moteurs de jeu</b> — Unity · Unreal Engine</summary>

| Format | Extensions | Moteur · affichage |
| --- | --- | --- |
| Unity | `.unity` `.prefab` `.asset` `.mat` `.anim` `.controller` `.meta` `.unitypackage` | Lecteur Unity YAML maison : hiérarchie et inspecteur, disposition 3D des transforms (primitives intégrées, couleurs des matériaux, instances de prefab), matériaux, courbes d’animation, diagramme de la machine à états, réglages d’import `.meta`, en-tête/types/objets des SerializedFile binaires, arborescence du paquet avec images d’aperçu et assets contenus ouverts sur place ; vrais maillages des fichiers modèles FBX, OBJ, DAE et glTF (📁 ou dans le paquet ; sous-maillage choisi par le fileID du `.meta`) |
| Unreal Engine | `.uasset` `.umap` `.uproject` `.uplugin` | Lecteur de paquets maison (fichiers enregistrés par l’éditeur UE4 et UE5) : résumé du paquet, vignettes, tables des noms/imports/exports, acteurs d’un niveau, références souples, registre des assets ; descripteurs de projet et de plugin (modules, plugins). Les paquets cuits et IoStore sont seulement signalés |

</details>

<details><summary><b>Données et IA</b> — modèles d’IA · NumPy · nuages de points · voxels · cartes/SIG</summary>

| Format | Extensions | Moteur · affichage |
| --- | --- | --- |
| Modèles d’IA (PyTorch) | `.pt` `.pth` `.ckpt` `.chkpt` `.pt2` `.ptl` `.safetensors` | Interpréteur pickle maison qui **n’exécute jamais de code** : state_dict, modules sauvegardés en entier, TorchScript, torch.export, checkpoints Lightning, pickles à l’ancien format, safetensors. Sept vues (**graphe d’opérateurs**, arbre des modules, tableau des couches, carte des paramètres, schéma d’architecture déduit, **inspecteur de tenseurs**, informations du checkpoint) et export SVG/PNG/JSON/Markdown. Le panneau File Preview lit les fichiers par plages d’octets : il ouvre des fichiers de plusieurs Go, ainsi que les fichiers bin et pkl reconnus par leur contenu |
| Modèles d’IA (ONNX, TFLite, GGUF, Keras, NumPy) | `.onnx` `.tflite` `.gguf` `.keras` `.h5` `.hdf5` `.npy` `.npz` | Mêmes vues : graphes d’opérateurs ONNX, TFLite et Keras, métadonnées GGUF et valeurs des tenseurs quantifiés (Q4_K, etc.), tableaux HDF5 et NumPy. Données externes ONNX via le dossier 📁 |
| Vues de données NumPy | `.npy` `.npz` | Cartes de profondeur et tableaux 2D en image à palette (plage de valeurs, 0/NaN invalides, valeur sous le pointeur) ; images RVB(A) ; nuages de points N×3+ ; voxels D×H×W avec curseur de coupe et tranches (à côté des vues de tenseurs) |
| Nuages de points | `.pcd` `.las` `.laz` (et `.ply` de points seuls) | Lecteurs PCD (ascii, binary, binary_compressed) et LAS 1.0–1.4 maison + laz-perf (WebAssembly) : couleur selon RVB, altitude, intensité, classe ASPRS, numéro de retour, temps GPS ou champs supplémentaires ; taille des points ; en-tête, VLR, système de coordonnées et statistiques par champ ; grands nuages sous-échantillonnés uniformément |
| Voxels | `.vox` | MagicaVoxel : maillages de voxels limités aux faces visibles ; palette, placements de scène, matériaux et calques |
| Données cartographiques / SIG | `.geojson` `.topojson` `.kml` `.kmz` `.gpx` `.shp` `.dbf` `.gpkg` `.qgs` `.qgz` | Lecteurs maison + proj4 (systèmes de coordonnées) + sql.js (GeoPackage) : carte vectorielle par couche (déplacement/zoom, graticule, échelle), fenêtre d’attributs au clic, table attributaire triable et filtrable, profil altimétrique GPX, systèmes coréens (EPSG:5186 …), attributs CP949, couches et styles des projets QGIS. Fichiers annexes des shapefiles et données QGIS via 📁. Pas de fond de carte (pas de réseau) |

</details>

<details><summary><b>Chimie</b> — PDB/PDBQT · MOL2 · molfile/SD MDL · SMILES</summary>

| Format | Extensions | Moteur · affichage |
| --- | --- | --- |
| PDB · PDBQT | `.pdb` `.pdbqt` | Lecteur maison : modèles, chaînes, structure secondaire HELIX/SHEET, liaisons d’après les enregistrements CONECT ou les distances interatomiques, facteurs B. PDBQT : charges partielles, types d’atomes AutoDock, arbre de torsion, poses Vina avec leur affinité de liaison. Les `.pdb` binaires de symboles de débogage Microsoft affichent les informations de fichier |
| MOL2 | `.mol2` | Tripos MOL2 à plusieurs molécules : types d’atomes, charges partielles, ordres de liaison, résidus |
| Molfile MDL · fichier SD | `.mol` `.sdf` | Molfiles V2000 et V3000, fichiers SD avec champs de données (tableau des enregistrements). Le `.sdf` est distingué du SDFormat de Gazebo avec le [menu des domaines](#menu-des-domaines) |
| SMILES | `.smi` `.smiles` | Analyseur SMILES maison avec mise en page 2D de la structure (coordonnées générées) |

**Vues** : 3D (boules et bâtonnets, bâtonnets, sphères pleines, fil de fer, cartoon ; couleur par élément, chaîne, résidu, structure secondaire,
facteur B, charge ou branche de torsion ; survol ou clic sur un atome pour ses détails ; mesure de distance), structure 2D en SVG, tableaux
triables (enregistrements/poses, atomes, résidus, chaînes, liaisons, propriétés), informations (formule de Hill, masse molaire, effectifs, charge).

</details>

<details><summary><b>Imagerie médicale</b> — DICOM · NIfTI · NRRD · MetaImage</summary>

| Format | Extensions | Moteur · affichage |
| --- | --- | --- |
| DICOM | `.dcm` | Lecteur maison : VR explicite et implicite, big endian, deflated, séquences, tags privés, jeux de caractères (coréen compris), objets multi-frame et enhanced. Syntaxes de transfert décodées : non compressé (LE, BE), deflated, RLE lossless, JPEG baseline, JPEG lossless (JPEG 2000, JPEG-LS, HTJ2K et MPEG affichent l’en-tête et un message). Séries assemblées depuis le dossier 📁 dans l’ordre de position des coupes (choix de la série), arbre DICOMDIR. Le panneau File Preview ouvre aussi `DICOMDIR` et les fichiers DICOM sans extension |
| NIfTI · ANALYZE | `.nii` `.nii.gz` | NIfTI-1/2, tous les types de données, orientation sform/qform, 4D/5D. Le panneau File Preview ouvre aussi les paires `.hdr`/`.img` (NIfTI, ANALYZE 7.5) |
| NRRD | `.nrrd` `.nhdr` | Données attachées et séparées (`.nhdr` + son fichier de données via 📁) ; encodages raw, gzip, bzip2, ascii et hex |
| MetaImage | `.mha` `.mhd` | `.mha` en un seul fichier ; `.mhd` + son fichier de données `.raw`/`.zraw` (via 📁) |

**Vues** : trois plans orthogonaux, un seul plan ou 2×2 avec la 3D (coupes ou MIP orientable) ; réticule synchronisé ; fenêtrage (window/level)
avec préréglages (du fichier, CT cerveau, abdomen, poumon, os, médiastin, auto, complet) ; palettes de couleurs ; zoom et déplacement ; valeur sous
le pointeur avec coordonnées LPS/RAS en mm ; lettres d’orientation ; curseur temporel ; mesure de distance ; informations (dimensions, espacement,
orientation, histogramme) ; table des tags avec recherche (dictionnaire de 2 434 tags). Les exemples sont des fantômes synthétiques ; aucune donnée de patient.

</details>

<details><summary><b>Impression 3D et CNC</b> — G-code · G-code binaire · 3MF tranché · programmes CNC</summary>

| Format | Extensions | Moteur · ce que vous voyez |
| --- | --- | --- |
| G-code (imprimantes 3D) | `.gcode` `.g` `.gco` | Interpréteur maison : G0/G1, arcs G2/G3 (I/J et R), positions et extrusion absolues et relatives (G90/G91, M82/M83, G92), pouces/mm, rétraction firmware (G10/G11), changements d’outil. Couches d’après les commentaires du trancheur ou Z ; types de ligne d’après les commentaires du trancheur (styles PrusaSlicer, Cura, Simplify3D et Bambu Studio/OrcaSlicer). Couleurs par type, vitesse, hauteur de couche, largeur, extrudeur, ventilateur, température ou couche ; déplacements affichés ou masqués ; curseurs de plage de couches ; simulation lecture/défilement liée dans les deux sens au listing du code (clic sur une ligne ou sur la trajectoire) ; vignettes intégrées (PNG, JPG, QOI), réglages du trancheur et statistiques |
| G-code binaire | `.bgcode` | Lecteur maison du format G-code binaire : décompression heatshrink et MeatPack, contrôle CRC, métadonnées et vignettes ; dessiné comme le G-code |
| 3MF tranché | `.gcode.3mf` | Le G-code de chaque plateau (`Metadata/plate_N.gcode`) avec un sélecteur de plateau, les images des plateaux et les couleurs de filament des informations de tranchage |
| Programmes CNC | `.nc` `.ngc` `.mpt` `.mpf` `.spf` `.tap` `.cnc` | Interpréteur maison avec détection du dialecte : Fanuc/ISO (numéros O, sous-programmes M98/M99, variables de macro avec IF/GOTO/WHILE, cycles fixes G73/G81–G89 développés, programmes de tour), LinuxCNC (sous-programmes et boucles o-word, paramètres numérotés et nommés, expressions), Sinumerik (paramètres R, variables DEF, IF/FOR/WHILE/REPEAT, arcs CR=, frames TRANS/ROT, CYCLE81–89 développés, autres cycles en repères). Rapides et passes d’usinage dans leurs propres couleurs, arcs en G17/G18/G19, décalages d’origine, pouces/mm, liste d’outils avec une couleur par outil, encombrement d’usinage, temps de cycle, listing du code coloré, curseur d’avancement et un avertissement pour chaque mot non dessiné. Un fichier `.nc` contenant des données NetCDF affiche ses dimensions, variables et attributs |

**Projets de trancheur** (`.3mf` de Bambu Studio, OrcaSlicer et PrusaSlicer ; la ligne de 3D et CAO) : plateaux avec leur plateau d’impression (sélecteur de plateau, tous les plateaux), objets avec leurs pièces, modificateurs, pièces négatives et bloqueurs de supports, attribution des extrudeurs et couleurs peintes (le filament dominant de chaque triangle), filaments, résumé des réglages d’impression et vignettes des plateaux. Les fichiers 3MF Production Extension (composants dans `3D/Objects/*.model`) sont assemblés. `.mpt` n’a pas de propriétaire documenté : il est lu comme un programme G-code ISO et le dialecte est déduit du contenu. Les temps de cycle CNC supposent une vitesse rapide de 5 000 mm/min.

</details>

### Menu des domaines

Quand plusieurs domaines utilisent le même suffixe, l’aperçu ouvre le domaine que suggère le contenu et propose les autres dans la liste
**Field** (domaine) de la barre d’outils. Votre choix est mémorisé pour chaque fichier.

- `.sdf` : Robotique · Gazebo SDFormat / Chimie · fichier SD MDL
- `.xml` : MuJoCo MJCF / URDF / Gazebo SDFormat / arbre XML
- `.proto` : Webots PROTO / schéma Protocol Buffers
- `.mdl` : modèle Simulink / autre (modèle du moteur Source et similaires : informations de fichier)
- `.bin` (panneau File Preview) : poids de modèle d’IA / binaire Adams View

## Fichiers volumineux

Orca transmet **au plus 50 Mo** d’un fichier à l’éditeur d’un plugin (sauf images et PDF ; un plugin ne peut pas modifier cette limite, voir
[stablyai/orca#46775](https://github.com/stablyai/orca/issues/46775)). Ouvrez les fichiers plus volumineux dans le panneau File Preview ou avec
l’extension Large File, un plugin distinct.

| Où | Taille | Comment |
| --- | --- | --- |
| Onglet d’éditeur d’Orca | jusqu’à 50 Mo | le fichier est ouvert tel quel |
| **Panneau File Preview** (barre latérale droite) | jusqu’à 1 Go · sans limite pour les formats lus par plages (bags ROS, modèles d’IA) | les mêmes moteurs de rendu ; seules les plages d’octets nécessaires sont lues |
| [Extension Large File](https://github.com/hangams84/orca-file-preview-largefile-extention) (plugin distinct) | plusieurs Go | écrit un aperçu d’au plus 45 Mo (MCAP de synthèse, 3D simplifiée…) et l’ouvre |

Le G-code et les programmes CNC s’ouvrent quelle que soit leur taille dans le panneau File Preview : le fichier est lu par plages, les petits mouvements consécutifs sont fusionnés et le listing du code garde les 50 000 premières et les 20 000 dernières lignes.

Les fichiers STEP peuvent aussi être compressés avec gzip et ouverts en `.stpz` (un STEP se réduit généralement d’un facteur 5 à 8) : `gzip -c model.step > model.stpz`.

### Panneau File Preview

Ouvrez le panneau **File Preview** dans la barre latérale droite et utilisez « Open file… », « Open folder… » ou le glisser-déposer : le fichier
s’affiche avec les mêmes moteurs de rendu, sans la limite de 50 Mo de l’éditeur d’Orca (seules les limites des moteurs de rendu s’appliquent,
jusqu’à 1 Go), y compris pour les fichiers situés hors d’un espace de travail. Les fichiers ouverts ensemble servent de fichiers associés. Le
panneau ne demande aucune autorisation supplémentaire.

## Fichiers associés (📁 ou glisser-déposer)

Orca ne transmet à un éditeur que le fichier ouvert. Choisissez un dossier avec le bouton 📁 de la barre d’outils (maintenez Maj
pour choisir des fichiers individuels) ou déposez des fichiers sur l’aperçu : le plugin les lit alors dans son cadre en bac à sable.

| Aperçu | Ce qu’apporte un dossier ou des fichiers déposés |
| --- | --- |
| Robot (URDF/xacro) | Les maillages (STL, DAE avec textures, OBJ avec `.mtl`, glTF) remplacent les espaces réservés, la pose des articulations est conservée ; `xacro:include` est résolu (`$(find pkg)`, chemins relatifs, imbrication). SDF : modèles `<include>` (`model://`, chemins relatifs, `model.config`) et images de cartes de hauteur. Les URI Fuel et autres adresses web sont listées, jamais téléchargées |
| 3D | Matériaux et textures OBJ, `.bin` externes et images glTF, textures DAE |
| Dessin CAO (DXF) | Références externes (xrefs) insérées sous la forme `XREF\|calque`, entités IMAGE dessinées |
| KiCad | Navigation dans les sous-feuilles avec les références propres à chaque instance, `.kicad_pro` → schéma et circuit imprimé, `.kicad_wks` personnalisé |
| Altium | `.PrjPcb` → schémas, circuits imprimés et bibliothèques s’ouvrent dans l’aperçu ; les symboles de feuille ouvrent leurs sous-feuilles ; hiérarchie depuis `.PrjPcbStructure` |
| SolidWorks | **Assemblage 3D** à partir des positions enregistrées (les fichiers enregistrés depuis 2015 n’ont pas besoin des pièces ; ceux jusqu’à 2014 utilisent les pièces fournies) |
| EPLAN | Macros dessinées (`.ema` `.emp`, macros contenues dans un `.edz`) ; `.elk` + dossier `.edb` → propriétés du projet, pages, liste des articles |
| Imagerie médicale | Dossier de série DICOM → volume empilé selon la position des coupes, avec choix de la série (jusqu’à 1 Go) ; les fichiers de données des `.mhd`, `.nhdr` et `.hdr` (`.raw` `.zraw` `.img` …) |
| Simulation (MuJoCo · Webots) | Fichiers `<include>` MJCF, maillages (STL, OBJ) et images de texture ; les fichiers PROTO Webots locaux remplacent les boîtes de remplacement |

## Installation · mise à jour · suppression

### Dans l’application Orca (recommandé)

Suivez les quatre étapes du [Démarrage rapide](#démarrage-rapide) (Orca **1.4.252** ou version ultérieure). Guide pas à pas avec captures d’écran :
[docs/install-guide/fr.md](docs/install-guide/fr.md)

<!-- install-guide-thumbs -->
<a href="docs/install-guide/fr.md"><img src="docs/install-guide/fr/05-from-git-url.png" width="32%" alt="5"><img src="docs/install-guide/fr/08-install.png" width="32%" alt="8"><img src="docs/install-guide/fr/10-enable.png" width="32%" alt="10"></a>

Pour les fichiers `.dwg` et `.dwt`, installez de la même manière `https://github.com/hangams84/orca-file-preview-dwg.git`.

### En ligne de commande

```sh
# Installer la dernière version depuis GitHub (Orca 1.4.252+). Orca affiche les accès demandés et une empreinte d'approbation.
orca plugin install https://github.com/hangams84/orca-file-preview
orca plugin install https://github.com/hangams84/orca-file-preview --approve <fingerprint>
# Une version précise : https://github.com/hangams84/orca-file-preview#v1.0.2

# Ou depuis un dossier local
orca plugin install ./plugin
```

### Exécutables et scripts

Téléchargez-les depuis [GitHub Releases](https://github.com/hangams84/orca-file-preview/releases). Il faut un ordinateur sur lequel Orca 1.4.248
ou une version ultérieure est installé et a été lancé au moins une fois ; aucun droit d’administrateur n’est nécessaire. Chaque programme
d’installation affiche les accès qu’Orca vous demande d’approuver et ne les approuve qu’après votre confirmation.

| Système | Exécutable | Scripts (paquet zip ou tar.gz) |
| --- | --- | --- |
| Windows 10/11 | `FilePreviewSetup-<version>.exe` (menu : installer · mettre à jour · désinstaller · état) | `installer\windows\install.cmd` |
| macOS | `File-Preview-Setup-<version>-macos.zip` → *File Preview Setup.app* | `installer/macos/Install File Preview.command` |
| macOS · Linux | `sh file-preview-setup-<version>.run [install\|update\|uninstall\|status]` | `sh installer/linux/install.sh` (Linux) |

- Les exécutables ne sont pas signés. Si Windows SmartScreen en bloque un, choisissez *Informations complémentaires* → *Exécuter quand même* ; sur macOS, faites Contrôle-clic → *Ouvrir* pour contourner Gatekeeper.
- Orca 1.4.248 à 1.4.251 ne disposent pas de `plugin install` : les programmes d’installation y enregistrent le dossier comme plugin de développement avec `plugin dev load` ; ne supprimez pas ce dossier.
- Les programmes d’installation refusent Windows 7/8 avec un message clair, car Orca nécessite Windows 10 ou une version ultérieure.

Toutes les options : [installer/README.md](installer/README.md)

### Mise à jour et désinstallation

| Installé avec | Mise à jour | Désinstallation |
| --- | --- | --- |
| Application Orca · CLI (clé avec `orca plugin list`) | `orca plugin update <clé>` | `orca plugin uninstall <clé>` |
| Exécutables | menu de `FilePreviewSetup-<version>.exe` ou `/update` · `file-preview-setup-<version>.run update` · *File Preview Setup.app* sur macOS | de même, avec `/uninstall` · `uninstall` |
| Scripts | `installer\windows\update.cmd` · macOS `Update File Preview.command` · `sh installer/linux/update.sh` | `uninstall.cmd` · `Uninstall File Preview.command` · `sh installer/linux/uninstall.sh` |

Une installation par URL Git passe à la dernière étiquette (tag) de version lors de la mise à jour. Les exécutables et les scripts consultent
la dernière release GitHub de ce dépôt, téléchargent le paquet, vérifient son empreinte SHA-256 et réinstallent après votre approbation ; la
version précédente est conservée. `--check` (sous Windows : `-Check`) se contente de vérifier, sans installer.

## Cœur Rust

Les noyaux de calcul intensif de File Preview — décompression (LZ4, zstd, bzip2, xz…), conversion de textures et d’images, nuages de points —
s’exécutent dans un module Rust compilé en WebAssembly, `fpcore.wasm` (sources dans `rust/`). File Preview et l’extension Large File partagent ce même module.

- Chaque noyau conserve sa version TypeScript comme solution de repli, et les deux doivent produire un résultat identique (vérifié avec `node tools/rust-parity.mjs`).
- Liste des noyaux et mesures de performance : [docs/rust-core.md](docs/rust-core.md)

## Limites

- **Limite de 50 Mo de l’éditeur** : Orca transmet au plus 50 Mo d’un fichier à l’éditeur d’un plugin. Ouvrez les fichiers plus volumineux dans le
  [panneau File Preview](#panneau-file-preview) ou avec l’extension Large File ([Fichiers volumineux](#fichiers-volumineux)). Le plugin accepte lui-même jusqu’à 1 Go.
- **Formats ouverts d’abord dans la vue Source** : Orca ouvre lui-même `.txt` `.csv` `.tsv` `.html` `.htm` ; sa vue Source s’affiche donc
  en premier. Choisissez l’aperçu avec le sélecteur de vue en haut à droite de l’onglet.
- **Texte qui n’est pas en UTF-8 (EUC-KR …)** : Orca le transmet décodé en UTF-8, si bien que les caractères deviennent �. Choisissez le même
  fichier avec **Open the original file…** dans la barre d’avis au-dessus de l’aperçu, ou ouvrez-le dans le [panneau File Preview](#panneau-file-preview), pour le voir dans son propre encodage.
- **Taille gérée par le moteur de CAO** : les fichiers STEP ouverts avec OpenCascade plafonnent en pratique autour de 200 Mo.

<details><summary>Plus : encodages, mesures CAO, ce qui n’est pas dessiné par format, couverture des tests</summary>

- **Fichiers texte qui ne sont pas en UTF-8** : l’onglet d’éditeur d’Orca traite un fichier sans octet NUL dans ses 8 premiers Ko comme
  du texte et le transmet décodé en UTF-8. Dans les `.txt` `.csv` `.html` `.dxf` (R12) enregistrés en EUC-KR (CP949), Shift_JIS, etc., les caractères
  deviennent alors � et le plugin ne peut pas les récupérer. **Save as UTF-8…** (bureau) écrit une copie UTF-8 (CSV avec le BOM dont Excel a
  besoin, HTML avec sa déclaration charset modifiée ; pas le DXF, qui doit garder sa page de code). En ligne de commande :
  `iconv -f CP949 -t UTF-8 in.csv > out.csv` · PowerShell 7 : `Get-Content in.csv -Encoding 949 | Set-Content out.csv -Encoding utf8BOM`.
- **Taille gérée par le moteur de CAO** : OpenCascade (WebAssembly 32 bits, jusqu’à 4 Go de mémoire). Mesures sur des assemblages synthétiques
  comportant de nombreuses pièces : 61 Mo en 1,5 min · 189 Mo en 14 min · 343 Mo non terminé en 30 min · 412 Mo : mémoire insuffisante.
- **Ce qui n’est pas dessiné** :
  - EPLAN : les pages de schéma (stockage d’objets binaire propre à EPLAN, `.eod`/`.eox`) et les graphismes des bibliothèques de symboles.
  - Altium Designer : les formats ne sont pas documentés ; les lecteurs suivent des descriptions publiques du format et ont été testés sur des échantillons synthétiques générés par un script et 671 fichiers publics (sans erreur). Non dessinés : corps 3D et vue 3D, contours de polygones non coulés et objets de schéma de types d’enregistrement plus récents (comptés dans une note). Les circuits imprimés ASCII ne sont pas pris en charge, et les réseaux sont calculés par feuille (pas de connectivité à travers la hiérarchie).
  - SolidWorks : la géométrie B-rep exacte et les vues de mise en plan ne sont pas redessinées ; les images enregistrées sont affichées
    à la place. Les composants cachés ou supprimés sont seulement listés, sans être dessinés.
  - draw.io : les bibliothèques de formes (stencils) non intégrées (`mxgraph.aws4.*`, etc.) s’affichent sous forme de cadre en pointillés
    portant le nom de la forme ; les images distantes, sous forme d’espace réservé.
  - Visio : les formules ne sont pas évaluées (les valeurs enregistrées sont utilisées). Le format binaire `.vsd` n’est pas pris en
    charge (un message clair s’affiche).
  - DWF : une feuille contenant des commandes de dessin que le lecteur ne sait pas traiter affiche la vignette enregistrée dans le paquet,
    avec un avertissement.
  - DWG (plugin distinct) : les solides et régions 3D (ACIS), le contenu des images raster, les objets OLE et les xrefs ne sont pas
    dessinés ; ils sont listés dans une note.
  - ROS : encodages XCDR2/PL_CDR, unions, maps et types `@mutable` IDL et bag ROS 1 v1.2 affichent un message à la place. Les graphiques échantillonnent au plus 8 000 points par topic.
  - Office : les graphiques et SmartArt des PPTX et les styles de cellule des feuilles de calcul sont simplifiés ; les feuilles de calcul
    affichent les 20 000 premières lignes. Les équations, graphiques et objets OLE des `.hwp` s’affichent sous forme de cadres légendés.
  - Gazebo SDFormat : les angles d’articulation de `<state>` ne sont pas appliqués, les animations squelettiques des acteurs ne sont pas jouées (les
    acteurs suivent seulement leurs trajectoires) et les cartes de hauteur DEM ne sont pas lues. Les lumières du fichier sont dessinées mais n’éclairent
    pas la vue 3D. Les modèles sur Fuel et d’autres URI web sont listés, jamais téléchargés.
  - Chimie : la structure secondaire provient uniquement des enregistrements HELIX/SHEET (pas de DSSP). La mise en page 2D des structures en cage est
    approximative. Au-delà de 1,5 million d’atomes PDB, 50 000 enregistrements SD ou 100 000 lignes SMILES, seule la première partie est lue, et l’aperçu le signale.
  - Imagerie médicale : les volumes obliques sont affichés dans les plans orthogonaux les plus proches. Les séries DICOM sont limitées à 1 Go et les
    `.nii.gz` de plus de 1 Go sont refusés. Les DICOM JPEG 2000, JPEG-LS, HTJ2K et MPEG n’affichent que l’en-tête.
  - Simulation et dynamique : aucun modèle n’est simulé. Les diagrammes Stateflow de Simulink sont seulement listés, les modèles PROTO de Webots ne sont pas
    exécutés, et les binaires Adams View (`.bin`) et RecurDyn (`.rdyn`) n’affichent que les informations de fichier. Les articulations CoppeliaSim sont affichées
    comme des repères fixes ; le format `.ttt`/`.ttm` a été reconstitué à partir de la bibliothèque open source et n’a pas été vérifié sur des fichiers enregistrés par CoppeliaSim.
  - Impression 3D et CNC : la compensation de rayon d’outil (G41/G42), les axes rotatifs et les cycles d’ébauche de tournage (G70–G76, autres cycles Sinumerik) ne sont pas calculés ; la trajectoire programmée ou un repère est dessiné, avec un avertissement. Les triangles peints d’un 3MF affichent leur couleur dominante, pas le motif peint à l’intérieur. Le G-code binaire chiffré n’est pas dessiné ; programmes Heidenhain : droites et cercles seulement.
- **Couverture des tests** : les clients mobiles ont été testés avec le banc de test navigateur (profils téléphone, WebKit, mode moteur ancien), pas sur des appareils physiques.
  Les lecteurs MuJoCo, Simulink, Adams, RecurDyn, CoppeliaSim et Webots n’ont été testés qu’avec des exemples synthétiques produits par des scripts, pas encore
  avec des fichiers enregistrés par ces outils. Les exemples de chimie et d’imagerie médicale sont eux aussi synthétiques (les images médicales sont des fantômes, sans données de patient).

</details>

## Compatibilité (CI)

Orca **1.4.248** ou version ultérieure ; l’installation par URL Git nécessite **1.4.252** ou version ultérieure. La CI de compatibilité installe chaque
version d’Orca sur un système vierge (Ubuntu, macOS et Windows), puis installe et teste le plugin. Son tableau de résultats (version d’Orca × système)
n’est tenu à jour qu’à un seul endroit, le README coréen : [Compatibilité Orca (CI)](README.md#ci-matrix).

### Tests par système d’exploitation

Installation vierge du véritable Orca (1.4.258), puis installation du plugin → validation → tests unitaires → montage de chaque fichier de test → capture des rendus.

| Environnement | Exécution | Résultat |
| --- | --- | --- |
| Ubuntu 22.04 / 24.04 / 26.04 | `bash tools/platform-test/run-docker.sh 22.04 24.04 26.04` (Docker sous WSL2 ou Linux, Xvfb) | 9/9 · 9/9 · 9/9 (26.04.1, Orca 1.4.277) |
| macOS 15 (arm64) | Workflow GitHub Actions `platform-macos` (`gh workflow run platform-macos --ref ci/macos-orca`) | 12/12 |
| Windows 11 | `node tools/verify.mjs --round <n>` (application Orca installée) | 10/10 |

Preuves : `docs/evidence/platforms/` (summary.md, contact-sheet.png, captures, journaux)

## Développement

```sh
npm ci
npm run vendor                 # empaqueter les bibliothèques tierces dans plugin/vendor
node tools/build-rust.mjs      # rust/fpcore → plugin/vendor/fpcore et largefile-plugin/vendor/fpcore (nécessite rustup)
node tools/rust-parity.mjs     # vérifier que les noyaux Rust et leurs replis TypeScript donnent un résultat identique
orca plugin dev load plugin --approve <fingerprint>
npm run typecheck
node tools/harness/run.mjs --only docx,pdf --profiles desktop-dark,mobile-light
node tools/verify.mjs --round <n> && node tools/build-docs.mjs
node tools/check-readmes.mjs   # vérifier la barre de langues, les liens et les tableaux des formats des 11 README
```

### Organisation du dépôt

```text
plugin/            le plugin distribué (orca-plugin.json, editor/, panel/, vendor/)
rust/              le cœur de calcul Rust fpcore (compilé en WebAssembly par tools/build-rust.mjs)
largefile-plugin/  sources de l'extension Large File (MIT, plugin distinct)
dwg-plugin/        sources de File Preview DWG (GPL-3.0-or-later, plugin distinct)
installer/         scripts d'installation pour Windows · macOS · Linux
samples/           fichiers de test et galerie d'exemples (tools/make-samples.py, etc.)
tools/harness/     banc de test navigateur avec une CSP de type Orca et un hôte simulé (Playwright)
tools/verify.mjs   exécution des cycles de vérification (tsc, validate, tests unitaires, 4 profils du banc, fuzzing, captures de l'app Orca)
docs/              documentation de développement et de vérification (README.md, index.html, evidence/, release-notes/, rust-core.md)
```

Comptes rendus de vérification et captures d’écran : [docs/README.md](docs/README.md) · [docs/index.html](docs/index.html).
Historique des modifications : [CHANGELOG.md](CHANGELOG.md).

## Licence

Ce projet est distribué sous licence MIT ([LICENSE](LICENSE)). Les bibliothèques incluses conservent leur propre licence :
[plugin/THIRD_PARTY_NOTICES.md](plugin/THIRD_PARTY_NOTICES.md).
**File Preview DWG**, pour les fichiers `.dwg` et `.dwt`, est un plugin distinct sous GPL-3.0-or-later et ne fait pas partie de ce
plugin MIT. L’extension Large File est un plugin MIT distinct.
