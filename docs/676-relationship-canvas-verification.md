# 676　关系画布方案 A 验收

2026-12-22，在 macOS arm64 使用 Node.js 24、隔离 Electron 数据目录和合成人物。依据[批准稿](../design/relationship-canvas/README.md)、[技术方案](676-relationship-canvas-plan.md)与[测试用例](676-relationship-canvas-tests.md)。方案、用例、实现及补充修复经过独立审核。

## 使用与实测

| 场景 | 结果 |
|---|---|
| [玄墨全景](676-relationship-canvas-evidence/ink-dense.png) · [宣纸全景](676-relationship-canvas-evidence/expanded.png) | 85 位人物分两页。导航、聊天和分隔条隐藏，角色资料、子页签与视图切换收起。真实内容 Tabs、搜索、方向筛选和添加关系可用。点击「收起画布」恢复进入时的栏位。 |
| [已有暂存](676-relationship-canvas-evidence/staged.png) | 1440 × 940 窗口中，原生窗控起点由 Electron 读取为 (16, 15)，左侧恢复按钮从 x = 88 开始。顶部 Tabs 高 44 px。没有暂存时画布从 y = 44 开始，有暂存时从 y = 85 开始，退出与修改按钮独立一行。截图仅包含渲染层。 |
| [点击固定](676-relationship-canvas-evidence/ink.png) · [浅色选中](676-relationship-canvas-evidence/selected.png) | 悬停头像、标签或线段可沿方向追踪，双向关系有往返动效。单击固定，点「查看详情」打开原有详情与编辑流程。空白处取消。Esc 优先处理弹层、固定选择，再收起画布。减少动态效果时保留静态强调。 |
| [还原三栏](676-relationship-canvas-evidence/restored.png) · [窄窗口](676-relationship-canvas-evidence/narrow.png) | 三栏自定宽度 379 / 549 / 509 px，预先隐藏聊天后 380 / 0 / 1060 px，两种状态展开并收起均按原值还原。两个角色分别展开、切走返回与关闭，页码和选中按页签保留。1440 → 820 → 1440 px 仍可翻页和退出。 |
| [同步进度](676-relationship-canvas-evidence/sync/syncing.png) · [结果](676-relationship-canvas-evidence/sync/expanded.png) | 人数右侧立即显示分页，1440 px 下空闲同步按钮中心 x = 720。宽屏进度组以画布为中心，空间不足时独占下一行。当前批次用虚线与旋转图标，进度替代启动按钮。 |
| [询问](676-relationship-canvas-evidence/sync/confirm.png) · [选模](676-relationship-canvas-evidence/sync/picker.png) · [变更](676-relationship-canvas-evidence/sync/changes.png) · [重开](676-relationship-canvas-evidence/sync/reopened.png) | 使用本机 Ollama 的 qwen2.5:0.5b 实测两批各四人。补出「同班同学」「同事」，六条「旧邻」保留。逐条撤销恢复，移除测试模型后离线重开，名称仍在，原始介绍未变化。临时回环服务已关闭。 |

## 回归与边界

- 桌面构建、Next.js 静态生产构建和 TypeScript 检查通过。人物、关系、模型与保存专项单元及集成用例 74/74 通过。
- Chromium 最终一轮 162/162 通过。覆盖真实角色与关系面板、图谱交互、同步、工作台分栏和 Tabs。首轮 158/162，修复 Esc 传递，按批准稿校正同步时按钮断言并改用实际抽屉阶段等待。899 → 900 px 的抽屉首帧用例未修改，单独和整组复跑均通过。
- 旧版红测复现了图谱脱离工作区、展开后聊天栏仍可见、人数与分页相距约 217 px。分隔线仅用样式隐藏时，原位置横拖 32 px，画布只移动 6.4 px。展开期间禁用分栏调整后，实测移动完整 32 px。浏览器对两个分隔位置各拖 90 px，原分栏和持久化值均未变化。
- 测试还覆盖弹层先于自动聚焦接收 Esc 的情况。事件目标仍是页面时，图谱也会先检查打开的弹层。抽屉用例等待实际展开阶段结束再检查恢复入口，保留原尺寸和持久化断言。
- Windows 使用 Chromium 加载真实工作台、模拟桌面平台参数，检查标题行右侧预留区域。没有 Windows 实机结论。没有修改上游 Web 仓库、用户作品或账户模型设置。

## 全仓单元与集成

开发过程中并行执行全仓测试，Node 报告 6,492 项，6,470 项通过，22 项失败，其中包括按文件计的中止项。逐组复跑后仍有 16 项未通过。失败名称与[上次验收](675-relationship-sync-verification.md)中保留的 16 项一致，未更改这些模块及其用例。

| 复跑组 | 结果 |
|---|---|
| 本地模型、图片资源、macOS 签名、作品入口 | 回环、原生签名及用户目录临时文件受沙箱限制，4 个文件在沙箱外复跑 66/66 通过，覆盖 5 个失败项。 |
| ROOT11-07 | 并行时等待数据库恢复的主线程超时。维持原超时阈值，单独复跑通过。 |
| 其余 8 个文件 | 65 项通过 49 项。仍失败的 16 项包括导入快照 3 项、打包资源 4 项、原生提示框清单 1 项、主进程及迁移窗口夹具 8 项。 |

## 复跑

使用已构建桌面应用。最后一条同步命令需要本机已启动 Ollama 且已有 qwen2.5:0.5b，端口按本机设置调整。脚本只接受回环地址。

```sh
node --disable-wasm-trap-handler --import tsx --test --test-concurrency=4 --test-timeout=120000 tests/unit/*.test.ts tests/integration/*.test.ts
node --disable-wasm-trap-handler --import tsx --test --test-concurrency=1 tests/unit/character-*.test.ts tests/unit/relationship-*.test.ts tests/integration/character-{relations,writing}.test.ts tests/unit/model-defaults-review.test.ts tests/unit/chat-model-selection.test.ts tests/unit/ollama-transport.test.ts tests/integration/local-model-generation.test.ts
node --disable-wasm-trap-handler --import tsx --test --test-concurrency=1 --test-name-pattern=ROOT11-07 tests/integration/root-startup.test.ts
node --disable-wasm-trap-handler --import tsx --test --test-concurrency=1 tests/unit/work-entry-probe.test.ts tests/integration/custom-local-text-model.test.ts tests/unit/image-resource.test.ts tests/unit/macos-release.test.ts
node --disable-wasm-trap-handler --import tsx --test --test-concurrency=1 tests/unit/{novel-import-roster-ai,novel-import-scene,novel-import-wizard-prompt,release-optimization,renderer-prompts,root-maintenance-main-review,root-maintenance-window-review,root-relocation-navigation-100-review}.test.ts
node --import tsx --test --test-concurrency=1 tests/browser/character*.test.ts tests/browser/arc-stage-chapter-picker.test.ts tests/browser/relationship-*.test.ts tests/browser/content-{drawer,tabs}*.test.ts tests/browser/sidebar-drawer*.test.ts tests/browser/desktop-modal-commands-review.test.ts tests/browser/workspace-surfaces.test.ts
node scripts/build-desktop.mjs
env NEXT_TELEMETRY_DISABLED=1 node node_modules/next/dist/bin/next build
node node_modules/typescript/bin/tsc --noEmit
node scripts/verify-relationship-canvas.mjs
node scripts/verify-relationship-labels.mjs --canvas --endpoint=http://127.0.0.1:43576/v1
```
