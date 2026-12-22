import {test} from 'node:test'
import assert from 'node:assert/strict'
import {repairFlowchartLabels,repairSequenceParticipants,repairBlockLabels} from '../../src/components/editor/live/diagram-text'

test('653 quoted flowchart nodes keep direction, labels and repeated identities without taking existing ids',()=>{
 const graph='flowchart LR\n"甲" -->|"路"| "乙"\n"乙" -. "回程" .-> "甲"\nquoted1 "同名" --> B "同名"'
 assert.equal(repairFlowchartLabels('graph LR\n"甲" -->|"路"|"乙"'),'graph LR\nquoted1["甲"] -->|"路"| quoted2["乙"]')
 const output=repairFlowchartLabels(graph)
 assert.ok(output)
 assert.match(output,/quoted2\["甲"\] -->\|"路"\| quoted3\["乙"\]/)
 assert.match(output,/quoted3\["乙"\] -\. "回程" \.-> quoted2\["甲"\]/)
 assert.match(output,/quoted1\["同名"\] --> B\["同名"\]/)
})
test('653 no guessed recovery of other languages, active syntax, partial diagrams or already complete labels',()=>{
 for(const input of ['graph TD\nA["甲"] --> B["乙"]','mindmap\n"甲" --> "乙"', 'flowchart LR\n%%{init:{}}%%\n"甲" --> "乙"',
 'flowchart TD\n"甲" --> "乙"\nclick A "url"','flowchart LR\n"<img>" --> "乙"','graph LR\n"甲" --> "乙"\nA ---','graph LR\n"甲" --> "乙"; style A fill:red']){
  assert.equal(repairFlowchartLabels(input),undefined)
 }
})

test('653 labelled IDs must have a consistent definition and inner quotes stay visible',()=>{
 assert.equal(repairFlowchartLabels('graph LR\nA "甲" --> B\nA "乙" --> C'),undefined)
 assert.equal(repairFlowchartLabels('graph LR\nA["甲"] --> B\nA "乙" --> C'),undefined)
 assert.equal(repairFlowchartLabels('graph LR\nA "甲" -->|途中"| B\nA "甲" --> C'),'graph LR\nA["甲"] -->|途中| B\nA["甲"] --> C')
 assert.equal(repairFlowchartLabels('graph LR\nA -->|"位置"附近 "入口"| B'),'graph LR\nA -->|"#quot;位置#quot;附近 #quot;入口#quot;"| B')
})
test('653 stray closing parenthesis after a complete rectangular node is not part of its label',()=>{
 assert.equal(repairFlowchartLabels('graph TD\nA["甲（旧）"]) --> B["乙"]'),'graph TD\nA["甲（旧）"] --> B["乙"]')
 assert.equal(repairFlowchartLabels('graph TD\nA(["甲"]) --> B'),undefined)
 assert.equal(repairFlowchartLabels('graph TD\nA["甲"])) --> B'),undefined)
})
test('654 preserve ids for attached quotes, wrapped destinations and a stray editor language prefix',()=>{
 assert.equal(repairFlowchartLabels('flowchart LR\nA"左" --> B"右"'),'flowchart LR\nA["左"] --> B["右"]')
 assert.equal(repairFlowchartLabels('flowchart LR\nA -->|"行进"|\n B["目的地"]'),'flowchart LR\nA -->|"行进"| B["目的地"]')
 assert.equal(repairFlowchartLabels('textmate flowchart LR\nstart1["合成"] --> dest["验证"]'),'flowchart LR\nstart1["合成"] --> dest["验证"]')
 for(const s of ['textmate flowchart LR\nclick X "url"','textmate mindmap\nA --> B','unknown flowchart LR\nA --> B','graph LR\nA -->|走|\nB --> C','flowchart LR\nA"甲" --> B\nA"乙" --> B','graph LR\nA -->|"走"|'])assert.equal(repairFlowchartLabels(s),undefined)
})

test('655 simple edges retain Chinese names, identity, orientation, line styles and literal labels',()=>{
 const input='flowchart RL\n甲·乙 -->|同伴、同事| 丙·丁\n丙·丁 --- 甲·乙\n甲·乙[甲·乙] ==>|"你好"| 丙[丙]\n丙 -.-> person1["丁"]'
 const result=repairFlowchartLabels(input)
 assert.equal(result,'flowchart RL\nperson2["甲·乙"] -->|同伴、同事| person3["丙·丁"]\nperson3["丙·丁"] --- person2["甲·乙"]\nperson2["甲·乙"] ==>|"你好"| person4["丙"]\nperson4["丙"] -.-> person1["丁"]')
 assert.equal(repairFlowchartLabels(result),undefined)
 assert.equal(repairFlowchartLabels('graph TB\n  甲·乙 --> B同学\n  B同学 --- 甲·乙'),'graph TB\n  person1["甲·乙"] --> person2["B同学"]\n  person2["B同学"] --- person1["甲·乙"]')
 for(const bad of ['甲··乙 --> 丙','甲·乙 --> 丙\n甲·乙[同名] --- 丁','甲·乙 --> 乙\nclick 甲 "evil"','甲·乙 -->|<script>| 乙','甲·乙 -->|同伴| 乙; linkStyle default','甲·乙 -->|%%| 乙','甲·乙 --> 乙\nA ---']){
  assert.equal(repairFlowchartLabels('graph TD\n'+bad),undefined,bad)
 }
})

test('655 only an unambiguous wrong edge terminator is changed, leaving ordinary chains byte for byte',()=>{
 const source='flowchart LR\n  A["甲"] -->|"相识"] B["乙/丙"]\n  C --> D["丁"] --> E["戊"]'
 assert.equal(repairFlowchartLabels(source),source.replace('"相识"]','"相识"|'))
 const multiple=source+'\n  B -.->|"旧识"] E'
 assert.equal(repairFlowchartLabels(multiple),multiple.replaceAll('识"]','识"|'))
 for(const bad of ['A -->|"相识"]','A -->|相识] B','A -->|"相识"]] B','A -->|"相识"] B\n%%{init:{}}%%','A -->|"相识"] B\nclick B "url"','A -->|"相识"] B\nC --> D -->','A -->|"相识"] B\nC["<img>"] --> D','A -->|"相识"] B\nA["已知"] --> A["冲突"]']){
  assert.equal(repairFlowchartLabels('flowchart LR\n'+bad),undefined,bad)
 }
})

test('655 sequence repair only changes leading translated participant declarations',()=>{
 const input='sequenceDiagram\r\n  参与者 甲\r\n  参与者 乙\r\n  participant 丙 as 丁\r\n  甲->>乙: 问好\r\n  乙-->>甲: 回答参与者 甲'
 const repaired=input.replaceAll('  参与者 ','  participant ')
 assert.equal(repairSequenceParticipants(input),repaired)
 assert.equal(repairSequenceParticipants(repaired),undefined)
 for(const line of ['%%{init: {}}%%','link 甲: bad @ https://example.org','乙-->>甲: <script>','参与者 甲 as 其他人','参与者','乙-->>甲: 未完; click 甲','乙-->>甲: ','activate 甲','甲->>乙']){
  assert.equal(repairSequenceParticipants(input+'\n'+line),undefined,line)
 }
 assert.equal(repairSequenceParticipants('sequenceDiagram\n参与者 甲'),undefined)
 assert.equal(repairSequenceParticipants('graph LR\n参与者 甲\n甲->>乙: 说话'),undefined)
})

test('656 compact labelled links retain direction, separate node identities and readable labels',()=>{
 const compact='flowchart LR\n甲-->|同行、同事|乙·丙\n乙·丙-->|同行|甲'
 assert.equal(repairFlowchartLabels(compact),'flowchart LR\nperson1["甲"] -->|同行、同事| person2["乙·丙"]\nperson2["乙·丙"] -->|同行| person1["甲"]')
 assert.equal(repairFlowchartLabels('flowchart LR\n甲·乙 -- 同伴、同事 --> 丙'),'flowchart LR\nperson1["甲·乙"] -- 同伴、同事 --> person2["丙"]')
 const rect='graph TD\nA["甲"] -->|"流程"| B["乙"}\nB --> C["丙"]'
 assert.equal(repairFlowchartLabels(rect),rect.replace('"乙"}','"乙"]'))
 for(const bad of ['甲·乙 -- 同伴\n 丙','甲·乙<--|同伴|丙','甲·乙--->|同伴|丙','甲·乙 -- 同伴 \\n 丙','A-->|流程|','A --> B{"乙"}','A --> B["乙"} -->','A --> B["乙"}<|--','A --> B["乙"}\nclick A "x"','甲·乙-->|<b>|丙','A --> B乙"}']){
  assert.equal(repairFlowchartLabels('graph LR\n'+bad),undefined)
 }
})

test('661 plain flowchart fallback keeps both arrowheads and both label components',()=>{
 const arrows='flowchart LR\n  A[码头] --> B[东门]<-- --> C[西门]\n  B --> D[仓库]'
 const pair='flowchart TD\nA["起点"] --> B["北岸", "车站"]\nB --> C["渡口"]'
 assert.equal(repairFlowchartLabels(arrows),arrows.replace(']<-- -->','] <-->'))
 assert.equal(repairFlowchartLabels(pair),pair.replace('北岸", "车站','北岸, 车站'))
 for(const text of [
  arrows.replace(' C[西门]',''),arrows.replace(']<-- -->','] <-->'),arrows.replace(' C[西门]',' C[西门] <script>'),
  arrows.replace('C[西门]','B[西门]'),arrows.replace('B[东门]','B[[东门]]'),arrows+'\nclick A "url"',
  arrows.replace('D[仓库]','D[https://example.org]'),pair.replace('北岸','https://example.org'),
  pair.replace('车站','<img>'),pair.replace('车站','x", "y'),pair.replace('C["渡口"]','B["不同"]'),
 ])assert.equal(repairFlowchartLabels(text),undefined)
})

test('662 plain block labels are quoted only in complete, bounded grids',()=>{
 const block='block-beta\r\ncolumns 2\r\n  A[东站]\r\n  B[12号站]'
 const expected=block.replace('东站','"东站"').replace('12号站','"12号站"')
 assert.equal(repairBlockLabels(block),expected)
 assert.equal(repairBlockLabels(expected),undefined)
 for(const bad of ['A[重名]','end[保留字]','B[残缺','B[ ]','B[嵌套[文字]]','B[甲] C[乙]','B[<img>]','B[指令];click A','B[网址https://example.org]','B["乙"]','B[用] --> A','B['+'写'.repeat(161)+']']){
  assert.equal(repairBlockLabels(block.replace('B[12号站]',bad)),undefined,bad)
 }
 for(const bad of ['columns 0','columns 3','columns 2;','columns 12','%%{init:{}}%%'])assert.equal(repairBlockLabels(block.replace('columns 2',bad)),undefined)
})

test('662 colon declarations leave all message text, arrows and literal recipients untouched',()=>{
 const seq='sequenceDiagram\n  参与者: 甲\n  参与者: 乙\n  甲->>乙: 参与者：来信\n  乙-->>参与者: 归档'
 const expected=seq.replaceAll('  参与者: ','  participant ')
 assert.equal(repairSequenceParticipants(seq),expected)
 assert.equal(repairSequenceParticipants(expected),undefined)
 for(const bad of ['参与者: 甲','参与者: end','participant 乙','参与者:','参与者: 乙 as 丁','参与者: 乙;','参与者: 乙\n  alt']){
  assert.equal(repairSequenceParticipants(seq.replace('参与者: 乙',bad)),undefined,bad)
 }
 for(const extra of ['\n丙->>甲: https://example.org','\n乙->>甲: ','\n参与者: 丙','\nclick A','\nloop','\n%%{init:{}}%%'])assert.equal(repairSequenceParticipants(seq+extra),undefined)
})

test('662 a single plain statement with two aliases is displayed as a note without inventing a message',()=>{
 const pair='sequenceDiagram\nparticipant 甲 as 左侧\nparticipant 乙 as 右侧\n'
 const text='交接已结束，各自离开。'
 const expected=pair+'Note over 甲,乙: '+text
 assert.equal(repairSequenceParticipants(pair+text),expected)
 assert.equal(repairSequenceParticipants(expected),undefined)
 for(const bad of ['交接尚未结束',text+text,'甲->>乙: 到达。','参与者: 甲。','participant 丙 as 中间\n'+text,'说明; click A。','<b>内容。</b>','甲。乙。','甲：乙。','%% 指令。']){
  assert.equal(repairSequenceParticipants(pair+bad),undefined,bad)
 }
 for(const bad of ['甲','end','甲,丙','乙 as 中','<img>'])assert.equal(repairSequenceParticipants(pair.replace('乙',bad)+text),undefined)
})

test('663 preserve internal spaces in Chinese sequence messages without admitting commands',()=>{
 const seq='sequenceDiagram\n  参与者: 甲\n  参与者: 乙\n  甲->>乙: 北岸  公馆 已归档'
 assert.equal(repairSequenceParticipants(seq),seq.replaceAll('  参与者: ','  participant '))
 for(const bad of ['   ','\t','甲\t乙','甲\nclick A','甲;点击','甲 end','甲 %%'])assert.equal(
  repairSequenceParticipants(seq.replace('北岸  公馆 已归档',bad)),undefined)
})

test('664 display a quoted rectangular node closed with a full-width bracket',()=>{
 const graph='flowchart LR\nA["港口"］--> B["船厂"]\nB--> C["仓库"]'
 assert.equal(repairFlowchartLabels(graph),graph.replace('］',']'))
 for(const bad of [graph+'\nclick A "url"',graph+'\nB["另一处"]--> C',graph.replace('港口','<script>'),graph.replace('］','］］'),graph.replace('A[','A('),graph.replace('］','')])
  assert.equal(repairFlowchartLabels(bad),undefined)
})

test('664 keep the two visible lines in a split label and reject any other markup',()=>{
 const first='flowchart LR\n  A[行程] --> B[停靠：港口]<br>甲站/乙站]\n  B --> C[终点]'
 assert.equal(repairFlowchartLabels(first),first.replace('[停靠：港口]<br>甲站/乙站]','["停靠：港口\n甲站/乙站"]'))
 assert.equal(repairFlowchartLabels(repairFlowchartLabels(first)!),undefined)
 for(const bad of [first.replace('停靠：港口','/入口/'),first.replace('停靠：港口','   '),first.replace('甲站/乙站','   '),first.replace('行程','/行程/')])assert.equal(repairFlowchartLabels(bad),undefined)
 for(const bad of ['<BR>','<br/>','<br onclick="alert()">','<br><br>','<img>','<br>-->', '<br>[['])assert.equal(repairFlowchartLabels(first.replace('<br>',bad)),undefined)
 for(const bad of ['click A "url"','A[冲突] --> B','A --> C[<img>]','A --> D[[嵌套]]','A[行程] --> B[冲突]'])assert.equal(repairFlowchartLabels(first+'\n'+bad),undefined)
})
test('664 remove an extra terminal close only for a previously defined plain target',()=>{
 const graph='graph TD\nA[河岸] --> B[出发]\nA --> C[船厂]\nB --> C]'
 assert.equal(repairFlowchartLabels(graph),graph.slice(0,-1))
 for(const bad of ['B --> Z]','B --> C]]','B --> C[[船厂]]','B --> C] %%','B --> C] --> A','B --> Z[未定义]]'])assert.equal(repairFlowchartLabels(graph.replace('B --> C]',bad)),undefined)
})
test('664 compact block rows must form a complete rectangular grid',()=>{
 const block='block-beta\ncolumns 3\nA[甲] B[乙] C[丙]\nD[丁] E[戊] F[己]'
 assert.equal(repairBlockLabels(block),block.replace(/\[(.)\]/gu,'["$1"]'))
 assert.equal(repairBlockLabels(repairBlockLabels(block)!),undefined)
 for(const bad of [block.replace('3','2'),block.replace('E[戊] ',''),block.replace('D[丁] E[戊] F[己]','A[重复] B[列] C[名]'),block.replace('F[己]','F[<标签>]'),block.replace('A[甲]','A[[甲]]'),block.replace('B[乙]', 'click A "url"')])assert.equal(repairBlockLabels(bad),undefined)
})
test('665 a lone extra bracket on a plain branch is recoverable only with a distinct parallel rectangle',()=>{
 const graph='flowchart TD\nA[河岸] --> B[出发]\nB --> C[港口]]\nB --> D[北岸]'
 const fixed=graph.replace('港口]]','港口]')
 assert.equal(repairFlowchartLabels(graph),fixed)
 assert.equal(repairFlowchartLabels(fixed),undefined)
 for(const other of ['A --> D[北岸]','B --> C[港口]','B --> D[北岸]]','B --> D[[北岸]]','B --> C[重名]','B --> D[<b>]','B --> D[北岸]\nclick A "url"','B --> D[北岸]\nD --> C]'])
  assert.equal(repairFlowchartLabels(graph.replace('B --> D[北岸]',other)),undefined)
 for(const label of ['C[[港口]]','C[港口]]]','C[]]','C[ /港口/ ]]','C[港口]] %%','C[港口]] --> D'])
  assert.equal(repairFlowchartLabels(graph.replace('C[港口]]',label)),undefined)
})
test('665 only close plain rectangular labels, preserving every node and arrow',()=>{
 const quoted='flowchart LR\nA["【港口】"］--> B["船厂"]'
 assert.equal(repairFlowchartLabels(quoted),quoted.replace('］',']'))
 const graph='flowchart LR\nA[北港】 --> B[南岸】\nB --> C[仓库】\nC --> B'
 const fixed=graph.replaceAll('】',']')
 assert.equal(repairFlowchartLabels(graph),fixed)
 assert.equal(repairFlowchartLabels(fixed),undefined)
 for(const target of ['C[【仓库】]','C[[仓库】]','C[/仓库/】','C[<仓库>】','C[ 】','C[仓库】]','C[仓库】 --> A','B[仓库】','C[仓库】\nclick A','C[仓库】\nC --> B]']){
  assert.equal(repairFlowchartLabels(graph.replace('C[仓库】',target)),undefined,target)
 }
})
test('665 only a reciprocal second message can confirm a localized first message prefix',()=>{
 const seq='sequenceDiagram\n  参与者：甲方->>乙方：参与者：到港\n  乙方-->>甲方: 收件\n  甲方->>丙方: 参与者：回信'
 const fixed=seq.replace('参与者：甲方->>乙方：','甲方->>乙方:')
 assert.equal(repairSequenceParticipants(seq),fixed)
 assert.equal(repairSequenceParticipants(fixed),undefined)
 for(const other of ['乙方-->>丙方: 收件','乙方-->>甲方: ','参与者：乙方','甲方->>乙方: 收件','丙方-->>甲方: 收件\n乙方-->>甲方: 收件','乙方-->>甲方: <br>','乙方-->>甲方: 收件\nclick A']){
  assert.equal(repairSequenceParticipants(seq.replace('乙方-->>甲方: 收件',other)),undefined,other)
 }
 assert.equal(repairSequenceParticipants(seq.replaceAll('甲方','乙方')),undefined)
 assert.equal(repairSequenceParticipants(seq.replace('收件',' '.repeat(2000)+'收件')),undefined)
})
