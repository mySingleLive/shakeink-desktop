# 验证：世界线空态引导与「世界线设置」弹窗美化

日期：2026-12-14。范围：`docs/643-worldline-empty-ui-plan.md` 的实现与验收。

## 一、环境

- macOS 27.0.0 arm64；真实应用运行时 Electron 44.6.0 / Node 24.21.0 / Chromium 152（取自 `report.json`）。
- 仓库 `/Users/dt_flys/Projects/shakeink-desktop`，基线提交 `7f7ee60` + 未提交改动。
- 本机 node 不在 PATH：`export PATH="$HOME/.nvm/versions/node/v24.18.0/bin:$PATH"`。
- 验证期间本机同时有另一个会话在跑测试（load 5–42），性能与时序类用例受负载影响。

## 二、自动化

| 命令 | 结果 |
| --- | --- |
| `npm run typecheck` | exit 0 |
| 本轮用例（ES-01…ES-06、WE-05/06/07、WD-01…WD-15） | 26/26 通过 |
| `tests/unit/markdown-live-manifest.test.ts` + `tests/unit/chapter-reader.test.ts`（复用清单哈希） | 20/20 通过 |
| 关键回归 11 个文件（世界线 card-edit / canvas / canvas-polish / workspace / card-zoom / table-card-scale / table-scale + 空态 + 弹窗 + `dialog-appearance` + `workspace-surfaces`） | 273 项：269 通过、4 失败 |
| 上述 4 个失败文件单独复跑（负载回落后） | 84 项：83 通过、1 失败 |

失败归因：

| 用例 | 性质 | 结论 |
| --- | --- | --- |
| CP-07（30 次滚轮的长任务数） | 性能断言 | **既有失败**：docs/639 轮已在未改动的 HEAD 副本上复现同样失败 |
| TSB-15、WU-80/WU-81、ZB-20（F885 的 p95 / 首帧 / 重排阈值） | 性能断言 | **负载抖动**：合并跑时负载 36–42 失败，单独复跑通过 |

全量 `npm test` 本轮**未重跑**（本轮改动只在渲染层与 CSS；上一轮全量结果见 `docs/639-worldline-empty-freeze-verification.md`）。

## 三、真实应用（Electron）

- 前置：`npm run build`（exit 0）。
- 脚本：`scripts/seed-worldline-empty-639.ts`（隔离根 + 零世界线作品）+ `scripts/verify-worldline-empty-ui-643.mjs`。
- 条件：全新临时数据根、0 个模型、渲染进程离线、协议 `shakeink://app/`；仅合成数据，不触碰真实作品。
- 7 项检查全部通过、页面错误 0：
  1. 空态与批准设计一致（图形标记、标题、说明、主按钮、小字；无工具栏与视图容器）；
  2. 新建弹窗与批准设计一致（标题 + 说明、六个字段、无删除按钮）;
  3. 从空态创建第一条世界线成功;
  4. 编辑弹窗展开时间基准映射;
  5. 宣纸主题下同一弹窗;
  6. 较窄面板下弹窗仍可用;
  7. 其他对话框（时期设置）外观未变。
- 面板宽度实测：宽 1080 / 中 750 / 窄 726；**窗口最小宽度为 760**，因此真实应用里没能把面板压到设计稿的 560px。设计稿的窄宽度由 CSS 的 `@media (max-width: 640px)` 单列退化与弹窗 `min(560px, 100%)` 保证，自动化里由 WD-06（560 高视口下的滚动与头尾固定）覆盖。
- 证据：`docs/643-worldline-empty-ui-evidence/isolated-01/`（`report.json` 与 7 张截图）。

## 四、未验证 / 已知边界

- 真实作品未验证（仅隔离根）。
- 设计稿的 560px 面板宽度未能在真实应用中复现（窗口最小宽度限制）。
- 弹窗内的只读禁用（确认/删除）**未自动化**：只读作品下弹窗不可达，由代码审查确认。
- 其他 13 种共用对话框中，自动化直接守卫 3 种（时期设置、跨世界连接、删除事件），其余靠「早返回只命中 world」的代码路径与真实应用对照截图。
- Windows、安装包、系统输入法、实体鼠标：未执行。
- 关闭链路加固与时间锚点成环：不在本轮。
