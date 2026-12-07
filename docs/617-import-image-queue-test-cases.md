# 617 导入图片保存后后台生成 —— 测试用例

日期：2026-12-04。依据：[技术方案](617-import-image-queue-plan.md)。编号前缀 `IIQ`。层级：U 单元、I 集成（PGlite/服务函数）、B 浏览器组件、E 真实 Electron。

## 向导（主进程）

| ID | 层 | 场景 | 期望 |
| --- | --- | --- | --- |
| IIQ-U01 | U | 新会话第 9 步 5000 个候选全选，依次勾选头像、立绘 | 两次 `wizard-set-images` 都成功，`images.avatar/portrait=true`，无"200 MiB"错误 |
| IIQ-U02 | U | 新会话第 11 步 3000 个场景勾选外景+内景；第 13 步 5000 个物品勾选图标 | 均成功 |
| IIQ-U03 | U | 旧会话（无 `imageQueueVersion`）同 U01 | 仍报"图片预计超过 200 MiB 上限"，状态不变 |
| IIQ-U04 | U | 新会话未配置图像模型时勾选 | 报"尚未配置图像模型" |
| IIQ-U05 | U | 新会话确认角色清单（勾选头像+立绘，不带 `imageConsent`） | 报"请允许把外观描述发送给图像模型"，不前进 |
| IIQ-U06 | U | 新会话确认角色清单（带 `imageConsent`） | 写 `deferredImages.character={images:['avatar','portrait'],model:{id,name,authRevision}}`；不写 `imageGrants.character` |
| IIQ-U07 | U | 新会话第 10 步角色导入完成 | `tasks` 中没有 `kind:'image'`；步骤直接完成并进入下一步；图像模型调用次数为 0 |
| IIQ-U08 | U | 新会话确认清单时未勾选或选中 0 个 | 不写或删除该类 `deferredImages` |
| IIQ-U09 | U | 新会话重启后恢复（initialize） | `deferredImages` 保留；恢复时不要求图片授权 |
| IIQ-U10 | U | 新会话 revise 到 `work` | `deferredImages` 保留 |
| IIQ-U11 | U | 新会话已确认角色、场景清单后 revise 到 `detect-scene` | 删除 scene（及之后的 item）条目，保留 character |
| IIQ-U12 | U | revise 到 `kinds`/`tree`/`detect-char` | 删除全部条目 |
| IIQ-U13 | U | 状态 schema：旧日志无新字段、新字段合法、`images` 含不属于该类的种类 | 前两者通过，最后一个拒绝 |
| IIQ-U14 | U | 视图投影 | `view.wizard.deferredImages.character.model` 只有 `id,name` |
| IIQ-U15 | U | 完成页计数纯函数：角色 deferred 头像+立绘，成功实体 7 个、失败 1、跳过 1；物品 deferred 图标，成功 3 | 返回 17 |

## 保存

| ID | 层 | 场景 | 期望 |
| --- | --- | --- | --- |
| IIQ-I01 | I | 新会话 deferred 头像+立绘与物品图标，发布 | `SystemConfig['desktop:import-images']` 存在；jobs 顺序 character→item，实体 ID 为新作品真实 ID；`total` 等于 jobs 数 |
| IIQ-I02 | I | 同上，候选中有未导入（跳过）的实体 | 该实体不入队 |
| IIQ-I03 | I | 发布事务在写清单后失败 | 清单与作品资料一起回滚 |
| IIQ-I04 | I | 无 deferred 的会话发布 | 不写该键 |
| IIQ-I05 | I | 导入记录 | `wizard.queuedImages` 按种类计数 |
| IIQ-I06 | I | 旧会话已暂存图片发布 | 原行为：图片写入，未写清单 |

## 队列（服务进程）

| ID | 层 | 场景 | 期望 |
| --- | --- | --- | --- |
| IIQ-I10 | I | run 一项角色头像（受控图像传输） | 生成 `CharacterImage(AVATAR, source AI)`，`avatarUrl` 指向新资产；job 删除，`done=1`；请求带 `background:true`；提示词为面板同一拼装 |
| IIQ-I11 | I | run 物品图标、场景外景 | 分别写 `ItemImage`+`iconUrl`、`SceneImage`+`exteriorImageUrl` |
| IIQ-I12 | I | `longTaskQueue.active>0` 时 run | 返回 busy，不调用图像传输，清单不变 |
| IIQ-I13 | I | 同一作品并发两次 run | 第二次返回 busy，只调用一次传输 |
| IIQ-I14 | I | 图像模型被删除/停用/`authRevision` 变化 | 返回 paused，`paused='model'`，不调用传输 |
| IIQ-I15 | I | `resume` 不带 `useCurrentModel` 于模型暂停 | 拒绝；带上后 `models` 换为当前模型，继续可 run |
| IIQ-I16 | I | 实体已删除；实体已有当前头像 | 跳过，`skipped++`，不调用传输，不覆盖已有图片 |
| IIQ-I17 | I | 角色无 appearance 与 clothing | 跳过（缺少外观描述） |
| IIQ-I18 | I | 传输第一次失败、第二次失败 | 第一次 pending `attempts=1`；第二次 `failed` 并保存中文原因；场景两次使用不同 `operationId` |
| IIQ-I19 | I | 生成中 `pause` | 在途中止；job 仍 pending、`attempts` 不变；`paused='user'` |
| IIQ-I20 | I | 生成中途另一请求写入 pause，随后生成成功 | 结果合并写回：job 删除、`done++`，`paused` 仍为 user |
| IIQ-I21 | I | `retry` | failed 改回 pending、`attempts=0` |
| IIQ-I22 | I | `dismiss` | 删除键；status 返回无清单 |
| IIQ-I23 | I | 全部完成且无失败 | 键删除；status 报告完成 |
| IIQ-I24 | I | 清单 JSON 被篡改（schema 不合法） | run/status 报"后台图片清单无效"，不改写 |
| IIQ-I25 | I | 路由：非法 action、额外字段 | 400 |

## 模型服务与关闭

| ID | 层 | 场景 | 期望 |
| --- | --- | --- | --- |
| IIQ-U20 | U | `startImage({background:true})` 进行中 | `activeCount===0`；普通图片请求计 1 |
| IIQ-U21 | U | `cancelBackground()` | 后台传输被中止；之后新的后台请求被拒绝、普通请求不受影响；`resume()` 后恢复 |
| IIQ-U22 | U | `imageSchema` | 接受 `background:true`，拒绝 `background:false` 与其他值 |
| IIQ-U23 | U | `generateImageBuffer` 在 `runBackgroundImage` 作用域内 | 透传 signal 与 `background:true`；作用域外不带 |
| IIQ-U24 | U | 关闭流程静态检查 | `closeData` 在 `businessGate.close()` 前调用 `cancelBackground()` |

## 调度与通知（渲染进程）

| ID | 层 | 场景 | 期望 |
| --- | --- | --- | --- |
| IIQ-U30 | U | 调度决策纯函数：idle/busy/paused/导入运行中/错误 | 分别返回下一次等待时间 1.5 s / 5 s / 停止 / 10 s / 5→60 s 退避 |
| IIQ-U31 | U | 通知文案纯函数：进行中、作者暂停、模型暂停、完成（含失败、跳过） | 与方案 §5 文案一致，数字来自状态 |
| IIQ-U32 | U | 失效节流 | 8 s 内多次完成只失效一次；结束时再失效 |
| IIQ-B01 | B | 清单页 200 个角色，勾选头像与立绘 | 两个复选框可勾选，调用 `wizard-set-images`；说明文案为"作品保存后，在后台空闲时……" |
| IIQ-B02 | B | 旧会话（无标记）清单页 | 说明为原文案 |
| IIQ-B03 | B | 完成页 deferred 17 张 | 显示"将在后台空闲时生成 17 张图片……" |

## 真实 Electron（E）

驱动使用隔离根与真实 DeepSeek 文本模型；图像模型为驱动进程内的本地受控 OpenAI 兼容端点（自定义提供方、`http://127.0.0.1`，返回真实 PNG，可设延迟与失败），报告中标注为受控端点。

| ID | 场景 | 期望 |
| --- | --- | --- |
| IIQ-E01 | 在设置中添加受控图像模型并设为默认 | 保存成功，导入清单页图片选项可用 |
| IIQ-E02 | 导入《诡秘之主》第一卷（只选"小丑"卷），只导入角色；识别清单（>40 个角色）勾选头像与立绘 | 两个复选框均勾选成功，无错误提示，截图 |
| IIQ-E03 | 第 10 步导入角色 | 受控端点收到 0 次图片请求；任务卡无图片状态；步骤耗时与无图片基线相当 |
| IIQ-E04 | 校验、保存、打开作品 | 完成页显示待生成数量 N=2×角色数；出现后台进度通知 |
| IIQ-E05 | 后台生成期间切换标签、打开角色面板 | 受控端点同一时刻最多 1 个请求；交互延迟采样（点击到面板渲染）p95 ≤ 无后台生成基线 +100 ms |
| IIQ-E06 | 生成约 20 张后关闭窗口 | 不出现"仍有创作任务运行"；正常关闭 |
| IIQ-E07 | 重新启动 | 通知显示从已完成数继续；最终全部完成；`done+skipped+failed=N` |
| IIQ-E08 | 读回 | 每个导入角色都有 `avatarUrl/portraitUrl`（跳过项除外），`CharacterImage` 记录数一致；角色面板截图显示头像 |
| IIQ-E09 | 暂停/继续 | 点通知「暂停」后端点不再收到新请求；「继续」后恢复 |

## 审核后增补

| ID | 层 | 场景 | 期望 |
| --- | --- | --- | --- |
| IIQ-U07s | U | 新会话场景清单含待确认地点并勾选外景 | 待确认地点不选中；导入时无图片任务；`deferredImages.scene=['exterior']` |
| IIQ-I18s | I | 场景外景：生成中关闭（主进程中止）、两次失败、重试 | 关闭不计次数；两次失败后 failed；重试成功；每次尝试一条独立认领 |
| IIQ-I26 | I | 崩溃遗留同号 pending 认领 | 不当作完成：记一次失败，场景无图 |
| IIQ-I27 | I | 默认 2 个名额，后台占 1 个，作者先后开 2 个前台任务 | 第二个前台任务 1 s 内拿到名额；后台返回 busy，任务 pending、不计次数 |
| IIQ-I28 | I | 25000 项清单（5000×2 + 5000×2 + 5000） | 写入成功；单步 < 2 s；存储 < 4 MB |
