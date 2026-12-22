# 导入作品 v4 实现与验证

2026-12-19 · macOS · Node 24.24.0 · 基线 `08fff07`

[调研](650-import-resilience-design-research.md) · [已批准设计稿](../design/import-resilience/index.html) · [技术方案](650-import-resilience-plan.md) · [方案审核](650-import-resilience-plan-review.md) · [用例](650-import-resilience-test-cases.md) · [用例审核](650-import-resilience-test-cases-review.md) · [主进程交叉审核](650-import-resilience-code-review.md) · [协议及界面交叉审核](650-import-resilience-protocol-review.md)

> 本页记录 v4 初次验收。获得整卷模型授权后的结果见[第一卷真实 AI 导入报告](651-import-volume-ai-verification.md)。

## 结果与适用范围

导入向导已按七组 27 步实现。真实桌面端完成四次本地整卷或整书导入，并另用一个受限样本完成真实角色提取。四类并发、错误注入和图表使用合成数据，可重复验证失败路径。全仓回归仍有未通过项，详见下文。

### 真实图书

[验证脚本](../scripts/verify-import-resilience-books.ts) 从编译后的 Electron 渲染层发出真实导入操作。系统文件及目录选择器由脚本提供路径，解析、章节选择、预览、写盘、导入记录和数据库均使用产品代码。每次使用独立作品目录，整书运行关闭模型。预览首、中、末章后保存。关闭 Electron，再用 Workspaces 打开磁盘上的数据库，逐章比对顺序、标题、正文摘要并检查导入记录。测试完成后清理隔离库，没有改动用户作品。

| 输入 | 解码或提取后的字符数 | 重开后的结果 | 核验 |
| --- | ---: | --- | --- |
| 用户提供的《诡秘之主》第一部，GB18030 TXT | 741,482 | 1 卷 213 章 | 通过 |
| [Ra，作者提供的连载版](https://qntm.org/ra) EPUB | 842,709 | 1 卷 42 个非空章节或分节 | 通过 |
| [Fine Structure，作者提供的连载版](https://qntm.org/structure) EPUB | 659,051 | 1 卷 57 个章节或分节 | 通过 |
| [西遊記，Project Gutenberg](https://www.gutenberg.org/ebooks/23962) EPUB | 781,392 | 1 卷 101 节，含卷前内容及 100 回 | 通过 |

- TXT 使用原文件字节区间 `[442, 1461114)`，共 1,460,672 字节。切片与原文件同区间逐字节一致。另按原文件章标题独立划分 213 章，按正文排版规则处理标题和空白后逐章比对。字符数是来源量，含卷首卷尾等文字。
- EPUB 核对所选正文与解析器提取全文一致，再核对存储结果。修复无编号英文分节被合并、分节间沿用上一节设定类别、标题中制表符造成结构无效的问题。分节数取应用实际写入的非空内容，可能与 EPUB 包内资源数不同。
- 采用两部可下载的网络连载及一部中文补充样本。《凡人修仙传》《仙逆》未核实到授权免费整书下载，未使用来源不明的副本。覆盖 EPUB，未测试 PRD。来源版本和指纹见[调研记录](650-import-resilience-design-research.md)。

### 真实 AI 与受控测试的区分

按用户授权，额外从第一章开头截取 1,768 个字符，用桌面已配置的默认文本模型作提取和审核，在隔离库内完成识别、选取一名角色、提取、预览、校验和保存。该角色自动重试 0 次，校验失败包 0 个。关闭后重开核对角色数为 1，章节内容与导入记录均通过。测试时首次启动受自动化工具模拟钥匙串影响，未能读取密钥。改用同一用户的系统钥匙串和产品解密路径后成功。未修改桌面配置，未增加后备模型。

没有将整卷、整书或其他作品发送给模型。此次真实样本不能估算长篇失败率，未验证真实服务连续生成整部作品的场景、物品或世界观图表。以下重试、错误与 Markdown 检查使用可控响应，不会触发额外模型计费。

## 故障与交互

- **403 项场景收尾。** [控制器回归](../tests/integration/novel-import-v4-resilience.test.ts) 在同一合成会话派发 403 个场景任务，163 个成功，240 个失败后批量跳过。模拟旧收尾时将场景 ID 填入角色引用，调用产品映射器得到“导入实体引用类型或归属无效”。此时失败任务数为零。点击跳过本步后进入校验，失效关系记入明细，保存计划保留 163 个场景，实体请求仍为 403 次。该项采用旧版场景会话夹具与受控发布端。另有[真实数据库发布用例](../tests/integration/novel-import-wizard-publish.test.ts)覆盖有效场景、孤立引用及世界观 Markdown。
- **引用与保存。** [映射处理](../desktop/core/novel-import-wizard-references.ts)按有效目标处理跨类型引用、失效上级和循环。缺少必要归属的设定单独排除，清理关联冲突和决定，保留原始材料。保留身份唯一、证据范围、路径授权和写盘校验。导入未留下可保存内容时明确显示未保存。停止或关闭仍遵守原有草稿清理规则。
- **并发与重试。** [调度器](../desktop/main/novel-import.ts)向界面投影真实批次、运行中任务、退避期限、重试次数、失败及已跳过项。对四类实体请求的暂时故障及可纠正的结构问题，初次后最多自动重试三次。等待期间释放并发槽，已成功项不重发。鉴权和预算问题不会反复发送。可单项或批量重试、跳过剩余任务。测试包括 429、503、401、超预算、无效结构、退避时跳过、供应方忽略取消及迟到响应。跳过识别时同步跳过依赖的导入。可选处理可跳过，不绕过保存授权和必要完整性检查。
- **设定与图表。** 主题、文风、金手指、爽点、泪点分别可见。世界观使用分层目录，图表按内容嵌入。模型提示仅指导允许的长文本字段，不改原文、证据和身份字段。浏览器实测多级标题、粗体、斜体、带边框表格与三类 SVG 同页渲染，源码可读，未生成注入的图片元素。材料简短时允许简述，不强制凑图。
- **真实界面。** [UI 验证脚本](../scripts/verify-import-resilience-ui.mjs)使用合成文件，通过实际 Electron“文件 → 导入作品”菜单点击。核对未选、空目录、无支持文件、混合目录、逐文件移除与撤销、确认文件、目录选择、选择内容、卷章搜索、正文预览与返回、校验、保存及完成页。两份可导入文件中移除一份后，最终纳入一份，两章均保存。仅系统选择器受控。

### 截图

截图均为合成内容，没有真实小说、路径、密钥或请求。浅色截图来自编译后的 Electron，深色截图来自浏览器中的实际组件与受控任务状态，倒计时仅供验证。

| 环境 | 核对位置 |
| --- | --- |
| Electron | [混合目录](650-import-resilience-evidence/mixed.png) · [章节预览](650-import-resilience-evidence/preview.png) · [保存完成](650-import-resilience-evidence/done.png) |
| 浏览器 | [角色](650-import-resilience-evidence/character-retry.png) · [场景](650-import-resilience-evidence/scene-retry.png) · [物品](650-import-resilience-evidence/item-retry.png) · [世界观](650-import-resilience-evidence/world-retry.png) · [排版预览](650-import-resilience-evidence/reader.png) |

## 回归记录

各轮存在重叠，不能跨行相加。

| 运行范围 | 结果 |
| --- | --- |
| Next.js 生产构建、桌面主进程构建 | 通过 |
| 项目 TypeScript 全量检查、导入验证脚本与审计脚本的附加 TypeScript 检查、差异空白检查 | 通过 |
| 最终核心组合，含 403 项、并发重试、跳过、原生发布、来源授权、旧版本兼容 | 58/58 |
| 浏览器向导、旧版导入、其他导入相关组件 | 70/70、16/16、135/135，合计 221/221 |
| 仓库 Electron 测试 | 共 9 项，通过 7 项。窗口加载异常处理 E-03 和 E-04 各在 300 秒后超时取消。迁移台账已记录这两项不稳定，本次仍未通过。导入专项 Electron 检查单独列在上文 |
| 全仓单元和集成，首次运行 | 6,058 项，5,980 通过，78 失败，包含被终止的阻塞进程。下列复测单独统计 |
| 修订后的导入相关复测，覆盖首次失败文件 | 396 项中 395 通过。NI-LB07 在并行负载下等待大稿任务结束时超时，独立重跑父子用例 2/2 通过，耗时约 28.7 秒。未更改其原始超时或断言 |
| 沙盒权限相关复测 | 本地文本模型 9/9、图片资源 12/12、macOS 签名用例 1/1、作品入口 27/27。分别在获准环境验证了本机端口、系统工具和临时文件权限 |

全仓结果未标为全绿。按首次失败清单处理后，另在未修改的 `08fff07` 独立快照中复跑六个无关测试文件，得到相同的 17 个失败。包括发布裁剪 4、原生弹窗清单 1、根目录维护主进程 2、维护窗口 4、迁移导航 2、启动恢复 4。作品锁交接测试在两个版本都只完成 WL90-M01，后续阻塞，已中止。没有为了通过回归去修改这些模块或放宽断言。未在所有修改后重新完整运行全仓套件。

### 复跑方式

在桌面仓库准备 Node 24、已生成的 Prisma 客户端、Electron 和 Chrome，使用隔离的图书文件。下面的 TXT 为第一部切片。最后一行只跑本地导入，不会向模型发送图书。

```sh
node node_modules/typescript/bin/tsc --noEmit --incremental false
NEXT_TELEMETRY_DISABLED=1 node node_modules/next/dist/bin/next build
node scripts/build-desktop.mjs
node --import tsx --test --test-concurrency=1 tests/unit/novel-import-{resilience-*,wizard-settings,work-entry}.test.ts tests/integration/novel-import-{v4-resilience,wizard-publish}.test.ts
node --import tsx --test --test-concurrency=3 tests/browser/novel-import*.test.ts tests/browser/{work-entry-dialog,import-image-notices}.test.ts
node scripts/verify-import-resilience-ui.mjs
node --import tsx scripts/verify-import-resilience-books.ts "$VOL1_TXT" "$RA_EPUB" "$FINE_STRUCTURE_EPUB" "$XIYOU_EPUB"
```

真实模型脚本需显式指定 `--ai-sample` 并仅传一个 GB18030 第一部文件。它使用已配置的文本模型，会发送一小段正文并可能计费，不属于自动回归。

本次未制作安装包或覆盖已安装版本。真实界面和真实书籍均在本机运行编译产物验证。
