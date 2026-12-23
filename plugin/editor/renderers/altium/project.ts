/** Altium text files: projects (.PrjPcb, and the .LibPkg / .PrjScr kinds with the same INI layout), output
 *  jobs (.OutJob), the project structure cache (.PrjPcbStructure) and harness definitions (.Harness). */

export type Ini = { name: string; entries: [string, string][] }[]

export function parseIni(text: string): Ini {
  const out: Ini = []
  let cur: Ini[number] | null = null
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith(';')) continue
    const m = /^\[(.+)\]$/.exec(line)
    if (m) {
      cur = { name: m[1], entries: [] }
      out.push(cur)
      continue
    }
    const eq = line.indexOf('=')
    if (eq <= 0) continue
    if (!cur) out.push((cur = { name: '', entries: [] }))
    cur.entries.push([line.slice(0, eq).trim(), line.slice(eq + 1)])
  }
  return out
}

export const get = (s: Ini[number] | undefined, k: string): string => {
  const kl = k.toLowerCase()
  return s?.entries.find(([a]) => a.toLowerCase() === kl)?.[1] ?? ''
}

export type DocKind = 'schematic' | 'pcb' | 'library' | 'output' | 'harness' | 'script' | 'other'

export function docKind(path: string): DocKind {
  const ext = (/\.([^.\\/]+)$/.exec(path)?.[1] ?? '').toLowerCase()
  if (ext === 'schdoc') return 'schematic'
  if (ext === 'pcbdoc' || ext === 'campcb' || ext === 'pcbdwf') return 'pcb'
  if (['schlib', 'pcblib', 'intlib', 'dblib', 'svndblib', 'dbllink', 'pcb3dlib', 'lib', 'mdl', 'ckt'].includes(ext)) return 'library'
  if (['outjob', 'cam', 'pdf', 'bomdoc', 'draftsman', 'pcbdwf', 'mbsdoc'].includes(ext)) return 'output'
  if (ext === 'harness') return 'harness'
  if (['pas', 'bas', 'js', 'vbs', 'tcl', 'dfm', 'prjscr'].includes(ext)) return 'script'
  return 'other'
}

export interface Project {
  kind: 'project' | 'library-package' | 'script' | 'other'
  version: string
  hierarchyMode: string
  documents: { path: string; kind: DocKind; annotationStart?: string; generated: boolean }[]
  parameters: [string, string][]
  variants: { name: string; description: string; allowFabrication: string; variations: { designator: string; kind: string; alternate: string }[]; params: { designator: string; name: string; value: string }[] }[]
  outputGroups: { name: string; outputs: { type: string; name: string; document: string; enabled: boolean }[] }[]
  /** All sections, for the settings tab. */
  ini: Ini
}

const pipeProps = (s: string): Map<string, string> => {
  const m = new Map<string, string>()
  for (const part of s.split('|')) {
    const eq = part.indexOf('=')
    if (eq > 0) m.set(part.slice(0, eq).toLowerCase(), part.slice(eq + 1))
  }
  return m
}

export function parseProject(text: string): Project {
  const ini = parseIni(text)
  const design = ini.find((s) => /^design$/i.test(s.name))
  const kind: Project['kind'] = ini.some((s) => /^OutputGroup\d+$/i.test(s.name)) || /PrjPcb|Design/i.test(design?.name ?? '') ? 'project' : 'other'
  const p: Project = { kind, version: get(design, 'Version'), hierarchyMode: get(design, 'HierarchyMode'), documents: [], parameters: [], variants: [], outputGroups: [], ini }
  for (const s of ini) {
    let m: RegExpExecArray | null
    if ((m = /^(Generated)?\s*Document(\d+)$/i.exec(s.name))) {
      const path = get(s, 'DocumentPath')
      if (path) p.documents.push({ path, kind: docKind(path), annotationStart: get(s, 'AnnotationStartValue') || undefined, generated: !!m[1] })
    } else if (/^Parameter\d+$/i.test(s.name)) {
      const n = get(s, 'Name')
      if (n) p.parameters.push([n, get(s, 'Value')])
    } else if (/^ProjectVariant\d+$/i.test(s.name)) {
      const v: Project['variants'][number] = { name: get(s, 'Description') || s.name, description: get(s, 'Description'), allowFabrication: get(s, 'AllowFabrication'), variations: [], params: [] }
      for (const [k, val] of s.entries) {
        if (/^Variation\d+$/i.test(k)) {
          const pp = pipeProps(val)
          const kd = pp.get('kind') ?? ''
          v.variations.push({ designator: pp.get('designator') ?? '', kind: kd === '1' ? 'Not fitted' : kd === '2' ? 'Alternate part' : kd === '0' ? 'Fitted' : kd, alternate: pp.get('alternatepart') ?? '' })
        } else if (/^ParamVariation\d+$/i.test(k)) {
          const pp = pipeProps(val)
          const designator = pp.get('paramdesignator') ?? pp.get('designator') ?? ''
          const des = s.entries.find(([a]) => a.toLowerCase() === k.toLowerCase().replace('paramvariation', 'paramdesignator'))?.[1]
          v.params.push({ designator: des ?? designator, name: pp.get('parametername') ?? '', value: pp.get('variantvalue') ?? '' })
        }
      }
      p.variants.push(v)
    } else if (/^OutputGroup\d+$/i.test(s.name)) {
      const g: Project['outputGroups'][number] = { name: get(s, 'Name') || s.name, outputs: [] }
      for (let i = 1; i < 2000; i++) {
        const type = get(s, `OutputType${i}`)
        if (!type) break
        g.outputs.push({ type, name: get(s, `OutputName${i}`), document: get(s, `OutputDocumentPath${i}`), enabled: get(s, `OutputDefault${i}`) !== '0' })
      }
      p.outputGroups.push(g)
    }
  }
  if (p.documents.some((d) => /\.(schlib|pcblib)$/i.test(d.path)) && !p.documents.some((d) => d.kind === 'schematic' || d.kind === 'pcb')) p.kind = 'library-package'
  if (p.documents.length && p.documents.every((d) => d.kind === 'script')) p.kind = 'script'
  return p
}

/** .PrjPcbStructure: `Record=TopLevelDocument|FileName=…` and `Record=SheetSymbol|SourceDocument=…|FileName=…` lines. */
export function parseStructure(text: string): { top: string[]; links: { parent: string; child: string; designator: string }[] } {
  const top: string[] = []
  const links: { parent: string; child: string; designator: string }[] = []
  for (const line of text.split(/\r?\n/)) {
    if (!line.includes('Record=')) continue
    const p = pipeProps(line)
    const rec = (p.get('record') ?? '').toLowerCase()
    if (rec === 'topleveldocument' && p.get('filename')) top.push(p.get('filename')!)
    else if (rec === 'sheetsymbol') links.push({ parent: p.get('sourcedocument') ?? '', child: p.get('filename') ?? '', designator: p.get('designator') ?? p.get('schdesignator') ?? '' })
  }
  return { top, links }
}

/** .Harness: `HarnessType=Entry1,Entry2` lines. */
export function parseHarness(text: string): { name: string; entries: string[] }[] {
  const out: { name: string; entries: string[] }[] = []
  for (const line of text.split(/\r?\n/)) {
    const eq = line.indexOf('=')
    if (eq <= 0 || line.trim().startsWith('[')) continue
    out.push({ name: line.slice(0, eq).trim(), entries: line.slice(eq + 1).split(',').map((s) => s.trim()).filter(Boolean) })
  }
  return out
}

/** The kind of an Altium text file from its content. */
export function textKind(text: string): 'schematic' | 'pcb' | 'project' | 'outjob' | 'structure' | 'harness' | null {
  const t = text.replace(/^\uFEFF/, '').trimStart()
  if (/^\|?HEADER=Protel for Windows - Schematic/i.test(t) || /^\|RECORD=\d/.test(t)) return 'schematic'
  if (/^\|?RECORD=Board\|/i.test(t) || /^\|KIND=Protel_Advanced_PCB/i.test(t)) return 'pcb'
  if (/^\[OutputJobFile\]/i.test(t)) return 'outjob'
  if (/^\[Design\]/im.test(t.slice(0, 4000)) && /^\s*(Version|HierarchyMode|DocumentPath|OutputPath|ChannelDesignatorFormatString)\s*=/im.test(t.slice(0, 200000))) return 'project'
  if (/^Record=(TopLevelDocument|SheetSymbol)\|/im.test(t.slice(0, 2000))) return 'structure'
  return null
}
