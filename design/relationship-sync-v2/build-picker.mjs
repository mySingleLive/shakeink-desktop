/**
 * Offline UI study. Run with Node 24 from any directory. Only the two siblings
 * picker.js and picker.css are written. The desktop app is never started.
 */
import { readFile, writeFile } from "node:fs/promises"
import { resolve } from "node:path"
import { build } from "esbuild"
import postcss from "postcss"
import { compile } from "tailwindcss"

const dir = import.meta.dirname
const root = resolve(dir, "../..")
const read = path => readFile(resolve(root, path), "utf8")
const picker = await read("src/components/chat/ModelPicker.tsx")
const logo = await read("src/components/chat/provider-logos.tsx")
const license = await read("public/brands/providers/LICENSE.txt")

const assets = {}
for (const path of ["models/openai", "providers/deepseek", "models/anthropic", "models/google"]) {
  const svg = await read("public/brands/" + path + ".svg")
  assets[path] = "data:image/svg+xml;base64," + Buffer.from(svg).toString("base64")
}

const demo = `
import { createRoot } from "react-dom/client"
import { flushSync } from "react-dom"
import { create } from "zustand"
import { ModelPicker } from "@/components/chat/ModelPicker"

const efforts = { default: "默认", low: "低", medium: "中", high: "高" }
const options = Object.entries(efforts).map(([value, label]) => ({ value, label }))
function sample(id, name, provider, contextWindow, thinkingEfforts = options) {
  return { id, name, provider, modelId: id, contextWindow, thinkingEfforts, free: false, tier: "NORMAL" }
}
const catalog = [
  sample("gpt-5", "GPT-5", "openai", 400000),
  sample("gpt-5-mini", "GPT-5 mini", "openai", 400000),
  sample("deepseek-v3.2", "DeepSeek V3.2", "deepseek", 128000, []),
  sample("claude-sonnet", "Claude Sonnet 4", "anthropic", 200000),
  sample("gemini-flash", "Gemini 2.5 Flash", "google", 1000000, []),
  sample("custom", "自定义模型", "custom", 32000, []),
]

const active = new WeakMap()
function mount(element, { onChange, empty = false, mode = "sync" } = {}) {
  active.get(element)?.()
  element.dataset.syncPicker = mode
  const models = empty ? [] : catalog
  const modelId = models[0]?.id ?? null
  const useChatModels = () => ({ data: { models, defaultModelId: modelId } })
  const useChatStore = create(set => ({
    conversationId: null, draftId: mode, accountId: "preview",
    modelChoice: { modelId, effort: empty ? null : "medium" },
    modelEffortMemory: empty ? {} : { [modelId]: "medium" },
    setModelChoice: modelChoice => set({ modelChoice }),
    rememberModelChoice() {},
    rememberModelEffort: (id, value) => set(state => ({
      modelEffortMemory: { ...state.modelEffortMemory, [id]: value },
    })),
  }))
  function report({ modelId, effort }) {
    onChange?.({ name: models.find(m => m.id === modelId)?.name ?? "", effort: efforts[effort] ?? "" })
  }
  const unsubscribe = useChatStore.subscribe(({ modelChoice: next }, { modelChoice: prev }) => {
    if (next.modelId !== prev.modelId || next.effort !== prev.effort) report(next)
  })
  const root = createRoot(element)
  function unmount() {
    if (active.get(element) !== unmount) return
    active.delete(element)
    unsubscribe()
    root.unmount()
    delete element.dataset.syncPicker
  }
  active.set(element, unmount)
  flushSync(() => root.render(<ModelPicker useChatModels={useChatModels} useChatStore={useChatStore} />))
  report(useChatStore.getState().modelChoice)
  return Object.assign(unmount, { unmount })
}
window.syncPicker = { mount }
`

// Bind the two hooks per mounted instance. The real component, its portal,
// keyboard behavior, effort submenu, selection memory and logo remain in use.
function replace(source, match, replacement) {
  if (!source.includes(match)) throw Error("Preview needs updating for " + match)
  return source.replace(match, replacement)
}
const script = await build({
  absWorkingDir: root,
  stdin: { contents: demo, sourcefile: "preview.tsx", resolveDir: root, loader: "tsx" },
  bundle: true, write: false, format: "iife", platform: "browser",
  target: "es2022", minify: true, jsx: "automatic", charset: "utf8",
  define: { "process.env.NODE_ENV": '"production"', fetch: "undefined" },
  banner: { js: "/*! Offline design. Embedded brand SVGs\n" + license + "\n*/" },
  plugins: [{
    name: "offline-model-menu",
    setup(plugin) {
      plugin.onLoad({ filter: /[/\\]chat[/\\]ModelPicker\.tsx$/ }, () => {
        let source = replace(picker, "export function ModelPicker() {",
          "export function ModelPicker({ useChatModels, useChatStore }) {")
        // Drop imports, including their type-only bindings, before resolution.
        source = source.replace(/^import .* from "@\/(?:components\/chat\/use-chat-models|stores\/chat)"$/gm, "")
        // The local draft branch is the only reachable path. Omit the dormant
        // conversation writer entirely, including its URL, from the file:// asset.
        source = source.replace(/    const pending=writes\.current\.then\([\s\S]*?    return pending\n/, "")
        if (/fetch\(|\/api\//.test(source)) throw Error("Unexpected network path in preview")
        source = source.replace(/<(DropdownMenu(?:Sub)?Content) /g, "<$1 data-sync-picker-menu='' ")
        return { contents: source, loader: "tsx" }
      })
      plugin.onResolve({ filter: /^@\/(?:components\/chat\/use-chat-models|stores\/chat)$/ }, () => {
        throw Error("Do not include live data in the design bundle")
      })
      plugin.onLoad({ filter: /[/\\]chat[/\\]provider-logos\.tsx$/ }, () => ({
        loader: "tsx",
        contents: "const previewAssets = " + JSON.stringify(assets) + "\n" +
          replace(logo, "src={`/brands/${family}/${asset}.svg`}", "src={previewAssets[family + '/' + asset]}"),
      }))
    },
  }],
})

// Take the app's shared menu layer, both themes and the actual trigger's
// Tailwind utilities. Portal positioners need their own local z-index tokens.
const app = postcss.parse(await read("src/app/globals.css"))
const menu = app.nodes.find(node => node.name === "layer" && node.nodes?.some(n => n.selector === ".ui-menu"))
const colors = app.nodes.find(node => node.name === "theme" && node.params === "inline")
if (!menu || !colors) throw Error("Missing shared menu or theme")
const scope = ":is([data-sync-picker], .isolate:has(> [data-sync-picker-menu]))"
const rules = ["/* Offline preview, generated by build-picker.mjs */"]
for (const rule of app.nodes) {
  if (rule.type !== "rule" || !rule.selectors.some(s => [":root", ".paper", ".ink"].includes(s))) continue
  const declarations = rule.nodes.filter(d => d.type === "decl" &&
    /^--(foreground|muted-foreground|popover(-foreground)?|hover-wash|primary|border|destructive|ring|input|menu-[\w-]+|z-(sub)?menu)$/.test(d.prop))
  const theme = rule.selectors.includes(".ink") ? "html.ink " : ""
  if (declarations.length) rules.push(theme + scope + " {\n  " + declarations.join(";\n  ") + ";\n}")
}

rules.push(`
${scope} { box-sizing: border-box; }
${scope} *, ${scope} *::before { box-sizing: border-box; }
.isolate:has(> [data-sync-picker-menu]) { isolation: isolate; outline: none; }
[data-sync-picker] [data-slot="dropdown-menu-trigger"] {
  margin: 0; padding: 0; background: transparent; border: none;
  font: inherit; letter-spacing: inherit; cursor: pointer;
}
[data-sync-picker] img, [data-sync-picker-menu] img { display: block; }
`)

const candidates = [...picker.matchAll(/className="([^"]+)"/g)]
  .filter(match => !match[1].includes("bg-success/"))
  .flatMap(match => match[1].split(/\s+/))
  .filter(name => !name.startsWith("ui-menu"))
const compiler = await compile([
  await read("node_modules/tailwindcss/theme.css"), colors.toString(),
  "@custom-variant dark (&:is(.ink *)); @tailwind utilities;",
].join("\n"))
const utilities = postcss.parse(compiler.build([...candidates, "object-contain", "dark:invert"]))
utilities.nodes.filter(node => ["property", "layer"].includes(node.name)).forEach(node => node.remove())
utilities.walkDecls(d => {
  if (d.value === "var(" + d.prop + ")") d.remove()
  else d.value = d.value.replace(/([\d.]+)rem/g, (_, n) => Number(n) * 16 + "px")
})
for (const group of [menu.clone(), utilities]) {
  group.walkRules(rule => {
    if (rule.parent.name === "keyframes") return
    rule.selectors = rule.selectors.map(s => s === ":root" || s === ":host" ? scope : (scope + " " + s))
    rule.selectors = [...new Set(rule.selectors)]
  })
  rules.push(group.nodes.join("\n"))
}
const css = rules.join("\n").replaceAll("ui-menu-in ", "sync-preview-menu-in ")
await writeFile(resolve(dir, "picker.css"), css + "\n")
await writeFile(resolve(dir, "picker.js"), script.outputFiles[0].contents)
