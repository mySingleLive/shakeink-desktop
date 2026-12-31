import assert from "node:assert/strict"
import { test } from "node:test"
import { compactCreationTools } from "../../src/lib/ai/compact-tools"
import { estimateToolTokens } from "../../src/lib/ai/prompt-budget"
import { createAgentTools } from "../../src/lib/ai/tools"

// Construct real schemas only. No story tool, database or model is invoked.
const tools = createAgentTools({ userId: "test", novelId: "isolated" })
const call = { toolCallId: "test-load", messages: [], context: {} }

for (const lazyCatalog of [false, true]) {
  test(`compact tool loader is available before the first dynamic selection (lazy=${lazyCatalog})`, async () => {
    const compact = compactCreationTools(tools, 16000, 48, { lazyCatalog })
    assert.ok((await compact.prepare()).includes("loadCreationTools"))
    await compact.prime(["checkChapterNarrative", "approveOutline", "drawChapterCandidates"])
    assert.ok(compact.activeTools().includes("loadCreationTools"))
    assert.equal(compact.activeTools().includes("listCreationTools"), lazyCatalog)
    const active = compact.activeSet()
    assert.ok(active.loadCreationTools?.execute)
    assert.ok(active.drawChapterCandidates)
    assert.ok(!active.createForeshadow)
    const result = await active.loadCreationTools.execute({ names: ["createForeshadow", "listForeshadows"] }, call)
    assert.ok(result && "ok" in result && result.ok)
    assert.ok(compact.activeSet().createForeshadow)
    assert.ok(compact.activeSet().listForeshadows)
    assert.ok(compact.activeSet().loadCreationTools)
    assert.ok(await estimateToolTokens(compact.activeSet()) <= 16000)
  })
}

test("lazy discovery and loading survive core trimming", async () => {
  const compact = compactCreationTools(tools, 2000, 16, { lazyCatalog: true })
  const active = await compact.prepare()
  assert.ok(active.includes("loadCreationTools"))
  assert.ok(active.includes("listCreationTools"))
  assert.ok(await estimateToolTokens(compact.activeSet()) <= 2000)
})

test("the unbound creation wizard still exposes only the allowed tools", async () => {
  const unbound = createAgentTools({ userId: "test", novelId: null })
  const include = (name: string) => ["startNovelFromChat", "askUserQuestion"].includes(name)
  const compact = compactCreationTools(unbound, 16000, 48, { include })
  await compact.prepare()
  await compact.prime(["loadCreationTools", "createForeshadow"])
  assert.deepEqual(compact.activeTools().sort(), ["askUserQuestion", "startNovelFromChat"])
})
