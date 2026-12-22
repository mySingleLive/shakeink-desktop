// Deterministic, offline storyboard. All views read the same per-item states.
// Each batch returns as a unit. Only the affected items re-enter the retry queue.
const parallelSteps=[10,12,14,16]
const parallelModes=['parallel','parallelScene','parallelItem','parallelWorld']
const checkpoints=[['准备',0],['并发导入',2400],['部分失败',6600],['自动重试',10500],['重试结果',25000]]
const jobStates={
 queued:['待导入','CircleDashed','dim'],preparing:['准备中','Clock3','accent'],
 working:['导入中','LoaderCircle','accent'],waiting:['待重试','Timer','warn'],
 resending:['重试中','RefreshCw','warn'],hold:['已暂停','Pause','dim'],...stateText
}
const pendingState=state=>['queued','preparing','working','waiting','resending'].includes(state)
const jobNumber=k=>String(k+1).padStart(2,'0')
const retryReason=n=>({10:'角色关系缺少原文依据',12:'上级地点引用无效',14:'物品描述不完整',16:'设定归属无法确认'})[n]
const retryItem=(r)=>r.status==='waiting'||r.status==='resending'
const jobLabel=r=>jobStates[S.paused&&pendingState(r.status)&&r.status!=='queued'?'hold':r.status][0]
const waitSeconds=job=>Math.max(1,Math.ceil((job.until-S.parallel.time)/1000))
function taskHint(r){
 if(r.status==='skip')return '本项已跳过，结果中不包含此项。'
 const job=S.parallel.groups[r.group]
 const prefix=job?'批次 '+jobNumber(job.id)+' · ':''
 if(r.status==='fail')return prefix+r.problem+'，已自动重试 3 次。'
 if(r.status==='waiting')return prefix+r.problem+'，等待第 '+(job.attempt+1)+' 次自动重试。'
 if(r.status==='resending')return prefix+(job.manual?'手动重试':'第 '+job.attempt+' 次自动重试')+'，只处理未完成项。'
 if(r.status==='ok'&&r.problem)return prefix+'重试成功。'
 return prefix+jobLabel(r)
}
function jobStatus(r){
 const paused=S.paused&&pendingState(r.status)&&r.status!=='queued'
 const [label,iconName,color]=jobStates[paused?'hold':r.status]
 const success=r.status==='ok'&&r.problem
 return `<span class="state ${color} jobState ${paused?'hold':r.status}">${i(iconName)}${success?'重试成功':label}</span>`
}
function setJobState(job,state,until=0){
 job.state=state
 job.until=until
 for(const r of job.pending)r.status=state
}
function startParallel(){
 const items=rows().filter(r=>r.status!=='skip')
 // Distribute long scene lists across lanes while keeping their display order stable.
 const size=Math.ceil(items.length/6)||1
 const batches=Array.from({length:Math.ceil(items.length/size)},()=>[])
 items.forEach((r,j)=>batches[S.n===12?j%batches.length:Math.floor(j/size)].push(r))
 const groups=[]
 for(const [id,part] of batches.entries()){
  for(const r of part)Object.assign(r,{group:id,status:'queued',problem:'',flag:false})
  const candidates=part.filter(r=>S.n!==16||family(r.id).length===1)
  const fault=id===0&&S.n!==12?candidates.at(-1):id<2?candidates[0]:null
  groups.push({id,part,pending:part,state:'queued',attempt:0,fault})
 }
 const lanes=groups.slice(0,3)
 for(const job of lanes)setJobState(job,'preparing',1500)
 S.parallel={groups,lanes,time:0,done:!lanes.length,collapsed:false,focus:null}
}
function finishJob(job){
 for(const r of job.pending)r.status='ok'
 job.pending=[]
 job.state='ok'
 const next=S.parallel.groups.find(g=>g.state==='queued')
 if(next){
  const slot=S.parallel.lanes.indexOf(job)
  S.parallel.lanes[slot]=next
  setJobState(next,'preparing',job.until+500)
 }
}
function settleJob(job){
 const now=job.until
 switch(job.state){
 case 'preparing':
  setJobState(job,'working',now+([3800,4800,2900][job.id]??3800))
  break
 case 'working':
  if(!job.fault){finishJob(job);break}
  for(const r of job.part)if(r!==job.fault)r.status='ok'
  job.fault.problem=job.id===0?'模型响应超时':retryReason(S.n)
  job.pending=[job.fault]
  setJobState(job,'waiting',now+(job.id===0?3000:4000))
  break
 case 'waiting':
  job.attempt++
  setJobState(job,'resending',now+(job.id===0?4000:2800))
  break
 case 'resending':
  if(job.manual||job.id===0)finishJob(job)
  else if(job.attempt<3)setJobState(job,'waiting',now+2800)
  else setJobState(job,'fail')
  break
 }
}
// At a checkpoint, play the same transitions in timestamp order, including lane handoffs.
function advanceParallel(time){
 const p=S.parallel
 let changed=false
 while(true){
  const job=p.lanes.filter(g=>g.until&&g.until<=time&&pendingState(g.state)).sort((a,b)=>a.until-b.until)[0]
  if(!job)break
  settleJob(job)
  changed=true
 }
 p.time=time
 p.done=!p.lanes.some(g=>pendingState(g.state))
 return changed
}
function runParallel(){
 clearTimeout(timer)
 const p=S.parallel
 let last=performance.now()
 function step(){
  if(S.parallel!==p||p.done)return
  const now=performance.now()
  const elapsed=Math.min(now-last,350)
  last=now
  if(!S.paused&&!sheet.open&&!document.hidden){
   if(advanceParallel(p.time+elapsed))refreshParallel()
   else for(const el of $$('[data-seconds]')){
    const value=String(waitSeconds(p.groups[Number(el.dataset.seconds)]))
    if(el.textContent!==value)el.textContent=value
   }
  }
  if(!p.done)timer=setTimeout(step,100)
 }
 step()
}
function jumpParallel(index){
 const p=S.parallel
 for(const job of p.groups)for(const r of job.part)r.status='queued'
 startParallel()
 S.paused=false
 S.filter='all';S.page=1;S.q=''
 if(S.beforeSearch){S.closed=S.beforeSearch;delete S.beforeSearch}
 advanceParallel(checkpoints[index][1])
 render()
 runParallel()
}
function parallelReview(){
 const bar=$('#batchBar')
 bar.hidden=!S.parallel
 if(!S.parallel){bar.innerHTML='';return}
 bar.innerHTML=`<div class="batchSwitch" aria-label="并发演示类别">${parallelSteps.map((n,j)=>btn(catalogs[n][0],'preset:'+parallelModes[j],S.n===n?'on':'',catalogs[n][1],'',false,'aria-pressed="'+(S.n===n)+'"')).join('')}</div>
 <div class="jumpControls" aria-label="演示节点">${checkpoints.map(([label],k)=>btn(label,'checkpoint:'+k)).join('')}${icon('RotateCcw','replay','重播本步')}</div>`
 markCheckpoint()
}
function markCheckpoint(){
 const p=S.parallel
 const index=p.done?4:p.time<1500?0:p.time<5300?1:p.time<8300?2:3
 $$('.jumpControls [data-a^="checkpoint:"]').forEach((el,k)=>{
  el.classList.toggle('on',k===index)
  el.setAttribute('aria-pressed',String(k===index))
 })
}
const stateGroups=[
 ['全部','all'],['导入中','active'],['待重试','waiting'],['重试中','resending'],['失败','fail'],['已导入','ok'],['已跳过','skip'],['待导入','queued']
]
function jobMatches(r,k){
 if(k==='all')return true
 if(k==='active')return r.status==='preparing'||r.status==='working'
 return r.status===k
}
function jobStats(){
 const items=rows()
 return Object.fromEntries(stateGroups.map(([,key])=>[key,items.filter(r=>jobMatches(r,key)).length]))
}
function jobHeader(c){
 if(S.paused)return tag('已暂停')
 if(S.parallel.done)return c.fail?tag('部分失败','bad'):tag('已处理','ok')
 if(c.resending)return tag(S.parallel.lanes.some(g=>g.manual)?'手动重试中':'自动重试中','warn')
 if(c.waiting)return tag('部分失败','bad')
 return S.parallel.time<1500?tag('准备导入','accent'):tag('并发导入中','accent')
}
function jobButtons(c){
 if(S.parallel.done)return c.fail?btn('重试失败项','retry:all','','RotateCcw')+primary('跳过失败项并继续','skip'):primary('继续','next')
 return btn(S.paused?'继续导入':'暂停','pause','',S.paused?'Play':'Pause')+primary('跳过剩余并继续','skip')
}
function jobProgress(c){
 const pairs=[['已导入',c.ok,'ok'],['已跳过',c.skip,'dim'],['失败',c.fail,'bad'],['导入中',c.active,'accent',true],['待重试',c.waiting,'warn',true],['重试中',c.resending,'warn',true],['待导入',c.queued,'dim',true]]
 return progress(c.all,pairs)
}
function laneCard(job){
 const state=job.state
 const pending=pendingState(state)
 const [label,ico,color]=jobStates[state]
 const paused=S.paused&&pending
 const names=(job.pending.length?job.pending:job.part).map(r=>r.name)
 const desc=names.slice(0,2).join('、')+(names.length>2?' 等':'')
 const retry=job.manual?'手动重试':'重试 '+job.attempt+'/3'
 const text=paused?'已暂停':state==='waiting'?`<span><b data-seconds="${job.id}">${waitSeconds(job)}</b> 秒后重试</span>`:state==='resending'?retry:label
 const detail=state==='waiting'||state==='fail'?job.fault.problem:desc
 const side=state==='waiting'||state==='fail'?names[0]:state==='skip'?job.fault.name:detail
 const info=state==='waiting'||state==='fail'?detail:state==='resending'?'仅重新处理未完成项':state==='ok'?'本批处理完毕':state==='skip'?'已保留本批成功项':'共 '+job.part.length+' 项'
 const selected=S.parallel.focus===job.id
 return btn(`<span class="between"><span class="batchNumber">批次 ${jobNumber(job.id)}</span><span class="row laneStatus ${paused?'dim':color}">${i(paused?'Pause':ico)}${text}</span></span>
 <strong class="clip">${esc(side)}</strong><small class="clip">${esc(info)}</small>`,'lane:'+job.id,'lane '+state+(paused?' frozen':'')+(selected?' selected':''),'','',false,`title="${esc(names.join('、'))} · 点击筛选本批" aria-pressed="${selected}"`)
}
function laneHeading(c){
 const p=S.parallel
 const active=p.lanes.filter(g=>['preparing','working','resending'].includes(g.state)).length
 const failed=c.waiting+c.resending
 const running=active>1?active+' 批并行':active?'1 批运行中':''
 const automatic=p.lanes.some(g=>g.manual)?'手动重试中':c.resending?'自动重试中':'等待自动重试'
 const recovery=failed?failed+' 项失败，'+automatic:''
 const summary=S.paused?'导入已暂停':p.done?(c.fail?c.fail+' 项重试 3 次后仍失败':'所有批次已处理'):[running,recovery].filter(Boolean).join(' · ')
 return btn(`<span class="row">${i('Layers3')}并发任务</span><span class="med ${p.done&&c.fail?'bad':failed?'warn':'dim'}">${summary}</span>`,'tasks','ghost laneTitle','',p.collapsed?'ChevronDown':'ChevronUp',false,'aria-expanded="'+!p.collapsed+'" aria-controls="lanes"')
}
function parallelPanel(){
 const c=jobStats(),p=S.parallel
 return [`<div class="batchSummary">
 <div id="batchProgress">${jobProgress(c)}</div>
 <div id="laneTitle">${laneHeading(c)}</div>
 <div id="lanes" ${p.collapsed?'hidden':''}>${p.lanes.map(laneCard).join('')}</div></div>
 <div class="tools jobTools"><div class="tabs">${stateGroups.map(([label,k])=>tab(label,k,c[k])).join('')}</div>${search('搜索'+catalogs[S.n][0]+'名称')}</div>
 <div id="focusedBatch"></div>${shell}`,jobButtons(c),jobHeader(c)]
}
function updateJobList(){
 const p=S.parallel
 const focused=p.focus!==null
 $('#focusedBatch').innerHTML=focused?btn('仅看批次 '+jobNumber(p.focus),'unfocus','small','','X'):''
 $('#listing').classList.add('liveList')
 $('.main').classList.toggle('jobPaused',S.paused)
 $('.main').classList.add('jobPanel')
}
function refreshParallel(){
 const p=S.parallel,c=jobStats()
 markCheckpoint()
 const put=(selector,html)=>{
  const el=$(selector)
  if(el.innerHTML!==html)el.innerHTML=html
 }
 const header=$('.head .tag')
 const tagHtml=jobHeader(c)
 if(header.outerHTML!==tagHtml)header.outerHTML=tagHtml
 put('#batchProgress',jobProgress(c))
 put('#laneTitle',laneHeading(c))
 const panel=$('#lanes')
 panel.hidden=p.collapsed
 p.lanes.forEach((job,j)=>{
  const lane=panel.children[j],html=laneCard(job)
  if(!lane){panel.insertAdjacentHTML('beforeend',html);return}
  if(lane.dataset.a!=='lane:'+job.id||!lane.classList.contains(job.state)||lane.classList.contains('selected')!==(p.focus===job.id)||lane.classList.contains('frozen')!==(S.paused&&pendingState(job.state))){
   const focus=document.activeElement===lane
   lane.outerHTML=html
   if(focus)panel.children[j].focus({preventScroll:true})
  }
 })
 $$('.jobTools .tab').forEach(el=>{
  const key=el.dataset.a.split(':')[1]
  el.querySelector('span').textContent=c[key]
  el.classList.toggle('on',key===S.filter)
  el.setAttribute('aria-pressed',String(key===S.filter))
 })
 const footer=$('footer .actions:last-child')
 if(footer.dataset.mode!==(p.done?'done'+c.fail:String(S.paused))){
  footer.innerHTML=jobButtons(c)
  footer.dataset.mode=p.done?'done'+c.fail:String(S.paused)
 }
 updateJobList()
 listing()
}
// Only replace rows whose content changed. Keep the scroll position, keyboard focus,
// running animations and any open row tip when siblings update.
function updateRows(html){
 const table=$('#listing')
 if(!S.parallel){table.innerHTML=html;return}
 const pos=table.scrollTop,template=document.createElement('template')
 template.innerHTML=html
 const focus=document.activeElement?.closest('#listing [data-a]')?.dataset.a
 const old=new Map([...table.children].map(el=>[el.dataset.jobRow||'head',el]))
 let index=0
 for(const node of [...template.content.children]){
  const prev=old.get(node.dataset.jobRow||'head')
  let row=node
  if(prev){
   const desc=prev.getAttribute('aria-describedby')
   if(desc)node.setAttribute('aria-describedby',desc)
   if(prev.isEqualNode(node))row=prev
   else{
    if(prev===tipRow){hideTip();node.removeAttribute('aria-describedby')}
    prev.replaceWith(node)
   }
  }
  if(table.children[index]!==row)table.insertBefore(row,table.children[index]||null)
  index++
 }
 while(table.children.length>index)table.lastElementChild.remove()
 if(tipRow&&!tipRow.isConnected)hideTip()
 if(focus&&document.activeElement===document.body)table.querySelector('[data-a="'+focus+'"]')?.focus({preventScroll:true})
 table.scrollTop=pos
}
function parallelAction(a,v,id){
 const p=S.parallel
 if(!p)return false
 switch(a){
 case 'replay':case 'checkpoint':jumpParallel(a==='replay'?0:id);break
 case 'tasks':p.collapsed=!p.collapsed;refreshParallel();$('#laneTitle button').focus({preventScroll:true});break
 case 'pause':S.paused=!S.paused;refreshParallel();break
 case 'lane':case 'unfocus':
  p.focus=a==='unfocus'||p.focus===id?null:id
  S.page=1;S.filter='all';S.q='';$('#find').value=''
  if(S.n===16)S.closed.clear()
  refreshParallel();$('#listing').scrollTop=0;break
 case 'filter':case 'clear':
  p.focus=null;S.filter=a==='filter'?v:'all';S.page=1
  if(a==='clear'){S.q='';$('#find').value=''}
  if(S.n===16&&S.filter!=='all')S.closed.clear()
  refreshParallel();$('#listing').scrollTop=0;break
 case 'processed':
  for(const r of rows())if(r.status!=='skip'){r.status='ok';r.problem='';r.flag=S.n===12&&r.id<3}
  go(S.n);break
 case 'retry':case 'skipOne':{
  const failed=rows().filter(r=>r.status==='fail'&&(v==='all'||r.id===id))
  if(!failed.length)return true
  if(sheet.open)sheet.close()
  for(const r of failed){
   const job=p.groups[r.group]
   if(a==='skipOne'){r.status=job.state='skip';job.pending=[]}
   else{job.manual=true;setJobState(job,'resending',p.time+2400)}
  }
  S.filter='all';p.focus=null;S.page=1;S.paused=false
  p.done=!p.lanes.some(g=>pendingState(g.state))
  refreshParallel();if(!p.done)runParallel()
  break
 }
 case 'md':{
  const doc=documentParts(id)
  modal(esc(doc.name),'<article class="document">'+doc.html+'</article>',btn('返回清单','dismiss'),true)
  break
 }
 default:return false
 }
 return true
}
