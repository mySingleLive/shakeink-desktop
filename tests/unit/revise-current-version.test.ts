import test from "node:test"
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"

// docs/629 测试用例 §1（RU）。纯函数与命令目录；不涉及界面与真实按键。
import { platformCommands } from "../../desktop/shared/command-registry"
import { bindingConflicts, editBinding } from "../../desktop/core/shortcuts"
import { commandContextsOverlap } from "../../desktop/core/shortcut-context"
import { composerBindingHint } from "../../src/lib/desktop/composer-shortcuts"
import { getMentionAtCaret, filterMentionGroups } from "../../src/components/chat/composer-editor"
import { meaningfulRequirements } from "../../src/lib/story-navigation"
import { registerStoryNavigationEscape, storyNavigationEscapeOwner } from "../../src/lib/desktop/story-navigation-escape"
import type { MentionGroup } from "../../src/components/chat/use-mention-candidates"

const PLATFORMS = ["darwin", "win32"] as const

test("RU-01: storyNavigation.escape 命令目录", () => {
  for (const platform of PLATFORMS) {
    const command = platformCommands(platform).find(c => c.id === "storyNavigation.escape")
    assert.ok(command, platform)
    assert.equal(command.scope, "global")
    assert.deepEqual(command.defaults, ["Escape"])
    assert.equal(command.group, "AI 输入框")
    assert.equal(command.contexts?.storyNavigation, true)
    assert.equal(command.contexts?.mention, false)
  }
})

test("RU-02: ai.stop 上下文排除创作面板", () => {
  for (const platform of PLATFORMS) assert.equal(platformCommands(platform).find(c => c.id === "ai.stop")!.contexts?.storyNavigation, false)
})

test("RU-03/RU-04: Escape 上不新增冲突", () => {
  for (const platform of PLATFORMS) {
    const commands = platformCommands(platform)
    const c = (id: string) => commands.find(x => x.id === id)!
    for (const other of ["ai.stop", "selectionAi.escape", "worldline.escape", "ai.mentionClose", "liveEditor.escape"]) {
      assert.equal(commandContextsOverlap(c("storyNavigation.escape"), c(other)), false, `${platform} ${other}`)
    }
    const ids = (id: string) => bindingConflicts(commands, {}, id, "Escape", 0).map(x => x.command.id).sort()
    assert.ok(!ids("ai.stop").includes("storyNavigation.escape"))
    // 与 ai.stop 同构：仅与作用域更窄的 input.cancel / md.selectionCancel 静态重叠，运行时由 wants() 让给它们。
    assert.deepEqual(ids("storyNavigation.escape"), ["input.cancel", "md.selectionCancel"])
    assert.deepEqual(ids("ai.stop"), ["input.cancel", "md.selectionCancel"])
  }
})

test("RU-05: 改绑冲突原子转移", () => {
  for (const [platform, key] of [["darwin", "Cmd+L"], ["win32", "Ctrl+L"]] as const) {
    const commands = platformCommands(platform)
    assert.throws(() => editBinding(commands, {}, "storyNavigation.escape", key, 0), /快捷键与其他命令冲突/)
    const next = editBinding(commands, {}, "storyNavigation.escape", key, 0, true)
    assert.deepEqual(next["storyNavigation.escape"], [key])
    assert.deepEqual(next["composer.focus"], [])
  }
})

test("RU-06: 生成的命令目录与源一致", () => {
  execFileSync(process.execPath, ["scripts/verify-command-catalogs.mjs"], { stdio: "pipe" })
})

test("RU-07: 输入框提示动词", () => {
  const commands = platformCommands("darwin")
  assert.equal(composerBindingHint(commands, {}), "Enter 发送，Shift+Enter 换行")
  assert.equal(composerBindingHint(commands, {}, "提交"), "Enter 提交，Shift+Enter 换行")
  assert.equal(composerBindingHint(commands, { "ai.send": [] }, "提交"), "点击提交按钮，Shift+Enter 换行")
})

test("RU-08: @ 检测", () => {
  assert.deepEqual(getMentionAtCaret("改 @玄", 4), { start: 2, query: "玄" })
  assert.equal(getMentionAtCaret("a@b c", 5), null)
  assert.equal(getMentionAtCaret("无", 1), null)
  assert.deepEqual(getMentionAtCaret("@", 1), { start: 0, query: "" })
})

test("RU-09: 候选过滤", () => {
  const item = (name: string, kind: string, extra: Record<string, unknown> = {}) => ({ name, kind, insertText: `@[${kind}/${name}]`, groupLabel: kind, ...extra })
  const groups = [
    { key: "world", label: "世界观", items: [item("玄梁", "world"), item("青州", "world")] },
    { key: "scene", label: "场景", items: [item("城门", "scene", { detail: "玄 梁 北门" })] },
    { key: "character", label: "角色", items: [item("林默", "character")] },
  ] as unknown as MentionGroup[]
  const out = filterMentionGroups(groups, "玄梁")
  assert.deepEqual(out.map(g => g.key), ["world", "scene"])
  assert.deepEqual(out[0].items.map(i => i.name), ["玄梁"])
  assert.deepEqual(filterMentionGroups(groups, "").map(g => g.items.length), [2, 1, 1])
  assert.deepEqual(filterMentionGroups(groups, "WORLD/青").map(g => g.items.map(i => i.name)), [["青州"]])
})

test("RU-10: 只有模板行视为空", () => {
  assert.equal(meaningfulRequirements("revise", "希望改进：\n需要保留：\n其他要求："), "")
  assert.equal(meaningfulRequirements("revise", "  把顺律改成血脉等级  "), "把顺律改成血脉等级")
})

test("RU-11: Esc 归属登记", () => {
  const root = { contains: (t: unknown) => t === inside } as unknown as HTMLElement
  const inside = {} as HTMLElement, outside = {} as HTMLElement
  let wants = true, ran = 0
  const dispose = registerStoryNavigationEscape({ root: () => root, wants: () => wants, run: () => { ran++ } })
  assert.ok(storyNavigationEscapeOwner(inside))
  assert.equal(storyNavigationEscapeOwner(outside), null)
  wants = false
  assert.equal(storyNavigationEscapeOwner(inside), null)
  dispose()
  wants = true
  assert.equal(storyNavigationEscapeOwner(inside), null)
  assert.equal(ran, 0)
})
