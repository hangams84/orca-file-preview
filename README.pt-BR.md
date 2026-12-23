[한국어](README.md) · [English](README.en.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [Deutsch](README.de.md) · [Français](README.fr.md) · [Español](README.es.md) · [Português (Brasil)](README.pt-BR.md) · [Русский](README.ru.md) · [Türkçe](README.tr.md)

# File Preview for Orca

[![release](https://img.shields.io/github/v/release/hangams84/orca-file-preview)](https://github.com/hangams84/orca-file-preview/releases)
[![orca-compat](https://github.com/hangams84/orca-file-preview/actions/workflows/orca-compat.yml/badge.svg)](https://github.com/hangams84/orca-file-preview/actions/workflows/orca-compat.yml)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Um plugin para o [Orca](https://github.com/stablyai/orca) que mostra **visualizações somente leitura** de arquivos do Office, Hangul,
PDF, imagens, 3D, CAD, eletrônica, robótica, simulação, química, imagens médicas e modelos de IA. Funciona no Orca para desktop (Windows · macOS · Linux) e nos clientes
para navegador e dispositivos móveis.

- **Versão mais recente v1.0.2** · requer o Orca **1.4.248** ou posterior (**1.4.252** ou posterior para instalar pela URL do Git)
- **Em sandbox, somente leitura, sem rede**: executa apenas como `sandboxed-ui`, sem permissões extras nem acesso à rede, e nunca altera os seus arquivos.
- **Núcleo de cálculo em Rust**: descompressão, conversão de imagens e processamento de nuvens de pontos rodam em um módulo Rust
  compilado para WebAssembly (`fpcore.wasm`) ([Núcleo em Rust](#núcleo-em-rust)).

<a href="samples/README.md"><img src="samples/gallery/sample-shapes.pptx.jpg" width="24%" alt="PowerPoint"> <img src="samples/gallery/sample-arm.urdf.jpg" width="24%" alt="URDF robot"> <img src="samples/gallery/chem__protein.pdb.jpg" width="24%" alt="Proteína (PDB)"> <img src="samples/gallery/ros-playing.jpg" width="24%" alt="ROS log"></a>

Capturas de tela de cada formato estão na [galeria de exemplos](samples/README.md).

## Início rápido

Com o Orca **1.4.252** ou posterior:

1. Abra **Configurações** → **Plugins**.
2. Escolha **Adicionar plugin** → **De uma URL do Git…**.
3. Cole `https://github.com/hangams84/orca-file-preview.git` em **URL do repositório** e clique em **Continuar** → **Instalar**.
4. Confira as permissões que o Orca mostra (somente exibição em sandbox) e clique em **Ativar plugin**.

Linha de comando: `orca plugin install https://github.com/hangams84/orca-file-preview`

Guia com capturas de tela, executáveis e scripts, atualização e remoção: [Instalar · atualizar · remover](#instalar--atualizar--remover)

## Formatos compatíveis

| Área | Extensões | O que você vê |
| --- | --- | --- |
| Documentos | `.docx` `.doc` `.pptx` `.ppt` `.xlsx` `.xlsm` `.xls` `.ods` `.hwp` `.hwpx` `.pdf` `.html` `.htm` `.xhtml` `.csv` `.tsv` `.txt` `.log` | Word, PowerPoint, Excel, Hangul e PDF com o layout original; páginas web com scripts bloqueados; tabelas ordenáveis; texto com detecção de codificação |
| Imagens e gráficos | `.gif` `.bmp` `.svg` `.psd` `.psb` `.ai` `.xcf` `.xcf.gz` `.xcf.bz2` `.xcf.xz` `.ora` `.gbr` `.gih` `.pat` `.vbr` `.ggr` `.gpl` `.dds` `.heic` `.heif` `.dng` | Camadas do Photoshop e do GIMP compostas com árvore de camadas, pranchetas do Illustrator, texturas DDS, fotos HEIC, revelação DNG |
| Diagramas | `.drawio` `.dio` `.vsdx` `.vsdm` `.vstx` `.vssx` | Páginas do draw.io e do Visio em SVG, seletor de páginas, deslocamento e zoom, links |
| 3D e CAD | `.stl` `.obj` `.ply` `.glb` `.gltf` `.3mf` `.off` `.fbx` `.dae` `.step` `.stp` `.stpz` `.iges` `.igs` `.brep` `.dxf` `.dwf` `.dwfx` `.dwg` `.dwt` `.sc` `.solidcraft` `.sldprt` `.sldasm` `.slddrw` `.slddrt` `.prtdot` `.asmdot` `.drwdot` | Modelos 3D para girar e ampliar, montagens STEP com lista de peças, desenhos 2D em camadas, modelos SolidWorks e SolidCraft (DWG é um plugin separado) |
| Eletrônica | `.cir` `.sp` `.spi` `.spice` `.ckt` `.net` `.lib` `.out` `.opj` `.dsn` `.olb` `.brd` `.kicad_sch` `.kicad_pcb` `.kicad_mod` `.kicad_sym` `.kicad_pro` `.kicad_wks` `.edz` `.zw1` `.elk` `.ell` `.elr` `.els` `.ela` `.elp` `.elx` `.zx1` `.ema` `.emp` `.prjpcb` `.schdoc` `.schdot` `.schlib` `.pcbdoc` `.pcblib` `.pcbdot` `.intlib` `.libpkg` `.outjob` `.prjpcbstructure` `.harness` | Esquemáticos e placas KiCad, SPICE simulado na visualização com formas de onda, componentes e redes OrCAD/Allegro, macros e listas de peças EPLAN, esquemáticos, placas, bibliotecas e projetos do Altium |
| Robótica e simulação | `.urdf` `.xacro` `.sdf` `.world` `.usd` `.usda` `.usdc` `.usdz` `.bag` `.mcap` `.db3` `.db3.zstd` `.mcap.zstd` | Robôs URDF com controles de juntas, mundos do Gazebo com sensores, luzes e atores que caminham, cenas USD do Isaac Sim com física, reprodução sincronizada de logs ROS |
| Simulação e dinâmica | `.mjcf` `.xml` `.slx` `.mdl` `.adm` `.rdyn` `.ttt` `.ttm` `.wbt` `.proto` | Modelos MuJoCo com controles de juntas, diagramas de blocos do Simulink, cenas do Adams, CoppeliaSim e Webots, esquemas Protocol Buffers, árvores XML |
| Motores de jogos | `.unity` `.prefab` `.asset` `.mat` `.anim` `.controller` `.meta` `.unitypackage` `.uasset` `.umap` `.uproject` `.uplugin` | Hierarquia, inspetor, layout 3D e animações do Unity; resumo de pacotes, miniaturas e atores do Unreal |
| Dados e IA | `.pt` `.pth` `.ckpt` `.chkpt` `.pt2` `.ptl` `.safetensors` `.onnx` `.tflite` `.gguf` `.keras` `.h5` `.hdf5` `.npy` `.npz` `.pcd` `.las` `.laz` `.vox` `.geojson` `.topojson` `.kml` `.kmz` `.gpx` `.shp` `.dbf` `.gpkg` `.qgs` `.qgz` | Grafos de operadores de modelos de IA e inspetor de tensores sem executar código; arrays e mapas de profundidade, nuvens de pontos, voxels, mapas SIG com atributos |
| Química | `.pdb` `.pdbqt` `.mol2` `.mol` `.sdf` `.smi` `.smiles` | Proteínas e moléculas em 3D (bolas e varetas, cartoon …), desenhos de estrutura 2D, poses de docking, tabelas de átomos/resíduos/ligações, fórmula e massa molecular |
| Imagens médicas | `.dcm` `.nii` `.nii.gz` `.nrrd` `.nhdr` `.mha` `.mhd` | Séries DICOM e volumes NIfTI, NRRD e MetaImage em três planos ortogonais e em 3D, janela/nível, medições, tabela de tags DICOM |
| Impressão 3D e CNC | `.gcode` `.g` `.gco` `.bgcode` `.gcode.3mf` `.nc` `.ngc` `.mpt` `.mpf` `.spf` `.tap` `.cnc` | Trajetórias de G-code por camada com cores por tipo, velocidade ou ferramenta e uma simulação com reprodução ligada ao código; placas de 3MF fatiados; projetos de fatiador; programas CNC (Fanuc/ISO, LinuxCNC, Sinumerik) com ferramentas, ciclos e tempo de usinagem |
| Inspetor genérico | Todos os formatos acima · arquivos ilegíveis | Identificação do formato, tamanho, entropia, dump hexadecimal, strings |
| **Painel File Preview** | Todos os formatos acima | Um painel na barra lateral direita para arquivos grandes e arquivos fora de um espaço de trabalho ([Arquivos grandes](#arquivos-grandes)) |

**Em todas as visualizações**: o tema escuro ou claro acompanha o Orca em tempo real, interface em coreano ou inglês, zoom com
Ctrl+roda do mouse, gesto de pinça ou botões, ajuste à largura em celulares, atualização automática quando o arquivo muda e uma
mensagem clara para arquivos danificados.

**Formatos de texto abrem direto na visualização.** O Orca trata como texto os arquivos URDF, xacro, KiCad, Altium, draw.io, DXF ASCII,
STEP/IGES/BREP, OBJ e os demais formatos 3D em texto, arquivos de moléculas (PDB, MOL2, SMILES …), modelos MuJoCo, Webots e Adams,
cabeçalhos NRRD e MetaImage, além de arquivos `.doc` salvos como RTF/HTML e `.xls` em XML. O plugin registra
editores de texto para eles, então abrem na visualização por padrão. A exceção são os formatos que o próprio Orca abre ([Limitações](#limitações)).

**G-code e programas CNC** também são texto e abrem direto na visualização; o visualizador os distingue do OBJ e dos outros formatos 3D de texto pelo conteúdo.

### Detalhes por formato

<details><summary><b>Documentos</b> — Word · PowerPoint · Excel · Hangul · PDF · web · tabelas · texto</summary>

| Formato | Extensões | Mecanismo · o que é exibido |
| --- | --- | --- |
| Word | `.docx` `.doc` | docx-preview · analisador OLE/CFB próprio (detecta arquivos `.doc` salvos como RTF, HTML ou DOCX) |
| PowerPoint | `.pptx` `.ppt` | Renderizador OOXML próprio · analisador de registros PPT próprio |
| Excel | `.xlsx` `.xlsm` `.xls` `.ods` | SheetJS CE (Web Worker, cálculo alternativo de fórmulas, rolagem virtual) |
| Hangul | `.hwp` `.hwpx` | HWP 5 e HWPX (OWPML), com o layout de linhas que o Hangul salvou. Para documentos protegidos para distribuição ou com senha e arquivos HWP 3, é exibida uma mensagem clara |
| PDF | `.pdf` | pdf.js (renderização sob demanda, CMaps coreanos, solicitação de senha) |
| Web | `.html` `.htm` `.xhtml` | DOMPurify + iframe em sandbox (os scripts nunca são executados) |
| Tabelas | `.csv` `.tsv` | Analisador RFC 4180 próprio (detecção de codificação e delimitador, ordenação, filtro) |
| Texto | `.txt` `.log` | Detecção de codificação (UTF-8/16, EUC-KR e outras), números de linha, quebra de linha |

</details>

<details><summary><b>Imagens e gráficos</b> — imagens · Photoshop · Illustrator · GIMP · texturas · fotos · RAW</summary>

| Formato | Extensões | Mecanismo · o que é exibido |
| --- | --- | --- |
| Imagens | `.gif` `.bmp` `.svg` | Decodificador do navegador (scripts SVG bloqueados, escolha do plano de fundo) |
| Photoshop · Illustrator | `.psd` `.psb` `.ai` | ag-psd + composição própria: imagem composta, árvore de camadas (grupos, máscaras, recorte, modos de mesclagem; alternar a visibilidade recompõe), conteúdo das camadas de texto, modo de cor (RGB, CMYK, Lab, tons de cinza, indexado), profundidade, resolução, nome ICC. AI: arquivos compatíveis com PDF desenham suas pranchetas com pdf.js, o AI PostScript mostra a prévia incorporada, XMP (fontes, amostras). Um AI que o Orca entrega como texto mostra o que sobreviveu e oferece reabrir o arquivo original |
| GIMP · OpenRaster | `.xcf` `.xcf.gz` `.xcf.bz2` `.xcf.xz` `.ora` `.gbr` `.gih` `.pat` `.vbr` `.ggr` `.gpl` | Leitor XCF próprio (todas as versões, RLE/zlib, 8–32 bits e ponto flutuante, indexado, tons de cinza): composição de camadas (modos de camada do GIMP, máscaras, grupos), árvore de camadas com visibilidade, informações. XCF comprimido (descompressão gzip/bzip2/xz própria), pilhas de camadas ORA. Pincéis (GBR, GIH, VBR), padrões (PAT), gradientes (GGR) e paletas (GPL) desenhados, com tabelas |
| Texturas · fotos · RAW | `.dds` `.heic` `.heif` `.dng` | DDS: BC1–BC7 (BC6H HDR com mapeamento de tons), formatos sem compressão e de ponto flutuante, mipmaps, cubemaps, arrays, volumes, visões por canal. HEIC/HEIF: decodificador do navegador ou libheif (WebAssembly, LGPL, arquivo separado substituível): grades, rotação, alfa, imagens auxiliares, mapas de profundidade, EXIF. DNG: prévia incorporada e revelação RAW (sem compressão, JPEG sem perdas, deflate; linearização, balanço de branco, matriz de cor, demosaico), EXIF |

</details>

<details><summary><b>Diagramas</b> — draw.io · Visio</summary>

| Formato | Extensões | Mecanismo · o que é exibido |
| --- | --- | --- |
| Diagramas | `.drawio` `.dio` `.vsdx` `.vsdm` `.vstx` `.vssx` | Renderizador SVG próprio: draw.io (arquivos compactados e com várias páginas, formas integradas, conectores, estilos, rótulos HTML higienizados com DOMPurify), Visio (herança de mestres e folhas de estilo, todas as linhas Geometry, grupos, conectores, formatação de texto, padrões de preenchimento, gradientes, temas, imagens EMF/WMF, páginas de plano de fundo). Seletor de páginas, deslocamento, zoom e ajuste à tela, área de desenho escura, links |

</details>

<details><summary><b>3D e CAD</b> — modelos 3D · STEP/IGES · DXF/DWF · DWG · SolidCraft · SolidWorks</summary>

| Formato | Extensões | Mecanismo · o que é exibido |
| --- | --- | --- |
| Modelos 3D | `.stl` `.obj` `.ply` `.glb` `.gltf` `.3mf` `.off` `.fbx` `.dae` | three.js (WebGL, rotação, zoom, deslocamento, toque, Draco e meshopt, análise em um Web Worker). Arquivos `.mtl` e texturas de OBJ, `.bin` externos e imagens de glTF e texturas de DAE/FBX/3MF são lidos dos arquivos complementares (📁 ou arrastar e soltar) |
| CAD (B-rep) | `.step` `.stp` `.stpz` `.iges` `.igs` `.brep` | OpenCascade (occt-import-js, WebAssembly, Web Worker): montagens, lista de peças, cores, qualidade de tesselação ajustável. `.stpz` é STEP compactado com gzip |
| Desenhos CAD 2D | `.dxf` `.dwf` `.dwfx` | Renderizador Canvas 2D próprio: DXF (ASCII e binário, R12–2018+, blocos, cotas, hachuras, MTEXT, texto em coreano), DWF (fluxos W2D, folhas, miniatura como alternativa), DWFx (páginas XPS, fontes incorporadas). Lista de camadas, seletor de modelo/layout (viewports)/folha, fundo claro ou escuro, barra de informações. Referências externas (xrefs) do DXF e entidades IMAGE são lidas dos arquivos complementares (camadas de xref aparecem como `XREF\|camada`) |
| Desenhos do AutoCAD (plugin separado) | `.dwg` `.dwt` | **File Preview DWG**: [repositório separado](https://github.com/hangams84/orca-file-preview-dwg), GPL-3.0-or-later, instalado à parte (URL do Git `https://github.com/hangams84/orca-file-preview-dwg.git`, código-fonte em [dwg-plugin/](dwg-plugin/README.md)). LibreDWG (WebAssembly, Web Worker) + Canvas: modelo e layouts, camadas, blocos, texto em coreano, cotas, hachuras |
| Projetos do SolidCraft | `.sc` `.solidcraft` | Leitor próprio: histórico de recursos, esboços (SVG) e parâmetros de pacotes `.sc` (ZIP) e projetos JSON; o modelo 3D das malhas de exibição salvas, ou malhado aqui a partir da B-rep exata (planos, cilindros, cones, esferas, toros, NURBS) com as cores dos corpos. Um projeto salvo sem modelo mostra o histórico e informa que o SolidCraft o recalcula |
| SolidWorks | `.sldprt` `.sldasm` `.slddrw` `.slddrt` `.prtdot` `.asmdot` `.drwdot` | Leitor de contêiner próprio (OLE/CFB até 2014, formato de 2015 em diante): imagens de visualização salvas, malha de exibição da peça em 3D, **montagem 3D** (posições salvas + malhas ou, se não houver, arquivos de peça fornecidos com 📁), propriedades, configurações, arquivos referenciados, nomes de recursos, histórico de salvamento |

</details>

<details><summary><b>Eletrônica</b> — SPICE · OrCAD · Allegro · KiCad · EPLAN · Altium</summary>

| Formato | Extensões | Mecanismo · o que é exibido |
| --- | --- | --- |
| Circuitos SPICE · OrCAD PSpice | `.cir` `.sp` `.spi` `.spice` `.ckt` `.net` `.lib` `.out` | Leitor de netlists próprio + ngspice 46 (WebAssembly, modo de compatibilidade PSpice) simulando dentro da visualização: formas de onda transitórias, AC (dB/fase), DC e de ponto de operação, varreduras `.STEP PARAM/TEMP`, scripts `.control` do ngspice, bibliotecas incluídas via 📁 ou arrastar. Tabelas de componentes, nós, modelos e subcircuitos, código-fonte destacado. Também bibliotecas de modelos (`.lib`) e saídas do PSpice (`.out`); arquivos de outras ferramentas com essas extensões aparecem como texto |
| OrCAD Capture · Allegro PCB | `.opj` `.dsn` `.olb` `.brd` | Leitores próprios: árvore e configurações do projeto (`.opj`); projetos e bibliotecas do Capture (`.dsn` `.olb`, CFB): esquemas, páginas, componentes posicionados, encapsulamentos (footprint, pinos), símbolos, strings; placas Allegro / OrCAD PCB (`.brd`, 16.x–19.0): versão, unidades, mapa de posicionamento dos componentes, redes, footprints, padstacks. Fios do esquema, contorno da placa e roteamento não são desenhados. Arquivos Specctra `.dsn` e Eagle `.brd` são identificados como tal |
| KiCad | `.kicad_sch` `.kicad_pcb` `.kicad_mod` `.kicad_sym` `.kicad_pro` `.kicad_wks` | Analisador de S-expressions e renderizador SVG próprios (KiCad 6–10, fonte de traços newstroke do KiCad): esquemáticos, placas (mostrar/ocultar camadas, inverter frente/verso), footprints, bibliotecas de símbolos, resumo do projeto, dicas de ferramenta com informações de pads, pinos e redes. Com a pasta do projeto: navegação pelas folhas hierárquicas e folhas de desenho (moldura e carimbo) personalizadas |
| EPLAN Electric P8 | `.edz` `.zw1` `.elk` `.ell` `.elr` `.els` `.ela` `.elp` `.elx` `.zx1` `.ema` `.emp` | Leitor 7z (LZMA/LZMA2) e ZIP próprio: dados de peças EDZ, imagens e documentos PDF, **gráficos de macros** (PXF: linhas, arcos, curvas, textos, por variante), backups de projeto com propriedades, descrições de páginas, **lista de peças**, imagens e árvore de conteúdo, arquivos de link + pasta do projeto 📁 (`.edb`) |
| Altium Designer: esquemáticos | `.schdoc` `.schdot` `.schlib` | Leitor de registros próprio (formatos de salvamento binário e ASCII) + renderizador SVG: folha com moldura e carimbo, fios, barramentos, rótulos de rede, portas de alimentação, portas, símbolos de folha, componentes em cada parte e modo de exibição, pinos, parâmetros, notas e imagens incorporadas. Clique em um componente para abrir o inspetor; tabelas de componentes (BOM) e redes. Bibliotecas: lista de símbolos, troca de parte e modo de exibição, tabela de pinos. Com a pasta do projeto, os símbolos de folha abrem suas subfolhas |
| Altium Designer: placas · bibliotecas | `.pcbdoc` `.pcblib` `.pcbdot` `.intlib` | Leitor próprio: placa 2D com lista de camadas e chaves, inversão frente/verso — trilhas, arcos, pads (redondos, retangulares, octogonais, arredondados, rasgos), vias, preenchimentos, polígonos despejados, textos, contorno da placa e recortes. Clique em um componente, pad ou trilha para ver detalhes e destacar a rede; tabelas de componentes e redes. Bibliotecas de footprints com tabela de pads. Bibliotecas integradas: símbolos, parâmetros e footprints vinculados |
| Altium Designer: projetos | `.prjpcb` `.libpkg` `.outjob` `.prjpcbstructure` `.harness` | Visão geral do projeto: documentos por tipo, parâmetros, variantes, grupos de saída, hierarquia (de `.PrjPcbStructure` ou das folhas); com 📁 os documentos abrem na visualização. Trabalhos de saída, caches de estrutura e definições de chicotes como tabelas |

</details>

<details><summary><b>Robótica e simulação</b> — URDF/xacro · Gazebo SDFormat · OpenUSD · logs ROS</summary>

| Formato | Extensões | Mecanismo · o que é exibido |
| --- | --- | --- |
| Modelos de robôs (ROS) | `.urdf` `.xacro` | Leitor XML e processador xacro próprios (regras do ROS 2 xacro 2.x, avaliador de expressões seguro sem eval) + three.js: árvore cinemática, formas primitivas, origens e materiais, os seis tipos de junta, limites, mimic, controles deslizantes das juntas, exibição de visual/colisão/sistemas de coordenadas/eixos das juntas. Também abre `.urdf.xacro`. Malhas e arquivos de `xacro:include` são lidos dos arquivos complementares |
| Mundos e modelos do Gazebo (SDFormat) | `.sdf` `.world` | Leitor próprio de SDFormat 1.4–1.11 + a cena de robôs (three.js): mundos com vários modelos, `<include>` (inclusive merge), modelos aninhados, referenciais, `relative_to` e `placement_frame`, primitivas (inclusive cone), malhas, polilinhas, mapas de altura e estradas, materiais (fluxos PBR metálico e especular, materiais Gazebo/*), os nove tipos de junta (inclusive ball, universal, screw, gearbox). **Sensores** desenhados por tipo (troncos de visão de câmeras comuns, de profundidade, RGB-D, térmicas, de segmentação e lógicas, leques de lidar com suas camadas verticais, cone de sonar, marcadores de IMU, GNSS, altímetro, magnetômetro, força-torque e contato) com uma tabela de sensores (tipo, taxa, tópico, ruído, link); **luzes** (raios direcionais, cones de spot, alcance de luzes pontuais) com uma tabela de luzes; configurações do mundo (perfis de física, gravidade, campo magnético, atmosfera, vento, cena, origem geodésica, a câmera da GUI como vista inicial); **atores** percorrendo suas trajetórias programadas (reproduzir, controle de tempo); populações (grade, aleatória, uniforme, linear; 1.000 clones continuam responsivos); poses salvas em `<state>`; exibição de inércia (centro de massa + caixa equivalente); árvore de parâmetros de plugins; detecção de Gazebo Classic ou Gazebo Sim; uma árvore de conteúdo pesquisável ligada à seleção 3D; uma contagem dos elementos não desenhados. Arquivos SD de química abrem pelo [menu de área](#menu-de-área); `.sdf` binário, como informações do arquivo |
| OpenUSD (Isaac Sim) | `.usd` `.usda` `.usdc` `.usdz` | Carregador USD do three.js (inclusive USDC binário) + analisador USDA e composição de cena próprios (subcamadas, referências, payloads, variantes): visão 3D (upAxis, metersPerUnit), árvore de prims com busca, física (articulações, corpos rígidos, colisores, limites e acionamentos de juntas, PhysX), metadados da cena; camadas e texturas externas pelo 📁 |
| Logs ROS (rosbag) | `.bag` `.mcap` `.db3` `.db3.zstd` `.mcap.zstd` | Leitores próprios: bag do ROS 1 (sem compressão, blocos bz2 e lz4), MCAP (blocos lz4 e zstd; mensagens ros1, CDR, JSON e Protobuf), SQLite rosbag2 do ROS 2 (bags anteriores ao Iron sem definições salvas são decodificados com definições de mensagens embutidas). Painéis por tipo de mensagem: gráficos de séries temporais de campos numéricos, reprodução de imagens, imagens comprimidas e profundidade (H.264 via WebCodecs), LaserScan, PointCloud2 em 3D, trajetórias de caminho e odometria, mapas OccupancyGrid, árvore tf, tabelas de logs e mensagens. **Reprodução sincronizada** em uma única linha do tempo (reproduzir, passo a passo, velocidade, busca; clicar em um gráfico ou linha de tabela leva até lá). O painel File Preview lê por intervalos e abre bags de vários GB. As definições de mensagens são lidas no formato `.msg` e como IDL do ROS 2; `.db3.zstd` e `.mcap.zstd` comprimidos inteiros com zstd são descomprimidos em memória (até 2 GiB). Bags de vários GB: a [extensão Large File](https://github.com/hangams84/orca-file-preview-largefile-extention) grava um MCAP resumido com menos de 45 MB (visão geral de toda a duração, janela de tempo, seleção de tópicos, pastas rosbag2 divididas mescladas) que abre nesta visualização |

</details>

<details><summary><b>Simulação e dinâmica</b> — MuJoCo · Simulink · Adams · RecurDyn · CoppeliaSim · Webots · Protocol Buffers · XML</summary>

| Formato | Extensões | Mecanismo · o que é exibido |
| --- | --- | --- |
| MuJoCo (MJCF) | `.mjcf` `.xml` | Leitor MJCF próprio + a cena de robôs (three.js): árvore de corpos, padrões e classes (`<default>`), todos os tipos de geom, `<include>`, malhas e texturas pelo 📁, controles de juntas, keyframes, tabelas de atuadores, sensores, tendões, restrições de igualdade e contatos. Nada é simulado |
| MATLAB Simulink | `.slx` `.mdl` | Leitor próprio (pacotes SLX, MDL em texto): diagramas de blocos em SVG, navegação por subsistemas com trilha de navegação, inspetor de blocos (parâmetros), configurações do solver, miniatura. Gráficos Stateflow são listados, não desenhados. Nada do modelo é executado |
| Adams | `.adm` | Leitor próprio de datasets do Adams/Solver: peças, marcadores, juntas, movimentos e forças, formas GRAPHICS em 3D, controles de juntas e tabelas. Expressões (`FUNCTION=`) não são avaliadas. Binários do Adams View (`.bin` no painel File Preview) mostram só informações do arquivo |
| RecurDyn | `.rdyn` | Só informações do arquivo (contêiner, textos de versão, imagens incorporadas): o layout não é publicado |
| CoppeliaSim | `.ttt` `.ttm` | Leitor próprio: dados do cabeçalho, árvore de objetos, miniatura, malhas das formas quando é possível recuperá-las. As juntas aparecem como referenciais fixos |
| Webots | `.wbt` `.proto` | Leitor próprio + a cena de robôs: árvore da cena, juntas com limites, dispositivos (câmeras, lidars, sensores), DEF/USE, PROTOs locais expandidos pelo 📁, PROTOs ausentes ou da web como caixas rotuladas no lugar. O código de template PROTO não é executado |
| Protocol Buffers · XML | `.proto` `.xml` | Árvore do esquema Protocol Buffers (pacote, mensagens, campos, oneofs, enums, serviços); árvore genérica de elementos XML com busca. Outros formatos com o mesmo sufixo: [menu de área](#menu-de-área) |

</details>

<details><summary><b>Motores de jogos</b> — Unity · Unreal Engine</summary>

| Formato | Extensões | Mecanismo · o que é exibido |
| --- | --- | --- |
| Unity | `.unity` `.prefab` `.asset` `.mat` `.anim` `.controller` `.meta` `.unitypackage` | Leitor próprio de Unity YAML: hierarquia com inspetor, disposição 3D dos transforms (primitivas embutidas, cores dos materiais, instâncias de prefab), materiais, curvas de animação, diagrama da máquina de estados, configurações de importação do `.meta`, cabeçalho/tipos/objetos de SerializedFile binários, árvore de arquivos do pacote com imagens de prévia e assets contidos que abrem no lugar; malhas reais de arquivos de modelo FBX, OBJ, DAE e glTF (📁 ou dentro do pacote; submalha escolhida pelo fileID do `.meta`) |
| Unreal Engine | `.uasset` `.umap` `.uproject` `.uplugin` | Leitor próprio de pacotes (arquivos salvos pelo editor do UE4 e do UE5): resumo do pacote, miniaturas, tabelas de nomes/importações/exportações, atores de um nível, referências flexíveis, registro de assets; descritores de projeto e de plugin (módulos, plugins). Pacotes cozidos e IoStore são apenas indicados |

</details>

<details><summary><b>Dados e IA</b> — modelos de IA · NumPy · nuvens de pontos · voxels · mapas/SIG</summary>

| Formato | Extensões | Mecanismo · o que é exibido |
| --- | --- | --- |
| Modelos de IA (PyTorch) | `.pt` `.pth` `.ckpt` `.chkpt` `.pt2` `.ptl` `.safetensors` | Interpretador pickle próprio que **nunca executa código**: state_dict, módulos salvos por inteiro, TorchScript, torch.export, checkpoints do Lightning, pickles no formato antigo e safetensors. Sete visualizações (**grafo de operadores**, árvore de módulos, tabela de camadas, mapa de parâmetros, diagrama de arquitetura inferido, **inspetor de tensores**, informações do checkpoint) e exportação para SVG/PNG/JSON/Markdown. O painel File Preview lê por intervalos de bytes, então abre arquivos de vários GB e também arquivos bin e pkl reconhecidos pelo conteúdo |
| Modelos de IA (ONNX, TFLite, GGUF, Keras, NumPy) | `.onnx` `.tflite` `.gguf` `.keras` `.h5` `.hdf5` `.npy` `.npz` | As mesmas visualizações: grafos de operadores de ONNX, TFLite e Keras, metadados GGUF e valores de tensores quantizados (Q4_K e outros), arrays HDF5 e NumPy. Dados externos do ONNX pela pasta 📁 |
| Visões de dados NumPy | `.npy` `.npz` | Mapas de profundidade e matrizes 2D como imagem com mapa de cores (faixa de valores, 0/NaN como inválidos, valor sob o ponteiro); imagens RGB(A); nuvens de pontos N×3+; voxels D×H×W com controle de corte e fatias (ao lado das visões de tensores) |
| Nuvens de pontos | `.pcd` `.las` `.laz` (e `.ply` só com pontos) | Leitores próprios de PCD (ascii, binary, binary_compressed) e LAS 1.0–1.4 + laz-perf (WebAssembly): cor por RGB, elevação, intensidade, classe ASPRS, número de retorno, tempo GPS ou campos extras; tamanho do ponto; cabeçalho, VLRs, sistema de coordenadas e estatísticas por campo; nuvens grandes subamostradas de modo uniforme |
| Voxels | `.vox` | MagicaVoxel: malhas de voxels só com as faces visíveis; paleta, posicionamentos da cena, materiais e camadas |
| Dados de mapas / SIG | `.geojson` `.topojson` `.kml` `.kmz` `.gpx` `.shp` `.dbf` `.gpkg` `.qgs` `.qgz` | Leitores próprios + proj4 (sistemas de coordenadas) + sql.js (GeoPackage): mapa vetorial por camada (mover/ampliar, grade de coordenadas, escala), janela de atributos ao clicar, tabela de atributos ordenável e filtrável, perfil de elevação do GPX, sistemas coreanos (EPSG:5186 …), atributos CP949, camadas e estilos de projetos QGIS. Arquivos auxiliares de shapefile e dados do QGIS pelo 📁. Sem mapa de fundo (sem rede) |

</details>

<details><summary><b>Química</b> — PDB/PDBQT · MOL2 · MDL molfile/SD · SMILES</summary>

| Formato | Extensões | Mecanismo · o que é exibido |
| --- | --- | --- |
| PDB · PDBQT | `.pdb` `.pdbqt` | Leitor próprio: modelos, cadeias, estrutura secundária HELIX/SHEET, ligações a partir de registros CONECT ou das distâncias entre átomos, fatores B. PDBQT: cargas parciais, tipos de átomo do AutoDock, árvore de torções, poses do Vina com sua afinidade de ligação. Arquivos `.pdb` binários de símbolos de depuração da Microsoft mostram informações do arquivo |
| MOL2 | `.mol2` | Tripos MOL2 com várias moléculas: tipos de átomo, cargas parciais, ordens de ligação, resíduos |
| MDL molfile · arquivo SD | `.mol` `.sdf` | Molfiles V2000 e V3000, arquivos SD com itens de dados (tabela de registros). O `.sdf` é distinguido do Gazebo SDFormat pelo [menu de área](#menu-de-área) |
| SMILES | `.smi` `.smiles` | Analisador SMILES próprio com layout de estrutura 2D (coordenadas geradas) |

**Visualizações**: 3D (bolas e varetas, varetas, preenchimento espacial, arame, cartoon; cor por elemento, cadeia, resíduo, estrutura
secundária, fator B, carga ou ramo de torção; passe o ponteiro ou clique em um átomo para ver os detalhes; medição de distâncias),
estrutura 2D em SVG, tabelas ordenáveis (registros/poses, átomos, resíduos, cadeias, ligações, propriedades), informações (fórmula de
Hill, massa molecular, contagens, carga).

</details>

<details><summary><b>Imagens médicas</b> — DICOM · NIfTI · NRRD · MetaImage</summary>

| Formato | Extensões | Mecanismo · o que é exibido |
| --- | --- | --- |
| DICOM | `.dcm` | Leitor próprio: VR explícita e implícita, big endian, deflated, sequências, tags privadas, conjuntos de caracteres (inclusive coreano), objetos multiframe e enhanced. Sintaxes de transferência decodificadas: sem compressão (LE, BE), deflated, RLE sem perdas, JPEG baseline, JPEG sem perdas (JPEG 2000, JPEG-LS, HTJ2K e MPEG mostram o cabeçalho e uma mensagem). Séries montadas a partir da pasta 📁 na ordem da posição das fatias (seletor de série), árvore DICOMDIR. O painel File Preview também abre `DICOMDIR` e arquivos DICOM sem extensão |
| NIfTI · ANALYZE | `.nii` `.nii.gz` | NIfTI-1/2, todos os tipos de dados, orientação sform/qform, 4D/5D. O painel File Preview também abre pares `.hdr`/`.img` (NIfTI, ANALYZE 7.5) |
| NRRD | `.nrrd` `.nhdr` | Dados anexados e separados (`.nhdr` + seu arquivo de dados pelo 📁); codificações raw, gzip, bzip2, ascii e hex |
| MetaImage | `.mha` `.mhd` | `.mha` em arquivo único; `.mhd` + seu arquivo de dados `.raw`/`.zraw` (pelo 📁) |

**Visualizações**: três planos ortogonais, um único plano ou 2×2 com 3D (fatias ou uma MIP giratória); cursor em cruz sincronizado;
janela/nível com predefinições (do arquivo, TC de crânio, abdome, pulmão, osso, mediastino, automático, completo); mapas de cores; zoom e
deslocamento; valor sob o ponteiro com LPS/RAS em mm; letras de orientação; controle de tempo; medição de distâncias; informações
(dimensões, espaçamento, orientação, histograma); uma tabela de tags pesquisável (dicionário de 2.434 tags). As amostras são phantoms
sintéticos; nenhum dado de paciente.

</details>

<details><summary><b>Impressão 3D e CNC</b> — G-code · G-code binário · 3MF fatiado · programas CNC</summary>

| Formato | Extensões | Motor · o que você vê |
| --- | --- | --- |
| G-code (impressoras 3D) | `.gcode` `.g` `.gco` | Interpretador próprio: G0/G1, arcos G2/G3 (I/J e R), posições e extrusão absolutas e relativas (G90/G91, M82/M83, G92), polegadas/mm, retração por firmware (G10/G11), trocas de ferramenta. Camadas pelos comentários do fatiador ou por Z; tipos de linha pelos comentários do fatiador (estilos PrusaSlicer, Cura, Simplify3D e Bambu Studio/OrcaSlicer). Cores por tipo, velocidade, altura de camada, largura, extrusora, ventoinha, temperatura ou camada; mostrar/ocultar deslocamentos; controles de faixa de camadas; simulação com reprodução e barra de progresso ligada nos dois sentidos à listagem do código (clique numa linha ou na trajetória); miniaturas embutidas (PNG, JPG, QOI), configurações do fatiador e estatísticas |
| G-code binário | `.bgcode` | Leitor próprio do formato de G-code binário: descompressão heatshrink e MeatPack, verificação CRC, metadados e miniaturas; desenhado como o G-code |
| 3MF fatiado | `.gcode.3mf` | O G-code de cada placa (`Metadata/plate_N.gcode`) com seletor de placa, imagens das placas e cores de filamento das informações de fatiamento |
| Programas CNC | `.nc` `.ngc` `.mpt` `.mpf` `.spf` `.tap` `.cnc` | Interpretador próprio com detecção de dialeto: Fanuc/ISO (números O, subprogramas M98/M99, variáveis de macro com IF/GOTO/WHILE, ciclos fixos G73/G81–G89 expandidos, programas de torno), LinuxCNC (sub-rotinas e laços o-word, parâmetros numerados e nomeados, expressões), Sinumerik (parâmetros R, variáveis DEF, IF/FOR/WHILE/REPEAT, arcos CR=, frames TRANS/ROT, CYCLE81–89 expandidos, outros ciclos como marcadores). Avanços rápidos e cortes com cores próprias, arcos em G17/G18/G19, deslocamentos de origem, polegadas/mm, lista de ferramentas com uma cor por ferramenta, extensão da usinagem, tempo de ciclo, listagem do código destacada, barra de progresso e um aviso para cada palavra que não é desenhada. Um arquivo `.nc` com dados NetCDF mostra suas dimensões, variáveis e atributos |

**Projetos de fatiador** (`.3mf` do Bambu Studio, OrcaSlicer e PrusaSlicer; a linha de 3D e CAD): placas com a mesa (seletor de placa, todas as placas), objetos com suas peças, modificadores, peças negativas e bloqueadores de suporte, atribuição de extrusora e cores pintadas (o filamento dominante de cada triângulo), filamentos, um resumo das configurações de impressão e miniaturas das placas. Arquivos 3MF Production Extension (componentes em `3D/Objects/*.model`) são montados. `.mpt` não tem um dono documentado: é lido como um programa de G-code ISO e o dialeto vem do conteúdo. Os tempos de ciclo CNC supõem um avanço rápido de 5.000 mm/min.

</details>

### Menu de área

Quando várias áreas usam o mesmo sufixo, a visualização abre a área sugerida pelo conteúdo e oferece as outras no seletor **Field**
(Área) da barra de ferramentas. A escolha é lembrada para cada arquivo.

- `.sdf`: Robótica · Gazebo SDFormat / Química · arquivo SD MDL
- `.xml`: MuJoCo MJCF / URDF / Gazebo SDFormat / árvore XML
- `.proto`: Webots PROTO / esquema Protocol Buffers
- `.mdl`: modelo Simulink / outro (um modelo do Source engine e semelhantes: informações do arquivo)
- `.bin` (painel File Preview): pesos de modelos de IA / binário do Adams View

## Arquivos grandes

O Orca entrega ao editor de um plugin **no máximo 50 MB** de um arquivo (exceto imagens e PDFs; um plugin não pode mudar isso, veja
[stablyai/orca#46775](https://github.com/stablyai/orca/issues/46775)). Abra arquivos maiores no painel File Preview ou com a extensão
Large File, que é separada.

| Onde | Tamanho | Como |
| --- | --- | --- |
| Aba de editor do Orca | até 50 MB | o arquivo é aberto como está |
| **Painel File Preview** (barra lateral direita) | até 1 GB · qualquer tamanho nos formatos lidos por intervalos (bags ROS, modelos de IA) | os mesmos renderizadores; só os intervalos de bytes necessários são lidos |
| [Extensão Large File](https://github.com/hangams84/orca-file-preview-largefile-extention) (plugin separado) | vários GB | grava uma prévia de no máximo 45 MB (MCAP resumido, 3D simplificado …) e a abre |

G-code e programas CNC abrem em qualquer tamanho no painel File Preview: o arquivo é lido em faixas, movimentos curtos consecutivos são unidos e a listagem do código mantém as primeiras 50.000 e as últimas 20.000 linhas.

Arquivos STEP também podem ser compactados com gzip e abertos como `.stpz` (o STEP costuma ficar de 5 a 8 vezes menor): `gzip -c model.step > model.stpz`.

### Painel File Preview

Abra o painel **File Preview** na barra lateral direita e use "Open file…", "Open folder…" ou arrastar e soltar: o arquivo é exibido
com os mesmos renderizadores, sem o limite de 50 MB do editor do Orca (valem apenas os limites dos renderizadores, até 1 GB), inclusive
arquivos fora de um espaço de trabalho. Arquivos abertos juntos servem como arquivos complementares. O painel não precisa de permissões extras.

## Arquivos complementares (📁 ou arrastar e soltar)

O Orca entrega ao editor apenas o arquivo que você abriu. Escolha uma pasta com o botão 📁 da barra de ferramentas (segure Shift
para escolher arquivos avulsos) ou solte arquivos sobre a visualização, e o plugin os lê dentro do próprio quadro em sandbox:

| Visualização | O que uma pasta ou os arquivos soltos acrescentam |
| --- | --- |
| Robô (URDF/xacro) | As malhas (STL, DAE com texturas, OBJ com `.mtl`, glTF) substituem os marcadores de posição e a pose das juntas é mantida; `xacro:include` é resolvido (`$(find pkg)`, caminhos relativos, inclusões aninhadas). SDF: modelos de `<include>` (`model://`, caminhos relativos, `model.config`) e imagens de mapas de altura. URIs do Fuel e outros endereços web são listados, nunca baixados |
| 3D | Materiais e texturas de OBJ, `.bin` externos e imagens de glTF, texturas de DAE |
| Desenho CAD (DXF) | Referências externas (xrefs) inseridas como `XREF\|camada`, entidades IMAGE desenhadas |
| KiCad | Navegação pelas subfolhas com designadores de referência por instância, `.kicad_pro` → esquemático e placa, `.kicad_wks` personalizado |
| Altium | `.PrjPcb` → esquemáticos, placas e bibliotecas abrem na visualização; símbolos de folha abrem suas subfolhas; hierarquia a partir de `.PrjPcbStructure` |
| SolidWorks | **Montagem 3D** a partir das posições salvas (arquivos de 2015 em diante não precisam das peças; os de 2014 usam as peças fornecidas) |
| EPLAN | Macros desenhadas (`.ema` `.emp`, macros dentro de `.edz`); `.elk` + pasta `.edb` → propriedades do projeto, páginas, lista de peças |
| Imagens médicas | Pasta de série DICOM → um volume empilhado pela posição das fatias, com seletor de série (até 1 GB); os arquivos de dados de `.mhd`, `.nhdr` e `.hdr` (`.raw` `.zraw` `.img` …) |
| Simulação (MuJoCo · Webots) | Arquivos de `<include>` do MJCF, malhas (STL, OBJ) e imagens de textura; arquivos PROTO locais do Webots substituem as caixas no lugar |

## Instalar · atualizar · remover

### No aplicativo Orca (recomendado)

Siga os quatro passos do [Início rápido](#início-rápido) (Orca **1.4.252** ou posterior). Guia passo a passo com capturas de tela:
[docs/install-guide/pt-BR.md](docs/install-guide/pt-BR.md)

<!-- install-guide-thumbs -->
<a href="docs/install-guide/pt-BR.md"><img src="docs/install-guide/pt-BR/05-from-git-url.png" width="32%" alt="5"><img src="docs/install-guide/pt-BR/08-install.png" width="32%" alt="8"><img src="docs/install-guide/pt-BR/10-enable.png" width="32%" alt="10"></a>

Para `.dwg` e `.dwt`, instale da mesma forma `https://github.com/hangams84/orca-file-preview-dwg.git`.

### Pela linha de comando

```sh
# Instalar a versão mais recente do GitHub (Orca 1.4.252+). O Orca mostra os acessos solicitados e uma impressão digital de aprovação.
orca plugin install https://github.com/hangams84/orca-file-preview
orca plugin install https://github.com/hangams84/orca-file-preview --approve <fingerprint>
# Uma versão específica: https://github.com/hangams84/orca-file-preview#v1.0.2

# Ou a partir de uma pasta local
orca plugin install ./plugin
```

### Executáveis e scripts

Baixe-os em [GitHub Releases](https://github.com/hangams84/orca-file-preview/releases). É preciso um computador com o Orca 1.4.248
ou posterior instalado e aberto pelo menos uma vez; não são necessários privilégios de administrador. Todos os instaladores mostram
as permissões que o Orca solicita e só as aprovam depois da sua confirmação.

| Sistema | Executável | Scripts (pacote zip ou tar.gz) |
| --- | --- | --- |
| Windows 10/11 | `FilePreviewSetup-<versão>.exe` (menu: instalar · atualizar · desinstalar · status) | `installer\windows\install.cmd` |
| macOS | `File-Preview-Setup-<versão>-macos.zip` → *File Preview Setup.app* | `installer/macos/Install File Preview.command` |
| macOS · Linux | `sh file-preview-setup-<versão>.run [install\|update\|uninstall\|status]` | `sh installer/linux/install.sh` (Linux) |

- Os executáveis não são assinados. Se o Windows SmartScreen bloquear algum, escolha *Mais informações* → *Executar assim mesmo*; no
  macOS, use Control-clique → *Abrir* para passar pelo Gatekeeper.
- O Orca 1.4.248–1.4.251 não tem `plugin install`, então os instaladores registram a pasta como plugin de desenvolvimento com
  `plugin dev load`; não exclua essa pasta.
- No Windows 7/8, os instaladores recusam a instalação com uma mensagem clara, pois o Orca exige o Windows 10 ou posterior.

Todas as opções: [installer/README.md](installer/README.md)

### Atualizar e desinstalar

| Instalado com | Atualizar | Desinstalar |
| --- | --- | --- |
| Aplicativo Orca · CLI (encontre a chave com `orca plugin list`) | `orca plugin update <chave>` | `orca plugin uninstall <chave>` |
| Executáveis | menu do `FilePreviewSetup-<versão>.exe` ou `/update` · `file-preview-setup-<versão>.run update` · *File Preview Setup.app* no macOS | o mesmo, com `/uninstall` · `uninstall` |
| Scripts | `installer\windows\update.cmd` · macOS `Update File Preview.command` · `sh installer/linux/update.sh` | `uninstall.cmd` · `Uninstall File Preview.command` · `sh installer/linux/uninstall.sh` |

Uma instalação pela URL do Git passa para a tag de versão mais recente ao ser atualizada. Os executáveis e scripts verificam a versão
mais recente deste repositório no GitHub, baixam o pacote, conferem o SHA-256 e reinstalam após a sua aprovação; a versão anterior é
mantida. `--check` (no Windows, `-Check`) apenas verifica, sem instalar.

## Núcleo em Rust

Os kernels de cálculo pesado do File Preview — descompressão como LZ4, zstd, bzip2 e xz, conversão de texturas e imagens, nuvens de
pontos — rodam em um módulo Rust compilado para WebAssembly, `fpcore.wasm` (código-fonte em `rust/`). O File Preview e a extensão
Large File compartilham o mesmo módulo.

- Cada kernel mantém sua versão em TypeScript como alternativa, e as duas precisam produzir saída idêntica (verificado com `node tools/rust-parity.mjs`).
- Lista de kernels e benchmarks: [docs/rust-core.md](docs/rust-core.md)

## Limitações

- **Limite de 50 MB do editor**: o Orca entrega ao editor de um plugin no máximo 50 MB de um arquivo. Abra arquivos maiores no
  [painel File Preview](#painel-file-preview) ou com a extensão Large File ([Arquivos grandes](#arquivos-grandes)). O próprio plugin aceita até 1 GB.
- **Formatos que abrem primeiro na visualização “Origem”**: o próprio Orca abre `.txt` `.csv` `.tsv` `.html` `.htm`, então a visualização
  “Origem” aparece primeiro. Escolha a visualização com o alternador de modo de exibição no canto superior direito da aba.
- **Texto que não é UTF-8 (EUC-KR …)**: o Orca o entrega decodificado como UTF-8, então os caracteres viram �. Escolha o mesmo arquivo com
  **Open the original file…** na barra de aviso acima da prévia, ou abra-o no [painel File Preview](#painel-file-preview), para vê-lo na própria codificação.
- **Tamanho suportado pelo mecanismo CAD**: arquivos STEP abertos com o OpenCascade chegam, na prática, a cerca de 200 MB.

<details><summary>Mais: codificações, medições de CAD, o que não é desenhado por formato, cobertura de testes</summary>

- **Arquivos de texto que não são UTF-8**: a aba de editor do Orca trata um arquivo sem byte NUL nos primeiros 8 KB como texto e o
  entrega decodificado como UTF-8. Em `.txt` `.csv` `.html` `.dxf` (R12) salvos em EUC-KR (CP949), Shift_JIS etc., os caracteres viram �
  nesse ponto e o plugin não consegue recuperá-los. **Save as UTF-8…** (desktop) grava uma cópia UTF-8 (CSV com o BOM de que o Excel
  precisa, HTML com a declaração charset alterada; não DXF, que precisa manter a página de código). Na linha de comando:
  `iconv -f CP949 -t UTF-8 in.csv > out.csv` · PowerShell 7: `Get-Content in.csv -Encoding 949 | Set-Content out.csv -Encoding utf8BOM`.
- **Tamanho suportado pelo mecanismo CAD**: OpenCascade (WebAssembly de 32 bits, até 4 GB de memória). Medições em montagens sintéticas
  com muitas peças: 61 MB em 1,5 min · 189 MB em 14 min · 343 MB não termina em 30 min · 412 MB fica sem memória.
- **O que não é desenhado**:
  - EPLAN: páginas de esquema (armazenamento binário de objetos próprio do EPLAN, `.eod`/`.eox`) e gráficos das bibliotecas de símbolos.
  - Altium Designer: os formatos não são documentados; os leitores seguem descrições públicas do formato e foram testados com amostras sintéticas geradas por script e 671 arquivos públicos (sem erros). Não são desenhados: corpos 3D e uma vista 3D, contornos de polígonos não despejados e objetos de esquemático de tipos de registro mais novos (contados em uma nota). PCBs em ASCII não são suportados, e as redes são calculadas por folha (sem conectividade através da hierarquia).
  - SolidWorks: a geometria B-rep exata e as vistas de desenho não são redesenhadas; em seu lugar aparecem as imagens salvas. Componentes
    ocultos e suprimidos são listados, mas não desenhados.
  - draw.io: bibliotecas de formas (stencils) não incluídas (`mxgraph.aws4.*` e outras) aparecem como uma caixa tracejada com o nome da forma;
    imagens remotas, como um marcador de posição.
  - Visio: as fórmulas não são avaliadas (são usados os valores salvos). O formato binário `.vsd` não é compatível (é exibida uma mensagem clara).
  - DWF: uma folha com comandos de desenho que o leitor não consegue processar mostra a miniatura salva no pacote e um aviso.
  - DWG (plugin separado): sólidos 3D e regiões (ACIS), conteúdo de imagens raster, objetos OLE e xrefs não são desenhados; são apenas
    listados em uma nota.
  - ROS: codificações XCDR2/PL_CDR, unions, maps e tipos `@mutable` de IDL e bag do ROS 1 v1.2 mostram um aviso no lugar. Os gráficos amostram no máximo 8.000 pontos por tópico.
  - Office: gráficos e SmartArt em PPTX e estilos de célula em planilhas são simplificados; as planilhas mostram as primeiras 20.000
    linhas. Equações, gráficos e objetos OLE em `.hwp` aparecem como caixas rotuladas.
  - Gazebo SDFormat: os ângulos de junta em `<state>` não são aplicados, as animações de esqueleto dos atores não são reproduzidas (os
    atores só percorrem suas trajetórias) e mapas de altura DEM não são lidos. As luzes do arquivo são desenhadas, mas não iluminam a
    vista 3D. Modelos do Fuel e de outras URIs web são listados, nunca baixados.
  - Química: a estrutura secundária vem só dos registros HELIX/SHEET (sem DSSP). O layout 2D de estruturas em gaiola é aproximado.
    Acima de 1,5 milhão de átomos PDB, 50.000 registros SD ou 100.000 linhas SMILES, só a primeira parte é lida, e a visualização avisa.
  - Imagens médicas: volumes oblíquos são mostrados nos planos ortogonais mais próximos. Séries DICOM são limitadas a 1 GB, e arquivos
    `.nii.gz` com mais de 1 GB são recusados. DICOM em JPEG 2000, JPEG-LS, HTJ2K e MPEG mostram só o cabeçalho.
  - Simulação e dinâmica: nenhum modelo é simulado. Gráficos Stateflow do Simulink são só listados, templates PROTO do Webots não são
    executados, e binários do Adams View (`.bin`) e RecurDyn (`.rdyn`) mostram só informações do arquivo. As juntas do CoppeliaSim aparecem
    como referenciais fixos; o layout de `.ttt`/`.ttm` foi obtido por engenharia reversa da biblioteca de código aberto e ainda não foi
    conferido com arquivos salvos pelo CoppeliaSim.
  - Impressão 3D e CNC: compensação de raio da ferramenta (G41/G42), eixos rotativos e ciclos de desbaste de torno (G70–G76, outros ciclos Sinumerik) não são calculados; desenha-se a trajetória programada ou um marcador, com um aviso. Triângulos pintados de um 3MF mostram a cor dominante, não o desenho pintado dentro deles. G-code binário criptografado não é desenhado; programas Heidenhain: só retas e círculos.
- **Cobertura de testes**: os clientes móveis foram testados com o ambiente de testes no navegador (perfis de celular, WebKit, modo de
  mecanismo antigo), não em aparelhos físicos.
  Os leitores de MuJoCo, Simulink, Adams, RecurDyn, CoppeliaSim e Webots foram testados só com amostras sintéticas geradas por scripts,
  ainda não com arquivos salvos por essas ferramentas. As amostras de química e de imagens médicas também são sintéticas (as imagens
  médicas são phantoms, sem dados de pacientes).

</details>

## Compatibilidade (CI)

Orca **1.4.248** ou posterior; a instalação pela URL do Git exige **1.4.252** ou posterior. A CI de compatibilidade instala do zero cada
versão do Orca no Ubuntu, no macOS e no Windows, instala o plugin e o testa. A tabela de resultados (versão do Orca × sistema) é mantida
em um único lugar, o README em coreano: [Compatibilidade com o Orca (CI)](README.md#ci-matrix).

### Testes por sistema operacional

Instalação limpa do Orca real (1.4.258), depois instalação do plugin → validação → testes unitários → montagem de cada arquivo de teste → captura das renderizações.

| Ambiente | Execução | Resultado |
| --- | --- | --- |
| Ubuntu 22.04 / 24.04 / 26.04 | `bash tools/platform-test/run-docker.sh 22.04 24.04 26.04` (Docker no WSL2 ou no Linux, Xvfb) | 9/9 · 9/9 · 9/9 (26.04.1, Orca 1.4.277) |
| macOS 15 (arm64) | workflow `platform-macos` do GitHub Actions (`gh workflow run platform-macos --ref ci/macos-orca`) | 12/12 |
| Windows 11 | `node tools/verify.mjs --round <n>` (aplicativo Orca instalado) | 10/10 |

Evidências: `docs/evidence/platforms/` (summary.md, contact-sheet.png, capturas, logs)

## Desenvolvimento

```sh
npm ci
npm run vendor                 # empacotar as bibliotecas de terceiros em plugin/vendor
node tools/build-rust.mjs      # rust/fpcore → plugin/vendor/fpcore e largefile-plugin/vendor/fpcore (requer rustup)
node tools/rust-parity.mjs     # verificar que os kernels Rust e as alternativas em TypeScript produzem saída idêntica
orca plugin dev load plugin --approve <fingerprint>
npm run typecheck
node tools/harness/run.mjs --only docx,pdf --profiles desktop-dark,mobile-light
node tools/verify.mjs --round <n> && node tools/build-docs.mjs
node tools/check-readmes.mjs   # verificar a barra de idiomas, os links e as tabelas de formatos dos 11 READMEs
```

### Estrutura do repositório

```text
plugin/            o plugin distribuído (orca-plugin.json, editor/, panel/, vendor/)
rust/              o núcleo de cálculo fpcore em Rust (compilado para WebAssembly por tools/build-rust.mjs)
largefile-plugin/  código-fonte da extensão Large File (MIT, plugin separado)
dwg-plugin/        código-fonte do File Preview DWG (GPL-3.0-or-later, plugin separado)
installer/         scripts de instalação para Windows · macOS · Linux
samples/           arquivos de teste e a galeria de exemplos (tools/make-samples.py e outros)
tools/harness/     ambiente de testes no navegador com CSP semelhante à do Orca e host simulado (Playwright)
tools/verify.mjs   executor das rodadas de verificação (tsc, validate, testes unitários, 4 perfis, fuzzing, capturas do app Orca)
docs/              documentação de desenvolvimento e verificação (README.md, index.html, evidence/, release-notes/, rust-core.md)
```

Registros de verificação e capturas de tela: [docs/README.md](docs/README.md) · [docs/index.html](docs/index.html). Alterações:
[CHANGELOG.md](CHANGELOG.md).

## Licença

Este projeto é distribuído sob a licença MIT ([LICENSE](LICENSE)). As bibliotecas incluídas mantêm as próprias licenças:
[plugin/THIRD_PARTY_NOTICES.md](plugin/THIRD_PARTY_NOTICES.md).
O **File Preview DWG**, para `.dwg` e `.dwt`, é um plugin separado sob GPL-3.0-or-later e não faz parte deste plugin MIT.
A extensão Large File é um plugin MIT separado.
