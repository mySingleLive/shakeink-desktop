import assert from "node:assert/strict"
import { test } from "node:test"
import { join } from "node:path"
import { mkdtemp, rm, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { pathToFileURL } from "node:url"
import { readChatClipboard } from "../../desktop/main/chat-image-import"

function source(data: Record<string, string>) {
  return { types: Object.keys(data), async getType(type: string) { return new Blob([data[type]], { type }) } }
}
const ref = "/_desktop/chat-images/00000000-0000-4000-8000-000000000001.png"
function setup() {
  const bytes: string[] = []
  const host = {
    assertActive() {}, matches: async (_png: Blob) => false,
    save: async (value: Uint8Array) => { bytes.push(Buffer.from(value).toString()); return ref },
  }
  return { bytes, host }
}
test("684 A 外部剪贴板含原始 JPEG、WebP 或多种图片表示时，每项仅导入一份", async () => {
  const {bytes,host}=setup()
  await readChatClipboard([source({"image/jpeg":"jpeg","image/webp":"alternative","text/plain":"caption"}),
    source({"image/webp":"webp"})],host)
  assert.deepEqual(bytes,["jpeg","webp"])
})
test("684 A 只选同一剪贴板项的图片，复用预览引用，不将附带文字插入草稿",async()=>{
  const { bytes, host } = setup()
  const mixed = source({ "text/plain":"caption", "image/png":"screenshot" })
  assert.deepEqual(await readChatClipboard([mixed],host),{kind:"images",images:[{src:ref,title:"粘贴的图片"}],skipped:0})
  host.matches = async () => true
  assert.deepEqual(await readChatClipboard([mixed],host),{kind:"preview"})
  assert.deepEqual(bytes,["screenshot"])
  assert.deepEqual(await readChatClipboard([source({"text/plain":"普通文本"})],host),{kind:"text",text:"普通文本"})
  assert.deepEqual(await readChatClipboard([],host),{kind:"text",text:""})
})
test("684 A 文件管理器的本地图片列表优先，忽略重复的位图表示，拒绝链接、远端、目录与非图片文件",async t=>{
  const root=await mkdtemp(join(tmpdir(),"684-clipboard-"))
  t.after(()=>rm(root,{recursive:true,force:true}))
  const file=join(root,"测试 image.png")
  await writeFile(file,"from-file")
  await writeFile(join(root,"text.txt"),"not an image")
  await symlink(file,join(root,"link.png"))
  const uris=[file,join(root,"link.png"),root,join(root,"text.txt")].map(p=>pathToFileURL(p).href)
  const item=source({"text/uri-list":[...uris,"file://not-local/private.png","https://invalid.example/preview.png"].join("\r\n"), "image/png":"duplicate"})
  const { bytes,host }=setup()
  const result=await readChatClipboard([item],host)
  assert.ok(result.kind==="images")
  assert.deepEqual(result.images,[{title:"测试 image.png",src:ref}])
  assert.deepEqual(bytes,["from-file"])
  assert.equal(JSON.stringify(result).includes(root),false)
})
test("684 C 读取前后校验焦点，不能把迟到或超大图片交给 worker",async()=>{
  const {bytes,host}=setup()
  let active=true
  host.assertActive=()=>{if(!active)throw Error("已失焦")}
  await assert.rejects(readChatClipboard([{types:["image/png"],async getType(){ active=false;return new Blob(["late"]) }}],host))
  active=true
  const result=await readChatClipboard([{types:["image/png"],async getType(){return {size:33*1024*1024} as Blob}}],host)
  assert.deepEqual(result,{kind:"images",images:[],skipped:1})
  assert.deepEqual(bytes,[])
})

test("684 B 名额仅按新图计算，已满时不落盘。无效文件引用不屏蔽一起复制的位图",async()=>{
  const {bytes,host}=setup()
  const item=source({"image/png":"pixels","text/uri-list":"file:///missing/other.txt"})
  const list=Array.from({length:8},(_,i)=>"url-"+i)
  const full=await readChatClipboard([item],host,list)
  assert.ok(full.kind==="images" && full.full)
  const crops=await readChatClipboard([source({"image/png":"pixels"})],host,Array(8).fill("same-source"))
  assert.ok(crops.kind==="images" && crops.full)
  assert.deepEqual(bytes,[])
  const next=await readChatClipboard([item],host,list.slice(1))
  assert.ok(next.kind==="images")
  assert.deepEqual(next.images,[{src:ref,title:"粘贴的图片"}])
  assert.deepEqual(bytes,["pixels"])
})
