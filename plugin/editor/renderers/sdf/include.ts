/** Includes of SDFormat files read from the files the user handed over (core/companions.ts):
 *  `model://name[/file]` by folder name or by the <name> in a model.config, relative and file:// URIs
 *  by path (relative to the including file first, then by path tail). No DOM, no network. */
import { decodeText } from '../../core/encoding.ts'
import { companionFiles, referenceSegments, type CompanionFile } from '../../core/companions.ts'
import { readRef } from '../../core/refs.ts'
import { parseModelConfig, type FetchInclude, type SdfFile } from './parse.ts'


export const norm = (p: string) => p.replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase()
export const byPath = (p: string): CompanionFile | undefined => companionFiles().find((c) => norm(c.path) === norm(p))
export const dirOf = (p: string) => p.replace(/\\/g, '/').split('/').slice(0, -1).join('/')
export const siblingPath = (p: string, name: string) => (dirOf(p) ? `${dirOf(p)}/${name}` : name)
export const readText = async (c: CompanionFile): Promise<SdfFile> => ({ text: decodeText(new Uint8Array(await c.file.arrayBuffer())).text, path: c.path })

/** The SDF file of a model folder: the one model.config names (highest version), else model.sdf. */
export async function readModelDir(dir: string): Promise<SdfFile | null> {
  const cfg = byPath(`${dir}/model.config`)
  if (cfg) {
    const parsed = parseModelConfig((await readText(cfg)).text)
    for (const s of parsed?.sdf ?? []) {
      const f = byPath(`${dir}/${s.file}`)
      if (f) return readText(f)
    }
  }
  const sdf = byPath(`${dir}/model.sdf`) ?? companionFiles().find((c) => dirOf(norm(c.path)) === norm(dir) && /\.sdf$/i.test(c.path))
  return sdf ? readText(sdf) : null
}

/** Folders that could be `model://name`: a folder of that name (model.config or model.sdf inside, the
 *  shortest path first), else a model.config whose <name> is `name`. */
async function modelDirs(name: string): Promise<string[]> {
  const want = name.toLowerCase()
  const byName = companionFiles()
    .filter((c) => /(^|\/)(model\.config|model\.sdf)$/i.test(c.path) && dirOf(norm(c.path)).split('/').pop() === want)
    .map((c) => dirOf(c.path))
    .sort((a, b) => a.length - b.length)
  if (byName.length) return [...new Set(byName)]
  const out: string[] = []
  for (const c of companionFiles().filter((x) => /(^|\/)model\.config$/i.test(x.path)).slice(0, 200)) {
    const cfg = parseModelConfig((await readText(c)).text)
    if (cfg && cfg.name.toLowerCase() === want) out.push(dirOf(c.path))
  }
  return out
}

/** A folder given by path segments (from a relative or file:// URI): the companion folder whose path
 *  ends with those segments and holds a model. */
function dirByTail(segs: string[]): string | undefined {
  const tail = segs.join('/')
  const hits = companionFiles()
    .map((c) => dirOf(norm(c.path)))
    .filter((d, i, all) => all.indexOf(d) === i && (d === tail || d.endsWith(`/${tail}`)))
    .filter((d) => byPath(`${d}/model.config`) || byPath(`${d}/model.sdf`))
    .sort((a, b) => a.length - b.length)
  return hits[0]
}

export const fetchInclude: FetchInclude = async (uri, from) => {
  if (!companionFiles().length) return null
  const m = /^model:\/\/([^/]+)\/?(.*)$/i.exec(uri.trim())
  if (m) {
    const [, name, rest] = m
    if (rest && /\.(sdf|world)$/i.test(rest)) {
      for (const d of await modelDirs(name)) {
        const f = byPath(`${d}/${rest}`)
        if (f) return readText(f)
      }
      const got = await readRef(uri)
      return got ? { text: decodeText(got.bytes).text, path: got.path } : null
    }
    for (const d of await modelDirs(name)) {
      const got = await readModelDir(d)
      if (got) return got
    }
    return null
  }
  // A file (relative to the including file, or by path tail), else a model folder.
  if (/\.(sdf|world)$/i.test(uri)) {
    const got = await readRef(uri, from)
    return got ? { text: decodeText(got.bytes).text, path: got.path } : null
  }
  const rel = !/^[a-z][a-z0-9+.-]*:\/\//i.test(uri) && !/^[\\/]/.test(uri) && from ? `${dirOf(from)}/${uri}` : uri
  const segs = referenceSegments(rel.replace(/(^|\/)[^/]+\/\.\.(?=\/|$)/g, ''))
  const dir = dirByTail(segs) ?? (segs.length ? (await modelDirs(segs[segs.length - 1]))[0] : undefined)
  return dir ? readModelDir(dir) : null
}

