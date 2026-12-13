# 632 对话面板去除「创作进度」提示栏 · 验证记录

日期：2026-12-11。命令均在仓库根目录执行；node 不在默认 PATH，使用 `~/.nvm/versions/node/v24.18.0/bin`（v24.18.0）。

## 1. 定向用例（红 → 绿）

| 阶段 | 命令 | 结果 |
| --- | --- | --- |
| 改动前 | `node --import tsx --test tests/unit/chat-workflow-bar-removal.test.ts tests/unit/pane-window-drag.test.ts` | 5 条中 1 条失败：CW-01（ChatPanel 仍引用 StoryWorkflowBar） |
| 改动前 | `node --import tsx --test --test-name-pattern="CW-04" tests/browser/chat-empty-state.test.ts` | 2/2 失败：`aria-label="查看创作进度"` 计数为 1（期望 0） |
| 改动后 | 同上单元命令（含新增 CW-06） | 6/6 通过 |
| 改动后 | 同上浏览器命令 | 2/2 通过 |
| 改动后 | `node --import tsx --test tests/unit/chat-workflow-bar-removal.test.ts tests/unit/pane-window-drag.test.ts tests/unit/chat-title-static.test.ts tests/unit/composer-command-review.test.ts tests/unit/composer-send-options.test.ts` | 28/28 通过（所有解析 `ChatPanel.tsx` 的单元用例） |

## 2. 类型检查（CW-07）

`npx tsc --noEmit`：仅 2 处错误，均在 `src/lib/sop/runner.ts:642`（TS2353 / TS18004），来自工作区中他人未提交改动；本次改动未新增错误。

## 3. 空态浏览器文件全量

`node --import tsx --test tests/browser/chat-empty-state.test.ts`：55 条，31 通过，24 失败，耗时约 798 秒。

- 24 条失败全部是 `.we-dialog` 的「打开」按钮 30 秒超时：CES-02（仙侠 / 历史 / 科幻）、CES-03、CES-05c、CES-05p、CES-05q、CES-13b、CM-30/31/32、CM-36/37、CM-34、CM-33（两条）、CM-33a、CM-35、CM-38、CM-39/39c、CM-39c、CM-39a/39b、DT-50/53、DT-54/55、DT-55、DT-56、DT-51/59。
- 根因：`src/components/desktop/WorkEntryDialog.tsx:200` 的 `twoButtons = platform === "win32" || platform === "linux"`，`:286-291` 在该分支显示「选择文件夹」「选择文件」而不是「打开」；夹具 bootstrap 的 platform 为 win32（`tests/browser/chat-empty-state.test.ts:38`）。这是工作区未提交的 docs/631 作品入口改动所致，与本次改动无关，本次未修。
- 同一次全量运行中 CW-04a / CW-04b 通过。

## 4. 全量单元套件（未完成）

`node --import tsx --test --test-reporter=spec tests/unit/*.test.ts` 运行约 1 小时仍未结束（输出约 530 KB），本次会话内未取得最终汇总，因此不作为通过依据，运行已手动停止。`npm test`（含 `tests/integration`）同样未跑完。

期间观察到的失败分布在与本次改动无关的模块：LOTM 导入审计（LOTM-AUD*、LOTM-L-C04）、NI-*、SI-*、EC-budget、CP-13a、OPT-P*、RW33-*、RL100-*、SR-U-*、M71-*、W71-* 等（导入、打包、Electron 主进程与恢复流程）。这些用例不读取 `ChatPanel.tsx`，也不引用 `StoryWorkflowBar`（CW-06 已静态确认 `tests/` 下不存在 `<StoryWorkflowBar` 文本）。

## 5. 未执行

- 真实 Electron 原生验收（本改动不涉及原生窗口、菜单、IPC）。
- Windows / Linux 平台。
- 集成用例（PGlite）未单独完成。

## 6. 结论

用户可见要求由 CW-04a / CW-04b 在真实 ChatPanel 组件上验证（改动前计数为 1，改动后为 0，且对话面板不再发起创作进度请求）；源码级 CW-01 / CW-02 / CW-03 / CW-06 与拖拽用例回归通过；类型检查无新增错误。全量单元套件未跑完、真实 Electron 未执行，按 AGENTS.md 不计为通过。
