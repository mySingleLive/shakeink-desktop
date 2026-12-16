# 左上角左边界对齐与图标规格统一 · 验证记录（646）

## 1 已执行的自动化验证

| 项 | 命令 | 结果 |
| --- | --- | --- |
| 类型检查 | `npx tsc --noEmit` | 通过 |
| 主进程按钮位置纯函数 + 接线守卫 | `node --import tsx --test tests/unit/traffic-light-position.test.ts tests/unit/sidebar-header-main-wiring.test.ts` | 5 / 5 通过 |
| 受影响主进程 IPC 单测 | `onboarding-ipc` / `profile-ipc` / `creation-tags-ipc` | 通过 |
| 新增浏览器用例（2 主题 × 2 平台 × 3 侧栏宽 × 3 界面字号） | `node --import tsx --test tests/browser/sidebar-header-alignment.test.ts` | 39 / 39 通过 |
| 三栏 caption 契约回归 | `node --import tsx --test tests/browser/caption-alignment.test.ts` | 通过 |
| 既有侧栏导航用例 | `node --import tsx --test tests/browser/sidebar-navigation.test.ts` | 21 / 22 通过（SN-01 为既有失败，见 §3） |

新增用例覆盖 HA-03…HA-14、HA-16…HA-18、HA-20：窗控行左内边距 16px（界面字号 11/14/24 下恒定）、macOS 占位 68px 与后退按钮盒左缘 88、Windows 无占位与左缘 16、Logo 24px / 左缘 12 / 中心 24、新建对话图标左缘 16 / 中心 24 / 线宽 2、Tabs 轨道左缘 10 / 高 34 / 上下 margin 20px / 底板 6% 前景色 / 200px 下胶囊 33.2px 且不横滚、树区首行内容左缘 16、头部总高（win32 202px；darwin 随字号 192.57 / 202 / 233.43）、入口名称「新建对话」与动作、Tabs 语义与键盘。

## 2 未执行 / 待执行

- **真实 Electron 验证（macOS，本机）已部分完成**：
  - 构建：`build:ui` 成功；`build:desktop` 在 Node v20.20.2 报 `ERR_UNKNOWN_FILE_EXTENSION`，改用 `node --import tsx scripts/build-desktop.mjs` 成功。
  - 启动：`npx electron .` 成功（Electron pid 11684，窗口「玄印写作」1440×940）。
  - 窗口截图 + 4× 放大核对（截图 1366×892，窗口 1440 DIP，比例 0.9486）：交通灯可见左缘约 16 DIP、上缘约 15–16 DIP（圆心约 22）；Logo 墨迹左缘约 13 DIP（盒 12）；「新建对话」图标左缘约 16 DIP；Tabs 轨道左缘约 10 DIP、选中「作品」为轨道内圆角胶囊；入口名称为「新建对话」；无障碍树暴露 `后退`/`前进`/`展开或收起左侧导航栏`/`新建对话`/`导航分类`（5 个 tab）。
  - 局限：截图以图片形式返回，无法做逐像素测量，上述数值为目视换算（±2px）；放大捕获时 macOS 屏幕共享指示条遮挡了交通灯区域，交通灯位置取自整窗截图。缩放（zoom 1.5）与界面字号（24）两档未在真机切换验证；Windows 真机与 4 个 verify 脚本未运行。
- **真实 Electron（Windows）与缩放/字号档位未完成（环境阻塞）**：
  - `npm run build` 的 `build:ui` 成功；`build:desktop` 在本机 Node v20.20.2 报 `ERR_UNKNOWN_FILE_EXTENSION`（ESM 无法直接加载 `.ts`），改用 `node --import tsx scripts/build-desktop.mjs` 后构建成功。
  - 用 `scripts/verify-sidebar-header-646.mjs`（playwright `_electron`）启动真实应用失败：进程启动后即退出（`process did exit: exitCode=0`、`kill EPERM`），未能读取 `getWindowButtonPosition()`，也未产出截图。
  - 因此 HA-01 / HA-02（系统窗口按钮可见左缘与圆心，zoom 1 / 1.5 × 界面字号 14 / 24 四组）、HA-21（4 个真机脚本）与缩放/字号切换后的实际对齐效果**均未验证**。需在 Node ≥ 22.18 且可正常启动应用的环境中重跑。
- 全量 `npm test` 未完整跑完（本机 600s 超时；其中配置/维护类用例因 Node 20 缺少 `Promise.withResolvers` 无法通过，见 §3）。
- 台账同步：`docs/requirements-traceability.json`（旧 v8 条目 `conversationEntry.label`）、`docs/migration-map.json`。

## 3 已知既有失败（与本次改动无关）

| 失败 | 原因 |
| --- | --- |
| `sidebar-navigation.test.ts` SN-01 | 依赖「创建作品」按钮；当前实现只有 1 个创建入口（改动前即如此） |
| `root-maintenance-main-review.test.ts` M71-10 | `createLoadRecovery is not defined`（既有注入缺失） |
| 配置/维护类单测 11 项 | `Promise.withResolvers is not a function`（本机 Node v20.20.2 缺该 API，需 Node 22+） |

## 4 结论

自动化验证通过；**真实目标系统验证尚未执行，因此本任务不声明验收完成。**
