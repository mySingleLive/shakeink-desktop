import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { build } from 'esbuild'
import postcss from 'postcss'
import tailwindcss from '@tailwindcss/postcss'
import { chromium, type Browser, type Page } from 'playwright-core'

// MU-40..MU-56 文本右键菜单自绘：真实 DesktopCommandController + TextContextMenuHost + 真实 CSS。
// 剪贴板为页面内存替身；编辑器来源用 registerTextContextAdapter 的隔离适配器，不加载 Monaco。
const stylesheet = (async () => {
  const path = resolve('src/app/globals.css')
  const [globals, desktop] = await Promise.all([readFile(path, 'utf8'), readFile(resolve('src/app/desktop.css'), 'utf8')])
  return (await postcss([tailwindcss()]).process(`${globals}\n${desktop}`, { from: path })).css
})()

const bundle = build({
  stdin: { loader: 'tsx', resolveDir: process.cwd(), sourcefile: 'text-context-selfdrawn-fixture.tsx', contents: `
import React from 'react';
import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import {DesktopCommandController} from './src/components/desktop/DesktopCommandController';
import {TextContextMenuHost} from './src/components/desktop/TextContextMenuHost';
import {registerTextContextAdapter} from './src/lib/desktop/text-context-adapters';
import {emptyTextContextCapabilities} from './desktop/shared/text-context-menu';
import {ContextMenu,ContextMenuTrigger,ContextMenuContent} from './src/components/ui/context-menu';
import {DropdownMenuItem} from './src/components/ui/dropdown-menu';
import {useDesktopStore} from './src/stores/desktop';

globalThis.executed=[];globalThis.inputKeys=0;globalThis.editorActions=[{id:'editor.action.formatDocument',label:'格式化文档'},{id:'editor.action.commentLine',label:'切换行注释'}];
globalThis.mountTextMenu=()=>{
  let clipboard='';
  useDesktopStore.setState({bootstrap:{platform:'darwin',settings:{shortcuts:{darwin:{},win32:{}}}}});
  window.desktop={readClipboardText:async()=>clipboard,writeClipboardText:async text=>{clipboard=text},command:async()=>{}};
  const unregister=registerTextContextAdapter({
    capture(target){
      const root=document.getElementById('fake-editor');
      if(!root||!root.contains(target))return null;
      const commands=emptyTextContextCapabilities();
      for(const key of Object.keys(commands))commands[key]=true;
      commands['text.undo']=false;
      return {root,kind:'editor',text:'选中文本',commands,isCurrent:()=>true,restore(){},
        editorActions:()=>globalThis.editorActions,
        executeAction(id,assertCurrent){assertCurrent();globalThis.executed.push('action:'+id)},
        execute(id,assertCurrent){assertCurrent();globalThis.executed.push(id)},
      };
    },
  });
  const root=createRoot(document.getElementById('app'));
  flushSync(()=>root.render(<>
    <TextContextMenuHost/><DesktopCommandController/>
    <div style={{padding:24,display:'grid',gap:12}}>
      <input id='text-input' defaultValue='Initial editable text' aria-label='文本输入' onKeyDown={()=>{globalThis.inputKeys++}}/>
      <div id='preview' data-text-preview tabIndex={0}>Selected user text</div>
      <div id='fake-editor' style={{padding:12,border:'1px solid var(--border)'}}>编辑器区域</div>
      <ContextMenu><ContextMenuTrigger><div id='ctx-area' data-text-input style={{padding:12}}>组件右键区域</div></ContextMenuTrigger><ContextMenuContent><DropdownMenuItem>组件菜单项</DropdownMenuItem></ContextMenuContent></ContextMenu>
      <div id='blank' style={{padding:12}}>空白区域</div>
    </div>
  </>));
  globalThis.disposeTextMenu=()=>{flushSync(()=>root.unmount());unregister()};
  globalThis.clipboardText=()=>clipboard;
};
` },
  bundle: true, write: false, platform: 'browser', format: 'iife', tsconfig: 'tsconfig.json',
  outfile: 'text-context-selfdrawn-fixture.js', loader: { '.css': 'local-css', '.ttf': 'dataurl', '.woff': 'dataurl', '.woff2': 'dataurl' },
  define: { 'process.env.NODE_ENV': '"production"' },
}).then(result => ({
  js: result.outputFiles!.find(file => file.path.endsWith('.js'))!.text,
  css: result.outputFiles!.filter(file => file.path.endsWith('.css')).map(file => file.text).join('\n'),
}))

let browser: Browser
test.before(async () => {
  browser = await chromium.launch({ headless: true, ...(process.env.SHAKEINK_TEST_CHROMIUM ? { executablePath: process.env.SHAKEINK_TEST_CHROMIUM } : {}) })
})
test.after(async () => { await browser?.close() })

async function scenario(run: (page: Page) => Promise<void>) {
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 } })
  const errors: string[] = []
  page.setDefaultTimeout(5000)
  page.on('pageerror', error => { errors.push(error.message); console.error('PAGEERROR', error.message) })
  try {
    await page.route('**/*', route => route.request().isNavigationRequest()
      ? route.fulfill({ contentType: 'text/html', body: '<html class="ink"><body><div id="app"></div></body></html>' })
      : route.abort())
    await page.goto('http://127.0.0.1:1/text-context-selfdrawn')
    const compiled = await bundle
    await page.addStyleTag({ content: `${await stylesheet}\n${compiled.css}` })
    await page.addScriptTag({ content: compiled.js })
    await page.evaluate(() => (window as any).mountTextMenu())
    await page.waitForSelector('#text-input')
    await page.bringToFront()
    await run(page)
    assert.deepEqual(errors, [], 'text menu fixture must run without page errors')
  } finally {
    await page.evaluate(() => (window as any).disposeTextMenu?.()).catch(() => {})
    await page.close()
  }
}

const frames = (page: Page) => page.evaluate(() => new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))))
const menu = (page: Page) => page.locator('[data-text-context-menu="true"]')
const item = (page: Page, label: string) => menu(page).locator('.ui-menu-item', { hasText: label }).first()

async function selectAll(page: Page, selector: string) {
  await page.locator(selector).evaluate(el => {
    const node = el as HTMLElement
    if (node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement) { node.focus(); node.setSelectionRange(0, node.value.length); return }
    node.focus()
    const range = document.createRange(); range.selectNodeContents(node)
    const selection = document.getSelection()!; selection.removeAllRanges(); selection.addRange(range)
  })
  await frames(page)
}

test('MU-40/42/43 右键打开自绘菜单：分组、能力驱动禁用、快捷键', async () => {
  await scenario(async page => {
    await selectAll(page, '#text-input')
    await page.locator('#text-input').click({ button: 'right' })
    await menu(page).waitFor()
    assert.equal(await menu(page).getAttribute('role'), 'menu')
    const labels = await menu(page).locator('.ui-menu-item .ui-menu-text').allTextContents()
    assert.deepEqual(labels, ['引用到对话', '撤销', '重做', '剪切', '复制', '粘贴', '粘贴为纯文本', '删除', '全选'])
    assert.equal(await menu(page).locator('.ui-menu-separator:visible').count(), 2)
    assert.equal(await item(page, '复制').getAttribute('data-disabled'), null, 'copy stays enabled for a selected input')
    assert.ok((await menu(page).locator('.ui-menu-item[data-disabled]').count()) >= 1, 'unavailable items render as disabled, not hidden')
    assert.ok((await menu(page).locator('.ui-menu-shortcut').count()) >= 1, 'shortcut labels must render')
  })
})

test('MU-45/47/48 点击与键盘不取消菜单，选择后执行命令', async () => {
  await scenario(async page => {
    await selectAll(page, '#text-input')
    await page.locator('#text-input').click({ button: 'right' })
    await menu(page).waitFor()
    await page.keyboard.press('ArrowDown')
    await frames(page)
    assert.ok(await menu(page).locator('.ui-menu-item[data-highlighted]').count(), 'menu must stay open while navigating')
    const keysBefore = await page.evaluate(() => (window as any).inputKeys)
    for (let step = 0; step < 12; step++) {
      const current = await menu(page).locator('.ui-menu-item[data-highlighted] .ui-menu-text').first().textContent().catch(() => null)
      if (current === '复制') break
      await page.keyboard.press('ArrowDown')
      await frames(page)
    }
    assert.equal(await menu(page).locator('.ui-menu-item[data-highlighted] .ui-menu-text').first().textContent(), '复制')
    await page.keyboard.press('Enter')
    await frames(page)
    assert.equal(await page.evaluate(() => (window as any).inputKeys), keysBefore, 'menu keys must not reach the source input')
    await menu(page).waitFor({ state: 'detached' })
    assert.equal(await page.evaluate(() => (window as any).clipboardText()), 'Initial editable text', 'copy must write the selected text')
  })
})

test('MU-46/47 菜单外按下与 Esc 取消且不执行命令', async () => {
  await scenario(async page => {
    await selectAll(page, '#text-input')
    await page.locator('#text-input').click({ button: 'right' })
    await menu(page).waitFor()
    await page.mouse.click(5, 5)
    await menu(page).waitFor({ state: 'detached' })
    assert.deepEqual(await page.evaluate(() => (window as any).executed), [])
    await selectAll(page, '#text-input')
    await page.locator('#text-input').click({ button: 'right' })
    await menu(page).waitFor()
    await page.keyboard.press('Escape')
    await menu(page).waitFor({ state: 'detached' })
    assert.deepEqual(await page.evaluate(() => (window as any).executed), [])
  })
})

test('MU-53 编辑器操作子菜单：仅列白名单动作并经 executeAction 执行', async () => {
  await scenario(async page => {
    await page.locator('#fake-editor').click({ button: 'right' })
    await menu(page).waitFor()
    const disabled = await menu(page).locator('.ui-menu-item[data-disabled] .ui-menu-text').allTextContents()
    assert.deepEqual(disabled, ['引用到对话', '撤销'], 'capability-driven disabled items')
    await item(page, '编辑器操作').hover()
    await page.locator('[data-submenu="true"] .ui-menu-item', { hasText: '格式化文档' }).first().waitFor()
    assert.equal(await page.locator('[data-submenu="true"] .ui-menu-item').count(), 2)
    await page.locator('[data-submenu="true"] .ui-menu-item', { hasText: '格式化文档' }).first().click()
    await frames(page)
    assert.deepEqual(await page.evaluate(() => (window as any).executed), ['action:editor.action.formatDocument'])
  })
})

test('MU-56/60 优先级与全局原生菜单抑制', async () => {
  await scenario(async page => {
    await selectAll(page, '#ctx-area')
    await page.locator('#ctx-area').click({ button: 'right' })
    await menu(page).waitFor()
    assert.equal(await page.locator('[data-slot="context-menu-content"]').count(), 0, 'component menu must not open on a text source')
    await page.keyboard.press('Escape')
    await menu(page).waitFor({ state: 'detached' })
    const prevented = await page.evaluate(() => {
      const target = document.getElementById('blank')!
      const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true })
      target.dispatchEvent(event)
      return event.defaultPrevented
    })
    assert.equal(prevented, true, 'non-text right click must be prevented')
    assert.equal(await page.locator('[data-text-context-menu="true"]').count(), 0, 'no menu on blank area')
  })
})
