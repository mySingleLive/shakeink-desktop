// Both graph layouts use one canvas, hover layer and detail dialog.
let panX=0,panY=0,drag=null,tipTimer,tipCloseTimer,tipOwner,skipTap=false
function resetCamera(){panX=panY=0;zoom=1;hidePeek()}
function camera(){
  const field=$('.camera')
  if(!field)return
  const box=field.parentElement
  layoutGraph(field.firstElementChild,box.clientWidth,box.clientHeight)
  const x=box.clientWidth*zoom/2+box.clientWidth*.25,y=box.clientHeight*zoom/2+box.clientHeight*.25
  panX=Math.max(-x,Math.min(x,panX));panY=Math.max(-y,Math.min(y,panY))
  field.style.transform=`translate3d(${panX}px,${panY}px,0) scale(${zoom})`
  $('.zoom [data-act=fit]').textContent=Math.round(zoom*100)+'%'
  $('.zoom [data-act=less]').disabled=zoom<=.4
  $('.zoom [data-act=more-zoom]').disabled=zoom>=3
}
function magnify(next,pointer){
  const el=$('.mapWindow')
  if(!el)return
  hidePeek()
  const r=el.getBoundingClientRect(),scale=el.clientWidth/r.width
  const x=pointer?(pointer.clientX-r.left-r.width/2)*scale:0,y=pointer?(pointer.clientY-r.top-r.height/2)*scale:0
  const z=Math.max(.4,Math.min(3,next))
  panX=x+(panX-x)*z/zoom;panY=y+(panY-y)*z/zoom
  zoom=z;camera()
}
// Both graph modes show direction only inside the relation label.
const rowCaption=(g,row)=>row.in.length?(row.out.length?name()+' ↔ '+g.name:g.name+' → '+name()):name()+' → '+g.name
function edgeStack(g,k){
  const many=g.rows.length>5
  let page=0,used=0,index=0
  const buttons=g.relations.map(({rows})=>{
    // Keep two different names for a pair together, even at page boundaries.
    if(many&&used+rows.length>4){page++;used=0}
    used+=rows.length
    return rows.map(row=>{
      const desc=esc(rowCaption(g,row)+'，'+row.label)
      return relationTag(row,`data-act="node" data-n="${k}" data-row="${index++}" data-sheet="${page}" ${page?'hidden':''} aria-label="${desc}"`,true)
    }).join('')
  }).join('')
  const pager=many?`<div class="edgePages" data-page="0">
    ${btn('edge-prev','chevron-left','','','上一页关系')}
    <span aria-live="polite">1 / ${page+1}</span>
    ${btn('edge-next','chevron-right','','','下一页关系')}
  </div>`:''
  return `<div class="edgeStack${g.rows.length>1?' multi':''}" role="group" aria-label="${esc(g.name)}，${g.relations.length} 段关系">${buttons}${pager}</div>`
}
function pageEdges(b){
  const pager=b.parentElement
  showEdgePage(pager,Number(pager.dataset.page)+(b.dataset.act==='edge-next'?1:-1))
}
function showEdgePage(pager,next){
  const rows=$$('.edge',pager.parentElement)
  const count=Number(rows.at(-1).dataset.sheet)+1
  const page=(next+count)%count
  pager.dataset.page=page
  rows.forEach(row=>row.hidden=Number(row.dataset.sheet)!==page)
  $('span',pager).textContent=(page+1)+' / '+count
}
function relationGraph(dense){
  const size=dense?64:pageSize(),pages=Math.ceil(targets.length/size)
  const index=targets.findIndex(g=>g.id===active)
  pg=index<0?Math.min(pg,pages-1):Math.floor(index/size)
  const visible=targets.slice(pg*size,(pg+1)*size)
  const lines=[],pairs=[]
  visible.forEach((g,i)=>{
    const k=pg*size+i,dir=which(g),selected=g.id===active,sel=selected?' selected':''
    const caption=esc(g.name+'，'+direction(g))
    lines.push(`<g class="${dir}${sel}"><line class="hit" data-act="node" data-n="${k}"/>
      <line class="shaft"/></g>`)
    const attrs=`data-act="node" data-n="${k}" aria-pressed="${selected}"`
    pairs.push(`<div class="mapPair ${dir}">
      <button class="${dense?'dotPerson':'node'}${sel}" ${attrs} aria-label="${caption}">${avatar(g.id,g.name)}<b>${esc(g.name)}</b></button>
      ${edgeStack(g,k)}
    </div>`)
  })
  const svg=`<svg class="lines" aria-hidden="true">${lines.join('')}</svg>`
  const self=`<button class="${dense?'star':'node'} central" data-act="self" aria-label="${esc(name())}，当前人物">${avatar()}<b>${esc(name())}</b></button>`
  return graphFrame(`<div class="${dense?'universe':'wheel'}">${svg}${self}${pairs.join('')}</div>`,pages,dense)
}
function ringPositions(count,rx,ry,offset){
  const samples=[]
  let length=0
  for(let degree=0;degree<=360;degree++){
    const angle=(degree-90)*Math.PI/180,cos=Math.cos(angle),sin=Math.sin(angle)
    const r=(Math.abs(cos)**2.7+Math.abs(sin)**2.7)**(-1/2.7)
    const x=rx*r*cos,y=ry*r*sin
    const prev=samples.at(-1)
    if(prev)length+=Math.max(Math.abs(x-prev.x)/6.2,Math.abs(y-prev.y)/5.6)
    samples.push({x,y,length})
  }
  let j=1
  return Array.from({length:count},(_,i)=>{
    const d=length*(i+offset)/count
    while(samples[j].length<d)j++
    const a=samples[j-1],b=samples[j],t=(d-a.length)/(b.length-a.length)
    return {x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t}
  })
}
// Distances use the label font as a unit. Keep the label clear of the portrait.
function locate(a){
  a.length=Math.hypot(a.x,a.y)
  a.ux=a.x/a.length
  a.uy=a.y/a.length
  // A nearly horizontal spoke can put a tall tag beside the name as well as the portrait.
  const halfWidth=Math.max(a.r,a.body.w||0)
  const gap=Math.max(a.length*a.gap,
    Math.min((a.tag.w+halfWidth+.55)/Math.abs(a.ux),(a.tag.h+a.r+.55)/Math.abs(a.uy)))
  a.tag.x=a.x-a.ux*gap
  a.tag.y=a.y-a.uy*gap
  a.body.x=a.x
  a.body.y=a.y+a.side*.98
}
function spread(items,w,h){
  const n=items.length
  const sizes=n<=16?[n]:n<=36?[Math.round(n*.355),n-Math.round(n*.355)]:
    [Math.round(n*.16),Math.round(n*.33),n-Math.round(n*.16)-Math.round(n*.33)]
  const radii=sizes.length===1?[.93]:sizes.length===2?[.55,1]:[.415,.715,1]
  const points=sizes.flatMap((count,i)=>ringPositions(count,(w/2-2.85)*radii[i],(h/2-3.7)*radii[i],[.16,.48,.1][i]))
  const r=n>36?1.25:n>16?1.65:2
  const center={x:0,y:1,w:3.05,h:3.96}
  const nodes=items.map(({nameWidth,labelWidth,labelHeight},i)=>{
    const {x,y}=points[i]
    const body={w:Math.max(r+.23,nameWidth/2+.12),h:r+1.13}
    const tag={w:labelWidth/2,h:labelHeight/2}
    const a={x,y,r,body,tag,side:y<0?-1:1,gap:n>36 ? .235 : n>16 ? .30 : .39,boxes:[body,tag]}
    locate(a)
    return a
  })
  // Resolve collisions by moving each character with its tag, then reproject
  // the tag onto the new spoke. Keep the central character fixed.
  for(let pass=0;pass<75;pass++){
    let worst=0
    for(let i=0;i<n;i++){
      const a=nodes[i]
      for(let j=-1;j<i;j++){
        const b=nodes[j]
        for(const s of a.boxes)for(const t of b?b.boxes:[center]){
          const x=s.x-t.x,y=s.y-t.y
          const ox=s.w+t.w+.38-Math.abs(x),oy=s.h+t.h+.48-Math.abs(y)
          if(ox<=0||oy<=0)continue
          const mx=ox<oy?(x<0?-ox:ox):0,my=ox<oy?0:(y<0?-oy:oy)
          worst=Math.max(worst,Math.min(ox,oy))
          a.x+=mx*(b ? .51 : 1);a.y+=my*(b ? .51 : 1)
          locate(a)
          if(b){
            b.x-=mx*.51;b.y-=my*.51
            locate(b)
          }
        }
      }
      const dx=Math.max(0,Math.abs(a.x)+a.body.w+.32-w/2)
      const dy=Math.max(0,Math.abs(a.y)+r+2.29-h/2)
      worst=Math.max(worst,dx,dy)
      if(dx||dy){
        a.x-=Math.sign(a.x)*dx
        a.y-=Math.sign(a.y)*dy
        locate(a)
      }
    }
    if(worst<.14)return nodes
  }
  return null
}
function groupPoints(items,w,h,hub){
  const n=items.length
  const r=Math.min(3.55,w*.049,h*.068)
  return items.map(({labelWidth,labelHeight},i)=>{
    const angle=[0,0,0,-90,-45,-90,-60][n]*Math.PI/180+i*Math.PI*2/n
    const x=Math.cos(angle)*w*(n===4 ? .48 : .39)
    const y=Math.sin(angle)*Math.min(h*(n===4 ? .46 : n===6 ? .39 : .35),(h/2-r-3.06)/(n===4 ? .707 : n===6 ? .866 : 1))
    const point={x,y,r,body:{},side:y<-.1?-1:1,gap:.46,tag:{w:labelWidth/2,h:labelHeight/2}}
    locate(point)
    // Leave room for the central portrait and the name directly below it.
    const away=(w,h)=>Math.min((w+point.tag.w+.46)/Math.abs(point.ux),(h+point.tag.h+.46)/Math.abs(point.uy))
    const room=Math.max(away(hub,hub),y>0?away(2.85,hub+2.86):0)
    if(room>point.length*(1-point.gap)){
      point.gap=1-room/point.length
      locate(point)
    }
    point.minDistance=room
    return point
  })
}
function drawLinks(map,points,cx,cy,hub){
  // The visible segment and its wider, transparent click target share endpoints.
  const lines=$$('.lines g',map)
  points.forEach((a,i)=>{
    const start=hub+.35,end=a.length-a.r-.35
    for(const line of lines[i].children){
      line.setAttribute('x1',cx+a.ux*start)
      line.setAttribute('y1',cy+a.uy*start)
      line.setAttribute('x2',cx+a.ux*end)
      line.setAttribute('y2',cy+a.uy*end)
    }
  })
}
function layoutGraph(map,w,h){
  const key=w+'x'+h
  if(!w||!h||map.dataset.size===key)return
  const dense=map.classList.contains('universe')
  const pairs=$$('.mapPair',map)
  const items=pairs.map(pair=>({
    nameWidth:Math.min(4,$('b',pair).textContent.length*1.07+.3)*1.22,
    labelWidth:Math.max(...$$('.edge span',pair).map(el=>el.textContent.length),$('.edgePages',pair)?4:0)+2.65,
    labelHeight:Math.min(5,$('.edgeStack',pair).childElementCount)*2
  }))
  let unit=dense?Math.min(12,Math.sqrt(w*h/(80*items.length))):Math.min(12,w/39,h/28)
  let points,hub
  for(let attempt=0;attempt<24;attempt++,unit*=.94){
    hub=dense?2.35:Math.min(4.8,w/unit*.074,h/unit*.095)
    points=dense?spread(items,w/unit,h/unit):groupPoints(items,w/unit,h/unit,hub)
    if(!points)continue
    const fits=points.every(a=>a.ux*a.tag.x+a.uy*a.tag.y+.01>=Math.max(a.length/2,a.minDistance||0))
    if(fits)break
    points=null
  }
  if(!points){
    // Bound the work during live resizing. Fit a conservative single ring as a fallback.
    unit=Math.min(w,h)/(items.length*3+30)
    hub=2.35
    const radius=Math.min(w,h)/unit*.44
    points=ringPositions(items.length,radius,radius,.2).map(({x,y},i)=>{
      const a={x,y,r:1.25,side:y<0?-1:1,gap:.31,body:{},tag:{w:items[i].labelWidth/2,h:items[i].labelHeight/2}}
      locate(a)
      return a
    })
  }
  map.dataset.size=key
  const cx=w/2/unit,cy=h/2/unit
  map.style.fontSize=unit+'px'
  map.style.setProperty('--hub',hub*2+'em')
  map.style.setProperty('--diameter',points[0].r*2+'em')
  $('.lines',map).setAttribute('viewBox',`0 0 ${cx*2} ${cy*2}`)
  points.forEach((a,i)=>{
    const pair=pairs[i],tag=$('.edgeStack',pair),person=$('button',pair)
    const place=(el,pos)=>{
      el.style.left=(cx+pos.x)+'em'
      el.style.top=(cy+pos.y)+'em'
    }
    place(person,a);place(tag,a.tag)
    tag.style.width=items[i].labelWidth+'em'
    person.classList.toggle('upper',a.side<0)
    for(const pointer of $$('.pointer',tag))pointer.style.transform=`rotate(${Math.atan2(a.y,a.x)}rad)`
  })
  drawLinks(map,points,cx,cy,hub)
}
function toggleCanvas(){
  $page.classList.toggle('bigCanvas')
  resetCamera()
  refreshMap()
  $('[data-act=expand-canvas]')?.focus({preventScroll:true})
}
function canvasButton(){
  const big=$page.classList.contains('bigCanvas')
  return btn('expand-canvas',big?'minimize':'maximize',big?'收起画布':'展开画布','canvasButton',big?'收起画布 (Esc)':'展开画布',`aria-pressed="${big}"`)
}
function graphFrame(art,pages,dense){
  return `<div class="graph ${dense?'largeMap':''}"><div class="mapSide">
    <div class="mapTop"><span class="inline small">${ico('users-round')}${targets.length} 位相关人物</span>
    ${pages>1?`<div class="inline small pager">${btn('prev','chevron-left','','icon','上一组',pg?'':'disabled')}${pg+1} / ${pages}${btn('next','chevron-right','','icon','下一组',pg===pages-1?'disabled':'')}</div>`:''}
    ${canvasButton()}</div>
    <div class="mapWindow" tabindex="0" aria-label="人物关系画布，拖动平移，滚轮缩放，按 0 复位"><div class="camera">${art}</div></div>
    <div class="mapFoot"><div class="legend small"><span class="forward">本方发出</span><span class="back">对方发出</span><span class="both">双向关系</span></div>
    <div class="inline zoom">${btn('less','minus','','icon','缩小')}${btn('fit','',Math.round(zoom*100)+'%','light','还原缩放与位置')}${btn('more-zoom','plus','','icon','放大')}${btn('fit','scan','','icon','适应画布')}</div></div>
    </div></div>`
}
function plainText(md){
  const container=document.createElement('div')
  container.innerHTML=markdown(md)
  return container.textContent.trim().replace(/\s+/g,' ')
}
function nodeInfo(el){
  const g=targets[Number(el.dataset.n)]
  const isEdge=!!el.closest('.edgeStack,line.hit')
  const row=g?.rows[el.dataset.row]
  const center=el.dataset.act==='self'
  const id=center?frame.current:g?.id
  const full=typeof id==='number'?profile(id):null
  const title=center?name():g?.name
  const intro=g?relationText(g.out[0]||g.in[0]):''
  const portrait=avatar(id,title)
  return {g,row,isEdge,center,id,full,title,intro,portrait}
}
const peekCard=document.getElementById('peek')
function holdPeek(){
  clearTimeout(tipTimer)
  clearTimeout(tipCloseTimer)
}
function hidePeek(){
  holdPeek()
  $('.camera .traced')?.classList.remove('traced')
  tipOwner?.removeAttribute('aria-describedby')
  tipOwner=null
  peekCard.hidden=true
}
function leavePeek(){
  holdPeek()
  // Give the pointer time to cross the gap without blocking nearby controls.
  if(tipOwner)tipCloseTimer=setTimeout(hidePeek,360)
}
function positionPeek(el){
  const gap=12,pad=8
  const r=el.getBoundingClientRect()
  peekCard.style.maxHeight=''
  peekCard.scrollTop=0
  const w=peekCard.offsetWidth,h=peekCard.offsetHeight
  const spaceRight=innerWidth-r.right-pad-gap,spaceLeft=r.left-pad-gap
  let x,y
  if(Math.max(spaceRight,spaceLeft)>=w){
    x=spaceRight>=w?r.right+gap:r.left-gap-w
    y=r.top+(r.height-h)/2
  }else{
    // Keep both the label and its trigger reachable on a narrow canvas.
    const label=$('b',el)?.getBoundingClientRect()||r
    const top=Math.min(r.top,label.top),bottom=Math.max(r.bottom,label.bottom)
    const above=top-pad-gap,below=innerHeight-bottom-pad-gap
    const height=Math.min(h,Math.max(above,below))
    peekCard.style.maxHeight=height+'px'
    x=r.left+(r.width-w)/2
    y=below>=above?bottom+gap:top-gap-height
  }
  const clamp=(n,limit)=>Math.max(pad,Math.min(n,limit-pad))
  peekCard.style.left=clamp(x,innerWidth-w)+'px'
  peekCard.style.top=clamp(y,innerHeight-peekCard.offsetHeight)+'px'
}
// Keep small overview labels readable without moving the canvas or its hit targets.
function overviewPeek(g){
  const shown=[]
  for(const {rows} of g.relations){
    if(shown.length+rows.length>5)break
    shown.push(...rows)
  }
  const extra=g.rows.length-shown.length
  return `<div class="relationRoute peekRoute"><span class="endpoint">${esc(name())}</span>
    <div class="peekStack">${shown.map(row=>relationTag(row)).join('')}${extra?`<small>另 ${extra} 段</small>`:''}</div>
    <span class="endpoint">${esc(g.name)}</span></div>`
}
function previewNode(el){
  if(drag||modal.open||relationDialog.open||!el)return
  holdPeek()
  if(tipOwner===el)return
  // Keep the last card visible until the new target has actually been hovered.
  tipTimer=setTimeout(()=>{
    if(!el.isConnected||modal.open||relationDialog.open||drag)return
    hidePeek()
    tipOwner=el
    if(el.dataset.n)$('.camera .hit[data-n="'+el.dataset.n+'"]')?.parentElement.classList.add('traced')
    const {g,row,isEdge,full,title,intro,portrait}=nodeInfo(el)
    const summary=row?[...row.out,...row.in].map(relationText).filter(Boolean).join('\n\n'):full?.bio||intro
    const body=plainText(summary||(isEdge?'暂无关系介绍':'暂无简介'))
    const caption=isEdge?(row?row.label:g.relations.length+' 段关系'):full?[full.role,full.job].filter(Boolean).join(' · '):'未建档'
    const overviewLabels=el.matches('.dotPerson')?overviewPeek(g):''
    const tip=peekCard
    tip.className=row?'rowPeek '+which(row):''
    tip.innerHTML=`<div class="row">${portrait}<div class="flex"><b>${esc(row?rowCaption(g,row):isEdge?name()+' 与 '+title:title)}</b><div class="small">${esc(caption)}</div></div></div>
      ${overviewLabels}<p>${esc(isEdge&&!row?g.rows.map(r=>r.label).join(' · '):body)}</p><small>点击查看${isEdge?'关系':'人物'}详情</small>`
    if(overviewLabels)iconize()
    el.setAttribute('aria-describedby','peek')
    tip.hidden=false
    positionPeek(el)
  },180)
}
function detailRelationships(g,row,isEdge){
  const total=g.out.length+g.in.length
  const count=g.relations.length+' 段关系'+(g.relations.length===total?'':' · '+total+' 条记录')
  const add=addRelationButton(g)
  const cards=g.relations.map(relation=>{
    const paired=which(relation)==='both'
    const records=[...relation.out,...relation.in].map(entry=>{
      const reverse=relation.in.includes(entry),author=reverse?g.name:name()
      const tools=relationActions(author,entryLabel(relation,entry))
      const route=paired?recordAuthor(relation,entry,author):relationRoute(g,relation)
      return `<div class="detailEntry${reverse?' other':''}" data-record="${itemKey(entry)}">
        <div class="row recordHead">${route}${tools}</div>
        <div class="rich">${markdown(relationText(entry)||'未填写描述')}</div>
      </div>`
    }).join('')
    return `<section class="relationDetail ${which(relation)}${relation.rows.includes(row)?' chosen':''}">${paired?relationRoute(g,relation):''}${records}</section>`
  }).join('')
  return `<div class="detailRelations" data-n="${targets.indexOf(g)}" data-edge="${isEdge}">
    <div class="relTitle"><div>两人的关系 <small>${count}</small></div>${add}</div>${cards}</div>`
}
function mapDetails(btnEl,restore={}){
  hidePeek()
  const {g,isEdge,full,title,portrait,center,id}=nodeInfo(btnEl)
  if(!center&&!g)return
  const selectedEntry=restore.entry
  const row=selectedEntry?g.rows.find(r=>r.in.includes(selectedEntry)||r.out.includes(selectedEntry)):g?.rows[btnEl.dataset.row]
  if(g){
    active=id
    for(const node of $$('.camera [data-n]')){
      const selected=node.dataset.n===btnEl.dataset.n&&(!node.matches('.edge')||g.rows[node.dataset.row]===row)
      node.classList.toggle('selected',selected)
      if(node.hasAttribute('aria-pressed'))node.setAttribute('aria-pressed',selected)
    }
    for(const hit of $$('.camera .hit'))hit.parentElement.classList.toggle('selected',hit.dataset.n===btnEl.dataset.n)
  }
  const caption=full?[full.role,full.age,full.job].filter(Boolean).join(' · '):'未建档'
  const head=`<div class="row personIntro">${portrait}<div><h3>${esc(title)}</h3><small>${esc(caption)}</small></div></div>`
  const info=full?`<div class="rich">${markdown(full.bio||'暂无简介')}</div>`:''
  const details=full?.personality?`<details class="bioDetails" ${center?'open':''}><summary>人物描述</summary><div class="rich">${markdown(full.personality)}</div></details>`:''
  const records=g?detailRelationships(g,row,isEdge):''
  const entry=selectedEntry||(row&&(row.out[0]||row.in[0]))
  const open=typeof id==='number'?shellButton('go-profile','arrow-up-right','打开角色面板','打开角色面板',`class="fill" data-key="${id}"`):''
  const locate=g?btn('to-record','list','在列表中查看','outline','在列表中查看',entry?'data-record="'+itemKey(entry)+'"':''):''
  pop(isEdge?'关系详情':'人物详情',`<div class="detailScroll">${head}${isEdge?records+(info?'<div class="detailRecord"><b>人物简介</b>'+info+'</div>':''):info+details+records}</div>
    <div class="bar detailButtons"><div class="inline">${targets.length>6&&overview&&g?btn('detail-group','focus','分组查看','light'):''}${locate}</div>${open}</div>`)
  modal.classList.add('infoDialog')
  diagrams()
  if(restore.bio&&$('.bioDetails',modal))$('.bioDetails',modal).open=true
  if(restore.scroll!=null)$('.detailScroll',modal).scrollTop=restore.scroll
  else if(entry){
    const record=$(`.detailEntry[data-record="${itemKey(entry)}"]`,modal)
    const card=record.closest('section')
    const space=$('.detailScroll',modal).clientHeight-$('.relTitle',modal).offsetHeight-15
    const target=card.offsetHeight<=space?card:$('.recordHead',record)
    target.scrollIntoView({block:'nearest'})
  }
  if(restore.focus)$(restore.focus,modal)?.focus({preventScroll:true})
}
const hoverSelector='.graph button[data-act=node],.graph button[data-act=self]'
document.addEventListener('pointerover',e=>{
  const target=e.target.closest(hoverSelector)
  if(target&&e.pointerType!=='touch'&&!target.contains(e.relatedTarget))previewNode(target)
})
document.addEventListener('pointerout',e=>{
  const target=e.target.closest(hoverSelector)
  if(target&&e.pointerType!=='touch'&&!target.contains(e.relatedTarget))leavePeek()
})
peekCard.addEventListener('pointerenter',holdPeek)
peekCard.addEventListener('pointerleave',leavePeek)
peekCard.addEventListener('click',()=>{
  if(tipOwner?.isConnected)mapDetails(tipOwner)
})
document.addEventListener('focusin',e=>{
  if(e.target.matches(hoverSelector)&&e.target.matches(':focus-visible')&&!peekCard.matches(':hover'))previewNode(e.target)
})
document.addEventListener('focusout',e=>{
  if(e.target.matches(hoverSelector)&&!peekCard.matches(':hover'))hidePeek()
})
document.addEventListener('scroll',e=>{
  if(!peekCard.contains(e.target)&&!peekCard.matches(':hover'))hidePeek()
},true)
document.addEventListener('wheel',e=>{
  if(!e.target.closest('.mapWindow')||modal.open)return
  e.preventDefault()
  magnify(zoom*Math.exp(-Math.max(-120,Math.min(120,e.deltaY))*.002),e)
},{passive:false})
document.addEventListener('pointerdown',e=>{
  const map=e.target.closest('.mapWindow')
  skipTap=false
  if(peekCard.contains(e.target))return
  hidePeek()
  if(!map||e.button!==0||!e.isPrimary)return
  drag={map,x:e.clientX,y:e.clientY,px:panX,py:panY,id:e.pointerId,ratio:map.clientWidth/map.getBoundingClientRect().width}
})
document.addEventListener('pointermove',e=>{
  if(!drag||drag.id!==e.pointerId)return
  const dx=e.clientX-drag.x,dy=e.clientY-drag.y
  if(!drag.map.hasPointerCapture(e.pointerId)){
    if(Math.hypot(dx,dy)<4)return
    drag.map.setPointerCapture(e.pointerId)
    drag.map.classList.add('dragging');skipTap=true
  }
  panX=drag.px+dx*drag.ratio;panY=drag.py+dy*drag.ratio;camera()
})
for(const event of ['pointerup','pointercancel','lostpointercapture'])document.addEventListener(event,e=>{
  if(drag?.id!==e.pointerId)return
  drag.map.classList.remove('dragging');drag=null
})
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&!e.isComposing){
    hidePeek()
    if(!modal.open&&!relationDialog.open&&$page.classList.contains('bigCanvas')){toggleCanvas();return}
  }
  if(e.key==='Enter'||e.key===' ')skipTap=false
  if(!e.target.closest('.mapWindow')||modal.open)return
  const delta={ArrowLeft:[32,0],ArrowRight:[-32,0],ArrowUp:[0,32],ArrowDown:[0,-32]}[e.key]
  if(delta){panX+=delta[0];panY+=delta[1];camera()}
  else if(e.key==='0'){resetCamera();camera()}
  else if(['=','+','-'].includes(e.key))magnify(zoom+(e.key==='-'?-.2:.2))
  else return
  e.preventDefault();hidePeek()
})
// The editor temporarily takes the place of the details dialog. Reconnect by
// character and record identity, since grouping and ordering may change.
function manageDetailRelation(button,group){
  if(ro||!group)return
  const section=button.closest('.detailRelations')
  const entries=group.rows.flatMap(row=>[...row.out,...row.in])
  const key=button.closest('.detailEntry')?.dataset.record
  const item=entries.find(e=>itemKey(e)===key)
  if(key&&!item)return
  const selectedKey=$('[data-act=to-record]',modal).dataset.record
  const selected=entries.find(e=>itemKey(e)===selectedKey)
  const restore={
    entry:selected,bio:$('.bioDetails',modal)?.open,scroll:$('.detailScroll',modal).scrollTop,
    focus:(item?`.detailEntry[data-record="${key}"] `:'')+`[data-act="${button.dataset.act}"]`
  }
  const fromEdge=section.dataset.edge==='true'
  // Cancel leaves the value undefined. A deletion returns null, a save the edited entry.
  const done=saved=>{
    if(saved!==undefined){
      const all=groups()
      const current=all.find(g=>g.id===group.id)
      if(current){
        if(scope!=='all'&&which(current)!==scope)scope='all'
        if(query&&!matchesRelation(current,query.trim().toLowerCase()))query=$('#search').value=''
        restore.entry=saved||nextRelation(group,item)
        restore.scroll=null
        restore.focus=`.detailEntry[data-record="${itemKey(restore.entry)}"] [data-act=edit-rel]`
      }else active=null
      if(!all.length)$page.classList.remove('bigCanvas')
      refreshMap()
      if(!current){
        const focus=$('.mapWindow')||$('#page [data-act=add-rel]')
        focus?.focus({preventScroll:true})
        notify('已删除两人之间的最后一条关系，角色资料已保留')
        return
      }
    }
    const index=targets.findIndex(g=>g.id===group.id)
    const node=$(`.mapPair>button[data-n="${index}"]`)
    if(!node)return
    const pair=node.parentElement
    const rowIndex=targets[index].rows.findIndex(r=>r.out.includes(restore.entry)||r.in.includes(restore.entry))
    const edge=$(`.edge[data-row="${rowIndex}"]`,pair)
    const pages=$('.edgePages',pair)
    if(edge&&pages)showEdgePage(pages,Number(edge.dataset.sheet))
    const source=fromEdge?(edge||$(`.hit[data-n="${index}"]`)):node
    ;(fromEdge&&edge?edge:node).focus({preventScroll:true})
    mapDetails(source,restore)
  }
  modal.close()
  if(button.dataset.act==='remove-rel')confirmRelationRemoval(group,item,done)
  else editRelationship(group,key,done)
}
