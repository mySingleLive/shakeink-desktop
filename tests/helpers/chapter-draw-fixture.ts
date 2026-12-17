import { randomUUID } from "node:crypto"
import { prisma } from "../../src/lib/db"
import { validatePlanning } from "../../src/lib/planning/domain"
import { getStoryWorkflow, updateStoryWorkflow } from "../../src/lib/services/story-workflow"
import { storyJson } from "../../src/lib/services/story-artifacts"
import type { Prisma } from "../../src/generated/prisma/client"

export interface DrawReadyChapter {
  novelId: string
  chapterId: string
  firstChapterId: string
  expectedVersion: number
}

/**
 * 抽卡就绪夹具：叙事卡 ready、资料齐备、章纲已评审并经作者认可。
 * 必须在数据库上下文内、且在聊天执行作用域之外调用（写入走执行门控）。
 * 目标章固定为第二章，避开首章首次抽卡的伏笔前置。
 */
export async function seedDrawReadyChapter(options: { userId?: string; title?: string; style?: string; status?: "OUTLINE" | "REVIEWED"; withCards?: boolean } = {}): Promise<DrawReadyChapter> {
  const userId = options.userId ?? "local-author"
  const status = options.status ?? "REVIEWED"
  const withCards = options.withCards ?? true
  const novel = await prisma.novel.create({ data: { title: options.title ?? "抽卡验证作品", userId } })
  const world = await prisma.world.create({ data: { novelId: novel.id, name: "青岚界", description: "灵气复苏的边陲小界，宗门林立，矿脉深处埋着旧纪元的传承。" } })
  await prisma.setting.create({ data: { novelId: novel.id, name: "文风", type: "STYLE", worldId: null, content: { style: options.style ?? "冷峻克制，短句为主，重动作与对话，少铺陈。" } } })
  const volume = await prisma.volume.create({ data: { novelId: novel.id, index: 1, title: "第一卷", summary: "主角被逐后在矿洞觉醒传承。" } })
  const first = await prisma.chapter.create({ data: { volumeId: volume.id, index: 1, title: "第一章 逐出山门", outline: "主角被逐出宗门。", status: "REVIEWED" } })
  const chapter = await prisma.chapter.create({ data: { volumeId: volume.id, index: 2, title: "第二章 矿洞异响", outline: "主角在矿洞深处听见异响，传承浮现。", status } })

  const planning = validatePlanning({
    worlds: [{ id: "wl", name: "主线世界", worldId: world.id }],
    lines: [{ id: "nl", name: "主叙事线", primary: true }],
    events: [
      { id: "ev1", line: "wl", title: "主角被逐", fact: "主角被诬陷偷盗灵石，逐出山门。", time: { kind: "exact", value: 0 } },
      { id: "ev2", line: "wl", title: "矿洞觉醒", fact: "主角在废弃矿洞深处触到旧纪元传承。", time: { kind: "exact", value: 48 } },
    ],
    volumes: [{ id: "vol", line: "nl", title: "第一卷" }],
    chapters: [
      { id: first.id, line: "nl", volume: "vol", title: first.title, order: 0, wordMin: 300, wordBudget: 800 },
      { id: chapter.id, line: "nl", volume: "vol", title: chapter.title, order: 1, wordMin: 300, wordBudget: 800 },
    ],
    cards: withCards ? [
      { id: "card-a", line: "nl", title: "矿洞异响", type: "event", chapter: chapter.id, wordBudget: 400,
        tellings: [{ id: "t-a", narrator: "主角", intent: "写主角独自下到矿洞，听见石壁后的异响。",
          refs: [{ line: "wl", event: "ev2", reveal: "石壁后有东西在回应他的呼吸。" }],
          beats: [{ type: "环境", summary: "矿洞潮湿幽深，灯火摇晃。" }, { type: "事件", summary: "石壁后传来规律的敲击声。" }] }] },
      { id: "card-b", line: "nl", title: "传承浮现", type: "event", chapter: chapter.id, wordBudget: 400,
        tellings: [{ id: "t-b", narrator: "主角", intent: "写传承浮现，主角做出伸手的决定。",
          refs: [{ line: "wl", event: "ev2", reveal: "旧纪元传承在石壁上显形。" }],
          beats: [{ type: "人物", summary: "主角压下恐惧，伸手按向石壁。" }, { type: "对话", summary: "石壁内传出苍老的问话，主角作答。" }] }] },
    ] : [],
  })
  await prisma.planningDocument.create({ data: { novelId: novel.id, version: 1, data: planning as unknown as Prisma.InputJsonValue } })

  const scope = { userId, novelId: novel.id }
  await updateStoryWorkflow(scope, { expectedVersion: 0, phase: "writing", brief: "主角被逐出山门后在矿洞觉醒旧纪元传承。", writingMode: "chapter", targetChapters: 2, targetWords: 800 })
  const view = (await getStoryWorkflow(scope))!
  const key = `chapter-outline:${chapter.id}`
  const hash = view.artifacts.find(artifact => artifact.key === key)?.evidenceHash
  if (!hash) throw new Error("夹具章纲产物必须存在")
  await prisma.storyWorkflow.update({ where: { novelId: novel.id }, data: {
    checkpoints: storyJson({ ...view.checkpoints, [key]: { hash, score: 90, passed: true, summary: "夹具：本章大纲当前版本已评审通过", issues: [], dimensions: [], at: new Date().toISOString(), iteration: 1, reviewPolicy: "ai" } }),
    approvals: storyJson({ ...view.approvals, [key]: { hash, at: new Date().toISOString(), messageId: randomUUID() } }),
  } })
  const verified = (await getStoryWorkflow(scope))!
  if (verified.checkpoints[key]?.hash !== hash || verified.approvals[key]?.hash !== hash) throw new Error("夹具章纲认可指纹不一致")

  return { novelId: novel.id, chapterId: chapter.id, firstChapterId: first.id, expectedVersion: chapter.version }
}
