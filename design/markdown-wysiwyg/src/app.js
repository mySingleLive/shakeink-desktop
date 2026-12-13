// docs/630 design prototype: review scenes. All sample texts are placeholders for review and never enter the product.
import { createEditor } from "./main.js"

const WORLD = `# 沧澜界

沧澜界由**九州**与环绕其外的*无尽海*组成，灵气自北向南逐渐稀薄。

## 地理

- 北境：终年积雪，宗门林立
- 中州：王朝都城所在，商路汇聚
- 南疆：瘴气弥漫，~~无人居住~~ 散居着古老部族

> 「海的尽头没有岸，只有更深的海。」——渔民谚语

## 势力对照

| 势力 | 所在 | 立场 |
| --- | --- | --- |
| 天衡宗 | 北境 | **守序** |
| 赤霄王朝 | 中州 | 中立 |

---

修行境界依次为：\`炼气\`、\`筑基\`、\`金丹\`。详见 [力量体系](setting://power)。
`

const SETTING = `## 灵脉

灵脉是大地之下流动的灵气通道，**主脉**贯穿九州，*支脉*如蛛网散开。

1. 主脉断裂会引发大范围灵气枯竭
2. 支脉可被宗门以阵法截留
3. 灵脉交汇处称为「灵眼」

### 待补充

- [x] 主脉走向图
- [ ] 灵眼的数量与分布

## 灵眼

灵眼是灵脉交汇之处，灵气浓度可达寻常地界的十倍以上。九州已知的灵眼多被宗门占据，作为山门或闭关之所。

| 灵眼 | 所在 | 占据者 | 状态 |
| --- | --- | --- | --- |
| 雪顶 | 北境 | 天衡宗 | 稳定 |
| 潮心 | 无尽海 | 玄水阁 | 随潮涨落 |
| 墨池 | 中州 | 青崖书院 | 渐衰 |
| 无名 | 南疆 | 不明 | 未探明 |

灵眼并非永久不变。主脉改道或被截留过多时，灵眼会逐渐黯淡，最终闭合；新的灵眼也可能在别处悄然出现。

## 截留之术

宗门以阵法截留支脉，引灵气入山门。截留越多，下游的灵气越稀薄，因此九州会盟定有截留的上限。

\`\`\`mermaid
flowchart LR
  A[主脉] --> B{灵眼}
  B -->|截留| C[宗门山门]
  B -->|顺流| D[下游九州]
  C -.->|截留过多| E((枯竭))
\`\`\`

> 「取一分，还一分，灵脉方能长流。」——天衡宗戒律

1. 小截：只引支脉末梢，不影响下游
2. 中截：需会盟许可，每三潮复核一次
3. 大截：截断整条支脉，九州明令禁止

## 枯竭

主脉断裂后，下游会在数年内陷入灵气枯竭：草木凋零，修士修为停滞，凡人也会体弱多病。史书记载的两次大枯竭，都发生在王朝更替之际。

第一次大枯竭发生在第九潮末，起因是北境一场地动震断了主脉。南疆因此荒废百年，部族迁入深山，至今不与外界往来。

第二次大枯竭发生在第十一潮，传言是某个宗门私行大截所致，但始终没有定论。此后九州会盟才定下截留的上限。

## 灵脉与修行

修士吐纳的灵气来自脚下的灵脉。灵脉越近，修行越快，这也是宗门争夺灵眼的根本原因。

- 炼气：只能吸纳游离的灵气
- 筑基：可在灵眼附近引气入体
- 金丹：能短暂感知灵脉的走向

据说修为极高的人可以凭一己之力修补断裂的支脉，但近三潮以来，没有人做到过。

## 宗门名录

| 宗门 | 所在 | 立场 | 擅长 |
| --- | --- | --- | --- |
| 天衡宗 | 北境 | 守序 | 阵法 |
| 玄水阁 | 无尽海 | 中立 | 御舟 |
| 青崖书院 | 中州 | 中立 | 典籍 |
| 赤霄王朝 | 中州 | 守序 | 兵法 |
| 寒山寺 | 北境 | 中立 | 禅定 |
| 落霞宫 | 中州 | 中立 | 音律 |
| 百草谷 | 南疆 | 中立 | 医药 |
| 铁衣门 | 北境 | 守序 | 炼器 |
| 万象楼 | 中州 | 中立 | 情报 |
| 归墟岛 | 无尽海 | 混乱 | 秘术 |
| 蛊铃寨 | 南疆 | 混乱 | 蛊术 |
| 星罗观 | 中州 | 守序 | 观星 |

名录按宗门立派先后排列，最后一次修订在第十二潮会盟之后。
`

const FORESHADOW = `少年在旧庙里捡到的**半块玉佩**，背面刻着残缺的纹样。

第三卷揭示：纹样与天衡宗禁地石门上的印记相同。`
const FORESHADOW_NOTE = `- 第 12 章首次出现
- 第 40 章前不要点破`

const TELLING = `从**守关老兵**的视角，讲述北境失守前最后一夜：他看见了什么，又选择不说什么。`

const PROSE = `风从关外吹进来，带着雪的气味。

老兵把信压在酒坛底下，没有拆。他知道里面写着什么，也知道写信的人已经不在了。

城楼上的灯一盏接一盏熄灭，只剩**北门**那一盏，还在风里晃。`

const REQUEST = `主线：少年**寻找父亲下落**，第一卷结束时得知父亲曾是天衡宗弟子。`

export const SCENES = {
  world: {
    tab: "世界观 · 沧澜界", crumb: "作品 / 世界观",
    build(host) {
      const head = document.createElement("div"); head.className = "panel-head"
      head.innerHTML = `<input class="field" value="沧澜界" aria-label="世界名称"><span class="save muted">已保存</span>`
      host.appendChild(head)
      const area = document.createElement("div"); area.className = "panel-fill"; host.appendChild(area)
      createEditor(area, { value: WORLD, height: "100%", comments: true, ai: true, placeholder: "写下这个世界的基本面貌：时代、地理、规则、基调……", initialComments: [] , label: "世界观介绍" })
    },
  },
  setting: {
    tab: "设定 · 灵脉", crumb: "作品 / 设定 / 灵脉",
    build(host) {
      const head = document.createElement("div"); head.className = "panel-head"
      head.innerHTML = `<input class="field" value="灵脉" aria-label="设定名称"><span class="chip">文本设定</span><span class="save muted">已保存</span>`
      host.appendChild(head)
      const area = document.createElement("div"); area.className = "panel-fill"; host.appendChild(area)
      createEditor(area, { value: SETTING, height: "100%", comments: true, ai: true, label: "设定内容" })
    },
  },
  foreshadow: {
    tab: "伏笔 · 半块玉佩", crumb: "作品 / 伏笔",
    build(host) {
      host.classList.add("scroll")
      host.innerHTML = `<div class="form-row"><label>伏笔名称</label><input class="field" value="半块玉佩"></div><div class="form-label">内容</div>`
      createEditor(host, { value: FORESHADOW, height: "256px", ai: true, label: "伏笔内容" })
      const l = document.createElement("div"); l.className = "form-label"; l.textContent = "备注"; host.appendChild(l)
      createEditor(host, { value: FORESHADOW_NOTE, height: "160px", ai: true, label: "伏笔备注" })
      const s = document.createElement("div"); s.className = "form-actions"; s.innerHTML = `<button class="btn ghost">取消</button><button class="btn primary">保存</button>`; host.appendChild(s)
    },
  },
  planning: {
    tab: "叙事规划", crumb: "作品 / 叙事规划 / 北境失守",
    build(host) {
      host.classList.add("scroll")
      host.innerHTML = `<div class="form-row"><label>视角</label><input class="field" value="守关老兵"><button class="link">移除此视角</button></div>`
      createEditor(host, { value: TELLING, height: "220px", ai: true, placeholder: "从这个视角讲什么…", label: "从这个视角讲什么" })
      const d = document.createElement("details"); d.innerHTML = "<summary>引用与讲述设置</summary>"; host.appendChild(d)
    },
  },
  prose: {
    tab: "试验场 · 样文", crumb: "作品 / 试验场 / 北门之夜",
    build(host) {
      const head = document.createElement("div"); head.className = "panel-head"
      head.innerHTML = `<span class="muted">样文</span><span class="grow"></span><button class="btn ghost">重新生成样文</button>`
      host.appendChild(head)
      const area = document.createElement("div"); area.className = "panel-fill"; host.appendChild(area)
      createEditor(area, { value: PROSE, height: "100%", ai: true, placeholder: "样文", label: "样文" })
    },
  },
  request: {
    tab: "创作流程", crumb: "AI 对话 / 这一步做什么？",
    build(host) {
      host.classList.add("scroll")
      host.innerHTML = `<div class="form-label">创作要求 <span class="muted">选填 · 留空由 AI 补全</span></div>`
      createEditor(host, { value: REQUEST, height: "210px", ai: false, label: "创作要求",
        enterRuns: () => { const t = document.getElementById("toast"); t.textContent = "开始任务（示意）"; t.classList.add("on"); setTimeout(() => t.classList.remove("on"), 1500) } })
      const p = document.createElement("p"); p.className = "muted small"; p.textContent = "Enter 开始任务 · Shift+Enter 换行"; host.appendChild(p)
    },
  },
}

function show(key) {
  const scene = SCENES[key]
  document.querySelectorAll(".review [data-scene]").forEach(b => b.classList.toggle("on", b.dataset.scene === key))
  document.getElementById("tab-title").textContent = scene.tab
  document.getElementById("crumb").textContent = scene.crumb
  const host = document.getElementById("panel"); host.innerHTML = ""; host.className = "panel"
  scene.build(host)
  document.body.dataset.current = key
}

function wire() {
  document.querySelectorAll(".review [data-scene]").forEach(b => b.addEventListener("click", () => show(b.dataset.scene)))
  document.querySelectorAll(".review [data-theme]").forEach(b => b.addEventListener("click", () => {
    document.body.classList.remove("paper", "ink"); document.body.classList.add(b.dataset.theme)
    document.querySelectorAll(".review [data-theme]").forEach(x => x.classList.toggle("on", x === b)); show(document.body.dataset.current)
  }))
  document.querySelectorAll(".review [data-model]").forEach(b => b.addEventListener("click", () => {
    document.body.dataset.model = b.dataset.model; document.querySelectorAll(".review [data-model]").forEach(x => x.classList.toggle("on", x === b))
  }))
  document.querySelectorAll(".review [data-width]").forEach(b => b.addEventListener("click", () => {
    document.body.dataset.width = b.dataset.width; document.querySelectorAll(".review [data-width]").forEach(x => x.classList.toggle("on", x === b)); show(document.body.dataset.current)
  }))
  document.querySelectorAll(".review [data-platform]").forEach(b => b.addEventListener("click", () => {
    document.body.dataset.platform = b.dataset.platform; document.querySelectorAll(".review [data-platform]").forEach(x => x.classList.toggle("on", x === b))
  }))
  show("world")
}
wire()
