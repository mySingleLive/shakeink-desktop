import type { Prisma } from "@/generated/prisma/client"
import { CHAT_TRANSACTION_OPTIONS } from "@/lib/chat-execution"
import type { ChatInteraction } from "@/lib/chat-protocol"
import { controlPrisma as db } from "@/lib/db"
import { storyTaskNavigationSchema } from "@/lib/story-task"
import { ChatProtocolError, lockConversation, type Tx } from "./chat-turn"
import { readStoryArtifacts } from "./story-artifacts"
import { navigationContextHash } from "./story-task"

export type WithdrawMode = "withdraw" | "edit"

export interface WithdrawResult {
  removed: number
  latestRemainingTurnId: string | null
}

const BUSY_STATUSES = ["queued", "running"]

/** D15①：仅普通、已回答且仍可消费的问题可恢复待答；审批类或已过期载荷一律终态跳过。 */
async function interactionCanReopen(tx: Tx, userId: string, conversation: { novelId: string | null }, interaction: ChatInteraction) {
  if (interaction.kind !== "question" || interaction.state !== "answered") return false
  const payload = interaction.payload && typeof interaction.payload === "object" ? interaction.payload as Record<string, unknown> : null
  if (!payload) return false
  if (payload.storyApproval != null || payload.contentApproval != null) return false
  const navigation = payload.storyNavigation
  if (navigation != null) {
    if (!conversation.novelId) return false
    const parsed = storyTaskNavigationSchema.safeParse(navigation)
    if (!parsed.success) return false
    try {
      const graph = await readStoryArtifacts({ userId, novelId: conversation.novelId }, tx)
      if (parsed.data.contextHash !== navigationContextHash(graph)) return false
    } catch {
      return false
    }
  }
  return true
}

/** 撤回 / 编辑发送：删除目标用户消息及其后全部消息，并清理关联回合与交互引用。 */
export async function withdrawChatMessages(
  userId: string,
  conversationId: string,
  messageId: string,
  mode: "withdraw" | "edit" = "withdraw",
): Promise<WithdrawResult> {
  return db.$transaction(async tx => {
    const conversation = await lockConversation(tx, conversationId, userId)
    const activeAttempts = await tx.chatAttempt.count({ where: { status: { in: BUSY_STATUSES }, turn: { conversationId } } })
    const runningAgents = await tx.subAgentRun.count({ where: { conversationId, status: "running" } })
    if (conversation.activeAttemptId || activeAttempts > 0 || runningAgents > 0) {
      throw new ChatProtocolError("CONVERSATION_BUSY", "请先停止当前任务", 409)
    }

    const target = await tx.message.findFirst({ where: { id: messageId, conversationId } })
    if (!target || target.role !== "USER") throw new ChatProtocolError("MESSAGE_NOT_FOUND", "消息不存在或不能撤回", 404)

    const removedMessages = await tx.message.findMany({
      where: {
        conversationId,
        OR: [{ createdAt: { gt: target.createdAt } }, { createdAt: target.createdAt, id: { gte: target.id } }],
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: { id: true },
    })
    const removedIds = removedMessages.map(message => message.id)
    const removedIdSet = new Set(removedIds)

    const removedTurns = await tx.chatTurn.findMany({
      where: {
        conversationId,
        OR: [
          { userMessageId: { in: removedIds } },
          { attempts: { some: { assistantMessageId: { in: removedIds } } } },
        ],
      },
      select: { id: true },
    })
    const removedTurnIds = removedTurns.map(turn => turn.id)
    const removedTurnIdSet = new Set(removedTurnIds)

    if (conversation.summarizedThroughId && removedIdSet.has(conversation.summarizedThroughId)) {
      await tx.conversation.update({ where: { id: conversationId }, data: { summary: "", summarizedThroughId: null } })
    }

    const remainingTurns = await tx.chatTurn.findMany({
      where: { conversationId, ...(removedTurnIds.length ? { id: { notIn: removedTurnIds } } : {}) },
      select: { id: true, interaction: true },
    })
    for (const turn of remainingTurns) {
      const interaction = turn.interaction as unknown as ChatInteraction | null
      if (!interaction || typeof interaction !== "object") continue
      const hitMessage = typeof interaction.responseMessageId === "string" && removedIdSet.has(interaction.responseMessageId)
      const hitTurn = typeof interaction.responseTurnId === "string" && removedTurnIdSet.has(interaction.responseTurnId)
      if (!hitMessage && !hitTurn) continue
      if (mode === "withdraw" && await interactionCanReopen(tx, userId, conversation, interaction)) {
        const { responseTurnId: _responseTurnId, responseMessageId: _responseMessageId, responseHash: _responseHash, ...rest } = interaction
        await tx.chatTurn.update({
          where: { id: turn.id },
          data: { status: "waiting_user", interaction: { ...rest, state: "pending" } as unknown as Prisma.InputJsonValue },
        })
      } else {
        await tx.chatTurn.update({
          where: { id: turn.id },
          data: { interaction: { ...interaction, state: "skipped" } as unknown as Prisma.InputJsonValue },
        })
      }
    }

    if (removedTurnIds.length) await tx.chatTurn.deleteMany({ where: { id: { in: removedTurnIds } } })
    if (removedIds.length) await tx.message.deleteMany({ where: { id: { in: removedIds } } })

    const latest = await tx.chatTurn.findFirst({
      where: { conversationId },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: { id: true },
    })
    return { removed: removedIds.length, latestRemainingTurnId: latest?.id ?? null }
  }, CHAT_TRANSACTION_OPTIONS)
}
