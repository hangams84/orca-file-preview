/** Chemistry: molecules and proteins (PDB, PDBQT, MOL2, MDL molfile / SD file, SMILES). Placeholder: the
 *  viewer is being written. */
import { PreviewError, type PreviewContext } from '../core/types.ts'

export async function render(ctx: PreviewContext): Promise<void> {
  throw new PreviewError('chem-todo', ctx.tr('화학 형식 미리보기를 준비하는 중입니다.', 'The chemistry preview is not ready yet.'))
}
