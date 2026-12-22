import { useQueryClient } from "@tanstack/react-query"
import { relationshipRule } from "@/lib/relationship-rules"
import { useEffect, useMemo, useState, useRef, useLayoutEffect } from "react"
import { useChatModels } from "@/components/chat/use-chat-models"
import { relationshipSyncResponse, type SyncResponse } from "@/lib/ai/relationship-sync"
import { useDesktopStore } from "@/stores/desktop"
import { useStagedChangesStore } from "@/stores/staged-changes"
import { buildTabId } from "@/stores/tabs"
import { ApiError, apiSend } from "../api"
import type { CharacterRecord } from "../types"
import type { useLabels } from "./labels"
import { groupsFor, type Group } from "./model"
import { journalCurrent, planBatch, planSync, rebaseSyncQueue, syncTargets, type Journal } from "./sync-plan"
import { saveSync } from "./sync-save"
import { pendingGroups, acknowledge, digest, deferredGroups } from "./sync-history"

type Job = ReturnType<typeof syncTargets>["jobs"][number]
type Selection = { modelId: string; effort: string | null }
type Run = {
  session: string
  selection: Selection & { authRevision: number }
  queue: Job[]
  total: number
  checked: number
  version: number
  failed: string[]
  saving?: boolean
  batch?: Job[]
  answers?: SyncResponse
  journal?: Journal
  issues: string[]
  error?: string
}

function changed(job: Job) {
  return job.peer.name + "的资料已变化，已跳过。"
}

export function useLabelSync(
  self: CharacterRecord,
  people: CharacterRecord[],
  groups: Group[],
  labels: ReturnType<typeof useLabels>,
  readOnly: boolean,
  editing: boolean,
  active: boolean,
  saved: CharacterRecord[],
  track?: (version: number) => void
) {
  const { data, isLoading } = useChatModels()
  const configured = useDesktopStore((s) => s.bootstrap?.models)
  const { library, savedLibrary, key } = labels
  const client = useQueryClient()
  const roster = useMemo(() => [self, ...people.filter((p) => p.id !== self.id)], [self, people])
  const savedGroups = useMemo(() => groupsFor(self.id, saved, savedLibrary), [self.id, saved, savedLibrary])
  const conflicts = useMemo(() => {
    const baseline = new Map(savedGroups.map((g) => [g.key, g]))
    const current = new Map(groups.map((g) => [g.key, g]))
    const pending = new Map<string, Group>()
    for (const [id, g] of current) {
      const old = baseline.get(id)
      if (!old || digest(g) !== digest(old)) pending.set(id, g)
    }
    for (const [id, g] of baseline) if (!current.has(id)) pending.set(id, g)
    return pending
  }, [groups, savedGroups])
  const { jobs, missing, skipped } = useMemo(() => {
    const targets = syncTargets(self, people, groups)
    return { ...targets, jobs: targets.jobs.filter((j) => !conflicts.has(j.key)) }
  }, [self, people, groups, conflicts])
  const stamps = useMemo(() => new Map(jobs.map((j) => [j.key, j.stamp])), [jobs])
  const session = JSON.stringify([key, self.id])
  const batchKey = buildTabId("character", self.novelId, { refId: self.id })
  const confirmed = useStagedChangesStore((s) => s.batches[batchKey]?.phase === "chipped")
  const [requested, request] = useState<{ session: string; retry: boolean }>()
  const [run, setRun] = useState<Run>()
  const running = !!run && (!!run.batch || !!run.queue.length)
  const review = run?.session === session && !readOnly ? run : undefined
  const saving = !!review?.saving
  const locked =
    confirmed || saving || !!(review?.journal && !journalCurrent(review.journal, people, library))
  const latest = client.getQueryData<{ characters: CharacterRecord[] }>([
    "characters",
    self.novelId,
  ])?.characters
  const waiting =
    !!review?.journal &&
    !!latest &&
    [...review.journal.base].some(
      ([id, b]) =>
        latest.find((p) => p.id === id)?.version === b.version &&
        (saved.find((p) => p.id === id)?.version ?? Infinity) < b.version
    )
  const eligible = !waiting && active && !readOnly && !editing && !running && !saving && !labels.settling
  const manual = requested?.session === session
  const retrying = manual && requested.retry
  const retryJobs = jobs.filter((j) => review?.failed.includes(j.key))
  const selected = retrying ? retryJobs : jobs
  const changedGroups = pendingGroups(key, self.id, savedGroups).filter((g) => !conflicts.has(g.key))
  const deferred = deferredGroups(key, self.id, savedGroups).filter((g) => !conflicts.has(g.key))
  const fingerprint = JSON.stringify([session, changedGroups.map((g) => [g.key, digest(g)])])
  const [dismissed, setDismissed] = useState("")
  const open = eligible && (manual || (!confirmed && changedGroups.length > 0 && dismissed !== fingerprint))

  useEffect(() => {
    if (!active || readOnly) request(undefined)
    if (eligible && !changedGroups.length && !conflicts.size && !deferred.length)
      acknowledge(key, self.id, savedGroups)
  }, [
    active,
    readOnly,
    eligible,
    changedGroups.length,
    deferred.length,
    conflicts.size,
    key,
    self.id,
    savedGroups,
  ])

  function close(starting = false) {
    request(undefined)
    setDismissed(fingerprint)
    if (!retrying)
      acknowledge(
        key,
        self.id,
        savedGroups.filter((g) => !conflicts.has(g.key)),
        false,
        starting ? [] : deferred.concat(changedGroups)
      )
  }
  function start(choice: Selection) {
    if (confirmed || !open || !selected.length || inFlight.current) return
    const model = configured?.find((m) => m.id === choice.modelId && m.enabled && m.kind === "TEXT")
    if (!model || !data?.models.some((m) => m.id === choice.modelId)) return
    close(true)
    setRun({
      session,
      selection: { ...choice, authRevision: model.authRevision },
      queue: selected,
      total: selected.length,
      checked: 0,
      version: self.version,
      failed: [],
      journal: retrying && !locked ? review?.journal : undefined,
      issues: retrying ? [] : skipped,
    })
  }

  // Starting the write is a one-shot effect. A re-render while waiting for
  // the transaction must not replay it or issue the next model request.
  const inFlight = useRef(false)
  const live = useRef("")
  useLayoutEffect(() => {
    live.current = readOnly ? "" : session
    return () => {
      live.current = ""
    }
  }, [session, readOnly])
  async function apply(result: ReturnType<typeof planSync>, next: Run, failed: string[]) {
    if (inFlight.current) return
    inFlight.current = true
    const waiting = { ...next, saving: true }
    setRun(waiting)
    try {
      const journal = await saveSync(result, saved, labels, client, track, () => live.current === session)
      const queue = rebaseSyncQueue(next.queue, stamps, roster, library, result.plan, journal)
      setRun((prev) =>
        prev === waiting
          ? { ...next, queue, journal, version: journal.base.get(self.id)?.version ?? next.version }
          : prev
      )
    } catch (e) {
      const error = e instanceof Error ? e.message : "保存失败，请重新核对。"
      setRun((prev) =>
        prev === waiting
          ? {
              ...next,
              failed: [...next.failed, ...failed, ...next.queue.map((j) => j.key)],
              queue: [],
              error,
            }
          : prev
      )
    } finally {
      inFlight.current = false
    }
  }
  function undo(index?: number) {
    if (!review?.journal || running || locked || editing) return
    try {
      void apply(
        planSync(roster, library, review.journal, [], [], { index }),
        { ...review, saving: false, error: undefined },
        []
      )
    } catch (error) {
      setRun({ ...review, error: (error as Error).message })
    }
  }

  useEffect(() => {
    if (!run) return
    if (!review) {
      setRun(undefined)
      return
    }
    if (!running || saving || inFlight.current) return
    // The centre may be unchanged when only an inbound row was added.
    // Wait until Query observers have received every version in the receipt.
    if (waiting) return
    const { selection, queue, batch, answers } = run
    const stop = (error: string) =>
      setRun({
        ...run,
        failed: [...run.failed, ...(batch ?? []).concat(queue).map((j) => j.key)],
        queue: [],
        batch: undefined,
        answers: undefined,
        error,
      })
    if (
      !configured?.some(
        (m) =>
          m.id === selection.modelId &&
          m.enabled &&
          m.kind === "TEXT" &&
          m.authRevision === selection.authRevision
      )
    ) {
      stop("所选模型已变更，请重新选择。")
      return
    }
    if (locked || self.version !== run.version) {
      stop("暂存状态或人物关系已变化，请重新同步。")
      return
    }
    if (editing) return
    const valid = (job: Job) => stamps.get(job.key) === job.stamp
    if (batch) {
      if (!answers) return
      const issues = [...run.issues]
      const accepted = new Set<number>()
      batch.forEach((job, i) => {
        if (!valid(job)) issues.push(changed(job))
        else if (answers.failed.includes(i)) issues.push(job.peer.name + "的关系核对失败，已保留原记录。")
        else {
          accepted.add(i)
          if (answers.partial?.includes(i))
            issues.push(job.peer.name + "已补全缺失的名称，其他关系变更核对失败。")
        }
      })
      const proposals = answers.changes.filter((c) => accepted.has(c.peer))
      const failed = run.failed.concat(
        batch.filter((_, i) => !accepted.has(i) || answers.partial?.includes(i)).map((j) => j.key)
      )
      const next = {
        ...run,
        checked: run.checked + accepted.size,
        issues,
        failed,
        batch: undefined,
        answers: undefined,
      }
      if (proposals.length) {
        const planned = planBatch(roster, library, run.journal, batch, proposals)
        issues.push(...planned.issues)
        failed.push(...planned.failed)
        if (planned.result) {
          void apply(
            planned.result,
            next,
            batch.filter((_, i) => proposals.some((c) => c.peer === i)).map((j) => j.key)
          )
          return
        }
      }
      setRun(next)
      return
    }

    // The queue is the exact snapshot the user approved. Never add a newly
    // created peer to a run or send edits made since confirmation.
    const first = queue.slice(0, 4)
    const next = first.filter(valid)
    const issues = run.issues.concat(first.filter((j) => !valid(j)).map(changed))
    const rest = queue.slice(first.length)
    if (!next.length) {
      setRun({ ...run, queue: rest, issues })
      return
    }
    const current = { ...run, batch: next, queue: rest, issues }
    setRun(current)
    apiSend<unknown>(`/api/novels/${self.novelId}/characters/assist`, "POST", {
      kind: "relationshipSync",
      ...selection,
      selfId: self.id,
      peers: next.map((j) => j.peer),
    })
      .then((raw) => {
        const result = relationshipSyncResponse.safeParse(raw)
        if (
          !result.success ||
          result.data.changes.some((c) => c.peer >= next.length) ||
          result.data.failed.some((i) => i >= next.length)
        )
          throw new ApiError("模型回复无效", 422)
        setRun((prev) => (prev === current ? { ...current, answers: result.data } : prev))
      })
      .catch((error) => {
        // A bad batch can be isolated. Never try another model on service errors.
        const isolated = error instanceof ApiError && [400, 422].includes(error.status)
        setRun((prev) =>
          prev !== current
            ? prev
            : isolated
              ? { ...current, answers: { changes: [], failed: next.map((_, i) => i) } }
              : {
                  ...current,
                  failed: [...current.failed, ...next.concat(rest).map((j) => j.key)],
                  batch: undefined,
                  queue: [],
                  error: "同步失败，请检查模型或网络连接。",
                }
        )
      })
  }, [
    run,
    running,
    review,
    locked,
    configured,
    editing,
    stamps,
    self,
    roster,
    library,
    saving,
    waiting,
    client,
    labels,
    saved,
    track,
  ])

  const busy = useMemo(
    () =>
      new Set(
        review?.batch?.flatMap((job) =>
          stamps.get(job.key) === job.stamp
            ? job.group.sets.flatMap((s) => [s.out?.key, s.in?.key].filter((k): k is string => !!k))
            : []
        )
      ),
    [review?.batch, stamps]
  )
  // The journal keeps the original slot for undo. Show the resulting arrow
  // and label, not the intermediate proposal sent to that slot.
  const changes = (review?.journal?.changes ?? []).map(c => {
    const rule = relationshipRule(c.after.name)
    if (rule.reverse && !c.person) return c
    const side = rule.reverse ? (c.side === "out" ? "in" as const : "out" as const) : c.side
    return {
      ...c, side,
      from: rule.reverse ? c.to : c.from,
      to: rule.reverse ? c.from : c.to,
      after: { ...c.after, name: rule.name },
    }
  })
  const kept = changes.filter((c) => !c.undone)
  const count = kept.length
  const marks = new Map(locked ? [] : kept.map((c) => [c.groupKey, c.newLink] as const))
  const issues = review?.issues ?? []
  const processed = review ? review.total - review.queue.length - (review.batch?.length ?? 0) : 0
  const discovering = review?.batch?.every((j) => j.peer.sets.length === 0)
  const status = !review
    ? deferred.length
      ? `${deferred.length} 位人物有变化`
      : ""
    : saving
      ? "正在保存关系…"
      : running
        ? `${discovering ? "正在查找新关系 ·" : "正在核对"} ${processed} / ${review.total} 位人物`
        : [
            `已核对 ${review.checked} 位人物`,
            count
              ? `已同步并保存 ${count} 处`
              : changes.length
                ? "已全部撤销"
                : !issues.length && !review.error
                  ? "关系没有变化"
                  : "",
            issues.length ? `${issues.length} 项未完成` : "",
            review.error,
          ]
            .filter(Boolean)
            .join(" · ")
  return {
    self,
    existing: groups.length,
    total: running && review ? review.total : selected.length,
    missing,
    invalid: skipped.length,
    models: data?.models ?? [],
    defaultId: data?.defaultModelId,
    loading: isLoading,
    running,
    processed,
    busy,
    status,
    changes,
    marks,
    issues,
    undo,
    locked,
    failed: !!review?.error,
    modelReady: (id: string) => !!configured?.some((m) => m.id === id && m.enabled && m.kind === "TEXT"),
    pending: new Set(conflicts.keys()),
    blocked: [...conflicts.values()],
    changedGroups: retrying ? retryJobs.map((j) => j.group) : changedGroups.concat(deferred),
    deferred: !review && deferred.length > 0,
    confirmed,
    saving,
    open,
    retrying,
    retry: eligible && !confirmed && retryJobs.length ? () => request({ session, retry: true }) : undefined,
    ask: !readOnly && !editing && !running && !saving ? () => request({ session, retry: false }) : undefined,
    close: () => close(),
    start,
  }
}
