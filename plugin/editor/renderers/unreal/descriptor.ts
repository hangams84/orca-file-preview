/** Unreal project (.uproject) and plugin (.uplugin) descriptors: JSON files that name the engine
 *  version, modules, plugins and target platforms. */

export interface ModuleDesc {
  name: string
  type: string
  loadingPhase: string
  platforms: string[]
}

export interface PluginRef {
  name: string
  enabled: boolean
  optional: boolean
  platforms: string[]
  marketplaceUrl?: string
}

export interface Descriptor {
  kind: 'uproject' | 'uplugin'
  fileVersion: number
  engine: string
  category: string
  description: string
  friendlyName: string
  version: string
  versionNumber: number | null
  createdBy: string
  createdByUrl: string
  docsUrl: string
  supportUrl: string
  canContainContent: boolean | null
  isBeta: boolean
  isExperimental: boolean
  installed: boolean
  enabledByDefault: boolean | null
  modules: ModuleDesc[]
  plugins: PluginRef[]
  targetPlatforms: string[]
  additionalPluginDirectories: string[]
  /** Other top-level keys and their JSON text. */
  other: [string, string][]
}

export class DescriptorError extends Error {}

const KNOWN = new Set([
  'FileVersion', 'EngineAssociation', 'Category', 'Description', 'FriendlyName', 'VersionName', 'Version', 'CreatedBy', 'CreatedByURL',
  'DocsURL', 'SupportURL', 'CanContainContent', 'IsBetaVersion', 'IsExperimentalVersion', 'Installed', 'EnabledByDefault', 'Modules',
  'Plugins', 'TargetPlatforms', 'AdditionalPluginDirectories', 'EngineVersion'
])

/** Parses JSON, tolerating comments and trailing commas (hand-edited descriptors). */
export function parseLooseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    const cleaned = text
      .replace(/^\uFEFF/, '')
      .replace(/("(?:[^"\\]|\\.)*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (_m, s: string | undefined) => s ?? '')
      .replace(/("(?:[^"\\]|\\.)*")|,(\s*[}\]])/g, (_m, s: string | undefined, rest: string | undefined) => s ?? rest ?? '')
    return JSON.parse(cleaned)
  }
}

const strOf = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' || typeof v === 'boolean' ? String(v) : '')
const listOf = (v: unknown): string[] => (Array.isArray(v) ? v.map(strOf).filter(Boolean) : [])
const boolOf = (v: unknown): boolean | null => (typeof v === 'boolean' ? v : null)

export function readDescriptor(text: string, kind: 'uproject' | 'uplugin' | null): Descriptor {
  let json: unknown
  try {
    json = parseLooseJson(text)
  } catch (e) {
    throw new DescriptorError(`invalid JSON: ${(e as Error).message}`)
  }
  if (!json || typeof json !== 'object' || Array.isArray(json)) throw new DescriptorError('not a JSON object')
  const o = json as Record<string, unknown>
  const k: 'uproject' | 'uplugin' = kind ?? ('EngineAssociation' in o || 'TargetPlatforms' in o ? 'uproject' : 'FriendlyName' in o || 'VersionName' in o ? 'uplugin' : 'uproject')
  const modules: ModuleDesc[] = []
  if (Array.isArray(o.Modules)) {
    for (const m of o.Modules.slice(0, 1000)) {
      if (!m || typeof m !== 'object') continue
      const mm = m as Record<string, unknown>
      modules.push({
        name: strOf(mm.Name),
        type: strOf(mm.Type),
        loadingPhase: strOf(mm.LoadingPhase) || 'Default',
        platforms: [...listOf(mm.PlatformAllowList), ...listOf(mm.WhitelistPlatforms)]
      })
    }
  }
  const plugins: PluginRef[] = []
  if (Array.isArray(o.Plugins)) {
    for (const p of o.Plugins.slice(0, 2000)) {
      if (!p || typeof p !== 'object') continue
      const pp = p as Record<string, unknown>
      plugins.push({
        name: strOf(pp.Name),
        enabled: pp.Enabled !== false,
        optional: pp.Optional === true,
        platforms: [...listOf(pp.PlatformAllowList), ...listOf(pp.WhitelistPlatforms), ...listOf(pp.SupportedTargetPlatforms)],
        marketplaceUrl: strOf(pp.MarketplaceURL) || undefined
      })
    }
  }
  const other: [string, string][] = []
  for (const [key, v] of Object.entries(o)) if (!KNOWN.has(key)) other.push([key, typeof v === 'string' ? v : JSON.stringify(v)])
  const vn = typeof o.Version === 'number' ? o.Version : null
  return {
    kind: k,
    fileVersion: typeof o.FileVersion === 'number' ? o.FileVersion : NaN,
    engine: strOf(o.EngineAssociation) || strOf(o.EngineVersion),
    category: strOf(o.Category),
    description: strOf(o.Description),
    friendlyName: strOf(o.FriendlyName),
    version: strOf(o.VersionName),
    versionNumber: vn,
    createdBy: strOf(o.CreatedBy),
    createdByUrl: strOf(o.CreatedByURL),
    docsUrl: strOf(o.DocsURL),
    supportUrl: strOf(o.SupportURL),
    canContainContent: boolOf(o.CanContainContent),
    isBeta: o.IsBetaVersion === true,
    isExperimental: o.IsExperimentalVersion === true,
    installed: o.Installed === true,
    enabledByDefault: boolOf(o.EnabledByDefault),
    modules,
    plugins,
    targetPlatforms: listOf(o.TargetPlatforms),
    additionalPluginDirectories: listOf(o.AdditionalPluginDirectories),
    other
  }
}

/** EngineAssociation is a version (`5.4`), empty (a source build next to the project) or a GUID
 *  (a registered source build on this machine). */
export function engineLabel(engine: string): 'version' | 'guid' | 'empty' | 'other' {
  if (!engine) return 'empty'
  if (/^\{?[0-9A-F]{8}-?[0-9A-F]{4}-?[0-9A-F]{4}-?[0-9A-F]{4}-?[0-9A-F]{12}\}?$/i.test(engine)) return 'guid'
  if (/^\d+\.\d+/.test(engine)) return 'version'
  return 'other'
}
