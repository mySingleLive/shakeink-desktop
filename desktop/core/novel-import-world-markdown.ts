// Only generated world prose goes through this pass. Never guess the target
// of an unfinished edge or interpret a directive, link or arbitrary markup.
function delimiters(kind:string,line:string){
 if(/^(?:flowchart|graph)\s+(?:LR|TD|TB|BT|RL)$/.test(kind)){
  // A valid Mermaid subroutine uses double brackets on both sides.
  return line.replace(/(\b[A-Za-z]\w*\["[^"\[\]<>]{1,160}"\])\](\s*)$/u,'$1$2')
   .replace(/(\b[A-Za-z]\w*\["[\p{L}\p{N}· ]{1,80})"([\p{L}\p{N}· ]{1,80}"\])/gu,'$1#quot;$2')
 }
 if(kind==='sequenceDiagram')return line.replace(/^(\s*[\p{L}\p{N}_]+--?>>[\p{L}\p{N}_]+)：/u,'$1: ')
 if(kind==='block'||kind==='block-beta')return line.replace(/^(\s*[A-Za-z]\w*\["[^"\[\]<>]{1,160}") +\](\s*)$/u,'$1]$2')
 return line
}

// A titled key-value list is not block syntax. Convert only a complete,
// bounded list of plain labels, preserving all labels in their original order.
function repair(lines:string[],open:number,end:number){
 const kind=lines[open+1]?.trim()
 for(let i=open+2;i<end;i++)lines[i]=delimiters(kind,lines[i])
 if(end-open<5||end-open>36||kind!=='block'||lines[end-1].trim()!=='end')return
 const title=/^ +block +(.+)$/.exec(lines[open+2])?.[1].trim()
 const labels=lines.slice(open+3,end-1).map(s=>s.trim())
 const literal=(s:string)=>/^[\p{L}\p{N} 、，：:；。·（）-]{1,160}$/u.test(s)
 if(!title||!literal(title)||!labels.every(s=>literal(s)&&/^[^:：]+[:：] *[^ :：]/u.test(s)))return
 lines[open+1]='block-beta'
 lines[open+2]='columns 1'
 for(const [j,label] of [title,...labels].entries())lines[open+3+j]='row'+j+'["'+label+'"]'
}

export function normalizeWorldDiagrams(text:string):string{
 if(!text.includes('```mermaid')&&!text.includes('<block-beta>'))return text
 const lines=text.split('\n')
 let fence='',open=-1,restored=-1
 for(let i=0;i<lines.length;i++){
  const line=lines[i]
  if(!fence){
   // Some generated wireframes open with a standalone XML-like marker
   // and close with a Markdown fence. Only accept plain, distinct nodes.
   if(line==='<block-beta>'&&restored<0&&/^columns [1-9]$/u.test(lines[i+1]??'')){
    const names=new Set<string>()
    let j=i+2
    for(;j<lines.length&&j<i+34;j++){
     const name=/^([A-Za-z]\w{0,30})\["[\p{L}\p{N} 、，：:；。·（）-]{1,160}"\]$/u.exec(lines[j])?.[1]
     if(!name||names.has(name))break
     names.add(name)
    }
    if(names.size>=2&&lines[j]==='```'&&(!lines[j+1]||/^#{1,6} /u.test(lines[j+1]))){
     restored=i;i=j;continue
    }
   }
   const mark=/^ {0,3}(`{3,}|~{3,})/.exec(line)
   if(mark){fence=mark[1];open=line==='```mermaid'?i:-1}
   continue
  }
  if(!line.trim().startsWith(fence)||!/^ {0,3}(`+|~+)\s*$/.test(line))continue
  fence=''
  if(open>=0&&line==='```')repair(lines,open,i)
 }
 if(restored>=0&&!fence)lines[restored]='```mermaid\nblock-beta'
 return lines.join('\n')
}
