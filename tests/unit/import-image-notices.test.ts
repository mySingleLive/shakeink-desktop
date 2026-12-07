import assert from 'node:assert/strict'
import {test,beforeEach} from 'node:test'
import type {ImportImageStatus} from '../../desktop/service/import-image-queue-store'
import {importImageNoticeKind,importImagePillLabel,importImageProgress,resolveDockBottom,type DockRect,type DockObstacle} from '../../src/lib/desktop/import-image-queue'
import {useImportImageNotices,showImportImageNotice,collapseImportImageNotice,expandImportImageNotice,removeImportImageNotice,clearImportImageNotices} from '../../src/lib/desktop/import-image-notices'

/* docs/619 IIN-U*: pure helpers and the notice store behind the bottom-right dock. */
const s=(over:Partial<ImportImageStatus>={}):ImportImageStatus=>({state:'active',total:1505,done:1490,skipped:3,failed:0,pending:12,failures:[],...over})
const entries=()=>useImportImageNotices.getState().entries
beforeEach(()=>clearImportImageNotices())

test('IIN-U01: notice kind matches the former toast kinds',()=>{
 assert.equal(importImageNoticeKind(s()),'active')
 assert.equal(importImageNoticeKind(s({state:'paused',paused:'user'})),'paused-user')
 assert.equal(importImageNoticeKind(s({state:'paused',paused:'model',currentModelName:'新模型'})),'paused-model-current')
 assert.equal(importImageNoticeKind(s({state:'paused',paused:'model',currentModelName:null})),'paused-model')
 assert.equal(importImageNoticeKind(s({state:'finished'})),'finished')
 assert.equal(importImageNoticeKind(s({state:'none'})),null)
})

test('IIN-U02/U03: pill label and progress',()=>{
 assert.equal(importImagePillLabel('诡秘之主5',s()),'正在后台生成《诡秘之主5》的导入图片 1493 / 1505，点击展开')
 assert.equal(importImagePillLabel('',s()),'正在后台生成《未命名作品》的导入图片 1493 / 1505，点击展开')
 assert.equal(importImagePillLabel('诡秘',s({state:'paused',paused:'user'})),'已暂停后台生成《诡秘》的导入图片 1493 / 1505，点击展开')
 assert.equal(importImagePillLabel('诡秘',s({state:'paused',paused:'model'})),'图像模型配置已变化，《诡秘》的导入图片已暂停 1493 / 1505，点击展开')
 assert.equal(importImagePillLabel('诡秘',s({state:'finished',failed:12})),'《诡秘》导入图片已生成 1490 张，12 张未生成，点击展开')
 assert.equal(importImagePillLabel('诡秘',s({state:'finished'})),'《诡秘》导入图片已生成 1490 张，点击展开')
 assert.equal(importImageProgress(s({total:0,done:0,skipped:0})),0)
 assert.equal(importImageProgress(s({total:10,done:9,skipped:5})),1)
 assert.equal(importImageProgress(s({total:4,done:1,skipped:1})),.5)
})

/** A probe that reports any obstacle rectangle overlapping the asked rectangle. */
function probeOf(obstacles:DockObstacle[],viewportHeight=800){const calls:DockRect[]=[];return {calls,probe:(r:DockRect)=>{calls.push(r);return obstacles.filter(o=>o.top<viewportHeight-r.bottom&&o.top+o.height>viewportHeight-r.bottom-r.height)}}}
const base={viewportHeight:800,dockWidth:400,dockHeight:90}

test('IIN-U04/U05/U06: no obstacle stays at 16; one or stacked obstacles lift the dock above the highest',()=>{
 assert.equal(resolveDockBottom({...base,probe:probeOf([]).probe}),16)
 const one=probeOf([{top:700,height:88}]);assert.equal(resolveDockBottom({...base,probe:one.probe}),108);assert.equal(one.calls.length,2)
 const stacked=probeOf([{top:700,height:88},{top:630,height:60}])
 assert.equal(resolveDockBottom({...base,probe:stacked.probe}),178)
})

test('IIN-U07/U08/U09: a lift into the title bar keeps the last result; one that never clears keeps the first lift',()=>{
 assert.equal(resolveDockBottom({...base,probe:probeOf([{top:120,height:600}]).probe}),16,'would reach the title bar, first run')
 assert.equal(resolveDockBottom({...base,previous:108,probe:probeOf([{top:120,height:600}]).probe}),108,'keeps the last good result')
 let n=0;const always=(r:DockRect)=>{n++;return [{top:800-r.bottom-r.height-10,height:r.height+20}]}
 const first=resolveDockBottom({...base,probe:always});assert.equal(first,16+90+10+8,'first lift: 8 px above the first obstacle');assert.ok(n<=4,`probe called ${n} times`)
 assert.equal(resolveDockBottom({...base,previous:120,probe:always}),first,'first lift wins over the previous result')
 // Real layout (docs/619 iin-r2): composer at the bottom, panel controls above it; the column stays above the composer.
 const layered=probeOf([{top:798,height:142},{top:520,height:157},{top:345,height:157},{top:170,height:157}],940)
 assert.equal(resolveDockBottom({viewportHeight:940,dockWidth:400,dockHeight:118,probe:layered.probe}),150)
})

test('IIN-U10/U11: a collapsed notice stays collapsed while progress updates',()=>{
 showImportImageNotice('a','诡秘之主5',s());assert.equal(entries().length,1);assert.equal(entries()[0].collapsed,false)
 const seq=entries()[0].seq;collapseImportImageNotice('a');assert.equal(entries()[0].collapsed,true)
 showImportImageNotice('a','诡秘之主5',s({done:1491}));assert.equal(entries()[0].collapsed,true);assert.equal(entries()[0].status.done,1491);assert.equal(entries()[0].seq,seq)
 expandImportImageNotice('a');assert.equal(entries()[0].collapsed,false)
})

test('IIN-U12/U18: a kind change expands the notice in place and bumps seq',()=>{
 for(const next of [s({state:'paused',paused:'user'}),s({state:'paused',paused:'model',currentModelName:null}),s({state:'finished'})]){
  clearImportImageNotices();showImportImageNotice('x','前',s());showImportImageNotice('a','诡秘',s());showImportImageNotice('y','后',s())
  collapseImportImageNotice('a');const seq=entries()[1].seq
  showImportImageNotice('a','诡秘',next);const e=entries()[1]
  assert.equal(e.novelId,'a','same index');assert.equal(e.collapsed,false);assert.equal(e.kind,importImageNoticeKind(next));assert.ok(e.seq>seq)
 }
})

test('IIN-U13/U14/U15: none removes; every kind collapses (v4); a removed notice comes back expanded',()=>{
 showImportImageNotice('a','诡秘',s({state:'paused',paused:'user'}));collapseImportImageNotice('a');assert.equal(entries()[0].collapsed,true)
 showImportImageNotice('a','诡秘',s({state:'paused',paused:'user',done:1491}));assert.equal(entries()[0].collapsed,true,'same kind keeps it collapsed')
 showImportImageNotice('a','诡秘',s({state:'finished'}));assert.equal(entries()[0].collapsed,false,'a kind change opens it');collapseImportImageNotice('a');assert.equal(entries()[0].collapsed,true)
 removeImportImageNotice('a');assert.equal(entries().length,0)
 showImportImageNotice('a','诡秘',s({state:'finished'}));assert.equal(entries().length,1);assert.equal(entries()[0].collapsed,false)
 showImportImageNotice('a','诡秘',s({state:'none'}));assert.equal(entries().length,0)
})

test('IIN-U16/U17: two works are independent and keep their order; clear empties',()=>{
 showImportImageNotice('a','甲',s());showImportImageNotice('b','乙',s({done:10,total:120}))
 collapseImportImageNotice('a');assert.deepEqual(entries().map(e=>[e.novelId,e.collapsed]),[['a',true],['b',false]])
 clearImportImageNotices();assert.equal(entries().length,0)
})
