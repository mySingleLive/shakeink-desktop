# 619 导入图片通知右下角浮层与胶囊 —— 测试用例

依据：`docs/619-import-image-notice-dock-plan.md`（含审核后修订）、`design/import-image-indicator/02-product.md`。

层级：U = 单元（`tests/unit/import-image-queue.test.ts`），B = 浏览器组件（`tests/browser/import-image-notices.test.ts`，真实组件 + 真实 `globals.css`/`desktop.css`，Chrome headless），E = 真实 Electron（隔离根，真实文本模型导入，受控本机图像端点）。

## 纯函数（U）

| ID | 场景 | 期望 |
|---|---|---|
| IIN-U01 | `importImageNoticeKind`：active、paused user、paused model（有/无 currentModelName）、finished、none | `active`、`paused-user`、`paused-model-current`、`paused-model`、`finished`、`null`；与原 toast id 的 kind 取值一致 |
| IIN-U02 | `importImagePillLabel('诡秘之主5', {done:1490,skipped:3,total:1505})`；空书名 | `正在后台生成《诡秘之主5》的导入图片 1493 / 1505，点击展开`；空书名用「未命名作品」 |
| IIN-U03 | `importImageProgress`：total 0、done+skipped 超过 total | 0；上限 1 |
| IIN-U04 | `resolveDockBottom` 无障碍物 | 返回 16 |
| IIN-U05 | 一个障碍物 top=700（视口 800） | 返回 800−700+8=108；再次探测该位置无障碍物 |
| IIN-U06 | 上移后又碰到第二个障碍物（叠放） | 逐轮上移到最上方障碍物之上 |
| IIN-U07 | 上移会让浮层顶到标题栏（top < 60） | 返回 16 |
| IIN-U08 | 探测始终有障碍物（4 轮不清空） | 返回 16，`probe` 调用不超过 4 次 |

## 通知存储（U）

| ID | 场景 | 期望 |
|---|---|---|
| IIN-U10 | 首次 show active | 一个条目，`collapsed=false` |
| IIN-U11 | collapse 后再 show active（进度变化） | 仍收起，status 为新值，seq 不变 |
| IIN-U12 | 收起期间 show paused user / paused model / finished | 条目 kind 变化、`collapsed=false`、seq 递增 |
| IIN-U13 | show state none | 条目删除 |
| IIN-U14 | 对 paused / finished 条目调用 collapse | 无效，仍展开 |
| IIN-U15 | remove（完成计时到期）后再 show 同 kind | 重新出现、展开 |
| IIN-U16 | 两部作品依次 show | 两个条目，顺序为加入顺序；一部 collapse 不影响另一部 |
| IIN-U17 | clear | 清空 |

## 组件（B）

| ID | 场景 | 期望 |
|---|---|---|
| IIN-B01 | 视口 1280×800，一个 active 条目 | 卡片右边、底边距视口 16px（±1）；宽 400；文案与按钮「隐藏」「暂停」；页面无 `[data-sonner-toast]` |
| IIN-B02 | 点「隐藏」 | 卡片变为 104×28、圆角 14；胶囊可见、数字 `1493/1505`；焦点在胶囊；胶囊 `aria-label` 为 U02 文本；完整内容不可聚焦（inert） |
| IIN-B03 | 收起后推送新进度 | 仍收起，数字与环形进度（`stroke-dashoffset`）更新 |
| IIN-B04 | 点胶囊 / 胶囊聚焦后按 Enter / 空格 | 展开回 400 宽卡片，焦点在「隐藏」 |
| IIN-B05 | 点「暂停」 | 调用 `onAct({action:'pause'})` 一次 |
| IIN-B06 | 收起期间推送 paused user | 原位展开为暂停卡片，按钮「不再生成」「继续」，无关闭按钮；读屏区写入标题 |
| IIN-B07 | paused model 有 / 无当前模型 | 有：「使用 X 继续」「不再生成」；无：只有「不再生成」 |
| IIN-B08 | finished 无失败 | 8 秒后自动移除（假时钟）；悬停期间不移除，移开后重新计时 |
| IIN-B09 | finished 有失败 | 「重试失败项」，不自动移除 |
| IIN-B10 | 两部作品（一个收起、一个展开） | 自下而上排列，间距 8px；互不遮挡 |
| IIN-B11 | 窗口宽 360 | 卡片宽 = 360−32 |
| IIN-B12 | 底部放一个模拟对话输入框（高 88、距底 18、宽到右边，含 textarea 与按钮） | 浮层底边在输入框上边缘之上 8px（±1）；收起后同样不重叠 |
| IIN-B13 | 底部放一个高 500 的 contenteditable 编辑区 | 不避让，底边仍为 16 |
| IIN-B14 | 先无输入框，运行中插入输入框；再移除 | 1.2 秒内上移；移除后 1.2 秒内回到 16 |
| IIN-B15 | 减少动态效果 | 卡片、内容与 bottom 的 `transition-duration` 计算值为 0s |
| IIN-B16 | 宣纸、玄墨主题 | 卡片背景/文字取 `--desktop-toast-surface/-text`；正文对比度 ≥ 4.5，胶囊数字 ≥ 4.5，环形进度对背景 ≥ 3 |
| IIN-B17 | 打开一个 Radix 模态对话框 | 浮层 z-index 低于对话框遮罩；胶囊点击不到（被遮罩挡住）；关闭后恢复 |
| IIN-B18 | 默认动效下收起 | 卡片 `width` 过渡时长 240ms（计算值），过渡结束后为 104×28 |

## 调度器接线（B，用 `ImportImageQueue` 真实组件 + 伪 fetch）

| ID | 场景 | 期望 |
|---|---|---|
| IIN-B20 | 伪接口返回 active，连续推进 3 张 | 右下角卡片数字递增；点「隐藏」后继续递增仍为胶囊 |
| IIN-B21 | 收起后点暂停之外的路径：接口转为 paused model | 胶囊展开为模型变化卡片 |
| IIN-B22 | 操作失败（POST 返回 500） | 顶部出现 sonner 错误通知；右下角卡片不变 |
| IIN-B23 | 组件卸载 | 存储清空，浮层消失 |

## 真实应用（E）

隔离根 `~/shakeink-test-roots/iiq-617` 的副本 `iin-619`，导入《诡秘之主》第一卷角色并勾选头像与立绘（真实 DeepSeek），保存后由受控本机图像端点生成。截图与 DOM 记录进 `docs/619-import-image-notice-dock-evidence/`。

| ID | 场景 | 期望 |
|---|---|---|
| IIN-E01 | 保存后（或重启扫描后） | 右下角出现「正在后台生成《…》的导入图片 n / N」卡片，`getBoundingClientRect` 距右、底 16（或避让后的值）；顶部无同文 sonner 通知 |
| IIN-E02 | 点「隐藏」 | 收成 104×28 胶囊；30 秒内数字至少推进 2 张 |
| IIN-E03 | 点胶囊 | 展开为卡片，焦点在「隐藏」 |
| IIN-E04 | 收起内容面板（对话输入框延伸到右下角） | 浮层底边高于输入框外框上边缘；胶囊与发送按钮不重叠 |
| IIN-E05 | 打开内容面板中的一个角色面板 | 浮层不遮挡面板底部按钮（若有）；截图 |
| IIN-E06 | 收起后点开展开、再点「暂停」 | 出现暂停卡片；「继续」后恢复为生成中卡片 |
| IIN-E07 | 打开设置对话框 | 浮层在遮罩之下；关闭后恢复 |
| IIN-E08 | 宣纸、玄墨两套主题截图 | 与设计稿一致 |

## 审核后补充（对应方案 §7）

| ID | 层 | 场景 | 期望 |
|---|---|---|---|
| IIN-B12b | B | 模拟输入框可编辑区输入到 300px 高 | 浮层仍在输入框外框之上 8px |
| IIN-B13b | B | 右下角是可滚动消息列表里的按钮/链接 | 不避让，底边 16；滚动列表时位置不变 |
| IIN-B13c | B | `.monaco-editor` 内 1px 宽 textarea 位于右下角 | 不避让 |
| IIN-B14b | B | 避让后打开模态对话框 | 浮层位置不变（不掉回 16） |
| IIN-B19 | B | 胶囊总数 12345 / 12345 | 数字完整显示不截断；胶囊宽 ≥ 104 |
| IIN-B19b | B | 悬停胶囊 | 出现 Tooltip 组件提示，文本同 `aria-label` |
| IIN-B19c | B | 首次出现的通知 | 读屏区（常驻）写入标题 |
| IIN-B24 | B | 调度循环连续 6 次请求失败 | 该作品条目移除 |
| IIN-U18 | U | kind 变化 | 条目在数组中的下标不变 |
| IIN-U09 | U | 4 轮不清空且已有上次结果 | 返回上次结果 |

## 用例审核后修订（2026-12-07，依据 `619-import-image-notice-dock-test-cases-review.md`）

- M1：U07/U08 拆为「首次 → 16」与「有上次结果 → 保留」（IIN-U07/U08/U09 同一用例内）。
- M2：B13 改为「可滚动容器内的大编辑区」不避让；正文编辑器是 Monaco，由 `.monaco-editor` 规则覆盖（B13c）。
- M3：B13c 拆为「Monaco 内正常尺寸 textarea」与「Monaco 外 2px 输入框」两个场景。
- M4：对话框用项目 `src/components/ui/dialog.tsx`（Base UI）；B14b/B17 合并，断言位置不变、浮层 `inert`、按坐标命中的不是浮层、z-index 低于遮罩。方案的模态判断同时识别 `[role=dialog][aria-modal]`、`[data-slot=dialog-content]`、遮罩与 `body` pointer-events，并用 body 子节点变化立即触发。
- M5：B05 逐个断言暂停、继续、两种不再生成、使用 X 继续、重试失败项的 `onAct` 负载，以及「隐藏」不发请求；接线层 B21 用真实调度器断言收起后转为模型暂停时原位展开。
- M6：新增 B06b：状态变化不夺焦点；焦点原本在胶囊上时转到新卡片的最后一个按钮（「继续」，不会落在「不再生成」）。
- M7：B08 用 `page.clock`：7.9 s 仍在、8.2 s 移除；悬停、聚焦都暂停；新的 seq 重新计时。B06 断言所有 kind 都没有关闭按钮。
- M8：「无 sonner 通知」移到接线层 B20（挂真实 `Toaster`）；B22 断言错误通知在顶部。
- M9：B12b 在假时钟下只推进 100 ms（不到 1 s 轮询），证明走的是 ResizeObserver；模拟输入框按 `ChatPanel.tsx:2230` 结构（外框 + `chat-composer-editable` + 工具行与发送按钮）。
- M10：B24 用假时钟推进 150 s 仍在、再 60 s 后移除。
- M11：E 用例改为：
  - IIN-E02 隐藏后切换左侧作品树节点与内容标签，再 `elementFromPoint` 胶囊中心命中胶囊并点击展开（直接对应用户原问题）。
  - IIN-E04 记录输入框外框 top 与浮层 bottom 的像素差（期望 8±1）。
  - IIN-E05 打开角色面板，记录浮层矩形与面板内所有按钮矩形无相交。
  - IIN-E06 在 run 请求进行中点暂停，最终卡片为暂停且 10 秒内端点不再收到新请求。
  - IIN-E08 改为两套主题下读取卡片计算颜色并截图，不做「与设计稿一致」的主观判断。
  - 新增 IIN-E09：隐藏后重启应用，启动扫描后卡片以展开形态出现。
- S13：B 层全部是合成状态与伪接口，台账只记为组件验证，不作为真实通过。
