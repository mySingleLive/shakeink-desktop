// Offline UI prototype. Only synthetic data is rendered. No app settings or work files.
'use strict'
const $ = id => document.getElementById(id)
const all = selector => [...document.querySelectorAll(selector)]
const icon = (name, cls='') => '<i data-lucide="'+name+'" class="'+cls+'"></i>'
const icons = () => lucide.createIcons({attrs:{'aria-hidden':'true'}})
const q = new URLSearchParams(location.search)
const state = {
  layout:q.get('layout') || 'focus', os:q.get('os')==='win'?'win':'mac',
  dense:q.get('scene')==='dense', sync:q.get('sync')!=='off', stage:q.get('stage')==='on',
  ink:q.get('theme')!=='paper', page:0, view:'graph', term:'', dir:'', pinned:0, hover:0,
  z:1, x:0, y:0, tab:0
}
let expandAs = state.layout==='full'?'full':'focus'
let overview = state.dense
const people = '沈听澜 陆怀舟 顾红绡 谢无咎 林照月 裴峥 温行简 苏棠 程雁 秦九 孟知秋 白榆 杨延 方洲 胡掌柜 程安 安素 柳闻笙 姜鱼 关宁 罗青山 杨六 江墨 薛晚 周鹤 杜仲 平芜 林子棠 吴观潮 张望 纪青 晏松 华婉 宋青竹 魏煦 段无尘 余青 钟叶 马知行 简平 燕芷 钟叔 甘雨桐 卫三 唐不语 齐心 曹九娘 田河 万云 赵望舒 云归 齐长明 何归鹤 叶迟迟 石磊 方寸 白沙 章木 陈霜 南星 徐水 陈管家 柳舟 赵满楼 韩明珠 江晚棠 洛清和 司徒明月 韩景之 厉伯帆 秋荷 苏雪宜 梁知远 戚如海 江清 董玉生 韩无尘 赵承恩 楚云 沈之言 桑小满 司马长风 方晴 白若棠 田七 辛玉兰 夏葵'.split(' ')
const cast = [
  [['out','旧友','两人从小在南渡口长大，分别多年后在江南重逢。']],
  [['both','盟友','为查清渡口密信一事，二人暂时结盟，互通消息。']],
  [['out','徒弟','沈听澜十四岁起随谢无咎学剑。'],['in','师父','谢无咎亲授听水剑法。']],
  [['in','师姐','林照月先入师门，始终视沈听澜为自己的小师妹。']],
  [['both','同僚','两人同在听潮阁当值，轮流赴南渡口巡查。']],
  [['in','线人','温行简在渡口为沈听澜传递消息。']]
]
const rest = [['out','同门'],['both','同行者'],['in','故交'],['out','盟友'],['in','对手'],['out','委托人'],['both','邻居'],['in','护卫'],['out','恩人'],['both','同窗'],['in','旧识'],['out','搭档']]
const data = people.slice(1,86).map((name,i)=>({
  name,id:i+1,rows:(cast[i]||[rest[(i-6)%rest.length]]).map(([dir,label,note])=>({dir,label,note}))
}))
function face(id) {
  if (!id) return '<span class="face center"></span>'
  if(id<7) return '<span class="face" style="--x:'+(id%2?68.5:99)+'%;--y:'+([.2,50,99.8][Math.floor((id-1)/2)])+'%"></span>'
  return '<span class="mono" style="--color:var(--'+['out','in','both','dim'][id%4]+')">'+people[id][0]+'</span>'
}
const tabs = [
  [icon('align-left'),'第十七章 · 渡口来信','渡口的灯亮了三夜。第四夜，沈听澜终于接到了那封没有署名的信。'],
  [face(0),'沈听澜',''],
  [face(3),'谢无咎','听潮阁前阁主，沈听澜的授业恩师。十四年前，他在潮生渡救起了她。'],
  [icon('map-pin'),'南渡口','旧渡口位于长河以南。夜色将至时，码头上总有一盏船灯亮着。'],
  [icon('landmark'),'听潮阁','门下弟子分守两岸渡口，以水路传信。']
]
const visible = () => data.slice(0,state.dense?85:12).filter(p=>(
  (!state.dir || p.rows.some(r=>r.dir===state.dir)) &&
  (!state.term || [p.name,...p.rows.flatMap(r=>[r.label,r.note||''])].join(' ').includes(state.term))
))
function pres(el,val){el.setAttribute('aria-pressed',String(!!val))}
function fitFrame(){
  const w=$('frame').clientWidth,h=$('frame').clientHeight
  const ratio=Math.min(1,w/(state.layout==='normal'||state.tab?1140:625),h/545)
  Object.assign($('app').style,{width:w/ratio+'px',height:Math.min(h/ratio,Math.max(940,h))+'px',transform:'scale('+ratio+')'})
}
function populate(){
  $('portrait').innerHTML=face(0)
  $('protagonist').innerHTML='<button class="current" data-tab="0">'+face(0)+'沈听澜</button>'
  $('list').innerHTML=data.slice(0,12).map(x=>'<button data-bio="'+x.id+'">'+face(x.id)+x.name+'</button>').join('')
  $('tabs').innerHTML=tabs.map(([img,title],i)=>'<button class="tab" role="tab" data-tab="'+(i-1)+'">'+img+title+'</button>').join('')
}
function controls() {
  const s=state
  document.documentElement.className=s.ink?'ink':'paper'
  $('app').dataset.layout=s.tab?'normal':s.layout
  $('app').dataset.os=s.os
  $('scene').value=s.dense?'dense':'small'
  $('os').value=s.os
  $('system').innerHTML=s.os==='mac'?'<i></i><i></i><i></i>':['minus','square','x'].map(n=>'<span>'+icon(n)+'</span>').join('')
  $('theme').innerHTML=icon(s.ink?'sun':'moon')
  pres($('sim'),s.sync);pres($('draft'),s.stage)
  all('#review [data-layout]').forEach(b=>pres(b,b.dataset.layout===(s.tab?'normal':s.layout)))
  all('#tabs .tab').forEach((b,i)=>{
    b.setAttribute('aria-selected',String(i-1===s.tab))
    b.innerHTML=tabs[i][0]+tabs[i][1]+(i-1===s.tab?icon('x','close'):'')
  })
  $('staged').hidden=!s.stage||!!s.tab
  $('identity').hidden=$('body').hidden=!!s.tab
  $('other').hidden=!s.tab
  if(s.tab) {
    const [,title,text]=tabs[s.tab+1]
    $('other').innerHTML='<h2>'+title+'</h2><p>'+text+'</p><button data-tab="0">'+icon('arrow-left')+'返回沈听澜的人物关系</button>'
  }
  $('canvas').hidden=s.view!=='graph'
  $('listView').hidden=s.view==='graph'
  all('[data-view]').forEach(b=>pres(b,b.dataset.view===s.view))
  $('expand').innerHTML=s.layout==='normal'?icon('maximize')+'展开画布':icon('minimize')+'收起画布'
  const n=s.dense?72:4,total=s.dense?136:18
  $('progress').className=s.sync?'':'idle'
  $('progress').innerHTML=s.sync?icon('loader-circle','spin')+'<span>正在核对 '+n+' / '+total+' 位人物</span><span class="meter"><i style="width:'+(100*n/total)+'%"></i></span>':'<button data-act="sync">'+icon('sparkles')+'同步关系</button>'
  all('[data-mode]').forEach(b=>pres(b,(b.dataset.mode==='all')===overview))
  all('[data-act=search]').forEach(b=>pres(b,s.term))
  all('[data-act=filter]').forEach(b=>pres(b,s.dir))
  fitFrame()
  icons()
}
function drawnRows(p) {
  const busy=state.sync && (state.dense ? p.id>72&&p.id<=76 : p.id>4&&p.id<=8)
  return {busy,rows:p.rows.map(r=>({...r,label:busy?'同步中':r.label}))}
}
function chart(){
  const plot=$('plot'), w=plot.clientWidth,h=plot.clientHeight
  const records=visible(), per=overview?64:6
  const total=Math.max(1,Math.ceil(records.length/per))
  state.page=Math.max(0,Math.min(total-1,state.page))
  $('population').querySelector('span').textContent=records.length+' 位相关人物'
  $('pager').hidden=total===1
  $('prev').disabled=state.page===0
  $('next').disabled=state.page===total-1
  $('pager').querySelector('span').textContent=(state.page+1)+' / '+total
  if(state.view==='list'){
    $('listView').innerHTML=records.map(p=>'<button data-bio="'+p.id+'">'+face(p.id)+'<b>'+p.name+'</b><small>'+p.rows.map(r=>r.label).join(' · ')+'</small>'+icon('chevron-right')+'</button>').join('')||'没有匹配的关系'
    icons()
    return
  }
  if(!w||!h)return
  const items=records.slice(state.page*per,(state.page+1)*per)
  $('empty').hidden=!!items.length
  if(!items.length){$('world').innerHTML='';activate();return}
  const dense=items.length>6
  const layout=graphLayout.layoutGraph(items,w-18,h-18,dense,'沈听澜')
  const unit=!dense?Math.min(w/54,h/38,14):layout.unit
  const radius=dense?layout.r*unit:Math.min(39,unit*2.8)
  const hub=dense?layout.center*unit:Math.min(54,unit*3.72)
  const cx=w/2,cy=h/2
  const pos=(x,y)=>'left:'+(cx+x)+'px;top:'+(cy+y)+'px;'
  function avatar(id,x,y,r,above,lines){
    return '<button class="node '+(id?'':'me ')+(above?'above':'')+'" data-avatar="'+id+'" style="'+pos(x,y)+'width:'+r*2+'px" aria-label="'+people[id]+'">'+face(id)+'<b>'+lines.join('\n')+'</b></button>'
  }
  let buttons=avatar(0,0,0,hub,false,layout.centerName),edges=''
  for(const [i,p] of items.entries()){
    const point=layout.points[i], {busy,rows}=drawnRows(p)
    let x=point.x*layout.unit,y=point.y*layout.unit,tx=point.tag.x*layout.unit,ty=point.tag.y*layout.unit
    if(!dense && items.length===6){
      // Balanced spokes in the six-person study keep the midline clear of names.
      const xOffset=Math.min(w*.388, w*.5-radius-24)
      const yOffset=Math.min(h*.339, h*.5-radius-unit*3.6)
      x=xOffset*[.54,1,.54,-.54,-1,-.54][i]
      y=yOffset*[-1,0,1,1,0,-1][i]
      tx=x*.558;ty=y*.558
    }
    const dist=Math.hypot(x,y)
    const a=(hub+unit*.44)/dist, b=1-(radius+unit*.29)/dist
    const line='x1="'+(cx+x*a)+'" y1="'+(cy+y*a)+'" x2="'+(cx+x*b)+'" y2="'+(cy+y*b)+'"'
    const dirs=rows.map(r=>r.dir)
    const rays=(dirs.includes('both')||dirs.includes('out')?['']:[]).concat(dirs.includes('both')||dirs.includes('in')?['back']:[])
    edges+='<g data-edge="'+p.id+'" class="'+(busy?'running':'')+'"><line class="hit" '+line+'/><line class="wire" '+line+'/>'+
      rays.map(d=>'<line class="ray '+d+'" pathLength="100" '+line+'/>'+(rays.length===1?'<line class="ray extra '+d+'" pathLength="100" '+line+'/>':'')).join('')+'</g>'
    buttons+=avatar(p.id,x,y,radius,y<-.5,point.name)
    const angle=Math.atan2(y,x)*180/Math.PI
    const tags=rows.map(r=>{
      const turn=angle+(r.dir==='in'?180:0)
      const arrow='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" style="transform:rotate('+turn+'deg)"><path d="'+(r.dir==='both'?'M2 12h20m-5-5 5 5-5 5M7 7l-5 5 5 5':'M4 12h16m-7-7 7 7-7 7')+'"/></svg>'
      return '<span class="'+r.dir+'">'+(busy?icon('loader-circle','spin'):'')+r.label+arrow+'</span>'
    }).join('')
    buttons+='<button class="chip" data-relation="'+p.id+'" style="'+pos(tx,ty)+'--w:'+point.tag.w*2+'em" aria-label="'+p.name+'，'+rows.map(r=>r.label).join('、')+'">'+tags+'</button>'
  }
  const world=$('world')
  world.className=dense?'dense':''
  world.style.fontSize=unit+'px'
  world.innerHTML='<svg id="web" aria-hidden="true" viewBox="0 0 '+w+' '+h+'">'+edges+'</svg>'+buttons
  transform()
  icons()
  activate()
}
function activate(){
  const id=state.hover || state.pinned
  $('world').classList.toggle('tracing',!!id)
  all('[data-edge],[data-avatar],[data-relation]').forEach(el=>{
    const key=Number(el.dataset.edge||el.dataset.avatar||el.dataset.relation)
    el.dataset.active=String(!!id&&id===key)
    if(el.tagName==='BUTTON')pres(el,!!key&&state.pinned===key)
  })
  const peer=data[id-1]
  $('selected').innerHTML=peer?'<b>'+peer.name+'</b><span>'+peer.rows.map(r=>r.label).join(' · ')+'</span>'+(state.pinned===id?'<button data-bio="'+id+'">查看详情 '+icon('chevron-right')+'</button>':''):''
  if(state.pinned) icons()
}
function transform(){
  $('world').style.transform='translate('+state.x+'px,'+state.y+'px) scale('+state.z+')'
  $('percent').textContent=Math.round(state.z*100)+'%'
}
function zoom(value){
  state.z=Math.min(3,Math.max(.4,value))
  if(value===1){state.x=0;state.y=0}
  transform()
}
function render(){controls();chart()}
function resetPage(){state.hover=state.pinned=state.page=0;zoom(1);render()}
function changeLayout(layout){
  if(layout!=='normal')expandAs=layout
  state.layout=layout;state.tab=0;state.view='graph';state.hover=0
  $('popover').hidden=true;render()
}
function toggle(){changeLayout(state.layout==='normal'?expandAs:'normal')}
function personId(el){
  const hit=el.closest('[data-avatar],[data-relation],[data-edge]')
  return hit?Number(hit.dataset.avatar||hit.dataset.relation||hit.dataset.edge):null
}
function hover(id){
  if(state.hover!==id){state.hover=id;activate()}
}
$('world').addEventListener('pointerover',e=>{if(!drag)hover(personId(e.target)||0)})
$('world').addEventListener('pointerout',e=>{if(!e.relatedTarget||!$('world').contains(e.relatedTarget))hover(0)})
$('world').addEventListener('focusin',e=>hover(personId(e.target)||0))
$('world').addEventListener('focusout',()=>hover(0))
let drag, moved=false
$('plot').addEventListener('pointerdown',e=>{
  moved=false
  if(personId(e.target)!==null || e.target.closest('button'))return
  drag=[e.clientX-state.x,e.clientY-state.y,e.clientX,e.clientY]
  $('plot').setPointerCapture(e.pointerId)
})
$('plot').addEventListener('pointermove',e=>{
  if(!drag)return
  if(Math.hypot(e.clientX-drag[2],e.clientY-drag[3])>4)moved=true
  if(moved){state.x=e.clientX-drag[0];state.y=e.clientY-drag[1];$('plot').classList.add('drag');transform()}
})
for(const event of ['pointerup','pointercancel'])$('plot').addEventListener(event,()=>{drag=null;$('plot').classList.remove('drag')})
$('plot').addEventListener('wheel',e=>{e.preventDefault();zoom(state.z*Math.exp(-e.deltaY*.0013))},{passive:false})
$('plot').addEventListener('click',e=>{
  if(moved||e.target.closest('[data-act]'))return
  const id=personId(e.target)
  if(id===0){bio(0);return}
  state.pinned=state.pinned===id?0:(id||0);state.hover=0;activate()
})
function modal(title,html,actions=''){
  $('popover').hidden=true
  $('info').innerHTML='<div class="dialogTitle"><strong>'+title+'</strong><button data-act="close" aria-label="关闭">'+icon('x')+'</button></div>'+html+actions
  icons();$('info').showModal()
}
function bio(id){
  const desc=id?data[id-1].rows.map(r=>'<p><b>'+[r.dir==='in'?people[id]:'沈听澜',r.dir==='both'?'↔':'→',r.dir==='in'?'沈听澜':people[id]].join(' ')+'</b>　<span class="type">'+r.label+'</span></p><p>'+(r.note||'')+'</p>').join(''):'<p>听潮阁最年轻的巡剑使。为了洗清师父的叛门之名，独自带着一封没有落款的信重返江南。</p>'
  modal(face(id)+people[id],desc)
}
function pop(trigger,html){
  const el=$('popover')
  el.innerHTML=html;el.hidden=false
  const rect=trigger.getBoundingClientRect(),box=$('app').getBoundingClientRect()
  const scale=box.width/$('app').offsetWidth
  el.style.top=(rect.bottom-box.top)/scale+7+'px'
  el.style.left=Math.max(10,Math.min((rect.right-box.left)/scale-el.offsetWidth,$('app').clientWidth-el.offsetWidth-10))+'px'
  icons()
}
function switchTab(tab){
  state.tab=tab;state.hover=0;$('popover').hidden=true;render()
  $('tabs').querySelector('[aria-selected=true]')?.scrollIntoView({block:'nearest',inline:'nearest'})
}
let timer
function message(text){
  clearTimeout(timer);$('toast').textContent=text;$('toast').hidden=false
  timer=setTimeout(()=>$('toast').hidden=true,2100)
}
$('theme').onclick=()=>{state.ink=!state.ink;controls()}
$('scene').onchange=e=>{state.dense=overview=e.target.value==='dense';state.term=state.dir='';state.tab=0;resetPage()}
$('os').onchange=e=>{state.os=e.target.value;controls()}
$('sim').onclick=()=>{state.sync=!state.sync;render()}
$('draft').onclick=()=>{state.stage=!state.stage;render()}
$('expand').onclick=toggle
$('prev').onclick=()=>{state.page--;state.hover=state.pinned=0;zoom(1);chart()}
$('next').onclick=()=>{state.page++;state.hover=state.pinned=0;zoom(1);chart()}
$('tabList').onclick=e=>pop(e.currentTarget,tabs.map((t,i)=>'<button data-tab="'+(i-1)+'">'+t[1]+'</button>').join(''))
$('help').onclick=()=>modal('审阅关系画布','<p><b>常规工作台</b>可以试用「展开画布」。A 隐藏角色信息与视图切换，B 保留原有顶部。点「收起画布」或按 Esc 恢复。</p><p>点顶部面板标签可临时切换，回到沈听澜后恢复画布。点击「暂存」可对照有修改时的布局。</p><p>悬停头像或标签可追踪关系走向，单击固定，点画布空白处取消。可拖动、缩放和翻页。</p><p>切换「85 人全景」可查看 72 / 136 的同步状态。图稿使用虚构数据，进度固定，窗控仅作位置示意。</p>')
document.addEventListener('pointerdown',e=>{if(!e.target.closest('#popover'))$('popover').hidden=true})
document.addEventListener('click',e=>{
  const btn=e.target.closest('button')
  if(!btn)return
  if(btn.matches('#review [data-layout]'))changeLayout(btn.dataset.layout)
  if(btn.dataset.mode){overview=btn.dataset.mode==='all';resetPage()}
  if(btn.dataset.view){state.view=btn.dataset.view;state.hover=0;render()}
  if(btn.dataset.tab)switchTab(Number(btn.dataset.tab))
  if(btn.dataset.bio)bio(Number(btn.dataset.bio))
  if(btn.dataset.dir!==undefined){state.dir=btn.dataset.dir;$('popover').hidden=true;resetPage()}
  switch(btn.dataset.act){
    case 'close':$('info').close();break
    case 'restore':toggle();break
    case 'minus':zoom(state.z-.2);break
    case 'plus':zoom(state.z+.2);break
    case 'fit':zoom(1);break
    case 'search':{
      pop(btn,'<input id="query" type="search" aria-label="搜索" placeholder="搜索人物、关系或介绍">')
      const input=$('query');input.value=state.term;input.focus()
      input.oninput=()=>{state.term=input.value.trim();resetPage()}
      input.onkeydown=e=>{if(e.key==='Enter')$('popover').hidden=true}
      break
    }
    case 'clear':state.dir=state.term='';resetPage();break
    case 'filter':pop(btn,[['','全部方向'],['out','本方发出'],['in','对方发出'],['both','双向关系']].map(([dir,name])=>'<button data-dir="'+dir+'" aria-pressed="'+(state.dir===dir)+'">'+name+'</button>').join(''));break
    case 'stageExit':case 'stageSave':state.stage=false;render();message('已收起暂存示意栏');break
    case 'add':message('此处沿用现有的「添加关系」对话框');break
    case 'sync':modal('同步人物关系？','<p>核对沈听澜与本作其余 '+(state.dense?136:18)+' 位人物的关系。同步会消耗所选模型的 Token。</p><p>本稿仅演示进度条和画布布局，实际选模沿用已确认的同步设计。</p>','<div class="dialogActions"><button data-act="close">暂不同步</button><button class="mainAction" data-act="demo">预览同步进度</button></div>');break
    case 'demo':$('info').close();state.sync=true;render();break
  }
})
window.addEventListener('keydown',e=>{
  if(e.key!=='Escape'||$('info').open)return
  if(!$('popover').hidden){$('popover').hidden=true;return}
  if(state.pinned){state.pinned=state.hover=0;activate();return}
  if(state.tab){switchTab(0);return}
  if(state.layout!=='normal')changeLayout('normal')
})
populate();render()
new ResizeObserver(()=>{fitFrame();chart()}).observe($('frame'))
new ResizeObserver(chart).observe($('plot'))
