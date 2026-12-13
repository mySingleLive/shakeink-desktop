import test from "node:test"
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"

// docs/630 test cases WU-87 (plan §4.12): every manifest-listed file modified for the live preview records its real
// sha256, the adapted status and a reason citing docs/630; `disposition` stays as imported.
const CHANGED = [
  "src/components/editor/MarkdownEditor.tsx",
  "src/components/content/WorldPanel.tsx",
  "src/components/content/SettingContentEditor.tsx",
  "src/components/content/ForeshadowPanel.tsx",
  "src/components/content/planning/PlanningWorkspace.tsx",
  "src/components/content/planning/planning.module.css", // code review M2 (real-environment fixes)
  "src/components/content/scenario/prose/ProseView.tsx",
  "src/components/chat/StoryTaskNavigationPanel.tsx",
  "src/components/content/StoryWorkflowPanel.tsx",
]

test("WU-87: reuse manifest records the files adapted by docs/630", () => {
  const manifest = JSON.parse(readFileSync("docs/reuse-manifest.json", "utf8")) as { files: { source: string; status: string; disposition: string; currentSha256?: string; reason?: string }[] }
  for (const source of CHANGED) {
    const entry = manifest.files.find(e => e.source === source)
    assert.ok(entry, source)
    assert.equal(entry.status, "adapted-desktop-boundary", source)
    assert.equal(entry.disposition, "reuse", source)
    assert.equal(entry.currentSha256, createHash("sha256").update(readFileSync(source)).digest("hex"), source)
    assert.match(entry.reason ?? "", /docs\/630/, source)
    assert.match(entry.reason ?? "", /USER-2026-12-11-MARKDOWN-WYSIWYG/, source)
  }
})
