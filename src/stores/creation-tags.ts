"use client"
/**
 * docs/628：创作向导自定义标签的渲染层真源。
 * custom 是界面当前值（含在途乐观更新），persisted 是最近一次确认落盘的值；
 * 写入串行化，每次都基于上一次确认值重算，失败项不会被后续写入带进磁盘。
 */
import { create } from "zustand"
import { emptyCustomTags, normalizeCustomTags, type CustomTags } from "@/lib/creation-wizard/custom-tags"
import { saveDesktopCreationTags, useDesktopStore } from "./desktop"

interface CreationTagsState {
  custom: CustomTags
  persisted: CustomTags
  pending: number
}

export const useCreationTagsStore = create<CreationTagsState>(() => ({ custom: emptyCustomTags(), persisted: emptyCustomTags(), pending: 0 }))

/** 以主进程快照为准同步；写入在途时不覆盖乐观值。 */
export function hydrateCreationTags(value: unknown): void {
  if (useCreationTagsStore.getState().pending > 0) return
  const next = normalizeCustomTags(value)
  useCreationTagsStore.setState({ custom: next, persisted: next })
}

const canPersist = () => {
  const bootstrap = useDesktopStore.getState().bootstrap
  return !!bootstrap && typeof window !== "undefined" && !!window.desktop && typeof window.desktop.settings === "function"
}

let queue: Promise<unknown> = Promise.resolve()

/**
 * 乐观更新并落盘。change 基于「上一次确认值」重算，因此并发点击不会互相污染；
 * 成功与失败都把 custom 归一到最新确认值，失败把错误抛给调用方。
 */
export function applyCreationTags(change: (current: CustomTags) => CustomTags): Promise<void> {
  const store = useCreationTagsStore
  store.setState(state => ({ custom: change(state.custom), pending: state.pending + 1 }))
  const task = queue.then(async () => {
    const next = change(store.getState().persisted)
    try {
      if (!canPersist()) {
        store.setState(state => ({ custom: next, persisted: next, pending: state.pending - 1 }))
        return
      }
      const snapshot = await saveDesktopCreationTags(next)
      const confirmed = normalizeCustomTags(snapshot.settings.creationWizard?.customTags)
      store.setState(state => ({ custom: confirmed, persisted: confirmed, pending: state.pending - 1 }))
    } catch (error) {
      const latest = store.getState().persisted
      store.setState(state => ({ custom: latest, pending: state.pending - 1 }))
      throw error
    }
  })
  queue = task.catch(() => undefined)
  return task
}

let lastSource: unknown
useDesktopStore.subscribe(state => {
  const value = state.bootstrap?.settings?.creationWizard?.customTags
  if (value === lastSource) return
  lastSource = value
  hydrateCreationTags(value)
})
lastSource = useDesktopStore.getState().bootstrap?.settings?.creationWizard?.customTags
if (lastSource) hydrateCreationTags(lastSource)