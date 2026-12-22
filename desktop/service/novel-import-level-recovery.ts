import {decodeImportContainer} from './novel-import-json-container'
import {decodeImportWorldContent} from '../core/novel-import-semantics'

/** Generated level systems only. No inferred names, levels, branches, scope
 * or form. Make only the editor's empty string/list defaults explicit. */
export function completeLevelContainers(encoded:string):string{
 let changed=false
 const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v)
 function fill(o:Record<string,unknown>,strings:string[],arrays:string[]){
  for(const k of [...strings,...arrays])if(!Object.hasOwn(o,k)){o[k]=strings.includes(k)?'':[];changed=true}
 }
 function nodes(input:unknown,depth=0){
  if(!Array.isArray(input)||depth>32)return
  for(const node of input)if(object(node)&&typeof node.name==='string'&&node.name.trim()){
   fill(node,['condition','description'],['aliases','tags','abilities','children'])
   nodes(node.children,depth+1)
  }
 }
 try{
  const value:unknown=decodeImportContainer(encoded)
  if(!object(value))return encoded
  fill(value,['description','rules'],['levels','pathways'])
  nodes(value.levels)
  if(Array.isArray(value.pathways))for(const path of value.pathways)if(object(path)&&typeof path.name==='string'&&path.name.trim()){
   fill(path,['description'],['aliases','tags','levels'])
   nodes(path.levels)
  }
  if(!changed)return encoded
  decodeImportWorldContent('LEVEL_SYSTEM',value)
  return JSON.stringify(value)
 }catch{return encoded}
}
