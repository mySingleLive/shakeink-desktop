# 第三方资源与来源

项目自有源码、文档和设计采用 [GNU GPL-3.0](LICENSE)（`GPL-3.0-only`）；Copyright (c) 2026 mySingleLive。第三方资源依各自许可证发布，不能用项目许可证替换。

| 资源 | 来源 | 许可证与位置 |
| --- | --- | --- |
| Noto Sans SC | 上游 `public/fonts/noto-sans-sc/NotoSansSC-Regular.ttf.gz`，预览解压使用 | SIL Open Font License；`design/assets/NotoSansSC-LICENSE.txt` |
| 朱雀仿宋（预览测试版） | [TrionesType/zhuque](https://github.com/TrionesType/zhuque) v0.212，TTF 无损转 WOFF2，阅读设置正文字体随包离线加载 | SIL OFL 1.1；`public/fonts/reader/ZhuqueFangsong-OFL.txt`；来源与指纹见 `public/fonts/reader/provenance.json` |
| 得意黑 Smiley Sans | [atelier-anchor/smiley-sans](https://github.com/atelier-anchor/smiley-sans) v2.0.1，同上 | SIL OFL 1.1（保留字体名 Smiley / 得意黑）；`public/fonts/reader/SmileySans-OFL.txt` |
| 霞鹜文楷 LXGW WenKai | [lxgw/LxgwWenKai](https://github.com/lxgw/LxgwWenKai) v1.530 Regular，同上 | SIL OFL 1.1（保留字体名 霞鹜 / LXGW 等）；`public/fonts/reader/LXGWWenKai-OFL.txt` |
| 思源宋体 Source Han Serif CN（按需下载） | [adobe-fonts/source-han-serif](https://github.com/adobe-fonts/source-han-serif) release 分支 SubsetOTF/CN Regular；不随安装包分发，用户点击后下载到应用数据目录 `reader-fonts/`，按 `desktop/shared/reader-font-downloads.ts` 中的 SHA-256 校验 | SIL OFL 1.1（保留字体名 Source） |
| 思源黑体 Source Han Sans CN（按需下载） | [adobe-fonts/source-han-sans](https://github.com/adobe-fonts/source-han-sans) release 分支 SubsetOTF/CN Regular；同上 | SIL OFL 1.1（保留字体名 Source） |
| 霞鹜文楷 屏幕阅读版 LXGW WenKai Screen（按需下载） | [lxgw/LxgwWenKai-Screen](https://github.com/lxgw/LxgwWenKai-Screen) v1.530；同上 | SIL OFL 1.1（保留字体名 霞鹜 / LXGW 等） |
| 霞鹜臻楷 LXGW ZhenKai（按需下载） | [lxgw/LxgwZhenKai](https://github.com/lxgw/LxgwZhenKai) v0.827 Slab GB Regular；同上 | SIL OFL 1.1（保留字体名 霞鹜 / LXGW 等） |
| Lucide 图标 | 本机随工作区工具提供的 `lucide` 包，UMD 版，仅为离线设计预览 | ISC；`design/assets/Lucide-LICENSE.txt` |
| 十一家供应商与七份包内模型家族 Logo | [LobeHub Icons](https://github.com/lobehub/lobe-icons)，npm @lobehub/icons-static-svg@1.95.1；静态 SVG，无包代码执行 | MIT；`design/assets/providers/LICENSE.txt`；逐图来源/指纹/着色处理见 `design/provider-logo-provenance.json` 和 `design/model-logo-provenance.json`，Logo 商标仍属各供应商 |
| 温玉 SVG 与主题令牌 | `mySingleLive/xuanxiang.ink@55a62560dc4818143469abb12717a23c752ade8c` | 作者现有资产；指纹和复制方法见 `design/assets-provenance.json` |
| CodeMirror 6 与 Lezer（编辑器实时预览，docs/630） | npm `@codemirror/{state,view,commands,language,lang-markdown}`、`@lezer/{markdown,highlight,common}` 及其运行时依赖，随渲染层静态导出打包 | MIT；包内 `runtime-licenses/renderer/<包>@<版本>/` |
| Mermaid（Markdown 图表，docs/630） | npm `mermaid@12.4.1` 及其运行时依赖（d3、dagre-d3-es、cytoscape、elkjs、dompurify、khroma 等），随渲染层打包，离线渲染 | MIT；传递依赖为 MIT / ISC / BSD-3-Clause / Apache-2.0 / Unlicense，dompurify 按 Apache-2.0、elkjs 按 GPL-3.0-or-later 使用；逐包许可与指纹见 `runtime-licenses/renderer/inventory.json` |
| KaTeX（行内公式，docs/630） | npm `katex@0.18.11`，含字体，随渲染层打包 | MIT；`runtime-licenses/renderer/katex@0.18.11/` |

智谱 / Z.ai 本轮使用 [官方黑底圆角 SVG](https://z-cdn.chatglm.cn/z-ai/static/logo.svg)，与 [官网](https://chat.z.ai/) favicon及原 Web 来源相同。本地版保留可见图形与配色、去掉无用样式；未声明官方资源受 MIT 许可，品牌资产及商标仍属 Z.ai。处理方法与指纹见来源清单。

实现阶段新增依赖时扩展声明，并保存对应许可证。上游仓库本身的许可证不因本项目的许可证而改变。

Kimi 家族本轮使用 [Kimi 官网](https://www.kimi.com/) 引用的官方图标集合 KforKimi_f1 字形，以官网应用图标为配色参考，放在用户指定的黑底圆角块上。只提取静态矢量路径，不执行官方脚本；该品牌资产不声明 MIT 许可，来源和处理指纹见 model-logo-provenance.json。GPT 使用 LobeHub 包内的原单色路径。

安装包内运行资源的许可文本放在 `Contents/Resources/app/runtime-licenses/`（Windows 为 `resources/app/runtime-licenses/`）：NotoSansSC-OFL.txt、LobeHub-Icons-MIT.txt、Lucide-ISC.txt、Monaco-MIT.txt、Electron-MIT.txt、Electron-Chromium-LICENSES.html，以及 `renderer/` 下渲染层库（CodeMirror、Mermaid、KaTeX 及其依赖）的逐包许可文本与 `renderer/inventory.json`（由 `scripts/renderer-licenses.mjs` 按锁文件生成，未知许可或缺少许可文本时构建失败）。`provenance.json` 记录原资源路径、许可文本SHA256以及原温玉SVG指纹。官方 Z.ai/Kimi 品牌声明仍按上述来源，不因资源拷贝变更许可。

Sharp 的平台动态库及其依赖按各自许可发布，包内 `Sharp-libvips-THIRD-PARTY-NOTICES.md` 来自 [sharp-libvips v1.2.4 上游声明](https://github.com/lovell/sharp-libvips/blob/v1.2.4/THIRD-PARTY-NOTICES.md)；`provenance.json` 同时记录实际平台包版本与 `versions.json`。生产依赖自身的 LICENSE 保留在包内 `node_modules`。这份来源记录不代表已完成对全部第三方依赖的发行审核；完整对外发行许可核对仍属于发行前检查。
