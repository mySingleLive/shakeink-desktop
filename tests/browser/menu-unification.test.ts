import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { build } from 'esbuild'
import postcss from 'postcss'
import tailwindcss from '@tailwindcss/postcss'
import { chromium, type Browser, type Page } from 'playwright-core'

// MU-01..MU-27 统一菜单基元契约。React、Base UI 封装、共享 UI 与产品 CSS 均为真实实现；
// 夹具数据为内存隔离数据，不涉及本地数据库、供应商、原生 Electron 或业务验收。
const stylesheet = (async () => {
  const path = resolve('src/app/globals.css')
  const [globals, desktop] = await Promise.all([readFile(path, 'utf8'), readFile(resolve('src/app/desktop.css'), 'utf8')])
  return (await postcss([tailwindcss()]).process(`${globals}\n${desktop}`, { from: path })).css
})()

const bundle = build({
  stdin: { loader: 'tsx', resolveDir: process.cwd(), sourcefile: 'menu-unification-fixture.tsx', contents: `
import React,{useState,useRef} from 'react';
import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import {DropdownMenu,DropdownMenuTrigger,DropdownMenuContent,DropdownMenuItem,DropdownMenuGroup,DropdownMenuLabel,DropdownMenuSeparator,DropdownMenuCheckboxItem,DropdownMenuRadioGroup,DropdownMenuRadioItem,DropdownMenuSub,DropdownMenuSubTrigger,DropdownMenuSubContent,DropdownMenuShortcut} from './src/components/ui/dropdown-menu';
import {Select,SelectTrigger,SelectValue,SelectContent,SelectItem,SelectGroup,SelectLabel} from './src/components/ui/select';
import {ContextMenu,ContextMenuTrigger,ContextMenuContent} from './src/components/ui/context-menu';
import {MenuSurface,MenuItem,MenuSeparator,MenuLabel,MenuRow,MenuSearch,MenuEmpty} from './src/components/ui/menu-surface';
import {SelectField} from './src/components/ui/select-field';
import {SuggestField} from './src/components/ui/suggest-field';
import {Pencil,Trash2,Lightbulb,List,Download} from 'lucide-react';

function App(){
  const [open,setOpen]=useState(false),[field,setField]=useState('a'),[suggest,setSuggest]=useState('');
  const anchor=useRef(null);
  return <div style={{padding:40,display:'flex',gap:24,flexWrap:'wrap',alignItems:'flex-start'}}>
   <DropdownMenu>
    <DropdownMenuTrigger data-testid='dd-trigger'>作品菜单</DropdownMenuTrigger>
    <DropdownMenuContent data-testid='dd-content'>
     <DropdownMenuSeparator/>
     <DropdownMenuItem><Pencil/>重命名</DropdownMenuItem>
     <DropdownMenuItem>无图标项</DropdownMenuItem>
     <DropdownMenuGroup><DropdownMenuLabel>创建</DropdownMenuLabel></DropdownMenuGroup>
     <DropdownMenuItem selected><Lightbulb/>主题</DropdownMenuItem>
     <DropdownMenuItem two><span className='ui-menu-icon'><List/></span>导出大纲<span className='ui-menu-desc'>导出为文件</span></DropdownMenuItem>
     <DropdownMenuSeparator/>
     <DropdownMenuSeparator/>
     <DropdownMenuSub><DropdownMenuSubTrigger><Download/>导出正文</DropdownMenuSubTrigger><DropdownMenuSubContent data-testid='dd-sub'><DropdownMenuItem>Markdown</DropdownMenuItem></DropdownMenuSubContent></DropdownMenuSub>
     <DropdownMenuItem>复制<DropdownMenuShortcut>⌘C</DropdownMenuShortcut></DropdownMenuItem>
     <DropdownMenuGroup><DropdownMenuCheckboxItem checked>勾选项</DropdownMenuCheckboxItem></DropdownMenuGroup>
     <DropdownMenuRadioGroup value='x'><DropdownMenuRadioItem value='x'>单选项</DropdownMenuRadioItem></DropdownMenuRadioGroup>
     <DropdownMenuItem disabled>撤销</DropdownMenuItem>
     <DropdownMenuItem variant='destructive'><Trash2/>删除</DropdownMenuItem>
     <DropdownMenuSeparator/>
    </DropdownMenuContent>
   </DropdownMenu>
   <Select items={[{value:'a',label:'选项甲'},{value:'b',label:'选项乙'}]}>
    <SelectTrigger data-testid='select-trigger' aria-label='单选下拉'><SelectValue placeholder='选择'/></SelectTrigger>
    <SelectContent data-testid='select-content'><SelectGroup><SelectLabel>分组</SelectLabel><SelectItem value='a'>选项甲</SelectItem><SelectItem value='b' disabled>选项乙</SelectItem></SelectGroup></SelectContent>
   </Select>
   <ContextMenu><ContextMenuTrigger data-testid='ctx-trigger' style={{padding:12,border:'1px solid var(--border)'}}>右键区域</ContextMenuTrigger><ContextMenuContent data-testid='ctx-content'><DropdownMenuItem>右键项</DropdownMenuItem></ContextMenuContent></ContextMenu>
   <button ref={anchor} data-testid='surface-trigger' onClick={()=>setOpen(true)}>自绘菜单</button>
   <MenuSurface open={open} onOpenChange={setOpen} anchor={anchor.current} data-testid='surface'>
    <MenuItem icon={<Pencil/>}>重命名</MenuItem>
    <MenuItem>无图标项</MenuItem>
    <MenuSeparator/>
    <MenuLabel>控件</MenuLabel>
    <MenuRow>显示时间轴<span data-testid='row-control'>开关</span></MenuRow>
    <MenuSearch placeholder='搜索模型'/>
    <MenuItem selected>选中项</MenuItem>
    <MenuItem destructive>删除</MenuItem>
    <MenuEmpty>没有匹配项</MenuEmpty>
   </MenuSurface>
   <DropdownMenu><DropdownMenuTrigger data-testid='plain-trigger'>无图标菜单</DropdownMenuTrigger><DropdownMenuContent data-testid='plain-content'><DropdownMenuItem>纯文本项</DropdownMenuItem></DropdownMenuContent></DropdownMenu>
   <DropdownMenu><DropdownMenuTrigger data-testid='img-trigger'>图片图标</DropdownMenuTrigger><DropdownMenuContent data-testid='img-content'><DropdownMenuItem><img src='data:image/gif;base64,R0lGODlhAQABAAAAACw=' alt=''/>图片图标项</DropdownMenuItem><DropdownMenuItem><span className='ui-menu-icon'><List/></span>包裹图标项</DropdownMenuItem><DropdownMenuItem>无图标项</DropdownMenuItem></DropdownMenuContent></DropdownMenu>
   <SelectField data-testid='field' ariaLabel='界面字体' value={field} onValueChange={setField} options={[{value:'a',label:'思源黑体'},{value:'b',label:'思源宋体',group:'衬线'},{value:'c',label:'楷体',disabled:true}]}/>
   <SelectField data-testid='blur-field' ariaLabel='失焦字段' value={field} onValueChange={setField} onBlur={()=>{globalThis.selectBlurs=(globalThis.selectBlurs||0)+1}} options={[{value:'a',label:'甲'},{value:'b',label:'乙'}]}/>
   <SuggestField data-testid='suggest' ariaLabel='关系对象' value={suggest} onValueChange={setSuggest} options={[{value:'沈砚',label:'沈砚'},{value:'陆知微',label:'陆知微'}]}/>
  </div>;
}
globalThis.mountMenus=()=>{
  const root=createRoot(document.getElementById('app'));
  flushSync(()=>root.render(<App/>));
  globalThis.disposeMenus=()=>{flushSync(()=>root.unmount())};
};
` },
  bundle: true, write: false, platform: 'browser', format: 'iife', tsconfig: 'tsconfig.json',
  outfile: 'menu-unification-fixture.js', loader: { '.css': 'local-css', '.ttf': 'dataurl', '.woff': 'dataurl', '.woff2': 'dataurl' },
  define: { 'process.env.NODE_ENV': '"production"' },
}).then(result => ({
  js: result.outputFiles!.find(file => file.path.endsWith('.js'))!.text,
  css: result.outputFiles!.filter(file => file.path.endsWith('.css')).map(file => file.text).join('\n'),
}))

type Theme = 'paper' | 'ink'
let browser: Browser
test.before(async () => {
  browser = await chromium.launch({ headless: true, ...(process.env.SHAKEINK_TEST_CHROMIUM ? { executablePath: process.env.SHAKEINK_TEST_CHROMIUM } : {}) })
})
test.after(async () => { await browser?.close() })

async function scenario(theme: Theme, run: (page: Page) => Promise<void>, viewport = { width: 1280, height: 900 }) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: 1 })
  const errors: string[] = []
  page.setDefaultTimeout(5000)
  page.on('pageerror', error => { errors.push(error.message); console.error('PAGEERROR', error.message) })
  try {
    await page.route('**/*', route => route.request().isNavigationRequest()
      ? route.fulfill({ contentType: 'text/html', body: `<html class="${theme}"><body><div id="app"></div></body></html>` })
      : route.abort())
    await page.goto('http://127.0.0.1:1/menu-unification-isolated')
    const compiled = await bundle
    await page.addStyleTag({ content: `${await stylesheet}\n${compiled.css}` })
    await page.addScriptTag({ content: compiled.js })
    await page.evaluate(() => (window as any).mountMenus())
    await page.waitForSelector('[data-testid="dd-trigger"]', { timeout: 3000 }).catch(async () => {
      console.error('MOUNT FAILED', JSON.stringify(errors), await page.evaluate(() => document.getElementById('app')?.innerHTML ?? 'no #app'))
      throw new Error('mount failed')
    })
    await run(page)
    assert.deepEqual(errors, [], 'menu fixture must run without page errors')
  } finally {
    await page.evaluate(() => (window as any).disposeMenus?.()).catch(() => {})
    await page.close()
  }
}

const token = (page: Page, name: string) => page.evaluate(name => {
  const probe = document.createElement('div')
  probe.style.background = `var(${name})`
  document.body.append(probe)
  const color = getComputedStyle(probe).backgroundColor
  probe.remove()
  return color
}, name)

const style = (page: Page, selector: string) => page.evaluate(selector => {
  const el = document.querySelector(selector)
  if (!el) return null
  const cs = getComputedStyle(el), box = el.getBoundingClientRect()
  return {
    background: cs.backgroundColor, color: cs.color, border: cs.borderTopWidth, radius: cs.borderTopLeftRadius,
    padding: cs.padding, minHeight: cs.minHeight, height: box.height, width: box.width,
    fontSize: cs.fontSize, zIndex: cs.zIndex, opacity: cs.opacity, userSelect: cs.userSelect, cursor: cs.cursor,
    gap: cs.gap, boxShadow: cs.boxShadow, overscroll: cs.overscrollBehavior, margin: cs.margin,
    left: box.left, right: box.right, top: box.top, bottom: box.bottom,
  }
}, selector)

const settle = (page: Page) => page.waitForTimeout(200)
const openDropdown = async (page: Page) => {
  await page.getByTestId('dd-trigger').click()
  await page.getByTestId('dd-content').waitFor({ timeout: 3000 }).catch(async error => {
    console.error('OPEN FAILED', await page.evaluate(() => document.body.innerHTML.slice(0, 2500)))
    throw error
  })
  await settle(page)
}

test('MU-01/02/15 容器与列表项规格（玄墨）', async () => {
  await scenario('ink', async page => {
    await openDropdown(page)
    const panel = await style(page, '[data-testid="dd-content"]')
    assert.equal(panel!.radius, '6px')
    assert.equal(panel!.border, '1px')
    assert.equal(panel!.padding, '4px')
    assert.equal(panel!.zIndex, '3100')
    assert.equal(panel!.overscroll, 'contain')
    assert.equal(panel!.background, await token(page, '--popover'))
    const item = await style(page, '[data-testid="dd-content"] .ui-menu-item')
    assert.equal(item!.minHeight, '28px')
    assert.equal(item!.padding, '0px 8px 0px 6px')
    assert.equal(item!.radius, '4px')
    assert.equal(item!.fontSize, '14px')
    assert.equal(item!.userSelect, 'none')
    assert.equal(item!.cursor, 'default')
    assert.equal(item!.gap, '8px')
    const icon = await page.evaluate(() => { const el = document.querySelector('[data-testid="dd-content"] .ui-menu-item svg'); const box = el!.getBoundingClientRect(); return { w: box.width, h: box.height } })
    assert.deepEqual(icon, { w: 16, h: 16 })
  })
})

test('MU-03/04/05/06/07 状态：高亮、按下、选中、危险、禁用', async () => {
  await scenario('ink', async page => {
    await openDropdown(page)
    const first = page.locator('[data-testid="dd-content"] .ui-menu-item').first()
    await first.hover()
    assert.equal((await style(page, '[data-testid="dd-content"] .ui-menu-item'))!.background, await token(page, '--menu-highlight'))
    const box = await first.boundingBox()
    await page.mouse.move(box!.x + 5, box!.y + 5); await page.mouse.down()
    assert.equal((await style(page, '[data-testid="dd-content"] .ui-menu-item'))!.background, await token(page, '--menu-pressed'))
    await page.mouse.up()
    await openDropdown(page)
    const selected = await page.evaluate(() => { const el = document.querySelector('[data-testid="dd-content"] .ui-menu-item[data-selected="true"]'); if (!el) return null; const indicator = el.querySelector('.ui-menu-indicator'); const item = el.getBoundingClientRect(), ind = indicator?.getBoundingClientRect(); return { color: getComputedStyle(el).color, indicatorRight: ind ? item.right - ind.right : null } })
    assert.ok(selected, 'selected item must expose data-selected')
    assert.equal(selected!.color, await token(page, '--primary'))
    assert.ok(selected!.indicatorRight !== null && selected!.indicatorRight <= 12, 'indicator must sit on the right edge')
    const destructive = await page.evaluate(() => getComputedStyle(document.querySelector('[data-testid="dd-content"] .ui-menu-item[data-variant="destructive"]')!).color)
    assert.equal(destructive, await token(page, '--destructive'))
    const disabled = await page.evaluate(() => getComputedStyle(document.querySelector('[data-testid="dd-content"] .ui-menu-item[data-disabled]')!).opacity)
    assert.equal(disabled, '0.4')
  })
})

test('MU-08/09/10/11/17 分隔线、图标槽、两行项、分组标题、搜索与空态', async () => {
  await scenario('ink', async page => {
    await openDropdown(page)
    const separators = await page.evaluate(() => [...document.querySelectorAll('[data-testid="dd-content"] .ui-menu-separator')].map(el => ({ display: getComputedStyle(el).display, width: el.getBoundingClientRect().width, margin: getComputedStyle(el).margin })))
    assert.ok(separators.length >= 3)
    assert.equal(separators[0].display, 'none', 'leading separator must be normalized away')
    assert.equal(separators.at(-1)!.display, 'none', 'trailing separator must be normalized away')
    const visible = separators.filter(row => row.display !== 'none')
    assert.equal(visible[0].margin, '4px -4px')
    const alignment = await page.evaluate(() => {
      const items = [...document.querySelectorAll('[data-testid="dd-content"] .ui-menu-item')]
      const result = { a: null as number | null, b: null as number | null }
      for (const el of items) {
        const text = el.querySelector('.ui-menu-text')
        if (!text) continue
        const left = text.getBoundingClientRect().left
        const hasIcon = !!el.querySelector(':scope > svg')
        const hasDesc = !!el.querySelector('.ui-menu-desc')
        if (hasIcon && result.a === null) result.a = left
        if (!hasIcon && !hasDesc && result.b === null) result.b = left
      }
      return result
    })
    assert.ok(alignment.a !== null && alignment.b !== null)
    assert.ok(Math.abs(alignment.a! - alignment.b!) <= 1, `icon slot must align text left edges (${alignment.a} vs ${alignment.b})`)
    const two = await page.evaluate(() => { const el = [...document.querySelectorAll('[data-testid="dd-content"] .ui-menu-item')].find(node => node.querySelector('.ui-menu-desc')); return el ? getComputedStyle(el).minHeight : null })
    assert.equal(two, '44px')
    const label = await style(page, '[data-testid="dd-content"] .ui-menu-label')
    assert.equal(label!.fontSize, '12px')
    assert.equal(label!.padding, '6px 8px 4px')
    const shortcut = await style(page, '[data-testid="dd-content"] .ui-menu-shortcut')
    assert.equal(shortcut!.fontSize, '12px')
    await page.keyboard.press('Escape')
    await page.waitForSelector('[data-testid="dd-content"]', { state: 'detached' })
    await page.getByTestId('surface-trigger').click()
    await page.getByTestId('surface').waitFor()
    const search = await style(page, '[data-testid="surface"] .ui-menu-search')
    assert.equal(search!.minHeight, '28px')
    assert.equal(search!.radius, '4px')
    const row = await style(page, '[data-testid="surface"] .ui-menu-row')
    assert.equal(row!.minHeight, '28px')
    const control = await page.evaluate(() => { const rowEl = document.querySelector('[data-testid="surface"] .ui-menu-row')!, controlEl = document.querySelector('[data-testid="row-control"]')!; return rowEl.getBoundingClientRect().right - controlEl.getBoundingClientRect().right })
    assert.ok(control <= 12, 'row control must be right aligned')
    const empty = await style(page, '[data-testid="surface"] .ui-menu-empty')
    assert.equal(empty!.fontSize, '13px')
    assert.equal(empty!.padding, '16px')
  })
})

test('MU-12/13 尺寸与翻转', async () => {
  await scenario('ink', async page => {
    await openDropdown(page)
    const panel = await style(page, '[data-testid="dd-content"]')
    assert.ok(panel!.width >= 120 && panel!.width <= 360, `panel width ${panel!.width}`)
    const trigger = await style(page, '[data-testid="dd-trigger"]')
    const selectWidth = await page.evaluate(async () => { (document.querySelector('[data-testid="select-trigger"]') as HTMLElement).click(); await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))); const content = document.querySelector('[data-testid="select-content"]') as HTMLElement; const triggerBox = (document.querySelector('[data-testid="select-trigger"]') as HTMLElement).getBoundingClientRect(); const width = content.getBoundingClientRect().width; return { width, trigger: triggerBox.width } })
    assert.ok(selectWidth.width >= Math.max(120, selectWidth.trigger - 1), `dropdown must fit trigger width (${selectWidth.width} vs ${selectWidth.trigger})`)
    await page.keyboard.press('Escape')
    assert.ok(trigger!.width > 0)
  }, { width: 420, height: 320 })
})

test('MU-14/22/24 键盘、右键与自绘菜单', async () => {
  await scenario('ink', async page => {
    await openDropdown(page)
    await page.keyboard.press('ArrowDown')
    const highlighted = await page.evaluate(() => document.querySelector('[data-testid="dd-content"] [data-highlighted]')?.textContent ?? null)
    assert.ok(highlighted, 'ArrowDown must highlight an item')
    await page.keyboard.press('Escape')
    await page.waitForSelector('[data-testid="dd-content"]', { state: 'detached' })
    await page.getByTestId('ctx-trigger').click({ button: 'right' })
    await page.getByTestId('ctx-content').waitFor()
    await settle(page)
    const ctxPanel = await style(page, '[data-testid="ctx-content"]')
    assert.equal(ctxPanel!.radius, '6px')
    await page.keyboard.press('Escape')
    await page.getByTestId('surface-trigger').click()
    await page.getByTestId('surface').waitFor()
    await settle(page)
    const surface = await page.evaluate(() => document.querySelector('[data-testid="surface"]')?.getAttribute('role'))
    assert.equal(surface, 'menu')
    await page.keyboard.press('ArrowDown')
    assert.ok(await page.evaluate(() => !!document.querySelector('[data-testid="surface"] [data-highlighted]')), 'MenuSurface must support keyboard navigation')
    await page.mouse.click(5, 5)
    await page.waitForSelector('[data-testid="surface"]', { state: 'detached' })
  })
})

test('MU-25/26/27 SelectField 与 SuggestField', async () => {
  await scenario('ink', async page => {
    const trigger = page.getByTestId('field')
    assert.equal(await trigger.getAttribute('role'), 'combobox')
    assert.equal(await trigger.getAttribute('aria-label'), '界面字体')
    await trigger.click()
    const options = page.locator('[role="option"]')
    await options.first().waitFor()
    assert.equal(await page.evaluate(() => document.querySelectorAll('[role="option"][data-disabled]').length), 1)
    await options.first().click()
    assert.ok((await trigger.textContent())?.includes('思源黑体'), 'selected label must render in the trigger')
    const suggest = page.getByTestId('suggest')
    await suggest.fill('沈')
    await page.locator('.ui-menu-item:visible').first().waitFor()
    await page.keyboard.press('Enter')
    assert.equal(await suggest.inputValue(), '沈砚')
    await suggest.fill('自由文本')
    assert.equal(await suggest.inputValue(), '自由文本', 'free text must stay allowed')
  })
})

test('MU-25b SelectField 失焦语义：打开后 Tab / 点击外部才算离开，选择选项不算', async () => {
  await scenario('ink', async page => {
    const trigger = page.getByTestId('blur-field')
    await page.evaluate(() => { (window as any).selectBlurs = 0 })
    await trigger.click()
    await page.locator('[role="option"]:visible').first().waitFor()
    // Base UI 可能先把焦点交还触发器；持续 Tab 直到焦点真正离开触发器与弹层。
    for (let step = 0; step < 6; step++) {
      await page.keyboard.press('Tab')
      const left = await page.evaluate(() => {
        const active = document.activeElement
        const triggerEl = document.querySelector('[data-testid="blur-field"]')
        const popup = active instanceof Element ? active.closest('[data-slot="select-content"]') : null
        return !(triggerEl && active === triggerEl) && !(popup && popup.getClientRects().length > 0)
      })
      if (left) break
    }
    await page.waitForTimeout(200)
    assert.equal(await page.evaluate(() => (window as any).selectBlurs), 1, 'Tab out of an open dropdown must report a real blur')
    await trigger.click()
    await page.locator('[role="option"]:visible').first().waitFor()
    await page.mouse.click(5, 5)
    await page.waitForTimeout(150)
    assert.equal(await page.evaluate(() => (window as any).selectBlurs), 2, 'clicking outside an open dropdown must report a real blur')
    await trigger.click()
    await page.locator('[role="option"]:visible').first().waitFor()
    await page.locator('[role="option"]:visible').first().click()
    await page.waitForTimeout(150)
    assert.equal(await page.evaluate(() => (window as any).selectBlurs), 2, 'choosing an option must not report a blur')
  })
})

test('MU-16 宣纸主题取值', async () => {
  await scenario('paper', async page => {
    await openDropdown(page)
    const panel = await style(page, '[data-testid="dd-content"]')
    assert.equal(panel!.background, await token(page, '--popover'))
    assert.equal(panel!.radius, '6px')
  })
})

test('MU-01/05/08/12/13/14/15/17 补强：阴影与动效、选中来源、分隔线、宽度贴合、键盘与焦点、层级、图标识别', async () => {
  await scenario('ink', async page => {
    await openDropdown(page)
    const shadow = await page.evaluate(() => { const probe = document.createElement('div'); probe.style.boxShadow = 'var(--menu-shadow)'; document.body.append(probe); const value = getComputedStyle(probe).boxShadow; probe.remove(); return value })
    assert.equal((await style(page, '[data-testid="dd-content"]'))!.boxShadow, shadow)
    assert.ok(await page.evaluate(() => getComputedStyle(document.querySelector('[data-testid="dd-content"]')!).animationName !== 'none'), 'open panel must animate in')
    const checked = await page.evaluate(() => [...document.querySelectorAll('[data-testid="dd-content"] .ui-menu-item[data-checked]')].map(el => getComputedStyle(el).color))
    assert.ok(checked.length >= 2, 'checkbox and radio items must expose data-checked')
    assert.equal(checked[0], await token(page, '--primary'))
    const separators = await page.evaluate(() => { const panel = document.querySelector('[data-testid="dd-content"]') as HTMLElement; const rows = [...panel.querySelectorAll('.ui-menu-separator')]; return { hidden: rows.filter(el => getComputedStyle(el).display === 'none').length, visibleWidth: rows.filter(el => getComputedStyle(el).display !== 'none')[0]?.getBoundingClientRect().width ?? 0, innerWidth: panel.clientWidth } })
    assert.equal(separators.hidden, 3, 'leading, trailing and duplicate separators must be normalized away')
    assert.ok(Math.abs(separators.visibleWidth - separators.innerWidth) <= 1, `separator must bleed to the panel edges (${separators.visibleWidth} vs ${separators.innerWidth})`)
    const triggerBox = await style(page, '[data-testid="dd-trigger"]')
    const panelBox = await style(page, '[data-testid="dd-content"]')
    assert.ok(panelBox!.width >= Math.max(120, triggerBox!.width - 1), `dropdown must fit trigger width (${panelBox!.width} vs ${triggerBox!.width})`)
    await page.locator('[data-testid="dd-content"] [data-slot="dropdown-menu-sub-trigger"]').first().hover()
    await page.locator('[data-testid="dd-sub"]').waitFor()
    await settle(page)
    assert.equal((await style(page, '[data-testid="dd-sub"]'))!.zIndex, '3110')
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    await page.getByTestId('img-trigger').click()
    await page.getByTestId('img-content').waitFor()
    await settle(page)
    const icons = await page.evaluate(() => {
      const items = [...document.querySelectorAll('[data-testid="img-content"] .ui-menu-item')]
      const lefts = items.map(el => el.querySelector('.ui-menu-text')!.getBoundingClientRect().left)
      const img = items[0].querySelector('img')!.getBoundingClientRect()
      return { lefts, img: { w: img.width, h: img.height } }
    })
    assert.deepEqual(icons.img, { w: 16, h: 16 }, 'img icons must use the 16px slot')
    assert.ok(Math.abs(icons.lefts[0] - icons.lefts[1]) <= 1 && Math.abs(icons.lefts[1] - icons.lefts[2]) <= 1, 'icon slot must align text across img / wrapped / icon-less items')
    await page.keyboard.press('Escape')
    await page.getByTestId('plain-trigger').click()
    await page.getByTestId('plain-content').waitFor()
    const slot = await page.evaluate(() => getComputedStyle(document.querySelector('[data-testid="plain-content"] .ui-menu-item')!, '::before').content)
    assert.equal(slot, 'none', 'a menu without icons must not reserve an icon slot')
    await page.keyboard.press('Escape')
    await page.getByTestId('surface-trigger').click()
    await page.getByTestId('surface').waitFor()
    await settle(page)
    await page.keyboard.press('End')
    await page.keyboard.press('Home')
    assert.equal(await page.locator('[data-testid="surface"] .ui-menu-item[data-highlighted] .ui-menu-text').first().textContent(), '重命名')
    await page.keyboard.press('Escape')
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-testid')), 'surface-trigger', 'closing must return focus to the trigger')
  })
})
