// docs/620 real-target check: synthetic isolated root with one work, no models and no credentials.
import assert from 'node:assert/strict'
import { mkdir, realpath, writeFile } from 'node:fs/promises'
import { basename, join, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import { Workspaces } from '../desktop/service/workspaces'
import { directoryIdentity } from '../desktop/core/root-ownership'
import { defaultState } from '../desktop/core/settings'

async function main() {
  const base = await realpath(resolve(process.argv[2])); assert(basename(base).startsWith('shakeink-custom-local-'))
  const works = new Workspaces(join(base, 'data'), resolve('prisma/migrations'))
  try {
    await works.initialize()
    const path = join(base, 'work'); await mkdir(path)
    const title = '本地模型验证作品'
    const work = await works.create(await directoryIdentity(path), { title, requestId: randomUUID() })
    const state = structuredClone(defaultState)
    state.onboarding = { version: 1, completed: true, step: 'welcome', textModelId: null, imageModelId: null, receipt: null }
    await writeFile(join(works.root, 'state.json'), JSON.stringify({ schemaVersion: 1, revision: 0, value: state }) + '\n')
    await writeFile(join(base, 'fixture.json'), JSON.stringify({ root: works.root, work: { id: work.id, novelId: work.novelId, title } }))
    console.log('Synthetic isolated root seeded without models or credentials.')
  } finally { await works.close() }
}
void main().catch(error => { console.error(error); process.exitCode = 1 })
