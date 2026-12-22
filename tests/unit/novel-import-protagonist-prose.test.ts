import assert from 'node:assert/strict'
import {test} from 'node:test'
import {characterProse} from '../../src/lib/ai/character-writing'
import {fitProtagonistProse} from '../../desktop/service/novel-import-protagonist-prose'

const episodes=[
 '初到荒原，旅人把师父留下的地图缝进衣襟，只有在营地无人注意的时候才敢取出。害怕失去归途的念头使他反复清点粮草，甚至无法安心入眠。',
 '听见马队靠近时，他握紧刀鞘，半晌才意识到来者的车辙与追兵不同。看似镇定的外表下，他一直担心曾经的错误会暴露，因而拒绝说明身份。',
 '暴雨淹没旧路后，独自渡河的打算落了空，他第一次开口向别人求助。被拒绝的恐惧渐渐让位于对同伴安危的牵挂，原先的戒备也随之松动。',
 '抵达北城后，旅人发现师父早已离去，空荡荡的院落令他怅然若失。失望之余，他终于明白执着于故地是为了逃避亲人离世后再也无人等候的现实。',
 '他选择将最后一匹马让给受伤的商人，自己步行穿过山口。对这件事他始终不肯多谈，唯恐一旦承认心软就会失去众人眼中的威严。',
 '归途中再遇叛徒，旅人收刀让开去路，却没有答应对方同行的请求。此刻他仍有不甘，只是不愿再为报复牺牲来之不易的安定。',
]
const card=episodes.map((e,i)=>'## 行旅之'+i+'\n\n'+e).join('\n\n')+'\n\n- **抉择** 他把昔日的地图交给新来的向导，答应来年再回营地探望大家。'
const notes=[
 '扎营时，旅人用枯枝在沙地上画出村口的古树，这是他对故乡仍存眷恋的表现。他把每一小段走过的距离都记进册子，仿佛这样就能证明远行有意义。',
 '面对被捕的斥候，他刻意用冷淡的声调问话，以免自己的焦虑感染年轻的卫兵。真正促使他转变态度的，是那人提起家中幼弟时突然发红的眼眶。',
 '洪水退去的当晚，他坚持亲自清理泥沙里的遗物，尽管明知这已经于事无补。内疚催使他承担最吃力的工作，向别人解释时却只说自己还不困。',
 '看见书桌上未干的墨渍，旅人一度以为师父就藏在屏风后面，情不自禁地喊了出来。接连数日的沉默其实源自羞愧，他害怕让伙伴看见自己脆弱的一面。',
 '在雪线附近，独行的疲惫让他怀疑救助商人是否值得，直到远处传来报平安的号声。他不再需要借助他人的赞许来确认选择的价值，脚步也跟着轻快起来。',
 '离开村庄之前，他留下随身携带多年的匕首，以此提醒自己不必让往事支配余生。那段经历带来的痛楚并未消失，只是已经不足以左右他对陌生人的判断。',
]
const details=[
 '同伴偶尔取笑他的习惯时，他也跟着笑起来，暗地里却把那本小册子藏得更深。',
 '审问结束后他亲自为俘虏松绑，因为那双颤抖的手令他想起自己年幼的弟弟。',
 '他知道自己无法改变已经发生的灾难，仍想通过体力劳动缓解对死者的愧疚。',
 '推开院门前他下意识地理了理衣角，仍然无比渴望得到年长者的认可。',
 '好不容易追上队伍时，他没有接受众人的搀扶，固执地自己走完最后一段路。',
 '每当有人问起故人的近况，他终于能够说出那段离别，不再找借口岔开话题。',
]
const drafts=notes.map((personality,segment)=>({segment,text:'不应出现在心理描述中',facts:{personality:personality+details[segment],fears:'不可当作人格正文'}}))

test('687 long prose keeps each section, complete first and last sentences and Markdown',()=>{
 const table='| 转折 | 代价 |\n|---|---|\n| 过河 | 失马 |'
 const long=episodes.map((e,i)=>'## 行旅之'+i+'\n\n**开头'+i+'** 🦊'+e.repeat(8)+'他说：“走吧！别再等了。”').join('\n\n')+'\n\n'+table+'\n\n最终，他独自踏上归途。'
 assert.ok(long.length>3000)
 const fitted=fitProtagonistProse(long,drafts)
 assert.ok(fitted.length<=2000&&fitted.isWellFormed())
 assert.ok(characterProse(fitted).letters>=900&&characterProse(fitted).rich)
 for(let i=0;i<episodes.length;i++)assert.ok(fitted.includes('## 行旅之'+i+'\n\n**开头'+i+'** 🦊'+episodes[i].split('。')[0]+'。'))
 assert.equal(fitted.split('他说：“走吧！别再等了。”').length,7)
 assert.ok(fitted.endsWith(table+'\n\n最终，他独自踏上归途。'))
 assert.ok(!fitted.includes('…'))
})

test('687 unsafe reductions keep oversized input intact for downstream rejection',()=>{
 for(const text of ['无句号'.repeat(900),'## 内容\n\n```\n'+episodes.join('').repeat(7)+'\n```','## 无法省略\n\n'+('长'.repeat(2050))+'。末句。']){
  assert.equal(fitProtagonistProse(text,drafts),text)
 }
})

test('687 paragraph-sized bullet items retain Markdown, opening context and the consequence',()=>{
 const list='## 身世与心境\n\n'+episodes.map((e,i)=>'- **行程'+i+'** '+e.repeat(7)+'他终于说：“停下！等我一会儿。”').join('\n')
 const result=fitProtagonistProse(list,drafts)
 assert.ok(result.length<=2000&&characterProse(result).rich)
 for(const [i,e] of episodes.entries())assert.ok(result.includes('- **行程'+i+'** '+e.split('。')[0]+'。'))
 assert.equal(result.split('他终于说：“停下！等我一会儿。”').length,7)
})

test('687 enrich a short, substantive profile with ordered verbatim psychology only',()=>{
 const original=structuredClone(drafts)
 const result=fitProtagonistProse(card,[...drafts].reverse())
 assert.ok(result.startsWith(card)&&result.length<=2000)
 assert.ok(characterProse(result).letters>=900)
 let previous=0
 for(const text of notes){
  const where=result.indexOf(text.split('。')[0]+'。')
  assert.ok(where>previous)
  previous=where
 }
 assert.match(result,/心理|心境/)
 assert.doesNotMatch(result,/不应出现在|不可当作/)
 assert.deepEqual(drafts,original)
 assert.equal(fitProtagonistProse(result,drafts),result)
})

test('687 empty shells, duplicate filler, clipped notes and unsupported extracts never supply detail',()=>{
 for(const text of ['', '## 人物描述\n\n很勇敢。', '## 标题内容'.repeat(150), episodes[1].repeat(10), '甲'.repeat(510)+'。'])assert.equal(fitProtagonistProse(text,drafts),text)
 const bad=[episodes[0], '断裂…'+notes[0], '未完的心理描述'.repeat(30), '## '+notes[2], '重复'.repeat(90)+'。', '    '+notes[3]]
 assert.equal(fitProtagonistProse(card,bad.map((personality,segment)=>({segment,text:'',facts:{personality}}))),card)
 assert.equal(fitProtagonistProse(card,[]),card)
 const once=fitProtagonistProse(card,drafts.map(d=>({...d,facts:{personality:notes[0]}})))
 assert.equal(once.split(notes[0].split('。')[0]).length,2)
})
