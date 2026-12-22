# 673　图谱姓名与关系名称验收

2026-12-22，macOS arm64、Node.js 24。见[技术方案](673-relationship-labels-plan.md)、[验收用例](673-relationship-labels-tests.md)及[实机画布](673-relationship-labels-evidence/expanded.png)。

## 修复与验证

- 原图谱的中心和外围姓名在密集模式最多占 4 个字宽，CSS 使用省略号。移除截断，按 Unicode 字素分行，头像、姓名行数和宽度一起参与避让。全景仍保留最多 64 位相关人物，窄栏会等比缩小，可展开或分组查看。浏览器用合成角色检查画布实际边界、文字完整性及与其他姓名、头像和关系标签的重叠。
- 打开可编辑的人物关系页或保存关系后，自动查找当前角色各方向有介绍且缺名的记录。手动名、已识别的加粗名称及空白介绍均跳过。列表介绍离开编辑焦点后再处理。沿用本机账户和作品的标签存储，已暂存的关系名称随其介绍提交或撤销。名称可改，不改写人物或关系介绍，不随作品跨设备同步。
- 使用已启用的默认文本模型。只把待补记录的双方姓名、介绍和批内编号传给模型。普通模型每批最多 8 条，原生 Ollama 逐条生成。校验唯一编号与 1–6 字中文称谓，信息不足时留空。无模型时提示配置。无效回复和服务失败可重试，原有手工编辑保留。
- 方案、用例与实现均经独立审核。先复现省略号及缺失的模型接口。审查后增加非法旧记录隔离、编辑失焦保护、拒绝编号及占位词、区分单批无效与服务不可用。双方同时查看同一条记录共用在途请求。
- 在[隔离 Electron 验收](../scripts/verify-relationship-labels.mjs)中创建一位中心人物和八位外围人物。初测本机 qwen2.5:0.5b 把 name 当成人名，校验拒绝写入。调整提示并将字段改为 relation。小模型合并提取时偶有编号正确但语义对应错误，改为原生 Ollama 逐条提取并由服务对应编号。复测一组同班求学和一组同办公室工作的合成关系，自动填入同学和同事，另六条已有名称保留。展开画布后再次核对全名，移除测试模型，离线重开后两个名称都在，原介绍保持不变。使用临时目录和本机回环模型。未操作用户作品库，未测试其他供应商的真实推理质量、Windows 和安装包。

## 测试结果

角色专项单元及集成 34/34，Chromium 28/28。浏览器使用真实组件、隔离接口与模型响应，集成覆盖真实生成校验与模拟供应商、PGlite 保存和重开。桌面构建、Next.js 生产构建及 TypeScript 检查通过。最终静态界面在本机 Electron 中再次完成真实 Ollama 测试，确认两个补填结果与离线重开。

全仓单元和集成在修改过程中以 Node 24、`--disable-wasm-trap-handler --import tsx --test --test-concurrency=4 --test-timeout=120000` 运行。报告 6474 项，6453 项通过、21 项失败，包含按文件统计的中止项。涉及本机回环、签名及主目录权限的 5 个失败项在沙箱外分别重跑，通过本地模型 9 项、图片资源等 37 项与作品入口 27 项。其余 8 个测试文件单独重跑 65 项，49 项通过，16 项仍失败。

这 16 项均在[此前的角色面板验收](667-character-panel-verification.md)中有记录，涉及世界观和导入提示 3 项、打包夹具 4 项、原生提示框清单 1 项、维护与迁移窗口测试 8 项。没有改动这些模块或用例。全仓未全部通过。

## 复跑

在桌面仓库使用 Node.js 24。实机脚本使用已运行的本地 Ollama 和已安装的 qwen2.5:0.5b，允许通过 `--endpoint` 指定其他回环端口。

```sh
node --disable-wasm-trap-handler --import tsx --test --test-concurrency=1 tests/unit/character-*.test.ts tests/unit/relationship-labels.test.ts tests/integration/character-{relations,writing}.test.ts
node --import tsx --test --test-concurrency=1 tests/browser/character*.test.ts tests/browser/arc-stage-chapter-picker.test.ts tests/browser/relationship-labels.test.ts
node scripts/build-desktop.mjs
env NEXT_TELEMETRY_DISABLED=1 node node_modules/next/dist/bin/next build
node scripts/verify-relationship-labels.mjs
```
