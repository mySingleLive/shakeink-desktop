"use client"

/**
 * 候选全文内容面板（tab type=chapter-candidate，refId=候选 id，chapterId 由 tab 携带）：
 * 抽卡组卡点卡进入，与正文/大纲同内容区 Tab 体系。
 *
 * docs/649：改用正文页同款顶栏、阅读排版与编辑器外框——
 *  - 顶栏 = 面包屑（卷 › 章）+ 候选稿 / 变体 / 状态三项平铺文字（与右侧次要文本同色同样式）+ 次要文本
 *    （字数 / 档位 / 基于修订）+ 右侧候选操作；底部操作条取消。
 *  - 正文区复用同一 MarkdownEditor 的「预览 + 评审」两视图（Monaco 不挂载，天然只读），接入 reader：
 *    书页 + 候选维度章首（三个分色标签）+「候选稿完」+ 阅读设置（与正文共用同一套设置）。
 *  - 硬检查警告与采用失败提示位于顶栏下的横幅区。
 *  - 「以此为基础改进…」输入框为锚在按钮上的弹出框；其主按钮「生成 N 张新候选」悬浮弹出抽卡设置浮层
 *    （数量 1–5 / 字数范围 / 重置，主按钮「生成新候选」），设置记忆与对话侧抽卡卡片共用。
 * 保留能力：采用三形态（普通 / 换用 / 已采用推进）、改进抽卡、候选维度评审与评分指示器（锚在面板根）、
 * 候选维度行内评论（CANDIDATE_CONTENT）、已丢弃稿显式只读、按 tab.id 的视图记忆。
 */
import { useMemo, useState } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { Loader2 } from "lucide-react"
import { toast } from "sonner"
import { Popover } from "@base-ui/react/popover"

import { Button } from "@/components/ui/button"
import { MarkdownEditor, type EditorMode } from "@/components/editor/MarkdownEditor"
import { ScoreIndicator } from "@/components/score/ScoreIndicator"
import { buildTabId } from "@/stores/tabs"
import { hardContentChecks } from "@/lib/content-policy"
import { wordBounds } from "@/lib/word-requirement"
import { chapterHeading } from "@/lib/chapter-reader"
import { countChineseWords } from "@/lib/text"
import { ACCEPTABLE_STATUSES, CANDIDATE_STATUS_LABELS, VARIANT_LABELS } from "@/lib/card-select-actions"
import { candidateImproveSend, candidateWordDefaults } from "@/lib/candidate-improve"
import { REDRAW_DEFAULT_COUNT, redrawWordRangeError, type DrawRedrawSettings } from "@/lib/draw-redraw"
import { useContentDrawerPopup } from "@/lib/desktop/content-drawer-context"
import { useDrawRedrawSettings } from "@/components/chat/use-draw-redraw-settings"
import { dispatchChatSendMessage } from "@/components/chat/ui-events"
import { usePendingAnswerMatch } from "@/components/chat/pending-answer"

import { apiGet } from "./api"
import { acceptCandidateAction, candidateAdvanceMessage, useLaterChapterCount, type CandidateDetail } from "./candidate-accept"
import { useCandidateReader, type CandidateReaderInfo } from "./ChapterReader"
import { CandidateImproveActions } from "./candidate-draw-settings"
import type { ContentPanelProps } from "./registry"
import type { ChapterDetail } from "./types"

/** 候选状态文案（与 ChapterHistory 的 LABELS 同源语义） */
const STATUS_LABELS = CANDIDATE_STATUS_LABELS

/** 预览/评审视图记忆（会话级，按 tab.id）：重挂载与关闭重开都恢复——subTabs 在 closeTab 时被清（store 既有语义） */
const panelViews = new Map<string, EditorMode>()

/** 候选正文区：接入 reader 的同一 MarkdownEditor（只读两档）。reader 需要章节详情，故独立成组件以保持 hook 顺序。 */
function CandidateEditor({
  novelId, chapterId, chapter, detail, view, onViewChange, words, info,
}: {
  novelId: string
  chapterId: string
  chapter: ChapterDetail
  detail: CandidateDetail
  view: EditorMode
  onViewChange: (mode: EditorMode) => void
  words: number
  info: CandidateReaderInfo
}) {
  const reader = useCandidateReader(chapter, info, words, !!detail.content.trim())
  return (
    <MarkdownEditor
      value={detail.content}
      onChange={() => {}}
      novel
      modes={["preview", "review"]}
      defaultMode="preview"
      mode={view}
      onModeChange={onViewChange}
      readOnly={detail.status === "discarded"}
      commentsTarget={{ novelId, targetType: "CANDIDATE_CONTENT", targetId: detail.id }}
      reviewTarget={{ novelId, targetType: "CHAPTER_CONTENT", targetId: chapterId, candidateId: detail.id }}
      className="min-h-0 flex-1 rounded-none border-0"
      reader={reader}
    />
  )
}

export function CandidatePanel({ novelId, refId, chapterId }: ContentPanelProps) {
  const queryClient = useQueryClient()
  const candidateId = refId
  const root = chapterId && candidateId
    ? `/api/novels/${novelId}/chapters/${chapterId}/candidates/${candidateId}`
    : null
  // 详情键挂在 ["content-candidates"] 前缀下：对话侧任何写工具完成（含问答链采用）都会失效列表并顺带刷新本面板状态
  const detailQuery = useQuery({
    queryKey: ["content-candidates", "detail", chapterId, candidateId],
    enabled: root !== null,
    queryFn: () => apiGet<{ candidate: CandidateDetail }>(root!, "读取候选全文失败"),
  })
  // 章题与卷信息（与 ChapterContentPanel 共享 ["chapter", chapterId] 缓存）
  const chapterQuery = useQuery({
    queryKey: ["chapter", chapterId],
    enabled: !!chapterId,
    queryFn: () => apiGet<{ chapter: ChapterDetail }>(`/api/novels/${novelId}/chapters/${chapterId}`, "加载章节失败"),
  })
  const detail = detailQuery.data?.candidate ?? null
  const chapter = chapterQuery.data?.chapter ?? null
  const chapterTitle = chapter?.title ?? "本章"
  // 换用（card-select F7）：候选 baseVersion 与当前章版本不一致时，「采用这张」转为 replace 语义
  const replaceMode = detail !== null && chapter !== null && detail.baseVersion !== chapter.version
  const laterCount = useLaterChapterCount(novelId, chapter?.id ?? null)
  const [busy, setBusy] = useState<"accept" | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [improveOpen, setImproveOpen] = useState(false)
  const [feedback, setFeedback] = useState("")
  /* 预览/评审子视图：模块级 Map 按 tab.id 记忆（重挂载/关闭重开均恢复） */
  const tabId = buildTabId("chapter-candidate", novelId, { refId: candidateId })
  const [view, setViewState] = useState<EditorMode>(() => (panelViews.get(tabId) === "review" ? "review" : "preview"))
  const setView = (mode: EditorMode) => {
    panelViews.set(tabId, mode)
    setViewState(mode)
  }
  // 当前会话待答问题里命中本候选的选项（采用哪一张？类问答）；命中时「采用这张」走回答链路
  const answerMatch = usePendingAnswerMatch(novelId, candidateId, [
    detail?.variant ? VARIANT_LABELS[detail.variant] : null,
    detail?.variant,
  ])
  const improvePopup = useContentDrawerPopup<Popover.Root.ChangeEventDetails>({ open: improveOpen, onOpenChange: setImproveOpen })
  // 抽卡设置：会话内记忆（与对话侧抽卡卡片共用，按 chapterId）；非法记忆视为无记忆
  const memoryRaw = useDrawRedrawSettings(state => (chapterId ? state.byChapter[chapterId] ?? null : null))
  const memory = memoryRaw && !redrawWordRangeError(memoryRaw.wordMin, memoryRaw.wordBudget) ? memoryRaw : null
  const defaults = useMemo(() => candidateWordDefaults(detail?.wordRequirement ?? null), [detail?.wordRequirement])
  const words = useMemo(() => (detail ? countChineseWords(detail.content) : 0), [detail?.content])

  const hardChecks = detail ? hardContentChecks(detail.checks) : []
  const hardBlocked = hardChecks.length > 0 || detail?.status === "incomplete"
  const statusBlocked = detail !== null && !ACCEPTABLE_STATUSES.includes(detail.status)
  const acceptDisabledReason = !chapter
    ? "章节信息尚未就绪，请稍候"
    : hardBlocked
      ? hardChecks.map(check => check.message).join("；") || "生成未完成，未通过硬检查"
      : statusBlocked
        ? `该候选当前状态为「${STATUS_LABELS[detail!.status] ?? detail!.status}」，不可采用`
        : null

  const variantLabel = (detail?.variant && VARIANT_LABELS[detail.variant]) || detail?.variant || "候选稿"
  const bounds = detail?.wordRequirement ? wordBounds(detail.wordRequirement) : null
  const outOfRange = detail !== null && bounds !== null &&
    ((bounds.min !== null && words < bounds.min) || (bounds.max !== null && words > bounds.max))
  const rangeLabel = bounds ? `${bounds.min}–${bounds.max ?? "∞"}` : null
  const statusLabel = detail ? (hardBlocked ? "未通过检查" : STATUS_LABELS[detail.status] ?? detail.status) : null
  const statusTone: CandidateReaderInfo["statusTone"] = hardBlocked
    ? "blocked"
    : detail?.status === "ready" ? "ready" : detail?.status === "accepted" ? "accepted" : "muted"
  const readerInfo = useMemo<CandidateReaderInfo>(() => ({
    variantLabel,
    statusLabel: statusLabel ?? "",
    statusTone,
    rangeLabel,
    outOfRange,
  }), [variantLabel, statusLabel, statusTone, rangeLabel, outOfRange])
  // 章节详情缺 volume（异常载荷）时回退到章题，避免整面板崩溃
  const heading = chapter?.volume ? chapterHeading(chapter) : null
  const crumb = heading ? `${heading.crumbVolume} › ${heading.crumbChapter}` : chapterTitle
  const infoText = `${words.toLocaleString()} 字${rangeLabel ? ` / 档 ${rangeLabel}` : ""} · 基于修订 ${detail?.baseVersion ?? "—"}`
  /** 预填无效且无记忆：改进浮层提示「本批不指定字数范围」，设置浮层留空并禁用提交。 */
  const prefillInvalid = !memory && !defaults
  const mainCount = memory?.count ?? REDRAW_DEFAULT_COUNT

  if (!root) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
        候选信息不完整，请从对话里的抽卡卡片重新打开
      </div>
    )
  }

  const invalidate = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["content-candidates"] }),
      queryClient.invalidateQueries({ queryKey: ["chapter", chapterId] }),
      // 候选评论与候选/章级评分报告一并失效（react-query 前缀匹配覆盖 4 元素键）
      queryClient.invalidateQueries({ queryKey: ["comments"] }),
      queryClient.invalidateQueries({ queryKey: ["score-report"] }),
    ])
  }

  /** 采用成功后（quiet）或已采用态点「让参谋继续推进」发给对话的推进消息：模型核实并驱动定稿/下一章。 */
  const sendAdvance = (candidate: CandidateDetail, quiet = false, asAnswer = false) => {
    dispatchChatSendMessage(candidateAdvanceMessage(chapterTitle, variantLabel, candidate.wordCount), novelId, asAnswer ? { answer: true } : undefined)
    if (!quiet) toast.info("已发到对话，参谋将核实采用结果并推进后续环节")
  }

  /** 采用（共享链路 candidate-accept）：命中待答选稿问答走 answer 通道；否则 REST accept。 */
  const accept = async () => {
    if (busy || !detail || !chapter || acceptDisabledReason) return
    setBusy("accept")
    setActionError(null)
    const result = await acceptCandidateAction({
      novelId,
      chapterTitle,
      chapter: { id: chapter.id, version: chapter.version },
      candidate: detail,
      label: variantLabel,
      answerMatch,
      mode: replaceMode ? "replace" : undefined,
      hasLaterChapters: laterCount > 0,
      queryClient,
      refetchDetail: () => detailQuery.refetch(),
    })
    // 采用成功：候选评审提升为 current 并挂载正文 AI 评论，补失效评论/评分缓存
    if (result.ok) await invalidate()
    else setActionError(result.message)
    setBusy(null)
  }

  /** 改进抽卡（docs/649）：按「有记忆 / 无记忆」四态口径拼装文案；设置浮层提交时保存设置。 */
  const sendImprove = (source: "main" | "settings", draft: DrawRedrawSettings | null) => {
    if (!detail || !chapterId) return
    const result = candidateImproveSend({
      chapterTitle,
      label: variantLabel,
      chapterId: detail.chapterId,
      candidateId: detail.id,
      feedback,
      memory,
      draft,
      defaults,
      source,
    })
    if (result.save) useDrawRedrawSettings.getState().setSettings(chapterId, result.save)
    dispatchChatSendMessage(result.message, novelId)
    setImproveOpen(false)
    toast.info("改进请求已发到对话，可切回对话面板查看抽卡进度")
  }

  return (
    <div data-testid="candidate-panel" className="relative flex h-full flex-col">
      <div data-testid="candidate-topbar" className="candidate-topbar flex shrink-0 flex-wrap items-center gap-2 border-b bg-card px-4 py-2.5">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          {heading ? (
            <h2 className="chapter-crumb" title={crumb}>
              <span className="chapter-crumb-volume">{heading.crumbVolume}</span>
              <span className="chapter-crumb-sep" aria-hidden="true">›</span>
              <span className="chapter-crumb-chapter">{heading.crumbChapter}</span>
            </h2>
          ) : (
            <h2 className="chapter-crumb"><span className="chapter-crumb-chapter">{chapterTitle}</span></h2>
          )}
          <span data-testid="candidate-top-label" className="shrink-0 text-xs text-muted-foreground">候选稿</span>
          <span data-testid="candidate-top-label" className="shrink-0 text-xs text-muted-foreground">{variantLabel}</span>
          {statusLabel && <span data-testid="candidate-top-label" className="shrink-0 text-xs text-muted-foreground">{statusLabel}</span>}
          {detail && (
            <span data-testid="candidate-top-info" className="candidate-top-info min-w-0 truncate text-xs text-muted-foreground tabular-nums" title={infoText}>
              {words.toLocaleString()} 字
              {rangeLabel ? ` / 档 ${rangeLabel}` : ""}
              {outOfRange && <span className="text-destructive">（超档）</span>}
              {" · "}基于修订 {detail.baseVersion}
            </span>
          )}
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-2">
          {detail?.status === "accepted" ? (
            /* 已采用：不再发 REST（服务端会 409），只做对话推进派发；走回答通道 */
            <Button
              size="sm"
              variant="outline"
              data-testid="candidate-continue"
              disabled={busy !== null}
              onClick={() => sendAdvance(detail, false, true)}
              className="border-success/40 text-success hover:bg-success/10"
            >
              已采用 · 让参谋继续推进
            </Button>
          ) : (
            <span title={acceptDisabledReason ?? undefined} className="inline-flex">
              <Button
                size="sm"
                data-testid="candidate-accept"
                disabled={busy !== null || !detail || !chapter || acceptDisabledReason !== null}
                onClick={() => void accept()}
              >
                {busy === "accept" ? "正在采用…" : replaceMode ? "替换当前正文，采用这张" : "采用这张"}
              </Button>
            </span>
          )}
          <Popover.Root open={improvePopup.open} onOpenChange={improvePopup.onOpenChange}>
            <Popover.Trigger render={<Button size="sm" variant="outline" data-testid="candidate-improve" disabled={busy !== null || !detail} />}>
              以此为基础改进…
            </Popover.Trigger>
            <Popover.Portal>
              <Popover.Positioner
                side="bottom"
                align="end"
                sideOffset={6}
                className="isolate z-50 outline-none"
                data-content-drawer-owned={improvePopup.owned ? "true" : undefined}
                data-content-drawer-paused={improvePopup.paused || undefined}
                inert={improvePopup.paused}
                aria-hidden={improvePopup.paused || undefined}
              >
                <Popover.Popup aria-label="以此为基础改进" data-testid="candidate-improve-popover" finalFocus={improvePopup.paused ? false : undefined} className="candidate-improve-popup">
                  <textarea
                    data-testid="candidate-improve-input"
                    value={feedback}
                    onChange={event => setFeedback(event.target.value)}
                    rows={5}
                    placeholder="说说要改什么，如：加强验尸细节、放慢节奏…（可留空）"
                  />
                  {prefillInvalid && (
                    <p data-testid="candidate-improve-notice" className="candidate-improve-notice">
                      当前字数范围无效，本批不指定字数范围（按本章规划档）
                    </p>
                  )}
                  <div className="candidate-improve-actions">
                    <Button size="default" variant="ghost" data-testid="candidate-improve-close" onClick={() => setImproveOpen(false)}>
                      收起
                    </Button>
                    <CandidateImproveActions
                      chapterId={chapterId!}
                      memory={memory}
                      defaults={defaults}
                      count={mainCount}
                      disabled={busy !== null || !detail}
                      onMain={() => sendImprove("main", null)}
                      onSubmit={draft => sendImprove("settings", draft)}
                    />
                  </div>
                </Popover.Popup>
              </Popover.Positioner>
            </Popover.Portal>
          </Popover.Root>
        </div>
      </div>

      {hardChecks.length > 0 && (
        <div data-testid="candidate-hard-checks" className="shrink-0 border-b bg-warning/6 px-4 py-2">
          {hardChecks.map((check, index) => (
            <p key={index} className="text-[12px] text-warning">⚠ {check.message}</p>
          ))}
        </div>
      )}

      {actionError && (
        <p data-testid="candidate-action-error" role="alert" className="shrink-0 border-b bg-destructive/6 px-4 py-2 text-[12px] text-destructive">
          {actionError}（可刷新候选列表核对最新状态后重试）
        </p>
      )}

      <div className="relative flex min-h-0 flex-1 flex-col">
        {detailQuery.isLoading && (
          <p role="status" className="flex items-center gap-2 p-4 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" /> 正在读取候选全文
          </p>
        )}
        {detailQuery.isError && (
          <div className="p-4 text-sm">
            <p role="alert" className="text-destructive">{detailQuery.error.message}</p>
            <Button className="mt-2" size="sm" variant="outline" onClick={() => void detailQuery.refetch()}>
              重新读取
            </Button>
          </div>
        )}
        {detail && chapterQuery.isLoading && (
          <p role="status" className="flex items-center gap-2 p-4 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" /> 正在读取章节信息
          </p>
        )}
        {detail && chapterQuery.isError && (
          <div className="p-4 text-sm">
            <p role="alert" className="text-destructive">{chapterQuery.error.message}</p>
            <Button className="mt-2" size="sm" variant="outline" onClick={() => void chapterQuery.refetch()}>
              重新读取
            </Button>
          </div>
        )}
        {detail && chapter && chapterId && (
          <CandidateEditor
            novelId={novelId}
            chapterId={chapterId}
            chapter={chapter}
            detail={detail}
            view={view}
            onViewChange={setView}
            words={words}
            info={readerInfo}
          />
        )}
      </div>

      {detail && chapterId && (
        <ScoreIndicator
          novelId={novelId}
          targetType="CHAPTER_CONTENT"
          targetId={chapterId}
          candidateId={detail.id}
          onOpenReview={() => setView("review")}
        />
      )}
    </div>
  )
}
