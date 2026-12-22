"use client"
import { createContext, useContext, useState } from "react"
import { ArrowRight, LoaderCircle, MoveHorizontal } from "lucide-react"
import { CroppedImage } from "../CroppedImage"
import { normalizeCrop, type CharacterRecord } from "../types"
import type { Row } from "./model"

export function Avatar({ person, name }: { person?: CharacterRecord; name: string }) {
  const [failed, setFailed] = useState("")
  const src = person?.avatarUrl
  return (
    <span className="rel-avatar" aria-hidden onError={() => setFailed(src ?? "")}>
      {src && src !== failed ? (
        <CroppedImage src={src} crop={normalizeCrop(person.avatarCrop)} alt="" />
      ) : (
        Array.from(name.trim())[0] || "?"
      )}
    </span>
  )
}

export const SyncingEntries = createContext<ReadonlySet<string>>(new Set())

export function isSyncing(row: Row, busy: ReadonlySet<string>) {
  return !!((row.out && busy.has(row.out.key)) || (row.in && busy.has(row.in.key)))
}

export function Tag({ row, angle = 0 }: { row: Row; angle?: number }) {
  const Icon = row.dir === "both" ? MoveHorizontal : ArrowRight
  const syncing = isSyncing(row, useContext(SyncingEntries))
  return (
    <span className="rel-tag" data-dir={row.dir} aria-busy={syncing || undefined}>
      {syncing && <LoaderCircle aria-hidden className="rel-sync-spinner" />}
      <span>{syncing ? "同步中" : row.label}</span>
      <Icon aria-hidden style={{ transform: "rotate(" + (angle + (row.dir === "in" ? 180 : 0)) + "deg)" }} />
    </span>
  )
}

export function Stack({ rows, onPick }: { rows: Row[]; onPick?: (row: Row) => void }) {
  return (
    <span className="rel-stack">
      {rows.map((row, index) =>
        onPick ? (
          <button
            key={index}
            type="button"
            onClick={() => onPick(row)}
            aria-label={
              "编辑" +
              row.label +
              "，" +
              (row.dir === "in" ? "对方发出" : row.dir === "out" ? "本方发出" : "双向关系")
            }
          >
            <Tag row={row} />
          </button>
        ) : (
          <Tag key={index} row={row} />
        )
      )}
    </span>
  )
}
