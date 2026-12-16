import assert from "node:assert/strict"
import {test} from "node:test"
import {ComposerHistory} from "../../src/lib/desktop/composer-history"
test("input history recalls this conversation and restores its unfinished draft when moving forward",()=>{
 const history=new ComposerHistory()
 history.remember("a","第一条");history.remember("a","第二条")
 assert.equal(history.move("a",-1,"尚未发送"),"第二条")
 assert.equal(history.move("a",-1,"第二条"),"第一条")
 assert.equal(history.move("a",1,"第一条"),"第二条")
 assert.equal(history.move("a",1,"第二条"),"尚未发送")
 assert.equal(history.move("b",-1,"另一部作品"),"另一部作品")
})
test("editing a recalled entry preserves the edit as a draft and new sends reset traversal",()=>{
 const history=new ComposerHistory()
 history.remember("a","旧输入");history.move("a",-1,"未发")
 assert.equal(history.move("a",1,"已编辑的旧输入"),"已编辑的旧输入")
 history.remember("a","新输入")
 assert.equal(history.move("a",-1,"最新草稿"),"新输入")
 assert.equal(history.move("a",1,"新输入"),"最新草稿")
})
test("hydrating prior user messages seeds once; empty and consecutive duplicate inputs are ignored",()=>{
 const history=new ComposerHistory(2)
 history.seed("a",["一","二","三"]);history.seed("a",["过时服务器列表"])
 history.remember("a","");history.remember("a","三")
 assert.equal(history.move("a",-1,""),"三")
 assert.equal(history.move("a",-1,"三"),"二")
 assert.equal(history.move("a",-1,"二"),"二")
})
test("removing a withdrawn entry keeps recall on the remaining history and never returns the removed text",()=>{
 const history=new ComposerHistory()
 history.remember("a","U1");history.remember("a","U2")
 assert.equal(history.move("a",-1,""),"U2")
 assert.equal(history.move("a",-1,"U2"),"U1")
 history.remove("a","U2")
 // 遍历一遍全部历史，被移除的文本永不再出现
 let current=""
 const seen:string[]=[]
 for(let i=0;i<5;i++){current=history.move("a",-1,current);if(seen.at(-1)===current)break;seen.push(current)}
 assert.deepEqual(seen,["U1"])
 assert.equal(history.move("a",1,"U1"),"")
 assert.equal(history.move("b",-1,"另一部作品"),"另一部作品")
})
test("removing every occurrence and a missing entry leaves other histories untouched",()=>{
 const history=new ComposerHistory()
 history.remember("a","甲");history.remember("a","乙");history.remember("a","甲")
 history.remember("b","丙")
 history.remove("a","甲")
 assert.equal(history.move("a",-1,""),"乙")
 history.remove("a","不存在")
 history.remove("missing","乙")
 assert.equal(history.move("a",-1,"乙"),"乙")
 assert.equal(history.move("b",-1,""),"丙")
})
test("removing the last entry clears recall and restores the unfinished draft",()=>{
 const history=new ComposerHistory()
 history.remember("a","唯一")
 assert.equal(history.move("a",-1,"未发草稿"),"唯一")
 history.remove("a","唯一")
 assert.equal(history.move("a",-1,"唯一"),"唯一")
 assert.equal(history.move("a",-1,"新的未发草稿"),"新的未发草稿")
})
