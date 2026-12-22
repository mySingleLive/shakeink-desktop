import assert from 'node:assert/strict'
import test from 'node:test'
import {mergeWitnessedCharacterNames} from '../../desktop/core/novel-import-character-identities'
import {wizardCandidateId,WIZARD_ALIAS_LIMIT,type WizardCandidate} from '../../desktop/core/novel-import-wizard'

const person=(name:string,aliases:string[]=[],extra:Partial<WizardCandidate>={}):WizardCandidate=>({
 id:wizardCandidateId('character',name),kind:'character',name,aliases,chapterCount:1,
 selected:true,sources:['body'],sourceArtifactIds:[],...extra,
})
const chapters=(...texts:string[])=>texts.map(content=>({content}))
const title='“ 星之行者 ”',full='艾瑞斯·安川',variant='艾芮斯·安川',alias='安川大主教'
const primary=person(full,[alias,'星使'],{evidenceUnitIds:['e1','e2']})
const typo=person(variant,[alias,'行者阁下'],{evidenceUnitIds:['e2','e3']})
const cited=title+full+'来到了大厅。钟声响起。'+title+variant+'离开了大厅。'
const witnessed=chapters(cited,full+'返回神殿。','星使的信送到了。')
const anonymous=person('银眸警官',['银眼警探'],{evidenceUnitIds:['p1']})
const officer=person('苏洛·钱德',['苏洛'],{evidenceUnitIds:['p2']})
const apposition=anonymous.name+officer.name
const named=chapters(apposition+'来到庭院。','门前出现了'+apposition+'。','银眸警官苏洛放下手里的东西。')

test('692: a unique, directly quoted title and witnessed one-character variant retain the frequent full name and all evidence',()=>{
 const bystander=person('木舟')
 const list=[typo,bystander,primary],copy=structuredClone(list)
 const result=mergeWitnessedCharacterNames(list,witnessed)
 assert.deepEqual(result,[bystander,{...primary,aliases:[alias,'星使',variant,'行者阁下'],evidenceUnitIds:['e1','e2','e3'],chapterCount:3}])
 assert.deepEqual(list,copy)
 assert.deepEqual(mergeWitnessedCharacterNames(result,witnessed),result)
})

test('692: surname, aliases, ordinary titles, separate chapters and non-unique spellings cannot establish identity',()=>{
 const list=[primary,typo]
 for(const body of [
  chapters(cited.replaceAll(title,''),full),chapters(cited.replaceAll(title,'“大主教”'),full),
  chapters(title+full+'。'+full,title+variant),chapters(cited),chapters(cited,full+full,variant),
  chapters(cited,full,title+'罗青·安川离开。'),
 ])assert.deepEqual(mergeWitnessedCharacterNames(list,body),list)
 for(const probes of [[primary,{...typo,aliases:['大主教']}],[primary,typo,person('罗青·安川',[alias])],[primary,typo,person(full)]]){
  assert.deepEqual(mergeWitnessedCharacterNames(probes,witnessed),probes)
 }
 for(const name of ['艾芮斯·江川','莉芮斯·安川']){
  const pair=[primary,person(name,[alias])]
  assert.deepEqual(mergeWitnessedCharacterNames(pair,chapters(cited.replace(variant,name),full)),pair)
 }
})

test('692: direct interaction, adjacent dialogue, impersonation and succession defeat an otherwise unique title',()=>{
 const list=[primary,typo]
 for(const text of [
  title+full+'望着'+title+variant+'。',title+full+'说：“你好。”\n'+title+variant+'回答：“好久不见。”',
  title+full+'进门。另一个人冒充'+title+variant+'。',title+full+'退位了。新任'+title+variant+'到场。',
  title+full+'到场。'+title+variant+'并不是同一个人。',
 ])assert.deepEqual(mergeWitnessedCharacterNames(list,chapters(text,full)),list)
})

test('692: repeated distinctive descriptor plus full name works across chapters, preserving the full name and short form',()=>{
 const list=[anonymous,officer],result=mergeWitnessedCharacterNames(list,named)
 assert.deepEqual(result,[{...officer,aliases:['苏洛','银眸警官','银眼警探'],chapterCount:3,evidenceUnitIds:['p2','p1']}])
 assert.deepEqual(mergeWitnessedCharacterNames(result,named),result)
 const other=person('顾一·南河')
 assert.deepEqual(mergeWitnessedCharacterNames([other,person('银发探员')],chapters('银发探员顾一·南河来了。','银发探员顾一·南河离开。银发探员顾一回来了。')).map(c=>c.name),[other.name])
})

test('692: no inference from one apposition, a generic profession, shared descriptors, competing names or independent actors',()=>{
 const list=[anonymous,officer]
 for(const body of [
  named.slice(1),chapters('银眸警官和苏洛·钱德见面。','银眸警官找到了苏洛·钱德。'),
  [...named,...chapters('银眸警官苏洛·河东与大家会合。')],[...named,...chapters('银眸警官向苏洛·钱德挥手。')],
  [...named,...chapters('银眸警官苏洛·钱德是他冒充的身份。')],
 ])assert.deepEqual(mergeWitnessedCharacterNames(list,body),list)
 for(const name of ['警官','高级警官','年轻警官']){
  const probes=[person(name),officer]
  assert.deepEqual(mergeWitnessedCharacterNames(probes,named.map(c=>({content:c.content.replaceAll(anonymous.name,name)}))),probes)
 }
 for(const third of [person('李舟',['银眸警官']),person('李舟',['苏洛']),person('李舟')]){
  const probes=[...list,third]
  const body=third.aliases.length?named:[...named,...chapters('银眸警官李舟也来到了庭院。')]
  assert.deepEqual(mergeWitnessedCharacterNames(probes,body),probes)
 }
})

test('692: untouched source, unchecked, manually renamed, non-character, ambiguous and over-capacity records',()=>{
 const rival=person('白发探员')
 const double=[anonymous,officer,rival],body=[...named,...chapters('白发探员苏洛·钱德来访。白发探员苏洛·钱德离开。')]
 assert.deepEqual(mergeWitnessedCharacterNames(double,body),double)
 for(const patch of [
  {sources:['source','body'] as WizardCandidate['sources'],sourceArtifactIds:['a']},{sourceArtifactIds:['a']},
  {selected:false},{id:'manual'},{kind:'scene' as const},{aliases:Array.from({length:WIZARD_ALIAS_LIMIT},(_,i)=>'警员'+i)},
  {evidenceUnitIds:Array.from({length:200},(_,i)=>'evidence'+i)},
 ]){
  const probes=[{...anonymous,...patch},officer]
  assert.deepEqual(mergeWitnessedCharacterNames(probes,named),probes)
 }
})

test('692: a longer dotted surname and an independently acting descriptor cannot count as a second attestation',()=>{
 for(const [pair,body] of [
  [[primary,typo],chapters(cited.replace(full,full+'·秋水'),full)],
  [[anonymous,officer],chapters(apposition+'·秋水正在值班。',apposition+'正在巡逻。')],
  [[anonymous,officer],[...named,...chapters('银眸警官向'+apposition+'点头示意。')]],
  [[anonymous,officer],[...named,...chapters(apposition+'一边走一边询问那位银眸警官。')]],
 ] as [WizardCandidate[],{content:string}[]][]){
  assert.deepEqual(mergeWitnessedCharacterNames(pair,body),pair)
 }
})

test('692: independent nearby modifiers and a standalone quoted epithet do not become additional bearers',()=>{
 const main=person(full,['星之行者',alias]),rare=person(variant,['“星之行者”'+variant,alias])
 const list=[main,rare,officer,anonymous]
 const earlier='“星之行者”'+full+'从楼梯走下。人们让开道。“星之行者”'+full+'回到自己的座位。'
 const meeting='“星之行者”'+variant+'和王国首相阿吉·安东等人。'+('铜钟敲了几下。'.repeat(70))+'“星之行者”'+full+'当即起身道：“赞成。”'
 for(const body of [
  chapters(earlier,'“星之行者”方正的脸庞。',meeting),
  chapters(earlier,'“星之行者”方正的脸庞。新任部长阿吉·安东也站了起来。',meeting),
  chapters(earlier,'“星之行者”方正的脸庞转向另一个人。',meeting.replace('王国首相','新任首相')),
  chapters(earlier,'“星之行者”方正的脸庞。',meeting.replace('起身道：“赞成。”','起身道：“另一个议题呢？”')),
 ]){
  const result=mergeWitnessedCharacterNames(list,body)
  assert.deepEqual(result.map(c=>c.name),[full,officer.name,anonymous.name])
  assert.deepEqual(result[0].aliases,['星之行者',alias,variant,'“星之行者”'+variant])
 }
})

test('692: one officer can speak as an unnamed character before a full apposition and later abbreviated narration',()=>{
 const list=[anonymous,officer]
 const story='银眸警官表情严肃地回答：“是的。”\n因为银眸警官苏洛·钱德提供的证据，线索得到了确认。\n银眸警官苏洛·钱德不见愤怒也不见微笑。\n银眸警官苏洛没有往前。\n银眸警官苏洛安静听完。'
 const result=mergeWitnessedCharacterNames(list,chapters(story))
 assert.deepEqual(result.map(c=>c.name),[officer.name])
 assert.deepEqual(mergeWitnessedCharacterNames(result,chapters(story)),result)
 for(const separate of [
  '银眸警官表情严肃地回答：“是的。”\n银眸警官苏洛·钱德低声说：“不对。”',
  '银眸警官问道：“那你呢？”\n苏洛认真地答道：“知道了。”',
  '银眸警官站起身来。\n苏洛向他道谢。',
 ])assert.deepEqual(mergeWitnessedCharacterNames(list,[...named,...chapters(separate)]),list)
})

test('692: immediate qualification, a comma-delimited admission and direct exchanges still block the merge',()=>{
 const list=[primary,typo],first=title+full,other=title+variant
 for(const text of [
  first+'来到河畔。另一位'+other+'站在街口。',
  first+'来到河畔。'+other+'，其实是冒牌的。',
  first+'来到河畔。'+other+'，他是前任。',
  first+'：“你认识我吗？”\n'+other+'：“认识。”',
 ])assert.deepEqual(mergeWitnessedCharacterNames(list,chapters(text,full)),list)
})

test('692: a roster surname that only prefixes a different surname cannot witness an apposition',()=>{
 const list=[anonymous,officer]
 const body=chapters('银眸警官苏洛·钱德斯来了。银眸警官苏洛·钱德斯离开。')
 assert.deepEqual(mergeWitnessedCharacterNames(list,body),list)
 assert.deepEqual(mergeWitnessedCharacterNames(list,[...named,...body]),list)
})

test('692: explicit kinship rules out a spelling variant even across separate sentences',()=>{
 const list=[primary,typo]
 for(const kin of ['是他的弟弟','是她的姐姐','正是他的亲哥哥','是他同父异母的兄弟']){
  const body=chapters('“星之行者”艾瑞斯·安川来了。“星之行者”艾芮斯·安川'+kin+'。','艾瑞斯·安川到达。')
  assert.deepEqual(mergeWitnessedCharacterNames(list,body),list)
 }
})

test('692: preceding kinship or another bearer rules out a shared identity',()=>{
 const list=[primary,typo]
 for(const prefix of ['他的弟弟','她的姐姐','他的亲哥哥','他的同父异母的兄弟','另一名']){
  const body=chapters('“星之行者”艾瑞斯·安川来了。'+prefix+'“星之行者”艾芮斯·安川也来了。','艾瑞斯·安川到达。')
  assert.deepEqual(mergeWitnessedCharacterNames(list,body),list)
 }
 const other=chapters('“星之行者”艾瑞斯·安川来了。“星之行者”艾芮斯·安川是另一名信使。','艾瑞斯·安川到达。')
 assert.deepEqual(mergeWitnessedCharacterNames(list,other),list)
})

test('692: a missing secondary alias requires three full quoted attestations across chapters with the same title on the main candidate',()=>{
 const keeper=person(full,['星之行者',alias]),rare=person(variant)
 const list=[keeper,rare]
 const head='“星之行者”'+full,tail='“星之行者”'+variant
 const hearing=tail+'和王国首相阿吉·安东等人。'+('铜钟响起。'.repeat(100))+head+'当即起身道：“开始。”'
 const earlier=head+'！'+head+'“携”着信封。'
 const body=chapters(earlier,head+'磁性的声音。',hearing)
 const result=mergeWitnessedCharacterNames(list,body)
 assert.deepEqual(result,[{...keeper,aliases:['星之行者',alias,variant],chapterCount:3}])
 assert.deepEqual(mergeWitnessedCharacterNames(result,body),result)
 assert.deepEqual(mergeWitnessedCharacterNames([rare,keeper],chapters(earlier,hearing)).map(c=>c.name),[full])
 for(const insufficient of [
  chapters(head+'！',hearing),chapters(earlier+hearing),chapters(earlier,head+'！',tail+'来了。'),
  chapters(earlier,hearing,variant+'出现。'),chapters(earlier,hearing,'“星之行者”丰澜·江岸到了。'),
  chapters(earlier,hearing.replace('和王国','是他的弟弟。和王国')),chapters(earlier,hearing.replace(tail,'另一位'+tail)),
  chapters(earlier,hearing.replace(full,full+'斯')),
 ])assert.deepEqual(mergeWitnessedCharacterNames(list,insufficient),list)
 for(const others of [[primary,rare],[keeper,rare,person('王遥',['星之行者'])]]){
  assert.deepEqual(mergeWitnessedCharacterNames(others,body),others)
 }
})
