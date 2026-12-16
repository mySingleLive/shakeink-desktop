# 左上角左边界对齐与图标规格统一 · 技术方案独立审核（646）

- 审核对象：`docs/646-sidebar-header-alignment-plan.md` v1
- 审核者：独立子代理（verifier），只读，未修改任何项目文件
- 审核方式：通读方案、调研、批准登记与设计稿；读取将被改动的源文件现状、现有测试与夹具、既有验证脚本；用无头 Chromium 实测设计稿几何；核对 Electron 44 类型声明与二进制导出符号
- 结论：**不通过（7 项阻塞）** → 已按意见修订为 v2，本文件记录逐条处置

## 阻塞项与处置

| # | 审核意见 | 处置（v2） |
| --- | --- | --- |
| 1 | `setTrafficLightPosition` 在 Electron 44 不存在（真实 API 为 `setWindowButtonPosition`，`@platform darwin`；仓内 `scripts/smoke-sidebar-restore-safe-area.mjs:23` 已用 `getWindowButtonPosition`），会导致类型检查失败与运行时异常 | 已改用 `setWindowButtonPosition`；调用前判 darwin + `isDestroyed()`；构造函数仅 darwin 分支传 `trafficLightPosition`；helper 独立为纯函数模块 `desktop/main/traffic-light-position.ts` |
| 2 | 缩放后 `y = round(15 × zoom)` 不保持与窗控按钮同心（原生圆径 14 DIP 不缩放） | 改为 `y = round(22 × (uiFontSize/14) × zoom − 7)`；`x = round(16 × zoom)` 以左缘对齐优先，并写明圆心相对中心轴的偏差随缩放增大 |
| 3 | 200px 侧栏下单个胶囊宽应为 33.2px（漏算轨道 3px 内边距），方案写 34.4px 会让新用例失败 | 已改为 33.2px（Chromium 实测 33.19–33.20px），并如实说明与现状 v8 的 33.6px 基本持平 |
| 4 | `tabGroupBackground` 期望值不能写 `rgba(...)`：Chromium 对 `color-mix` 的计算值序列化为 `color(srgb …)` | 已改为按 Chromium 实际序列化值断言（宣纸 `color(srgb 0.168627 0.145098 0.105882 / 0.06)`、玄墨 `color(srgb 0.92549 0.905882 0.882353 / 0.06)`），或用同 `color-mix` 探针元素比较 |
| 5 | 方案遗漏会被主进程改动打断的既有单测桩（`onboarding-ipc`、`profile-ipc`、`creation-tags-ipc`、`configuration-files-review`、`root-maintenance-main-review`、`window-native-theme-source`） | 已在 §2.5 逐个列出，并给出策略（纯函数模块 + 补 `setWindowButtonPosition`/`isDestroyed` 桩 + 构造函数仅 darwin 分支引用 helper） |
| 6 | `pl-4`/`gap-1` 基于 rem，界面字号 11–24 会让 16px 基准线与 88px 左缘漂移 | 已改为 `pl-[16px] pr-[8px] gap-[4px]`；`h-11`/`size-4` 保持 rem 以维持三栏 caption 行高契约；按钮位置公式纳入 `uiFontSize`；新用例矩阵增加界面字号 11/14/24 |
| 7 | 固化旧几何与旧文案的真实 Electron 验证脚本未列入改动清单（`verify-sidebar-navigation.mjs`、`verify-create-mode-626.mjs`、`verify-defer-title-627.mjs`、`verify-markdown-live-630.mjs`） | 已在 §2.5 列出并给出需要同步的断言 |

## 非阻塞建议与处置

| # | 建议 | 处置 |
| --- | --- | --- |
| 1 | `tree-scroll` 的 Tailwind `px-1.5` 与 CSS 两处来源不一致 | 已纳入 §2.1，同步改为 `px-[10px] pt-[2px] pb-[12px]` |
| 2 | 方案表格应写明「仅替换列出的声明」 | 已在 §2.1 开头写明 |
| 3 | 树区首行左缘的测试选择器要具体 | 已在 §5 写明同时断言 `.nav-group-heading` 与 depth 0 `.tree-row` |
| 4 | 测试矩阵应写明 2 主题 × 2 平台 × 3 宽度 | 已在 §5 写明（并增加界面字号维度） |
| 5 | 回滚描述可更精确 | 已在 §6 列出逐文件回滚项与测试/脚本回退 |
| 6 | 台账更新未列入方案 | 已在 §7 第 5 步列出 `requirements-traceability.json`、`migration-map.json` 与 `implementation-boundaries.md` 的更新 |
| 7 | 已核对正确的算术与契约（头部 202px、Logo 12/36/24/46、图标盒左缘 16、轨道 34、默认字号下 88px 等） | 保留，未改 |

## 审核未覆盖、留待实现阶段验证的事项

- 真实 Electron（macOS / Windows）下系统窗口按钮的可见左缘与圆心、缩放与界面字号各档位的实际对齐效果。
- `setWindowButtonPosition` 在窗口销毁、缩放切换瞬间的边界行为。
- 树区右移 4px 后 200px 侧栏长名称渐隐的实际表现。

## 复审结论

v2 已逐条处置 7 项阻塞问题与 6 项非阻塞建议；未新增超出批准范围的内容。**本记录不代表实现或验收已完成。**
