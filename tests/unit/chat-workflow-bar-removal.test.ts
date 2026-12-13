import assert from "node:assert/strict"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"

// docs/632: the chat pane no longer renders the 创作进度 bar; the component and
// the sidebar entry stay.
const chatPanel = readFileSync("src/components/layout/ChatPanel.tsx", "utf8")
const workflowPanel = readFileSync("src/components/content/StoryWorkflowPanel.tsx", "utf8")
const sidebarTree = readFileSync("src/components/layout/SidebarTree.tsx", "utf8")

test("CW-01 the chat panel neither imports nor renders the story workflow bar", () => {
  assert.equal(chatPanel.includes("StoryWorkflowBar"), false, "ChatPanel must not reference StoryWorkflowBar")
})

test("CW-02 the story workflow bar component itself is kept", () => {
  assert.equal(workflowPanel.includes("export function StoryWorkflowBar"), true)
})

test("CW-03 the sidebar keeps its 创作进度 entry", () => {
  assert.equal(sidebarTree.includes('openSimpleTab("story-workflow"'), true)
  assert.equal(sidebarTree.includes('"创作进度"'), true)
})

// CW-06: no test may keep asserting on the removed element. The needle is
// assembled at runtime so this file does not match itself.
const removedElement = "<" + "StoryWorkflowBar"
function testSources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return testSources(path)
    return /\.(ts|tsx)$/.test(entry.name) ? [path] : []
  })
}

test("CW-06 no test asserts on the removed workflow bar element", () => {
  const hits = testSources("tests").filter(file => readFileSync(file, "utf8").includes(removedElement))
  assert.deepEqual(hits, [])
})
