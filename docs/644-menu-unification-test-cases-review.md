# 644 菜单统一 · 测试用例独立审核（v2）

> 审核对象：`docs/644-menu-unification-test-cases.md`（v2）。审核方：独立只读子代理（verifier）。
> 结论：**需修改后重审**（4 项阻断、16 项重要、10 项建议）。本文件由主代理落盘，记录处理结论与在用例 v3 中的位置。

## 阻断

| # | 问题 | 处理 |
| --- | --- | --- |
| 1 | §9 无原生 `<select>` / `<datalist>` 迁移项：31 处 `.selectOption(`（11 个浏览器测试）、18 处（13 个脚本）、按 `select` 元素类型查找的单测（`onboarding-editors`、`onboarding-retry-integration`、`model-settings`）、`revise-current-version` 的 `locator('select')` 断言、`dialog-appearance` 的旧阴影断言 | 用例 v3 §10.1 新增 select / datalist 迁移分表（逐文件），统一驱动辅助 `chooseSelectField`，并要求 P0-C 后跑全量浏览器测试 |
| 2 | 文本菜单迁移遗漏：5 个 mock / import `installInputContextMenu` 的单测、`clipboard-ipc` 的 `inputContextStateSchema`、`tests/browser/monaco-text-context.test.ts`（`contextmenu: true` + TCM14 断言 Monaco 原生菜单）、脚本 `verify-api-key-reveal.mjs` / `smoke-byok.mjs` / `verify-plot-template-library.mjs` | 用例 v3 §10.2 补齐；Monaco 用例改为断言自绘子菜单与白名单 |
| 3 | P1 / P2 迁移遗漏：`work-entry-dialog.test.ts`（`.we-menu` 选择器）、重定位窗口 3 个测试、`caption-alignment` / `chat-caption-safe-area`、`content-tabs.test.ts` | 用例 v3 §10.3 补齐 |
| 4 | P1 关键改动缺专属用例：创建作品 `we-menu` ×3、侧栏账号菜单、空会话小说选择菜单、`ModelPicker` 双层交互与单选 | 用例 v3 新增 MU-86～MU-89 |

## 重要

| # | 问题 | 处理 |
| --- | --- | --- |
| 5 | MU-45「点击菜单项不丢失选区与焦点」与「引用到对话」既有行为冲突 | 改写为：打开 / 键盘移动 / 取消后选区与焦点不变；剪切、删除、粘贴按命令语义改变选区；引用成功后焦点移至对话输入框（既有行为） |
| 6 | MU-41 能力矩阵无可判定基线 | 用例 v3 给出期望矩阵（普通 input、只读 input、禁用结构化输入、password / API Key、textarea、contenteditable、preview、Monaco 可编辑 / 只读） |
| 7 | MU-57 两阶段验证方法不明确 | 拆为 MU-57a（接入阶段：handler 调用计数为 0）与 MU-57b（删除阶段：源码扫描 + 渲染层 `window.desktop` 成员为 `undefined` + 主进程 handler 不存在） |
| 8 | MU-63 未要求录制态 / inert 仍 `preventDefault` | 改写为必须 `defaultPrevented === true` 且不打开菜单；方案 §4.2 同步明确 |
| 9 | MU-64 静态扫描漏掉变量持有的 popup | 改为 TypeScript AST 遍历，禁止任何 `Menu` 实例 `.popup(...)`（含变量形态），并以 `root-relocation-window.ts:102` 作为负向样本 |
| 10 | MU-65 未按平台拆分 | 拆为 MU-65a（macOS Electron hook 计数为 0）与 MU-65b（Windows 专属路径由静态扫描 + 平台模拟覆盖） |
| 11 | MU-92 / MU-95 缺与主进程 `menuTemplate()` 的逐项对齐与删除验证方法 | MU-92 增加双树逐项比对；MU-95 增加 win32 夹具断言不发 `command('menu')` + AST 扫描验证 popup 删除 |
| 12 | MU-91「无 vs / vs-dark 残留」不可执行 | 改写为：必须显式覆盖指定 color 键，并在真实 Monaco DOM 断言计算样式等于统一令牌；允许 base 主题名作为继承基底 |
| 13 | MU-36 旧样式清理遗漏 `novel-import-pdf-pages.css`、`desktop.css:367` | 改为 PostCSS AST 扫描所有含 `select` 标签选择器的规则并逐个列出 |
| 14 | MU-25 `size` 无语义、缺键盘 / ARIA / 关闭 / 焦点契约 | 方案 §3.2 定义 `size: 'sm' | 'md'`（触发器高度），用例新增 MU-27（ARIA、键盘、外部关闭、焦点归还、禁用不可开） |
| 15 | MU-31/32/33/35 对 57 处覆盖不足 | 增加静态映射（`SelectField` / `suggest-field` 使用数与 57 / 1 对账）、`SceneEditor` 搜索过滤与失效值、时期缩进与 `PdfPageReview` 改选联动、每个迁移文件至少一个联动用例 |
| 16 | MU-70 / MU-82 / MU-71「逐处」缺夹具与判据 | 改为「静态清单扫描（白名单）+ 每种自定义模式至少一个计算样式夹具」；MU-82 拆为 5 个 ID；MU-71 增加旧类与散值扫描 |
| 17 | MU-103「非文本区域无菜单」与侧栏组件菜单矛盾 | 改写为三类：组件菜单 / 文本菜单 / 受限文本菜单（API Key）/ 无绑定空白区域不弹菜单且一律 `defaultPrevented` |
| 18 | MU-104 / MU-106 / MU-107 判据不诚实或不可执行 | IME 改为 CDP 合成事件 + 明确「物理 IME 未验证」；截图对照改为固定夹具 + 机器门槛（计算样式 / 几何断言），人工只允许列明差异；MU-107 列出具体未验证项与替代覆盖 |
| 19 | 基元规格漏测（图标 16×16 与间距 8px、分隔线去重机制、加载态、3120、动效、`overscroll`、下拉宽度贴合触发器） | 用例 v3 补齐；方案 §2.5 补「下拉默认贴合触发器宽度（不小于最小宽）」与分隔线去重 CSS 规则 |
| 20 | P1 世界线菜单只验外观未验命令行为 | MU-72～MU-79 增加具体动作与结果断言 |

## 建议（已采纳）

分组按批准设计重排（删除与剪贴板同组）；快捷键显示主绑定 `[0]`、无绑定不显示、按平台命名空间覆盖；store 契约补旧 cancel / 幂等 / 未知命令 / ABA；模态屏障写清嵌套；浏览器层与 Electron 层证明边界分开；焦点归还按组件区分；MU-53 补白名单精确断言；MU-13 补 8px 边距与模态关闭；静态扫描用 AST / JSX 解析并对账；P1 小尺寸细节断言。

## 已核对无问题

批准配置数值与设计稿 / 方案一致；MU-40～MU-57 文本菜单骨架完整；方案 §6.3 逐项基本被覆盖；源码数量与方案一致；自动化基础设施（`getComputedStyle`、esbuild 打包、Electron 夹具、`Menu.prototype.popup` hook 先例、TypeScript / PostCSS 解析）可行。

## 未执行

审核方环境无 `node`，未执行构建或测试。
