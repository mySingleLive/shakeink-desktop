# 619 导入图片通知移到右下角，隐藏后收成胶囊 —— 技术方案

需求与设计：`design/import-image-indicator/01-research.md`、`02-product.md`、`index.html`（v2，用户 2026-12-07 审核通过）。

## 0. 目标与范围

- 导入图片的四类通知（生成中、作者暂停、图像模型变化暂停、完成）从 sonner 顶部居中改为应用右下角的独立浮层列。
- 「生成中」浮窗点「隐藏」后原地收成胶囊（图标 + 环形进度 + `done+skipped/total`），点胶囊展开回浮窗。
- 浮层列避让下方的可操作控件（对话输入框、面板底部按钮）。
- 其他 sonner 通知、服务端、队列节奏、通知文案不变。操作失败的报错仍用 `toast.error`（顶部居中）。

## 1. 现状

`src/components/desktop/ImportImageQueue.tsx` 的 `Scheduler.show()` 按状态调用 `toast()`，每类通知一个 toast id，`hidden: Set` 记录被隐藏的作品，`replacing` 区分「换类通知」与「用户滑走」。`ImportImageQueue` 组件本身 `return null`。

sonner 无法让同一元素从卡片过渡成胶囊，且 `<Toaster position="top-center">` 全局唯一，所以改为自绘浮层。

## 2. 数据：通知存储（新文件 `src/lib/desktop/import-image-notices.ts`）

zustand 存储，只放展示状态，不放调度状态：

```ts
type ImportImageNoticeKind='active'|'paused-user'|'paused-model'|'paused-model-current'|'finished'
type ImportImageNoticeEntry={novelId:string;title:string;status:ImportImageStatus;kind:ImportImageNoticeKind;collapsed:boolean;seq:number}
useImportImageNotices: {entries:ImportImageNoticeEntry[]}
showImportImageNotice(novelId,title,status) // 见下
collapseImportImageNotice(novelId) / expandImportImageNotice(novelId) / closeImportImageNotice(novelId) / clearImportImageNotices()
```

`showImportImageNotice` 规则（替代原 `show()` 里的 toast id 与 `hidden`/`replacing` 逻辑）：

1. `importImageNotice(title,status)` 为 `null`（`state==='none'`）→ 删除该作品条目。
2. 计算 `kind`（纯函数 `importImageNoticeKind(status)`，放在 `src/lib/desktop/import-image-queue.ts`，与原 toast id 的 kind 取值一致）。
3. 已有条目且 `kind` 相同 → 只更新 `status`/`title`，**保留 `collapsed`**（隐藏后进度继续更新）。
4. 没有条目或 `kind` 变化 → 写入新条目，`collapsed=false`，`seq` 递增（用于读屏播报与完成通知计时重置）。所以收起期间转为暂停/模型变化/完成会直接展开。
5. 只有 `kind==='active'` 的条目可以 `collapse`；其他 kind 调用无效。

`Scheduler` 改动：`show()` 改为调用 `showImportImageNotice`；删除 `kinds`、`hidden`、`replacing`；`act()` 成功后同样走 `showImportImageNotice`（暂停后 kind 变化自然展开）。`stop()` 时 `clearImportImageNotices()`，避免关闭或热重载后残留。

各类通知的按钮沿用现状，由组件按 kind 渲染（见 §3）。

## 3. 组件（新文件 `src/components/desktop/ImportImageNotices.tsx` + `import-image-notices.css`）

`ImportImageQueue` 改为 `return <ImportImageNotices onAct={...}/>`，按钮动作通过 props 回到 Scheduler 的 `act()`（组件内用 ref 保存 scheduler）。

### 3.1 结构

```
<div class="iin-dock" style="bottom:{bottom}px" aria-label="后台导入图片">   // position:fixed; right:16px; z-index:40（低于 Radix 对话框 z-50）
  <div class="iin-live" aria-live="polite">{最近一次 seq 变化的标题}</div>   // 视觉隐藏
  {entries.map(e => <NoticeCard/>)}                                       // column-reverse：第一个在最下面
</div>
```

`NoticeCard`：外层 `.iin-card`（显式 `width`/`height` 过渡），内含 `.iin-full`（标题、说明、按钮）与 `.iin-pill`（`<button>`，图标 + 环形 SVG + 数字）。收起态 `.iin-full` 设 `inert`，展开态 `.iin-pill` 设 `inert` 与 `tabIndex=-1`。

- 展开高度：`ResizeObserver` 观察 `.iin-full`，把 `offsetHeight` 写入卡片 `height`；宽度 `min(400px, 100vw - 32px)`。
- 收起：宽 104px、高 28px、圆角 14px；过渡 `width/height/border-radius 240ms`，内容淡入淡出 140ms。`prefers-reduced-motion: reduce` 下全部 `transition:none`。
- 焦点：在 `.iin-full` 内点「隐藏」后焦点移到胶囊；点胶囊展开后焦点移到「隐藏」（展开态挂载后 `requestAnimationFrame` 再 focus，`preventScroll`）。
- 胶囊 `aria-label`/`title`：`正在后台生成《书名》的导入图片 d / t，点击展开`（纯函数 `importImagePillLabel`）。
- 读屏：卡片不设 `role=status`，进度变化不播报；`seq` 变化时把标题写入 `.iin-live`。
- 颜色：复用 `desktop.css` 的 `--desktop-toast-surface/-text/-description/-border/-shadow/-button/-button-border/-button-hover/-info`，宣纸、玄墨自动跟随；环形进度用 `--primary`，底轨 `color-mix(--primary 20%, transparent)`。

### 3.2 各 kind 的内容

| kind | 文案 | 按钮 |
|---|---|---|
| active | `importImageNotice` 原文 | 隐藏（收起）、暂停 |
| paused-user | 原文 | 不再生成、继续 |
| paused-model(-current) | 原文 | 不再生成、（有当前模型时）使用 X 继续 |
| finished | 原文 | 有失败时：重试失败项；8 秒后自动关闭，无失败时与原 `duration:8000` 一致；有失败时常驻 |

sonner 原来允许滑动关闭任意通知，自绘后没有滑动。为不让暂停/完成卡片常驻挡住内容，非 active 卡片右上角加一个 20px「关闭」图标按钮（`aria-label="关闭通知"`），只把卡片从列表移除，不改队列状态；之后状态再变化或重启时会再出现，与原先滑走后的行为一致。完成通知计时在指针悬停或焦点在卡片内时暂停（与 sonner 一致）。

### 3.3 避让（纯函数 + 组件内探测）

纯函数 `resolveDockBottom({viewportHeight, dockWidth, dockHeight, margin=16, gap=8, minTop=60, probe})`，`probe(rect)` 返回该矩形下方障碍物的矩形列表：

1. `bottom=margin`。
2. 最多 4 轮：取 `rect={right:margin, bottom, width:dockWidth, height:dockHeight}`，`obstacles=probe(rect)`；为空则返回 `bottom`；否则 `bottom=viewportHeight - min(obstacle.top) + gap`。
3. 若 `viewportHeight - bottom - dockHeight < minTop`（会顶到标题栏）或 4 轮仍未清空，返回 `margin`（宁可盖住也不跳到窗口外）。

组件内 `probe`：在矩形内取 5×3 个点调用 `document.elementsFromPoint`，跳过浮层自身的元素；对每个命中元素找最近的可操作祖先（`button, a[href], input, textarea, select, [contenteditable="true"], [role="button"], [role="textbox"]`），再从它向上取**高度不超过 160px 的最外层祖先**作为障碍物（对话输入框会取到整个输入框外框，面板底部按钮取到按钮行）。高于 160px 的可编辑区（正文编辑器）不算障碍物，正文可以滚开。

触发：挂载、`resize`、浮层尺寸变化（`ResizeObserver`）、以及有条目时每 1 秒一次（布局切换、面板展开都能在 1 秒内跟上；无条目时不轮询）。`bottom` 变化有 200ms 过渡。

## 4. 不变的部分

- `importImageNotice` 文案函数、`nextImportImageDelay`、`createRefreshThrottle`、服务端路由与队列。
- 启动扫描、`act()` 请求与错误处理（`toast.error`）。
- `NovelImportDialog` 完成页的「生成进度显示在通知中，可暂停」文案仍正确。

## 5. 改动文件

| 文件 | 改动 |
|---|---|
| `src/lib/desktop/import-image-queue.ts` | 新增 `importImageNoticeKind`、`importImagePillLabel`、`importImageProgress`、`resolveDockBottom`、尺寸常量 |
| `src/lib/desktop/import-image-notices.ts`（新） | 通知存储 |
| `src/components/desktop/ImportImageNotices.tsx`（新）、`import-image-notices.css`（新） | 浮层列、卡片、胶囊、避让 |
| `src/components/desktop/ImportImageQueue.tsx` | `show()` 改写存储，删除 sonner 调用（`toast.error` 保留），渲染浮层 |
| `tests/unit/import-image-queue.test.ts` | 纯函数与存储规则 |
| `tests/browser/import-image-notices.test.ts`（新）+ `tests/helpers/import-image-notices-ui-fixture.tsx`（新） | 组件行为 |
| `docs/requirements-traceability.json` | 新增 IIN-619 条目（文本插入） |

不改 Web 复用组件（ChatPanel、ContentTabs、面板）。

## 6. 验证计划

- 单元：kind、标签、进度、`resolveDockBottom` 各分支、存储规则 1–5。
- 浏览器（真实组件 + 真实 `desktop.css` 与 tokens）：位置、收起/展开尺寸与焦点、进度更新保持收起、kind 变化展开、关闭按钮、完成计时、避让模拟输入框、大编辑区不避让、减少动态效果、两套主题对比度、对话框打开时在遮罩之下。
- 真实应用（Electron + 隔离根 `iiq-617` 副本 + 受控本机图像端点，真实文本模型导入）：保存后右下角出现浮窗；隐藏成胶囊且数字推进；点击展开；收起内容面板时浮层位于输入框上方；暂停后展开为暂停卡片；截图与 DOM 位置记录进 `docs/619-import-image-notice-dock-evidence/`。
- 全量用例与基线对比。

## 7. 审核后修订（2026-12-07，依据 `619-import-image-notice-dock-plan-review.md`）

- **M1 颜色**：`--desktop-toast-*` 只定义在 sonner 根上。在 `src/app/desktop.css` 现有两条规则的选择器上并列加入 `:root:not(.ink) .iin-dock` 与 `.ink .iin-dock`，值不复制，宣纸/玄墨跟随 next-themes 的 `paper`/`ink` 类。
- **M2/M3/S1/S2 避让探测改写**（替代 §3.3 的探测部分；`resolveDockBottom` 的轮次逻辑保留）：
  - 在浮层矩形（外扩 4px）内取 8×4 个点 `elementsFromPoint`，跳过浮层自身。
  - 命中元素向上找可操作控件（同原选择器）。跳过：宽或高小于 4px 的控件；位于 `.monaco-editor` 内的；**有可滚动祖先**（`overflow-y` 为 auto/scroll 且 `scrollHeight > clientHeight + 1`，控件自身不算）的——消息列表、面板列表、正文预览里的链接和按钮随内容滚动，不触发避让。
  - 障碍物矩形：从控件向上取最外层「高度不超过控件高度 + 96px」的祖先（对话输入框可编辑区最高 420px，外框 = 可编辑区 + 工具行，不会因多行输入失效）。
  - 无法清空（4 轮仍有障碍或会顶到标题栏）时**保留上一次结果**，首次则为 16。
  - 命中模态遮罩（`[data-slot="dialog-overlay"]` 或 `body` 的 `pointer-events` 为 none）时本轮不更新，保持原位置。
  - 额外对上次找到的障碍物挂 `ResizeObserver`，输入框变高时立即重算；1 秒轮询保留为兜底。
- **M4 关闭按钮**：设计稿未包含，**不加**。暂停、完成（有失败）卡片保持常驻，直到作者点卡片上的按钮或状态变化；在验证报告中列为待用户决定的问题。
- **S4**：调度循环因连续 6 次失败退出时删除该作品条目，避免过期进度常驻；重启扫描会重新显示。
- **S5**：kind 变化时原位替换条目（数组下标不变），卡片不在列中跳动。
- **S6**：`.iin-full` 固定为卡片展开宽度，`ResizeObserver` 只在展开态写高度。
- **S7**：胶囊宽度 = `max(104, 内容实测宽度)`，四位以上总数不截断；悬停提示用 `src/components/ui/tooltip.tsx`，同时保留 `aria-label`。
- **S8**：浮层容器与读屏区常驻挂载（无条目时为空），首次通知也能播报。
- **S9**（暂停与进行中的 run 请求竞态）：服务端 run 的读-改-写会保留期间写入的暂停（`import-image-queue.ts:19`），返回的状态即为暂停；与改动前行为相同，不额外处理，用 IIN-E06 实测。

## 8. 用户追加：浮窗「取消」（2026-12-07）

- 服务端不改：`dismiss` 已删除整个清单并中止在途请求（`desktop/service/import-image-queue.ts:116`），返回 `state:'none'`，存储据此删除条目。
- `ImportImageNotices.tsx` 按钮表：active `[取消,隐藏,暂停]`；paused-user `[取消,继续]`；paused-model-current `[取消,使用 X 继续]`；paused-model `[取消]`；finished 且 failed>0 `[取消,重试失败项]`；finished 且无失败不变（无按钮）。「不再生成」改名为「取消」。主按钮仍为最后一个，焦点规则不变。
- 调度器：`act` 对 dismiss 不重新入队（现状如此）；`run` 循环下一次请求返回 idle/none 后退出。
- 测试：B01/B05/B06/B07 更新按钮表与负载；E2E 新增 IIN-E10（生成中点取消 → 卡片消失、状态 none、10 秒内端点无新请求、已生成图片数不变、重启后不再出现）。

## 9. 用户追加：右上角向下箭头代替「隐藏」（2026-12-07）

- `NoticeCard` 在 `.iin-full` 内放 `.iin-collapse`（lucide `ChevronDown`，`aria-label="隐藏"`），绝对定位右上角；`.iin-title` 右侧留 28px。按钮表去掉「隐藏」。
- 存储 `setCollapsed` 去掉只允许 active 的限制；kind 变化仍原位展开（§2 规则 4 不变）。
- 胶囊对所有 kind 常驻（宽度测量不再依赖 kind，代码审核 M1 的问题随之消失）；`Ring` 按 kind 显示图片/暂停/对勾；`importImagePillLabel` 按状态给出文本。
- 焦点：展开后落在向下箭头；kind 变化时若焦点在卡片内，转到最后一个文字按钮，没有时转到箭头。
- 测试：U02/U13–U15 更新；B01 断言箭头位置与不压标题；新增 B26（每种状态都可收起、胶囊图标与标签、展开后焦点）；E2E 新增 IIN-E11（暂停卡片收起再展开）并更新 L01。
