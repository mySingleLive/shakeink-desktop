# 619 导入图片通知右下角浮层 —— 代码审核

审核范围：`src/components/desktop/ImportImageNotices.tsx`、`import-image-notices.css`、`src/lib/desktop/import-image-notices.ts`、`src/lib/desktop/import-image-queue.ts`（docs/619 段）、`src/components/desktop/ImportImageQueue.tsx`（与改动前副本对比）、`src/app/desktop.css` 两条主题选择器、619 的单元/浏览器用例与夹具。依据方案 §7、`design/import-image-indicator/02-product.md`、测试用例文档。

验证：`node --import tsx --test tests/unit/import-image-notices.test.ts tests/browser/import-image-notices.test.ts` 共 25 项全部通过。下述两个缺陷另用临时 Playwright 脚本（`/tmp/iin-review/`，复用同一夹具与真实 CSS，未写入仓库）复现。

## 必须修改

### M1 暂停后再继续，胶囊宽度不再跟随数字，数字被裁掉
`ImportImageNotices.tsx:98-106`、`:126-128`

测量胶囊宽度的 `useLayoutEffect` 依赖为 `[]`，只在卡片挂载时 `observe(pillText.current)` 一次。胶囊只在 `kind==="active"` 时渲染（`:126`），所以「生成中 → 暂停 → 继续」时旧的 `<span>` 被卸载，新的 `<span>` 不在 ResizeObserver 里。之后只有 `.iin-full` 尺寸变化或窗口 resize 才会顺带重新测量。若卡片首次出现时已是暂停（启动扫描 `scan()` 显示的暂停卡片），胶囊文字从未被观察过。

复现：总数 12345，`5/12345` 时暂停再继续，收起，再把进度更新为 `12345/12345`。卡片宽仍为 104，文字右边缘 1267.2 超出卡片右边缘 1264，被 `overflow:hidden` 裁掉。未经暂停的同一流程，宽度正确变为 118。

这是 E06「暂停 → 继续」的常见路径，B19 只覆盖了首次挂载。修法：胶囊用 callback ref 观察和解除观察，或把 effect 依赖设为 `kind==="active"`；再补一条「暂停 → 继续 → 位数增加」的浏览器用例。

## 建议

### S1 最新通知被移除后，读屏会重新播报更早的旧通知
`ImportImageNotices.tsx:53`

`live` 取当前 `seq` 最大的条目的 `announcement`。最新条目被移除（完成通知 8 秒后关闭、`state:'none'`、连续失败后删除）后，`live` 回落到较早条目当时的文字，`aria-live` 区内容一变就会再播一次。复现：a 生成中，b 完成后被移除，`.iin-live` 从「《诡秘b》导入图片已生成 5 张」变回「正在后台生成《诡秘a》的导入图片 5 / 1505」。建议在 store 里单独保存「最后一次播报文本」，只在 `seq` 增加时更新，移除条目时不回退。

### S2 应用内自绘的 `aria-modal` 抽屉也会让浮层变为 inert 并停止避让
`ImportImageNotices.tsx:45`

`modalOpen` 匹配任意 `[role="dialog"][aria-modal="true"]`。`PlanningWorkspace.tsx:3104-3106`、`:3154`、`:3181` 的世界线事件/时期详情抽屉都带这两个属性。抽屉打开期间，浮层的「暂停 / 继续」点不了，位置也冻结，有可能停在输入框上方的旧位置。如果这些抽屉在产品上算模态，可以保持现状，但需要在验证报告里写明。如果不算模态，建议只认 `[data-slot="dialog-overlay"]`、`[role="alertdialog"]` 和 `body` 的 `pointer-events:none`。

### S3 展开卡片的内容被边框多裁掉 2px
`ImportImageNotices.tsx:100`、`:120`、`:122`；`import-image-notices.css:4`

`.iin-card` 是 `box-sizing:border-box`，有 1px 边框，但它的 `width/height` 直接取 `.iin-full` 的宽度和 `offsetHeight`，没有加 2。结果内容区比 `.iin-full` 小 2px，右侧和底部各被 `overflow:hidden` 裁掉约 2px。实测右侧可见内边距为 14，左侧为 16。胶囊宽度公式里已经算了边框（`+42`），展开态应该同样处理：高度用 `offsetHeight+2`，或者让 `.iin-full` 宽度为 `cardWidth-2`。

### S4 B13 的夹具与用例描述不一致，那条用例不能证明它声称的规则
`tests/helpers/import-image-notices-ui-fixture.tsx:33`；`tests/browser/import-image-notices.test.ts:134-138`

用例文档写的是「底部放一个高 500 的 contenteditable 编辑区，不避让」。夹具却把编辑区放进了 `overflowY:auto` 的滚动容器，并设 `minHeight:1500`，所以它是靠「有可滚动祖先」规则跳过的。按 §7 的实现，不在滚动容器里、高度 300 到 600 的可编辑区会被当成障碍物，浮层会被抬起。建议二选一：把夹具改回用例描述的场景并接受新结论，或者修改用例文档，明确大编辑区只在滚动容器内才不避让。

### S5 用例缺口
- 没有覆盖「暂停 → 继续」后的胶囊宽度（见 M1）。
- 没有覆盖移除条目后读屏区的文本（见 S1）。
- 夹具的输入框直接 `position:fixed`，ResizeObserver 路径只测到 300px 高。没有测输入框可编辑区达到 420px 时，第一轮只抬到工具行、第二轮才抬到外框之上的多轮情况（`resolveDockBottom` 的 `rounds:4` 在浏览器层没有真实布局用例）。

## 可忽略

- **运行与请求竞态（方案 S9）**：`act(pause)` 和一个进行中的 `run` 请求同时返回时，如果 `run` 返回的状态是 active，卡片会出现「暂停 → 生成中 → 暂停」的闪动和重复播报。改动前 sonner 也有同样的问题，靠 IIN-E06 实测确认即可。
- **轮询开销**：有条目时每秒最多 4 轮 × 32 次 `elementsFromPoint`，加上祖先链上的 `getComputedStyle` 和 `scrollHeight`，都在 rAF 里执行，单次开销不到毫秒级。暂停卡片常驻时轮询会一直进行，可接受；`setBlocked` 传入相同值时 React 会跳过渲染。
- **effect 清理与 StrictMode**：浮层 effect 清理了 rAF、interval、两个 ResizeObserver、MutationObserver 和 resize 监听；Scheduler 重复挂载时 `stop()` 清空 store，`current` ref 用相等判断后再置空。没有发现泄漏或二次挂载问题。React 19.2 原生支持布尔值 `inert`。
- **层级**：浮层 `z-40`，低于 Base UI 对话框遮罩、tooltip 和菜单的 `z-50`。ChatPanel 里 `z-40` 的「回到底部」按钮位于面板水平居中处，不与右下角重叠。
- **焦点**：状态变化不抢焦点；焦点所在元素被卸载时移到最后一个按钮（B06b 已覆盖）。`paused-model → paused-model-current` 时「不再生成」按钮的 key 不变，焦点会留在原按钮上，这属于合理行为。
- **长模型名**：`.iin-actions` 不换行，窄窗口加超长模型名时「使用 X 继续」按钮可能被裁掉，概率很低。
- Scheduler 改写与方案 §2 一致：`kinds/hidden/replacing` 已删除；`stop()` 清空 store；连续 6 次失败时删除条目；`toast.error` 保留。

## 处理结果（主代理，2026-12-07）

- M1 已修：胶囊宽度测量拆为独立的 `useLayoutEffect`，依赖「当前是否为生成中」，暂停后恢复会重新观察新的数字节点。新增 IIN-B19d（暂停 → 继续 → 收起 → 12345/12345 数字在胶囊内）。
- S1 已修：读屏区只在出现更大的 seq 时更新文本，删除通知不回退。新增 IIN-B19e。
- S2 已修：模态判断只认项目对话框（`[data-slot=dialog-content]`、`[data-slot=dialog-overlay]`）、`[role=alertdialog]` 与 `body` pointer-events，不再把面板内带 `aria-modal` 的世界线抽屉当作模态。
- S3 已修：展开卡片高度 = 内容高度 + 2，内容宽度 = 卡片宽度 − 2；新增 IIN-B12c 断言左右内边距相同（边框 1 + 内边距 16）。
- S4：IIN-B13 的场景就是「可滚动容器里的大编辑区」，用例审核修订 M2 已写明；不在滚动容器内的大块可编辑区会触发避让，应用内没有这样的控件（正文编辑器为 Monaco）。
- S5：新增 IIN-B12c（输入框 420px 最高）。
- 可忽略项不处理。

## v3/v4 复审（独立子代理，2026-12-07）

范围：v3「取消」与 v4 右上角向下箭头。`node --import tsx --test tests/unit/import-image-notices.test.ts tests/browser/import-image-notices.test.ts` 共 31 项，全部通过。下文结论来自源码阅读，以及用同一夹具和真实 CSS 在 Chrome 中运行的临时脚本（放在仓库外，未改动 src/ 与 tests/）。

## 必须修改

### V-M1 焦点会被移到「取消」，再按一次 Enter 就会删除整个清单
`src/components/desktop/ImportImageNotices.tsx:107`、`:132`

kind 变化时，焦点规则会转到「最后一个文字按钮」。`paused-model` 只有「取消」一个按钮，所以最后一个按钮就是这个不可撤销、也没有二次确认的操作。实测：生成中卡片的焦点停在「暂停」，此时图像模型被删除，状态变为 paused-model（无当前模型），焦点落到「取消」；作者接着按 Enter，`onAct` 收到 `{action:'dismiss'}`。计划 §8 写的「主按钮仍为最后一个」在 v3 之后不再成立。建议焦点目标排除 dismiss：只剩「取消」时转到向下箭头。另需补一条用例：从「暂停」上的焦点出发切到 paused-model，断言焦点不在「取消」上。

### V-M2 胶囊的键盘焦点框被卡片裁掉，完全看不见
`src/components/desktop/import-image-notices.css:4`、`:18`、`:19`

`.iin-pill` 的尺寸是 `inset:0`，刚好等于 `.iin-card` 的内边距盒；`.iin-card` 设了 `overflow:hidden`；焦点框是 `outline-offset:2px`，画在胶囊外侧，于是整圈被裁掉。实测：用键盘在箭头上按 Enter 收起后，焦点在 `.iin-pill`，`:focus-visible` 为 true，`outline-style:solid`，但截图上只有原来的卡片边框。v4 的每次收起都把焦点移到胶囊上，键盘用户看不出焦点在哪里（WCAG 2.4.7）。建议改用负的 `outline-offset`（例如 -2px），或者给收起态卡片的边框或 `box-shadow` 画焦点环（`.iin-card:has(.iin-pill:focus-visible)`）。B26 只断言了 `activeElement`，应补一条断言焦点环在可见区域内。

## 建议

### V-S1 点「取消」后卡片卸载，焦点掉到 body
`src/components/desktop/ImportImageNotices.tsx:129-133`；`src/components/desktop/ImportImageQueue.tsx:33`

dismiss 返回 none 后条目被删除，焦点所在的按钮随卡片一起卸载，实测 `activeElement` 为 BODY。键盘用户下一次按 Tab 会从文档开头开始。建议删除前如果焦点在卡片内，把焦点移到相邻卡片的箭头上；没有其他卡片时，可以移到焦点进入浮层之前的元素。这一点规格没有规定，可以先记录。

### V-S2 IIN-B25 在 dismiss 被重新入队时也能通过
`tests/browser/import-image-notices.test.ts:242-251`

用例在点击前就把夹具的所有回复都改成了 `state:'none'`，所以 run 请求也会返回 idle 或 none。卡片消失、之后不再发请求，这两个结果即使 `act` 对 dismiss 调用了 `this.add()` 也一样成立：多出的那一次 run 落在 `n` 计数之前的 6 秒窗口里。建议在点击之后、推进时钟之前，记下 dismiss 之后的 POST 数量，并断言 dismiss 之后的 POST 里没有任何 `run`。或者让夹具只对 dismiss 返回 none，run 仍返回 active。这样才能证明是 dismiss 结束了工作，而不是假接口结束的。

### V-S3 v4 的焦点与完成计时缺少用例
`tests/browser/import-image-notices.test.ts:99-106`、`:254-265`
- kind 变化后焦点回落到箭头的分支（finished 且无失败，没有文字按钮）没有覆盖。
- 收起的完成卡片（无失败）在焦点离开后 8 秒消失，这一点已实测确认。这与 v3「8 秒后自动关闭」一致，可以接受，但没有用例锁定。另外，鼠标点箭头后焦点被程序移到胶囊上，胶囊会一直被焦点「保持」，直到作者点别处。这个行为也应写进用例说明。
- 箭头不压标题只在 400px 宽、单行标题下断言过（B01）。几何上安全：标题右侧留 28px，箭头左边缘与标题文字之间还有 6px，换行后每一行都保留这段留白。建议在 B01 末尾 360px 宽、标题换行的状态下再做一次 `overlapsTitle` 断言，成本很低。

## 可忽略

- **胶囊宽度**：胶囊常驻挂载，空依赖的 `useLayoutEffect` 只观察一次，`.iin-pill-text` 节点不会被替换。展开时胶囊是 400 宽的 flex 容器，但 `nowrap` 加上 `min-width:auto` 使 `scrollWidth` 仍是文字本身的宽度，测量不受展开态影响。原 M1 的问题已消失。
- **inert 触发器上的 Tooltip**：展开态胶囊带 `inert`，不参与命中测试和聚焦，提示框打不开，也不挡下面的按钮（B05 证明按钮可以点击）。Base UI 1.8 的 `closeOnClick` 默认为 true，点胶囊展开时提示框会关闭。只有一个极小的窗口：指针悬停在胶囊上、提示框已打开时，kind 变化让卡片自动展开，提示框可能要等指针移动后才关闭。
- **调度器的取消流程**：`act` 对 dismiss 不重新入队（`ImportImageQueue.tsx:33`）。在途的 run 被服务端中止后返回 `stopped` 加 none 状态，`show` 删除条目（已经删除时是空操作），`status.state!=="active"` 后循环退出；处于等待中的循环下次请求得到 idle，`nextImportImageDelay` 返回 null，循环退出。理论上存在一种竞态：run 在 dismiss 之前算出 active，响应却晚于 dismiss 到达，卡片会闪现约 1.5 秒后由下一次 idle 删除。概率很低。
- **过时注释与计划文字**：`ImportImageNotices.tsx:9` 仍写「「隐藏」 shrinks the in-progress card」；计划 §8 和规格 v3 的按钮表仍含「隐藏」，已被 §9/v4 取代。建议顺手更新注释。
- **箭头的 `title="隐藏"`**：箭头用原生 title 提示，胶囊用 Base UI Tooltip，两种样式不统一，不影响功能。
