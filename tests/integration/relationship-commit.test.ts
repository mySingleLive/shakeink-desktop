import assert from "node:assert/strict"
import { mkdir, mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"

import { POST as assist } from "../../desktop/handlers/novels/[id]/characters/assist/route"
import { DirectoryAuthority } from "../../desktop/main/directory-authority"
import { LOCAL_AUTHOR_ID } from "../../desktop/service/context"
import { Workspaces } from "../../desktop/service/workspaces"
import { prisma } from "../../src/lib/db"

// Exercise the desktop handler without configuring any model, chat or staged save.
test("677 S1 人物关系直接保存，双方同一事务，重开、撤销及冲突保护", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "shakeink-relationship-commit-"))
  const manager = () => new Workspaces(join(root, "app"), join(process.cwd(), "prisma/migrations"))
  let works = manager()
  try {
    await works.initialize()
    const dir = join(root, "work")
    await mkdir(dir)
    const grants = new DirectoryAuthority()
    const grant = await grants.issue(dir, "create-work", "relationship-commit")
    const work = await works.create(await grants.consume(grant.id, "create-work", "relationship-commit"), {
      title: "关系直接保存测试",
      requestId: "relationship-commit-test",
    })
    const { novelId } = work
    const defaults = {
      novelId, roleType: "SUPPORTING" as const, age: "", occupation: "药师", personality: "", appearance: "",
      clothing: "", catchphrase: "", growthArc: "", relationships: [], extra: {}, bio: "不随同步改写的简介",
    }
    const unrelated = { target: "渡口客", characterId: null, description: "其他往来" }
    const [self, peer, mentor] = await works.run(work.id, async () => {
      const a = await prisma.character.create({ data: { ...defaults, name: "林晚" } })
      const b = await prisma.character.create({
        data: { ...defaults, name: "沈青", relationships: [
          unrelated, { target: a.name, description: "从前是邻居。" },
        ] },
      })
      const c = await prisma.character.create({ data: { ...defaults, name: "谢安" } })
      return [a, b, c]
    })
    const outgoing = { target: peer.name, characterId: peer.id, description: "一同查账。" }
    const incoming = { target: self.name, characterId: null, description: "如今已结盟。" }
    const discovered = { target: self.name, characterId: self.id, description: "曾经教她读书。" }
    const a = { id: self.id, expectedVersion: self.version, relationships: [outgoing] }
    const b = { id: peer.id, expectedVersion: peer.version, relationships: [unrelated, incoming] }
    const c = { id: mentor.id, expectedVersion: mentor.version, relationships: [discovered] }

    function commit(changes: unknown[], selfId = self.id) {
      return works.run(work.id, () => assist(new Request("https://local.invalid", {
        method: "POST", body: JSON.stringify({ kind: "relationshipCommit", selfId, changes }),
      }), { params: Promise.resolve({ id: novelId }) }))
    }
    const read = () => works.run(work.id, async () => ({
      people: await prisma.character.findMany({ where: { novelId }, orderBy: { id: "asc" } }),
      versions: await prisma.contentVersion.findMany({ orderBy: { id: "asc" } }),
    }))

    await t.test("中心及对方更新、补新连线后按原方向保存并写版本历史", async () => {
      const response = await commit([a, b, c])
      assert.equal(response.status, 200)
      assert.deepEqual(await response.json(), {
        characters: [a, b, c].map(({ id, expectedVersion, relationships }) => ({
          id, version: expectedVersion + 1, relationships,
        })),
      })
      await works.close()
      works = manager()
      await works.initialize()
      const { people, versions } = await read()
      for (const { id, relationships, expectedVersion } of [a, b, c]) {
        const person = people.find(p => p.id === id)!
        assert.equal(person.version, expectedVersion + 1)
        assert.deepEqual(person.relationships, relationships)
        assert.equal(person.bio, defaults.bio)
        assert.equal(person.occupation, defaults.occupation)
        const snapshots = versions.filter(v => v.targetId === id)
        assert.deepEqual(snapshots.map(v => v.version).sort(), [expectedVersion, expectedVersion + 1])
        assert.deepEqual(snapshots.find(v => v.version === person.version)?.snapshot, JSON.parse(JSON.stringify(person)))
      }
    })

    const current = { ...a, expectedVersion: a.expectedVersion + 1 }
    const next = { ...current, relationships: [] }
    const undo = { ...c, expectedVersion: c.expectedVersion + 1, relationships: [] }
    await t.test("冲突、异作、重复、越界及无关修改全部拒绝，任何一方和历史均无部分写入", async () => {
      const foreign = await works.run(work.id, async () => {
        const novel = await prisma.novel.create({ data: { userId: LOCAL_AUTHOR_ID, title: "隔离作品" } })
        return prisma.character.create({ data: { ...defaults, novelId: novel.id, name: "他作人物" } })
      })
      const before = await read()
      assert.equal((await commit([next, c])).status, 409)
      assert.equal((await commit([a, undo])).status, 409)
      assert.equal((await commit([next], foreign.id)).status, 400)
      const invalid = [
        [], [undo], [next, next], [next, { ...c, id: foreign.id }],
        [next, { ...b, expectedVersion: b.expectedVersion + 1, relationships: [incoming] }],
        [next, { ...undo, relationships: [unrelated] }],
        [{ ...next, relationships: [{ ...outgoing, characterId: foreign.id }] }],
        [{ ...next, relationships: [{ ...outgoing, characterId: self.id }] }],
        [{ ...next, relationships: [{ ...outgoing, target: "另一人" }] }],
        [{ ...next, relationships: [{ ...outgoing, description: "字".repeat(501) }] }],
        [{ ...next, relationships: Array(51).fill(outgoing) }],
        [{ ...next, bio: "不应改写" }],
      ]
      for (const changes of invalid) assert.equal((await commit(changes)).status, 400)
      assert.deepEqual(await read(), before)
    })

    await t.test("历史写入失败时，已写入的双方修改一起回滚，错误不泄露数据库诊断", async () => {
      const before = await read()
      await works.run(work.id, async () => {
        await prisma.$executeRawUnsafe("CREATE FUNCTION fixture_fail_history() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'fixture rollback'; END; $$")
        await prisma.$executeRawUnsafe('CREATE TRIGGER fixture_fail_history BEFORE INSERT ON "ContentVersion" FOR EACH ROW EXECUTE FUNCTION fixture_fail_history()')
      })
      try {
        const response = await commit([next, undo])
        assert.equal(response.status, 500)
        assert.doesNotMatch(await response.text(), /fixture rollback/)
        assert.deepEqual(await read(), before)
      } finally {
        await works.run(work.id, async () => {
          await prisma.$executeRawUnsafe('DROP TRIGGER IF EXISTS fixture_fail_history ON "ContentVersion"')
          await prisma.$executeRawUnsafe("DROP FUNCTION IF EXISTS fixture_fail_history()")
        })
      }
    })

    await t.test("仅撤销对方新连线，中心人物不升版，重复快照不写历史", async () => {
      const response = await commit([current, undo])
      assert.equal(response.status, 200)
      assert.deepEqual(await response.json(), {
        characters: [
          { id: current.id, version: current.expectedVersion, relationships: current.relationships },
          { id: undo.id, version: undo.expectedVersion + 1, relationships: [] },
        ],
      })
      const { people, versions } = await read()
      assert.deepEqual(people.find(p => p.id === mentor.id)!.relationships, [])
      assert.equal(versions.length, 7)
    })

    await t.test("同名歧义时不可替另一人改写自由文本关系", async () => {
      await works.run(work.id, () => prisma.character.create({ data: { ...defaults, name: self.name } }))
      const before = await read()
      const removeUnlinked = { ...b, expectedVersion: b.expectedVersion + 1, relationships: [unrelated] }
      assert.equal((await commit([next, removeUnlinked])).status, 400)
      assert.deepEqual(await read(), before)
    })

    await t.test("693 同组关系只能由同一中心的两个相连对象成对补齐或撤销，原交易保持不变", async () => {
      const [center, left, right] = await works.run(work.id, async () => {
        const a = await prisma.character.create({ data: { ...defaults, name: "江临" } })
        const c = await prisma.character.create({ data: { ...defaults, name: "顾景" } })
        const b = await prisma.character.create({ data: { ...defaults, name: "孟离", relationships: [
          unrelated, { target: c.name, characterId: c.id, description: "买卖药材。" },
        ] } })
        return [a, b, c]
      })
      const row = (p: typeof center, description: string) => ({ target: p.name, characterId: p.id, description })
      const trade = row(right, "买卖药材。")
      const link = row(left, "同在内院炼丹。")
      const otherLink = { target: center.name, characterId: null, description: "同在内院炼丹。" }
      const group = "与江临同为同门。"
      const bc = row(right, group), cb = row(left, group)
      const a1 = { id: center.id, expectedVersion: center.version, relationships: [link] }
      const b1 = { id: left.id, expectedVersion: left.version, relationships: [unrelated, trade, bc] }
      const c1 = { id: right.id, expectedVersion: right.version, relationships: [otherLink, cb] }
      const submit = (changes: unknown[]) => commit(changes, center.id)
      const before = await read()
      for (const changes of [
        [a1, b1], [a1, b1, { ...c1, relationships: [otherLink] }],
        [{ ...a1, relationships: [] }, b1, c1], [a1, b1, { ...c1, relationships: [cb] }],
        [{ ...a1, relationships: [row(left, "与谢安同为同门。")] }, b1, c1],
        [a1, b1, { ...c1, relationships: [otherLink, { ...cb, characterId: null }] }],
        [a1, b1, { ...c1, relationships: [otherLink, { ...cb, target: "别名" }] }],
        [a1, b1, { ...c1, relationships: [otherLink, row(left, "与江临同为同僚。")] }],
        [a1, { ...b1, relationships: [unrelated, trade, bc, bc] }, c1],
        [a1, { ...b1, relationships: [trade, unrelated, bc] }, c1],
        [a1, { ...b1, relationships: [unrelated, bc, trade] }, c1],
        [a1, { ...b1, relationships: [unrelated, bc] }, c1],
        [a1, { ...b1, relationships: [unrelated, { ...trade, description: "改写交易" }, bc] }, c1],
        [a1, { ...b1, relationships: [unrelated, trade, row(right, group + "私交")] }, c1],
        [a1, { ...b1, relationships: [unrelated, trade, row(left, group)] }, c1],
      ]) assert.equal((await submit(changes)).status, 400)
      assert.equal((await submit([{ ...c1, expectedVersion: right.version + 1 }, b1, a1])).status, 409)
      assert.deepEqual(await read(), before)

      // The links to the centre are themselves new. After restart a single
      // transaction can undo both the group and its two source connections.
      const inserted = await submit([a1, b1, c1])
      assert.equal(inserted.status, 200)
      await works.close()
      works = manager()
      await works.initialize()
      const saved = await read()
      for (const p of [a1, b1, c1]) {
        const stored = saved.people.find(r => r.id === p.id)!
        assert.equal(stored.version, p.expectedVersion + 1)
        assert.deepEqual(stored.relationships, p.relationships)
      }
      const a2 = { ...a1, expectedVersion: center.version + 1, relationships: [] }
      const b2 = { ...b1, expectedVersion: left.version + 1, relationships: [unrelated, trade] }
      const c2 = { ...c1, expectedVersion: right.version + 1, relationships: [] }
      assert.equal((await submit([a2, b2, { ...c2, relationships: [cb] }])).status, 400)
      assert.equal((await submit([a2, { ...b2, relationships: [unrelated] }, c2])).status, 400)
      assert.equal((await submit([c1, b2, a2])).status, 409)
      assert.deepEqual(await read(), saved)
      assert.equal((await submit([a2, b2, c2])).status, 200)
      const after = await read()
      for (const p of [a2, b2, c2]) {
        const stored = after.people.find(r => r.id === p.id)!
        assert.equal(stored.version, p.expectedVersion + 1)
        assert.deepEqual(stored.relationships, p.relationships)
      }

      const also = "与江临同为同僚。"
      const dual = [
        { ...a1, expectedVersion: center.version + 2, relationships: [link, row(left, "兼任内院执事。")] },
        { ...b1, expectedVersion: left.version + 2, relationships: [...b1.relationships, row(right, also)] },
        { ...c1, expectedVersion: right.version + 2, relationships: [otherLink, row(center, "兼任内院执事。"), cb, row(left, also)] },
      ]
      assert.equal((await submit(dual)).status, 200)
      const savedDual = await read()
      for (const p of dual) assert.deepEqual(savedDual.people.find(r => r.id === p.id)!.relationships, p.relationships)
    })
  } finally {
    await works.close()
    await rm(root, { recursive: true, force: true })
  }
})
