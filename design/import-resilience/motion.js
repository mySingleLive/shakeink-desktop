// Local timeline. Counts advance only while this step is visible and playing.
const phases=['准备导入','正在导入','准备重新导入','正在重新导入','导入完成']
const phaseMs=[2300,5500,3000,4200,2900]
let frame
function beginMotion(phase=0){
 const batch=batchSteps.includes(S.n)
 const items=batch?rows().filter(r=>r.status!=='skip'):[]
 const total=batch?items.length:S.n===5?capacity():Math.max(chapterCount(),1)
 const retry=S.mode==='motion'&&S.n===8?Math.min(2,total):phase===2?total-Math.floor(total*.67):0
 S.motion={phase,time:0,total,retry,items,unit:batch?'项':'章',loop:S.mode==='motion'&&S.n===8}
}
function motionDone(){
 const {phase,time,total,retry}=S.motion
 const start=phase>=2?total-retry:0
 if(phase===4)return total
 if(phase%2===0)return start
 const end=phase===1?total-retry:total
 return start+Math.floor((end-start)*time/phaseMs[phase])
}
function motionFrame(){
 cancelAnimationFrame(frame)
 let last=performance.now()
 function update(now){
  const m=S.motion
  if(!m)return
  const elapsed=Math.max(0,Math.min(now-last,200))
  last=now
  if(!S.paused&&!sheet.open&&!document.hidden){
   m.time+=elapsed
   if(m.time>=phaseMs[m.phase]){
    if(!m.loop&&((m.phase===1&&!m.retry)||m.phase===3)){
     act('processed')
     return
    }
    m.phase=(m.phase+1)%phases.length
    m.time=0
    render()
   }else paintMotion()
  }
  frame=requestAnimationFrame(update)
 }
 frame=requestAnimationFrame(update)
}
function paintMotion(){
 const root=$('.timeline')
 if(!root)return
 const {phase,time,total,retry,items,unit}=S.motion
 const done=motionDone(),seconds=Math.ceil((phaseMs[phase]-time)/1000)
 const key=[phase,done,phase===2?seconds:0].join('-')
 if(root.dataset.tick===key)return
 root.dataset.tick=key
 const wait=phase===2
 const pending=Math.max(0,total-done)
 const text=phase===0?'核对导入范围':phase===1?'正在处理':wait?seconds+' 秒后自动重试':phase===3?'正在重新处理':'全部处理完毕'
 const id=S.n===5?availableChapters()[done]:[...S.chapters][done]
 const name=items[done]?.name||(S.single?'未分章正文':id!=null?chapterName(id):'')
 $('#motionCount').textContent=done
 $('#motionBar').style.width=(total?done/total*100:0)+'%'
 $('#meter').setAttribute('aria-valuenow',done)
 $('#motionInfo').textContent=phase===0?'已选 '+total+' '+unit:phase===4?'已全部完成':phase>=2?'重试剩余 '+pending+' '+unit:'剩余 '+pending+' '+unit
 $('#motionTask').textContent=text
 $('#motionName').textContent=phase===4?'已保留全部结果':wait?(items.length?items.slice(-retry).map(r=>r.name).join('、'):'保留已完成的 '+done+' 章'):phase===0?steps[S.n]+' · '+total+' '+unit:name
 if(wait)$('#countdown').textContent=seconds
}
function motionPanel(){
 const {phase,total,retry,unit,loop}=S.motion
 const done=phase===4,wait=phase===2,again=wait||phase===3
 const label=phases[phase]
 const color=done?'ok':again?'warn':'accent'
 const object=batchSteps.includes(S.n)?catalogs[S.n][0]:plots[S.n]?.[1]||steps[S.n]
 const note=phase===0?'正在核对所选内容并安排导入顺序。':phase===1?(batchSteps.includes(S.n)?'依次写入'+object+'资料，完成的内容将保留。':object+'，完成的内容将保留。'):done?'本次重试已完成，所有结果均已保留。':wait?retry+' '+unit+'响应超时，即将自动重试。已完成部分会保留。':'仅处理上次未完成的 '+retry+' '+unit+'，已完成部分会保留。'
 const buttons=loop?`<div class="phaseOptions" aria-label="动效演示">${phases.slice(0,4).map((t,k)=>btn(t,'phase:'+k,'ghost '+(k===phase?'current':''),['Clock3','Play','Timer','RefreshCw'][k],'',false,'aria-pressed="'+(k===phase)+'"')).join('')}${icon('RotateCcw','phase:0','从头播放')}</div>`:''
 const glyph=wait?'<b id="countdown">3</b>':i(['Files','BookOpenText','','RefreshCw','CheckCheck'][phase])
 const art=`<div class="motionArt ${color}" aria-hidden="true">
 <div class="motionWing leftWing"><i></i><i></i><i></i></div>
 <div class="motionCore"><svg viewBox="0 0 100 100" class="orbit"><circle cx="50" cy="50" r="46" pathLength="100"/></svg>${glyph}</div>
 <div class="motionWing"><i></i><i></i><i></i></div></div>`
 const controls=(done?'':btn(S.paused?'继续导入':'暂停','pause','',S.paused?'Play':'Pause'))+(done?primary('查看结果','processed'):primary('跳过剩余并继续','skip'))
 return [`<div style="--elapsed:${-S.motion.time}ms" class="timeline phase${phase} ${S.paused?'frozen':''}">${buttons}
 <section class="motionMain">${art}<h2 role="status">${S.paused?'导入已暂停':label}</h2><p>${note}</p></section>
 <div class="motionProgress">
 <div class="metrics"><div class="total">已完成 <strong id="motionCount"></strong><span>/ ${total} ${unit}</span></div><span class="med sub" id="motionInfo"></span></div>
 <div class="track" id="meter" role="progressbar" aria-label="本步进度" aria-valuemax="${total}"><span class="${color}" id="motionBar"></span></div>
 <div class="row taskLine"><span class="row ${color}">${i(['CircleDashed','LoaderCircle','Timer','RefreshCw','CircleCheck'][phase])}<span id="motionTask"></span></span><span class="clip right" id="motionName"></span></div></div>
 ${loop?'<small class="dim">循环演示 · 可点击上方任一状态重新播放</small>':''}</div>`,controls,tag(S.paused?'暂停中':done?'已完成':again?'第 1 / 3 次重试':phase?'导入中':'准备中',color),standardLeft(),steps[S.n],false]
}
