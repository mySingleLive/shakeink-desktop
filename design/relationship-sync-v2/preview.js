// Offline design only. The sample cast comes from the approved character-panel study.
'use strict'
const $ = id => document.getElementById(id)
const icon = (name, cls = '') => '<i class="' + cls + '" data-lucide="' + name + '"></i>'
const icons = () => lucide.createIcons({attrs:{'aria-hidden':'true'}})
const names = ['沈听澜','陆怀舟','顾红绡','谢无咎','林照月','裴峥','温行简']
function portrait(id) {
  const x = id % 2 ? 68.5 : 99, y = [0.2,50,99.8][Math.floor((id-1)/2)]
  return '<span aria-hidden="true" class="face '+(id ? '' : 'center')+'" style="--x:'+x+'%;--y:'+(y || 0)+'%"></span>'
}
const records = [
  { id:1, dir:'out', old:'', name:'旧友', text:'两人从小在南渡口长大，分别多年后在江南重逢。', source:'沈听澜的关系介绍' },
  { id:2, dir:'out', old:'对手', name:'盟友', before:'双方争夺听潮阁的密信，屡次交锋。', text:'两人为查清密信的来历暂时结盟，约定互通消息。', source:'第十八章《并肩》' },
  { id:3, dir:'out', old:'徒弟', name:'徒弟', text:'沈听澜从十四岁起随谢无咎学剑。' },
  { id:3, dir:'in',  old:null, name:'师父', text:'谢无咎收沈听澜为徒，亲授听水剑法。', source:'谢无咎的人物简介' },
  { id:4, dir:'in', old:'', name:'师姐', text:'林照月先入师门，一直将沈听澜视作自己的小师妹。', source:'林照月的关系介绍' },
  { id:5, dir:'both', old:'同僚', name:'同僚', text:'两人同在听潮阁当值，轮流赴南渡口巡查。' },
  { id:6, dir:'in', old:null, name:'线人', text:'温行简在渡口为沈听澜传递消息，暗中告知密信的去向。', source:'第十七章《渡口来信》' },
]
const format = {out:'本方记录',in:'对方记录',both:'双方记录'}
let data = [], step, timer, toastTimer, progress, zoom, paused, outcome, failed, pickerOff = []
const scene = () => $('scene').value
const done = r => r.applied && !r.undone
const value = r => done(r) ? r.name : r.old
const visible = () => data.filter(r => value(r) !== null)
const people = () => [...new Set(visible().map(r=>r.id))]
const saved = () => data.filter(done)
const points = {
  1:[[50,15]],2:[[15,50],[85,50]],3:[[15,25],[85,25],[50,83]],
  4:[[18,20],[82,20],[82,80],[18,80]],
  5:[[14,29],[50,16],[86,29],[78,78],[22,78]],
  6:[[10,50],[29,16],[71,16],[90,50],[71,84],[29,84]]
}
function toast(label) {
  clearTimeout(toastTimer)
  $('toast').textContent=label
  $('toast').hidden=false
  toastTimer=setTimeout(()=>$('toast').hidden=true,2700)
}
function makeData(){
  data = records.map((r,i)=>{
    let old = r.old
    if (scene()==='named' && old==='') old=r.name
    if (scene()==='unchanged') old=r.name
    if (scene()==='blank') old=null
    return {...r,old,i,applied:false,undone:false}
  })
  for(const r of data){
    const linked = data.some(d => d.id===r.id && d.old!==null)
    r.kind = r.old===null ? linked ? '补对方记录' : '新增关系' : r.old==='' ? '补全名称' : '更新关系'
  }
}
function mark(next) {
  step=next
  for (const b of document.querySelectorAll('.review [data-step]')) b.setAttribute('aria-current', String(b.dataset.step===step))
}
function draw(){
  const ids=people(), plot=$('map')
  const running=step==='syncing'
  $('people').textContent=ids.length+' 位相关人物'
  $('sync').disabled=running
  $('noEdges').hidden=ids.length>0 || running
  const list=points[ids.length] || []
  const narrow=plot.clientWidth<620
  const pos=list.map(([x,y])=>[narrow ? Math.min(90,Math.max(10,x)) : x,y])
  const busy=id=> running && (progress<4 ? [1,2] : progress<9 ? [3,4,5] : [6]).includes(id)
  const point=(id,x,y)=>'<button class="node '+(!id?'self ':y<44?'top ':'')+'" style="left:'+x+'%;top:'+y+'%" data-id="'+id+'" aria-label="'+names[id]+'">'+portrait(id)+'<b>'+names[id]+'</b></button>'
  const lines=ids.map((id,i)=>{
    const fresh=data.some(r=>r.id===id && done(r) && r.kind==='新增关系')
    return '<line x1="50%" y1="50%" x2="'+pos[i][0]+'%" y2="'+pos[i][1]+'%" class="'+(busy(id)?'on':fresh?'added':'')+'"/>'
  })
  let html='<svg aria-hidden="true" class="wires">'+lines.join('')+'</svg>'
  if (ids.length || running) html+=point(0,50,50)
  ids.forEach((id,i)=>{
    const [x,y]=pos[i],dx=x-50,dy=y-50
    const angle=Math.atan2(dy*plot.clientHeight,dx*plot.clientWidth)*180/Math.PI
    const stack=visible().filter(r=>r.id===id)
    const isBusy=busy(id)
    const tags=stack.map(r=>{
      const text=isBusy?'同步中':value(r)||format[r.dir]
      const arrow='<i data-lucide="'+(r.dir==='both'?'move-horizontal':'arrow-right')+'" style="transform:rotate('+(angle+(r.dir==='in'?180:0))+'deg)"></i>'
      return '<button class="'+r.dir+(isBusy?' active':'')+'" data-id="'+id+'" aria-busy="'+isBusy+'">'+(isBusy?icon('loader-circle','spin'):'')+'<span>'+text+'</span>'+arrow+'</button>'
    }).join('')
    const changed=stack.some(done)
    const ratio=Math.abs(dx)<10 ? .55 : .595
    html+=point(id,x,y)+'<div class="stack '+(changed?'new':'')+'" style="left:'+(50+dx*ratio)+'%;top:'+(50+dy*ratio)+'%">'+tags+'</div>'
  })
  plot.innerHTML=html
  plot.style.transform='scale('+zoom+')'
  $('scale').textContent=Math.round(zoom*100)+'%'
  updateStatus()
  icons()
}
function updateStatus(){
  const n=saved().length
  let s=''
  if(step==='syncing'){
    const scanning=progress>=9 || scene()==='blank'
    s=icon('loader-circle','spin')+'<span>'+(scanning?'正在查找新关系 · ':'正在核对 ')+progress+' / 12 位人物</span><span class="meter"><i style="width:'+progress/12*100+'%"></i></span>'
    if(paused) s+='<button class="link" data-do="resume">继续演示</button>'
  } else if (outcome){
    s='<span class="tick">'+icon('check-check')+'</span>已核对 '+(failed?11:12)+' 位人物'
    if(failed) s+=' · 1 位未完成'
    if(data.some(r=>r.applied)) {
      s+=' · '+(n?'已暂存 '+n+' 处变更':'已全部撤销')+'<button class="link" data-do="changes">查看变更'+icon('chevron-right')+'</button>'
    } else s+=' · 关系没有变化'
  }
  $('progress').innerHTML=s
}
function unmount(){
  for(const stop of pickerOff) stop()
  pickerOff=[]
}
function choose(id,mode){
  pickerOff.push(window.syncPicker.mount($(id),{mode,empty:scene()==='empty',onChange:m=>{
    if(id==='choice') $('start').disabled=!m.name
  }}))
}
function surface(id){
  $('veil').hidden=!id
  for(const panel of ['dialog','changes','details']) $(panel).hidden=panel!==id
  document.querySelector('.canvas').inert=!!id
  if(id) $(id).scrollTop=0
}
function dismiss(){
  unmount()
  surface(null)
  mark(outcome?'result':'graph')
  draw()
  $('sync').focus({preventScroll:true})
}
function ask(showMenu=false){
  if(step==='syncing') return
  unmount()
  mark('confirm')
  const count=visible().filter(r=>!value(r)).length
  $('self').innerHTML=portrait(0)
  $('stats').innerHTML=people().length+' 位相关人物 · '+(count?'<strong>'+count+' 条关系缺少名称</strong>':people().length?'已有关系均已命名':'暂时没有连线')
  $('modelHint').hidden=scene()!=='empty'
  surface('dialog')
  choose('choice','sync')
  icons()
  if(showMenu){
    mark('picker')
    requestAnimationFrame(()=>$('choice').querySelector('button')?.click())
  }
}
function start(hold=false){
  if(scene()==='empty') return ask()
  unmount()
  surface(null)
  mark('syncing')
  paused=hold
  progress=hold?6:0
  failed=scene()==='failed'
  if(hold) applyThrough(2)
  clearTimeout(timer)
  draw()
  if(!hold) advance()
}
function advance(){
  timer=setTimeout(()=>{
    progress++
    if(progress>=12) return finish()
    if(progress===4) applyThrough(2)
    if(progress===9) applyThrough(5)
    draw()
    advance()
  },490)
}
function applyThrough(last){
  for(const r of data){
    if(r.id>last || r.old===r.name || (failed && r.id===2)) continue
    r.applied=true
    r.undone=false
  }
}
function finish(){
  failed=scene()==='failed'
  outcome=true
  mark('result')
  applyThrough(6)
  draw()
}
function path(r) {
  if (!r) return ''
  return r.dir==='in'?names[r.id]+' → 沈听澜':'沈听澜 '+(r.dir==='both'?'↔':'→')+' '+names[r.id]
}
function changeItem(r) {
  const old=r.old===null?'未记录':r.old||'未命名'
  const different=r.old!==null && r.before
  return '<div class="diff '+(r.undone?'was':'')+'">'+portrait(r.id)+'<div class="copy">'+
    '<div class="line"><b>'+path(r)+'</b><span class="kind '+(r.kind==='更新关系'?'in':r.old===null?'both':'out')+'">'+r.kind+'</span></div>'+
    '<p class="line"><span class="old">'+old+icon('arrow-right')+'</span><span class="label '+r.dir+'">'+r.name+'</span></p>'+
    (different?'<p class="dim">原介绍　'+r.before+'</p>':'')+
    '<p>'+(different?'新介绍　':'')+r.text+'</p>'+
    '<p class="desc">依据　'+(r.source||'双方人物资料')+'</p></div>'+
    '<button class="undo" data-undo="'+r.i+'">'+icon(r.undone?'redo-2':'undo-2')+(r.undone?'恢复':'撤销')+'</button></div>'
}
const close='<button data-do="dismiss" class="x" aria-label="关闭">'+icon('x')+'</button>'
function changes(){
  mark('changes')
  const all=data.filter(r=>r.applied).sort((a,b)=>[6,2,3,1,4,5].indexOf(a.id)-[6,2,3,1,4,5].indexOf(b.id))
  const scroll=document.querySelector('.diffs')?.scrollTop||0
  const n=saved().length
  $('changes').innerHTML='<div class="heading"><h1 id="changesTitle">'+icon('git-compare-arrows')+'同步变更</h1>'+close+'</div>'+
    '<p>沈听澜　·　已核对 '+(failed?'11 位人物，1 位未完成':'12 位人物')+'　·　'+(n?'已暂存 '+n+' 处变更':'暂无暂存变更')+'</p>'+
    '<div class="diffs">'+(failed?'<p class="notice">'+icon('circle-alert')+'顾红绡的关系核对失败，已保留原记录。</p>':'')+
    (all.length?all.map(changeItem).join(''):'<div class="diff">没有发现需要更新的关系。</div>')+'</div>'+
    '<div class="actions">'+(all.length?'<button class="link" data-do="undoAll">'+(n?'全部撤销':'全部恢复')+'</button>':'')+'<button class="primary right" data-do="dismiss">返回图谱</button></div>'
  surface('changes')
  icons()
  document.querySelector('.diffs').scrollTop=scroll
}
function details(id){
  if (step==='syncing') return
  if (!id) return ask()
  const links=visible().filter(r=>r.id===id)
  $('details').innerHTML='<div class="heading"><h1 id="detailsTitle">'+icon('network')+'关系详情</h1>'+close+'</div>'+
    links.map(r=>'<div class="diff">'+portrait(r.dir==='out'?0:id)+'<div class="copy"><div class="line"><b>'+path(r)+'</b><span class="label '+r.dir+'">'+(value(r)||format[r.dir])+'</span></div><p>'+(!done(r)&&r.before?r.before:r.text)+'</p></div></div>').join('')+
    '<div class="actions">'+(saved().length?'<button class="link" data-do="changes">查看变更</button>':'')+'<button class="secondary" data-do="dismiss">返回图谱</button></div>'
  surface('details')
  icons()
}
function show(next){
  clearTimeout(timer)
  unmount()
  surface(null)
  $('toast').hidden=true
  $('compare').hidden=next!=='compare'
  document.querySelector('.canvas').hidden=next==='compare'
  outcome=failed=paused=false
  zoom=1
  makeData()
  mark('graph')
  if(next==='compare'){
    mark(next)
    choose('chatChoice','chat')
    choose('syncChoice','sync')
    icons()
    return
  }
  draw()
  if(next==='initial') next=visible().some(r=>!value(r))?'confirm':'graph'
  if(next==='graph') return
  if(next==='confirm'||next==='picker') return ask(next==='picker')
  if(scene()==='empty'){ask();toast('此场景没有可用模型，请切换示例。');return}
  if(next==='syncing') return start(true)
  finish()
  if(next==='changes') changes()
}
$('sync').onclick=()=>ask()
$('sideBySide').onclick=()=>{
  for(const id of ['chatChoice','syncChoice']){
    const button=$(id).querySelector('button')
    if(button?.getAttribute('aria-expanded')!=='true') button?.click()
  }
}
$('start').onclick=()=>start()
$('theme').onclick=()=>{
  const paper=document.documentElement.classList.contains('ink')
  document.documentElement.className=paper?'paper':'ink'
  $('theme').innerHTML=icon(paper?'moon':'sun')
  icons()
}
$('reset').onclick=()=>show('initial')
$('scene').onchange=()=>show('initial')
$('veil').onclick=e=>{if(e.target===$('veil'))dismiss()}
document.addEventListener('click',e=>{
  const btn=e.target.closest('button')
  if(!btn||btn.disabled) return
  const {step:next,do:act,undo,id}=btn.dataset
  if(next) return show(next)
  if(id!==undefined) return details(Number(id))
  if(undo!==undefined){
    data[undo].undone=!data[undo].undone
    draw()
    changes()
    return
  }
  switch(act){
    case 'dismiss': return dismiss()
    case 'changes': return changes()
    case 'ask': return ask()
    case 'resume': paused=false; draw(); return advance()
    case 'undoAll': {
      const undoAll=saved().length>0
      data.forEach(r=>{if(r.applied) r.undone=undoAll})
      draw();changes();return
    }
    case 'minus': zoom=Math.max(.55,zoom-.1);break
    case 'plus': zoom=Math.min(1.5,zoom+.1);break
    case 'fit': zoom=1;break
    default:return
  }
  draw()
})
window.addEventListener('desktop:settings',()=>toast('正式版会打开「设置 → 模型」。审阅稿不会改变你的设置。'))
window.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&!$('veil').hidden&&!document.querySelector('[data-sync-picker-menu]')&&!e.defaultPrevented) dismiss()
})
window.addEventListener('resize',()=>{if(step!=='compare') draw()})
const anchor=location.hash.slice(1)
if(new URLSearchParams(location.search).get('theme')==='paper') $('theme').click()
show(['graph','confirm','picker','syncing','result','changes','compare'].includes(anchor)?anchor:'initial')
