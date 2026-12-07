# 619 测试用例独立审核

审核对象：`docs/619-import-image-notice-dock-test-cases.md`（下称「用例」）。对照：方案（以 §7 为准）、方案审核、`design/import-image-indicator/02-product.md`、`src/components/desktop/ImportImageQueue.tsx`、`src/lib/desktop/import-image-queue.ts`、`src/components/ui/dialog.tsx`、`src/components/ui/tooltip.tsx`、`src/app/desktop.css`、`tests/browser/novel-import-wizard.test.ts`、`tests/browser/toast-appearance.test.ts`、`tests/unit/import-image-queue.test.ts`、`node_modules/@base-ui/react/utils/InternalBackdrop.js`。只读审核，未改源码和测试。

结论：用例覆盖了主流程，分层合理。以下问题需要先改：若干期望仍按 §7 之前的旧规则写；按钮动作和焦点规则缺用例；对话框用例按 Radix 写，而项目实际用的是 Base UI；E 用例里有几条期望无法判定。

## 必须修改

### M1 U07/U08 期望仍是旧规则
§7 规定无法清空或会顶到标题栏时「保留上一次结果，首次为 16」。U07、U08 写的是「返回 16」，只在没有上次结果时才成立。U09 只覆盖了 4 轮不清空这一种情况。
修改：U07、U08 各拆成「无上次结果 → 16」和「上次为 108 → 108」两条；用例里写明 `resolveDockBottom` 接收上次结果的参数名。

### M2 B13 的期望在 §7 下没有依据
§7 已用「控件高度 + 96px」替换了原来「高于 160px 不算障碍物」的规则，所以大编辑区不再被豁免。一个高 500 的 `contenteditable` 如果没有可滚动祖先、也不在 `.monaco-editor` 内，就会被当成障碍物，之后会顶到标题栏，于是保留上次结果或回到 16。B13 结果碰巧是 16，但不能证明「正文不避让」。
项目正文编辑器是 Monaco（`src/components/editor/MonacoMarkdownEditor.tsx`），实际由 `.monaco-editor` 规则豁免。
修改：B13 改为断言具体走哪条规则：先避让到 108，再放入大编辑区后不改变；或者删掉 B13，由 B13c 覆盖。另外请方案作者确认：不在 Monaco 内的大 `contenteditable` 应不应该避让。

### M3 B13c 没有分开验证两条豁免规则
1px 宽的 textarea 放在 `.monaco-editor` 内，「小于 4px」和「位于 Monaco 内」两条规则同时成立，任意一条失效测试都还能通过。
修改：拆成两条。一条是 Monaco 外 2×20 的控件，不避让；另一条是 `.monaco-editor` 内正常尺寸（200×40）的 textarea，不避让。

### M4 对话框用例按 Radix 写，项目实际用 Base UI
`src/components/ui/dialog.tsx` 基于 `@base-ui/react/dialog`。模态时 Base UI 插入 `InternalBackdrop`（`data-base-ui-inert`，铺满全屏），并用 `markOthers` 标记外部节点，不会给 `body` 设 `pointer-events:none`。§7 的检测条件 `[data-slot="dialog-overlay"]` 或 `body` 的 `pointer-events` 只覆盖了其中一部分。
修改：B17 和 B14b 必须用项目的 `Dialog`/`DialogContent`，分「有 `DialogOverlay`」和「无 overlay（只有 InternalBackdrop）」两种情况，断言：
- 对话框打开期间，每次轮询 `bottom` 都保持避让值（用 `page.clock` 推进 3 秒）。
- 在胶囊中心 `document.elementFromPoint` 命中的不是胶囊。用 `page.mouse.click(x,y)` 按坐标点击，而不是 locator 点击（locator 点击会因为不可操作而超时），之后仍是收起状态。
- 关闭后位置不跳变。
用例中的「Radix」改为「Base UI」。

### M5 各按钮的动作没有断言
B05 只验证了「暂停」。B06、B07、B09 只验证按钮存在。
修改：补以下断言，每个按钮触发一次 `onAct`，并检查参数：
- 「继续」→ `{action:'resume'}`
- 「使用 X 继续」→ `{action:'resume',useCurrentModel:true}`
- 「不再生成」（两类暂停卡片各一次）→ `{action:'dismiss'}`
- 「重试失败项」→ `{action:'retry'}`

在调度器接线层（B2x）至少补一条：点「暂停」后 POST body 为 `{"action":"pause"}`，返回 paused 后卡片在同一下标原位变成暂停卡片。这条同时覆盖 S5。

### M6 「状态变化不抢焦点」缺用例
设计要求浮窗「不抢焦点」（02-product 浮窗第 3 条）；方案只在用户点击时移动焦点。
修改：新增用例。焦点放在页面上另一个 input 中，依次推送 active 首次出现、kind 变化（收起 → 暂停）和完成，`document.activeElement` 始终是那个 input。另补一条：焦点在胶囊上时推送 paused，焦点落在哪里需要方案定义（胶囊变 inert 后焦点会掉到 body），用例写出期望。

### M7 完成计时只覆盖了悬停
§3.2 规定焦点在卡片内时也暂停计时，§2 规则 4 规定 `seq` 变化后计时重新开始。B08 只测了悬停。
修改：B08 用 `page.clock`（`tests/browser/planning-worldline-workspace.test.ts:126` 已有用法）补齐以下检查：
- 7.9 秒时卡片仍在，8.1 秒时已移除。
- 焦点在卡片内时不移除。
- 第 6 秒时再推送一次 finished 并让 `seq` 变化，从那时起再过 8 秒才移除。

另外，§7 M4 已决定不加关闭按钮，需要断言所有 kind 都没有 `关闭通知` 按钮（目前只有 B06 断言了暂停卡片）。

### M8 B01 的「无 sonner」断言在组件层没有意义
B 组件夹具不挂 `Toaster`，`[data-sonner-toast]` 的数量必然为 0。
修改：这条断言移到 B20。B20 挂载真实 `Toaster`（参照 `toast-appearance.test.ts` 的做法），断言推进期间 sonner 中没有导入图片通知。同时在 B22 断言 `toast.error` 位于 `data-y-position="top"`、`data-x-position="center"` 的 sonner 中，对应验收第 1 条的后半句「其他通知仍在顶部居中」。

### M9 避让用例要能区分 ResizeObserver 触发和 1 秒轮询
§7 要求输入框变高时立即重算。B12b、B14 用 1.2 秒作为上限，靠 1 秒轮询也能通过。
修改：B12b 用 `page.clock` 冻结定时器，只让输入框变高，断言在 2 帧内（`requestAnimationFrame` ×2）位置已更新。B14 保留，作为轮询兜底的用例。
B12/B12b 的模拟输入框要按 `ChatPanel.tsx:2230` 的结构搭：可编辑区 `max-height:420px; overflow-y:auto`，外框再加一行工具按钮。这样才能测到「控件自身可滚动不算可滚动祖先」这条例外。

### M10 B24 必须用假时钟，期望要写具体
连续 6 次失败的退避依次是 5、10、20、40、60、60 秒，共 195 秒，而且第 6 次失败之后要等完退避才 `break`（`ImportImageQueue.tsx:67`）。真实时间下这条用例跑不了。
修改：用 `page.clock` 推进。期望写成：
- 第 6 次请求失败后，条目在 60 秒退避期间仍在，退避结束后移除。
- 移除后没有 `toast.error`。
- 第 7 次 run 请求不会发出。

### M11 E 用例中无法判定或证明不了原始问题的几条
- E02/E03 证明原始问题（「隐藏后找不到」）还缺一步：隐藏后切换几个标签页、打开和收起内容面板，再断言胶囊仍可见，且 `elementFromPoint(胶囊中心)` 命中胶囊本身（没有被遮挡）；之后点击胶囊能展开。现在的 E02 只在原地检查数字。
- E01 的「或重启扫描后」要拆开。重启这条应单独成用例：隐藏后重启应用，扫描到的队列以展开形态出现。这对应 02-product「不跨重启记住隐藏」，目前没有任何用例覆盖。
- E04 的期望要量化：`dock.bottom = innerHeight − 输入框外框.top + 8`（±1），且浮层与输入框、发送按钮的矩形交集为 0。
- E05 的「若有」使用例无法判定。应指定一个确有底部按钮行的真实面板（先读源码确认），断言矩形交集为 0。没有这样的面板就删掉这条，在验证报告中写明。
- E08 的「与设计稿一致」不可判定。改为读取计算样式：两套主题下卡片 `background-color` 分别为 `#fcf8ee`/`#211c19`；正文对比度 ≥ 4.5；环形进度对比度 ≥ 3。截图只作人工比对证据，台账里不能据此标为自动通过。
- E06 要覆盖 S9 竞态：在一张图生成中途点暂停，断言暂停卡片在之后 10 秒内没有被切回生成中，并且服务端 GET 状态为 paused。

## 建议

- **S1 B16 写清取值和颜色格式**：断言卡片计算后的 `background-color` 非透明，且等于上面的色值（对应方案审核 M1 的要求）；描边、阴影非空；胶囊的背景、描边与卡片相同。CSS 加载方式要写明：`postcss + @tailwindcss/postcss` 处理 `globals.css + desktop.css + import-image-notices.css`（`novel-import-wizard.test.ts` 用 `loader:{'.css':'empty'}` 加手动拼 CSS，不能直接拿 globals.css 用）。主题用 next-themes 的 `paper`/`ink` 类切换。对比度函数可复用 `toast-appearance.test.ts:77`。
- **S2 B19b 的 Tooltip 是 Base UI**：`tooltip.tsx` 基于 `@base-ui/react/tooltip`，夹具需要包 `TooltipProvider`。悬停后要等延迟，按 `role="tooltip"` 或 `[data-slot=tooltip-content]` 查找元素，并断言提示不遮挡胶囊本身。
- **S3 多部作品的让位**：02-product 要求「展开或收起其中一个时其余的平移让位」，B10 只测了静态排列。建议补一条：下方作品收起后，上方卡片的 `bottom` 下降，降幅为 (原高 − 28)，间距仍为 8。
- **S4 M2 的组合场景**：方案审核 M2 要求覆盖「输入框上方是带按钮的消息列表」。B13b 只测了列表单独存在的情况。建议在 B12 布局上方加一个带按钮、可滚动的列表，滚动列表时浮层底边保持在输入框上方 8px。
- **S5 漏检小按钮**：在胶囊左下角放一个 16×16 的按钮（不在可滚动容器内），断言能被 8×4 取点探测到并触发避让。
- **S6 收起过渡中的高度**：S6 要求 `.iin-full` 固定宽度、收起时不写高度。建议在 B18 过渡期间每帧采样卡片高度，断言高度单调变化，不会先变高再变低。同时断言过渡期间卡片右边、底边不动（锚点在右下角）。
- **S7 进度变化不播报**：B03 加断言：推送新进度后 `.iin-live` 文本不变；卡片和胶囊都没有 `role=status`/`aria-live`。
- **S8 B02 的胶囊宽度**：§7 S7 规定宽度为 `max(104, 内容宽)`。`1493/1505` 的实际字宽取决于字体，写死 104 可能误报。建议断言 `width === max(104, pill.scrollWidth)`、高 28。另外补「再次隐藏又收成胶囊」（验收第 3 条后半句），可以并入 B04。
- **S9 等宽数字**：02-product 要求数字等宽，建议断言 `font-variant-numeric` 包含 `tabular-nums`（或等宽字体族）。
- **S10 B20/B21 的触发方式和用词**：要写明如何把作品加入队列（设置 `useNovelImportStore` 的 completed view），以及伪 fetch 对 `/api/novels` 返回空列表，避免 10 秒扫描干扰。B21 的「收起后点暂停之外的路径」改为「收起后下一次 run 响应返回 paused model」。
- **S11 缩放**：方案审核 S3 建议在非 100% 缩放下截图。可以在 E04 增加一次 125% 缩放的位置断言。
- **S12 文件位置**：用例写的是存储测试放在 `tests/unit/import-image-queue.test.ts`，但仓库里已有 `tests/unit/import-image-notices.test.ts`。请统一，并在台账中写实际路径。
- **S13 台账标注**：B 层全部是隔离夹具加伪接口，台账中只能记为组件/接线层通过，不能当作真实应用通过。E 层证据不得包含 DeepSeek Key 或真实数据路径之外的敏感信息。这些写进用例文档头部。

## 可忽略

- U01–U06、U10–U17 的期望具体可查，与 §2 规则 1–5 一一对应。U18 对应 S5，U09 对应 §7。
- B15 用计算后的 `transition-duration` 为 `0s` 判断减少动态效果，可行，`reducedMotion:'reduce'` 已在现有用例中使用。B18 在 headless Chrome 中过渡会正常执行，读 `transition-duration`（逗号分隔，按属性对应取值）即可。
- E02 的 30 秒推进 2 张图：节奏是每张图之后 1.5 秒加 idle，用受控本机端点（`iiq-617`，端口 19617）可以做到。E 的前置导入要真实调用 DeepSeek，耗时较长。如果只为验证浮层，也可以在 `iin-619` 副本里重启并走扫描路径，但方案要求真实导入，保持现状即可。
- 冗余：B19c 与 B06 中的读屏断言可以合并成一条「live 区常驻 + seq 变化写入」。U10 可并入 U11。B11 可以作为 B01 的参数化分支。合并与否不影响覆盖。
