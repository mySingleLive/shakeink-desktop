import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { transformSync } from "esbuild"
import { chatImagesForNovel, chatImagesFromParts, chatImageParts, chatImageKey, chatImagesSchema } from "../../src/lib/chat-images"
import { ChatExecutionController } from "../../src/lib/chat-stream"
import { STALE_INTERACTION_CODES } from "../../src/lib/chat-protocol"
import { chatTaskOverrides, newChatChoices, restoreChatChoices } from "../../src/lib/desktop/chat-defaults"
import { defaultState } from "../../desktop/core/settings"
import { taskDefaultsSchema, freezeTaskDefaults } from "../../desktop/shared/task-defaults"

function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(r => { resolve = r }); return { promise, resolve } }
function gatedJson(body: ReturnType<typeof deferred<unknown>>, entered: ReturnType<typeof deferred<void>>, status = 200) {
  const response = new Response("{}", { status, headers: { "content-type": "application/json" } })
  response.json = () => { entered.resolve(); return body.promise }
  return response
}
interface Slot {
  read: () => any
  write: (next: any) => void
}

interface ControlledHookOptions {
  state?: Record<string, any>
  messages?: any[]
  following?: string | null
  execution?: any
  storyActivity?: any
  cardSelection?: any
}

function controlledHook(options: ControlledHookOptions = {}) {
  const storeSetCalls: Array<Record<string, any>> = []
  const clearQueuedCalls: unknown[] = []
  const toastCalls: Array<{ method: string; text: string }> = []
  const invalidateQueriesCalls: unknown[] = []
  const sopPlanCalls: unknown[][] = []
  const cardClearCalls: unknown[] = []
  const storyActivitySetCalls: unknown[] = []
  const state: Record<string, any> = {
    accountId: "local-author", conversationId: "conversation-a", draftId: "draft-a", draftNovelId: "novel-a",
    recoveryStatus: "ready", modelChoice: { modelId: "model-a", effort: null }, modelChoiceExplicit: true,
    mode: "standard", modeExplicit: true, pendingRequest: null, draftAction: null, pendingQuestion: null,
    pendingPlan: null, isGenerating: false, queuedMessages: [], queuePaused: false, creatingNovel: false,
    suspendedExecution: false, recoveryNotice: null, draft: "",
    setIsGenerating(value: boolean) { state.isGenerating = value },
    setDraft(value: string) { state.draft = value },
    clearQueuedMessages() { clearQueuedCalls.push(true); state.queuedMessages = [] },
    requestChatFocus() { state.chatFocusNonce = (state.chatFocusNonce ?? 0) + 1 },
    clearRequestedConversation() { state.requestedConversationId = null },
    setMode(value: string) { state.mode = value },
    setModelChoice(value: unknown) { state.modelChoice = value },
  }
  Object.assign(state, options.state ?? {})
  const store = {
    getState: () => ({ ...state }),
    setState: (value: Record<string, unknown> | ((s: Record<string, any>) => Record<string, unknown>)) => {
      const patch = typeof value === "function" ? value(state) : value
      storeSetCalls.push({ ...patch })
      Object.assign(state, patch)
    },
  }
  const queryClient = { invalidateQueries(args?: unknown) { invalidateQueriesCalls.push(args) }, clear() {} }
  const storyActivityState: Record<string, any> = { activity: options.storyActivity ?? null }
  const storyActivityStore = {
    getState: () => storyActivityState,
    setState(value: Record<string, unknown> | ((s: Record<string, any>) => Record<string, unknown>)) {
      const patch = typeof value === "function" ? value(storyActivityState) : value
      storyActivitySetCalls.push({ ...patch })
      Object.assign(storyActivityState, patch)
    },
  }
  const cardSelectionState: Record<string, any> = { selection: options.cardSelection ?? null }
  const cardSelectionStore = {
    getState: () => ({ ...cardSelectionState, clearCard: () => { cardClearCalls.push(true); cardSelectionState.selection = null } }),
  }
  const toast = {
    error(text: string) { toastCalls.push({ method: "error", text }) },
    success(text: string) { toastCalls.push({ method: "success", text }) },
    info(text: string) { toastCalls.push({ method: "info", text }) },
    warning(text: string) { toastCalls.push({ method: "warning", text }) },
  }
  const slots: Slot[] = []
  const presets: Record<number, unknown> = {}
  if (options.execution !== undefined) presets[1] = options.execution
  if (options.messages !== undefined) presets[2] = options.messages
  if (options.following !== undefined) presets[5] = options.following
  const reactMock = {
    useState: (initial: unknown) => {
      const index = slots.length
      const hasPreset = Object.prototype.hasOwnProperty.call(presets, index)
      let current: any = hasPreset ? presets[index] : (typeof initial === "function" ? (initial as () => unknown)() : initial)
      const slot: Slot = {
        read: () => current,
        write: (next: any) => { current = typeof next === "function" ? next(current) : next },
      }
      slots.push(slot)
      return [current, slot.write]
    },
    useCallback: (fn: unknown) => fn,
    useEffect() {},
    useRef: (initial: unknown) => ({ current: initial }),
  }
  const output = { exports: {} as { useAgentChat(id: string): {
    send(text: string, novel: string | null, recovery?: unknown, approval?: unknown, storySelection?: unknown, staged?: "composer"): Promise<boolean>
    reconcilePending(): Promise<void>
    retryTurn(id: string): Promise<void>
    resetConversation(novel: string | null, draft?: string, action?: unknown, pending?: unknown): void
    loadConversation(id: string, options?: unknown): Promise<boolean>
    withdrawMessage(messageId: string, mode?: "withdraw" | "edit"): Promise<{ removed: number }>
  } } }
  const code = transformSync(readFileSync(new URL("../../src/components/chat/use-agent-chat.ts", import.meta.url), "utf8"), { loader: "ts", format: "cjs" }).code
  class SilentPublisher { constructor(..._args: unknown[]) {} push() {} flush() {} dispose() {} }
  class MockSessionRepository {
    constructor(..._args: unknown[]) {}
    get() { return undefined }
    save() {}
    remove() {}
  }
  async function* emptySSE() {}
  new Function("module", "exports", "require", code)(output, output.exports, (name: string) => {
    if (name === "react") return reactMock
    if (name === "@tanstack/react-query") return { useQueryClient: () => queryClient }
    if (name === "@/stores/chat") return { useChatStore: store }
    if (name === "@/stores/desktop") return { useDesktopStore: { getState: () => ({ bootstrap: { settings: defaultState.settings } }) } }
    if (name === "@desktop/core/settings") return { defaultState }
    if (name === "@desktop/shared/task-defaults") return { taskDefaultsSchema }
    if (name === "@/lib/desktop/chat-defaults") return { chatTaskOverrides, newChatChoices, restoreChatChoices }
    if (name === "@/lib/chat-images") return { chatImagesForNovel, chatImagesFromParts, chatImageKey, chatImagesSchema }
    if (name === "@/lib/chat-session") return { ChatSessionRepository: MockSessionRepository, emptyChatSession: {}, browserSessionStorage: () => null }
    if (name === "@/lib/chat-stream") return { ChatExecutionController, startChatStream: (id: string) => ({ message: { id, role: "assistant", toolCalls: [] }, status: "running", writeStarted: false }), finalizeAttempt: (s: any, status: string) => ({ ...s, status }), reduceChatStream: (s: unknown) => s }
    if (name === "@/lib/chat-parts") return { FramePublisher: SilentPublisher, parseChatParts: () => [] }
    if (name === "@/lib/chat-protocol") return { connectionFeedback: () => "ok", STALE_INTERACTION_CODES }
    if (name === "@/lib/ai/error-classification") return { ERROR_TEXT: {}, classifyWireError: () => ({ message: "fixture" }) }
    if (name === "@/lib/sse") return { readSSE: emptySSE }
    if (name === "@/stores/staged-changes") return { useStagedChangesStore: { getState: () => ({ takeForSend: () => [], markSent() {} }), setState() {} } }
    if (name === "@/stores/story-activity") return { useStoryActivityStore: storyActivityStore }
    if (name === "@/stores/tabs") return { useTabsStore: { getState: () => ({ activeTabId: null, openTab() {} }) }, buildTabId: (...parts: unknown[]) => parts.join(":") }
    if (name === "@/lib/story-task") return { storyTaskNavigationSchema: { safeParse: () => ({ success: false }) } }
    if (name === "@/components/chat/use-card-selection") return { useCardSelection: cardSelectionStore }
    if (name === "./SopPlanCard") return { invalidateSopPlan: (client: unknown, conversationId: unknown) => { sopPlanCalls.push([client, conversationId]) } }
    if (name === "./types") return { WRITE_TOOLS: new Set(), TOOL_LABELS: {} }
    if (name === "./scene-receipts") return { applySceneCommitReceipt() {} }
    if (name === "sonner") return { toast }
    return {}
  })
  const hook = output.exports.useAgentChat("local-author")
  return {
    state, hook, slots, slot: (index: number) => slots[index],
    read: (index: number) => slots[index].read(),
    write: (index: number, next: any) => slots[index].write(next),
    execution: slots[1]?.read(),
    queryClient, storeSetCalls, clearQueuedCalls, toastCalls, invalidateQueriesCalls, sopPlanCalls, cardClearCalls,
    storyActivitySetCalls, storyActivityState, cardSelectionState,
  }
}
async function withFetch(run: () => Promise<void>) { const prior = globalThis.fetch; try { await run() } finally { globalThis.fetch = prior } }
function turn(conversationId = "conversation-a") { return { turn: { id: "turn-a", conversationId, latestAttemptId: "attempt-a", status: "failed", interaction: null }, attempts: [], messages: [], recovery: { latest: true, canRetry: true, canResume: false, hasEffects: false, unknownExternal: false } } }

test("retry state lookup completed after a conversation switch cannot submit the old turn into the new conversation", async () => withFetch(async () => {
  const lookup = deferred<Response>(); const posts: unknown[] = []
  globalThis.fetch = async (url, init) => {
    if (String(url) === "/api/chat/turns/turn-a") return lookup.promise
    posts.push(JSON.parse(String(init?.body))); return new Response(JSON.stringify({ code: "MODEL_NOT_SELECTED", error: "fixture" }), { status: 400 })
  }
  const f = controlledHook(); const running = f.hook.retryTurn("turn-a")
  f.state.conversationId = "conversation-b"; f.state.draftId = "draft-b"; f.state.draftNovelId = "novel-b"; f.state.modelChoice = { modelId: "model-b", effort: null }
  lookup.resolve(new Response(JSON.stringify(turn()))); await running
  assert.deepEqual(posts, []); assert.equal(f.state.conversationId, "conversation-b"); assert.equal(f.state.isGenerating, false)
}))

test("late accepted JSON body after reset cannot restore the cancelled conversation or overwrite the new draft", async () => withFetch(async () => {
  const body = deferred<unknown>(); const entered = deferred<void>()
  globalThis.fetch = async () => gatedJson(body, entered)
  const f = controlledHook(); const running = f.hook.send("hello", "novel-a"); await entered.promise
  f.hook.resetConversation("novel-b"); const newDraft = f.state.draftId
  body.resolve({ ...turn(), turn: { ...turn().turn, defaultsSnapshot: freezeTaskDefaults(defaultState.settings.agent, 1) } }); await running
  assert.equal(f.state.conversationId, null); assert.equal(f.state.draftId, newDraft); assert.equal(f.state.draftNovelId, "novel-b")
}))

test("retry lookup cannot resume after navigating away and returning to the same saved conversation and draft", async () => withFetch(async () => {
  const lookup = deferred<Response>(); const posts: unknown[] = []
  globalThis.fetch = async (url, init) => {
    if (String(url) === "/api/chat/turns/turn-a") return lookup.promise
    posts.push(JSON.parse(String(init?.body))); return new Response(JSON.stringify({ error: "fixture" }), { status: 400 })
  }
  const f = controlledHook(); const running = f.hook.retryTurn("turn-a")
  f.hook.resetConversation("novel-b")
  f.state.conversationId = "conversation-a"; f.state.draftId = "draft-a"; f.state.draftNovelId = "novel-a"
  lookup.resolve(new Response(JSON.stringify(turn()))); await running
  assert.deepEqual(posts, []); assert.equal(f.state.isGenerating, false)
}))

test("late error JSON cannot clear a new draft's pending request", async () => withFetch(async () => {
  const body = deferred<unknown>(); const entered = deferred<void>()
  globalThis.fetch = async () => gatedJson(body, entered, 400)
  const f = controlledHook(); const running = f.hook.send("hello", "novel-a"); await entered.promise
  f.hook.resetConversation("novel-b"); const pending = { clientRequestId: "new-request", body: '{"message":"new draft"}' }; f.state.pendingRequest = pending
  body.resolve({ error: "old request rejected", code: "MODEL_NOT_SELECTED" }); await running
  assert.deepEqual(f.state.pendingRequest, pending); assert.equal(f.state.conversationId, null); assert.equal(f.state.draftNovelId, "novel-b")
}))

test("accepted defaults retain an explicit choice and mode changed while the submission body is pending", async () => withFetch(async () => {
  const body = deferred<unknown>(); const entered = deferred<void>()
  globalThis.fetch = async url => String(url) === "/api/chat" ? gatedJson(body, entered) : new Response(JSON.stringify(turn()))
  const f = controlledHook(); const running = f.hook.send("hello", "novel-a"); await entered.promise
  f.state.modelChoice = { modelId: "next-explicit-model", effort: "high" }; f.state.modelChoiceExplicit = true; f.state.mode = "plan"; f.state.modeExplicit = true
  body.resolve({ ...turn(), turn: { ...turn().turn, defaultsSnapshot: freezeTaskDefaults({ ...defaultState.settings.agent, textModelId: "accepted-model" }, 1) } }); await running
  assert.deepEqual(f.state.modelChoice, { modelId: "next-explicit-model", effort: "high" }); assert.equal(f.state.mode, "plan")
}))

/** 待答问答夹具：完整 interaction 与 AskUserPanel 提交文本一致 */
function pendingQuestionFixture() {
  return { markerStyle: "letters" as const, questions: [{ question: "合成待答问题", options: ["合成选择"] }],
    interaction: { turnId: "turn-pending", id: "ia-pending", revision: 1, action: "answer" as const } }
}

test("失效 interaction 的 4xx 不得复活待答问答面板", async () => withFetch(async () => {
  for (const code of ["INTERACTION_STALE", "INTERACTION_CONSUMED", "NAVIGATION_REFRESHED"]) {
    globalThis.fetch = async () => new Response(JSON.stringify({ code, error: "fixture" }), { status: 409 })
    const f = controlledHook(); f.state.pendingQuestion = pendingQuestionFixture()
    const accepted = await f.hook.send("【回答问题】合成待答问题\n我的回答：合成选择", "novel-a")
    assert.equal(accepted, false)
    assert.equal(f.state.pendingQuestion, null, code + " 必须关闭旧问答面板")
    assert.equal(f.state.isGenerating, false)
  }
}))

test("网络失败仍恢复待答问答面板以便重试", async () => withFetch(async () => {
  globalThis.fetch = async () => { throw new TypeError("fetch failed") }
  const f = controlledHook(); const pending = pendingQuestionFixture(); f.state.pendingQuestion = pending
  await f.hook.send("【回答问题】合成待答问题\n我的回答：合成选择", "novel-a")
  assert.deepEqual(f.state.pendingQuestion, pending)
  assert.equal(f.state.isGenerating, false)
}))

test("非失效 4xx 仍恢复待答问答面板，白名单不误伤", async () => withFetch(async () => {
  globalThis.fetch = async () => new Response(JSON.stringify({ code: "INTERACTION_ACTION_INVALID", error: "交互动作不匹配" }), { status: 409 })
  const f = controlledHook(); const pending = pendingQuestionFixture(); f.state.pendingQuestion = pending
  await f.hook.send("【回答问题】合成待答问题\n我的回答：合成选择", "novel-a")
  assert.deepEqual(f.state.pendingQuestion, pending)
  assert.equal(f.state.isGenerating, false)
}))

test("VERSION_CONFLICT 仍恢复待答问答面板，保留「查看最新选项」路径", async () => withFetch(async () => {
  globalThis.fetch = async () => new Response(JSON.stringify({ code: "VERSION_CONFLICT", error: "审批或计划内容已变化" }), { status: 409 })
  const f = controlledHook(); const pending = pendingQuestionFixture(); f.state.pendingQuestion = pending
  await f.hook.send("【回答问题】合成待答问题\n我的回答：合成选择", "novel-a")
  assert.deepEqual(f.state.pendingQuestion, pending)
  assert.equal(f.state.isGenerating, false)
}))

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })
}
function messageView(id: string, role: "user" | "assistant", content = id) { return { id, role, content, toolCalls: [] } }
function messageRecord(id: string, role: "USER" | "ASSISTANT", content = id, createdAt = "2026-01-02T03:04:05.000Z") { return { id, role, content, createdAt } }
function assertResetAfterFallbackReload(f: ReturnType<typeof controlledHook>, label: string) {
  const resetCall = f.storeSetCalls.find(call =>
    call.isGenerating === false && call.pendingQuestion === null && call.pendingPlan === null
    && call.suspendedExecution === false && call.recoveryNotice === null && call.pendingRequest === null
    && call.draftAction === null && call.queuePaused === false)
  assert.ok(resetCall, label + "必须先执行统一状态复位")
  assert.equal(f.clearQueuedCalls.length, 1, label + "必须清理队列")
  assert.deepEqual(f.state.queuedMessages, [])
  assert.ok(f.storyActivitySetCalls.some(call => (call as any).activity === null), label + "必须清空 storyActivity")
  assert.equal(f.storyActivityState.activity, null)
  assert.equal(f.cardClearCalls.length, 1, label + "必须清空选卡")
  assert.equal(f.cardSelectionState.selection, null)
  assert.equal(f.sopPlanCalls.length, 1, label + "必须失效 SOP 计划")
  assert.equal(f.sopPlanCalls[0][0], f.queryClient)
  assert.equal(f.sopPlanCalls[0][1], "conversation-a")
  assert.ok(f.invalidateQueriesCalls.some(call => JSON.stringify(call) === JSON.stringify({ queryKey: ["chat-conversations"] })), label + "必须刷新会话列表缓存")
  assert.equal(f.state.pendingQuestion, null)
  assert.equal(f.state.pendingPlan, null)
  assert.equal(f.state.suspendedExecution, false)
  assert.equal(f.state.recoveryNotice, null)
  assert.equal(f.state.pendingRequest, null)
  assert.equal(f.state.draftAction, null)
}

function turnStateFixture(overrides: Record<string, any> = {}) {
  const base = {
    turn: { id: "turn-a", conversationId: "conversation-a", latestAttemptId: "attempt-a", status: "succeeded", interaction: null },
    attempts: [] as any[],
    messages: [] as any[],
    recovery: { latest: true, canRetry: false, canResume: false, hasEffects: false, unknownExternal: false },
  }
  return { ...base, ...overrides, turn: { ...base.turn, ...(overrides.turn ?? {}) }, recovery: { ...base.recovery, ...(overrides.recovery ?? {}) } }
}

test("WD-K01 withdrawMessage 前置校验矩阵：任一条件不满足即抛错且不发请求", async () => withFetch(async () => {
  const cases: Array<{ name: string; options: ControlledHookOptions }> = [
    { name: "recoveryStatus", options: { state: { recoveryStatus: "restoring" } } },
    { name: "isGenerating", options: { state: { isGenerating: true } } },
    { name: "following", options: { following: "turn-follow" } },
    { name: "creatingNovel", options: { state: { creatingNovel: true } } },
    { name: "conversationId null", options: { state: { conversationId: null } } },
    { name: "execution.busy", options: { execution: { busy: true, revision: 0, cancel() {} } } },
  ]
  for (const item of cases) {
    let fetchCount = 0
    globalThis.fetch = async () => { fetchCount++; return jsonResponse({ removed: 1, turnState: null }) }
    const f = controlledHook(item.options)
    await assert.rejects(f.hook.withdrawMessage("u2", "withdraw"), Error, item.name)
    assert.equal(fetchCount, 0, item.name + " 不应发出请求")
  }
}))

test("WD-K02 归属基准在 cancel() 之后取，响应返回后应用 turnState 且不重载会话", async () => withFetch(async () => {
  const responseGate = deferred<Response>()
  const entered = deferred<void>()
  const f = controlledHook({ messages: [messageView("u1", "user"), messageView("a1", "assistant"), messageView("u2", "user"), messageView("a2", "assistant")] })
  const execution = f.slot(1).read() as ChatExecutionController
  const revisionBefore = execution.revision
  const originalCancel = execution.cancel.bind(execution)
  const cancelRevisions: number[] = []
  let cancelCalls = 0
  execution.cancel = () => { cancelCalls++; originalCancel(); cancelRevisions.push(execution.revision) }
  let snapshot: { owner: string; rev: number } | null = null
  const urls: string[] = []
  globalThis.fetch = async (url) => {
    const target = String(url)
    urls.push(target)
    if (target === "/api/chat/conversations/conversation-a/withdraw") {
      snapshot = { owner: JSON.stringify([f.state.accountId, f.state.conversationId, f.state.draftId]), rev: execution.revision }
      entered.resolve()
      return responseGate.promise
    }
    return jsonResponse({ conversation: { id: "conversation-a", novelId: "novel-a" }, messages: [], turnState: null })
  }
  const running = f.hook.withdrawMessage("u2", "withdraw")
  await entered.promise
  assert.equal(cancelCalls, 1)
  assert.equal(cancelRevisions.length, 1)
  assert.ok(snapshot)
  const captured = snapshot as { owner: string; rev: number }
  assert.equal(captured.rev, cancelRevisions[0], "请求发出时基准 revision 必须等于 cancel 之后的 revision")
  assert.ok(captured.rev > revisionBefore, "基准 revision 必须在 cancel 之后取")
  responseGate.resolve(jsonResponse({ removed: 2, turnState: turnStateFixture({ turn: { id: "turn-running", status: "running" } }) }))
  assert.deepEqual(await running, { removed: 2 })
  assert.equal(f.slot(5).read(), "turn-running", "applyTurnState 应被应用（running 回合更新 following）")
  assert.equal(urls.filter(u => u === "/api/chat/conversations/conversation-a").length, 0, "owner/rev 未变时不得重载会话")
}))

test("WD-K03 请求地址、方法与请求体：mode 区分 withdraw 与 edit", async () => withFetch(async () => {
  for (const mode of ["withdraw", "edit"] as const) {
    const calls: Array<{ url: string; method?: string; headers?: unknown; body?: unknown }> = []
    globalThis.fetch = async (url, init) => {
      calls.push({ url: String(url), method: init?.method, headers: init?.headers, body: init?.body ? JSON.parse(String(init.body)) : undefined })
      return jsonResponse({ removed: 2, turnState: turnStateFixture() })
    }
    const f = controlledHook({ messages: [messageView("u1", "user"), messageView("a1", "assistant"), messageView("u2", "user"), messageView("a2", "assistant")] })
    const result = await f.hook.withdrawMessage("u2", mode)
    assert.deepEqual(result, { removed: 2 })
    assert.equal(calls.length, 1)
    assert.equal(calls[0].url, "/api/chat/conversations/conversation-a/withdraw")
    assert.equal(calls[0].method, "POST")
    assert.equal((calls[0].headers as Record<string, string>)["Content-Type"], "application/json")
    assert.deepEqual(calls[0].body, { messageId: "u2", mode })
  }
}))

test("WD-K04 撤回成功后 messages 截断到目标消息之前，不触发会话重载", async () => withFetch(async () => {
  const urls: string[] = []
  globalThis.fetch = async (url) => {
    const target = String(url)
    urls.push(target)
    if (target === "/api/chat/conversations/conversation-a/withdraw") return jsonResponse({ removed: 2, turnState: turnStateFixture() })
    return jsonResponse({ conversation: { id: "conversation-a", novelId: "novel-a" }, messages: [], turnState: null })
  }
  const f = controlledHook({ messages: [messageView("u1", "user"), messageView("a1", "assistant"), messageView("u2", "user"), messageView("a2", "assistant")] })
  await f.hook.withdrawMessage("u2", "withdraw")
  assert.deepEqual(f.slot(2).read().map((m: any) => m.id), ["u1", "a1"])
  assert.equal(urls.length, 1)
}))

test("WD-K05 撤回成功后重置 hook 可观测状态与相关缓存", async () => withFetch(async () => {
  const responseGate = deferred<Response>()
  const entered = deferred<void>()
  const sentinelQuestion = pendingQuestionFixture()
  const sentinelPlan = { turnId: "turn-x", id: "plan-x", revision: 1, kind: "planApproval", state: "pending", payload: { title: "合成计划", summary: "合成摘要", steps: [] } }
  const f = controlledHook({
    messages: [messageView("u1", "user"), messageView("a1", "assistant"), messageView("u2", "user"), messageView("a2", "assistant")],
    state: {
      pendingQuestion: sentinelQuestion, pendingPlan: sentinelPlan, suspendedExecution: true, recoveryNotice: "合成提示",
      pendingRequest: { clientRequestId: "req-1", body: "{}" }, draftAction: { kind: "outlineRebuild" },
      queuedMessages: [{ id: "q1" }], queuePaused: true, isGenerating: false,
    },
    storyActivity: { conversationId: "conversation-a", toolCallId: "tool-1", title: "合成活动", text: "", state: "working" },
    cardSelection: { conversationId: "conversation-a", novelId: "novel-a", chapterId: "ch-1", chapterTitle: "合成章节", candidateId: "cand-1", label: "合成候选" },
  })
  const execution = f.slot(1).read() as ChatExecutionController
  const originalCancel = execution.cancel.bind(execution)
  let cancelCalls = 0
  execution.cancel = () => { cancelCalls++; originalCancel() }
  globalThis.fetch = async (url) => {
    if (String(url) === "/api/chat/conversations/conversation-a/withdraw") { entered.resolve(); return responseGate.promise }
    return jsonResponse({ conversation: { id: "conversation-a", novelId: "novel-a" }, messages: [], turnState: null })
  }
  const running = f.hook.withdrawMessage("u2", "withdraw")
  await entered.promise
  f.slot(5).write("turn-follow")
  f.state.isGenerating = true
  responseGate.resolve(jsonResponse({ removed: 2, turnState: turnStateFixture({ turn: { status: "succeeded" } }) }))
  await running
  assert.equal(f.slot(5).read(), null)
  assert.equal(cancelCalls, 1)
  assert.equal(f.state.isGenerating, false)
  const resetCall = f.storeSetCalls.find(call => "pendingRequest" in call && call.pendingRequest === null && "draftAction" in call && call.draftAction === null)
  assert.ok(resetCall, "必须显式重置 store 状态")
  assert.equal(resetCall.pendingQuestion, null)
  assert.equal(resetCall.pendingPlan, null)
  assert.equal(resetCall.suspendedExecution, false)
  assert.equal(resetCall.recoveryNotice, null)
  assert.equal(resetCall.queuePaused, false)
  assert.equal(resetCall.isGenerating, false)
  assert.equal(f.state.pendingQuestion, null)
  assert.equal(f.state.pendingPlan, null)
  assert.equal(f.state.suspendedExecution, false)
  assert.equal(f.state.recoveryNotice, null)
  assert.equal(f.state.pendingRequest, null)
  assert.equal(f.state.draftAction, null)
  assert.equal(f.clearQueuedCalls.length, 1)
  assert.deepEqual(f.state.queuedMessages, [])
  assert.equal(f.state.queuePaused, false)
  assert.ok(f.storyActivitySetCalls.some(call => call && (call as any).activity === null))
  assert.equal(f.storyActivityState.activity, null)
  assert.equal(f.cardClearCalls.length, 1)
  assert.equal(f.cardSelectionState.selection, null)
  assert.equal(f.sopPlanCalls.length, 1)
  assert.equal(f.sopPlanCalls[0][0], f.queryClient)
  assert.equal(f.sopPlanCalls[0][1], "conversation-a")
  assert.ok(f.invalidateQueriesCalls.some(call => JSON.stringify(call) === JSON.stringify({ queryKey: ["chat-conversations"] })))
}))

test("WD-K06 响应 turnState 非空且归属未变时 applyTurnState 重建 pendingQuestion / pendingPlan / messages / following", async () => withFetch(async () => {
  const messages = [messageView("u1", "user"), messageView("a1", "assistant"), messageView("u2", "user"), messageView("a2", "assistant")]
  const fetchFor = (turnState: any) => async (url: unknown) => {
    if (String(url) === "/api/chat/conversations/conversation-a/withdraw") return jsonResponse({ removed: 2, turnState })
    return jsonResponse({ conversation: { id: "conversation-a", novelId: "novel-a" }, messages: [], turnState: null })
  }
  const questionInteraction = { kind: "question", id: "ia-q", revision: 1, state: "pending", payload: { questions: [{ question: "合成待答问题", options: ["合成选择"] }], markerStyle: "letters" } }
  let f = controlledHook({ messages })
  globalThis.fetch = fetchFor(turnStateFixture({
    turn: { id: "turn-q", status: "waiting_user", interaction: questionInteraction },
    messages: [{ id: "srv-a", role: "ASSISTANT", content: "合成回答", createdAt: "2026-01-02T03:04:05.000Z", turnId: "turn-q" }],
  }))
  await f.hook.withdrawMessage("u2", "withdraw")
  assert.deepEqual(f.state.pendingQuestion, {
    questions: [{ question: "合成待答问题", options: ["合成选择"] }], markerStyle: "letters",
    interaction: { turnId: "turn-q", id: "ia-q", revision: 1, action: "answer" },
  })
  assert.equal(f.state.pendingPlan, null)
  assert.deepEqual(f.slot(2).read().map((m: any) => m.id), ["u1", "a1", "srv-a"])
  assert.equal(f.slot(5).read(), null)

  const planPayload = { title: "合成计划提案", summary: "合成摘要", steps: [] }
  const planInteraction = { kind: "planApproval", id: "ia-p", revision: 1, state: "pending", payload: planPayload }
  f = controlledHook({ messages })
  globalThis.fetch = fetchFor(turnStateFixture({ turn: { id: "turn-p", status: "waiting_user", interaction: planInteraction } }))
  await f.hook.withdrawMessage("u2", "withdraw")
  assert.deepEqual(f.state.pendingPlan, { ...planInteraction, turnId: "turn-p", payload: planPayload })
  assert.equal(f.state.pendingQuestion, null)

  f = controlledHook({ messages })
  globalThis.fetch = fetchFor(turnStateFixture({ turn: { id: "turn-run", status: "running" } }))
  await f.hook.withdrawMessage("u2", "withdraw")
  assert.equal(f.slot(5).read(), "turn-run")
  assert.equal(f.state.suspendedExecution, true)
}))

test("WD-K07 turnState 为 null 且 removed > 0 时重载会话并恢复草稿快照", async () => withFetch(async () => {
  const calls: Array<{ url: string; method: string }> = []
  const detail = {
    conversation: { id: "conversation-a", novelId: "novel-a" },
    messages: [messageRecord("srv-u1", "USER", "合成用户一"), messageRecord("srv-a1", "ASSISTANT", "合成回答一")],
    turnState: null,
  }
  globalThis.fetch = async (url, init) => {
    const target = String(url)
    calls.push({ url: target, method: init?.method ?? "GET" })
    if (target === "/api/chat/conversations/conversation-a/withdraw") return jsonResponse({ removed: 2, turnState: null })
    if (target === "/api/chat/conversations/conversation-a") return jsonResponse(detail)
    throw new Error("unexpected request " + target)
  }
  const f = controlledHook({
    messages: [messageView("u1", "user"), messageView("a1", "assistant"), messageView("u2", "user"), messageView("a2", "assistant")],
    state: { draft: "已有草稿", draftId: "draft-snapshot" },
  })
  const result = await f.hook.withdrawMessage("u2", "withdraw")
  assert.deepEqual(result, { removed: 2 })
  assert.equal(calls.filter(c => c.url === "/api/chat/conversations/conversation-a" && c.method === "GET").length, 1)
  assert.deepEqual(f.slot(2).read().map((m: any) => m.id), ["srv-u1", "srv-a1"])
  assert.equal(f.slot(2).read()[0].role, "user")
  assert.equal(f.slot(2).read()[1].role, "assistant")
  assert.equal(f.state.draft, "已有草稿")
  assert.equal(f.state.draftId, "draft-snapshot")
}))

test("WD-K08 请求在途会话被切换（owner 变化）时不改界面、不重载，只提示会话已切换", async () => withFetch(async () => {
  const responseGate = deferred<Response>()
  const entered = deferred<void>()
  const calls: string[] = []
  globalThis.fetch = async (url) => {
    const target = String(url)
    calls.push(target)
    if (target === "/api/chat/conversations/conversation-a/withdraw") { entered.resolve(); return responseGate.promise }
    return jsonResponse({ conversation: { id: "conversation-a", novelId: "novel-a" }, messages: [], turnState: null })
  }
  const f = controlledHook({
    messages: [messageView("u1", "user"), messageView("a1", "assistant"), messageView("u2", "user"), messageView("a2", "assistant")],
    state: { draft: "原草稿", draftId: "draft-a" },
  })
  const running = f.hook.withdrawMessage("u2", "withdraw")
  await entered.promise
  f.state.conversationId = "conversation-b"; f.state.draftId = "draft-b"; f.state.draft = "新会话草稿"
  responseGate.resolve(jsonResponse({ removed: 2, turnState: turnStateFixture({ turn: { conversationId: "conversation-b" } }) }))
  await assert.rejects(running, /会话已切换，请重新核对/)
  assert.deepEqual(f.slot(2).read().map((m: any) => m.id), ["u1", "a1", "u2", "a2"])
  assert.equal(calls.filter(c => c === "/api/chat/conversations/conversation-a").length, 0)
  assert.equal(calls.length, 1)
  assert.equal(f.toastCalls.length, 1)
  assert.ok(f.toastCalls[0].text.includes("会话已切换，请重新核对"))
  assert.equal(f.state.conversationId, "conversation-b")
  assert.equal(f.state.draftId, "draft-b")
  assert.equal(f.state.draft, "新会话草稿")
  assert.equal(f.storeSetCalls.length, 0)
}))

test("WD-K09 owner 未变但执行基准 revision 变化时重载会话并保留草稿快照", async () => withFetch(async () => {
  const responseGate = deferred<Response>()
  const entered = deferred<void>()
  const calls: Array<{ url: string; method: string }> = []
  const detail = {
    conversation: { id: "conversation-a", novelId: "novel-a" },
    messages: [messageRecord("srv-u1", "USER", "合成用户一"), messageRecord("srv-a1", "ASSISTANT", "合成回答一")],
    turnState: null,
  }
  globalThis.fetch = async (url, init) => {
    const target = String(url)
    calls.push({ url: target, method: init?.method ?? "GET" })
    if (target === "/api/chat/conversations/conversation-a/withdraw") { entered.resolve(); return responseGate.promise }
    if (target === "/api/chat/conversations/conversation-a") return jsonResponse(detail)
    throw new Error("unexpected request " + target)
  }
  const sentinelQuestion = pendingQuestionFixture()
  const sentinelPlan = { turnId: "turn-x", id: "plan-x", revision: 1, kind: "planApproval", state: "pending", payload: { title: "合成计划", summary: "合成摘要", steps: [] } }
  const f = controlledHook({
    messages: [messageView("u1", "user"), messageView("a1", "assistant"), messageView("u2", "user"), messageView("a2", "assistant")],
    state: {
      draft: "撤回前草稿", draftId: "draft-before",
      pendingQuestion: sentinelQuestion, pendingPlan: sentinelPlan, suspendedExecution: true, recoveryNotice: "合成提示",
      pendingRequest: { clientRequestId: "req-reset-1", body: "{}" }, draftAction: { kind: "outlineRebuild" },
      queuedMessages: [{ id: "q-reset-1" }], queuePaused: true, isGenerating: false,
    },
    storyActivity: { conversationId: "conversation-a", toolCallId: "tool-reset-1", title: "合成活动", text: "", state: "working" },
    cardSelection: { conversationId: "conversation-a", novelId: "novel-a", chapterId: "ch-reset-1", chapterTitle: "合成章节", candidateId: "cand-reset-1", label: "合成候选" },
  })
  const execution = f.slot(1).read() as ChatExecutionController
  const running = f.hook.withdrawMessage("u2", "withdraw")
  await entered.promise
  execution.cancel()
  responseGate.resolve(jsonResponse({ removed: 2, turnState: turnStateFixture() }))
  await running
  assert.equal(calls.filter(c => c.url === "/api/chat/conversations/conversation-a" && c.method === "GET").length, 1)
  assert.deepEqual(f.slot(2).read().map((m: any) => m.id), ["srv-u1", "srv-a1"])
  assert.equal(f.state.draft, "撤回前草稿")
  assert.equal(f.state.draftId, "draft-before")
  assertResetAfterFallbackReload(f, "revision 变化分支")
}))

test("WD-K10 本地找不到目标消息时重载会话并保留草稿与草稿 id", async () => withFetch(async () => {
  const calls: Array<{ url: string; method: string }> = []
  const detail = {
    conversation: { id: "conversation-a", novelId: "novel-a" },
    messages: [messageRecord("srv-u1", "USER", "合成用户一"), messageRecord("srv-a1", "ASSISTANT", "合成回答一")],
    turnState: null,
  }
  globalThis.fetch = async (url, init) => {
    const target = String(url)
    calls.push({ url: target, method: init?.method ?? "GET" })
    if (target === "/api/chat/conversations/conversation-a/withdraw") return jsonResponse({ removed: 1, turnState: turnStateFixture() })
    if (target === "/api/chat/conversations/conversation-a") return jsonResponse(detail)
    throw new Error("unexpected request " + target)
  }
  const sentinelQuestion = pendingQuestionFixture()
  const sentinelPlan = { turnId: "turn-x", id: "plan-x", revision: 1, kind: "planApproval", state: "pending", payload: { title: "合成计划", summary: "合成摘要", steps: [] } }
  const f = controlledHook({
    messages: [messageView("u1", "user"), messageView("a1", "assistant")],
    state: {
      draft: "保留中的草稿", draftId: "draft-keep",
      pendingQuestion: sentinelQuestion, pendingPlan: sentinelPlan, suspendedExecution: true, recoveryNotice: "合成提示",
      pendingRequest: { clientRequestId: "req-reset-2", body: "{}" }, draftAction: { kind: "outlineRebuild" },
      queuedMessages: [{ id: "q-reset-2" }], queuePaused: true, isGenerating: false,
    },
    storyActivity: { conversationId: "conversation-a", toolCallId: "tool-reset-2", title: "合成活动", text: "", state: "working" },
    cardSelection: { conversationId: "conversation-a", novelId: "novel-a", chapterId: "ch-reset-2", chapterTitle: "合成章节", candidateId: "cand-reset-2", label: "合成候选" },
  })
  await f.hook.withdrawMessage("u-missing", "withdraw")
  assert.equal(calls.filter(c => c.url === "/api/chat/conversations/conversation-a" && c.method === "GET").length, 1)
  assert.deepEqual(f.slot(2).read().map((m: any) => m.id), ["srv-u1", "srv-a1"])
  assert.equal(f.state.draft, "保留中的草稿")
  assert.equal(f.state.draftId, "draft-keep")
  assertResetAfterFallbackReload(f, "本地找不到目标消息分支")
}))

test("WD-K11 撤回请求非 2xx 时 rejects 且界面与 store 状态不变、不重载、不应用 turnState", async () => withFetch(async () => {
  const calls: string[] = []
  const preset = [messageView("u1", "user"), messageView("a1", "assistant"), messageView("u2", "user"), messageView("a2", "assistant")]
  const sentinelQuestion = pendingQuestionFixture()
  const sentinelPlan = { turnId: "turn-x", id: "plan-x", revision: 1, kind: "planApproval", state: "pending", payload: { title: "合成计划", summary: "合成摘要", steps: [] } }
  const pendingRequest = { clientRequestId: "req-keep", body: "{}" }
  const draftAction = { kind: "outlineRebuild" }
  globalThis.fetch = async (url) => {
    const target = String(url)
    calls.push(target)
    if (target === "/api/chat/conversations/conversation-a/withdraw") {
      return jsonResponse({ error: "请先停止当前任务", code: "CONVERSATION_BUSY", removed: 2, turnState: turnStateFixture({ turn: { status: "running" } }) }, 409)
    }
    return jsonResponse({ conversation: { id: "conversation-a", novelId: "novel-a" }, messages: [], turnState: null })
  }
  const f = controlledHook({
    messages: preset,
    state: {
      pendingQuestion: sentinelQuestion, pendingPlan: sentinelPlan, suspendedExecution: true, recoveryNotice: "保留提示",
      pendingRequest, draftAction, queuedMessages: [{ id: "q-keep" }], queuePaused: true, draft: "保留草稿", draftId: "draft-a",
    },
  })
  await assert.rejects(f.hook.withdrawMessage("u2", "withdraw"), /请先停止当前任务/)
  assert.deepEqual(f.slot(2).read().map((m: any) => m.id), ["u1", "a1", "u2", "a2"])
  assert.deepEqual(f.state.pendingQuestion, sentinelQuestion)
  assert.deepEqual(f.state.pendingPlan, sentinelPlan)
  assert.equal(f.state.suspendedExecution, true)
  assert.equal(f.state.recoveryNotice, "保留提示")
  assert.equal(f.state.pendingRequest, pendingRequest)
  assert.equal(f.state.draftAction, draftAction)
  assert.equal(f.state.queuePaused, true)
  assert.deepEqual(f.state.queuedMessages, [{ id: "q-keep" }])
  assert.equal(f.slot(5).read(), null)
  assert.equal(f.storeSetCalls.length, 0)
  assert.equal(f.clearQueuedCalls.length, 0)
  assert.equal(calls.length, 1)
}))

test("WD-K12 时间字段：toMessageView 映射 createdAt、非有限值兜底 undefined，乐观用户消息与服务端 id 替换保留", async () => withFetch(async () => {
  const createdAtIso = "2026-01-02T03:04:05.000Z"
  globalThis.fetch = async () => jsonResponse({
    conversation: { id: "conversation-a", novelId: "novel-a" },
    messages: [messageRecord("srv-u1", "USER", "合成用户一", createdAtIso), messageRecord("srv-a1", "ASSISTANT", "合成回答一", "not-a-date")],
  })
  let f = controlledHook()
  await f.hook.loadConversation("conversation-a")
  const loaded = f.slot(2).read()
  assert.equal(loaded.length, 2)
  assert.equal(loaded[0].createdAt, Date.parse(createdAtIso))
  assert.equal(loaded[1].createdAt, undefined)

  const chatGate = deferred<Response>()
  const entered = deferred<void>()
  let reconcileCreatedAt = "2026-01-02T03:04:05.000Z"
  globalThis.fetch = async (url) => {
    const target = String(url)
    if (target === "/api/chat") { entered.resolve(); return chatGate.promise }
    if (target === "/api/chat/turns/turn-srv") {
      return jsonResponse(turnStateFixture({
        turn: { id: "turn-srv", status: "interrupted", latestAttemptId: "attempt-srv" },
        messages: [{ id: "user-srv", role: "USER", content: "合成用户文本", createdAt: reconcileCreatedAt, turnId: "turn-srv" }],
      }))
    }
    throw new Error("unexpected request " + target)
  }
  f = controlledHook()
  const running = f.hook.send("合成用户文本", "novel-a")
  await entered.promise
  const optimistic = f.slot(2).read().find((m: any) => m.role === "user")
  assert.ok(optimistic)
  assert.equal(typeof optimistic.createdAt, "number")
  assert.ok(Number.isFinite(optimistic.createdAt))
  assert.ok(optimistic.id.startsWith("local-"))
  reconcileCreatedAt = new Date(optimistic.createdAt).toISOString()
  chatGate.resolve(new Response(new ReadableStream({ start(controller) { controller.close() } }), {
    status: 200,
    headers: {
      "Content-Type": "text/event-stream",
      "X-Conversation-Id": "conversation-a",
      "X-Turn-Id": "turn-srv",
      "X-Attempt-Id": "attempt-srv",
      "X-Assistant-Message-Id": "assistant-srv",
      "X-User-Message-Id": "user-srv",
    },
  }))
  const accepted = await running
  assert.equal(accepted, true)
  const replaced = f.slot(2).read().find((m: any) => m.id === "user-srv")
  assert.ok(replaced, "服务端受理后应以服务端 id 替换乐观用户消息")
  assert.equal(replaced.createdAt, optimistic.createdAt)
}))

test("WD-K13 请求在途 owner 已变时即使响应含非空 turnState 也不应用、不改 messages、不重载", async () => withFetch(async () => {
  const responseGate = deferred<Response>()
  const entered = deferred<void>()
  const calls: string[] = []
  globalThis.fetch = async (url) => {
    const target = String(url)
    calls.push(target)
    if (target === "/api/chat/conversations/conversation-a/withdraw") { entered.resolve(); return responseGate.promise }
    return jsonResponse({ conversation: { id: "conversation-b", novelId: "novel-b" }, messages: [], turnState: null })
  }
  const sentinelQuestion = pendingQuestionFixture()
  const sentinelPlan = { turnId: "turn-sentinel", id: "plan-sentinel", revision: 1, kind: "planApproval", state: "pending", payload: { title: "哨兵计划", summary: "哨兵摘要", steps: [] } }
  const f = controlledHook({
    messages: [messageView("u1", "user"), messageView("a1", "assistant"), messageView("u2", "user"), messageView("a2", "assistant")],
    state: { pendingQuestion: sentinelQuestion, pendingPlan: sentinelPlan, draft: "原草稿", draftId: "draft-a" },
  })
  const running = f.hook.withdrawMessage("u2", "withdraw")
  await entered.promise
  f.state.conversationId = "conversation-b"; f.state.draftId = "draft-b"; f.state.draft = "新会话草稿"
  responseGate.resolve(jsonResponse({
    removed: 2,
    turnState: turnStateFixture({
      turn: { id: "turn-new", status: "waiting_user", interaction: { kind: "question", id: "ia-new", revision: 1, state: "pending", payload: { questions: [{ question: "新问题", options: ["新选项"] }] } } },
    }),
  }))
  await assert.rejects(running, /会话已切换，请重新核对/)
  assert.deepEqual(f.state.pendingQuestion, sentinelQuestion)
  assert.deepEqual(f.state.pendingPlan, sentinelPlan)
  assert.deepEqual(f.slot(2).read().map((m: any) => m.id), ["u1", "a1", "u2", "a2"])
  assert.equal(calls.filter(c => c === "/api/chat/conversations/conversation-a").length, 0)
  assert.equal(calls.length, 1)
  assert.ok(f.toastCalls.some(t => t.text.includes("会话已切换")))
  assert.equal(f.storeSetCalls.length, 0)
}))

test("680 图片引用由显式发送消费，旁路不携带，拒绝保留，受理后清除且历史可复看", async () => withFetch(async () => {
  const id = "e4068d3f-0dc1-4de9-ae1a-c32f832c81a4"
  const images = [{ title:"头像", src:`/_desktop/assets/${id}/${id}.png`, novelId:"novel-a" }]
  const requests: Array<{images?:unknown}> = []
  let accepted = false
  globalThis.fetch = async (url, init) => {
    if (String(url) !== "/api/chat") return Response.json({
      conversation: { id:"conversation-a", novelId:"novel-a" },
      messages: [{ ...messageRecord("u", "USER", "图片", "2026-01-02T03:04:05.000Z"), parts:chatImageParts(images) }],
    })
    requests.push(JSON.parse(String(init?.body)))
    if (!accepted) return Response.json({ error: "图片已过期" },{ status:422 })
    return Response.json(turn())
  }
  const f = controlledHook({ state:{ draftImages:images } })
  assert.equal(await f.hook.send("其他消息", "novel-a"), false)
  assert.equal(requests[0].images,undefined)
  assert.deepEqual(f.state.draftImages,images)
  const submit = () => f.hook.send("看图", "novel-a", undefined, undefined, undefined, "composer")
  assert.equal(await submit(),false)
  assert.deepEqual(requests[1].images,images)
  assert.deepEqual(f.state.draftImages,images)
  assert.equal(f.state.pendingRequest,null)
  accepted = true
  assert.equal(await submit(),true)
  assert.deepEqual(f.state.draftImages,[])
  await f.hook.loadConversation("conversation-a")
  assert.deepEqual(f.slot(2).read()[0].images,images)
}))

test("680 历史图片引用损坏只显示本条失效，切换后不会遗留旧消息", async () => withFetch(async () => {
  globalThis.fetch = async () => Response.json({
    conversation: { id:"conversation-b", novelId:"novel-a" },
    messages: [{...messageRecord("new-user","USER","新会话","2026-01-02T03:04:05.000Z"), parts:[{type:"image-reference",image:{src:"file:///tmp/bad.png"}}]}],
  })
  const f = controlledHook({messages:[{id:"old-user",role:"user",content:"之前的会话"}]})
  assert.equal(await f.hook.loadConversation("conversation-b"),true)
  assert.equal(f.slot(2).read()[0].id,"new-user")
  assert.equal(f.slot(2).read()[0].invalidImages,true)
}))

test("680 编辑图文消息待核对时按原始请求重放，保留未提交的图片草稿", async () => withFetch(async () => {
  const id = "e4068d3f-0dc1-4de9-ae1a-c32f832c81a4"
  const first = { title:"第一张", src:`/_desktop/assets/${id}/${id}.png`, novelId:"novel-a" }
  const second = { ...first, title:"第二张", src:first.src.replace(".png",".jpg") }
  const request = {clientRequestId:"pending-original",message:"修改正文",images:[first], novelId:"novel-a",conversationId:"conversation-a"}
  const body = JSON.stringify(request)
  let replayed = ""
  globalThis.fetch = async (_,init) => { replayed = String(init?.body); return Response.json(turn()) }
  const f = controlledHook({state:{ pendingRequest:{clientRequestId:request.clientRequestId,body}, draftImages:[second,first] }})
  await f.hook.reconcilePending()
  assert.equal(replayed,body)
  assert.deepEqual(f.state.draftImages,[second])
}))

test("684 未关联对话纯图没有作品字段，恢复确认保留正确会话和原请求", async () => withFetch(async () => {
  const image = { title:"剪贴板", src:"/_desktop/chat-images/e4068d3f-0dc1-4de9-ae1a-c32f832c81a4.png", novelId:null, kind:"image" }
  const requests:string[] = []
  globalThis.fetch = async (_url,init) => {
    requests.push(String(init?.body))
    return requests.length === 1 ? Response.json({error:"待核对"},{status:500}) : Response.json(turn())
  }
  const f = controlledHook({state:{draftImages:[image],draftNovelId:null}})
  assert.equal(await f.hook.send("", null, undefined, undefined, undefined, "composer"),false)
  const initial = JSON.parse(requests[0])
  assert.equal(initial.message,"图片")
  assert.equal(Object.hasOwn(initial,"novelId"),false)
  assert.deepEqual(initial.images,[image])
  assert.deepEqual(f.state.draftImages,[image])
  f.state.draftNovelId = "novel-b"
  await f.hook.reconcilePending()
  assert.equal(requests.length,1)
  f.state.draftNovelId = null
  f.state.conversationId = "conversation-b"
  await f.hook.reconcilePending()
  assert.equal(requests.length,1)
  f.state.conversationId = "conversation-a"
  await f.hook.reconcilePending()
  assert.equal(requests[1],requests[0])
  assert.equal(f.state.draftNovelId,null)
  assert.deepEqual(f.state.draftImages,[])
}))

test("684 直接再次发送相同外部图不得复用属于其他会话或作品的待核对请求", async () => withFetch(async () => {
  const images = [{ title:"截图", src:"/_desktop/chat-images/e4068d3f-0dc1-4de9-ae1a-c32f832c81a4.png", novelId:null, kind:"image" }]
  let calls = 0
  globalThis.fetch = async () => { calls++; return Response.json(turn()) }
  for (const original of [
    {conversationId:"conversation-b",novelId:"novel-a"},
    {conversationId:"conversation-a"},
  ]) {
    const clientRequestId = "pending-external"
    const body = JSON.stringify({clientRequestId,message:"图片",images,...original})
    const f = controlledHook({state:{draftImages:images,pendingRequest:{clientRequestId,body}}})
    assert.equal(await f.hook.send("", "novel-a", undefined, undefined, undefined, "composer"),false)
    assert.equal(calls,0)
    assert.deepEqual(f.state.draftImages,images)
  }
}))
