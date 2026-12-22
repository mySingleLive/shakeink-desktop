# 681　预览图片粘贴到 AI 对话

2026-12-22 · [技术方案](681-preview-paste-plan.md) · [用例](681-preview-paste-tests.md) · [通用图片预览](680-image-preview-verification.md)

## 使用方式

在当前窗口预览作品图片，用「复制图片」或 ⌘C / Ctrl+C 复制。关闭预览，在 AI 消息输入框按 ⌘V / Ctrl+V，图片会作为附件出现。所选文字、草稿和已有附件保留，可点击缩略图复看或移除。相同画幅去重，不同裁剪可以分别引用。每条上限 8 张，用户点击发送后才会把图片交给模型。

粘贴沿用图片引用的作品权限和裁剪。系统剪贴板只写 PNG。预览关闭后，当前窗口在内存保留最近一次成功复制的本地图片引用和随机编号。只有普通粘贴读不到文字，且主输入框存在候选时，才核验当前剪贴板 PNG 的尺寸和像素。纯文本粘贴和其他输入框行为保持不变。此功能不导入外部图片，窗口重载后需要重新复制。

## 桌面实测

| 操作 | 结果 |
| --- | --- |
| [右键复制头像](681-preview-paste-evidence/copy-avatar.png) | 复制已保存的 480 × 480 头像。 |
| [选中文字后按 ⌘V](681-preview-paste-evidence/paste-avatar.png) | 头像进入草稿，文字和选区保留。再次粘贴仍为一张，移除后可重贴。 |
| [用 ⌘C 复制立绘并粘贴](681-preview-paste-evidence/paste-portrait.png) | 682 × 1023 立绘与头像同时保留。复看图片来源、裁剪与原预览一致。 |
| [切换为纯文本](681-preview-paste-evidence/paste-text.png) | 移除立绘后改贴文字，只有原有头像和新文字，发送请求为零。 |

使用本机 macOS、Node.js 24、临时作品与真实 Electron 桌面窗口。应用内复制和粘贴通过实际预览、命令分发、IPC、图片处理、ChatPanel 和草稿。系统剪贴板和保存对话框由内存替身隔离，PNG 经 Electron nativeImage 重编码。两次独立图片粘贴实测及一次原预览流程复跑均通过。Windows 键位通过 Chromium 切换平台配置覆盖，未做 Windows 实机、真实系统剪贴板或付费模型验收。

## 实现与验证

- 原桌面粘贴命令只读取文字。在修改前的三项新增 Chromium 用例中，两个平台的图片附件数均为零，替换图片时也未执行图片校验。旧构建在桌面复现。修改后两种快捷键均可操作，在按下发送前无请求。受控接口验证手动发送仅含一次正确引用。
- 方案、用例及代码先后独审。对首次读取延迟时快速连按粘贴，两笔请求可能互相作废。新增回归用例先复现，改为一次只进行一个像素比对，最后一笔请求重新读取剪贴板。复核使用内存 PNG，每组发起 100 次校验，覆盖正常、首读失败、换图和失焦。窗口与会话校验持续有效。
- 首次联调时，桌面复制曾提示失败。隔离脚本在每轮复制和粘贴前明确聚焦目标窗口。另补充了本地场景图的剪贴板回读和另存后匹配测试。
- 单元与集成专项 289/289 通过。实际聊天和图片处理使用临时数据及受控模型响应。
- Chromium 专项首轮通过 223/251。其余 28 项因两组文本菜单用例默认查找 Windows Chrome 而未能启动。指定本机无头 Chromium 后，两组复跑 28/28 通过，逐项核对名称与首轮未通过的用例一致。
- Next.js 静态生产构建、桌面构建和 TypeScript 检查通过。13 个涉及文件的 Next.js Core Web Vitals 检查无错误，ChatPanel 既有的 novels 与 syncFromEditor 两处 Hook 依赖警告仍在。本轮复跑相关专项，未重跑全仓。

## 复跑

在已安装项目依赖和 Playwright Chromium 的环境中执行。两项文本菜单套件默认使用 Windows 路径，macOS 可先将环境变量 SHAKEINK_TEST_CHROMIUM 指向本机安装的 Chromium 无头可执行文件。

```sh
node --disable-wasm-trap-handler --import tsx --test --test-concurrency=2 --test-timeout=160000 tests/unit/{chat-*,clipboard-ipc,composer-*,desktop-command-controller,desktop-draft-*,input-command*,local-image-transport*,monaco-command-controller-review,native-command-priority,native-text-edits*,preview-image-ipc,preview-crop,text-*,work-image-adapters}.test.ts tests/integration/{local-chat-defaults,local-work-images}.test.ts
node --import tsx --test --test-concurrency=2 --test-timeout=160000 tests/browser/{api-key-clipboard,character-profile,chat-empty-state,chat-image-reference,composer-*,image-preview-entries,monaco-text-context,preview-text-commands,text-*}.test.ts
env NEXT_TELEMETRY_DISABLED=1 node node_modules/next/dist/bin/next build
node scripts/build-desktop.mjs
node node_modules/typescript/bin/tsc --noEmit
node scripts/verify-character-panel.mjs --image-paste
node scripts/verify-character-panel.mjs --image-paste --temporary-evidence
node scripts/verify-character-panel.mjs --image-preview --temporary-evidence
```
