"use client"

import { useState, type ReactNode } from "react"
import { useAiFlavor } from "@/components/ai-flavor/useAiFlavor"
import type { Field, Kind } from "@/lib/ai-flavor/core"
import { useStagedChangesStore } from "@/stores/staged-changes"

type Draft<T> = {
  fields: Field[]
  structure: string
  apply: (next: Record<string, string>, expected: Record<string, string>) => T
}

/** 六类资料复用相同的检测入口，但只由各自的表单提交修改。 */
export function useMaterialFlavor<T>({
  novelId, objectId, kind, disabled, material, latest, commit, conflictRevision = 0,
}: {
  novelId: string
  objectId: string
  kind: Exclude<Kind, "chapter">
  disabled: boolean
  conflictRevision?: number
  material: Draft<T>
  latest?: () => Draft<T>
  commit: (draft: T, changed: Record<string, string>) => void
}) {
  const deleting = useStagedChangesStore(s => Object.values(s.batches).some(batch =>
    batch.novelId === novelId && batch.changes.some(c =>
      c.targetKind === kind.toUpperCase() && c.targetId === objectId && c.op === "delete")))
  // 同文的两行交换顺序后原报告也会失效。行标识只在表单内比较，检测器只得到本地计数。
  const [rows, setRows] = useState({ structure: material.structure, version: 0 })
  if (rows.structure !== material.structure) setRows({ structure: material.structure, version: rows.version + 1 })
  return useAiFlavor({
    novelId, objectId, kind, disabled: disabled || deleting,
    sourceRevision: `${rows.version}.${conflictRevision}`,
    fields: material.fields,
    onApply(next, expected) {
      if (disabled || deleting) throw Error("当前资料暂时不能修改，请先处理未完成的操作")
      const current = latest?.() ?? material
      if (material.structure !== current.structure) throw Error("资料结构已变化，请重新检测")
      commit(current.apply(next, expected), next)
    },
  })
}

/** 预览期间保留原编辑器实例，避免丢失编辑状态和未提交草稿。 */
export function MaterialFlavorLayout({ flavor, children }: {
  flavor: ReturnType<typeof useAiFlavor>
  children: ReactNode
}) {
  return (
    <div className="ai-flavor-layout">
      <div className={flavor.preview ? "hidden" : "flex min-h-0 min-w-0 flex-1 flex-col"}>
        {children}
      </div>
      {flavor.preview}
      {flavor.panel}
    </div>
  )
}
