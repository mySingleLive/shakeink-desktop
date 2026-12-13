import assert from "node:assert/strict"
import { existsSync, readFileSync } from "node:fs"
import { test } from "node:test"

import { IMPORT_FORMATS } from "../../desktop/shared/novel-import"

// Source-level checks of main-process wiring (docs/625). Behaviour is proven by the controller unit tests and the
// real Electron runs; these keep the wiring from silently regressing.
const main = readFileSync("desktop/main/index.ts", "utf8")
const slice = (start: string, end: string) => { const a = main.indexOf(start); assert.ok(a >= 0, start); const b = main.indexOf(end, a + start.length); assert.ok(b > a, end); return main.slice(a, b) }

test("WE-55/124 title endpoint is registered in the migration map and the generated route table", () => {
  const generated = readFileSync("desktop/service/routes.generated.ts", "utf8")
  const row = generated.split("\n").find(line => line.includes('"/api/generate/title"'))
  assert.ok(row)
  assert.match(row!, /scope: "global"/)
  assert.match(row!, /methods: \["POST"\]/)
  assert.ok(existsSync("desktop/handlers/generate/title/route.ts"))
  const map = JSON.parse(readFileSync("docs/migration-map.json", "utf8")) as { routes: Record<string, unknown>[] }
  const entry = map.routes.find(route => route.path === "src/app/api/generate/title/route.ts")
  assert.deepEqual(entry && { methods: entry.methods, disposition: entry.disposition, local: entry.local, status: entry.status }, { methods: ["POST"], disposition: "migrate-handler", local: "desktop/handlers/generate/title/route.ts", status: "planned" })
  assert.ok(Array.isArray(entry!.testIds) && (entry!.testIds as string[]).includes("WE-46"))
  assert.match(readFileSync("scripts/generate-routes.mjs", "utf8"), /'\/api\/generate\/title'/)
})

test("WE-37/37b/38/39 /api/novels uses the dialog folder only through the controller, never a raw path", () => {
  const block = slice('if (pathname === "/api/novels" && input.method === "POST") {', '} else if (["/api/models"')
  assert.match(block, /workEntry\.useTarget\(owner, token, requestId\)/)
  assert.match(block, /delete body\.workEntryTarget/, "the token never reaches the service")
  // With a usable folder there is no native dialog; the proof must match the token's identity.
  const preset = block.slice(block.indexOf("if (preset) {"), block.indexOf("} else {"))
  assert.doesNotMatch(preset, /chooseDirectory|showOpenDialog/)
  assert.match(preset, /selection\.device !== preset\.device \|\| selection\.inode !== preset\.inode/)
  assert.match(preset, /workEntry\.revokeTarget\(owner, token!\)/)
  assert.match(block, /原来选择的文件夹已失效，请为《\$\{title\}》重新选择独立的空目录/)
  assert.match(block, /token \? `原来选择的文件夹已失效[^`]*` : undefined/, "no token: the original dialog title")
  assert.match(block, /catch \(error\) \{ if \(preset\) await workEntry\.failedTarget\(owner, token!, requestId\); throw error \}/)
  assert.match(block, /if \(preset\) workEntry\.completeTarget\(owner, token!\)/)
})

test("WE-115/115d desktop:work-entry has the same guards as desktop:novel-import and runs inside the business gate", () => {
  const handler = slice("ipcMain.handle('desktop:work-entry'", "ipcMain.handle('desktop:novel-import'")
  assert.match(handler, /trusted\(event\)/)
  assert.match(handler, /workEntryActionSchema\.parse\(input\)/)
  for (const guard of ["ownerWindow.isDestroyed()", "window!==ownerWindow", "!ownerSession?.ready", "draftSession!==ownerSession", "ownerSession.owner!==event.sender.id", "closingFlow", "quitting", "businessGate.closed", "migrationHandoff?.pending", "workLease?.pending"]) assert.ok(handler.includes(guard), guard)
  assert.match(handler, /businessGate\.run\(\(\)=>workEntry\.choose\(owner,assertCurrent,\{kind:action\.kind,paths:action\.paths\}\)\)/)
  assert.match(handler, /businessGate\.run\(\(\)=>workEntry\.confirm\(owner,action\.id,assertCurrent\)\)/)
  // The code travels to the renderer as CODE:message; the message never holds a path.
  assert.match(handler, /if\(error instanceof WorkEntryError\)throw Error\(`\$\{error\.code\}:\$\{error\.message\}`\)/)
})

test("WE-34/45/115g window release revokes the dialog's folders", () => {
  const release = slice("const releaseOwner = () => {", "\n  }")
  assert.match(release, /workEntry\.revokeOwner\(String\(ownerId\)\)/)
})

test("R1-1/R2-5 only app-owned folders are protected; listed works are classified by manifest", () => {
  const probe = slice("probe:async path=>", "\n")
  assert.match(probe, /protectedRoots:appOwnedRoots\(\)/)
  assert.match(probe, /workRoots:await service\.call<string\[\]>\("protected-directories"\)/)
  assert.match(main, /const appOwnedRoots=\(\)=>\[dataRoot,bootstrapPath\]/)
  // A file source is protected by the application data root alone; the work list stays with folders.
  assert.match(main, /probeFiles:async paths=>probeWorkFiles\(paths,\{protectedRoots:appOwnedRoots\(\)\}\)/)
})

test("WD-41 the native dialog offers folders and the novel file formats", () => {
  const dialog = slice("showDialog:async kind=>{", "\n  },")
  assert.match(dialog, /title:"选择文件夹或作品文件"/)
  assert.match(dialog, /properties:\["openFile","openDirectory","multiSelections"\]/)
  assert.match(dialog, /extensions:\[\.\.\.IMPORT_FORMATS\]/)
  assert.match(dialog, /kind==="folder"\?\["openDirectory","createDirectory"\]:\["openFile","multiSelections"\]/)
  assert.deepEqual([...IMPORT_FORMATS], ["txt", "md", "doc", "docx", "pdf", "html", "htm", "epub"])
  assert.match(main, /filters:\[\{name:'小说文本',extensions:\['txt','md','doc','docx','pdf','html','htm','epub'\]\}\]/)
})

test("WE-43a/b import entry bypasses both pickers", () => {
  const options = slice("entrySource:async entry=>", "\n")
  assert.match(options, /return workEntry\.source\(/)
  assert.doesNotMatch(options, /chooseNovelSources|novelImportSourcePicker|showOpenDialog/)
})

test("WE-30/116 打开作品 compares the issued proof with the classified folder", () => {
  const open = slice("openWork:async folder=>{", "\n  },")
  assert.match(open, /proof\.device!==folder\.device\|\|proof\.inode!==folder\.inode/)
  assert.match(open, /service\.call<\{novelId:string\}>\("open-work",proof\)/)
  assert.match(open, /works\.refresh/)
})
