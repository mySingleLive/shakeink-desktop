# 689　人物描述中的换行与中文加粗

## 方案

在共用的 Lezer 语法中识别无属性的 br 和已有的成对行内格式标签，允许大小写和标签末尾的水平空白。避免单独一行的 br 被 HTMLBlock 吞入后续段落。换行节点在 CodeMirror 中使用原子替换并报告换行数，按原始源码范围定位。编辑和保存保留原标签。表格按相同白名单显示换行并保留编辑映射。未知 HTML、属性、脚本均维持原有安全边界。

在双星号紧邻中文标点和汉字时补充 CommonMark 的开闭判断。沿用原生强调配对，不改写字符串，不影响其他星号、英文和代码。独立方案审核要求清除格式保留换行，退格和移动不能拆开标签，白名单排除原型属性。

## 验收用例

- 复现两句加粗后紧接汉字、句间换行、中文引号、连续与独占行换行、后续标题。用真实 DOM 行坐标和样式验证预览、分屏、只读以及角色人物描述。代码视图逐字比对源码。查看时无暂存。
- 验证大小写、无属性格式标签、嵌套与取消加粗。验证转义、围栏、行内代码、未配对星号、英文、链接、三连星、未知标签及带属性标签，确保不执行脚本或请求远端。
- 验证光标跨越、退格、撤销与清除格式。表格检查显示与编辑后保留标签。隔离桌面窗口用临时人物描述复核显示和源文。

## 实施与独立审核

- 旧实现把换行作为 HTMLTag 原样显示。组合用例中预期的两处 StrongEmphasis 实际为零。独立用例审核补充了加粗边界、换行后的文字位置和 CRLF 撤销。
- 使用共用解析器识别无属性的 br、strong、b、em、i、u、del、s、mark。换行由编辑器创建固定元素，表格使用固定标签名，未将导入的标签原样写入 DOM。代码和转义内容维持原样。
- 独立代码审核复现了行首换行前无法输入、扩展汉字旁加粗失败以及单元格选区遗漏首尾换行。修正原子范围、码点匹配和选区映射后复核通过。复核补充的二次全选测试也先复现失败，现通过原始 DOM 文本和换行节点一起判定整格范围。

## 验证结果

相关单元和集成测试 223 项、Chromium 回归 338 项均通过。最后补充二次全选后，另行复跑 16 项换行、加粗、表格和剪贴板用例全部通过，与前一轮有重叠。Next 生产构建及类型检查通过。

macOS Electron 使用隔离临时作品打开人物描述，检查点击前后及切换模式后粗体范围、字重、换行位置和代码视图原始内容。宣纸和玄墨均通过，简介收起、自动高度、弧线及关系弹窗回归通过。未调用外部模型或修改用户书稿。

```sh
node --disable-wasm-trap-handler --import tsx --test --test-concurrency=2 --test-timeout=180000 tests/unit/{character*,relationship*,markdown*,selection-ai*}.test.ts tests/integration/{character*,relationship*,selection-ai-service,text-selection-ai}.test.ts
node --import tsx --test --test-concurrency=4 --test-timeout=180000 --test-force-exit tests/browser/{character-profile,markdown-live-*,markdown-selection-contrast}.test.ts
node --import tsx --test --test-concurrency=2 --test-timeout=180000 --test-force-exit --test-name-pattern='689|WB-108|WB-13[2-6]' tests/browser/markdown-live-{inline,table,clipboard}.test.ts
env NEXT_TELEMETRY_DISABLED=1 node node_modules/next/dist/bin/next build
node scripts/verify-character-panel.mjs --markdown --temporary-evidence
```
