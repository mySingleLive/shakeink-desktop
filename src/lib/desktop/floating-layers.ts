"use client"
/**
 * docs/641: a layer rendered outside its owner's DOM subtree (a body-level portal, e.g. the selection toolbar that may
 * leave a narrow editor) still belongs to that owner. Escape layers, command targets and the command scope resolve the
 * owner through this registry instead of `closest` / `contains` alone.
 */
export const FLOATING_OWNER_ATTR = "data-floating-owner"

const owners = new Map<Element, () => HTMLElement | null>()

/** Registers a floating container (it carries `data-floating-owner`) and the element that owns it. */
export function registerFloatingLayer(container: Element, owner: () => HTMLElement | null) {
  owners.set(container, owner)
  return () => { if (owners.get(container) === owner) owners.delete(container) }
}

/** The owner of the floating layer holding `target`, or null when it is in no registered layer. */
export function floatingOwner(target: Element | null | undefined): HTMLElement | null {
  const container = target?.closest?.(`[${FLOATING_OWNER_ATTR}]`) as Element | null | undefined
  return container ? owners.get(container)?.() ?? null : null
}
