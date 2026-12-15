"use client"

/**
 * @ 提及自动补全弹窗：分组陈列候选资源，支持键盘（↑/↓/Enter/Tab/Esc）
 * 与鼠标（hover/点击）选择。受控组件，状态机由调用方持有。
 * 使用统一 MenuSurface 渲染（portal 定位 / 关闭源 / 统一外观）。
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react"
import {
  BookOpen,
  FileText,
  Globe,
  ListTree,
  Map as MapIcon,
  MapPin,
  User,
  type LucideIcon,
} from "lucide-react"

import { cn } from "@/lib/utils"
import { MenuEmpty, MenuItem, MenuLabel, MenuSurface } from "@/components/ui/menu-surface"

import type { MentionGroup, MentionItem } from "./use-mention-candidates"

/** 提及分组类目图标：角色/世界观/设定/大纲/正文（「+」菜单二级类目用） */
export const MENTION_GROUP_ICONS: Record<string, LucideIcon> = {
  scene: MapPin,
  character: User,
  world: Globe,
  setting: BookOpen,
  outline: ListTree,
  content: FileText,
}

/** 条目左侧视觉：角色有头像用头像，其余按类别出图标（与 composer 芯片图标集一致） */
export function MentionItemVisual({ item, className }: { item: MentionItem; className?: string }) {
  if (item.kind === "character" && item.avatarUrl) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- 头像缩略图，无需优化管线
      <img
        src={item.avatarUrl}
        alt=""
        data-testid="mention-item-avatar"
        className={cn("ui-menu-icon rounded-full object-cover", className)}
      />
    )
  }
  const Icon =
    item.kind === "scene"
      ? MapPin
      : item.kind === "character"
      ? User
      : item.kind === "world"
        ? Globe
        : item.kind === "setting"
          ? item.settingType === "MAP"
            ? MapIcon
            : BookOpen
          : item.kind === "outline"
            ? ListTree
            : FileText
  return (
    <span className={cn("ui-menu-icon", className)}>
      <Icon data-testid="mention-item-icon" aria-hidden="true" />
    </span>
  )
}

/**
 * 提及弹窗的键盘归属：MenuSurface 的全局捕获只应在宿主未接管时生效。
 * 本组件使用 useLayoutEffect 注册（早于 MenuSurface 的 useEffect），
 * 桌面端 DesktopCommandController 更早注册并会先消费绑定键（stopImmediatePropagation）。
 */
function MentionKeyGuard({ onKeyDown }: { onKeyDown(event: KeyboardEvent): boolean }) {
  const latest = useRef(onKeyDown)
  latest.current = onKeyDown
  useLayoutEffect(() => {
    const listener = (event: KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229) return
      if (latest.current(event)) event.stopImmediatePropagation()
    }
    window.addEventListener("keydown", listener, true)
    return () => window.removeEventListener("keydown", listener, true)
  }, [])
  return null
}

interface MentionPopupProps {
  /** 已按当前 query 过滤后的分组（可能为空数组） */
  groups: MentionGroup[]
  /** 跨组扁平化后的高亮下标 */
  activeIndex: number
  onActiveChange: (index: number) => void
  onSelect: (item: MentionItem) => void
  /** 外部取消（点击外部 / 失焦 / 滚动等） */
  onClose?: () => void
  /** Esc 关闭（需要保留不复活语义的调用方在此记录 dismissed） */
  onDismiss?: () => void
  /** 弹窗出现在锚点上方（composer）或下方（选区修改要求输入框） */
  side?: "top" | "bottom"
}

export function MentionPopup({
  groups,
  activeIndex,
  onActiveChange,
  onSelect,
  onClose,
  onDismiss,
  side = "top",
}: MentionPopupProps) {
  const markerRef = useRef<HTMLSpanElement>(null)
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const flatItems = groups.flatMap((g) => g.items)
  const latest = useRef({ flatItems, activeIndex })
  latest.current = { flatItems, activeIndex }

  useLayoutEffect(() => {
    setAnchor(markerRef.current)
  }, [])

  // 键盘导航时保证高亮项可见
  useEffect(() => {
    const item = document.querySelector<HTMLElement>('[data-testid="mention-popup"] [data-highlighted="true"]')
    item?.scrollIntoView({ block: "nearest" })
  }, [activeIndex, groups])

  const handleKey = (event: KeyboardEvent): boolean => {
    const key = event.key
    const list = latest.current.flatItems
    if (key === "Escape") {
      event.preventDefault()
      ;(onDismiss ?? onClose)?.()
      return true
    }
    if (key === "ArrowDown" || key === "ArrowUp") {
      if (!list.length) return true
      event.preventDefault()
      const step = key === "ArrowDown" ? 1 : -1
      const next = (latest.current.activeIndex + step + list.length) % list.length
      onActiveChange(next)
      return true
    }
    if (key === "Enter") {
      if (!list.length) return false
      event.preventDefault()
      onSelect(list[Math.min(latest.current.activeIndex, list.length - 1)])
      return true
    }
    // Home / End / Space 交给输入框自身：只阻断 MenuSurface 的全局键盘捕获，不阻止默认行为。
    if (key === "Home" || key === "End" || key === " ") return true
    return false
  }

  let flat = -1
  return (
    <>
      <span
        ref={markerRef}
        aria-hidden="true"
        className="pointer-events-none absolute left-0"
        style={
          side === "top"
            ? { bottom: "100%", width: 0, height: 0 }
            : { top: "100%", width: 0, height: 0 }
        }
      />
      <MentionKeyGuard onKeyDown={handleKey} />
      <MenuSurface
        open
        onOpenChange={(open) => {
          if (!open) onClose?.()
        }}
        anchor={anchor}
        side={side}
        align="start"
        sideOffset={4}
        data-testid="mention-popup"
        aria-label="引用资源"
        className="[-webkit-app-region:no-drag]"
      >
        <div className="[-webkit-app-region:initial]">
        {groups.length === 0 ? (
          <MenuEmpty>无匹配资源</MenuEmpty>
        ) : (
          groups.map((g) => (
            <div key={g.key} data-testid="mention-group" data-group={g.label}>
              <MenuLabel>{g.label}</MenuLabel>
              {g.items.map((item) => {
                flat += 1
                const idx = flat
                return (
                  <MenuItem
                    key={item.key}
                    data-testid="mention-item"
                    highlighted={idx === activeIndex}
                    shortcut={item.detail || undefined}
                    onMouseEnter={() => onActiveChange(idx)}
                    onSelect={() => onSelect(item)}
                    closeOnSelect={false}
                  >
                    <MentionItemVisual item={item} className="ui-menu-icon" />
                    {item.name}
                  </MenuItem>
                )
              })}
            </div>
          ))
        )}
        </div>
      </MenuSurface>
    </>
  )
}
