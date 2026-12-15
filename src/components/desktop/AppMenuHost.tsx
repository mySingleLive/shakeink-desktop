"use client"

import { useEffect, useMemo, useSyncExternalStore } from "react"
import { MenuItem, MenuSurface } from "@/components/ui/menu-surface"
import { useDesktopStore } from "@/stores/desktop"
import { desktopMenu, type DesktopMenuItem } from "@desktop/shared/command-registry"
import { shortcutNamespace } from "@desktop/core/shortcuts"

/** Window-local Windows application menu. Only the Windows title-bar button
 * carries data-desktop-menu-button; the panel is always a self-drawn menu. */
interface AppMenuState { open: boolean; group: string | null; anchor: HTMLElement | null }

let current: AppMenuState = { open: false, group: null, anchor: null }
const listeners = new Set<() => void>()
function publish(next: AppMenuState) {
  current = next
  for (const listener of listeners) listener()
}
function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
function snapshot() { return current }

function menuButton() {
  return typeof document === "undefined" ? null : document.querySelector<HTMLElement>("[data-desktop-menu-button]")
}

/** Open the Windows app menu, optionally at one group (menu.file / Alt+F). */
export function openAppMenu(group: string | null = null, anchor?: HTMLElement | null) {
  publish({ open: true, group, anchor: anchor ?? menuButton() })
}

export function closeAppMenu() {
  if (current.open) publish({ open: false, group: null, anchor: null })
}

export function toggleAppMenu(anchor?: HTMLElement | null) {
  if (current.open && current.group === null) closeAppMenu()
  else openAppMenu(null, anchor)
}

export function AppMenuHost() {
  const state = useSyncExternalStore(subscribe, snapshot, snapshot)
  const bootstrap = useDesktopStore(s => s.bootstrap)
  const platform = bootstrap?.platform
  const namespace = platform ? shortcutNamespace(platform) : "win32"
  const overrides = bootstrap?.settings?.shortcuts?.[namespace] ?? {}
  const groups = useMemo(
    () => platform === "win32" ? desktopMenu("win32", overrides) : [],
    [platform, overrides],
  )
  useEffect(() => {
    if (platform !== "win32") return
    const listener = (event: Event) => {
      const group = (event as CustomEvent<{ group?: string | null } | undefined>).detail?.group ?? null
      if (group === "app") return
      openAppMenu(group)
    }
    window.addEventListener("desktop:app-menu", listener)
    return () => window.removeEventListener("desktop:app-menu", listener)
  }, [platform])
  if (platform !== "win32" || !state.open) return null
  const activeId = state.group
  const active = activeId ? groups.find(group => group.id === activeId) : null
  if (activeId && !active) return null
  const choose = (id: string) => {
    window.dispatchEvent(new CustomEvent("desktop:command", { detail: id }))
    closeAppMenu()
  }
  const renderItems = (items: DesktopMenuItem[]) => items.map(item => (
    <MenuItem
      key={item.id}
      disabled={!item.enabled}
      shortcut={item.binding}
      data-command-id={item.id}
      onSelect={() => choose(item.id)}
    >
      {item.label}
    </MenuItem>
  ))
  return (
    <MenuSurface
      open={state.open}
      onOpenChange={open => { if (!open) closeAppMenu() }}
      anchor={state.anchor}
      side="bottom"
      align="start"
      aria-label="应用程序菜单"
      data-open="true"
      data-app-menu-group={activeId ?? "all"}
    >
      {activeId && active
        ? renderItems(active.items)
        : groups.map(group => (
          <MenuItem key={group.id} data-menu-group={group.id} sub={renderItems(group.items)}>
            {group.label}
          </MenuItem>
        ))}
    </MenuSurface>
  )
}
