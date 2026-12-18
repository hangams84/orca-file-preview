/** ROS log files: ROS1 bags (.bag), MCAP (.mcap) and rosbag2 SQLite (.db3). The file is indexed by range
 *  (never loaded whole; the File Preview panel reads files of any size, editors get what Orca hands over),
 *  then shown as an overview and panels chosen by message type — charts, pictures and video, laser scans,
 *  3D point clouds, trajectories, the tf tree and message tables — all following one shared timeline. */
import { formatBytes } from '../core/i18n.ts'
import { PreviewError, type PreviewContext } from '../core/types.ts'
import { showLoading } from '../core/ui.ts'
import { bytesSource } from './aimodel/bytes.ts'
import type { Bag, ByteSource } from './ros/model.ts'

/** Picks the reader from the first bytes, the suffix second. */
export async function sniffRos(src: ByteSource, fileType: string): Promise<'bag' | 'mcap' | 'db3' | null> {
  const head = await src.read(0, 16)
  const ascii = new TextDecoder('latin1').decode(head)
  if (ascii.startsWith('#ROSBAG')) return 'bag'
  if (head[0] === 0x89 && ascii.slice(1, 5) === 'MCAP') return 'mcap'
  if (ascii.startsWith('SQLite format 3')) return 'db3'
  if (fileType === 'bag' || fileType === 'mcap' || fileType === 'db3') return fileType
  return null
}

export async function render(ctx: PreviewContext): Promise<() => void> {
  const { tr, signal } = ctx
  const src: ByteSource = ctx.source ?? bytesSource(ctx.bytes)
  if (src.size < 8) throw new PreviewError('ros-too-short', tr('파일이 너무 짧습니다.', 'The file is too short.'))
  const kind = await sniffRos(src, ctx.fileType)
  showLoading(ctx.root, tr('ROS 로그 인덱스를 만드는 중…', 'Indexing the ROS log…'))
  const status = ctx.root.querySelector('.fp-state > div:last-child')
  let last = ''
  const progress = (f: number, what?: string) => {
    const text = `${what ?? tr('읽는 중', 'Reading')} · ${Math.round(Math.min(1, Math.max(0, f)) * 100)}% · ${formatBytes(src.size)}`
    if (status && text !== last) status.textContent = last = text
  }
  const started = performance.now()
  let bag: Bag
  try {
    if (kind === 'bag') bag = await (await import('./ros/bag1.ts')).openBag1(src, tr, progress, signal)
    else if (kind === 'mcap') bag = await (await import('./ros/mcap.ts')).openMcap(src, tr, progress, signal)
    else if (kind === 'db3') bag = await (await import('./ros/db3.ts')).openDb3(src, tr, progress, signal)
    else throw new PreviewError('ros-unknown', tr('ROS bag, MCAP, rosbag2 .db3 파일이 아닙니다.', 'This is not a ROS bag, MCAP or rosbag2 .db3 file.'))
  } catch (e) {
    if (e instanceof PreviewError || (e as Error)?.name === 'AbortError') throw e
    throw new PreviewError('ros-damaged', tr(`파일을 읽지 못했습니다: ${(e as Error)?.message ?? e}`, `The file could not be read: ${(e as Error)?.message ?? e}`))
  }
  signal.throwIfAborted?.()
  document.body.dataset.rosIndexMs = String(Math.round(performance.now() - started))
  const { showBag } = await import('./ros/view/viewer.ts')
  return showBag(ctx, bag)
}
