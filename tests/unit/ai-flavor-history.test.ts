import assert from "node:assert/strict"
import test from "node:test"
import { PGlite } from "@electric-sql/pglite"
import { PrismaClient } from "../../src/generated/prisma/client"
import { contentHash } from "../../src/lib/services/content-commit"
import { chapterHistory, sharedCharacterCount } from "../../desktop/service/ai-flavor-history"
import { runInDatabaseContext } from "../../desktop/service/context"
import { LocalPGliteAdapter } from "../../desktop/service/database/pglite-adapter"

test("T6 只统计连续相同的非空白码点，不跨稿拼接，重叠窗口和重复候选去重", () => {
  const prefix = "一二三四五六七八九十春夏秋冬风霜雨雪🌸"
  assert.equal(Array.from(prefix).length,19)
  const text = prefix + "。甲乙丙"
  assert.equal(sharedCharacterCount(text,[prefix,"。甲乙丙"]),0)
  assert.equal(sharedCharacterCount(text,[prefix+" \n。"]),20)
  assert.equal(sharedCharacterCount(text,[prefix+"。",prefix.slice(2)+"。甲乙丙",prefix+"。"]),23)
  assert.equal(sharedCharacterCount("叶".repeat(8000),["叶".repeat(5000)]),8000)
})

test("T5 已采用写手稿的历史只返回本作品有完整凭据的统计", async t => {
  const engine = new PGlite()
  const database = new PrismaClient({ adapter: new LocalPGliteAdapter(engine) })
  t.after(async () => { await database.$disconnect(); await engine.close() })
  await seed(engine)
  const inspect = (text = "起风了。", user = "u", novel = "n", chapter = "c") =>
    runInDatabaseContext({ workspaceId:"test", database }, () => chapterHistory(user,novel,chapter,text))
  assert.equal(await inspect(),undefined)
  const hash = contentHash("起风了。")
  await engine.query(`INSERT INTO "ContentCandidate" VALUES ('u','n','c','accepted','r','op',$1)`,[hash])
  assert.equal(await inspect(),undefined)
  await engine.query(`INSERT INTO "ContentMutation" VALUES ('u','n','CHAPTER_CONTENT','c','op',$1,3)`,[hash])
  assert.deepEqual(await inspect(),{adoptions:1,exact:true})
  assert.deepEqual(await inspect("起风了。\n"),{adoptions:1,exact:false})
  assert.equal(await inspect("起风了。","other"),undefined)
  assert.equal(await inspect("起风了。","u","other"),undefined)
  assert.equal(await inspect("起风了。","u","n","other"),undefined)

  for (const [table, change] of [
    ["Novel", "status='DELETED'"], ["Novel", `"userId"='other'`],
    ["Volume", `"novelId"='other'`],
    ["ContentCandidate", "status='withdrawn'"], ["ContentCandidate", "status='ready'"],
    ["ContentCandidate", `"sourceRunId"=null`], ["ContentCandidate", `"acceptedOperationId"='other'`],
    ["SubAgentRun", `"novelId"='other'`], ["SubAgentRun", `"agentKind"='judge'`],
    ["SubAgentRun", "status='error'"], ["SubAgentRun", `"targetType"='CHAPTER_CONTENT'`],
    ["SubAgentRun", `"targetType"='CHAPTER_CONTENT',"targetId"='other'`],
    ["SubAgentRun", `"targetType"='CHAPTER_OUTLINE',"targetId"='c'`],
    ["ContentMutation", `"userId"='other'`], ["ContentMutation", `"novelId"='other'`],
    ["ContentMutation", `"targetType"='CHAPTER_OUTLINE'`], ["ContentMutation", `"targetId"='other'`],
    ["ContentMutation", `"afterHash"='other'`],
    ["ContentMutation", `"afterVersion"=null`], ["ContentMutation", `"afterVersion"=0`],
    ["ContentMutation", `"afterVersion"=9`],
  ]) {
    await engine.exec(`BEGIN; UPDATE "${table}" SET ${change};`)
    try { assert.equal(await inspect(),undefined,table+" "+change) }
    finally { await engine.exec("ROLLBACK") }
  }
  await engine.exec(`INSERT INTO "ContentCandidate" SELECT * FROM "ContentCandidate";
    INSERT INTO "SubAgentRun" VALUES ('r2','n','writer','done','CHAPTER_CONTENT','c');`)
  assert.deepEqual(await inspect(),{adoptions:1,exact:true})
  const other = contentHash("起风了。云散了。")
  await engine.query(`INSERT INTO "ContentCandidate" VALUES ('u','n','c','accepted','r2','op2',$1)`,[other])
  await engine.query(`INSERT INTO "ContentMutation" VALUES ('u','n','CHAPTER_CONTENT','c','op2',$1,6)`,[other])
  assert.deepEqual(await inspect(),{adoptions:2,exact:true})
  assert.deepEqual(await inspect("起风了。云散了。"),{adoptions:2,exact:true})
  assert.deepEqual(await inspect("又变了。"),{adoptions:2,exact:false})
})

test("T6 逐字比对只对已保存的完整正文开放，候选超限、哈希不符或缺失时只保留历史", async t => {
  const engine = new PGlite()
  const database = new PrismaClient({ adapter: new LocalPGliteAdapter(engine) })
  t.after(async () => { await database.$disconnect(); await engine.close() })
  await seed(engine)
  const same = "一二三四五六七八九十春夏秋冬风霜雨雪🌸。"
  const saved = same+"向东。"
  const previous = same+"向西。"
  const hash = contentHash(previous)
  await engine.query('UPDATE "Chapter" SET content=$1',[saved])
  await engine.query(`INSERT INTO "ContentCandidate" VALUES ('u','n','c','accepted','r','op',$1,$2,'id')`,[hash,previous])
  await engine.query(`INSERT INTO "ContentMutation" VALUES ('u','n','CHAPTER_CONTENT','c','op',$1,3)`,[hash])
  const read = (text=saved,compare=true) => runInDatabaseContext({ workspaceId:"test",database },
    () => chapterHistory("u","n","c",text,compare))
  const history = {adoptions:1,exact:false}
  assert.deepEqual(await read(),{...history,matchedChars:21})
  assert.deepEqual(await read(saved,false),history)
  assert.deepEqual(await read(saved+"别处"),history)
  for (const other of [null,previous+"有改动",previous+"云".repeat(100000)]) {
    await engine.query('UPDATE "ContentCandidate" SET content=$1',[other])
    assert.deepEqual(await read(),history)
  }
})

async function seed(engine:PGlite) {
  await engine.exec(`
    CREATE TABLE "Novel" (id text, "userId" text, status text);
    CREATE TABLE "Volume" (id text, "novelId" text);
    CREATE TABLE "Chapter" (id text, "volumeId" text, version int, content text);
    CREATE TABLE "ContentCandidate" ("userId" text, "novelId" text, "chapterId" text,
      status text, "sourceRunId" text, "acceptedOperationId" text, "contentHash" text, content text, id text);
    CREATE TABLE "SubAgentRun" (id text, "novelId" text, "agentKind" text, status text,
      "targetType" text, "targetId" text);
    CREATE TABLE "ContentMutation" ("userId" text, "novelId" text, "targetType" text,
      "targetId" text, "operationId" text, "afterHash" text, "afterVersion" int);
    INSERT INTO "Novel" VALUES ('n','u','ACTIVE');
    INSERT INTO "Volume" VALUES ('v','n');
    INSERT INTO "Chapter" VALUES ('c','v',8);
    INSERT INTO "SubAgentRun" VALUES ('r','n','writer','done',null,null);
  `)
}
