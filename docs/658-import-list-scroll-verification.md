# 导入清单 · 实施与验证

[批准稿](../design/import-list-scroll/index.html) · [原故障与测量](658-import-list-scroll-research.md) · [方案与审核](658-import-list-scroll-plan.md) · [验收用例](658-import-list-scroll-cases.md)

## 桌面实测

在 macOS 上用生产构建的 Electron 桌面版，从文件菜单导入本地生成的 TXT 正文和 Markdown 角色资料。以空模型、临时数据根和新建作品目录分别跑墨色与纸色。仅控制系统选择器返回的目录。文件读取、识别、会话、校验和保存走正式实现。通过 Playwright 发送原生滚轮与键盘事件。

| 步骤 | 条目 | 列表净高 | 向下滚动 | 主区及固定栏位移 |
| --- | ---: | ---: | ---: | ---: |
| [卷章](658-import-list-scroll-evidence/tree.png) | 80 章 | 616 px | 387 px | 0 px |
| [识别角色 · 墨色](658-import-list-scroll-evidence/ink-roles.png) · [纸色](658-import-list-scroll-evidence/paper-roles.png) | 153 人 | 616 px | 387 px | 0 px |
| [校验中的已导入条目](658-import-list-scroll-evidence/catalog.png) | 153 项 | 616 px | 387 px | 0 px |

在 1100 × 786 的导入窗口中，角色列表起点距顶部 108 px，原版为 271 px。可见高度从约 445 px 提高至 616 px，约增加 38%，能完整显示 17 行。三份清单都在浮卡出现后发送滚轮输入，继续滚至末尾，再次滚动未带动外层。关闭第 72 名角色的详情后焦点与列表位置保持。两次均抵达[完成页](658-import-list-scroll-evidence/done.png)，检查会话已完成、80 章与两个已选来源。测试目录在退出后清理。

## 自动化覆盖

- 旧实现首批新增用例 13 项中 12 项失败，4 个识别清单均在等待滚动时超时。修复后全部通过。复审增加低高度、授权、焦点、搜索清空、深树和保存明细等检查。
- 最终[导入向导浏览器用例](../tests/browser/novel-import-wizard.test.ts) 101/101 通过，其中 LS01–05 共 21 项。真实组件搭配受控会话，测试滚轮、键盘、筛选、勾选、弹窗、批次展开和收起。响应式检查包含 320 × 520 和 520 × 360 的暂停状态。
- [并发批次截图](658-import-list-scroll-evidence/batches.png) 来自受控会话。角色、场景、物品和世界观的并发卡片默认展开，当前步骤手动收起后筛选保持收起。新步骤重新展开。单项失败、重试倒计时、批次筛选和旧版图片任务使用真实组件。核对进度条旧下边距后，展开时列表起点从 234 px 调整至设计稿的 220 px。
- 导入定向单元与集成 128/128 通过。TypeScript 和 Next 生产构建通过。关联浏览器回归首轮 280/281，通过项与向导套件有重叠。唯一失败 NI-UT01 在两页之间比较共享按钮时未稳定到达键盘焦点，单独重跑出现焦点环差异。在[主题用例](../tests/browser/novel-import-theme.test.ts)中切回目标页并等待按键后的浏览器重绘，保留原有全部样式与焦点断言，主题文件连续两次 2/2 通过。没有把首轮统计改成全绿。
- 范围依照项目导入专项要求。没有使用个人资料、网络模型或付费 AI，没有人工操作实体鼠标和触控板，未验证 Windows 实机或制作安装包。

## 复跑

在已准备好项目依赖、桌面主进程和本机 Chrome 的目录使用 Node 24。桌面脚本省略截图目录时只输出检查结果。

```sh
node node_modules/typescript/bin/tsc --noEmit --incremental false
NEXT_TELEMETRY_DISABLED=1 node node_modules/next/dist/bin/next build
node --import tsx --test --test-concurrency=1 tests/unit/novel-import-{resilience-*,wizard-settings,scene-identity-ui,wizard,work-entry}.test.ts tests/integration/novel-import-{v4-resilience,wizard-publish}.test.ts
node --import tsx --test --test-concurrency=1 tests/browser/novel-import*.test.ts tests/browser/{work-entry-dialog,import-image-notices,dialog-appearance}.test.ts
node --import tsx --test tests/browser/novel-import-wizard.test.ts
node --import tsx --test tests/browser/novel-import-theme.test.ts
node scripts/verify-import-resilience-ui.mjs --lists --ink
node scripts/verify-import-resilience-ui.mjs --lists
```
