"use client"

import { useState } from "react"
import {
  ArrowRight,
  CheckCheck,
  Clock3,
  ChevronRight,
  CircleAlert,
  GitCompareArrows,
  Info,
  LoaderCircle,
  Redo2,
  Sparkles,
  Undo2,
} from "lucide-react"
import { TaskModelPicker } from "@/components/chat/ModelPicker"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Avatar } from "./Tags"
import type { useLabelSync } from "./auto-labels"

type Sync = ReturnType<typeof useLabelSync>
type Choice = Parameters<Sync["start"]>[0]

export function LabelSyncDialog({ sync }: { sync: Sync }) {
  const { self, existing, missing, total, invalid, models, defaultId, loading } = sync
  const [choice, choose] = useState<Choice>()
  const preferred = models.length === 1 ? models[0] : models.find((m) => m.id === defaultId)
  const selected = choice ?? { modelId: preferred?.id ?? null, effort: null }
  const model = models.find((m) => m.id === selected.modelId)
  const valid =
    model &&
    sync.modelReady(model.id) &&
    (!selected.effort || model.thinkingEfforts.some((o) => o.value === selected.effort))
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) sync.close()
      }}
    >
      <DialogContent forceOverlay className="rel-sync-dialog">
        <DialogHeader>
          <DialogTitle>
            <Sparkles aria-hidden />
            同步人物关系？
          </DialogTitle>
        </DialogHeader>
        <div className="rel-sync-summary">
          <Avatar person={self} name={self.name} />
          <div>
            <strong>{self.name}</strong>
            <p>
              {existing} 位相关人物 ·{" "}
              {missing ? (
                <strong>{missing} 条关系缺少名称</strong>
              ) : existing ? (
                "已有关系均已命名"
              ) : (
                "暂时没有连线"
              )}
            </p>
          </div>
        </div>
        {sync.changedGroups.length > 0 && (
          <div className="rel-sync-peers">
            <p>{sync.retrying ? "仅重试未完成的关系" : "以下人物的关系资料尚未同步"}</p>
            {sync.changedGroups.slice(0, 6).map((g) => (
              <span key={g.key}>
                <Avatar person={g.person} name={g.name} />
                {g.name}
              </span>
            ))}
            {sync.changedGroups.length > 6 && <span>等 {sync.changedGroups.length} 位</span>}
          </div>
        )}
        <DialogDescription>
          {sync.confirmed ? (
            "手动修改已加入对话。请先发送，或点击「返回编辑」后再同步其他人物。"
          ) : total > 0 ? (
            <>
              AI 将根据人物资料、双方记录和相关正文，核对{self.name}与本作其余 {total} 位人物的关系。
            </>
          ) : sync.blocked.length ? (
            "请先发送或撤销手动修改。"
          ) : (
            "暂时没有可核对的关系对象。"
          )}
          {!sync.confirmed && total > 0 && (
            <span>
              有明确依据时，AI
              会补齐缺失的名称、更新双方的关系介绍和称谓，并为新发现的关系连线。相关人物的变更会直接保存，可逐条撤销。
            </span>
          )}
          {!sync.confirmed && sync.blocked.length > 0 && (
            <span className="rel-sync-skip">
              跳过与{sync.blocked.map((g) => g.name).join("、")}的关系。手动修改已保留，仍需单独发送。
            </span>
          )}
          {invalid > 0 && <span>另有 {invalid} 位关系对象的资料缺失或超出长度限制，本次将跳过。</span>}
        </DialogDescription>
        <div className="rel-sync-model">
          <span>
            同步模型<small>仅本次使用</small>
          </span>
          <TaskModelPicker models={models} modelChoice={selected} onChoice={choose} onManage={sync.close} />
        </div>
        {loading ? (
          <p className="rel-sync-hint">正在读取模型列表…</p>
        ) : !models.length ? (
          <p className="rel-sync-hint">请通过「管理模型」添加或启用文本模型。</p>
        ) : (
          !valid && (
            <p className="rel-sync-hint">
              {selected.modelId ? "所选模型或档位已失效，请重新选择。" : "请选择文本模型。"}
            </p>
          )
        )}
        <p className="rel-sync-notice">
          <Info aria-hidden />
          同步会消耗所选模型的 Token
        </p>
        <DialogFooter>
          <Button variant="outline" onClick={sync.close}>
            暂不同步
          </Button>
          <Button
            disabled={sync.confirmed || loading || !valid || !total || sync.running}
            onClick={() => valid && sync.start({ modelId: model.id, effort: selected.effort })}
          >
            开始同步
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function SyncChanges({ sync, close }: { sync: Sync; close: () => void }) {
  const { self, changes, locked, undo } = sync
  const someKept = changes.some((change) => !change.undone)
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close()
      }}
    >
      <DialogContent
        forceOverlay
        className="rel-sync-dialog rel-sync-changes"
        onKeyDown={(event) => {
          // This portal can be a React child of the expanded canvas, which also handles Esc.
          if (event.key === "Escape" && !event.nativeEvent.isComposing) {
            event.stopPropagation()
            close()
          }
        }}
      >
        <DialogHeader>
          <DialogTitle>
            <GitCompareArrows aria-hidden />
            同步变更
          </DialogTitle>
          <DialogDescription>
            {self.name}　·　{sync.status}
          </DialogDescription>
        </DialogHeader>
        <div className="rel-sync-diffs">
          {locked && !sync.saving && changes.length > 0 && (
            <p className="rel-sync-notice">
              <Info aria-hidden />
              人物或暂存内容已变化，无法撤销或恢复本次变更。
            </p>
          )}
          {sync.issues.map((issue, index) => (
            <p key={index} className="rel-sync-notice">
              <CircleAlert aria-hidden />
              {issue}
            </p>
          ))}
          {changes.map(({ from, to, person, peerName, side, kind, before, after, source, undone }, index) => {
            const UndoIcon = undone ? Redo2 : Undo2
            const action = undone ? "恢复" : "撤销"
            const edited = before && before.description !== after.description
            return (
              <article key={index} className="rel-sync-diff" data-undone={undone || undefined}>
                <Avatar name={peerName} person={person} />
                <div className="rel-sync-copy">
                  <div>
                    <strong>
                      {from} → {to}
                    </strong>
                    <span className="rel-sync-kind" data-dir={!before ? "both" : before.name ? "in" : "out"}>
                      {kind}
                    </span>
                  </div>
                  <p className="rel-sync-values">
                    {before ? before.name || "未命名" : "未记录"}
                    <ArrowRight aria-hidden />
                    <strong data-dir={side}>{after.name || "未命名"}</strong>
                  </p>
                  {edited && <p className="rel-sync-old">原介绍　{before.description || "未填写"}</p>}
                  {(edited || after.description) && (
                    <p>
                      {edited && "新介绍　"}
                      {after.description || "未填写"}
                    </p>
                  )}
                  <p className="rel-sync-source">依据　{source}</p>
                </div>
                <Button
                  variant="ghost"
                  size="xs"
                  aria-label={action + from + " → " + to + "的" + kind}
                  disabled={locked}
                  onClick={() => undo(index)}
                >
                  <UndoIcon aria-hidden />
                  {action}
                </Button>
              </article>
            )
          })}
        </div>
        <DialogFooter>
          {changes.length > 0 && (
            <Button variant="link" disabled={locked} onClick={() => undo()}>
              {someKept ? "全部撤销" : "全部恢复"}
            </Button>
          )}
          <Button className="ml-auto" onClick={close}>
            返回图谱
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function LabelSyncStatus({ sync }: { sync: Sync }) {
  const [review, setReview] = useState(false)
  const { running, status, ask, changes, issues, total, processed } = sync
  const result = !running && (changes.length > 0 || issues.length > 0)
  if (!status && !ask && !running && !result) return null
  return (
    <div className="rel-sync-status">
      {status && (
        <span
          role="status"
          data-result={
            sync.deferred
              ? "deferred"
              : sync.failed || issues.length
                ? "error"
                : !running && !sync.saving
                  ? "saved"
                  : undefined
          }
        >
          {running || sync.saving ? (
            <LoaderCircle className="rel-sync-spinner" aria-hidden />
          ) : sync.deferred ? (
            <Clock3 aria-hidden />
          ) : sync.failed || issues.length ? (
            <CircleAlert aria-hidden />
          ) : (
            <CheckCheck aria-hidden />
          )}
          {status}
          {running && total > 0 && <progress aria-label="关系核对进度" value={processed} max={total} />}
        </span>
      )}
      {result && (
        <button type="button" onClick={() => setReview(true)}>
          查看变更
          <ChevronRight aria-hidden />
        </button>
      )}
      {sync.retry && (
        <button type="button" onClick={sync.retry}>
          <Redo2 aria-hidden />
          重试失败项
        </button>
      )}
      {ask && !running && (
        <button type="button" onClick={ask}>
          <Sparkles aria-hidden />
          同步关系
        </button>
      )}
      {result && review && <SyncChanges sync={sync} close={() => setReview(false)} />}
    </div>
  )
}
