import assert from "node:assert/strict"
import { existsSync, readFileSync } from "node:fs"
import { test } from "node:test"
import ts from "typescript"

// 用例：docs/645-user-message-actions-test-cases.md（WD-T）。

test("WD-T01 routes.generated.ts 含 withdraw 路由行且 scope 为 conversation、方法为 POST", () => {
  const generated = readFileSync("desktop/service/routes.generated.ts", "utf8")
  const row = generated.split("\n").find(line => line.includes('"/api/chat/conversations/[id]/withdraw"'))
  assert.ok(row, "缺少 withdraw 路由行")
  assert.match(row!, /scope: "conversation"/)
  assert.match(row!, /methods: \["POST"\]/)
  assert.match(row!, /handlers\/chat\/conversations\/\[id\]\/withdraw\/route/)
})

test("WD-T02 docs/migration-map.json 含 withdraw 条目且字段与约定一致", () => {
  const map = JSON.parse(readFileSync("docs/migration-map.json", "utf8")) as { routes: Record<string, unknown>[] }
  const entry = map.routes.find(route => route.path === "src/app/api/chat/conversations/[id]/withdraw/route.ts")
  assert.ok(entry, "缺少 withdraw 迁移条目")
  assert.deepEqual(
    { methods: entry!.methods, disposition: entry!.disposition, local: entry!.local, status: entry!.status },
    { methods: ["POST"], disposition: "migrate-handler", local: "desktop/handlers/chat/conversations/[id]/withdraw/route.ts", status: "planned" },
  )
  assert.deepEqual(entry!.testIds, ["API-chat_conversations_id_withdraw-POST"])
})

test("WD-T03 handler 文件存在", () => {
  assert.equal(existsSync("desktop/handlers/chat/conversations/[id]/withdraw/route.ts"), true)
})

test("WD-T04 会话详情 GET 消息排序补 id 次序", () => {
  const source = readFileSync("desktop/handlers/chat/conversations/[id]/route.ts", "utf8")
  assert.match(source, /orderBy:\s*\[\s*\{\s*createdAt:\s*"asc"\s*\}\s*,\s*\{\s*id:\s*"asc"\s*\}\s*\]/)
})

test("WD-T05 chat-turn.ts 导出 lockConversation 与 Tx 类型，新服务从 chat-turn 导入", () => {
  const turnSource = readFileSync("src/lib/services/chat-turn.ts", "utf8")
  assert.match(turnSource, /export\s+type\s+Tx\s*=\s*Prisma\.TransactionClient/)
  assert.match(turnSource, /export\s+async\s+function\s+lockConversation\s*\(/)
  const service = readFileSync("src/lib/services/chat-withdraw.ts", "utf8")
  const importBlock = service.match(/import\s*\{[^}]*\}\s*from\s*["']\.\/chat-turn["']/)?.[0] ?? ""
  assert.match(importBlock, /\blockConversation\b/)
  assert.match(importBlock, /\bTx\b/)
})

test("WD-T06 withdrawChatMessages 签名与默认参数", () => {
  const source = readFileSync("src/lib/services/chat-withdraw.ts", "utf8")
  const sourceFile = ts.createSourceFile("chat-withdraw.ts", source, ts.ScriptTarget.ES2022, true)
  const fn = sourceFile.statements.find(statement => ts.isFunctionDeclaration(statement) && statement.name?.text === "withdrawChatMessages") as ts.FunctionDeclaration | undefined
  assert.ok(fn, "缺少 withdrawChatMessages 导出")
  assert.ok(fn!.modifiers?.some(modifier => modifier.kind === ts.SyntaxKind.ExportKeyword), "必须导出")
  assert.ok(fn!.modifiers?.some(modifier => modifier.kind === ts.SyntaxKind.AsyncKeyword), "必须为 async")
  assert.equal(fn!.parameters.length, 4)
  assert.deepEqual(fn!.parameters.map(param => param.name.getText(sourceFile)), ["userId", "conversationId", "messageId", "mode"])
  const modeParam = fn!.parameters[3]
  assert.ok(modeParam.initializer, "第 4 参数必须可省略")
  assert.equal(modeParam.initializer!.getText(sourceFile), '"withdraw"')
  const modeType = modeParam.type?.getText(sourceFile) ?? ""
  assert.match(modeType, /"withdraw"/)
  assert.match(modeType, /"edit"/)
  assert.match(modeType, /"withdraw"\s*\|\s*"edit"|"edit"\s*\|\s*"withdraw"/)
})
