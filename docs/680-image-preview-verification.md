# 680　图片预览与对话引用验收

2026-12-22 · [批准稿](../design/portrait-placeholder/README.md) · [方案](680-image-preview-plan.md) · [用例](680-image-preview-tests.md)

## 产品行为

- 无图和坏图都显示角色姓名圆章或山水侧影。头像悬停时外圈提亮，立绘整块手形，400 毫秒放大到 102%，角标固定。只读状态保留查看功能。静态占位不提供图片操作。
- 在 1360 × 850 的 Chromium 窗口量取，头像窗为 504 × 504，立绘窗为 532 × 798。真实图片可单击、滚轮、键盘和工具栏缩放，范围 25% 至 500%。中键任意比例平移，左键放大后平移。居中保留比例，复位回到 100% 并居中。
- 角色图片、封面、场景图、物品图标和对话里的作品图片共用预览。右击、标题栏「…」和 Shift + F10 打开同一个菜单。点击外部或按 Esc 只关闭菜单。编辑器的裁剪和历史版本切换保持原操作。
- 复制完整目标画幅 PNG，包含已保存的裁剪。另存保留原文件内容和格式。主进程拒绝非受信任窗口、失效会话、越权路径、损坏或冒充的图片。支持 PNG、JPEG、WebP 和 GIF。像素上限与作品上传一致，为 4000 万。剪贴板和保存 IPC 的字节上限为 32 MiB。
- 引导到对话会展开并聚焦当前作品的输入框，保留原有文字，同一图片的相同画幅去重。缩略图可复看、移除。用户手动发送时按选定模型提交，可单独发送图片。每条最多 8 张，使用静态首帧，按目标画幅生成长边不超过 1536 像素的 JPEG，合计不超过 8 MiB。草稿和消息历史只存本地引用与裁剪，图片随作品管理，删除源图后需要重新引用。
- 发送前复核账号、作品和资源。空模型、资源失效、模型明确拒图时给出提示。生成期间的图文草稿留在输入框。排队的其他消息不会带走草稿图片或清空图注。待核对请求按原始载荷处理，用户编辑过的文字优先保留。

## 过程与独审

1. 方案和用例先后独审。另存保留原件，复制和引用使用保存画幅。设计页的示例内容、上传审阅工具和模拟对话未进入业务组件。
2. 首轮正式组件中，头像光标为 default，缺少缩放工具和图片操作。八组其他图片入口也缺少预览或菜单。先复现再接入共用组件、桌面 IPC 和对话链路。
3. 独立代码审查和实测发现菜单关闭点击穿透、草稿快照漏图、队列误清图注、异常历史及编辑后重试冲突。修复后复核。另补菜单抢焦点、窄窗避让、失焦取消平移、纯图片发送、撤销回填和最大尺寸原件另存。
4. 聊天回归原夹具仍在 Windows 查找「打开」，实际入口为「选择文件夹」。导入改为检查共用来源选择窗，复制错误详情改为检查既有桌面剪贴板桥。中止旧空态夹具后完整重跑浏览器专项，没有削弱文字、附件、请求内容及次数检查。
5. 立绘连续复制时，页面画布与离屏画布的 PNG 编码都出现过超时。改为由桌面主进程使用 sharp 处理校正方向后的原图，并校验裁剪边界。独立复核以非均色图片分别验证 EXIF 方向 1 至 8，右下边界裁剪的像素逐一吻合。

## 实际窗口

在 macOS 启动单独的 Electron 进程，使用临时作品、离线测试图片和真实桌面协议。上传、裁剪、图片读取、解码、PNG 转换、保存路径保护、临时文件写入和对话编辑器均执行实际逻辑。系统剪贴板终点和原生保存选择框使用进程内替身。比对复制的 PNG 尺寸和另存的原文件字节，检查原文、聚焦、去重、复看和移除，引用期间对话 POST 为零。

最终版本用两个独立的临时目录各跑一轮。每轮在放大至 125% 并用中键平移后，分别连续复制头像和立绘各三次。12 次输出均通过，头像为 480 × 480，立绘为 682 × 1023。四份另存文件均与原始 PNG 逐字节一致。

| 角色图 | 悬停 | 静态占位 | 预览 | 右键菜单 | 草稿内复看 |
| --- | --- | --- | --- | --- | --- |
| 头像 | [圆章](680-image-preview-evidence/placeholder-hover-avatar.png) | [无图](680-image-preview-evidence/placeholder-avatar.png) | [方形](680-image-preview-evidence/preview-avatar.png) | [菜单](680-image-preview-evidence/menu-avatar.png) | [复看](680-image-preview-evidence/draft-preview-avatar.png) |
| 立绘 | [山水侧影](680-image-preview-evidence/placeholder-hover-portrait.png) | [无图](680-image-preview-evidence/placeholder-portrait.png) | [竖幅](680-image-preview-evidence/preview-portrait.png) | [菜单](680-image-preview-evidence/menu-portrait.png) | [复看](680-image-preview-evidence/draft-preview-portrait.png) |

[两张图片与原文同时保留在草稿中](680-image-preview-evidence/draft.png)

未操作用户的实际系统剪贴板或保存位置，未验证 Windows 实机或发布安装包。模型链路测试使用隔离数据库、真实请求处理、消息序列化和受控供应商响应，未请求付费模型。

## 回归记录

- 开发期间 Chromium 专项 241/241 通过，包含真实业务组件和受控接口。更换 PNG 编码路径后再跑角色资料、其他图片入口和对话引用 25/25 通过，两组有重叠。
- 最终图片及草稿单元与集成专项 50/50 通过，覆盖场景原件读取、复制、另存、聊天发送和重放。
- Next.js 静态生产构建、桌面构建、TypeScript 类型检查和范围内 17 个文件的 Next.js Core Web Vitals ESLint 检查通过。

### 全仓单元与集成

开发期间全仓并行运行 6,537 项，通过 6,514 项，失败 23 项。下列分组复跑独立计数。最后新增的主进程裁剪断言已在最终专项中运行。

| 复跑组 | 结果 |
| --- | --- |
| PDF 文件提取和预览 | 7 条失败记录含子用例和上层测试。NI-F04 单独运行 1/1 通过，PDF 文件全组串行 46/46 通过。 |
| 其他 8 个文件 | 串行 49/65 通过。余下 16 项与并行失败名称一致，涉及导入提示词快照 3 项、打包资源 4 项、原生提示框清单 1 项、主进程及迁移窗口测试夹具 8 项。分组及数量与 [677 验收记录](677-relationship-save-verification.md) 一致，仍未通过。 |

## 复跑命令

```sh
node --import tsx --test --test-concurrency=3 --test-timeout=150000 tests/browser/character-*.test.ts tests/browser/chat-*.test.ts tests/browser/image-*.test.ts tests/browser/composer-*.test.ts tests/browser/desktop-modal-commands-review.test.ts tests/browser/text-shortcuts.test.ts tests/browser/user-message-actions.test.ts tests/browser/relationship-manual-send.test.ts tests/browser/relationship-model-picker.test.ts tests/browser/workspace-surfaces.test.ts
node --import tsx --test --test-concurrency=3 --test-timeout=150000 tests/browser/{character-profile,image-preview-entries,chat-image-reference}.test.ts
node --disable-wasm-trap-handler --import tsx --test --test-concurrency=1 tests/unit/{chat-image-reference,chat-image-model,chat-hook-review,desktop-draft-sources,preview-image-ipc,preview-crop}.test.ts tests/integration/{local-chat-defaults,local-work-images}.test.ts
node --disable-wasm-trap-handler --import tsx --test --test-concurrency=3 --test-timeout=180000 tests/unit/*.test.ts tests/integration/*.test.ts
node --disable-wasm-trap-handler --import tsx --test --test-name-pattern=NI-F04 tests/unit/novel-import-files.test.ts
node --disable-wasm-trap-handler --import tsx --test --test-concurrency=1 tests/unit/novel-import-pdf.test.ts
node --disable-wasm-trap-handler --import tsx --test --test-concurrency=1 tests/unit/{novel-import-roster-ai,novel-import-scene,novel-import-wizard-prompt,release-optimization,renderer-prompts,root-maintenance-main-review,root-maintenance-window-review,root-relocation-navigation-100-review}.test.ts
env NEXT_TELEMETRY_DISABLED=1 node node_modules/next/dist/bin/next build
node scripts/build-desktop.mjs
node node_modules/typescript/bin/tsc --noEmit
node scripts/verify-character-panel.mjs --image-preview
node scripts/verify-character-panel.mjs --image-preview --temporary-evidence
```
