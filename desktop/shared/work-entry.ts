import { z } from "zod"

/** docs/625: classification of the folder chosen in the 创建作品 dialog. */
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
/** The renderer can only refer to folders the native dialog returned: it never sends a path. */
export const workEntryActionSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("choose") }).strict(),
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
export interface WorkEntryBridge {
  workEntry(action: { type: "choose" }): Promise<WorkEntryChoice | null>
  workEntry(action: { type: "confirm"; id: string; title: string }): Promise<WorkEntryConfirmation>
  workEntry(action: { type: "release"; id: string } | { type: "drop"; id: string } | { type: "revoke"; target: string }): Promise<null>
}
