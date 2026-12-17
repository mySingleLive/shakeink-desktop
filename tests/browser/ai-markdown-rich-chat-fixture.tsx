/* docs/647 TC-C 夹具：真实 ChatPanel + 受控 HTTP 响应；无监听服务、无模型、无 Key。 */
import React from "react"
import { createRoot } from "react-dom/client"
import { flushSync } from "react-dom"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { ThemeProvider } from "next-themes"
import { Toaster } from "sonner"
import { ChatPanel } from "./src/components/layout/ChatPanel"
import { TextContextMenuHost } from "./src/components/desktop/TextContextMenuHost"
import { DesktopCommandController } from "./src/components/desktop/DesktopCommandController"
import { useChatStore } from "./src/stores/chat"
import { useDesktopStore } from "./src/stores/desktop"
import { useTabsStore } from "./src/stores/tabs"
import { useCardSelection } from "./src/components/chat/use-card-selection"
import { useStagedChangesStore } from "./src/stores/staged-changes"
import { defaultState } from "./desktop/core/settings"
import { diagramLoadCount, diagramRenderCount } from "./src/components/editor/live/diagram"

type Mounted = {
  unexpected: { path: string; method: string }[]
  clipboard: () => string
  loads: () => number
  renders: () => number
  response: (id: string, body: unknown, status?: number) => void
  request: (id: string) => void
  state: () => { conversationId: string | null; recoveryStatus: string; isGenerating: boolean; draft: string; modelChoice: string | null }
  modelsLoaded: () => boolean
  streamIds: () => { conversationId: string; turnId: string; attemptId: string; userId: string; assistantId: string } | null
  streamOpen: () => boolean
  push: (event: unknown) => boolean
  end: () => void
  unmount: () => void
}

export function mountChatDiagram(): Mounted {
  sessionStorage.clear(); localStorage.clear()
  const model = { id: "11111111-1111-4111-8111-111111111111", name: "合成组件模型", provider: "openai", modelId: "fixture", tier: "NORMAL", contextWindow: 0, free: false, thinkingEfforts: [] }
  const state = structuredClone(defaultState)
  state.settings.agent.textModelId = null
  const bootstrap = { ...state, revision: 1, platform: "win32" as const, systemDark: false, version: "fixture", draftSessionId: "fixture-session" }
  const unexpected: { path: string; method: string }[] = []
  let clipboardText = ""
  ;(window as unknown as { desktop: unknown }).desktop = Object.freeze({
    readClipboardText: async () => clipboardText,
    writeClipboardText: async (text: string) => { clipboardText = text },
    command: async () => {},
    novelImport: async () => ({ view: null }),
  })
  useDesktopStore.setState({ bootstrap, saving: 0, error: null })
  useTabsStore.setState({ tabs: [], activeTabId: null })
  useCardSelection.setState({ selection: null })
  useStagedChangesStore.setState({ batches: {}, chips: [] })
  useChatStore.setState({
    accountId: null, recoveryStatus: "restoring", recoveryNotice: null, storageNotice: null, conversationId: null, requestedConversationId: null,
    newConversationRequested: false, newConversationPayload: null, draft: "", draftNovelId: null, pendingNovelTitle: null, pendingNovelPosition: null,
    novelCreationRequestId: null, creatingNovel: false, isGenerating: false, suspendedExecution: false, pendingQuestion: null, pendingPlan: null,
    pendingRequest: null, queuedMessages: [], queuePaused: false, modelChoice: { modelId: model.id, effort: null }, modelChoiceExplicit: true,
    mode: "standard", modeExplicit: false,
  })
  const loads = new Map<string, { status: number; body: unknown }>()
  type StreamInfo = { conversationId: string; turnId: string; attemptId: string; userId: string; assistantId: string }
  let activeStream: { info: StreamInfo; push: (event: unknown) => boolean; end: () => void; open: () => boolean } | null = null
  const acceptedTurns = new Map<string, StreamInfo & { message: string; createdAt: string; text: () => string }>()
  let streamSeq = 0
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 0 }, mutations: { retry: false } } })
  const detail = (id: string) => ({ conversation: { id, novelId: null, modelId: null, title: "合成会话" }, messages: [] })
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })
  window.fetch = async (input, init = {}) => {
    const path = String(input), method = init.method || "GET"
    if (path === "/api/models" && method === "GET") return json({ models: [model], defaultModelId: model.id })
    if (path === "/api/novels" && method === "GET") return json({ novels: [], unavailableWorks: [] })
    if (path === "/api/chat/conversations" && method === "GET") return json({ conversations: [] })
    if (path.startsWith("/api/templates/wizard") && method === "GET") return json({ templates: [], revision: 1 })
    const chat = /^\/api\/chat\/conversations\/([^/]+)$/.exec(path)
    if (chat && method === "GET") { const value = loads.get(chat[1]); return json(value?.body ?? detail(chat[1]), value?.status ?? 200) }
    if (chat && method === "PATCH") return json({ conversation: { id: chat[1] } })
    if (/^\/api\/chat\/conversations\/[^/]+\/title$/.test(path) && method === "POST") return json({ changed: false, reason: "not-default" })
    if (/^\/api\/chat\/conversations\/[^/]+\/sop-plan$/.test(path)) return json({ active: null, recent: [] })
    if (path === "/api/chat" && method === "POST") {
      const body = init.body ? JSON.parse(String(init.body)) as { message?: unknown } : {}
      const message = typeof body.message === "string" ? body.message : ""
      const seq = ++streamSeq
      const conversationId = useChatStore.getState().conversationId || "fixture-new-conversation"
      const info: StreamInfo = { conversationId, turnId: `turn-stream-${seq}`, attemptId: `attempt-stream-${seq}`, userId: `user-stream-${seq}`, assistantId: `assistant-stream-${seq}` }
      const createdAt = new Date().toISOString()
      let text = "", controller: ReadableStreamDefaultController<Uint8Array> | null = null, closed = false
      const encoder = new TextEncoder()
      const stream = new ReadableStream<Uint8Array>({
        start(c) { controller = c },
        cancel() { closed = true },
      })
      activeStream = {
        info,
        push: event => {
          if (closed || !controller) return false
          if (event && typeof event === "object" && (event as { type?: unknown }).type === "text-delta") text += String((event as { delta?: unknown }).delta ?? "")
          try { controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`)); return true } catch { closed = true; return false }
        },
        end: () => { if (closed || !controller) return; closed = true; try { controller.close() } catch {} },
        open: () => !closed,
      }
      acceptedTurns.set(info.turnId, { ...info, message, createdAt, text: () => text })
      return new Response(stream, { headers: { "content-type": "text/event-stream", "X-Conversation-Id": info.conversationId, "X-Turn-Id": info.turnId, "X-Attempt-Id": info.attemptId, "X-User-Message-Id": info.userId, "X-Assistant-Message-Id": info.assistantId } })
    }
    const turnGet = /^\/api\/chat\/turns\/([^/]+)$/.exec(path)
    if (turnGet && method === "GET") {
      const rec = acceptedTurns.get(turnGet[1])
      if (!rec) return json({ turn: { id: turnGet[1], conversationId: useChatStore.getState().conversationId, latestAttemptId: "fixture-attempt", status: "succeeded", interaction: null }, attempts: [], messages: [], recovery: { latest: true, canRetry: false, canResume: false, hasEffects: false, unknownExternal: false } })
      const content = rec.text(), endedAt = new Date().toISOString()
      const attempt = { id: rec.attemptId, assistantMessageId: rec.assistantId, status: "succeeded", createdAt: rec.createdAt, endedAt, errorCode: null, errorMessage: null, hasWriteEffects: false, lastEventAt: endedAt, lastProgressAt: endedAt, stage: "done", tools: [] }
      return json({
        turn: { id: rec.turnId, conversationId: rec.conversationId, latestAttemptId: rec.attemptId, status: "succeeded", interaction: null },
        attempts: [attempt],
        messages: [
          { id: rec.userId, role: "USER", content: rec.message, createdAt: rec.createdAt, turnId: rec.turnId, attemptId: null, attempt: null, interaction: null, stagedBatches: null, toolCalls: null, parts: null },
          { id: rec.assistantId, role: "ASSISTANT", content, createdAt: rec.createdAt, turnId: rec.turnId, attemptId: rec.attemptId, attempt, interaction: null, stagedBatches: null, toolCalls: null, parts: content ? [{ id: `${rec.attemptId}:text:0`, seq: 0, type: "text", text: content }] : null },
        ],
        recovery: { latest: true, canRetry: false, canResume: false, hasEffects: false, unknownExternal: false },
      })
    }
    const turn = /^\/api\/chat\/turns\/([^/]+)\/interaction$/.exec(path)
    if (turn) return json({ turn: { id: turn[1], conversationId: null, latestAttemptId: "fixture-attempt", status: "succeeded", interaction: null }, attempts: [], messages: [], recovery: { latest: true, canRetry: false, canResume: false, hasEffects: false, unknownExternal: false } })
    const novel = /^\/api\/novels\/([^/]+)(?:\/(.*))?$/.exec(path)
    if (novel && method === "GET") {
      const [, id, part] = novel
      if (!part) return json({ novel: { id, title: "合成关联作品", characters: [], settings: [], volumes: [] } })
      if (part === "story-workflow") return json({ workflow: null })
      if (part === "scenes/factions") return json({ factions: [] })
      if (part === "attributes") return json({ definitions: [] })
      if (["worlds", "characters", "items", "scenes", "settings"].includes(part)) return json({ [part]: [] })
    }
    unexpected.push({ path, method })
    return json({ error: "未声明的夹具接口" }, 404)
  }
  const root = createRoot(document.getElementById("app")!)
  const App = () => (
    <ThemeProvider attribute="class" themes={["paper", "ink"]} enableSystem={false} forcedTheme="paper">
      <QueryClientProvider client={client}>
        <TextContextMenuHost />
        <DesktopCommandController />
        <div id="fixture-panel" style={{ width: 1000, height: 900, position: "relative" }}><ChatPanel userId="fixture-author" /></div>
        <Toaster />
      </QueryClientProvider>
    </ThemeProvider>
  )
  flushSync(() => root.render(<App />))
  return {
    unexpected,
    clipboard: () => clipboardText,
    loads: () => diagramLoadCount(),
    renders: () => diagramRenderCount(),
    response: (id, body, status = 200) => { loads.set(id, { status, body }) },
    request: id => { useChatStore.getState().requestConversation(id) },
    state: () => { const s = useChatStore.getState(); return { conversationId: s.conversationId, recoveryStatus: s.recoveryStatus, isGenerating: s.isGenerating, draft: s.draft, modelChoice: s.modelChoice.modelId } },
    modelsLoaded: () => !!client.getQueryData(["chat-models"]),
    streamIds: () => activeStream?.info ?? null,
    streamOpen: () => activeStream?.open() ?? false,
    push: event => activeStream?.push(event) ?? false,
    end: () => activeStream?.end(),
    unmount: () => { root.unmount(); client.clear() },
  }
}

;(globalThis as unknown as { mountChatDiagram: () => Mounted }).mountChatDiagram = mountChatDiagram
