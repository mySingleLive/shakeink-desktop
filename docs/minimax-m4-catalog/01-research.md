# MiniMax 模型目录缺少 M4 的调研

日期：2026-12-08（Asia/Shanghai）。范围：配置模型对话框「可用模型」候选目录，供应商 MiniMax、类别 TEXT。本轮不读取用户真实 Key，不发起付费调用。

## 现象

2026-12-08 用户截图：供应商 MiniMax、已填 API Key，下拉依次列出 MiniMax-M3、MiniMax-M2.7、MiniMax-M2.7-highspeed、MiniMax-M2.5、MiniMax-M2.5-highspeed，没有 MiniMax-M4。

## 已确认的原因（源码）

以下行号与状态为 2026-12-08 修复前的源码。修复后 `provider-capabilities.ts` 的 MiniMax 块为 `:61-68`；`builtin-model-catalog.ts` 中 `minimaxRetired` 在 `:8-10`、`excludedBuiltinModel` 的 MiniMax 分支在 `:13`、`builtinModels` 自 `:24` 起、`modelChoices` 自 `:29` 起。

1. 选项来源：`src/components/desktop/ModelConfigurationDialog.tsx:216` 用 `modelChoices(provider, kind, shownCatalog)` 生成候选；`desktop/shared/builtin-model-catalog.ts:25-28`（`:28` 是丢弃种子的那一行）在目录为权威（`authoritative === true` 或 `complete`）时丢弃内置种子，只保留目录项。
2. 实时目录：`desktop/main/model-configuration.ts:305` 对 MiniMax 请求 `GET /models`（基址 `https://api.minimax.cn/v1`），`response.data` 逐行进入 `classify`（`:282`）。
3. 分类规则：`classify` 先查静态能力表 `officialModel(provider, id)`；未命中时 MiniMax 走 `stringList(row.output_modalities)`（`:293`）。
4. 丢弃点：MiniMax 的 OpenAI 兼容 `/v1/models` 行只有 `id / object / created / owned_by`，没有 `output_modalities`，因此 `kinds` 为 undefined，`:326` 把它记入 `unknownCapabilityIds` 并跳过，同时 `complete` 变为 false。
5. 界面接受：`ModelConfigurationDialog.tsx:178` 在 `authoritative` 为真时仍采用该目录，只提示「目录已更新；部分型号能力尚未确认，仅显示已确认类别的型号。」，于是列表只剩静态表已知型号。
6. 静态来源不含 M4：`desktop/shared/provider-capabilities.ts:62-64` 只有 MiniMax-M3（上下文 1,000,000，无思考档位）、M2.7/M2.5/M2.1/M2 系列（上下文 204,800）和 `MiniMax-M3.1-Flash-Preview`（标记 `subscriptionOnly`）；`desktop/shared/verified-model-seeds.json` 的 MiniMax 种子只有 M3 与 M2.7（核对日期 2026-10-15）。
7. 旁证：官方「获取模型列表」示例按 `created` 倒序只列 M4 → M3.1-Flash → M3；截图顺序（M3 之后依次是 M2.7、M2.7-highspeed、M2.5、M2.5-highspeed）与同一倒序一致，缺失的正是排在最前、且都不在静态能力表里的 M4 与 M3.1-Flash。已由下节实测吻合。

结论：不是账号缺权限，也不是平台没返回，而是应用把静态能力表里没有的精确 ID 一律当作「能力未确认」丢弃。

## 官方证据（2026-12-08 实际读取）

- 模型发布：M4 于 2026-12-03 发布。
- 模型调用指南：API 模型 ID 为 `MiniMax-M4`；支持模型表列出 MiniMax-M4、MiniMax-M3.1-Flash、MiniMax-M3，上下文窗口均为 1,000,000；M4 与 M3.1-Flash 的 `effort` 可取 `low / medium / high / xhigh / max`，省略时默认 `max`；M3 不支持调节思考深度；深度思考不可关闭，`disabled` 或 `none` 返回 400。
- OpenAI SDK 页：同一张支持模型表；OpenAI 兼容协议下思考深度字段为 `reasoning_effort`，取值与默认同上；思考内容走 `reasoning_content`；输出上限字段为 `max_tokens` / `max_completion_tokens`；未公布 max output 数值。
- 获取模型列表：OpenAI 兼容 `GET /v1/models` 与 Anthropic 兼容 `GET /anthropic/v1/models` 的官方响应示例首项均为 `MiniMax-M4`；行字段只有 `id / object / created / owned_by`（Anthropic 版为 `id / created_at / display_name / type`），确无 `output_modalities`。
- 模型列表页：当前可用语言模型为 M4、M3.1-Flash、M3；历史模型含 M2.7、M2.7-highspeed、M2.5、M2.5-highspeed、M2.1、M2.1-highspeed、M2（均已下线）。下线通知：2026-10-19 停止向新用户开放，2026-11-18 正式下线；M Plan / Token Plan 自 10-19 起将这两个系列的请求路由至 M3.1 Flash。
- 口径差异：模型概览页把 MiniMax-M3 归入「历史模型」，而模型列表页、模型调用指南与 OpenAI SDK 页仍把 M3 列为在售，定价页也仍有 M3（永久五折）。本轮按在售保留 M3。
- 官方未公布最大输出 token 数值（定价页只有单价），能力表不设 `maxOutputTokens`。

读取入口为 `https://platform.minimax.cn/docs/llms.txt`（跳转至 `platform.minimaxi.com`）及其下的模型调用、OpenAI SDK、获取模型列表、模型列表、模型发布各页。

## 项目内既有限制（不得违反）

- `docs/model-catalog-fix/02-product.md` 规则 5：能力分类未知的型号不显示为可选项，界面据实说明。规则 3：被移除的型号不能由静态种子或旧配置回插。
- `desktop/shared/model-catalog.ts` 契约注释：unknown IDs must not restore missing static candidates。
- `tests/unit/model-catalog-refresh.test.ts` MC-02：发现结果不得用静态元数据补齐线上未返回的 ID。
- `docs/model-catalog-fix/04-implementation.md`：已删除 OpenAI/智谱/MiniMax/火山的静态回补；`complete`（分类完整）与 `authoritative`（传输完整）分开。

因此修复只能让「线上实时返回的精确 ID」可被分类，不能按名称或前缀猜测类别，也不能把线上没返回的型号补进列表。

## 已实测（修复前基线）

用户于 2026-12-08 17:02（Asia/Shanghai）运行仓库已批准的 `scripts/verify-byok.ts --providers=minimax --catalog-only`（凭据仅经非回显输入、不落盘；只读目录，不发起模型调用），报告 `docs/evidence/byok/real-20261208090238039.json`，经核对不含密钥。这是**修复前基线**，不得作为修复后的验证证据。实测结果：

1. minimax/TEXT 的 `models` 共 8 条：MiniMax-M3、MiniMax-M2.7、MiniMax-M2.7-highspeed、MiniMax-M2.5、MiniMax-M2.5-highspeed、MiniMax-M2.1、MiniMax-M2.1-highspeed、MiniMax-M2。
2. `unknownCapabilityIds` 为 `["MiniMax-M4", "MiniMax-M3.1-Flash"]`：线上**确实返回** M4 与 M3.1-Flash，只因静态能力表没有这两个精确 ID 而被丢弃；`complete: false`，并带「目录含尚未确认输出能力的型号，未按名称猜测分类；当前分类目录不完整」警告。
3. 线上**仍返回全部 7 个已下线 M2.x 型号**，它们因命中静态能力表而被当作在售文本型号列入候选。
4. 报告 `passed: true`，但 `passed` 只表示目录读取成功（HTTP 200），M4 并未出现在 `models` 中——这是「不得只看脚本 passed」的实例。
5. 附带观察：同一端点的 minimax/IMAGE `models` 为空（线上 `/v1/models` 未返回 `image-01`），`complete: false`。这是既有行为，本轮不处理。
6. 截图顺序与实测 `models` 前五项逐项同序，第 7 条的倒序推断由旁证升级为实测吻合。

修复后必须重新运行同一命令并断言 post-fix 报告，见技术方案质量门。

## 边界

本调研只确认平台公布的精确 ID 与能力，不证明任何 Key 的调用授权；目录列出不等于当前 Key 可调用。未读取用户真实数据或 Key，未新增 HTTP 监听、默认模型或平台后备。
