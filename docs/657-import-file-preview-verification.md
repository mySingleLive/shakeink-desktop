# 确认文件 · 开头预览验证记录

2026-12-20　｜　[批准稿](../design/import-file-preview/index.html) · [调研](657-import-file-preview-research.md) · [实施与审核](657-import-file-preview-plan.md) · [验收用例](657-import-file-preview-cases.md)

## 结果

| 范围 | 结果 | 证据 |
| --- | --- | --- |
| FP01–05 | 新增 10 项在旧实现上均失败，完成后 10 项均通过。追加遮罩断言时在旧弹窗复现失败，修正后再次通过 10 项。 | [真实组件与受控桥接](../tests/browser/novel-import-wizard.test.ts#L132) |
| FP06 | macOS Electron 墨色、纸色各完整通过一次，从系统菜单进入，确认文件、预览、选目录、卷章预览、导入、校验、保存两章。 | [实机脚本](../scripts/verify-import-resilience-ui.mjs#L61) |
| 类型与构建 | TypeScript 无错误，Next 生产构建成功。 | 见下方复跑命令 |
| 导入单元与集成 | 61 项全部通过，无跳过。 | 来源、选项、任务状态、跳过、重试、保存等相关用例 |
| 浏览器回归，含上述 10 项 | 首次并行 262 项通过 260 项。两个失败用例所在文件单独复跑分别通过 25/25 和 2/2。 | 包含共享弹窗、导入向导、文件来源、作品入口与图片通知 |

并行回归的两项差异分别为 [IIN-B12/B12b/B14](../tests/browser/import-image-notices.test.ts#L128) 在聊天输入框增高后读到通知底距 120 px，预期 368 px，以及 [NI-UT01](../tests/browser/novel-import-theme.test.ts#L42) 在墨色键盘聚焦时读到共享按钮和参照按钮的样式不同。没有修改这两个测试或放宽检查。单独运行未复现，具体触发条件未确定。未将首轮并行结果计为全部通过。

## 桌面核验

| 开头预览悬停 | 文件预览弹窗 |
| --- | --- |
| [墨色卡片](657-import-file-preview-evidence/ink-card.png) | [墨色弹窗](657-import-file-preview-evidence/ink-reader.png) |
| [纸色卡片](657-import-file-preview-evidence/paper-card.png) | [纸色弹窗](657-import-file-preview-evidence/paper-reader.png) |

- 通过临时数据根和零模型配置运行本地编译的 Electron 应用。使用脚本指定系统选择器返回的合成文件路径，正文读取、编码转换、分页和保存走桌面版实际实现。测试结束后关闭测试实例并清理临时目录。
- 短篇 Markdown 全显，切换 GB18030 与 UTF-8 后卡片及弹窗都匹配重新解码的内容。用 Esc 关闭后焦点回到入口。首次脚本对勾选操作立即断言，早于桌面应答，已改为等待列表计数更新再核对勾选状态。
- TXT 原文共 16,409 个 UTF-16 码元。刻意在默认分页边界放置双码元字符，首段实际返回 16,383 个码元。两页拼接与原文逐字一致。上一页与重新从行尾打开均返回相同的首段。关闭、返回及 Esc 均未触发终止导入。
- 预览读取失败、同名文件、迟到响应和精确三行等边界由受控浏览器用例验证。未制作安装包，未使用个人作品或已配置模型。按导入任务[测试范围](implementation-boundaries.md)执行定向回归。

## 复跑

使用 Node 24，在已准备好 Prisma 客户端、桌面主进程和本机 Chrome 的项目根目录执行。实机脚本可追加一个尚未创建的证据目录以保留截图。

```sh
node node_modules/typescript/bin/tsc --noEmit --incremental false
NEXT_TELEMETRY_DISABLED=1 node node_modules/next/dist/bin/next build
node --import tsx --test --test-name-pattern='^FP0' tests/browser/novel-import-wizard.test.ts
node --import tsx --test --test-concurrency=1 tests/unit/novel-import-{resilience-*,wizard-settings,work-entry}.test.ts tests/integration/novel-import-{v4-resilience,wizard-publish}.test.ts
node --import tsx --test --test-concurrency=2 tests/browser/novel-import*.test.ts tests/browser/{work-entry-dialog,import-image-notices,dialog-appearance}.test.ts
node --import tsx --test tests/browser/import-image-notices.test.ts
node --import tsx --test tests/browser/novel-import-theme.test.ts
node scripts/verify-import-resilience-ui.mjs
node scripts/verify-import-resilience-ui.mjs --ink
```
