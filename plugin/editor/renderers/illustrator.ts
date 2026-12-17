/** Placeholder: the illustrator preview is being written. */
import { PreviewError, type PreviewContext } from '../core/types.ts'

export async function render(ctx: PreviewContext): Promise<void> {
  throw new PreviewError('not-implemented', ctx.tr('이 형식의 미리보기는 아직 준비 중입니다.', 'The preview for this format is not ready yet.'))
}
