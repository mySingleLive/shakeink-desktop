import assert from "node:assert/strict"
import test from "node:test"
import { expect, type Locator } from "@playwright/test"
import { bundle, scenario, useBrowser as registerBrowser } from "../helpers/markdown-live-fixture"

// Real component and shared CodeMirror/Monaco editors. Only HTTP responses and desktop bridge are fixtures.
const built = bundle("character-profile", String.raw`
import {CharacterPanel} from './src/components/content/CharacterPanel'
import {SettingContentEditor} from './src/components/content/SettingContentEditor'
import {MarkdownEditor} from './src/components/editor/MarkdownEditor'
import {useStagedChangesStore} from './src/stores/staged-changes'
import {useTabsStore} from './src/stores/tabs'
import {StagedInterceptionBootstrap} from './src/components/content/StagedSaveSurface'
f.character={id:'c',novelId:'n',version:7,name:'冬青',roleType:'PROTAGONIST',age:'二十四',gender:'女',occupation:'送信人',
 aliases:['青'],bio:'角色简介',personality:'## 初见\n\n> 送来**一封信**\n\n|时间|地点|\n|-|-|\n|秋天|山门|',
 height:'',weight:'',build:'',faceShape:'',appearance:'',clothing:'',tastes:'',habits:'',
 catchphrase:'',dialogueStyle:'',sampleDialogue:'',desires:'',fears:'',abilities:'',backstory:'',growthArc:'',
 personalityTags:[],relationships:[],arcStages:[],motivations:[],attributes:[],beliefs:{},bigFive:null,
 avatarUrl:'data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=', avatarCrop:{x:0,y:0,w:.5,h:.5}}
f.localFetch=originalFetch
f.staged=()=>Object.values(useStagedChangesStore.getState().batches).flatMap(b=>b.changes.map(c=>c.request.body))
f.tabs=()=>useTabsStore.getState().tabs
f.routes.push(async (method,path)=>{
 if(path==='/api/novels/n/characters')return Response.json({characters:[f.character]})
 if(path==='/api/novels/n/characters/assist')return Response.json({text:f.answer})
 if(path==='/api/novels/n/attributes')return Response.json({definitions:[]})
})
f.open=(width=710,readOnly=false)=>f.render(<><StagedInterceptionBootstrap/><CharacterPanel novelId="n" refId="c" readOnly={readOnly}/></>,{width,height:760})
f.normalGrow=()=>f.render(<MarkdownEditor live={{grow:{min:100}}} value="短文" onChange={()=>{}} />)
f.compare=()=>f.render(<>
  <CharacterPanel novelId="n" refId="c"/>
  <div id="style" style={{position:"absolute",left:800,width:640,height:760,overflow:"auto"}}>
    <SettingContentEditor settingType="STYLE" onChange={()=>{}}
      value={{style:f.character.personality,referenceCases:"",dialogueMark:"DOUBLE_QUOTE",innerDialogueMark:"NONE"}}
      commentsTarget={{novelId:"n",targetType:"SETTING",targetId:"style"}} />
  </div>
</>,{width:710,height:760})
`)
registerBrowser()

async function expectCompact(editor: Locator) {
  const { height, line, space } = await editor.evaluate(el => {
    const body = getComputedStyle(el.querySelector(".cm-content")!)
    return { height: el.clientHeight, line: parseFloat(body.lineHeight),
      space: parseFloat(body.paddingTop) + parseFloat(body.paddingBottom) }
  })
  assert.ok(height <= 130 && height - space >= line * 1.65 && height - space <= line * 3.1,
    `短字段高 ${height}，行高 ${line}，上下留白 ${space}`)
}

test("688 短简介点开后可编辑，点击标题、姓名或另一编辑器恢复摘要，目标仍可操作", () => scenario(built, {
  mount: "f.character.bio='**冬青**常在傍晚送来山外的信。'; f.open()",
}, async ({page, insert, ev}) => {
  const summary = page.locator("[data-character-summary]")
  const editor = page.locator(".character-bio [data-live-editor]")
  const input = editor.locator(".cm-content")
  await expect(summary).toHaveText("冬青常在傍晚送来山外的信。")
  await summary.click()
  await expect(input).toBeFocused()
  await expectCompact(editor)
  await editor.getByRole("button", {name:"预览", exact:true}).click()
  await expect(input).toBeVisible()
  await page.locator(".character-bio .character-field-label").click()
  await expect(summary).toBeVisible()
  await expect(input).toBeHidden()
  assert.deepEqual(await ev("f.staged()"), [])
  await summary.click()
  await expect(input).toBeFocused()
  await insert("清晨")
  const name = page.getByLabel("姓名", {exact:true})
  await name.click()
  await expect(summary).toContainText("清晨")
  await expect(name).toBeFocused()
  await expect.poll(() => ev("f.staged().map(c=>c.bio.includes('清晨'))")).toEqual([true])
  await summary.click()
  await expect(input).toBeFocused()
  await page.keyboard.press("ControlOrMeta+z")
  await expect(input).not.toContainText("清晨")
  const other = page.locator('[data-character-markdown="人物描述"] .cm-content')
  await other.locator(".cm-line").first().click()
  await expect(input).toBeHidden()
  await expect(other).toBeFocused()
}))

test("688 空简介和长简介能收起，自己的选区与插图菜单不会误收起", () => scenario(built, {
  mount: "f.character.bio=''; f.open(328)",
}, async ({page, insert}) => {
  const summary = page.locator("[data-character-summary]")
  const editor = page.locator(".character-bio [data-live-editor]")
  await summary.click()
  await expect(editor.locator(".cm-content")).toBeFocused()
  await insert("清晨送信。".repeat(23))
  await page.keyboard.press("ControlOrMeta+a")
  await page.locator('.selection-ai-card [data-fmt="bold"]').click()
  await expect(editor).toBeVisible()
  await page.getByLabel("姓名", {exact:true}).click()
  await expect(summary).toBeVisible()
  assert.ok(await summary.evaluate(el => el.clientHeight <= 3 * parseFloat(getComputedStyle(el).lineHeight) + 1))
  await page.getByRole("button", {name:"编辑简介"}).click()
  await editor.getByRole("button", {name:"插入图表"}).click()
  await page.locator(".md-insert-menu [data-diagram]").first().click()
  await expect(editor).toBeVisible()
  await page.locator(".character-basics .character-field-label").first().click()
  await expect(summary).toBeVisible()
  await expect(editor).toBeHidden()
}))

test("688 窄栏长文换行撑开，删除内容后还原短字段高度", () => scenario(built, {
  mount: "f.character.personality=''; f.open(328)",
}, async ({page, insert}) => {
  const editor = page.locator('[data-character-markdown="人物描述"] [data-live-editor]')
  await expectCompact(editor)
  const height = () => editor.evaluate(el => el.clientHeight)
  const initial = await height()
  await editor.locator(".cm-content").click()
  await insert("她在晨光里走过石桥，挨家挨户地送信。".repeat(15))
  await expect.poll(height).toBeGreaterThan(320)
  assert.ok(await editor.locator(".cm-scroller").evaluate(el => el.scrollHeight <= el.clientHeight + 1))
  await page.keyboard.press("ControlOrMeta+a")
  await page.keyboard.press("Backspace")
  await expect.poll(height).toBe(initial)
}))

test("688 简介在代码和分屏下收起后重新获得编辑焦点，角色类型菜单不受影响", () => scenario(built, {
  mount: "f.open()",
}, async ({page, ev}) => {
  const summary = page.locator("[data-character-summary]")
  const editor = page.locator(".character-bio [data-live-editor]")
  await summary.click()
  for (const name of ["代码", "分屏"]) {
    await editor.hover()
    await editor.getByRole("button", {name, exact:true}).click()
    await page.waitForFunction("f.monaco()?.hasTextFocus()")
    await page.locator(".character-role-select").click()
    await expect(page.getByRole("listbox")).toBeVisible()
    await expect(summary).toBeVisible()
    await page.keyboard.press("Escape")
    await summary.click()
    await expect.poll(() => ev("f.monaco().hasTextFocus()")).toBe(true)
  }
}))

test("688 代码和分屏随输入增高，撤回长文后恢复高度", () => scenario(built, {
  mount: "f.character.personality='短文'; f.open()",
}, async ({page, ev}) => {
  const editor = page.locator('[data-character-markdown="人物描述"] [data-live-editor]')
  const height = () => editor.evaluate(el => el.clientHeight)
  for (const name of ["代码", "分屏"]) {
    await editor.hover()
    await editor.getByRole("button", {name, exact:true}).click()
    await page.waitForFunction("!!f.monaco()?.getModel() && f.monaco().getLayoutInfo().height > 0")
    await editor.locator(".monaco-editor").first().waitFor({state:"visible"})
    await expect.poll(height).toBeLessThan(130)
    const initial = await height()
    await ev('window.monacoType(0, "路过石桥。\\n".repeat(22))')
    await page.waitForFunction("f.monaco().getModel().getLineCount() > 20")
    await expect.poll(height).toBeGreaterThan(320)
    await ev("f.monaco().trigger('test','undo',null)")
    await expect.poll(height).toBe(initial)
  }
}))

test("688 未开启紧凑布局的通用自适应编辑器保留原始留白", () => scenario(built, {
  mount: "f.normalGrow()",
}, async ({page, ev}) => {
  await expect(page.locator(".cm-content")).toHaveCSS("padding-bottom", "64px")
  await page.locator("[data-live-editor]").hover()
  await page.getByRole("button", {name:"代码",exact:true}).click()
  await page.waitForFunction("!!f.monaco()?.getModel()")
  assert.deepEqual(await ev("f.monaco().getRawOptions().padding"), {top:22,bottom:60})
}))

async function editorLayout(root: Locator) {
  await root.locator(".cm-content").focus()
  await expect(root.getByRole("toolbar", {name:"编辑器视图"})).toHaveCSS("opacity", "1")
  return root.evaluate(el => {
    const shell = el.closest(".md-live-shell")!
    const body = getComputedStyle(el.querySelector(".cm-content")!)
    const frame = getComputedStyle(el)
    const toolbar = el.querySelector(".md-float-tools")!
    const tools = toolbar.getBoundingClientRect(), box = el.getBoundingClientRect()
    const heading = el.querySelector(".cm-md-h")!
    const marker = getComputedStyle(heading, "::before")
    return {
      height: box.height, width: box.width, border: frame.border, radius: frame.borderRadius,
      background: frame.backgroundColor, overflow: frame.overflow, outline: getComputedStyle(shell).outline,
      gutters: [body.paddingLeft, body.paddingRight], font: body.font, color: body.color,
      toolbar: { top: tools.top - box.top, right: box.right - tools.right, background: getComputedStyle(toolbar).backgroundColor },
      heading: getComputedStyle(heading).paddingTop,
      marker: [heading.getAttribute("data-md-label"), marker.marginRight, marker.width],
      table: getComputedStyle(el.querySelector("table")!).display,
    }
  })
}

test("682-1 人物描述与文风在相同宽度和主题下使用一致的正文、外框和浮动工具栏", () => scenario(built, {
  setup: "f.setBody('serif',16,1.8)", mount: "f.compare()", ready: "!!document.querySelector('.character-group table')",
  viewport: { width: 1600, height: 900 },
}, async ({page, ev, frames}) => {
  const section = page.locator('[data-character-section="人物描述"]')
  const editor = section.locator("[data-live-editor]")
  const reference = page.locator("#style [data-live-editor]").first()
  for (const [theme,width] of [["paper",710],["paper",328],["ink",328],["ink",710]] as const) {
    await ev(`f.setTheme("${theme}")`)
    await page.locator("#panel").evaluate((el,w) => { el.style.width = w + "px" },width)
    const available = (await section.boundingBox())!.width
    await page.locator("#style").evaluate((el,w) => { el.style.width = w + "px" },available)
    await frames()
    await editor.evaluate(el => el.scrollIntoView({block:"center"}))
    const { height: originalHeight, ...expected } = await editorLayout(reference)
    const { height, ...actual } = await editorLayout(editor)
    assert.deepEqual(actual, expected, theme + " " + width)
    assert.ok(originalHeight >= 320 && expected.toolbar.top >= 0)
    assert.ok(height >= 80 && await editor.evaluate(el => el.scrollHeight <= el.clientHeight + 1))
    assert.equal(await section.evaluate(el => el.scrollWidth <= el.clientWidth), true)
  }
  await expect(section.locator(".character-sheet,.character-md-count")).toHaveCount(0)
  await expect(section.locator(".md-live-auto")).toHaveCount(1)
}))

test("682-2 角色资料各页使用标准视图与选区工具，格式操作写回本字段", () => scenario(built, {
  mount: "f.open()",
}, async ({page, ev}) => {
  for (const [tab, count] of [["身份 · 外在",8],["心理",6],["能力",1]] as const) {
    await page.getByRole("tab", { name:tab, exact:true }).click()
    const editors = page.locator('[data-live-editor][data-live-ai="setting"]')
    await expect(editors).toHaveCount(count)
    await expect(editors.locator('.md-live-grid[data-view="preview"]')).toHaveCount(count)
    await expect(page.locator(".md-live-auto")).toHaveCount(count)
    await expect(page.locator(".character-md-count")).toHaveCount(0)
    for (const editor of (await editors.all()).slice(tab === "身份 · 外在" ? 1 : 0)) {
      await expectCompact(editor)
    }
    for (const name of ["插入图表","代码","分屏","预览"]) {
      await expect(editors.getByRole("button", {name,exact:true})).toHaveCount(count)
    }
  }
  const body = page.locator('[data-character-markdown="能力总述"] .cm-content')
  await body.click()
  await page.keyboard.insertText("辨认水纹")
  await page.keyboard.press("ControlOrMeta+a")
  await expect(page.locator(".selection-ai-card .selection-ai-toolbar")).toBeVisible()
  await page.locator('.selection-ai-card [data-fmt="bold"]').click()
  await expect.poll(() => ev("f.staged()[0]?.abilities")).toBe("**辨认水纹**")
  assert.equal(await ev("f.requests.some(r=>r.path.endsWith('/comments'))"),false)
}))

test("682-1 短文本切到代码与分屏时，角色和文风的输入区都能使用", () => scenario(built, {
  mount: "f.character.personality='短文'; f.compare()",
  ready: "!!document.querySelector('[data-character-section] .cm-content')",
  viewport: { width: 1600, height: 900 },
}, async ({page,frames}) => {
  const section = page.locator('[data-character-section="人物描述"]')
  const available = (await section.boundingBox())!.width
  await page.locator("#style").evaluate((el,w) => { el.style.width = w + "px" },available)
  const roots = [section.locator("[data-live-editor]"), page.locator("#style [data-live-editor]").first()]
  for (const name of ["代码", "分屏", "预览"]) {
    const heights = []
    for (const root of roots) {
      await root.hover()
      await root.getByRole("button", {name, exact:true}).click()
      if (name !== "预览") await root.locator(".monaco-editor").first().waitFor({state:"attached"})
      await frames()
      heights.push(await root.locator(name === "预览" ? ".md-live-preview" : ".md-live-code").evaluate(el => el.clientHeight))
    }
    assert.ok(heights[0] >= 72 && heights[0] <= 130 && heights[1] >= 318, `${name} 编辑区高度（角色、文风）为 ${heights}`)
  }
}))

test("C1 浏览、展开、切页、两主题、图片预览不产生暂存，跳转真实图片标签", () => scenario(built, {
  mount: "f.character.bio='**冬青**'.repeat(42); f.open()",
}, async ({ page, ev }) => {
  await expect(page.getByRole("tab")).toHaveCount(5)
  const description = page.locator('[data-character-markdown="人物描述"]')
  await expect(description.locator(".cm-md-quote")).toBeVisible()
  await expect(description.locator("table")).toBeVisible()
  await page.getByRole("button", { name: "展开全文", exact: true }).click()
  const bio = page.locator('[data-character-markdown="角色简介"]')
  await expect(bio.locator(".cm-md-strong").first()).toBeVisible()
  await expect(bio.locator(".cm-content")).toHaveCSS("padding", await description.locator(".cm-content").evaluate(el => getComputedStyle(el).padding))
  await page.getByRole("button", { name: "收起全文" }).first().click()
  await page.getByRole("button", { name: "查看头像" }).click()
  const popup = page.getByRole("dialog")
  await expect(popup.getByRole("img")).toBeVisible()
  await page.mouse.click(8, 8)
  await expect(popup).toBeHidden()
  await ev("f.setTheme('ink')")
  await page.locator("#panel").evaluate(e => { e.style.width = "328px" })
  for (const tab of ["身份 · 外在", "心理", "能力", "弧线", "身份 · 外在"]) {
    await page.getByRole("tab", { name: tab }).click()
    assert.equal(await ev("document.querySelector('#panel').scrollWidth"), 328)
  }
  const empty = page.getByRole("button", { name: "查看立绘" })
  await empty.hover()
  await expect(empty).toHaveCSS("cursor", "pointer")
  await empty.click()
  await popup.getByRole("button", { name: /生成立绘/ }).click()
  assert.equal(await ev("f.tabs().at(-1).imageKind"), "portrait")
  assert.deepEqual(await ev("f.staged()"), [])
}))

test("C2 中文编辑超限不截断不暂存，修正后保留焦点、撤销与模式切换", () => scenario(built, {
  mount: "f.open()",
}, async ({ page, ev, insert, cdp, frames }) => {
  const field = page.locator('[data-character-markdown="角色简介"]')
  const editable = field.locator(".cm-content")
  await page.locator("[data-character-summary]").click()
  await editable.click()
  await cdp.send("Input.imeSetComposition", { text: "青", selectionStart: 1, selectionEnd: 1 })
  await insert("青")
  await page.waitForFunction("f.staged()[0]?.bio.includes('青')")
  const accepted = await ev("f.staged()")
  await insert("秋日".repeat(160))
  await expect(field.getByText(/超出/)).toBeVisible()
  assert.equal(await ev("f.view(0).state.doc.length"), 325)
  await page.getByLabel("姓名", { exact: true }).click()
  await expect(editable).toBeHidden()
  assert.deepEqual(await ev("f.staged()"), accepted)
  await page.locator(".character-save button").click()
  await expect(editable).toBeVisible()
  await expect(field.getByText(/超出/)).toBeVisible()
  await ev("f.undo(f.view(0))")
  await frames()
  await expect(field.getByText(/超出/)).toHaveCount(0)
  await editable.click()
  await insert("改")
  await page.waitForFunction("f.staged()[0]?.bio.includes('改')")
  await expect(editable).toBeFocused()
  await field.hover()
  await field.getByRole("button", { name: "分屏" }).click()
  await page.waitForFunction("!!f.monaco()")
  await field.getByRole("button", { name: "预览" }).click()
  assert.equal(await ev("f.view(0).state.doc.toString()"), await ev("f.staged()[0].bio"))
}))

test("C1 只读长简介不截断，导入的 HTML、图片不会执行或触发网络", () => scenario(built, {
  mount: `f.character.bio="外".repeat(420)+"结尾"; f.character.personality+='\\n\\n<img src="https://invalid.invalid" onerror="window.bad=true">\\n\\n![图](https://invalid.invalid)'; f.open(570,true)`,
}, async ({ page, ev }) => {
  await page.getByRole("button", { name: "展开全文", exact: true }).click()
  await expect(page.locator('[data-character-markdown="角色简介"]')).toContainText("结尾")
  await page.getByLabel("姓名", {exact:true}).click()
  await expect(page.locator("[data-character-summary]")).toBeVisible()
  await expect(page.getByRole("button", { name: "AI 生成草稿" })).toHaveCount(0)
  await expect(page.locator('[contenteditable="true"]')).toHaveCount(0)
  assert.equal(await ev("!!window.bad"), false)
  assert.deepEqual(await ev("f.staged()"), [])
}))

test("C1 非法草稿禁止采用，内嵌围栏的 AI 草稿可先预览再采用", () => scenario(built, {
  mount: "f.answer='无效'; f.open()",
}, async ({ page, ev }) => {
  await page.getByRole("button", { name: "AI 生成草稿" }).click()
  const dialog = page.getByRole("dialog")
  const generate = dialog.getByRole("button", { name: "生成", exact: true })
  await generate.click()
  await expect(dialog.getByRole("button", { name: "采用" })).toBeDisabled()
  await dialog.getByRole("button", { name: "返回修改" }).click()
  const md = "## 秋日\n\n> 一封信\n\n```mermaid\nflowchart LR\n A-->B\n```"
  await ev("f.answer=" + JSON.stringify("```json\n" + JSON.stringify({ personality: md }) + "\n```"))
  await generate.click()
  await expect(dialog.locator(".cm-md-quote")).toBeVisible()
  await expect(dialog.getByText("查看原文")).toBeVisible()
  await dialog.getByRole("button", { name: "采用" }).click()
  await page.waitForFunction("f.staged().length > 0")
  assert.equal(await ev("f.staged()[0].personality"), md)
  assert.equal(await ev("f.staged()[0].occupation"), "送信人")
}))

test("679 立绘悬停显示手形，原位放大，角标和预览不缩放", () => scenario(built, {
  mount: "f.character.portraitUrl=f.character.avatarUrl; f.open(1024)",
}, async ({ page, frames, ev }) => {
  const portrait = page.getByRole("button", { name: "查看立绘" })
  const art = portrait.locator("span").first()
  const stamp = portrait.locator(".character-stamp")
  const scale = () => art.evaluate(el => new DOMMatrix(getComputedStyle(el).transform).a)
  const pointer = () => portrait.evaluate(el => {
    const r = el.getBoundingClientRect()
    return getComputedStyle(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)!).cursor
  })
  await page.emulateMedia({ reducedMotion: "no-preference" })
  await page.mouse.move(1, 1)
  await expect(portrait.getByRole("img")).toBeVisible()
  const box = await portrait.boundingBox()
  const badge = await stamp.boundingBox()
  await portrait.hover()
  assert.equal(await pointer(), "pointer")
  await expect(art).toHaveCSS("transition-duration", "0.4s")
  await expect.poll(scale).toBeCloseTo(1.02, 4)
  await stamp.hover()
  await expect(stamp).toHaveCSS("cursor", "pointer")
  assert.deepEqual(await portrait.boundingBox(), box)
  assert.deepEqual(await stamp.boundingBox(), badge)
  await page.mouse.move(1, 1)
  await expect.poll(scale).toBe(1)

  await ev("f.setTheme('ink')")
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.locator("#panel").evaluate(el => { el.style.width = "328px" })
  await frames()
  await portrait.hover()
  assert.equal(await pointer(), "pointer")
  await expect(art).toHaveCSS("transition-duration", "0s")
  await expect.poll(scale).toBeCloseTo(1.02, 4)
  await portrait.click()
  const preview = page.getByRole("dialog", { name: /立绘/ })
  await expect(preview.getByRole("img")).toBeVisible()
  await expect(preview.locator(".character-image-preview > span")).toHaveCSS("transform", "none")
  await page.keyboard.press("Escape")
  await expect(preview).toHaveCount(0)
  assert.deepEqual(await ev("f.staged()"), [])
}))

test("679 只读立绘加载失败时占位文字不缩放，仍可查看", () => scenario(built, {
  mount: "f.character.portraitUrl='data:image/png;base64,AA=='; f.open(710,true)",
}, async ({ page }) => {
  const portrait = page.getByRole("button", { name: "查看立绘" })
  const placeholder = portrait.getByText("暂无立绘")
  await expect(placeholder).toBeVisible()
  await portrait.hover()
  await expect(placeholder).toHaveCSS("cursor", "pointer")
  await expect(placeholder).toHaveCSS("transform", "none")
  await portrait.click()
  const preview = page.getByRole("dialog", { name: /立绘/ })
  await expect(preview).toContainText("暂无立绘")
  await expect(preview.getByRole("button", { name: /生成立绘/ })).toHaveCount(0)
}))

test("C1 立绘缩略图在窄栏、宽栏和展开简介时按 2:3 裁剪，表格局部滚动", () => scenario(built, {
  mount: `f.character.portraitUrl = f.character.avatarUrl
          f.character.portraitCrop = {x:0,y:0,w:2/3,h:1}
          f.character.name="长名".repeat(25)
          f.character.aliases=Array(10).fill(0).map((_,i)=>"m".repeat(48)+i)
          f.character.bio="简介".repeat(65)
          f.character.personality="## 立誓\\n\\n" + "|甲".repeat(16)+"|\\n"+"|---".repeat(16)+"|\\n"+"|乙".repeat(16)+"|"
          f.open(1024)`
}, async ({ page, frames }) => {
  for (const width of [1024, 620, 320]) {
    await page.locator("#panel").evaluate((e, w) => { e.style.width = w + "px" }, width)
    for (const name of ["展开全文", "收起全文"]) {
      await page.getByRole("button", { name, exact:true }).first().click()
      await frames()
      const image = page.getByRole("button", { name:"查看立绘" }).getByRole("img")
      const rect = await image.boundingBox()
      assert.ok(rect && Math.abs(rect.width - rect.height) < 1, "方形源图按 2:3 窗口裁剪后仍保持 1:1 原图比例")
      await expect(page.locator(".character-scroll")).toBeVisible()
      assert.ok(await page.locator(".character-scroll").evaluate(e => e.scrollWidth <= e.clientWidth + 1))
      await expect(page.locator(".cm-md-table-wrap")).toHaveCount(1)
      assert.ok(await page.locator(".cm-md-table-wrap").evaluate(e =>
        e.scrollWidth <= e.clientWidth || getComputedStyle(e).overflowX === "auto"))
    }
  }
}))

test("C2 暂存的关系、标签和五维在后续表单操作时保留，不回写只读超长旧经历", () => scenario(built, {
  mount: `f.character.backstory="文".repeat(5001); f.character.growthArc="弧".repeat(5001)
          f.answer=JSON.stringify({relationships:[{target:"山客",description:"**师友**"}]}); f.open()`
}, async ({ page, ev }) => {
  await page.getByRole("button", { name: "AI 生成草稿" }).click()
  const popup = page.getByRole("dialog")
  await popup.getByRole("button", { name: "生成", exact: true }).click()
  await popup.getByRole("button", { name: "采用" }).click()
  await page.waitForFunction("f.staged()[0]?.relationships?.length===1")
  await page.getByRole("tab", { name: "心理" }).click()
  await expect(page.getByText(/未评估/)).toBeVisible()
  const tag = page.getByPlaceholder("＋ 添加性格标签")
  await tag.fill("诚实")
  await tag.press("Enter")
  const slider = page.getByRole("slider").first()
  await slider.press("ArrowRight")
  await slider.press("Tab")
  await page.waitForFunction("f.staged()[0]?.bigFive?.openness===51")
  await page.getByRole("tab", { name: "能力" }).click()
  await page.locator('[data-character-markdown="能力总述"] .cm-content').click()
  await page.keyboard.insertText("**认真倾听**")
  await page.getByRole("tab", { name: "身份 · 外在" }).click()
  await page.waitForFunction("f.staged()[0]?.abilities==='**认真倾听**'")
  assert.equal(await ev("f.staged()[0].relationships[0].description"), "**师友**")
  assert.deepEqual(await ev("f.staged()[0].personalityTags"), ["诚实"])
  assert.equal(await ev("'backstory' in f.staged()[0] || 'growthArc' in f.staged()[0]"), false)
  assert.equal(await ev("f.staged()[0].expectedVersion"), 7)
  await page.getByRole("button", { name:"角色操作" }).click()
  await page.getByRole("menuitem", { name:"删除角色" }).click()
  await expect(popup.getByText("确认删除")).toBeVisible()
  await page.mouse.click(4, 4)
  await expect(popup).toBeHidden()
  assert.equal(await ev("f.staged().length"), 1)
}))

const previewScreen = { width: 1360, height: 850 }

test("680 P1–2 无图圆章与山水侧影可点击，静态弹窗按画幅布局，禁用菜单和操作", () => scenario(built, {
  mount: "f.character.avatarUrl=null; f.open(1024)", viewport: previewScreen,
}, async ({ page, ev }) => {
  const avatar = page.locator(".character-avatar")
  const portrait = page.locator(".character-portrait")
  await expect(avatar).toHaveCSS("cursor", "pointer")
  await expect(avatar.locator("svg text")).toHaveText("冬")
  await avatar.hover()
  await expect(avatar.locator("span").first()).toHaveCSS("filter", "brightness(1.12)")
  const art = portrait.locator("span").first()
  const width = () => art.evaluate(el => el.getBoundingClientRect().width)
  const before = await width()
  const stamp = await portrait.locator(".character-stamp").boundingBox()
  await portrait.hover()
  await expect.poll(width).toBeCloseTo(before * 1.02, 1)
  assert.deepEqual(await portrait.locator(".character-stamp").boundingBox(), stamp)
  await page.mouse.move(2, 2)
  await expect.poll(width).toBeCloseTo(before, 1)
  await ev("f.setTheme('ink')")
  for (const [btn, kind, w, h] of [[avatar, "头像", 504, 504], [portrait, "立绘", 532, 798]] as const) {
    await btn.click()
    const dialog = page.getByRole("dialog")
    await expect(dialog).toContainText("暂无" + kind)
    await expect(dialog).toHaveCSS("width", w + "px")
    await expect(dialog).toHaveCSS("height", h + "px")
    const view = dialog.locator(".character-image-preview")
    await expect(view).toHaveCSS("cursor", "default")
    await dialog.evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished)).then(()=>null))
    const box = await view.boundingBox()
    await view.click()
    await page.mouse.wheel(0, -100)
    await view.click({button:"right"})
    await page.keyboard.press("Shift+F10")
    await page.keyboard.press("=")
    await expect(page.getByRole("menu")).toHaveCount(0)
    await expect(dialog.getByText("100%")).toHaveCount(0)
    assert.deepEqual(await view.boundingBox(), box)
    await page.keyboard.press("Escape")
    await expect(dialog).toHaveCount(0)
    await expect(btn).toBeFocused()
  }
  assert.deepEqual(await ev("f.staged()"), [])
}))

test("680 P3–4 缩放与平移、菜单、边界、复位及关闭重开", () => scenario(built, {
  mount: "f.character.portraitUrl=f.character.avatarUrl; f.open(1024,true)", viewport:previewScreen,
}, async ({ page }) => {
  const dialog = page.getByRole("dialog")
  const open = page.locator(".character-portrait")
  await open.click()
  await expect(dialog.getByText("100%")).toBeVisible()
  await expect(dialog.getByText(/编辑或生成/)).toHaveCount(0)
  const view = dialog.locator(".character-image-preview")
  const layer = view.locator(":scope > span")
  await dialog.evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished)).then(()=>null))
  const box = (await view.boundingBox())!
  assert.ok(Math.abs(box.width / box.height - 2/3) < .002)
  const x = box.x + box.width/2, y = box.y + box.height/2
  const pan = async (button:"middle"|"left") => {
    const start = (await layer.boundingBox())!
    await page.mouse.move(x,y)
    await page.mouse.down({button})
    await page.mouse.move(x+44,y+12,{steps:3})
    await expect(view).toHaveCSS("cursor","grabbing")
    await page.mouse.up({button})
    await expect.poll(async()=> (await layer.boundingBox())!.x).toBeCloseTo(start.x+44,0)
  }
  await pan("middle")
  await page.keyboard.press("-")
  await expect(dialog.getByText("75%")).toBeVisible()
  await pan("middle")
  await dialog.getByRole("button",{name:"图片居中"}).click()
  await expect(dialog.getByText("75%")).toBeVisible()
  await page.keyboard.press("0")
  await view.click()
  await expect(dialog.getByText("200%")).toBeVisible()
  await pan("left")
  await view.click()
  await expect(dialog.getByText("100%")).toBeVisible()
  await page.mouse.move(x+64,y)
  await page.mouse.wheel(0,-100)
  await expect(dialog.getByText("125%")).toBeVisible()
  const zoomed = (await layer.boundingBox())!
  assert.ok(Math.abs(zoomed.x+zoomed.width/2-x+16)<1)
  await view.click({button:"right"})
  const menu = page.getByRole("menu")
  await expect(menu.getByText("引导到对话")).toBeVisible()
  await page.mouse.click(box.x+5,box.y+5)
  await expect(menu).toBeHidden()
  await expect(dialog.getByText("125%")).toBeVisible()
  await page.keyboard.press("Shift+F10")
  await expect(menu).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(menu).toBeHidden()
  await dialog.getByLabel("图片菜单").click()
  await expect(menu).toBeVisible()
  await expect.poll(() => menu.evaluate(el => el.contains(document.activeElement))).toBe(true)
  await page.keyboard.press("End")
  await expect(menu.getByRole("menuitem", {name:/复位/})).toBeFocused()
  await page.keyboard.press("Enter")
  await expect(dialog.getByText("100%")).toBeVisible()
  // 菜单退出时焦点仍可能在浮层，等键盘事件交还预览窗后再连续缩放。
  await expect(menu).toBeHidden()
  await expect.poll(() => dialog.evaluate(el => el.contains(document.activeElement))).toBe(true)
  for (const [key,label,pct] of [["=","放大","500%"],["-","缩小","25%"]]) {
    for (let i=0;i<14;i++) await page.keyboard.press(key)
    await expect(dialog.getByText(pct)).toBeVisible()
    await expect(dialog.getByRole("button",{name:label,exact:true})).toBeDisabled()
  }
  await page.keyboard.press("Escape")
  await open.click()
  await expect(dialog.getByText("100%")).toBeVisible()
  await expect(layer).toHaveCSS("transform","none")
}))

test("680 P5 快捷键与右键复制保存使用完整画幅和原始文件，取消和失败留在预览", () => scenario(built, {
  mount: `f.setPlatform("win32")
    const c=document.createElement("canvas"); c.width=120; c.height=80
    f.character.avatarUrl=c.toDataURL("image/jpeg")
    const fetchOther=window.fetch
    window.fetch=(url,options)=>url===f.character.avatarUrl?f.localFetch(url,options):fetchOther(url,options)
    f.character.avatarCrop={x:.25,y:0,w:.5,h:.75}
    f.actions=[]
    window.desktop.previewImageAction=async ({action,bytes,mime,crop})=>{
      const b=await createImageBitmap(new Blob([bytes],{type:mime}))
      f.actions.push([action,b.width,b.height,mime,crop??null])
      return f.fail ? 'failed' : action==='copy' ? 'copied' : 'cancelled'
    }
    f.open()`,
}, async ({page,ev})=>{
  await page.locator(".character-avatar").click()
  const dialog=page.getByRole("dialog")
  await dialog.getByText("100%").waitFor()
  await page.keyboard.press("=")
  await page.keyboard.press("ArrowRight")
  await page.keyboard.press("Control+c")
  await expect.poll(()=>ev("f.actions")).toEqual([["copy",120,80,"image/jpeg",{left:30,top:0,width:60,height:60}]])
  await expect(dialog.getByText("图片已复制")).toBeVisible()
  await page.keyboard.press("Control+s")
  await expect.poll(()=>ev("f.actions[1]")).toEqual(["save",120,80,"image/jpeg",null])
  await expect(dialog).toBeVisible()
  await ev("f.fail=true")
  await dialog.getByRole("img").click({button:"right"})
  await page.getByRole("menuitem",{name:/复制图片/}).click()
  await expect(dialog.getByText(/复制失败/)).toBeVisible()
  assert.deepEqual(await ev("f.staged()"),[])
}))

test("680 P3–4 小窗靠边菜单可见，单击中键、取消平移和移出菜单不改变缩放", () => scenario(built, {
  mount: "f.open(328)", viewport:{width:370,height:600},
}, async ({page, ev}) => {
  const button = page.locator(".character-avatar")
  await expect(button).toHaveCSS("cursor","pointer")
  await button.click()
  const dialog = page.getByRole("dialog")
  const view = dialog.locator(".character-image-preview")
  await expect(dialog.getByText("100%")).toBeVisible()
  await view.click({button:"middle"})
  await expect(view).toHaveCSS("cursor","zoom-in")
  await page.mouse.down({button:"middle"})
  await expect(view).toHaveCSS("cursor","grabbing")
  await page.evaluate(()=>window.dispatchEvent(new Event("blur")))
  await expect(view).toHaveCSS("cursor","zoom-in")
  await page.mouse.up({button:"middle"})
  const rect = (await view.boundingBox())!
  await page.mouse.click(rect.x+rect.width-5,rect.y+rect.height-5,{button:"right"})
  const menu = page.getByRole("menu")
  await expect(menu).toBeVisible()
  await menu.evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished)).then(()=>null))
  const popup = (await menu.boundingBox())!
  assert.ok(popup.x>=0 && popup.y>=0 && popup.x+popup.width<=370 && popup.y+popup.height<=600)
  await page.mouse.move(rect.x+4,rect.y+4)
  await page.mouse.wheel(0, -100)
  await page.keyboard.press("Escape")
  await expect(menu).toBeHidden()
  await expect(dialog.getByText("100%")).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(dialog).toBeHidden()
  assert.deepEqual(await ev("f.staged()"),[])
}))
