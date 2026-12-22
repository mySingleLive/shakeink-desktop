import { strict as assert } from "node:assert"
import { test } from "node:test"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import sharp from "sharp"
import { generateText, type ModelMessage } from "ai"
import { createOpenAI } from "@ai-sdk/openai"
import { createOllamaTransport } from "@/lib/ai/ollama-transport"
import { WorkspaceAssets } from "@desktop/service/workspace-assets"
import { runInDatabaseContext, type DatabaseContext } from "@desktop/service/context"
import { attachChatImages, loadChatImages } from "@desktop/handlers/chat/images"

test("684 当前本地作者的全局附件可与作品裁剪图混发，拒绝账号、目录、路径和画幅越权", async t => {
  const root = await mkdtemp(join(tmpdir(),"chat-images-"))
  const inbox = await mkdtemp(join(tmpdir(),"chat-inbox-"))
  for (const dir of [root,inbox]) t.after(() => rm(dir,{recursive:true,force:true}))
  const assets = new WorkspaceAssets(root), globalAssets = new WorkspaceAssets(inbox,{inbox:true})
  const workspaceId = "1c0208ae-8948-49e4-a1ce-f6fdd1b1e2dc"
  const database = {novel:{findFirst:async({where}:{where:{id:string}})=>where.id === "book" ? {id:where.id} : null}} as unknown as DatabaseContext["database"]
  const author = {userId:"local-author", novelId:null}
  const external = await globalAssets.importChatImage(await sharp({create:{width:95,height:60,channels:4,background:"blue"}}).png().toBuffer())
  const avatar = await assets.save(await sharp({create:{width:20,height:40,channels:3,background:"red"}}).png().toBuffer())
  const image = {novelId:null,title:"粘贴",kind:"image" as const,src:"/_desktop/chat-images/"+external.filename}
  const workImage = {novelId:"book",title:"头像",kind:"avatar" as const,src:`/_desktop/assets/${workspaceId}/${avatar.filename}`}
  await runInDatabaseContext({workspaceId:"inbox",assets:globalAssets,database}, async () => {
    assert.equal((await loadChatImages(author,[image])).length,1)
    await assert.rejects(loadChatImages({...author,userId:"other"},[image]))
    await assert.rejects(loadChatImages(author,[workImage]))
    await assert.rejects(loadChatImages(author,[{...workImage,novelId:null}]))
  })
  const linked={...author,novelId:"book"}
  await runInDatabaseContext({workspaceId,assets,database}, async () => {
    await assert.rejects(loadChatImages(linked,[{...image,src:"/_desktop/chat-images/"+avatar.filename}]))
  })
  await runInDatabaseContext({workspaceId,assets,globalAssets,database}, async () => {
    const mixed = await loadChatImages(linked,[image,workImage])
    assert.deepEqual(await Promise.all(mixed.map(async p => {
      const {width,height} = await sharp(p.data as Buffer).metadata()
      return [p.mediaType,width,height]
    })), [["image/jpeg",95,60],["image/jpeg",20,20]])
    await assert.rejects(loadChatImages({...linked,userId:"other"},[image]))
    await assert.rejects(loadChatImages({...linked,novelId:"removed"},[image]))
    await assert.rejects(loadChatImages(linked,[{...image,novelId:"book"}]))
    await assert.rejects(loadChatImages(linked,[{...image,kind:"avatar"}]))
    await assert.rejects(loadChatImages(linked,[{...image,crop:{x:0,y:0,w:.5,h:1}}]))
    await assert.rejects(loadChatImages(linked,[{...image,src:"/_desktop/chat-images/"+avatar.filename}]))
  })
})

test("680 隔离作品读取、校验、裁剪、多模态协议真实序列化，不改原始消息，不把来源和标题发送给模型", async t => {
  const root = await mkdtemp(join(tmpdir(), "chat-test-"))
  t.after(() => rm(root, { recursive: true, force: true }))
  const workspaceId = "1c0208ae-8948-49e4-a1ce-f6fdd1b1e2dc"
  const assets = new WorkspaceAssets(root)
  const white = await sharp({create:{width:80,height:40,channels:3,background:"white"}}).png().toBuffer()
  const {filename,id} = await assets.save(white)
  const scope = {userId:"local-author",novelId:"work1"}
  const src = `/_desktop/assets/${workspaceId}/${filename}`
  const reference = { title:"测试图片", src, novelId:scope.novelId, crop:{x:0,y:0,w:.25,h:1} }
  const scene = { title:"场景", src:`/api/novels/work1/scenes/park/images/${id}/asset`, novelId:scope.novelId }
  const database = {
    novel:{findFirst:async({where}:{where:typeof scope & {id:string}}) => where.id === scope.novelId && where.userId === scope.userId ? {id:scope.novelId} : null},
    scene:{findFirst:async({where}:{where:{id:string}}) => where.id === "park" ? {id:"park"} : null},
    sceneImage:{findFirst:async() => ({filename})},
  } as unknown as DatabaseContext["database"]
  await runInDatabaseContext({workspaceId,assets,database}, async () => {
    const parts = await loadChatImages(scope, [reference,scene])
    assert.equal(parts.length,2)
    const {width,height} = await sharp(parts[0].data as Buffer).metadata()
    assert.deepEqual([width,height],[20,40])
    const history:ModelMessage[] = [{role:"user",content:"之前"},{role:"assistant",content:"答复"},{role:"user",content:"请描述"}]
    const messages = attachChatImages(history,parts)
    assert.equal(history.at(-1)?.content,"请描述")
    assert.equal(messages[0].content,"之前")
    let sent = ""
    const model = createOpenAI({apiKey:"unused",fetch:async(_,init) => {
      sent = String(init?.body)
      return Response.json({id:"id",created:0,model:"test",choices:[{index:0,message:{role:"assistant",content:"答复"},finish_reason:"stop"}]})
    }}).chat("test")
    await generateText({model,messages,maxRetries:0})
    assert.doesNotMatch(sent,/测试图片|_desktop|\/api\/novels/)
    const request = JSON.parse(sent)
    const content = request.messages.at(-1).content
    assert.deepEqual(content.map((part:{type:string})=>part.type),["text","image_url","image_url"])
    assert.match(content[1].image_url.url,/^data:image\/jpeg;base64,/)
    let native = ""
    const transport = createOllamaTransport({endpoint:"http://localhost",contextWindow:32768,fetch:async(_,init)=>{
      native = String(init?.body)
      return Response.json({message:{role:"assistant",content:"ok"},done:true})
    }})
    await transport("http://localhost/chat/completions",{method:"POST",body:sent})
    assert.deepEqual(JSON.parse(native).messages.at(-1).images,content.slice(1).map((part:{image_url:{url:string}})=>part.image_url.url.split(",")[1]))
    await assert.rejects(loadChatImages({...scope,userId:"other"},[reference]))
    await assert.rejects(loadChatImages({...scope,novelId:"other"},[reference]))
    await assert.rejects(loadChatImages(scope,[{...reference,src:src.replace(workspaceId, id)}]))
    await assert.rejects(loadChatImages(scope,[{...scene,src:scene.src.replace("park","deleted")}]))
    await writeFile(join(root,"assets",filename),"bad data")
    await assert.rejects(loadChatImages(scope,[reference]))
  })
})
