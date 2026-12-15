"use client"

import * as React from "react"

/** 统一菜单项内容规范化：连续文本合并为单个 .ui-menu-text；两行项归入 .ui-menu-text--two。 */
const TAIL_CLASSES = ["ui-menu-indicator", "ui-menu-shortcut", "ui-menu-sub-arrow"]

function classNameOf(node: React.ReactNode): string {
  if (!React.isValidElement(node)) return ""
  const className = (node.props as { className?: unknown }).className
  return typeof className === "string" ? className : ""
}
function hasClass(node: React.ReactNode, name: string) {
  return classNameOf(node).split(/\s+/).includes(name)
}
export function isMenuTail(node: React.ReactNode) {
  return TAIL_CLASSES.some(name => hasClass(node, name))
}
export function isMenuDesc(node: React.ReactNode) {
  return hasClass(node, "ui-menu-desc")
}
/** 图标只识别首子元素为 svg / img，或显式 .ui-menu-icon 包裹（组件包裹的图标由调用点显式标记）。 */
export function isMenuIcon(node: React.ReactNode) {
  if (!React.isValidElement(node)) return false
  if (typeof node.type === "string") return node.type === "svg" || node.type === "img"
  return hasClass(node, "ui-menu-icon")
}
function flatten(children: React.ReactNode): React.ReactNode[] {
  const out: React.ReactNode[] = []
  React.Children.forEach(children, child => {
    if (React.isValidElement(child) && child.type === React.Fragment) {
      out.push(...flatten((child.props as { children?: React.ReactNode }).children))
      return
    }
    if (child !== null && child !== undefined && typeof child !== "boolean") out.push(child)
  })
  return out
}

export function renderMenuItemChildren(children: React.ReactNode): React.ReactNode {
  const parts = flatten(children)
  if (parts.some(isMenuDesc)) {
    const lead: React.ReactNode[] = [], body: React.ReactNode[] = [], tail: React.ReactNode[] = []
    for (const node of parts) {
      if (isMenuTail(node)) { tail.push(node); continue }
      if (lead.length === 0 && isMenuIcon(node)) { lead.push(node); continue }
      body.push(node)
    }
    return [
      ...lead,
      <span key="ui-menu-text-two" className="ui-menu-text ui-menu-text--two">{body}</span>,
      ...tail,
    ]
  }
  // 连续文本合并为一个槽位，避免多个 flex 文本槽互相争抢宽度（OutlineTreeMenu 等混合插值调用点）。
  const out: React.ReactNode[] = []
  let buffer: (string | number)[] = []
  const flush = () => {
    if (!buffer.length) return
    out.push(<span key={`ui-menu-text-${out.length}`} className="ui-menu-text">{buffer.join("")}</span>)
    buffer = []
  }
  for (const node of parts) {
    if (typeof node === "string" || typeof node === "number") { buffer.push(node); continue }
    flush()
    out.push(node)
  }
  flush()
  return out
}
