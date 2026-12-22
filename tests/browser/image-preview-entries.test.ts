import assert from "node:assert/strict"
import test from "node:test"
import { expect } from "@playwright/test"
import { bundle, scenario, useBrowser as registerBrowser, type Ctx } from "../helpers/markdown-live-fixture"

// Real panels and dialogs. Serve isolated local raster images at the two desktop asset URL shapes.
const built = bundle("image-preview-entries", String.raw`
import {CharacterImagePanel} from './src/components/content/CharacterImagePanel'
import {ItemImagePanel} from './src/components/content/ItemImagePanel'
import {NovelCoverPanel} from './src/components/content/NovelCoverPanel'
import {NovelOverview} from './src/components/content/NovelOverview'
import {SceneEditor} from './src/components/content/scene/SceneEditor'
import {SceneImagePanel} from './src/components/content/scene/SceneImagePanel'
import {ImageCards} from './src/components/chat/ImageCard'
import {registerPreviewImageTarget} from './src/components/chat/reference-preview-image'
import {useChatStore} from './src/stores/chat'
import {useTabsStore} from './src/stores/tabs'
const asset=id=>'/_desktop/assets/11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-22222222222'+id+'.png'
const sceneAsset=id=>'/api/novels/n/scenes/s/images/33333333-3333-4333-8333-33333333333'+id+'/asset'
const source=f.source={avatar:asset(1),portrait:asset(2),item:asset(3),cover:asset(4),exterior:sceneAsset(5),interior:sceneAsset(6),previous:sceneAsset(7)}
const square={x:.1,y:0,w:.5,h:1}
const character={id:'c',name:'冬青',avatarUrl:source.avatar,portraitUrl:source.portrait,avatarCrop:square,portraitCrop:{...square,w:1/3}}
const item={id:'i',name:'水镜',iconUrl:source.item,iconCrop:square}
const novel={id:'n',title:'归途',coverUrl:source.cover,volumes:[],settings:[],characters:[character]}
const scene={id:'s',novelId:'n',version:1,name:'古城',parentId:null,attributes:[],coordinates:'',description:'',entryMethod:'',backstory:'',
  exteriorDescription:'',interiorDescription:'',exteriorImageUrl:source.exterior,interiorImageUrl:source.interior}
const index={novelTitle:novel.title,characterById:()=>character}
const calls=[
  {toolName:'generateNovelCover',toolCallId:'a',status:'done',output:{ok:true,coverUrl:source.cover}},
  {toolName:'generateCharacterImage',toolCallId:'b',status:'done',input:{characterId:'c'},output:{ok:true,images:[{kind:'portrait',url:source.portrait}]}}
]
f.routes.push((method,path)=>{
  if(method==='GET' && path.endsWith('/asset'))return originalFetch(path)
  if(path==='/api/novels/n')return Response.json({novel})
  if(path.endsWith('/worlds'))return Response.json({worlds:[]})
  if(path.endsWith('/characters'))return Response.json({characters:[character]})
  if(path.endsWith('/items'))return Response.json({items:[item]})
  if(path.endsWith('/scenes'))return Response.json({scenes:[scene]})
  if(path.endsWith('/attributes'))return Response.json({definitions:[]})
  if(path.endsWith('/images'))return Response.json({defaultPrompt:'',images:[{id:'old',source:'UPLOAD',createdAt:'2026-01-01',url:path.includes('/scenes/')?source.previous:asset(8)}]})
})
f.tabs=()=>useTabsStore.getState().tabs
f.enableDraft=()=>{
  useChatStore.setState({accountId:'local-author',recoveryStatus:'ready',draftNovelId:'n',draftImages:[]})
  registerPreviewImageTarget(()=>({userId:'local-author',novelId:'n',focus:()=>{f.focused=true}}))
  f.attachments=()=>useChatStore.getState().draftImages
}
window.desktop.previewImageAction=async input=>{
  const bitmap=await createImageBitmap(new Blob([input.bytes],{type:input.mime}))
  f.copied=[input.action,bitmap.width,bitmap.height]
  f.transfer={action:input.action,mime:input.mime,bytes:[...input.bytes],crop:input.crop??null}
  bitmap.close()
  return input.action==='save'?'saved':'copied'
}
f.open=name=>f.render({
  avatar:<CharacterImagePanel novelId="n" refId="c" imageKind="avatar"/>,
  portrait:<CharacterImagePanel novelId="n" refId="c" imageKind="portrait"/>,
  item:<ItemImagePanel novelId="n" refId="i"/>,
  cover:<NovelCoverPanel novelId="n"/>,
  overview:<NovelOverview novelId="n"/>,
  scene:<SceneEditor scene={scene} base={scene} rows={[scene]}/>,
  workspace:<SceneImagePanel novelId="n" refId="s"/>,
  chat:<ImageCards novelId="n" toolCalls={calls} index={index}/>,
}[name],{width:1024,height:780})
`)
registerBrowser()

function entry(name: string, run: (ctx: Ctx) => Promise<void>) {
  return scenario(built, { mount: "void 0", ready: "!!f.open" }, async ctx => {
    const { png, jpeg } = await ctx.page.evaluate(() => {
      const canvas = document.createElement("canvas")
      canvas.width = 320
      canvas.height = 160
      canvas.getContext("2d")!.fillRect(0, 0, 320, 160)
      const jpeg = canvas.toDataURL("image/jpeg").split(",")[1]
      ;(window as any).f.sceneBytes = [...Uint8Array.from(atob(jpeg), c => c.charCodeAt(0))]
      return { png: canvas.toDataURL().split(",")[1], jpeg }
    })
    await ctx.page.route(/\/_desktop\/assets\/.*\.png$/, route =>
      route.fulfill({ contentType: "image/png", body: Buffer.from(png, "base64") }))
    await ctx.page.route(/\/api\/novels\/n\/scenes\/s\/images\/.*\/asset$/, route =>
      route.fulfill({ contentType: "image/jpeg", body: Buffer.from(jpeg, "base64") }))
    await ctx.ev(`f.open("${name}")`)
    await ctx.page.locator("#panel img").first().waitFor()
    await run(ctx)
  })
}

async function preview({ page, ev, key }: Ctx, label: string, source: string) {
  const trigger = page.getByRole("button", { name: label, exact: true })
  await expect(trigger).toBeVisible({ timeout: 2000 })
  await trigger.click()
  const dialog = page.getByRole("dialog")
  const image = dialog.getByRole("img")
  await expect(image).toHaveAttribute("src", await ev<string>("f.source." + source))
  await image.click({ button: "right" })
  await expect(page.getByRole("menuitem", { name: /引导到对话/ })).toBeVisible({ timeout: 2000 })
  await expect(page.getByRole("menuitem", { name: /另存为/ })).toBeVisible()
  await key("Escape")
  await expect(dialog).toBeVisible()
  await key("Escape")
  await expect(dialog).toBeHidden()
  assert.deepEqual(await ev("f.requests.filter(r=>r.method!=='GET')"), [])
  assert.deepEqual(await ev("f.tabs()"), [])
}

for (const [name, title] of [["avatar", "冬青 · 头像"], ["portrait", "冬青 · 立绘"], ["item", "水镜 · 图标"], ["cover", "《归途》封面"]]) {
  test(`P7 ${title}预览不触发编辑，仍可切换历史版本`, () => entry(name, async ctx => {
    await preview(ctx, "预览" + title, name)
    if (name === "cover") {
      await preview(ctx, "预览封面缩略图", "cover")
    } else {
      const handle = ctx.page.getByLabel("拖动调整选区大小")
      const rect = await handle.boundingBox()
      assert.ok(rect)
      await handle.hover()
      await ctx.page.mouse.down()
      await ctx.page.mouse.move(rect.x - 16, rect.y - 16, { steps: 3 })
      await ctx.page.mouse.up()
      await ctx.page.waitForFunction("f.requests.some(r=>r.method==='PATCH' && r.body.crop?.w < .5)")
      await expect(ctx.page.getByRole("dialog")).toHaveCount(0)
    }
    await ctx.page.getByAltText("历史版本").click()
    await ctx.page.waitForFunction("f.requests.some(r=>r.method==='PATCH' && r.body.url?.endsWith('8.png'))")
  }))
}
test("P7 小说概览的封面可用同一图片菜单", () => entry("overview", ctx => preview(ctx, "预览《归途》封面", "cover")))
test("P7 场景内外示意图独立预览，点击主图仍打开工作台", () => entry("scene", async ctx => {
  await preview(ctx, "预览古城 · 外部示意图", "exterior")
  await preview(ctx, "预览古城 · 内部示意图", "interior")
  await ctx.page.getByRole("button", { name: "打开场景内部示意图生成面板" }).click()
  assert.equal(await ctx.ev("f.tabs().at(-1).sceneImageKind"), "interior")
}))
test("P7 场景工作台当前图和历史图共享菜单，历史图仍可设为当前", () => entry("workspace", async ctx => {
  await preview(ctx, "预览外部示意图原图", "exterior")
  await preview(ctx, "预览历史图片 old", "previous")
  await ctx.page.getByRole("button", { name: "设为当前" }).click()
  await ctx.page.waitForFunction("f.requests.some(r=>r.method==='PATCH' && r.body.imageId==='old')")
}))
test("P5 场景预览复制完整 PNG，另存为通过原始 asset 地址读取未改动的 JPEG", () => entry("workspace", async ({ page, ev }) => {
  await page.getByRole("button", { name: "预览外部示意图原图" }).click()
  const dialog = page.getByRole("dialog")
  const image = dialog.getByRole("img")
  await image.click()
  await expect(dialog.getByText("200%")).toBeVisible()
  await image.click({ button: "right" })
  await page.getByRole("menuitem", { name: /复制图片/ }).click()
  await expect.poll(() => ev("f.copied")).toEqual(["copy", 320, 160])
  // The desktop service converts to PNG. The bridge must receive the unscaled original.
  assert.equal(await ev("f.transfer.mime"), "image/jpeg")
  assert.deepEqual(await ev("f.transfer.bytes"), await ev("f.sceneBytes"))
  assert.equal(await ev("f.transfer.crop"), null)
  await image.click({ button: "right" })
  await page.getByRole("menuitem", { name: /另存为/ }).click()
  await expect.poll(() => ev("f.copied")).toEqual(["save", 320, 160])
  assert.deepEqual(await ev("f.requests.filter(r=>r.path.endsWith('/asset')).map(r=>[r.method,r.url])"), [["GET", await ev("f.source.exterior")]])
  assert.equal(await ev("f.transfer.mime"), "image/jpeg")
  assert.deepEqual(await ev("f.transfer.bytes"), await ev("f.sceneBytes"))
  await expect(dialog.getByText("200%")).toBeVisible()
}))
test("P7 聊天图片预览与跳转分离，封面和角色跳转保留", () => entry("chat", async ctx => {
  await preview(ctx, "预览《归途》封面", "cover")
  await preview(ctx, "预览冬青 · 立绘", "portrait")
  await ctx.page.getByTitle("打开封面面板").click()
  await ctx.page.getByTitle("打开角色面板").click()
  assert.deepEqual(await ctx.ev("f.tabs().map(t=>[t.novelId,t.type])"), [["n", "novel-cover"], ["n", "character"]])
}))
test("P7 物品引用保留当前作品和方图裁剪，不带入预览放大状态", () => entry("item", async ({ page, ev }) => {
  await ev("f.enableDraft()")
  await page.getByRole("button", { name: "预览水镜 · 图标" }).click()
  const image = page.getByRole("dialog").getByRole("img")
  await image.click()
  await image.click({ button: "right" })
  await page.getByRole("menuitem", { name: /引导到对话/ }).click()
  await expect(page.getByRole("dialog")).toBeHidden()
  assert.equal(await ev("f.focused"), true)
  assert.deepEqual(await ev("f.attachments()"), [{
    novelId: "n", src: await ev("f.source.item"), title: "水镜 · 图标", kind: "image", crop: { x: .1, y: 0, w: .5, h: 1 },
  }])
}))
test("P7 横图完整显示，菜单外点击不触发缩放", () => entry("workspace", async ({ page }) => {
  const trigger = page.getByRole("button", { name: "预览外部示意图原图" })
  await trigger.click()
  const dialog = page.getByRole("dialog")
  const image = dialog.getByRole("img")
  await expect(dialog.getByText("100%")).toBeVisible()
  const rect = await image.boundingBox()
  assert.ok(rect && Math.abs(rect.width / rect.height - 2) < .01)
  await image.click({ button: "right" })
  await expect(page.getByRole("menu")).toBeVisible()
  await page.mouse.click(rect.x + 20, rect.y + 20)
  await expect(page.getByRole("menu")).toBeHidden()
  await expect(dialog.getByText("100%")).toBeVisible()
  const close = await dialog.getByRole("button", { name: "关闭", exact: true }).boundingBox()
  assert.ok(close)
  await dialog.getByRole("button", { name: "图片菜单" }).click()
  await expect(page.getByRole("menu")).toBeVisible()
  await page.mouse.click(close.x + close.width / 2, close.y + close.height / 2)
  await expect(page.getByRole("menu")).toBeHidden()
  await expect(dialog).toBeVisible()
}))
test("P7 横图菜单快捷键复制完整图片并归还焦点", () => entry("workspace", async ({ page, key, ev }) => {
  const trigger = page.getByRole("button", { name: "预览外部示意图原图" })
  await trigger.click()
  const dialog = page.getByRole("dialog")
  await expect(dialog.getByText("100%")).toBeVisible()
  await key("F10", ["Shift"], { keyCode: 121 })
  await expect(page.getByRole("menu")).toBeVisible()
  await key("ArrowDown")
  await key("c", ["Meta"])
  await expect.poll(() => ev("f.copied")).toEqual(["copy", 320, 160])
  await expect(page.getByRole("menu")).toBeHidden()
  await key("Escape")
  await expect(trigger).toBeFocused()
}))
