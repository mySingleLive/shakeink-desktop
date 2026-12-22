"use client"

import {
  useCallback, useContext, useEffect, useEffectEvent, useId, useLayoutEffect, useMemo, useRef, useState,
  type KeyboardEvent, type PointerEvent, type ReactNode,
} from "react"
import { createPortal } from "react-dom"
import {
  ChevronLeft, ChevronRight, Group as GroupIcon, Maximize, Minimize, Minus, Network,
  Orbit, Plus, Scan, UsersRound,
} from "lucide-react"
import { marked } from "marked"

import { CHARACTER_ROLE_LABELS } from "../labels"
import type { CharacterRecord } from "../types"
import { Avatar, isSyncing, SyncingEntries, Tag } from "./Tags"
import { layoutGraph, pageLabels, zoomCamera, type Camera } from "./layout"
import type { Group, Row } from "./model"

interface Props {
  pending?: ReadonlySet<string>
  self: CharacterRecord
  groups: Group[]
  selected?: string
  active?: boolean
  expanded: boolean
  onToggleExpand: () => void
  onSelect: (group?: Group, row?: Row) => void
  quickTools?: ReactNode
  empty?: ReactNode
  syncStatus?: ReactNode
  syncMarks?: ReadonlyMap<string, boolean>
  syncing?: boolean
  selectedEntry?: string
  onOpen: (group: Group | null, row?: Row) => void
  onAdd: () => void
  readOnly?: boolean
}

type PeekTarget = { anchor: HTMLElement; group: Group | null; row?: Row }

function caption(name: string, group: Group, row: Row) {
  return row.dir === "in" ? group.name + " → " + name : name + (row.dir === "both" ? " ↔ " : " → ") + group.name
}

// Extract text only. Never insert generated or imported HTML into the hover card.
function excerpt(markdown: string) {
  const words: string[] = []
  marked.walkTokens(marked.lexer(markdown), token => {
    if ((token.type === "text" && !token.tokens) || token.type === "codespan" || token.type === "image" || token.type === "code") {
      words.push(token.text)
    }
  })
  return words.join(" ").replace(/\s+/g, " ").trim()
}

function Peek({ target, self, id, hold, leave, open }: {
  target: PeekTarget
  self: CharacterRecord
  id: string
  hold: () => void
  leave: () => void
  open: () => void
}) {
  const ref = useRef<HTMLButtonElement>(null)
  const { anchor, group, row } = target
  useLayoutEffect(() => {
    const card = ref.current!
    const r = anchor.getBoundingClientRect()
    const w = card.offsetWidth
    const gap = 12, pad = 8
    const right = window.innerWidth - r.right - gap - pad
    const left = r.left - gap - pad
    let x = right >= w ? r.right + gap : r.left - w - gap
    let y = r.top + (r.height - card.offsetHeight) / 2
    if (Math.max(left, right) < w) {
      const label = anchor.querySelector("b")?.getBoundingClientRect() ?? r
      const top = Math.min(r.top, label.top) - gap
      const bottom = Math.max(r.bottom, label.bottom) + gap
      const below = window.innerHeight - bottom
      card.style.maxHeight = Math.max(top - pad, below - pad) + "px"
      x = r.left + (r.width - w) / 2
      y = below >= top ? bottom : top - card.offsetHeight
    }
    card.style.left = Math.max(pad, Math.min(x, window.innerWidth - pad - w)) + "px"
    card.style.top = Math.max(pad, Math.min(y, window.innerHeight - pad - card.offsetHeight)) + "px"
    return () => { card.style.maxHeight = "" }
  }, [anchor])
  const person = group ? group.person : self
  const name = group?.name ?? self.name
  const first = group?.rows[0]
  const text = row
    ? [row.out?.item.description, row.in?.item.description].filter(Boolean).join("\n\n")
    : person?.bio || first?.out?.item.description || first?.in?.item.description
  const tags = group && !row ? pageLabels(group.sets)[0] : []
  return createPortal(
    <button ref={ref} id={id} type="button" tabIndex={-1} className="crg-peek" data-graph-peek=""
      onClick={open} onPointerEnter={hold} onPointerLeave={leave}>
      <span className="crg-heading">
        <span className="crg-portrait"><Avatar name={name} person={person} /></span>
        <span>
          <b>{group && row ? caption(self.name, group, row) : name}</b>
          {row ? <Tag row={row} angle={0} /> : <small>{person
            ? [CHARACTER_ROLE_LABELS[person.roleType], person.occupation].filter(Boolean).join(" · ")
            : "未建档"}</small>}
        </span>
      </span>
      {group && !row && <span className="crg-route">
        <strong>{self.name}</strong>
        <span className="crg-stack">
          {tags.map((r, i) => <Tag key={i} row={r} angle={0} />)}
          {group.rows.length > tags.length && <small>另 {group.rows.length - tags.length} 段</small>}
        </span>
        <strong>{name}</strong>
      </span>}
      <span className="crg-summary">{(text && excerpt(text)) || (row ? "暂无关系介绍" : "暂无简介")}</span>
      <small>点击查看{row ? "关系" : "人物"}详情</small>
    </button>,
    document.body,
  )
}

function usePeek(onOpen: Props["onOpen"], onSelect: Props["onSelect"]) {
  const id = useId()
  const [target, setTarget] = useState<PeekTarget | null>(null)
  const [hover, setHover] = useState<string>()
  const timer = useRef<number | undefined>(undefined)
  const hold = useCallback(() => window.clearTimeout(timer.current), [])
  const hide = useCallback(() => { hold(); setHover(undefined); setTarget(null) }, [hold])
  const leave = () => {
    hold()
    setHover(undefined)
    timer.current = window.setTimeout(hide, 360)
  }
  const open = (group: Group | null, row?: Row) => { hide(); onOpen(group, row) }
  const pin = (group: Group, row?: Row) => { hide(); onSelect(group, row) }
  const trace = (group: Group) => { hide(); setHover(group.key) }
  function trigger(group: Group | null, row?: Row) {
    const active = target && target.group === group && target.row === row
    const show = (anchor: HTMLElement) => {
      hold()
      setHover(group?.key)
      if (!active) timer.current = window.setTimeout(() => {
        if (anchor.isConnected) setTarget({ anchor, group, row })
      }, 180)
    }
    return {
      "aria-describedby": active ? id : undefined,
      "aria-haspopup": "dialog" as const,
      onClick: () => open(group, row),
      onPointerEnter: (e: PointerEvent) => {
        if (!e.buttons && e.pointerType !== "touch") show(e.currentTarget as HTMLElement)
      },
      onPointerLeave: leave,
      onFocus: (e: React.FocusEvent<HTMLButtonElement>) => {
        if (e.currentTarget.matches(":focus-visible")) show(e.currentTarget)
      },
      onBlur: () => { if (!document.getElementById(id)?.matches(":hover")) leave() },
    }
  }
  useEffect(() => {
    const outside = (e: Event) => {
      if (!(e.target instanceof Node && document.getElementById(id)?.contains(e.target))) hide()
    }
    document.addEventListener("pointerdown", outside, true)
    document.addEventListener("scroll", outside, true)
    return () => {
      hold()
      document.removeEventListener("pointerdown", outside, true)
      document.removeEventListener("scroll", outside, true)
    }
  }, [hide, hold, id])
  return { trigger, hide, hold, leave, open, pin, trace, id, target, hover }
}

const reset: Camera = { x: 0, y: 0, zoom: 1 }
const arrows: Record<string, [number, number]> = {
  ArrowLeft: [32, 0], ArrowRight: [-32, 0], ArrowUp: [0, 32], ArrowDown: [0, -32],
}

function useCanvas(expanded: boolean, hide: () => void) {
  const ref = useRef<HTMLDivElement>(null)
  const [{ width, height }, resize] = useState({ width: 0, height: 0 })
  const [camera, move] = useState(reset)
  const drag = useRef<{ id: number; x: number; y: number; camera: Camera; moved: boolean } | null>(null)
  const adjust = useCallback((next: (cam: Camera) => Camera) => {
    hide()
    move(old => {
      const { x, y, zoom } = next(old)
      const limit = .5 * zoom + .25
      return {
        zoom,
        x: Math.max(-width * limit, Math.min(width * limit, x)),
        y: Math.max(-height * limit, Math.min(height * limit, y)),
      }
    })
  }, [width, height, hide])

  useLayoutEffect(() => {
    const canvas = ref.current!
    const measure = () => {
      hide()
      // Switching to the list hides the graph. Keep pages and camera intact.
      if (canvas.clientWidth && canvas.clientHeight) resize({ width: canvas.clientWidth, height: canvas.clientHeight })
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(canvas)
    return () => observer.disconnect()
  }, [expanded, hide])

  useEffect(() => {
    const canvas = ref.current!
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      const r = canvas.getBoundingClientRect()
      const x = (e.clientX - r.left - r.width / 2) * canvas.clientWidth / r.width
      const y = (e.clientY - r.top - r.height / 2) * canvas.clientHeight / r.height
      const factor = Math.exp(-Math.min(120, Math.max(-120, e.deltaY)) * .002)
      adjust(cam => zoomCamera(cam, cam.zoom * factor, { x, y }))
    }
    canvas.addEventListener("wheel", wheel, { passive: false })
    return () => canvas.removeEventListener("wheel", wheel)
  }, [adjust, expanded])

  const fit = () => adjust(() => reset)
  const zoomBy = (by: number) => adjust(cam => zoomCamera(cam, cam.zoom + by, { x: 0, y: 0 }))
  function onKeyDown(e: KeyboardEvent) {
    if (e.altKey || e.metaKey || e.ctrlKey || e.nativeEvent.isComposing) return
    const delta = arrows[e.key]
    if (delta) adjust(c => ({ ...c, x: c.x + delta[0], y: c.y + delta[1] }))
    else if (e.key === "0") fit()
    else if (["+", "=", "-"].includes(e.key)) zoomBy(e.key === "-" ? -.2 : .2)
    else return
    e.preventDefault()
  }
  function onPointerDown(e: PointerEvent<HTMLDivElement>) {
    if (e.button !== 0 || !e.isPrimary) return
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, camera, moved: false }
    // Capture on the original element so a simple press still activates its button.
    if (e.target instanceof Element) e.target.setPointerCapture(e.pointerId)
  }
  function onPointerMove(e: PointerEvent<HTMLDivElement>) {
    const d = drag.current
    if (!d || d.id !== e.pointerId || !e.buttons) return
    const dx = e.clientX - d.x, dy = e.clientY - d.y
    if (!d.moved && Math.hypot(dx, dy) < 4) return
    d.moved = true
    const scale = e.currentTarget.clientWidth / e.currentTarget.getBoundingClientRect().width
    adjust(() => ({ ...d.camera, x: d.camera.x + dx * scale, y: d.camera.y + dy * scale }))
  }
  function onClickCapture(e: React.MouseEvent) {
    if (drag.current?.moved && e.detail) e.stopPropagation()
    drag.current = null
  }
  return { width, height, camera, fit, zoomBy, handlers: { ref, onKeyDown, onPointerDown, onPointerMove, onClickCapture } }
}

function includesEntry(row: Row, entry?: string) {
  return !!entry && (row.out?.key === entry || row.in?.key === entry)
}

function Labels({ self, group, selectedEntry, angle, trigger }: {
  self: CharacterRecord
  group: Group
  selectedEntry?: string
  angle: number
  trigger: ReturnType<typeof usePeek>["trigger"]
}) {
  const pages = pageLabels(group.sets)
  const busy = useContext(SyncingEntries)
  const [index, setIndex] = useState(0)
  const activePage = pages.findIndex(page => page.some(row => includesEntry(row, selectedEntry)))
  const [previous, setPrevious] = useState(-1)
  if (activePage !== previous) {
    setPrevious(activePage)
    if (activePage >= 0) setIndex(activePage)
  }
  const page = Math.min(index, pages.length - 1)
  return <>
    {pages[page].map((row, i) => <button key={i} type="button" data-graph-tag={row.label} aria-pressed={includesEntry(row, selectedEntry)}
      aria-label={caption(self.name, group, row) + "，" + (isSyncing(row, busy) ? "同步中" : row.label)} {...trigger(group, row)}>
      <Tag row={row} angle={angle} />
    </button>)}
    {pages.length > 1 && <span className="crg-pages">
      <button type="button" aria-label="上一页关系" onClick={() => setIndex((page + pages.length - 1) % pages.length)}><ChevronLeft /></button>
      <span aria-live="polite">{page + 1} / {pages.length}</span>
      <button type="button" aria-label="下一页关系" onClick={() => setIndex((page + 1) % pages.length)}><ChevronRight /></button>
    </span>}
  </>
}

function personLabel(group: Group) {
  const from = group.rows.some(row => row.out)
  const to = group.rows.some(row => row.in)
  return group.name + "，" + (from && to ? "双方记录" : from ? "本方发出" : "对方发出")
}

export function Graph({
  self, groups, selected, selectedEntry, onOpen, onAdd, onSelect, readOnly, active = true,
  syncStatus, syncMarks, pending, syncing, expanded, onToggleExpand, quickTools, empty,
}: Props) {
  const busy = useContext(SyncingEntries)
  const [overview, setOverview] = useState(true)
  const [cursor, setCursor] = useState(0)
  const expandButton = useRef<HTMLButtonElement>(null)
  const peek = usePeek(onOpen, onSelect)
  useEffect(() => { peek.hide() }, [active, groups, peek.hide])
  const { width, height, camera, fit, zoomBy, handlers } = useCanvas(expanded, peek.hide)
  const size = width < 430 ? 4 : 6
  const dense = overview && groups.length > size
  const perPage = dense ? 64 : size
  const pages = Math.ceil(groups.length / perPage)
  const selection = groups.findIndex(g => g.key === selected)
  const [lastSelection, setLastSelection] = useState(-1)
  if (lastSelection !== selection) {
    setLastSelection(selection)
    if (selection >= 0) setCursor(selection)
  }
  const page = Math.max(0, Math.min(pages - 1, Math.floor(cursor / perPage)))
  const visible = useMemo(() => groups.slice(page * perPage, (page + 1) * perPage), [groups, page, perPage])
  const layout = useMemo(() => width && height && visible.length
    ? layoutGraph(visible, width, height, dense, self.name) : null, [visible, width, height, dense, self.name])
  const toggle = () => {
    fit()
    onToggleExpand()
    requestAnimationFrame(() => expandButton.current?.focus({ preventScroll: true }))
  }
  const mode = (all: boolean) => {
    setOverview(all)
    setCursor(Math.max(0, selection))
    fit()
  }
  const changePage = (step: number) => {
    onSelect()
    setCursor((page + step) * perPage)
    fit()
  }
  const pinned = visible.find(group => group.key === selected)
  const pinnedRow = pinned?.rows.find(row => includesEntry(row, selectedEntry))
  const highlighted = peek.hover ?? peek.target?.group?.key ?? pinned?.key
  const summary = pinned ?? visible.find(group => group.key === highlighted)
  const names = summary?.rows.map(row => row.label).join(" · ")

  // The graph remains inside its tab. Esc may originate on the caption or body,
  // but a dialog, quick search or another panel must be able to consume it first.
  const escape = useEffectEvent((e: globalThis.KeyboardEvent) => {
    if (e.key !== "Escape" || e.defaultPrevented || e.isComposing || e.repeat || !active) return
    if (e.altKey || e.metaKey || e.ctrlKey || e.shiftKey) return
    const graph = expandButton.current?.closest(".crg")
    if (!graph || graph.closest("[inert],[hidden]") || !(e.target instanceof Element)) return
    if (!expanded && !graph.contains(e.target) && !peek.target) return
    // Portal focus can lag a frame behind opening a dialog or a menu.
    if (document.querySelector('[role=dialog],[role=alertdialog],[role=menu][data-open],[role=listbox][data-open]')) return
    if (e.target.closest('input,select:open,textarea,[contenteditable=true],[role=dialog],[role=alertdialog],[role=menu],[role=listbox]')) return
    if (peek.target) peek.hide()
    else if (pinned) { peek.hide(); onSelect() }
    else if (expanded) toggle()
    else return
    e.preventDefault()
  })
  useEffect(() => {
    if (!active) return
    document.addEventListener("keydown", escape)
    return () => document.removeEventListener("keydown", escape)
  }, [active])

  return <section className="crg" aria-label="人物关系图谱" data-expanded={expanded || undefined}>
    <header>
      <div className="crg-population">
        <span><UsersRound />{groups.length} 位相关人物</span>
        {pages > 1 && <span className="crg-pager">
          <button type="button" aria-label="上一组" disabled={!page} onClick={() => changePage(-1)}><ChevronLeft /></button>
          <span aria-live="polite">{page + 1} / {pages}</span>
          <button type="button" aria-label="下一组" disabled={page === pages - 1} onClick={() => changePage(1)}><ChevronRight /></button>
        </span>}
      </div>
      {syncStatus}
      <div className="crg-tools">
        {groups.length > size && <span className="crg-modes">
          <button type="button" aria-pressed={overview} onClick={() => mode(true)}><Orbit />全景</button>
          <button type="button" aria-pressed={!overview} onClick={() => mode(false)}><GroupIcon />分组</button>
        </span>}
        {expanded && quickTools}
        <button ref={expandButton} type="button" aria-pressed={expanded} onClick={toggle} title={expanded ? "收起画布" : "展开画布"}>
          {expanded ? <><Minimize />收起画布</> : <><Maximize />展开画布</>}
        </button>
      </div>
    </header>
    <div className="crg-window" data-graph-canvas="" tabIndex={0}
      aria-label="人物关系画布，拖动平移，滚轮缩放，按 0 复位" {...handlers}
      onClick={e => {
        if (e.target instanceof Element && !e.target.closest("button,.crg-hit")) onSelect()
      }}>
      {!groups.length && <div className="crg-empty">
        {empty ?? (syncing ? <><Avatar name={self.name} person={self} /><strong>{self.name}</strong></> : <>
          <Network />
          <strong>还没有人物关系</strong>
          {!readOnly && <button type="button" onClick={onAdd}><Plus />添加第一段关系</button>}
        </>)}
      </div>}
      {layout && <div className="crg-camera" data-dense={dense} style={{
        fontSize: layout.unit, transform: `translate3d(${camera.x}px, ${camera.y}px, 0) scale(${camera.zoom})`,
      }}>
        <svg aria-hidden="true" className="crg-lines" viewBox={[-layout.w / 2, -layout.h / 2, layout.w, layout.h].join(" ")}>
          {layout.points.map((point, i) => {
            const group = visible[i]
            const distance = Math.hypot(point.x, point.y)
            const start = (layout.center + .35) / distance, end = 1 - (layout.r + .35) / distance
            const line = { x1: point.x * start, y1: point.y * start, x2: point.x * end, y2: point.y * end }
            const traced = highlighted === group.key
            return <g key={group.key} data-active={traced} data-added={syncMarks?.get(group.key) || undefined}
              data-syncing={group.rows.some(row => isSyncing(row, busy)) || undefined}>
              <line {...line} className="crg-hit" onClick={() => peek.pin(group, group.rows[0])}
                onPointerEnter={e => { if (!e.buttons && e.pointerType !== "touch") peek.trace(group) }}
                onPointerLeave={peek.hide} />
              <line {...line} className="crg-wire" />
              {traced && group.rows.some(row => row.out) && <line {...line} pathLength={100} className="crg-flow" data-dir="out" />}
              {traced && group.rows.some(row => row.in) && <line {...line} pathLength={100} className="crg-flow" data-dir="in" />}
            </g>
          })}
        </svg>
        <button type="button" className="crg-node crg-center" style={{ width: layout.center * 2 + "em" }}
          aria-label={self.name + "，当前人物"} {...peek.trigger(null)}>
          <Avatar name={self.name} person={self} /><b>{layout.centerName.map((line, i) => <span key={i}>{line}</span>)}</b>
        </button>
        {layout.points.map(({ x, y, tag, offset, name }, i) => {
          const group = visible[i]
          return <div className="crg-pair" key={group.key} data-active={highlighted === group.key}
            data-pending={pending?.has(group.key) || undefined} data-changed={syncMarks?.has(group.key) || undefined}>
            <button type="button" className="crg-node" data-graph-node={group.key} data-above={offset < 0}
              style={{ left: layout.w / 2 + x + "em", top: layout.h / 2 + y + "em", width: layout.r * 2 + "em" }}
              aria-pressed={selected === group.key} aria-label={personLabel(group)} {...peek.trigger(group)}>
              <Avatar person={group.person} name={group.name} /><b>{name.map((line, i) => <span key={i}>{line}</span>)}</b>
            </button>
            <div role="group" aria-label={group.name + "，" + group.sets.length + " 段关系"} className="crg-stack"
              style={{ left: layout.w / 2 + tag.x + "em", top: layout.h / 2 + tag.y + "em", width: tag.w * 2 + "em" }}>
              <Labels self={self} group={group} selectedEntry={selectedEntry}
                angle={Math.atan2(y, x) * 180 / Math.PI} trigger={peek.trigger} />
            </div>
          </div>
        })}
      </div>}
    </div>
    <footer>
      <span className="crg-legend"><span>本方发出</span><span>对方发出</span><span>双向关系</span></span>
      {summary && <div className="crg-selection">
        <b>{summary.name}</b>
        <span title={names}>{names}</span>
        {pinned && <button type="button" onClick={() => peek.open(pinned, pinnedRow)}>查看详情<ChevronRight /></button>}
      </div>}
      <span className="crg-zoom">
        <button type="button" aria-label="缩小" disabled={camera.zoom <= .4} onClick={() => zoomBy(-.2)}><Minus /></button>
        <button type="button" aria-label="还原缩放与位置" onClick={fit}>{Math.round(camera.zoom * 100)}%</button>
        <button type="button" aria-label="放大" disabled={camera.zoom >= 3} onClick={() => zoomBy(.2)}><Plus /></button>
        <button type="button" aria-label="适应画布" onClick={fit}><Scan /></button>
      </span>
    </footer>
    {active && peek.target && <Peek target={peek.target} self={self} id={peek.id} hold={peek.hold} leave={peek.leave}
      open={() => peek.target && peek.open(peek.target.group, peek.target.row)} />}
  </section>
}
