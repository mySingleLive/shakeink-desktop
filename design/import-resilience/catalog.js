// All summaries and source references below belong to the fictional review data.
const settingCatalogs={
 17:['主题','Compass','归乡与选择|航路的代价|旧秩序的裂痕','核心主题|次要主题|次要主题','层次'],
 18:['文风','Feather','有限视角|听觉描写|短句与留白|海港用语','叙述视角|感官描写|叙事节奏|语言特色','维度'],
 19:['金手指','Sparkles','辨潮之耳|回声定位|失声的代价','核心能力|衍生能力|限制','能力类型'],
 20:['爽点','Sparkles','雾中夺旗|酒馆对质|重开潮门|以少胜多','逆境翻盘|揭露真相|能力突破|智取','爽点类型'],
 21:['泪点','Droplets','迟来的家书|空船归港|最后一盏灯','亲情|离别|牺牲','泪点类型']
}
const introductions={
 10:['白塔港的年轻引航人。能听出水下暗流的方向，一心要找到父亲失踪的那条航线。','负责修复航图的学徒，发现旧海图上所有被涂去的地名都与守塔人有关。','常年往返盐岛的船长。表面只认钱，却每月都给遇难者家属留一份船资。','掌管港口通行证的会长，借封锁航线扩大自己的势力。','熟悉灯塔结构的修缮师，保存着旧钟楼的钥匙。','来自外环的信使，为追查引航契约的真相加入船队。','老船工，靠辨认木料找出失踪船队的遗迹。','白塔港记录官，私下重抄了封航前夜的值班表。','在集市出售潮汐历，认识来往两岸的船长。','伪造灯色记录，试图把封航的责任推给引航人。','负责在栈桥上等候归船，总随身带着一盏油灯。','年迈的守塔人，曾和闻舟的父亲共同出海。'],
 12:['礁群上唯一仍在运转的旧灯塔。涨潮时，塔底会传来第二重钟声。','雾港最古老的报时建筑。停摆多年的钟在船队消失当夜再次响起。','收藏历年潮汐图与封航记录的石楼，地下库房只有退潮时才能进入。','位于内环的补给港。白灯亮起时，各岛的引航船会从此处出发。','清晨开市，盐商与渔民在这里交换航道消息。','发放引航证、登记出航名册和分配补给的地方。','通往外港的石桥，桥墩上的刻线记录着历年最高水位。','内环通往外环的狭窄水道，暗礁密布。','守塔人轮值休息的地方，窗下藏着一张旧海图。','以旧航海日志和失传的岛屿传说闻名。','停放退役帆船的修理场，闻舟在这里找到刻有家徽的船板。','船队集结和发布封航令的场所。','站在这里能听见潮门开启时的回声。','退潮时露出一片会反光的黑色礁石。','外地船客暂住的旅店，也是雾港交换消息的地方。','值班引航人登记灯色、交接航班的木屋。'],
 14:['用星砂记录海流变化的黄铜罗盘。遇到逆潮，指针会向相反方向偏转。','守塔人交给闻舟的钥匙，可以打开旧钟楼底层的暗门。','一份缺失外环航线的旧图，图角留有父亲的签名。','涨潮前会发出微弱蓝光，能帮助船队估算水位。','用特定音调向雾中的引航船传递信号。','公会签发的通航凭证，背面刻有船主的名字。','闻舟离家时带走的旧水壶，壶底留有家乡的印记。','按月相推算潮门开启时间的随身仪器。','从沉船上打捞出的旧锚，带有外环船厂的标记。','守塔人用来辨认雾中灯色的望远镜。','能够穿过浅滩的小型帆船，船身有两道白纹。','只在船队遇险时吹响的警示哨。'],
 16:['内环与外环隔海相望，潮门决定岛屿之间的通航时间，守塔人掌握灯色与引航制度。','船队按照白、青、赤三种灯色判断通航、等候或折返。','从北岸灯塔到南岸码头，长阶将市集、钟楼和盐仓连在一起。','轮值守卫灯塔，记录通航信号，也负责保管封航令。','每年第一场平潮日举行，船员以旧绳结纪念未归的同伴。','以第一次穿越雾海为纪元起点，港口档案均按此纪年。','通过感知水下回声辨别流向。使用者必须在潮声中保持专注。','外环的一座孤岛，海雾常年不散，岛民靠沿岸的低灯引航。','引航人向船长承诺安全引渡，船长须为返航留足补给。','由白塔港与盐岛组成的近海区域。沿岸设有钟楼、盐仓和公共渡口。'],
 17:['闻舟寻找归途时，要在家人的线索与同行者的安全之间作出选择。','每次开辟新航路，都伴随新的风险和对旧约定的背离。','封航令暴露了公会的利益分配，也让普通船员开始质疑规则。'],
 18:['紧跟闻舟的见闻推进，不提前揭露守塔人的秘密。','钟声、风声和船板的轻响先于可见景物出现，引导读者辨认距离。','险情中以短句交替呈现动作和反应，在关键决定前留出停顿。','船员交流多用灯色、绳结与潮周期的行话，随对话交代含义。'],
 19:['闻舟可以凭借海潮中极细微的音差判断暗流，寻找安全航道。','在雾中听取船体回声，分辨附近的礁石和其他船只。','连续使用能力会损伤听觉。听不清同伴呼喊时，必须暂停引航。'],
 20:['闻舟在能见度极低的赛道中先一步借潮抵达终点。','一页旧账簿揭穿了公会伪造的证词，围观者转而支持船员。','船队用三盏油灯重现旧信号，打破封航令。','以空船引走巡逻队，为补给船争取通行时间。'],
 21:['失踪多年的父亲寄来的家书里，写的仍是闻舟儿时的称呼。','码头上挤满了等候的人，靠岸的却只有一艘空船。','白砚把最后的灯油留给其他人，为船队照亮最后一段航路。']
}
const chaptersBrief=['雾里驶来一艘没有纹章的帆船，闻舟听到熟悉的船笛。','白灯第一次熄灭，港口守卫临时封锁了栈桥。','一枚指向逆潮的罗盘把众人引向旧船坞。','白芷拆开北岸的来信，找到了旧海图的下落。','船工讲述第一次封航的往事。','沉寂的钟楼传来不该出现的回声。','一位陌生访客带来了失踪船队的消息。','空白的船员名册暴露了公会掩盖的秘密。','船队驶入暗礁，闻舟必须在雾中找出退路。','离潮门关闭只剩一个时辰，众人约定最后一次试航。','水下的回声指向另一条无人记录的航道。','船队循着最后一盏灯驶回白塔港。']
const volumeNames=['潮汐','归潮','彼岸']
const volumeBrief=['从一艘来历不明的帆船开始，闻舟踏上寻找失踪船队的航程。','重返故港的船员寻找失落的航海档案，与守塔人重新立约。','两支船队合力打开封闭的潮门，抵达雾海另一侧的岛屿。']
function summaryFor(n,r){
 const fallback={渡口:'过往商船临时停泊、换乘小艇的地方。',客栈:'沿岸船客落脚的旅店，掌柜熟悉几条少有人知的近路。',酒馆:'水手在这里交换船期和外海的消息。',码头:'靠泊补给船的地点，涨潮时需从北侧进港。',灯塔:'引导附近船队辨别方向，夜间会点亮引航灯。'}
 return introductions[n]?.[r.id]??(r.name+'位于'+r.desc+'。'+(fallback[r.name.slice(-2)]||'船队途经此地时留下了航行记录。'))
}
function reasonFor(n,r){
 if(S.parallel&&r.problem)return r.problem
 if(r.status==='retry')return S.paused?'等待恢复自动重试。':S.retryActive?'正在重新处理此项，已有结果不受影响。':'已安排重试，成功项会保留。'
 if(r.status==='skip')return '本次不会写入作品，跳过情况将列入导入记录。'
 if(r.status!=='fail')return ''
 if(n===12)return ['原文引用无法定位','模型响应超时','返回内容不完整'][r.id%3]
 return ({10:'人物关系与原文不符',14:'物品资料返回不完整',16:'地图的上级归属有误',18:'原文示例无法定位'})[n]||'模型响应超时'
}
function failureExamples(){
 const items=[
 ['failed','3 处失败，可逐项处理','MapPin'],['retry','超时后倒计时重试','UserRound'],['all','12 项均未成功','Gem'],
 ['worldFail','地图归属无法确认','Globe'],['styleFail','例句无法定位','Feather'],['detect','保留正文，按单章继续','BookOpen'],
 ['scene','场景已提取，上级缺失','Link2Off'],['blind','清单完成后仍报错','CircleAlert'],['plot','保留已完成章节','Waypoints'],['auth','重新授权或结束','FolderOpen']
 ]
 modal('失败示例','<p>选择一个示例查看错误提示、重试和跳过操作。切换示例会重置演示进度。</p><div class="examples">'+items.map(([k,t,ico])=>btn('<span class="grow"><b>'+modes[k][0]+'</b><small>'+t+'</small></span>','preset:'+k,'caseCard',ico,'ChevronRight')).join('')+'</div>','',true)
}

// Shared row layout and disclosure behavior for the chapter and world hierarchies.
const worldOrder=[0,9,2,3,4,1,5,6,7,8]
const worldParent=[null,0,9,9,9,0,0,0,0,0]
function ancestors(id){
 const result=[]
 for(let p=worldParent[id];p!=null;p=worldParent[p])result.unshift(p)
 return result
}
const family=id=>worldOrder.filter(k=>k===id||ancestors(k).includes(id))
function worldPick(ids,on){
 const book=S.books[16]
 for(const id of ids){
  book[id].picked=on
  if(on)ancestors(id).forEach(k=>book[k].picked=true)
 }
 for(const parent of [...worldOrder].reverse()){
  const children=worldOrder.filter(k=>worldParent[k]===parent)
  if(children.length)book[parent].picked=children.some(k=>book[k].picked)
 }
}
function foldButton(key,open,title){
 const label=(open?'收起':'展开')+esc(title)
 return btn('','fold:'+key,'icon fold',open?'ChevronDown':'ChevronRight','',false,'aria-label="'+label+'" aria-expanded="'+open+'"')
}
function treeRow(depth,key,title,lead,trail,info,action,extra=''){
 const branch=!!key
 const open=branch&&!S.closed.has(key)
 return `<div class="treeRow ${branch?'vol':'chapter'} ${extra}" style="--depth:${depth}" ${info} data-row="${action}">
 ${branch?foldButton(key,open,title):'<span class="foldGap"></span>'}
 <div class="treeName grow">${lead}</div><div class="row treeEnd">${trail}</div></div>`
}
function bulkCheck(action,name,ids,selected){
 return `<label><input type="checkbox" data-c="${action}" data-ids="${ids.join(',')}" ${selected===ids.length?'checked':''} ${selected&&selected<ids.length?'data-partial':''}><span class="clip">${name}</span></label>`
}
function chapterList(){
 const volumes=S.single?[0]:sourceVolumes()
 let count=0
 $('#listing').innerHTML=volumes.map(v=>{
  const key='v'+v
  const title=volumeName(v)
  const matches=(S.single?['未分章正文']:chapterSamples.slice(v*12,v*12+12)).map((t,j)=>{
   const id=v*12+j
   const name=S.single?t:chapterName(id)
   return {id,name}
  }).filter(r=>title.includes(S.q)||r.name.includes(S.q))
  if(!matches.length)return ''
  const ids=matches.map(r=>r.id),selected=ids.filter(id=>S.chapters.has(id)).length
  count+=ids.length
  let html=S.single?'':treeRow(0,key,title,bulkCheck('volume:'+v,title,ids,selected),'<span class="dim sm">'+selected+' / '+ids.length+' 章</span>'+btn('预览','readVolume:'+ids[0],'link','Eye','',false,'aria-label="预览'+title+'"'),tipData(title,'分卷',volumeBrief[v],selected?'待导入 · 已选 '+selected+' 章':'未选择','BookOpen'),'fold:'+key)
  if(S.single||!S.closed.has(key)){
   html+=matches.map(({id,name})=>{
    const checked=S.chapters.has(id),brief=S.single?'保留来源文件中的全部正文，作为一个未分章的章节。':chaptersBrief[id]||chapterSamples[id][1]
    return treeRow(S.single?0:1,null,name,checkbox('<span class="clip">'+name+'</span>','ch:'+id,checked),btn('预览','read:'+id,'link','Eye','',false,'aria-label="预览'+name+'"'),tipData(name,S.single?'正文':title,brief,checked?'待导入':'未选择','FileText'),'selectRow')
   }).join('')
  }
  return html
 }).join('')||'<div class="empty">没有匹配章节</div>'
 $('#pager').textContent=S.single?'已跳过卷章识别，全部正文将保留为一章':S.q?'卷选择只作用于匹配的 '+count+' 章':'共 '+volumes.length+' 卷 · '+count+' 章'
 setPartial()
}
function setPartial(){
 $$('#listing [data-partial]').forEach(box=>box.indeterminate=true)
}
function worldList(){
 const pick=S.n===15,items=S.books[16],list=filtered()
 const matches=new Set(list.map(r=>r.id))
 // Include ancestors as context even when a filter only matches a leaf.
 const visible=new Set([...matches].flatMap(k=>[...ancestors(k),k]))
 const contents=worldOrder.map(id=>{
  if(!visible.has(id)||ancestors(id).some(k=>S.closed.has('w'+k)))return ''
  const r=items[id],kids=family(id),desc=kids.filter(k=>k!==id&&matches.has(k))
  const branch=kids.length>1,selectable=branch&&desc.length?desc:[id]
  const count=selectable.filter(k=>items[k].picked).length
  const depth=ancestors(id).length,key=branch?'w'+id:null
  const label='<span class="row"><span class="treeType">'+i(worldIcon(id))+'</span><span class="clip">'+r.name+'</span></span>'
  const lead=pick?bulkCheck('world:'+id,label,selectable,count):label
  const trail=pick?(branch?'<small class="dim">'+count+' / '+selectable.length+' 项</small>':'<small class="dim">'+r.desc+'</small>')+btn('详情','detail:'+id,'link','','ChevronRight')
   :'<small class="dim kindHint">'+r.desc+'</small>'+(S.parallel?jobStatus(r):status(r.status))+rowActions(r,true)
  const action=pick?(branch?'fold:'+key:'selectRow'):r.status==='ok'?'md:'+id:'detail:'+id
  const phase=pick&&branch?(count?'待导入 · 已选 '+count+' 项':'未选择'):undefined
  return treeRow(depth,key,r.name,lead,trail,entityTip(16,r,worldIcon(id),phase),action,r.status==='fail'&&!pick?'failedRow':'')
 }).join('')||'<div class="empty">没有匹配的设定'+link('清除筛选','clear')+'</div>'
 updateRows(contents)
 $('#pager').textContent=(S.q||S.filter!=='all'?'匹配 '+matches.size+' 项':'共 '+matches.size+' 项')+' · '+(pick?'选择上级可同时选择下级':'点击设定名称查看内容')
 setPartial()
}
function worldIcon(id){return ['Globe','Waves','Map','Users','Flag','Clock3','Sparkles','Mountain','ScrollText','Globe'][id]}
function rowActions(r,world=false){
 if(r.status==='fail')return '<div class="quick">'+btn('重试','retry:'+r.id,'small','RotateCcw')+btn('跳过','skipOne:'+r.id,'ghost small')+'</div>'
 const preview=world&&r.status==='ok'
 return btn(preview?'预览':'详情',(preview?'md:':'detail:')+r.id,'link','','ChevronRight')
}
function documentParts(id){
 if(id<3){
  const [name,type,body,source,html,ink,paper]=docs[(id+2)%3]
  return {name,raw:body+'\n\n```mermaid\n'+source+'\n```',html:html+'<figure><figcaption>'+i('Workflow')+type+'</figcaption><div class="drawing">'+(document.documentElement.className==='ink'?ink:paper)+'</div></figure>'}
 }
 const r=S.books[16][id],body=summaryFor(16,r)
 const extra={3:'会长负责发布封航令。每班两人，交接时须共同核对灯油与潮位。',4:'船员把绳结挂在栈桥的木桩上，直到第一艘返航船靠岸。',5:'旧历以潮周期记时，新历以开航日为年首。两者的换算由记录官保管。',6:'船身振动会遮蔽潮声，施术期间必须停桨。长时间使用会暂时失去听觉。',7:'低灯沿西岸延伸至浅滩。退潮后露出的石路可以直通灯塔。',8:'封航时契约自动中止，任何人都不能要求引航人冒险出海。',9:'盐岛供应食盐，白塔港供应船材和航图。两岛之间每天只有两次渡船。'}[id]
 return {name:r.name,raw:'## '+r.name+'\n\n'+body+'\n\n### 设定细节\n\n'+extra,html:'<h2>'+r.name+'</h2><p>'+body+'</p><h3>设定细节</h3><p>'+extra+'</p>'}
}
function markdown(){
 const id=S.viewMode,book=S.books[16],choices=worldOrder.filter(k=>book[k].picked&&book[k].status==='ok')
 const idx=choices.indexOf(id),doc=documentParts(id)
 const path=[...ancestors(id).map(k=>book[k].name),book[id].name].join('　/　')
 const reader=`<div class="readerTop">
 <div class="directoryChoice">${btn('设定目录','directoryMenu','ghost','ListTree','ChevronDown',false,'aria-expanded="false" aria-controls="toc"')}<div id="toc" hidden>${choices.map(k=>btn('<span class="row" style="padding-left:'+ancestors(k).length*16+'px">'+i(worldIcon(k))+book[k].name+'</span>','doc:'+k,'ghost '+(id===k?'current':''),'',id===k?'Check':'',false,entityTip(16,book[k],worldIcon(k)))).join('')}</div></div>
 <span class="dim sm">${idx+1} / ${choices.length}</span>
 ${icon('ChevronLeft','doc:'+choices[idx-1],'上一篇设定','',idx<1)}${icon('ChevronRight','doc:'+choices[idx+1],'下一篇设定','',idx===choices.length-1)}
 ${btn(S.raw?'排版预览':'查看源码','raw','small right',S.raw?'Eye':'CodeXml')}</div>
 <article class="document"><div class="meta">${i(worldIcon(id))}${path}</div>${S.raw?'<pre>'+esc(doc.raw)+'</pre>':doc.html}</article>`
 return [reader,primary('继续导入','next'),tag('只读预览'),btn('返回导入清单','worldDirectory','ghost','ArrowLeft'),'世界观设定']
}

// The floating card belongs to the viewport, outside the scrollable list.
function tipData(title,kind,brief,phase,ico,extra=''){
 return `data-tip="${esc(title)}" data-kind="${esc(kind)}" data-brief="${esc(brief)}" data-phase="${esc(phase)}" data-icon="${ico}" data-hint="${esc(extra)}"`
}
function entityTip(n,r,ico,phase){
 const pick=isPick(S.n)
 if(S.parallel)return 'data-job-row="'+r.id+'" data-state="'+r.status+'" '+tipData(r.name,n===16?r.desc:r.kind+' · '+r.desc,summaryFor(n,r),jobLabel(r),ico,taskHint(r))
 const state=phase??(pick?(r.picked?'待导入':'未选择'):r.status==='retry'?(S.paused?'已暂停':S.retryActive?'重试中':'待重试'):stateText[r.status][0])
 const type=n===16?r.desc:r.kind+' · '+(r.unlinked?'独立地点':r.desc)
 const hint=pick?'':r.status==='ok'&&r.flag?(S.variant==='blind'?'关联待检查':'上级地点未导入，保留场景描述。'):reasonFor(n,r)
 return tipData(r.name,type,summaryFor(n,r),state,ico,hint)
}
let tipTimer,tipRow
const tip=document.createElement('div')
tip.id='rowTip'
tip.hidden=true
tip.setAttribute('role','tooltip')
document.body.append(tip)
function hideTip(){
 clearTimeout(tipTimer)
 if(tipRow)tipRow.removeAttribute('aria-describedby')
 tipRow=null
 tip.hidden=true
}
function scheduleTip(row,keyboard=false){
 if(!row||sheet.open||row===tipRow)return
 hideTip()
 tipRow=row
 tipTimer=setTimeout(()=>{
  if(!row.isConnected||sheet.open||(!row.matches(':hover')&&!row.matches(':focus-within')))return hideTip()
  const {tip:title,kind,brief,phase,icon:ico,hint}=row.dataset
  const [cl,glyph]=phase==='失败'?['bad','CircleX']:phase==='已导入'?['ok','CircleCheck']:phase==='已跳过'||phase==='未选择'?['dim','CircleMinus']:phase==='待重试'?['warn','Timer']:phase==='重试中'?['accent','RotateCcw']:['sub','Clock3']
  tip.innerHTML=`<div class="row tipTitle"><span class="tipIcon">${i(ico)}</span><div class="grow"><small>${esc(kind)}</small><b>${esc(title)}</b></div></div>
   <p>${esc(brief)}</p><div class="between tipState"><small>导入状态</small><span class="state ${cl}">${i(glyph)}${esc(phase)}</span></div>
   ${hint?'<div class="tipHint '+(phase==='失败'?'bad':'warn')+'">'+esc(hint)+'</div>':''}`
  tip.hidden=false
  const box=row.getBoundingClientRect(),width=tip.offsetWidth,height=tip.offsetHeight
  const side=row.closest('#toc')&&box.right+width+18<innerWidth
  const left=side?box.right+10:Math.min(innerWidth-width-12,Math.max(12,box.left+Math.min(116,box.width*.22)))
  const below=box.bottom+7
  const top=side?Math.min(box.top,innerHeight-height-10):below+height+10<=innerHeight?below:Math.max(10,box.top-height-7)
  Object.assign(tip.style,{left:left+'px',top:top+'px'})
  row.setAttribute('aria-describedby',tip.id)
 },keyboard?80:220)
}
document.addEventListener('pointerover',e=>{
 if(e.pointerType==='touch')return
 const row=e.target.closest('[data-tip]')
 if(row)scheduleTip(row)
 else hideTip()
})
document.addEventListener('pointerout',e=>{if(tipRow&&!tipRow.contains(e.relatedTarget))hideTip()})
document.addEventListener('focusin',e=>{if(e.target.matches(':focus-visible'))scheduleTip(e.target.closest('[data-tip]'),true)})
document.addEventListener('focusout',hideTip)
document.addEventListener('scroll',hideTip,true)
document.addEventListener('pointerdown',hideTip,true)
window.addEventListener('blur',hideTip)
window.addEventListener('resize',hideTip)
document.addEventListener('keydown',e=>{
 if(e.key==='Escape'&&!tip.hidden){hideTip();e.preventDefault();e.stopImmediatePropagation()}
},true)
document.addEventListener('click',e=>{
 if(e.target.closest('button,label,input'))return
 const row=e.target.closest('[data-row]')
 if(!row)return
 if(row.dataset.row==='selectRow')row.querySelector('input')?.click()
 else act(row.dataset.row)
})
function toggleDirectory(force){
 const dir=$('#toc')
 if(!dir)return
 const open=force??dir.hidden
 dir.hidden=!open
 $('[data-a="directoryMenu"]').setAttribute('aria-expanded',open)
 if(open)dir.querySelector('.current')?.scrollIntoView({block:'nearest'})
}
document.addEventListener('pointerdown',e=>{
 if(!e.target.closest('.directoryChoice'))toggleDirectory(false)
})
document.addEventListener('keydown',e=>{
 if(!$('#toc:not([hidden])'))return
 if(e.key==='Escape'){
  hideTip();toggleDirectory(false);$('[data-a="directoryMenu"]').focus()
  e.preventDefault();e.stopImmediatePropagation()
 }else if(['ArrowDown','ArrowUp'].includes(e.key)){
  e.preventDefault()
  const choices=$$('#toc button'),at=choices.indexOf(document.activeElement)
  const next=at<0?(e.key==='ArrowDown'?0:choices.length-1):(at+(e.key==='ArrowDown'?1:-1)+choices.length)%choices.length
  choices[next].focus()
 }
})
