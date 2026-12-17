/**
 * 候选稿页面改进抽卡纯逻辑（不引服务层 / prisma）：
 * 候选字数档位预填推导、改进发送口径（记忆 / 草稿 / 基线档位 / 预填无效）。
 */
import { improveMessage } from "@/lib/card-select-actions"
import { REDRAW_DEFAULT_COUNT, redrawWordRangeError } from "@/lib/draw-redraw"
import type { DrawRedrawSettings } from "@/lib/draw-redraw"
import { wordBounds } from "@/lib/word-requirement"
import type { WordRequirement } from "@/lib/word-requirement"

/** 候选当前档位 → 抽卡设置预填值；null 表示留空态（缺失 / 无上限 / 越界 > REDRAW_WORD_LIMIT） */
export function candidateWordDefaults(requirement?: WordRequirement | null): { wordMin: number; wordBudget: number } | null {
  if (!requirement) return null
  const bounds = wordBounds(requirement)
  if (bounds.max === null) return null
  if (redrawWordRangeError(bounds.min, bounds.max) !== null) return null
  return { wordMin: bounds.min, wordBudget: bounds.max }
}

export interface CandidateImproveSendInput {
  chapterTitle: string
  label: string
  chapterId: string
  candidateId: string
  feedback?: string
  /** 合法记忆（已通过 redrawWordRangeError）；null 表示无合法记忆 */
  memory: DrawRedrawSettings | null
  /** 设置浮层草稿（source="settings" 时必须给出且合法） */
  draft: DrawRedrawSettings | null
  /** candidateWordDefaults 的结果；null 表示留空态 */
  defaults: { wordMin: number; wordBudget: number } | null
  source: "main" | "settings"
}

export interface CandidateImproveSendResult {
  message: string
  save: DrawRedrawSettings | null
  notice: boolean
}

/**
 * 改进发送口径：
 * - 有合法记忆：始终传字数范围强制附句（不传 defaults），记忆不得因「未改动」被丢弃；
 * - 无记忆且 source="main"：不传字数范围（未改动预填 = 不覆盖，按本章规划档）；
 * - 无记忆且 source="settings"：仅当草稿与基线档位不同时传字数范围 + defaults；
 * - 预填无效且无记忆（effective === null）：不传字数范围并置 notice=true。
 */
export function candidateImproveSend(input: CandidateImproveSendInput): CandidateImproveSendResult {
  const { memory, draft, defaults, source } = input
  const effective: DrawRedrawSettings | null =
    source === "settings"
      ? draft
      : memory ?? (defaults ? { count: REDRAW_DEFAULT_COUNT, wordMin: defaults.wordMin, wordBudget: defaults.wordBudget } : null)
  const save = source === "settings" ? draft : null
  const count = effective?.count ?? REDRAW_DEFAULT_COUNT
  const settings: {
    count: number
    wordMin?: number
    wordBudget?: number
    defaults?: { wordMin: number; wordBudget: number }
  } = { count }

  if (effective === null) {
    // 预填无效且无记忆：不传字数范围，由调用面显示说明行
  } else if (memory !== null) {
    // 有合法记忆：强制附句（不传 defaults）
    settings.wordMin = effective.wordMin
    settings.wordBudget = effective.wordBudget
  } else if (source === "settings") {
    // 无记忆、设置浮层提交：与基线档位不同才覆盖
    if (!defaults || effective.wordMin !== defaults.wordMin || effective.wordBudget !== defaults.wordBudget) {
      settings.wordMin = effective.wordMin
      settings.wordBudget = effective.wordBudget
      if (defaults) settings.defaults = defaults
    }
  }
  // 无记忆且 source="main"：未改动预填，不传字数范围

  const message = improveMessage(
    {
      chapterTitle: input.chapterTitle,
      label: input.label,
      chapterId: input.chapterId,
      candidateId: input.candidateId,
    },
    input.feedback,
    settings
  )
  return { message, save, notice: effective === null }
}
