"use client"

import { useMemo, useRef, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  Brain, ContactRound, Ellipsis, Loader2, Network, Route, Sparkles, Swords, Trash2,
} from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog"
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import { buildTabId, useTabsStore, type CharacterImageKind } from "@/stores/tabs"
import { useStagedChangesStore } from "@/stores/staged-changes"

import { apiGet, apiSend } from "./api"
import { characterMaterial } from "./ai-flavor-material"
import { MaterialFlavorLayout, useMaterialFlavor } from "./MaterialFlavorLayout"
import { ArcTab } from "./character-arc/arc-tab"
import {
  CHARACTER_PANEL_TABS, cleanArcStages, cleanBeliefs, cleanMotivations,
  parseCharacterDraft, profileError, toForm, type CharacterForm, type CharacterPanelTab,
} from "./character-profile-form"
import { AbilityPage, IdentityPage, ProfileImage, PsychePage } from "./character-profile-pages"
import { DraftPreview } from "./character-profile-preview"
import { Relationships } from "./character-relations/Relationships"
import { assertCharacterWritable, latestRelationships, useCharacterDrafts } from "./character-relations/staging"
import { CHARACTER_ROLE_LABELS } from "./labels"
import type { ContentPanelProps } from "./registry"
import { normalizeCrop, type CharacterRecord } from "./types"
import { ImagePreview } from "./ImagePreview"
import { SaveStatusIndicator, useAutosave, useExternalSyncKey, useOwnSyncTokens } from "./use-autosave"

const tabInfo = {
  identity: [ContactRound, "身份 · 外在"],
  psyche: [Brain, "心理"],
  ability: [Swords, "能力"],
  arc: [Route, "弧线"],
  relation: [Network, "人物关系"],
} as const

function CharacterFormEditor({
  novelId,
  character,
  allCharacters,
  savedCharacters,
  trackVersion,
  tab,
  onTabChange,
  onSaved,
  onDeleted,
  onDirtyChange,
  readOnly,
}: {
  readOnly: boolean
  novelId: string
  character: CharacterRecord
  allCharacters: CharacterRecord[]
  savedCharacters: CharacterRecord[]
  trackVersion: (version: number) => void
  /** 子 Tab 受控：状态在上层 CharacterPanel（本组件按 id:version 重挂载，局部 state 会被重置） */
  tab: CharacterPanelTab
  onTabChange: (tab: CharacterPanelTab) => void
  onSaved: (version?: number) => void
  onDeleted: () => void
  onDirtyChange: (dirty: boolean) => void
}) {
  const closeTab = useTabsStore((s) => s.closeTab)
  const openTab = useTabsStore((s) => s.openTab)
  const queryClient = useQueryClient()
  const [form, renderForm] = useState<CharacterForm>(() => toForm(character))
  const formRef = useRef(form)
  const panel = useRef<HTMLDivElement>(null)
  const [image, setImage] = useState<CharacterImageKind | null>(null)
  const imageTitle = image === "avatar" ? "头像" : "立绘"
  const [saveError, setSaveError] = useState("")
  const pendingRelations = useRef<CharacterForm["relationships"] | null>(null)
  const validation = profileError(form, character)
  const staged = useStagedChangesStore(s => Object.values(s.batches).some(batch =>
    batch.novelId === novelId && batch.changes.some(c => c.targetKind === "CHARACTER" && c.targetId === character.id)))
  const versionRef = useRef(character.version)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [assistOpen, setAssistOpen] = useState(false)
  const [instruction, setInstruction] = useState("")
  const [draft, setDraft] = useState<string | null>(null)

  /** 打开头像/立绘生成面板 tab */
  const openImagePanel = (kind: CharacterImageKind) =>
    openTab({
      id: buildTabId("character-image", novelId, { refId: character.id, imageKind: kind }),
      type: "character-image",
      novelId,
      refId: character.id,
      imageKind: kind,
      title: `${kind === "avatar" ? "头像" : "立绘"} · ${form.name}`,
    })

  const save = async (value: CharacterForm) => {
    assertCharacterWritable(novelId, character.id)
    // 关系可由另一人的浮窗更新。仅采用明确包含关系的 AI 稿时才用本表单的副本。
    const adopted = pendingRelations.current === value.relationships
    const relationships = adopted ? value.relationships : latestRelationships(novelId, character)
    // 旧经历只读，存量越界时不随其他可编辑字段回写。
    const { backstory, growthArc, ...current } = value
    const res = await apiSend<{
      character: CharacterRecord
      cascadeJobId: string | null
      cascadeAffectedCount: number
    }>(
      `/api/novels/${novelId}/characters/${character.id}`,
      "PATCH",
      {
        ...current,
        ...(backstory.length <= 5000 ? { backstory } : {}),
        ...(growthArc.length <= 5000 ? { growthArc } : {}),
        relationships,
        expectedVersion: versionRef.current,
        motivations: cleanMotivations(value.motivations),
        beliefs: cleanBeliefs(value.beliefs),
        arcStages: cleanArcStages(value.arcStages),
      },
      "保存角色失败"
    )
    if (adopted && pendingRelations.current === relationships) pendingRelations.current = null
    versionRef.current = res.character.version
    onSaved(res.character.version)
    if (value === formRef.current) onDirtyChange(false)
    // 触发了级联修订：刷新侧边栏角标并提示跳转查看
    if (res.cascadeJobId) {
      queryClient.invalidateQueries({ queryKey: ["cascade", novelId] })
      toast.info(`内容已更新，检测到 ${res.cascadeAffectedCount} 处受影响内容待修订`, {
        duration: 10000,
        action: {
          label: "查看修订",
          onClick: () =>
            openTab({
              id: buildTabId("cascade", novelId),
              type: "cascade",
              novelId,
              title: "级联修订",
            }),
        },
      })
    }
  }

  const { status, schedule, saveNow, flush, retry } = useAutosave<CharacterForm>(async value => {
    try {
      await save(value)
      setSaveError("")
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "保存角色失败")
      throw error
    }
  })

  const update = (patch: Partial<CharacterForm>, immediate = false) => {
    if (readOnly) return
    const next = { ...formRef.current, ...patch }
    if (patch.relationships) pendingRelations.current = patch.relationships
    formRef.current = next
    onDirtyChange(true)
    renderForm(next)
    if (profileError(next, character)) return
    if (immediate) saveNow(next)
    else schedule(next)
  }
  const fields = { novelId, form, update, readOnly, onBlurSave: () => saveNow() }
  const person = { ...character, name: form.name.trim() || "未命名角色" }

  const revealError = () => {
    if (!validation) return
    onTabChange(validation.tab)
    requestAnimationFrame(() => {
      const label = validation.label
      const field = panel.current?.querySelector<HTMLElement>(label === "角色简介" ? ".character-bio"
        : label ? `input[aria-label="${label}"], [data-character-markdown="${label}"]` : '[data-invalid="true"]')
      const parent = field?.closest("details")
      if (parent) parent.open = true
      if (field?.matches("button[data-arc-toggle]")) field.click()
      field?.querySelector<HTMLElement>("[data-character-summary]")?.click()
      field?.scrollIntoView({ block: "center" })
      if (field instanceof HTMLInputElement) field.focus()
    })
  }

  const deleteMutation = useMutation({
    mutationFn: async () => {
      assertCharacterWritable(novelId, character.id)
      return apiSend(
        `/api/novels/${novelId}/characters/${character.id}`,
        "DELETE",
        undefined,
        "删除失败"
      )
    },
    onSuccess: () => {
      closeTab(buildTabId("character", novelId, { refId: character.id }))
      toast.success("角色删除已暂存")
      onDeleted()
    },
    onError: (err) => toast.error(err.message),
  })

  const assistMutation = useMutation({
    mutationFn: () =>
      apiSend<{ text: string }>(
        `/api/novels/${novelId}/characters/assist`,
        "POST",
        { roleType: form.roleType, instruction },
        "AI 生成失败"
      ),
    onSuccess: (data) => setDraft(data.text),
    onError: (err) => toast.error(err.message),
  })

  const parsed = useMemo(() => draft ? parseCharacterDraft(draft) : null, [draft])
  const draftError = parsed && (parsed.relationships && (parsed.relationships.length > 50 ||
    parsed.relationships.some(r => r.description.length > 500 || r.target.length > 100 || (r.characterId?.length ?? 0) > 50))
      ? "草稿中的关系超过可保存的长度或数量"
      : profileError({ ...form, ...parsed }, character)?.message)
  const adoptDraft = () => {
    if (!parsed || draftError) return
    update(parsed, true)
    setAssistOpen(false)
    setDraft(null)
    setInstruction("")
    if (parsed.personality || parsed.bio) onTabChange("identity")
    toast.success("已填入 AI 生成的角色草稿")
  }

  const flavor = useMaterialFlavor({
    novelId, objectId: character.id, kind: "character",
    disabled: readOnly || !!validation || status === "error" ||
      deleteMutation.isPending || assistMutation.isPending,
    material: characterMaterial(form),
    latest: () => characterMaterial(formRef.current),
    commit: (_, changed) => {
      assertCharacterWritable(novelId, character.id)
      const issue = profileError({ ...formRef.current, ...changed }, character)
      if (issue) throw Error(issue.message)
      // 不把关系副本当成用户刚刚确认的关系变更。
      update(changed, true)
    },
  })

  return (
    <div ref={panel} className="character-panel">
      <header className="character-header">
        <div className="character-topline">
          <button className="character-avatar" aria-label="查看头像" onClick={() => setImage("avatar")}>
            <ProfileImage kind="avatar" person={person} readOnly={readOnly} />
          </button>
          <strong className="truncate font-serif text-lg" title={person.name}>{person.name}</strong>
          <span className="character-role">{CHARACTER_ROLE_LABELS[form.roleType]}</span>
          <span className="character-version">角色资料 · v{character.version}</span>
          <div className="character-save">
            {readOnly ? "只读" : validation ? (
              <button className="truncate text-destructive" title={validation.message} onClick={revealError}>
                {validation.message}
              </button>
            ) : status === "error" ? (
              <button className="truncate text-destructive" title={saveError} onClick={() => void retry().catch(() => {})}>
                保存失败，重试
              </button>
            ) : staged ? "待保存" : <SaveStatusIndicator status={status} />}
          </div>
          {!readOnly && <>
            {flavor.button}
            <Button variant="outline" size="sm" className="character-ai" aria-label="AI 生成草稿"
              onClick={() => { setDraft(null); setAssistOpen(true) }}>
              <Sparkles /><span>AI 生成草稿</span>
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label="角色操作" />}>
                <Ellipsis />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-36">
                <DropdownMenuItem variant="destructive" onClick={() => setConfirmDelete(true)}>
                  <Trash2 />删除角色
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </>}
        </div>
        {status === "error" && saveError && <div role="alert" className="text-xs text-destructive">{saveError}</div>}
        <Tabs value={tab} onValueChange={v => onTabChange(v as CharacterPanelTab)}>
          <TabsList variant="line" className="character-tabs" aria-label="角色资料">
            {CHARACTER_PANEL_TABS.map(key => {
              const [Icon, label] = tabInfo[key]
              return <TabsTrigger key={key} value={key}><Icon />{label}</TabsTrigger>
            })}
          </TabsList>
        </Tabs>
      </header>

      <MaterialFlavorLayout flavor={flavor}>
      {tab === "relation" ? (
        <Relationships novelId={novelId} selfId={character.id} characters={allCharacters}
          savedCharacters={savedCharacters} onCommitVersion={version => {
            versionRef.current = version
            trackVersion(version)
          }} readOnly={readOnly} flush={flush} />
      ) : (
        <div key={tab} className="character-scroll" role="tabpanel" aria-label={tabInfo[tab][1]}>
          <div className="character-body @container">
            {tab === "identity" && <IdentityPage {...fields} person={person} viewPortrait={() => setImage("portrait")} />}
            {tab === "psyche" && <PsychePage {...fields} />}
            {tab === "ability" && <AbilityPage {...fields} />}
            {tab === "arc" && (
              <ArcTab novelId={novelId} arcStages={form.arcStages} backstory={form.backstory}
                growthArc={form.growthArc} selfId={character.id} selfName={person.name} allCharacters={allCharacters}
                onArcStagesChange={(arcStages, immediate) => update({ arcStages }, immediate)}
                onBlurSave={fields.onBlurSave} readOnly={readOnly} />
            )}
          </div>
        </div>
      )}

      </MaterialFlavorLayout>
      {image && <ImagePreview
        novelId={novelId} kind={image} name={person.name} title={imageTitle + " · " + person.name}
        src={image === "avatar" ? person.avatarUrl : person.portraitUrl}
        crop={normalizeCrop(image === "avatar" ? person.avatarCrop : person.portraitCrop)}
        onClose={() => setImage(null)}
        onEdit={readOnly ? undefined : () => openImagePanel(image)}
      />}

      <Dialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>删除角色</DialogTitle>
            <DialogDescription>
              确定要删除角色「{character.name}」吗？该操作不可撤销。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmDelete(false)}>
              取消
            </Button>
            <Button
              variant="destructive"
              disabled={deleteMutation.isPending}
              onClick={() => deleteMutation.mutate()}
            >
              {deleteMutation.isPending && <Loader2 className="animate-spin" />}
              确认删除
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={assistOpen}
        onOpenChange={(open) => {
          setAssistOpen(open)
          if (!open) {
            setDraft(null)
            assistMutation.reset()
          }
        }}
      >
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>AI 生成角色草稿</DialogTitle>
            <DialogDescription>
              基于主题与已有角色生成「{CHARACTER_ROLE_LABELS[form.roleType]}」草稿，预览确认后填入表单。
            </DialogDescription>
          </DialogHeader>
          {draft === null ? (
            <div className="flex flex-col gap-3">
              <Textarea
                value={instruction}
                maxLength={2000}
                onChange={(e) => setInstruction(e.target.value)}
                placeholder="补充你的想法（可选），如：想要一个外冷内热的师姐"
                rows={3}
              />
              <DialogFooter>
                <Button
                  disabled={assistMutation.isPending}
                  onClick={() => assistMutation.mutate()}
                >
                  {assistMutation.isPending && <Loader2 className="animate-spin" />}
                  生成
                </Button>
              </DialogFooter>
            </div>
          ) : (
            <div className="flex min-h-0 flex-col gap-3">
              <DraftPreview parsed={parsed} draft={draft} error={draftError} />
              <DialogFooter>
                <Button variant="outline" onClick={() => setDraft(null)}>
                  返回修改
                </Button>
                <Button onClick={adoptDraft} disabled={!parsed || !!draftError}>采用</Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}

/** 角色详情编辑（type=character，refId=角色 id）：完整表单 + 自动保存 */
export function CharacterPanel({ novelId, refId, readOnly = false }: ContentPanelProps & { readOnly?: boolean }) {
  const queryClient = useQueryClient()
  const ownSaves = useOwnSyncTokens<number>()
  const [dirty, setDirty] = useState(false)
  // 子 Tab 状态按内容 tab id 记入 tabs store 而不是留在组件内：
  // 编辑器按 `id:version` 重挂载（保存后 version+1），三阶段撤销/落库还会经
  // StagedSaveSurface 的 revertNonce 重挂载整个面板——存组件 state 都会跳回默认 tab。
  const tabId = buildTabId("character", novelId, { refId })
  const storedTab = useTabsStore((s) => s.subTabs[tabId])
  const setSubTab = useTabsStore((s) => s.setSubTab)
  const tab: CharacterPanelTab = CHARACTER_PANEL_TABS.includes(storedTab as CharacterPanelTab)
    ? (storedTab as CharacterPanelTab)
    : "identity"

  const { data, isLoading, isError } = useQuery({
    queryKey: ["characters", novelId],
    queryFn: () =>
      apiGet<{ characters: CharacterRecord[] }>(
        `/api/novels/${novelId}/characters`,
        "加载角色失败"
      ),
  })

  const characters = useCharacterDrafts(novelId, data?.characters)
  const version = data?.characters.find(c => c.id === refId)?.version ?? 0
  const syncKey = useExternalSyncKey(version, ownSaves.isOwn, dirty)
  const invalidate = (savedVersion?: number) => {
    if (savedVersion !== undefined) ownSaves.track(savedVersion)
    queryClient.invalidateQueries({ queryKey: ["characters", novelId] })
    queryClient.invalidateQueries({ queryKey: ["novels"] })
    queryClient.invalidateQueries({ queryKey: ["novels", novelId] })
  }

  if (isLoading) {
    return (
      <div className="flex h-full items-center justify-center text-muted-foreground">
        <Loader2 className="size-5 animate-spin" />
      </div>
    )
  }
  if (isError) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
        角色加载失败，请稍后重试
      </div>
    )
  }

  const character = characters.find((c) => c.id === refId)
  if (!character) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
        角色不存在或已被删除
      </div>
    )
  }

  return (
    <CharacterFormEditor
      key={`${character.id}:${syncKey}`}
      novelId={novelId}
      character={character}
      readOnly={readOnly}
      allCharacters={characters}
      savedCharacters={data!.characters}
      trackVersion={ownSaves.track}
      tab={tab}
      onTabChange={(t) => setSubTab(tabId, t)}
      onSaved={invalidate}
      onDeleted={invalidate}
      onDirtyChange={setDirty}
    />
  )
}
