import type { LiveEditorOptions } from "@/components/editor/MarkdownEditor"
import type { TextKind } from "@/lib/selection-ai"

/** 世界观等单编辑区占满可用空间。评论目标由支持评论的面板提供。 */
export function panelMarkdownProps(novelId?: string, kind: TextKind = "setting") {
  const live: LiveEditorOptions = novelId ? { ai: { novelId, kind } } : {}
  return { live, className: "h-full" }
}

/** 文风等表单里的 Markdown 字段。 */
export function settingMarkdownProps(novelId?: string, kind?: TextKind) {
  // 通用外框的 min-height: 0 在 Tailwind 层外，需保留这里的最小高度，避免代码视图塌缩。
  return { ...panelMarkdownProps(novelId, kind), className: "h-full min-h-[320px]!" }
}

/** 多个短字段纵向排列时，默认留两行正文和工具栏，长文由编辑器撑开。 */
export function compactSettingMarkdownProps(novelId?: string) {
  const { live } = panelMarkdownProps(novelId)
  return { live: { ...live, grow: { min: 100, compact: true } } }
}

const readOnly = { readOnly: true, onChange: () => {} }
export const readOnlyCompactSettingMarkdown = { ...compactSettingMarkdownProps(), ...readOnly }
export const readOnlySettingMarkdown = { ...settingMarkdownProps(), ...readOnly }
export const readOnlyPanelMarkdown = { ...panelMarkdownProps(), ...readOnly }
