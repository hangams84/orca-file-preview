[한국어](README.md) · [English](README.en.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [Deutsch](README.de.md) · [Français](README.fr.md) · [Español](README.es.md) · [Português (Brasil)](README.pt-BR.md) · [Русский](README.ru.md) · [Türkçe](README.tr.md)

# File Preview for Orca

[![release](https://img.shields.io/github/v/release/hangams84/orca-file-preview)](https://github.com/hangams84/orca-file-preview/releases)
[![orca-compat](https://github.com/hangams84/orca-file-preview/actions/workflows/orca-compat.yml/badge.svg)](https://github.com/hangams84/orca-file-preview/actions/workflows/orca-compat.yml)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Un plugin para [Orca](https://github.com/stablyai/orca) que muestra **vistas previas de solo lectura** de archivos de Office, Hangul, PDF,
imágenes, 3D, CAD, electrónica, robótica, simulación, química, imagen médica y modelos de IA. Funciona en Orca para escritorio (Windows · macOS · Linux) y en los clientes para navegador y dispositivos móviles.

- **Última versión v1.0.2** · requiere Orca **1.4.248** o posterior (**1.4.252** o posterior para instalar desde la URL de Git)
- **Aislado, de solo lectura, sin red**: se ejecuta solo como `sandboxed-ui`, sin permisos adicionales ni acceso a la red, y nunca modifica sus archivos.
- **Núcleo de cálculo en Rust**: la descompresión, la conversión de imágenes y el procesamiento de nubes de puntos se ejecutan en un módulo de Rust compilado a WebAssembly (`fpcore.wasm`) ([Núcleo en Rust](#núcleo-en-rust)).

<a href="samples/README.md"><img src="samples/gallery/sample-shapes.pptx.jpg" width="24%" alt="PowerPoint"> <img src="samples/gallery/sample-arm.urdf.jpg" width="24%" alt="Robot URDF"> <img src="samples/gallery/chem__protein.pdb.jpg" width="24%" alt="Proteína (PDB)"> <img src="samples/gallery/ros-playing.jpg" width="24%" alt="Registro ROS"></a>

Hay capturas de pantalla de cada formato en la [galería de ejemplos](samples/README.md).

## Inicio rápido

Con Orca **1.4.252** o posterior:

1. Abra **Ajustes** → **Plugins**.
2. Elija **Añadir plugin** → **Desde una URL de Git…**.
3. Pegue `https://github.com/hangams84/orca-file-preview.git` en **URL del repositorio** y haga clic en **Continuar** → **Instalar**.
4. Revise los permisos que muestra Orca (solo interfaz aislada) y haga clic en **Activar plugin**.

Línea de comandos: `orca plugin install https://github.com/hangams84/orca-file-preview`

Guía con capturas, ejecutables y scripts, actualización y desinstalación: [Instalación · actualización · desinstalación](#instalación--actualización--desinstalación)

## Formatos compatibles

| Área | Extensiones | Qué se ve |
| --- | --- | --- |
| Documentos | `.docx` `.doc` `.pptx` `.ppt` `.xlsx` `.xlsm` `.xls` `.ods` `.hwp` `.hwpx` `.pdf` `.html` `.htm` `.xhtml` `.csv` `.tsv` `.txt` `.log` | Word, PowerPoint, Excel, Hangul y PDF con su maquetación; páginas web sin scripts; tablas ordenables; texto con detección de codificación |
| Imágenes y gráficos | `.gif` `.bmp` `.svg` `.psd` `.psb` `.ai` `.xcf` `.xcf.gz` `.xcf.bz2` `.xcf.xz` `.ora` `.gbr` `.gih` `.pat` `.vbr` `.ggr` `.gpl` `.dds` `.heic` `.heif` `.dng` | Capas de Photoshop y GIMP compuestas con árbol de capas, mesas de trabajo de Illustrator, texturas DDS, fotos HEIC, revelado DNG |
| Diagramas | `.drawio` `.dio` `.vsdx` `.vsdm` `.vstx` `.vssx` | Páginas de draw.io y Visio como SVG, selector de página, desplazamiento y zoom, vínculos |
| 3D y CAD | `.stl` `.obj` `.ply` `.glb` `.gltf` `.3mf` `.off` `.fbx` `.dae` `.step` `.stp` `.stpz` `.iges` `.igs` `.brep` `.dxf` `.dwf` `.dwfx` `.dwg` `.dwt` `.sc` `.solidcraft` `.sldprt` `.sldasm` `.slddrw` `.slddrt` `.prtdot` `.asmdot` `.drwdot` | Modelos 3D que se giran y amplían, ensamblajes STEP con lista de piezas, planos 2D por capas, modelos SolidWorks y SolidCraft (DWG es un plugin aparte) |
| Electrónica | `.cir` `.sp` `.spi` `.spice` `.ckt` `.net` `.lib` `.out` `.opj` `.dsn` `.olb` `.brd` `.kicad_sch` `.kicad_pcb` `.kicad_mod` `.kicad_sym` `.kicad_pro` `.kicad_wks` `.edz` `.zw1` `.elk` `.ell` `.elr` `.els` `.ela` `.elp` `.elx` `.zx1` `.ema` `.emp` `.prjpcb` `.schdoc` `.schdot` `.schlib` `.pcbdoc` `.pcblib` `.pcbdot` `.intlib` `.libpkg` `.outjob` `.prjpcbstructure` `.harness` | Esquemáticos y placas KiCad, SPICE simulado con formas de onda, componentes y redes OrCAD/Allegro, macros y listas de artículos EPLAN, esquemáticos, placas, bibliotecas y proyectos de Altium |
| Robótica y simulación | `.urdf` `.xacro` `.sdf` `.world` `.usd` `.usda` `.usdc` `.usdz` `.bag` `.mcap` `.db3` `.db3.zstd` `.mcap.zstd` | Robots URDF con controles de articulaciones, mundos de Gazebo con sensores, luces y actores que caminan, escenas USD de Isaac Sim con física, reproducción sincronizada de registros ROS |
| Simulación y dinámica | `.mjcf` `.xml` `.slx` `.mdl` `.adm` `.rdyn` `.ttt` `.ttm` `.wbt` `.proto` | Modelos MuJoCo con controles de articulaciones, diagramas de bloques de Simulink, escenas de Adams, CoppeliaSim y Webots, esquemas de Protocol Buffers, árboles XML |
| Motores de juego | `.unity` `.prefab` `.asset` `.mat` `.anim` `.controller` `.meta` `.unitypackage` `.uasset` `.umap` `.uproject` `.uplugin` | Jerarquía, inspector, disposición 3D y animaciones de Unity; resumen, miniaturas y actores de paquetes de Unreal |
| Datos e IA | `.pt` `.pth` `.ckpt` `.chkpt` `.pt2` `.ptl` `.safetensors` `.onnx` `.tflite` `.gguf` `.keras` `.h5` `.hdf5` `.npy` `.npz` `.pcd` `.las` `.laz` `.vox` `.geojson` `.topojson` `.kml` `.kmz` `.gpx` `.shp` `.dbf` `.gpkg` `.qgs` `.qgz` | Grafos de operadores e inspector de tensores sin ejecutar código; arrays, mapas de profundidad, nubes de puntos, vóxeles, mapas SIG |
| Química | `.pdb` `.pdbqt` `.mol2` `.mol` `.sdf` `.smi` `.smiles` | Proteínas y moléculas en 3D (bolas y varillas, cartoon …), estructuras 2D, poses de docking, tablas de átomos/residuos/enlaces, fórmula y masa molecular |
| Imagen médica | `.dcm` `.nii` `.nii.gz` `.nrrd` `.nhdr` `.mha` `.mhd` | Series DICOM y volúmenes NIfTI, NRRD y MetaImage en tres planos ortogonales y en 3D, ventana/nivel, mediciones, tabla de etiquetas DICOM |
| Impresión 3D y CNC | `.gcode` `.g` `.gco` `.bgcode` `.gcode.3mf` `.nc` `.ngc` `.mpt` `.mpf` `.spf` `.tap` `.cnc` | Trayectorias de G-code por capas con colores por tipo, velocidad o herramienta y una simulación reproducible enlazada al código; placas de 3MF laminados; proyectos de laminador; programas CNC (Fanuc/ISO, LinuxCNC, Sinumerik) con herramientas, ciclos y tiempo de mecanizado |
| Inspector genérico | Todos los anteriores · archivos ilegibles | Identificación del formato, tamaño, entropía, volcado hexadecimal, cadenas |
| **Panel File Preview** | Todos los anteriores | Un panel de la barra lateral derecha para archivos grandes y archivos fuera de un espacio de trabajo ([Archivos grandes](#archivos-grandes)) |

**En todas las vistas previas**: el tema oscuro o claro se adapta al de Orca en tiempo real, interfaz en coreano o inglés, zoom con Ctrl+rueda,
gesto de pellizco o botones, ajuste al ancho en teléfonos, actualización automática cuando cambia el archivo y un mensaje claro para los archivos dañados.

**Los formatos de texto se abren directamente en la vista previa.** Orca trata como texto los archivos URDF, xacro, KiCad, Altium, draw.io, DXF ASCII,
STEP/IGES/BREP, OBJ y los demás formatos 3D en texto, los archivos de moléculas (PDB, MOL2, SMILES …), los modelos de MuJoCo, Webots y
Adams, las cabeceras NRRD y MetaImage, así como los `.doc` guardados como RTF/HTML y los `.xls` en XML. El plugin registra editores
de texto para ellos, de modo que se abren en la vista previa de forma predeterminada. La excepción son los formatos que Orca abre por sí mismo ([Limitaciones](#limitaciones)).

**El G-code y los programas CNC** también son texto y se abren directamente en la vista previa; el visor los distingue de OBJ y de los demás formatos 3D de texto por su contenido.

### Detalles por formato

<details><summary><b>Documentos</b> — Word · PowerPoint · Excel · Hangul · PDF · web · tablas · texto</summary>

| Formato | Extensiones | Motor · qué se muestra |
| --- | --- | --- |
| Word | `.docx` `.doc` | docx-preview · analizador OLE/CFB propio (detecta automáticamente los `.doc` guardados como RTF, HTML o DOCX) |
| PowerPoint | `.pptx` `.ppt` | Renderizador OOXML propio · analizador de registros PPT propio |
| Excel | `.xlsx` `.xlsm` `.xls` `.ods` | SheetJS CE (Web Worker, cálculo de fórmulas de respaldo, desplazamiento virtual) |
| Hangul | `.hwp` `.hwpx` | HWP 5 y HWPX (OWPML), con la disposición de líneas que guardó Hangul. Con los documentos protegidos para distribución o con contraseña y con los archivos HWP 3 se muestra un mensaje claro |
| PDF | `.pdf` | pdf.js (renderizado diferido, CMap para coreano, solicitud de contraseña) |
| Web | `.html` `.htm` `.xhtml` | DOMPurify + iframe aislado (los scripts nunca se ejecutan) |
| Tablas | `.csv` `.tsv` | Analizador RFC 4180 propio (detección de codificación y delimitador, ordenación y filtrado) |
| Texto | `.txt` `.log` | Detección de codificación (UTF-8/16, EUC-KR y otras), números de línea, ajuste de línea |

</details>

<details><summary><b>Imágenes y gráficos</b> — imágenes · Photoshop · Illustrator · GIMP · texturas · fotos · RAW</summary>

| Formato | Extensiones | Motor · qué se muestra |
| --- | --- | --- |
| Imágenes | `.gif` `.bmp` `.svg` | Decodificador del navegador (scripts SVG bloqueados, fondo seleccionable) |
| Photoshop · Illustrator | `.psd` `.psb` `.ai` | ag-psd + composición propia: imagen compuesta, árbol de capas (grupos, máscaras, recorte, modos de fusión; cambiar la visibilidad recompone), contenido de las capas de texto, modo de color (RGB, CMYK, Lab, escala de grises, indexado), profundidad, resolución, nombre ICC. AI: los archivos compatibles con PDF dibujan sus mesas de trabajo con pdf.js, el AI PostScript muestra su vista previa incrustada, XMP (fuentes, muestras). Un AI que Orca entrega como texto muestra lo que sobrevivió y ofrece reabrir el archivo original |
| GIMP · OpenRaster | `.xcf` `.xcf.gz` `.xcf.bz2` `.xcf.xz` `.ora` `.gbr` `.gih` `.pat` `.vbr` `.ggr` `.gpl` | Lector XCF propio (todas las versiones, RLE/zlib, 8–32 bits y coma flotante, indexado, escala de grises): composición de capas (modos de capa de GIMP, máscaras, grupos), árbol de capas con visibilidad, información. XCF comprimido (descompresión gzip/bzip2/xz propia), pilas de capas ORA. Pinceles (GBR, GIH, VBR), patrones (PAT), degradados (GGR) y paletas (GPL) dibujados, con tablas |
| Texturas · fotos · RAW | `.dds` `.heic` `.heif` `.dng` | DDS: BC1–BC7 (BC6H HDR con mapeo de tonos), formatos sin comprimir y de coma flotante, mipmaps, cubemaps, arrays, volúmenes, vistas por canal. HEIC/HEIF: decodificador del navegador o libheif (WebAssembly, LGPL, archivo separado reemplazable): cuadrículas, rotación, alfa, imágenes auxiliares, mapas de profundidad, EXIF. DNG: vista previa incrustada y revelado RAW (sin comprimir, JPEG sin pérdida, deflate; linealización, balance de blancos, matriz de color, demosaico), EXIF |

</details>

<details><summary><b>Diagramas</b> — draw.io · Visio</summary>

| Formato | Extensiones | Motor · qué se muestra |
| --- | --- | --- |
| Diagramas | `.drawio` `.dio` `.vsdx` `.vsdm` `.vstx` `.vssx` | Renderizador SVG propio: draw.io (archivos comprimidos y de varias páginas, formas integradas, conectores, estilos, etiquetas HTML saneadas con DOMPurify), Visio (herencia de patrones y hojas de estilo, todas las filas de Geometry, grupos, conectores, formato de texto, tramas de relleno, degradados, temas, imágenes EMF/WMF, páginas de fondo). Selector de página, desplazamiento, zoom, ajuste, lienzo oscuro, vínculos |

</details>

<details><summary><b>3D y CAD</b> — modelos 3D · STEP/IGES · DXF/DWF · DWG · SolidCraft · SolidWorks</summary>

| Formato | Extensiones | Motor · qué se muestra |
| --- | --- | --- |
| Modelos 3D | `.stl` `.obj` `.ply` `.glb` `.gltf` `.3mf` `.off` `.fbx` `.dae` | three.js (WebGL, rotación, zoom, desplazamiento, control táctil, Draco y meshopt, análisis en un Web Worker). Los `.mtl` y texturas de OBJ, los `.bin` externos e imágenes de glTF y las texturas de DAE/FBX/3MF se leen de los archivos complementarios (📁 o arrastrar y soltar) |
| CAD (B-rep) | `.step` `.stp` `.stpz` `.iges` `.igs` `.brep` | OpenCascade (occt-import-js, WebAssembly, Web Worker): ensamblajes, lista de piezas, colores, calidad de teselado configurable. `.stpz` es STEP comprimido con gzip |
| Planos CAD 2D | `.dxf` `.dwf` `.dwfx` | Renderizador Canvas 2D propio: DXF (ASCII y binario, R12–2018+, bloques, cotas, sombreados, MTEXT, texto coreano), DWF (flujos W2D, hojas, miniatura como alternativa), DWFx (páginas XPS, fuentes incrustadas). Lista de capas, selector de modelo/presentación (ventanas gráficas)/hoja, fondo claro u oscuro, barra de información. Las referencias externas DXF (xrefs) y las entidades IMAGE se leen de los archivos complementarios (las capas de xref aparecen como `XREF\|capa`) |
| Planos de AutoCAD (plugin aparte) | `.dwg` `.dwt` | **File Preview DWG**: [repositorio aparte](https://github.com/hangams84/orca-file-preview-dwg), GPL-3.0-or-later, se instala por separado (URL de Git `https://github.com/hangams84/orca-file-preview-dwg.git`, código fuente en [dwg-plugin/](dwg-plugin/README.md)). LibreDWG (WebAssembly, Web Worker) + Canvas: espacio modelo y presentaciones, capas, bloques, texto coreano, cotas, sombreados |
| Diseños de SolidCraft | `.sc` `.solidcraft` | Lector propio: historial de operaciones, croquis (SVG) y parámetros de paquetes `.sc` (ZIP) y diseños JSON; el modelo 3D desde las mallas de visualización guardadas, o mallado aquí desde la B-rep exacta (planos, cilindros, conos, esferas, toros, NURBS) con los colores de los cuerpos. Un diseño guardado sin modelo muestra su historial e indica que SolidCraft lo recalcula |
| SolidWorks | `.sldprt` `.sldasm` `.slddrw` `.slddrt` `.prtdot` `.asmdot` `.drwdot` | Lector de contenedores propio (OLE/CFB hasta 2014, formato de 2015 en adelante): imágenes de vista previa guardadas, malla de visualización de la pieza en 3D, **ensamblaje 3D** (posiciones guardadas + mallas o, si no las hay, archivos de pieza proporcionados con 📁), propiedades, configuraciones, archivos referenciados, nombres de operaciones, historial de guardado |

</details>

<details><summary><b>Electrónica</b> — SPICE · OrCAD · Allegro · KiCad · EPLAN · Altium</summary>

| Formato | Extensiones | Motor · qué se muestra |
| --- | --- | --- |
| Circuitos SPICE · OrCAD PSpice | `.cir` `.sp` `.spi` `.spice` `.ckt` `.net` `.lib` `.out` | Lector de netlists propio + ngspice 46 (WebAssembly, modo de compatibilidad PSpice) que simula dentro de la vista previa: formas de onda transitorias, AC (dB/fase), DC y de punto de operación, barridos `.STEP PARAM/TEMP`, scripts `.control` de ngspice, bibliotecas incluidas con 📁 o arrastrando. Tablas de componentes, nodos, modelos y subcircuitos, código fuente resaltado. También bibliotecas de modelos (`.lib`) y salidas de PSpice (`.out`); los archivos de otras herramientas con estas extensiones se muestran como texto |
| OrCAD Capture · Allegro PCB | `.opj` `.dsn` `.olb` `.brd` | Lectores propios: árbol y ajustes del proyecto (`.opj`); diseños y bibliotecas de Capture (`.dsn` `.olb`, CFB): esquemas, páginas, componentes colocados, encapsulados (huella, pines), símbolos, cadenas; placas Allegro / OrCAD PCB (`.brd`, 16.x–19.0): versión, unidades, mapa de colocación de componentes, redes, huellas, padstacks. No se dibujan los hilos del esquema, el contorno ni el ruteado. Los archivos Specctra `.dsn` y Eagle `.brd` se identifican como tales |
| KiCad | `.kicad_sch` `.kicad_pcb` `.kicad_mod` `.kicad_sym` `.kicad_pro` `.kicad_wks` | Analizador de expresiones S y renderizador SVG propios (KiCad 6–10, fuente de trazos newstroke de KiCad): esquemáticos, placas (mostrar u ocultar capas, volteo entre cara superior e inferior), huellas, bibliotecas de símbolos, resumen del proyecto, información emergente de pads, pines y redes. Con la carpeta del proyecto: navegación por hojas jerárquicas y cajetines personalizados |
| EPLAN Electric P8 | `.edz` `.zw1` `.elk` `.ell` `.elr` `.els` `.ela` `.elp` `.elx` `.zx1` `.ema` `.emp` | Lector propio de 7z (LZMA/LZMA2) y ZIP: datos de artículos EDZ, imágenes y documentos PDF, **gráficos de macros** (PXF: líneas, arcos, curvas, textos, por variante), copias de seguridad de proyectos con propiedades, descripciones de páginas, **lista de artículos**, imágenes y árbol de contenido, archivos de enlace + carpeta de proyecto 📁 (`.edb`) |
| Altium Designer: esquemáticos | `.schdoc` `.schdot` `.schlib` | Lector de registros propio (formatos de guardado binario y ASCII) + renderizador SVG: hoja con marco y cajetín, cables, buses, etiquetas de red, puertos de alimentación, puertos, símbolos de hoja, componentes en cada parte y modo de visualización, pines, parámetros, notas e imágenes incrustadas. Al hacer clic en un componente se abre su inspector; tablas de componentes (BOM) y redes. Bibliotecas: lista de símbolos, cambio de parte y modo de visualización, tabla de pines. Con la carpeta del proyecto, los símbolos de hoja abren sus subhojas |
| Altium Designer: placas · bibliotecas | `.pcbdoc` `.pcblib` `.pcbdot` `.intlib` | Lector propio: placa 2D con lista de capas y conmutadores, volteo cara superior/inferior — pistas, arcos, pads (redondos, rectangulares, octogonales, redondeados, ranuras), vías, rellenos, polígonos vertidos, textos, contorno de la placa y recortes. Clic en un componente, pad o pista para ver detalles y resaltar la red; tablas de componentes y redes. Bibliotecas de huellas con tabla de pads. Bibliotecas integradas: símbolos, parámetros y huellas enlazadas |
| Altium Designer: proyectos | `.prjpcb` `.libpkg` `.outjob` `.prjpcbstructure` `.harness` | Resumen del proyecto: documentos por tipo, parámetros, variantes, grupos de salida, jerarquía (de `.PrjPcbStructure` o de las hojas); con 📁 los documentos se abren en la vista previa. Trabajos de salida, cachés de estructura y definiciones de arneses como tablas |

</details>

<details><summary><b>Robótica y simulación</b> — URDF/xacro · Gazebo SDFormat · OpenUSD · registros ROS</summary>

| Formato | Extensiones | Motor · qué se muestra |
| --- | --- | --- |
| Descripciones de robots (ROS) | `.urdf` `.xacro` | Lector XML y procesador de xacro propios (reglas de ROS 2 xacro 2.x, evaluador de expresiones seguro sin eval) + three.js: árbol cinemático, formas primitivas, orígenes y materiales, los seis tipos de articulación, límites, mimic, controles deslizantes de articulaciones, mostrar u ocultar geometría visual/de colisión/sistemas de referencia/ejes de articulación. También abre `.urdf.xacro`. Las mallas y los archivos de `xacro:include` se leen de los archivos complementarios |
| Mundos y modelos de Gazebo (SDFormat) | `.sdf` `.world` | Lector propio de SDFormat 1.4–1.11 + la escena de robots (three.js): mundos con varios modelos, `<include>` (también merge), modelos anidados, marcos, `relative_to` y `placement_frame`, primitivas (también cono), mallas, polilíneas, mapas de altura y carreteras, materiales (flujos PBR metálico y especular, materiales Gazebo/*), los nueve tipos de articulación (también ball, universal, screw, gearbox). **Sensores** dibujados según su tipo (campos de visión de cámaras normales, de profundidad, RGB-D, térmicas, de segmentación y lógicas, abanicos lidar con sus capas verticales, cono de sonar, marcadores de IMU, GNSS, altímetro, magnetómetro, fuerza-par y contacto) con una tabla de sensores (tipo, frecuencia, topic, ruido, link); **luces** (rayos direccionales, conos de focos, alcance de luces puntuales) con una tabla de luces; ajustes del mundo (perfiles de física, gravedad, campo magnético, atmósfera, viento, escena, origen geodésico, la cámara de la GUI como vista inicial); **actores** que recorren sus trayectorias programadas (reproducir, control de tiempo); poblaciones (grid, random, uniform, linear; 1000 clones siguen siendo fluidos); poses `<state>` guardadas; opción de inercia (centro de masas + caja equivalente); árbol de parámetros de plugins; detección de Gazebo Classic frente a Gazebo Sim; árbol de contenido con búsqueda, vinculado a la selección 3D; recuento de los elementos no dibujados. Los archivos SD de química se abren con el [menú de ámbito](#menú-de-ámbito) y los `.sdf` binarios como información del archivo |
| OpenUSD (Isaac Sim) | `.usd` `.usda` `.usdc` `.usdz` | Cargador USD de three.js (incluido USDC binario) + analizador USDA y composición de escena propios (subcapas, referencias, payloads, variantes): vista 3D (upAxis, metersPerUnit), árbol de prims con búsqueda, física (articulaciones, cuerpos rígidos, colisionadores, límites y motores de juntas, PhysX), metadatos de la escena; capas y texturas externas con 📁 |
| Registros ROS (rosbag) | `.bag` `.mcap` `.db3` `.db3.zstd` `.mcap.zstd` | Lectores propios: bag de ROS 1 (sin comprimir, bloques bz2 y lz4), MCAP (bloques lz4 y zstd; mensajes ros1, CDR, JSON y Protobuf), SQLite rosbag2 de ROS 2 (los bags anteriores a Iron sin definiciones guardadas se decodifican con definiciones de mensajes integradas). Paneles según el tipo de mensaje: gráficos de series temporales de campos numéricos, reproducción de imágenes, imágenes comprimidas y profundidad (H.264 con WebCodecs), LaserScan, PointCloud2 en 3D, trayectorias de ruta y odometría, mapas OccupancyGrid, árbol tf, tablas de registros y mensajes. **Reproducción sincronizada** en una sola línea de tiempo (reproducir, paso a paso, velocidad, búsqueda; al hacer clic en un gráfico o una fila de tabla se salta allí). El panel File Preview lee por rangos y abre bags de varios GB. Las definiciones de mensajes se leen en formato `.msg` y como IDL de ROS 2; los `.db3.zstd` y `.mcap.zstd` comprimidos enteros con zstd se descomprimen en memoria (hasta 2 GiB). Bags de varios GB: la [extensión Large File](https://github.com/hangams84/orca-file-preview-largefile-extention) escribe un MCAP resumen de menos de 45 MB (vista general, ventana de tiempo, selección de topics, carpetas rosbag2 divididas fusionadas) que se abre en esta vista previa |

</details>

<details><summary><b>Simulación y dinámica</b> — MuJoCo · Simulink · Adams · RecurDyn · CoppeliaSim · Webots · Protocol Buffers · XML</summary>

| Formato | Extensiones | Motor · qué se muestra |
| --- | --- | --- |
| MuJoCo (MJCF) | `.mjcf` `.xml` | Lector propio de MJCF + la escena de robots (three.js): árbol de cuerpos, valores predeterminados y clases (`<default>`), todos los tipos de geom, `<include>`, mallas y texturas con 📁, controles deslizantes de articulaciones, keyframes, tablas de actuadores, sensores, tendones, restricciones de igualdad y contactos. No se simula nada |
| MATLAB Simulink | `.slx` `.mdl` | Lector propio (paquetes SLX, MDL de texto): diagramas de bloques en SVG, navegación por subsistemas con ruta de navegación, inspector de bloques (parámetros), ajustes del solver, miniatura. Los diagramas de Stateflow se enumeran, no se dibujan. No se ejecuta nada del modelo |
| Adams | `.adm` | Lector propio de conjuntos de datos de Adams/Solver: partes, marcadores, articulaciones, movimientos y fuerzas, formas GRAPHICS en 3D, controles deslizantes de articulaciones y tablas. Las expresiones (`FUNCTION=`) no se evalúan. Los binarios de Adams View (`.bin` en el panel File Preview) solo muestran información del archivo |
| RecurDyn | `.rdyn` | Solo información del archivo (contenedor, cadenas de versión, imágenes incrustadas): el formato no está publicado |
| CoppeliaSim | `.ttt` `.ttm` | Lector propio: datos de cabecera, árbol de objetos, miniatura, mallas de formas cuando se pueden recuperar. Las articulaciones se muestran como marcos fijos |
| Webots | `.wbt` `.proto` | Lector propio + la escena de robots: árbol de la escena, articulaciones con límites, dispositivos (cámaras, lidars, sensores), DEF/USE, PROTO locales expandidos con 📁, PROTO ausentes o web como cajas de marcador de posición con etiqueta. El código de las plantillas PROTO no se ejecuta |
| Protocol Buffers · XML | `.proto` `.xml` | Árbol del esquema de Protocol Buffers (paquete, mensajes, campos, oneofs, enums, servicios); árbol genérico de elementos XML con búsqueda. Otros formatos con el mismo sufijo: [menú de ámbito](#menú-de-ámbito) |

</details>

<details><summary><b>Motores de juego</b> — Unity · Unreal Engine</summary>

| Formato | Extensiones | Motor · qué se muestra |
| --- | --- | --- |
| Unity | `.unity` `.prefab` `.asset` `.mat` `.anim` `.controller` `.meta` `.unitypackage` | Lector propio de Unity YAML: jerarquía con inspector, disposición 3D de los transforms (primitivas integradas, colores de materiales, instancias de prefab), materiales, curvas de animación, diagrama de la máquina de estados, ajustes de importación de `.meta`, cabecera/tipos/objetos de SerializedFile binarios, árbol de archivos del paquete con imágenes de vista previa y assets incluidos que se abren en el sitio; mallas reales de archivos de modelo FBX, OBJ, DAE y glTF (📁 o dentro del paquete; submalla elegida por el fileID del `.meta`) |
| Unreal Engine | `.uasset` `.umap` `.uproject` `.uplugin` | Lector propio de paquetes (archivos guardados por el editor de UE4 y UE5): resumen del paquete, miniaturas, tablas de nombres/importaciones/exportaciones, actores de un nivel, referencias blandas, registro de assets; descriptores de proyecto y de plugin (módulos, plugins). Los paquetes cocinados e IoStore solo se indican |

</details>

<details><summary><b>Datos e IA</b> — modelos de IA · NumPy · nubes de puntos · vóxeles · mapas/SIG</summary>

| Formato | Extensiones | Motor · qué se muestra |
| --- | --- | --- |
| Modelos de IA (PyTorch) | `.pt` `.pth` `.ckpt` `.chkpt` `.pt2` `.ptl` `.safetensors` | Intérprete pickle propio que **nunca ejecuta código**: state_dict, módulos guardados completos, TorchScript, torch.export, checkpoints de Lightning, pickles en formato antiguo y safetensors. Siete vistas (**grafo de operadores**, árbol de módulos, tabla de capas, mapa de parámetros, diagrama de arquitectura inferido, **inspector de tensores**, información del checkpoint) y exportación a SVG/PNG/JSON/Markdown. El panel File Preview lee por rangos de bytes, así que abre archivos de varios GB y también archivos bin y pkl reconocidos por su contenido |
| Modelos de IA (ONNX, TFLite, GGUF, Keras, NumPy) | `.onnx` `.tflite` `.gguf` `.keras` `.h5` `.hdf5` `.npy` `.npz` | Las mismas vistas: grafos de operadores de ONNX, TFLite y Keras, metadatos de GGUF y valores de tensores cuantizados (Q4_K y otros), arrays de HDF5 y NumPy. Datos externos de ONNX mediante la carpeta 📁 |
| Vistas de datos NumPy | `.npy` `.npz` | Mapas de profundidad y matrices 2D como imagen con mapa de color (rango de valores, 0/NaN como no válidos, valor bajo el puntero); imágenes RGB(A); nubes de puntos N×3+; vóxeles D×H×W con control de corte y cortes (junto a las vistas de tensores) |
| Nubes de puntos | `.pcd` `.las` `.laz` (y `.ply` solo con puntos) | Lectores propios de PCD (ascii, binary, binary_compressed) y LAS 1.0–1.4 + laz-perf (WebAssembly): color por RGB, elevación, intensidad, clase ASPRS, número de retorno, tiempo GPS o campos adicionales; tamaño de punto; cabecera, VLR, sistema de coordenadas y estadísticas por campo; nubes grandes submuestreadas de forma uniforme |
| Vóxeles | `.vox` | MagicaVoxel: mallas de vóxeles solo con las caras visibles; paleta, ubicaciones de la escena, materiales y capas |
| Datos de mapas / SIG | `.geojson` `.topojson` `.kml` `.kmz` `.gpx` `.shp` `.dbf` `.gpkg` `.qgs` `.qgz` | Lectores propios + proj4 (sistemas de coordenadas) + sql.js (GeoPackage): mapa vectorial por capas (desplazar/ampliar, retícula, escala), ventana de atributos al hacer clic, tabla de atributos ordenable y filtrable, perfil de elevación GPX, sistemas coreanos (EPSG:5186 …), atributos CP949, capas y estilos de proyectos QGIS. Archivos auxiliares de shapefile y datos de QGIS con 📁. Sin mapa base (sin red) |

</details>

<details><summary><b>Química</b> — PDB/PDBQT · MOL2 · molfile/SD de MDL · SMILES</summary>

| Formato | Extensiones | Motor · qué se muestra |
| --- | --- | --- |
| PDB · PDBQT | `.pdb` `.pdbqt` | Lector propio: modelos, cadenas, estructura secundaria HELIX/SHEET, enlaces a partir de registros CONECT o de distancias entre átomos, factores B. PDBQT: cargas parciales, tipos de átomo de AutoDock, árbol de torsiones, poses de Vina con su afinidad de unión. Los `.pdb` binarios de símbolos de depuración de Microsoft muestran información del archivo |
| MOL2 | `.mol2` | Tripos MOL2 con varias moléculas: tipos de átomo, cargas parciales, órdenes de enlace, residuos |
| Molfile de MDL · archivo SD | `.mol` `.sdf` | Molfiles V2000 y V3000, archivos SD con campos de datos (tabla de registros). El `.sdf` se distingue del SDFormat de Gazebo con el [menú de ámbito](#menú-de-ámbito) |
| SMILES | `.smi` `.smiles` | Analizador SMILES propio con disposición 2D de la estructura (coordenadas generadas) |

**Vistas**: 3D (bolas y varillas, varillas, esferas, alambre, cartoon; color por elemento, cadena, residuo, estructura secundaria, factor B,
carga o rama de torsión; al pasar o hacer clic sobre un átomo se ven sus detalles; medición de distancias), estructura 2D en SVG, tablas
ordenables (registros/poses, átomos, residuos, cadenas, enlaces, propiedades), información (fórmula de Hill, masa molecular, recuentos, carga).

</details>

<details><summary><b>Imagen médica</b> — DICOM · NIfTI · NRRD · MetaImage</summary>

| Formato | Extensiones | Motor · qué se muestra |
| --- | --- | --- |
| DICOM | `.dcm` | Lector propio: VR explícita e implícita, big endian, deflated, secuencias, etiquetas privadas, juegos de caracteres (también coreano), objetos multiframe y enhanced. Sintaxis de transferencia decodificadas: sin comprimir (LE, BE), deflated, RLE lossless, JPEG baseline, JPEG lossless (JPEG 2000, JPEG-LS, HTJ2K y MPEG muestran la cabecera y un mensaje). Series montadas desde la carpeta 📁 en orden de posición de corte (selector de serie), árbol DICOMDIR. El panel File Preview también abre `DICOMDIR` y archivos DICOM sin extensión |
| NIfTI · ANALYZE | `.nii` `.nii.gz` | NIfTI-1/2, todos los tipos de datos, orientación sform/qform, 4D/5D. El panel File Preview también abre pares `.hdr`/`.img` (NIfTI, ANALYZE 7.5) |
| NRRD | `.nrrd` `.nhdr` | Datos adjuntos y separados (`.nhdr` + su archivo de datos con 📁); codificaciones raw, gzip, bzip2, ascii y hex |
| MetaImage | `.mha` `.mhd` | `.mha` de un solo archivo; `.mhd` + su archivo de datos `.raw`/`.zraw` (con 📁) |

**Vistas**: tres planos ortogonales, un solo plano o 2×2 con 3D (cortes o MIP giratoria); cursor en cruz vinculado; ventana/nivel con valores
predefinidos (del archivo, TC cerebro, abdomen, pulmón, hueso, mediastino, automático, completo); mapas de color; zoom y desplazamiento; valor bajo
el puntero con mm LPS/RAS; letras de orientación; control de tiempo; medición de distancias; información (dimensiones, espaciado, orientación,
histograma); tabla de etiquetas con búsqueda (diccionario de 2434 etiquetas). Las muestras son maniquíes sintéticos; no hay datos de pacientes.

</details>

<details><summary><b>Impresión 3D y CNC</b> — G-code · G-code binario · 3MF laminado · programas CNC</summary>

| Formato | Extensiones | Motor · qué se ve |
| --- | --- | --- |
| G-code (impresoras 3D) | `.gcode` `.g` `.gco` | Intérprete propio: G0/G1, arcos G2/G3 (I/J y R), posiciones y extrusión absolutas y relativas (G90/G91, M82/M83, G92), pulgadas/mm, retracción por firmware (G10/G11), cambios de herramienta. Capas a partir de los comentarios del laminador o de Z; tipos de línea a partir de los comentarios del laminador (estilos de PrusaSlicer, Cura, Simplify3D y Bambu Studio/OrcaSlicer). Colores por tipo, velocidad, altura de capa, ancho, extrusor, ventilador, temperatura o capa; mostrar/ocultar desplazamientos; deslizadores de rango de capas; simulación con reproducción y barra de avance enlazada en ambos sentidos con el listado del código (clic en una línea o en la trayectoria); miniaturas incrustadas (PNG, JPG, QOI), ajustes del laminador y estadísticas |
| G-code binario | `.bgcode` | Lector propio del formato de G-code binario: descompresión heatshrink y MeatPack, comprobación CRC, metadatos y miniaturas; se dibuja como el G-code |
| 3MF laminado | `.gcode.3mf` | El G-code de cada placa (`Metadata/plate_N.gcode`) con selector de placa, imágenes de las placas y colores de filamento de la información de laminado |
| Programas CNC | `.nc` `.ngc` `.mpt` `.mpf` `.spf` `.tap` `.cnc` | Intérprete propio con detección del dialecto: Fanuc/ISO (números O, subprogramas M98/M99, variables de macro con IF/GOTO/WHILE, ciclos fijos G73/G81–G89 desarrollados, programas de torno), LinuxCNC (subrutinas y bucles o-word, parámetros numerados y con nombre, expresiones), Sinumerik (parámetros R, variables DEF, IF/FOR/WHILE/REPEAT, arcos CR=, marcos TRANS/ROT, CYCLE81–89 desarrollados, otros ciclos como marcadores). Rápidos y cortes con colores propios, arcos en G17/G18/G19, decalajes de origen, pulgadas/mm, lista de herramientas con un color por herramienta, extensión del mecanizado, tiempo de ciclo, listado del código resaltado, barra de avance y un aviso por cada palabra que no se dibuja. Un archivo `.nc` con datos NetCDF muestra sus dimensiones, variables y atributos |

**Proyectos de laminador** (`.3mf` de Bambu Studio, OrcaSlicer y PrusaSlicer; la fila de 3D y CAD): placas con su cama (selector de placa, todas las placas), objetos con sus piezas, modificadores, piezas negativas y bloqueadores de soporte, asignación de extrusor y colores pintados (el filamento dominante de cada triángulo), filamentos, un resumen de los ajustes de impresión y miniaturas de las placas. Los archivos 3MF Production Extension (componentes en `3D/Objects/*.model`) se ensamblan. `.mpt` no tiene un propietario documentado: se lee como un programa de G-code ISO y el dialecto se deduce del contenido. Los tiempos de ciclo CNC suponen un avance rápido de 5.000 mm/min.

</details>

### Menú de ámbito

Cuando varios ámbitos usan el mismo sufijo, la vista previa abre el ámbito que sugiere el contenido y ofrece los demás en el selector
**Field** (ámbito) de la barra de herramientas. La elección se recuerda para cada archivo.

- `.sdf`: Robótica · Gazebo SDFormat / Química · archivo SD de MDL
- `.xml`: MuJoCo MJCF / URDF / Gazebo SDFormat / árbol XML
- `.proto`: Webots PROTO / esquema de Protocol Buffers
- `.mdl`: modelo de Simulink / otro (un modelo del motor Source y similares: información del archivo)
- `.bin` (panel File Preview): pesos de modelos de IA / binario de Adams View

## Archivos grandes

Orca entrega al editor de un plugin **como máximo 50 MB** de un archivo (salvo imágenes y PDF; un plugin no puede cambiarlo, consulte
[stablyai/orca#46775](https://github.com/stablyai/orca/issues/46775)). Abra los archivos más grandes en el panel File Preview o con la extensión
Large File, un plugin aparte.

| Dónde | Tamaño | Cómo |
| --- | --- | --- |
| Pestaña de editor de Orca | hasta 50 MB | el archivo se abre tal cual |
| **Panel File Preview** (barra lateral derecha) | hasta 1 GB · cualquier tamaño en formatos leídos por rangos (bags de ROS, modelos de IA) | los mismos renderizadores; solo se leen los rangos de bytes necesarios |
| [Extensión Large File](https://github.com/hangams84/orca-file-preview-largefile-extention) (plugin aparte) | varios GB | escribe una vista previa de 45 MB como máximo (MCAP resumen, 3D simplificado…) y la abre |

El G-code y los programas CNC se abren con cualquier tamaño en el panel File Preview: el archivo se lee por rangos, los movimientos cortos consecutivos se combinan y el listado del código conserva las primeras 50.000 y las últimas 20.000 líneas.

Los archivos STEP también pueden comprimirse con gzip y abrirse como `.stpz` (un STEP suele reducirse entre 5 y 8 veces): `gzip -c model.step > model.stpz`.

### Panel File Preview

Abra el panel **File Preview** en la barra lateral derecha y use «Open file…», «Open folder…» o arrastre y suelte archivos: el archivo se muestra con
los mismos renderizadores, sin el límite de 50 MB del editor de Orca (solo rigen los límites de los renderizadores, hasta 1 GB), incluso si está fuera
de un espacio de trabajo. Los archivos abiertos juntos sirven como archivos complementarios. El panel no necesita permisos adicionales.

## Archivos complementarios (📁 o arrastrar y soltar)

Orca solo entrega al editor el archivo que usted abrió. Elija una carpeta con el botón 📁 de la barra de herramientas (mantenga
pulsada la tecla Mayús para elegir archivos sueltos) o suelte archivos sobre la vista previa, y el plugin los leerá dentro de su
marco aislado:

| Vista previa | Qué añade una carpeta o los archivos soltados |
| --- | --- |
| Robot (URDF/xacro) | Las mallas (STL, DAE con texturas, OBJ con `.mtl`, glTF) sustituyen a los marcadores de posición y se mantiene la postura de las articulaciones; se resuelve `xacro:include` (`$(find pkg)`, rutas relativas, inclusiones anidadas). SDF: modelos de `<include>` (`model://`, rutas relativas, `model.config`) e imágenes de mapas de altura. Las URI de Fuel y otras direcciones web se listan, nunca se descargan |
| 3D | Materiales y texturas de OBJ, `.bin` externos e imágenes de glTF, texturas de DAE |
| Plano CAD (DXF) | Referencias externas (xrefs) insertadas como `XREF\|capa`, entidades IMAGE dibujadas |
| KiCad | Navegación por subhojas con referencias por instancia, `.kicad_pro` → esquemático y placa, `.kicad_wks` personalizado |
| Altium | `.PrjPcb` → esquemáticos, placas y bibliotecas se abren en la vista previa; los símbolos de hoja abren sus subhojas; jerarquía desde `.PrjPcbStructure` |
| SolidWorks | **Ensamblaje 3D** a partir de las posiciones guardadas (los archivos de 2015 en adelante no necesitan las piezas; los de 2014 usan las piezas proporcionadas) |
| EPLAN | Macros dibujadas (`.ema` `.emp`, macros dentro de `.edz`); `.elk` + carpeta `.edb` → propiedades del proyecto, páginas, lista de artículos |
| Imagen médica | Carpeta de una serie DICOM → un volumen apilado por posición de corte, con selector de serie (hasta 1 GB); los archivos de datos de `.mhd`, `.nhdr` y `.hdr` (`.raw` `.zraw` `.img` …) |
| Simulación (MuJoCo · Webots) | Archivos `<include>` de MJCF, mallas (STL, OBJ) e imágenes de textura; los archivos PROTO locales de Webots sustituyen a las cajas de marcador de posición |

## Instalación · actualización · desinstalación

### En la aplicación Orca (recomendado)

Siga los cuatro pasos del [Inicio rápido](#inicio-rápido) (Orca **1.4.252** o posterior). Guía paso a paso con capturas de pantalla:
[docs/install-guide/es.md](docs/install-guide/es.md)

<!-- install-guide-thumbs -->
<a href="docs/install-guide/es.md"><img src="docs/install-guide/es/05-from-git-url.png" width="32%" alt="5"><img src="docs/install-guide/es/08-install.png" width="32%" alt="8"><img src="docs/install-guide/es/10-enable.png" width="32%" alt="10"></a>

Para `.dwg` y `.dwt`, instale del mismo modo `https://github.com/hangams84/orca-file-preview-dwg.git`.

### Desde la línea de comandos

```sh
# Instalar la versión más reciente desde GitHub (Orca 1.4.252+). Orca muestra los accesos solicitados y una huella de aprobación.
orca plugin install https://github.com/hangams84/orca-file-preview
orca plugin install https://github.com/hangams84/orca-file-preview --approve <fingerprint>
# Una versión concreta: https://github.com/hangams84/orca-file-preview#v1.0.2

# O desde una carpeta local
orca plugin install ./plugin
```

### Ejecutables y scripts

Descárguelos desde [GitHub Releases](https://github.com/hangams84/orca-file-preview/releases). Se necesita un equipo con Orca 1.4.248 o posterior
instalado y abierto al menos una vez; no hacen falta permisos de administrador. Todos los instaladores muestran los permisos que Orca le pide
aprobar y solo los aprueban después de que usted confirme.

| Sistema | Ejecutable | Scripts (paquete zip o tar.gz) |
| --- | --- | --- |
| Windows 10/11 | `FilePreviewSetup-<versión>.exe` (menú: instalar · actualizar · desinstalar · estado) | `installer\windows\install.cmd` |
| macOS | `File-Preview-Setup-<versión>-macos.zip` → *File Preview Setup.app* | `installer/macos/Install File Preview.command` |
| macOS · Linux | `sh file-preview-setup-<versión>.run [install\|update\|uninstall\|status]` | `sh installer/linux/install.sh` (Linux) |

- Los ejecutables no están firmados. Si Windows SmartScreen bloquea uno, elija *Más información* → *Ejecutar de todas formas*; en macOS, haga clic con la tecla Control pulsada → *Abrir* para pasar Gatekeeper.
- Orca 1.4.248–1.4.251 no incluyen `plugin install`, por lo que los instaladores registran la carpeta como plugin de desarrollo con `plugin dev load`; no elimine esa carpeta.
- Los instaladores rechazan Windows 7/8 con un mensaje claro, ya que Orca requiere Windows 10 o posterior.

Todas las opciones: [installer/README.md](installer/README.md)

### Actualizar y desinstalar

| Instalado con | Actualizar | Desinstalar |
| --- | --- | --- |
| Aplicación Orca · CLI (busque la clave con `orca plugin list`) | `orca plugin update <clave>` | `orca plugin uninstall <clave>` |
| Ejecutables | menú de `FilePreviewSetup-<versión>.exe` o `/update` · `file-preview-setup-<versión>.run update` · *File Preview Setup.app* en macOS | lo mismo, con `/uninstall` · `uninstall` |
| Scripts | `installer\windows\update.cmd` · macOS `Update File Preview.command` · `sh installer/linux/update.sh` | `uninstall.cmd` · `Uninstall File Preview.command` · `sh installer/linux/uninstall.sh` |

Una instalación desde la URL de Git pasa a la etiqueta de versión más reciente al actualizarse. Los ejecutables y scripts consultan la última
versión de este repositorio en GitHub, descargan el paquete, verifican su SHA-256 y lo reinstalan tras su aprobación; se conserva la versión
anterior. `--check` (en Windows, `-Check`) solo comprueba, sin instalar.

## Núcleo en Rust

Los núcleos de cálculo intensivo de File Preview —descompresión como LZ4, zstd, bzip2 y xz, conversión de texturas e imágenes, nubes de puntos—
se ejecutan en un módulo de Rust compilado a WebAssembly, `fpcore.wasm` (código fuente en `rust/`). File Preview y la extensión Large File comparten el mismo módulo.

- Cada núcleo conserva su versión en TypeScript como respaldo, y ambas deben producir un resultado idéntico (se comprueba con `node tools/rust-parity.mjs`).
- Lista de núcleos y pruebas de rendimiento: [docs/rust-core.md](docs/rust-core.md)

## Limitaciones

- **Límite de 50 MB del editor**: Orca entrega al editor de un plugin como máximo 50 MB de un archivo. Abra los archivos más grandes en el
  [panel File Preview](#panel-file-preview) o con la extensión Large File ([Archivos grandes](#archivos-grandes)). El plugin en sí admite hasta 1 GB.
- **Formatos que se abren primero en la vista Código fuente**: Orca abre por sí mismo `.txt` `.csv` `.tsv` `.html` `.htm`, así que
  primero aparece la vista **Código fuente**. Elija la vista previa con el selector de vista de la esquina superior derecha de la pestaña.
- **Texto que no es UTF-8 (EUC-KR …)**: Orca lo entrega decodificado como UTF-8, por lo que los caracteres se convierten en �. Elija el mismo
  archivo con **Open the original file…** en la barra de aviso sobre la vista previa, o ábralo en el [panel File Preview](#panel-file-preview), para verlo en su propia codificación.
- **Tamaño que admite el motor CAD**: los archivos STEP abiertos con OpenCascade llegan en la práctica hasta unos 200 MB.

<details><summary>Más: codificaciones, mediciones de CAD, lo que no se dibuja en cada formato, cobertura de las pruebas</summary>

- **Archivos de texto que no son UTF-8**: la pestaña de editor de Orca trata un archivo sin byte NUL en sus primeros 8 KB como texto y lo
  entrega decodificado como UTF-8. En los `.txt` `.csv` `.html` `.dxf` (R12) guardados como EUC-KR (CP949), Shift_JIS, etc., los caracteres se
  convierten en � en ese paso y el plugin no puede recuperarlos. **Save as UTF-8…** (escritorio) escribe una copia UTF-8 (CSV con el BOM que
  Excel necesita, HTML con su declaración charset cambiada; no DXF, que debe conservar su página de códigos). En la línea de comandos:
  `iconv -f CP949 -t UTF-8 in.csv > out.csv` · PowerShell 7: `Get-Content in.csv -Encoding 949 | Set-Content out.csv -Encoding utf8BOM`.
- **Tamaño que admite el motor CAD**: OpenCascade (WebAssembly de 32 bits, hasta 4 GB de memoria). Medido con ensamblajes sintéticos de muchas piezas:
  61 MB en 1,5 min · 189 MB en 14 min · 343 MB no termina en 30 min · 412 MB se queda sin memoria.
- **Lo que no se dibuja**:
  - EPLAN: las páginas de esquema (almacén de objetos binario propio de EPLAN, `.eod`/`.eox`) y los gráficos de las bibliotecas de símbolos.
  - Altium Designer: los formatos no están documentados; los lectores siguen descripciones públicas del formato y se probaron con muestras sintéticas generadas por un script y 671 archivos públicos (sin errores). No se dibujan: cuerpos 3D ni una vista 3D, contornos de polígonos sin verter ni objetos de esquemático de tipos de registro más nuevos (contados en una nota). Los PCB en ASCII no son compatibles y las redes se calculan por hoja (sin conectividad a través de la jerarquía).
  - SolidWorks: la geometría B-rep exacta y las vistas de dibujo no se vuelven a dibujar; en su lugar se muestran las imágenes guardadas.
    Los componentes ocultos y suprimidos se enumeran, pero no se dibujan.
  - draw.io: las bibliotecas de plantillas de formas no incluidas (`mxgraph.aws4.*` y otras) se muestran como un recuadro discontinuo con
    el nombre de la plantilla; las imágenes remotas, como un marcador de posición.
  - Visio: las fórmulas no se evalúan (se usan los valores guardados). El formato binario `.vsd` no es compatible (se muestra un mensaje claro).
  - DWF: una hoja con comandos de dibujo que el lector no sabe procesar muestra la miniatura guardada en el paquete y un aviso.
  - DWG (plugin aparte): los sólidos y regiones 3D (ACIS), el contenido de imágenes ráster, los objetos OLE y las xrefs no se dibujan; se
    enumeran en una nota.
  - ROS: las codificaciones XCDR2/PL_CDR, las uniones, maps y tipos `@mutable` de IDL y el bag de ROS 1 v1.2 muestran un aviso en su lugar. Los gráficos muestrean como máximo 8.000 puntos por topic.
  - Office: los gráficos y SmartArt de PPTX y los estilos de celda de las hojas de cálculo se simplifican; las hojas de cálculo muestran
    las primeras 20 000 filas. Las ecuaciones, gráficos y objetos OLE de `.hwp` se muestran como recuadros con su nombre.
  - Gazebo SDFormat: los ángulos de articulación de `<state>` no se aplican, las animaciones esqueléticas de los actores no se reproducen (los actores
    solo se mueven por sus trayectorias) y los mapas de altura DEM no se leen. Las luces del archivo se dibujan, pero no iluminan la vista 3D. Los modelos
    en Fuel y otras URI web se listan, nunca se descargan.
  - Química: la estructura secundaria procede solo de los registros HELIX/SHEET (sin DSSP). La disposición 2D de las estructuras en jaula es aproximada.
    Por encima de 1,5 millones de átomos PDB, 50 000 registros SD o 100 000 líneas SMILES, solo se lee la primera parte, y la vista previa lo indica.
  - Imagen médica: los volúmenes oblicuos se muestran en los planos ortogonales más cercanos. Las series DICOM están limitadas a 1 GB y los `.nii.gz`
    de más de 1 GB se rechazan. Los DICOM JPEG 2000, JPEG-LS, HTJ2K y MPEG solo muestran la cabecera.
  - Simulación y dinámica: no se simula ningún modelo. Los diagramas de Stateflow de Simulink solo se enumeran, las plantillas PROTO de Webots no se ejecutan,
    y los binarios de Adams View (`.bin`) y RecurDyn (`.rdyn`) solo muestran información del archivo. Las articulaciones de CoppeliaSim se muestran como marcos
    fijos; el formato `.ttt`/`.ttm` se reconstruyó a partir de la biblioteca de código abierto y aún no se ha comprobado con archivos guardados por CoppeliaSim.
  - Impresión 3D y CNC: la compensación de radio de herramienta (G41/G42), los ejes rotativos y los ciclos de desbaste de torno (G70–G76, otros ciclos de Sinumerik) no se calculan; se dibuja la trayectoria programada o un marcador, con un aviso. Los triángulos pintados de un 3MF muestran su color dominante, no el dibujo pintado dentro de ellos. El G-code binario cifrado no se dibuja; programas Heidenhain: solo rectas y círculos.
- **Cobertura de las pruebas**: los clientes móviles se probaron con el entorno de pruebas del navegador (perfiles de teléfono, WebKit, modo de motor antiguo), no en dispositivos físicos.
  Los lectores de MuJoCo, Simulink, Adams, RecurDyn, CoppeliaSim y Webots solo se probaron con muestras sintéticas generadas por scripts, todavía no
  con archivos guardados por esas herramientas. Las muestras de química e imagen médica también son sintéticas (las imágenes médicas son maniquíes, sin datos de pacientes).

</details>

## Compatibilidad (CI)

Orca **1.4.248** o posterior; la instalación desde la URL de Git requiere **1.4.252** o posterior. La CI de compatibilidad instala
desde cero cada versión de Orca en Ubuntu, macOS y Windows, instala el plugin y lo prueba. Su tabla de resultados (versión de Orca × sistema)
se mantiene en un único lugar, el README en coreano: [Compatibilidad con Orca (CI)](README.md#ci-matrix).

### Pruebas por sistema operativo

Instalación desde cero del Orca real (1.4.258) y, a continuación, instalación del plugin → validación → pruebas unitarias → montaje de cada archivo de prueba → captura de los renderizados.

| Entorno | Ejecución | Resultado |
| --- | --- | --- |
| Ubuntu 22.04 / 24.04 / 26.04 | `bash tools/platform-test/run-docker.sh 22.04 24.04 26.04` (Docker en WSL2 o Linux, Xvfb) | 9/9 · 9/9 · 9/9 (26.04.1, Orca 1.4.277) |
| macOS 15 (arm64) | Flujo de trabajo `platform-macos` de GitHub Actions (`gh workflow run platform-macos --ref ci/macos-orca`) | 12/12 |
| Windows 11 | `node tools/verify.mjs --round <n>` (aplicación Orca instalada) | 10/10 |

Evidencias: `docs/evidence/platforms/` (summary.md, contact-sheet.png, capturas, registros)

## Desarrollo

```sh
npm ci
npm run vendor                 # empaquetar las bibliotecas de terceros en plugin/vendor
node tools/build-rust.mjs      # rust/fpcore → plugin/vendor/fpcore y largefile-plugin/vendor/fpcore (requiere rustup)
node tools/rust-parity.mjs     # comprobar que los núcleos de Rust y sus respaldos en TypeScript dan un resultado idéntico
orca plugin dev load plugin --approve <fingerprint>
npm run typecheck
node tools/harness/run.mjs --only docx,pdf --profiles desktop-dark,mobile-light
node tools/verify.mjs --round <n> && node tools/build-docs.mjs
node tools/check-readmes.mjs   # comprobar la barra de idiomas, los vínculos y las tablas de formatos de los 11 README
```

### Estructura del repositorio

```text
plugin/            el plugin que se distribuye (orca-plugin.json, editor/, panel/, vendor/)
rust/              el núcleo de cálculo en Rust fpcore (compilado a WebAssembly con tools/build-rust.mjs)
largefile-plugin/  código fuente de la extensión Large File (MIT, plugin aparte)
dwg-plugin/        código fuente de File Preview DWG (GPL-3.0-or-later, plugin aparte)
installer/         scripts de instalación para Windows · macOS · Linux
samples/           archivos de prueba y galería de ejemplos (tools/make-samples.py y otros)
tools/harness/     entorno de pruebas en navegador con una CSP similar a la de Orca y un host simulado (Playwright)
tools/verify.mjs   ejecutor de las rondas de verificación (tsc, validate, pruebas unitarias, 4 perfiles, fuzzing, capturas de la app Orca)
docs/              documentación de desarrollo y verificación (README.md, index.html, evidence/, release-notes/, rust-core.md)
```

Registros de verificación y capturas de pantalla: [docs/README.md](docs/README.md) · [docs/index.html](docs/index.html). Historial de cambios:
[CHANGELOG.md](CHANGELOG.md).

## Licencia

Este proyecto se distribuye bajo la licencia MIT ([LICENSE](LICENSE)). Las bibliotecas incluidas conservan sus propias licencias:
[plugin/THIRD_PARTY_NOTICES.md](plugin/THIRD_PARTY_NOTICES.md).
**File Preview DWG**, para `.dwg` y `.dwt`, es un plugin aparte bajo GPL-3.0-or-later y no forma parte de este plugin MIT.
La extensión Large File es un plugin MIT aparte.
