# 648 伏笔面板两个 Markdown 编辑器随内容撑开（验证记录）

日期：2026-12-17。环境：macOS，Node 24.18.0（nvm；仓库 engines 要求 ≥24，本机默认 node 为 v20.20.2，桌面端构建与 Electron 驱动均用 24.18.0）。

## 1. 定向验证（全部通过）

| 项目 | 命令 | 结果 |
| --- | --- | --- |
| 新增浏览器用例 | `node --import tsx --test tests/browser/foreshadow-grow.test.ts` | 10/10 通过 |
| 浏览器回归 | `node --import tsx --test --test-concurrency=1 tests/browser/foreshadow-grow.test.ts tests/browser/markdown-live-ai.test.ts tests/browser/markdown-live-panels.test.ts tests/browser/markdown-live-chrome.test.ts` | 72/72 通过 |
| 格式卡片 / 按键 | `node --import tsx --test tests/browser/markdown-live-format.test.ts tests/browser/markdown-live-keys.test.ts` | 32/32 通过 |
| 相关单测 | `node --import tsx --test tests/unit/markdown-live-manifest.test.ts tests/unit/markdown-live-misc.test.ts tests/unit/markdown-selection-contrast.test.ts tests/unit/chapter-reader.test.ts` | 34/34 通过 |
| 类型检查 | `npm run typecheck` | 通过 |

## 2. 真实目标系统（Electron，离线）

命令：`npm run build`（Node 24）+ `node scripts/verify-markdown-live-630.mjs 648-grow --offline --only=WE-12,WE-01,WE-03`。
证据：`docs/630-markdown-wysiwyg-evidence/648-grow/`（report.json + PNG）。

| 用例 | 结果 | 说明 |
| --- | --- | --- |
| WE-01 离线运行 | 通过 | 守卫报告被拒网络请求 0（除 WE-12 主动发起的模型请求）、守卫在主进程与服务线程加载、全程无页面错误 |
| WE-12 伏笔备注处理框位置 | 通过 | 备注编辑器 160 px（短内容保持最小高度）；处理框出现、打开期间编辑器保持原高度、位于编辑器下方外侧插槽、在「状态：」之上、完整在视口内、完成后变高仍完整可见、关闭后布局复原 |
| WE-03 框选格式卡片 | **失败** | 报错 `not visible: menu item 标题 2`。与本次改动无关：产品 DOM 的标题菜单早已改为 `data-testid="selection-ai-heading-menu"`（`src` 中已无 `.selection-ai-menu` 类），而 docs/630 驱动的 `W.menuItem` / `W.headingMenu` 仍按旧类名查找。浏览器侧用当前选择器的格式 / 按键用例 32/32 通过。**未修改该驱动**（不在本次范围） |

## 3. 未验证 / 已知限制

- 长内容撑开未在真实 Electron 中自动验证：驱动的伏笔种子是短文本，WE-12 只覆盖短内容下的最小高度与处理框布局；长内容的撑开由浏览器模拟（真实组件 + Chromium）验证。
- CodeMirror 只绘制窗口附近的行（±250 px），未绘制的行按估算高度计入高度图；行被绘制并实测后框高可能微调。撑开模式下产品在编辑器高度变化时会把 outside slot 重新滚入视口。
- 视图切换的位置转移（`LiveMarkdownView.topOffset` 依赖内部滚动）在撑开模式下回到顶部；全文可见，无内容丢失。
- Windows 未执行。

## 4. 全量 `npm test`

`npm test`（unit + integration）本次运行：5997 个用例，5495 通过，485 失败，17 取消。仓库台账（`docs/requirements-traceability.json` 的 `aiMarkdownRich`）记录的既有基线为「484 失败未完成归因」；失败项集中在 PGlite 事务、worker 租约、数据库关闭钩子、网关路由等集成 / 环境类用例（例如 `仍有创作任务运行，暂不能关闭数据库`），与本次 UI 改动无关。本次改动涉及的单测（见 §1）全部通过。
