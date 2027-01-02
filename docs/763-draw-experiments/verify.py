"""Offline proof of request, first-read, length, blind-review and version accounting."""
from collections import defaultdict,Counter
from fractions import Fraction
import csv
import hashlib
import json
from pathlib import Path
from statistics import mean
import re

HERE=Path(__file__).resolve().parent
DOCS=HERE.parent
LIMITS={'A':(300,800),'B':(900,1600),'C':(1800,3000)}
ANGLES={'沉浸氛围','情节推进','人物张力'}
TAGS=['动作和对白节拍规整','铺垫与回应衔接紧密','细节按固定方式铺陈','判断与细节相互解释','转折与收尾过于整齐','其他原始标题']

def require(ok,key):
    if not ok:
        raise ValueError(key)

def read(name):
    with (DOCS/name).open(encoding='utf8',newline='') as f:
        return list(csv.DictReader(f))

def eligibility(g,n,m,display,status,hard):
    low=m is not None and display is not None and m*10<3*n and display<30
    valid=LIMITS[g][0]<=n<=LIMITS[g][1] and status!='incomplete'
    return low,valid,low and valid and status=='ready' and hard==0

def boundary():
    for m,n,display,state,hard,ok in [
        (300,1000,30,'ready',0,False),(360,1201,30,'ready',0,False),
        (None,1210,None,'ready',0,False),(0,1180,0,'incomplete',0,False),
        (0,899,0,'ready',0,False),(0,1601,0,'ready',0,False),
        (0,900,0,'ready',0,True),(0,1600,0,'ready',0,True),
        (None,0,None,'needs_review',2,False),(0,900,0,'ready',1,False),(0,900,0,'needs_review',0,False)]:
        require(eligibility('B',n,m,display,state,hard)[2]==ok,'边界')

def rates(r):
    g=r['样本']
    n=int(r['全文字符'])
    hard=int(r['硬错误'])
    state=r['候选状态']
    require(n>=0 and hard>=0 and state in {'ready','needs_review','incomplete'},'候选')
    require((n==0)==(r['首检状态']=='空稿未送检'),'空稿')
    if r['首检状态']=='已完成':
        m=int(r['标记字符'])
        v=r['面板AI率']
        require(v.endswith('%') and 0<=m<=n,'首检')
        display=Fraction(v[:-1])
        require(display*10==(m*2000+n)//(n*2),'面板舍入')
        score=Fraction(100*m,n)
    else:
        require(r['首检状态'] in ('检测失败','生成未完成','空稿未送检'),'缺稿')
        require(not r['标记字符'] and not r['面板AI率'] and not r['分数通过'],'缺检')
        display=m=score=None
    flags=eligibility(g,n,m,display,state,hard)
    if m is not None:
        require(r['分数通过']==('是' if flags[0] else '否'),'分数')
    return (score,*flags)

def summarize(name,items):
    items=list(items)
    scores=[x[0] for x in items if x[0] is not None]
    print(name,str(len(scores))+'/'+str(len(items)),
          f'{float(mean(scores)):.2f}%' if len(scores)==len(items) and items else '缺检',
          *(sum(x[i] for x in items) for i in [1,2,3]))

def main():
    boundary()
    history={}
    for file,v,tag in [('756-model-readings.csv','moon0','moon0'),('757-draw-readings.csv','v23','word23'),('762-draw-readings.csv','v14','prev14')]:
        group={}
        for r in read(file):
            if r['版本']!=v:continue
            key=(tag,r['样本'],r['角度'])
            require(key not in history,key)
            group[key]=rates(r)
            history[key]=r['正文摘要SHA256前12位']
        require(set(group)=={(tag,g,a) for g in LIMITS for a in ANGLES},v)
        summarize(tag,group.values())
    builds={}
    allowed={'src/lib/services/'+x+'.ts' for x in ('chapter','chapter-draw','draw-material','first-draw')}
    allowed.update(['tests/unit/first-draw.test.ts','tests/integration/chapter-draw-model-resolution.test.ts'])
    for b in read('763-draw-experiments/builds.csv'):
        p=b['实现']
        require(p not in builds and re.fullmatch(r'p[0-9]+',p),p)
        patch=(HERE/(p+'.patch')).read_bytes()
        require(hashlib.sha256(patch).hexdigest()==b['补丁SHA256'] and int(b['通过用例'])>0,p)
        files=re.findall(r'^diff --git a/(.+?) b/(.+)$',patch.decode(),re.M)
        require(files and all(a==z and a in allowed for a,z in files),p)
        builds[p]=b
    config=json.loads((HERE/'policies.json').read_text())
    for v,f in config.items():
        b=builds[f['build']]
        require(f['patch']==b['补丁SHA256'] and f['sha']==b['实验程序SHA256'],v)
        require(f['calls']==(7 if f['build'] in {'p5','p8','p10'} else 6) and 'matter' in f['policy'],v)
        if f['build']=='p10':
            require(f['policy']['refStyle'] is True,v)
        require(f.get('writer','k3.2-flash') in {'k3.2-flash','deepseek-flash'},v)
    signatures={(f["build"],f.get("writer","k3.2-flash"),json.dumps(f["policy"],sort_keys=True)) for f in config.values()}
    require(len(signatures)==len(config),'重复策略')
    ledger=read('763-draw-requests.csv')
    require(0<len(ledger)<=1600,'总额')
    stages=defaultdict(list)
    sequence={}
    for i,r in enumerate(ledger,1):
        require(i==int(r['请求序号']),i)
        stages[r['版本'],r['组']].append(r['阶段'])
        if r['阶段']=='生成':sequence.setdefault((r['版本'],r['组']),i)
    batches={}
    for b in read('763-draw-experiments/batches.csv'):
        key=v,g=b['版本'],b['组']
        require(key not in batches and g in LIMITS and b['实现']==config[v]['build'],key)
        planned=config[v]['calls']
        require(int(b['预留'])==planned and len(stages[key])==int(b['外发'])<=planned,key)
        require(stages[key]==['取材']*(planned-6)+['生成']*3+['首检']*(len(stages[key])-planned+3),key)
        require(0<=int(b['有响应头'])<=len(stages[key]),key)
        fingers=[b['写作摘要'+s] for s in '甲乙丙']
        encoded=json.dumps(config[v],ensure_ascii=False,sort_keys=True,separators=(',',':')).encode()
        require(hashlib.sha256(encoded).hexdigest()==b['版本配置SHA256'],key)
        require(fingers==sorted(fingers) and len(set(fingers))==3 and all(re.fullmatch('[0-9a-f]{16}',x) for x in fingers),key)
        batches[key]=b
    require(set(batches)==set(stages) and {v for v,g in batches}==set(config),'批次')
    require(sum(int(b['预留']) for b in batches.values())<=1600,'预留总量')
    planning={}
    for r in read('763-draw-experiments/materials.csv'):
        key=v,g=r['版本'],r['组']
        require(key not in planning and key in batches and config[v]['calls']==7,key)
        build=r['实现']
        require(build==batches[key]['实现'] and build in {'p5','p8','p10'},key)
        attached=int(r['附加提示份数'])
        parts=r['位置'].split()
        require(len(parts)==int(r['建议条数']) and attached==(3 if parts else 0),key)
        require(re.fullmatch('[0-9a-f]{64}',r['提示SHA256']) if parts else not r['提示SHA256'],key)
        previous=(0,0)
        for item in parts:
            address,_,span=item.partition('/')
            dimension=3 if build=='p10' else 2
            require(len(address.split('.'))==dimension and all(re.fullmatch('[1-9][0-9]*',n) for n in address.split('.')),key)
            current=tuple(map(int,address.split('.')))
            require(current>previous,key)
            previous=current
            if build=='p8':
                a,b=map(int,span.split('-'))
                require(1<=a<b,key)
            elif build=='p10':
                require(span in {'贯穿','新发现','指定动作'},key)
            else:
                require('/' not in item,key)
        planning[key]=bool(parts)
    require(set(planning)=={k for k in batches if config[k[0]]['calls']==7},'取材覆盖')
    print('带入三稿',sum(planning.values()),'分析',len(planning))
    pairs=identical=0
    for v,f in config.items():
        if f.get('writer')!='deepseek-flash' or f.get('independent'):continue
        left='v'+str(int(v[1:])-1)
        require(left in config,v)
        require(config[left].get('writer')=='k3.2-flash' and config[left]['build']==f['build'] and config[left]['policy']==f['policy'],v)
        for g in LIMITS:
            if (v,g) not in batches or (left,g) not in batches: continue
            pairs+=1
            same=all(batches[v,g]['写作摘要'+s]==batches[left,g]['写作摘要'+s] for s in '甲乙丙')
            if same:identical+=1
    print('成对批次',pairs,'三稿提示摘要相同',identical)
    bybatch=defaultdict(dict)
    hashes=set(history.values())
    sent=Counter()
    nonempty=Counter()
    for r in read('763-draw-readings.csv'):
        k=v,g=r['版本'],r['样本']
        a=r['角度']
        require(k in batches and a in ANGLES and a not in bybatch[k],(k,a))
        b=batches[k]
        require(r['批次总请求数']==b['外发'] and r['批次失败数']==b['缺首检'],k)
        require(int(r['批次规划请求数'])==config[v]['calls']-6,k)
        require(r['实现']==b['实现'] and r['成文模型']==config[v].get('writer','k3.2-flash'),k)
        h=r['正文摘要SHA256前12位']
        require((h not in hashes or r['首检状态']=='空稿未送检') and re.fullmatch('[a-f0-9]{12}',h),h)
        hashes.add(h)
        history[v,g,a]=h
        info=rates(r)
        require(r['字数合规']==('是' if info[2] else '否') and r['同时通过']==('是' if info[3] else '否'),(k,a))
        n=int(r['全文字符'])
        if n:
            require(1<=int(r['最长行字数'])<=n<=int(r['非空行数'])*int(r['最长行字数']),(k,a))
        else:
            require(r['最长行字数']==r['非空行数']=='0' and info[0] is None and not info[3],(k,a))
        if info[0] is not None:
            counts=[int(r[t]) for t in TAGS]
            require(min(counts)>=0 and sum(counts)==int(r['标记字符']),(k,a))
        else:
            require(all(not r[t] for t in TAGS),(k,a))
        nonempty[k]+=int(n>0)
        sent[k]+=int(r['首检状态'] in ('已完成','检测失败'))
        bybatch[k][a]=info
    require(set(bybatch)==set(batches),'三稿覆盖')
    for key,vals in bybatch.items():
        require(set(vals)==ANGLES and stages[key].count('首检')==sent[key],key)
        minimum=nonempty[key]+sum(x[0] is not None for x in vals.values())+int(planning.get(key,False))
        require(int(batches[key]['有响应头'])>=minimum,key)
        require(sum(x[0] is None for x in vals.values())==int(batches[key]['缺首检']),key)
    seen=set()
    repeats=[]
    for v,g in sorted(batches,key=sequence.get):
        signature=(config[v].get('writer','k3.2-flash'),g,*(batches[v,g]['写作摘要'+s] for s in '甲乙丙'))
        if signature in seen:repeats.append((v,g))
        seen.add(signature)
    print('同写手同提示后续批次',len(repeats))
    print('各组同时过线的完整批数', {g:sum(all(q[3] for q in rows.values()) for (_,k),rows in bybatch.items() if k==g) for g in LIMITS})
    for g in LIMITS:
        summarize(g+' 同写手同提示首批',[x for k,row in bybatch.items() if k not in repeats and k[1]==g for x in row.values()])
    reviews=defaultdict(list)
    reviewed=set()
    for r in read('763-draw-review.csv'):
        k=v,g,a=r['版本'],r['组'],r['角度']
        require(k not in reviewed and history[k]==r['正文摘要SHA256前12位'],k)
        bits=list(r.values())[4:9]
        require(len(bits)==5 and set(bits)<={'0','1'} and r['盲评依据'].strip(),k)
        reviewed.add(k)
        reviews[v,g].append(list(map(int,bits)))
    require(all(len(rows)==3 for rows in reviews.values()),'盲评覆盖')
    for g in LIMITS:
        sample=[key for key in reviewed if key[1]==g and key[0] in config]
        print('新稿盲评',g,len(sample),[sum(t[i] for (v,h),rows in reviews.items() if v in config and h==g for t in rows) for i in range(5)])
    print('请求',len(ledger),dict(Counter(r['阶段'] for r in ledger)),'批次',len(batches),'盲评',len(reviewed))
    passed=[]
    for v in sorted(config,key=lambda x:int(x[1:])):
        if all((v,g) in bybatch for g in LIMITS):
            rows=[r for g in LIMITS for r in bybatch[v,g].values()]
            summarize(v,rows)
            if all(x[3] for x in rows):passed.append(v)
    for g in [*LIMITS,'全部']:
        summarize(g,[item for (_,group),batch in bybatch.items() if group==g or g=='全部' for item in batch.values()])
    require(set(config)=={f'v{i}' for i in range(1,193)},'版本清单')
    require(all(b['外发']==b['有响应头'] for b in batches.values()),'最终响应头')
    require(len(batches)==256 and len(reviewed)==378,"最终批次和盲评覆盖")
    require(sum(int(b['预留']) for b in batches.values())==1600,'最终预留')
    require(all((v,'A') in bybatch for v in config),'短章覆盖')
    require(all(((v,'B') in bybatch)==((v,'C') in bybatch) for v in config),'完整版本')
    require(all((v,g,a) in reviewed for v in config if (v,'C') in bybatch for g in LIMITS for a in ANGLES),'完整版本盲评')
    require(all((v,g,a) in reviewed for v in ('moon0','prev14') for g in LIMITS for a in ANGLES),'基线盲评')
    require(all((v,g,a) in reviewed for (v,g),items in bybatch.items() for a,x in items.items() if x[1]),'过线稿盲评')
    print('同版九稿全部通过',passed or '无')

if __name__=='__main__':main()
