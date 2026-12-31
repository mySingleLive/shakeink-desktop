"use client"

import { useId, useState, type ReactNode } from "react"
import { closestCenter, DndContext, PointerSensor, useSensor, useSensors } from "@dnd-kit/core"
import { arrayMove, SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable"
import { CSS } from "@dnd-kit/utilities"
import { useQuery } from "@tanstack/react-query"
import {
  ArrowDown, ArrowUp, BookOpen, ChevronDown, ChevronRight, ChevronUp,
  ChevronsDownUp, ChevronsUpDown, GripVertical, Plus, SquarePen,
} from "lucide-react"

import { MarkdownEditor } from "@/components/editor/MarkdownEditor"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { ARC_STAGE_DESCRIPTION_MAX, ARC_STAGES_MAX, debutIndex, type ArcStage, type ArcStageChapterRef } from "@/lib/arc-stage"
import { cn } from "@/lib/utils"
import { manuscriptChapterReference } from "@/lib/manuscript-hierarchy"
import type { StoryWorkflowView } from "@/lib/story-workflow"
import { focusStoryArtifact } from "@/components/chat/story-focus"
import { apiGet } from "../api"
import { CharacterField } from "../CharacterField"
import { readOnlyCompactSettingMarkdown } from "../setting-markdown"
import type { OutlineVolumeNode } from "../types"
import { markerKindLabel } from "./arc-marker-input"
import { arcLimitError } from "./arc-form"

/** 拉取大纲卷章树（queryKey 与 OutlinePanel 一致，共享缓存） */
export function useOutlineVolumes(novelId: string) {
  return useQuery({
    queryKey: ["outline", novelId],
    queryFn: () =>
      apiGet<{ volumes: OutlineVolumeNode[] }>(`/api/novels/${novelId}/outline`, "加载大纲失败"),
  })
}

/**
 * 起始章节按 ID 解析当前路径和原题。
 * 解析不到（卷/章已删除）回退快照 label 并标记失效（调用方加删除线样式）
 */
export function resolveStageChapter(
  ref: ArcStageChapterRef,
  volumes: OutlineVolumeNode[]
): { label: string; broken: boolean } {
  const volume = volumes.find((v) => v.id === ref.volumeId)
  const chapter = volume?.chapters.find((c) => c.id === ref.chapterId)
  if (!volume || !chapter) return { label: ref.label, broken: true }
  return {
    label: manuscriptChapterReference(volume, chapter),
    broken: false,
  }
}

interface ChainProps {
  novelId: string
  stages: ArcStage[]
  readOnly: boolean
  draftIds: Set<string>
  expanded: Set<string>
  onToggle: (id: string) => void
  onToggleAll: (open: boolean) => void
  onChange: (stages: ArcStage[], immediate?: boolean) => void
  onAdd: (index: number) => void
  editor: (stage: ArcStage, remove: () => void) => ReactNode
}

function StageCard({
  stage, index, debut, chain, chapter, workflow, onDelete,
}: {
  stage: ArcStage
  index: number
  debut: number
  chain: ChainProps
  chapter: { label: string; broken: boolean } | null
  workflow?: StoryWorkflowView | null
  onDelete: () => void
}) {
  const { stages, expanded, draftIds, onToggle, onAdd, onChange, readOnly } = chain
  const open = expanded.has(stage.id)
  const draft = draftIds.has(stage.id)
  const invalid = !open && !readOnly && !!arcLimitError([stage])
  const toggle = () => onToggle(stage.id)
  const name = stage.name || "未命名阶段"
  const panelId = useId()
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: stage.id, disabled: readOnly,
  })
  const sources = stage.sources?.map(s => ({
    ...s, artifact: workflow?.artifacts.find(a => a.key === s.key),
  }))
  const before = index < debut
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn("group/arc relative grid min-w-0 grid-cols-[26px_minmax(0,1fr)] gap-2 @md:grid-cols-[36px_minmax(0,1fr)] @md:gap-3.5", isDragging && "z-10 opacity-70")}
    >
      <div className="relative flex justify-center">
        <span aria-hidden className={cn("absolute w-px bg-border", index === 0 ? "top-8" : "top-0", index === stages.length - 1 ? "h-8" : "bottom-0")} />
        <span className={cn(
          "relative mt-4 grid size-6 place-items-center rounded-full border font-serif text-xs tabular-nums @md:size-8 @md:text-sm",
          stage.isDebut ? "border-primary bg-primary text-primary-foreground" :
            before ? "bg-card text-muted-foreground" : "border-ink-blue/30 bg-card text-ink-blue"
        )}>
          {String(index + 1).padStart(2, "0")}
        </span>
      </div>
      <div className="min-w-0">
        <section className={cn("min-w-0 rounded-xl border bg-card px-3 py-3 @md:px-[18px] @md:py-4", stage.isDebut && "border-primary/80")}>
          <div className="flex flex-wrap items-center justify-between gap-1">
            <button
              type="button" aria-label={`${open ? "收起" : "展开"}${name}`}
              data-arc-toggle="" data-invalid={invalid || undefined}
              aria-expanded={open} aria-controls={panelId} onClick={toggle}
              className="flex min-w-24 flex-1 flex-wrap items-center gap-2 rounded py-1 text-left hover:text-primary focus-visible:ring-2 focus-visible:ring-ring"
            >
              {open ? <ChevronDown className="size-4 text-primary" /> : <ChevronRight className="size-4 text-muted-foreground" />}
              <span className="min-w-0 font-serif text-base leading-normal font-semibold wrap-anywhere @md:text-lg">{name}</span>
              {stage.isDebut && <span className="rounded-md bg-active-wash px-2 py-1 text-xs text-primary">首次出场</span>}
              {invalid && <span className="text-xs text-destructive">待修正</span>}
              {draft && <span className="text-xs text-muted-foreground">草稿</span>}
            </button>
            <div className="ml-auto flex items-center gap-0.5 text-muted-foreground">
              {!readOnly && <>
                <Button size="icon-sm" variant="ghost" className="hidden touch-none cursor-grab opacity-0 group-focus-within/arc:opacity-100 group-hover/arc:opacity-100 active:cursor-grabbing @md:flex"
                  {...attributes} {...listeners} aria-label={`拖拽调整 ${name} 的顺序`} title="拖拽调整顺序">
                  <GripVertical />
                </Button>
                <Button size="icon-sm" variant="ghost" aria-label={`上移${name}`} title="上移" disabled={index===0} onClick={() => onChange(arrayMove(stages, index, index-1), true)}>
                  <ArrowUp />
                </Button>
                <Button size="icon-sm" variant="ghost" aria-label={`下移${name}`} title="下移" disabled={index===stages.length-1} onClick={() => onChange(arrayMove(stages, index, index+1), true)}>
                  <ArrowDown />
                </Button>
              </>}
              <Button size="sm" variant="ghost" aria-expanded={open} aria-controls={panelId} onClick={toggle} className={cn(open && "text-primary")}>
                {open ? <><ChevronUp />收起</> : readOnly ? <><ChevronDown />展开</> : <><SquarePen />展开编辑</>}
              </Button>
            </div>
          </div>
          {!!sources?.length && (
            <div className="my-1 flex flex-wrap gap-x-2 text-xs text-muted-foreground">
              剧情依据
              {sources.map(({ key, artifact }) => (
                <button type="button" key={key} disabled={!artifact} onClick={() => artifact && focusStoryArtifact(chain.novelId, artifact)}
                  className="underline underline-offset-2 hover:text-primary disabled:no-underline">
                  {artifact?.title ?? "剧情来源暂不可用"}
                </button>
              ))}
              {workflow && sources.some(s => s.artifact?.hash !== s.hash) && <span className="text-primary">来源已变，请核对本阶段</span>}
            </div>
          )}
          <div id={panelId}>
            {open ? chain.editor(stage, draft ? toggle : onDelete) : (
              <div className="mt-1 grid min-w-0 gap-2 text-sm @md:pl-6">
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  {stage.markers.map((m,i) => <span key={i} className="wrap-anywhere">{markerKindLabel(m.kind)} {m.text}</span>)}
                  {chapter && <span className={cn("inline-flex items-center gap-1 wrap-anywhere", chapter.broken && "text-destructive line-through")}>
                    <BookOpen className="size-3 shrink-0" />{chapter.label}
                  </span>}
                </div>
                {stage.description && (
                  <CharacterField value={stage.description} label="阶段描述" hideLabel readOnly max={ARC_STAGE_DESCRIPTION_MAX}>
                    <MarkdownEditor {...readOnlyCompactSettingMarkdown} value={stage.description} />
                  </CharacterField>
                )}
                {!!stage.tags.length && <div className="flex flex-wrap gap-1.5">
                  {stage.tags.map(t => <span className="rounded-md bg-muted px-2 py-1 text-xs text-muted-foreground wrap-anywhere" key={t}>{t}</span>)}
                </div>}
                {!stage.description && !stage.tags.length && !chapter && !stage.markers.length && (
                  <span className="text-xs text-muted-foreground">{stage.changes.length ? `${stage.changes.length} 项属性变化` : "暂无描述"}</span>
                )}
              </div>
            )}
          </div>
        </section>
        {readOnly ? <div className="h-4"/> : (
          <Button variant="ghost" size="sm" className="my-0.5 text-muted-foreground" disabled={stages.length >= ARC_STAGES_MAX} onClick={() => onAdd(index+1)}>
            <Plus />插入阶段
          </Button>
        )}
      </div>
    </div>
  )
}

export function ArcChain(props: ChainProps) {
  const { novelId, stages, expanded, draftIds, onAdd, onChange, onToggleAll, readOnly } = props
  const { data } = useOutlineVolumes(novelId)
  const { data: storyData } = useQuery({
    queryKey: ["story-workflow", novelId],
    queryFn: () => apiGet<{ workflow: StoryWorkflowView | null }>(`/api/novels/${novelId}/story-workflow`, "加载剧情依据失败"),
    enabled: stages.some(stage => stage.sources?.length),
  })
  const [deleting, setDeleting] = useState<string | null>(null)
  const pending = stages.find(stage => stage.id === deleting)
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }))
  const debut = debutIndex(stages)
  const allOpen = stages.every(s => expanded.has(s.id))
  const atMax = stages.length >= ARC_STAGES_MAX
  return (
    <div className="@container flex min-w-0 flex-col gap-5">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-serif text-lg font-semibold">成长弧线</h2>
        <span className="text-xs text-muted-foreground">{stages.length - draftIds.size} 个阶段</span>
        <div className="ml-auto flex gap-1.5">
          <Button variant="ghost" size="sm" onClick={() => onToggleAll(!allOpen)}>
            {allOpen ? <><ChevronsDownUp />全部收起</> : <><ChevronsUpDown />全部展开</>}
          </Button>
          {!readOnly && <Button size="sm" disabled={atMax} title={atMax ? `最多 ${ARC_STAGES_MAX} 个阶段` : undefined} onClick={() => onAdd(stages.length)}>
            <Plus />添加阶段
          </Button>}
        </div>
      </div>
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={({active, over}) => {
        if (!over || active.id === over.id || readOnly) return
        const from = stages.findIndex(s => s.id === active.id)
        const to = stages.findIndex(s => s.id === over.id)
        if (from >= 0 && to >= 0) onChange(arrayMove(stages, from, to), true)
      }}>
        <SortableContext items={stages.map(s => s.id)} strategy={verticalListSortingStrategy}>
          <div>
            {stages.map((stage, i) => (
              <StageCard
                key={stage.id} stage={stage} index={i} debut={debut} chain={props} workflow={storyData?.workflow}
                chapter={stage.startChapter && (data ? resolveStageChapter(stage.startChapter, data.volumes) : {label:stage.startChapter.label, broken:false})}
                onDelete={() => setDeleting(stage.id)}
              />
            ))}
          </div>
        </SortableContext>
      </DndContext>
      <Dialog open={!readOnly && !!pending} onOpenChange={open => { if (!open) setDeleting(null) }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>删除阶段</DialogTitle>
            <DialogDescription>确定删除「{pending?.name || "未命名阶段"}」及此阶段的全部属性变化吗？</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleting(null)}>取消</Button>
            <Button variant="destructive" onClick={() => {
              onChange(stages.filter(s => s.id !== deleting), true)
              setDeleting(null)
            }}>确认删除</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
