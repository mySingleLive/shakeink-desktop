// Review-only examples. All changes live in memory and are discarded on refresh.
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)]
const esc=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const i=name=>icons[name]||''
const btn=(label,action,cl='',icon='',after='',disabled=false,extra='')=>`<button class="${cl}" data-a="${action}" ${disabled?'disabled':''} ${extra}>${i(icon)}${label}${i(after)}</button>`
const icon=(name,act,label,cl='',disabled=false)=>btn('',act,'icon '+cl,name,'',disabled,`aria-label="${label}" title="${label}"`)
const primary=(t,a,arrow=true,disabled=false)=>btn(t,a,'primary','',arrow?'ArrowRight':'',disabled)
const link=(t,a,ico='')=>btn(t,a,'link',ico)
const note=(title,text,action='',cl='',ico='TriangleAlert')=>`<div class="notice ${cl}">${i(ico)}<div class="grow"><strong>${title}</strong><p>${text}</p></div>${action}</div>`
const tag=(t,c='dim')=>`<span class="tag ${c}">${t}</span>`
const steps='— 选择来源 确认文件 作品与目录 选择内容 识别卷章 选择卷章 导入大纲结构 导入正文 识别角色 导入角色 识别场景 导入场景 识别物品 导入物品 识别世界观 导入世界观 导入主题 导入文风 导入金手指 导入爽点 导入泪点 导入世界线 导入叙事线 补充细纲 导入伏笔 校验与保存 导入完成'.split(' ')
const stages=['准备','结构与正文','角色 · 场景 · 物品','世界观','创作设定','剧情','校验与完成']
const starts=[1,5,9,15,17,22,26,28],stage=n=>starts.findIndex(v=>v>n)-1
const modes={
 parallel:['并发演示',10],parallelScene:['场景并发',12],parallelItem:['物品并发',14],parallelWorld:['世界观并发',16],
 failed:['场景部分失败',12],scene:['场景关联异常',12],blind:['收尾检查失败',12],retry:['角色自动重试',10],all:['物品全部失败',14],
 detect:['卷章识别失败',5],worldFail:['世界观导入失败',16],styleFail:['文风导入失败',18],plot:['剧情导入中断',22],auth:['保存目录失效',27],
 folders:['文件夹',1],motion:['单步动效',8],start:['从头体验',1],chapters:['卷章',6],world:['世界观目录',15],settings:['创作设定',17],verify:['校验与保存',26],markdown:['设定预览',16]
}
const settingStep=n=>n>=17&&n<=21
const batchSteps=[10,12,14,16,17,18,19,20,21]
const isPick=n=>[9,11,13,15].includes(n)
const catalogs={
 10:['角色','UserRound','闻舟|白芷|季临川|陆无涯|云青|沈澜|王老五|谢衡|方笙|陆承|小满|白砚','主角|配角|配角|反派|配角|主角|配角|配角|配角|反派|配角|配角','角色类型'],
 12:['场景','MapPin','回声灯塔|雾港旧钟楼|潮汐档案馆|白塔港|南岸集市|远航公会|青石栈桥|风暴海峡|守潮人的小屋|青藤书店|旧船坞|潮汐广场|听风台|落星海滩|西岸客栈|引航所','北岸礁群|旧城区|观潮台|雾海诸岛|白塔港|白塔港|内湾区|外环海域|回声灯塔|北岸区|白塔港|白塔港|内湾区|白塔港|内湾区|旧码头','上级地点'],
 14:['物品','Gem','星砂罗盘|白铜钥匙|雾海航图|引潮石|刻纹短笛|引航证|青釉水壶|月相表|黑铁船锚|黄铜望远镜|双桅帆船|银哨','航海工具|信物|图纸|矿石|乐器|凭证|日用品|仪器|器械|航海工具|载具|信物','物品类型'],
 ...settingCatalogs,
 16:['世界观','Globe','雾海诸岛|潮汐与通航|白塔港布局|守塔人公会|启航祭|初航纪年|引潮术|雾灯屿|引航契约|内环海域','世界|社会环境|地图|势力|人文环境|世界历史|力量体系|地理|概念|子世界','设定类型']
}
const kinds='正文 大纲 主题 文风 世界观 角色 场景 物品 伏笔 金手指 爽点 泪点 世界线 叙事线'.split(' ')
const target={9:'角色',10:'角色',11:'场景',12:'场景',13:'物品',14:'物品',15:'世界观',16:'世界观',17:'主题',18:'文风',19:'金手指',20:'爽点',21:'泪点',22:'世界线',23:'叙事线',24:'大纲',25:'伏笔'}
const plots={5:['章','确认卷章结构','保留所有正文，按单章继续'],7:['章','整理大纲结构','保留原文，按单章继续'],8:['章','校对正文段落','仅保留可核验的章节'],22:['章','整理世界线事件','保留已确认的事件，缺少依据的关联将略过'],23:['章','匹配叙事视角','保留已完成的叙事卡'],24:['章','生成章节细纲','未完成章节保留正文，暂不填细纲'],25:['章','定位伏笔与呼应','仅保留能定位到正文的伏笔']}
const stateText={ok:['已导入','CircleCheck','ok'],skip:['已跳过','CircleMinus','dim'],fail:['失败','CircleX','bad'],retry:['自动重试','RefreshCw','accent']}
const sheet=$('#sheet')
let S, timer, toastId, delayed, lastAction
function makeRows(n){
 const [kind,ico,names,contexts]=catalogs[n], list=names.split('|'),words=contexts.split('|')
 if(n===12){
  const prefixes='北岬 南岸 白石 夕照 山海 清川 晚潮 霞浦 云山 长风 青岩 白鲸 东城 青空 回音 南湾 白沙 柏林 暮色 双溪 新月 鹤洲'.split(' ')
  const suffixes='渡口 客栈 酒馆 码头 长街 港口 钟楼 船厂 商会 市场 北门 哨站 灯塔 岛 运河 图书馆 渔场 车站'.split(' ')
  for(const a of prefixes)for(const b of suffixes)if(list.length<403){list.push(a+b);words.push(a+'区')}
 }
 return list.map((name,id)=>({id,name,desc:words[id],picked:true,flag:n===12&&id<3,status:n===12&&(id===4||id===7||id>=165)?'skip':'ok',ico,kind}))
}
function preset(p){
 const mode=modes[p]?p:'parallel'
 S={mode,n:modes[mode][1],title:'雾海长歌',directory:'作品库 / 雾海长歌',ai:true,source:new Set(['正文','大纲']),targets:new Set(kinds.slice(1)),closed:new Set(),books:{},images:new Set(),logs:[],omitted:new Set(),resolved:new Set(),skippedAssoc:0,hasBody:true,viewMode:0,raw:false,attempt:1,local:false,single:false}
 chooseSource(mode==='folders'?'multi':'',mode==='start'?null:'txt')
 if(mode==='motion')S.chapters=new Set(sourceIds().slice(0,12))
 for(const n of batchSteps)S.books[n]=makeRows(n)
 if(mode==='failed')S.books[12].slice(0,3).forEach(r=>{r.status='fail';r.flag=false})
 if(mode==='styleFail')S.books[18][1].status='fail'
 if(mode==='worldFail')S.books[16][2].status='fail'
 if(mode==='all')S.books[14].forEach(r=>r.status='fail')
 if(mode==='retry')S.books[10].forEach((r,j)=>r.status=j<2?'retry':j===3?'fail':'ok')
 if(S.n>12){S.books[12].forEach(r=>{r.unlinked=r.flag;r.flag=false});S.skippedAssoc=3}
 go(S.n,parallelModes.includes(mode)?'parallel':mode==='motion'?'animate':mode==='markdown'?'md':mode==='blind'?'blind':mode==='auth'?'auth':mode==='detect'?'fail':'')
}
const capacity=()=>availableChapters().length
const chapterCount=()=>S.hasBody?S.chapters.size:0
const bookNum=()=>isPick(S.n)?S.n+1:S.n
const rows=()=>S.books[bookNum()].filter(r=>r.picked||isPick(S.n))
const counted=(t,n=bookNum())=>S.books[n].filter(r=>r.picked&&r.status===t).length
const countFlags=()=>S.variant==='blind'?0:rows().filter(r=>r.flag&&r.status==='ok').length
function go(n,variant=''){
 cancelAnimationFrame(frame)
 clearTimeout(timer);clearTimeout(delayed);if(sheet.open)sheet.close()
 S.motion=null
 if(S.parallel){
  for(const job of S.parallel.groups)for(const r of job.part)if(pendingState(r.status))r.status='skip'
 }
 S.parallel=null
 S.retryActive=false
 if(S.beforeSearch){S.closed=S.beforeSearch;delete S.beforeSearch}
 Object.assign(S,{n,variant,filter:'all',page:1,q:'',paused:false,seconds:2,attempt:1})
 if(n===27&&!variant)S.variant='done'
 if([9,11,13,15].includes(n)&&!variant&&S.omitted.has(n)) {S.omitted.delete(n);S.omitted.delete(n+1)}
 if(n===26&&S.pendingCheck){
  if(!S.omitted.has(12))for(const r of S.books[12])if(r.flag&&r.picked&&r.status==='ok'){r.flag=false;r.unlinked=true;S.skippedAssoc++}
  S.pendingCheck=false
 }
 if(n===26&&S.omitted.has(12))S.skippedAssoc=0
 if(n===16&&variant==='md')S.raw=false
 if(n===15||n===16){S.closed.delete('w0');S.closed.delete('w9')}
 if(variant==='parallel')startParallel()
 else if(variant==='animate'||variant==='detect'||variant==='running'||(plots[n]&&!variant&&n!==22)){
  beginMotion(variant==='running'?2:0)
  if(S.motion.total===0)S.motion=null
 }
 render()
 if(S.parallel)runParallel()
 else if(S.motion)motionFrame()
 else if(batchSteps.includes(n)&&counted('retry'))tick()
}
function excluded(k){
 if(k>=5&&k<=8)return !S.hasBody
 return !!target[k]&&!S.targets.has(target[k])&&!(k<=16&&S.source.has(target[k]))
}
function nextNumber(n=S.n){
 let k=n+1
 while(k<26&&(S.omitted.has(k)||excluded(k)))k++
 return k
}
function next(){
 if(S.n===12&&S.variant==='blind')S.pendingCheck=true
 if(S.n===12&&S.variant!=='blind'){S.books[12].filter(r=>r.picked&&r.flag&&r.status==='ok').forEach(r=>{S.skippedAssoc++;r.flag=false;r.unlinked=true})}
 const dest=nextNumber()
 const animate=['start','folders'].includes(S.mode)&&batchSteps.includes(dest)
 go(dest,parallelSteps.includes(dest)?'parallel':animate?'animate':'')
}
function review(){
 const processing=plots[S.n]||isPick(S.n)&&S.motion
 const demo=processing&&!S.paused&&!['fail','processed'].includes(S.variant)&&!(S.n===22&&!S.variant)
 parallelReview()
 const controls=S.parallel||S.motion&&batchSteps.includes(S.n)&&!S.motion.loop?btn('演示完成','processed','','Check'):demo?btn('演示完成','processed','','Check')+btn('演示失败','simulate','','CircleAlert'):S.n===26?btn('演示目录失效','auth','','FolderOpen'):''
 $('#review').innerHTML=`<div class="reviewtitle">${seal}<span>导入作品</span><small>设计稿 v4 · 示例数据</small></div>
 <div class="reviewShortcuts">
 ${btn('失败示例','failures','failureMenu','CircleAlert','ChevronDown')}
 <div class="tabs" aria-label="审核场景">${controls?`<span class="demo">${controls}</span>`:''}${['parallel','start','folders','chapters','motion','world','markdown','settings','verify'].map(k=>btn(modes[k][0],'preset:'+k,(k==='parallel'?!!S.parallel:S.mode===k)?'on':'')).join('')}</div></div>
 <div class="actions">${icon('RotateCcw','reset','重置当前示例')}${icon(document.documentElement.className==='ink'?'Sun':'Moon','theme','切换宣纸 / 玄墨')}</div>`
}
function drawing(){
 return `<svg viewBox="0 0 80 108" width="100%" height="100%" aria-hidden="true">
 <defs><linearGradient id="sky" x2="0" y2="1"><stop stop-color="#30484d"/><stop offset=".72" stop-color="#c29873"/><stop offset="1" stop-color="#526c6b"/></linearGradient></defs>
 <rect width="80" height="108" fill="url(#sky)"/><circle fill="#ffdaa4" cx="51" cy="32" r="14"/>
 <path fill="#70746b" d="M0 60L13 35L18 39L24 33L39 52L48 56L57 46L80 30V80H0"/>
 <path fill="#39565a" d="M0 55L13 46L35 64L53 67L80 51V79H0"/><path d="M0 74L42 71L80 67V108H0" fill="#d4b18b"/>
 <path fill="#20393d" d="M0 55L31 74L13 79L0 80M80 48L53 73L80 75M0 83L40 97L80 82V108H0"/>
 <path d="M32 81H49L46 84H36M41 68V80H48Z" fill="#323839"/><path d="M27 24l5 2 4-3M15 82h11m22 5h8m-30 2h16" fill="none" stroke="#f5c68e" stroke-width="1.3"/></svg>`
}
function landscape(){
 let paths=''
 for(let j=0;j<4;j++){
  let d=''
  for(let x=0;x<=230;x+=2){
   let y=51+j*18+Math.sin(.043*x+j*1.15)*14+Math.cos(.094*x+j*3)*5+Math.sin(x*2+j)*1.3+Math.cos(x*5)*1.1+Math.cos(.013*x)*10
   d+=(x?'L':'M')+x+' '+y.toFixed(1)
  }
  paths+=`<path d="${d} L230 140H0Z" fill="currentColor" fill-opacity=".${j+4}0" opacity=".17"/><path d="${d}" stroke="currentColor" stroke-opacity=".23" fill="none" stroke-width=".7"/>`
 }
 return `<svg class="landscape" viewBox="0 0 226 125" preserveAspectRatio="none" aria-hidden="true"><circle cx="172" cy="42" r="19" fill="var(--accent)" opacity=".48"/>${paths}<path d="M120 40q4-1 7 2q2-5 7-5m-25-4q4 0 5 2q1-4 5-4" stroke="currentColor" fill="none" opacity=".6"/></svg>`
}
function rail(){
 const s=stage(S.n)
 return `<aside><div class="brand">${i('BookOpenText')}导入作品</div>
 <div class="book"><div class="cover">${drawing()}</div><div class="grow"><b class="clip">${esc(S.title)||'未命名作品'}</b><small class="clip">${S.folder||S.files.length?(S.folder?'文件夹':S.files[0].ext.toUpperCase())+'　·　'+activeFiles().length+' 个文件':'尚未选择来源'}</small></div></div>
 <nav aria-label="导入阶段">${stages.map((t,k)=>{
 const past=k<s,active=k===s
 return btn(`<span class="round">${past?i('Check'):k+1}</span>${t}`,'go:'+starts[k],'group '+(past?'past':active?'current':''),'',active?'ChevronDown':'ChevronRight')+(active?`<div class="children">${steps.map((name,n)=>n<starts[k]||n>=starts[k+1]?'':btn(((S.omitted.has(n)||excluded(n))?i('CircleMinus'):n<S.n?`<span class="ok">${i('Check')}</span>`:'<i></i>')+name,'go:'+n,n===S.n?'selected':'','','',false,n===S.n?'aria-current="step"':'')).join('')}</div>`:'')
 }).join('')}</nav>${landscape()}${btn('全部步骤','steps','ghost allsteps','ListTree')}</aside>`
}
function render(){
 hideTip()
 review()
 const n=S.n,batch=batchSteps.includes(n)&&S.variant!=='md',pick=[9,11,13,15].includes(n)&&!S.variant
 let data=S.parallel?parallelPanel():S.motion?motionPanel():batch?batchPanel():pick?roster():S.variant==='md'?markdown():plots[n]||[9,11,13,15].includes(n)?plot():n<=6?preparation():n===26?verification():finish()
 const [content,actions,status='',left=standardLeft(),title=steps[n],fixed=batch||pick||n===6]=data
 $('#canvas').innerHTML=`<div class="window">${rail()}<section class="main" aria-label="导入作品">
 <header class="head">${icon('PanelLeft','steps','查看全部步骤','mobile')}<h1>${title}</h1>${status}
 ${btn('第 '+n+' / '+(steps.length-1)+' 步','steps','ghost crumb','','ChevronDown')}${icon('X',S.variant==='saving'?'hideSaving':'stop','关闭','close')}</header>
 <div class="scroll${fixed?' fixed':''}">${content}</div><footer><div class="actions">${left}</div><div class="actions">${actions}</div></footer></section></div>`
 if(S.parallel)updateJobList()
 if(S.motion)paintMotion()
 if($('#listing'))listing()
 if($('nav .selected'))$('nav .selected').scrollIntoView({block:'nearest'})
 if($('#chooseAll'))$('#chooseAll').indeterminate=S.chapters.size>0&&S.chapters.size<capacity()
}
function standardLeft(){return S.n<5?btn('取消','stop','ghost'):btn('停止导入','stop','ghost','CircleStop')+btn('修改选择','revise','ghost','CornerUpLeft')}
function status(t){
 if(t==='retry'&&S.paused)return '<span class="state dim">'+i('Pause')+'已暂停</span>'
 if(t==='retry')return S.retryActive?'<span class="state accent retrySpin">'+i('RefreshCw')+'重试中</span>':'<span class="state warn retryWait">'+i('Timer')+'待重试</span>'
 const [label,ico,c]=stateText[t]
 return `<span class="state ${c}">${i(ico)}${label}</span>`
}
const search=label=>`<label class="search">${i('Search')}<input id="find" type="search" placeholder="${label}" aria-label="${label}" value="${esc(S.q)}"></label>`
const shell='<div id="listing" class="list"></div><div class="pager" id="pager"></div>'
function progress(total,pairs,unit='项'){
 const done=pairs.reduce((a,b)=>a+(b[3]?0:b[1]),0)
 return `<div><div class="metrics"><div class="total">已处理 <strong>${done}</strong><span>/ ${total} ${unit}</span></div><div class="legend">${pairs.map(([label,num,cls])=>num?`<span><i class="dot ${cls}"></i>${label} <b>${num}</b></span>`:'').join('')}</div></div>
 <div class="track" role="progressbar" aria-label="已处理${done} / ${total}" aria-valuemax="${total}" aria-valuenow="${done}">${pairs.map(([,num,cls,pending])=>num&&!pending?`<span class="${cls}" style="width:${num/total*100}%"></span>`:'').join('')}</div></div>`
}
function tab(label,k,n){return btn(label+(n==null?'':' <span>'+n+'</span>'),'filter:'+k,'tab '+k+(S.filter===k?' on':''),'','',false,'aria-pressed="'+(S.filter===k)+'"')}
function batchPanel(){
 const n=S.n,kind=catalogs[n][0],total=rows().length,ok=counted('ok'),skip=counted('skip'),bad=counted('fail'),retry=counted('retry'),flags=countFlags()
 let notice='',action=primary('继续','next'),state=tag('已处理','ok')
 if(S.variant==='blind'){
  state=tag('检查中断','warn')
  notice=note('场景已处理完，关联检查未完成','未能定位异常条目。可重新检查，或跳过本步，保存前再校验有效内容。',link('错误详情','reason'),'error','CircleAlert')
  action=btn('重新检查','recheck','','RefreshCw')+primary('跳过本步并继续','skip')
 }else if(flags){
  state=tag('待确认','warn')
  notice=note(flags+' 处场景关联需要确认','上级地点未能导入。跳过这些关联后，场景和描述仍会保留。',btn('查看关联','filter:flag','link','','ChevronRight'))
  action=btn('重新检查','recheck','','RefreshCw')+primary('跳过异常并继续','skip')
 }else if(retry){
  state=S.paused?tag('已暂停'):S.retryActive?tag('正在重新导入','accent'):tag('准备重新导入','warn')
  notice=note(S.paused?'已暂停自动重试':S.retryActive?'正在重新导入 '+retry+' 项'+kind:`${retry} 项响应超时，<span id="clock">${S.seconds}</span> 秒后重试`,`第 ${S.attempt} / 3 次自动重试。已导入的${kind}不会重复处理。`,link('查看详情','filter:retry'),'info',S.paused?'Pause':S.retryActive?'RefreshCw':'Timer')
  action=btn(S.paused?'继续导入':'暂停','pause','',S.paused?'Play':'Pause')+primary('跳过剩余并继续','skip')
 }else if(bad){
  state=tag(bad===total?'全部失败':'部分失败','bad')
  notice=note(bad===total?`${total} 项${kind}均未导入`:`${bad} 项${kind}未能导入`,'已自动重试 3 次。可以单独重试，或保留成功项并继续。',link('查看失败项','filter:fail'),'error','CircleAlert')
  action=btn('重试失败项','retry:all','','RotateCcw')+primary('跳过失败项并继续','skip')
 }else if(n===16&&ok){
  notice=note('世界观已生成','点击设定名称或「预览」查看内容。',link('预览设定','md'),'good','BookOpen')
 }else if(settingStep(n)){
  const next=steps[nextNumber()]
  notice=note(kind+'已处理','本步结果会随作品一起保存。下一步为「'+next+'」。','','good',catalogs[n][1])
  action=primary('继续 · '+next,'next')
 }else if(S.variant==='recovered')notice=note('已完成检查','已保留有效内容，未能关联的项目会在校验时列出。','','good','CircleCheck')
 const retryLabel=S.paused?'已暂停':S.retryActive?'重试中':'待重试'
 const metrics=progress(total,[['已导入',ok,'ok'],['已跳过',skip,'dim'],['失败',bad,'bad'],[retryLabel,retry,S.retryActive?'accent':'warn',true]])
 const tabs=tab('全部','all',total)+(flags?tab('关联异常','flag',flags):'')+(retry?tab(retryLabel,'retry',retry):'')+(bad?tab('失败','fail',bad):'')+tab('已导入','ok',ok)+(skip?tab('已跳过','skip',skip):'')
 return [`<div class="summary">${metrics}${notice}</div><div class="tools"><div class="tabs">${tabs}</div>${search('搜索'+kind+'名称')}</div>${shell}`,action,state]
}
const checkbox=(t,act,on,dis=false,id='')=>`<label><input ${id?'id="'+id+'"':''} type="checkbox" data-c="${act}" ${on?'checked':''} ${dis?'disabled':''}>${t}</label>`
function roster(){
 const n=bookNum(),kind=catalogs[n][0],list=rows(),count=list.filter(r=>r.picked).length
 const images=({10:['头像','立绘'],12:['外景图','内景图'],14:['物品图标']})[n]
 return [`<div class="between wrap"><h3>已选 ${count} / ${list.length} ${n===16?'项世界观设定':'个'+kind}</h3><div class="row">${link('重新识别','detect','RefreshCw')}</div></div>
 <p class="intro">${({10:'核对人物身份和别名。可在详情里更改角色类型或合并同一人。',12:'同名地点按原文区分。展开详情可核对出处与上级归属。',14:'核对名称、分类和出现章节，取消勾选可排除普通物件。',16:'展开世界可核对下级设定。勾选上级可同时选择其下的所有内容。'})[n]}</p>
 ${images?`<div class="imageopt row wrap"><span class="row">${i('Image')}保存后生成</span>${images.map(k=>checkbox(k,'image:'+k,S.images.has(k))).join('')}<small class="dim right">${images.some(k=>S.images.has(k))?'仅发送外观描述给示例图像模型':'可选 · 不影响文字导入'}</small></div>`:''}
 <div class="tools"><div class="tabs">${tab('全部','all',list.length)}${tab('已选','pick',count)}${btn('全选匹配项','allpick','ghost small')}${btn('取消匹配项','unpick','ghost small')}</div>${search('搜索名称或别名')}</div>${shell}`,
 btn('跳过本步','skip')+primary(count?'导入'+kind:'跳过并继续',count?'rosterNext':'skip'),tag('核对清单','accent')]
}
function searchRows(value){
 S.q=value.trim()
 if(S.parallel)$('#listing').scrollTop=0
 S.page=1
 if(S.q){
  if(!S.beforeSearch)S.beforeSearch=new Set(S.closed)
  S.closed.clear()
 }else if(S.beforeSearch){S.closed=S.beforeSearch;delete S.beforeSearch}
 listing()
}
function filtered(){
 const q=S.q.normalize('NFKC').toLowerCase().replace(/\s/g,'')
 return rows().filter(r=>(S.parallel?((S.parallel.focus===null||r.group===S.parallel.focus)&&jobMatches(r,S.filter)):S.filter==='all'||(S.filter==='flag'?r.flag&&r.status==='ok':S.filter==='pick'?r.picked:S.filter===r.status))&&[r.name,r.alias].join('').normalize('NFKC').replace(/\s/g,'').toLowerCase().includes(q))
}
function listing(){
 if(!S.parallel)hideTip()
 if(S.n===15||S.n===16)return worldList()
 if(S.n===6)return chapterList()
 const pick=isPick(S.n),n=bookNum(),[kind,,,,type]=catalogs[n],list=filtered()
 const pages=Math.max(1,Math.ceil(list.length/20))
 S.page=Math.min(pages,S.page)
 const chunk=list.slice((S.page-1)*20,S.page*20)
 const errors=!pick&&list.some(r=>r.status==='fail')
 const head=[kind+'名称',type,pick?'出现章节':'导入状态','操作']
 $('#listing').classList.toggle('hasErrors',errors)
 const nameIcons=['Landmark','Building2','BookOpen','Anchor','Store','Castle','Route','Waves','House','LibraryBig','Ship']
 const contents=`<div class="grid thead ${pick?'pick':''}">${head.map(v=>'<span>'+v+'</span>').join('')}</div>`+chunk.map(r=>{
  const flag=S.variant!=='blind'&&!pick&&r.flag&&r.status==='ok',ico=n===12?nameIcons[r.id%nameIcons.length]:r.ico
  const name=`<div class="name row" >${i(ico)}<span class="clip">${esc(r.name)}</span></div>`
  const context=r.unlinked?'独立地点':esc(r.desc)
  const failed=!pick&&r.status==='fail'
  return `<div class="grid ${pick?'pick':''} ${flag?'unresolved':''} ${failed?'failedRow':''}" ${entityTip(n,r,ico)} data-row="${pick?'selectRow':'detail:'+r.id}">
   ${pick?checkbox(name,'pick:'+r.id,r.picked):failed?'<div class="errorName">'+name+'<small class="bad">'+reasonFor(n,r)+'</small></div>':name}
   <div class="context row">${flag?i('Link2Off'):''}<span class="clip">${context}</span></div>
   ${pick?'<span class="dim med">'+(r.id===0?Math.max(1,chapterCount()):1+(r.id*7)%Math.max(1,chapterCount()))+' 章</span>':S.parallel?jobStatus(r):status(r.status)}
   ${pick?btn('详情','detail:'+r.id,'link','','ChevronRight'):rowActions(r)}</div>`
 }).join('')+(list.length?'':`<div class="empty">${i('Search')}没有匹配的${kind}${link('清除筛选','clear')}</div>`)
 updateRows(contents)
 $('#pager').innerHTML=`<span>共 ${list.length} 项${list.length>20?' · 每页 20 项':''}</span><div class="row">${icon('ChevronLeft','prev','上一页','',S.page===1)}${S.page} / ${pages}${icon('ChevronRight','more','下一页','',S.page===pages)}</div>`
 if(!S.parallel)$('#listing').scrollTop=0
}
function preparation(){
 const n=S.n,back=btn('上一步','go:'+(n-1),'ghost','ArrowLeft')
 if(n<=2)return sourcePage(n,back)
 if(n===3)return [`<div class="stack"><label class="field">作品名称<input id="title" maxlength="100" value="${esc(S.title)}"></label>
 <div class="field">保存目录<div class="box between"><div class="row grow">${i('FolderOpen')}<div class="clip">${esc(S.directory)}</div></div>${btn('更换目录','directory','small')}</div></div>
 ${note('保存到空目录','校验后再写入作品。中途停止会清除本次导入，源文件不受影响。','','info','Info')}</div>`,back+primary('继续','next')]
 if(n===4){
  const ai=S.ai&&S.source.has('正文')
  return [`<div class="stack"><div><h3>从原文件导入</h3><p>已识别的内容可直接拷贝，选择正文时自动保留卷章结构。</p></div>
  <div class="options">${['正文','大纲','角色','场景'].map(k=>checkbox(k,'src:'+k,S.source.has(k),k==='大纲'&&S.source.has('正文'))).join('')}</div>
  <div class="hr"></div><div class="between">${checkbox('<b>根据正文补充设定与剧情</b>','ai',S.ai,!S.source.has('正文'))}${ai?link(S.targets.size===kinds.length-1?'全不选':'全选','targets'):''}</div>
  <div class="options ${ai?'':'disabled'}">${kinds.slice(1).map(k=>checkbox(k,'target:'+k,ai&&S.targets.has(k),!ai)).join('')}</div>
  ${note(ai?'使用模型分析':'仅拷贝已选资料',ai?'确认卷章后，将所选正文和资料发给示例文本模型与审核模型。模型调用可能产生费用。':'不向模型发送内容。未配置文本模型时也可按此方式导入。','','info',ai?'Sparkles':'LockKeyhole')}</div>`,back+primary('继续','applyKinds',true,!S.source.size)]
 }
 return [`<div class="between wrap"><h3>选择需要导入的章节</h3><span class="sub med">已选 ${S.chapters.size} / ${capacity()} 章</span></div><div class="tools">${checkbox('全选章节','allCh',S.chapters.size===capacity(),false,'chooseAll')}${search('搜索章名')}</div>${shell}
 <p class="med range">${S.local?'只拷贝所选章节和现有资料。':'将发送所选 '+S.chapters.size+' 章与资料给示例文本模型、审核模型。'}</p>`,btn('跳过正文','skip')+primary(S.local?'开始导入':'允许分析并导入','next',true,!S.chapters.size),'',back]
}
function plot(){
 const n=S.n,failed=S.variant==='fail'||(!S.variant&&n===22),done=S.variant==='processed'
 const [unit,text,impact]=plots[n]||['章',steps[n],'跳过识别后将一并略过对应导入']
 const size=n===5?capacity():Math.max(chapterCount(),1),ok=done?size:Math.floor(size*.67)
 const state=done?tag('已完成','ok'):failed?tag('待处理','warn'):S.paused?tag('已暂停'):tag('处理中','accent')
 const action=done?primary('继续','next'):btn(failed?'重试未完成部分':S.paused?'继续导入':'暂停',failed?'rerun':'pause','',failed?'RotateCcw':S.paused?'Play':'Pause')+primary('跳过本步并继续','skip')
 return [`<div class="stack">${progress(size,[['已处理',ok,'ok'],[failed?'未完成':'待处理',size-ok,failed?'bad':'dim',true]],unit)}
 ${failed?note('部分章节未能处理','模型多次响应超时。'+impact+'。',link('查看详情','plotInfo')):''}
 <div class="box work"><div class="emblem ${done?'ok':failed?'warn':'accent'}">${i(done?'CircleCheck':failed?'Clock3':S.paused?'Pause':n===22?'Waypoints':'BookOpenText')}</div>
 <h2>${done?'本步处理完毕':failed?'已保留前 '+ok+' 章的结果':S.paused?'导入已暂停':'正在'+text}</h2>
 <p>${done?'可以进入下一步。':failed?'可以跳过剩余部分，继续「'+steps[nextNumber()]+'」。':'已完成的内容会保留，跳过后可继续后续步骤。'}</p>
 </div></div>`,action,state]
}
function verifyRows(){
 return [
 ['卷章与正文',chapterCount()?'已核对 '+chapterCount()+' 章正文':'未导入正文'],
 ['所选范围','未选内容已排除'],
 ['角色与场景关联',S.skippedAssoc?'保留场景，跳过 '+S.skippedAssoc+' 处无效关联':'已检查可用关联',S.skippedAssoc?'log':''],
 ['世界观归属','已核对设定所属世界',S.omitted.has(16)||!S.targets.has('世界观')||!counted('ok',16)?'':'md'],
 ...batchSteps.filter(n=>settingStep(n)&&!excluded(n)).map(n=>[target[n],S.omitted.has(n)?'已跳过本步':counted('ok',n)+' 项已导入'+(counted('skip',n)?'，'+counted('skip',n)+' 项已跳过':''),counted('skip',n)||S.omitted.has(n)?'log':'']),
 ['世界线与叙事线','已排除无法定位的引用'],
 ['章节细纲',S.omitted.has(24)||!S.targets.has('大纲')?'本次未要求补全细纲':S.resolved.has('outline')?'已修复缺失细纲':chapterCount()>2?'有 2 章缺少细纲':'未发现异常',S.omitted.has(24)||!S.targets.has('大纲')||S.resolved.has('outline')||chapterCount()<=2?'':'outline'],
 ['伏笔触点','已检查原文位置'],
 ['一致性复核',S.local?'仅本地导入':S.resolved.has('conflict')?'已按你的选择处理':S.omitted.has(12)?'未发现待处理矛盾':'1 处设定与正文不一致',S.local||S.resolved.has('conflict')||S.omitted.has(12)?'':'conflict']
 ]
}
function verification(){
 const list=verifyRows(),count=list.filter(r=>['conflict','outline'].includes(r[2])).length
 return [`<div class="stack">${count?note('还有 '+count+' 项可以处理','跳过后保留原文，略去有问题的推断和缺失内容。',link('查看记录','log')):note('校验已完成','可以将有效内容保存到所选目录。',link('查看记录','log'),'good','ShieldCheck')}
 <div class="checks">${list.map(([label,detail,a])=>{
  const err=['conflict','outline'].includes(a)
  return `<div class="checkrow"><div class="row"><span class="${err||a==='log'?'warn':'ok'}">${i(err?'CircleAlert':a==='log'?'Info':'CircleCheck')}</span><strong>${label}</strong></div><p>${detail}</p>${a?btn(({log:'查看明细',md:'预览设定',outline:'修复细纲',conflict:'处理矛盾'})[a],a==='md'?'mdSheet':a,'small'):'<span></span>'}</div>`
 }).join('')}</div>
 <div class="between wrap med sub"><span class="row">${i('FolderOpen')}${esc(S.directory)}</span>${link('更换目录','directory')}</div>
 </div>`,primary(count?'跳过问题并保存':'保存作品',count?'partial':'save',false),tag(count?'待确认':'已核对',count?'warn':'ok')]
}
function stats(){
 return [['正文',chapterCount(),'章'],...[10,12,14,16].map(n=>[catalogs[n][0],S.omitted.has(n)||(!S.source.has(target[n])&&!S.targets.has(target[n]))?0:counted('ok',n),'项']),['创作设定',batchSteps.filter(n=>settingStep(n)&&!excluded(n)&&!S.omitted.has(n)).reduce((sum,n)=>sum+counted('ok',n),0),'项']]
}
function finish(){
 if(S.variant==='auth')return [`<div class="stack">${note('保存目录需要重新授权','已处理的内容仍在本次导入中。重新选择原目录后即可继续保存。','','error','FolderOpen')}<div class="box between"><span>${esc(S.directory)}</span>${btn('重新授权','authorize')}</div></div>`,btn('结束且不保存','nosave')+primary('重试保存','authorize'),tag('未保存','warn'),'','保存作品']
 if(S.variant==='saving')return [`<div class="work">${i('FolderOpen')}<h2>正在写入所选目录</h2><p>保存期间不再调用模型。</p></div>`,btn('停止导入','stop'),tag('保存中'),'','保存作品']
 const none=S.variant==='empty',some=S.logs.some(r=>r.reason.includes('略过')||r.reason.includes('缺少')||r.reason.includes('跳过'))||S.skippedAssoc||batchSteps.some(n=>counted('skip',n)&&(S.targets.has(target[n])||S.source.has(target[n])))||S.omitted.size
 return [`<div class="stack"><div class="work done"><div class="emblem ${none?'warn':'ok'}">${i(none?'Info':'CheckCheck')}</div><h2>${none?'本次导入已结束':'《'+esc(S.title)+'》已保存'}</h2>
 <p>${none?'没有写入作品。原始文件保持不变。':esc(S.directory)}</p></div>
 ${none?'':`<div class="stats">${stats().map(([label,num,unit])=>`<div><small>${label}</small><div><b>${num}</b> ${unit}</div></div>`).join('')}</div>`}
 ${note(some?'部分内容已略过':'本次处理记录',none?'可核对未导入项目，重新选择来源。':some?'可在导入记录中查看跳过的条目和未建立的关联。':'可在导入记录中核对来源与范围。',link('导入记录','log'),some?'':'good','ClipboardList')}</div>`,primary(none?'重新导入':'打开作品',none?'preset:start':'open'),tag(none?'未保存':some?'部分导入':'已保存',none?'warn':'ok'),btn('关闭','exit','ghost'),none?'导入结束':'导入完成']
}
function modal(title,html,buttons='',wide=false){
 hideTip()
 if(!sheet.open)lastAction=document.activeElement?.dataset?.a
 sheet.className=wide?'wide':''
 sheet.setAttribute('aria-label',title)
 sheet.innerHTML=`<div class="between modalhead"><h2>${title}</h2>${icon('X','dismiss','关闭弹窗')}</div><div class="modalbody stack">${html}</div>${buttons?'<div class="modalfoot actions">'+buttons+'</div>':''}`
 if(!sheet.open)sheet.showModal()
 sheet.querySelector('.modalhead button').focus()
}
const cancel=()=>btn('取消','dismiss','ghost')
const promptAction=(title,text,label,act,danger=false)=>modal(title,`<p class="confirmtext">${text}</p>`,cancel()+btn(label,act,danger?'danger':'primary'))
function closeDialog(){if(S.variant!=='saving')clearTimeout(delayed);sheet.close();const ref=$$('[data-a]').find(el=>el.dataset.a===lastAction);if(ref)ref.focus({preventScroll:true})}
function toast(t){clearTimeout(toastId);$('#toast').textContent=t;$('#toast').classList.add('show');toastId=setTimeout(()=>$('#toast').classList.remove('show'),2600)}
function listButtons(items){
 return '<div class="choices">'+items.map(([name,act,ico,sub])=>btn(`<span class="grow">${esc(name)}${sub?'<small>'+esc(sub)+'</small>':''}</span>`,act,'ghost',ico,'ChevronRight')).join('')+'</div>'
}
function showSteps(){
 modal('全部步骤',`<p>设计稿可直接跳转至任一步骤。实际导入会按所选内容依次进行。</p><div class="overview">${stages.map((t,k)=>`<div><h4>${k+1}　${t}</h4>${steps.map((name,n)=>n<starts[k]||n>=starts[k+1]?'':btn(`<small>${String(n).padStart(2,'0')}</small>${name}`, 'go:'+n,'ghost '+(n===S.n?'here':''),'',S.omitted.has(n)||excluded(n)?'CircleMinus':n<S.n?'Check':'')).join('')}</div>`).join('')}</div>`,'',true)
}
function details(id){
 const n=bookNum(),r=S.books[n][id],pick=isPick(S.n),err=['fail','retry'].includes(r.status),flag=S.variant!=='blind'&&r.flag&&r.status==='ok'
 let html=`<div class="between"><span class="row">${i(r.ico)}${r.kind}</span>${pick?tag('清单核对'):S.parallel?jobStatus(r):status(r.status)}</div><div class="box stack"><div class="between"><p>${catalogs[n][4]}</p><b>${r.unlinked?'独立地点':esc(r.desc)}</b></div><div class="between"><p>识别来源</p>第一卷 · 第 ${id%12+1} 章</div>${r.alias?'<div>别名　'+esc(r.alias)+'</div>':''}</div>`
 let actions=btn('关闭','dismiss')
 html+='<p class="detailIntro">'+esc(summaryFor(n,r))+'</p>'
 if(pick){
  if(n===10)html+='<h3>角色类型</h3><div class="tabs">'+['主角','配角','反派'].map(v=>btn(v,'role:'+id+':'+v,'tab '+(r.desc===v?'on':''))).join('')+'</div>'+link('合并到其他角色','merge:'+id,'GitMerge')
  if(n===12)html+=note('原文核对','「小船绕过浮标，'+esc(r.name)+'的轮廓在雾气里显现。」',link('调整归属','parent:'+id),'info','BookOpen')
  actions=btn(r.picked?'取消选择':'选择此项','toggle:'+id)+primary('完成','dismiss',false)
 }else if(S.parallel){
  html+=note(jobLabel(r),taskHint(r),'',r.status==='fail'?'error':retryItem(r)?'':'info',jobStates[r.status][1])
  if(r.status==='fail')actions=btn('跳过此项','skipOne:'+id)+primary('立即重试','retry:'+id,false)
 }else if(S.variant==='blind'&&r.status==='ok'){
  html+=note('资料已提取，尚待校验','保存作品前会再次检查归属及引用。无法确认的关联不会写入。','','info','Info')
 }else if(flag){
  html+=note('上级地点未能导入','无法关联「'+esc(r.desc)+'」。可以保留「'+esc(r.name)+'」及其描述，作为独立地点导入。')
  actions=btn('重新检查','recheck')+primary('跳过此关联','unlink:'+id,false)
 }else if(err){
  html+=note(r.status==='fail'?'自动重试已用完':S.paused?'已暂停自动重试':S.retryActive?'正在重新导入':'正在等待重试',reasonFor(n,r))
  actions=btn('跳过此项','skipOne:'+id)+primary('立即重试','retry:'+id,false)
 }else html+=`<p>${r.status==='skip'?'本项不会写入作品。跳过原因已记入本次导入记录。':'已保留有效的资料和描述。'}</p>`
 modal(esc(r.name),html,actions)
}
function showSkip(){
 const n=S.n,entity=batchSteps.includes(n),flags=entity&&!S.motion?countFlags():0
 const nextStep=n===6?9:([9,11,13,15].includes(n)?nextNumber(n+1):nextNumber())
 let why=n===6?'不导入正文。依赖正文的推断也将略过，已有独立资料可以继续。':entity?`保留 ${counted('ok')} 项成功结果，停止重试，跳过其余 ${counted('fail')+counted('retry')} 项未完成内容。`:plots[n]?plots[n][2]+'。':'不再识别或导入此类资料，前面已完成的内容会保留。'
 if(S.parallel){
  const incomplete=rows().filter(r=>pendingState(r.status)||r.status==='fail').length
  why='保留 '+counted('ok')+' 项成功结果，跳过其余 '+incomplete+' 项未完成内容。已跳过的条目保持不变。'
 }
 if(S.motion&&n===8)why='保留已完成的 '+motionDone()+' 章正文，略过其余 '+(S.motion.total-motionDone())+' 章。'
 if(S.motion&&entity){
  const done=motionDone()
  why='保留 '+done+' 项成功结果，跳过其余 '+(S.motion.total-done)+' 项未完成内容。'
 }
 if(S.variant==='blind')why='将 '+counted('ok')+' 项结果保留到校验环节。保存前再次核对引用，只写入通过校验的内容，无法写入的项目会列在导入记录中。'
 if(flags)why=`保留 ${counted('ok')} 个场景及其描述，其中 ${flags} 个场景将作为独立地点导入。已跳过的 ${counted('skip')} 项保持不变。`
 modal(flags?'跳过未能建立的关联？':'跳过当前步骤？',`<p class="confirmtext">${why}</p><div class="box between"><span class="dim med">接下来</span><b>${n===6?(S.source.has('角色')?'识别角色':S.source.has('场景')?'识别场景':'校验与保存'):steps[nextStep]}</b></div>`,cancel()+primary('确认跳过并继续','skipConfirm'))
}
function skipConfirm(){
 const n=S.n
 if(S.variant==='blind')S.logs.push({title:'场景检查中断',reason:'转到校验环节重新核对引用'})
 if(n===6){S.hasBody=false;S.local=true;S.source.delete('正文');S.source.delete('大纲');S.targets.clear();S.omitted.add(7);S.omitted.add(8)}
 if(n===5||n===7){S.chapters=new Set([0]);S.single=true}
 if(n===8)S.chapters=new Set([...S.chapters].slice(0,S.motion?motionDone():Math.floor(chapterCount()*.67)))
 if(S.motion)S.motion.items.slice(motionDone()).forEach(r=>r.status='skip')
 if(batchSteps.includes(n)){
  const un=rows().filter(r=>['fail','retry'].includes(r.status))
  un.forEach(r=>r.status='skip')
  if(!counted('ok'))S.omitted.add(n)
 }else{
  if(!plots[n]||n!==8)S.omitted.add(n)
  if([9,11,13,15].includes(n))S.omitted.add(n+1)
  S.logs.push({title:steps[n],reason:plots[n]?plots[n][2]:n===6?'已排除正文和相关推断':'未导入此类资料'})
 }
 next()
}
function showLog(){
 const entries=[{title:'导入来源',reason:activeFiles().map(f=>f.name).join('、')},...S.logs]
 for(const n of batchSteps){
  if(!S.omitted.has(n)&&counted('skip',n)&&S.n>=n&&(S.targets.has(target[n])||S.source.has(target[n])))entries.push({title:steps[n],reason:counted('skip',n)+' 项已跳过',n})
  else if(S.omitted.has(n)&&(settingStep(n)||!S.omitted.has(n-1)))entries.push({title:steps[n],reason:'整步已跳过'})
 }
 if(S.skippedAssoc)entries.push({title:'场景关联',reason:S.skippedAssoc+' 个场景保留为独立地点'})
 modal('导入记录',`<p>《${esc(S.title)}》 · ${S.n===27&&S.variant==='done'?'已保存':'未保存'}</p>`+(entries.length?entries.map(e=>`<div class="box"><div class="between"><b>${esc(e.title)}</b><span class="dim med">${esc(e.reason)}</span></div>${e.n?'<details><summary>查看跳过项</summary><p>'+S.books[e.n].filter(v=>v.picked&&v.status==='skip').map(v=>esc(v.name)).join('、')+'</p></details>':''}</div>`).join(''):'<p>暂无遗漏记录。</p>'),btn('关闭','dismiss'))
}
function tick(){
 clearTimeout(timer)
 timer=setTimeout(()=>{
  if(S.paused||sheet.open){tick();return}
  if(!S.retryActive&&--S.seconds>0){if($('#clock'))$('#clock').textContent=S.seconds;tick();return}
  if(!S.retryActive){S.retryActive=true;render();tick();return}
  S.retryActive=false
  const pending=rows().filter(r=>r.status==='retry')
  if(pending[0])pending[0].status='ok'
  if(S.attempt>=3)pending.slice(1).forEach(r=>r.status='fail')
  S.seconds=[2,5,10][S.attempt++]||2
  if(!counted('retry')){S.filter='all';S.variant='recovered';S.paused=false}
  render()
  if(counted('retry'))tick()
 },1000)
}
function act(action){
 const [a,v,x]=action.split(':'),id=Number(v),n=S.n
 if(parallelAction(a,v,id))return
 const closeRender=()=>{if(sheet.open)sheet.close();render()}
 switch(a){
 case 'theme':document.documentElement.className=document.documentElement.className==='ink'?'paper':'ink';render();break
 case 'preset':preset(v);break
 case 'failures':failureExamples();break
 case 'reset':preset(S.mode);break
 case 'go':
  if((id>1&&!S.files.length)||(id>2&&!activeFiles().length)){if(sheet.open)closeDialog();toast('请先选择可导入的文件');break}
  if(parallelSteps.includes(id)&&S.n!==id){
   if(!S.books[id].some(r=>r.picked&&r.status!=='skip')){go(id);break}
   go(id,'parallel')
  }else if(!S.parallel||id!==n)go(id)
  else if(sheet.open)closeDialog()
  break
 case 'phase':if(S.motion){S.paused=false;S.motion.phase=id;S.motion.time=0;render()}break
 case 'steps':showSteps();break
 case 'dismiss':closeDialog();break
 case 'next':
  if(n===3&&!S.title.trim()){toast('请先填写作品名称');$('#title').focus();return}
  next();break
 case 'filter':S.filter=v;S.page=1;if(n===16&&v!=='all')S.closed.clear();render();break
 case 'clear':S.q='';S.filter='all';S.page=1;render();break
 case 'prev':case 'more':S.page+=a==='prev'?-1:1;listing();$('#listing').scrollTop=0;break
 case 'pause':
  S.paused=!S.paused
  if(S.motion){
   $('.timeline').classList.toggle('frozen',S.paused)
   $('.motionMain h2').textContent=S.paused?'导入已暂停':phases[S.motion.phase]
   $('.head .tag').outerHTML=motionPanel()[2]
   const button=$('footer [data-a="pause"]')
   button.innerHTML=S.paused?i('Play')+'继续导入':i('Pause')+'暂停'
  }else render()
  break
 case 'detail':details(id);break
 case 'skip':showSkip();break
 case 'skipConfirm':skipConfirm();break
 case 'skipOne':case 'unlink':{
  const r=S.books[n][id]
  if(a==='unlink'){r.flag=false;r.unlinked=true;S.skippedAssoc++}else r.status='skip'
  if(!counted('retry')){clearTimeout(timer);S.paused=false}
  if(!filtered().length)S.filter='all'
  if(!countFlags()&&!counted('fail')&&!counted('retry'))S.variant='recovered'
  closeRender();break
 }
 case 'reason':modal('关联检查中断',note('导入实体引用类型或归属无效','未能确定具体的场景或关联。已处理的条目仍在导入草稿中。','','error','CircleAlert'),btn('重新检查','recheck')+primary('跳过本步并继续','skip'));break
 case 'recheck':
  if(S.variant==='blind'){go(12);toast('已定位到 3 处异常关联');break}
  modal('正在重新检查关联','<p>只核对已有资料，不重新调用模型。</p>')
  clearTimeout(delayed);delayed=setTimeout(()=>{if(sheet.open)modal('仍有 '+countFlags()+' 处关联无法建立','<p>上级地点不在已导入的清单中。你可以跳过异常关联，保留场景名称和描述。</p>',cancel()+primary('跳过异常并继续','skip'))},600);break
 case 'retry':{
  const failed=rows().filter(r=>r.status==='fail'||r.status==='retry')
  for(const r of failed)if(v==='all'||r.id===id)r.status='retry'
  S.attempt=1;S.seconds=2;S.retryActive=false;S.paused=false;S.filter='all';S.page=1;closeRender();tick();break
 }
 case 'revise':modal('返回修改选择','<p>选择要修改的步骤。确认后会丢弃从该步开始的结果。</p>'+listButtons([2,3,4,6,9,11,13,15].filter(k=>k<n).map(k=>[steps[k],'backTo:'+k,'Undo2','将清除第 '+k+' 至 '+n+' 步的结果'])));break
 case 'backTo':promptAction('返回「'+steps[id]+'」？','第 '+id+' 至 '+n+' 步的结果将被清除，之前的结果保留。','确认返回','back:'+id);break
 case 'back':for(const k of [...S.omitted])if(k>=id)S.omitted.delete(k)
  for(const k of batchSteps)if(k>=id)S.books[k]=makeRows(k)
  if(id<=4)resetScope()
  if(id<=12){S.skippedAssoc=0;S.pendingCheck=false}
  S.logs=S.logs.filter(r=>steps.indexOf(r.title)<id&&steps.indexOf(r.title)>0);S.resolved.clear();go(id);break
 case 'hideSaving':
  $('#canvas').innerHTML='<div class="empty">'+i('FolderOpen')+'保存仍在进行，稍后将显示导入结果。</div>';break
 case 'stop':
  if(n===27&&['done','empty'].includes(S.variant)){act('exit');break}
  if(S.variant==='saving'){promptAction('停止保存并清理？','当前保存结束后将删除本次导入和未完成文件。原文件保持不变。','停止导入','exit',true);break}
  promptAction('停止本次导入？','本次导入的临时结果会被清除。原始文件不受影响。若只想略过当前问题，请返回选择跳过。','停止导入','exit',true);break
 case 'exit':case 'open':
  S.ready=false;clearTimeout(timer);clearTimeout(delayed);cancelAnimationFrame(frame);S.parallel=null;$('#batchBar').hidden=true;sheet.close()
  $('#canvas').innerHTML=`<div class="empty">${i(a==='open'?'BookOpen':'CircleCheck')}<h2>${a==='open'?'《'+esc(S.title)+'》':'已退出导入向导'}</h2><p>设计预览到此结束，未创建或修改真实文件。</p>${primary('重新体验','preset:start')}</div>`;break
 case 'allpick':case 'unpick':{
  const list=filtered(),on=a==='allpick'
  list.forEach(r=>r.picked=on)
  if(n===15)worldPick(list.flatMap(r=>family(r.id)),on)
  render();break
 }
 case 'toggle':{
  const b=S.books[bookNum()];b[id].picked=!b[id].picked
  if(n===15)worldPick(family(id),b[id].picked)
  closeRender();break
 }
 case 'role':S.books[10][id].desc=x;render();details(id);break
 case 'merge':modal('合并到其他角色',listButtons(rows().filter(r=>r.id!==id&&r.picked).map(r=>[r.name,'mergeAsk:'+id+':'+r.id,'UserRound',r.desc]))||'请选择目标角色');break
 case 'mergeAsk':promptAction('确认合并角色？','「'+S.books[10][id].name+'」将作为「'+S.books[10][x].name+'」的别名。','合并','mergeOK:'+id+':'+x);break
 case 'mergeOK':{const b=S.books[10];b[x].alias=b[id].name;b.splice(id,1);b.forEach((r,j)=>r.id=j);closeRender();break}
 case 'parent':modal('核对上级地点','<p>仅列出原文中可核对的地点。</p>'+listButtons(['白塔港','外环海域','独立地点'].filter(k=>k!==S.books[12][id].name).map(k=>[k,'parentSet:'+id+':'+k,'MapPin'])));break
 case 'parentSet':Object.assign(S.books[12][id],{desc:x,flag:false,unlinked:false});closeRender();break
 case 'rosterNext':
  if([...S.images].some(k=>({头像:10,立绘:10,外景图:12,内景图:12,物品图标:14})[k]===bookNum())){promptAction('允许保存后生成图片？','作品保存后，会把所选实体的外观描述发送给示例图像模型。图片失败不影响文字结果。','允许并导入','next');break}
  next();break
 case 'detect':go(n,'detect');break
 case 'simulate':go(n,'fail');break
 case 'processed':if(isPick(n)||batchSteps.includes(n))go(n);else go(n,'processed');break
 case 'rerun':go(n,'running');break
 case 'plotInfo':modal('未完成的章节','<p>模型多次响应超时。重试只处理下列未完成范围，已确认的结果会保留。</p><div class="box">第 '+(Math.floor(chapterCount()*.67)+1)+' 至 '+chapterCount()+' 章</div>',btn('跳过本步','skip')+primary('重试未完成部分','rerun',false));break
 case 'entryModes':modal('选择入口',listButtons(['创建作品','打开作品','导入作品'].map((t,j)=>[t,j===2?'dismiss':'outside','BookOpen'])));break
 case 'outside':closeDialog();toast('本稿只演示导入作品流程');break
 case 'file':modal('选择示例来源','<p>预览使用虚构作品，不会读取电脑中的文件。</p>'+listButtons(['txt','epub','pdf','docx'].map(t=>['雾海长歌.'+t,'source:'+t,'FileText'])));break
 case 'source':chooseSource('',v);closeRender();break
 case 'folder':folderPicker();break
 case 'folderPick':chooseSource(v);closeRender();break
 case 'removeFile':changeFile(id,true);break
 case 'undoFile':changeFile(0,false);break
 case 'readVolume':case 'read':readBody(id);break
 case 'readFile':readBody(0,'file',id);break
 case 'readInFile':readBody(Number(x),'file',id);break
 case 'encoding':modal('选择文本编码',listButtons(['GB18030','UTF-8','UTF-16LE','UTF-16BE'].map(t=>[t,'charset:'+id+':'+t,t===S.files.find(f=>f.key===id).encoding?'Check':'FileText'])));break
 case 'charset':Object.assign(S.files.find(f=>f.key===id),{encoding:x,custom:true});closeRender();break
 case 'pdf':modal('核对 PDF 页面','<p>排除封面和不需要的页面，保留可识别的正文。</p><div class="box stack">'+['封面 · 图片页','目录','第一卷 · 潮汐','第一章 · 雾中的来船'].map((v,j)=>checkbox(v,'pdf:'+j,S.pdf?S.pdf.has(j):j>1)).join('')+'</div>',cancel()+primary('确认范围','dismiss',false));break
 case 'directory':modal('选择示例空目录',listButtons(['作品库','本地文稿','新建作品'].map(t=>[t+' / '+S.title,'dir:'+t,'FolderOpen'])));break
 case 'dir':S.directory=v+' / '+S.title;closeRender();break
 case 'targets':S.targets=new Set(S.targets.size===kinds.length-1?[]:kinds.slice(1));render();break
 case 'applyKinds':S.hasBody=S.source.has('正文');S.local=!S.ai||!S.hasBody
  if(S.local)S.targets.clear()
  if(!S.hasBody&&S.source.size===1&&S.source.has('大纲')){go(26);break}
  next();break
 case 'fold':{
  const pos=$('#listing').scrollTop
  if(S.closed.has(v))S.closed.delete(v)
  else S.closed.add(v)
  listing();$('#listing').scrollTop=pos
  document.querySelector('[data-a="fold:'+v+'"]')?.focus({preventScroll:true});break
 }
 case 'directoryMenu':toggleDirectory();break
 case 'worldDirectory':{
  const saved=S.directoryState
  go(16)
  if(saved){Object.assign(S,saved);delete S.directoryState;render();$('#listing').scrollTop=saved.scroll}
  break
 }
 case 'md':{
  const first=worldOrder.find(k=>S.books[16][k].picked&&S.books[16][k].status==='ok')
  if(first===undefined){toast('没有可预览的设定');break}
  S.directoryState={closed:new Set(S.closed),beforeSearch:S.beforeSearch,filter:S.filter,q:S.q,scroll:$('#listing').scrollTop}
  S.viewMode=Number.isFinite(id)?id:first
  go(16,'md');break
 }
 case 'doc':S.viewMode=id;S.raw=false;render();$('.scroll').scrollTop=0;break
 case 'raw':S.raw=!S.raw;render();break
 case 'mdSheet':{const {name,html}=documentParts(worldOrder.find(k=>S.books[16][k].picked&&S.books[16][k].status==='ok'));modal(name,'<article class="document">'+html+'</article>',btn('返回校验','dismiss'),true);break}
 case 'log':showLog();break
 case 'outline':S.resolved.add('outline');render();toast('已修复 2 章细纲');break
 case 'conflict':modal('处理设定矛盾','<div class="box stack"><div><small class="dim">原设定</small><h3>钟楼在港口北侧</h3></div><div><small class="dim">正文 · 第六章</small><h3>钟楼坐落在南岸集市边。</h3></div></div><p>跳过时保留原文，不写入有争议的推断。</p>'+listButtons([['依据正文更新设定','resolve:正文','Check'],['保留设定并补充解释','explain','PenLine'],['核对正文修改建议','patch','FilePenLine']]),btn('跳过冲突','resolve:跳过'));break
 case 'explain':modal('说明保留设定的原因','<textarea id="explain" placeholder="补充解释" rows="3"></textarea>',cancel()+primary('确认保留','resolve:解释',false));break
 case 'patch':modal('逐处确认正文修改','<p>只修改导入副本，源文件不受影响。</p><div class="box stack"><del class="bad">钟楼坐落在南岸集市边。</del><ins class="ok">钟楼坐落在港口北侧。</ins></div>',btn('拒绝修改','conflict')+primary('批准此处修改','resolve:修改',false));break
 case 'resolve':if(v==='解释'&&!$('#explain').value.trim()){$('#explain').setCustomValidity('请填写解释');$('#explain').reportValidity();return}
  S.resolved.add('conflict');S.logs.push({title:'一致性复核',reason:'已处理 · '+v});closeRender();break
 case 'partial':promptAction('仅保存有效内容？','原文和已核对的资料都会保留。尚未解决的问题将列入导入记录，不会自动修改正文。','确认保存','save');break
 case 'save':
  if(!S.omitted.has(24)&&!S.resolved.has('outline')&&chapterCount()>2&&S.targets.has('大纲'))S.logs.push({title:'细纲',reason:'2 章缺少细纲'})
  if(!S.resolved.has('conflict')&&!S.local&&!S.omitted.has(12))S.logs.push({title:'一致性复核',reason:'保留原文，已略过争议推断'})
  if(!stats().some(([,count])=>count)&&!S.source.has('大纲')){go(27,'empty');break}
  go(27,'saving');delayed=setTimeout(()=>{if(!sheet.open)go(27,'done');else S.ready=true},850);break
 case 'auth':go(27,'auth');break
 case 'authorize':go(27,'done');break
 case 'nosave':promptAction('结束且不保存？','本次导入的有效内容不会写入作品。','结束导入','empty',true);break
 case 'empty':go(27,'empty');break
 }
}
document.addEventListener('click',e=>{const el=e.target.closest('[data-a]');if(el&&!el.disabled)act(el.dataset.a)})
document.addEventListener('input',e=>{
 if(e.target.id==='title'){S.title=e.target.value;$('.book b').textContent=S.title||'未命名作品';S.directory=S.directory.split(' / ')[0]+' / '+S.title;const path=$('.field .box .clip');if(path)path.textContent=S.directory}
 if(e.target.id==='find'&&!e.isComposing){searchRows(e.target.value)}
})
document.addEventListener('compositionend',e=>{if(e.target.id==='find'){searchRows(e.target.value)}})
document.addEventListener('change',e=>{
 const key=e.target.dataset.c
 if(!key)return
 const [a,v]=key.split(':'),on=e.target.checked,k=Number(v)
 const set=(collection,item)=>on?collection.add(item):collection.delete(item)
 if(a==='pdf'){S.pdf??=new Set([2,3]);set(S.pdf,k);return}
 if(a==='included'){S.files.find(f=>f.key===k).included=on;resetScope()}
 if(a==='src'){set(S.source,v);if(S.source.has('正文'))S.source.add('大纲')}
 if(a==='ai')S.ai=on
 if(a==='target')set(S.targets,v)
 if(a==='pick')S.books[bookNum()][k].picked=on
 if(a==='image')set(S.images,v)
 if(a==='allCh')S.chapters=new Set(on?availableChapters():[])
 if(a==='volume')for(const j of e.target.dataset.ids.split(',').map(Number)) set(S.chapters,j)
 if(a==='world'){
  const ids=e.target.dataset.ids.split(',').map(Number)
  if(!S.q||ids.every(t=>t===k))worldPick(family(k),on)
  else worldPick(ids,on)
 }
 if(a==='ch')set(S.chapters,k)
 const pos=$('#listing')?.scrollTop
 render()
 if($('#listing'))$('#listing').scrollTop=pos
})
// Keep the entire source panel active when dragging across rows or controls.
function sourceDrag(e){
 e.preventDefault()
 const drop=$('#drop')
 if(!drop)return
 const inside=!sheet.open&&drop.contains(e.target)
 drop.classList.toggle('over',inside&&e.type!=='drop')
 if(e.type==='drop'&&inside){
  const folder=e.dataTransfer?.items?.[0]?.webkitGetAsEntry?.()?.isDirectory
  act(folder?'folder':'file')
 }
}
for(const type of ['dragenter','dragover','drop'])document.addEventListener(type,sourceDrag)
document.addEventListener('dragleave',e=>{
 const drop=$('#drop')
 if(drop&&!drop.contains(e.relatedTarget))drop.classList.remove('over')
})
document.addEventListener('dragend',()=>$('#drop')?.classList.remove('over'))
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!sheet.open){e.preventDefault();act(S.variant==='saving'?'hideSaving':'stop')}})
sheet.addEventListener('close',()=>{if(S.ready){S.ready=false;go(27,'done')}})
sheet.addEventListener('click',e=>{if(e.target===sheet){const b=sheet.getBoundingClientRect();if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)closeDialog()}})
