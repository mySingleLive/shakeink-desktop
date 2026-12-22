# 679　角色立绘悬停反馈

## 方案

按[角色面板原稿](../design/character-panel/panel.css)中按钮光标、立绘缩放和减少动态偏好的规则修复。限定在角色资料的立绘按钮内，整块使用手形光标。鼠标悬停时仅图片在原裁剪位置放大至 102%，移入及移出均用 400 毫秒过渡。角标和面板不变。减少动态偏好下取消过渡。沿用现有图片预览流程，不改变头像和作品数据。

## 用例

1. 用真实角色组件在宽栏和窄栏检查鼠标命中、手形光标、进出比例、过渡时长。鼠标悬停前后按钮大小、裁剪比例及角标位置一致。
2. 覆盖宣纸、玄墨、减少动态偏好、只读查看、无立绘的入口，预览打开及关闭，未产生暂存。
3. 用隔离 Electron 复测立绘和点击查看。运行角色面板、关系图谱、类型检查和静态生产构建。

## 实现和验证

2026-12-22，方案、用例及实现经独立审核。仅修改角色面板的立绘样式。图片层通过独立的 translate 保留裁剪定位，悬停时用 transform 缩放。角标和空图占位内容保持原尺寸。

- 旧版 Chromium 组件与 macOS 隔离 Electron 均复现光标为 default。新版检查图像中央命中的元素、按钮及角标，均为 pointer。系统光标由计算样式验证，截图只记录界面。
- 隔离 Electron 经应用本地图片接口上传设计稿测试图并裁剪。[初始](679-portrait-hover-evidence/rest.png)、[悬停](679-portrait-hover-evidence/hover.png)及移出时，图片元素宽度依次为 478.97、488.55、478.97 CSS 像素。过渡时长 400 毫秒，角标位置不变，单击打开[立绘预览](679-portrait-hover-evidence/preview.png)，Esc 正常关闭。
- 角色面板 Chromium 用例 24/24 通过，包含窄栏、玄墨、减少动态时关闭过渡、只读加载失败、图片预览及图谱详情。角色专项单元与集成 40/40 通过，类型检查与静态生产构建通过。
- 未触及日常作品和已打开的工作区。Windows 实机及全仓其他模块本次未复测。

## 复跑

```sh
node --import tsx --test --test-concurrency=2 tests/browser/character-*.test.ts
node --disable-wasm-trap-handler --import tsx --test --test-concurrency=1 tests/unit/character-*.test.ts tests/integration/character-{relations,writing}.test.ts
env NEXT_TELEMETRY_DISABLED=1 node node_modules/next/dist/bin/next build
node node_modules/typescript/bin/tsc --noEmit
node scripts/verify-character-panel.mjs --portrait-hover
```
