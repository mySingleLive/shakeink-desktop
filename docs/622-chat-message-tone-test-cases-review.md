# 622 测试用例独立审核（v1 → v2）

> 审核对象：`docs/622-chat-message-tone-test-cases.md` v1（早于方案 v2 与设计稿修订约 14 分钟）。
> 审核方式：独立子代理（verifier），只读核对源码、夹具可行性与实测命令。
> 结论：**有条件通过**（10 项必须修正）。v2 已逐条处理。

## 必须修正与处理

| # | 审核意见 | 证据 | v2 处理 |
| --- | --- | --- | --- |
| 高-1 | B-07 期望正文 `内部步骤未完成` 与方案 M2、设计稿冲突；`classifyWireError` 在原文无中文时回落分类文案，正文不可能是该文案 | `error-classification.ts:303-319`、`:53`；设计稿案例 4 | B-07 改为「标题 `生成未完成`；正文 = 分类文案 `执行未完成，请核对状态后重试；持续出现请反馈`；不含 JSON」 |
| 高-2 | 用例集滞后于 v2：M1/M3 零覆盖，U-14 括注与 v2 相反，`outputFields` 未导出导致无单测接口 | `ToolCallCard.tsx:67` 导出面仅 `{ToolCallCard, toolInputFields}` | 新增 U-23（成功技术原文 → `执行完成`）、U-27～U-29（展开区字段净化）；方案 2.3 增加 `toolOutputFields` 导出；B-05 增补字段值断言；新增 B-12（内容面板 ⚠）；B-08 拆为 B-08a/B-08b；U-22 括注改为「人话原样」 |
| 高-3 | 复制断言会击穿夹具：未授权剪贴板时 `writeText` 抛 `NotAllowedError` 成为 `pageerror` | `ToolCallCard.tsx:162`、`ChatPanel.tsx:373`；先例 `tests/browser/monaco-text-context.test.ts:57` | §0 夹具约定新增 `permissions: ["clipboard-read","clipboard-write"]`；R-03 改为可断言的写入内容比对 |
| 中-4 | B-09 按原夹具描述无法落地（依赖 `useCardSelection` store + 候选/章节端点 + 会话 `novelId`） | `CandidateActionPanel.tsx:38-54`、`ChatPanel.tsx:986-989` | §2 夹具新增 `mountCandidateActionPanel`（store 注入 + 端点桩）；B-09 写明前置；无法覆盖时须标注「待夹具补齐，未执行不计通过」 |
| 中-5 | 颜色覆盖不足：方案 §2.5 的 9 处只覆盖 2 处 | `CandidateActionPanel.tsx:247/304/319`、`CandidateDrawCard.tsx:251`、`StoryTaskNavigationPanel.tsx:122`、`content/CandidatePanel.tsx:198-200` | 新增 B-12、B-13（5 处逐条 computed color 断言） |
| 中-6 | U-07 空串口径与方案规则 3 互斥 | 方案 §2.1 规则 3 | 方案规则 3 前置「非空字符串」，空串判为非技术原文；U-13 固定该语义 |
| 中-7（审核已更正） | R-06「全量通过」不可判定；根因是 **Node 版本不符**（默认 v20.20.2 vs `engines >=24 <25`），Node 20 下 383 个 `Promise.withResolvers` 假失败；Node 24.18.0 下同批文件 86/86 全过，全量失败降至 52 项且全在 622 范围外 | `package.json:92-94`；实测命令与计数见审核记录 | §0 新增 Node 24 环境前置；R-06 改为「622 用例全过且不新增失败」，并写明 52 项既有基线 |
| 中-8 | 颜色断言缺主题固定口径 | `globals.css:125-126`（`:root, .paper`）、`:211`（`.ink`）、`:16` | §0 夹具约定：`<html>` 显式加/去 `ink` 类固定应用主题；B-02/B-06 写明 |
| 低-9 | 未写明导入写法与运行命令（`node -e` 探测会误判不可导入） | 实测：`.test.ts` 内相对路径具名导入通过 | §0 写明导入写法与运行命令 |
| 低-10 | 新模块依赖未标注 | `src/lib/chat-message-text.ts` 尚不存在 | §0 标注依赖与再导出导入路径 |

## 建议改进与处理

| # | 建议 | v2 处理 |
| --- | --- | --- |
| 1 | B-04 写死成功色 rgb | B-04 期望 `rgb(124, 176, 131)`（玄墨 success `#7cb083`） |
| 2 | B-07 边框断言不硬编码 hex | 改为「`border-*-color` 计算值 = `var(--border)` 计算值且 ≠ destructive 25% 混色」 |
| 3 | B-11 写明构造条件 | B-11 写明工具名 `requestAIReview` + `status !== "done"` + `ok === false` |
| 4 | 判定规则补边界 | 新增 U-04（标量 JSON）、U-05（中文 JSON 字符串字面量）、U-07（仅 `node_modules/`）、U-08（带空格变体）、U-09（宽松匹配）、U-14（非字符串）、U-17（自定义 fallback） |
| 5 | §4 措辞澄清 | §4 明确「平台外观切换」不含夹具内固定应用主题 |
| 6 | 证据落盘口径 | §0 写明浏览器证据 `docs/evidence/chat-message-tone/` 与核心证据 `docs/evidence/implementation-01/` 互不覆盖 |
| 7 | R-01/R-02 基线与 git | R-01 写明基线取实施前工作区状态并排除无关改动；§0 写明使用 `/usr/bin/git` |
| 8 | 台账 | 新增 R-07 |

## 审核确认无问题的要点

- 颜色期望值与 `globals.css` 令牌逐位相符：玄墨 muted-foreground `#9a918a` → `rgb(154,145,138)`、宣纸 `#7d7157` → `rgb(125,113,87)`、玄墨 warning `#d9a45b` → `rgb(217,164,91)`。
- 单元导入可行（`.test.ts` 内相对路径具名导入实测通过）。
- 浏览器测试技术路线可行（`playwright-core` 1.63.0、`esbuild` 0.28.1、Chromium 均就绪）。
- 通过依据声明合规：未把模拟接口、平台外观切换或源码字符串断言当作通过依据；真实目标系统缺口据实标注。

## 审核未验证项（实施阶段补齐）

- `src/lib/chat-message-text.ts`、两个新测试文件尚不存在，导出面与实际执行结果待实施验证。
- B-09 / B-12 / B-13 依赖的夹具尚未编写，可达性待实测。
- 真实 Electron + 真实模型回合的原生复现路径待验收。
