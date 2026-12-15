"use client"

/**
 * 物品等级选择器（item-card-redesign §5.4）：气泡盒展示已选等级引用（金色 Badge + × 移除；
 * 失效项虚线置灰、仅可移除），尾部「＋ 选择等级」弹 Popover 按体系分组选择。
 * 数据来自本书 type=LEVEL_SYSTEM 设定（isItemLevelSystem 过滤 scope 含物品的体系）；
 * 单途径体系等级（含子等级，按树序扁平）平铺直选；多途径体系先途径导航、再进二级视图选等级。
 * 变更即 onChange(normalizeItemLevels(next))，保存由调用方（saveNow）触发。
 * 浮层用 @base-ui/react/popover（项目浮层基元，与 dropdown-menu 同源；仓库无 ui/popover 封装）。
 */
import { Fragment, useLayoutEffect, useState } from "react"
import { Popover } from "@base-ui/react/popover"
import { useQueries, useQuery } from "@tanstack/react-query"
import { ChevronRight, Plus, X } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { MenuEmpty, MenuItem, MenuLabel, MenuSeparator } from "@/components/ui/menu-surface"
import type { SettingType } from "@/generated/prisma/enums"
import { cn } from "@/lib/utils"
import { useContentDrawerPopup } from "@/lib/desktop/content-drawer-context"

import { apiGet } from "./api"
import {
  findItemLevelRef,
  isItemLevelSystem,
  itemLevelLabel,
  normalizeItemLevels,
  type ItemLevelRef,
  type ItemLevelSystem,
} from "./item-levels"
import { levelDisplayName, pathwayDisplayName } from "./level-card-parts"
import {
  LEVEL_FORM_LABELS,
  normalizeContent,
  type LevelNode,
  type LevelSystemContent,
  type LevelPathway,
} from "./setting-content"

/** 等级引用数量上限（与 item-schema levels max 一致；达到后新增静默忽略，同 BubbleInput 口径） */
const ITEM_LEVELS_MAX = 10

interface LevelSettingRecord {
  id: string
  type: SettingType
  name: string
  content: unknown
}

/** 等级树按树序扁平化（depth 供子等级缩进；空名节点不可引用，渲染时过滤） */
function flattenLevels(
  levels: LevelNode[],
  depth = 0,
  out: { node: LevelNode; depth: number }[] = []
) {
  for (const node of levels) {
    out.push({ node, depth })
    flattenLevels(node.children, depth + 1, out)
  }
  return out
}

function sameRef(a: ItemLevelRef, b: ItemLevelRef) {
  return a.settingId === b.settingId && a.pathway === b.pathway && a.level === b.level
}

export function ItemLevelPicker({
  novelId,
  value,
  onChange,
}: {
  novelId: string
  value: ItemLevelRef[]
  onChange: (next: ItemLevelRef[]) => void
}) {
  const [open, setOpen] = useState(false)
  /** 多途径体系的二级导航：当前查看的途径（null=体系分组视图），关闭弹层时复位 */
  const [nav, setNav] = useState<{ settingId: string; pathway: string } | null>(null)
  const popup = useContentDrawerPopup<Popover.Root.ChangeEventDetails>({ open, onOpenChange: nextOpen => { setOpen(nextOpen); if (!nextOpen) setNav(null) } })
  useLayoutEffect(() => { if (popup.paused) { setOpen(false); setNav(null) } }, [popup.paused])

  // 小说级等级体系（type 服务端过滤）
  const { data, isLoading, isError } = useQuery({
    queryKey: ["settings", novelId, "LEVEL_SYSTEM"],
    queryFn: () =>
      apiGet<{ settings: LevelSettingRecord[] }>(
        `/api/novels/${novelId}/settings?type=LEVEL_SYSTEM`,
        "加载等级体系失败"
      ),
  })

  // 世界级等级体系：等级体系是世界级设定（挂世界），按世界逐个拉取；
  // key 与实体索引/世界面板共享（["settings", "world", id]），命中缓存零额外请求
  const { data: worldsData } = useQuery({
    queryKey: ["worlds", novelId],
    queryFn: () =>
      apiGet<{ worlds: { id: string }[] }>(`/api/novels/${novelId}/worlds`, "加载世界失败"),
  })
  const worldIds = (worldsData?.worlds ?? []).map((w) => w.id)
  const worldSettings = useQueries({
    queries: worldIds.map((id) => ({
      queryKey: ["settings", "world", id],
      queryFn: () =>
        apiGet<{ settings: LevelSettingRecord[] }>(
          `/api/novels/${novelId}/settings?worldId=${id}`,
          "加载设定失败"
        ),
    })),
  })

  const allSettings = [
    ...(data?.settings ?? []),
    ...worldSettings.flatMap((r) => r.data?.settings ?? []),
  ]
  const systems: ItemLevelSystem[] = [
    ...new Map(allSettings.map((s) => [s.id, s])).values(),
  ]
    .filter((s) => s.type === "LEVEL_SYSTEM")
    .filter(isItemLevelSystem)
    .map((s) => ({
      settingId: s.id,
      name: s.name,
      content: normalizeContent("LEVEL_SYSTEM", s.content) as LevelSystemContent,
    }))

  const emit = (next: ItemLevelRef[]) => onChange(normalizeItemLevels(next))

  const removeRef = (ref: ItemLevelRef) => emit(value.filter((v) => !sameRef(v, ref)))

  /** 点等级：已选（settingId+pathway+level 相同）再点取消；未选添加。二级视图选定后回到分组视图 */
  const toggleLevel = (ref: ItemLevelRef, fromPathwayView: boolean) => {
    if (value.some((v) => sameRef(v, ref))) {
      removeRef(ref)
      return
    }
    if (value.length >= ITEM_LEVELS_MAX) return
    emit([...value, ref])
    if (fromPathwayView) setNav(null)
  }

  /** 一组等级选项：统一菜单列表项，多选切换、子等级按深度缩进 */
  const renderLevelOptions = (
    system: ItemLevelSystem,
    pathway: string | null,
    flat: { node: LevelNode; depth: number }[],
    fromPathwayView: boolean
  ) => {
    const options = flat.filter(({ node }) => node.name.trim())
    if (options.length === 0) {
      return <MenuEmpty>暂无等级</MenuEmpty>
    }
    return (
      <>
        {options.map(({ node, depth }) => {
          const ref: ItemLevelRef = { settingId: system.settingId, pathway, level: node.name }
          const selected = value.some((v) => sameRef(v, ref))
          return (
            <MenuItem
              key={`${depth}:${node.name}`}
              selected={selected}
              closeOnSelect={false}
              style={depth > 0 ? { paddingLeft: 6 + depth * 12 } : undefined}
              onSelect={() => toggleLevel(ref, fromPathwayView)}
            >
              {levelDisplayName(node)}
            </MenuItem>
          )
        })}
      </>
    )
  }

  const navSystem = nav ? systems.find((s) => s.settingId === nav.settingId) : undefined
  const navPathway: LevelPathway | undefined =
    nav && navSystem?.content.form === "MULTI_PATHWAY"
      ? navSystem.content.pathways.find((p) => p.name === nav.pathway)
      : undefined

  /** 体系分组视图：单途径平铺等级；多途径先列途径（仅导航） */
  const groupsView = (
    <>
      {systems.map((system, i) => (
        <Fragment key={system.settingId}>
          {i > 0 && <MenuSeparator />}
          <MenuLabel className="flex items-baseline justify-between gap-2">
            <span>{system.name.trim() || "未命名体系"}</span>
            <span>{LEVEL_FORM_LABELS[system.content.form]}</span>
          </MenuLabel>
          {system.content.form === "MULTI_PATHWAY" ? (
            <>
              {system.content.pathways.filter((p) => p.name.trim()).length > 0 ? (
                system.content.pathways
                  .filter((p) => p.name.trim())
                  .map((pathway) => (
                    <button
                      key={pathway.name}
                      type="button"
                      onClick={() => setNav({ settingId: system.settingId, pathway: pathway.name })}
                      className="ui-menu-item w-full text-left"
                    >
                      <span className="ui-menu-text">{pathwayDisplayName(pathway)}</span>
                      <ChevronRight aria-hidden="true" className="ui-menu-sub-arrow" />
                    </button>
                  ))
              ) : (
                <MenuEmpty>暂无途径</MenuEmpty>
              )}
              <p className="ui-menu-label">途径仅作导航，不可直接选定</p>
            </>
          ) : (
            renderLevelOptions(system, null, flattenLevels(system.content.levels), false)
          )}
        </Fragment>
      ))}
    </>
  )

  return (
    <div className="flex min-h-9 flex-wrap items-center gap-1.5 rounded-lg border border-input px-2.5 py-1.5">
      {value.map((ref) => {
        const label = itemLevelLabel(ref)
        const invalid = findItemLevelRef(systems, ref).status === "invalid"
        return (
          <Badge
            key={`${ref.settingId} ${ref.pathway ?? ""} ${ref.level}`}
            variant="secondary"
            title={invalid ? "等级引用已失效，仅可移除" : undefined}
            className={cn(
              "gap-1",
              invalid
                ? "border-dashed border-muted-foreground/50 bg-transparent text-muted-foreground"
                : "border-gold/50 bg-gold/10 text-gold"
            )}
          >
            <span className="truncate">{label}</span>
            <button
              type="button"
              aria-label={`移除等级 ${label}`}
              onClick={() => removeRef(ref)}
              className={cn(
                invalid
                  ? "text-muted-foreground hover:text-foreground"
                  : "text-gold/70 hover:text-gold"
              )}
            >
              <X className="size-3" />
            </button>
          </Badge>
        )
      })}
      <Popover.Root
        open={popup.open}
        onOpenChange={popup.onOpenChange}
      >
        <Popover.Trigger className="inline-flex items-center gap-1 rounded-full border border-dashed border-input px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:border-gold hover:text-gold">
          <Plus className="size-3" />
          选择等级
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Positioner
            side="bottom"
            align="start"
            sideOffset={6}
            className="isolate z-50 outline-none"
            data-content-drawer-owned={popup.owned ? "true" : undefined}
            data-content-drawer-paused={popup.paused || undefined}
            inert={popup.paused}
            aria-hidden={popup.paused || undefined}
          >
            <Popover.Popup finalFocus={popup.paused ? false : undefined} className="ui-menu w-80">
              {isLoading || worldSettings.some((r) => r.isLoading) ? (
                <MenuEmpty>等级体系加载中…</MenuEmpty>
              ) : isError || worldSettings.some((r) => r.isError) ? (
                <MenuEmpty>等级体系加载失败，请稍后重试</MenuEmpty>
              ) : systems.length === 0 ? (
                <MenuEmpty>暂无物品类等级体系，先在世界观设定中创建</MenuEmpty>
              ) : navSystem && navPathway ? (
                <>
                  <MenuLabel className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setNav(null)}
                      className="font-medium text-primary hover:underline"
                    >
                      ‹ 返回途径
                    </button>
                    <span>{pathwayDisplayName(navPathway)}</span>
                  </MenuLabel>
                  {renderLevelOptions(
                    navSystem,
                    navPathway.name,
                    flattenLevels(navPathway.levels),
                    true
                  )}
                </>
              ) : (
                groupsView
              )}
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
    </div>
  )
}
