// Review-only fields. Mirror entries in the two character tabs share one view
// of a record. The imported Markdown and the character schema stay untouched.
const relationViews=new WeakMap(),editedSources=new WeakSet()
function relationView(entry){
  if(!relationViews.has(entry)){
    const raw=entry[1]||''
    const prefix=raw.match(/^\s*\*\*([^*\n]{1,6})\*\*(?:[。·：，]\s*|[ \t]+|$)/)
    const label=prefix?.[1].trim()||''
    relationViews.set(entry,{label,body:label?raw.slice(prefix[0].length):raw})
  }
  return relationViews.get(entry)
}
function reverseEntry(item,id){
  const mirror=[id,item[1]]
  relationViews.set(mirror,relationView(item))
  return mirror
}
const relationText=entry=>relationView(entry).body
// Pair records by their shared view objects, including after switching character tabs.
// Explicit pairs take priority over the same-name convention for imports.
const mutualLinks=new WeakMap()
function unpair(entry){
  const view=relationView(entry),partner=mutualLinks.get(view)
  if(partner)mutualLinks.delete(partner)
  mutualLinks.delete(view)
}
function pairRecords(a,b){
  unpair(a);unpair(b)
  const x=relationView(a),y=relationView(b)
  mutualLinks.set(x,y)
  mutualLinks.set(y,x)
}
// Pairing identifies which records are edited together. Equal names only affect display.
function tagRows({out,in:incoming},outName,inName){
  if(out.length&&incoming.length&&outName!==inName){
    return [{out,in:[],label:outName},{out:[],in:incoming,label:inName}]
  }
  return [{out,in:incoming,label:outName||inName}]
}
function relationSets(g){
  const sets=g.out.map(entry=>({out:[entry],in:[]}))
  const pending=[]
  for(const entry of g.in){
    const partner=mutualLinks.get(relationView(entry))
    const set=partner&&sets.find(s=>relationView(s.out[0])===partner)
    if(set)set.in.push(entry)
    else pending.push(entry)
  }
  // For independent records with no explicit counterpart, retain same-name matching.
  for(const entry of pending){
    const {label}=relationView(entry)
    const match=label&&sets.find(s=>s.out.length&&!s.in.length&&relationView(s.out[0]).label===label)
    if(match)match.in.push(entry)
    else sets.push({out:[],in:[entry]})
  }
  const counts={forward:0,back:0}
  const label=entries=>entries.length?relationView(entries[0]).label:''
  for(const set of sets){
    set.rows=tagRows(set,label(set.out),label(set.in))
    for(const row of set.rows){
      if(row.label)continue
      const dir=which(row)
      if(dir==='both')row.label='双向关系'
      else{
        const index=++counts[dir]
        row.label=direction(row)+(index>1?' '+index:'')
      }
    }
  }
  return sets
}
// Shared by the graph, the list, the detail dialog and the edit preview.
function relationTag(row,attrs='',onGraph=false){
  const tag=attrs?'button':'span'
  return `<${tag} class="relationTag ${onGraph?'edge':'chip'} ${which(row)}" ${attrs}><span>${esc(row.label)}</span><i class="pointer">${ico(arrow(row))}</i></${tag}>`
}
function relationTags(rows,action){
  const tags=rows.map(row=>relationTag(row,action?.(row))).join('')
  return rows.length>1?`<span class="relationPair">${tags}</span>`:tags
}
function relationRoute(g,relation,action){
  const names=[name(),g.name].map(n=>`<span class="endpoint" title="${esc(n)}">${esc(n)}</span>`)
  return `<div class="relationRoute">${names[0]}${relationTags(relation.rows||[relation],action)}${names[1]}</div>`
}
function entryLabel(relation,entry){
  return relation.rows.find(row=>row.out.includes(entry)||row.in.includes(entry)).label
}
function recordAuthor(relation,entry,author){
  const side=relation.in.includes(entry)?'back':'forward'
  const role=relation.rows.length>1?`<span class="recordRole ${side}">${esc(entryLabel(relation,entry))}</span>`:''
  return `<span class="rowAuthor">${esc(author)}的记录${role}</span>`
}
function addRelationButton(g){
  if(ro)return ''
  const available=state.out.length<50||(typeof g.id==='number'&&profile(g.id).out.length<50)
  return btn('add-to','plus','添加关系','link',available?'为'+g.name+'添加关系':'已达关系数量上限',available?'':'disabled')
}
function relationActions(author,label){
  if(ro)return ''
  const subject=author+'的「'+label+'」'
  return `<div class="inline rowActions">
    ${btn('edit-rel','pencil','编辑','light','编辑'+subject)}
    ${btn('remove-rel','trash-2','','icon danger','删除'+subject)}
  </div>`
}
function relationEditor(g,relation){
  const paired=which(relation)==='both'
  const entries=[...relation.out,...relation.in]
  const editTag=ro?null:row=>`data-act="edit-rel" data-record="${itemKey(row.out[0]||row.in[0])}" title="编辑${esc(row.label)}" aria-label="编辑${esc(rowCaption(g,row))}的「${esc(row.label)}」"`
  const route=relationRoute(g,relation,editTag)
  const content=entries.map(item=>{
    const reverse=relation.in.includes(item),author=reverse?g.name:name(),fields=relationView(item),key=itemKey(item)
    const label=entryLabel(relation,item),editTitle=`编辑${author}的「${label}」`
    return `<div data-record="${key}" class="record${reverse?' other':''}">
      <div class="row recordHead">${paired?recordAuthor(relation,item,author):route}${relationActions(author,label)}</div>
      ${md(fields,'body',esc(editTitle)+'介绍',500,'写下这段关系的由来与变化…',key,ro||reverse)}
    </div>`
  }).join('')
  return `<section class="relationSection${paired?' paired':''}">${paired?route:''}${content}</section>`
}
function person(g){
  const j=targets.indexOf(g),linked=typeof g.id==='number'
  return `<article class="person sheet" data-n="${j}" id="p${j}">
  <div class="personhead row">${avatar(g.id,g.name,linked)}<div class="flex"><div class="inline wrap"><h3>${esc(g.name)}</h3>${linked?'':'<span class="num">未建档</span>'}</div>
  <div class="small tiny">${direction(g)} · ${g.relations.length} 段关系</div></div>
  <div class="inline personActions">
  ${addRelationButton(g)}
  ${linked?btn('open-person','square-arrow-out-up-right','','icon','打开'+g.name+'的角色资料'):''}
  ${btn('locate','network','','icon','在关系图谱中定位')}</div></div>
  ${g.relations.map(r=>relationEditor(g,r)).join('')}
  </article>`
}
const relationDialog=document.getElementById('relationDialog')
let relationDraft=null
function updateRelationOwner(entry,reverse,operation){
  if(operation==='remove')unpair(entry)
  if(!reverse){
    if(operation==='add')state.out.push(entry)
    if(operation==='remove'&&state.out.includes(entry))state.out.splice(state.out.indexOf(entry),1)
    warnings.delete(itemKey(entry))
    dirty=true
    return
  }
  // Incoming rows point to a record owned by the other character.
  const source=profile(entry[0])
  const original=source.out.find(e=>relationView(e)===relationView(entry))
  if(operation==='add'){
    source.out.push(reverseEntry(entry,frame.current))
    state.incoming.push(entry)
  }
  if(operation==='remove'){
    if(original)source.out.splice(source.out.indexOf(original),1)
    if(state.incoming.includes(entry))state.incoming.splice(state.incoming.indexOf(entry),1)
  }
  editedSources.add(source)
  const cached=frame.profileCache.get(entry[0])
  if(cached){
    cached.dirty=true
    if(original)cached.warns.delete(itemKey(original))
  }
}
function focusListRelation(id,entry){
  const current=groups().find(g=>g.id===id)
  active=current?id:null
  if(current){
    if(scope!=='all'&&which(current)!==scope)scope='all'
    if(query&&!matchesRelation(current,query.trim().toLowerCase()))query=''
  }
  view='list'
  render()
  const record=entry&&$(`.record[data-record="${itemKey(entry)}"]`)
  if(!record){
    $('#search')?.focus({preventScroll:true})
    return
  }
  record.scrollIntoView({block:'nearest'})
  record.classList.add('located')
  setTimeout(()=>record.classList.remove('located'),1400)
  $('.rowActions [data-act=edit-rel]',record)?.focus({preventScroll:true})
}
function nextRelation(group,entry){
  const entries=group.rows.flatMap(r=>[...r.out,...r.in])
  const row=group.relations.find(r=>r.out.includes(entry)||r.in.includes(entry))
  const partner=row&&[...row.out,...row.in].find(e=>e!==entry)
  const index=entries.indexOf(entry)
  return partner||entries[index+1]||entries[index-1]
}
function confirmRelationRemoval(group,entry,done){
  if(ro||!entry)return
  const reverse=group.in.includes(entry)
  const label=group.rows.find(r=>r.out.includes(entry)||r.in.includes(entry)).label
  const row={label,out:reverse?[]:[entry],in:reverse?[entry]:[]}
  const author=reverse?group.name:name()
  const count=group.out.length+group.in.length
  const note=count>1?'两人之间的其他记录会保留。':'这是两人之间的最后一条关系。删除后图谱将移除这条连线，双方的角色资料会保留。'
  const draft=relationDraft={done}
  draft.remove=()=>{
    updateRelationOwner(entry,reverse,'remove')
    draft.saved=null
    relationDialog.close()
    if(done)status(false)
    else{
      focusListRelation(group.id,nextRelation(group,entry))
      notify('已删除'+author+'的「'+label+'」记录 · 仅预览')
    }
  }
  relationDialog.classList.add('removeDialog')
  relationDialog.innerHTML=`<header class="bar"><h2 class="sectionTitle" id="relTitle">删除关系</h2>${btn('close-rel','x','','icon','关闭')}</header>
    <div class="relScroll">
      ${relationRoute(group,row)}
      <p>确定删除${esc(author)}的「${esc(label)}」记录和介绍吗？</p>
      <small>${note}</small>
    </div>
    <footer class="bar"><div class="inline">${btn('close-rel','','取消','outline')}${btn('confirm-remove','trash-2','删除记录','warn')}</div></footer>`
  iconize()
  relationDialog.showModal()
  $('footer [data-act=close-rel]',relationDialog).focus()
}
const directionChoices=[['forward','arrow-right','本方发出'],['back','arrow-left','对方发出'],['both','arrow-left-right','双向关系']]
function directionPicker(){
  return `<fieldset id="relationDirection"><legend>关系方向</legend><div class="directionChoices">
    ${directionChoices.map(([dir,icon,caption])=>`<label class="${dir}">
      <input type="radio" name="relationDirection" value="${dir}"><span>${ico(icon)}${caption}</span>
    </label>`).join('')}
  </div></fieldset>`
}
function editRelationship(group,recordKey,done){
  if(ro)return
  const item=recordKey?[...group.out,...group.in].find(r=>itemKey(r)===recordKey):null
  if(recordKey&&!item)return
  const wasReverse=!!item&&group.in.includes(item)
  const originalDir=wasReverse?'back':'forward'
  const originalRow=item&&group.relations.find(r=>r.out.includes(item)||r.in.includes(item))
  const partner=originalRow&&(wasReverse?originalRow.out[0]:originalRow.in[0])
  let choice=partner?'both':originalDir
  const fields=item?relationView(item):{label:'',body:''}
  const draft=relationDraft={...fields,done}
  const title=item?'编辑关系':'添加关系'
  const target=group?.name||''
  const choosePerson=!group||(!done&&item&&!wasReverse&&!partner)
  const other=choosePerson?`<div class="relInputs"><label>关系对象<input id="other" class="input" maxlength="100" list="people" placeholder="选择角色或输入姓名" value="${esc(target)}"></label>
    <datalist id="people">${state.people.filter((n,i)=>i!==frame.current).map(n=>`<option value="${esc(n)}"></option>`).join('')}</datalist></div>`:''
  const editor=md(draft,'body','关系介绍',500,'写下这段关系的由来与变化…','draftRelation')
  relationDialog.innerHTML=`<header class="bar"><h2 class="sectionTitle" id="relTitle">${title}</h2>${btn('close-rel','x','','icon','关闭')}</header>
    <div class="relScroll">
      <div class="relPreview"></div>
      ${other}<div class="relInputs relSettings">${directionPicker()}<label><span>关系名称</span><input class="input" id="relationName" maxlength="6" placeholder="选填，最多 6 字" value="${esc(draft.label)}"></label>
        <label hidden><span></span><input class="input" id="peerRelationName" maxlength="6" placeholder="选填，最多 6 字"></label></div>
      <div class="relMain"><div class="relBodyTitle">关系介绍</div>${editor}</div>
      <div class="relPeer" hidden></div>
    </div>
    <footer class="bar"><small class="relOwner" aria-live="polite"></small><div class="inline">${btn('close-rel','','取消','outline')}${btn('save-rel','check',item?'保存修改':'添加关系','fill')}</div></footer>`
  const label=$('#relationName'),person=$('#other')
  const targetId=()=>{
    const n=person?.value.trim()??target
    if(group&&n===target)return group.id
    const id=state.people.indexOf(n)
    return n&&id>=0&&id!==frame.current?id:n
  }
  const options=$$('#relationDirection input',relationDialog)
  const note=$('.relOwner',relationDialog)
  const submit=$('[data-act=save-rel]',relationDialog)
  const main=$('.relMain',relationDialog),peer=$('.relPeer',relationDialog)
  const peerDrafts=new Map()
  const peerLabel=$('#peerRelationName',relationDialog)
  const settings=$('.relSettings',relationDialog)
  let peerId,opposite,peerEdited=false
  // Keep field order aligned with the preview, even when editing the return arrow.
  if(wasReverse){
    label.parentElement.before(peerLabel.parentElement)
    main.before(peer)
  }
  function loadPeer(id,entry){
    if(peerId===id)return
    if(peerId!==undefined)peerDrafts.set(peerId,{entry:opposite,label:peerLabel.value,body:draft.peerBody,edited:peerEdited})
    const old=$('.md',peer)
    if(old)edits.delete(old.id)
    peerId=id
    const cached=peerDrafts.get(id)
    peerEdited=cached?.edited||false
    opposite=cached?cached.entry:entry
    const prior=opposite&&relationView(opposite)
    peerLabel.value=cached?.label??prior?.label??draft.label
    peerLabel.setCustomValidity('')
    draft.peerBody=cached?.body??prior?.body??''
    peer.innerHTML='<div class="relBodyTitle"></div>'+md(draft,'peerBody','另一方的关系介绍',500,'可补充另一方的视角…','draftPeer')
  }
  function selection(){
    const both=choice==='both',back=choice==='back'
    const usePeer=!both&&choice!==originalDir&&Boolean(partner||peerEdited&&peerId===targetId()&&!opposite)
    return {both,back,usePeer}
  }
  function preview(){
    draft.label=label.value.trim()
    const id=targetId(),linked=typeof id==='number',otherName=targetName(id)||'关系对象'
    // Only look up a counterpart when first entering a pair. Editing a name must
    // never switch to another record or replace the writer's introduction.
    const existing=!partner&&peerId!==id?groups().find(g=>g.id===id):null
    const match=draft.label&&existing?.relations.find(r=>which(r)===(wasReverse?'forward':'back')&&r.rows[0].label===draft.label)
    const candidate=peerId===id?opposite:partner||(match&&(wasReverse?match.out[0]:match.in[0]))
    const outSpace=state.out.length<50||Boolean(item&&!wasReverse||partner)
    const inSpace=linked&&(wasReverse||!!partner||profile(id).out.length<50)
    const available={forward:outSpace,back:inSpace,both:linked&&((outSpace&&inSpace)||!!candidate&&(wasReverse?inSpace:outSpace))}
    if(!available[choice])choice=outSpace?'forward':inSpace?'back':'forward'
    for(const option of options){
      const dir=option.value
      option.checked=choice===dir
      option.disabled=!available[dir]
      option.parentElement.title=!linked&&dir!=='forward'?'请选择已建档角色':!available[dir]?'记录人已写满 50 条关系':''
    }
    submit.disabled=!available[choice]
    const {both,back,usePeer}=selection()
    const owner=back?otherName:name()
    const currentName=wasReverse?otherName:name(),peerName=wasReverse?name():otherName
    if(both||usePeer)loadPeer(id,candidate)
    draft.peerLabel=peerLabel.value.trim()
    settings.classList.toggle('dual',both)
    function bindSide(input,section,author,dir,hidden){
      input.parentElement.hidden=section.hidden=hidden
      if(hidden)return
      const caption=$('span',input.parentElement)
      caption.className=both?dir:''
      caption.textContent=both?author+'的关系名称':'关系名称'
      caption.title=caption.textContent
      const heading=$('.relBodyTitle',section)
      heading.textContent=both?author+'的关系介绍':'关系介绍'
      heading.title=heading.textContent
      $('.rich',section).setAttribute('aria-label',heading.textContent)
      $('.source',section).setAttribute('aria-label',heading.textContent+'源码')
    }
    bindSide(label,main,currentName,originalDir,usePeer)
    bindSide(peerLabel,peer,peerName,wasReverse?'forward':'back',!both&&!usePeer)
    const forwardName=wasReverse?draft.peerLabel:draft.label
    const reverseName=wasReverse?draft.label:draft.peerLabel
    const singleName=usePeer?draft.peerLabel:draft.label
    const rows=tagRows({out:back?[]:[true],in:choice==='forward'?[]:[true]},both?forwardName:singleName,both?reverseName:singleName)
    for(const row of rows)if(!row.label)row.label=which(row)==='both'?'双向关系':direction(row)
    if(submit.disabled)note.textContent=linked?'双方都已写满 50 条关系':'本方已写满 50 条，请选择已建档角色'
    else if(!linked)note.textContent=id?'未建档，仅可由本方发出':'选择已建档角色后可切换方向'
    else if(both)note.textContent=rows.length===1?'同名合并显示，介绍分别保存':'名称不同，按方向分两行显示'
    else if(partner)note.textContent='保存后只保留'+owner+'的记录'
    else if(item&&back!==wasReverse)note.textContent='保存后改由'+owner+'记录'
    else note.textContent=item?'正在编辑'+owner+'的记录':''
    $('.relPreview',relationDialog).innerHTML=`<div>${avatar()}<b>${esc(name())}</b></div>
      <div class="previewLine">${relationTags(rows)}</div>
      <div>${avatar(id,otherName)}<b>${esc(otherName)}</b></div>`
    iconize()
    for(const t of $$('.source:not([hidden])',relationDialog))if(t.offsetWidth)fit(t)
  }
  relationDialog.oninput=e=>{
    if(e.target===peerLabel||peer.contains(e.target))peerEdited=true
    if(e.target.name==='relationDirection'){
      choice=e.target.value
      preview()
    }else if(e.target.matches('#other,#relationName,#peerRelationName')){
      e.target.setCustomValidity('')
      preview()
    }
  }
  function write(entry,id,reverse,recordLabel,body,move=false){
    const data=entry&&relationView(entry)
    if(data&&!move&&entry[0]===id&&data.label===recordLabel&&data.body===body)return entry
    if(move)updateRelationOwner(entry,!reverse,'remove')
    const record=entry||[id,'']
    record[0]=id
    Object.assign(relationView(record),{label:recordLabel,body})
    updateRelationOwner(record,reverse,!entry||move?'add':'edit')
    return record
  }
  draft.save=()=>{
    if(submit.disabled)return
    const invalid=(input,message)=>{input.setCustomValidity(message);input.reportValidity()}
    const id=targetId()
    if(person&&!person.value.trim())return invalid(person,'请填写关系对象')
    if(person&&person.value.trim()===name())return invalid(person,'请选择其他人物')
    for(const input of [label,peerLabel]){
      if(!input.parentElement.hidden&&input.value.includes('*'))return invalid(input,'关系名称中请勿使用星号')
    }
    const overflow=$('.relScroll>div:not([hidden]) .md.invalid',relationDialog)
    if(overflow){overflow.scrollIntoView({block:'nearest'});return}
    const {both,back,usePeer}=selection()
    const remove=partner&&!both?(usePeer?item:partner):null
    const commit=()=>{
      if(remove)updateRelationOwner(remove,!back,'remove')
      const move=!!item&&!partner&&!both&&back!==wasReverse
      const entry=write(usePeer&&partner?partner:item,id,both?wasReverse:back,
        usePeer?draft.peerLabel:draft.label,usePeer?draft.peerBody:draft.body,move)
      if(both){
        const otherEntry=write(opposite,id,!wasReverse,draft.peerLabel,draft.peerBody)
        pairRecords(entry,otherEntry)
      }
      draft.saved=entry
      relationDialog.close()
      if(done)status(false)
      else{
        focusListRelation(id,entry)
        if(both)notify('已更新双方的记录 · 仅预览')
        else if(back||wasReverse)notify('已更新'+(back?targetName(id):name())+'的记录 · 仅预览')
      }
    }
    if(remove){
      const removed=back?name():targetName(id),kept=back?targetName(id):name()
      pop('改为单向关系',`<p>保留${esc(kept)}的记录，移除${esc(removed)}的「${esc(relationView(remove).label||'未命名关系')}」记录和介绍？</p><div class="rich new">${markdown((usePeer?draft.body:draft.peerBody)||relationText(remove))}</div>`,'改为单向',commit,true)
    }else commit()
  }
  preview()
  relationDialog.showModal()
  $('.relScroll',relationDialog).scrollTop=0
  size();diagrams()
  ;(target?label:person).focus({preventScroll:true})
}
relationDialog.addEventListener('close',()=>{
  const draft=relationDraft
  for(const editor of $$('.md',relationDialog))edits.delete(editor.id)
  relationDraft=null
  relationDialog.oninput=null
  relationDialog.replaceChildren()
  relationDialog.classList.remove('removeDialog')
  draft?.done?.(draft.saved)
})
function matchesRelation(g,q){
  const words=[g.name,...g.rows.map(r=>r.label),...[...g.out,...g.in].map(relationText)]
  return words.some(word=>word.toLowerCase().includes(q))
}
