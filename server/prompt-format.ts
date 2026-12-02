import { arr, obj, str } from '../src/blocks/schema.ts'
import type { WorkspaceFile } from '../src/domain.ts'
import { BROWSER_CHECK_ACTIONS } from '../src/lib/project-checks.ts'

export const enumString = <T extends string>(...values: T[]) => ({ type: 'string', enum: values })
export const fileArr = arr(obj({ path: str, content: str }))
export const browserChecksSchema = arr(obj({
  name: str,
  steps: arr(obj({ action: enumString(...BROWSER_CHECK_ACTIONS), selector: str, value: str })),
}))

export function clip(text: string | undefined, limit: number) {
  const value = text?.trim() || ''
  return value.length > limit ? `${value.slice(0, limit - 1)}…` : value
}

export function fmtFiles(list?: WorkspaceFile[]) {
  return (list || []).map((f) => `### ${f.path}\n\`\`\`\n${f.content}\n\`\`\``).join('\n\n') || '(none)'
}
