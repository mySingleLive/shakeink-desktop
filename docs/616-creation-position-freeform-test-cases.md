# 616 · 创建作品引导定位自由填写 测试用例

方案：`docs/616-creation-position-freeform-plan.md`（第 2 版）。用例即测试文件中同编号的测试。

## 单元 `tests/unit/creation-position-freeform.test.ts`

| 编号 | 覆盖 | 方案条目 |
|---|---|---|
| CPF-01 | 未改动的向导草稿解析结果、无 `pending` 键、`requestHash` 与旧实现一致 | §4.1、审核 11 |
| CPF-02 | 原来拦截发送的 11 种草稿（第 2 节表格、错组标签、重复/空字段、段内杂行、无标题、超量标签、超长标签）均不抛错且通过服务端 schema | §4.1、§4.2 |
| CPF-03 | 错组已知标签与自由标签按作者原样保留 | §4.1 |
| CPF-04 | `normalizeLength` 类别词、括注、阿拉伯/中文数字、w/k、边界（1 万/5 万/30 万）、范围、冲突、无法解析 | §4.1 |
| CPF-05 | 无法识别篇幅存空并记录原文；可换算篇幅直接归类 | §4.1 |
| CPF-06 | 频道同义词归一；「都可以」确定为不限；未知频道存不限并待确认 | §4.1 |
| CPF-07 | 自定义题材照存并待确认；跨频道候选题材确定；超长题材存「全部」并保留原文 | §4.1、审核 6 |
| CPF-08 | 缺字段、无 bullet、段内空行、改标题、标题同行内容、整段删除 | §4.1、审核 2 |
| CPF-09 | 段外字段行忽略；重复字段取首个，标签合并 | §4.1 |
| CPF-10 | 超 20 个/超 30 字标签记 `pending: tags`，raw ≤200 | §4.1 |
| CPF-11 | `pending` 固定顺序、解析确定 | 审核 11 |
| CPF-12 | 非向导草稿共用标题正则 | 审核 12 |
| CPF-13 | 服务端 schema：频道/篇幅枚举，题材 1..50，标签上限，pending 形状 | §4.2、审核 10 |
| CPF-14 | `renderTheme` 显示待确认事实、不含工具指令 | §4.4、审核 7 |
| CPF-15 | 对话提示：先分析、`confirmPending`、篇幅无法确认时 askUserQuestion 五个固定选项 | §4.4、审核 5 |

## 集成 `tests/integration/creation-position-freeform.test.ts`（PGlite，经桌面 `Workspaces.create`）

| 编号 | 覆盖 | 方案条目 |
|---|---|---|
| CPF-I01 | 自由定位经桌面注册表建书；Theme 四列正确，`pending` 只在 `authorPosition` | §4.2、审核 1、13 |
| CPF-I02 | 同草稿重试幂等；无待确认时指纹形状不变 | 审核 11 |
| CPF-I03 | AI 不带 `confirmPending` 不改定位；确认后写入并锁定；其余待确认保持 | §4.3 |
| CPF-I04 | 确认「不限」结束待确认；非法确认值中文报错 | 审核 4 |
| CPF-I05 | 频道确认不被建书时接受的错组标签挡住 | 审核 9 |
| CPF-I06 | 待确认标签合并 AI 标签 | §4.3 |
| CPF-I07 | 作者只改简介 `pending` 不变；改篇幅只移除篇幅 | 审核 3 |
| CPF-I08 | 非对话场景主题段只有事实、无工具指令 | 审核 7 |

## 浏览器 `tests/browser/chat-empty-state.test.ts`

| 编号 | 覆盖 |
|---|---|
| CES-05p | 向导草稿改成全频/随便写/赛博修仙/自定义情节、段外另写篇幅，仍建书并发送，POST 位置含 pending |
| CES-05q | 超 4000 字草稿建书前提示，不发任何请求，草稿与待建书名保留 |

## 回归

- `npm test` 全量（含 `novel-import-semantics` 的 `positionError` 导入用例，验证 `positionError` 未改）。
- `tests/browser/chat-empty-state.test.ts` 全文件。
- `npm run typecheck`。

## 真实目标（安装版、隔离根、真实模型）

1. 向导建书，篇幅改为「随便写」：模型发出 askUserQuestion，问题含「无法确认篇幅」，五个选项；选择「中篇」后读回 Theme 行 `length=中篇`、`authorPosition.pending` 不含 length。
2. 向导建书，篇幅改为「跟诡秘之主差不多长」、题材改为「赛博修仙」：模型说明判断并写入（或询问），读回 Theme 行。
3. 建书时不出现报错 toast。
