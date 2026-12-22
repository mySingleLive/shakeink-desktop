import assert from "node:assert/strict"
import test from "node:test"
import { expect } from "@playwright/test"
import { bundle, scenario, useBrowser } from "../helpers/markdown-live-fixture"

// Real DashboardShell, content tabs and character editors, with synthetic local responses.
const built = bundle(
  "relationship-canvas-workspace",
  String.raw`
import {DashboardShell} from './src/components/layout/DashboardShell'
import {useTabsStore} from './src/stores/tabs'
import {useChatStore} from './src/stores/chat'
import {desktopWorkspaceDraftSource} from './src/lib/desktop/workspace-draft-source'
f.layout=()=>desktopWorkspaceDraftSource.read().layout
const characters = ['冬青','白露','清明'].map((name,i)=>({
  name,id:String(i),novelId:'n',version:1,roleType:'SUPPORTING',age:'',gender:'',occupation:'',
  aliases:[],bio:'',personality:'',height:'',weight:'',build:'',faceShape:'',appearance:'',
  clothing:'',tastes:'',habits:'',catchphrase:'',dialogueStyle:'',sampleDialogue:'',desires:'',
  fears:'',abilities:'',backstory:'',growthArc:'',personalityTags:[],arcStages:[],motivations:[],
  attributes:[],beliefs:{},bigFive:null,relationships:i?[{target:'冬青',characterId:'0',description:'**同门**'}]:[]
}))
f.routes.push((method,path)=>{
  if(path==='/api/novels/n/characters')return Response.json({characters})
  if(path==='/api/novels')return Response.json({novels:[],unavailableWorks:[]})
  if(path.includes('conversations'))return Response.json({conversations:[]})
})
f.open=()=> {
  const store=useTabsStore.getState()
  for(const p of characters.slice().reverse()){
    const id='character:'+p.id
    store.setSubTab(id,'relation')
    store.openTab({id,type:'character',novelId:'n',refId:p.id,title:p.name})
  }
}
f.close=i=>useTabsStore.getState().closeTab("character:"+i)
f.chat=()=>useChatStore.setState(s=>({chatFocusNonce:s.chatFocusNonce+1}))
f.mount=()=>{
  f.setPlatform("win32")
  document.body.dataset.platform="win32"
  f.render(<DashboardShell user={{id:'test',name:'读者',email:'test@example.invalid'}}/>,{width:'100%',height:'100dvh'})
}
`
)
useBrowser()

test("A1/A2 多个角色独立展开，切换和关闭不改变工作台宽度，保留 Windows 窗控区", () =>
  scenario(
    built,
    {
      allowRequests: /^http:\/\/127\.0\.0\.1:1\/brand\//,
      mount: "f.mount()",
      ready: "!!document.querySelector('.dashboard-shell')",
      viewport: { width: 1440, height: 880 },
    },
    async ({ page, ev, frames }) => {
      page.setDefaultTimeout(5000)
      await page.emulateMedia({ reducedMotion: "reduce" })
      await ev("f.open()")
      const expand = page.getByRole("button", { name: "展开画布" })
      const shrink = page.getByRole("button", { name: "收起画布" })
      const tabs = page.getByRole("tablist", { name: "内容标签" })
      const widths = () =>
        page
          .locator(".workspace-group>[data-panel]")
          .evaluateAll((items) => items.map((el) => el.getBoundingClientRect().width))
      await expect(expand).toBeVisible()
      await expect(page.locator(".dashboard-shell")).toHaveAttribute("data-content-phase", "open")
      await frames()
      const before = await widths()
      assert.ok(before.length === 3 && before.every((w) => w > 180), JSON.stringify(before))
      const layout = await ev("f.layout()")
      const dividers = await page.locator(".workspace-group>[data-separator]").evaluateAll((items) =>
        items.map((el) => {
          const { x, width } = el.getBoundingClientRect()
          return x + width / 2
        })
      )
      assert.equal(dividers.length, 2)
      await expand.click()
      await expect(page.locator(".workspace-chat")).toBeHidden()
      await expect(page.locator(".workspace-sidebar")).toBeHidden()
      await expect(
        page.locator(".character-header:visible,.rel-bar:visible,.workspace-group>[data-separator]:visible")
      ).toHaveCount(0)
      await expect(tabs.getByRole("tab")).toHaveCount(3)
      await expect(shrink).toBeVisible()
      const caption = page.locator(".content-tabs-caption")
      const actual = await caption.evaluate((el) => [
        el.getBoundingClientRect().x,
        el.clientWidth,
        parseFloat(getComputedStyle(el).paddingRight),
      ])
      assert.deepEqual(actual.slice(0, 2), [0, 1440])
      assert.ok(actual[2] >= 166)
      for (const x of dividers) {
        await page.mouse.move(x, 400)
        await page.mouse.down()
        await page.mouse.move(x + 90, 400, { steps: 5 })
        await page.mouse.up()
        await frames()
        assert.deepEqual(await widths(), before)
        assert.deepEqual(await ev("f.layout()"), layout)
        await expect(page.locator(".crg:visible .crg-camera")).toHaveCSS("transform", "matrix(1, 0, 0, 1, 90, 0)")
        await page.getByRole("button", { name: "适应画布" }).click()
      }
      await tabs.getByText("白露").click()
      await expect(expand).toBeVisible()
      assert.deepEqual(await widths(), before)
      await expand.click()
      await tabs.getByText("冬青").click()
      await expect(shrink).toBeVisible()
      await ev("f.close(1)")
      await expect(shrink).toBeVisible()
      await tabs.getByText("清明").click()
      await expect(expand).toBeVisible()
      await page.keyboard.press("Escape")
      await tabs.getByText("冬青").click()
      await expect(shrink).toBeVisible()
      await shrink.click()
      await expect(page.locator(".workspace-chat")).toBeVisible()
      assert.deepEqual(await widths(), before)
      await expand.click()
      await ev("f.chat()")
      await expect(expand).toBeVisible()
      await page.getByRole("button", { name: "展开或收起左侧导航栏" }).click()
      await expect(page.locator(".dashboard-shell")).toHaveAttribute("data-sidebar-phase", "closed")
      const hidden = await widths()
      assert.equal(hidden[0], 0)
      await expand.click()
      await shrink.click()
      assert.deepEqual(await widths(), hidden)
      await expand.click()
      await page.getByRole("button", { name: "显示左侧导航栏" }).click()
      await expect(page.locator(".dashboard-shell")).toHaveAttribute("data-sidebar-phase", "open")
      await expect(expand).toBeVisible()
      const restored = await widths()
      assert.ok(restored[0] > 180)
      await expand.click()
      await ev("f.close(0)")
      await expect(page.locator(".workspace-sidebar")).toBeVisible()
      assert.deepEqual(await widths(), restored)
    }
  ))
