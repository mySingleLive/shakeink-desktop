# 622 技术方案独立审核（v1 → v2）

> 审核对象：`docs/622-chat-message-tone-plan.md` v1。
> 审核方式：独立子代理（verifier），只读核对源码与设计稿。
> 结论：**有条件通过**（4 项必须修正 + 5 项建议改进）。v2 已逐条处理。

## 必须修正与处理

| # | 审核意见 | 证据 | v2 处理 |
| --- | --- | --- | --- |
| M1 | 遗漏 ⚠ 渲染入口：内容面板候选稿的硬检查提示行仍是红色 | `src/components/content/CandidatePanel.tsx:200`（`text-destructive`），容器 `:198` 为 `bg-destructive/6`；全仓 ⚠ 仅 3 处 | 2.5 表新增该行：文字 → `text-warning`、容器 → `bg-warning/6`；同文件 `:191` 超档（B 类）与 `:213` 内容面板错误文案不动 |
| M2 | 规则「无中文即技术原文」直接作用于 `message.error` 会与 `classifyWireError` 冲突，出现「标题说网络异常、正文说内部步骤未完成」的错配 | `error-classification.ts:303-320` 已把无中文 message 换成中文分类文案；`ChatPanel.tsx:663` 标题取自 `ERROR_CARD_TITLES` | 2.4 正文改为 `readableMessage(errorClassified?.message ?? message.error)`，与标题同源；用户停止类中性卡正文同样净化 |
| M3 | `ok === true` 不净化会漏网：展开区 `FieldValue` 对长字符串原样渲染，成功调用仍可露出 JSON | `ToolCallCard.tsx:19-49` `FieldValue`、`:67-85` `outputFields` 遍历全部字段 | 2.3 展开区对**所有**字符串字段值做判定，命中显示「（技术细节已隐藏）」；2.2 成功摘要命中技术原文回退既有文案「执行完成」 |
| M4 | 验证命令不可执行且有写盘副作用；浏览器用例不在任何门禁集合内 | `scripts/test-core.mjs` 只含 unit+integration 且写 `docs/evidence/implementation-01/`；`package.json` 的 `test` 不含 `tests/browser` | 第 5 节改为四条明确命令（typecheck / 单测 / 浏览器用例 / `npm test`），并说明 `test-core.mjs` 的写盘行为；注明浏览器夹具为新建 |

## 建议改进与处理

| # | 建议 | v2 处理 |
| --- | --- | --- |
| 1 | 新模块「前后端可共用」表述与实际使用面不符 | 2.1 改为「纯模块、无 React/无服务端依赖；本轮仅前端展示层调用，无服务端调用点」 |
| 2 | 判定特征串需容忍空格；补紧凑 JSON 形态用例 | 2.1 规则 2 注明容忍冒号前后空格；用例补充紧凑 JSON 形态 |
| 3 | `JSON.parse` 可能抛异常 | 2.1 明确在 try/catch 内解析，抛错则继续后续规则 |
| 4 | 设计稿与实现的两处措辞差异需登记 | 3 表登记：案例 4 正文按 M2 同步为分类文案；净化后短文案不折行，`line-clamp-2` 保留 |
| 5 | 台账缺口：`docs/requirements-traceability.json` 无 622 条目 | 第 5 节新增「验收后登记台账」 |

## 审核确认无问题的要点

- 方案与调研文档引用的全部文件路径与行号经逐条核对准确（`planning-tools.ts:14`、`types.ts:167/174/575`、`ToolCallCard.tsx:67/88/91/130/143/158`、`ChatPanel.tsx:663/775-793/795-806/799/851/2360`、`SubAgentRow.tsx:194`、`CandidateActionPanel.tsx:238/241/247/304/319`、`CandidateDrawCard.tsx:44/74/251`、`StoryTaskNavigationPanel.tsx:122`、`chat-stream.ts:33-35/105`、`chat-parts.ts:61`、`error-classification.ts:57`、`tool-input-repair.ts:247`、`GroupedToolRows.tsx:30/75`）。
- 范围控制干净：服务层、回合终态判定、模型侧工具结果均未触碰；B 类语义红全部保持。
- 设计令牌存在且与用例期望值吻合（玄墨 muted-foreground `#9a918a`、warning `#d9a45b`；宣纸 `#7d7157`、`#8f6b23`）。
- 浏览器测试技术路线可行：`playwright-core` 1.63.0、`esbuild` 0.28.1 与 Chromium 均就绪，范式见 `tests/browser/chat-empty-state.test.ts`。
- 仓库约定符合度：改动全部落在真实 React 组件，未把设计稿当实现，无真实数据/Key，未新增模型或 HTTP 监听。

## 审核未验证项（实施阶段补齐）

- 真实 Electron 中「工具入参校验失败」的原生复现（需真实模型回合）。
- 方案规划的浏览器夹具尚不存在，断言可行性待实测。
- `requirements-traceability.json` 的 622 条目待验收后登记。
