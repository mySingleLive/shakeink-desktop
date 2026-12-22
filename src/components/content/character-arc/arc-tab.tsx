"use client"

import { useState } from "react"
import { Plus, Route } from "lucide-react"
import { MarkdownEditor } from "@/components/editor/MarkdownEditor"
import { Button } from "@/components/ui/button"
import { ARC_STAGES_MAX, type ArcStage } from "@/lib/arc-stage"
import { CharacterField } from "../CharacterField"
import { readOnlyCompactSettingMarkdown } from "../setting-markdown"
import type { CharacterRecord } from "../types"
import { ArcChain } from "./arc-chain"
import { ArcStageEditor } from "./arc-stage-editor"

const DEFAULT_STAGE_NAME = "新阶段"

function isPristineStage(stage: ArcStage) {
  return stage.name === DEFAULT_STAGE_NAME && !stage.markers.length && !stage.startChapter &&
    !stage.changes.length && !stage.description.trim() && !stage.tags.length && !stage.isDebut
}

export function ArcTab({
  novelId, arcStages, backstory, growthArc, selfId, selfName, allCharacters,
  onArcStagesChange, onBlurSave, readOnly = false,
}: {
  novelId: string
  arcStages: ArcStage[]
  backstory: string
  growthArc: string
  selfId: string
  selfName: string
  allCharacters: CharacterRecord[]
  onArcStagesChange: (stages: ArcStage[], immediate?: boolean) => void
  onBlurSave: () => void
  readOnly?: boolean
}) {
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  // 草稿仅占用展示顺序。拖动、插入和编辑其他阶段时也不能把它们写入表单。
  const [drafts, setDrafts] = useState<{ index: number; stage: ArcStage }[]>([])
  const stages = [...arcStages]
  const draftIds = new Set(drafts.map(d => d.stage.id))
  for (const { index, stage } of drafts) stages.splice(index, 0, stage)

  function update(next: ArcStage[], immediate = false) {
    if (readOnly) return
    const remaining: typeof drafts = []
    const edited = next.filter((stage, index) => {
      if (!draftIds.has(stage.id) || !isPristineStage(stage)) return true
      remaining.push({ stage, index })
      return false
    })
    if (drafts.length) setDrafts(remaining)
    if (edited.length !== arcStages.length || edited.some((s, i) => s !== arcStages[i])) {
      onArcStagesChange(edited, immediate)
    }
  }

  function add(index: number) {
    if (readOnly || stages.length >= ARC_STAGES_MAX) return
    const stage: ArcStage = {
      id: crypto.randomUUID(), name: DEFAULT_STAGE_NAME, markers: [], startChapter: null,
      changes: [], description: "", tags: [], isDebut: false,
    }
    const next = stages.toSpliced(index, 0, stage)
    setDrafts(next.flatMap((s, i) => s === stage || draftIds.has(s.id) ? [{ index: i, stage: s }] : []))
    setExpanded(new Set(expanded).add(stage.id))
  }

  function toggle(id: string) {
    const next = new Set(expanded)
    if (next.has(id)) {
      next.delete(id)
      if (draftIds.has(id)) update(stages.filter(s => s.id !== id))
    } else next.add(id)
    setExpanded(next)
  }

  if (!stages.length) {
    return (
      <div className="grid min-w-0 gap-4">
        <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed p-6 text-center">
          <Route className="mb-1 text-muted-foreground" />
          <h2 className="font-serif text-lg font-semibold">还没有阶段卡片</h2>
          <p className="text-sm text-muted-foreground">按时间顺序记录人物经历，标记首次出场。</p>
          {!readOnly && <Button className="mt-2" size="sm" onClick={() => add(0)}><Plus />添加阶段</Button>}
        </div>
        {([["出场前经历", backstory], ["成长弧线", growthArc]] as const).map(([label, value]) =>
          value.trim() && (
            <details key={label} className="min-w-0 rounded-xl border bg-card px-4 py-3">
              <summary className="cursor-pointer font-serif text-base font-semibold">
                <span>{label}</span><span className="ml-3 font-sans text-xs font-normal text-muted-foreground">原有文本 · 只读</span>
              </summary>
              <div className="mt-3 border-t pt-3">
                <CharacterField label={label} hideLabel value={value} max={5000} readOnly>
                  <MarkdownEditor {...readOnlyCompactSettingMarkdown} value={value} />
                </CharacterField>
              </div>
            </details>
          ))}
      </div>
    )
  }

  return (
    <ArcChain
      novelId={novelId}
      stages={stages}
      readOnly={readOnly}
      draftIds={draftIds}
      expanded={expanded}
      onToggle={toggle}
      onToggleAll={open => {
        setExpanded(new Set(open ? stages.map(s => s.id) : []))
        if (!open) setDrafts([])
      }}
      onChange={update}
      onAdd={add}
      editor={(stage, remove) => (
        <ArcStageEditor
          novelId={novelId}
          stage={stage}
          stages={stages}
          selfId={selfId}
          selfName={selfName}
          allCharacters={allCharacters}
          onChange={update}
          onBlurSave={onBlurSave}
          onBack={() => toggle(stage.id)}
          onRemove={remove}
          draft={draftIds.has(stage.id)}
          readOnly={readOnly}
        />
      )}
    />
  )
}
