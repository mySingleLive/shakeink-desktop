# 验证：世界线空数据崩溃修复

日期：2026-12-14。范围：`docs/639-worldline-empty-freeze-plan.md` 的实现与验收。

## 一、环境

- macOS 27.0.0 arm64；真实应用运行时 Electron 44.6.0 / Node 24.21.0 / Chromium 152（取自 `report.json`）。
- 仓库 `/Users/dt_flys/Projects/shakeink-desktop`，基线提交 `7f7ee60` + 本轮未提交改动。
- 本机 node 不在 PATH：`export PATH="$HOME/.nvm/versions/node/v24.18.0/bin:$PATH"`。
- 验证期间本机同时有另一个会话在跑测试（load 8–45），时序与性能类用例受负载影响。

## 二、自动化

| 命令 | 结果 |
| --- | --- |
| `npm run typecheck` | exit 0 |
| 新增用例 18 项（CAL-01、WIRE-01、WE-01…WE-08、EB-01…EB-05、CT-01、CT-02） | 18/18 通过 |
| `node --import tsx --test tests/browser/content-tabs*.test.ts` | 29/29 通过 |
| `node --import tsx --test tests/browser/planning-worldline-*.test.ts` | 377 项：374 通过、3 失败 |
| `npm test`（全量 unit + integration） | 5939 项：5882 通过、57 失败 |

### 世界线浏览器回归的 3 个失败

| 用例 | 性质 | 归因 |
| --- | --- | --- |
| CP-07（30 次滚轮的长任务数） | 性能断言 | 在**未改动的 HEAD 副本**与工作树上单独跑**都失败** → 既有失败 |
| ZB-20（p95 < 20ms） | 性能断言 | 高负载下失败，单独复跑通过 → 负载抖动 |
| WU-40b（120ms 防抖） | 时序断言 | 高负载下失败；单独复跑通过，且在 HEAD 副本上通过 → 负载抖动（仓库文档已记录为基线抖动） |

### 全量 57 个失败的归因

- 全部位于与本轮改动无关的模块：窗口/根目录/迁移维护（RW33、RL100、SR-U、W71、M71、WCO、RPM-12、ROOT11-07）、LOTM 导入审计、场景与小说导入、依赖裁剪（OPT-P）、角色并发（CP-13a）、EC-budget、work-lease-main-review。
- **其中 WU-87（`markdown-live-manifest`）由本轮改动引发**：`docs/reuse-manifest.json` 记录 `PlanningWorkspace.tsx` 与 `planning.module.css` 的当前 sha256，改文件后必须同步。已同步并复跑通过（该文件与 chapter-reader 共 20/20）。
- 其余失败在「未改动源码 + 改动前构建产物」的 HEAD 副本上同样出现（该副本缺少未跟踪产物，失败更多：115 项中 63 失败）。
- 工作树一侧的同批文件对照因进程停滞（0% CPU）被取消，**未能给出逐条 A/B**。
- 静态核查：17 个失败文件中只有 `markdown-live-manifest` 与 `lotm-local-import-audit` 引用本轮改动模块；后者只用到 `validatePlanning`，而新旧代码的默认日历解析结果实测**完全一致**（`{"kind":"fixed","epoch":"故事开始","hoursPerDay":24,"daysPerMonth":30,"monthsPerYear":12,"eras":[]}`）。
- 结论：除 WU-87（已修）外未发现由本轮改动引发的失败；全量 suite 在本机高负载下没有拿到干净基线。

## 三、真实应用（Electron）

- 前置：按用户批准终止运行中的实例（SIGTERM），`npm run build`（exit 0）。
- 脚本：`scripts/seed-worldline-empty-639.ts`（隔离根 + 零世界线作品）+ `scripts/verify-worldline-empty-639.mjs`。
- 条件：全新临时数据根、0 个模型、渲染进程离线、协议 `shakeink://app/`；仅合成数据，不触碰真实作品。
- 检查 1：零世界线作品打开世界线 → 空态卡（标题「还没有世界线」、说明、创建按钮），无工具栏与视图容器。
- 检查 2：点击创建 → 世界线设置对话框 → 填名称确认 → 工具栏出现、`worlds.length === 1`。
- 页面错误：0。
- 创建按钮实测：背景 `rgb(176, 53, 36)`、文字 `rgb(250, 243, 227)`。**首次验证时该按钮为米色底 + 米色字、标签不可见**——`.workspace button`（特指度 0,1,1）覆盖了按钮的 `bg-primary`；已新增 `.workspace .emptyAction` 修正并重新构建复验。
- 证据：`docs/639-worldline-empty-freeze-evidence/isolated-01/`（`report.json`、`empty-state.png`、`empty-state-card.png`、`after-create.png`）。

## 四、未验证 / 已知边界

- **真实作品「未命名作品 6」只读打开验证未执行**：为避免触碰真实数据，且另一会话正在使用该仓库。
- 运行中的实例以 **SIGTERM** 终止，而非应用自身的关闭流程：下次启动可能走作品目录租约恢复；若该实例有未保存草稿，可能丢失。
- Windows、安装包、系统输入法、实体鼠标：未执行。
- 关闭链路加固与时间锚点成环的显式修复：本轮不修；后者仅由面板边界兜住（代码审查探针实测：React 19 生产构建下 effect 内抛错被最近的 class 边界接住，`pageerror` 为空）。
- `ContentTabs` 中的 `StoryActivityBanner` / `StorySources` / `StoryLivePreview` 不在面板边界内（后续项）。
- 顶层兜底的接线由静态断言（WIRE-01）证明，真机未触发该路径。
