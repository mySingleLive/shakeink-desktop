"use client"

/** 角色资料和弧线快照共用的字段控件。实时人物关系由独立的关系面板处理。 */
import { Plus, Trash2 } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { SuggestField } from "@/components/ui/suggest-field"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { MarkdownEditor } from "@/components/editor/MarkdownEditor"
import { CharacterField } from "./CharacterField"
import { compactSettingMarkdownProps } from "./setting-markdown"
import { BELIEF_TEXT_MAX } from "@/lib/beliefs"
import { MOTIVATION_IMPORTANCE_DEFAULT, MOTIVATION_TEXT_MAX, MOTIVATION_ITEMS_MAX, MOTIVATION_LAYERS_MAX, motivationLayerLabel } from "@/lib/motivation"

import {
  BELIEF_KEYS,
  BIG_FIVE_DIMENSIONS,
  BIG_FIVE_NEUTRAL,
  type BeliefKey,
  type Beliefs,
  type BigFive,
  type CharacterRecord,
  type MotivationLayer,
  type RelationshipItem,
} from "./types"

/** 未评估时滑杆的展示值（全部中值；首次拨动即以它为底构造完整五维落库） */
const BIG_FIVE_UNSET: BigFive = {
  openness: BIG_FIVE_NEUTRAL,
  conscientiousness: BIG_FIVE_NEUTRAL,
  extraversion: BIG_FIVE_NEUTRAL,
  agreeableness: BIG_FIVE_NEUTRAL,
  neuroticism: BIG_FIVE_NEUTRAL,
}

/**
 * 性格五维滑杆：null（未评估）时整体 muted、滑杆停在中值；
 * 拖动中连续 onChange（父组件走防抖保存），松手/失焦 onCommit 立即保存。
 */
export function BigFiveSlider({
  value,
  onChange,
  onCommit,
  readOnly = false,
}: {
  value: BigFive | null
  onChange: (next: BigFive) => void
  onCommit: () => void
  readOnly?: boolean
}) {
  return (
    <div className="flex flex-col gap-3">
      {value === null && (
        <p className="text-xs text-muted-foreground">{readOnly ? "未评估" : "未评估，拨动滑杆后设定"}</p>
      )}
      <div className={value === null ? "flex flex-col gap-3 opacity-60" : "flex flex-col gap-3"}>
        {BIG_FIVE_DIMENSIONS.map(({ key, label, low, high }) => (
          <div key={key} className="flex items-center gap-2">
            <span className="w-14 shrink-0 text-sm">{label}</span>
            <span className="hidden w-16 shrink-0 @sm:inline text-right text-xs text-muted-foreground">
              {low}
            </span>
            <input
              type="range"
              disabled={readOnly}
              min={0}
              max={100}
              value={value?.[key] ?? BIG_FIVE_NEUTRAL}
              aria-label={`${label}（${low} ~ ${high}）`}
              onChange={(e) =>
                onChange({ ...(value ?? BIG_FIVE_UNSET), [key]: Number(e.target.value) })
              }
              onPointerUp={onCommit}
              onBlur={onCommit}
              className="h-1.5 min-w-16 flex-1 cursor-pointer accent-primary"
            />
            <span className="hidden w-16 shrink-0 @sm:inline text-xs text-muted-foreground">
              {high}
            </span>
            <output className="w-9 shrink-0 rounded bg-muted/60 px-1 py-0.5 text-center font-mono text-xs text-foreground">
              {value?.[key] ?? "—"}
            </output>
          </div>
        ))}
      </div>
    </div>
  )
}

export function BeliefsFields({
  novelId, value, onChange, onBlurSave, readOnly = false,
}: {
  novelId: string
  value: Beliefs
  onChange: (key: BeliefKey, text: string) => void
  onBlurSave: () => void
  readOnly?: boolean
}) {
  return (
    <div className="flex min-w-0 flex-col gap-4">
      {BELIEF_KEYS.map(({ key, label, placeholder }) => (
        <CharacterField key={key} label={label} max={BELIEF_TEXT_MAX} value={value[key] ?? ""}
          readOnly={readOnly} onBlurSave={onBlurSave}>
          <MarkdownEditor {...compactSettingMarkdownProps(novelId)} value={value[key] ?? ""} readOnly={readOnly}
            onChange={text => onChange(key, text)} placeholder={placeholder} />
        </CharacterField>
      ))}
    </div>
  )
}

/**
 * 核心动机分层编辑：层（表面 → 根本）× 同层多条，每条带重要性下拉。
 * onChange 的 immediate 标记离散操作（下拉/删除/增层）由调用方立即保存，文本输入走防抖。
 */
export function MotivationsEditor({
  value,
  onChange,
  onBlurSave,
  readOnly = false,
}: {
  value: MotivationLayer[]
  onChange: (layers: MotivationLayer[], immediate?: boolean) => void
  onBlurSave: () => void
  readOnly?: boolean
}) {
  if (readOnly) {
    return <div className="grid min-w-0 gap-3 text-sm">
      {!value.length && <p className="text-muted-foreground">未填写</p>}
      {value.map((layer, li) => (
        <section key={li} className="grid gap-2">
          <h4 className="text-xs text-muted-foreground">{motivationLayerLabel(li, value.length)}</h4>
          {layer.items.map((item,i) => (
            <p key={i} className="flex justify-between gap-2">
              <span className="wrap-anywhere">{item.text}</span>
              <span className="shrink-0 text-xs text-muted-foreground">重要 {item.importance}</span>
            </p>
          ))}
        </section>
      ))}
    </div>
  }
  const setText = (li: number, ii: number, text: string) =>
    onChange(
      value.map((l, j) =>
        j === li ? { items: l.items.map((m, k) => (k === ii ? { ...m, text } : m)) } : l
      )
    )

  const setImportance = (li: number, ii: number, importance: number) =>
    onChange(
      value.map((l, j) =>
        j === li ? { items: l.items.map((m, k) => (k === ii ? { ...m, importance } : m)) } : l
      ),
      true
    )

  const addItem = (li: number) =>
    onChange(
      value.map((l, j) =>
        j === li
          ? { items: [...l.items, { text: "", importance: MOTIVATION_IMPORTANCE_DEFAULT }] }
          : l
      )
    )

  const removeItem = (li: number, ii: number) =>
    onChange(
      value.flatMap((l, j) => {
        if (j !== li) return [l]
        const items = l.items.filter((_, k) => k !== ii)
        return items.length > 0 ? [{ items }] : []
      }),
      true
    )

  const addLayer = () =>
    onChange([...value, { items: [{ text: "", importance: MOTIVATION_IMPORTANCE_DEFAULT }] }])

  const removeLayer = (li: number) =>
    onChange(
      value.filter((_, j) => j !== li),
      true
    )

  /** 动机条目 placeholder：多层时首层问表面、末层问根本 */
  const placeholder = (li: number) => {
    const total = value.length
    if (total <= 1) return "这个角色最想得到/完成什么……"
    if (li === 0) return "表面上想要……"
    if (li === total - 1) return "其实真正想要……"
    return "更深一层……"
  }

  return (
    <div className="flex flex-col gap-2">
      {value.map((layer, li) => (
        <div
          key={li}
          className="flex min-w-0 flex-col gap-2 border-b pb-3"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground">
              {motivationLayerLabel(li, value.length)}
            </span>
            {value.length > 1 && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-6"
                aria-label="删除该层"
                onClick={() => removeLayer(li)}
              >
                <Trash2 />
              </Button>
            )}
          </div>
          {layer.items.map((m, ii) => (
            <div key={ii} className="flex items-center gap-2">
              <Input
                value={m.text}
                aria-label="动机"
                maxLength={MOTIVATION_TEXT_MAX}
                onChange={(e) => setText(li, ii, e.target.value)}
                onBlur={onBlurSave}
                placeholder={placeholder(li)}
                className="min-w-0 flex-1"
              />
              <Select
                value={String(m.importance)}
                onValueChange={(v) => setImportance(li, ii, Number(v))}
              >
                <SelectTrigger className="w-[86px] shrink-0" aria-label="重要性">
                  <SelectValue>{`重要 ${m.importance}`}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <SelectItem key={n} value={String(n)}>
                      重要 {n}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="删除该动机"
                onClick={() => removeItem(li, ii)}
              >
                <Trash2 />
              </Button>
            </div>
          ))}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="self-start text-muted-foreground"
            disabled={layer.items.length >= MOTIVATION_ITEMS_MAX}
            onClick={() => addItem(li)}
          >
            <Plus />
            同层再加一条
          </Button>
        </div>
      ))}
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="self-start"
        disabled={value.length >= MOTIVATION_LAYERS_MAX}
        onClick={addLayer}
      >
        <Plus />
        {value.length === 0 ? "添加动机" : "添加更深一层"}
      </Button>
    </div>
  )
}

/** 只改本阶段的关系快照。无同名或同名不唯一时保留作者输入的自由名称。 */
export function RelationshipsEditor({
  novelId, value, onChange, onBlurSave, selfId, allCharacters, readOnly = false,
}: {
  novelId: string
  value: RelationshipItem[]
  onChange: (next: RelationshipItem[]) => void
  onBlurSave: () => void
  selfId: string
  allCharacters: CharacterRecord[]
  readOnly?: boolean
}) {
  const candidates = allCharacters.filter(c => c.id !== selfId)
  const names = Array.from(new Set(candidates.map(c => c.name)))
  const patch = (index: number, changes: Partial<RelationshipItem>) =>
    onChange(value.map((item, i) => i === index ? { ...item, ...changes } : item))
  return (
    <div className="grid min-w-0 gap-3">
      {value.map((rel, i) => (
        <div key={i} className="grid min-w-0 gap-2 border-t pt-3 first:border-0 first:pt-0">
          <div className="flex min-w-0 items-center gap-2"
            data-invalid={(!readOnly && (rel.target.length > 100 || (!rel.target.trim() && rel.description))) ? true : undefined}>
            {readOnly ? <span className="text-sm font-medium wrap-anywhere">{rel.target || "未指定对象"}</span> : (
              <>
                <SuggestField
                  value={rel.target}
                  ariaLabel="阶段关系对象"
                  onValueChange={target => {
                    const hits = candidates.filter(c => c.name.trim() === target.trim())
                    patch(i, { target, characterId: hits.length === 1 ? hits[0].id : null })
                  }}
                  options={names.map(name => ({ value: name, label: name }))}
                  onBlur={onBlurSave}
                  placeholder="关系对象"
                  className="min-w-0 flex-1"
                />
                <Button type="button" variant="ghost" size="icon-sm" aria-label="删除该关系"
                  onClick={() => onChange(value.filter((_, j) => j !== i))}>
                  <Trash2 />
                </Button>
              </>
            )}
          </div>
          <CharacterField label="阶段关系介绍" max={500} value={rel.description}
            readOnly={readOnly} onBlurSave={onBlurSave}>
            <MarkdownEditor {...compactSettingMarkdownProps(novelId)} value={rel.description} readOnly={readOnly}
              onChange={description => patch(i, {description})} placeholder="记录这个阶段的人物关系…" />
          </CharacterField>
        </div>
      ))}
      {!readOnly && <Button
        type="button" variant="ghost" size="sm" className="justify-self-start text-muted-foreground"
        disabled={value.length >= 50}
        onClick={() => onChange([...value, { target: "", description: "", characterId: null }])}
      >
        <Plus />添加关系
      </Button>}
    </div>
  )
}
