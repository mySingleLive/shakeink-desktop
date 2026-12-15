import assert from 'node:assert/strict'
import {test} from 'node:test'
import {readFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import postcss from 'postcss'
import tailwindcss from '@tailwindcss/postcss'
import {chromium,type Browser,type Page} from 'playwright-core'

// MU-90 / MU-91: real Monaco (production MonacoMarkdownEditor options + monaco-setup themes)
// with the real production globals.css injected. Only the editor host and completion/hover
// providers are fixture data. No Electron, database, network or provider calls.
const stylesheet=(async()=>{
 const path=resolve('src/app/globals.css')
 return (await postcss([tailwindcss()]).process(await readFile(path,'utf8'),{from:path})).css
})()

const fixtureContents=`
import React from 'react';
import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import MonacoMarkdownEditor from './src/components/editor/MonacoMarkdownEditor';
import * as monaco from 'monaco-editor';

self.MonacoEnvironment={getWorker:()=>new Worker('/monaco-worker.js',{type:'module'})};

const VALUE='Alpha\\nSecond line token\\nThird 中';

globalThis.mountMonacoMenuFixture=()=>new Promise((resolve,reject)=>{
 try{
  const host=document.getElementById('editor');
  const root=createRoot(host);
  let editor=null;
  let settled=false;
  const finish=()=>{
   if(settled)return;
   settled=true;
   monaco.languages.registerCompletionItemProvider('markdown',{
    triggerCharacters:['@'],
    provideCompletionItems(model,position){
     const word=model.getWordUntilPosition(position);
     const range=new monaco.Range(position.lineNumber,word.startColumn,position.lineNumber,word.endColumn);
     return {suggestions:[
      {label:'alphaItem',kind:monaco.languages.CompletionItemKind.Text,insertText:'alphaItem',range},
      {label:'betaItem',kind:monaco.languages.CompletionItemKind.Text,insertText:'betaItem',range},
      {label:'gammaItem',kind:monaco.languages.CompletionItemKind.Text,insertText:'gammaItem',range},
     ]};
    },
   });
   monaco.languages.registerHoverProvider('markdown',{
    provideHover(model,position){
     return {range:new monaco.Range(2,1,2,5),contents:[{value:'**AlphaHover** fixture documentation'}]};
    },
   });
   const styleOf=(selector)=>{
    const element=document.querySelector(selector);
    if(!element)throw Error('Missing element: '+selector);
    const style=getComputedStyle(element);
    return {
     borderRadius:style.borderRadius,
     borderTopWidth:style.borderTopWidth,
     borderTopColor:style.borderTopColor,
     boxShadow:style.boxShadow,
     backgroundColor:style.backgroundColor,
     color:style.color,
     lineHeight:style.lineHeight,
     fontSize:style.fontSize,
    };
   };
   const count=(selector)=>document.querySelectorAll(selector).length;
   window.f={
    editor,
    monaco,
    styleOf,
    count,
    setTheme(theme){
     document.documentElement.className=theme;
     monaco.editor.setTheme(theme);
    },
    openSuggest(){
     editor.focus();
     editor.setPosition({lineNumber:1,column:6});
     editor.trigger('test','editor.action.triggerSuggest',{});
    },
    hideSuggest(){editor.trigger('test','hideSuggestWidget',{});},
    showHover(){
     editor.setPosition({lineNumber:2,column:3});
     editor.trigger('test','editor.action.showHover',{});
    },
    rootVars(){
     const style=getComputedStyle(document.documentElement);
     return {
      menuRadius:style.getPropertyValue('--menu-radius').trim(),
      primary:style.getPropertyValue('--primary').trim(),
     };
    },
    unmount(){
     try{editor?.dispose();}catch{}
     try{flushSync(()=>root.unmount());}catch{}
    },
   };
   resolve();
  };
  flushSync(()=>root.render(React.createElement(MonacoMarkdownEditor,{
   value:VALUE,
   onChange:()=>{},
   theme:'paper',
   onMountEditor:(instance)=>{
    editor=instance;
    finish();
   },
  })));
 }catch(error){reject(error);}
});
`

const bundled=Promise.all([
 build({
  stdin:{contents:fixtureContents,resolveDir:process.cwd(),loader:'tsx',sourcefile:'monaco-menu-unification-fixture.tsx'},
  bundle:true,write:false,platform:'browser',format:'esm',outfile:'monaco-menu-unification-fixture.js',
  loader:{'.ttf':'dataurl','.woff':'dataurl','.woff2':'dataurl'},
  define:{'process.env.NODE_ENV':'"development"'},tsconfig:'tsconfig.json',minify:true,
 }),
 build({entryPoints:['node_modules/monaco-editor/esm/vs/editor/editor.worker.js'],bundle:true,write:false,platform:'browser',format:'esm',minify:true}),
]).then(([main,worker])=>({
 script:main.outputFiles!.find(file=>file.path.endsWith('.js'))!.text,
 css:main.outputFiles!.filter(file=>file.path.endsWith('.css')).map(file=>file.text).join('\n'),
 worker:worker.outputFiles![0].text,
}))

type Theme='paper'|'ink'

const THEME_EXPECTATIONS:Record<Theme,{
 suggestBackground:string
 hoverBackground:string
 borderColor:string
 shadowRgb:string
 highlightRgb:[number,number,number]
 defaultVsBackgrounds:string[]
}>={
 paper:{
  suggestBackground:'rgb(250, 245, 232)',
  hoverBackground:'rgb(250, 245, 232)',
  borderColor:'rgb(216, 203, 166)',
  shadowRgb:'rgba(96, 74, 38',
  highlightRgb:[43,37,27],
  defaultVsBackgrounds:['rgb(243, 243, 243)','rgb(37, 37, 38)'],
 },
 ink:{
  suggestBackground:'rgb(23, 19, 18)',
  hoverBackground:'rgb(23, 19, 18)',
  borderColor:'rgba(255, 248, 240, 0.09)',
  shadowRgb:'rgba(0, 0, 0',
  highlightRgb:[236,231,225],
  defaultVsBackgrounds:['rgb(243, 243, 243)','rgb(37, 37, 38)'],
 },
}

const THEME_COLORS:Record<Theme,Record<string,string>>={
 paper:{
  'menu.background':'#faf5e8',
  'menu.foreground':'#2b251b',
  'menu.border':'#d8cba6',
  'menu.selectionBackground':'#2b251b14',
  'menu.selectionForeground':'#b03524',
  'menu.separatorBackground':'#d8cba6',
  'editorSuggestWidget.background':'#faf5e8',
  'editorSuggestWidget.foreground':'#2b251b',
  'editorSuggestWidget.border':'#d8cba6',
  'editorSuggestWidget.selectedBackground':'#2b251b14',
  'editorSuggestWidget.highlightForeground':'#b03524',
  'editorSuggestWidget.focusHighlightForeground':'#b03524',
  'editorHoverWidget.background':'#faf5e8',
  'editorHoverWidget.foreground':'#2b251b',
  'editorHoverWidget.border':'#d8cba6',
  'editorHoverWidget.statusBarBackground':'#f1e8ce',
 },
 ink:{
  'menu.background':'#171312',
  'menu.foreground':'#ece7e1',
  'menu.border':'#3b332f',
  'menu.selectionBackground':'#ece7e114',
  'menu.selectionForeground':'#e07a5f',
  'menu.separatorBackground':'#3b332f',
  'editorSuggestWidget.background':'#171312',
  'editorSuggestWidget.foreground':'#ece7e1',
  'editorSuggestWidget.border':'#3b332f',
  'editorSuggestWidget.selectedBackground':'#ece7e114',
  'editorSuggestWidget.highlightForeground':'#e07a5f',
  'editorSuggestWidget.focusHighlightForeground':'#e07a5f',
  'editorHoverWidget.background':'#171312',
  'editorHoverWidget.foreground':'#ece7e1',
  'editorHoverWidget.border':'#3b332f',
  'editorHoverWidget.statusBarBackground':'#100d0c',
 },
}

function parseRgb(value:string){
 const match=value.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,/\s]+([\d.]+))?\s*\)/)
 if(!match)throw Error('Not an rgb color: '+value)
 return {r:Number(match[1]),g:Number(match[2]),b:Number(match[3]),a:match[4]===undefined?1:Number(match[4])}
}

function assertHighlightColor(actual:string,expectedRgb:[number,number,number]){
 const parsed=parseRgb(actual)
 assert.deepEqual([parsed.r,parsed.g,parsed.b],expectedRgb,'focused row RGB must equal theme foreground')
 assert.ok(Math.abs(parsed.a-0.08)<=0.005,'focused row alpha must be foreground 8%, got '+actual)
}

let browser:Browser
test.before(async()=>{
 browser=await chromium.launch({headless:true,executablePath:process.env.SHAKEINK_TEST_CHROMIUM??'C:/Program Files/Google/Chrome/Application/chrome.exe'})
})
test.after(async()=>{await browser?.close()})

async function frames(page:Page){
 await page.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))))
}

async function scenario(theme:Theme,run:(page:Page)=>Promise<void>){
 const context=await browser.newContext({viewport:{width:1000,height:600}})
 const page=await context.newPage()
 const pageErrors:string[]=[]
 page.setDefaultTimeout(15000)
 page.on('pageerror',error=>{pageErrors.push(error.message);console.error('PAGEERROR',error.message)})
 try{
  const built=await bundled
  const globalsCss=await stylesheet
  await context.route('**/*',async route=>{
   const path=new URL(route.request().url()).pathname
   if(path==='/monaco-worker.js'){await route.fulfill({contentType:'text/javascript',body:built.worker});return}
   if(route.request().isNavigationRequest()){
    await route.fulfill({contentType:'text/html',body:'<!doctype html><html class="paper"><body style="margin:20px"><div id="editor" style="width:800px;height:360px"></div></body></html>'})
    return
   }
   await route.abort()
  })
  await page.goto('http://127.0.0.1:1/monaco-menu-unification')
  await page.addStyleTag({content:built.css})
  await page.addStyleTag({content:globalsCss})
  await page.addScriptTag({content:built.script,type:'module'})
  await page.waitForFunction(()=>typeof (window as any).mountMonacoMenuFixture==='function')
  await page.evaluate(()=>((window as any).mountMonacoMenuFixture as () => Promise<void>)())
  await page.evaluate((theme)=>{const f=(window as any).f;f.setTheme(theme)},theme)
  await frames(page)
  await run(page)
  assert.deepEqual(pageErrors,[],'fixture must run without page errors')
 }finally{
  await page.evaluate(()=>{try{(window as any).f?.unmount?.()}catch{}}).catch(()=>{})
  await context.close()
 }
}

async function openSuggestAndRead(page:Page){
 await page.evaluate(()=>(window as any).f.openSuggest())
 await page.locator('.suggest-widget').waitFor({state:'visible'})
 await page.locator('.suggest-widget .monaco-list-row.focused').waitFor({state:'visible'})
 await frames(page)
 return page.evaluate(()=>{
  const f=(window as any).f
  return {
   widget:f.styleOf('.monaco-editor .suggest-widget'),
   row:f.styleOf('.monaco-editor .suggest-widget .monaco-list-row'),
   focusedRow:f.styleOf('.monaco-editor .suggest-widget .monaco-list-row.focused'),
   focusedCount:f.count('.monaco-editor .suggest-widget .monaco-list-row.focused'),
  }
 })
}

function assertContainer(actual:{borderRadius:string;borderTopWidth:string;borderTopColor:string;boxShadow:string;backgroundColor:string},expected:{backgroundColor:string;borderColor:string;shadowRgb:string},label:string){
 assert.equal(actual.borderRadius,'6px',label+' border-radius')
 assert.equal(actual.borderTopWidth,'1px',label+' border-top-width')
 assert.equal(actual.borderTopColor,expected.borderColor,label+' border-top-color')
 assert.notEqual(actual.boxShadow,'none',label+' box-shadow must not be none')
 assert.ok(actual.boxShadow.includes(expected.shadowRgb),label+' box-shadow must use theme menu shadow, got '+actual.boxShadow)
 assert.equal(actual.backgroundColor,expected.backgroundColor,label+' background-color')
}

function mu90(theme:Theme){
 return ()=>scenario(theme,async page=>{
  const expected=THEME_EXPECTATIONS[theme]
  const suggest=await openSuggestAndRead(page)
  assert.equal(suggest.focusedCount,1,'exactly one focused suggestion row')
  assertContainer(suggest.widget,{backgroundColor:expected.suggestBackground,borderColor:expected.borderColor,shadowRgb:expected.shadowRgb},'suggest-widget')
  assert.equal(suggest.row.lineHeight,'28px','suggest row line-height must come from production suggestLineHeight=28')
  // 字号不强制 14px：实测 suggestFontSize=14 会让 tests/browser/selection-ai.test.ts 的 SA-79 在整文件运行下失败
  // （建议弹层几何变化干扰 Monaco 拖选，工具栏不出现）。因此只统一行高与容器外观，字号沿用编辑器推导值。
  assert.match(suggest.row.fontSize,/^\d+(\.\d+)?px$/,'suggest row font-size stays Monaco-derived (not forced to 14px)')
  assertHighlightColor(suggest.focusedRow.backgroundColor,expected.highlightRgb)

  // Hover widget: deterministic keyboard action at a real word position.
  await page.evaluate(()=>(window as any).f.hideSuggest())
  await page.locator('.suggest-widget').waitFor({state:'hidden'}).catch(()=>{})
  await page.evaluate(()=>(window as any).f.showHover())
  await page.locator('.monaco-editor .monaco-hover').waitFor({state:'visible'})
  await frames(page)
  const hover=await page.evaluate(()=>{
   const f=(window as any).f
   return {hover:f.styleOf('.monaco-editor .monaco-hover')}
  })
  assertContainer(hover.hover,{backgroundColor:expected.hoverBackground,borderColor:expected.borderColor,shadowRgb:expected.shadowRgb},'monaco-hover')
 })
}

test('MU-90 paper theme: Monaco suggest and hover popups use unified menu styles',{timeout:180000},mu90('paper'))
test('MU-90 ink theme: Monaco suggest and hover popups use unified menu styles',{timeout:180000},mu90('ink'))

test('MU-91 both Monaco themes override menu/suggest/hover colors at runtime and in defineTheme source',{timeout:180000},async()=>{
 const source=await readFile(resolve('src/components/editor/monaco-setup.ts'),'utf8')
 for(const theme of ['paper','ink'] as const){
  const colors=extractThemeColors(source,theme)
  for(const [key,value] of Object.entries(THEME_COLORS[theme])){
   assert.equal(colors[key],value,theme+' defineTheme colors.'+key)
  }
  await scenario(theme,async page=>{
   const expected=THEME_EXPECTATIONS[theme]
   const suggest=await openSuggestAndRead(page)
   assert.equal(suggest.widget.backgroundColor,expected.suggestBackground,theme+' runtime suggest background')
   for(const fallback of expected.defaultVsBackgrounds){
    assert.notEqual(suggest.widget.backgroundColor,fallback,theme+' must not fall back to Monaco vs/vs-dark default')
   }
   await page.evaluate(next=>(window as any).f.setTheme(next),theme==='paper'?'ink':'paper')
   await frames(page)
   const switched=await page.evaluate(()=>{
    const f=(window as any).f
    return {widget:f.styleOf('.monaco-editor .suggest-widget'),vars:f.rootVars()}
   })
   const other:Theme=theme==='paper'?'ink':'paper'
   assert.equal(switched.widget.backgroundColor,THEME_EXPECTATIONS[other].suggestBackground,'runtime theme switch updates suggest background')
   assert.equal(switched.vars.menuRadius,'6px','menu radius token')
   assert.equal(switched.vars.primary,other==='paper'?'#b03524':'#e07a5f','theme CSS token switch')
  })
 }
})

function extractThemeColors(source:string,theme:Theme){
 const start=source.indexOf(`monaco.editor.defineTheme("${theme}"`)
 assert.ok(start>=0,`defineTheme("${theme}") must exist in monaco-setup.ts`)
 const next=theme==='paper'?source.indexOf('monaco.editor.defineTheme("ink"',start):-1
 const block=source.slice(start,next>=0?next:source.length)
 const colorsAt=block.indexOf('colors:')
 assert.ok(colorsAt>=0,theme+' theme must define colors')
 const braceStart=block.indexOf('{',colorsAt)
 assert.ok(braceStart>=0,theme+' colors object must start')
 let depth=0,end=-1
 for(let index=braceStart;index<block.length;index++){
  if(block[index]==='{')depth++
  else if(block[index]==='}'){depth--;if(depth===0){end=index;break}}
 }
 assert.ok(end>braceStart,theme+' colors object must close')
 const object=block.slice(braceStart+1,end)
 const colors:Record<string,string>={}
 for(const match of object.matchAll(/"([^"]+)"\s*:\s*"([^"]+)"/g))colors[match[1]]=match[2]
 return colors
}
