import assert from "node:assert/strict"
import { test } from "node:test"

import { readableDesktopError } from "../../src/lib/desktop/work-entry"

const remote = (text: string) => new Error(`Error invoking remote method 'desktop:work-entry': Error: ${text}`)

test("code review 625 #1: only known codes are codes; English and paths never reach the dialog", () => {
  assert.deepEqual(readableDesktopError(remote("WORK_ENTRY_CHANGED:所选文件夹的内容已变化，请重新选择。")), { code: "WORK_ENTRY_CHANGED", message: "所选文件夹的内容已变化，请重新选择。" })
  assert.deepEqual(readableDesktopError(remote("UNREADABLE:无法读取这个文件夹，请检查访问权限或选择其他文件夹。")), { code: "UNREADABLE", message: "无法读取这个文件夹，请检查访问权限或选择其他文件夹。" })
  assert.deepEqual(readableDesktopError(remote("EACCES: permission denied, scandir '/Users/x/私密'")), { code: null, message: "操作未完成，请重试。" })
  assert.deepEqual(readableDesktopError(remote("无法打开 /Users/x/书")), { code: null, message: "操作未完成，请重试。" })
  assert.deepEqual(readableDesktopError(remote("请等待工作台就绪，或完成当前关闭与维护操作")), { code: null, message: "请等待工作台就绪，或完成当前关闭与维护操作" })
  assert.deepEqual(readableDesktopError(new Error("TypeError: x is undefined")), { code: null, message: "操作未完成，请重试。" })
})

test("WD-42 the source codes of docs/631 reach the dialog with their own message", () => {
  assert.deepEqual(readableDesktopError(remote("MIXED:一次只能拖入一个文件夹，或只拖入文件。")), { code: "MIXED", message: "一次只能拖入一个文件夹，或只拖入文件。" })
  assert.deepEqual(readableDesktopError(remote("NOT_FILE:不是普通文件或文件夹。")), { code: "NOT_FILE", message: "不是普通文件或文件夹。" })
})
