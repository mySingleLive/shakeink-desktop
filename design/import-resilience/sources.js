// Fictional, offline examples. A split volume keeps its original chapter numbers.
const chapterSamples=[
 ['雾中的来船','天刚亮，白塔港就响起了第一声船笛。闻舟把灯芯拨高了一寸，推开朝海的窗。','雾气还未散尽，远处浮起一面没有纹章的帆。它越过警戒浮标，向着废弃多年的西码头驶去。','又是两声短笛。闻舟的手停在窗闩上。这是父亲每次归航时，隔着大半个海湾同他打的招呼。'],
 ['潮灯初明','白灯熄灭时，白芷正在栈桥上清点油罐。守卫放下横木，截断了满街涌来的脚步声。','她把手中最后一盏小灯放入水里。灯向着岸外漂去，在浓雾里照出一串湿漉漉的脚印。'],
 ['失落的罗盘','闻舟从渔网里解下一只铜罗盘。针上粘着一粒蓝砂，轻轻一碰，便在指腹化成了水。','海潮正往东去，罗盘却一径指向西边的旧船坞。'],
 ['北岸来信','白芷在信封上认出了哥哥的笔迹。信里只有一张寄存票，落款是早已拆掉的青藤书店。','迎光一照，票背浮出一行细字。“旧海图夹在第三本航海历里。”'],
 ['旧港往事','老船工翻过一块船板，让他们看背面的斧痕。第一次封航那夜，港里所有船只都被凿开了底。','“那一艘为什么能出去？”闻舟问。老人抬起头，望向远处的钟楼。'],
 ['无声的钟楼','旧钟早已卸下，空荡的梁间只垂着半截麻绳。闻舟刚跨上最后一级石阶，脚下忽然传来一声沉响。','白芷俯身把耳朵贴在石头上。第二声钟响从海底传来。'],
 ['白塔来客','陌生人脱下雨衣，摊开掌心。十二块刻着船名的木牌，被海水泡得发白。','“昨天黄昏，我见过这些船。”他指了指灯塔的影子，“就在那下面。”'],
 ['消失的船队','名册从一月排到十二月，唯独启航那天留了整整三页空白。','白芷用铅笔侧锋轻轻扫过纸页。先是船名，然后是水手，最后浮出公会会长的签字。'],
 ['暗礁','船身一震，甲板上的水桶滚进了海里。左舷的雾散开一角，露出一排参差的黑石。','闻舟让众人收帆，听着浪声把舵转过半圈。船头贴着礁石滑了过去。'],
 ['月落之前','潮门只在满月时开启一个时辰。月亮已碰到山脊，他们还有一次机会。','“我去掌灯。”白芷提起油壶，把最后一根火柴塞进闻舟手心。'],
 ['回声','闻舟把短笛探到舷外，吹了一个长音。海面安静了片刻，水下传来三声应答。','他在海图上点下第三个墨点。三个点连成的弧线，恰好穿过图上那片空白。'],
 ['归航','天边只剩一盏灯了。船帆一面接一面从雾里露出来，白塔港的钟声追着它们一路到了岸边。','闻舟系好最后一根缆绳，回身看见船舱口站着一个熟悉的人。'],
 ['旧日水手','父亲手里还握着离家那天的旧帽子。他在舱口站了片刻，轻声问现在是哪一年。','闻舟把日历翻给他看。父亲一页页抚过那些陌生的数字。'],
 ['潮痕','码头石壁布满高低不同的水线。白芷在最高的一道里摸到一枚嵌进石缝的印章。','印泥还湿着，纸面上印出四个反字。她借窗玻璃读出了档案馆的名字。'],
 ['无人值守','档案馆的大门虚掩着。值班簿摊在桌上，墨水瓶里漂着一小片白色的帆布。','风把门吹开时，闻舟看见窗外有人正沿着退潮的石阶向下走。'],
 ['石阶尽头','石阶通往水下的旧库房。白芷踩过一排碎贝壳，拧亮了墙上的气灯。','几百卷浸湿的航海日志在长绳上晾着，一滴一滴地往下落水。'],
 ['缺页','第七册缺了最后一页。撕口很新，纸屑还落在桌角，恰与那张寄存票相合。','闻舟将两张纸拼在一起，看见一幅小小的钟楼剖面图。'],
 ['守塔人的笔记','烛火照亮扉页上密密麻麻的记号。父亲认出其中一行，是他出海当晚的潮高。','往后翻了十页，同一行数字再次出现，旁边多了一句“他们还活着”。'],
 ['两座白塔','白芷花了一夜把潮高抄回海图。清晨，她把图翻了个面。','两座白塔隔着薄纸重叠在一起。一座守着白塔港，另一座在远海深处。'],
 ['盐仓的灯','港口断了灯油，闻舟带着水手挨家借灯。走到盐仓门口时，他停下了。','空仓里排着十二盏擦得锃亮的铜灯，灯下各压着一张船票。'],
 ['十二张船票','每张船票的背面都写着返航的日期。最后一张票上，日期一栏被人用小刀刮去了。','“那张是我的。”老船工从门后走出来，取过最末的灯。'],
 ['夜议','入夜，守塔人围着长桌坐了一圈。白芷将名册放在空位上，请他们念出空白页里的名字。','第一个人开口时声音很轻。到最后，窗外等候的人们也跟着念了起来。'],
 ['新约','他们用一夜重写了引航契约。第一条写得很短，每一条离港的船都要留下一盏灯。','闻舟在纸角签下姓名，把笔递给了父亲。'],
 ['第二次出海','潮水托起船底，白塔的影子一寸寸从甲板退去。父亲在岸上举着那顶旧帽子。','闻舟吹了两声短笛。这一次，应答从前方传来。'],
 ['远海之声','船笛声越来越近。太阳升到桅顶时，另一支船队从海平线下浮了上来。','领船的船头站着一个穿蓝衣的姑娘，手中高高举着半张航图。'],
 ['合图','两半海图铺满了整张桌子。白芷用指甲沿着接缝轻轻划过，散乱的岛屿终于连成一道环。','环心有个针孔，恰好容得下罗盘上的蓝砂。'],
 ['逆风','帆布被风鼓成一张弓。两支船队在海峡口停了整整半天，谁也没能向前挪动半尺。','蓝衣姑娘提议把船首两两相接。闻舟第一个抛出了缆绳。'],
 ['浮桥','船板从这条船搭到那条船，摇晃的长桥一直延伸到雾里。','白芷提着灯走在最前面。脚下的海水渐渐亮了起来。'],
 ['门上的星砂','潮门露出水面时，门楣上覆满蓝色的砂。每一粒砂里都映着一盏港口的灯。','闻舟取下罗盘上的玻璃盖，将它贴在门上。'],
 ['第三声钟响','第一声钟响，潮水停了。第二声钟响，所有的帆在同一刻垂下。','他们等了很久。第三声响起时，白芷才发现是自己手里的小铜铃在震。'],
 ['开门人','蓝衣姑娘伸手握住铜铃。她说，门的两边都得有人摇铃，缺一边就永远等不到回声。','闻舟回头，看见白塔港的方向升起一道细细的金光。'],
 ['潮门之后','两扇石门缓缓向内转动。门后的水面低了许多，长长的白浪顺着台阶跌落。','两支船队同时解缆，沿着新生的河道驶向晨光。'],
 ['无名岛','他们在黄昏登上小岛。岸边晾着一排刚洗过的衣裳，屋檐下悬着一串贝壳。','有孩子从屋后探出头，用白塔港的乡音问他们从哪里来。'],
 ['另一座灯塔','塔顶的灯已熄了许多年。白芷擦去玻璃上的盐霜，看见海的对面也有人在擦一面窗。','她笑着抬了抬手。对面的人也向她挥手。'],
 ['给故乡的信','闻舟坐在新修的栈桥上写信，把航程和每一道暗礁都记得清清楚楚。','写到最后，他在纸上留了一块空白，画了一扇朝海的窗。'],
 ['两岸灯火','第一班渡船离岸时，两座白塔同时亮了起来。船上有人唱起旧时的引航歌。','闻舟把灯芯拨低了一寸。海面已经够亮了，归航的船从很远的地方就能看见家。']
]
const chapterName=id=>'第 '+(id+1)+' 章　'+chapterSamples[id][0]
const volumeName=v=>'第 '+(v+1)+' 卷　'+volumeNames[v]
const folderExamples={
 empty:['空白文稿','空文件夹',[],[]],
 single:['全本定稿','单文件',['txt'],[]],
 multi:['分卷原稿','多文件',['txt','docx','epub'],[]],
 unsupported:['封面与配乐','无可导入文件',[],['封面.jpg','地图.png','配乐.mp3']],
 mixed:['创作素材','混合文件',['txt','docx','epub'],['封面.jpg','书签.png']]
}
const activeFiles=()=>S.files.filter(f=>f.included)
const sourceVolumes=()=>activeFiles().flatMap(f=>f.volumes)
const chapterIds=volumes=>volumes.flatMap(v=>Array.from({length:12},(_,j)=>v*12+j))
const sourceIds=()=>chapterIds(sourceVolumes())
const availableChapters=()=>S.single?[0]:sourceIds()
function resetScope(){
 S.single=false
 S.chapters=new Set(sourceIds())
 const rest=sourceVolumes().slice(1)
 S.closed=new Set([...Array.from(S.closed).filter(k=>!k.startsWith('v')),...rest.map(v=>'v'+v)])
}
function chooseSource(folder,extension){
 S.folder=folder
 const formats=folder?folderExamples[folder][2]:extension?[extension]:[]
 S.files=formats.map((ext,key)=>({key,ext,name:'雾海长歌'+(formats.length>1?' · '+volumeName(key).replace('　',' '):'')+'.'+ext,volumes:formats.length>1?[key]:[0,1,2],included:true,encoding:'GB18030'}))
 S.removed=[]
 delete S.pdf
 resetScope()
}
function changeFile(id,remove){
 if(remove){
  const at=S.files.findIndex(f=>f.key===id)
  if(at<0)return
  S.removed.push(...S.files.splice(at,1))
 }else if(S.removed.length){
  S.files.push(S.removed.pop())
  S.files.sort((a,b)=>a.key-b.key)
 }
 resetScope()
 render()
}
function folderPicker(){
 modal('选择文件夹','<p>选择一个示例文件夹，查看其中可导入的文件。</p><div class="choices folders">'+Object.entries(folderExamples).map(([key,[name,kind,files,ignored]])=>btn(`<span class="grow">${name}<small>${kind} · 共 ${files.length+ignored.length} 个文件</small></span>${tag(files.length+' 个可导入',files.length?'ok':'dim')}`,'folderPick:'+key,'ghost',S.folder===key?'FolderOpen':'Folder',S.folder===key?'Check':'ChevronRight')).join('')+'</div>')
}
function fileRows(confirm){
 return S.files.map(f=>{
  const type=f.ext.toUpperCase(),id=f.key
  const control=confirm?(type==='TXT'?btn(f.encoding+(f.custom?' · 手动':' · 自动'),'encoding:'+id,'small','','ChevronDown'):type==='PDF'?link('核对页面','pdf'):'')+link('预览','readFile:'+id,'Eye'):icon('X','removeFile:'+id,'从导入列表移除 '+f.name,'ghost removeFile')
  return `<div class="sourceRow">${confirm?checkbox('<span class="fileLabel">'+f.name+'</span>','included:'+id,f.included):''}<span class="fileType ${f.ext}">${type}</span><div class="grow"><b>${f.name}</b><small>${f.volumes.length} 卷 · ${f.volumes.length*12} 章</small></div><div class="row">${control}</div></div>`
 }).join('')
}
function sourcePage(n,back){
 const folder=folderExamples[S.folder],ignored=folder?.[3]||[],count=activeFiles().length
 const list=`<div class="sourceList">${fileRows(n===2)}</div>`
 const skip=ignored.length?`<p class="ignored">${i('Info')}已忽略 ${ignored.length} 个不支持的文件 · ${ignored.join('、')}</p>`:''
 if(n===1){
  const hasFiles=S.files.length>0
  const formats='<small class="dim">TXT · Markdown · EPUB · PDF · Word · HTML</small>'
  // Removing every file does not mean the selected folder itself was empty.
  const noMatches=folder&&!hasFiles&&!S.removed.length
  const choices=`<div class="actions">${btn('选择文件','file','','FileText')}${btn(noMatches?'更换文件夹':'选择文件夹','folder','','FolderOpen')}</div>`
  const undo=S.removed.length?link('撤销移除','undoFile','Undo2'):''
  const contents=hasFiles?`<div class="sourceToolbar between wrap">
     <div class="row wrap"><h3 class="row">${i(folder?'FolderOpen':'FileText')}${folder?folder[0]:'作品文件'}</h3><span class="med dim" aria-live="polite">可导入 ${S.files.length} 个文件</span>${undo}</div>
     ${choices}
    </div>
    ${list}
    <div class="dropHint row wrap"><span class="row">${i('FileUp')}可拖放文件或文件夹到此处</span>${formats}</div>`:
    noMatches?`<div class="sourceEmpty folderResult">
     <span class="folderMark">${i(ignored.length?'FileQuestion':'FolderOpen')}</span>
     <h3 aria-live="polite">「${esc(folder[0])}」${ignored.length?'中没有支持的文件':'是空文件夹'}</h3>
     ${choices}
     <p>可以更换文件夹，或将作品文件拖到这里。</p>
    </div>`:
    `<div class="sourceEmpty">${i('FileUp')}<h3>选择或拖放文件或文件夹</h3>${choices}${formats}</div>`
  return [`<div class="stack sources">
   <label class="field">作品名称<input id="title" maxlength="100" value="${esc(S.title)}"></label>
   <section id="drop" class="sourceDrop" aria-label="作品来源">
    ${contents}${skip}
    <div class="dropFeedback" aria-hidden="true">${i('FileUp')}松开以选择导入来源</div>
   </section>
   ${hasFiles||undo?`<div class="between wrap"><p class="med">移除仅影响本次导入，原文件保持不变。</p>${hasFiles?'':undo}</div>`:''}
  </div>`,primary('继续','next',true,!hasFiles),'',standardLeft(),btn('导入作品','entryModes','ghost entrytitle','','ChevronDown')]
 }
 return [`<div class="stack sources"><div><h3>核对导入来源</h3><p>取消勾选可排除文件。打开预览，检查文字和章节顺序。</p></div>${list}${skip}${count?`<div class="excerpt"><small>首章预览 · ${chapterName(sourceIds()[0])}</small><p>${chapterSamples[sourceIds()[0]][1]}</p></div>`:''}</div>`,back+primary('继续','next',true,!count),'','<p>已选 '+count+' 个文件 · '+sourceIds().length+' 章</p>']
}
function readBody(id,scope='all',key){
 const file=S.files.find(f=>scope==='file'?f.key===key:f.volumes.includes(Math.floor(id/12)))
 const ids=scope==='file'?chapterIds(file.volumes):sourceIds()
 const merged=S.n===6&&S.single
 if(scope==='file'||merged)id=ids[0]
 const index=ids.indexOf(id)
 if(index<0)return
 const part=k=>chapterSamples[k].slice(1).map(p=>'<p>'+p+'</p>').join('')
 const body=merged?ids.map(part).join(''):part(id)
 const label=merged?'未分章正文':chapterName(id)
 const sub=merged?activeFiles().map(f=>f.name).join('、'):file.name+'　/　'+volumeName(Math.floor(id/12))
 const selected=S.n===2?file.included:S.chapters.has(merged?0:id)
 const nav=(offset,label,arrow)=>btn(label,(scope==='file'?'readInFile:'+key+':':'read:')+ids[index+offset],'ghost',offset<0?arrow:'',offset>0?arrow:'',ids[index+offset]==null,'aria-keyshortcuts="'+(offset<0?'ArrowLeft':'ArrowRight')+'"')
 modal('正文预览',`<article class="reader"><div class="between wrap"><small>${sub}</small>${tag(selected?'待导入':'未选择',selected?'accent':'dim')}</div><h2>${label}</h2>${body}<div class="readerEnd">·　${merged?'正文结束':'本章完'}　·</div></article>`,
 (merged?'':nav(-1,'上一章','ChevronLeft')+nav(1,'下一章','ChevronRight'))+btn('返回列表','dismiss','primary'),true)
}

document.addEventListener('keydown',e=>{
  if(!sheet.open||!sheet.querySelector('.reader')||e.ctrlKey||e.metaKey||e.altKey)return
  if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
   e.preventDefault()
   sheet.querySelector('[aria-keyshortcuts="'+e.key+'"]')?.click()
  }
 })
