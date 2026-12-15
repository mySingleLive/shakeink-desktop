import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import ts from 'typescript'

// docs/644 §4.4 第二阶段删除验收：MU-57b（IPC / preload / 主进程注册全部消失）与
// MU-64（主进程窗口内 Menu.popup 静态扫描）。MU-64 的「零 popup」终态依赖 P2
// （Windows 应用菜单与重定位窗口自绘），本用例先把允许集合钉死为 P2 的三处调用，
// 任何新增 popup 调用都会让它失败；P2 完成后收紧为 0。

const parse = (file: string) => ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
const text = (node: ts.Node, ast: ts.SourceFile) => node.getText(ast).replace(/\s+/g, ' ')

function mainFiles(dir = 'desktop/main'): string[] {
  return readdirSync(dir).filter(name => name.endsWith('.ts')).map(name => join(dir, name))
}

/** 变量持有（popup.popup(...)）与链式（Menu.buildFromTemplate(...).popup(...)）两种形态都由属性访问统一捕获。 */
function popupCallsIn(source: string, name: string) {
  const ast = ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS), found: string[] = []
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'popup') found.push(text(node, ast))
    ts.forEachChild(node, visit)
  }
  ts.forEachChild(ast, visit)
  return found
}
function popupCalls(file: string) {
  return popupCallsIn(readFileSync(file, 'utf8'), file)
}

function propertyNames(file: string) {
  const ast = parse(file), names = new Set<string>()
  const visit = (node: ts.Node) => {
    if ((ts.isPropertySignature(node) || ts.isMethodSignature(node) || ts.isPropertyAssignment(node) || ts.isMethodDeclaration(node)) && node.name && ts.isIdentifier(node.name)) names.add(node.name.text)
    ts.forEachChild(node, visit)
  }
  ts.forEachChild(ast, visit)
  return names
}

function ipcHandleChannels(file: string) {
  const ast = parse(file), channels = new Set<string>()
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'handle' && ts.isIdentifier(node.expression.expression) && node.expression.expression.text === 'ipcMain') {
      const [first] = node.arguments
      if (first && ts.isStringLiteralLike(first)) channels.add(first.text)
    }
    ts.forEachChild(node, visit)
  }
  ts.forEachChild(ast, visit)
  return channels
}

const REMOVED_BRIDGE = ['showInputContextMenu', 'showTextContextMenu', 'cancelTextContextMenu'] as const
const REMOVED_CHANNELS = ['desktop:input-context-menu', 'desktop:text-context-menu', 'desktop:text-context-menu-cancel'] as const

test('MU-57b: 文本 / 输入右键菜单的 IPC、preload 与主进程注册全部删除', () => {
  for (const file of ['desktop/shared/ipc.ts', 'desktop/preload/index.ts']) {
    const names = propertyNames(file)
    for (const member of REMOVED_BRIDGE) assert.equal(names.has(member), false, `${file} 不得再有 ${member}`)
  }
  const channels = ipcHandleChannels('desktop/main/index.ts')
  for (const channel of REMOVED_CHANNELS) assert.equal(channels.has(channel), false, `主进程不得再注册 ${channel}`)
  // 渲染层入口：installInputContextMenu 是死代码，随协议一起删除。
  assert.equal(propertyNames('src/lib/desktop/input-commands.ts').has('installInputContextMenu'), false)
})

test('MU-57b: 主进程原生菜单实现文件已物理删除', () => {
  for (const file of ['desktop/main/text-context-menu.ts', 'desktop/main/input-context-menu.ts', 'desktop/shared/input-context-menu.ts']) {
    assert.equal(existsSync(file), false, `${file} 必须已删除`)
  }
  // 共享协议仍在渲染层使用，必须保留。
  assert.equal(existsSync('desktop/shared/text-context-menu.ts'), true)
})

test('MU-64: desktop/main 内不存在任何窗口内 Menu.popup 调用（P2 完成后收紧为 0）', () => {
  // 扫描器自检（负向样本）：链式与变量持有两种形态都必须能检出，否则「0 处」没有意义。
  assert.equal(popupCallsIn('const m = Menu.buildFromTemplate(template); m.popup({ window })', 'chained.ts').length, 1)
  assert.equal(popupCallsIn('function open(popup) { popup.popup({ window: owned }) }', 'variable.ts').length, 1)
  assert.equal(popupCallsIn('Menu.setApplicationMenu(Menu.buildFromTemplate(template))', 'allowed.ts').length, 0, '系统菜单栏与 setMenu 不算窗口内 popup')
  const findings = mainFiles().flatMap(file => popupCalls(file).map(call => ({ file, call })))
  assert.deepEqual(findings, [], 'P2 完成后 desktop/main 不得存在任何窗口内 Menu.popup')
})
