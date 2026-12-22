"use client"

import { useRef, useState, type ReactNode } from "react"
import { ArrowLeft, ArrowRight, ArrowRightLeft, Check, Trash2 } from "lucide-react"
import { MarkdownEditor } from "@/components/editor/MarkdownEditor"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { relationshipRule } from "@/lib/relationship-rules"
import { CharacterField } from "../CharacterField"
import { compactSettingMarkdownProps } from "../setting-markdown"
import { normalizeRelationships, type CharacterRecord } from "../types"
import {
  directions,
  type Direction,
  type Draft,
  type Entry,
  type Field,
  type Row,
  type Group,
  type Sides,
  type Target,
} from "./model"
import { Avatar, Stack } from "./Tags"

type Mode = Direction | "both"
const modes = [
  ["out", "本方发出", ArrowRight],
  ["in", "对方发出", ArrowLeft],
  ["both", "双向关系", ArrowRightLeft],
] as const

export type Edit = { target?: Target; old?: Sides; side?: Direction; remove?: Entry }
export type Commit = (target: Target, draft: Draft, old?: Sides) => Promise<void>

export function Modal({
  title,
  children,
  close,
  footer,
  compact = false,
}: {
  title: string
  children: ReactNode
  close: () => void
  footer: ReactNode
  compact?: boolean
}) {
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close()
      }}
    >
      <DialogContent forceOverlay className={"rel-modal " + (compact ? "rel-confirm" : "")}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <div className="rel-modal-body">{children}</div>
        <DialogFooter>{footer}</DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function inputFor(e?: Entry): Field {
  return { name: e?.name ?? "", description: e?.item.description ?? "" }
}

function preview(fields: Record<Direction, Field>, mode: Mode, linked: boolean): Row[] {
  const rows = directions
    .filter((dir) => mode === "both" || mode === dir)
    .map((dir): Row => {
      const raw = fields[dir].name.trim()
      const rule = relationshipRule(raw)
      return {
        label: (rule.reverse && !linked ? raw : rule.name) || (dir === "out" ? "本方记录" : "对方记录"),
        dir: rule.reverse && linked ? (dir === "out" ? "in" : "out") : dir,
      }
    })
  if (rows.length === 2 && (rows[0].label === rows[1].label ||
    ["同事", "同僚"].includes(rows[0].label) && ["同事", "同僚"].includes(rows[1].label)))
    return [{ label: rows[0].label === rows[1].label ? rows[0].label : "同僚",
      dir: rows[0].dir === rows[1].dir ? rows[0].dir : "both" }]
  return rows
}

function Person({ name, person }: Target) {
  return (
    <span className="rel-party">
      <span>
        <Avatar name={name} person={person} />
      </span>
      <strong title={name}>{name}</strong>
    </span>
  )
}

export function RelationEditor({
  edit,
  self,
  people,
  groups,
  close,
  commit,
}: {
  edit: Edit
  groups: Group[]
  self: CharacterRecord
  people: CharacterRecord[]
  close: () => void
  commit: Commit
}) {
  const { old, remove } = edit
  const paired = !!(old?.out && old.in)
  const [chosen, choose] = useState(edit.target?.person?.id ?? "")
  const [text, setText] = useState(edit.target?.name ?? "")
  const person = people.find((p) => p.id === chosen)
  const target = edit.target ?? { name: person?.name ?? text.trim(), person }
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [confirm, setConfirm] = useState(false)
  const [primary, setPrimary] = useState<Direction>(old?.in && !old.out ? "in" : "out")
  const [partner, setPartner] = useState<Entry>()
  const [hasBoth, setHasBoth] = useState(paired)
  const drafts = useRef(
    new Map<
      string,
      { fields: Record<Direction, Field>; mode: Mode; primary: Direction; paired: boolean; partner?: Entry }
    >()
  )
  const available = (dir: Direction) => {
    const owner = dir === "out" ? self : target.person
    return !!owner && (!!old?.[dir] || normalizeRelationships(owner.relationships).length < 50 ||
      !!target.person && groups.some(g => g.person?.id === target.person?.id && g.sets.some(s => s[dir]?.name)))
  }
  const [mode, setMode] = useState<Mode>(() =>
    paired ? "both" : old?.in ? "in" : old?.out || available("out") || !target.person ? "out" : "in"
  )
  const [fields, setFields] = useState(() => ({ out: inputFor(old?.out), in: inputFor(old?.in) }))
  const base: Direction = hasBoth || mode === "both" || old ? primary : mode
  const opposite: Direction = base === "out" ? "in" : "out"
  const main = fields[mode === "both" ? base : mode]
  const label = main.name.trim()
  const candidate = hasBoth
    ? partner
    : !paired && label && chosen
      ? groups.find((g) => g.person?.id === chosen)?.sets.find((s) => !s[base] && s[opposite]?.name === label)?.[
          opposite
        ]
      : undefined
  const canPair = (dir: Direction) => available(dir) || (dir === opposite && !!candidate)
  function changePerson(next: string) {
    drafts.current.set(chosen, { fields, mode, primary, paired: hasBoth, partner })
    const saved = drafts.current.get(next)
    choose(next)
    setError("")
    setPrimary(saved?.primary ?? "out")
    setFields(saved?.fields ?? { out: !chosen ? fields.out : inputFor(), in: inputFor() })
    setPartner(saved?.partner)
    setHasBoth(!!saved?.paired)
    setMode(saved?.mode ?? (!next || available("out") ? "out" : "in"))
  }
  function switchMode(next: Mode) {
    // When moving a single record, carry its contents along. Switching back from
    // a two-sided draft keeps both inputs intact until the author commits.
    if (mode !== "both" && next !== "both" && !paired && !hasBoth) setFields({ ...fields, [next]: fields[mode] })
    if (next === "both" && !hasBoth) {
      setPartner(candidate)
      setPrimary(base)
      setFields({
        ...fields,
        [base]: main,
        [opposite]: candidate ? inputFor(candidate) : { name: main.name, description: "" },
      })
      setHasBoth(true)
    }
    setError("")
    setMode(next)
  }
  const namedPeers = !target.person && !old?.out?.item.characterId
    ? people.filter(p => p.name.trim() === target.name.trim())
    : []
  const linked = !!target.person || (namedPeers.length === 1 && namedPeers[0].id !== self.id)
  const rows = preview(fields, mode, linked)
  const active = directions.filter((d) => mode === "both" || mode === d)
  const invalid = active.some(
    (d) =>
      !(mode === "both" ? canPair(d) : available(d)) ||
      fields[d].description.length > 500 ||
      Array.from(fields[d].name.trim()).length > 6
  )
  const update = (dir: Direction, patch: Partial<Field>) => {
    setError("")
    setFields((current) => ({ ...current, [dir]: { ...current[dir], ...patch } }))
  }
  const discarded = paired && mode !== "both" ? old?.[mode === "in" ? "out" : "in"] : undefined
  const save = async () => {
    if (busy) return
    setBusy(true)
    try {
      const draft: Draft = {}
      if (!remove) for (const dir of active) draft[dir] = fields[dir]
      await commit(target, draft, mode === "both" && partner ? { ...old, [opposite]: partner } : old)
      close()
    } catch (err) {
      setError(err instanceof Error ? err.message : "保存失败，请重试。")
      setConfirm(false)
      setBusy(false)
    }
  }
  const cancel = (handler: () => void) => (
    <Button variant="outline" onClick={handler}>
      取消
    </Button>
  )
  const alert = error && (
    <p role="alert" className="text-sm text-destructive">
      {error}
    </p>
  )
  if (remove)
    return (
      <Modal
        title="删除关系"
        close={close}
        compact
        footer={
          <>
            {cancel(close)}
            <Button variant="destructive" disabled={busy} onClick={save}>
              <Trash2 />
              确认删除
            </Button>
          </>
        }
      >
        <DialogDescription>
          确定删除{remove.owner.name}对{remove.owner.id === self.id ? target.name : self.name}的「
          {remove.name || "未命名关系"}」记录吗？只删除这一条，保留其他关系和人物资料。
        </DialogDescription>
        {alert}
      </Modal>
    )

  const nameInput = (dir: Direction) => {
    const title = (mode === "both" ? (dir === "out" ? self.name : target.name) + "的" : "") + "关系名称"
    return (
      <label key={dir} className="rel-field" data-side={mode === "both" ? dir : undefined}>
        <span>{title}</span>
        <Input
          value={fields[dir].name}
          onChange={(e) => update(dir, { name: e.target.value })}
          aria-label={title}
          placeholder="选填，最多 6 字"
          aria-invalid={Array.from(fields[dir].name.trim()).length > 6}
        />
        {Array.from(fields[dir].name.trim()).length > 6 && <small role="alert">最多 6 字</small>}
      </label>
    )
  }

  return (
    <Modal
      title={old ? "编辑关系" : "添加关系"}
      close={close}
      footer={
        <>
          <small className="mr-auto text-muted-foreground">
            {mode === "both"
              ? rows.length === 1
                ? "同名合并显示，介绍分别保留"
                : "名称不同，按方向分两行显示"
              : "由" + (mode === "out" ? self.name : target.name) + "记录"}
          </small>
          {cancel(close)}
          <Button
            disabled={busy || invalid || !target.name.trim() || target.name.length > 100}
            onClick={() => (discarded ? setConfirm(true) : save())}
          >
            <Check />
            {old ? "保存修改" : "添加关系"}
          </Button>
        </>
      }
    >
      {!edit.target && (
        <div className="rel-target-picker">
          <label className="rel-field">
            <span>关系对象</span>
            <select aria-label="关系对象" value={chosen} onChange={(e) => changePerson(e.target.value)}>
              <option value="">手动输入人物名称</option>
              {people
                .filter((p) => p.id !== self.id)
                .map((p, i) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                    {people.some((q) => q !== p && q.name === p.name)
                      ? " · " + [p.occupation, p.age, "第 " + (i + 1) + " 位"].filter(Boolean).join(" · ")
                      : ""}
                  </option>
                ))}
            </select>
          </label>
          {!chosen && (
            <label className="rel-field">
              <span>人物名称</span>
              <Input
                value={text}
                onChange={(e) => setText(e.target.value)}
                maxLength={100}
                placeholder="未建档人物"
              />
            </label>
          )}
        </div>
      )}
      <div className="rel-preview">
        <Person name={self.name} person={self} />
        <div>
          <Stack rows={rows} />
        </div>
        <Person name={target.name || "关系对象"} person={target.person} />
      </div>
      <div className={"rel-fields " + (mode === "both" ? "rel-dual" : "")}>
        <fieldset>
          <legend>关系方向</legend>
          <div className="rel-directions">
            {modes.map(([id, title, Icon]) => (
              <label key={id} data-side={id}>
                <input
                  type="radio"
                  name="relation-direction"
                  checked={mode === id}
                  onChange={() => switchMode(id)}
                  disabled={id === "both" ? !canPair("out") || !canPair("in") : !available(id)}
                />
                <Icon />
                {title}
              </label>
            ))}
          </div>
        </fieldset>
        {active.map(nameInput)}
      </div>
      {!target.person && (
        <small className="text-muted-foreground">选择已建档的角色后，可以记录对方发出或双向的关系。</small>
      )}
      {directions.map(
        (d) =>
          !canPair(d) &&
          (d === "out" || target.person) && (
            <small key={d} className="text-muted-foreground">
              {d === "out" ? self.name : target.name}已有 50 条记录，无法继续添加。
            </small>
          )
      )}
      {mode === "both" && partner && (
        <small className="text-muted-foreground">已载入{partner.owner.name}的同名记录，保存后将一并更新。</small>
      )}
      {active.map((d) => {
        const title = (mode === "both" ? (d === "out" ? self.name : target.name) + "的" : "") + "关系介绍"
        return (
          <CharacterField key={d} label={title} value={fields[d].description} max={500}>
            <MarkdownEditor
              {...compactSettingMarkdownProps(self.novelId)}
              value={fields[d].description}
              onChange={(description) => update(d, { description })}
              placeholder={"点击填写" + title}
            />
          </CharacterField>
        )
      })}
      <small className="text-muted-foreground">
        确认后，请在角色面板顶部点击「修改」再「发送」，由 AI 处理关联记录。关系名称和配对保存在本机。
      </small>
      {alert}
      {confirm && discarded && (
        <Modal
          title="改为单向关系"
          compact
          close={() => setConfirm(false)}
          footer={
            <>
              {cancel(() => setConfirm(false))}
              <Button variant="destructive" disabled={busy} onClick={save}>
                确认改为单向
              </Button>
            </>
          }
        >
          <DialogDescription>
            将移除{discarded.owner.name}的「{discarded.name || "未命名关系"}
            」记录及其介绍，保留另一方的记录。确认继续吗？
          </DialogDescription>
        </Modal>
      )}
    </Modal>
  )
}
