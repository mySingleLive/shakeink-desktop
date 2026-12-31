import type {JSONSchema7} from '@ai-sdk/provider'
import {importFactFields,IMPORT_RELIABILITIES} from '../core/novel-import-semantics'
import type {ImportAiRequest} from '../shared/novel-import'

const object=(properties:Record<string,JSONSchema7>,required=Object.keys(properties)):JSONSchema7=>({type:'object',properties,required,additionalProperties:false})
const array=(items:JSONSchema7,maxItems?:number,minItems=0):JSONSchema7=>({type:'array',items,minItems,...(maxItems?{maxItems}:{})})
const text=(maxLength?:number,minLength=0):JSONSchema7=>({type:'string',minLength,...(maxLength?{maxLength}:{})})
const integer=(minimum:number,maximum:number):JSONSchema7=>({type:'integer',minimum,maximum})

/** Only fixed panel keys and numerical bounds reach the provider schema.
 * The identity, original evidence and links are still checked locally. */
export function profileOutputSchema(request:ImportAiRequest):JSONSchema7|undefined{
 const {kind,entityTarget:target}=request
 const count=target?.evidenceOptions?.length
 if(!target||!count||(kind!=='character'&&kind!=='item'))return
 const literal=object({unitId:text(512,1),quote:text(undefined,1)})
 const evidence=array({anyOf:[object({optionIndex:integer(0,count-1)}),literal]},undefined,1)
 const fields:Record<string,JSONSchema7>=Object.fromEntries(importFactFields(kind,2).map(name=>[name,text()]))
 fields.reliability={type:'string',enum:[...IMPORT_RELIABILITIES]}
 if(kind==='item'){
  fields.aliases=array(text(50,1),10)
  fields.tags=array(text(20,1),8)
  fields.effects=array(object({name:text(100),description:text(2000,1)}),20)
 }else{
  // Bind the author's choice without transferring any free text.
  const roles=['PROTAGONIST','SUPPORTING','ANTAGONIST'].filter(role=>role===target.roleType)
  if(roles.length!==1)return
  fields.roleType={type:'string',enum:roles}
  fields.aliases=array(text(undefined,1))
  fields.personalityTags=array(text(30,1),20)
  fields.relationships=array(object({
   target:text(undefined,1),relation:text(6,1),description:text(500,1),characterId:text(512,1),
  },['target','relation','description']),50)
  fields.motivations=array(object({items:array(object({text:text(200,1),importance:integer(1,5)}),8,1)}),6)
  fields.beliefs=object({worldview:text(1000),values:text(1000),outlook:text(1000),other:text(1000)},[])
  fields.bigFive=object(Object.fromEntries(['openness','conscientiousness','extraversion','agreeableness','neuroticism'].map(key=>[key,integer(0,100)])))
  fields.arcStages=array(object({
   id:text(50,1),name:text(50,1),chapterIndex:{anyOf:[{type:'integer',minimum:0},{type:'null'}]},
   description:text(2000),tags:array(text(20,1),8),isDebut:{type:'boolean'},
   markers:array(object({kind:{type:'string',enum:['age','event','custom']},text:text(50,1)}),6),
   changes:array(object({dimension:text(50,1),before:text(500),after:text(500)}),12),
  },['id','name','chapterIndex']),50)
 }
 const required=kind==='character'?(target.segment?['roleType']:['roleType','bigFive']):[]
 const row=object({id:text(512,1),kind:{type:'string',enum:[kind]},name:text(undefined,1),
  origin:{type:'string',enum:['inferred']},text:text(),evidence,facts:object(fields,required)})
 return object({artifacts:array(row,1,1)})
}
