import { z } from "zod"

/** docs/625: classification of the source chosen in the 创建作品 dialog; docs/631 adds file sources. */
export type WorkFolderKind = "empty" | "work" | "work-incomplete" | "novel" | "unsupported-only" | "other" | "protected"
export interface WorkFolderProbe {
  kind: WorkFolderKind
  folderName: string
  /** Home is shown as ~; display only, never sent back. */
  displayPath: string
  work?: { title: string; novelId: string | null }
  novel?: { count: number; formats: string[]; samples: string[]; suggestedTitle: string; unsupported: number; truncated: boolean }
  unsupported?: number
  truncated?: boolean
  /** protected: the folder is inside a listed work. */
  inWork?: boolean
  /** docs/631: a file source is inside a work folder (or spans several); never set together with inWork. */
  inWorkFiles?: true
  /** docs/631: where the source came from. Absent means a folder. */
  source?: "folder" | "files"
  /** No novel files found, but the walk hit its depth or entry limit. */
  limited?: boolean
  /** Start of one UTF-8 txt/md file, only as AI naming material. */
  excerpt?: string
}
export interface WorkEntryChoice { id: string; probe: WorkFolderProbe }
export type WorkEntryConfirmation =
  | { kind: "empty"; target: string }
  | { kind: "work"; novelId: string }
  | { kind: "novel"; source: string }

export const WORK_ENTRY_TITLE_MAX = 100
const title = z.string().trim().min(1).max(WORK_ENTRY_TITLE_MAX)
/** docs/631: dropped paths are untrusted input; the main process re-checks every one of them. */
const droppedPath = z.string().min(1).max(4096).refine(path => !path.includes("\u0000"), "路径无效")
export const WORK_ENTRY_MAX_PATHS = 5000
export const workEntryActionSchema = z.discriminatedUnion("type", [
  /** kind comes from the 打开 button, paths only from a drop; never both. */
  z.object({ type: z.literal("choose"), kind: z.enum(["any", "folder", "files"]).optional(), paths: z.array(droppedPath).min(1).max(WORK_ENTRY_MAX_PATHS).optional() }).strict()
    .refine(action => !(action.paths && action.kind), "来源参数无效"),
  z.object({ type: z.literal("confirm"), id: z.uuid(), title }).strict(),
  /** The dialog closed or the folder was changed before confirming. */
  z.object({ type: z.literal("release"), id: z.uuid() }).strict(),
  /** The import replace screen that carried this folder was left without importing. */
  z.object({ type: z.literal("drop"), id: z.uuid() }).strict(),
  /** The pending creation was abandoned before its first message. */
  z.object({ type: z.literal("revoke"), target: z.uuid() }).strict(),
])
export type WorkEntryAction = z.infer<typeof workEntryActionSchema>
export const WORK_ENTRY_CHANGED = "WORK_ENTRY_CHANGED"
/** docs/631: one drop may only be a single folder or a set of files. */
export const WORK_ENTRY_MIXED = "MIXED"
/** docs/631: a dropped or chosen item is a link or not a plain file or folder. */
export const WORK_ENTRY_NOT_FILE = "NOT_FILE"
export interface WorkEntryBridge {
  workEntry(action: { type: "choose"; kind?: "any" | "folder" | "files"; paths?: string[] }): Promise<WorkEntryChoice | null>
  workEntry(action: { type: "confirm"; id: string; title: string }): Promise<WorkEntryConfirmation>
  workEntry(action: { type: "release"; id: string } | { type: "drop"; id: string } | { type: "revoke"; target: string }): Promise<null>
}
