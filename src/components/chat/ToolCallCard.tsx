"use client"

import { useState } from "react"
import { Check, ChevronDown, ChevronRight, Copy, Loader2, CircleHelp, Wrench, X } from "lucide-react"

import { cn } from "@/lib/utils"

import { INTERNAL_FAILURE_SUMMARY, TECHNICAL_FIELD_PLACEHOLDER, isTechnicalMessage } from "@/lib/chat-message-text"

import { summarizeOutput, TOOL_ICONS, fieldLabel, toolLabel, type ToolCallView } from "./types"

/** 正文类字段与结果/状态/标识分开；长度本身不能证明字符串属于内容预览。 */
const CONTENT_FIELDS = new Set([
  "content", "outline", "text", "markdown", "description", "synopsis", "summary",
  "bio", "personality", "appearance", "background", "backstory", "arc", "growthArc",
  "motivations", "rules", "prompt", "guidance", "referenceCase", "note", "intent",
  "fact", "reveal", "withheld", "feedback", "issue", "suggestion", "detail", "comment",
  "prefix", "suffix",
])

/** 详情字段值的人话呈现（§3.11 字段化：不展示结构语法） */
function FieldValue({ label, value }: { label: string; value: unknown }) {
  if (value == null) return <span className="text-muted-foreground">（空）</span>
  if (typeof value === "string") {
    if (value.length > 120) {
      // 长文本（正文/大纲内容）：截断预览块，展示自然文本
      return (
        <span data-text-preview={CONTENT_FIELDS.has(label) || undefined} className="mt-0.5 line-clamp-3 block rounded-inner bg-hover-wash px-2 py-1 whitespace-pre-wrap">
          {value}
        </span>
      )
    }
    return <span data-text-preview={CONTENT_FIELDS.has(label) || undefined} className="whitespace-pre-wrap">{value}</span>
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return <span className="tabular-nums">{String(value)}</span>
  }
  if (Array.isArray(value)) {
    if (value.length === 0) return <span className="text-muted-foreground">（空）</span>
    if (value.every((v) => v == null || ["string", "number", "boolean"].includes(typeof v))) {
      return <span>{value.map((v) => String(v)).join(" → ")}</span>
    }
    return <span className="text-muted-foreground">{value.length} 项</span>
  }
  // 嵌套对象：给键名清单，不展开结构
  return <span className="text-muted-foreground">{Object.keys(value).join("、") || "（空）"}</span>
}

/** 字段化详情行：label 等宽 11px 灰、定宽 64px；value 12px；字段名经 fieldLabel 中文化 */
function KV({ label, value }: { label: string; value: unknown }) {
  return (
    <div className="flex gap-2.5 py-[1.5px] text-xs">
      <span className="w-16 shrink-0 font-mono text-[11px] leading-[1.7] text-muted-foreground">
        {fieldLabel(label)}
      </span>
      <span className="min-w-0 flex-1 leading-[1.7] text-foreground">
        {/* 引述类字段（行内评论 quote）走 §4.8 稿纸引用块，不用普通文本 */}
        {label === "quote" && typeof value === "string" ? (
          <span data-text-preview className="quote-block mt-0.5 mb-0 block">{value}</span>
        ) : (
          <FieldValue label={label} value={value} />
        )}
      </span>
    </div>
  )
}

export type ToolField = { label: string; value: unknown }

/** 内部字段行：neutral 标记该行是失败调用的 message 字段（不靠 label 字面量匹配）。 */
type InternalField = ToolField & { neutral?: boolean }

/** 字符串入参（SDK 解析失败的原始载荷）的说明文案（docs/622） */
const HIDDEN_INPUT_NOTE = "参数未能解析（技术细节已隐藏）"

/**
 * 字段值是否属于技术原文：只判字符串本身。
 * 数组交回 FieldValue 走条数/内联分支（方案 §2.3：数组仍显示条数），不做元素级净化。
 */
function isTechnicalFieldValue(value: unknown): boolean {
  return typeof value === "string" && isTechnicalMessage(value)
}

/** 字段值命中技术原文判定时替换为中性文案，并标记展开区需要隐藏说明。 */
function sanitizeFields(fields: InternalField[]): { fields: ToolField[]; hidden: boolean } {
  let hidden = false
  const sanitized = fields.map(({ label, value, neutral }) => {
    if (!isTechnicalFieldValue(value)) return { label, value }
    hidden = true
    return { label, value: neutral ? INTERNAL_FAILURE_SUMMARY : TECHNICAL_FIELD_PLACEHOLDER }
  })
  return { fields: sanitized, hidden }
}

/** 把工具返回整理成字段行：ToolOutcome → 结果 + 附加字段；数组 → 条数；对象 → 逐字段；技术原文不渲染（docs/622） */
export function toolOutputFields(output: unknown, failed = false): { fields: ToolField[]; hidden: boolean } {
  const isOutcome = !!output && typeof output === "object" && !Array.isArray(output) && "ok" in output
  let raw: InternalField[]
  if (isOutcome) {
    const rest = { ...(output as Record<string, unknown>) }
    delete rest.ok
    const message = rest.message
    delete rest.message
    // 失败调用的 message 字段用既有中性文案；其余字段一律用占位
    raw = [{ label: "结果", value: message, neutral: failed && (output as { ok?: unknown }).ok === false }]
    for (const [k, v] of Object.entries(rest)) raw.push({ label: k, value: v })
  } else if (Array.isArray(output)) {
    raw = [{ label: "返回", value: `${output.length} 条` }]
  } else if (output && typeof output === "object") {
    raw = Object.entries(output as Record<string, unknown>).map(([k, v]) => ({ label: k, value: v }))
  } else {
    raw = [{ label: "返回", value: output }]
  }
  return sanitizeFields(raw)
}

/** SDK 参数解析失败时 input 是原始字符串：不渲染原文，只说明未解析（docs/622）；其它非对象入参保持既有呈现。 */
export function toolInputFields(input: unknown): { fields: ToolField[]; hidden: boolean } {
  if (input == null) return { fields: [], hidden: false }
  if (typeof input === "object" && !Array.isArray(input)) return sanitizeFields(Object.entries(input).map(([label, value]) => ({ label, value })))
  if (typeof input === "string") return { fields: [{ label: "参数", value: HIDDEN_INPUT_NOTE }], hidden: true }
  return { fields: [{ label: "参数", value: input }], hidden: false }
}

/** zcode 风工具调用行：类别图标 + 等宽工具名 + 摘要 + 右侧三态；展开为字段化详情（原始 JSON 退为复制出口） */
export function ToolCallCard({ call, enterDelay }: { call: ToolCallView; enterDelay?: number }) {
  const [expanded, setExpanded] = useState(false)
  const [rawCopied, setRawCopied] = useState(false)
  const { ok, summary } =
    call.status === "unknown" ? { ok: false, summary: "结果待确认" } : call.status === "running"
      ? { ok: true, summary: "执行中" }
      : summarizeOutput(call.toolName, call.input, call.output)
  const failed = call.status === "error" || (call.status === "done" && !ok)
  // 失败一律中性呈现（docs/622）：不再用报错红，失败由右侧 ✕ 形状表达
  const Icon = TOOL_ICONS[call.toolName] ?? Wrench
  const inputFields = toolInputFields(call.input)
  const outputFields = call.status === "running" ? { fields: [] as ToolField[], hidden: false } : toolOutputFields(call.output, failed)
  const hiddenTechnical = inputFields.hidden || outputFields.hidden

  return (
    <div
      className="chat-enter"
      style={enterDelay ? { animationDelay: `${enterDelay}ms` } : undefined}
    >
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="group/tc flex w-full items-center gap-1.5 rounded-inner text-left font-mono text-[13.5px] text-muted-foreground select-none transition-colors hover:text-foreground"
      >
        <Icon className="size-3.5 shrink-0" />
        {call.status === "running" ? (
          <span className="min-w-0 flex-1">
            <span className="text-shimmer">{toolLabel(call.toolName)} · {summary}</span>
          </span>
        ) : (
          <>
            <span className="shrink-0">{toolLabel(call.toolName)}</span>
            <span
              className={cn(
                "min-w-0 flex-1",
                failed ? "line-clamp-2 text-muted-foreground" : "line-clamp-1 text-muted-foreground"
              )}
            >
              {summary}
            </span>
          </>
        )}
        {call.status === "running" ? (
          <Loader2 className="size-3.5 shrink-0 animate-spin text-muted-foreground" />
        ) : call.status === "unknown" ? (
          <CircleHelp className="size-3.5 shrink-0 text-muted-foreground" />
        ) : failed ? (
          <X className="size-3.5 shrink-0 text-muted-foreground" />
        ) : (
          <Check className="size-3.5 shrink-0 text-success" />
        )}
        {/* 展开指示在最右：折叠时仅悬停本行显示（命名组隔离），展开后变向下且常驻 */}
        {expanded ? (
          <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
        ) : (
          <ChevronRight className="size-3.5 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover/tc:opacity-100" />
        )}
      </button>
      {expanded && (
        <div className="surface-plain relative mt-0.5 mb-1 ml-6 rounded-inner border border-(--chat-line) bg-popover px-2.5 py-1.5">
          <button
            type="button"
            title="复制原始数据"
            aria-label="复制原始数据"
            onClick={async (e) => {
              e.stopPropagation()
              await navigator.clipboard.writeText(
                JSON.stringify({ input: call.input, output: call.output }, null, 2)
              )
              setRawCopied(true)
              setTimeout(() => setRawCopied(false), 1200)
            }}
            className="absolute top-1.5 right-1.5 flex size-5 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-hover-wash hover:text-foreground"
          >
            {rawCopied ? (
              <Check className="size-3 text-success" />
            ) : (
              <Copy className="size-3" />
            )}
          </button>
          {inputFields.fields.map(({ label, value }) => (
            <KV key={label} label={label} value={value} />
          ))}
          {outputFields.fields.map((f) => <KV key={f.label} label={f.label} value={f.value} />)}
          {hiddenTechnical && (
            <p className="mt-1 text-[11.5px] text-muted-foreground">技术细节已隐藏，可点右上角复制原始数据查看。</p>
          )}
        </div>
      )}
    </div>
  )
}
