import { strict as assert } from "node:assert"
import { test } from "node:test"
import { preparePreviewCopy, preparePreviewPaste, referencePreviewImage, registerPreviewImageTarget } from "@/components/chat/reference-preview-image"
import { useChatStore } from "@/stores/chat"
import { chatRequestSchema } from "@/lib/chat-protocol"
import { ChatSessionRepository, emptyChatSession } from "@/lib/chat-session"
import { chatImagesFromParts, chatImageParts } from "@/lib/chat-images"

const id = "9add7fba-967d-4f3b-ba88-3dc48e104d2a"
const novelId = "work1"
const image = { title: "角色头像", novelId, src: `/_desktop/assets/${id}/${id}.png`, kind: "avatar" as const, crop: {x: 0, y: 0, w: .5, h: 1} }
const other = { title: "场景", novelId, src: `/api/novels/${novelId}/scenes/park/images/${id}/asset` }
test("684 外部图片草稿在未关联对话和作品对话中均可恢复，不能把作品资源伪装成全局图片", () => {
  const local = { title:"截图", novelId:null, src:`/_desktop/chat-images/${id}.png`, kind:"image" as const }
  const saved = new Map<string,string>()
  const storage = { getItem:(key:string)=>saved.get(key) ?? null, setItem:(key:string,value:string)=>{saved.set(key,value)}, removeItem:(key:string)=>{saved.delete(key)} }
  const body = {clientRequestId:"external-image",message:"图片",images:[local]}
  for (const input of [body, {...body, novelId, images:[image,local]}]) {
    const entry = { ...emptyChatSession(), novelId:"novelId" in input ? input.novelId : null, draftImages:input.images,
      pendingRequest:{clientRequestId:input.clientRequestId,body:JSON.stringify(input)} }
    const repository = new ChatSessionRepository("local-author",storage)
    repository.save(entry)
    assert.deepEqual(new ChatSessionRepository("local-author",storage).read().entry,entry)
    assert.deepEqual(chatRequestSchema.parse(input).images,input.images)
    assert.deepEqual(chatImagesFromParts(chatImageParts(input.images)),input.images)
  }
  for (const invalid of [
    {...local,novelId}, {...local,kind:"avatar"}, {...local,crop:image.crop}, {...image,novelId:null},
    {...other,novelId:null}, {...local,src:local.src+"?path=bad"}, {...local,src:local.src.replace(id,"..")},
    {...local,src:local.src.replace(".png",".svg")}, {...local,src:"file:///tmp/external.png"},
  ]) assert.equal(chatRequestSchema.safeParse({...body,images:[invalid]}).success,false)
  assert.equal(chatRequestSchema.safeParse({...body,images:[local,image]}).success,false)
  assert.equal(chatRequestSchema.safeParse({...body,images:[local,local]}).success,false)
  assert.equal(chatRequestSchema.safeParse({...body,retryOfTurnId:"turn"}).success,false)
})
test("681 只向原账号、当前作品及草稿粘贴，保留其他附件，区分裁剪并遵守数量上限", async () => {
  const before = useChatStore.getState()
  const editor = {} as HTMLElement
  const unregister = registerPreviewImageTarget(() => ({ userId:"me", novelId, editor, focus: () => assert.fail("粘贴不应抢焦点") }))
  const match = async () => true
  const check = () => {}
  try {
    useChatStore.setState({ accountId:"me", draftId:"a", draftNovelId:novelId, recoveryStatus:"ready", draftImages:[other] })
    assert.equal(preparePreviewCopy({...image,src:"file:///tmp/wrong.png"}),undefined)
    const first = preparePreviewCopy(image)!
    first.commit()
    assert.equal(preparePreviewPaste({} as HTMLElement),undefined)
    const initial = preparePreviewPaste(editor)!
    useChatStore.setState({ accountId:"someone-else" })
    assert.equal(preparePreviewPaste(editor),undefined)
    await initial(match,check)
    useChatStore.setState({ accountId:"me", draftNovelId:"other" })
    await preparePreviewPaste(editor)?.(match,check)
    useChatStore.setState({ draftNovelId:novelId })
    const stale = preparePreviewPaste(editor)!
    useChatStore.setState({ conversationId:"new" })
    await stale(match,check)
    const overwritten = preparePreviewPaste(editor)!
    const next = preparePreviewCopy({...image,crop:{...image.crop,x:.5}})!
    next.commit()
    await overwritten(match,check)
    assert.deepEqual(useChatStore.getState().draftImages,[other])
    await preparePreviewPaste(editor)!((copyId) => Promise.resolve(copyId === next.copyId),check)
    preparePreviewCopy(image)!.commit()
    await preparePreviewPaste(editor)!(match,check)
    const attached = useChatStore.getState().draftImages
    assert.deepEqual(attached.map(i=>i.crop?.x),[undefined,.5,0])
    const full = Array.from({length:8},(_,i)=>({...image,crop:{...image.crop,x:(i+1)/20}}))
    useChatStore.setState({ draftImages:full })
    await preparePreviewPaste(editor)!(match,check)
    assert.deepEqual(useChatStore.getState().draftImages,full)
  } finally { unregister(); useChatStore.setState(before) }
})
test("680 引导只附图，保留文本、排队与裁剪，不重复、不换会话，关闭输入时拒绝", () => {
  const before = useChatStore.getState()
  useChatStore.setState({ accountId: "a", draftId: "draft1", draftNovelId: null, draft: "正文", recoveryStatus: "ready", queuedMessages: [{ id:"1", text:"排队" }] })
  let focused = 0
  const unregister = registerPreviewImageTarget(() => ({ userId:"a", novelId, focus: () => focused++ }))
  try {
    assert.equal(referencePreviewImage(image), true)
    assert.equal(referencePreviewImage(other), true)
    assert.equal(referencePreviewImage(image), true)
    const state = useChatStore.getState()
    assert.equal(state.draft, "正文")
    assert.equal(state.draftNovelId, novelId)
    assert.deepEqual(state.draftImages, [image, other])
    assert.equal(state.queuedMessages.length, 1)
    assert.equal(state.pendingRequest, null)
    assert.equal(focused, 3)
    assert.equal(referencePreviewImage({...image, crop:{...image.crop, x:.5}}), true)
    assert.equal(useChatStore.getState().draftImages.length,3)
    assert.equal(referencePreviewImage({...image, novelId:"work2"}), false)
    useChatStore.setState({accountId:"b"})
    assert.equal(referencePreviewImage(image), false)
    useChatStore.setState({accountId:"a", requestedConversationId:"other"})
    assert.equal(referencePreviewImage(image), false)
    assert.equal(focused, 4)
  } finally { unregister(); useChatStore.setState(before) }
  assert.equal(referencePreviewImage(image), false)
})
test("680 草稿与历史只存白名单引用，旧记录兼容，禁止外部地址、跨作品、重复、裁剪越界和重试篡改", () => {
  const saved = new Map<string,string>()
  const storage = { getItem:(key:string)=>saved.get(key) ?? null, setItem:(key:string,value:string)=>{saved.set(key,value)}, removeItem:(key:string)=>{saved.delete(key)} }
  const repo = new ChatSessionRepository("account", storage)
  const entry = { ...emptyChatSession(), draft:"正文", novelId, draftImages:[image,other] }
  repo.save(entry)
  assert.deepEqual(new ChatSessionRepository("account",storage).read().entry,entry)
  assert.equal(new ChatSessionRepository("other",storage).read().entry,null)
  const body = {clientRequestId:"requestId",novelId,message:"正文",images:entry.draftImages}
  const pendingRequest = {
    clientRequestId: body.clientRequestId, body: JSON.stringify(body),
    imageTextRestore: { before: "", after: entry.draft },
  }
  repo.save({ ...entry, pendingRequest })
  assert.deepEqual(new ChatSessionRepository("account", storage).read().entry?.pendingRequest, pendingRequest)
  assert.deepEqual(chatRequestSchema.parse(body).images, entry.draftImages)
  assert.deepEqual(chatImagesFromParts(chatImageParts(entry.draftImages)), entry.draftImages)
  assert.equal(chatImagesFromParts(null), undefined)
  for (const invalid of [{src:"file:///tmp/image.jpg"},{src:"https://example.org"},{src:"data:image/png;base64,abc"},{novelId:"other"},{src:other.src.replace(novelId,"n2")},{crop:{x:.5,y:0,w:1,h:1}},{bytes:"data:image/png;base64,abc"}]) {
    assert.equal(chatRequestSchema.safeParse({...body,images:[{...image,...invalid}]}).success,false)
  }
  assert.equal(chatRequestSchema.safeParse({...body,images:[image,image]}).success,false)
  assert.equal(chatRequestSchema.safeParse({...body,retryOfTurnId:"turn"}).success,false)
})
