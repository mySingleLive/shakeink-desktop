# 626 创建作品按钮「创作向导 / 对话创建」菜单 · 验证记录

用例：`docs/626-create-mode-menu-test-cases.md`。台账：`docs/requirements-traceability.json` → `createModeMenuRevision`。Node v24.18.0。

## 1. 结论

- 单元 53/53、浏览器组件 77/77、真实 Electron r2 22/22，均为最终代码。
- 全量 `npm test` 中与 HEAD 不同的失败，没有一项出在本任务代码里（§3）。
- 未执行：Windows（CM-R9，无目标机）。最后两处修改（§5）没有再请独立子代理做 code review。

## 2. 本任务测试（最终代码）

| 层 | 命令 | 结果 |
| --- | --- | --- |
| U | `node --import tsx --test --test-force-exit tests/unit/create-mode-menu.test.ts tests/unit/work-entry*.test.ts` | 53/53 |
| B | `node --import tsx --test --test-force-exit tests/browser/work-entry-dialog.test.ts` | 31/31，连续 3 次 |
| B | `node --import tsx --test --test-force-exit tests/browser/chat-empty-state.test.ts` | 46/46 |
| E | `npm run build` 后 `node scripts/verify-create-mode-626.mjs r2` | 22/22，`notExecuted` 为空 |

## 3. 全量 npm test 与 HEAD 对照

全量运行（`/tmp/npmtest.log`，2026-12-10 02:01，§5 修改之前）：5687 个测试，5611 通过，67 失败。失败里没有 CM- 用例，也没有 work-entry 相关用例。

对照方法：把出现失败的 29 个文件分别在工作区和 `git worktree add --detach` 的 HEAD（`3a7e7b3`）副本里运行，`node_modules` 和 `src/generated` 链接到主仓库。规范化方式：取 `✖` 行，去掉开头的 `✖ `、结尾的耗时和「failing tests:」标题，然后去重排序，再用 `comm` 比较。

| | 测试数 | 失败数 | 规范化后的失败名 |
| --- | --- | --- | --- |
| HEAD（`/tmp/base-fails.log`） | 378 | 52 | 55 |
| 工作区（`/tmp/now-fails.log`） | 387 | 57 | 60 |

只在工作区失败的有 28 项：

| 失败 | 数量 | 原因 | 依据 |
| --- | --- | --- | --- |
| root-relocation-window RW33-01…11、root-relocation-100-review RL100-04/06/07/08/09、startup-recovery-window SR-U-100…103、root-maintenance-window-review W71-01/02/03 与 WCO-F03（两项） | 25 | 未提交的 docs/623 窗口加载改动（`desktop/main/window-load-*.ts`，以及 `root-*-window.ts` 中的修改） | 22 个栈都是 `createWindowDiagnostics` 里的 `path.join` 收到 undefined（`ERR_INVALID_ARG_TYPE`） |
| root-maintenance-main-review M71-02、M71-10 | 2 | 同上 | `ReferenceError: testFailureHooks / createLoadRecovery is not defined` |
| renderer-prompts RPM-12 | 1 | 同上 | 多出 `window-load-wiring.ts:message` |
| reader-font-store RFI-07/14 | 1 | 时序敏感，与本任务无关 | 断言收到 `FONT_TIMEOUT`，期望 `FONT_CANCELLED`。不加 `--test-force-exit` 时，工作区单独运行失败 2 次。等待时间从 10 ms 改为 300 ms 后通过。加 `--test-force-exit` 时，工作区和 HEAD 各 3/3 通过。两边的 `reader-fonts.ts` 和测试文件逐字节相同 |

只在 HEAD 失败的 23 项（LOTM 审计、ROOT11、OPT-M06 等）在工作区通过，属于其他未提交改动或不稳定用例，不涉及本任务。

§5 的修改之后没有重跑全量。这两处只改了 `WorkEntryDialog.tsx` 和它的浏览器测试，受影响的文件已按 §2 重跑。

## 4. 真实 Electron r2

`docs/626-create-mode-menu-evidence/r2/report.json`，开始于 2026-12-09T19:19:52Z（UTC），22 项通过，0 项失败。隔离数据根 `~/shakeink-test-roots/create-mode-626`，从 position-616 复制模型状态，模型为 DeepSeek。脚本只替换 `dialog.showOpenDialog`。

- CM-11/40/41/42/43/44/45/46/47/48 与 r1 相同，全部通过。CM-42 整个流程只弹出一次原生目录对话框；CM-48 读回所选文件夹中的作品清单，`title` 为「雾港来信·626」，`phase` 为 `ready`。
- 新增 CM-60（玄墨主题，读取计算后的 `box-shadow`）：
  - AI 起名菜单：`rgba(255, 248, 240, 0.13) 0px 0px 0px 1px`，截图 `r2/09-ink-ai-menu.png`
  - 「按要求起名」浮窗：`rgba(255, 248, 240, 0.13) 0px 0px 0px 1px`，截图 `r2/10-ink-ai-pop.png`
  - 创建方式菜单（`.we-menu-up`）：保留 `0px 10px 28px` 投影
- 页面没有报错。

## 5. r1 之后的修改

1. **去掉外发光**（用户 2026-12-10 截图要求）：`work-entry-dialog.css` 中 `.we-menu` 与 `.we-pop` 只保留 `0 0 0 1px var(--chat-line-strong)`。创建方式菜单和 AI 起名菜单共用 `.we-menu`，所以把原来的投影移到 `.we-menu.we-menu-up`，创建方式菜单的样子不变。
2. **Tab 离开菜单时焦点跑出对话框**（CM-19b 失败）：代码审核 S3 的修法是在菜单的 keydown 中遇到 Tab 就 `closeMenu()`。这会在浏览器移动焦点之前卸载当前菜单项，焦点于是落到对话框外。改为在 Tab 时把焦点移回主按钮，浏览器再从主按钮的位置继续 Tab 或 Shift+Tab；离开 `.we-go` 后由它的 `onBlur` 关闭菜单。
3. **CM-21 的测试时序**：`pick()` 只等待 store 更新，不等待 React 执行「换文件夹即退出替换确认」的 effect。断言前改为等待确认文字消失（最多 2 s）。如果产品没有退出确认态，2 s 后计数仍为 1，断言照样失败。

驱动脚本 `scripts/verify-create-mode-626.mjs` 加入 CM-60 检查；用例表补充 CM-19b、CM-60。

## 6. 清理

已删除 HEAD 对照副本 `/tmp/base626`：先 `unlink` 它的 `node_modules` 和 `src/generated` 两个链接，再 `git worktree remove`。主仓库中的这两个目录不受影响。
