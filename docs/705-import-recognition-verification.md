# 705 · 选择内容识别与恢复验证

2026-12-27 · macOS 27.0.1 arm64 · Node 24.11.1 · 桌面工作区基线 `9a3ffe0`

> 本页记录早期离线与受控模型回归。后续按用户要求改用真实模型，发现分类核对阻塞和漏章问题，修复及保存结果见[真实导入实测](705-import-recognition-live-verification.md)。

**早期两条验证路径均未出现持续卡住。** 离线整篇导入完成保存并逐页核对原文。受控模型测试在正式弹窗中观察到翻页与进度，在暂停、超时和迟到回执之后完成全部 908 个片段。真实第三方模型的响应时间和分类准确率不在本次结论内。

[调研](705-import-recognition-research.md) · [已批准设计](../design/import-recognition/index.html) · [技术方案](705-import-recognition-plan.md)及[审核](705-import-recognition-plan-review.md) · [用例](705-import-recognition-test-cases.md)及[审核](705-import-recognition-test-cases-review.md) · [主进程审核](705-import-recognition-code-review.md) · [界面审核](705-import-recognition-ui-code-review.md)

## R11　macOS Electron 离线保存和读回

使用[验证脚本](../scripts/verify-import-recognition.mjs)启动工作区新构建的 Electron。以指定 TXT 的同名只读副本和空白作品目录运行。脚本自动响应系统文件与目录选择器，通过应用菜单及真实按钮完成操作。未配置模型，未开启补全，无外部模型调用。原件的字节、修改时间和文件身份均未变化，结束后清理隔离数据。两次独立运行均通过。

| 最终构建的观测点 | 结果 |
| --- | --- |
| 确认文件 | 1,766,213 字节，623,996 字符，908 个片段全部待分类 |
| 点击「整篇设为正文」并确认 | 429 ms，待分类归零，选中正文，关闭推断 |
| 进入卷章、导入至可保存、保存至完成 | 分别为 148 ms、1,882 ms、2,451 ms |
| 从选文件前至保存完成，每 100 ms 检查渲染线程 | 59 次采样，最大间隔 118 ms。未发现页面错误、页面崩溃或残留的忙碌提示 |
| 保存后读回 | 原文记录 20 页连续比对，包含空白在内的全部 623,996 字符相同。编辑器正文按现有段落排版规则为 585,278 字符，正文及章名与预期逐项相符 |

本地规则无法确认该文件的章界，按 **一章** 保存。整篇操作会一并纳入简介、附记等内容，界面有二次确认。该路径用于已知单份 TXT 是正文的情形，不评估模型分章。

## R12　正式弹窗与导入控制器联测

[恢复脚本](../scripts/verify-import-recognition-recovery.ts)使用原件只读扫描、真实控制器和隔离草稿。带 `--ui` 时由无头 Chrome 挂载正式 React 弹窗和状态层，通过内存桥接收发导入动作与变更事件，拦截浏览器外部网络请求。模型由进程内受控函数替代，测试用单次请求上限 1,800 ms、取消宽限 120 ms。下列计数取自实际完成的批次。

| 顺序 | 操作与判定 |
| --- | --- |
| 1 | 点击「允许识别」，首批暂不返回，翻页元素的变换值持续变化，已用时增加，完成数保持为 0 |
| 2 | 第 134 个片段后点击「暂停识别」，收到停止回执后进度和用时冻结。点击「继续识别」后推进到 265 个片段 |
| 3 | 故意让第 4 次分类请求超时并延迟退出。停止未确认期间不能重发，页面可查询或结束。首次联测发现顶部错误提前提示重试，补上断言后复现失败。修复后，无冲突提示或重试按钮 |
| 4 | 放回迟到的成功结果，完成数仍为 265。待原请求退出后显示超时，点击「重试识别」。最终完成 908/908，已确认片段未重复记入，卷章核对后返回选择表单。20 次识别状态更新，待执行任务 0，页面错误 0，原件字节未变 |

最终弹窗联测用时 9,376 ms，含浏览器准备与故意等待。纯控制器复测用时 4,510 ms。含被取消和超时的尝试在内，共派发 10 次分类、1 次结构请求。受控函数把片段归为正文并采纳 124 个候选章界，该数字只用于验证流程。

## R01–R10、R13　自动化与构建

| 范围 | 结果 |
| --- | --- |
| [控制器](../tests/unit/novel-import-recognition.test.ts)与[状态层](../tests/unit/novel-import-recognition-store.test.ts) | 24/24。覆盖重复暂停、卷章提交与暂停两种顺序、孤立运行态、旧授权、未回执、源文件变化及本地确认限制 |
| 既有导入定向回归 | 210/210。涵盖分类、卷章、运行时记录、关闭删除、保存及向导会话 |
| [识别浏览器交互](../tests/browser/novel-import-recognition.test.ts)与既有向导 | 110/110，含新增 9 项。覆盖玄墨、宣纸、窄窗、减少动态效果、30 秒等待、关闭确认、漏推送与挂起的查询。读屏检查限于 DOM 语义 |
| 构建及类型检查 | TypeScript、Next.js 静态构建、桌面构建均通过。台账 JSON 可解析，变更文件通过空白检查 |

共 344 项定向测试通过，失败、跳过和取消均为 0。R11 和 R12 单列，不计入 344 项。首轮新增的 13 项核心测试、6 项状态层测试和 6 项 UI 测试在相应实现前均观察到失败。后续按独立审核和实测补充回归。

### 复跑

在仓库根目录使用 Node 24，`BOOK_TXT` 指向待测 TXT 的绝对路径。实际文件脚本仅输出汇总信息。Chrome 默认使用本机 macOS 安装，可用 `SHAKEINK_TEST_CHROMIUM` 指定。

```sh
node node_modules/typescript/bin/tsc --noEmit --pretty false
node --import tsx --test --test-timeout=30000 tests/unit/novel-import-recognition*.test.ts
node --import tsx --test --test-concurrency=1 --test-timeout=65000 tests/unit/novel-import-{local-classify,classification,runtime-proof,abandon,stop-after-save,wizard-session,integration,structure-local,structure-session,structure}.test.ts
node --import tsx --test --test-force-exit --test-concurrency=1 --test-timeout=60000 tests/browser/novel-import-recognition.test.ts tests/browser/novel-import-wizard.test.ts
env NEXT_TELEMETRY_DISABLED=1 node node_modules/next/dist/bin/next build
node scripts/build-desktop.mjs
node scripts/verify-import-recognition.mjs "$BOOK_TXT"
node --import tsx scripts/verify-import-recognition-recovery.ts "$BOOK_TXT"
node --import tsx scripts/verify-import-recognition-recovery.ts "$BOOK_TXT" --ui
```

## 生产行为与边界

- 第 4 步按成功保存的片段批次显示进度。30 秒无新进展会提示等待，并保留暂停入口。每 5 秒查询一次后台状态，单次查询上限 4.5 秒，丢失的查询不占用操作队列。
- 每次模型请求最多等待 15 分钟。超时或主动暂停会发起取消，3 秒后仍无原请求退出回执则提供查询和确认删除。为避免重复计费，原请求未结束时同一次导入禁止重发。关闭并确认删除会丢弃本次未保存进度，不能保证已发出的请求免于计费。
- 未向外部模型发送原文，未验证第三方模型、Windows、Linux 或分发安装包。按导入专项的[验证范围](implementation-boundaries.md)执行，未运行全仓套件。
