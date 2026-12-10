"use client"
import { desktopCommandTarget } from "./command-runtime"
import { commandScope } from "./command-scope"

/**
 * docs/629 §3.4: who owns an Escape press while the story navigation panel (「这一版如何继续？」) is open.
 * `storyNavigation.escape` (enabled when the panel claims the focused element) and `ai.stop` (disabled while it does)
 * are mutually exclusive. Mirrors selection-ai-escape.ts. Markdown/input controls inside the panel keep their own
 * Escape (md.* / input.cancel), so the owner never claims them.
 */
export interface StoryNavigationEscapeOwner {
  root(): HTMLElement | null
  /** False while a nested layer (the @ mention popup) owns Escape itself, or while busy. */
  wants(target: HTMLElement): boolean
  run(target: HTMLElement): void
}
const owners = new Set<StoryNavigationEscapeOwner>()
export function registerStoryNavigationEscape(owner: StoryNavigationEscapeOwner) {
  owners.add(owner)
  return () => { owners.delete(owner) }
}
function resolve(target: Element | null | undefined): HTMLElement | null {
  if (target && typeof (target as HTMLElement).ownerDocument === "object") {
    const t = target as HTMLElement
    if (t === t.ownerDocument?.body || t === t.ownerDocument?.documentElement) return desktopCommandTarget()
  }
  return (target as HTMLElement | null) ?? null
}
/** Only the panel's own surfaces: the revision editor (composer scope) and plain controls (scope none). */
export function storyNavigationEscapeTarget(target: HTMLElement) {
  if (typeof target.closest !== "function") return true
  const scope = commandScope(target)
  return scope === "composer" || scope === "none"
}
export function storyNavigationEscapeOwner(target?: Element | null): { owner: StoryNavigationEscapeOwner; target: HTMLElement } | null {
  const t = resolve(target === undefined ? (typeof document === "undefined" ? null : document.activeElement) : target)
  if (!t) return null
  const found = [...owners].filter(o => !!o.root()?.contains(t) && o.wants(t))
  return found.length === 1 ? { owner: found[0], target: t } : null
}
export function runStoryNavigationEscape(target?: Element | null) {
  const hit = storyNavigationEscapeOwner(target)
  hit?.owner.run(hit.target)
}
