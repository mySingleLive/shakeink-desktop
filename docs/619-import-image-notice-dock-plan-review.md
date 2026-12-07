# 619 技术方案独立审核

审核对象：`docs/619-import-image-notice-dock-plan.md`（下称「方案」）。对照：`design/import-image-indicator/02-product.md`、`index.html`（v2）、`src/components/desktop/ImportImageQueue.tsx`、`src/lib/desktop/import-image-queue.ts`、`src/components/ui/sonner.tsx`、`src/app/desktop.css`、`src/app/providers.tsx`、`src/components/desktop/DesktopApp.tsx`、`src/components/layout/ChatPanel.tsx`、`src/components/ui/dialog.tsx`。只读审核，未改源码。

结论：方向正确，存储规则与 Scheduler 调用方式基本吻合。有 4 项必须修改，主要集中在颜色变量作用域、避让算法和未经批准的关闭按钮。

## 必须修改

### M1 颜色变量在 sonner 之外取不到
方案 §3.1 要求复用 `--desktop-toast-surface` 等变量。这些变量只定义在 `.desktop-toaster[data-sonner-toaster][data-sonner-theme="light|dark"]` 上（`src/app/desktop.css:26-44`），即 sonner 根元素内部。新的 `.iin-dock` 不在该元素下，所有 `var(--desktop-toast-*)` 都会解析为空：背景透明、无描边、无阴影。
修改：把这组变量提到可共享的选择器上，按 next-themes 的类名分主题（`providers.tsx:21-23` 用 `attribute="class"`，主题为 `paper`/`ink`），例如 `.paper .iin-dock` / `.ink .iin-dock`，或抽成两个选择器同时匹配 sonner 和浮层。sonner 现有选择器保持不变。浏览器用例需断言卡片计算后的 `background-color` 非透明。

### M2 避让把聊天记录、正文里的按钮和链接当成障碍物
§3.3 中，命中点只要落在任意 `button`/`a[href]` 上，就向上取不超过 160px 的最外层祖先作为障碍物。聊天消息列表、业务面板列表和 Markdown 预览里有大量小按钮和链接，例如消息操作、`<details><summary>`（`ChatPanel.tsx:781`）和正文链接。由此产生两个问题：
- 用户滚动这些内容时，浮层会跟着上下跳动。设计要求「下方只是可滚动的正文文字时不移动」（`02-product.md:46`）。
- 浮层被逐级推高，4 轮仍有障碍时 §3.3 第 3 步回到 `margin`=16px，正好压住输入框，与验收第 4 条（`02-product.md:63`）相反。
修改：
1. 只把不随滚动移动的控件算作障碍物。祖先链上遇到可滚动容器（`overflow-y: auto|scroll` 且 `scrollHeight > clientHeight`）时，命中点不算。输入框本身的 `max-h-[420px] overflow-y-auto`（`ChatPanel.tsx:2230`）要单独处理，见 M3。
2. 不能收敛或会顶到标题栏时，不回到 16px，改为保留第一轮算出的高度，或保留上一次的有效值。用例要覆盖「输入框上方是带按钮的消息列表」。

### M3 输入框长高后超过 160px，浮层会落下压住它
输入框可编辑区 `min-h-[52px] max-h-[420px]`（`ChatPanel.tsx:2230-2231`）。作者输入多行后，外框连同工具栏超过 160px，按 §3.3 规则不再算障碍物，下一秒轮询就把浮层放回 16px，盖住输入框和发送按钮。
修改：160px 规则不能只按高度判断。可选做法：
- 对 `textarea`/`contenteditable` 只取它自身与同一行发送/工具按钮的并集。
- 只豁免面积接近整个面板的编辑区（例如高度大于视口 50%，或占满所在面板）。
用例需覆盖「输入框 52px → 300px」。

### M4 非生成中卡片的「×」关闭按钮未经批准
设计 v2 的 D 图（`index.html` 状态对照 D 段）和 `02-product.md:12,18` 都写明暂停、模型变化、完成通知「文案与按钮沿用现有的」，没有关闭按钮。AGENTS.md 要求界面按批准设计实现，新增可见控件属于设计变更。
确实存在一个需求缺口：sonner 的滑动关闭没了，常驻的暂停卡片和带失败项的完成卡片（`ImportImageQueue.tsx:38-40`，`duration: Infinity`）会一直占住右下角。处理方式二选一：
- 把「×」作为设计差异写进方案，请用户确认后再实现。
- 不加「×」，接受这些卡片常驻。它们本来就要求作者做出选择（继续/不再生成/重试）。
在用户确认前，不得直接实现。

## 建议

### S1 弹出对话框时探测会失效，浮层会下沉
Radix 模态框打开后，`body` 设为 `pointer-events: none`，遮罩 `fixed inset-0 z-50`（`dialog.tsx:35`）。`elementsFromPoint` 跳过 `pointer-events: none` 的元素，只会命中遮罩，所以探测结果为「无障碍物」，浮层在遮罩下移到 16px，关闭对话框后最多再等 1 秒才弹回。`[data-content-drawer-paused]`（`desktop.css:518`）同理。
建议：探测到 `body` 的 `pointer-events` 为 `none`，或命中最上层元素为遮罩时，保留上一次的 `bottom`。还可以改成下面 S2 的矩形求交，不依赖命中测试。

### S2 更简单的探测：矩形求交代替 5×3 取点
胶囊只有 104×28，5×3 网格的横向间距约 26px，可能漏掉小按钮。建议改为：在浮层列右下区域内，对可操作元素 `querySelectorAll` 并用 `getBoundingClientRect` 求交，再套用 M2 的滚动容器排除和 M3 的编辑区规则。这样既不受 `pointer-events` 影响，也不会漏点，纯函数部分（`resolveDockBottom`）不变。

### S3 轮询与跟随
1 秒轮询可以接受（有条目时才轮询，开销很小）。但面板收起或输入框长高时，会有最长 1 秒的遮挡。建议对上一次找到的障碍物元素也挂 `ResizeObserver`，变化时立即重算，轮询只作兜底。缩放（`--desktop-caption-zoom`，`DesktopApp.tsx:185`）属于 webContents 缩放，`getBoundingClientRect`、`elementsFromPoint` 与 CSS px 同一坐标系，无需特殊处理，但真实应用验证时应在非 100% 缩放下各截一张图。

### S4 生成中的卡片无法移除
§3.2 只给非生成中卡片加关闭按钮，生成中卡片最多收成胶囊。原来生成中的 toast 可以滑走（`ImportImageQueue.tsx:37` `onDismiss`）。如果作品已被删除，或 Scheduler 连续错误 6 次后退出（`ImportImageQueue.tsx:67`），卡片或胶囊会带着旧进度一直留在右下角，直到重启。
建议：请求返回 404（作品不存在）时调用 `closeImportImageNotice`；连续错误退出时也移除，或标记为过期。

### S5 kind 变化时条目的位置
§2 规则 4 只说「写入新条目」，没说是原位替换还是追加。如果追加到末尾，多部作品时暂停卡片会跳到列的另一端。设计要求「在同一位置」展开（`index.html` D 段说明）。建议明确为按 `novelId` 原位替换，只更新 `seq`。

### S6 收起过渡中的高度抖动
卡片宽度从 400 过渡到 104 时，如果 `.iin-full` 跟随卡片宽度，文字会重排，`ResizeObserver` 会在过渡中途改写高度。设计里 `.full` 固定 `width:400px`、卡片 `overflow:hidden`（`index.html:66-67`）。建议 `.iin-full` 固定为展开宽度，收起时不测量。

### S7 胶囊宽度和悬停提示
- 胶囊固定 104px。总数达到四位以上（如 `12345/12345`）会溢出。建议 `min-width:104px`，宽度随内容增长。
- 设计 A 图的悬停提示是深色气泡（`index.html:83,138`），方案用原生 `title`，外观不同。项目已有 `TooltipProvider`（`providers.tsx:28`），建议用现有 Tooltip 组件，`aria-label` 保留。

### S8 读屏播报区域要常驻
`.iin-live` 放在 `.iin-dock` 内。如果没有条目时整个浮层不渲染，第一次出现的通知就不会被播报，因为 live 区域必须先于内容存在。建议浮层容器和 live 区域始终挂载，只是没有条目时不占位置。

### S9 暂停与运行请求的竞态
`act({action:"pause"})` 与 `run` 循环中正在进行的请求可能交错。如果 run 请求晚于暂停返回，并带回 `active` 状态，`show()` 会把暂停卡片又切回生成中卡片。原实现也有这个问题，但现在 kind 一变化就展开，这个问题更容易被看到。建议存储里记录状态序号或时间戳，丢弃比当前更旧的状态；或者至少在测试计划里记录为已知问题。

## 可忽略

- z-index 40：低于 Radix 遮罩和弹层的 z-50（`dialog.tsx:35,57`），也低于标签拖拽预览的 z-60（`desktop.css:247`），符合设计「在对话框遮罩之下」。sonner 的 `toast.error` 仍在顶部居中，两者互不重叠。
- 焦点：只在用户点击时移动焦点，状态变化不抢焦点，符合设计。模态框打开时 Radix 会对外部内容设 `aria-hidden` 并困住焦点，无需额外处理。
- `inert` 和 `tabIndex=-1` 一起用略显多余（`inert` 已能阻止聚焦），保留无害。
- 「减少动态效果」：`transition:none` 覆盖卡片、内容和 `bottom` 过渡，与设计（`index.html:80`）一致。
- 拖拽区：`desktop.css:181` 已对 `button` 设 `no-drag`，浮层在窗口底部，不与标题栏拖拽区重叠。
- 存储规则与现有调用方式：run 循环中的 `show()` 每张图调用一次，kind 不变时保留 `collapsed`，正确。`act()` 后 kind 变化时展开，正确。启动扫描只对非生成中状态调用 `show()`，正确。`state==='none'` 时删除条目，正确。`stop()` 时 `clear`，与 `DesktopApp.tsx:206` 中 `!closing` 卸载的时机一致。
- 未改 Web 复用组件（ChatPanel 等），只从外部读取 DOM，符合 AGENTS.md。
