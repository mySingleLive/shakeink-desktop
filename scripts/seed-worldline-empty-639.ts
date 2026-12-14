import { mkdir, stat, realpath } from "node:fs/promises"
import { join, resolve } from "node:path"
import { Workspaces } from "../desktop/service/workspaces"
import { VersionedStore } from "../desktop/core/versioned-store"
import { defaultState, stateSchema } from "../desktop/core/settings"

// docs/639: an isolated native-test precondition only — a fresh work whose planning document has no worldline.
// Not shipped UI data; nothing here touches a real work.
async function seed() {
  const directory = await realpath(resolve(process.argv[2]))
  const root = join(directory, "data"), path = join(directory, "work")
  await mkdir(path, { recursive: true })
  const info = await stat(path, { bigint: true })
  const works = new Workspaces(root, resolve("prisma/migrations"))
  try {
    await works.initialize()
    const state = new VersionedStore(join(root, "state.json"), defaultState, stateSchema.parse)
    const snapshot = await state.read()
    // The first-run guide has its own tests; this fixture exercises the workbench itself.
    snapshot.value.onboarding = { version: 1, completed: true, step: "welcome", textModelId: null, imageModelId: null, receipt: null }
    await state.update(snapshot.revision, snapshot.value)
    const work = await works.create({ path, device: String(info.dev), inode: String(info.ino) }, { title: "世界线空态夹具", requestId: "worldline-empty-639" })
    console.log(JSON.stringify({ novelId: work.novelId, workId: work.id, title: work.title }))
  } finally {
    await works.close()
  }
}

void seed().catch(error => { console.error(error); process.exitCode = 1 })
