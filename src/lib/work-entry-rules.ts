import { WORK_ENTRY_TITLE_MAX, type WorkFolderProbe } from "@desktop/shared/work-entry"

/** docs/625 §4.1: what the dialog does with the chosen source; docs/631 adds an explicit mode. */
export type WorkEntryMode = "create" | "open" | "import"
export const WORK_ENTRY_LABELS: Readonly<Record<WorkEntryMode, string>> = Object.freeze({ create: "创建作品", open: "打开作品", import: "导入作品" })

/**
 * docs/631 §3.3: the recognised content decides the mode; a source that cannot be used keeps the current one
 * (work-incomplete / unsupported-only / other / protected / nothing chosen).
 */
export function workEntryModeFromProbe(probe: WorkFolderProbe | null, current: WorkEntryMode): WorkEntryMode {
  if (probe?.kind === "work") return "open"
  if (probe?.kind === "novel") return "import"
  if (probe?.kind === "empty") return "create"
  return current
}

/** docs/631: the empty drop zone copy of each mode. */
export const WORK_ENTRY_COPY: Readonly<Record<WorkEntryMode, { main: string; sub: string }>> = Object.freeze({
  create: { main: "选择或拖入文件夹", sub: "把文件夹拖到这里" },
  open: { main: "选择或拖入作品文件夹", sub: "把作品所在的文件夹拖到这里" },
  import: { main: "选择或导入文件夹、作品文件", sub: "把文件夹或作品文件拖到这里 · 支持 txt、md、doc、docx、pdf、epub、html" },
})
export const workEntryCopy = (mode: WorkEntryMode) => WORK_ENTRY_COPY[mode]

export interface WorkEntryName { name: string; autoFilled: string | null }
/**
 * Auto-fill rules approved 2026-12-09: a work's own title only into an empty name; a novel's suggested title into an
 * empty name or one that is still the previous auto-filled value. Typed and AI names (autoFilled null) are kept.
 */
export function applyProbeName(current: WorkEntryName, probe: WorkFolderProbe): WorkEntryName {
  const blank = !current.name.trim()
  if (probe.kind === "work" && probe.work && blank) return { name: probe.work.title, autoFilled: probe.work.title }
  if (probe.kind === "novel" && probe.novel && (blank || (current.autoFilled !== null && current.name === current.autoFilled))) return { name: probe.novel.suggestedTitle, autoFilled: probe.novel.suggestedTitle }
  return current
}

export function canConfirmWorkEntry(input: { busy: boolean; name: string; probe: WorkFolderProbe | null; deferTitle?: boolean }) {
  const { busy, probe } = input, name = input.name.trim()
  if (busy || !probe) return false
  // docs/627: 暂不起名 leaves the name empty, and only a new work can start without one.
  if (input.deferTitle) return probe.kind === "empty"
  // R1-9: every confirmable folder needs a name (a work folder normally has its own title filled in).
  if (probe.kind !== "empty" && probe.kind !== "novel" && probe.kind !== "work") return false
  return name.length > 0 && name.length <= WORK_ENTRY_TITLE_MAX
}

/** docs/626: 创作向导 / 对话创建 menu on the main button, only when an empty folder can be confirmed. */
export function workEntryHasCreateMenu(probe: WorkFolderProbe | null, canConfirm: boolean) {
  return canConfirm && probe?.kind === "empty"
}
/** docs/626 对话创建: the simplest prompt; a genre card adds a text line only (not saved as the work's position). */
export function composeChatCreationDraft(title: string, preset?: string, deferred = false) {
  const line = deferred ? "我想创作一部新小说，书名暂不确定，等主题、设定和剧情成形后请帮我起名。请带我一步步完成它。" : `我想创作一部新小说，书名是《${title.trim()}》，请带我一步步完成它。`
  return preset ? `${line}\n题材：${preset}` : line
}
