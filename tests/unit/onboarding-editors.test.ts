import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { transformSync } from "esbuild"
import { defaultState, settingsSchema, parseContextWindow, type PublicModel } from "../../desktop/core/settings"
import { PROVIDER_PRESETS, presetsFor, textPlanFor, textPlans, type CatalogResult, type CatalogScope } from "../../desktop/shared/model-catalog"
import { modelChoices, excludedBuiltinModel, offlineCatalog } from "../../desktop/shared/builtin-model-catalog"
import { onboardingDialogGuard } from "../../src/lib/desktop/onboarding-flow"

// Executes the real editors with isolated hook instances and controlled IPC.
// It does not stand in for Base UI focus trapping, native pickers or Electron.
type Props = Record<string, any>
type Element = { type: string | ((props: Props) => unknown); props: Props; key?: string }
type Hook = { value?: any; deps?: unknown[]; cleanup?: void | (() => void) }
const textModel: PublicModel = { id: "00000000-0000-4000-8000-000000000101", name: "专项文本模型", provider: "deepseek", protocol: "openai", endpoint: "https://api.deepseek.com", modelId: modelChoices("deepseek", "TEXT", null).find(model => model.available !== false)!.id, kind: "TEXT", contextWindow: 128000, enabled: true, thinkingLevels: [], defaultThinking: "default", authRevision: 1, keyMask: "••••" }
const imageModel: PublicModel = { ...textModel, id: "00000000-0000-4000-8000-000000000102", name: "专项图片模型", kind: "IMAGE", provider: "openai", endpoint: "https://api.openai.com/v1", modelId: "gpt-image-1" }
function deferred<T>() { let resolve!: (value: T) => void; let reject!: (error: Error) => void; const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no }); return { promise, resolve, reject } }
function text(value: unknown): string { if (Array.isArray(value)) return value.map(text).join(""); if (value && typeof value === "object" && "props" in value) return text((value as Element).props.children); return typeof value === "string" || typeof value === "number" ? String(value) : "" }
function editor(file: "ProfileSettings" | "ModelConfigurationDialog", exportName: string, props: Props, options: { models?: PublicModel[]; choose?: (id: string, acceptedDraftId?: string | null) => Promise<any>; cancelSelection?: (input: { sessionId: string; draftId?: string | null }) => void; discover?: (id: string) => Promise<any>; test?: (id: string) => Promise<any>; read?: (scope: CatalogScope) => Promise<CatalogResult | null> } = {}) {
  const state = { ...structuredClone(defaultState), models: options.models ?? [] }, canceled: string[] = [], selectionCanceled: string[] = [], selectionRestores: Array<{ sessionId: string; draftId?: string | null }> = [], acceptedSelections: Array<{ sessionId: string; draftId?: string | null }> = [], saves: any[] = [], choices: string[] = [], tests: string[] = [], testDrafts: any[] = [], discoveries: string[] = []
  const oldWindow = Object.getOwnPropertyDescriptor(globalThis, "window")
  Object.defineProperty(globalThis, "window", { configurable: true, writable: true, value: { desktop: {
    chooseAvatar: async (id: string, acceptedDraftId?: string | null) => { choices.push(id); acceptedSelections.push({ sessionId: id, draftId: acceptedDraftId }); return options.choose?.(id, acceptedDraftId) ?? null }, cancelAvatar: async (id: string) => { canceled.push(id) },
    cancelAvatarSelection: async (input: { sessionId: string; draftId?: string | null }) => { selectionCanceled.push(input.sessionId); selectionRestores.push(input); options.cancelSelection?.(input) },
    discoverModels: async (id: string) => { discoveries.push(id); return options.discover?.(id) }, testModel: async (id: string, draft: any) => { tests.push(id); testDrafts.push(draft); return options.test?.(id) }, cancelModelConfiguration: async (id: string) => { canceled.push(id) },
    ...(options.read ? { readModelCatalog: options.read } : {}),
  } } })
  const contexts = new Map<string, { hooks: Hook[]; cursor: number }>(); let current!: { hooks: Hook[]; cursor: number }; let changed = false, mounted = true; let surfaces: Array<{ element: Element; name: string; disabled: boolean }> = []
  const effects: Array<() => void> = []
  const react = {
    useState(initial: any) { const n = current.cursor++, hook = current.hooks[n] ?? (current.hooks[n] = { value: typeof initial === "function" ? initial() : initial }); return [hook.value, (next: any) => { const value = typeof next === "function" ? next(hook.value) : next; if (!Object.is(value, hook.value)) { hook.value = value; changed = true } }] },
    useRef(initial: any) { const n = current.cursor++; return (current.hooks[n] ?? (current.hooks[n] = { value: { current: initial } })).value },
    useEffect(callback: () => void | (() => void), deps: unknown[]) { const n = current.cursor++, hook = current.hooks[n] ?? (current.hooks[n] = {}); if (!hook.deps || deps.some((value, index) => !Object.is(value, hook.deps![index]))) { hook.deps = deps; effects.push(() => { hook.cleanup?.(); hook.cleanup = callback() }) } },
  }
  const module = { exports: {} as Record<string, (props: Props) => unknown> }, primitives = (names: string[]) => Object.fromEntries(names.map(name => [name, name]))
  new Function("module", "exports", "require", transformSync(readFileSync(new URL(`../../src/components/desktop/${file}.tsx`, import.meta.url), "utf8"), { loader: "tsx", format: "cjs", jsx: "automatic" }).code)(module, module.exports, (name: string) => {
    if (name === "react") return react
    if (name === "react/jsx-runtime") return { jsx: (type: Element["type"], props: Props, key?: string) => ({ type, props, key }), jsxs: (type: Element["type"], props: Props, key?: string) => ({ type, props, key }), Fragment: "Fragment" }
    if (name === "lucide-react") return new Proxy({}, { get: (_target, key) => String(key) })
    if (name === "@/components/ui/dialog") return primitives(["Dialog", "DialogContent", "DialogTitle", "DialogDescription"])
    if (name === "@/components/ui/button") return primitives(["Button"])
    if (name === "@/components/ui/input") return primitives(["Input"])
    if (name === "@/components/ui/select-field") return primitives(["SelectField"])
    if (name === "./ModelChoiceSelect") return primitives(["ModelChoiceSelect"])
    if (name === "@desktop/core/settings") return { settingsSchema, parseContextWindow }
    if (name === "@desktop/shared/model-catalog") return { PROVIDER_PRESETS, presetsFor, textPlanFor, textPlans }
    if (name === "@desktop/shared/builtin-model-catalog") return { modelChoices, excludedBuiltinModel, offlineCatalog }
    if (name === "@/lib/desktop/onboarding-flow") return { onboardingDialogGuard }
    if (name === "@/stores/desktop") return { useDesktopStore: (select: (value: unknown) => unknown) => select({ bootstrap: state }), saveDesktopModel: async (draft: any) => { saves.push(draft) }, saveDesktopProfile: async (...args: any[]) => { saves.push(args) } }
    throw new Error(`Unexpected editor dependency: ${name}`)
  })
  assert.equal(typeof module.exports[exportName], "function", `${exportName} must be exported for shared real-editor use`)
  function render() {
    if (!mounted) { surfaces = []; return }
    for (let n = 0; n < 16; n++) {
      changed = false; surfaces = []; const visited = new Set<string>()
      function visit(value: unknown, path: string, disabled = false): void {
        if (Array.isArray(value)) { value.forEach((child, index) => visit(child, `${path}/${index}`, disabled)); return }
        if (!value || typeof value !== "object" || !("props" in value)) return
        const element = value as Element
        if (typeof element.type === "function") { component(element.type, element.props, `${path}/${element.type.name}:${element.key ?? ""}`, disabled); return }
        if (element.type === "Dialog" && !element.props.open) return
        const ownDisabled = disabled || !!element.props.disabled, surface = { element, name: String(element.props["aria-label"] ?? element.props.ariaLabel ?? element.props.label ?? text(element.props.children)), disabled: ownDisabled }
        surfaces.push(surface); const ref = element.props.ref
        if (typeof ref === "function") ref({ focus() {} }); else if (ref) ref.current = { focus() {} }
        visit(element.props.children, path, ownDisabled)
      }
      function component(type: (props: Props) => unknown, input: Props, path: string, disabled = false) { const before = current; current = contexts.get(path) ?? { hooks: [], cursor: 0 }; contexts.set(path, current); visited.add(path); current.cursor = 0; const value = type(input); current = before; visit(value, path, disabled) }
      component(module.exports[exportName], props, "root")
      for (const [path, context] of contexts) if (!visited.has(path)) { context.hooks.forEach(hook => hook.cleanup?.()); contexts.delete(path) }
      while (effects.length) effects.shift()!()
      if (!changed) return
    }
    throw new Error("Editor did not settle")
  }
  function find(name: string) { render(); const control = surfaces.find(surface => ["Button", "button", "Input", "select", "SelectField", "ModelChoiceSelect"].includes(String(surface.element.type)) && surface.name === name); assert.ok(control, `Visible editor control: ${name}`); return control }
  function call(name: string, handler: string, value?: unknown) { const control = find(name); if (!control.disabled) { assert.equal(typeof control.element.props[handler], "function"); void control.element.props[handler](value) }; render() }
  render()
  return { state, canceled, selectionCanceled, selectionRestores, acceptedSelections, saves, choices, tests, testDrafts, discoveries, find, all: () => { render(); return surfaces }, click: (name: string) => call(name, "onClick"), fill: (name: string, value: string) => call(name, "onChange", { target: { value } }), select: (name: string, value: string) => { const control = find(name); return String(control.element.type) === "SelectField" ? call(name, "onValueChange", value) : call(name, "onChange", control.element.type === "select" ? { target: { value } } : value) }, openChoice: (name: string) => call(name, "onOpen"), setProps(next: Props) { Object.assign(props, next); render() }, dismiss() { render(); const dialog = surfaces.find(surface => surface.element.type === "Dialog"); assert.ok(dialog); dialog.element.props.onOpenChange(false); render() }, async settle() { for (let n = 0; n < 12; n++) await Promise.resolve(); render() }, finish() { mounted = false; for (const context of contexts.values()) context.hooks.forEach(hook => hook.cleanup?.()); if (oldWindow) Object.defineProperty(globalThis, "window", oldWindow); else Reflect.deleteProperty(globalThis, "window") } }
}

test("ONB editor: profile Continue uses one supplied atomic transaction and successful save is not exit", async () => {
  const pending = deferred<void>(), submissions: any[] = []; let saved = 0, closed = 0
  const ui = editor("ProfileSettings", "ProfileEditorDialog", { title: "填写用户信息", submitLabel: "继续", onClose: () => closed++, onSaved: () => saved++, onSubmit: (...args: any[]) => { submissions.push(args); return pending.promise } })
  try {
    ui.fill("笔名", "  引导作者  "); ui.click("继续"); ui.click("继续"); ui.dismiss()
    assert.equal(submissions.length, 1); assert.equal(submissions[0][1].penName, "引导作者"); assert.equal(ui.saves.length, 0); assert.equal(closed, 0); assert.equal(ui.find("笔名").disabled, true)
    pending.resolve(); await ui.settle(); assert.equal(saved, 1); assert.equal(closed, 0)
  } finally { ui.finish() }
})
test("ONB editor: profile suspension and failed confirmation retain fields, avatar session and retry", async () => {
  const avatar = { draftId: "00000000-0000-4000-8000-000000000200", previewDataUrl: "data:image/png;base64,Zml4dHVyZQ==" }; let fail = true; const submissions: any[] = []
  const ui = editor("ProfileSettings", "ProfileEditorDialog", { open: true, submitLabel: "继续", onClose() {}, onSubmit: async (...args: any[]) => { submissions.push(args); if (fail) throw new Error("资料保存失败") } }, { choose: async () => avatar })
  try {
    ui.fill("笔名", "保留的署名"); ui.click("选择头像"); await ui.settle(); const id = ui.choices[0]
    ui.setProps({ open: false }); assert.equal(ui.canceled.includes(id), false); ui.setProps({ open: true }); assert.equal(ui.find("笔名").element.props.value, "保留的署名")
    ui.click("继续"); await ui.settle(); assert.equal(ui.find("笔名").element.props.value, "保留的署名"); assert.ok(ui.all().some(surface => surface.element.props.role === "alert")); assert.equal(submissions[0][2], avatar.draftId)
    fail = false; ui.click("继续"); await ui.settle(); assert.equal(submissions[1][0], id); assert.equal(submissions[1][2], avatar.draftId)
  } finally { ui.finish() }
})
function custom(ui: ReturnType<typeof editor>) { ui.select("供应商", "custom"); ui.fill("供应商名称", "测试供应商"); ui.select("协议", "openai"); ui.fill("展示名称", "测试模型"); ui.fill("Base URL", "https://fixture.invalid/v1"); ui.fill("模型 ID", "fixture-text"); ui.fill("API Key", "public-onboarding-fixture-key") }
test("ONB editor: model Continue saves a single frozen draft, failed retry preserves input and original editor still saves", async () => {
  const pending = deferred<void>(), submitted: any[] = []; let closed = 0, changed = 0, pendingRequest = true
  const ui = editor("ModelConfigurationDialog", "ModelConfigurationDialog", { kind: "TEXT", onClose: () => closed++, onboarding: { onSubmit: (draft: any) => { submitted.push(draft); return pendingRequest ? pending.promise : Promise.resolve() }, onSelectExisting: async () => {}, onBack() {}, onDraftChanged: () => changed++ } })
  try {
    custom(ui); assert.ok(changed > 0); ui.click("继续"); ui.click("继续"); ui.dismiss(); assert.equal(submitted.length, 1); assert.equal(ui.saves.length, 0); assert.equal(closed, 0); assert.equal(ui.find("API Key").disabled, true)
    pending.reject(new Error("模型保存失败")); await ui.settle(); assert.equal(ui.find("API Key").element.props.value, "public-onboarding-fixture-key"); assert.ok(ui.all().some(surface => surface.element.props.role === "alert"))
    pendingRequest = false; ui.click("继续"); await ui.settle(); assert.equal(submitted.length, 2); assert.deepEqual(submitted[1], submitted[0]); assert.equal(closed, 0)
  } finally { ui.finish() }
  const ordinary = editor("ModelConfigurationDialog", "ModelConfigurationDialog", { kind: "TEXT", onClose: () => closed++ })
  try { custom(ordinary); ordinary.click("保存模型"); await ordinary.settle(); assert.equal(ordinary.saves.length, 1); assert.equal(closed, 1) } finally { ordinary.finish() }
})
test("ONB editor: existing models are explicitly single selected, filtered, and reused without credentials or provider calls", async () => {
  const selected: string[] = [], submitted: any[] = []
  const ui = editor("ModelConfigurationDialog", "ModelConfigurationDialog", { kind: "TEXT", onClose() {}, onboarding: { onSubmit: async (draft: any) => { submitted.push(draft) }, onSelectExisting: async (id: string) => { selected.push(id) } } }, { models: [textModel, imageModel, { ...textModel, id: "00000000-0000-4000-8000-000000000103", enabled: false }] })
  try {
    ui.click("选择已有模型"); assert.equal(ui.find("已配置模型").element.props.value, null); assert.deepEqual(ui.find("已配置模型").element.props.options.map((item: any) => item.id), [textModel.id])
    ui.click("继续"); await ui.settle(); assert.equal(selected.length, 0); ui.select("已配置模型", textModel.id); ui.click("继续"); await ui.settle(); assert.deepEqual(selected, [textModel.id]); assert.equal(submitted.length, 0); assert.equal(ui.tests.length, 0); assert.equal(ui.discoveries.length, 0); assert.equal(ui.all().some(surface => surface.name === "API Key"), false)
  } finally { ui.finish() }
})
test("ONB editor: confirmed model is edited with the same id; suspension cancels test and ignores late output without clearing Key", async () => {
  const pending = deferred<any>(), submissions: any[] = []
  const ui = editor("ModelConfigurationDialog", "ModelConfigurationDialog", { kind: "TEXT", model: textModel, open: true, onClose() {}, onboarding: { onSubmit: async (draft: any) => { submissions.push(draft) }, onSelectExisting: async () => {} } }, { models: [textModel], test: () => pending.promise })
  try {
    ui.fill("API Key", "public-onboarding-fixture-key"); ui.click("测试连接"); assert.equal(ui.tests.length, 1); const id = ui.tests[0]
    ui.setProps({ open: false }); assert.ok(ui.canceled.includes(id)); pending.resolve({ ok: true, durationMs: 10 }); await ui.settle(); ui.setProps({ open: true }); assert.equal(ui.find("API Key").element.props.value, "public-onboarding-fixture-key"); assert.equal(ui.all().some(surface => surface.element.type === "DialogTitle" && surface.name === "连接测试结果"), false)
    ui.click("继续"); await ui.settle(); assert.equal(submissions[0].id, textModel.id)
  } finally { ui.finish() }
})
test("ONB editor: built-in providers put DeepSeek and domestic options first without unsupported image providers", () => {
  assert.deepEqual(presetsFor("TEXT").map(preset => preset.id), ["deepseek", "alibaba", "moonshot", "zai", "xiaomi", "minimax", "tencent", "bytedance", "openai", "anthropic", "google", "xai", "custom"])
  assert.deepEqual(presetsFor("IMAGE").map(preset => preset.id), ["bytedance", "openai"])
})

test("P4/P5: first-run setup can add the same model through M Plan without reusing the ordinary API configuration", async () => {
  const ordinary = { ...textModel, provider: "minimax", endpoint: "https://api.minimax.cn/v1", modelId: "MiniMax-M4" }
  const submissions: Props[] = []
  const ui = editor("ModelConfigurationDialog", "ModelConfigurationDialog", {
    kind: "TEXT", onClose() {}, onboarding: { onSubmit: async (draft: Props) => { submissions.push(draft) } },
  }, { models: [ordinary] })
  try {
    ui.select("供应商", "minimax")
    const duplicate = () => ui.find("可用模型").element.props.options.find((row: Props) => row.id === ordinary.modelId).disabled
    assert.equal(duplicate(), true)
    ui.click("M Plan")
    assert.equal(duplicate(), false)
    ui.select("可用模型", ordinary.modelId)
    ui.fill("API Key", "plan-fixture")
    ui.setProps({open:false});ui.setProps({open:true})
    assert.equal(ui.find("M Plan").element.props["aria-pressed"], true)
    ui.click("继续");await ui.settle()
    assert.equal(submissions.length, 1)
    assert.equal(submissions[0].modelId, ordinary.modelId)
    assert.equal(submissions[0].protocol, "anthropic")
    assert.equal(submissions[0].endpoint, "https://api.minimax.cn/anthropic")
    assert.match(submissions[0].name, /M Plan/)
    assert.equal(ui.tests.length + ui.discoveries.length + ui.saves.length, 0)
    assert.deepEqual(ui.state.models, [ordinary])
  } finally { ui.finish() }
})

test("IP-01/IP-05: shared settings and onboarding image editors have two providers and preserve legacy drafts", async () => {
  for (const onboarding of [undefined, { onSubmit: async () => {}, onSelectExisting: async () => {} }]) {
    const ui = editor("ModelConfigurationDialog", "ModelConfigurationDialog", { kind: "IMAGE", onClose() {}, onboarding })
    try {
      assert.deepEqual(ui.find("供应商").element.props.options.map((item: any) => [item.id, item.label]), [["bytedance", "火山引擎"], ["openai", "OpenAI"]])
      assert.equal(ui.find("供应商").element.props.value, "bytedance")
      ui.fill("API Key", "public-fixture")
      ui.select("供应商", "openai")
      assert.equal(ui.find("API Key").element.props.value, "")
      assert.equal(ui.find("可用模型").element.props.value, "")
      assert.equal(ui.saves.length, 0)
    } finally { ui.finish() }
  }
  for (const provider of ["google", "custom"] as const) {
    const retained: PublicModel = { ...imageModel, provider, providerName: provider === "custom" ? "旧自定义供应商" : undefined, ...(provider === "google" ? { modelId: "gemini-3.1-flash-image", endpoint: "https://generativelanguage.googleapis.com/v1beta" } : {}) }
    const scope: CatalogScope = { provider, kind: "IMAGE", protocol: retained.protocol, endpoint: retained.endpoint }
    const directory: CatalogResult = { ok: true, provider, kind: "IMAGE", models: [{ id: retained.modelId, name: retained.modelId, kind: "IMAGE", permission: "unknown", source: "https://ai.google.dev/gemini-api/docs/models" }], authoritative: true, complete: true, unknownCapabilityIds: [], permission: "unknown", sources: ["https://ai.google.dev/gemini-api/docs/models"], checkedAt: "2026-10-15T00:00:00.000Z", warnings: [] }
    const read = provider === "google" ? async (requested: CatalogScope) => { if (requested.provider !== "google") return null; assert.deepEqual(requested, scope); return directory } : undefined
    let closed = 0
    const canceled = editor("ModelConfigurationDialog", "ModelConfigurationDialog", { kind: "IMAGE", model: retained, onClose() { closed++ } }, { models: [retained], read })
    try {
      canceled.fill("API Key", "public-fixture")
      canceled.select("供应商", "openai")
      canceled.click("取消"); await canceled.settle()
      assert.equal(closed, 1); assert.equal(canceled.saves.length, 0)
      assert.deepEqual(canceled.state.models, [retained])
    } finally { canceled.finish() }
    const ui = editor("ModelConfigurationDialog", "ModelConfigurationDialog", { kind: "IMAGE", model: retained, onClose() {} }, { models: [retained], read })
    try {
      await ui.settle()
      assert.deepEqual(ui.find("供应商").element.props.options.map((item: any) => item.id), ["bytedance", "openai"])
      assert.equal(ui.find("供应商").element.props.selectedOption.id, provider)
      assert.equal(ui.find("供应商").element.props.selectedOption.label, provider === "custom" ? "旧自定义供应商" : "Google")
      ui.click("保存模型"); await ui.settle()
      assert.equal(ui.saves.length, 1)
      for (const field of ["id", "provider", "endpoint", "modelId"]) assert.equal(ui.saves[0][field], retained[field as keyof typeof retained])
      assert.equal(ui.saves[0].apiKey, "")
      assert.deepEqual(ui.state.models, [retained]); assert.equal(ui.discoveries.length, 0)
    } finally { ui.finish() }
    if (provider === "google") {
      const missing = editor("ModelConfigurationDialog", "ModelConfigurationDialog", { kind: "IMAGE", model: retained, onClose() {} }, { models: [retained], read: async requested => { assert.deepEqual(requested, scope); return { ...directory, models: [] } } })
      try {
        await missing.settle()
        assert.deepEqual(missing.find("供应商").element.props.options.map((item: any) => item.id), ["bytedance", "openai"])
        assert.equal(missing.find("供应商").element.props.selectedOption.id, "google")
        assert.equal(missing.find("可用模型").element.props.value, ""); assert.deepEqual(missing.find("可用模型").element.props.options, [])
        assert.ok(missing.all().some(surface => surface.element.props.role === "status" && surface.name.includes("请重新选择可用模型")))
        missing.click("保存模型"); missing.click("测试连接"); await missing.settle()
        assert.equal(missing.saves.length, 0); assert.equal(missing.tests.length, 0); assert.equal(missing.discoveries.length, 0)
        assert.deepEqual(missing.state.models, [retained])
      } finally { missing.finish() }
    }
  }
})
test("ONB editor: uncertain durable confirmation freezes profile fields and avatar while allowing the exact retry", async () => {
  const submissions: any[] = []
  const ui = editor("ProfileSettings", "ProfileEditorDialog", { submitLabel: "继续", confirmationPending: true, onBack() {}, onClose() {}, onRetry: async () => { submissions.push("retry") }, onSubmit: async () => { throw Error("Pending retry must not submit the avatar session again") } })
  try { assert.equal(ui.find("笔名").disabled, true); assert.equal(ui.find("邮件").disabled, true); assert.equal(ui.find("选择头像").disabled, true); assert.equal(ui.find("返回").disabled, true); assert.equal(ui.all().some(surface => surface.name === "暂时退出引导"), false); const dialog = ui.all().find(surface => surface.element.type === "Dialog")!; assert.equal(dialog.element.props.disablePointerDismissal, true); assert.equal(dialog.element.props.modal, undefined); assert.equal(dialog.element.props.onOpenChange, onboardingDialogGuard); ui.dismiss(); assert.equal(ui.find("继续").disabled, false); ui.click("继续"); await ui.settle(); assert.equal(submissions.length, 1) } finally { ui.finish() }
})
test("ONB editor: uncertain model confirmation freezes credentials and selection while Continue can reconcile the same id", async () => {
  const submissions: any[] = []
  const ui = editor("ModelConfigurationDialog", "ModelConfigurationDialog", { kind: "TEXT", model: textModel, onClose() {}, onboarding: { confirmationPending: true, onBack() {}, onSkip() {}, onRetry: async () => { submissions.push("retry") }, onSubmit: async () => { throw Error("Pending retry must bypass model validation") }, onSelectExisting: async () => {} } }, { models: [textModel] })
  try { assert.equal(ui.find("供应商").disabled, true); assert.equal(ui.find("供应商").element.props.disabled, true); assert.equal(ui.find("API Key").disabled, true); assert.equal(ui.find("选择已有模型").disabled, true); assert.equal(ui.find("返回").disabled, true); assert.equal(ui.find("跳过").disabled, true); assert.equal(ui.find("测试连接").disabled, true); assert.equal(ui.all().some(surface => surface.name === "暂时退出引导"), false); const dialog = ui.all().find(surface => surface.element.type === "Dialog")!; assert.equal(dialog.element.props.disablePointerDismissal, true); assert.equal(dialog.element.props.onOpenChange, onboardingDialogGuard); ui.dismiss(); assert.equal(ui.find("继续").disabled, false); ui.click("继续"); await ui.settle(); assert.deepEqual(submissions, ["retry"]) } finally { ui.finish() }
})
test("ONB editor: a suspended old test cannot clear the busy guard or replace a newer test result", async () => {
  const old = deferred<any>(), fresh = deferred<any>(); let count = 0
  const ui = editor("ModelConfigurationDialog", "ModelConfigurationDialog", { kind: "TEXT", model: textModel, open: true, onClose() {}, onboarding: { onSubmit: async () => {}, onSelectExisting: async () => {} } }, { models: [textModel], test: () => count++ === 0 ? old.promise : fresh.promise })
  try {
    ui.click("测试连接"); ui.setProps({ open: false }); ui.setProps({ open: true }); ui.click("测试连接"); old.resolve({ ok: true, durationMs: 9999 }); await ui.settle(); assert.equal(ui.find("测试中…").disabled, true); assert.equal(ui.find("继续").disabled, true)
    fresh.resolve({ ok: true, durationMs: 1234 }); await ui.settle(); assert.equal(ui.find("继续").disabled, false); assert.ok(ui.all().some(surface => surface.element.type === "DialogDescription" && surface.name.includes("1.2 秒"))); assert.equal(ui.all().some(surface => surface.name.includes("10.0 秒")), false)
  } finally { ui.finish() }
})
test("ONB editor: suspension cancels discovery and a late catalog cannot repopulate the editor", async () => {
  const pending = deferred<any>()
  const ui = editor("ModelConfigurationDialog", "ModelConfigurationDialog", { kind: "TEXT", model: textModel, open: true, onClose() {}, onboarding: { onSubmit: async () => {}, onSelectExisting: async () => {} } }, { models: [textModel], discover: () => pending.promise })
  try {
    ui.fill("API Key", "public-onboarding-fixture-key"); ui.openChoice("可用模型"); assert.equal(ui.discoveries.length, 1); ui.setProps({ open: false }); assert.ok(ui.canceled.includes(ui.discoveries[0])); pending.resolve({ ok: true, complete: true, models: [], warnings: ["late-catalog-fixture"], checkedAt: new Date().toISOString() }); await ui.settle(); ui.setProps({ open: true }); assert.equal(ui.find("API Key").element.props.value, "public-onboarding-fixture-key"); assert.equal(ui.all().some(surface => surface.name.includes("late-catalog-fixture")), false)
  } finally { ui.finish() }
})
test("ONB editor: key input auto-refreshes and a removed selection is replaced with the next available model", async () => {
  let changed = 0
  const ui = editor("ModelConfigurationDialog", "ModelConfigurationDialog", { kind: "TEXT", onClose() {}, onboarding: { onSubmit: async () => {}, onSelectExisting: async () => {}, onDraftChanged: () => changed++ } }, { discover: async () => ({ ok: true, provider: "deepseek", kind: "TEXT", models: [{ id: "deepseek-v4-pro", name: "deepseek-v4-pro", kind: "TEXT", contextWindow: 128000, permission: "listed-unverified", source: "fixture" }], authoritative: true, complete: true, unknownCapabilityIds: [], permission: "listed-unverified", sources: [], checkedAt: new Date().toISOString(), warnings: [] }) })
  try {
    ui.select("可用模型", "deepseek-flash")
    ui.fill("API Key", "public-onboarding-fixture-key"); await ui.settle()
    assert.equal(ui.discoveries.length, 0); const afterFill = changed
    await new Promise(resolve => setTimeout(resolve, 650)); await ui.settle()
    assert.equal(ui.discoveries.length, 1)
    assert.equal(ui.find("可用模型").element.props.value, "deepseek-v4-pro")
    assert.ok(changed > afterFill)
    assert.ok(ui.all().some(surface => surface.element.props.role === "status" && surface.name.includes("已替换为下一个可用模型")))
  } finally { ui.finish() }
})
test("ONB editor: failed Back keeps the same avatar session and a suspended chooser cannot apply a late preview", async () => {
  const pending = deferred<any>(), submissions: any[] = []; let backs = 0
  const ui = editor("ProfileSettings", "ProfileEditorDialog", { open: true, submitLabel: "继续", onBack: () => { backs++ }, onClose() {}, onSubmit: async (...args: any[]) => { submissions.push(args) } }, { choose: () => pending.promise })
  try {
    ui.fill("笔名", "继续保留"); ui.click("选择头像"); const id = ui.choices[0]; ui.click("返回"); assert.equal(backs, 1); assert.equal(ui.canceled.includes(id), false)
    ui.setProps({ open: false }); assert.deepEqual(ui.selectionCanceled, [id]); pending.resolve({ draftId: "00000000-0000-4000-8000-000000000203", previewDataUrl: "data:image/png;base64,bGF0ZQ==" }); await ui.settle(); ui.setProps({ open: true }); assert.equal(ui.all().some(surface => surface.element.type === "img" && surface.element.props.src === "data:image/png;base64,bGF0ZQ=="), false)
    ui.click("继续"); await ui.settle(); assert.equal(submissions[0][0], id); assert.equal(submissions[0][1].penName, "继续保留"); assert.equal(submissions[0][2], undefined)
  } finally { ui.finish() }
})
for (const kind of ["TEXT", "IMAGE"] as const) test(`ONB editor: ${kind} new model committed before an error retries without duplicate validation or another draft save`, async () => {
  const retry = deferred<void>(); let attempts = 0, retries = 0
  const callbacks = { confirmationPending: false, onSubmit: async (draft: any) => { attempts++; const { apiKey: _privateKey, ...publicDraft } = draft; ui.state.models.push({ ...publicDraft, id: kind === "TEXT" ? textModel.id : imageModel.id, authRevision: 1, keyMask: "••••" }); throw Error("写入待确认") }, onSelectExisting: async () => {}, onRetry: () => { retries++; return retry.promise } }
  const ui = editor("ModelConfigurationDialog", "ModelConfigurationDialog", { kind, onClose() {}, onboarding: callbacks })
  try {
    if (kind === "TEXT") custom(ui)
    else { ui.select("供应商", "openai"); ui.select("可用模型", modelChoices("openai", "IMAGE", null).find(item => item.available !== false)!.id); ui.fill("API Key", "public-onboarding-fixture-key") }
    ui.click("继续"); await ui.settle(); assert.equal(attempts, 1); assert.equal(ui.state.models.length, 1); ui.setProps({ onboarding: { ...callbacks, confirmationPending: true } }); ui.click("继续"); ui.click("继续"); assert.equal(retries, 1); assert.equal(attempts, 1); retry.resolve(); await ui.settle(); assert.equal(ui.all().some(surface => surface.element.props.role === "alert"), false)
  } finally { ui.finish() }
})
for (const reason of ["back", "skip"] as const) test(`ONB editor: ${reason} remains available during a connection test and cancels late output`, async () => {
  const pending = deferred<any>(); let navigated = 0
  const ui = editor("ModelConfigurationDialog", "ModelConfigurationDialog", { kind: "TEXT", model: textModel, onClose() {}, onboarding: { onSubmit: async () => {}, onSelectExisting: async () => {}, onBack: () => navigated++, onSkip: () => navigated++ } }, { models: [textModel], test: () => pending.promise })
  try {
    ui.click("测试连接"); const id = ui.tests[0]; assert.equal(ui.find("继续").disabled, true)
    if (reason === "back") ui.click("返回"); else ui.click("跳过")
    assert.ok(ui.canceled.includes(id)); assert.equal(navigated, 1); pending.resolve({ ok: true, durationMs: 1111 }); await ui.settle(); assert.equal(ui.all().some(surface => surface.element.type === "DialogTitle" && surface.name === "连接测试结果"), false)
  } finally { ui.finish() }
})
test("ONB-12e/f: onboarding editors veto dismiss and render no close affordance; ordinary editors keep both", () => {
  let closed = 0
  const profile = editor("ProfileSettings", "ProfileEditorDialog", { submitLabel: "继续", onClose: () => closed++, onSubmit: async () => {} })
  try {
    const dialog = profile.all().find(surface => surface.element.type === "Dialog")!
    assert.equal(dialog.element.props.disablePointerDismissal, true); assert.equal(dialog.element.props.modal, undefined); assert.equal(dialog.element.props.onOpenChange, onboardingDialogGuard)
    assert.equal(profile.all().some(surface => ["暂时退出引导", "取消"].includes(surface.name)), false)
    profile.dismiss(); assert.equal(closed, 0); assert.ok(profile.find("笔名"))
  } finally { profile.finish() }
  const model = editor("ModelConfigurationDialog", "ModelConfigurationDialog", { kind: "TEXT", onClose: () => closed++, onboarding: { onSubmit: async () => {}, onSelectExisting: async () => {} } })
  try {
    const dialog = model.all().find(surface => surface.element.type === "Dialog")!
    assert.equal(dialog.element.props.disablePointerDismissal, true); assert.equal(dialog.element.props.modal, undefined); assert.equal(dialog.element.props.onOpenChange, onboardingDialogGuard)
    assert.equal(model.all().some(surface => surface.name === "暂时退出引导"), false)
    model.dismiss(); assert.equal(closed, 0); assert.ok(model.find("API Key"))
  } finally { model.finish() }
  const ordinaryModel = editor("ModelConfigurationDialog", "ModelConfigurationDialog", { kind: "TEXT", onClose: () => closed++ })
  try { assert.ok(ordinaryModel.find("关闭配置模型")); ordinaryModel.dismiss(); assert.equal(closed, 1) } finally { ordinaryModel.finish() }
  const ordinaryProfile = editor("ProfileSettings", "ProfileEditorDialog", { onClose: () => closed++ })
  try { assert.ok(ordinaryProfile.find("关闭编辑用户")); ordinaryProfile.dismiss(); assert.equal(closed, 2) } finally { ordinaryProfile.finish() }
})
test("ONB-12g/12h: dismiss during a connection test neither exits nor cancels; the result dialog is itself undismissible", async () => {
  const pending = deferred<any>(); let closed = 0
  const ui = editor("ModelConfigurationDialog", "ModelConfigurationDialog", { kind: "TEXT", model: textModel, onClose: () => closed++, onboarding: { onSubmit: async () => {}, onSelectExisting: async () => {} } }, { models: [textModel], test: () => pending.promise })
  try {
    ui.click("测试连接"); const id = ui.tests[0]; assert.equal(ui.find("继续").disabled, true)
    ui.dismiss(); assert.equal(closed, 0); assert.ok(!ui.canceled.includes(id))
    pending.resolve({ ok: true, durationMs: 1111 }); await ui.settle()
    assert.ok(ui.all().some(surface => surface.element.type === "DialogTitle" && surface.name === "连接测试结果"))
    const nested = ui.all().filter(surface => surface.element.type === "Dialog" && text(surface.element.props.children).includes("连接测试结果")).at(-1)!
    assert.equal(nested.element.props.disablePointerDismissal, true); assert.equal(nested.element.props.onOpenChange, onboardingDialogGuard)
    nested.element.props.onOpenChange(false); await ui.settle()
    assert.ok(ui.all().some(surface => surface.element.type === "DialogTitle" && surface.name === "连接测试结果"))
    const nestedContent = ui.all().filter(surface => surface.element.type === "DialogContent" && text(surface.element.props.children).includes("连接测试结果")).find(surface => !String(surface.element.props.className ?? "").includes("desktop-model-editor"))!
    assert.equal(nestedContent.element.props.showCloseButton, false)
    ui.click("返回配置"); await ui.settle()
    assert.equal(ui.all().some(surface => surface.element.type === "DialogTitle" && surface.name === "连接测试结果"), false)
  } finally { ui.finish() }
})
test("ONB editor: a cancelled test's late finally cannot unlock a later model save", async () => {
  const tested = deferred<any>(), saved = deferred<void>(); let submissions = 0
  const ui = editor("ModelConfigurationDialog", "ModelConfigurationDialog", { kind: "TEXT", model: textModel, onClose() {}, onboarding: { onSubmit: () => { submissions++; return saved.promise }, onSelectExisting: async () => {}, onBack() {} } }, { models: [textModel], test: () => tested.promise })
  try {
    ui.click("测试连接"); ui.click("返回"); ui.click("继续"); assert.equal(submissions, 1); tested.resolve({ ok: true, durationMs: 10 }); await ui.settle(); assert.equal(ui.find("继续").disabled, true); assert.equal(ui.find("返回").disabled, true); ui.click("继续"); assert.equal(submissions, 1); saved.resolve(); await ui.settle()
  } finally { ui.finish() }
})
test("ONB editor: accepted avatar A survives staged but unaccepted B when suspension restores the accepted draft", async () => {
  const accepted = { draftId: "00000000-0000-4000-8000-000000000210", previewDataUrl: "data:image/png;base64,YXZhdGFyLUE=" }, candidate = { draftId: "00000000-0000-4000-8000-000000000211", previewDataUrl: "data:image/png;base64,YXZhdGFyLUI=" }
  const pending = deferred<any>(), submissions: any[] = []; let count = 0, staged: string | null = null
  const ui = editor("ProfileSettings", "ProfileEditorDialog", { open: true, submitLabel: "继续", onClose() {}, onSubmit: async (...args: any[]) => { submissions.push(args); assert.equal(args[2], staged) } }, {
    choose: async () => { if (count++ === 0) { staged = accepted.draftId; return accepted }; staged = candidate.draftId; return pending.promise },
    cancelSelection: input => { staged = input.draftId ?? null },
  })
  try {
    ui.click("选择头像"); await ui.settle(); assert.equal(ui.acceptedSelections[0].draftId, null)
    ui.click("选择头像"); assert.equal(staged, candidate.draftId); assert.equal(ui.acceptedSelections[1].draftId, accepted.draftId)
    ui.setProps({ open: false }); assert.equal(ui.selectionRestores[0].draftId, accepted.draftId); assert.equal(staged, accepted.draftId)
    pending.resolve(candidate); await ui.settle(); ui.setProps({ open: true }); assert.ok(ui.all().some(surface => surface.element.type === "img" && surface.element.props.src === accepted.previewDataUrl)); assert.equal(ui.all().some(surface => surface.element.type === "img" && surface.element.props.src === candidate.previewDataUrl), false)
    ui.click("继续"); await ui.settle(); assert.equal(submissions.length, 1); assert.equal(submissions[0][2], accepted.draftId)
  } finally { ui.finish() }
})

function customKeyless(ui: ReturnType<typeof editor>, endpoint: string) { ui.select("供应商", "custom"); ui.fill("供应商名称", "本地供应商"); ui.select("协议", "openai"); ui.fill("展示名称", "本地模型"); ui.fill("Base URL", endpoint); ui.fill("模型 ID", "local-text") }
test("CLM-B01–B03/B06/B07/B09: a custom text model saves without a Key while presets and image entries still require one", async () => {
  const ui = editor("ModelConfigurationDialog", "ModelConfigurationDialog", { kind: "TEXT", onClose() {} })
  try {
    assert.equal(ui.find("API Key").element.props.placeholder, "请输入 API Key")
    customKeyless(ui, "http://192.0.2.10:11434/v1")
    assert.equal(ui.find("API Key").element.props.placeholder, "可留空，本地部署的模型通常无需密钥")
    assert.equal(ui.find("Base URL").element.props.placeholder, "https://… 或 http://…")
    ui.click("保存模型"); await ui.settle()
    assert.equal(ui.saves.length, 1); assert.equal(ui.saves[0].apiKey, ""); assert.equal(ui.saves[0].endpoint, "http://192.0.2.10:11434/v1")
    assert.equal(ui.all().some(surface => surface.element.props.role === "alert"), false)
  } finally { ui.finish() }
  const preset = editor("ModelConfigurationDialog", "ModelConfigurationDialog", { kind: "TEXT", onClose() {} })
  try { preset.click("保存模型"); await preset.settle(); assert.equal(preset.saves.length, 0); assert.ok(preset.all().some(surface => surface.element.props.role === "alert" && surface.name.includes("请输入 API Key"))) } finally { preset.finish() }
  const image = editor("ModelConfigurationDialog", "ModelConfigurationDialog", { kind: "IMAGE", onClose() {} })
  try { assert.deepEqual(image.find("供应商").element.props.options.map((item: any) => item.id), ["bytedance", "openai"]); image.click("保存模型"); await image.settle(); assert.equal(image.saves.length, 0); assert.ok(image.all().some(surface => surface.element.props.role === "alert")) } finally { image.finish() }
})
test("CLM-B04/B05: an http Base URL shows the plaintext transport notice and https does not", () => {
  const ui = editor("ModelConfigurationDialog", "ModelConfigurationDialog", { kind: "TEXT", onClose() {} })
  try {
    customKeyless(ui, "https://llm.test/v1")
    assert.equal(ui.all().some(surface => surface.name.includes("明文传输")), false)
    ui.fill("Base URL", "http://192.0.2.10:11434/v1")
    assert.ok(ui.all().some(surface => surface.name.includes("明文传输")))
    ui.fill("Base URL", "HTTPS://llm.test/v1")
    assert.equal(ui.all().some(surface => surface.name.includes("明文传输")), false)
  } finally { ui.finish() }
})
test("CLM-B08: a saved keyless custom text model shows the configured placeholder and saves an empty Key", async () => {
  const saved: PublicModel = { ...textModel, id: "00000000-0000-4000-8000-000000000104", provider: "custom", providerName: "本地供应商", name: "本地模型", endpoint: "http://192.0.2.10:11434/v1", modelId: "local-text", contextWindow: 0 }
  const ui = editor("ModelConfigurationDialog", "ModelConfigurationDialog", { kind: "TEXT", model: saved, onClose() {} }, { models: [saved] })
  try {
    assert.equal(ui.find("API Key").element.props.value, "")
    assert.equal(ui.find("API Key").element.props.placeholder, "已配置，留空保留原密钥")
    assert.ok(ui.all().some(surface => surface.name.includes("明文传输")))
    ui.click("保存模型"); await ui.settle()
    assert.equal(ui.saves.length, 1); assert.equal(ui.saves[0].apiKey, ""); assert.equal(ui.saves[0].id, saved.id)
  } finally { ui.finish() }
})
test("CLM-B10/B11: the connection test and a cleared Key both submit an empty Key for a custom text model", async () => {
  const ui = editor("ModelConfigurationDialog", "ModelConfigurationDialog", { kind: "TEXT", onClose() {} }, { test: async () => ({ ok: true, modelId: "local-text", kind: "TEXT", verifiedAt: new Date().toISOString(), durationMs: 12, scope: "single-model" }) })
  try {
    customKeyless(ui, "http://127.0.0.1:11434/v1")
    ui.click("测试连接"); await ui.settle()
    assert.equal(ui.tests.length, 1); assert.equal(ui.testDrafts[0].apiKey, ""); assert.equal(ui.testDrafts[0].endpoint, "http://127.0.0.1:11434/v1")
    ui.fill("API Key", "temporary-fixture"); assert.equal(ui.find("API Key").element.props.value, "temporary-fixture")
    ui.fill("API Key", ""); ui.click("保存模型"); await ui.settle()
    assert.equal(ui.saves.length, 1); assert.equal(ui.saves[0].apiKey, "")
  } finally { ui.finish() }
})
