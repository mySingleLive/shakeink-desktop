/* docs/639 CT-01/CT-02: the real ContentTabs, the real StagedSaveSurface and the real panel boundary, with a panel
 * stand-in that throws on demand. Only the panel body and the unrelated story workflow modules are isolated, so the
 * bundle stays small; a caught render error is logged once by React and never becomes a page error. Synthetic data. */
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { resolve } from "node:path"
import { build } from "esbuild"
import postcss from "postcss"
import tailwindcss from "@tailwindcss/postcss"
import { chromium, type Browser, type Page } from "playwright-core"

export const THROW_MARK = "PANEL_FIXTURE_THROW"

const stylesheet = (async () => {
  const path = resolve("src/app/globals.css")
  const [globals, desktop] = await Promise.all([readFile(path, "utf8"), readFile(resolve("src/app/desktop.css"), "utf8")])
  return (await postcss([tailwindcss()]).process(`${globals}\n${desktop}`, { from: path })).css
})()

const registryStub = `
import React,{useRef} from 'react';
let serial=0;
function Panel({tab}){
  const instance=useRef(++serial);
  // Read the flags at render time: the mount call replaces window.boundaryState with a fresh object.
  if((window.boundaryState?.throwTabs??new Set()).has(tab.id)) throw new Error('${THROW_MARK}: 面板替身故意抛错 '+tab.id);
  return <section data-panel-id={tab.id} data-instance={instance.current}><input aria-label={'草稿 '+tab.id} defaultValue=''/></section>;
}
export function renderTabContent(tab){return <Panel tab={tab}/>}
export const contentRegistry={};
`

const bundle = build({
  stdin: { loader: "tsx", resolveDir: process.cwd(), sourcefile: "panel-boundary-fixture.tsx", contents: `
import React from 'react';
import {createRoot} from 'react-dom/client';import {flushSync} from 'react-dom';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {ContentTabs} from './src/components/layout/ContentTabs';
import {useTabsStore} from './src/stores/tabs';
import {useDesktopStore} from './src/stores/desktop';
import {useStagedChangesStore} from './src/stores/staged-changes';
globalThis.mountPanelBoundary=({tabs,active,throwTabs=[]})=>{
  window.boundaryState={throwTabs:new Set(throwTabs)};
  document.documentElement.className='paper';document.body.dataset.platform='darwin';
  useDesktopStore.setState({bootstrap:{platform:'darwin',dataRoot:'isolated-only',settings:{appearance:{zoom:1},shortcuts:{win32:{},darwin:{}}}}});
  useTabsStore.setState({tabs,activeTabId:active,activationNonce:1,previousTabIds:[],subTabs:{},panelFocus:null});
  const query=new QueryClient({defaultOptions:{queries:{retry:false,staleTime:Infinity}}});
  query.setQueryData(['novels'],{novels:[],unavailableWorks:[]});
  window.fetch=async input=>{throw Error('Unexpected fixture request '+String(input))};
  const root=createRoot(document.getElementById('app'));
  flushSync(()=>root.render(<QueryClientProvider client={query}><ContentTabs fullscreen={false} onToggleFullscreen={()=>{}} onToggleContent={()=>{}}/></QueryClientProvider>));
  window.boundaryFixture={
    tabs:()=>useTabsStore.getState().tabs.map(tab=>tab.id),
    activate:id=>flushSync(()=>useTabsStore.getState().activateTab(id)),
    close:id=>flushSync(()=>useTabsStore.getState().closeTab(id)),
    throwTab:(id,on)=>{if(on)window.boundaryState.throwTabs.add(id);else window.boundaryState.throwTabs.delete(id)},
    seedStaged:tabId=>flushSync(()=>useStagedChangesStore.getState().record(tabId,'isolated-novel',tabId,{targetKind:'THEME',targetId:'isolated-novel',targetLabel:'夹具',novelId:'isolated-novel',op:'modify',request:{url:'/api/novels/isolated-novel/theme',method:'PATCH',body:{}},items:[{key:'THEME:isolated-novel:name',field:'name',fieldLabel:'名称',summary:'名称',before:'旧',after:'新'}],updatedAt:Date.now()})),
    unmount:()=>flushSync(()=>root.unmount()),
  };
};
` },
  bundle: true, platform: "browser", format: "iife", write: false, outfile: "panel-boundary-fixture.js", tsconfig: "tsconfig.json",
  define: { "process.env.NODE_ENV": '"production"' },
  loader: { ".css": "local-css", ".ttf": "dataurl", ".woff": "dataurl", ".woff2": "dataurl" },
  plugins: [{ name: "panel-boundary-stubs", setup(api) {
    api.onResolve({ filter: /^@\/components\/content\/registry$/ }, args => ({ path: args.path, namespace: "panel-boundary-registry" }))
    api.onLoad({ filter: /.*/, namespace: "panel-boundary-registry" }, () => ({ loader: "tsx", resolveDir: process.cwd(), contents: registryStub }))
    api.onResolve({ filter: /^@\/components\/content\/StoryWorkflowPanel$/ }, args => ({ path: args.path, namespace: "panel-boundary-story" }))
    api.onLoad({ filter: /.*/, namespace: "panel-boundary-story" }, () => ({ loader: "tsx", resolveDir: process.cwd(), contents: "export const StorySources=()=>null;export const StoryActivityBanner=()=>null;export const StoryLivePreview=()=>null;" }))
  } }],
}).then(result => ({
  js: result.outputFiles!.find(file => file.path.endsWith(".js"))!.text,
  css: result.outputFiles!.filter(file => file.path.endsWith(".css")).map(file => file.text).join("\n"),
}))

export function launch() {
  return chromium.launch({ headless: true, ...(process.env.SHAKEINK_TEST_CHROMIUM ? { executablePath: process.env.SHAKEINK_TEST_CHROMIUM } : {}) })
}

export interface PanelBoundaryOptions {
  tabs: { id: string; type: string; novelId: string; title: string }[]
  active: string
  throwTabs?: string[]
}

export async function withPanelBoundary(browser: Browser, options: PanelBoundaryOptions, body: (page: Page) => Promise<void>) {
  const page = await browser.newPage({ viewport: { width: 1200, height: 700 } })
  const pageErrors: string[] = [], consoleErrors: string[] = []
  page.setDefaultTimeout(5000)
  page.on("pageerror", error => pageErrors.push(error.message))
  page.on("console", message => { if (message.type() === "error") consoleErrors.push(message.text()) })
  try {
    await page.route("**/*", route => route.request().isNavigationRequest()
      ? route.fulfill({ contentType: "text/html", body: '<html class="paper"><body><div id="app"></div></body></html>' })
      : route.abort())
    await page.goto("http://127.0.0.1:1/panel-boundary")
    const compiled = await bundle
    await page.addStyleTag({ content: `${await stylesheet}\n${compiled.css}` })
    await page.addScriptTag({ content: compiled.js })
    await page.evaluate(opts => (window as any).mountPanelBoundary(opts), options)
    await body(page)
    assert.deepEqual(pageErrors, [], "no uncaught page errors")
    assert.deepEqual(consoleErrors.filter(text => !text.includes(THROW_MARK)), [], "only the expected fixture throw is logged")
  } finally {
    await page.evaluate(() => (window as any).boundaryFixture?.unmount()).catch(() => {})
    await page.close()
  }
}
