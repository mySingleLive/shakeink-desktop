# 候选稿页面改用正文页同款布局 · 验证记录（649）

## 1 已执行的自动化验证

| 项 | 命令 | 结果 |
| --- | --- | --- |
| 类型检查 | `npx tsc --noEmit`（Node 24.18.0） | 通过（`docs/evidence/candidate-reader-layout/typecheck-node24.log`） |
| 新增单元用例 | `node --import tsx --test tests/unit/candidate-improve.test.ts` | 11 / 11 通过 |
| 新增浏览器用例 | `node --import tsx --test --test-concurrency=1 tests/browser/candidate-reader-layout.test.ts` | 31 / 31 通过 |
| 阅读器回归 | `node --import tsx --test --test-concurrency=1 tests/browser/chapter-reader.test.ts` | 45 / 45 通过（含更新后的 CR611-59 / CR611-75） |
| 受影响浏览器回归 | `markdown-live-panels` + `chat-message-tone-panels` + `content-tabs` + `text-selection-cards` | 105 / 105 通过 |
| 全量单元 + 集成 | `npm test` | 4893 通过 / 82 失败（失败项与本次改动无关，见 §3） |

新增用例覆盖：U-01 ～ U-10（含 U-08b）、B-01 ～ B-27（含 B-12b / B-17b / B-22b）、H-01（harness 基线）。实现过程中由浏览器用例与真实应用核对抓到并修复了三处实现缺口：两个浮层的 `data-testid` 缺失、设置浮层自动聚焦导致「移出后不关闭」、章节详情缺 `volume` 时面板崩溃。

## 2 真实 Electron 验证（macOS 本机）

- 构建：`npm run build` 成功（`next build` + `build:desktop`，Node 24.18.0）。
- 启动：`npx electron . --remote-debugging-port=9333`，主窗口「玄印写作」正常加载。
- 驱动：`scripts/verify-candidate-reader-649.mjs`（playwright `connectOverCDP`）在本机真实数据中打开候选稿 tab（《第01章 铜秤称过的孩子》· 情节推进），逐项读取计算样式与结构：

| 核对项 | 实测 | 结论 |
| --- | --- | --- |
| 顶栏 | 面包屑「第一卷 卷一 · 废砚 › 第01章 铜秤称过的孩子」+ 候选稿 / 情节推进 / 未通过检查三项平铺文字（`rgb(154,145,138)`、12px、400、透明底、圆角 0，与次要文本同款）+ 采用 / 改进按钮在顶栏（无底部操作条） | 与设计稿 v8 一致 |
| 章首 | 三个分色标签：候选稿 `bg-foreground/12` + 500；情节推进 `bg-primary/10` + 主题色；未通过检查 `bg-destructive/10` + 朱红；均为 `rounded-full` 11px | 与对话侧抽卡卡片一致 |
| 结尾 / 阅读器 | 结尾「候选稿完」；`chapter-reader` 1 个；阅读设置触发器 1 个 | 一致 |
| 改进浮层 | 宽 420px、内边距 16px、圆角 6px、占位文案原文、主按钮「生成 3 张新候选」 | 一致 |
| 抽卡设置浮层 | 宽 248px、标题「抽卡设置」、数量 1–5（默认 3）、字数 2000～3000、说明文案、主按钮「生成新候选」可用 | 一致 |
| 阅读设置共用 | 4 个已挂载 reader（正文 + 3 张候选）读同一套值（size 22、width 900px、ink default） | 一致 |

截图证据：`docs/evidence/candidate-reader-layout/electron-01-start.png` ～ `electron-06-draw-settings.png`。

观察到的**设计内**行为：内容面板宽约 644px 时，顶栏次要文本按 ≤640px 容器规则隐藏；本机阅读设置关闭了「字数」，章首「N 字 · 档」与结尾字数按设计隐藏。

## 3 全量 `npm test` 结果与既有失败

`npm test`（Node 24.18.0，unit + integration，默认并行）最终结果：**4893 通过 / 82 失败**（exit=1，日志 `docs/evidence/candidate-reader-layout/npm-test-node24.log`）。

失败项全部与本次改动无关，依据：

1. **HEAD 对照**：用 `git worktree` 在干净 HEAD（84ee24d）上逐个运行失败文件，均同样失败——`lotm-import-audit`、`lotm-local-import-audit`、`novel-import-scene`、`novel-import-scene-roster-eligible-budget`、`novel-import-picker`、`novel-import-classification`、`novel-import-pdf-source-text`、`novel-import-character-performance`、`startup-recovery-window`、`root-maintenance-main-review`、`root-maintenance-window-review`、`window-native-theme-source`、`release-optimization`、`root-relocation-navigation-100-review`、`renderer-prompts`（RPM-12）。对照用的工作树已清理。
2. **并行干扰**：`novel-import-session` 的 `NI-LB07` 在 HEAD 与本工作区单独运行均 2 / 2 通过，仅在全量并行运行下失败；`work-lease-main-review.test.ts` 在全量运行中约 19 分钟后失败，单独复跑结果见 `docs/evidence/candidate-reader-layout/unit-work-lease-standalone-node24.log`（单独复跑同样失败：进程在约 18 分钟后 SIGABRT 崩溃，属主进程租约用例的环境性崩溃而非断言失败；在干净 HEAD 上补齐生成产物后重跑，结果完全相同——1 通过 / 1 失败、SIGABRT，见 `docs/evidence/candidate-reader-layout/unit-work-lease-head-node24.log`）。
3. **模块关联**：失败用例文件不引用本次改动的任何模块（`card-select-actions` / `candidate-improve` / `ChapterReader` / `CandidatePanel` / `chat-system` / `desktop.css`）；本次新增与相关的用例（U-01 ～ U-10、B-01 ～ B-27、CR611-59 / CR611-75）在全量运行中全部通过。
4. 工作区同时存在其他未提交改动（`src/lib/services/chat-action.ts`、`src/lib/ai/error-classification.ts`、`src/lib/chat-parts.ts`、`src/lib/prompts/chat-system-compact.ts`、`src/lib/services/chapter.ts`、`desktop/handlers/chat/route.ts` 等），本次未触碰。

## 4 未执行 / 待执行

- **真实模型发送未执行**：点「生成 N 张新候选」/「生成新候选」会真实触发模型调用并消耗额度，未在真机点击；消息文案与四态发送口径由 U-01 ～ U-08 与 B-12 / B-13 / B-14 覆盖。
- **全量 `tests/browser` 套件未完整跑完**：只跑了本次受影响与相关的 6 个文件（见 §1）。
- 已丢弃 / 换用 / 空稿候选未在真机逐项复现（本机数据无对应候选），由 B-18 / B-19 / B-24 覆盖。
- Windows 真机未验证；安装包未构建。

## 5 结论

本条实现已完成；方案 v6、用例 v4 与代码审核均通过独立审核；类型检查、新增单元与浏览器用例、阅读器与受影响浏览器回归全部通过；真实 Electron 已核对候选稿页面并留截图证据。全量 `npm test` 的 82 条失败经 HEAD 对照与单独复跑确认为既有失败或并行干扰，与本次改动无关。

未执行项（真实模型发送、全量 `tests/browser`、已丢弃 / 换用 / 空稿候选的真机复现、Windows 真机）见 §4，本条不声明这些项已完成。
