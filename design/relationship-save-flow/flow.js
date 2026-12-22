// Design-only state. All changes and messages live within this page.
'use strict'
const baseline=structuredClone(data)
const updates=[
  {id:2,old:'对手',why:'双方约定共同追查渡口密信。'},
  {id:4,old:'未命名',why:'林照月的师门记录补充了入门顺序。'},
  {id:6,old:'旧识',why:'温行简开始为沈听澜传递密信。'}
]
let flow, afterAction, detachPicker, modal='', focusBefore
const byId=id=>data[id-1].rows[0]
const hasDraft=id=>flow.drafts.has(id)
const processing=()=>flow.phase==='busy'
const syncing=id=>state.sync && flow.active.some(item=>item.id===id)
const esc=text=>String(text||'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const arrow=icon('arrow-right')
const loader=icon('loader-circle','spin')
const check=icon('circle-check')
const iconButton=(action,ico,label,cls='')=>`<button data-flow="${action}" class="${cls}" aria-label="${label}" title="${label}">${icon(ico)}</button>`
const button=(action,caption,cls='',id='')=>`<button data-flow="${action}" data-id="${id}" class="${cls}">${caption}</button>`
const row=(id,content,note='',tail='')=>`<div class="record">${face(id)}<div class="desc"><div class="diff"><strong>${people[id]}</strong>${content?'<i class="vline"></i>'+content:''}</div>${note?'<small>'+esc(note)+'</small>':''}</div>${tail}</div>`
const diff=(a,b)=>a===b?'修改了关系描述':`<span class="before">${esc(a)}</span>${arrow}<span class="after">${esc(b)}</span>`
const note=(label,warn=false)=>`<div class="note ${warn?'warn':''}">${icon(warn?'triangle-alert':'info')}<span>${label}</span></div>`
const actions=(primary,text,secondary='取消',back='close')=>`<div class="dialogActions">${secondary?button(back,secondary,'outline'):''}${button(primary,text,'mainAction')}</div>`
function markScene(scene){
  flow.scene=scene
  all('[data-scene]').forEach(b=>pres(b,b.dataset.scene===scene))
  $('extra').value=all('#extra option').some(o=>o.value===scene)?scene:''
  $('extra').classList.toggle('active',!!$('extra').value)
}
function initial(scene,first=false){
  clearTimeout(afterAction);clearTimeout(timer);hide()
  $('toast').hidden=$('popover').hidden=true
  data.splice(0,data.length,...structuredClone(baseline))
  const phase=({manual:'draft',ready:'ready',done:'done',busy:'busy',error:'error',noModel:'noModel',mixed:'draft'})[scene]||'idle'
  flow={phase,drafts:new Map(),sent:[],changes:[],remaining:[],status:'',active:[],ack:false}
  const pre= ['changed','declined','syncing','mixed'].includes(scene)
  if(pre || scene==='partial'){
    flow.remaining=pre?updates.slice():updates.slice(2)
    flow.remaining.forEach(u=>byId(u.id).label=u.old==='未命名'?'对方记录':u.old)
  }
  if(scene==='saved'||scene==='partial'){
    flow.changes=scene==='saved'?updates.slice():updates.slice(0,2)
    flow.status=scene
  }
  if(scene==='declined'||scene==='partial'){flow.ack=true;flow.status=scene}
  Object.assign(state,{stage:false,sync:scene==='syncing',term:'',dir:'',tab:0,view:'graph',page:0,x:0,y:0,z:1,pinned:0,hover:0,
    layout:first&&q.get('layout')==='focus'?'focus':'normal'})
  overview=false
  if(state.sync)flow.active=flow.remaining
  if(phase!=='idle'){
    const r=byId(1)
    flow.drafts.set(1,{...r})
    Object.assign(r,{label:'青梅竹马',note:'两人自幼相伴，约定每年在南渡口点亮同一盏河灯。'})
    if(phase==='done'){flow.sent=[1];flow.drafts.clear();r.dir='both'}
    else state.stage=true
    state.pinned=1
  }
  markScene(scene)
  if(first)initializeCanvas()
  else render()
  if(scene==='changed'||scene==='mixed')syncDialog(true)
  if(scene==='edit')edit(1)
}
function drawFlow(){
  const count=flow.drafts.size, first=flow.drafts.keys().next().value
  const phase=flow.phase
  const armed=['ready','error','noModel'].includes(phase)
  const waiting=processing(),block=waiting||state.sync
  const status=flow.status
  const saved=flow.changes.length, rest=flow.remaining.length
  const syncButton=button('sync',icon('sparkles')+'同步关系')
  let progress=''
  if(state.sync){
    progress=`<span class="row">${loader}正在核对 7 / 12 位人物</span><span class="meter"><i></i></span>`
  }else if(status==='partial'){
    progress=`<span class="row warn">${icon('circle-alert')}已保存 ${saved} 处，${rest} 处失败</span>${button('receipt','查看变更','sub')}${button('sync',icon('rotate-cw')+'重试失败项')}`
  }else{
    if(status==='saved')progress=`<span class="row good">${check}已同步并保存 ${saved} 处</span>${button('receipt','查看变更'+icon('chevron-right'),'sub')}`
    if(status==='current')progress=`<span class="row good">${check}已是最新</span>`
    if(status==='declined'&&rest)progress=`<span class="row warn">${icon('clock-3')}${rest} 位人物有变化</span>`
    if(progress)progress+='<i class="div"></i>'
    progress+=syncButton
  }
  $('progress').className=progress===syncButton?'idle':'receipt'
  $('progress').innerHTML=progress
  if(waiting)$('progress').querySelectorAll('button').forEach(b=>b.disabled=true)
  if(state.stage){
    const headline=({ready:'已加入对话',busy:'AI 正在处理关联修改',error:'发送失败，修改已保留',noModel:'请先选择聊天模型'})[phase]||'手动修改'
    const desc=count>1?people[first]+'等 '+count+' 位人物':people[first]+' · '+byId(first).label
    const cta=phase==='error'?'重新发送':armed?'发送':'修改'
    $('staged').innerHTML=(block?'':iconButton('discard','x','放弃手动修改','mini'))+
      button('drafts',(waiting?loader:icon(armed?'message-square':'pen-line'))+headline+icon('chevron-right'),'staging')+
      `<span class="soft">${esc(desc)}</span><div class="end"></div>`+
      (armed?button('back','返回编辑'):'')+
      (waiting?'':button(armed?'send':'attach',icon(armed?'send':'pen-line')+cta+'<b>'+count+'</b>','mainAction'))
    $('staged').querySelectorAll('button').forEach(b=>b.disabled=block)
  }else $('staged').replaceChildren()
  const ids=count?[...flow.drafts.keys()]:flow.sent
  const summary=ids.length?people[ids[0]]+(ids.length>1?'等 '+ids.length+' 人':' · '+esc(byId(ids[0]).label)):''
  const author=`<div class="sender"><img src="../assets/seal-mark-paper.svg" alt="">玄印 AI</div>`
  const post=waiting||phase==='done'
  const reply=ids.length>1?'已保存沈听澜与 '+ids.length+' 位人物的关系，并核对了对应人物的记录。':
    `已保存沈听澜与${people[ids[0]]}的关系「${ids.length?esc(byId(ids[0]).label):''}」，并更新了${people[ids[0]]}一方的记录。`
  $('thread').innerHTML=`<div class="user">渡口那封没署名的信，怎样才能让读者猜到是陆怀舟写的？</div>${author}
    <p>可以让沈听澜先认出折信的手法。把这个动作和他们小时候折河灯的习惯连起来。</p>
    <blockquote>她翻过信纸。左下角折了两次，还是那年放河灯时，他教她的折法。</blockquote>
    <div class="refs"><span>第十七章 · 渡口来信</span><span>陆怀舟</span></div>`+
    (post?`<div class="user batch"><strong>${icon('network')}沈听澜 · ${ids.length} 处关系修改</strong>${summary}</div>${author}`+
      (waiting?`<div class="row">${loader}正在核对双方的关系记录…</div>`:`<p class="answer">${reply}</p><div class="result">${check}已完成关联修改</div>`):'')
  if(post)$('thread').scrollTop=$('thread').scrollHeight
  const issue=phase==='noModel'?'请选择聊天模型，再发送这批修改。':phase==='error'?'上次发送失败。修改仍在这里，可以重新发送。':''
  $('composer').className='composer'+(armed?' await':'')
  $('composer').innerHTML=(issue?`<p class="fix">${issue}</p>`:'')+
    (armed?button('drafts',icon('network')+`沈听澜 · ${count} 处关系修改`+icon('chevron-right'),'context'):'')+
    `<p>${armed?'可补充修改要求…':'输入消息，@ 引用作品内容…'}</p>
    <div class="chatTools">${icon('plus')}${icon('at-sign')}<span>${phase==='noModel'?button('model','选择模型'+icon('chevron-down')):esc(flow.model||'GPT-5 · 中')+icon('chevron-down')}</span>
    <button aria-label="发送聊天消息" data-flow="send" class="send mainAction" ${!armed||block?'disabled':''}>${icon('arrow-up')}</button></div>`
}

function hide(){
  detachPicker?.()
  detachPicker=null
  $('veil').hidden=true
  $('sheet').replaceChildren()
  $('app').inert=false
  modal=''
  focusBefore?.focus({preventScroll:true})
  focusBefore=null
}
function show(kind,ico,title,html){
  if(!modal)focusBefore=document.activeElement
  detachPicker?.()
  detachPicker=null
  modal=kind
  $('popover').hidden=true
  $('app').inert=true
  $('veil').hidden=false
  $('sheet').innerHTML=`<header class="title">${icon(ico)}<h2 id="sheetTitle" tabindex="-1">${title}</h2>${iconButton('close','x','关闭')}</header>${html}`
  $('sheetTitle').focus({preventScroll:true})
  $('sheet').scrollTop=0
  icons()
}
function syncDialog(auto=false){
  if(state.sync||processing())return
  const retry=flow.status==='partial'
  if(auto&&(!flow.remaining.length||flow.ack))return
  if(auto)flow.ack=true
  const edits=[...flow.drafts.keys()]
  const relevant=flow.remaining.filter(u=>!hasDraft(u.id))
  if(edits.length===data.length||flow.remaining.length&&!relevant.length){
    show('blocked','pen-line','请先处理手动修改',`<p>本次有变化的关系都包含手动修改。请先发送或放弃这些修改，再同步关系。</p>${actions('close','知道了','')}`)
    return
  }
  const headline=retry?'重试未完成的关系？':'同步关系？'
  const intro=retry?'只重新核对上次失败的关系，已保存的内容会保留。':auto?
    `<b>沈听澜</b> 与 <b>${relevant.length} 位人物</b> 的关系资料有新变化，尚未同步到图谱。`:
    `AI 将重新核对 <b>沈听澜</b> 与所有相关人物的关系。${relevant.length?'':'当前没有检测到新变化。'}`
  const names=relevant.length?`<div class="shortList">${relevant.map(u=>'<span>'+face(u.id)+people[u.id]+'</span>').join('')}</div>`:''
  const warning=edits.length?note(`本次跳过与${edits.map(id=>people[id]).join('、')}的关系。手动修改将保留，仍需单独发送。`,true):''
  show('sync','sparkles',headline,`<p>${intro}</p>${names}
    <p>AI 会核对双方记录，补全关系名，并<b>直接保存相关人物的关系变更</b>。完成后可查看变更详情。</p>
    ${warning}<div class="modelRow"><b>同步模型</b><div id="choice"></div></div>
    <div class="token">${icon('info')}本次同步会消耗所选模型的 token。</div>
    ${actions('start',retry?'重试失败项':'开始同步',auto?'暂不同步':'取消')}`)
  detachPicker=window.syncPicker.mount($('choice'),{mode:'sync'})
}
function cancel(){
  if(modal==='sync'&&flow.remaining.length&&flow.status!=='partial'){
    flow.ack=true
    flow.status='declined'
    markScene('declined')
  }
  hide();render()
}
function sync(){
  if(state.sync||processing())return
  hide()
  state.sync=true
  const retry=flow.status==='partial'
  flow.ack=true
  flow.active=flow.remaining.filter(u=>!hasDraft(u.id))
  markScene('syncing')
  render()
  afterAction=setTimeout(()=>{
    for(const u of flow.active)byId(u.id).label=baseline[u.id-1].rows[0].label
    flow.changes=retry?flow.changes.concat(flow.active):flow.active
    flow.remaining=flow.remaining.filter(u=>!flow.active.includes(u))
    state.sync=false
    flow.status=flow.changes.length?'saved':'current'
    markScene(flow.drafts.size?'manual':'saved')
    render()
  },1900)
}
function receipt(){
  show('receipt','circle-check','已保存的关系变更',`<p>沈听澜 · 已更新 ${flow.changes.length} 位人物的关系记录。</p>
    <div class="records">${flow.changes.map(u=>row(u.id,diff(u.old,baseline[u.id-1].rows[0].label),u.why)).join('')}</div>
    <div class="row good">${check}相关人物的记录已一并保存</div>${actions('close','完成','')}`)
}
function bio(id){
  const p=data[id-1]
  if(!p){show('bio','network','沈听澜',`<p>潮生渡 · 主角 · ${data.length} 位相关人物</p>${actions('close','返回图谱','')}`);return}
  show('bio','network','关系详情',`<div class="records">${p.rows.map(r=>row(id,esc(r.label),r.note||'暂无关系描述')).join('')}</div>
    <div class="dialogActions">${button('close','关闭','outline')}${state.sync||processing()?'':button('edit',icon('pen-line')+'编辑关系','mainAction',id)}</div>`)
}
function edit(id){
  if(processing()||state.sync)return
  const r=byId(id)
  show('edit','pen-line','编辑关系',`<div class="pairs">${face(0)}沈听澜${icon(r.dir==='both'?'arrow-left-right':r.dir==='in'?'arrow-left':'arrow-right')}${face(id)}${people[id]}<small>${r.dir==='in'?'对方记录':r.dir==='out'?'本方记录':'双向关系'}</small></div>
    <label>关系名称<input id="labelInput" value="${esc(r.label)}" maxlength="12" autocomplete="off"></label>
    <label>关系描述<textarea id="noteInput" rows="3" maxlength="320">${esc(r.note)}</textarea></label>
    <p class="invalid" id="invalid" hidden></p>
    ${note('确认后会暂存到角色面板。点击「修改」再「发送」，由 AI 一并更新关联记录。')}
    <div class="dialogActions">${button('close','取消','outline')}${button('accept','确认修改','mainAction',id)}</div>`)
}
function applyEdit(id){
  const label=$('labelInput').value.trim(),description=$('noteInput').value.trim()
  const r=byId(id),base=flow.drafts.get(id)||{...r}
  if(!label||!/^[-\p{L}\p{N} ·]{1,12}$/u.test(label)){
    $('invalid').hidden=false
    $('invalid').textContent='请填写关系名称。示例支持 1 至 12 个汉字、字母、数字或间隔符。'
    return
  }
  if(label===r.label&&description===(r.note||'')){hide();return}
  Object.assign(r,{label,note:description})
  if(label===base.label&&description===(base.note||''))flow.drafts.delete(id)
  else flow.drafts.set(id,base)
  state.stage=!!flow.drafts.size
  flow.phase=state.stage?'draft':'idle'
  flow.status=''
  state.pinned=id;state.hover=0
  hide();markScene(state.stage?'manual':'reopen');render()
}
function draftDialog(discard=false){
  const records=[...flow.drafts].map(([id,old])=>row(id,diff(old.label,byId(id).label),byId(id).note,discard?'':button('edit','编辑','outline',id))).join('')
  show('drafts',discard?'undo-2':'pen-line',discard?'放弃手动修改？':'手动修改',`<p>沈听澜 · ${flow.drafts.size} 处关系修改尚未发送。${discard?'放弃后将还原为修改前的关系。':''}</p><div class="records">${records}</div>
    ${discard?actions('drop','放弃修改'):actions('close','返回','')}`)
}
function attach(){
  if(!state.stage||state.sync||processing())return
  flow.phase='ready'
  markScene('ready')
  changeLayout('normal')
}
function send(){
  if(!state.stage||state.sync||processing())return
  if(flow.phase==='noModel'){
    show('model','boxes','选择聊天模型',`<p>修改已保留。选择模型后，点击「发送」继续。</p><div class="modelRow"><b>聊天模型</b><div id="choice"></div></div>${actions('choose','使用此模型')}`)
    detachPicker=window.syncPicker.mount($('choice'),{mode:'chat',onChange:({name,effort})=>flow.nextModel=name+(effort?' · '+effort:'')})
    return
  }
  flow.phase='busy'
  markScene('busy')
  changeLayout('normal')
  afterAction=setTimeout(()=>{
    flow.sent=[...flow.drafts.keys()]
    for(const id of flow.sent)if(id===1 && byId(id).label==='青梅竹马')byId(id).dir='both'
    flow.remaining=flow.remaining.filter(u=>!hasDraft(u.id))
    flow.drafts.clear()
    state.stage=false;flow.phase='done'
    markScene('done');render()
  },1850)
}

function reopen(){
  if(modal)cancel()
  if(!state.sync&&flow.status!=='partial')flow.status=flow.remaining.length?'declined':''
  Object.assign(state,{tab:0,view:'graph',dir:'',term:''})
  if(!state.stage&&!state.sync)markScene(flow.remaining.length?(flow.status==='partial'?'partial':'declined'):'reopen')
  resetPage()
  syncDialog(true)
}
document.addEventListener('click',e=>{
  const b=e.target.closest('button')
  if(!b){if(e.target===$('veil'))cancel();return}
  if(b.dataset.scene)return initial(b.dataset.scene)
  if(b.dataset.act==='add')return message('此稿演示已有关系的修改。选中一条关系后，点击底部「编辑」。')
  const id=Number(b.dataset.id)
  switch(b.dataset.flow||b.id){
    case 'theme':state.ink=!state.ink;render();break
    case 'reopen':reopen();break
    case 'sync':syncDialog();break
    case 'start':sync();break
    case 'receipt':receipt();break
    case 'close':cancel();break
    case 'edit':edit(id);break
    case 'accept':applyEdit(id);break
    case 'discard':draftDialog(true);break
    case 'drafts':draftDialog();break
    case 'drop':
      hide()
      for(const [key,old] of flow.drafts)Object.assign(byId(key),old)
      flow.drafts.clear();state.stage=false;flow.phase='idle';reopen();break
    case 'attach':attach();break
    case 'back':flow.phase='draft';markScene('manual');render();break
    case 'model':case 'send':send();break
    case 'choose':flow.model=flow.nextModel;hide();attach();break
    case 'help':
      show('help','circle-help','如何体验这份交互稿',`<p><b>顶栏用于切换示例。</b>选择一个场景会载入一组独立数据。「重开图谱」保留本次操作结果。</p>
      <p>选择「关系有变化」，确认同步或暂不同步，再重开图谱。点击图内「同步关系」可随时主动发起。</p>
      <p>选择「手动修改」，依次点击「修改」和「发送」。也可以先选中一条关系，再点底部「编辑」试填自己的内容。</p>
      <p>「更多场景」包含部分失败、未选模型等状态。静态示例会停在所选状态，完整流程从前一步点击进入。</p>
      ${note('仅使用虚构数据演示，不调用模型，不消耗 token，也不会写入作品。')}${actions('close','知道了','')}`)
      break
  }
})
$('extra').onchange=e=>{if(e.target.value)initial(e.target.value)}
document.addEventListener('keydown',e=>{
  if(!modal||document.querySelector('[data-sync-picker-menu]'))return
  if(e.key==='Escape'){
    e.preventDefault()
    cancel()
  }
  if(e.key==='Tab'){
    const stops=all('#sheet button:enabled,#sheet input,#sheet textarea')
    const first=stops[0],last=stops.at(-1)
    if(e.shiftKey&&[first,$('sheetTitle')].includes(document.activeElement)){e.preventDefault();last.focus()}
    else if(!e.shiftKey&&last===document.activeElement){e.preventDefault();first.focus()}
  }
})
new ResizeObserver(()=>document.documentElement.style.setProperty('--top',$('review').offsetHeight+'px')).observe($('review'))
initial(q.get('scene')||'saved',true)
