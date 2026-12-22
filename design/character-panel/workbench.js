// Only the review page uses this workspace and its in-memory tabs.
const frame={side:260,chat:440,left:true,center:true,right:true,fit:true,pane:'right',category:'角色',closed:new Set(),records:new Map(),opened:[],current:0,image:null,profileCache:new Map()}
let themeChoice='paper'
const relatedInfo=[
  null,
  ['二十七岁','男','渡船船主','守着潮生渡最后一条旧船的船主。认得每一条暗流，也认得沈听澜寄出的每一封信。','他和沈听澜自幼相识。旁人说他没有一句正经话，他却记得河道上每一个曾经失踪的人。','善谈','心细'],
  ['三十一岁','女','红绡镖局总镖头','带领镖队往返南北两岸，正在寻找一批失踪的官银。','她讨厌别人欠她人情，更不愿自己欠人情。北岸决堤之后，她和沈听澜之间的账越来越算不清。','果决','好胜'],
  ['六十八岁','男','听潮阁前阁主','沈听澜的授业恩师。十四年前在潮生渡救起她，后因一封认罪书被逐出门。','老人记得每一任摆渡人的名字。离开山门之前，唯独没有向最小的徒弟告别。','沉稳','守密'],
  ['二十五岁','女','照月堂医师','在南岸开药铺行医，曾经替沈听澜缝合过一道剑伤。','药铺后院的门从不上锁，她说那是留给夜里赶路，不愿惊动旁人的病人。','温和','细致'],
  ['四十一岁','男','北岸守将','旧案发生当夜负责封锁码头，是沈听澜追查多年的对手。','他坚称自己只是奉命行事，却将当年的军令在怀里揣了十四年。','多疑','强硬'],
  ['二十九岁','男','行商','时常出入渡口的神秘商人，曾经在暗处观察沈听澜。','他知道一封没有落款的信用的是什么纸，也知道纸坊早在十年前就已关门。','谨慎','机敏']
]
function workReset(){
  frame.current=0;frame.image=null;frame.records.clear();frame.profileCache.clear()
  frame.opened=['0'];frame.category='角色';frame.closed.clear();frame.pane='right';frame.right=true
  state.people[0]=state.name
  frame.records.set(0,state)
  $('#picture').hidden=true;panel.hidden=false
  frame.draft='';if($('#chatText'))$('#chatText').value=''
  drawShell()
}
function profile(id){
  if(frame.records.has(id))return frame.records.get(id)
  const base=frame.records.get(0)
  const p=example('empty')
  const info=relatedInfo[id]||['','','',base.incoming.find(x=>x[0]===id)?.[1]||base.out.find(x=>x[0]===id)?.[1]||'','']
  Object.assign(p,{name:base.people[id],people:base.people,age:info[0],gender:info[1],job:info[2],bio:info[3],personality:info[4],tags:info.slice(5),role:[5,6].includes(id)?'反派':'配角'})
  p.out=base.incoming.filter(r=>r[0]===id).map(r=>reverseEntry(r,0))
  p.incoming=base.out.filter(r=>r[0]===id).map(r=>reverseEntry(r,0))
  frame.records.set(id,p)
  return p
}
function shellButton(act,icon,title,text='',extra=''){
  return `<button data-shell="${act}" title="${esc(title)}" aria-label="${esc(title)}" ${extra}>${icon?ico(icon):''}${esc(text)}</button>`
}
function openDocument(key){
  if(modal.open)modal.close()
  hidePeek()
  const [serial,kind]=String(key).split('-'),id=Number(serial)
  if(!frame.opened.includes(String(key)))frame.opened.push(String(key))
  if(id!==frame.current){
    for(const s of drafts)dropStage(s)
    frame.profileCache.set(frame.current,{tab,view,active,pg,query,zoom,scope,overview,bioOpen,dirty,positions,panX,panY,
      modes:modeMemo,warns:warnings,open:[...expanded],folded:fold,y:frame.image?frame.beforePicture:scrollBox.scrollTop})
    const prev=frame.profileCache.get(id)
    frame.current=id
    state=profile(id)
    // Keep reverse records in sync when navigating between mock character tabs.
    const unseen=state.incoming.filter(([from])=>!frame.records.has(from))
    for(const [from,other] of frame.records){
      for(const item of other.out)if(item[0]===id)unseen.push(reverseEntry(item,from))
    }
    const order=state.incoming.map(([from])=>from)
    const rank=from=>order.includes(from)?order.indexOf(from):order.length
    state.incoming=unseen.sort(([a],[b])=>rank(a)-rank(b))
    tab=prev?.tab||'identity';view=prev?.view||'graph';active=prev?.active??null;pg=prev?.pg||0;query=prev?.query||''
    scope=prev?.scope||'all';overview=prev?.overview??true;bioOpen=!!prev?.bioOpen;dirty=!!prev?.dirty||editedSources.has(state)
    positions=prev?.positions||{};modeMemo=prev?.modes||new Map();warnings=prev?.warns||new Map()
    expanded.clear();prev?.open.forEach(st=>expanded.add(st));fold=prev?.folded||new Set()
    zoom=prev?.zoom||1;panX=prev?.panX||0;panY=prev?.panY||0
    panel.hidden=false;frame.image=null
    render(true);scrollBox.scrollTop=prev?.y||0
  }
  frame.right=true;frame.pane='right'
  if(kind&&!frame.image)frame.beforePicture=scrollBox.scrollTop
  const oldImage=frame.image
  frame.image=kind||null
  panel.hidden=!!kind;$('#picture').hidden=!kind
  if(kind)drawPicture(kind)
  else if(oldImage)scrollBox.scrollTop=frame.beforePicture||0
  drawShell()
  if(!kind){camera();size()}
}
function closeDocument(key){
  const j=frame.opened.indexOf(key)
  frame.opened.splice(j,1)
  if(String(frame.current)+(frame.image?'-'+frame.image:'')===key){
    if(frame.opened.length)openDocument(frame.opened[Math.max(0,j-1)])
    else{frame.right=false;frame.center=true;frame.pane='center';drawShell()}
  }else drawShell()
}
function jumpPerson(id){
  if(typeof id==='number')openDocument(String(id))
}
function macDots(){
  return '<span class="mac" aria-hidden="true"><i></i><i></i><i></i></span>'
}
function treeRow(id){
  return `<button class="treeRow" data-shell="character" data-key="${id}" aria-current="${id===frame.current&&frame.right}">${avatar(id,state.people[id])}<span>${esc(state.people[id])}</span></button>`
}
function drawNav(){
  const data=state.people.map((n,i)=>i)
  const headers=['作品','设定','角色','正文','对话']
  const nav=frame.category
  const rootClosed=frame.closed.has('book')
  let tree=`<button data-shell="collapse" data-section="book" class="treeRoot">${ico(rootClosed?'chevron-right':'chevron-down')}${ico(rootClosed?'folder':'folder-open')}潮生渡</button>`
  if(!rootClosed){
    if(nav==='角色'){
      for(const type of ['主角','配角','反派']){
        const ids=data.filter(i=>(frame.records.get(i)?.role||([5,6].includes(i)?'反派':'配角'))===type)
        const closed=frame.closed.has(type)
        tree+=`<button class="branch" data-shell="collapse" data-section="${type}">${ico(closed?'chevron-right':'chevron-down')}${ico('users-round')}${type}（${ids.length}）</button>`
        if(!closed)tree+=ids.map(treeRow).join('')
      }
    }else{
      const entries={作品:['设定','角色','正文','对话'],设定:['主题','文风','世界观','金手指','伏笔'],正文:['第一卷 · 旧渡','第一章 · 渡口来信','第二章 · 旧船'],对话:['沈听澜与陆怀舟的重逢']}[nav]
      tree+=entries.map(t=>shellButton(headers.includes(t)?'category':nav==='对话'?'center':'demo','file-text',t,t,`class="branch" data-name="${t}"`)).join('')
    }
  }
  const box=$('#navPane'),y=$('.tree',box)?.scrollTop||0
  box.innerHTML=`<div class="caption">${macDots()}${shellButton('side','panel-left','隐藏左侧导航栏')}</div>
    <div class="logo"><img src="../assets/seal-mark-${theme()}.svg" alt="">玄印写作</div>
    ${shellButton('new','message-circle-plus','新建对话','新建对话','class="newChat"')}
    <div class="categories">${headers.map(t=>shellButton('category','',t,t,`data-name="${t}" aria-pressed="${nav===t}"`)).join('')}</div>
    <div class="tree">${tree}</div>
    <div class="account"><span class="avatar">作</span><span>本地作者</span>${shellButton('theme',theme()==='paper'?'moon':'sun','切换主题','','class="end"')}${shellButton('demo','settings','设置')}</div>`
  $('.tree',box).scrollTop=y
}
function drawChat(){
  const box=$('#chatPane')
  if($('#chatText'))frame.draft=$('#chatText').value
  const title='沈听澜与陆怀舟的重逢'
  box.innerHTML=`<div class="caption">${frame.left?'':macDots()+shellButton('side','panel-left','显示左侧导航栏')}${ico('message-square')}<span class="flex">${title}</span>${!frame.right?shellButton('content','panel-right','显示内容面板'):''}</div>
    <div class="chatStory">
      <div class="question">沈听澜和陆怀舟十年后在渡口重逢。我想写出两人很熟悉，但又有了隔阂的感觉。</div>
      <p>让他们先认出彼此的习惯，再认出人。</p>
      <p>陆怀舟在船头打了个双环结，绳尾照旧留着三寸。沈听澜走过去，抬脚踩住了绳子。</p>
      <blockquote>“又留这么长，等着绊谁？”<br>“等一个走路不看脚下的人。”</blockquote>
      <p>他笑着伸手接她的行李。她却把包袱换到另一边，自己上了船。</p>
      <p><strong>这一处换手</strong>就够了。十年前她会把包袱扔给他，如今包袱里藏着师父的密信。</p>
      <div class="referenceRow">${shellButton('character','user-round',state.people[0],state.people[0],'data-key="0"')}${shellButton('character','user-round',state.people[1],state.people[1],'data-key="1"')}</div>
    </div>
    <div class="composer"><div class="inline">${ico('book-open')}潮生渡${ico('chevron-down')}</div>
      <textarea id="chatText" rows="2" aria-label="对话草稿" placeholder="输入内容，开始创作…">${esc(frame.draft||'')}</textarea>
      <div class="row">${shellButton('demo','plus','添加引用')}${shellButton('demo','at-sign','提及')}${shellButton('demo','box','选择模型','选择模型')}<span class="flex"></span>${shellButton('demo','sliders-horizontal','对话模式')}${shellButton('demo','arrow-up','设计稿不发送消息','','disabled')}</div>
    </div>`
}
function drawBar(){
  const activeKey=String(frame.current)+(frame.image?'-'+frame.image:'')
  $('#contentBar').innerHTML=(!frame.left&&!frame.center?macDots()+shellButton('side','panel-left','显示左侧导航栏'):'')+`<div class="openDocs">${frame.opened.map(key=>{
    const [id,kind]=key.split('-')
    const t=(kind?kind==='avatar'?'头像 · ':'立绘 · ':'')+state.people[id]
    return `<div class="doc" aria-current="${activeKey===key}">${shellButton('character',kind?'image':'user-round',t,t,`data-key="${key}"`)}${shellButton('close','x','关闭 '+t,'',`data-key="${key}"`)}</div>`
  }).join('')}</div>${shellButton('full',frame.center?'maximize-2':'minimize-2',frame.center?'进入全屏（隐藏 AI 对话）':'退出全屏（显示 AI 对话）')}${shellButton('content','panel-right','隐藏内容面板')}`
  const activeDoc=$('.doc[aria-current=true]')
  if(activeDoc)activeDoc.parentElement.scrollLeft=activeDoc.offsetLeft-activeDoc.parentElement.offsetLeft-12
}
function sizeFrame(){
  const w=$('#workbench'),small=innerWidth<900&&!frame.fit
  const scale=frame.fit&&innerWidth<1260?innerWidth/1260:1
  w.style.zoom=scale
  w.dataset.narrow=String(small)
  $('#mobileNav').hidden=!small
  $('#frameMode').innerHTML=ico(frame.fit?'scan':'panels-top-left')+(frame.fit?'实际大小':'完整工作台')
  $('#frameMode').hidden=innerWidth>=1260
  const width=w.clientWidth
  const left=small?frame.pane==='left':frame.left
  const chat=small?frame.pane==='center':frame.center
  const right=small?frame.pane==='right':frame.right
  const side=Math.min(frame.side,Math.max(200,width-(right?width*.30:0)-(chat?422:0)))
  let nav=left?(small?width:side):0
  const middle=!chat?0:!right?width-nav-1:Math.min(frame.chat,Math.max(420,width*.70-nav-2))
  w.style.gridTemplateColumns=`${nav}px ${left&&!small?1:0}px ${middle}px ${chat&&right&&!small?1:0}px minmax(0,1fr)`
  $('#navPane').hidden=!left;$('#chatPane').hidden=!chat;$('#rightPane').hidden=!right
  $('[data-split=side]').hidden=!left||small
  $('[data-split=chat]').hidden=!chat||!right||small
  for(const el of $$('#mobileNav button'))el.setAttribute('aria-pressed',el.dataset.shell===frame.pane)
  iconize()
}
function drawShell(){
  drawNav();drawChat();drawBar();sizeFrame()
}
function showPicture(kind,id=frame.current){
  const person=profile(id),target=person.name.trim()||'未命名角色'
  const portrait=kind==='portrait',label=portrait?'立绘':'头像'
  const has=portrait?person.portrait:id<=6&&(id!==0||person.portrait)
  const image=portrait?'<div class="previewImg"></div>':avatar(id,target).replace('avatar ','avatar big ')
  pop(label+' · '+target,`${has?image:`<div class="empty">${ico('image')}<p>暂无${label}</p></div>`}
    ${ro?'':`<footer>${btn('cancel','','关闭','outline')}${shellButton('image','image-plus','编辑或生成'+label,'编辑 / 生成'+label,`class="fill" data-key="${id}-${kind}"`)}</footer>`}`)
  modal.classList.add('photoDialog')
}
function drawPicture(kind){
  const label=kind==='avatar'?'头像':'立绘'
  const art=frame.current===0&&state.portrait?'<div class="originalArt"></div>':frame.current>0&&frame.current<=6?avatar(frame.current,name()):''
  const has=kind==='avatar'?!!art:state.portrait
  $('#picture').innerHTML=`<div class="pictureHead row">${label} · ${esc(name())}<span class="num">${kind==='avatar'?'1:1':'2:3'}</span></div>
    <div class="imageSpace"><section>
      <div class="cropArea ${kind}">${has?`<div class="imageFrame">${art}<div class="cropBox"></div></div>`:'<div class="small">还没有原始图像</div>'}
        ${shellButton('demo','upload','上传图片','上传图片','class="outline"')}</div>
      <label>文生图提示词<textarea class="input" rows="8" placeholder="描述想要的画面：构图、外貌、服饰、姿态、画风…"></textarea></label>
      <div class="row wrap">${shellButton('demo','box','选择文生图模型','选择文生图模型','class="outline"')}${shellButton('demo','sparkles','AI 帮写提示词','AI 帮写提示词','class="outline"')}<button class="fill end" disabled>${ico('wand-sparkles')}生成图片</button></div>
      <small>尚未配置文生图模型，请到「设置 → 模型」添加。</small></section>
      <aside><p>${label}预览（实际效果）</p><div class="actual">${has?kind==='avatar'?avatar(frame.current,name()):art:ico('image')}</div><small>拖动左侧大图中的虚线框，调整显示区域</small><hr><p>历史版本</p><small>生成或上传的图片会保留在这里，可随时切回任意版本。</small></aside>
    </div>`
}
document.addEventListener('click',e=>{
  const btn=e.target.closest('[data-shell]')
  if(!btn)return
  const {shell,key,section,name:cat}=btn.dataset
  switch(shell){
    case 'theme':setTheme(theme()==='paper'?'ink':'paper');return
    case 'new':frame.center=true;frame.pane='center';drawShell();$('#chatText').focus();return
    case 'category':frame.category=cat;drawNav();iconize();return
    case 'collapse':if(frame.closed.has(section))frame.closed.delete(section);else frame.closed.add(section);drawNav();iconize();return
    case 'go-profile':if(Number(key)===frame.current){modal.close();changeTab('identity');return}jumpPerson(Number(key));return
    case 'character':case 'image':openDocument(key);return
    case 'close':closeDocument(key);return
    case 'fit':frame.fit=!frame.fit;frame.pane='right';break
    case 'side':frame.left=!frame.left;break
    case 'full':frame.center=!frame.center;frame.right=true;break
    case 'content':frame.right=!frame.right;frame.center=true;frame.pane=frame.right?'right':'center'
      if(frame.right&&!frame.opened.length)return openDocument(String(frame.current))
      break
    case 'left':case 'right':case 'center':frame.pane=shell;break
    case 'demo':notify('本稿仅演示角色面板，其他操作沿用现有界面。');return
  }
  drawShell()
})
function changeSplit(type,value){
  if(type==='side')frame.side=Math.max(200,Math.min(420,value))
  else frame.chat=Math.max(420,Math.min(value,$('#workbench').clientWidth*.70-$('#navPane').offsetWidth-2))
  sizeFrame()
}
document.addEventListener('pointerdown',e=>{
  const sep=e.target.closest('[data-split]')
  if(!sep)return
  const type=sep.dataset.split,initial=$(type==='side'?'#navPane':'#chatPane').offsetWidth
  sep.setPointerCapture(e.pointerId)
  sep.onpointermove=ev=>changeSplit(type,initial+(ev.clientX-e.clientX)/Number($('#workbench').style.zoom))
  sep.onlostpointercapture=()=>sep.onpointermove=null
})
document.addEventListener('keydown',e=>{
  if(e.target.dataset.split&&['ArrowLeft','ArrowRight'].includes(e.key)){
    e.preventDefault()
    const type=e.target.dataset.split
    changeSplit(type,frame[type]+(e.key==='ArrowLeft'?-16:16))
  }
})
window.addEventListener('resize',()=>{hidePeek();sizeFrame()})
