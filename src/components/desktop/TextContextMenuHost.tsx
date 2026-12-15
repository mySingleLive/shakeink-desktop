"use client"

import { Fragment, useEffect, useState } from "react"
import { MenuItem, MenuSeparator, MenuSurface } from "@/components/ui/menu-surface"
import { textContextCommands, type TextContextCommand } from "@desktop/shared/text-context-menu"
import { cancelTextContextMenu, chooseTextContextMenu, getTextContextMenuRequest, subscribeTextContextMenu } from "@/lib/desktop/text-context-menu-store"

/** 批准设计的分组：引用 ｜ 撤销/重做 ｜ 剪贴板与选区 ｜ 编辑器操作。 */
type MenuCommand = Exclude<TextContextCommand, "editor.context">
const GROUPS: MenuCommand[][] = [
  ["text.quote"],
  ["text.undo", "text.redo"],
  ["text.cut", "text.copy", "text.paste", "text.pastePlain", "text.delete", "text.selectAll"],
]
const LABELS = new Map(textContextCommands.map(row => [row.id, row.label] as const))

export function TextContextMenuHost() {
  const [request, setRequest] = useState(() => getTextContextMenuRequest())
  useEffect(() => subscribeTextContextMenu(() => setRequest(getTextContextMenuRequest())), [])
  if (!request) return null
  const choose = (command: MenuCommand) => chooseTextContextMenu(request.requestId, { command })
  const groups = GROUPS.map(group => group.filter(id => request.kind !== "preview" || (id !== "text.undo" && id !== "text.redo"))).filter(group => group.length > 0)
  return (
    <MenuSurface
      open
      onOpenChange={open => { if (!open) cancelTextContextMenu(request.requestId) }}
      point={request.position}
      data-text-context-menu="true"
      aria-label="文本菜单"
    >
      {groups.map((group, index) => (
        <Fragment key={group.join(",")}>
          {index > 0 && <MenuSeparator />}
          {group.map(id => (
            <MenuItem
              key={id}
              disabled={!request.commands[id]}
              shortcut={request.shortcuts?.[id]}
              onSelect={() => choose(id)}
            >
              {LABELS.get(id) ?? id}
            </MenuItem>
          ))}
        </Fragment>
      ))}
      {request.editorActions && request.editorActions.length > 0 ? (
        <>
          <MenuSeparator />
          <MenuItem
            sub={request.editorActions.map(action => (
              <MenuItem key={action.id} onSelect={() => chooseTextContextMenu(request.requestId, { command: null, action: action.id })}>
                {action.label}
              </MenuItem>
            ))}
          >
            编辑器操作
          </MenuItem>
        </>
      ) : null}
    </MenuSurface>
  )
}
