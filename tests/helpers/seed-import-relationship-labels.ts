import assert from "node:assert/strict"
import { createHash, randomUUID } from "node:crypto"
import { mkdir, realpath, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { basename, dirname, join, resolve } from "node:path"
import { importPlanHash } from "../../desktop/core/novel-import"
import { defaultState, stateSchema } from "../../desktop/core/settings"
import { VersionedStore } from "../../desktop/core/versioned-store"
import { loadDatabaseSeed } from "../../desktop/service/database/seed"
import { publishNovelImport } from "../../desktop/service/novel-import-publish"
import { Workspaces } from "../../desktop/service/workspaces"
import type { ImportSession } from "../../desktop/shared/novel-import"

// Used only by verify-character-panel.mjs --import-labels. Start from synthetic
// import artifacts so the real publisher, database and Electron reader all run.
async function seed() {
  const tmp = await realpath(process.argv[2])
  assert.equal(dirname(tmp), await realpath(tmpdir()))
  assert.match(basename(tmp), /^shakeink-character-ui-/)
  const root = join(tmp, "data"), source = join(tmp, "sources"), work = join(tmp, "work")
  await Promise.all([root, source, work].map(path => mkdir(path)))
  const info = await stat(work, { bigint: true })
  const id = randomUUID(), now = new Date().toISOString()
  const body = "夏知雨拜程先生为师。两人在书院门前遇到一位旅人。"
  const session: ImportSession = {
    semanticVersion: 1, version: 1, id, revision: 1, phase: "publishing", title: "关系导入桌面验收",
    files: [], units: [], selected: ["body", "character"], targets: [], infer: false, artifacts: [],
    conflicts: [], patches: [], originalProse: body, workingProse: body, workingRevision: 0,
    chapters: [{ id: "chapter-1", title: "入学", start: 0, end: body.length, content: body }],
    steps: [], coverage: { body: ["unit-body"] }, notFound: [], epoch: 1, createdAt: now, updatedAt: now,
    decisions: [], publication: { requestId: id },
  }
  const people = [
    { id: "lead", name: "夏知雨", roleType: "PROTAGONIST", relationships: [
      { target: "程先生", characterId: "teacher", description: "夏知雨拜程先生为师。", relation: "徒弟" },
      { target: "旅人", characterId: "visitor", description: "在门前擦肩而过。" },
    ] },
    { id: "teacher", name: "程先生", roleType: "SUPPORTING", relationships: [
      { target: "夏知雨", characterId: "lead", description: "程先生收下夏知雨。", relation: "师父" },
    ] },
    { id: "visitor", name: "旅人", roleType: "SUPPORTING", relationships: [] },
  ]
  async function addFile(key: string, name: string, text: string, kind: "body" | "character") {
    const path = join(source, key + ".txt"), fileId = "file-" + key, unitId = "unit-" + key
    await writeFile(path, text)
    session.files.push({
      id: fileId, name: name + ".txt", path, format: "txt", bytes: Buffer.byteLength(text),
      hash: createHash("sha256").update(text).digest("hex"), text, included: true,
    })
    session.units.push({ id: unitId, fileId, start: 0, end: text.length, text, kind })
    return unitId
  }
  await addFile("body", "正文", body, "body")
  for (const { id, name, roleType, relationships } of people) {
    const text = relationships.map(row => row.description).join("") || "从书院门前走过。"
    const unitId = await addFile(id, name, text, "character")
    session.artifacts.push({
      id, kind: "character", name, text, origin: "confirmed",
      facts: { roleType, relationships: JSON.stringify(relationships) },
      sourceUnitIds: [unitId], evidence: [{ unitId, quote: text }],
    })
  }
  const works = new Workspaces(root, resolve("prisma/migrations"), await loadDatabaseSeed(resolve("prisma/empty-database.json")))
  try {
    await works.initialize()
    const state = new VersionedStore(join(root, "state.json"), defaultState, stateSchema.parse)
    const snapshot = await state.read()
    snapshot.value.onboarding = { version: 1, completed: true, step: "welcome", textModelId: null, imageModelId: null, receipt: null }
    await state.update(snapshot.revision, snapshot.value)
    const receipt = await publishNovelImport(works, {
      session, selection: { path: work, device: String(info.dev), inode: String(info.ino) }, importHash: importPlanHash(session),
    })
    console.log(JSON.stringify({ novelId: receipt.novelId }))
  } finally {
    await works.close()
  }
}

void seed().catch(error => { console.error(error); process.exitCode = 1 })
