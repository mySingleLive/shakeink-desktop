"use client"

import { useState } from "react"
import { ChevronUp, Trash2 } from "lucide-react"

import { MarkdownEditor } from "@/components/editor/MarkdownEditor"
import { manuscriptChapterLabel, manuscriptChapterReference, manuscriptGroupReference } from "@/lib/manuscript-hierarchy"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  ARC_STAGE_CHAPTER_LABEL_MAX,
  ARC_STAGE_DESCRIPTION_MAX,
  ARC_STAGE_NAME_MAX,
  ARC_STAGE_TAGS_MAX,
  ARC_STAGE_TAG_MAX,
  type ArcStage,
  type ArcStageChapterRef,
} from "@/lib/arc-stage"

import { BubbleInput } from "../BubbleInput"
import { CharacterField } from "../CharacterField"
import { compactSettingMarkdownProps } from "../setting-markdown"
import type { CharacterRecord } from "../types"
import { ArcChangeEditor } from "./arc-change-editor"
import { resolveStageChapter, useOutlineVolumes } from "./arc-chain"
import { ArcMarkerInput, markerKindLabel } from "./arc-marker-input"

/**
 * 有卷时按分组和章节联动，无卷正文直接选章（数据来自大纲缓存）。
 * 仅选卷不提交（schema 要求 chapterId 非空），章选定后才写入完整 { chapterId, volumeId, label 快照 }；
 * 已失效引用显示快照 + 失效提示，可重选或清除；无大纲禁用。
 */
function ChapterPicker({
  novelId,
  value,
  onChange,
}: {
  novelId: string
  value: ArcStageChapterRef | null
  onChange: (next: ArcStageChapterRef | null) => void
}) {
  const { data, isLoading } = useOutlineVolumes(novelId)
  const volumes = data?.volumes ?? []
  const hasOutline = volumes.length > 0
  // A prologue can sit beside grouped chapters. Offer full paths in one list
  // so choosing a root-level leaf never involves a fictitious volume.
  const direct = volumes.some(v => v.parents?.length === 0)
  const groupName = volumes.some(v => v.parents) ? "分组" : "卷"
  /** 仅选卷时的暂存卷 id（章选定提交后清空，选择器回到按 value 推导） */
  const [pendingVolumeId, setPendingVolumeId] = useState<string | null>(null)

  const resolved = value && data ? resolveStageChapter(value, volumes) : null
  const broken = !!(value && resolved?.broken)

  const currentVolumeId =
    pendingVolumeId ?? (resolved && !resolved.broken ? value?.volumeId : null) ?? null
  const currentVolume = volumes.find((v) => v.id === currentVolumeId) ?? null
  const choices = (direct ? volumes : currentVolume ? [currentVolume] : []).flatMap(volume =>
    volume.chapters.map(chapter => ({
      volume,
      chapter,
      label: direct ? manuscriptChapterReference(volume, chapter)
        : volume.parents ? manuscriptChapterLabel(volume, chapter) : `第${chapter.index}章 ${chapter.title}`,
    }))
  )
  const chapterValue = value && choices.some(({ chapter, volume }) =>
    volume.id === value.volumeId && chapter.id === value.chapterId
  ) ? value.chapterId : null
  const placeholder = direct || currentVolume ? "选择章…" : "先选" + groupName

  const pickChapter = (chapterId: string) => {
    const selected = choices.find(({ chapter }) => chapter.id === chapterId)
    if (!selected) return
    const { volume, chapter } = selected
    onChange({
      chapterId: chapter.id,
      volumeId: volume.id,
      label: manuscriptChapterReference(volume, chapter).slice(0, ARC_STAGE_CHAPTER_LABEL_MAX),
    })
    setPendingVolumeId(null)
  }

  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <div className="flex flex-wrap items-center gap-2">
        {!direct && <Select
          value={currentVolume?.id ?? null}
          disabled={!hasOutline}
          onValueChange={(v) => {
            if (v) setPendingVolumeId(v)
          }}
        >
          <SelectTrigger className="w-36 min-w-0 flex-1 max-w-full" aria-label={"选择" + groupName}>
            <SelectValue placeholder={`选择${groupName}…`}>
              {(id: string | null) => {
                const v = volumes.find((x) => x.id === id)
                return v ? manuscriptGroupReference(v) : `选择${groupName}…`
              }}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            {volumes.map((v) => (
              <SelectItem key={v.id} value={v.id}>
                {manuscriptGroupReference(v)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>}
        <Select
          value={chapterValue}
          disabled={!hasOutline || (!direct && !currentVolume)}
          onValueChange={(v) => {
            if (v) pickChapter(v)
          }}
        >
          <SelectTrigger className="w-36 min-w-0 flex-1 max-w-full" aria-label="选择章">
            <SelectValue placeholder={placeholder}>
              {(id: string | null) => choices.find(({ chapter }) => chapter.id === id)?.label ?? placeholder}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            {choices.map(({ chapter, label }) => (
              <SelectItem key={chapter.id} value={chapter.id}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {value && (
          <button
            type="button"
            className="text-xs text-muted-foreground underline underline-offset-4 hover:text-destructive"
            onClick={() => {
              onChange(null)
              setPendingVolumeId(null)
            }}
          >
            清除
          </button>
        )}
      </div>
      {broken && value && (
        <p className="text-xs text-destructive">
          原设定「<span className="line-through">{value.label}</span>」的章节在大纲中已失效，请重新选择或清除。
        </p>
      )}
      {!isLoading && !hasOutline && (
        <p className="text-xs text-muted-foreground">尚无大纲，生成大纲后可选择起始章节。</p>
      )}
    </div>
  )
}

export function ArcStageEditor({
  novelId,
  stage,
  stages,
  selfId,
  selfName,
  allCharacters,
  onChange,
  onBlurSave,
  onBack,
  onRemove,
  draft,
  readOnly = false,
}: {
  novelId: string
  stage: ArcStage
  stages: ArcStage[]
  /** 本角色 id / 姓名：「人物关系」变化控件的候选与链接用 */
  selfId: string
  selfName: string
  allCharacters: CharacterRecord[]
  onChange: (stages: ArcStage[], immediate?: boolean) => void
  onBlurSave: () => void
  onBack: () => void
  onRemove?: () => void
  draft?: boolean
  readOnly?: boolean
}) {
  const patchStage = (patch: Partial<ArcStage>, immediate = false) =>
    onChange(
      stages.map((s) => (s.id === stage.id ? { ...s, ...patch } : s)),
      immediate
    )

  /** 出场排他：勾选本卡时清掉其他卡片的 isDebut */
  const setDebut = (checked: boolean) =>
    onChange(
      stages.map((s) => ({ ...s, isDebut: s.id === stage.id ? checked : false })),
      true
    )

  return (
    <div className="@container mt-3 grid min-w-0 gap-4 border-t pt-4">
      <div className="grid min-w-0 grid-cols-1 items-start gap-x-5 gap-y-3 @lg:grid-cols-2">
        <div className="grid min-w-0 grid-cols-1 gap-1.5">
          <Label className="text-xs text-muted-foreground">阶段名称</Label>
          {readOnly ? <span className="text-sm wrap-anywhere">{stage.name || "未命名阶段"}</span> :
            <Input
              value={stage.name}
              autoFocus={draft}
              aria-label="阶段名称"
              maxLength={ARC_STAGE_NAME_MAX}
              onChange={(e) => patchStage({ name: e.target.value })}
              onBlur={onBlurSave}
              placeholder="输入阶段名称"
            />}
        </div>
        <div className="grid min-w-0 grid-cols-1 gap-1.5">
          <Label className="text-xs text-muted-foreground">阶段定位</Label>
          {readOnly ? <span className="text-sm wrap-anywhere">{stage.markers.map(m => `${markerKindLabel(m.kind)}${m.text}`).join("、") || "未填写"}</span> :
            <ArcMarkerInput value={stage.markers} onChange={(markers) => patchStage({ markers }, true)} />}
        </div>
        <div className="grid min-w-0 grid-cols-1 gap-1.5">
          <Label className="text-xs text-muted-foreground">起始章节</Label>
          {readOnly ? <span className="text-sm wrap-anywhere">{stage.startChapter?.label || "未指定"}</span> :
            <ChapterPicker novelId={novelId} value={stage.startChapter} onChange={(startChapter) => patchStage({ startChapter }, true)} />}
        </div>
        <div className="grid min-w-0 grid-cols-1 gap-1.5">
          <Label className="text-xs text-muted-foreground">标签</Label>
          {readOnly ? <span className="text-sm wrap-anywhere">{stage.tags.join("、") || "未填写"}</span> :
            <BubbleInput
              value={stage.tags}
              onChange={(tags) => patchStage({ tags }, true)}
              onBlur={onBlurSave}
              max={ARC_STAGE_TAGS_MAX}
              itemMaxLength={ARC_STAGE_TAG_MAX}
              placeholder="输入后回车添加"
              ariaLabel="标签"
            />}
        </div>
      </div>
      {!readOnly && (
        <label className="flex cursor-pointer flex-wrap items-center gap-2 text-xs">
          <input type="checkbox" className="size-4 accent-primary" checked={stage.isDebut} onChange={e => setDebut(e.target.checked)} />
          设为首次出场
          <span className="text-muted-foreground">全弧线仅一个</span>
        </label>
      )}
      <div className="min-w-0 border-t pt-4">
        <CharacterField
          value={stage.description}
          label="阶段描述"
          max={ARC_STAGE_DESCRIPTION_MAX}
          onBlurSave={onBlurSave}
          readOnly={readOnly}
        >
          <MarkdownEditor
            {...compactSettingMarkdownProps(novelId)}
            value={stage.description}
            readOnly={readOnly}
            onChange={description => patchStage({ description })}
            placeholder="记录此时的处境和变化…"
          />
        </CharacterField>
      </div>
      <ArcChangeEditor
        novelId={novelId}
        changes={stage.changes}
        onChanges={(changes, immediate) => patchStage({ changes }, immediate)}
        selfId={selfId}
        selfName={selfName}
        allCharacters={allCharacters}
        onBlurSave={onBlurSave}
        readOnly={readOnly}
      />
      <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
        {!readOnly && onRemove && (
          <Button type="button" size="sm" variant="ghost" className="text-muted-foreground hover:text-destructive" onClick={onRemove}>
            <Trash2 />{draft ? "放弃草稿" : "删除阶段"}
          </Button>
        )}
        <Button type="button" size="sm" variant="outline" className="ml-auto" onClick={onBack}><ChevronUp />收起</Button>
      </div>
    </div>
  )
}
