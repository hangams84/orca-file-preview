[한국어](README.md) · [English](README.en.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [Deutsch](README.de.md) · [Français](README.fr.md) · [Español](README.es.md) · [Português (Brasil)](README.pt-BR.md) · [Русский](README.ru.md) · [Türkçe](README.tr.md)

# File Preview for Orca

[![orca-compat](https://github.com/hangams84/orca-file-preview/actions/workflows/orca-compat.yml/badge.svg)](https://github.com/hangams84/orca-file-preview/actions/workflows/orca-compat.yml)

File Preview es un plugin para [Orca](https://github.com/stablyai/orca) que muestra, dentro de Orca, **vistas previas de solo
lectura** de archivos de Office, Hangul, PDF, texto, imágenes, 3D, CAD y diseño electrónico. Funciona en Orca para escritorio
(Windows · macOS · Linux) y en los clientes para navegador y dispositivos móviles.

- Última versión: **v0.4.0** · requiere Orca **1.4.248** o posterior (**1.4.252** o posterior para instalar desde la URL de Git)
- Se ejecuta solo como `sandboxed-ui`: sin permisos adicionales (capabilities), sin acceso a la red y sin modificar nunca sus archivos.

## Formatos compatibles

Hay capturas de pantalla de cada formato en la [galería de ejemplos](samples/README.md).

| Formato | Extensiones | Motor · qué se muestra |
| --- | --- | --- |
| Word | `.docx` `.doc` | docx-preview · analizador OLE/CFB propio (detecta automáticamente los `.doc` guardados como RTF, HTML o DOCX) |
| PowerPoint | `.pptx` `.ppt` | Renderizador OOXML propio · analizador de registros PPT propio |
| Excel | `.xlsx` `.xlsm` `.xls` `.ods` | SheetJS CE (Web Worker, cálculo de fórmulas de respaldo, desplazamiento virtual) |
| Hangul | `.hwp` `.hwpx` | HWP 5 y HWPX (OWPML), con la disposición de líneas que guardó Hangul. Con los documentos protegidos para distribución o con contraseña y con los archivos HWP 3 se muestra un mensaje claro |
| PDF | `.pdf` | pdf.js (renderizado diferido, CMap para coreano, solicitud de contraseña) |
| Imágenes | `.gif` `.bmp` `.svg` | Decodificador del navegador (scripts SVG bloqueados, fondo seleccionable) |
| Photoshop · Illustrator | `.psd` `.psb` `.ai` | ag-psd + composición propia: imagen compuesta, árbol de capas (grupos, máscaras, recorte, modos de fusión; cambiar la visibilidad recompone), contenido de las capas de texto, modo de color (RGB, CMYK, Lab, escala de grises, indexado), profundidad, resolución, nombre ICC. AI: los archivos compatibles con PDF dibujan sus mesas de trabajo con pdf.js, el AI PostScript muestra su vista previa incrustada, XMP (fuentes, muestras). Un AI que Orca entrega como texto muestra lo que sobrevivió y ofrece reabrir el archivo original |
| GIMP · OpenRaster | `.xcf` `.xcf.gz` `.xcf.bz2` `.xcf.xz` `.ora` `.gbr` `.gih` `.pat` `.vbr` `.ggr` `.gpl` | Lector XCF propio (todas las versiones, RLE/zlib, 8–32 bits y coma flotante, indexado, escala de grises): composición de capas (modos de capa de GIMP, máscaras, grupos), árbol de capas con visibilidad, información. XCF comprimido (descompresión gzip/bzip2/xz propia), pilas de capas ORA. Pinceles (GBR, GIH, VBR), patrones (PAT), degradados (GGR) y paletas (GPL) dibujados, con tablas |
| Texturas · fotos · RAW | `.dds` `.heic` `.heif` `.dng` | DDS: BC1–BC7 (BC6H HDR con mapeo de tonos), formatos sin comprimir y de coma flotante, mipmaps, cubemaps, arrays, volúmenes, vistas por canal. HEIC/HEIF: decodificador del navegador o libheif (WebAssembly, LGPL, archivo separado reemplazable): cuadrículas, rotación, alfa, imágenes auxiliares, mapas de profundidad, EXIF. DNG: vista previa incrustada y revelado RAW (sin comprimir, JPEG sin pérdida, deflate; linealización, balance de blancos, matriz de color, demosaico), EXIF |
| Web | `.html` `.htm` `.xhtml` | DOMPurify + iframe aislado (los scripts nunca se ejecutan) |
| Tablas | `.csv` `.tsv` | Analizador RFC 4180 propio (detección de codificación y delimitador, ordenación y filtrado) |
| Texto | `.txt` `.log` | Detección de codificación (UTF-8/16, EUC-KR y otras), números de línea, ajuste de línea |
| Diagramas | `.drawio` `.dio` `.vsdx` `.vsdm` `.vstx` `.vssx` | Renderizador SVG propio: draw.io (archivos comprimidos y de varias páginas, formas integradas, conectores, estilos, etiquetas HTML saneadas con DOMPurify), Visio (herencia de patrones y hojas de estilo, todas las filas de Geometry, grupos, conectores, formato de texto, tramas de relleno, degradados, temas, imágenes EMF/WMF, páginas de fondo). Selector de página, desplazamiento, zoom, ajuste, lienzo oscuro, vínculos |
| Modelos 3D | `.stl` `.obj` `.ply` `.glb` `.gltf` `.3mf` `.off` `.fbx` `.dae` | three.js (WebGL, rotación, zoom, desplazamiento, control táctil, Draco y meshopt, análisis en un Web Worker). Los `.mtl` y texturas de OBJ, los `.bin` externos e imágenes de glTF y las texturas de DAE/FBX/3MF se leen de los archivos complementarios (📁 o arrastrar y soltar) |
| CAD (B-rep) | `.step` `.stp` `.stpz` `.iges` `.igs` `.brep` | OpenCascade (occt-import-js, WebAssembly, Web Worker): ensamblajes, lista de piezas, colores, calidad de teselado configurable. `.stpz` es STEP comprimido con gzip |
| Planos CAD 2D | `.dxf` `.dwf` `.dwfx` | Renderizador Canvas 2D propio: DXF (ASCII y binario, R12–2018+, bloques, cotas, sombreados, MTEXT, texto coreano), DWF (flujos W2D, hojas, miniatura como alternativa), DWFx (páginas XPS, fuentes incrustadas). Lista de capas, selector de modelo/presentación (ventanas gráficas)/hoja, fondo claro u oscuro, barra de información. Las referencias externas DXF (xrefs) y las entidades IMAGE se leen de los archivos complementarios (las capas de xref aparecen como `XREF\|capa`) |
| Planos de AutoCAD (plugin aparte) | `.dwg` `.dwt` | **File Preview DWG**: [repositorio aparte](https://github.com/hangams84/orca-file-preview-dwg), GPL-3.0-or-later, se instala por separado (URL de Git `https://github.com/hangams84/orca-file-preview-dwg.git`, código fuente en [dwg-plugin/](dwg-plugin/README.md)). LibreDWG (WebAssembly, Web Worker) + Canvas: espacio modelo y presentaciones, capas, bloques, texto coreano, cotas, sombreados |
| Descripciones de robots (ROS) | `.urdf` `.xacro` | Lector XML y procesador de xacro propios (reglas de ROS 2 xacro 2.x, evaluador de expresiones seguro sin eval) + three.js: árbol cinemático, formas primitivas, orígenes y materiales, los seis tipos de articulación, límites, mimic, controles deslizantes de articulaciones, mostrar u ocultar geometría visual/de colisión/sistemas de referencia/ejes de articulación. También abre `.urdf.xacro`. Las mallas y los archivos de `xacro:include` se leen de los archivos complementarios |
| Mundos y modelos de Gazebo (SDFormat) | `.sdf` `.world` | Lector propio de SDFormat 1.4–1.11 + la escena de robots (three.js): mundos con varios modelos, `<include>`, luces, modelos anidados, marcos y `relative_to`, primitivas, mallas, polilíneas, mapas de altura, materiales (PBR), los nueve tipos de articulación (también ball, universal, screw, gearbox), iconos de sensores y cámaras, lista de plugins. Los SDF químicos (MDL) se muestran como texto y los `.sdf` binarios como información del archivo |
| Diseños de SolidCraft | `.sc` `.solidcraft` | Lector propio: historial de operaciones, croquis (SVG) y parámetros de paquetes `.sc` (ZIP) y diseños JSON; el modelo 3D desde las mallas de visualización guardadas, o mallado aquí desde la B-rep exacta (planos, cilindros, conos, esferas, toros, NURBS) con los colores de los cuerpos. Un diseño guardado sin modelo muestra su historial e indica que SolidCraft lo recalcula |
| Circuitos SPICE · OrCAD PSpice | `.cir` `.sp` `.spi` `.spice` `.ckt` `.net` `.lib` `.out` | Lector de netlists propio + ngspice 46 (WebAssembly, modo de compatibilidad PSpice) que simula dentro de la vista previa: formas de onda transitorias, AC (dB/fase), DC y de punto de operación, barridos `.STEP PARAM/TEMP`, scripts `.control` de ngspice, bibliotecas incluidas con 📁 o arrastrando. Tablas de componentes, nodos, modelos y subcircuitos, código fuente resaltado. También bibliotecas de modelos (`.lib`) y salidas de PSpice (`.out`); los archivos de otras herramientas con estas extensiones se muestran como texto |
| OrCAD Capture · Allegro PCB | `.opj` `.dsn` `.olb` `.brd` | Lectores propios: árbol y ajustes del proyecto (`.opj`); diseños y bibliotecas de Capture (`.dsn` `.olb`, CFB): esquemas, páginas, componentes colocados, encapsulados (huella, pines), símbolos, cadenas; placas Allegro / OrCAD PCB (`.brd`, 16.x–19.0): versión, unidades, mapa de colocación de componentes, redes, huellas, padstacks. No se dibujan los hilos del esquema, el contorno ni el ruteado. Los archivos Specctra `.dsn` y Eagle `.brd` se identifican como tales |
| KiCad | `.kicad_sch` `.kicad_pcb` `.kicad_mod` `.kicad_sym` `.kicad_pro` `.kicad_wks` | Analizador de expresiones S y renderizador SVG propios (KiCad 6–10, fuente de trazos newstroke de KiCad): esquemáticos, placas (mostrar u ocultar capas, volteo entre cara superior e inferior), huellas, bibliotecas de símbolos, resumen del proyecto, información emergente de pads, pines y redes. Con la carpeta del proyecto: navegación por hojas jerárquicas y cajetines personalizados |
| SolidWorks | `.sldprt` `.sldasm` `.slddrw` `.slddrt` `.prtdot` `.asmdot` `.drwdot` | Lector de contenedores propio (OLE/CFB hasta 2014, formato de 2015 en adelante): imágenes de vista previa guardadas, malla de visualización de la pieza en 3D, **ensamblaje 3D** (posiciones guardadas + mallas o, si no las hay, archivos de pieza proporcionados con 📁), propiedades, configuraciones, archivos referenciados, nombres de operaciones, historial de guardado |
| EPLAN Electric P8 | `.edz` `.zw1` `.elk` `.ell` `.elr` `.els` `.ela` `.elp` `.elx` `.zx1` `.ema` `.emp` | Lector propio de 7z (LZMA/LZMA2) y ZIP: datos de artículos EDZ, imágenes y documentos PDF, **gráficos de macros** (PXF: líneas, arcos, curvas, textos, por variante), copias de seguridad de proyectos con propiedades, descripciones de páginas, **lista de artículos**, imágenes y árbol de contenido, archivos de enlace + carpeta de proyecto 📁 (`.edb`) |
| Modelos de IA (PyTorch) | `.pt` `.pth` `.ckpt` `.chkpt` `.pt2` `.ptl` `.safetensors` | Intérprete pickle propio que **nunca ejecuta código**: state_dict, módulos guardados completos, TorchScript, torch.export, checkpoints de Lightning, pickles en formato antiguo y safetensors. Siete vistas (**grafo de operadores**, árbol de módulos, tabla de capas, mapa de parámetros, diagrama de arquitectura inferido, **inspector de tensores**, información del checkpoint) y exportación a SVG/PNG/JSON/Markdown. El panel File Preview lee por rangos de bytes, así que abre archivos de varios GB y también archivos bin y pkl reconocidos por su contenido |
| Modelos de IA (ONNX, TFLite, GGUF, Keras, NumPy) | `.onnx` `.tflite` `.gguf` `.keras` `.h5` `.hdf5` `.npy` `.npz` | Las mismas vistas: grafos de operadores de ONNX, TFLite y Keras, metadatos de GGUF y valores de tensores cuantizados (Q4_K y otros), arrays de HDF5 y NumPy. Datos externos de ONNX mediante la carpeta 📁 |
| OpenUSD (Isaac Sim) | `.usd` `.usda` `.usdc` `.usdz` | Cargador USD de three.js (incluido USDC binario) + analizador USDA y composición de escena propios (subcapas, referencias, payloads, variantes): vista 3D (upAxis, metersPerUnit), árbol de prims con búsqueda, física (articulaciones, cuerpos rígidos, colisionadores, límites y motores de juntas, PhysX), metadatos de la escena; capas y texturas externas con 📁 |
| Unity | `.unity` `.prefab` `.asset` `.mat` `.anim` `.controller` `.meta` `.unitypackage` | Lector propio de Unity YAML: jerarquía con inspector, disposición 3D de los transforms (primitivas integradas, colores de materiales, instancias de prefab), materiales, curvas de animación, diagrama de la máquina de estados, ajustes de importación de `.meta`, cabecera/tipos/objetos de SerializedFile binarios, árbol de archivos del paquete con imágenes de vista previa y assets incluidos que se abren en el sitio; mallas reales de archivos de modelo FBX, OBJ, DAE y glTF (📁 o dentro del paquete; submalla elegida por el fileID del `.meta`) |
| Unreal Engine | `.uasset` `.umap` `.uproject` `.uplugin` | Lector propio de paquetes (archivos guardados por el editor de UE4 y UE5): resumen del paquete, miniaturas, tablas de nombres/importaciones/exportaciones, actores de un nivel, referencias blandas, registro de assets; descriptores de proyecto y de plugin (módulos, plugins). Los paquetes cocinados e IoStore solo se indican |
| Nubes de puntos | `.pcd` `.las` `.laz` (y `.ply` solo con puntos) | Lectores propios de PCD (ascii, binary, binary_compressed) y LAS 1.0–1.4 + laz-perf (WebAssembly): color por RGB, elevación, intensidad, clase ASPRS, número de retorno, tiempo GPS o campos adicionales; tamaño de punto; cabecera, VLR, sistema de coordenadas y estadísticas por campo; nubes grandes submuestreadas de forma uniforme |
| Vóxeles | `.vox` | MagicaVoxel: mallas de vóxeles solo con las caras visibles; paleta, ubicaciones de la escena, materiales y capas |
| Vistas de datos NumPy | `.npy` `.npz` | Mapas de profundidad y matrices 2D como imagen con mapa de color (rango de valores, 0/NaN como no válidos, valor bajo el puntero); imágenes RGB(A); nubes de puntos N×3+; vóxeles D×H×W con control de corte y cortes (junto a las vistas de tensores) |
| Datos de mapas / SIG | `.geojson` `.topojson` `.kml` `.kmz` `.gpx` `.shp` `.dbf` `.gpkg` `.qgs` `.qgz` | Lectores propios + proj4 (sistemas de coordenadas) + sql.js (GeoPackage): mapa vectorial por capas (desplazar/ampliar, retícula, escala), ventana de atributos al hacer clic, tabla de atributos ordenable y filtrable, perfil de elevación GPX, sistemas coreanos (EPSG:5186 …), atributos CP949, capas y estilos de proyectos QGIS. Archivos auxiliares de shapefile y datos de QGIS con 📁. Sin mapa base (sin red) |
| Registros ROS (rosbag) | `.bag` `.mcap` `.db3` `.db3.zstd` `.mcap.zstd` | Lectores propios: bag de ROS 1 (sin comprimir, bloques bz2 y lz4), MCAP (bloques lz4 y zstd; mensajes ros1, CDR, JSON y Protobuf), SQLite rosbag2 de ROS 2 (los bags anteriores a Iron sin definiciones guardadas se decodifican con definiciones de mensajes integradas). Paneles según el tipo de mensaje: gráficos de series temporales de campos numéricos, reproducción de imágenes, imágenes comprimidas y profundidad (H.264 con WebCodecs), LaserScan, PointCloud2 en 3D, trayectorias de ruta y odometría, mapas OccupancyGrid, árbol tf, tablas de registros y mensajes. **Reproducción sincronizada** en una sola línea de tiempo (reproducir, paso a paso, velocidad, búsqueda; al hacer clic en un gráfico o una fila de tabla se salta allí). El panel File Preview lee por rangos y abre bags de varios GB. Las definiciones de mensajes se leen en formato `.msg` y como IDL de ROS 2; los `.db3.zstd` y `.mcap.zstd` comprimidos enteros con zstd se descomprimen en memoria (hasta 2 GiB). Bags de varios GB: la [extensión Large File](https://github.com/hangams84/orca-file-preview-largefile-extention) escribe un MCAP resumen de menos de 45 MB (vista general, ventana de tiempo, selección de topics, carpetas rosbag2 divididas fusionadas) que se abre en esta vista previa |
| (archivos ilegibles) | Todos los anteriores | Inspector genérico: identificación del formato, tamaño, entropía, volcado hexadecimal, cadenas de texto |
| **Panel File Preview** | Todos los anteriores | Un panel en la barra lateral derecha; consulte [Panel File Preview](#panel-file-preview) más abajo |

En todas las vistas previas: el tema oscuro o claro se adapta al de Orca en tiempo real, interfaz en coreano o inglés, zoom con Ctrl+rueda, gesto de
pellizco o botones, ajuste al ancho en teléfonos, actualización automática cuando cambia el archivo y un mensaje claro para los
archivos dañados.

### Los formatos de texto se abren directamente en la vista previa (0.4.0)

Orca trata como texto los archivos URDF, xacro, KiCad, draw.io, DXF ASCII, STEP/IGES/BREP, OBJ y los demás formatos 3D en texto, así
como los `.doc` guardados como RTF/HTML y los `.xls` en XML. El plugin registra editores de texto para ellos, de modo que ahora se
abren en la vista previa de forma predeterminada. Los archivos que Orca abre por sí mismo (`.txt` `.csv` `.tsv` `.html` `.htm`)
se siguen abriendo primero en la vista **Código fuente**, según las reglas de Orca; elija la vista previa con el selector de vista de la esquina
superior derecha de la pestaña.

### Archivos complementarios (📁 o arrastrar y soltar)

Orca solo entrega al editor el archivo que usted abrió. Elija una carpeta con el botón 📁 de la barra de herramientas (mantenga
pulsada la tecla Mayús para elegir archivos sueltos) o suelte archivos sobre la vista previa, y el plugin los leerá dentro de su
marco aislado:

| Vista previa | Qué añade una carpeta o los archivos soltados |
| --- | --- |
| Robot (URDF/xacro) | Las mallas (STL, DAE con texturas, OBJ con `.mtl`, glTF) sustituyen a los marcadores de posición y se mantiene la postura de las articulaciones; se resuelve `xacro:include` (`$(find pkg)`, rutas relativas, inclusiones anidadas). SDF: modelos de `<include>` (`model://`, rutas relativas, `model.config`) e imágenes de mapas de altura. Las URI de Fuel y otras direcciones web se listan, nunca se descargan |
| 3D | Materiales y texturas de OBJ, `.bin` externos e imágenes de glTF, texturas de DAE |
| Plano CAD (DXF) | Referencias externas (xrefs) insertadas como `XREF\|capa`, entidades IMAGE dibujadas |
| KiCad | Navegación por subhojas con referencias por instancia, `.kicad_pro` → esquemático y placa, `.kicad_wks` personalizado |
| SolidWorks | **Ensamblaje 3D** a partir de las posiciones guardadas (los archivos de 2015 en adelante no necesitan las piezas; los de 2014 usan las piezas proporcionadas) |
| EPLAN | Macros dibujadas (`.ema` `.emp`, macros dentro de `.edz`); `.elk` + carpeta `.edb` → propiedades del proyecto, páginas, lista de artículos |

### Panel File Preview

Abra el panel **File Preview** en la barra lateral derecha y use «Open file…», «Open folder…» o arrastre y suelte archivos (la interfaz
del plugin solo está en coreano e inglés). El archivo se muestra con los mismos renderizadores, sin el límite de 50 MB del editor de
Orca (solo rigen los límites de los renderizadores, hasta 1 GB), incluso si el archivo está fuera de un espacio de trabajo. Los archivos abiertos
juntos sirven como archivos complementarios. El panel no necesita permisos adicionales.

## Instalación

### (a) En la aplicación Orca (recomendado)

Requiere Orca **1.4.252** o posterior.

1. Abra **Ajustes** → **Plugins**.
2. Elija **Añadir plugin** → **Desde una URL de Git…**.
3. Pegue `https://github.com/hangams84/orca-file-preview.git` en **URL del repositorio** y haga clic en **Continuar** → **Instalar**.
4. Revise los permisos que muestra Orca (solo interfaz aislada) y haga clic en **Activar plugin**.

Guía paso a paso con capturas de pantalla: [docs/install-guide/es.md](docs/install-guide/es.md)

<!-- install-guide-thumbs -->
<a href="docs/install-guide/es.md"><img src="docs/install-guide/es/05-from-git-url.png" width="32%" alt="5"><img src="docs/install-guide/es/08-install.png" width="32%" alt="8"><img src="docs/install-guide/es/10-enable.png" width="32%" alt="10"></a>

Para `.dwg` y `.dwt`, instale del mismo modo `https://github.com/hangams84/orca-file-preview-dwg.git`.

### (b) Desde la línea de comandos

```sh
# Instalar la versión más reciente desde GitHub (Orca 1.4.252+). Orca muestra los accesos solicitados y una huella de aprobación.
orca plugin install https://github.com/hangams84/orca-file-preview
orca plugin install https://github.com/hangams84/orca-file-preview --approve <fingerprint>
# Una versión concreta: https://github.com/hangams84/orca-file-preview#v0.12.0

# O desde una carpeta local
orca plugin install ./plugin
```

### (c) Paquetes de versión, ejecutables y scripts

Descárguelos desde [GitHub Releases](https://github.com/hangams84/orca-file-preview/releases). Se necesita un equipo con Orca
1.4.248 o posterior instalado y abierto al menos una vez; no hacen falta permisos de administrador. Todos los instaladores muestran
los permisos que Orca le pide aprobar y solo los aprueban después de que usted confirme.

| Sistema | Ejecutable | Scripts (paquete zip o tar.gz) |
| --- | --- | --- |
| Windows 10/11 | `FilePreviewSetup-<versión>.exe` (menú: instalar · actualizar · desinstalar · estado) | `installer\windows\install.cmd` |
| macOS | `File-Preview-Setup-<versión>-macos.zip` → *File Preview Setup.app* | `installer/macos/Install File Preview.command` |
| macOS · Linux | `sh file-preview-setup-<versión>.run [install\|update\|uninstall\|status]` | `sh installer/linux/install.sh` (Linux) |

Los ejecutables no están firmados. Si Windows SmartScreen bloquea uno, elija *Más información* → *Ejecutar de todas formas*; en
macOS, haga clic con la tecla Control pulsada → *Abrir* para pasar Gatekeeper. Orca 1.4.248–1.4.251 no incluyen `plugin install`, por
lo que los instaladores registran la carpeta con `plugin dev load`; en ese caso, no elimine la carpeta. Los instaladores rechazan Windows 7/8 con
un mensaje claro, ya que Orca requiere Windows 10 o posterior. Todas las opciones: [installer/README.md](installer/README.md)

### (d) Actualizar y desinstalar

- **Si lo instaló desde la aplicación Orca o la CLI**: busque la clave del plugin con `orca plugin list`, actualícelo con
  `orca plugin update <clave>` y elimínelo con `orca plugin uninstall <clave>`. Una instalación desde la URL de Git pasa a la etiqueta de
  versión más reciente al actualizarse.
- **Ejecutables**: el menú de `FilePreviewSetup-<versión>.exe` (o `/update` · `/uninstall`), `file-preview-setup-<versión>.run update|uninstall`
  o *File Preview Setup.app* en macOS.
- **Scripts**: Windows `installer\windows\update.cmd` · `uninstall.cmd`, macOS `Update File Preview.command` ·
  `Uninstall File Preview.command`, Linux `sh installer/linux/update.sh` · `sh installer/linux/uninstall.sh`.
- Una actualización consulta la última versión de este repositorio en GitHub, descarga el paquete, verifica su SHA-256 y lo reinstala
  tras su aprobación. Se conserva la versión anterior. `--check` (en Windows, `-Check`) solo comprueba si hay una versión nueva.

## Limitaciones

- **Límite de lectura de 50 MB**: Orca entrega al editor de un plugin como máximo 50 MB de un archivo (salvo imágenes y PDF; un plugin
  no puede cambiarlo, consulte [stablyai/orca#46775](https://github.com/stablyai/orca/issues/46775)). El plugin en sí admite hasta 1 GB.
  Abra los archivos más grandes en el [panel File Preview](#panel-file-preview). Los archivos STEP también pueden comprimirse con gzip y
  abrirse como `.stpz` (un STEP suele reducirse entre 5 y 8 veces): `gzip -c model.step > model.stpz`.
- **Tamaño que admite el motor CAD**: OpenCascade (WebAssembly de 32 bits, hasta 4 GB de memoria) es práctico hasta unos 200 MB de STEP.
  Medido con ensamblajes sintéticos de muchas piezas: 61 MB en 1,5 min · 189 MB en 14 min · 343 MB no termina en 30 min · 412 MB se
  queda sin memoria.
- **Formatos que se abren primero en la vista Código fuente**: Orca abre por sí mismo `.txt` `.csv` `.tsv` `.html` `.htm`, así que
  primero aparece la vista **Código fuente**. Elija la vista previa con el selector de vista.
- **Archivos de texto que no son UTF-8 (EUC-KR …)**: la pestaña de editor de Orca trata un archivo sin byte NUL en sus primeros 8 KB como texto y lo
  entrega decodificado como UTF-8. En los `.txt` `.csv` `.html` `.dxf` (R12) guardados como EUC-KR (CP949), Shift_JIS, etc., los caracteres se
  convierten en � en ese paso y el complemento no puede recuperarlos. Elija el mismo archivo con **Open the original file…** en la barra de aviso
  sobre la vista previa, o ábralo en el [panel File Preview](#panel-file-preview), para verlo en su propia codificación; **Save as UTF-8…** (escritorio) escribe una copia UTF-8
  (CSV con el BOM que Excel necesita, HTML con su declaración charset cambiada; no DXF, que debe conservar su página de códigos). En la línea de
  comandos: `iconv -f CP949 -t UTF-8 in.csv > out.csv` · PowerShell 7: `Get-Content in.csv -Encoding 949 | Set-Content out.csv -Encoding utf8BOM`.
- **Lo que no se dibuja**:
  - EPLAN: las páginas de esquema (almacén de objetos binario propio de EPLAN, `.eod`/`.eox`) y los gráficos de las bibliotecas de símbolos.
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
- Los clientes móviles se probaron con el entorno de pruebas del navegador (perfiles de teléfono, WebKit, modo de motor antiguo), no
  en dispositivos físicos.

## Compatibilidad

Orca **1.4.248** o posterior; la instalación desde la URL de Git requiere **1.4.252** o posterior. La CI de compatibilidad instala
desde cero cada versión de Orca en Ubuntu, macOS y Windows, instala el plugin y lo prueba. Su tabla de resultados se mantiene en un
único lugar, el README en coreano: [Compatibilidad con Orca (CI)](README.md#ci-matrix). Evidencias de las pruebas por plataforma:
`docs/evidence/platforms/`.

## Desarrollo

```sh
npm ci
npm run vendor            # empaquetar las bibliotecas de terceros en plugin/vendor
orca plugin dev load plugin --approve <fingerprint>
npm run typecheck
node tools/harness/run.mjs --only docx,pdf --profiles desktop-dark,mobile-light
node tools/verify.mjs --round <n> && node tools/build-docs.mjs
node tools/check-readmes.mjs   # comprobar la barra de idiomas, los vínculos y la tabla de formatos de los 11 README
```

### Estructura del repositorio

```text
plugin/            el plugin que se distribuye (orca-plugin.json, editor/, panel/, vendor/)
dwg-plugin/        código fuente de File Preview DWG (GPL-3.0-or-later, plugin aparte)
installer/         scripts de instalación para Windows · macOS · Linux
samples/           archivos de prueba (tools/make-samples.py y otros)
tools/harness/     entorno de pruebas en navegador con una CSP similar a la de Orca y un host simulado (Playwright)
tools/verify.mjs   ejecutor de las rondas de verificación (tsc, validate, pruebas unitarias, 4 perfiles, fuzzing, capturas de la app Orca)
docs/              documentación de desarrollo y verificación (README.md, index.html, evidence/, release-notes/)
```

Registros de verificación y capturas de pantalla: [docs/README.md](docs/README.md) · [docs/index.html](docs/index.html). Historial de cambios:
[CHANGELOG.md](CHANGELOG.md).

## Licencia

Este proyecto se distribuye bajo la licencia MIT ([LICENSE](LICENSE)). Las bibliotecas incluidas conservan sus propias licencias:
[plugin/THIRD_PARTY_NOTICES.md](plugin/THIRD_PARTY_NOTICES.md).
**File Preview DWG**, para `.dwg` y `.dwt`, es un plugin aparte bajo GPL-3.0-or-later y no forma parte de este plugin MIT.
