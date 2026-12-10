import { WORK_ENTRY_TITLE_MAX, type WorkFolderProbe } from "@desktop/shared/work-entry"

/** docs/625 §4.1: what the dialog does with the chosen folder. */
export type WorkEntryMode = "create" | "open" | "import"
export const WORK_ENTRY_LABELS: Readonly<Record<WorkEntryMode, string>> = Object.freeze({ create: "创建作品", open: "打开作品", import: "导入作品" })

export function workEntryMode(probe: WorkFolderProbe | null): WorkEntryMode {
  return probe?.kind === "work" ? "open" : probe?.kind === "novel" ? "import" : "create"
}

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
