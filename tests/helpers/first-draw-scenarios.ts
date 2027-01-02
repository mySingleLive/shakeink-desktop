import { randomUUID } from "node:crypto"
import type { Prisma } from "../../src/generated/prisma/client"
import { prisma } from "../../src/lib/db"
import { validatePlanning, type NarrativeTelling } from "../../src/lib/planning/domain"
import { storyJson } from "../../src/lib/services/story-artifacts"
import { getStoryWorkflow, updateStoryWorkflow } from "../../src/lib/services/story-workflow"
import { countChineseWords } from "../../src/lib/text"

type Scenario = {
  title: string
  world: string
  style: string
  narrator: string
  previous?: { title: string; outline: string; content: string }
  chapter: string
  outline: string
  wordMin: number
  wordBudget: number
  cards: {
    title: string
    intent: string
    reveal: string
    withheld?: string
    plant?: { title: string; clue: string; truth: string }
    beats: NarrativeTelling["beats"]
    wordBudget: number
  }[]
}

// 755 留出组。与开发组使用相同的资料、叙事卡、章纲评审和认可门禁。
const scenarios: Record<"B" | "C", Scenario> = {
  B: {
    title: "改衣铺",
    world: "当代县城。母亲在菜场旁租了间铺子替人改衣服，女儿在外地上班。",
    style: "女儿第一人称，家常口吻，带一点自嘲。",
    narrator: "女儿（我）",
    chapter: "第一章 退租",
    outline: "我回家帮母亲退铺，才知道她还接了活。我们商量出一个交铺的办法。",
    wordMin: 900, wordBudget: 1600,
    cards: [
      {
        title: "留到月底", wordBudget: 850,
        intent: "我想今天就把铺子交还房东，母亲想做完手上的活。",
        reveal: "我只请了这一天假。母亲还欠人家三条没改完的裤子。",
        beats: [
          { type: "事件", summary: "我约好了房东来收钥匙，进门却见母亲还在给客人量裤长。" },
          { type: "对话", summary: "我想赶晚班车，母亲要留到月底，说三条裤子都已经收了钱。" },
          { type: "人物", summary: "我提议把钱退给客人，母亲让我自己找找收据，算算该退多少。" },
        ],
      },
      {
        title: "收据", wordBudget: 750,
        intent: "我翻过存根，跟母亲重新分派交铺的事。",
        reveal: "我答应再回来一趟，母亲答应不再接新活。",
        withheld: "旧收据的来历。",
        plant: { title: "旧收据", clue: "存根里夹着一张写着我小名的旧收据。", truth: "当年母亲用女儿的小名替邻居寄存了一件嫁衣。" },
        beats: [
          { type: "事件", summary: "我在存根里看见一张写着我小名的旧收据，房东这时到了。" },
          { type: "对话", summary: "母亲答应不再接单。我答应周末回来搬机器，跟房东改约月底交钥匙。" },
        ],
      },
    ],
  },
  C: {
    title: "远端值班",
    world: "月背勘探站靠中继星与地球联系。每次过境只有一个高速信道，既可传地质数据，也能传救援车的实时画面。站内低速通话独立运行。",
    style: "第三人称限知，跟随值班调度员许宁，叙述沉稳，技术细节准确。",
    narrator: "许宁",
    previous: {
      title: "第一章 换班",
      outline: "许宁接班时，东区勘探队报告一人摔伤。",
      content: "交班的人还没走出调度室，东区的通话就插了进来。许宁听出是老吴。他说小贺摔了一跤，站不起来了。\n\n“车派了吗？”许宁问。\n\n没人答她。她把耳机往耳朵上按了按。",
    },
    chapter: "第二章 过境",
    outline: "许宁中断地质数据回传，把高速信道让给救援车，赶在中继星离开前引车抵达伤员身边。",
    wordMin: 1800, wordBudget: 3000,
    cards: [
      {
        title: "等回话", wordBudget: 900,
        intent: "许宁要先弄清救援车为什么还没到。",
        reveal: "车已出发，在岔路口停下。地球上的驾驶员看不到实景。",
        beats: [
          { type: "对话", summary: "耳机里终于传来老吴的答复，车派了，东区一直没等到。" },
          { type: "动作", summary: "许宁调出定位，发现救援车停在新旧两条便道的岔口。" },
          { type: "事件", summary: "地面驾驶员发来文字请求，车载旧地图上没有新路，他需要实时画面。" },
        ],
      },
      {
        title: "停传", wordBudget: 1100,
        intent: "许宁决定由自己承担延迟交付勘探数据的责任。",
        reveal: "过境时间不够两边用。停传后整批数据要等下次过境重新发送。",
        beats: [
          { type: "分析", summary: "许宁核对剩余过境时间和地质数据的传输进度，来不及等这批发完。" },
          { type: "对话", summary: "地质组提醒她这批数据不能断点续传，错过本班就赶不上评审。" },
          { type: "动作", summary: "许宁在调度记录里签名，停掉数据回传，把高速信道切给救援车。" },
        ],
      },
      {
        title: "新路", wordBudget: 1000,
        intent: "许宁协助驾驶员选路，等东区确认车已抵达。",
        reveal: "车赶在中继星离开前到了，地质数据仍在待发队列。",
        withheld: "小贺的诊断结果和摔伤原因。",
        beats: [
          { type: "对话", summary: "许宁向老吴问清新路的标志，把路口特征发给驾驶员。" },
          { type: "事件", summary: "车从岔口转上新路，许宁跟着定位等到老吴报车已到小贺身边。" },
          { type: "动作", summary: "中继星离开，许宁把未发完的整批数据重新排进下一班的队列。" },
        ],
      },
    ],
  },
}

export async function seedFirstDrawScenario(group: "B" | "C"): Promise<{ novelId: string; chapterId: string; expectedVersion: number }> {
  const sample = scenarios[group]
  const userId = "local-author"
  const { id: novelId } = await prisma.novel.create({ data: { userId, title: sample.title } })
  const world = await prisma.world.create({ data: { novelId, name: sample.title, description: sample.world } })
  await prisma.setting.create({ data: { novelId, type: "STYLE", name: "文风", content: { style: sample.style } } })
  const volume = await prisma.volume.create({ data: { novelId, index: 1, title: "第一卷", summary: sample.outline } })
  const previous = sample.previous && await prisma.chapter.create({ data: {
    volumeId: volume.id, index: 1, ...sample.previous, status: "WRITTEN", wordCount: countChineseWords(sample.previous.content),
  } })
  const chapter = await prisma.chapter.create({ data: {
    volumeId: volume.id, index: previous ? 2 : 1, title: sample.chapter, outline: sample.outline, status: "REVIEWED",
  } })

  const events = [], cards = []
  for (const [order, card] of sample.cards.entries()) {
    const event = `ev${order}`
    const materialRefs = []
    if (card.plant) {
      const { title, clue, truth } = card.plant
      const { id } = await prisma.foreshadow.create({ data: { novelId, title, content: truth } })
      materialRefs.push({ kind: "foreshadow", id, role: "plant", note: clue })
    }
    events.push({ id: event, line: "wl", title: card.title, fact: card.reveal, materialRefs, time: { kind: "exact", value: order / 60 } })
    cards.push({
      id: `card${order}`, line: "nl", order, chapter: chapter.id, title: card.title, wordBudget: card.wordBudget,
      tellings: [{
        id: `telling${order}`, narrator: sample.narrator, reliability: "角色有限事实", intent: card.intent, materialRefs,
        refs: [{ line: "wl", event, reveal: card.reveal, withheld: card.withheld }], beats: card.beats,
      }],
    })
  }
  const planning = validatePlanning({
    worlds: [{ id: "wl", name: "主线世界", worldId: world.id }],
    lines: [{ id: "nl", name: "主叙事线", primary: true }],
    volumes: [{ id: "vol", line: "nl", title: volume.title }],
    chapters: (previous ? [previous, chapter] : [chapter]).map(({ id, title }, order) => ({
      id, title, order, line: "nl", volume: "vol", wordMin: sample.wordMin, wordBudget: sample.wordBudget,
    })),
    events, cards,
  })
  await prisma.planningDocument.create({ data: { novelId, version: 1, data: planning as unknown as Prisma.InputJsonValue } })

  const scope = { userId, novelId }
  await updateStoryWorkflow(scope, {
    expectedVersion: 0, phase: "writing", brief: sample.outline, writingMode: "chapter",
    targetChapters: chapter.index, targetWords: sample.wordBudget,
  })
  const view = (await getStoryWorkflow(scope))!
  const key = `chapter-outline:${chapter.id}`
  const hash = view.artifacts.find(artifact => artifact.key === key)?.evidenceHash
  if (!hash) throw new Error("夹具章纲产物必须存在")
  const at = new Date().toISOString()
  await prisma.storyWorkflow.update({ where: { novelId }, data: {
    checkpoints: storyJson({ ...view.checkpoints, [key]: { hash, score: 90, passed: true, summary: "夹具章纲已评审", issues: [], dimensions: [], at, iteration: 1, reviewPolicy: "ai" } }),
    approvals: storyJson({ ...view.approvals, [key]: { hash, at, messageId: randomUUID() } }),
  } })
  return { novelId, chapterId: chapter.id, expectedVersion: chapter.version }
}
