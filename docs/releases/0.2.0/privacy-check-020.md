# 玄印写作 0.2.0 安装包隐私核对

2026-12-27。核对下列已构建文件，未发现本机个人作品、目录索引、用户配置或真实 API 凭据。此次检查没有读取本机作品库、改动成品、重新签名或对外发送文件。结论仅适用于所列摘要对应的文件。

| 文件 | SHA-256 |
| --- | --- |
| ShakeInk-0.2.0-mac-arm64.dmg | `f1df34c9bf6f8e41dbdba261c76f1bf346d66cc2bdc65ef230f65a5116b51157` |
| ShakeInk-0.2.0-mac-x64.dmg | `702681b5b40c6eec05453930284651c0df5588e852aee288f0b7715b7bc487ea` |
| ShakeInk-0.2.0-win-x64.exe | `1525b639777265e7fc70d1053c79b7d2802dee0bd8df1c29a87f305a330d060e` |
| ShakeInk-0.2.0-linux-x86_64.AppImage | `253a3f2cf0358ea8b6cd6c2d2215b1a03038c803ed86000294dcacf4323e7939` |
| ShakeInk-0.2.0-win-arm64.exe | `bf5dc77281f21820c0f77a0aca8a50aacf43ba6241f29743ea79edaf16cc1778` |
| ShakeInk-0.2.0-win-x64.exe.zip | `5ed560767896eab1b21696b744e1137ecd60d684ab6ee4cef9eb59c983533e82` |
| 归档.zip | `a0c5aeae521bd33f74ad84b7bf9f4254695d9247ee2cb5efafa0e7ee3429d9ef` |

## 实物检查

- 在独立临时目录中展开两份 DMG 的 HFS 文件系统、两份 Windows NSIS 及内嵌 7z、Linux AppImage 的 SquashFS。检查文件名、路径、二进制、静态资源、嵌套 gzip 和镜像数据。按截图可辨识标题片段检查多种文本编码及常见转义形式，未命中。不记录标题原文。
- 五份包各有 654 个非依赖项目文件（含 package.json），与[打包范围](../../../electron-builder.config.cjs)一致。逐份核对 71 张静态 PNG/SVG 和项目迁移文件的摘要。没有发现数据根指针、作品清单、用户状态、模型目录、草稿或个人数据库文件。名为 cookies 的依赖目录包含 HTTP 处理代码。凭据格式检测命中第三方文档示例和二进制库的格式标记，经复核均未发现密钥内容。
- 校验每个数据库种子的归档摘要及运行时指纹，分别在内存恢复。五份均无业务关系、额外数据库、自定义角色、额外模式或用户函数。参见[种子生成](../../../scripts/database-seed.mjs)。
- 两份 Windows ZIP 的三个 EXE 条目各与对应原包摘要相同，附加项均是 macOS 创建的 AppleDouble 来源元数据，未发现作品或应用配置。

## 首次启动与本机重装

复核[六台来宾验收](../../../release/0.2.0/verification/)与[原生 Windows ARM64 记录](../../../release/0.2.0/verification/native-audit.json)，安装文件摘要一致。六台首次主题场景均记录 0 部作品、0 个模型，另各有五次独立空目录启动通过。此次复核引用已有的同一批成品运行记录。

同一操作系统账户会[查找已有数据目录](../../../desktop/main/brand-startup-paths.ts)，重装后可能继续显示本地作品。分享安装包只需相应的 DMG、EXE 或 AppImage。请勿把本机数据目录或工作区一起打包。
