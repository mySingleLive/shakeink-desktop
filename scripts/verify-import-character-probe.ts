// Private, paid diagnostic only. A later successful dispatch can mask an initial failure.
export function failedCharacterSample<T extends {kind:string;candidateId?:string;attempts:number;state:string}>(tasks:T[],selected:Set<string>,count:number):T[]{
 const eligible=tasks.filter(t=>t.kind==='entity'&&t.state==='done'&&t.candidateId&&selected.has(t.candidateId)&&t.attempts>0)
 if(!Number.isInteger(count)||count<1||count>20||count>eligible.length||new Set(eligible.map(t=>t.candidateId)).size!==eligible.length)throw Error('sample')
 return Array.from({length:count},(_,i)=>eligible[Math.floor(i*eligible.length/count)])
}
