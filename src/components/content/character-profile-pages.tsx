"use client"

import { useEffect, useRef, useState, type ReactNode } from "react"
import {
  Brain, ChevronDown, Coffee, Compass, Expand, Heart, ImagePlus, MessagesSquare,
  PencilLine, ScrollText, Shirt, SlidersHorizontal, Swords, Target, type LucideIcon,
} from "lucide-react"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { MarkdownEditor } from "@/components/editor/MarkdownEditor"
import { floatingOwner } from "@/lib/desktop/floating-layers"
import { ALIAS_MAX, ALIASES_MAX } from "@/lib/aliases"
import { PERSONALITY_TAGS_MAX, PERSONALITY_TAG_MAX } from "@/lib/personality-tags"

import { BubbleInput } from "./BubbleInput"
import { BeliefsFields, BigFiveSlider, MotivationsEditor } from "./character-fields"
import { profileText, type CharacterForm, type TextField } from "./character-profile-form"
import { CharacterField } from "./CharacterField"
import { compactSettingMarkdownProps } from "./setting-markdown"
import { AvatarPlaceholder, PortraitPlaceholder } from "./CharacterImagePlaceholder"
import { CroppedImage } from "./CroppedImage"
import { EntityAttributesEditor, useAttributeDefinitions } from "./EntityAttributesEditor"
import { CHARACTER_ROLE_LABELS } from "./labels"
import { normalizeCrop, type CharacterRecord, type EntityAttributeItem } from "./types"

interface ProfileProps {
  novelId: string
  form: CharacterForm
  update: (patch: Partial<CharacterForm>, immediate?: boolean) => void
  onBlurSave: () => void
  readOnly: boolean
}

export function ProfileImage({ person, kind, readOnly }: {
  person: CharacterRecord; kind: "avatar" | "portrait"; readOnly: boolean
}) {
  const [failed, setFailed] = useState<string | null>(null)
  const portrait = kind === "portrait"
  const src = portrait ? person.portraitUrl : person.avatarUrl
  const loaded = src && src !== failed
  return <>
    <span className={loaded ? "absolute inset-0" : "character-placeholder"} onError={() => setFailed(src ?? null)}>
      {loaded ? <CroppedImage src={src} crop={normalizeCrop(portrait ? person.portraitCrop : person.avatarCrop)}
        alt={person.name + (portrait ? "立绘" : "头像")} />
        : portrait ? <PortraitPlaceholder /> : <AvatarPlaceholder name={person.name} />}
    </span>
    {portrait && <span className="character-stamp" data-empty={!loaded || undefined} data-readonly={readOnly || undefined}>
      {loaded ? <><Expand />立绘</> : <>{!readOnly && <ImagePlus />}<span>{readOnly ? "暂无立绘" : "生成立绘"}</span></>}
    </span>}
  </>
}

function Group({ name, icon: Icon, children, sheet }: { name: string; icon: LucideIcon; children: ReactNode; sheet?: boolean }) {
  return (
    <details open className="character-group" data-character-section={name}>
      <summary>
        <Icon aria-hidden />
        <span>{name}</span>
        <ChevronDown className="ml-auto" aria-hidden />
      </summary>
      <div className={sheet ? "character-sheet" : "flex flex-col gap-4"}>{children}</div>
    </details>
  )
}

function Prose({ field, form, update, novelId, readOnly, placeholder, ...props }: ProfileProps & {
  field: TextField; hideLabel?: boolean; placeholder?: string
}) {
  const { label, max } = profileText[field]
  return (
    <CharacterField {...props} label={label} max={max} value={form[field]} readOnly={readOnly}>
      <MarkdownEditor {...compactSettingMarkdownProps(novelId)} value={form[field]} readOnly={readOnly}
        onChange={value => update({ [field]: value })} placeholder={placeholder ?? `点击填写${label}`} />
    </CharacterField>
  )
}

function Tokens({ field, form, update, readOnly }: ProfileProps & { field: "aliases" | "personalityTags" }) {
  const aliases = field === "aliases"
  const label = aliases ? "别名" : "性格标签"
  return (
    <div className="character-tags">
      <span className="character-field-label">{label}</span>
      {readOnly
        ? <span className="text-sm break-all">{form[field].join("、") || "未填写"}</span>
        : <BubbleInput value={form[field]} onChange={value => update({ [field]: value }, true)}
            max={aliases ? ALIASES_MAX : PERSONALITY_TAGS_MAX}
            itemMaxLength={aliases ? ALIAS_MAX : PERSONALITY_TAG_MAX}
            placeholder={`＋ 添加${label}`} ariaLabel={label} variant="bare" />}
    </div>
  )
}

type Fact = "age" | "gender" | "occupation" | "height" | "weight" | "build" | "faceShape"
function Facts({ fields, form, readOnly, update, onBlurSave }: ProfileProps & { fields: [Fact, string][] }) {
  return <div className="character-facts" data-four={fields.length === 4 || undefined}>
    {fields.map(([field, name]) => (
      <label key={field}>
        <span className="character-field-label">{name}</span>
        <input className="character-inline" readOnly={readOnly} value={form[field]} aria-label={name}
          onChange={e => update({ [field]: e.target.value })} onBlur={onBlurSave}
          maxLength={field === "occupation" ? 100 : 50} placeholder={readOnly ? "未填写" : "待填写"} />
      </label>
    ))}
  </div>
}

function longBio(text: string) {
  return text.length > 90 || text.split("\n").length > 3
}

function bioExcerpt(text: string) {
  return text.replace(/!?(?:\[([^\]]*)\])\([^)]*\)/g, "$1")
    .replace(/^\s*(?:#+|>|[-*])\s+/gm, "").replace(/[*~`]/g, "").replace(/\n+/g, "　").trim()
}

function Biography(props: ProfileProps) {
  const { form: { bio }, readOnly } = props
  const editor = useRef<HTMLDivElement>(null)
  // 第一次打开时才加载编辑器。收起时保留实例，输入跨过长短阈值也不重置光标或撤销历史。
  const [mode, setMode] = useState<"inline" | "full" | "closed" | null>(null)
  const open = mode === "inline" || mode === "full"
  const long = longBio(bio)
  const reveal = (focus: boolean) => {
    setMode(long ? "full" : "inline")
    requestAnimationFrame(() => {
      const area = editor.current
      if (!area || area.hidden) return
      area.scrollIntoView({ block: "nearest" })
      if (focus) {
        // 代码和分屏由 Monaco 接收输入，分屏右侧的预览只读。
        const code = area.querySelector<HTMLElement>(".monaco-editor :is(.native-edit-context, .inputarea)")
        const input = code ?? area.querySelector<HTMLElement>(".cm-content")
        input?.focus({ preventScroll: true })
      }
    })
  }
  useEffect(() => {
    if (!open) return
    // 等点击落到目标上再收起，防止在按下鼠标时移动下一个字段。菜单和选区工具可能挂在 body 上。
    const outside = (event: MouseEvent) => {
      const area = editor.current
      const target = event.target
      if (!area || !(target instanceof Element) || area.contains(target) || area.contains(floatingOwner(target))) return
      const menu = target.closest('[role="menu"]')
      if (menu?.id && area.querySelector(`[aria-controls="${CSS.escape(menu.id)}"]`)) return
      setMode("closed")
    }
    document.addEventListener("click", outside, true)
    return () => document.removeEventListener("click", outside, true)
  }, [open])
  const placeholder = "用一两句话概括这个人的故事…"
  return (
    <div className="character-bio grid gap-2" data-full={mode === "full" || undefined}>
      <div className="flex flex-wrap items-center justify-between gap-1">
        <span className={mode === "full" ? "font-serif text-lg font-semibold" : "character-field-label"}>角色简介</span>
        {open && <button className="character-link" onClick={() => setMode("closed")}>
          <ChevronDown className="rotate-180" />收起全文
        </button>}
      </div>
      {!open && (
        <button className="character-excerpt" onClick={() => reveal(!readOnly)} data-character-summary
          title={readOnly ? undefined : "编辑简介"} disabled={readOnly && !bio}>
          {bioExcerpt(bio) || (bio ? "查看简介" : readOnly ? "未填写" : placeholder)}
        </button>
      )}
      {mode !== null && <div ref={editor} hidden={!open}>
        <Prose {...props} hideLabel field="bio" placeholder={placeholder} />
      </div>}
      {!open && long && (
        <div className="flex flex-wrap gap-4">
          <button className="character-link" onClick={() => reveal(false)}><ChevronDown />展开全文</button>
          {!readOnly && <button className="character-link" onClick={() => reveal(true)}><PencilLine />编辑简介</button>}
        </div>
      )}
    </div>
  )
}

const groups = ["人物描述", "外貌与衣着", "偏好与习惯", "言谈与对白"]

export function IdentityPage({ person, viewPortrait, ...props }: ProfileProps & {
  person: CharacterRecord; viewPortrait: () => void
}) {
  const { form, update, onBlurSave, readOnly } = props
  const root = useRef<HTMLDivElement>(null)
  const jump = (name: string) => {
    const section = root.current?.querySelector<HTMLDetailsElement>(`[data-character-section="${name}"]`)
    if (!section) return
    section.open = true
    section.scrollIntoView({ block: "start" })
  }
  return (
    <div className="character-stack" ref={root}>
      <div className="character-hero">
        <div className="character-basics">
          <div className="character-name-row">
            <input className="character-inline" aria-label="姓名" placeholder="姓名" maxLength={50}
              value={form.name} onBlur={onBlurSave} readOnly={readOnly}
              onChange={e => update({ name: e.target.value })} />
            <Select value={form.roleType} disabled={readOnly}
              onValueChange={v => { if (v) update({ roleType: v }, true) }}>
              <SelectTrigger aria-label="角色类型" size="sm" className="character-role-select">
                <SelectValue>{CHARACTER_ROLE_LABELS[form.roleType]}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {Object.entries(CHARACTER_ROLE_LABELS).map(([value, label]) => (
                  <SelectItem key={value} value={value}>{label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Facts {...props} fields={[["age", "年龄"], ["gender", "性别"], ["occupation", "职业 / 身份"]]} />
          <Tokens {...props} field="aliases" />
        </div>
        <button className="character-portrait"
          aria-label="查看立绘" onClick={viewPortrait}>
          <ProfileImage person={person} kind="portrait" readOnly={readOnly} />
        </button>
        <Biography {...props} />
      </div>
      <nav aria-label="身份与外在分组" className="character-nav">
        {groups.map(name => <button key={name} onClick={() => jump(name)}>{name}</button>)}
      </nav>
      <Group name={groups[0]} icon={ScrollText}>
        <Prose {...props} field="personality" hideLabel placeholder="性格底色、行事风格、内在矛盾…" />
      </Group>
      <Group name={groups[1]} icon={Shirt}>
        <div className="character-sheet">
          <Facts {...props} fields={[["height", "身高"], ["weight", "体重"], ["build", "身材"], ["faceShape", "脸型"]]} />
        </div>
        <Prose {...props} field="appearance" />
        <Prose {...props} field="clothing" />
      </Group>
      <Group name={groups[2]} icon={Coffee}>
        <Prose {...props} field="tastes" />
        <Prose {...props} field="habits" />
      </Group>
      <Group name={groups[3]} icon={MessagesSquare}>
        <Prose {...props} field="catchphrase" />
        <Prose {...props} field="dialogueStyle" />
        <Prose {...props} field="sampleDialogue" />
      </Group>
    </div>
  )
}

export function PsychePage(props: ProfileProps) {
  const { form, update, onBlurSave, readOnly } = props
  return (
    <div className="character-stack">
      <Group name="性格画像" icon={Brain} sheet>
        <Tokens {...props} field="personalityTags" />
        <div>
          <div className="character-field-label mb-3">性格五维</div>
          <BigFiveSlider value={form.bigFive} readOnly={readOnly}
            onChange={bigFive => update({ bigFive })} onCommit={onBlurSave} />
        </div>
      </Group>
      <Group name="核心动机" icon={Target} sheet>
        <MotivationsEditor value={form.motivations} readOnly={readOnly}
          onChange={(motivations, immediate) => update({ motivations }, immediate)} onBlurSave={onBlurSave} />
      </Group>
      <Group name="欲望与恐惧" icon={Heart}>
        <Prose {...props} field="desires" />
        <Prose {...props} field="fears" />
      </Group>
      <Group name="观念" icon={Compass}>
        <BeliefsFields novelId={props.novelId} value={form.beliefs} readOnly={readOnly}
          onChange={(key, text) => update({ beliefs: { ...form.beliefs, [key]: text } })} onBlurSave={onBlurSave} />
      </Group>
    </div>
  )
}

function AttributeList({ novelId, items }: { novelId: string; items: EntityAttributeItem[] }) {
  const { data } = useAttributeDefinitions(novelId)
  if (!items.length) return <span className="text-sm text-muted-foreground">暂未添加属性</span>
  return <dl className="grid gap-3">
    {items.map(attr => <div key={attr.definitionId}>
      <dt className="character-field-label">{data?.definitions.find(d => d.id === attr.definitionId)?.name || "未命名属性"}</dt>
      <dd className="text-sm whitespace-pre-wrap break-words">{attr.value}</dd>
    </div>)}
  </dl>
}

export function AbilityPage(props: ProfileProps) {
  const { novelId } = props
  return (
    <div className="character-stack">
      <Group name="能力总述" icon={Swords}>
        <Prose {...props} field="abilities" hideLabel placeholder="写下擅长的本事、使用条件与限制…" />
      </Group>
      <Group name="自定义属性" icon={SlidersHorizontal} sheet>
        {props.readOnly
          ? <AttributeList novelId={novelId} items={props.form.attributes} />
          : <EntityAttributesEditor novelId={novelId} target="CHARACTER" variant="grid"
              value={props.form.attributes} onChange={attributes => props.update({ attributes })}
              onBlurSave={props.onBlurSave} />}
      </Group>
    </div>
  )
}
