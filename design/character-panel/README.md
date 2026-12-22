# 角色面板交互稿 v15

用浏览器打开[完整工作台](index.html)，无需启动服务。也可以直达[关系图谱](index.html#graph)、[64 人全景](index.html#many)或[关系列表](index.html#list)。旧版 compare.html 入口转到同一工作台。设计依据和现有字段限制见[调研文档](../../docs/667-character-panel-research.md)。

顶栏是审阅工具。**切换示例或重置会清空当前修改。** 切换主题、调整分栏、在标签间切换均保留本页修改。点击「人物关系」默认打开左侧「关系图谱」，右侧「关系列表」可连续编辑。切换视图也保留内容。

## v15　双向关系的两个名称与两份介绍

[直接打开师徒关系编辑窗](index.html#dual-relation)。沈听澜是谢无咎的「徒弟」，谢无咎是沈听澜的「师父」。两边各有一个名称输入框和一份 Markdown 介绍。

1. [名称不同](dual-edit.png)时，上行青绿箭头指向谢无咎，下行暖棕箭头指向沈听澜。把两个名称都改成「师徒」，预览会即时[合并成灰紫色双向标签](dual-same.png)。改动任一名称即可重新分行。
2. 保存后查看[图谱](dual-graph.png)、[详情](dual-detail.png)和[列表](dual-list.png)。两个标签始终相邻，翻页时也不会拆开。从任意一侧编辑，仍可修改两份介绍。
3. 切换到另一位角色的面板，检查两份记录是否仍属于正确的人。要只修改其中一侧，保持「双向关系」选中，直接编辑该侧的名称或介绍即可。

[宣纸主题](dual-edit.png) · [玄墨主题](dual-ink.png) · [窄窗口](dual-narrow.png)

## v14　直接切换关系方向

打开[「同窗」编辑窗](index.html#edit-relation)。在「关系方向」一行点选下列任意一项，也可用键盘左右方向键切换。关系图谱和关系列表里的新增、编辑共用这组控件。

| 方向 | 预览 | 操作 |
| --- | --- | --- |
| [本方发出](direction-forward.png) | 沈听澜 → 顾红绡 | 青绿，编辑沈听澜的介绍 |
| [对方发出](direction-back.png) | 沈听澜 ← 顾红绡 | 暖棕，编辑顾红绡的介绍 |
| [双向关系](direction-both.png) | 沈听澜 ↔ 顾红绡 | 双方分别命名和填写介绍，同名时显示灰紫双向标签 |

点「双向关系」后试着填写第二份介绍，切回单向再切回来，刚才的输入会保留。保存后可在[详情](direction-saved.png)中核对两个视角。已有双向关系改回单向时，如果另一份介绍有内容，保存前会[提示确认](direction-confirm.png)。取消或点窗外不会提交更改。

[玄墨主题](direction-ink.png) · [窄窗口](direction-narrow.png)

## v13　点击窗外关闭，移入悬浮卡继续阅读

1. 打开[关系图谱](index.html#graph)，依次悬停中央头像、外围头像和关系标签。摘要出现后，移到卡片里继续阅读。鼠标离开触发位置后有 360 毫秒移入卡片，进入后会一直显示。点击卡片可打开对应详情。
2. 在[64 人全景](index.html#many)里试着从顾红绡头像移入[人物悬浮卡](many-peek.png)，再从卡片移回头像。快速经过相邻标签不会马上换卡。[窄窗口](peek-narrow.png)里，卡片可显示在头像或标签上方或下方。
3. 点击详情浮窗外的任意位置关闭。点击「编辑」，改动关系名称后点窗外，会放弃本次改动并回到详情。删除确认、图片预览、AI 草稿等浮窗也可点窗外关闭。多个窗口叠放时，每次只关闭最上层。

## v12　列表和图谱共用关系操作

打开[关系列表](index.html#list)，以沈听澜和陆怀舟为例。

1. 点击陆怀舟卡片的[添加关系](add-multi.png)。在「关系方向」中选择「对方发出」，填写「旧友」与介绍。也可以从[顶部添加](list-direction.png)，先选择作品中的人物，再选方向。
2. 点「反感」旁的「编辑」，将[方向改为本方发出](list-switch.png)。上方标签立即更新箭头和配色，底部说明保存后由谁记录。点取消保留原方向。
3. 切换到「64 人关系图」，在列表中搜索「程雁」。[双向同门](relation-both.png)下的两份介绍各有编辑和删除按钮。点击任意一侧的垃圾桶，在[确认浮窗](list-delete.png)中核对记录人、方向和名称。删除其中一条后，共用标签变为剩余记录的单向标签。
4. 切到图谱，核对双方的标签及介绍。也可在[窄窗口](list-narrow.png)下查看操作入口。

方向按记录人分别计算。未建档人物只能接收本方发出的关系。每人最多写出 50 条，已满的一方仍能编辑或删除原有记录。

## v11　在图谱详情中管理关系

打开[关系图谱](index.html#graph)。点击陆怀舟的头像可以看人物简介和两人的所有关系，点击「暗恋」会先在[关系详情](graph-detail.png)中突出这一段。全景、分组和展开画布都可以直接操作。

1. 点[添加关系](graph-add.png)，选择「对方发出」，填写「故友」和介绍。保存后回到详情，图谱中多出一行指回沈听澜的标签。
2. 点「反感」右侧的[编辑](graph-edit.png)，将它改为「暗恋」。两条同名记录会合成一个[双向标签](graph-paired.png)，下方分别显示两人的介绍与操作。点取消或按 Esc 放弃草稿。
3. 点「故友」旁的垃圾桶，核对[删除确认](graph-remove.png)中的姓名和方向。确认后只移除该条记录。删掉两人间最后一条记录后，详情关闭，图谱移除连线，人物资料保留。
4. 选择「在列表中查看」可定位到对应记录。选择「打开角色面板」可从另一人的角度核对。也可以在[窄窗口](graph-narrow.png)中检查双向关系的编辑入口。

## v10　人物描述与上下板块对齐

打开[人物描述](index.html#person)，上下滚动可对照「角色简介」和「外貌与衣着」。正文与简介共用左边界，展开的简介、人物描述和下方资料共用左右边界。卡片左右内边距按面板宽度在 15、18、24px 之间切换。引用和列表保留内部缩进。

[上下板块对照](description-alignment.png) · [常规分栏](description-preview.png) · [展开工作区](description-wide.png)

## v9　先看人物，再读关系

打开[关系图谱](index.html#graph)。中央头像和姓名最大，外围人物姓名比关系标签大。淡色连线只做连接，箭头保留在标签中。初次打开不预选外围人物，移到头像或标签上时突出这一条线。

| 方向 | 颜色 | 核对示例 |
| --- | --- | --- |
| 本方发出 | 青绿 | 沈听澜对顾红绡的「喜欢」「同窗」「敌对阵营」三行同色。单行「挚友」也沿用青绿 |
| 对方发出 | 暖棕 | 陆怀舟的「反感」和温行简的「暗中关注」都指回沈听澜 |
| 双向关系 | 灰紫 | [64 人全景](index.html#many)中搜索「程雁」，双方明确写了「同门」 |

[宣纸图谱](graph-preview.png)和[玄墨图谱](graph-ink.png)都按当前中心角色判断方向。换到对方的面板，单向标签会按新的视角换色，平移或缩放画布不会改变含义。全景缩到较小时，悬停或用 Tab 聚焦头像可在[悬浮卡](many-peek.png)中按正常字号核对姓名及关系。

## 从列表编辑关系

打开[关系列表](index.html#list)，也可以在顶栏选择「关系列表」。[宣纸](list-paper.png)和[玄墨](list-ink.png)下，列表、图谱、悬浮卡和详情浮窗共用关系名称和颜色。列表左侧固定为当前人物，右侧为相关人物，箭头仍在标签内。

1. 点「暗恋」标签或同行的「编辑」，在[编辑关系浮窗](relation-edit.png)中改名或修改 Markdown 介绍。预览会展示两人、方向和新标签。用「取消」或 Esc 放弃本次修改。
2. 把「暗恋」改为「倾心」，点「保存修改」。回到[关系图谱](relation-result.png)核对「倾心」和「反感」。编辑介绍不会改动名称或颜色。
3. 点「反感」旁的「编辑」，浮窗提示[正在编辑陆怀舟的记录](relation-reverse.png)。保存后可从陆怀舟的角色标签反向核对。只读作品保留标签和介绍，隐藏所有编辑入口。
4. 在「64 人关系图」中搜索「程雁」，切到列表。[同门](relation-both.png)下两人的记录各有一组编辑和删除按钮。把其中一条改名为「故交」，图谱会分成青绿、暖棕两行。恢复同名后重新共用灰紫色标签。

每侧的名称可留空或填写最多 6 字。颜色由记录方向决定。每条介绍独立计数，最多 500 字，正文可用预览、源码和分屏编辑。当前审核稿的修改仅保留在这个页面中，刷新、重置或切换示例会恢复初始内容。

## 同一对人物的多段关系

[进入关系图谱](index.html#graph)，先看右上方的陆怀舟，再看正右方的顾红绡。[宣纸示例](graph-preview.png)和[玄墨示例](graph-full.png)都使用同一套布局。

| 人物 | 关系标签 | 可以核对的交互 |
| --- | --- | --- |
| 沈听澜与陆怀舟 | 「暗恋」从沈听澜指向陆怀舟，「反感」从陆怀舟指回沈听澜。两行共用一个外框 | 悬停「暗恋」查看摘要。点击后[高亮这一段](graph-detail.png)，可直接编辑，也可在列表中定位到沈听澜的记录 |
| 沈听澜与顾红绡 | 「喜欢」「同窗」「敌对阵营」三行箭头都指向顾红绡，均为青绿 | 点「同窗」进入详情，修改这段正文，确认另两段不受影响 |
| 沈听澜与程雁 | 在[64 人全景](index.html#many)中搜索「程雁」。双方都写了「同门」，用一个双向箭头 | 打开「同门」查看两人的原文。列表仍分别保留两条记录 |

点人物卡片上的[添加关系](add-multi.png)会固定当前两人。没有名称时用「本方记录」或「对方记录」，同方向的未命名记录按序区分。最多五行直接展示，更多时在[标签框内翻页](multi-page.png)，每页四行。框内同方向的标签用同一种颜色。方向由箭头和详情中的人物姓名说明。

[全景](many-expanded.png)与[分组](groups-expanded.png)共用标签和悬停、点击行为。标签组的中心落在连线中段或稍靠外围人物，箭头随连线旋转。连线本身不带箭头。悬停头像或任一行可突出整条线。窄窗口中可点「展开画布」或放大阅读。

## 审阅路径

| 查看内容 | 操作 |
| --- | --- |
| 工作台与主题 | 用顶栏的太阳、月亮或显示器按钮切换[宣纸](identity-preview.png)、[玄墨](themes-preview.png)和跟随系统。左下角也能切换明暗。拖动分隔线调整宽度。收起目录、点击内容标签栏的放大按钮，可集中查看[整幅图谱](graph-full.png)。窄窗可切到「实际大小」。 |
| [人物描述](description-preview.png) | 在「身份 · 外在」点击「人物描述」，阅读小传。点正文可改字，悬停或聚焦后可切换代码、分屏和预览。选择「外部导入」检查带表格的长文。 |
| [长简介](long-preview.png) | 选择「长简介」，点「展开全文」或「编辑简介」。另选「超长导入」检查超出 300 字时的全文保留与提示。 |
| 头像与立绘 | 点击固定栏或关系列表的头像看[头像大图](avatar-preview.png)。点击身份卡插画看[立绘大图](portrait-preview.png)。从浮窗进入相应图片标签，再点原角色标签返回。 |
| [弧线](arc-preview.png) | 点击阶段标题或「展开编辑」，可同时展开多张，或点击「全部展开」。空白的新增草稿收起时放弃。 |
| [关系图谱](graph-preview.png) | 拖动画布，滚轮在指针附近缩放。点下方百分比复位。悬停[人物头像](hover-preview.png)或[关系标签](edge-preview.png)看摘要。点击查看[详情](graph-detail.png)，可添加、编辑或删除关系，也可以打开角色面板或定位至列表。未建档的关系不提供角色跳转。 |
| [64 人宣纸](many-paper.png) / [64 人玄墨](many-ink.png) | 选择「64 人关系图」。全景同时显示每名人物和对应关系标签。点[展开画布](many-expanded.png)可临时使用整个窗口，Esc 恢复分栏。可按记录方向筛选、搜索姓名或介绍。点头像进入详情，再点「分组查看」，在连线上阅读该组的标签。 |
| 键盘 | 在页签用方向键、Home、End 导航。画布聚焦后用方向键平移、加减键缩放、0 复位。Tab 切换人物和关系标签，Enter 打开详情，Esc 关闭。 |

所有角色与对话均为虚构。HTML 使用本仓的 marked 与 DOMPurify（随附许可证）、[图表脚本](../markdown-wysiwyg/mermaid.LICENSE)、[图标及主题](../assets-provenance.json)。富文本转回源码仅模拟编辑体验。角色标签及图片页跳转仅在本页内演示，不接入真实作品、上传、裁剪、AI、保存或删除功能。正式实现需复用应用现有 React 工作台、MarkdownEditor 与 CharacterImagePanel。演示外壳、示例数据和素材不进入产品。

## 示例插画

[cast.png](cast.png) 由内置 image_gen 生成，原图在本目录保存。仅以 CSS 取景模拟不同头像与立绘。最终提示词如下。

Create one landscape 3:2 illustration, a seamless illustrated character atlas for an original Chinese wuxia novel. Precise panel layout with zero margins, no dividers, no text. The LEFT HALF of the entire canvas is ONE tall, detailed painting taking up 50% of width, full height. The RIGHT HALF is tiled 2 columns × 3 rows with SIX equal separate headshot close-ups, edge to edge. Total seven panels. Exquisite Chinese ink wash and watercolor on warm ivory paper, delicate sharp slightly stylized manhua faces and expressive eyes, sweeping rich brush strokes, luminous light on faces, deeply saturated pools of dark indigo ink, dusty jade and small vermilion accents. Professional premium novel cover finish, atmospheric, elegant. No characters, letters, signatures, text, logos, borders or seals anywhere.
LEFT HALF main painting: an adult female wandering swordswoman age 26, black hair in high ponytail with streaming cinnabar ribbon, calm intense gaze turned slightly to the left, vivid jade earring. Beautiful nuanced face near horizontal center of her panel at 30 percent down. White layered hanfu with dark ink teal flowing outer robe, one sheathed Chinese straight sword, belt in red, waist up, figure fills artwork. Behind, misty distant painted mountains, pine trees and a flying crane, strong sense of wind. Upper edges fade to cream paper. RIGHT HALF: six unique adult East Asian people, beautifully drawn individual tightly cropped face portraits, each face large and centered in its rectangle, each with a different soft watercolor wash background. Top row: handsome smiling male scholar in his late twenties in pale blue with a silver hair crown on misty blue, female mercenary in her thirties in red clothes and a red headband on salmon. Middle row: stern elderly man with white hair in a bun and long white beard on ochre, refined young female healer in jade robes with loose hair and flower hairpins on green. Bottom row: scarred rugged middle aged bearded male general in armor on gray, mysterious elegant young man with raven hair in black and purple on lavender. Exact rectangular contact sheet composition above, clean crops.

## HTML 离线复查

使用 Playwright 在离线 Chromium 中从本地文件打开原型。检查范围仅限 HTML 设计稿，产品代码、数据库读写和目标系统验收均留到审核通过后。

- 检查了 390、720、1024、1100、1210、1280 和 1440px 视口下的五个页签、关系列表和图谱。包含工作台缩放及实际大小，检查了分栏与主要操作区的横向溢出、节点边界及其中心是否可点击。
- 验证了宣纸、玄墨、跟随系统的明暗切换，头像与立绘两条跳转、只读隐藏入口、长简介收放、超限保留、人物描述和关系介绍随内容增减高度、能力页 Mermaid 以及四张弧线卡分别展开和全部展开。
- 验证了人物与关系悬浮摘要、详情、画布平移与缩放、键盘操作、跨角色返回位置、列表修改及反向查看、未建档人物、64 人分组筛选、临时添加第 65 人之后的翻页和搜索。
- v4 复查了首次进入人物关系的默认视图、按钮顺序，以及 64 人全景在普通与展开画布下的标签数量、可见性、重叠及点击位置，覆盖 390、720、1030、1210、1280 和 1440px 视口。窄分栏总览字号较小，可展开画布或用滚轮放大。
- v7 在离线 Chromium 中逐一比对了 64 人全景和 11 个分组的 77 行标签与 78 条原始记录。方向、颜色和名称一致，64 条连线均无箭头。验证了逐行悬停、点击、定位本方与对方记录、反向查看、连续添加、单条删除、标签内翻页、导入样例和只读模式。
- v7 对 390、720、1030、1210、1280、1440、1680、1920px 八种视口做了 242 次布局检查，另用每人七段关系的临时数据检查了 104 个布局。检查项包括头像、姓名、标签边界及重叠和按钮中心命中。窄窗下全景缩放后的字号偏小，阅读可用展开画布、分组和局部缩放。
- v8 逐一比对宣纸、玄墨两种主题中列表与图谱的 77 个标签，核对了名称、方向图标、文字色和底色。验证了单段改名、修改 Markdown 介绍、取消、编辑反向记录、跨人物查看、同名关系分行与重合、搜索、超限提示、换人和只读限制。
- v8 复查了 320、360、390、720、1000、1200、1220 和 1440px 视口下的列表、编辑浮窗、长人名和分屏编辑区，检查未发现横向溢出。
- v9 重新检查了 64 人全景、11 个分组和关系列表。同一主题下，77 行标签的文字色、底色和方向图标一致，三种方向各有一种配色。两种主题中标签均小于对应人物姓名，常态标签的实测文字与背景对比度均高于 4.5∶1。
- v9 重新执行了 242 个布局检查和 104 个多段关系布局检查，未见标签、头像和姓名重叠或超出画布。已验证窄窗下的人物悬浮卡、同名关系分合、切换角色及编辑浮窗。
- v10 检查了 320 至 1680px 窗口下的 23 组布局，覆盖原创角色、展开的长简介和外部导入内容。未发现正文边界错位或面板横向溢出。另在 1440px 窗口下确认了代码、分屏、预览三种模式的编辑区与下方编辑区等宽且左右对齐。
- v11 检查了头像与标签两条入口、正反向添加、双向记录分合、逐条编辑和删除、取消、只读与未建档场景。核对了图谱、列表、对方角色的同步，以及 64 人全景和分组下的画布位置与分页。另在 320 至 1680px 的 8 种窗口宽度下复查了详情、添加、编辑、删除确认共 32 组布局，未发现横向溢出。
- v12 在离线 Chromium 中检查了工具栏和人物卡片的方向选择、两侧记录的新增与编辑、调整记录归属、只删双向中的一条、取消、搜索、只读、未建档与每位记录人的 50 条上限。核对了图谱、列表和两人角色标签中的内容与方向。另在 320 至 1440px 的 8 种窗口宽度下检查了 48 组列表和浮窗布局，未发现横向溢出。
- v13 在离线 Chromium 中检查了图片、角色操作、草稿、属性、弧线、关系详情及增删改浮窗的外部点击关闭，含插入图表时的嵌套取消与从窗内拖到窗外松开。另模拟浏览器不支持原生外部点击关闭时的处理。9 组鼠标路径覆盖中心与外围头像、关系标签、64 人全景、分组、窄窗口。验证了移入、停留、移回、掠过邻近标签、退出、点击卡片和键盘打开详情。
- v14 用离线 Chromium 检查了三种方向的鼠标及键盘切换、两份 Markdown 的独立计数、切换保留草稿、单向转换确认、双向改名、未命名双向关系、跨角色查看、每位角色发出的关系数量上限和只读模式。宣纸与玄墨各覆盖 320 至 1440px 的 9 种宽度，三种方向共 54 组布局，未发现方向文字截断或窗口横向溢出。
- v15 用离线 Chromium 验证了双向关系两组名称和介绍的独立修改、同名合并、异名分行、取消、单侧删除、跨人物查看和重复名称的配对。检查了标签翻页、64 人全景与分组、双侧名称校验及 Markdown 超限。宣纸、玄墨下的 9 种窗口宽度、3 种方向共 54 组布局均通过。
