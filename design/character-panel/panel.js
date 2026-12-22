'use strict'
const $=(s,el=document)=>el.querySelector(s), $$=(s,el=document)=>[...el.querySelectorAll(s)]
const esc=(s='')=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const ico=n=>`<i data-lucide="${n}"></i>`
const btn=(a,i,t='',c='icon',title=t,d='')=>`<button class="${c}" data-act="${a}" title="${esc(title)}" aria-label="${esc(title)}" ${d}>${i?ico(i):''}${esc(t)}</button>`
const iconize=()=>lucide.createIcons({attrs:{'aria-hidden':'true'}})
const tabs={identity:['contact-round','身份 · 外在'],psyche:['brain','心理'],ability:['swords','能力'],arc:['route','弧线'],relation:['network','人物关系']}
const $page=$('#page'), scrollBox=$('#scroll'), modal=$('#modal'), panel=$('#panel')
let tab='identity',view='graph',state,scene,ro,active=null,query='',pg=0,bioOpen=false,scope='all',overview=true,zoom=1
let edits=new Map(),warnings=new Map(),fold=new Set(),noticeTimer,dirty=false,reg=0,positions={}
let targets=[],modeMemo=new Map()
const expanded=new Set(),drafts=new Set()
const params=new URLSearchParams(location.search)
const systemTheme=matchMedia('(prefers-color-scheme: dark)')
const name=()=>state.name.trim()||'未命名角色'
const theme=()=>document.documentElement.classList.contains('ink')?'ink':'paper'
const readOnly=()=>ro?'readonly':''
function notify(t){clearTimeout(noticeTimer);$('#notice').textContent=t;$('#notice').classList.add('show');noticeTimer=setTimeout(()=>$('#notice').classList.remove('show'),2700)}
function status(mark=true){
  dirty ||= mark
  const s=$('#saved')
  const bad=!state.name.trim()||warnings.size
  s.tabIndex=bad?0:-1
  s.setAttribute('role',bad?'button':'status')
  s.classList.toggle('err',!!bad)
  s.innerHTML=bad?ico('circle-alert')+(!state.name.trim()?'请填写姓名':'内容超限'):ro?ico('lock-keyhole')+'只读':dirty?ico('pencil-line')+'已修改 · 仅预览':ico('check')+'已保存'
  iconize()
}
function avatar(id=frame.current,label='',asButton=false){
  const show=typeof id==='number'&&id<=6&&(id||frame.records.get(0)?.portrait)
  const pic=id?`<span class="face" style="--x:${id%2?68.5:99}%;--y:${[0.2,50,99.8][Math.floor((id-1)/2)]}%"></span>`:'<span class="face"></span>'
  const tag=asButton?'button':'span'
  return `<${tag} class="avatar ${id===0?'self':''}" ${asButton?`data-act="avatar" data-profile="${id}" title="查看头像" aria-label="查看${esc(label)}头像"`:'aria-hidden="true"'}>${show?pic:esc((label||name()).slice(0,1))}</${tag}>`
}
function renderHeader(){
  $('#top').innerHTML=`<div class="head row">${avatar(frame.current,'',true)}<strong id="who">${esc(name())}</strong><span class="pill role">${state.role}</span><span class="version">角色资料 · v${scene==='empty'?1:12}</span>
  <div class="end" id="saved" role="status"></div>${ro?'':btn('draft','sparkles','AI 生成草稿','outline','AI 生成草稿')+btn('more','ellipsis','','icon','角色操作')}</div>
  <div id="tabs" role="tablist" aria-label="角色资料">${Object.entries(tabs).map(([k,[i,t]])=>`<button id="tab-${k}" data-act="tab" data-tab="${k}" role="tab" aria-controls="page" aria-selected="${tab===k}" tabindex="${tab===k?0:-1}">${ico(i)}${t}</button>`).join('')}</div>`
  $page.setAttribute('aria-labelledby','tab-'+tab)
  status(false)
}
function field(label,k,hint='待填写',max=50,obj=state){
  return `<label>${label}<input aria-label="${label}" ${readOnly()} data-k="${k}" value="${esc(obj[k]??'')}" maxlength="${max}" placeholder="${esc(hint)}"></label>`
}
function chips(k,t){
  return `<div class="chips">${state[k].map((v,i)=>`<span class="tag">${esc(v)}${ro?'':btn('remove-tag','x','','','移除'+v,`data-group="${k}" data-id="${i}"`)}</span>`).join('')}${ro?(!state[k].length?'<small>未填写</small>':''):`<input aria-label="${t}" data-tag="${k}" maxlength="${k==='aliases'?50:30}" placeholder="＋ 添加${t}">`}</div>`
}
const part=(body,label='')=>`<div class="part">${label?`<h3>${label}</h3>`:''}${body}</div>`
const section=(k,title,icon,body,act='')=>`<section class="block" id="${k}"><div class="grouphead">${ico(icon)}<h2>${title}</h2>${act}${btn('fold','chevron-up','','icon','展开或收起'+title,`aria-expanded="${!fold.has(k)}"`)}</div><div class="sheet" ${fold.has(k)?'hidden':''}>${body}</div></section>`
function markdown(md){
  // The mock-up only renders a restricted set of local, non-executable formatting.
  const div=document.createElement('div')
  div.innerHTML=DOMPurify.sanitize(marked.parse(md||'',{breaks:true,gfm:true}),{ALLOWED_TAGS:['h1','h2','h3','h4','h5','h6','p','strong','em','del','ul','ol','li','br','blockquote','hr','pre','code','table','thead','tbody','th','td','tr','a'],ALLOWED_ATTR:['class','href'],ALLOW_DATA_ATTR:false})
  for(const el of $$('a',div)){el.dataset.href=el.getAttribute('href')||'';el.removeAttribute('href')}
  for(const el of $$('table',div)){const c=document.createElement('div');c.className='table';el.before(c);c.append(el)}
  for(const el of $$('code.language-mermaid',div)){
    const c=document.createElement('div')
    c.contentEditable='false';c.className='diagram';c.dataset.chart=el.textContent.trim();c.textContent='绘制图表…';el.parentElement.replaceWith(c)
  }
  return div.innerHTML.trim()
}
async function diagrams(){
  const ink=theme()==='ink'
  for(const el of $$('.diagram:not([data-render])')){
    const src=el.dataset.chart
    el.dataset.render='1'
    try{
      if(!src||src.length>2000||/%%|click|<|config:/i.test(src))throw Error()
      mermaid.initialize({startOnLoad:false,securityLevel:'strict',theme:'base',flowchart:{htmlLabels:false},themeVariables:{fontFamily:'PingFang SC, sans-serif',primaryColor:ink?'#322823':'#f3e8cc',primaryBorderColor:ink?'#9e8469':'#ac9571',primaryTextColor:ink?'#f4e7d9':'#443426',lineColor:ink?'#ac9a8b':'#74644c',edgeLabelBackground:ink?'#221d1c':'#fbf7ed',textColor:ink?'#eee3d8':'#443426'}})
      const r=await mermaid.render('chart'+(++reg),src)
      el.innerHTML=r.svg
    }catch{el.innerHTML=`<pre>${esc(src)}</pre><small>图表暂时无法显示，可切到代码检查。</small>`}
  }
}
function serialize(node){
  if(node.nodeType===3)return node.textContent.replace(/\u00a0/g,' ')
  if(node.classList?.contains('diagram'))return '```mermaid\n'+node.dataset.chart+'\n```\n\n'
  const inner=[...node.childNodes].map(serialize).join('')
  const tag=node.tagName
  if(/^H[1-6]$/.test(tag))return '#'.repeat(+tag[1])+' '+inner+'\n\n'
  if(tag==='BLOCKQUOTE')return inner.trim().split('\n').map(s=>'> '+s).join('\n')+'\n\n'
  if(tag==='UL'||tag==='OL')return [...node.children].map((e,i)=>(tag==='OL'?`${i+1}. `:'- ')+serialize(e).trim()).join('\n')+'\n\n'
  if(tag==='TABLE')return [...node.rows].map((r,i)=>'| '+[...r.cells].map(c=>serialize(c).trim().replace(/\|/g,'\\|')).join(' | ')+' |'+(i?'':'\n|'+' --- |'.repeat(r.cells.length))).join('\n')+'\n\n'
  if(tag==='PRE')return '```\n'+node.textContent.trim()+'\n```\n\n'
  if(tag==='A')return `[${inner}](${node.dataset.href})`
  if(tag==='P'||tag==='DIV')return inner+'\n\n'
  if(tag==='BR')return '\n'
  if(tag==='HR')return '---\n\n'
  const wrap={B:'**',STRONG:'**',EM:'*',I:'*',S:'~~',DEL:'~~',CODE:'`'}[tag]||''
  return wrap+inner+wrap
}
function md(obj,k,label,limit=2000,ph='点击填写'+label,key=k,locked=ro){
  const id='e'+(++reg),value=obj[k]||''
  edits.set(id,{obj,k,key,label,limit,ph,locked})
  const mode=locked?'live':modeMemo.get(key)||'live'
  const count=value.length
  return `<div id="${id}" data-mode="${mode}" class="md ${locked?'':'editable'} ${!locked&&count>limit?'invalid':''}">
  ${locked?'':`<div class="mdbar">${btn('diagram','workflow','','','插入图表')}${[['code','code-xml','代码'],['split','columns-2','分屏'],['live','eye','预览']].map(([m,i,t])=>btn('mode',i,'',m===mode?'active':'',t,`data-mode="${m}" aria-pressed="${m===mode}"`)).join('')}</div>`}
  <div class="mdcols">${locked?'':`<textarea aria-label="${label}源码" class="source" rows="2" spellcheck="false" placeholder="${esc(ph)}" ${mode==='live'?'hidden':''}>${esc(value)}</textarea>`}
  <div class="rich" role="textbox" aria-multiline="true" aria-label="${label}" contenteditable="${!locked&&mode==='live'}" ${mode==='code'?'hidden':''} data-placeholder="${esc(ph)}">${markdown(value)|| (locked?'<small>未填写</small>':'')}</div></div>
  ${locked?'':`<div class="count">${count>limit?'超出 '+(count-limit)+' 字，已保留输入 · ':''}${count} / ${limit}</div>`}</div>`
}
const entry=(k,label,max,ph)=>`<div class="editor"><label>${label}</label>${md(state,k,label,max,ph)}</div>`
function fit(t){if(t&&!t.hidden){t.style.height='1px';t.style.height=Math.max(65,t.scrollHeight+2)+'px'}}
function size(){for(const t of $$('textarea.source:not([hidden])'))fit(t)}
function setMode(el,mode){
  const f=edits.get(el.id),v=f.obj[f.k]||''
  el.dataset.mode=mode;modeMemo.set(f.key,mode)
  const t=$('.source',el),r=$('.rich',el)
  t.value=v;t.hidden=mode==='live';r.hidden=mode==='code';r.contentEditable=mode==='live'
  r.innerHTML=markdown(v)
  for(const b of $$('[data-mode]',el)){b.classList.toggle('active',b.dataset.mode===mode);b.setAttribute('aria-pressed',b.dataset.mode===mode)}
  fit(t);diagrams()
  ;(mode==='live'?r:t).focus({preventScroll:true})
}
function updateMD(el,v){
  const f=edits.get(el.id)
  if(!f||f.locked)return
  f.obj[f.k]=v
  const delta=v.length-f.limit
  el.classList.toggle('invalid',delta>0)
  $('.count',el).textContent=delta>0?`超出 ${delta} 字，已保留输入 · ${v.length} / ${f.limit}`:`${v.length} / ${f.limit}`
  if(f.obj===relationDraft)return
  if(delta>0)warnings.set(f.key,{tab,label:f.label,key:f.key,obj:f.obj})
  else warnings.delete(f.key)
  if(tab==='arc')touchStage(f.obj)
  if(f.key==='bio'){
    if(!bioOpen)$('#bio-more').hidden=!longBio()
    else{
      $('.length').textContent=v.length+' / 300'
      if($('.limitNote'))$('.limitNote').hidden=delta<=0
    }
  }
  status()
}
function longBio(){return state.bio.length>90||state.bio.split('\n').length>3}
function bioSummary(){
  if(bioOpen)return ''
  const long=longBio()
  let content
  if(long){
    const raw=document.createElement('div')
    raw.innerHTML=markdown(state.bio)
    const lines=[...raw.children].map(c=>c.textContent.trim()).filter(Boolean)
    content=`<button class="excerpt" data-act="bio-open" title="展开角色简介">${esc(lines.join('　')||'查看简介')}</button>`
  }else content=md(state,'bio','角色简介',300,'用一两句话概括这个人的故事…')
  return `<div class="bio"><div class="bar"><small>角色简介</small>${long?`<small class="${state.bio.length>300?'err':''}">${state.bio.length} / 300</small>`:''}</div>${content}
    <div class="inline" id="bio-more" ${long?'':'hidden'}>${btn('bio-open','chevron-down','展开全文','link')}${ro?'':btn('bio-edit','pencil-line','编辑简介','light')}</div></div>`
}
function expandedBio(){
  if(!bioOpen)return ''
  const n=state.bio.length
  return `<div class="fullBio" id="fullBio"><div class="bar">
    <h2 class="sectionTitle">角色简介</h2>
    <div class="inline"><small class="length">${n} / 300</small>${btn('bio-close','chevron-up','收起全文','link')}</div>
    </div>${n>300?'<p class="limitNote">原文超过 300 字的保存上限。可查看和复制完整内容，缩短到上限内后才能保存。</p>':''}
    ${md(state,'bio','角色简介',300,'写下角色的故事…')}
    <div class="bioEnd">${btn('bio-close','chevron-up','收起全文','light')}</div></div>`
}
function identity(){
  const s=state
  return `<div class="dossier ${bioOpen?'expanded':''}"><section class="hero"><div class="profile">
  <div class="identity"><input class="name" aria-label="姓名" ${readOnly()} value="${esc(s.name)}" data-k="name" placeholder="姓名" maxlength="50"><select class="role-select" aria-label="角色类型" data-k="role" ${ro?'disabled':''}>${['主角','配角','反派'].map(t=>`<option ${s.role===t?'selected':''}>${t}</option>`).join('')}</select></div>
  <div class="facts">${field('年龄','age')}${field('性别','gender')}${field('职业 / 身份','job','填写身份',100)}</div>
  <div class="alias"><small>别名</small>${chips('aliases','别名')}</div>
  ${bioSummary()}</div>
  <button data-act="portrait" aria-label="查看立绘" class="atlas ${s.portrait?'':'noart'}">${s.portrait?`<span class="art"></span><span class="stamp inline">${ico('expand')} 立绘</span>`:ico('image-plus')+(ro?'暂无立绘':'生成立绘')}</button></section>${expandedBio()}</div>
  <div class="subnav">${[['person','人物描述'],['looks','外貌与衣着'],['habits','偏好与习惯'],['words','言谈与对白']].map(([k,t])=>btn('jump','',t,'',t,`data-to="${k}"`)).join('<i class="rule"></i>')}</div>
  ${section('person','人物描述','scroll-text',part(md(s,'personality','人物描述',2000,'性格底色、行事风格、内在矛盾…')))}
  ${section('looks','外貌与衣着','shirt',part(`<div class="facts four">${field('身高','height')}${field('体重','weight')}${field('身材','build')}${field('脸型','face')}</div>`)+part(entry('look','外貌身形'))+part(entry('clothes','穿衣风格')))}
  ${section('habits','偏好与习惯','coffee',part(entry('tastes','品味偏好'))+part(entry('habits','行为习惯',500)))}
  ${section('words','言谈与对白','messages-square',part(entry('saying','口头禅',500))+part(entry('voice','对话风格',1000))+part(entry('lines','示例对话',1000)))}`
}
function psyche(){
  const axes=[['开放性','务实守常','好奇求新'],['尽责性','随性散漫','自律条理'],['外向性','孤僻安静','热情健谈'],['宜人性','多疑对抗','信任利他'],['神经质','沉稳淡定','敏感焦虑']]
  const scores=axes.map(([n,l,r],i)=>`<div class="score"><span>${n}</span><small>${l}</small><input aria-label="${n}" ${ro?'disabled':''} data-score="${i}" type="range" min="0" max="100" value="${state.scores?.[i]??50}"><small>${r}</small><output>${state.scores?.[i]??'—'}</output></div>`).join('')
  const layers=state.layers.map((layer,i)=>part(`<div class="stack">${layer.map((m,j)=>`<div class="motivation" data-index="${i}" data-item="${j}"><input ${readOnly()} aria-label="动机" class="input" data-motive="text" placeholder="他最想完成什么？" value="${esc(m.text)}" maxlength="200"><select aria-label="重要性" data-motive="level" ${ro?'disabled':''}>${[1,2,3,4,5].map(x=>`<option value="${x}" ${m.level==x?'selected':''}>重要 ${x}</option>`).join('')}</select>${ro?'':btn('remove-motive','minus','','icon','删除动机')}</div>`).join('')}</div>`+(ro?'':btn('motive','plus','同层再加一条','light','同层再加一条',`data-id="${i}"`)),(i===0?'表层动机':i===state.layers.length-1?'根本动机':'深层动机')+` · 第 ${i+1} 层`)).join('')
  return section('psy','性格画像','brain',part(chips('tags','标签'),'性格标签')+part(`<div class="stack">${!state.scores?'<small>未评估，拨动滑杆后设定</small>':''}${scores}</div>`,'性格五维'))
  +section('motiv','核心动机','target',layers+(ro?'':part(btn('layer','plus',layers?'添加更深一层':'添加动机','outline'))))
  +section('conflict','欲望与恐惧','heart',part(entry('wants','核心欲望'))+part(entry('fears','核心恐惧')))
  +section('beliefs','观念','compass',[['world','世界观'],['value','价值观'],['life','人生观'],['other','其他观念']].map(([k,t])=>part(entry(k,t,1000))).join(''))
}
function ability(){
  return section('ability','能力总述','swords',part(md(state,'skills','能力总述',2000,'写下擅长的本事、使用条件与限制…')))
  +section('attrs','自定义属性','sliders-horizontal',part(`<div class="stack">${state.attrs.map(([t,v,type],i)=>`<div class="row"><label style="min-width:23%">${esc(t)}</label><input class="input" type="${type}" aria-label="${esc(t)}" data-attr="${i}" value="${esc(v)}" ${readOnly()}>${ro?'':btn('remove-attr','trash-2','','icon danger','移除属性',`data-id="${i}"`)}</div>`).join('')||'<small>暂未添加属性</small>'}</div>`)+(ro?'':part(btn('add-attr','plus','添加属性','outline'))))
}
function stageForm(s,i){
  const uid=itemKey(s)
  const options=['未指定','第一卷 · 第一章　渡口来信','第一卷 · 第九章　断剑','第二卷 · 第三章　归舟']
  return `<div class="stageForm" id="form-${uid}">
    <div class="fields">${field('阶段名称','title','输入阶段名称',50,s)}${field('阶段定位','markers','年龄、事件或其他条件',100,s)}
    <label>起始章节<select aria-label="起始章节" data-k="chapter" ${ro?'disabled':''}>${options.map(t=>`<option ${t===s.chapter?'selected':''}>${t}</option>`).join('')}</select></label>
    <label>标签<input data-k="tags" placeholder="用顿号分隔" value="${esc(s.tags)}" ${readOnly()}></label></div>
    <label class="inline debutCheck"><input data-k="debut" type="checkbox" ${s.debut?'checked':''} ${ro?'disabled':''}> 设为首次出场 <small>全弧线仅一个</small></label>
    <div class="stageDesc"><b>阶段描述</b>${md(s,'desc','阶段描述',2000,'记录此时的处境和变化…','stage'+uid)}</div>
    ${s.change!==undefined?`<div class="stageChange"><div class="bar"><b>属性变化 · 人物关系</b><span class="num">仅此阶段</span></div>
    <input data-k="change" aria-label="阶段关系对象" class="input" placeholder="关系对象" value="${esc(s.change)}" ${readOnly()}>${md(s,'detail','阶段关系介绍',500,'记录这个阶段的人物关系…','detail'+uid)}</div>`:ro?'':btn('add-change','plus','添加人物关系变化','light')}
    <div class="bar stageEnd">${ro?'<span></span>':btn('remove-stage','trash-2',drafts.has(s)?'放弃草稿':'删除阶段','danger')}
    ${btn('edit-stage','chevron-up','收起','outline','收起阶段',`aria-controls="form-${uid}" aria-expanded="true"`)}</div></div>`
}
function stageCard(s,i){
  const open=expanded.has(s),uid=itemKey(s)
  const title=esc(s.title||'未命名阶段')
  return `<div class="stage ${s.debut?'debut':''} ${open?'isOpen':''}" data-id="${i}" id="stage-${uid}">
    <div class="track"><span>${String(i+1).padStart(2,'0')}</span></div><div style="min-width:0">
    <div class="sheet">
    <div class="row stageTop"><button class="toggleStage" data-act="edit-stage" aria-expanded="${open}" aria-controls="form-${uid}" aria-label="${open?'收起':'展开'}${title}">
      ${ico(open?'chevron-down':'chevron-right')}<span class="stageName">${title}</span>
      <em class="pill debutBadge" ${s.debut?'':'hidden'}>首次出场</em><em class="num draftBadge" ${drafts.has(s)?'':'hidden'}>草稿</em>
    </button><div class="inline">${ro?'':btn('up','arrow-up','','icon','上移',i?'':'disabled')+btn('down','arrow-down','','icon','下移',i===state.stages.length-1?'disabled':'')}
      ${btn('edit-stage',open?'chevron-up':ro?'chevron-down':'pencil-line',open?'收起':ro?'展开':'展开编辑',open?'link':'light',open?'收起':'展开阶段',`aria-expanded="${open}" aria-controls="form-${uid}"`)}</div></div>
    ${open?stageForm(s,i):`<div class="stageSummary" id="form-${uid}"><div class="row wrap small">${esc(s.markers)}<span>·</span>${esc(s.chapter)}</div>
      <div class="rich">${markdown(s.desc)}</div><div class="inline wrap">${s.tags.split('、').filter(Boolean).map(t=>`<span class="tag">${esc(t)}</span>`).join('')}</div></div>`}</div>
    ${ro?'<br>':btn('add-stage','plus','插入阶段','insert','在本阶段后插入',`data-id="${i+1}"`)}</div></div>`
}
function stageView(){
  const add=ro?'':btn('add-stage','plus','添加阶段','fill')
  const list=state.stages.map(stageCard).join('')
  const all=expanded.size===state.stages.length
  return (list?`<div class="bar"><h2 class="sectionTitle">成长弧线　<small id="stageCount">${state.stages.length-drafts.size} 个阶段</small></h2><div class="inline">${btn('toggle-stages',all?'chevrons-down-up':'chevrons-up-down',all?'全部收起':'全部展开','light')}${add}</div></div><section>${list}</section>`:
    empty('route','还没有阶段卡片','按时间顺序记录人物经历，标记首次出场。',add))+(state.legacy&&!list?section('old','出场前经历','scroll',part(`<div class="rich">${markdown(state.legacy)}</div>`,'原有文本 · 只读')):'')
}
function touchStage(s){
  if(!drafts.delete(s))return
  const card=$('#stage-'+itemKey(s))
  $('.draftBadge',card).hidden=true
  $('[data-act=remove-stage]',card).lastChild.textContent='删除阶段'
  $('#stageCount').textContent=(state.stages.length-drafts.size)+' 个阶段'
}
function dropStage(s){
  warnings.delete('stage'+itemKey(s));warnings.delete('detail'+itemKey(s))
  expanded.delete(s);drafts.delete(s)
  state.stages.splice(state.stages.indexOf(s),1)
}
function showStage(s,focus=false){
  render()
  const card=$('#stage-'+itemKey(s))
  if(!card)return
  const rect=card.getBoundingClientRect()
  if(rect.top<scrollBox.getBoundingClientRect().top||rect.top>innerHeight-300)
    card.scrollIntoView({block:'start'})
  $(focus?'[data-k=title]':'.toggleStage',card)?.focus({preventScroll:true})
}
function empty(ic,t,desc,actions){return `<div class="empty">${ico(ic)}<h3>${t}</h3><p>${desc}</p>${actions}</div>`}
const targetName=id=>state.people[id]&&typeof id==='number'?state.people[id]:String(id)
const direction=g=>g.in.length?(g.out.length?'双方记录':'对方记录'):'本方记录'
const arrow=g=>g.in.length?(g.out.length?'arrow-left-right':'arrow-left'):'arrow-right'
const recordKeys=new WeakMap()
function itemKey(item){if(!recordKeys.has(item))recordKeys.set(item,'record'+(++reg));return recordKeys.get(item)}
function groups(){
  const byKey=new Map()
  for(const [kind,arr] of [['out',state.out],['in',state.incoming]]){
    for(const r of arr){
      if(!byKey.has(r[0]))byKey.set(r[0],{id:r[0],name:targetName(r[0]),in:[],out:[]})
      byKey.get(r[0])[kind].push(r)
    }
  }
  return [...byKey.values()].map(g=>{
    const relations=relationSets(g)
    return {...g,relations,rows:relations.flatMap(r=>r.rows)}
  })
}
const pageSize=()=>panel.clientWidth<430?4:6
function relationPage(){
  return `<div class="bar tools"><div class="seg">${btn('graph','network','关系图谱','','关系图谱',`aria-pressed="${view==='graph'}"`)}${btn('list','list','关系列表','','关系列表',`aria-pressed="${view==='list'}"`)}</div>
    <div class="inline find"><div class="inline search">${ico('search')}<input id="search" type="search" aria-label="搜索人物、关系或介绍" placeholder="搜索人物、关系或介绍" value="${esc(query)}"></div>
    ${ro?'':btn('add-rel','plus','添加关系','fill')}</div></div><div id="results"></div>`
}
const which=g=>g.in.length?(g.out.length?'both':'back'):'forward'
function filterStrip(all){
  const options=[['all','全部'],['both','双方记录'],['forward','仅本方'],['back','仅对方']]
  return `<div class="mapFilters bar"><div class="inline wrap">${options.map(([k,t])=>{
    const n=k==='all'?all.length:all.filter(g=>which(g)===k).length
    return `<button data-act="filter" data-dir="${k}" aria-pressed="${scope===k}">${t} <span>${n}</span></button>`
  }).join('')}</div>${view==='graph'?`<div class="seg layout">${btn('overview','orbit','全景','','全景',`aria-pressed="${overview}"`)}${btn('groups','group','分组','','分组',`aria-pressed="${!overview}"`)}</div>`:''}</div>`
}
function results(){
  hidePeek()
  const all=groups()
  const q=query.trim().toLowerCase()
  const dense=all.length>6
  if(!dense)scope='all'
  targets=all.filter(g=>scope==='all'||which(g)===scope).filter(g=>matchesRelation(g,q))
  const matches=targets.length?(view==='graph'?relationGraph(overview&&targets.length>pageSize()):`<div class="listmeta small">${q?'符合条件的 ':''}${targets.length} 位相关人物 · ${targets.reduce((sum,g)=>sum+g.in.length+g.out.length,0)} 条记录</div><div class="cards">${targets.map(g=>person(g)).join('')}</div>`):all.length?
    empty('search-x','未找到相关人物','换一个名字或介绍中的关键词。',btn('clear','','清空搜索','outline')+($page.classList.contains('bigCanvas')?canvasButton():'')):
    empty('network','还没有人物关系',ro?'当前角色暂无关联记录。':'选择作品中的角色，也可以先写下对方的名字。',ro?'':btn('add-rel','plus','添加第一段关系','outline'))
  $('#results').innerHTML=(dense?filterStrip(all):'')+matches
  observeMap.disconnect()
  const map=$('.mapWindow')
  if(map)observeMap.observe(map)
}
const observeMap=new ResizeObserver(camera)
const observeHero=new ResizeObserver(([entry])=>{
  const hero=entry.target,photo=$('.atlas',hero)
  hero.classList.toggle('long',photo.clientHeight+1<hero.clientHeight)
})
function render(reset=false){
  hidePeek();$page.classList.remove("bigCanvas");$page.classList.toggle("graphPage",tab==="relation"&&view==="graph")
  const y=scrollBox.scrollTop
  observeHero.disconnect();observeMap.disconnect()
  edits.clear();renderHeader()
  $page.innerHTML=({identity,psyche,ability,arc:stageView,relation:relationPage})[tab]()
  if(tab==='identity')observeHero.observe($('.hero'))
  if(tab==='relation')results()
  iconize();camera();size();diagrams()
  scrollBox.scrollTop=reset?0:y
}
function refreshMap(){
  if(!relationDialog.open)edits.clear()
  results();iconize();camera();size();diagrams()
}
function setTheme(choice){
  themeChoice=choice
  document.documentElement.classList.toggle('ink',choice==='ink'||(choice==='system'&&systemTheme.matches))
  for(const button of $$('[data-theme]'))button.setAttribute('aria-pressed',button.dataset.theme===choice)
  if(state){drawNav();iconize()}
  for(const d of $$('.diagram'))d.removeAttribute('data-render')
  diagrams()
}
function reset(preset){
  scene=$('#scene').value;ro=scene==='read';state=example(scene);active=null;pg=0;query='';dirty=false
  warnings.clear();modeMemo.clear();fold.clear();positions={};expanded.clear();drafts.clear()
  overview=preset!=='groups';scope='all';resetCamera()
  if(typeof preset!=='string'){tab='identity';view='graph'}
  workReset()
  bioOpen=preset==='long-open'||scene==='legacy'
  if(scene==='many'||scene==='graph'){tab='relation';view='graph'}
  if(scene==='list'){tab='relation';view='list'}
  if(scene==='long'||scene==='legacy')tab='identity'
  if(preset==='arc'&&state.stages.length)expanded.add(state.stages[1])
  if(state.bio.length>300)warnings.set('bio',{tab:'identity',key:'bio',obj:state})
  render(true)
}
function changeTab(next){
  if(next===tab)return
  positions[tab]=scrollBox.scrollTop
  tab=next
  for(const s of drafts)dropStage(s)
  render(true)
  scrollBox.scrollTop=positions[tab]||0
  $(`#tab-${tab}`).focus({preventScroll:true})
}
// Older webviews don't implement dialog light dismissal. Only a click that
// began and ended on the backdrop cancels, never a drag that started inside.
for(const dialog of $$('dialog[closedby="any"]')){
  if('closedBy' in dialog)continue
  let pressedOutside=false
  const outside=e=>{
    const r=dialog.getBoundingClientRect()
    return e.target===dialog&&(e.clientX<r.left||e.clientX>=r.right||e.clientY<r.top||e.clientY>=r.bottom)
  }
  dialog.addEventListener('pointerdown',e=>{pressedOutside=e.isPrimary&&e.button===0&&outside(e)})
  dialog.addEventListener('click',e=>{
    if(pressedOutside&&outside(e))dialog.close()
    pressedOutside=false
  })
}
modal.addEventListener('close',()=>{
  if(!modal.open&&modal.classList.contains('infoDialog')){
    modal.classList.remove('infoDialog')
    modal.replaceChildren()
  }
})
let onOK=null
function pop(title,body,ok,callback,danger=false){
  hidePeek()
  modal.className=''
  modal.innerHTML=`<div class="bar"><h2 id="dialogname" class="sectionTitle">${esc(title)}</h2>${btn('cancel','x','','icon','关闭')}</div>${body}${ok?`<footer>${btn('cancel','','取消','outline')}${btn('confirm','',ok,danger?'warn':'fill')}</footer>`:''}`
  onOK=callback;modal.setAttribute('aria-labelledby','dialogname')
  iconize();if(!modal.open)modal.showModal()
  const inp=$('input,textarea',modal);if(inp)inp.focus()
}
function focusEditor(key){
  const id=[...edits.entries()].find(([_,f])=>f.key===key)?.[0]
  if(!id)return
  const el=document.getElementById(id)
  if(el.closest('.sheet[hidden]'))goTo(el.closest('section').id)
  el.scrollIntoView({block:'center'});$('.source:not([hidden]),.rich[contenteditable=true]',el)?.focus({preventScroll:true})
}
function tagChange(el){
  const k=el.dataset.tag,v=el.value.trim()
  if(!v)return
  if(state[k].length>=(k==='aliases'?10:20)){notify('已达数量上限');return}
  if(!state[k].includes(v)){state[k].push(v);status()}
  el.value=''
  const next=document.createElement('div');next.innerHTML=chips(k)
  const wrap=el.parentElement
  wrap.replaceChildren(...$$('.tag',next),el);iconize()
}
function goTo(k){
  const el=document.getElementById(k)
  fold.delete(k);$('.sheet',el).hidden=false;$('button[aria-expanded]',el).setAttribute('aria-expanded','true')
  el.scrollIntoView({block:'start'})
  size()
}
function action(b){
  const a=b.dataset.act,i=Number(b.closest('[data-id]')?.dataset.id),g=targets[+b.closest('[data-n]')?.dataset.n]
  if(b.closest('.detailRelations'))return manageDetailRelation(b,g)
  const el=b.closest('.md')
  switch(a){

    case 'bio-open':case 'bio-edit':
      bioOpen=true;render()
      if(a==='bio-edit')focusEditor('bio')
      else if($('#fullBio').getBoundingClientRect().top>innerHeight-240)$('#fullBio').scrollIntoView({block:'start'})
      break
    case 'bio-close':bioOpen=false;render(true);$('.bio [data-act=bio-open]')?.focus({preventScroll:true});break
    case 'reset':reset();notify('已重置示例');break
    case 'guide':
      pop('审阅说明',`<div class="guide"><p>这是离线 HTML 设计稿。顶栏可切换主题，切换示例或重置会清空本页修改。</p>
      <p><b>工作台</b>　可拖动分隔线。内容标签栏右上角的放大按钮可收起对话，左上角可收起目录。</p>
      <p><b>人物资料</b>　点头像或立绘放大，再进入相应图片页。点正文可编辑，右上角可切换代码、分屏和预览。长简介可展开，弧线卡可同时展开编辑。</p>
      <p><b>关系图谱</b>　拖动平移，滚轮缩放，点百分比复位。悬停头像或关系标签看摘要，点击可在详情中添加、编辑或删除一条关系，也可打开角色面板或定位到列表。全景和分组都在线上显示关系标签。标签内的箭头从记录者指向对方，不同关系分行显示，双方写了同名关系时共用双向箭头。标签按方向配色，本方发出为青绿，对方发出为暖棕，双向为灰紫。点击某行可核对这一段，列表里也可以为同一人继续添加关系。超过五段可在标签内翻页。点「展开画布」可占满窗口，按 Esc 退出。可按方向筛选、搜索和分组。</p>
      <p><b>关系列表</b>　点「添加关系」或「编辑」后，可在本方发出、对方发出、双向关系之间直接切换。双向关系可分开填写双方的名称和 Markdown 介绍。同名合并成一个双向标签，异名分两行显示。双方的记录都能逐条删除，确认时会标明记录人。标签颜色随方向自动变化。双方同名的记录也能分别编辑，修改反向记录时会标明来源人物。</p>
      <p class="small">示例均为虚构。图片页只演示跳转位置，不接真实文件、模型或保存操作。正式版复用应用共用编辑器。</p></div>${btn('show-map','network','查看关系图谱','fill')}`)
      break
    case 'show-map':modal.close();openDocument(String(frame.current));tab='relation';view='graph';render(true);break
    case 'tab':changeTab(b.dataset.tab);break
    case 'jump':goTo(b.dataset.to);break
    case 'fold':{
      const k=b.closest('section').id,closed=!fold.has(k)
      if(closed)fold.add(k);else fold.delete(k)
      b.setAttribute('aria-expanded',!closed);$('.sheet',b.closest('section')).hidden=closed;size();break
    }
    case 'mode':setMode(el,b.dataset.mode);break
    case 'diagram':
      pop('插入图表',`<label>选择类型<select id="kind"><option>流程图</option><option>时序图</option><option>时间线</option><option>思维导图</option></select></label><p class="small">插入到此段末尾，再切换代码调整内容。</p>`,'插入',()=>{
        const templates=['flowchart LR\n  A[收到信件] --> B[追查笔迹] --> C[重返渡口]','sequenceDiagram\n  甲->>乙: 交付信件\n  乙-->>甲: 回信','timeline\n  初春 : 离开山门\n  盛夏 : 重返故里','mindmap\n  root((人物))\n    身份\n    经历\n    愿望']
        const f=edits.get(el.id);updateMD(el,((f.obj[f.k]||'')+'\n\n```mermaid\n'+templates[$('#kind').selectedIndex]+'\n```').trim());setMode(el,'live')
      });break
    case 'portrait':case 'avatar':showPicture(a,Number(b.dataset.profile??frame.current));break
    case 'draft':pop('AI 生成角色草稿',`<label>补充想法（可选）<textarea class="input" placeholder="例如，让她在信任与责任之间做一次选择"></textarea></label><p class="small">演示使用固定例文，不会调用模型。</p>`,'预览示例草稿',()=>{
      const text='### 沉默的守约人\n\n她总把最重要的话写在纸上。\n\n> 这一次，换我等你回来。\n\n'+example('original').personality
      pop('预览角色草稿',`<small>采用后将替换人物描述，其他字段保留。</small><div class="rich new">${markdown(text)}</div><details><summary>查看原文</summary><pre style="white-space:pre-wrap">${esc(JSON.stringify({personality:text},null,2))}</pre></details>`+btn('draft','arrow-left','返回修改','light'),'采用',()=>{state.personality=text;warnings.delete('personality');tab='identity';status();render(true);goTo('person')})
      return false
    });break
    case 'more':pop('角色操作',btn('delete','trash-2','删除角色','danger'));break
    case 'delete':pop('删除角色',`<p>确定删除「${esc(name())}」吗？此操作不可撤销。</p><small>设计稿仅演示确认流程。</small>`,'确认删除',()=>notify('已演示确认，未删除真实数据'),true);break
    case 'cancel':modal.close();break
    case 'confirm':if(onOK?.()!==false)modal.close();break
    case 'remove-tag':state[b.dataset.group].splice(i,1);status();render();break
    case 'motive':case 'layer':{
      const row={text:'',level:3}
      if(a==='layer'&&state.layers.length<6)state.layers.push([row])
      else if(a==='motive'&&state.layers[i].length<10)state.layers[i].push(row)
      else return notify('已达数量上限')
      render();$(`[data-index="${a==='layer'?state.layers.length-1:i}"]:last-child input`)?.focus();break
    }
    case 'remove-motive':{
      const d=b.closest('.motivation').dataset;state.layers[d.index].splice(d.item,1)
      if(!state.layers[d.index].length)state.layers.splice(d.index,1);status();render();break
    }
    case 'add-attr':pop('添加属性',`<div class="stack"><label>属性名称<input class="input" id="attr" maxlength="50" placeholder="如：内力"></label><label>值类型<select id="valueType"><option value="number">数值</option><option value="text">文本</option></select></label></div>`,'添加',()=>{
      const n=$('#attr').value.trim()
      if(!n){$('#attr').focus();return false}
      state.attrs.push([n,'',$('#valueType').value]);status();render();$$('[data-attr]').at(-1).focus()
    });break
    case 'remove-attr':state.attrs.splice(i,1);status();render();break
    case 'add-stage':{
      const s={title:'',desc:'',markers:'',tags:'',chapter:'未指定'}
      state.stages.splice(Number.isFinite(i)?i:state.stages.length,0,s)
      expanded.add(s);drafts.add(s);showStage(s,true);break
    }
    case 'toggle-stages':{
      const close=expanded.size===state.stages.length
      if(close){for(const s of drafts)dropStage(s);expanded.clear()}
      else state.stages.forEach(s=>expanded.add(s))
      render();break
    }
    case 'edit-stage':{
      const s=state.stages[i]
      if(drafts.has(s)){dropStage(s);render();break}
      if(expanded.has(s))expanded.delete(s);else expanded.add(s)
      showStage(s);break
    }
    case 'add-change':{
      const s=state.stages[i];s.change='';render()
      $('#stage-'+itemKey(s)+' [data-k=change]').focus();break
    }
    case 'remove-stage':{
      const s=state.stages[i]
      if(drafts.has(s)){dropStage(s);render();break}
      pop('删除阶段',`<p>删除「${esc(s.title||'新阶段')}」？</p>`,'确认删除',()=>{
        dropStage(s);status();render()
      },true);break
    }
    case 'up':case 'down':{
      const list=state.stages,j=i+(a==='up'?-1:1);[list[i],list[j]]=[list[j],list[i]]
      if(!drafts.has(list[j]))status()
      showStage(list[j]);break
    }
    case 'list':case 'graph':case 'locate':{
      if(a===view)break
      if(g){active=g.id;resetCamera()}
      view=a==='locate'?(view==='list'?'graph':'list'):a;render(true)
      const j=targets.findIndex(t=>t.id===active)
      if(j>=0&&view==='list'){
        const item=$('#p'+j)
        item.scrollIntoView({block:'nearest'})
        item.classList.add('located')
        setTimeout(()=>item.classList.remove('located'),1200)
      }
      break
    }
    case 'self':case 'node':if(!skipTap)mapDetails(b);skipTap=false;break
    case 'edge-prev':case 'edge-next':if(!skipTap)pageEdges(b);skipTap=false;break
    case 'detail-group':modal.close();overview=false;pg=0;resetCamera();refreshMap();break
    case 'to-record':{
      modal.close();action($('[data-act=list]'))
      const record=$('.record[data-record="'+b.dataset.record+'"]')
      if(record){
        record.closest('.person').classList.remove('located')
        record.classList.add('located')
        record.scrollIntoView({block:'center'})
        setTimeout(()=>record.classList.remove('located'),1500)
      }
      break
    }
    case 'filter':scope=b.dataset.dir;pg=0;resetCamera();refreshMap();break
    case 'groups':case 'overview':overview=a==='overview';pg=0;resetCamera();refreshMap();break
    case 'less':case 'more-zoom':magnify(zoom+(a==='less'?-.2:.2));break
    case 'expand-canvas':toggleCanvas();break
    case 'fit':resetCamera();camera();break
    case 'prev':case "next":pg+=a==='next'?1:-1;active=null;resetCamera();refreshMap();break
    case 'clear':query='';scope='all';resetCamera();pg=0;$('#search').value='';refreshMap();$('#search').focus();break
    case 'add-rel':editRelationship();break
    case 'add-to':editRelationship(g);break
    case 'edit-rel':editRelationship(g,b.closest('[data-record]').dataset.record);break
    case 'confirm-remove':relationDraft?.remove();break
    case 'save-rel':relationDraft?.save();break
    case 'close-rel':relationDialog.close();break
    case 'remove-rel':{
      const key=b.closest('[data-record]').dataset.record
      confirmRelationRemoval(g,[...g.out,...g.in].find(e=>itemKey(e)===key))
      break
    }
    case 'open-person':jumpPerson(g.id);break
  }
}
document.addEventListener('input',e=>{
  const t=e.target,d=t.dataset
  if(t.id==='search'){
    query=t.value;pg=0;resetCamera();refreshMap();return
  }
  if(ro||modal.open)return
  if(t.classList.contains('source')){
    const el=t.closest('.md');updateMD(el,t.value);fit(t)
    $('.rich',el).innerHTML=markdown(t.value);diagrams();return
  }
  if(t.matches('.rich[contenteditable=true]')){
    const el=t.closest('.md'),v=serialize(t).trim()
    updateMD(el,v);$('.source',el).value=v;return
  }
  if(d.k){
    const card=t.closest('.stage')
    const obj=card?state.stages[card.dataset.id]:state
    if(card)touchStage(obj)
    if(d.k==='debut'&&t.checked)state.stages.forEach(s=>s.debut=false)
    obj[d.k]=t.type==='checkbox'?t.checked:t.value
    if(d.k==='title')$('.stageName',card).textContent=t.value||'未命名阶段'
    if(d.k==='debut')$$('.stage').forEach((c,i)=>{
      const debut=!!state.stages[i].debut
      c.classList.toggle('debut',debut)
      $('.debutBadge',c).hidden=!debut
      const input=$('[data-k=debut]',c)
      if(input)input.checked=debut
    })
    if(d.k==='name'){state.people[frame.current]=name();drawBar();drawNav();$('#who').textContent=name();$('#who').title=name()}
    if(d.k==='role'){$('.head .role').textContent=state.role;drawNav()}
    status()
  }
  if(d.score!==undefined){
    if(!state.scores){
      state.scores=Array(5).fill(50)
      $('.score').parentElement.querySelector(':scope>small')?.remove()
      $$('.score output').forEach(x=>x.textContent='50')
    }
    state.scores[d.score]=+t.value;t.nextElementSibling.nextElementSibling.textContent=t.value;status()
  }
  if(d.motive){const a=t.closest('.motivation').dataset;state.layers[a.index][a.item][d.motive]=t.value;status()}
  if(d.attr!==undefined){state.attrs[d.attr][1]=t.value;status()}
})
document.addEventListener('paste',e=>{
  const r=e.target.closest('.rich[contenteditable=true]')
  if(r){e.preventDefault();document.execCommand('insertText',false,e.clipboardData.getData('text/plain'))}
})
document.addEventListener('focusin',e=>{
  const card=e.target.closest('.person[data-n]')
  if(card&&targets[card.dataset.n])active=targets[card.dataset.n].id
})
document.addEventListener('focusout',e=>{
  const t=e.target
  if(t.dataset.tag)tagChange(t)
  if(!t.matches('.rich[contenteditable=true]'))return
  const f=edits.get(t.closest('.md').id)
  if(f&&!t.contains(e.relatedTarget)){
    t.innerHTML=markdown(f.obj[f.k]);diagrams()
  }
})
document.addEventListener('click',e=>{
  const themeBtn=e.target.closest('[data-theme]')
  if(themeBtn){setTheme(themeBtn.dataset.theme);return}
  const b=e.target.closest('button[data-act],line[data-act]')
  if(b&&!b.disabled)action(b)
  else if(e.target.closest('#saved.err')){
    if(!state.name.trim()){changeTab('identity');$('.name').focus();return}
    const first=[...warnings.values()][0]
    if(first.tab==='relation'){view='list';query='';scope='all'}
    if(first.tab==='arc')expanded.add(first.obj)
    if(first.key==='bio')bioOpen=true
    if(tab!==first.tab)changeTab(first.tab)
    else render()
    focusEditor(first.key)
  }
})
document.addEventListener('keydown',e=>{
  const t=e.target
  if(e.isComposing)return
  if(t.id==='saved'&&['Enter',' '].includes(e.key)){e.preventDefault();t.click();return}
  if(t.dataset.tag&&e.key==='Enter'){e.preventDefault();tagChange(t)}
  if(t.matches('[role=tab]')&&['ArrowLeft','ArrowRight','Home','End'].includes(e.key)){
    const keys=Object.keys(tabs)
    e.preventDefault()
    changeTab(keys[e.key==='Home'?0:e.key==='End'?4:(keys.indexOf(tab)+(e.key==='ArrowLeft'?4:1))%5])
  }
  if(!modal.open&&relationDialog.open&&e.key==='Enter'&&t.matches('input:not([type=radio])')){e.preventDefault();relationDraft?.save();return}
  if(modal.open&&e.key==='Enter'&&t.tagName==='INPUT'){e.preventDefault();$('button[data-act=confirm]',modal)?.click()}
})
$('#scene').onchange=()=>reset()
systemTheme.addEventListener('change',()=>{if(themeChoice==='system')setTheme('system')})
let former=pageSize()
new ResizeObserver(()=>{
  const n=pageSize()
  if(former!==n&&tab==='relation'&&view==='graph')refreshMap()
  former=n;size();camera()
}).observe(panel)
const initial=params.get('preset')||location.hash.slice(1)
if(initial==='graph'||initial==='list'){tab='relation';view=initial}
else if(Object.hasOwn(tabs,initial))tab=initial
else if(['many','groups','long','long-open','legacy','empty','read','import'].includes(initial)){
  $('#scene').value=initial==='long-open'?'long':initial==='groups'?'many':initial
}
if(initial==='graph'||initial==='list')$('#scene').value=initial
if(initial==='edit-relation'||initial==='dual-relation')$('#scene').value='graph'
setTheme(['ink','system'].includes(params.get('theme'))?params.get('theme'):'paper')
reset(initial)
if(initial==='edit-relation'||initial==='dual-relation'){
  const tag=$$('.camera .edge').find(el=>el.textContent.trim()===(initial==='dual-relation'?'徒弟':'同窗'))
  if(tag){
    mapDetails(tag)
    $('.chosen [data-act=edit-rel]',modal)?.click()
  }
}
