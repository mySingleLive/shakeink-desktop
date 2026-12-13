# 631 实现代码审核

日期：2026-12-11。审核人：独立子代理（verifier，只读）。对象：工作区未提交的 631 实现改动（主进程、协议与预加载、渲染层、测试、驱动脚本）。依据：`docs/implementation-boundaries.md` 的 `USER-2026-12-11-WORK-ENTRY-DRAG-DROP` 块、`docs/631-work-entry-drag-drop-plan.md`（修订 5）、`docs/631-work-entry-drag-drop-test-cases.md`（修订 4）、`design/work-entry-drag-drop/index.html`。

结论：**不通过**（2 项必须修改 + 3 项建议）。全部处理后复验通过，见文末。

## 必须修改

| # | 问题 | 证据 | 处理 |
| --- | --- | --- | --- |
| 1 | 标题菜单键盘聚焦丢失：按 ↓ 后在 `requestAnimationFrame` 里查菜单 ref，而菜单是条件渲染，React 未提交时 ref 为 null，聚焦被静默丢弃 | 审核人连跑组件测试 3 次均为 51/1，失败恒为 `WD-56` 的 `activeElement` 断言；单独跑 3 次为 2 败 1 成（时序竞态） | 去掉 rAF，改为「键盘打开时置标记 + 菜单挂载后的 `useEffect` 聚焦当前项」；组件测试连跑 3 次均 52/52 |
| 2 | EPUB / HTML 章节正文重复标题：`htmlText` 的 blocks 含 `title` 且不跳过 `<head>`，`<head><title>` 与 `<body><h1>` 都被抽取 | 内存构造 EPUB 抽取结果为「第一章 山门\n\n第一章 山门\n\n…」 | `htmlText` 跳过 `<head>` 子树并从 blocks 移除 `title`；新增 WD-47（每章标题只出现一次） |

## 建议

| # | 问题 | 处理 |
| --- | --- | --- |
| 3 | EPUB `href` 含裸 `%` 时直接判死；rootfile 路径非法时文案误导 | 解码失败回退字面 href（越界检查照常）；rootfile 改用独立文案「EPUB 容器路径无效」；新增 WD-48 |
| 4 | 标题菜单主标签颜色被 `.we-menu span` 压成 muted，与设计稿不符 | 选择器提权为 `.we-menu .we-title-item` |
| 5 | schema 拒绝时可能把 ZodError 原文透给渲染层（当前不可达） | IPC 层把 `workEntryActionSchema.parse` 的异常统一转成 `UNUSABLE:来源参数无效，请重新选择。` |

## 审核人已核对无误

schema 行为（kind+paths 互斥、空 / 5001 项 / 含 NUL / 超 4096 字符均被拒，5000 项通过，额外键被拒）；沙箱 preload + contextBridge 下 `webUtils.getPathForFile` 对磁盘 File 返回真实路径、非磁盘返回空串；5000 条上限渲染层与 schema 两侧一致；ZIP 路径 / 膨胀 / 加密校验与 `epubXml` 拒绝 `<!ENTITY` 无越界或 XXE 风险；`onlySystemAliases` 对 macOS `/var,/tmp,/etc` 的例外合理；`novel-import-scene.test.ts`(SI-01/03/05)、`novel-import-session.test.ts`(NI-LB07) 的失败为既有失败。

## 复验

处理后：631 范围单测 89 项通过；组件测试连跑 3 次均 52/52；`npm run typecheck` 无错误；真实 Electron 验证（`scripts/verify-work-entry-631.mjs r4`）10 项通过、0 失败。EPUB 抽取字符数由 58 变为 42，正是去掉重复标题后的结果。
