"use client"

import { MarkdownEditor } from "@/components/editor/MarkdownEditor"
import { CharacterField } from "./CharacterField"
import { readOnlyCompactSettingMarkdown } from "./setting-markdown"
import { profileText, shortFields, type CharacterForm, type TextField } from "./character-profile-form"
import { BELIEF_KEYS, BIG_FIVE_DIMENSIONS } from "./types"

/** 展示能被采用的字段，原始 JSON 另供核对。未提供的字段保留原值。 */
export function DraftPreview({ parsed, draft, error }: {
  parsed: Partial<CharacterForm> | null; draft: string; error?: string | null
}) {
  const field = (label: string, value: string, key: string | number = label) => (
    <CharacterField key={key} label={label} value={value} readOnly>
      <MarkdownEditor {...readOnlyCompactSettingMarkdown} value={value} />
    </CharacterField>
  )
  return (
    <div className="grid max-h-[55vh] min-w-0 gap-4 overflow-y-auto rounded-lg border bg-card p-4">
      {(!parsed || error) && <div role="alert" className="text-destructive">
        {error || "没有可采用的角色资料，请返回修改或重新生成。"}
      </div>}
      {parsed && <>
        <dl className="flex flex-wrap gap-x-5 gap-y-2 empty:hidden">
          {(Object.keys(shortFields) as (keyof typeof shortFields)[]).map(key => parsed[key] !== undefined &&
            <div key={key}><dt className="character-field-label">{shortFields[key]}</dt><dd>{parsed[key] || "清空"}</dd></div>)}
          {parsed.aliases && <div><dt className="character-field-label">别名</dt><dd>{parsed.aliases.join("、") || "清空"}</dd></div>}
          {parsed.personalityTags && <div><dt className="character-field-label">性格标签</dt><dd>{parsed.personalityTags.join("、") || "清空"}</dd></div>}
        </dl>
        {(Object.keys(profileText) as TextField[]).map(key => parsed[key] !== undefined &&
          field(profileText[key].label, parsed[key], key))}
        {parsed.bigFive && <p>{BIG_FIVE_DIMENSIONS.map(({ key, label }) => label + " " + parsed.bigFive?.[key]).join(" · ")}</p>}
        {parsed.motivations?.map((layer, index) => <p key={index}>
          第 {index + 1} 层动机　{layer.items.map(item => item.text).join("、")}
        </p>)}
        {BELIEF_KEYS.map(({ key, label }) => parsed.beliefs?.[key] && field(label, parsed.beliefs[key], key))}
        {parsed.backstory && field("出场前经历", parsed.backstory)}
        {parsed.growthArc && field("成长弧线", parsed.growthArc)}
        {parsed.arcStages?.map((stage, i) => field(stage.name, stage.description, i))}
        {parsed.relationships && <p>采用后将用草稿中的 {parsed.relationships.length} 条记录替换本方发出的关系。</p>}
        {parsed.relationships?.map((row, i) => field(row.target, row.description, i))}
      </>}
      <details open={!parsed}>
        <summary className="cursor-pointer text-muted-foreground">查看原文</summary>
        <pre data-text-preview className="mt-2 whitespace-pre-wrap break-all text-xs">{draft}</pre>
      </details>
    </div>
  )
}
