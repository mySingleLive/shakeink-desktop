/** Stops admission before draining real work; a boolean alone is not a flush. */
export class BusinessGate {
 private accepting=true
 private pending=new Set<Promise<unknown>>()
 private drain:Promise<void>|null=null
 private draining=false
 /** docs/617: `beforeDrain` stops work that must not hold a close (background images) before waiting for the rest. */
 constructor(private readonly hooks:{beforeDrain?:()=>Promise<void>}={}){}
 get closed(){return !this.accepting}
 run<T>(operation:()=>Promise<T>):Promise<T>{
  if(!this.accepting)return Promise.reject(Error('BUSINESS_CLOSED'))
  const work=Promise.resolve().then(operation)
  this.pending.add(work)
  void work.then(()=>this.pending.delete(work),()=>this.pending.delete(work))
  return work
 }
 close():Promise<void>{
  if(this.drain)return this.drain
  this.accepting=false;this.draining=true
  const pending=[...this.pending]
  this.drain=Promise.resolve().then(()=>this.hooks.beforeDrain?.()).catch(()=>undefined).then(()=>Promise.allSettled(pending)).then(()=>{this.draining=false})
  return this.drain
 }
 reopen(){
  if(this.draining)throw Error('BUSINESS_DRAINING')
  this.accepting=true;this.drain=null
 }
}
