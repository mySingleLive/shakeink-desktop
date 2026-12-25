// Child-process probe for SLIM-U09b. It replaces the shared sharp loader with
// a failing, decode-failing or real implementation, then calls exactly one
// entry so the parent test can compare load failure, decode failure and
// success. Never used by the product; only spawned by the unit test.
import {mock} from 'node:test'
import {pathToFileURL} from 'node:url'
import {resolve, join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {mkdtemp, writeFile, rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'

type Mode = 'A' | 'B' | 'C'
const project = resolve(import.meta.dirname, '../..')
const [entry, requested] = process.argv.slice(2)
let current: Mode = 'C'
let calls = 0

function normalizeError(error: unknown) {
  const value = error as {name?: string, code?: unknown, message?: string, status?: unknown, constructor?: {name?: string}}
  return {name: value?.name ?? String(error), code: value?.code ?? null, message: value?.message ?? String(error), status: value?.status ?? null, constructor: value?.constructor?.name ?? null}
}
async function measure(real: unknown, run: () => Promise<unknown>) {
  const before = calls
  current = requested as Mode
  try { return {ok: true, value: await run(), phaseCalls: calls - before, calls} }
  catch (error) { return {ok: false, error: normalizeError(error), phaseCalls: calls - before, calls} }
}

async function main() {
  if (!entry || !['A', 'B', 'C'].includes(requested)) { console.error('usage: <entry> <A|B|C>'); process.exitCode = 2; return }
  const real = (await import('sharp')).default
  mock.module(pathToFileURL(resolve(project, 'desktop/shared/sharp.ts')).href, {
    exports: {
      loadSharp: async () => {
        calls++
        if (current === 'A') throw new Error('SHARP_LOAD_FAILED')
        if (current === 'B') return (() => { throw new Error('SHARP_DECODE_FAILED') }) as never
        return real as never
      },
    },
  })
  const png = await real({create: {width: 40, height: 60, channels: 4, background: '#c4ab85'}}).png().toBuffer()
  const temporary = await mkdtemp(join(tmpdir(), 'shakeink-sharp-probe-'))
  const directory = () => mkdtemp(join(temporary, 'dir-'))
  const measureEntry = (run: () => Promise<unknown>) => measure(real, run)
  const previewHost = () => ({
    owner: 'window-a',
    files: {savePreviewImage: async () => ({status: 'saved'})},
    assertActive() {},
    writePng: async () => {},
    readPng: async () => new Blob([Uint8Array.from(png)], {type: 'image/png'}),
  }) as never
  const copyId = '10000000-0000-4000-8000-000000000001'
  const previewInput = () => ({action: 'copy', copyId, name: 'probe.png', mime: 'image/png', bytes: Uint8Array.from(png)})

  const entries: Record<string, () => Promise<unknown>> = {
    async generateMainImage() {
      const {ModelGateway} = await import('../../desktop/core/model-authorization')
      const {generateMainImage} = await import('../../desktop/main/image-generation')
      const model = {id: randomUUID(), name: 'isolated image', provider: 'openai' as const, protocol: 'openai' as const, modelId: 'gpt-image-1', endpoint: 'https://fixture.invalid/v1', kind: 'IMAGE' as const, contextWindow: 0, enabled: true, authRevision: 1, keyMask: '••••••••', thinkingLevels: [], defaultThinking: 'default'}
      const gateway = new ModelGateway({keyFor: async () => 'isolated-main-only-key', fetch: async () => Response.json({data: [{b64_json: png.toString('base64')}]})})
      gateway.replace({id: model.id, authRevision: 1, endpoint: model.endpoint, kind: 'IMAGE', enabled: true, provider: 'openai', protocol: 'openai'})
      const lease = gateway.begin(model.id, 'IMAGE')
      try {
        return await measureEntry(async () => {
          const image = await generateMainImage({model, lease, gateway, prompt: 'probe'})
          return {kind: 'generated', mimeType: image.mimeType, equalsPng: Buffer.from(image.bytes).equals(png)}
        })
      } finally { gateway.finish(lease) }
    },
    async previewRun() {
      const {PreviewImageActions} = await import('../../desktop/main/preview-image')
      const actions = new PreviewImageActions()
      return measureEntry(() => actions.run(previewInput(), previewHost()))
    },
    async previewMatches() {
      const {PreviewImageActions} = await import('../../desktop/main/preview-image')
      const actions = new PreviewImageActions()
      const host = previewHost()
      const first = await actions.run(previewInput(), host)
      if (first !== 'copied') throw new Error('setup copy did not succeed: ' + first)
      return measureEntry(() => actions.matches(copyId, host))
    },
    async avatarStage() {
      const {AvatarAssetService} = await import('../../desktop/main/avatar-assets')
      const service = new AvatarAssetService({root: await directory()})
      const owner = 'window-a', session = randomUUID()
      service.begin(owner, session)
      const path = join(temporary, 'avatar.png')
      await writeFile(path, png)
      try {
        return await measureEntry(async () => {
          const preview = await service.stageSelected(owner, session, path)
          return {draftId: preview.draftId, hasPreview: preview.previewDataUrl.startsWith('data:image/png;base64,'), width: preview.width, height: preview.height, bytes: preview.bytes}
        })
      } finally { service.close() }
    },
    async workspaceSave() {
      const {WorkspaceAssets} = await import('../../desktop/service/workspace-assets')
      const assets = new WorkspaceAssets(await directory())
      return measureEntry(async () => {
        const stored = await assets.save(png)
        return {id: stored.id, filename: stored.filename, mime: stored.mime}
      })
    },
    async workspaceImport() {
      const {WorkspaceAssets} = await import('../../desktop/service/workspace-assets')
      const assets = new WorkspaceAssets(await directory(), {inbox: true})
      return measureEntry(async () => {
        const stored = await assets.importChatImage(new Uint8Array(png))
        return {id: stored.id, filename: stored.filename, mime: stored.mime}
      })
    },
    async chatImages() {
      const {WorkspaceAssets} = await import('../../desktop/service/workspace-assets')
      const {runInDatabaseContext} = await import('../../desktop/service/context')
      const {loadChatImages} = await import('../../desktop/handlers/chat/images')
      const assets = new WorkspaceAssets(await directory())
      const workspaceId = '1c0208ae-8948-49e4-a1ce-f6fdd1b1e2dc'
      const {filename} = await assets.save(png)
      const scope = {userId: 'local-author', novelId: 'work1'}
      const reference = {title: 'probe', src: `/_desktop/assets/${workspaceId}/${filename}`, novelId: scope.novelId}
      const database = {novel: {findFirst: async ({where}: {where: {id: string, userId: string}}) => where.id === scope.novelId && where.userId === scope.userId ? {id: scope.novelId} : null}} as never
      return runInDatabaseContext({workspaceId, assets, database}, () => measureEntry(async () => {
        const parts = await loadChatImages(scope, [reference])
        return {parts: parts.length, mediaTypes: parts.map(part => part.mediaType)}
      }))
    },
    async normalizeAttachment() {
      const {normalizeChatAttachment} = await import('../../desktop/service/chat-attachments')
      return measureEntry(async () => {
        const out = await normalizeChatAttachment(png, 10 * 1024 * 1024)
        return {kind: 'buffer', length: out.length, equalsPng: out.equals(png)}
      })
    },
    async decodeSceneImage() {
      const {decodeSceneImage} = await import('../../src/lib/services/scene-image')
      return measureEntry(() => decodeSceneImage(png, 'image/png'))
    },
  }

  const run = entries[entry]
  if (!run) { console.error('unknown entry: ' + entry); process.exitCode = 2; return }
  try {
    const outcome = await run()
    console.log('PROBE ' + JSON.stringify({entry, mode: requested, ...outcome as object}))
  } finally {
    await rm(temporary, {recursive: true, force: true})
  }
}

main().catch(error => { console.error(error); process.exitCode = 1 })
