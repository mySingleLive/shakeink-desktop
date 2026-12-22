"use client"

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { Popover } from "@base-ui/react/popover"
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  List,
  Network,
  Pencil,
  Plus,
  Search,
  SlidersHorizontal,
  Trash2,
} from "lucide-react"
import { MarkdownEditor } from "@/components/editor/MarkdownEditor"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { buildTabId, useTabsStore } from "@/stores/tabs"
import { relationshipRule } from "@/lib/relationship-rules"
import { useContentDrawerInteraction } from "@/lib/desktop/content-drawer-context"
import { CharacterField } from "../CharacterField"
import { CHARACTER_ROLE_LABELS } from "../labels"
import { readOnlyCompactSettingMarkdown, compactSettingMarkdownProps } from "../setting-markdown"
import type { CharacterRecord } from "../types"
import { Graph } from "./Graph"
import { Avatar, Stack, SyncingEntries } from "./Tags"
import { Modal, RelationEditor, type Edit, type Commit } from "./RelationEditor"
import {
  directions,
  groupsFor,
  planEdit,
  type Entry,
  type Group,
  type RelationSet,
  type Row,
} from "./model"
import { useLabels } from "./labels"
import { useLabelSync } from "./auto-labels"
import { LabelSyncDialog, LabelSyncStatus } from "./LabelSyncDialog"
import { stagePlan } from "./staging"

interface Props {
  novelId: string
  selfId: string
  characters: CharacterRecord[]
  savedCharacters?: CharacterRecord[]
  onCommitVersion?: (version: number) => void
  readOnly?: boolean
  flush: () => Promise<void>
}

function matches(group: Group, search: string, direction: string) {
  const q = search.trim().toLowerCase()
  return (
    (!direction ||
      group.rows.some((r) => r.dir === direction || (direction !== "both" && r.dir === "both")) ||
      (direction === "both" && group.sets.some((s) => s.in && s.out))) &&
    (!q ||
      [group.name, ...group.rows.flatMap((r) => [r.label, r.out?.item.description, r.in?.item.description])].some(
        (value) => value?.toLowerCase().includes(q)
      ))
  )
}
const count = (groups: Group[]) =>
  groups.reduce((n, g) => n + g.sets.reduce((k, s) => k + Number(!!s.out) + Number(!!s.in), 0), 0)

type InlineEdit = (g: Group, s: RelationSet, value: string) => void
type Invalid = Record<string, { value: string; message: string }>

// Invalid text stays editable without staging an oversized request.
function Introduction({
  entry,
  onChange,
  failed,
}: {
  entry: Entry
  onChange?: (value: string) => void
  failed?: Invalid[string]
}) {
  const label = entry.owner.name + "的关系介绍"
  const value = failed?.value ?? entry.item.description
  return (
    <>
      <CharacterField hideLabel label={label} max={500} value={value} readOnly={!onChange}>
        {onChange ? (
          <MarkdownEditor
            {...compactSettingMarkdownProps(entry.owner.novelId)}
            value={value}
            onChange={onChange}
            placeholder={"点击填写" + label}
          />
        ) : (
          <MarkdownEditor {...readOnlyCompactSettingMarkdown} value={value} />
        )}
      </CharacterField>
      {failed && (
        <p className="text-destructive text-xs" role="alert">
          {failed.message}
        </p>
      )}
    </>
  )
}

function Records({
  self,
  g,
  onEdit,
  inline,
  focus,
  invalid,
}: {
  self: CharacterRecord
  g: Group
  onEdit?: (e: Edit) => void
  inline?: InlineEdit
  focus?: string
  invalid?: Invalid
}) {
  return g.sets.map((s) => {
    const selected = !!focus && (s.out?.key === focus || s.in?.key === focus)
    const identity = s.out ? "out:" + s.out.index : "in:" + s.in!.index
    const target = g.name ? g : undefined
    return (
      <section className="rel-record" key={identity} data-selected={selected || undefined}>
        <div className="rel-byline">
          <strong>{self.name}</strong>
          <Stack
            rows={s.rows}
            onPick={
              onEdit ? (row) => onEdit({ target, old: s, side: row.dir === "in" ? "in" : "out" }) : undefined
            }
          />
          <strong>{g.name || "未填写对象"}</strong>
        </div>
        {directions.map((side) => {
          const entry = s[side]
          if (!entry) return null
          return (
            <div key={side} data-side={side} data-entry={entry.key} className="rel-entry">
              <div className="rel-author">
                <span>{entry.owner.name}的记录</span>
                {entry.name && <b>• {entry.name}</b>}
                {onEdit && (
                  <div className="ml-auto flex">
                    <Button size="xs" variant="ghost" onClick={() => onEdit({ target, old: s, side })}>
                      <Pencil />
                      编辑
                    </Button>
                    <Button
                      size="icon-xs"
                      variant="ghost"
                      aria-label={"删除" + entry.owner.name + "的记录"}
                      onClick={() => onEdit({ target: g, old: { [side]: entry }, remove: entry })}
                    >
                      <Trash2 />
                    </Button>
                  </div>
                )}
              </div>
              <Introduction
                entry={entry}
                failed={invalid?.[entry.key]}
                onChange={inline && side === "out" && g.name ? (value) => inline(g, s, value) : undefined}
              />
            </div>
          )
        })}
      </section>
    )
  })
}

const pageSize = 8
export function Relationships({ novelId, selfId, characters, savedCharacters = characters, onCommitVersion, readOnly, flush }: Props) {
  const self = characters.find((p) => p.id === selfId)!
  const labels = useLabels(novelId, characters, savedCharacters)
  const { library, publish } = labels
  const manual = { people: savedCharacters, library: labels.savedLibrary }
  const groups = useMemo(() => groupsFor(selfId, characters, library), [selfId, characters, library])
  const [view, setView] = useState("graph")
  const [canvasExpanded, setCanvasExpanded] = useState(false)
  const changeView = (next: string) => {
    if (next !== "graph") setCanvasExpanded(false)
    setView(next)
  }
  const [query, setQuery] = useState("")
  const [direction, setDirection] = useState("")
  const [page, setPage] = useState(0)
  const [focus, setFocus] = useState<{ key: string; entry?: string }>()
  const [detail, setDetail] = useState<"person" | "record" | "self">()
  const [edit, setEdit] = useState<Edit>()
  const [editingIntro, setEditingIntro] = useState(false)
  const [invalid, setInvalid] = useState<Invalid>({})
  const peopleRef = useRef(characters)
  peopleRef.current = characters
  const listRef = useRef<HTMLDivElement>(null)
  const visible = useMemo(() => groups.filter((g) => matches(g, query, direction)), [groups, query, direction])
  const graph = useMemo(() => visible.filter((g) => g.name), [visible])
  const current = groups.find((g) => g.key === focus?.key)
  const person = detail === "self" ? self : current?.person
  const total = Math.ceil(visible.length / pageSize)
  const index = Math.min(page, Math.max(total - 1, 0))
  const openTab = useTabsStore((s) => s.openTab)
  const open = (p: CharacterRecord) => {
    setDetail(undefined)
    openTab({
      id: buildTabId("character", novelId, { refId: p.id }),
      type: "character",
      novelId,
      refId: p.id,
      title: p.name,
    })
  }
  function select(g?: Group, row?: Row) {
    setFocus(g ? { key: g.key, entry: (row?.out ?? row?.in)?.key } : undefined)
  }
  function show(g: Group | null, row?: Row) {
    select(g ?? undefined, row)
    setDetail(!g ? "self" : row ? "record" : "person")
  }
  function locate(g: Group, next: string, entry?: string) {
    let i = visible.findIndex((item) => item.key === g.key)
    if (!matches(g, query, direction)) {
      setQuery("")
      setDirection("")
      i = groups.findIndex((item) => item.key === g.key)
    }
    setPage(Math.max(0, Math.floor(i / pageSize)))
    setDetail(undefined)
    setFocus({ key: g.key, entry })
    changeView(next)
  }
  useEffect(() => {
    if (!focus || edit) return
    const frame = requestAnimationFrame(() => {
      const root = detail ? document.querySelector(".rel-detail") : listRef.current
      if (!root) return
      const el = focus.entry
        ? root.querySelector('[data-entry="' + CSS.escape(focus.entry) + '"]')
        : root.querySelector('[data-group="' + CSS.escape(focus.key) + '"]')
      el?.scrollIntoView({ block: "nearest" })
    })
    return () => cancelAnimationFrame(frame)
  }, [focus, view, detail, edit])

  const inline: InlineEdit = (g, s, value) => {
    const entry = s.out!
    try {
      const plan = planEdit(self, g, library, { out: { name: entry.name, description: value } }, { out: entry }, characters)
      stagePlan(self, plan, (staged) => publish(plan, staged), undefined, manual)
      if (invalid[entry.key])
        setInvalid((previous) => {
          const next = { ...previous }
          delete next[entry.key]
          return next
        })
      if (
        query &&
        ![g.name, entry.name, value].some((v) => v.toLowerCase().includes(query.trim().toLowerCase()))
      ) {
        setPage(Math.floor(groups.filter((item) => matches(item, "", direction)).indexOf(g) / pageSize))
        setQuery("")
      }
    } catch (error) {
      setInvalid((previous) => ({ ...previous, [entry.key]: { value, message: (error as Error).message } }))
    }
  }

  const commit: Commit = async (target, draft, old) => {
    await flush()
    const latest = peopleRef.current
    const ownerNow = latest.find((p) => p.id === selfId)
    const peer = latest.find((p) => p.id === target.person?.id)
    if (
      !ownerNow ||
      ownerNow.version !== self.version ||
      (target.person &&
        (!peer ||
          peer.version !== target.person.version ||
          JSON.stringify(peer.relationships) !== JSON.stringify(target.person.relationships)))
    )
      throw new Error("角色资料已变化或已删除，请重新打开。")
    const plan = planEdit(ownerNow, { ...target, person: peer }, library, draft, old, latest)
    stagePlan(self, plan, (staged) => publish(plan, staged), undefined, manual)
    const updated = latest.map((p) => {
      const change = plan.find((c) => c.owner.id === p.id)
      return change ? { ...p, relationships: change.items } : p
    })
    const labels = { ...library, ...Object.fromEntries(plan.map((c) => [c.owner.id, c.labels])) }
    const next = groupsFor(selfId, updated, labels)
    const side = edit?.side && draft[edit.side] ? edit.side : draft.out ? "out" : "in"
    // Merging a duplicate may remove the edited index. A passive label can
    // also move the surviving entry to the opposite owner's array.
    const key = peer?.id ?? (old?.out?.item.characterId
      ? "missing:" + old.out.item.characterId
      : "text:" + target.name.trim())
    const g = next.find(item => item.key === key) ?? (!peer && !old?.out?.item.characterId
      ? next.find(item => item.name === target.name.trim())
      : undefined)
    const field = draft[side]
    const rule = relationshipRule(field?.name ?? "")
    const finalSide = rule.reverse && g?.person ? (side === "out" ? "in" : "out") : side
    const entry = field && g?.sets.map(set => set[finalSide]).find(e => e &&
      (e.name === rule.name || e.name === field.name.trim() || (e.name === "同僚" && rule.name === "同事")) &&
      e.item.description.includes(field.description))
    if (!edit?.old && !edit?.target) changeView("list")
    if (!g) {
      if (detail) setDetail(undefined)
      setFocus(undefined)
      return
    }
    const filtered = next.filter((item) => matches(item, query, direction))
    if (!filtered.includes(g)) {
      setQuery("")
      setDirection("")
    }
    setFocus({ key: g.key, entry: entry?.key })
    setPage(Math.floor((filtered.includes(g) ? filtered : next).indexOf(g) / pageSize))
  }

  const blocked = Object.keys(invalid).length > 0
  const activeId = useTabsStore((s) => s.activeTabId)
  const { paused, registerCanvas } = useContentDrawerInteraction() ?? {}
  const active =
    view === "graph" && (!activeId || activeId === buildTabId("character", novelId, { refId: selfId }))
  const expanded = canvasExpanded && active && !paused
  useLayoutEffect(() => {
    if (expanded) return registerCanvas?.(() => setCanvasExpanded(false))
  }, [expanded, registerCanvas])
  const sync = useLabelSync(self, characters, groups, labels, !!readOnly, !!edit || editingIntro || blocked, active, savedCharacters, onCommitVersion)
  const actions = readOnly || blocked || sync.saving ? undefined : setEdit
  const editor = edit && !readOnly && (
    <RelationEditor
      groups={groups}
      self={self}
      edit={edit}
      people={characters}
      close={() => setEdit(undefined)}
      commit={commit}
    />
  )
  const introduction = person?.bio || person?.personality || ""
  const bio = person && (
    <section className="rel-bio">
      <CharacterField value={introduction} label="人物简介" readOnly max={2000}>
        <MarkdownEditor {...readOnlyCompactSettingMarkdown} value={introduction} />
      </CharacterField>
    </section>
  )
  const header = (name: string, p?: CharacterRecord) => (
    <div className="rel-header">
      <span>
        <Avatar person={p} name={name} />
      </span>
      <div>
        <h3>{name || "未填写对象"}</h3>
        <small>
          {p ? [CHARACTER_ROLE_LABELS[p.roleType], p.age, p.occupation].filter(Boolean).join(" · ") : "未关联角色"}
        </small>
      </div>
    </div>
  )
  const add = (g: Group) =>
    actions &&
    g.name && (
      <Button size="xs" variant="ghost" className="text-primary" onClick={() => actions({ target: g })}>
        <Plus />
        添加关系
      </Button>
    )
  const filtering = !!(query || direction)
  const search = (
    <label className="rel-search">
      <Search />
      <Input
        type="search"
        placeholder="搜索人物、关系或介绍"
        aria-label="搜索人物、关系或介绍"
        value={query}
        onChange={(e) => {
          setPage(0)
          setQuery(e.target.value)
        }}
      />
    </label>
  )
  const filter = (
    <label className="rel-filter" data-filtered={!!direction}>
      <SlidersHorizontal />
      <select
        aria-label="筛选关系方向"
        value={direction}
        onChange={(e) => {
          setPage(0)
          setDirection(e.target.value)
        }}
      >
        <option value="">全部方向</option>
        <option value="out">本方发出</option>
        <option value="in">对方发出</option>
        <option value="both">双向关系</option>
      </select>
    </label>
  )
  const quickTools = (
    <div className="rel-quick">
      <Popover.Root>
        <Popover.Trigger aria-label="搜索人物、关系或介绍" title="搜索人物、关系或介绍" data-filtered={!!query}>
          <Search />
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Positioner align="end" sideOffset={8} className="z-50">
            <Popover.Popup aria-label="搜索关系" className="ui-menu w-72 p-2">
              {search}
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
      {filter}
      {actions && (
        <button type="button" aria-label="添加关系" title="添加关系" onClick={() => actions({})}>
          <Plus />
        </button>
      )}
    </div>
  )
  const empty = (
    <>
      {filtering ? "没有匹配的关系" : "还没有人物关系"}
      {filtering && (
        <Button
          variant="outline"
          onClick={() => {
            setQuery("")
            setDirection("")
          }}
        >
          清空筛选
        </Button>
      )}
    </>
  )
  return (
    <SyncingEntries.Provider value={sync.busy}>
      <div className="rel-panel" data-canvas-expanded={expanded || undefined}>
        {sync.open && !detail && !paused && <LabelSyncDialog key={labels.key} sync={sync} />}
        {blocked && (
          <div className="flex items-center gap-2 text-xs text-destructive" role="alert">
            <button
              onClick={() => {
                const g = groups.find((g) => g.sets.some((s) => s.out && invalid[s.out.key]))
                if (g) locate(g, "list", g.sets.find((s) => s.out && invalid[s.out.key])?.out?.key)
              }}
            >
              关系介绍尚未保存，点击修正
            </button>
            <Button size="xs" variant="outline" onClick={() => setInvalid({})}>
              放弃未保存输入
            </Button>
          </div>
        )}
        {!expanded && (
          <div className="rel-bar">
            <Tabs value={view} onValueChange={changeView}>
              <TabsList>
                <TabsTrigger value="graph">
                  <Network />
                  关系图谱
                </TabsTrigger>
                <TabsTrigger value="list">
                  <List />
                  关系列表
                </TabsTrigger>
              </TabsList>
            </Tabs>
            <div className="rel-tools">
              {search}
              {filter}
              {actions && (
                <Button size="sm" onClick={() => actions({})}>
                  <Plus />
                  添加关系
                </Button>
              )}
            </div>
          </div>
        )}
        {view === "list" && sync.status && (
          <span className="text-muted-foreground text-xs" role="status">
            {sync.status}
          </span>
        )}
        {view === "graph" && !detail && !edit && groups.some((g) => !g.name) && (
          <button
            className="text-primary text-xs"
            onClick={() => {
              setQuery("")
              setDirection("")
              changeView("list")
            }}
          >
            前往列表补充未填写的关系对象
          </button>
        )}
        {view === "list" && visible.length === 0 ? (
          <div className="rel-empty">{empty}</div>
        ) : (
          <div className="rel-graph" hidden={view !== "graph"}>
            <Graph
              active={active && !paused}
              expanded={expanded}
              onToggleExpand={() => setCanvasExpanded(!expanded)}
              quickTools={quickTools}
              empty={filtering ? empty : undefined}
              onSelect={select}
              pending={sync.pending}
              syncMarks={sync.marks}
              syncing={sync.running}
              syncStatus={<LabelSyncStatus sync={sync} />}
              self={self}
              groups={graph}
              selected={focus?.key}
              selectedEntry={focus?.entry}
              onOpen={show}
              onAdd={() => setEdit({})}
              readOnly={!actions}
            />
          </div>
        )}
        {view === "list" && visible.length > 0 && (
          <div
            className="rel-list"
            ref={listRef}
            onFocusCapture={(e) => setEditingIntro(!!e.target.closest("[data-character-markdown]:not([data-readonly])"))}
            onBlurCapture={() => setEditingIntro(false)}
          >
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              {visible.length} 位相关人物 · {count(visible)} 条记录
              {total > 1 && (
                <div className="ml-auto flex items-center gap-2">
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    aria-label="上一页"
                    disabled={!index}
                    onClick={() => setPage(index - 1)}
                  >
                    <ChevronLeft />
                  </Button>
                  {index + 1} / {total}
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    aria-label="下一页"
                    disabled={index === total - 1}
                    onClick={() => setPage(index + 1)}
                  >
                    <ChevronRight />
                  </Button>
                </div>
              )}
            </div>
            {visible.slice(index * pageSize, (index + 1) * pageSize).map((g) => (
              <article key={g.key} data-group={g.key}>
                <header>
                  {header(g.name, g.person)}
                  <div className="ml-auto flex items-center gap-1">
                    {add(g)}
                    {g.person && (
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        aria-label={"打开" + g.name + "角色面板"}
                        onClick={() => open(g.person!)}
                      >
                        <ExternalLink />
                      </Button>
                    )}
                    {g.name && (
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        aria-label="在关系图谱中定位"
                        onClick={() => locate(g, "graph")}
                      >
                        <Network />
                      </Button>
                    )}
                  </div>
                </header>
                <Records
                  self={self}
                  g={g}
                  onEdit={actions}
                  inline={readOnly ? undefined : inline}
                  invalid={invalid}
                  focus={focus?.entry}
                />
              </article>
            ))}
          </div>
        )}
        {detail && (current || person) ? (
          <Modal
            title={detail === "record" ? "关系详情" : "人物详情"}
            close={() => setDetail(undefined)}
            footer={
              <>
                {current && (
                  <Button
                    variant="outline"
                    className="mr-auto"
                    onClick={() => locate(current, "list", focus?.entry)}
                  >
                    <List />
                    在列表中查看
                  </Button>
                )}
                {person && (
                  <Button onClick={() => open(person)}>
                    <ArrowUpRight />
                    打开角色面板
                  </Button>
                )}
              </>
            }
          >
            <div className="rel-detail">
              {header(current?.name ?? self.name, person)}
              {detail !== "record" && bio}
              {current && (
                <>
                  <div className="rel-subhead">
                    <b>两人的关系</b>
                    <small>
                      {current.sets.length} 段关系 · {count([current])} 条记录
                    </small>
                    <div className="ml-auto">{add(current)}</div>
                  </div>
                  <Records self={self} g={current} onEdit={actions} focus={focus?.entry} />
                </>
              )}
              {detail === "record" && bio}
            </div>
            {editor}
          </Modal>
        ) : (
          editor
        )}
      </div>
    </SyncingEntries.Provider>
  )
}
