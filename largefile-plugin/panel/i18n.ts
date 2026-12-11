// Korean and English strings of the panel and the viewer. Orca's locale picks the language.
const EN = {
  title: 'Large Files',
  noWorkspace: 'No workspace is focused',
  noWorkspaceHint: 'Open a workspace in Orca, then come back here.',
  remote: 'Remote workspace',
  remoteHint: 'SSH and other remote workspaces are not supported yet: the worker reads files on this computer only.',
  scan: 'Scan workspace',
  rescan: 'Scan again',
  scanning: 'Scanning…',
  over: (mb: number) => `Files over ${mb} MB`,
  noneFound: (mb: number) => `Nothing over ${mb} MB here`,
  noneFoundHint: 'Use the path box below to open any file.',
  notScanned: 'Not scanned yet',
  notScannedHint: 'Scan lists the large files of this workspace (skipping .git, node_modules and the preview cache).',
  partial: 'The scan stopped at its limit: the list may be incomplete.',
  colName: 'File',
  colSize: 'Size',
  colType: 'Type',
  colEngine: 'Engine',
  pathLabel: 'Path',
  pathHint: 'Absolute path (also outside the workspace) or a path in the workspace',
  inspect: 'Inspect',
  engine: 'Engine',
  open: 'Open preview',
  external: 'Open in default app',
  externalHint: 'Opens the original file in the program your system uses for it',
  unavailable: 'not available',
  jobs: 'Jobs',
  cancel: 'Cancel',
  opened: 'Opened',
  fromCache: 'from cache',
  failed: 'Failed',
  cancelled: 'Cancelled',
  pages: (a: number, b: number, n: number) => `Pages ${a}–${b} of ${n}`,
  prevRange: 'Previous pages',
  nextRange: 'Next pages',
  engines: 'Detected engines',
  enginesNone: 'No external engine found: built-in engines, the Large Text viewer and the hex viewer still work.',
  redetect: 'Detect again',
  cache: 'Preview cache',
  cacheLine: (n: number, used: string, max: string) => `${n} previews, ${used} of ${max} (.orca-preview-cache/, ignored by Git)`,
  clear: 'Clear cache',
  cleared: (n: number) => `Removed ${n} previews.`,
  trust: 'This plugin runs a trusted worker: it reads the file you choose, runs the engines listed above on it and writes only into .orca-preview-cache/ of the workspace. It uses no network.',
  error: 'Error',
  selected: 'Selected file'
}

type Strings = typeof EN

const KO: Strings = {
  title: '대용량 파일',
  noWorkspace: '선택된 워크스페이스가 없습니다',
  noWorkspaceHint: 'Orca에서 워크스페이스를 연 뒤 다시 오세요.',
  remote: '원격 워크스페이스',
  remoteHint: 'SSH 등 원격 워크스페이스는 아직 지원하지 않습니다. 워커는 이 컴퓨터의 파일만 읽습니다.',
  scan: '워크스페이스 검색',
  rescan: '다시 검색',
  scanning: '검색 중…',
  over: (mb) => `${mb} MB 넘는 파일`,
  noneFound: (mb) => `${mb} MB 넘는 파일이 없습니다`,
  noneFoundHint: '아래 경로 입력란으로 아무 파일이나 열 수 있습니다.',
  notScanned: '아직 검색하지 않았습니다',
  notScannedHint: '이 워크스페이스의 대용량 파일을 찾습니다(.git, node_modules, 미리보기 캐시는 건너뜀).',
  partial: '검색이 한도에서 멈췄습니다. 목록이 완전하지 않을 수 있습니다.',
  colName: '파일',
  colSize: '크기',
  colType: '형식',
  colEngine: '엔진',
  pathLabel: '경로',
  pathHint: '절대 경로(워크스페이스 밖도 가능) 또는 워크스페이스 안의 경로',
  inspect: '확인',
  engine: '엔진',
  open: '미리보기 열기',
  external: '기본 앱으로 열기',
  externalHint: '원본 파일을 시스템 기본 프로그램으로 엽니다',
  unavailable: '사용 불가',
  jobs: '작업',
  cancel: '취소',
  opened: '열림',
  fromCache: '캐시 사용',
  failed: '실패',
  cancelled: '취소됨',
  pages: (a, b, n) => `${n}쪽 중 ${a}–${b}쪽`,
  prevRange: '이전 쪽',
  nextRange: '다음 쪽',
  engines: '감지된 엔진',
  enginesNone: '외부 엔진을 찾지 못했습니다. 내장 엔진과 대용량 텍스트 뷰어, 16진수 뷰어는 동작합니다.',
  redetect: '다시 감지',
  cache: '미리보기 캐시',
  cacheLine: (n, used, max) => `미리보기 ${n}개, ${used} / ${max} (.orca-preview-cache/, Git 제외)`,
  clear: '캐시 비우기',
  cleared: (n) => `미리보기 ${n}개를 지웠습니다.`,
  trust: '이 플러그인은 신뢰된 워커로 실행됩니다. 고른 파일을 읽고 위의 엔진을 실행하며 워크스페이스의 .orca-preview-cache/ 에만 씁니다. 네트워크는 쓰지 않습니다.',
  error: '오류',
  selected: '선택한 파일'
}

export const strings = (locale: string | undefined): Strings => (/^ko\b/i.test(locale ?? '') ? KO : EN)
export const isKo = (locale: string | undefined): boolean => /^ko\b/i.test(locale ?? '')

export function formatBytes(n: number): string {
  if (!Number.isFinite(n)) return '?'
  if (n < 1024) return `${n} B`
  const u = ['KB', 'MB', 'GB', 'TB']
  let v = n / 1024
  let i = 0
  while (v >= 1024 && i < u.length - 1) {
    v /= 1024
    i++
  }
  return `${v < 10 ? v.toFixed(1) : Math.round(v)} ${u[i]}`
}
