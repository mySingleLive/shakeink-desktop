# 684　AI 对话图片粘贴与拖放验收

2026-12-22 · [技术方案](684-chat-image-import-plan.md) · [验收用例](684-chat-image-import-tests.md) · [应用内预览复制](681-preview-paste-verification.md)

## 使用与数据边界

在 AI 消息输入框按 ⌘V 或 Ctrl+V，或把一张或多张图片拖到对话面板。也可以从「＋」选择「添加图片」。图片进入附件栏，保留原草稿及文字选区，可预览或移除。手动发送前不会提交给模型。未关联作品的对话也可以添加图片。

支持实际复制到剪贴板的图片和本机图片文件。只复制网址时保留普通文本行为，不会从网址下载。支持 PNG、JPEG、WebP、GIF、AVIF、TIFF。每条消息最多 8 张，单张输入不超过 32 MiB，解码总像素不超过 4000 万。重复导入相同内容复用本地副本。同源的不同作品裁剪分别占用名额。

附件保存在应用本地数据目录，源文件不变。移除附件只解除当前草稿引用。导入期间切换草稿或失焦可能保留已写入的本地副本，过期结果不会进入新草稿。普通 PNG、JPEG、WebP、GIF 在 10 MiB 以内保留原文件。较大文件、TIFF 与 AVIF 可转成 PNG 或 WebP。模型使用最长边 1536 像素以内的单帧 JPEG，转换后合计超过 8 MiB 时提示分批发送。

## 复核与证据

- 方案、测试用例、实现分别独立审查。新用例在旧实现中复现无法导入外部图片的问题。补测拖放和粘贴的焦点保护、读取期间切换草稿、文件引用失效时回退位图、同源不同裁剪占满 8 张时不新增本地文件。复核通过。
- 单元与集成专项 427/427 通过。覆盖原生剪贴板格式、受限本机文件、去重、内容校验、资源迁移、作品及未关联会话、纯图和图文发送、历史和重试。本地服务与存储实跑，模型接口受控。
- Chromium 专项 178/178 通过。首轮出现普通粘贴失败提示文案回归，恢复原文后整组复跑通过。覆盖两种平台键位、选区、拖入、导入中禁止发送、预览、附件名额和纯文本。
- macOS Electron 两组均通过。在临时目录运行桌面客户端与本地服务，验证[粘贴](684-chat-image-import-evidence/paste.png)、[预览](684-chat-image-import-evidence/preview.png)、[拖入提示](684-chat-image-import-evidence/drag.png)、[混合附件](684-chat-image-import-evidence/mixed.png)、[移除后恢复草稿](684-chat-image-import-evidence/restored.png)，并复跑原有头像和立绘复制粘贴。桌面键盘输入使用 ⌘V，剪贴板使用内存替身，拖放使用 DataTransfer 与 File。未实测系统剪贴板、Finder 实际拖拽、Windows 真机或在线模型。
- Next.js 静态生产构建、桌面构建、TypeScript 及相关文件的 git diff --check 通过。针对 32 个代码和测试文件使用 Next.js Core Web Vitals 规则检查，仍有 1 个错误及 4 个警告。对照 HEAD 已存在相同的 use-agent-chat.ts 中 effect 同步调用 setState 和 Hook 依赖问题，以及 ChatPanel.tsx 中 novels 和 syncFromEditor 的依赖警告。此次为相关专项，未复跑全仓。

## 复跑

在 macOS、Node.js 24 及已安装项目依赖的环境中执行。按本机安装位置调整 Chromium 路径。桌面脚本附加 --temporary-evidence 可将截图写入临时目录。

```sh
env NEXT_TELEMETRY_DISABLED=1 node node_modules/next/dist/bin/next build
node scripts/build-desktop.mjs
node node_modules/typescript/bin/tsc --noEmit
node --disable-wasm-trap-handler --import tsx --test --test-concurrency=2 --test-timeout=160000 tests/unit/{chat-*,clipboard-ipc,composer-*,desktop-command-controller,desktop-draft-*,input-command*,local-image-transport*,monaco-command-controller-review,native-command-priority,native-text-edits*,preview-image-ipc,preview-crop,text-*,work-image-adapters,application-cold-source*,data-root*,workspace-assets*}.test.ts tests/integration/{local-chat-defaults,local-work-images,owned-root-migration}.test.ts
SHAKEINK_TEST_CHROMIUM="$HOME/Library/Caches/ms-playwright/chromium_headless_shell-1243/chrome-headless-shell-mac-arm64/chrome-headless-shell" node --import tsx --test --test-concurrency=3 --test-timeout=160000 tests/browser/{api-key-clipboard,character-profile,chat-empty-state,chat-image-reference,composer-*,image-preview-entries,monaco-text-context,preview-text-commands,text-context-menu*,text-shortcuts}.test.ts
node scripts/verify-character-panel.mjs --chat-image-import
node scripts/verify-character-panel.mjs --image-paste --temporary-evidence
```
