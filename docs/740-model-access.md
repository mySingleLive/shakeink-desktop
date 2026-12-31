# 文本模型的普通 API 与套餐接入

2026-12-31。模型配置页和首次引导共用原有表单。供应商之下选接入方式，默认普通 API。套餐用独立的官方地址、协议和型号清单，保存的名称带套餐标识。每次只编辑一个模型，可分别保存两种接入方式。保持模型 ID、供应商、协议、端点和类别在主进程的授权边界，沿用系统加密和手动保存，保持默认模型和历史记录。

## 如何同时保留两种 Kimi 接入

在「设置 → 模型 → 添加文本模型」选择月之暗面。按下表选择接入方式，在本机填写对应密钥，测试后点「保存模型」。要同时保留两个入口，请分别添加。编辑已有记录后保存会更新该记录。

| 接入方式 | 模型 ID | 自动使用的地址 | 对应凭据 |
|---|---|---|---|
| 普通 API | `kimi-k3.2-flash` | `https://api.moonshot.cn/v1` | [开放平台](https://platform.kimi.com/)按量密钥 |
| Kimi Code | `k3.2-flash` | `https://api.kimi.com/coding/v1` | [Kimi Code 控制台](https://www.kimi.com/code/console)订阅密钥 |

聊天时在输入框的模型选择器里选用已保存的接入方式。更换默认模型需要单独操作。认证失败时，请核对密钥来源、当前套餐及模型权益。若需要运行[小说离线评测](739-ai-flavor-evaluation.md)，应在普通 API 下单独配置允许批量评测的密钥。

## 方案

- 以供应商、文本类别、协议和精确端点识别套餐，沿用原模型记录。删除套餐记录时，主进程的本地配置仅额外记录已移除的随机 ID，以防恢复旧对话时自动调用按量模型。切换清空密钥、测试结果、当前型号和思考参数，取消旧请求并拒绝迟到响应。套餐候选只说明文档支持，不能证明账户已开通。套餐不读写按量目录，不自动联网探测。普通 API 继续遵守官方实时目录覆盖内置候选的规则。
- 新增、编辑、测试与业务使用同一份套餐清单。主进程校验套餐型号与端点，按协议调用，套餐失败不转普通 API。选用明确支持的能力，不借用其他客户端身份。只有手动测试会请求简短回复，业务模型由作者显式选择。
- 接入入口不授予使用权限。工具、场景、配额与数据条款以供应商要求为准，受限工具须有相应授权。订阅只用于获准的交互，自动批量测评使用允许此用途的接口。

## 用例

|编号|验收条件|
|---|---|
|P1|文本预设可选接入方式，普通为默认。无套餐供应商、自定义和图片模型维持原流程。|
|P2|普通与套餐区分两个 K3.2 Flash ID，官方普通目录可覆盖本地种子。套餐独立目录不访问网络，切换清理原密钥、显示状态、测试及迟到结果。|
|P3|逐一验证官方地址、测试路径、协议、授权头、输出预算与模型名。主进程拒绝串用地址、协议、类型、型号和旧密钥。套餐失败不走其他接口。|
|P4|保存、重开、同厂商共存、切换后旧授权撤销。验证聊天用 SDK 实际构造的请求与思考参数。|
|P5|隔离 Electron 验证界面，回归模型、授权、引导与完整测试。记录真实供应商是否实测，保留无凭据及未授权时的限制。|

## 接入清单与边界

仅预设国内站点。套餐下拉框列出经核对的一组候选，可能少于供应商完整目录。连接测试只检验当前凭据、端点和型号，不能证明模型适用于所有业务。普通 API 与套餐可各存一份，设置中新增模型不会更改默认模型。首次引导选择的第一个模型沿用原来的默认设置流程。

|供应商|接入方式|核对项与适用范围|
|---|---|---|
|月之暗面|[普通 API](https://platform.kimi.com/docs/guide/kimi-k3-2-flash-quickstart) 与 [Kimi Code](https://www.kimi.com/help/kimi-code/models)|K3.2 Flash 在开放平台使用 `kimi-k3.2-flash`，在套餐使用 `k3.2-flash`。分别默认 max 与 high。项目当前 SDK 能原样传递 low、high、max，其他两档暂不显示。[Kimi Code 社区倡议](https://www.kimi.com/help/kimi-code/community-guidelines)限定交互式使用。|
|MiniMax|[M Plan](https://platform.minimax.cn/docs/m-plan/quickstart)|套餐使用官方 Anthropic 兼容协议，普通预设保留 OpenAI 兼容协议。供应商根据密钥计费，误填普通密钥会产生按量费用。套餐用尽后还可能[扣减积分包](https://platform.minimax.cn/docs/m-plan/faq)。|
|腾讯|[Token Plan](https://cloud.tencent.com/document/product/1823/130119)|个人版限定交互使用，按[当前型号表](https://cloud.tencent.com/document/product/1823/130060)列出候选。`tc-code-latest` 使用自动路由。|
|阿里巴巴|[Token Plan 与 Coding Plan](https://help.aliyun.com/zh/model-studio/qwen-code)|两条套餐线路使用各自的密钥和地址，[Coding Plan](https://help.aliyun.com/zh/model-studio/coding-plan)有编程工具与数据使用限制。|
|智谱|[GLM Coding Plan](https://docs.bigmodel.cn/cn/coding-plan/tool/others)|只允许指定工具。没有玄印接入授权时请选择普通 API。|
|火山引擎|[Coding Plan](https://docs.volcengine.com/docs/ark/coding-plan-personal-ai-codex?lang=en)|仅限获认可的交互工具，按[官方说明](https://docs.volcengine.com/docs/ark/coding-plan-personal-faq?lang=en)使用。|
|Xiaomi|[Token Plan](https://mimo.mi.com/docs/tokenplan/integration)|中国集群地址，遵循[编程工具限制](https://mimo.mi.com/platform/docs/zh-CN/tokenplan/subscription)。|

## 审核和验证

独立方案审核要求区分协议兼容与第三方接入授权。用例审核增加切换往返、异步迟到、拒绝回退和旧配置保护。代码复核发现四项问题，分别增加了删除后阻止按量回退、套餐专用别名反向校验、MiniMax 计费提醒及腾讯个人版目录更新。对应回归测试先复现再修正。

| 范围 | 验证结果 |
|---|---|
| TypeScript 和构建 | `tsc --noEmit`、Next.js 生产构建、桌面主进程编译通过。|
| 组件、目录、授权、模型服务、首次引导 | `node --import tsx --test --test-concurrency=3 tests/unit/{model-*,builtin-model-catalog,onboarding-*,byok-catalog,chat-model-selection}.test.ts`，359 项通过。|
| macOS Electron | [独立数据目录下的两项用例](../tests/electron/model-plans.test.ts)均通过。覆盖保存、编辑、加密存储、取消和首次引导短窗口内的八个套餐。用例使用临时测试凭据，未请求供应商。|
| 实际连接 | 用户在本机确认 Kimi Code 的 K3.2 Flash 测试通过并保存。已核对启用状态、专用地址、模型 ID 及加密凭据存在，全局默认模型保持原设置。其余套餐和普通 Kimi 的真实账号可用性未验证。|

### 全量单元和集成回归

`node --import tsx --test --test-concurrency=6 --test-force-exit tests/unit/*.test.ts tests/integration/*.test.ts` 首轮执行 7,739 项，7,735 项通过，4 条失败记录，无跳过或取消。失败记录包含 DEFAULT-11 及其父测试 DEFAULT-07..12、小说导入 v4 06 和文件选择器 CP-L02。

- DEFAULT-11 在没有候补默认模型时仍调用了已删除套餐查询。修正为仅在确实可能回退时查询，保留缺失模型的原错误语义，并阻止旧套餐自动转到按量模型。
- v4 06 的后台任务未在断言前结束，CP-L02 的文件句柄关闭计数未到预期值。未修改导入实现和测试。文件选择器文件单独运行 18 项全部通过。两项失败的根因尚未确认。
- 全量运行结束后，在最终代码上执行下方命令，16 项全部通过，包含上述全部失败项。这是针对失败用例的串行复测，未重跑整套并行测试。

```sh
node --import tsx --test --test-force-exit --test-concurrency=1 \
  --test-name-pattern='DEFAULT-07|v4 06 a scene|CP-L02: actual' \
  tests/integration/local-task-defaults.test.ts \
  tests/integration/novel-import-v4-resilience.test.ts \
  tests/unit/novel-import-source-picker.test.ts
```
