import {Lexer,walkTokens} from 'marked'
import {CHARACTER_BIO_LIMIT,CHARACTER_DESCRIPTION_LIMIT} from '../../src/lib/ai/character-writing'
import type {ImportArtifact, ImportEvidence} from '../shared/novel-import'
import {IMPORT_SCENE_PROFILE_TEXT_FIELDS} from '../shared/novel-import-scene-links'

type Edit = {field:string; before:string; after:string}
const characterLimits:Record<string,number> = {
  age:50,gender:50,occupation:100,height:50,weight:50,build:50,faceShape:50,
  personality:CHARACTER_DESCRIPTION_LIMIT,appearance:2000,clothing:2000,tastes:2000,
  habits:500,dialogueStyle:1000,desires:2000,fears:2000,abilities:2000,backstory:5000,growthArc:5000,
}
const prose:Partial<Record<ImportArtifact['kind'],readonly string[]>> = {
  character:Object.keys(characterLimits),item:['appearance','acquisition'],scene:IMPORT_SCENE_PROFILE_TEXT_FIELDS,
  foreshadow:['setup','payoff'],goldenFinger:['trigger','limitation'],theme:['sellingPoints','targetAudience','synopsis'],
}
// Linked prose can repeat a claim, but editing its native structure or a
// quotation would require separate author review.
const readOnly:Partial<Record<ImportArtifact['kind'],readonly string[]>> = {
  character:['relationships','aliases','arcStages','beliefs','motivations','sampleDialogue','catchphrase','personalityTags'],
  item:['effects','aliases','tags'],
}
const valueOf=(a:ImportArtifact,key:string)=>key==='text'?a.text:a.facts[key]
const word=(s:string)=>s.length<=32&&/^[\p{L}\p{N}][\p{L}\p{N}\p{M}]*(?:[ ·][\p{L}\p{N}][\p{L}\p{N}\p{M}]*)*$/u.test(s)
const segmenter=new Intl.Segmenter('zh-CN',{granularity:'word'})

/** The caller additionally checks the revision, author decisions and field locks. */
export function canEditFact(a:ImportArtifact,field:string):boolean {
  if (a.origin!=='inferred'||['world','outline','narrative'].includes(a.kind)) return false
  if (field!=='text'&&!Object.hasOwn(a.facts,field)) return false
  const value=valueOf(a,field)
  if (!value?.trim()) return false
  if (field==='aliases') return a.kind==='character'&&!!aliases(value)?.length
  return (field==='text'||!!prose[a.kind]?.includes(field))&&!/^\s*[[{]/u.test(value)
}

// Do not mistake a succession rule for the birth order of the subject.
function succession(text:string,term:string,at:number) {
  return /[长次幼嫡庶][子女]$/u.test(term)&&/^继承(?:制|法)/u.test(text.slice(at+term.length))
}

/** Only zero, one, or ambiguous matters to the edit and protocol checks. */
export function positions(text:string,term:string) {
  const hits:number[]=[]
  if (!term) return hits
  for (let i=text.indexOf(term);i!==-1;i=text.indexOf(term,i+1)) {
    if (!succession(text,term,i)) hits.push(i)
    if (hits.length===2) break
  }
  return hits
}

function wholeWord(text:string,term:string,at:number) {
  const segments=segmenter.segment(text)
  const end=at+term.length
  return segments.containing(at)?.index===at&&(end===text.length||segments.containing(end)?.index===end)
}

// Never lift an assertion out of a question, a conjecture or a refutation.
// The refutation can itself be a later clause in the same quotation.
const uncertain=/[?？不没错假谣误谎猜]|并非|绝非|非但|未必|并未|从未|未曾|未经|未获|尚无|并无|否认|否定|毫无|无从|虚构|传说|传言|传闻|据说|听说|听闻|可能|或许|也许|似乎|大概|应该|如果|一旦|怀疑|推测|推断|以为|声称|难道|好像|恐怕|存疑|据称/u
const clauses=(q:string)=>q.split(/[。，,！!；;：:\n\r]/u).map(s=>s.trim().replace(/^[“‘「『"]+|[”’」』"]+$/gu,''))
const rank=/^[长次幼嫡庶][子女]$/u

/** The controller independently checks exact unit/quote provenance. Require
 * the named subject in the same clause as the fact, never just in the packet. */
export function hasFactWitness(a:ImportArtifact,term:string,evidence:readonly ImportEvidence[]):boolean {
  if (!a.name.trim()||!word(term)||a.name.includes(term)) return false
  let supported=false
  for (const {unitId,quote} of evidence) {
    if (!unitId.trim()||!quote.includes(term)||!quote.includes(a.name)) continue
    if (uncertain.test(quote)) return false
    for (const clause of clauses(quote)) {
      const name=clause.indexOf(a.name)
      if (name<0||!/^(?:在|而|这位|那位|至于)?$/u.test(clause.slice(0,name))) continue
      const start=name+a.name.length
      const [at,extra]=positions(clause,term)
      if (at===undefined||extra!==undefined||at<start||!wholeWord(clause,term,at)) continue
      const bridge=clause.slice(start,at).trim(), rest=clause.slice(at+term.length).trim()
      if (rank.test(term)) {
        // "他的弟弟是次子" and "他是次子的朋友" have different subjects.
        const predicate=bridge.match(/^(?:是|为|系|乃|就是|身为|作为|这位)/u)?.[0]
        if (!predicate||rest) continue
        const family=bridge.slice(predicate.length)
        if (!/[而但与是为乃或说称]/u.test(family)&&
          /^(?:家[里中]的?|[\p{L}·]{1,16}家(?:族)?(?:[里中])?的?|[\p{L}·]{1,16}的)?$/u.test(family)) supported=true
        continue
      }
      if (bridge.length>24||/说|认为|得知|提及|告诉|介绍|自称|看见|见到|误|像|扮|和|与|跟|以及|[他她它]|[的之].*(?:是|为|叫|任|有|当)/u.test(bridge)) continue
      if (/^(?:是|为|乃|系)/u.test(bridge)&&/^们?[的之]/u.test(rest)) continue
      if (bridge.startsWith('的')&&(bridge!=='的'||a.kind==='character'&&!/^(?:父亲|母亲|爸爸|妈妈)$/u.test(term))) continue
      // Require a predicate or explicit apposition directly after the name.
      if (/^(?:是|系|乃|为|就是|身为|作为|这位|那位|曾|担任|任|在|有|年|身|穿|戴|手|以|用|由|位于|拥有|拾|拿|叫|被称|绰号|又称|的)/u.test(bridge)) supported=true
    }
  }
  return supported
}

// A name or a family qualifier wrapped around the disputed word would
// mask occurrences of the same fact written without the qualifier.
function localTerm(s:string) {
  if (/^.+(?:[长次幼嫡庶][子女]|父亲|母亲)$/u.test(s)) return false
  return !Array.from(segmenter.segment(s)).some(({segment})=>/^(?:的|和|与|兼|兼任|同时|又|曾任|是|担任)$/u.test(segment))
}

// A literal text leaf must contain the edit. Reject nested code, quoted
// material, headings and links even when they also contain a text leaf.
const protectedTokens=new Set(['code','codespan','image','html','link','heading','blockquote','def'])
function markdownShape(value:string,term:string) {
  const shape:string[]=[]
  let found=false,blocked=false
  walkTokens(Lexer.lex(value),token=>{
    shape.push(token.type)
    if (protectedTokens.has(token.type)&&token.raw.includes(term)) blocked=true
    if (token.type==='text'&&!token.tokens&&positions(token.raw,term).length) found=true
  })
  return found&&!blocked?shape.join(' '):undefined
}

function replace(value:string,before:string,after:string) {
  const [at,extra]=positions(value,before)
  if (at===undefined||extra!==undefined||!wholeWord(value,before,at)) return
  const left=value.slice(0,at), right=value.slice(at+before.length)
  const lineBefore=left.slice(left.lastIndexOf('\n')+1), lineAfter=right.split('\n',1)[0]
  if (/[“‘「『][^”’」』]*$/u.test(lineBefore)||/[<>\[\]{}"\\]/u.test(lineBefore+lineAfter)) return
  const next=left+after+right
  if (!wholeWord(next,after,at)) return
  const shape=markdownShape(value,before)
  if (shape&&shape===markdownShape(next,after)) return next
}

function aliases(raw:string):string[]|undefined {
  try {
    const names:unknown=JSON.parse(raw)
    if (Array.isArray(names)&&names.every(name=>typeof name==='string'&&name.trim()===name&&name)) return names
  } catch { /* Invalid or ambiguous aliases must remain unchanged. */ }
}

// Require an explicit attribution to another unambiguous person, or a
// matching spouse title with a direct kinship statement incompatible with
// the subject's recorded sex. Mere co-occurrence is insufficient.
function removeAlias(a:ImportArtifact,term:string,evidence:readonly ImportEvidence[],artifacts:readonly ImportArtifact[]) {
  const names=aliases(a.facts.aliases)
  if (!names||names.filter(name=>name===term).length!==1||a.name.includes(term)) return
  const others:string[]=[]
  for (const row of [a,...artifacts]) {
    if (row.kind!=='character') continue
    if (row.id!==a.id) {
      const names=row.facts.aliases===undefined?[]:aliases(row.facts.aliases)
      if (!names||names.includes(term)||row.name===term||row.name===a.name) return
      others.push(row.name)
    }
    if (row.facts.relationships) {
      const links:unknown=JSON.parse(row.facts.relationships)
      if (!Array.isArray(links)||links.some(link=>typeof link?.target!=='string'||link.target.includes(term)||link.description?.includes(term))) return
    }
  }
  const named=(q:string,owner:string)=>clauses(q).some(s=>['别名','外号','化名','绰号'].some(label=>
    s===term+'是'+owner+'的'+label||s===owner+'的'+label+'是'+term||s===owner+label+term)||
    ['又称','又叫','也叫','人称','曾用名'].some(label=>s===owner+label+term))
  if ([...a.evidence,...evidence].some(e=>named(e.quote,a.name)||(e.quote.includes(term)&&uncertain.test(e.quote)))||
      ['text',...prose.character!].some(k=>valueOf(a,k)?.includes(term))) return
  const title=term.match(/^(.+?)(?:夫人|太太|妻子)$/u)?.[1]
  const family=title&&a.name.endsWith(title)&&/^(男|男性)$/u.test(a.facts.gender)&&a.name.slice(0,-title.length)
  const owners=others.filter(owner=>[...a.evidence,...evidence].some(e=>named(e.quote,owner)))
  if (owners.length>1||names.includes(owners[0])) return
  if (!evidence.some(({quote,unitId})=>{
    if (!unitId.trim()||!quote.includes(term)) return false
    if (owners.length===1) return named(quote,owners[0])
    if (!family) return false
    // The spouse's family name, title and kinship must form one apposition.
    const [prefix,tail,extra]=quote.split(term)
    return extra===undefined&&['太太','夫人','女士'].some(label=>prefix.endsWith('是'+family+label+'，'))&&
      /^[，、,](?:我|他|她)(?:亲爱的?|的)?(?:母亲|妈妈|母亲大人)(?:的|[，,。、；：…]|$)/u.test(tail)
  })) return
  return {...a,facts:{...a.facts,aliases:JSON.stringify(names.filter(name=>name!==term))}}
}

export function applyFactEdits(a:ImportArtifact,field:string,edits:readonly Edit[],evidence:readonly ImportEvidence[],
  artifacts:readonly ImportArtifact[]):ImportArtifact|undefined {
  if (!edits.length||edits.length>8||!edits.some(e=>e.field===field)) return
  const {before,after}=edits[0]
  if (!word(before)||edits.some(e=>!canEditFact(a,e.field)||e.before!==before||e.after!==after)) return
  try {
    if (field==='aliases') {
      if (edits.length===1&&!after) return removeAlias(a,before,evidence,artifacts)
      return
    }
    if (!word(after)||a.name.includes(before)||!localTerm(before)||!localTerm(after)||
        before.includes(after)||after.includes(before)||Math.abs(before.length-after.length)>8||
        before.length>after.length&&before.length>2&&Array.from(segmenter.segment(before)).length>1||
        /^(?:未知|未提及|不详|暂无|无|待定)$/u.test(after)||
        !hasFactWitness(a,after,evidence)) return
    const fields=new Set(edits.map(e=>e.field))
    if (fields.size!==edits.length||fields.has('aliases')) return
    const next={...a,facts:{...a.facts}}
    for (const key of fields) {
      const current=valueOf(a,key)
      if (current.trim()===before&&!['age','gender','occupation','height','weight','build','faceShape'].includes(key)) return
      const value=replace(current,before,after)
      if (!value) return
      if (key==='text') next.text=value
      else {
        if (a.kind==='character'&&value.length>characterLimits[key]) return
        next.facts[key]=value
      }
    }
    for (const key of ['text',...(prose[a.kind]??[]),...(readOnly[a.kind]??[])]) {
      if (positions(valueOf(next,key)??'',before).length) return
    }
    if (a.kind==='character'&&(Array.from(next.text).length>CHARACTER_BIO_LIMIT||
      /[\r\n\u2028\u2029#*`~_|<>[\]\\]|^\s*(?:[-+]|\d+[.)])\s/u.test(next.text)||
      (next.facts.personality?.length??0)>CHARACTER_DESCRIPTION_LIMIT)) return
    return next
  } catch { /* Invalid Markdown or relationship data is not safe to auto-edit. */ }
}
