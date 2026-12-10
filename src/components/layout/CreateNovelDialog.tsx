"use client"

/**
 * 创作向导（单页，替换旧两步向导）：定位条件（频道/篇幅/题材/四组标签）+ 四环节模板选卡
 * + 双击详情 + 确定拼贴。交互与视觉依据 docs/creation-wizard/02-ui-design.md 与
 * design/creation-wizard-preview.html；过滤/排序/联动/拼贴全部走 src/lib/creation-wizard 纯函数。
 *
 * 入口不创建小说——拼贴草稿与兜底书名经 requestNewConversation 挂起进会话，
 * 首条消息发送时才真正落库（ChatPanel 消费 pendingNovelTitle）；不自动发送。
 *
 * 样式令牌注意：--chat-line/--chat-surface 仅声明在 .chatpane 作用域（globals.css §3.12），
 * 本对话框是 portal 浮层，DialogContent 自带 chatpane 类补作用域，否则令牌解析失败回退 currentColor。
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode, type RefObject } from "react"
import { createPortal } from "react-dom"
import {
  Check,
  Globe,
  Lightbulb,
  ListTree,
  Plus,
  Users,
  X,
  type LucideIcon,
} from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { POSITION_TAG_LIMIT, positionFromFilters } from "@/lib/creation-wizard/position"
import { CUSTOM_TAG_LIMITS, addCustomTag, customTagError, customTagsFor, removeCustomTag, type CustomTagGroup } from "@/lib/creation-wizard/custom-tags"
import { applyCreationTags, useCreationTagsStore } from "@/stores/creation-tags"
import { composeWizardDraft } from "@/lib/creation-wizard/compose"
import { fallbackTitle } from "@/lib/creation-wizard/fallback-title"
import {
  WIZARD_CATEGORIES,
  genresForChannel,
  isTemplateVisible,
  onChannelChange,
  onGenreChange,
  pruneInvisiblePicks,
  stylesForChannel,
  visibleTemplates,
  type WizardFilters,
  type WizardPicks,
} from "@/lib/creation-wizard/filter"
import { WIZARD_ICON_MANIFEST } from "@/lib/creation-wizard/icon-manifest"
import {
  WIZARD_BACKGROUNDS,
  WIZARD_CHANNELS,
  WIZARD_FLOWS,
  WIZARD_LENGTHS,
  WIZARD_SUBGENRES,
  type WizardCategory,
  type WizardTagGroup,
  type WizardTemplate,
} from "@/lib/creation-wizard/taxonomy"
import { useWizardTemplates } from "@/lib/desktop/use-wizard-templates"
import { cn } from "@/lib/utils"
import { useChatStore } from "@/stores/chat"
import { freshWizardFilters, type WizardPreset } from "@/lib/creation-wizard/presets"
import { revokeWorkEntryTarget } from "@/lib/desktop/work-entry"

const CATEGORY_META: Record<WizardCategory, { name: string; icon: LucideIcon }> = {
  theme: { name: "主题", icon: Lightbulb },
  world: { name: "世界观", icon: Globe },
  character: { name: "角色", icon: Users },
  plot: { name: "剧情", icon: ListTree },
}


const BLANK_PICKS: WizardPicks = { theme: "blank", world: "blank", character: "blank", plot: "blank" }

/** docs/628：五类自定义标签的显示名 */
const CUSTOM_GROUP_LABELS: Record<CustomTagGroup, string> = { genre: "题材", sub: "题材子类", bg: "背景", style: "风格", flow: "情节" }

/** 详情层元数据 chip（与预览稿同序：频道/题材/篇幅/主角类型/标签；空数组项省略） */
function detailMeta(t: WizardTemplate): string[] {
  const meta: string[] = []
  if (t.channels.length) meta.push(`频道：${t.channels.join(" / ")}`)
  if (t.genres.length) meta.push(`题材：${t.genres.join(" / ")}`)
  if (t.lengths?.length) meta.push(`篇幅：${t.lengths.join(" / ")}`)
  if (t.archetype) meta.push(`主角类型：${t.archetype}`)
  if (t.tags.length) meta.push(`标签：${t.tags.join(" / ")}`)
  return meta
}

const BLANK_DETAIL_TEXT = "空白模板：此环节不预填内容，确定后由你在输入框自由书写，或由参谋通过提问帮你理清。"

function chipClass(selected: boolean) {
  return cn(
    "shrink-0 rounded-full border border-(--chat-line) px-3 py-[3px] text-[12.5px] leading-[1.6] text-muted-foreground transition-colors hover:bg-hover-wash hover:text-foreground",
    selected && "border-primary bg-selected-surface font-medium text-primary hover:bg-selected-surface hover:text-primary"
  )
}

function Chip({ label, selected, onClick }: { label: string; selected: boolean; onClick: () => void }) {
  return (
    <button type="button" aria-pressed={selected} onClick={onClick} className={chipClass(selected)}>
      {label}
    </button>
  )
}

/** docs/628：自定义标签。外观与内置标签完全一致，只多一个悬停时出现的删除按钮。 */
function CustomChip({ label, selected, onToggle, onRemove }: { label: string; selected: boolean; onToggle: () => void; onRemove: () => void }) {
  return (
    <span className="group relative inline-flex">
      <button type="button" aria-pressed={selected} onClick={onToggle} className={chipClass(selected)}>
        {label}
      </button>
      <button
        type="button"
        aria-label={`删除自定义标签「${label}」`}
        onClick={onRemove}
        className="absolute -top-[7px] -right-[6px] grid size-4 place-items-center rounded-full border border-(--chat-line-strong) bg-popover text-muted-foreground opacity-0 transition-opacity hover:border-primary hover:text-primary focus-visible:opacity-100 group-hover:opacity-100"
      >
        <X className="size-[9px]" strokeWidth={2.5} aria-hidden="true" />
      </button>
    </span>
  )
}

/** docs/628：行末的 [+] 按钮——与标签同形的胶囊、虚线边框、更暗一档的灰色、加号居中。 */
function AddTagButton({ label, onClick }: { label: string; onClick: (button: HTMLButtonElement) => void }) {
  return (
    <button
      type="button"
      aria-label={`添加自定义${label}`}
      title={`添加自定义${label}`}
      onClick={event => onClick(event.currentTarget)}
      className="inline-flex shrink-0 items-center justify-center rounded-full border border-dashed border-(--chat-line-strong) px-[18px] py-[3px] text-muted-foreground/60 transition-colors hover:border-primary hover:bg-hover-wash hover:text-primary"
    >
      <span className="flex h-5 items-center justify-center">
        <Plus className="size-[13px]" strokeWidth={1.6} aria-hidden="true" />
      </span>
    </button>
  )
}

/** docs/628：添加自定义标签的浮框（挂到对话框 popup 内，避免被筛选区滚动容器裁切）。 */
function TagPopup({
  title, max, value, error, style, popupRef, onChange, onSubmit, onCancel,
}: {
  title: string
  max: number
  value: string
  error: string
  style: { left: number; top: number }
  popupRef: (node: HTMLDivElement | null) => void
  onChange: (value: string) => void
  onSubmit: () => void
  onCancel: () => void
}) {
  return (
    <div
      ref={popupRef}
      role="dialog"
      aria-label={`添加自定义${title}`}
      style={style}
      className="absolute z-20 w-[252px] rounded-lg border border-border bg-popover p-3 shadow-lg"
    >
      <p className="mb-2 text-[13px] font-medium">添加自定义{title}</p>
      <input
        autoFocus
        value={value}
        maxLength={max + 10}
        placeholder={`${title}名称`}
        onChange={event => onChange(event.target.value)}
        onKeyDown={event => {
          if (event.key === "Enter") { event.preventDefault(); onSubmit() }
        }}
        className="w-full rounded-lg border border-input bg-transparent px-2.5 py-1.5 text-[13px] text-foreground outline-none focus:border-primary"
      />
      <div className="mt-1 flex min-h-[18px] items-start justify-between gap-2 text-[11.5px] text-muted-foreground">
        <span role="alert" className="text-destructive">{error}</span>
        <span>{value.trim().length}/{max}</span>
      </div>
      <div className="mt-2 flex justify-end gap-1.5">
        <Button variant="ghost" size="sm" onClick={onCancel}>取消</Button>
        <Button size="sm" onClick={onSubmit}>添加</Button>
      </div>
    </div>
  )
}

function FilterRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-start gap-2.5">
      <span className="w-[34px] shrink-0 pt-[5px] text-xs font-medium text-muted-foreground">{label}</span>
      <div className="flex min-w-0 flex-wrap gap-1.5">{children}</div>
    </div>
  )
}

function TemplateCard({
  template,
  cat,
  selected,
  onClick,
  onDoubleClick,
}: {
  /** null = 空白模板 */
  template: WizardTemplate | null
  cat: WizardCategory
  selected: boolean
  onClick: () => void
  onDoubleClick: () => void
}) {
  const isBlank = template === null
  const FallbackIcon = isBlank ? Plus : CATEGORY_META[cat].icon
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      onDoubleClick={onDoubleClick}
      className={cn(
        "relative flex min-h-[76px] items-start gap-2.5 rounded-card border border-(--chat-line) bg-chat-surface p-3 text-left shadow-1 transition-colors hover:border-primary/40 hover:bg-hover-wash",
        isBlank && "border-dashed bg-transparent shadow-none",
        selected && "border-primary ring-1 ring-primary"
      )}
    >
      {selected && (
        <span className="absolute top-2 right-2 grid size-[17px] place-items-center rounded-full bg-primary text-primary-foreground">
          <Check className="size-[11px]" strokeWidth={3} />
        </span>
      )}
      <span
        className={cn(
          "grid size-10 shrink-0 place-items-center overflow-hidden rounded-lg bg-selected-surface text-primary",
          isBlank && "border border-dashed border-(--chat-line-strong) bg-transparent text-muted-foreground"
        )}
      >
        {!isBlank && WIZARD_ICON_MANIFEST.has(template.id) ? (
          // eslint-disable-next-line @next/next/no-img-element -- 出图脚本生成的本地静态 webp，固定 40px 缩略图
          <img src={`/wizard-icons/${template.id}.webp`} alt="" className="size-full object-cover" />
        ) : (
          <FallbackIcon className="size-[19px]" />
        )}
      </span>
      <span className="min-w-0">
        <span className="block text-[13px] font-medium">{isBlank ? "空白模板" : template.title}</span>
        <span className="mt-0.5 line-clamp-2 block text-[11.5px] leading-snug text-muted-foreground">
          {isBlank ? "从空白开始，此环节不使用预制内容。" : template.summary}
        </span>
      </span>
    </button>
  )
}

export function CreateNovelDialog({
  open,
  onOpenChange,
  novels,
  initialPreset,
  draftFocusRef,
  entry,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  novels: { id: string; title: string }[]
  initialPreset?: WizardPreset
  /** Only the chat welcome supplies this; cancel keeps the original trigger focus behavior. */
  draftFocusRef?: RefObject<HTMLElement | null>
  /** docs/625: the 创建作品 dialog already chose the title and an empty folder (opaque token). */
  /** docs/627: deferredTitle = 暂不起名; title is then the placeholder and stays out of the prompt. */
  entry?: { title: string; target: string; deferredTitle?: boolean } | null
}) {
  const { templates, loading: templatesLoading, error: templatesError, reload: reloadTemplates } = useWizardTemplates(open)
  const templateById = useMemo(() => new Map(templates.map(template => [template.id, template])), [templates])
  const custom = useCreationTagsStore(state => state.custom)
  const [rawFilters, setFilters] = useState<WizardFilters>(() => freshWizardFilters(initialPreset, custom))
  /** docs/628：筛选始终带上 store 里的自定义标签；自定义值只用于判定「不参与筛选」，不改变其余语义 */
  const filters = useMemo(() => ({ ...rawFilters, custom }), [rawFilters, custom])
  const [tagError, setTagError] = useState("")
  const [tagPopup, setTagPopup] = useState<{ group: CustomTagGroup; genre?: string; anchor: HTMLButtonElement } | null>(null)
  const [popupValue, setPopupValue] = useState("")
  const [popupError, setPopupError] = useState("")
  const [popupHost, setPopupHost] = useState<HTMLElement | null>(null)
  const [popupStyle, setPopupStyle] = useState<{ left: number; top: number } | null>(null)
  const [popupTick, setPopupTick] = useState(0)
  const tagPopupRef = useRef<typeof tagPopup>(null)
  useEffect(() => { tagPopupRef.current = tagPopup }, [tagPopup])
  const latestFiltersRef = useRef(filters)
  useEffect(() => { latestFiltersRef.current = filters }, [filters])
  const filtersRef = useRef<HTMLDivElement | null>(null)
  const popupRef = useRef<HTMLDivElement | null>(null)
  const [cat, setCat] = useState<WizardCategory>("theme")
  const [picks, setPicks] = useState<WizardPicks>(() => ({ ...BLANK_PICKS }))
  const [detail, setDetail] = useState<WizardTemplate | "blank" | null>(null)
  const [confirmReplace, setConfirmReplace] = useState(false)
  const gridRef = useRef<HTMLDivElement>(null)
  const wasOpen = useRef(false)
  const lastEntry = useRef<{ title: string; target: string } | null>(null)
  const prepared = useRef(false)
  // Initialize before paint, only on an actual opening; ordinary rerenders never override author edits.
  useLayoutEffect(() => {
    // docs/625 R1-4: a wizard closed without 确定 abandons the dialog's folder; so does a newer folder replacing it.
    if (!open && wasOpen.current && !prepared.current && entry) revokeWorkEntryTarget(entry.target)
    if (lastEntry.current && lastEntry.current !== entry && !prepared.current) revokeWorkEntryTarget(lastEntry.current.target)
    lastEntry.current = entry ?? null
    if (open && !wasOpen.current) {
      prepared.current = false
      setFilters(freshWizardFilters(initialPreset, useCreationTagsStore.getState().custom))
      setTagError(""); setCat("theme"); setPicks({...BLANK_PICKS}); setDetail(null); setConfirmReplace(false); setTagPopup(null)
    }
    wasOpen.current = open
  }, [open, initialPreset, entry])

  const genres = useMemo(() => genresForChannel(filters.channel), [filters.channel])
  const styles = useMemo(() => stylesForChannel(filters.channel), [filters.channel])
  const visible = useMemo(() => visibleTemplates(cat, filters, templates), [cat, filters, templates])
  /** 边栏四项计数：一次遍历同时算出（与当前环节列表同一过滤口径） */
  const counts = useMemo(() => {
    const c: Record<WizardCategory, number> = { theme: 0, world: 0, character: 0, plot: 0 }
    for (const t of templates) if (isTemplateVisible(t, filters)) c[t.cat] += 1
    return c
  }, [filters, templates])

  // 过滤条件/环节变化后卡片网格滚动回顶
  useEffect(() => {
    if (gridRef.current) gridRef.current.scrollTop = 0
  }, [filters, cat])

  // 本地模板库可在管理窗口被停用、删除或编辑；仍沿用原过滤裁剪规则。
  useEffect(() => {
    if (!open || templatesLoading || templatesError) return
    setPicks(previous => {
      const next = pruneInvisiblePicks(previous, filters, templates)
      return WIZARD_CATEGORIES.every(category => next[category] === previous[category]) ? previous : next
    })
    setDetail(previous => {
      if (previous === null || previous === "blank") return previous
      const current = templateById.get(previous.id)
      return current && current.cat === previous.cat && isTemplateVisible(current, filters) ? current : null
    })
    setConfirmReplace(false)
  }, [open, templatesLoading, templatesError, templates, templateById, filters])

  /** 条件变更统一入口：联动裁剪已选不可见模板；任何条件/选卡变化都复位覆盖确认态 */
  const updateFilters = (next: WizardFilters) => {
    if (next === filters) return
    setTagError("")
    setFilters(next)
    setPicks((p) => pruneInvisiblePicks(p, next, templates))
    setConfirmReplace(false)
  }

  const toggleTag = (group: WizardTagGroup, tag: string) => {
    const sel = new Set(filters.tags[group])
    if (sel.has(tag)) sel.delete(tag)
    else {
      if (positionFromFilters(filters).tags.length >= POSITION_TAG_LIMIT) { setTagError(`最多选择 ${POSITION_TAG_LIMIT} 个标签`); return }
      sel.add(tag)
    }
    updateFilters({ ...filters, tags: { ...filters.tags, [group]: sel } })
  }

  /** docs/628：重名校验用内置词表。题材与风格取全频道并集，避免切频道后同一行出现同名胶囊 */
  const builtinsForGroup = (group: CustomTagGroup, genre?: string): readonly string[] => {
    if (group === "genre") return ["全部", ...genresForChannel("不限")]
    if (group === "sub") return genre ? (WIZARD_SUBGENRES[genre] ?? []) : []
    if (group === "bg") return WIZARD_BACKGROUNDS
    if (group === "style") return stylesForChannel("不限")
    return WIZARD_FLOWS
  }

  const openTagPopup = (group: CustomTagGroup, anchor: HTMLButtonElement, genre?: string) => {
    // 宿主在点击时解析：对话框 popup 可能晚于首帧挂载，effect 里取到的 ref 可能还是 null
    setPopupHost((filtersRef.current?.closest('[data-slot="dialog-content"]') as HTMLElement | null) ?? (document.querySelector('[data-slot="dialog-content"]') as HTMLElement | null))
    setTagPopup({ group, genre, anchor })
    setPopupValue("")
    setPopupError("")
  }

  /** 添加自定义标签：先落盘，成功后自动选中；失败时浮框内提示且不选中 */
  const submitTagPopup = async () => {
    const popup = tagPopupRef.current
    if (!popup) return
    const name = popupValue.trim()
    const error = customTagError({ group: popup.group, name, custom, builtins: builtinsForGroup(popup.group, popup.genre), genre: popup.genre })
    if (error) { setPopupError(error); return }
    if (popup.group !== "genre" && positionFromFilters(filters).tags.length >= POSITION_TAG_LIMIT) { setPopupError(`最多选择 ${POSITION_TAG_LIMIT} 个标签`); return }
    try {
      await applyCreationTags(current => addCustomTag(current, popup.group, name, popup.genre, builtinsForGroup(popup.group, popup.genre)))
    } catch (cause) {
      setPopupError(cause instanceof Error ? cause.message : "自定义标签保存失败")
      return
    }
    // 落盘期间用户可能改了筛选：用最新筛选 + store 里已确认的自定义标签重建，避免旧闭包覆盖
    const base = { ...latestFiltersRef.current, custom: useCreationTagsStore.getState().custom }
    if (popup.group === "genre") updateFilters(onGenreChange(base, name))
    else updateFilters({ ...base, tags: { ...base.tags, [popup.group]: new Set([...base.tags[popup.group], name]) } })
    setTagPopup(null)
  }

  /** 删除自定义标签；删除当前选中的自定义题材时复位题材并清空已选子类 */
  const removeCustom = async (group: CustomTagGroup, name: string, genre?: string) => {
    try {
      await applyCreationTags(current => removeCustomTag(current, group, name, genre))
    } catch (cause) {
      setTagError(cause instanceof Error ? cause.message : "自定义标签保存失败")
      return
    }
    const base = { ...latestFiltersRef.current, custom: useCreationTagsStore.getState().custom }
    if (group === "genre") {
      if (base.genre === name) updateFilters({ ...base, genre: "全部", tags: { ...base.tags, sub: new Set<string>() } })
      return
    }
    const selected = new Set(base.tags[group])
    if (selected.delete(name)) updateFilters({ ...base, tags: { ...base.tags, [group]: selected } })
  }

  // docs/628：浮框挂到对话框 popup 内——筛选区是滚动容器，直接放进去会被裁切
  useEffect(() => {
    if (!open) return
    setPopupHost((filtersRef.current?.closest('[data-slot="dialog-content"]') as HTMLElement | null) ?? null)
  }, [open])

  useLayoutEffect(() => {
    if (!tagPopup || !popupHost || !popupRef.current) return
    const host = popupHost.getBoundingClientRect()
    const anchor = tagPopup.anchor.getBoundingClientRect()
    const pop = popupRef.current.getBoundingClientRect()
    const below = anchor.bottom - host.top + 8
    const top = below + pop.height > host.height - 8 ? Math.max(8, anchor.top - host.top - pop.height - 8) : below
    const left = Math.min(Math.max(8, anchor.left - host.left), Math.max(8, host.width - pop.width - 8))
    setPopupStyle({ left, top })
  }, [tagPopup, popupHost, popupValue, popupError, popupTick])

  useEffect(() => {
    if (!tagPopup) return
    const bump = () => setPopupTick(tick => tick + 1)
    const scroller = filtersRef.current
    window.addEventListener("resize", bump)
    scroller?.addEventListener("scroll", bump)
    return () => { window.removeEventListener("resize", bump); scroller?.removeEventListener("scroll", bump) }
  }, [tagPopup])

  useEffect(() => {
    if (!tagPopup) return
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null
      if (!target || popupRef.current?.contains(target) || tagPopup.anchor.contains(target)) return
      setTagPopup(null)
    }
    document.addEventListener("pointerdown", onPointerDown, true)
    return () => document.removeEventListener("pointerdown", onPointerDown, true)
  }, [tagPopup])

  const pickTemplate = (id: string) => {
    setPicks((p) => (p[cat] === id ? p : { ...p, [cat]: id }))
    setConfirmReplace(false)
  }

  /** 单击选中/再点取消（回空白；空白卡本身再点无变化） */
  const handleCardClick = (id: string) => {
    pickTemplate(picks[cat] === id && id !== "blank" ? "blank" : id)
  }

  /** 双击恒为选中态并开详情：双击前两次 click 的终态可能被「再点取消」翻回空白，这里覆盖回选中 */
  const handleCardDoubleClick = (t: WizardTemplate | "blank") => {
    pickTemplate(t === "blank" ? "blank" : t.id)
    setDetail(t)
  }

  const handleUseDetail = () => {
    if (detail === null) return
    if (detail === "blank") pickTemplate("blank")
    else {
      const current = templateById.get(detail.id)
      if (current && current.cat === cat && isTemplateVisible(current, filters)) pickTemplate(current.id)
    }
    setDetail(null)
  }

  const pickedName = (c: WizardCategory) => {
    const id = picks[c]
    return id === "blank" ? "空白" : `《${templateById.get(id)?.title ?? "?"}》`
  }

  const reset = () => {
    setTagError("")
    setFilters(freshWizardFilters(undefined, useCreationTagsStore.getState().custom))
    setCat("theme")
    setPicks({ ...BLANK_PICKS })
    setDetail(null)
    setConfirmReplace(false)
    setTagPopup(null)
  }

  const closeWizard = () => {
    reset()
    onOpenChange(false)
  }

  // Esc 分层（技术设计 §5.3 修订 B-1）：Base UI 的 Esc 关闭走 document 监听，容器 onKeyDown 拦不住；
  // 详情层打开时用官方取消机制拦下本次关闭，只关详情层。
  const handleDialogOpenChange: NonNullable<ComponentProps<typeof Dialog>["onOpenChange"]> = (next, details) => {
    const popup = tagPopupRef.current
    if (!next && (details.reason === "escape-key" || details.reason === "outside-press") && (detail || popup)) {
      details.cancel()
      if (popup) setTagPopup(null)
      else setDetail(null)
      return
    }
    if (!next) reset()
    onOpenChange(next)
  }

  /** 确定：草稿非空时先经两步确认（任意 filters/picks 变化自动复位）；不自动发送 */
  const handleConfirm = () => {
    if (templatesLoading || templatesError) return
    const resolved: Record<WizardCategory, WizardTemplate | null> = { theme: null, world: null, character: null, plot: null }
    for (const c of WIZARD_CATEGORIES) {
      resolved[c] = picks[c] === "blank" ? null : (templateById.get(picks[c]) ?? null)
    }
    const draft = composeWizardDraft(filters, resolved, entry?.deferredTitle ? undefined : entry?.title)
    if (useChatStore.getState().draft.trim() && !confirmReplace) {
      setConfirmReplace(true)
      return
    }
    useChatStore.getState().requestNewConversation({
      novelId: null,
      draft,
      pendingNovelTitle: entry?.title ?? fallbackTitle(novels),
      pendingNovelPosition: positionFromFilters(filters),
      ...(entry ? { pendingNovelTarget: entry.target } : {}),
    })
    prepared.current = true
    closeWizard()
  }

  const detailTemplate = detail === "blank" ? null : detail

  return (
    <Dialog open={open} onOpenChange={handleDialogOpenChange}>
      <DialogContent finalFocus={draftFocusRef ? () => prepared.current ? draftFocusRef.current : true : undefined} className="chatpane flex h-[min(880px,92dvh)] flex-col gap-0 overflow-hidden p-0 sm:max-w-[1280px]">
        <DialogHeader className="shrink-0 px-[22px] pt-[18px] pb-3 pr-12">
          <DialogTitle className="text-[17px] font-semibold">创作向导</DialogTitle>
          <DialogDescription className="text-[12.5px]">
            先定位作品方向，再为每个环节挑一个起手模板；确定后拼进输入框，由你修改后再发送。
          </DialogDescription>
        </DialogHeader>

        {/* 定位条件区：频道/篇幅/题材/子类(仅选中具体题材时出现)/背景/风格/情节，超高独立滚动 */}
        <div ref={filtersRef} data-testid="wizard-filters" className="flex max-h-[45%] shrink-0 flex-col gap-2 overflow-y-auto border-b border-border px-[22px] pb-3">
          {tagError && <p role="alert" className="text-xs text-destructive">{tagError}</p>}
          <FilterRow label="频道">
            {["不限", ...WIZARD_CHANNELS].map((x) => (
              <Chip key={x} label={x} selected={filters.channel === x} onClick={() => updateFilters(onChannelChange(filters, x))} />
            ))}
          </FilterRow>
          <FilterRow label="篇幅">
            {["不限", ...WIZARD_LENGTHS].map((x) => (
              <Chip
                key={x}
                label={x}
                selected={filters.length === x}
                onClick={() => {
                  if (filters.length !== x) updateFilters({ ...filters, length: x })
                }}
              />
            ))}
          </FilterRow>
          <FilterRow label="题材">
            {["全部", ...genres].map((x) => (
              <Chip key={x} label={x} selected={filters.genre === x} onClick={() => updateFilters(onGenreChange(filters, x))} />
            ))}
            {customTagsFor(custom, "genre").map((x) => (
              <CustomChip key={x} label={x} selected={filters.genre === x} onToggle={() => updateFilters(onGenreChange(filters, x))} onRemove={() => void removeCustom("genre", x)} />
            ))}
            <AddTagButton label="题材" onClick={button => openTagPopup("genre", button)} />
          </FilterRow>
          {filters.genre !== "全部" && (
            <FilterRow label="子类">
              {(WIZARD_SUBGENRES[filters.genre] ?? []).map((x) => (
                <Chip key={x} label={x} selected={filters.tags.sub.has(x)} onClick={() => toggleTag("sub", x)} />
              ))}
              {customTagsFor(custom, "sub", filters.genre).map((x) => (
                <CustomChip key={x} label={x} selected={filters.tags.sub.has(x)} onToggle={() => toggleTag("sub", x)} onRemove={() => void removeCustom("sub", x, filters.genre)} />
              ))}
              <AddTagButton label="题材子类" onClick={button => openTagPopup("sub", button, filters.genre)} />
            </FilterRow>
          )}
          <FilterRow label="背景">
            {WIZARD_BACKGROUNDS.map((x) => (
              <Chip key={x} label={x} selected={filters.tags.bg.has(x)} onClick={() => toggleTag("bg", x)} />
            ))}
            {customTagsFor(custom, "bg").map((x) => (
              <CustomChip key={x} label={x} selected={filters.tags.bg.has(x)} onToggle={() => toggleTag("bg", x)} onRemove={() => void removeCustom("bg", x)} />
            ))}
            <AddTagButton label="背景" onClick={button => openTagPopup("bg", button)} />
          </FilterRow>
          <FilterRow label="风格">
            {styles.map((x) => (
              <Chip key={x} label={x} selected={filters.tags.style.has(x)} onClick={() => toggleTag("style", x)} />
            ))}
            {customTagsFor(custom, "style").map((x) => (
              <CustomChip key={x} label={x} selected={filters.tags.style.has(x)} onToggle={() => toggleTag("style", x)} onRemove={() => void removeCustom("style", x)} />
            ))}
            <AddTagButton label="风格" onClick={button => openTagPopup("style", button)} />
          </FilterRow>
          <FilterRow label="情节">
            {WIZARD_FLOWS.map((x) => (
              <Chip key={x} label={x} selected={filters.tags.flow.has(x)} onClick={() => toggleTag("flow", x)} />
            ))}
            {customTagsFor(custom, "flow").map((x) => (
              <CustomChip key={x} label={x} selected={filters.tags.flow.has(x)} onToggle={() => toggleTag("flow", x)} onRemove={() => void removeCustom("flow", x)} />
            ))}
            <AddTagButton label="情节" onClick={button => openTagPopup("flow", button)} />
          </FilterRow>
        </div>

        {templatesError ? <div role="alert" className="flex items-center justify-between gap-2 px-[22px] py-2 text-sm text-destructive"><span>{templatesError.message}</span><Button variant="outline" size="sm" onClick={() => void reloadTemplates()}>重新加载模板</Button></div> : templatesLoading ? <p role="status" className="px-[22px] py-2 text-sm text-muted-foreground">正在读取本地模板…</p> : null}
        {/* 主体：左环节边栏（<760px 收窄纯图标列，圆点保留、计数隐藏）+ 右模板网格（独立滚动） */}
        <div className="flex min-h-0 flex-1">
          <nav className="flex w-[138px] shrink-0 flex-col gap-1 border-r border-border px-2.5 py-3.5 max-[760px]:w-16 max-[760px]:px-2">
            {WIZARD_CATEGORIES.map((c) => {
              const meta = CATEGORY_META[c]
              const active = c === cat
              return (
                <button
                  key={c}
                  type="button"
                  aria-current={active || undefined}
                  onClick={() => setCat(c)}
                  className={cn(
                    "flex items-center gap-2 rounded-lg px-3 py-2 text-[13.5px] whitespace-nowrap text-foreground transition-colors hover:bg-hover-wash",
                    active && "bg-selected-surface font-medium text-primary"
                  )}
                >
                  <meta.icon className="size-[15px] shrink-0" />
                  <span className="max-[760px]:hidden">{meta.name}</span>
                  <span className="ml-auto text-[11px] font-normal text-muted-foreground max-[760px]:hidden">{counts[c]}</span>
                  {picks[c] !== "blank" && <span className="size-1.5 shrink-0 rounded-full bg-primary" />}
                </button>
              )
            })}
          </nav>
          <div
            ref={gridRef}
            data-testid="wizard-templates"
            className="grid min-w-0 flex-1 content-start grid-cols-[repeat(auto-fill,minmax(218px,1fr))] gap-2.5 overflow-y-auto px-[18px] py-4"
          >
            <TemplateCard
              template={null}
              cat={cat}
              selected={picks[cat] === "blank"}
              onClick={() => handleCardClick("blank")}
              onDoubleClick={() => handleCardDoubleClick("blank")}
            />
            {visible.length === 0 && (
              <div className="col-span-full px-0.5 py-1.5 text-[12.5px] text-muted-foreground">
                当前条件下暂无预制模板，可从空白开始或放宽条件。
              </div>
            )}
            {visible.map((t) => (
              <TemplateCard
                key={t.id}
                template={t}
                cat={cat}
                selected={picks[cat] === t.id}
                onClick={() => handleCardClick(t.id)}
                onDoubleClick={() => handleCardDoubleClick(t)}
              />
            ))}
          </div>
        </div>

        {/* 底部：已选摘要 + 取消/确定（草稿非空时确定进入覆盖确认态） */}
        <div className="flex shrink-0 items-center gap-3.5 border-t border-border px-[22px] py-3">
          <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
            已选：
            {WIZARD_CATEGORIES.map((c, i) => (
              <span key={c}>
                {i > 0 && " · "}
                {CATEGORY_META[c].name}{" "}
                <b className="font-medium text-foreground">{pickedName(c)}</b>
              </span>
            ))}
          </span>
          <div className="flex shrink-0 items-center gap-2">
            {confirmReplace ? (
              <>
                <span className="text-xs text-muted-foreground">将替换输入框已有内容，确认？</span>
                <Button variant="outline" onClick={() => setConfirmReplace(false)}>
                  返回
                </Button>
                <Button disabled={templatesLoading || !!templatesError} onClick={handleConfirm}>仍要替换</Button>
              </>
            ) : (
              <>
                <Button variant="outline" onClick={closeWizard}>
                  取消
                </Button>
                <Button disabled={templatesLoading || !!templatesError} onClick={handleConfirm}>确定</Button>
              </>
            )}
          </div>
        </div>

        {/* 详情层：对话框内第二层覆盖；点背板只关详情、不关向导（Esc 分层见 onOpenChange） */}
        {detail !== null && (
          <div
            className="desktop-dialog-overlay absolute inset-0 z-10 grid place-items-center p-10 max-[760px]:p-5"
            onClick={() => setDetail(null)}
          >
            <div
              className="desktop-dialog-surface flex max-h-full w-[min(600px,100%)] flex-col rounded-xl border border-border bg-popover"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start gap-3 px-5 pt-[18px] pb-2.5">
                <div>
                  <h2 className="text-[15.5px] font-semibold">{detailTemplate?.title ?? "空白模板"}</h2>
                  <div className="mt-0.5 text-xs text-muted-foreground">
                    {CATEGORY_META[cat].name} · {detailTemplate ? "预制模板" : "空白模板"}
                  </div>
                </div>
                <button
                  type="button"
                  aria-label="关闭详情"
                  onClick={() => setDetail(null)}
                  className="ml-auto flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-hover-wash hover:text-foreground"
                >
                  <X className="size-4" />
                </button>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-3.5">
                {detailTemplate && (
                  <div className="mb-2.5 flex flex-wrap gap-1.5">
                    {detailMeta(detailTemplate).map((m) => (
                      <span
                        key={m}
                        className="rounded-full border border-(--chat-line) px-3 py-[3px] text-[12.5px] leading-[1.6] text-muted-foreground"
                      >
                        {m}
                      </span>
                    ))}
                  </div>
                )}
                <div data-text-preview={detailTemplate ? true : undefined} className="rounded-lg border border-(--chat-line) bg-chat-surface p-4 text-[13px] leading-[1.8] whitespace-pre-wrap">
                  {detailTemplate ? detailTemplate.prompt : BLANK_DETAIL_TEXT}
                </div>
              </div>
              <div className="flex justify-end gap-2 border-t border-border px-5 py-3">
                <Button variant="outline" onClick={() => setDetail(null)}>
                  返回
                </Button>
                <Button onClick={handleUseDetail}>使用此模板</Button>
              </div>
            </div>
          </div>
        )}
        {/* docs/628：添加自定义标签浮框，portal 到 popup 内以免被筛选区裁切 */}
        {tagPopup && popupHost && createPortal(
          <TagPopup
            title={CUSTOM_GROUP_LABELS[tagPopup.group]}
            max={tagPopup.group === "genre" ? CUSTOM_TAG_LIMITS.genre : CUSTOM_TAG_LIMITS.tag}
            value={popupValue}
            error={popupError}
            style={popupStyle ?? { left: 8, top: 8 }}
            popupRef={node => { popupRef.current = node }}
            onChange={value => { setPopupValue(value); setPopupError("") }}
            onSubmit={() => void submitTagPopup()}
            onCancel={() => setTagPopup(null)}
          />,
          popupHost
        )}
      </DialogContent>
    </Dialog>
  )
}
