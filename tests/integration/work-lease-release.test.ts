import assert from "node:assert/strict"
import { test } from "node:test"
import { mkdtemp, mkdir, readFile, rm } from "node:fs/promises"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { DirectoryAuthority } from "../../desktop/main/directory-authority"
import { Workspaces } from "../../desktop/service/workspaces"
import { prisma } from "../../src/lib/db"

const grants = new DirectoryAuthority()
async function selected(path: string) { const grant = await grants.issue(path, "create-work", "release-fixture"); return grants.consume(grant.id, "create-work", "release-fixture") }
const migrations = join(process.cwd(), "prisma/migrations")

interface FixtureConnection {
  db: { $disconnect(): Promise<void> }
  engine: { closed: boolean; close(): Promise<void> }
  unlock(): Promise<void>
}
type Internals = { slots: Map<string, { connection: Promise<FixtureConnection> }> }

test("WLP-40: a failed prisma disconnect still releases the lease once the engine really closed", { timeout: 120000 }, async () => {
  const root = await mkdtemp(join(tmpdir(), "shakeink-lease-release-"))
  const works = new Workspaces(join(root, "app"), migrations)
  try {
    await works.initialize()
    const directory = join(root, "work"); await mkdir(directory)
    const work = await works.create(await selected(directory), { title: "释放兜底", requestId: "release-disconnect-failure" })
    await works.run(work.id, () => prisma.novel.count())
    const connection = await (works as unknown as Internals).slots.get(work.id)!.connection
    const disconnect = connection.db.$disconnect.bind(connection.db)
    let first = true
    connection.db.$disconnect = async () => { if (first) { first = false; throw new Error("fixture disconnect failure") }; await disconnect() }
    await assert.rejects(works.close(), /fixture disconnect failure/)
    // 引擎确实关闭了，锁必须已经释放；修复前锁会一直留到下次关闭。
    await assert.rejects(readFile(join(work.path, ".shakeink-lock", "owner.json")), { code: "ENOENT" })
    await works.close()
    assert.equal(await works.run(work.id, () => prisma.novel.count()), 1)
  } finally { await works.close().catch(() => undefined); await rm(root, { recursive: true, force: true }) }
})

test("WLP-44: a released lease tolerates a repeated close of the same connection", { timeout: 120000 }, async () => {
  const root = await mkdtemp(join(tmpdir(), "shakeink-lease-idempotent-"))
  const works = new Workspaces(join(root, "app"), migrations)
  try {
    await works.initialize()
    const directory = join(root, "work"); await mkdir(directory)
    const work = await works.create(await selected(directory), { title: "释放幂等", requestId: "release-idempotent" })
    await works.run(work.id, () => prisma.novel.count())
    const connection = await (works as unknown as Internals).slots.get(work.id)!.connection
    const disconnect = connection.db.$disconnect.bind(connection.db)
    let first = true
    connection.db.$disconnect = async () => { if (first) { first = false; throw new Error("fixture disconnect failure") }; await disconnect() }
    await assert.rejects(works.close(), /fixture disconnect failure/)
    // 第二次关闭不得因为锁目录已被删除而抛「unsafe directory」。
    await works.close()
    await works.close()
    await assert.rejects(readFile(join(work.path, ".shakeink-lock", "owner.json")), { code: "ENOENT" })
  } finally { await works.close().catch(() => undefined); await rm(root, { recursive: true, force: true }) }
})

test("WLP-41: an engine that never closes keeps its lease", { timeout: 120000 }, async () => {
  const root = await mkdtemp(join(tmpdir(), "shakeink-lease-engine-"))
  const works = new Workspaces(join(root, "app"), migrations)
  try {
    await works.initialize()
    const directory = join(root, "work"); await mkdir(directory)
    const work = await works.create(await selected(directory), { title: "引擎未关", requestId: "release-engine-open" })
    await works.run(work.id, () => prisma.novel.count())
    const connection = await (works as unknown as Internals).slots.get(work.id)!.connection
    const close = connection.engine.close.bind(connection.engine)
    connection.engine.close = async () => { throw new Error("fixture engine close failure") }
    await assert.rejects(works.close(), /fixture engine close failure/)
    // 引擎仍开着：锁必须保留，否则别的进程会在我们仍可写时打开同一个库。
    assert.equal(JSON.parse(await readFile(join(work.path, ".shakeink-lock", "owner.json"), "utf8")).pid, process.pid)
    connection.engine.close = close
    await works.close()
    await assert.rejects(readFile(join(work.path, ".shakeink-lock", "owner.json")), { code: "ENOENT" })
  } finally { await works.close().catch(() => undefined); await rm(root, { recursive: true, force: true }) }
})
