"use client"

import { Plus, X } from "lucide-react"

import { MarkdownEditor } from "@/components/editor/MarkdownEditor"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuGroup,
  DropdownMenuLabel, DropdownMenuItem,
} from "@/components/ui/dropdown-menu"
import {
  ARC_STAGE_CHANGES_MAX,
  PROFILE_FIELD_SECTIONS,
  profileFieldDef,
  type ArcStageChange,
  type ArcStageSection,
  type ProfileFieldDef,
  type ProfileFieldKind,
} from "@/lib/arc-stage"
import { BIG_FIVE_NEUTRAL } from "@/lib/big-five"

import { BubbleInput } from "../BubbleInput"
import { CharacterField } from "../CharacterField"
import { compactSettingMarkdownProps } from "../setting-markdown"
import {
  BeliefsFields,
  BigFiveSlider,
  MotivationsEditor,
  RelationshipsEditor,
} from "../character-fields"
import { EntityAttributesEditor, useAttributeDefinitions } from "../EntityAttributesEditor"
import type {
  BeliefKey,
  Beliefs,
  BigFive,
  CharacterRecord,
  EntityAttributeItem,
  MotivationLayer,
  RelationshipItem,
} from "../types"

/** 选定属性后的初始值：与字段本体同构的空态（五维取中值，其余空串/空数组/空对象） */
function defaultChangeValue(kind: ProfileFieldKind): unknown {
  switch (kind) {
    case "tags":
      return []
    case "bigfive":
      return {
        openness: BIG_FIVE_NEUTRAL,
        conscientiousness: BIG_FIVE_NEUTRAL,
        extraversion: BIG_FIVE_NEUTRAL,
        agreeableness: BIG_FIVE_NEUTRAL,
        neuroticism: BIG_FIVE_NEUTRAL,
      }
    case "beliefs":
      return {}
    case "motivations":
    case "relationships":
    case "attributes":
      return []
    default:
      return ""
  }
}

/** 单条变化的值录入控件：按字段 kind 分发到共享控件（与角色资料面板同控件同交互） */
function ChangeValueControl({
  novelId,
  change,
  def,
  onValue,
  onBlurSave,
  selfId,
  readOnly,
  allCharacters,
}: {
  novelId: string
  change: ArcStageChange
  def: ProfileFieldDef | null
  onValue: (value: unknown, immediate?: boolean) => void
  onBlurSave: () => void
  selfId: string
  readOnly: boolean
  allCharacters: CharacterRecord[]
}) {
  if (!def) {
    return <p className="py-1.5 text-xs text-muted-foreground/70">先选择属性</p>
  }
  switch (def.kind) {
    case "text":
      if (readOnly) return <p className="wrap-anywhere">{String(change.value || "未填写")}</p>
      return (
        <Input
          value={(change.value as string) ?? ""}
          maxLength={200}
          onChange={(e) => onValue(e.target.value)}
          onBlur={onBlurSave}
          placeholder="此阶段的新值"
        />
      )
    case "textarea": {
      const value = (change.value as string) ?? ""
      return (
        <CharacterField label={def.label} hideLabel value={value} max={2000} readOnly={readOnly} onBlurSave={onBlurSave}>
          <MarkdownEditor
            {...compactSettingMarkdownProps(novelId)}
            value={value}
            readOnly={readOnly}
            onChange={v => onValue(v)}
            placeholder="此阶段的新值"
          />
        </CharacterField>
      )
    }
    case "tags":
      if (readOnly) return <p className="wrap-anywhere">{(change.value as string[]).join("、") || "未填写"}</p>
      return (
        <BubbleInput
          value={(change.value as string[]) ?? []}
          onChange={(tags) => onValue(tags, true)}
          onBlur={onBlurSave}
          max={12}
          itemMaxLength={30}
          placeholder="输入后回车添加"
          ariaLabel={def.label}
        />
      )
    case "bigfive":
      return (
        <BigFiveSlider
          readOnly={readOnly}
          value={(change.value as BigFive) ?? null}
          onChange={(next) => onValue(next)}
          onCommit={onBlurSave}
        />
      )
    case "beliefs":
      return (
        <BeliefsFields
          novelId={novelId}
          readOnly={readOnly}
          value={(change.value as Beliefs) ?? {}}
          onChange={(key: BeliefKey, text: string) =>
            onValue({ ...((change.value as Beliefs) ?? {}), [key]: text })
          }
          onBlurSave={onBlurSave}
        />
      )
    case "motivations":
      return (
        <MotivationsEditor
          readOnly={readOnly}
          value={(change.value as MotivationLayer[]) ?? []}
          onChange={(layers, immediate) => onValue(layers, immediate)}
          onBlurSave={onBlurSave}
        />
      )
    case "relationships":
      // 阶段快照语境只编辑「此阶段的关系状态」，不展示按当前资料反查的 inbound 块
      return (
        <RelationshipsEditor
          novelId={novelId}
          readOnly={readOnly}
          value={(change.value as RelationshipItem[]) ?? []}
          onChange={(rels) => onValue(rels)}
          onBlurSave={onBlurSave}
          selfId={selfId}
          allCharacters={allCharacters}
        />
      )
    case "attributes":
      if (readOnly) return <AttributeSnapshot novelId={novelId} values={change.value as EntityAttributeItem[]} />
      return (
        <EntityAttributesEditor
          novelId={novelId}
          target="CHARACTER"
          variant="stack"
          value={(change.value as EntityAttributeItem[]) ?? []}
          onChange={(attrs) => onValue(attrs)}
          onBlurSave={onBlurSave}
        />
      )
  }
}

function AttributeSnapshot({ novelId, values }: { novelId: string; values: EntityAttributeItem[] }) {
  const { data } = useAttributeDefinitions(novelId)
  return (
    <dl className="grid min-w-0 gap-1">
      {values.map((item, i) => (
        <div key={i} className="flex flex-wrap gap-2">
          <dt className="text-muted-foreground">{data?.definitions.find(d => d.id === item.definitionId)?.name ?? "自定义属性"}</dt>
          <dd className="whitespace-pre-wrap wrap-anywhere">{item.value}</dd>
        </div>
      ))}
    </dl>
  )
}

/** 选择具体字段后才插入变化。人物关系快捷入口只操作当前阶段的快照。 */
export function ArcChangeEditor({
  novelId, changes, onChanges, selfId, allCharacters, onBlurSave, readOnly = false,
}: {
  novelId: string
  changes: ArcStageChange[]
  onChanges: (changes: ArcStageChange[], immediate?: boolean) => void
  selfId: string
  selfName: string
  allCharacters: CharacterRecord[]
  onBlurSave: () => void
  readOnly?: boolean
}) {
  const full = changes.length >= ARC_STAGE_CHANGES_MAX
  const hasRelations = changes.some(c => c.field === "relationships")
  const patch = (index: number, delta: Partial<ArcStageChange>, immediate = false) =>
    onChanges(changes.map((c, j) => j === index ? { ...c, ...delta } : c), immediate)

  function add(section: ArcStageSection, field: ProfileFieldDef) {
    if (full) return
    onChanges([...changes, { section, field: field.key, value: defaultChangeValue(field.kind) }], true)
  }

  if (readOnly && !changes.length) return null
  return (
    <div className="grid min-w-0 gap-3 text-sm">
      {PROFILE_FIELD_SECTIONS.map(section => changes.map((c, i) => {
        if (c.section !== section.key) return null
        const def = profileFieldDef(c.section, c.field)
        return (
          <div key={i} className="grid min-w-0 gap-2 rounded-lg border bg-background/30 p-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-muted-foreground">属性变化{section.fields.length > 1 ? ` · ${section.label}` : ""}</span>
              {readOnly || section.fields.length === 1 ? (
                <span className="font-medium">{def?.label}</span>
              ) : (
                <Select
                  value={c.field || null}
                  items={section.fields.map(field => ({value:field.key, label:field.label}))}
                  onValueChange={field => {
                    if (!field || field === c.field) return
                    const next = profileFieldDef(c.section, field)
                    if (next) patch(i, {field, value:defaultChangeValue(next.kind)}, true)
                  }}
                >
                  <SelectTrigger className="max-w-full" aria-label="选择属性"><SelectValue placeholder="选择属性…" /></SelectTrigger>
                  <SelectContent>
                    {section.fields.map(f => <SelectItem key={f.key} value={f.key}>{f.label}</SelectItem>)}
                  </SelectContent>
                </Select>
              )}
              <span className="ml-auto text-xs text-muted-foreground">仅此阶段</span>
              {!readOnly && <Button
                type="button" variant="ghost" size="icon-xs" aria-label="移除该变化"
                className="text-muted-foreground hover:text-destructive"
                onClick={() => onChanges(changes.filter((_, j) => j !== i), true)}
              >
                <X />
              </Button>}
            </div>
            <ChangeValueControl
              key={c.field}
              novelId={novelId}
              change={c}
              def={def}
              onValue={(value, immediate) => patch(i, {value}, immediate)}
              onBlurSave={onBlurSave}
              selfId={selfId}
              allCharacters={allCharacters}
              readOnly={readOnly}
            />
          </div>
        )
      }))}
      {!readOnly && (
        <div className="flex flex-wrap gap-1 text-muted-foreground">
          {!hasRelations && <Button variant="ghost" size="sm" disabled={full} onClick={() => onChanges([
            ...changes,
            { section:"relation", field:"relationships", value:[{ target:"", description:"", characterId:null }] },
          ])}>
            <Plus />添加人物关系变化
          </Button>}
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="ghost" size="sm" disabled={full} />}>
              <Plus />添加属性变化
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="max-h-[min(60vh,26rem)] overflow-y-auto">
              {PROFILE_FIELD_SECTIONS.filter(section => section.key !== "relation").map(section => (
                <DropdownMenuGroup key={section.key}>
                  <DropdownMenuLabel>{section.label}</DropdownMenuLabel>
                  {section.fields.map(field => (
                    <DropdownMenuItem key={field.key} onClick={() => add(section.key, field)}>
                      {field.label}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuGroup>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )}
    </div>
  )
}
