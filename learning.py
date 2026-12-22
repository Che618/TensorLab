"""受控阈值候选及生成预算近邻基线，纯标准库。"""
import json,math,statistics,hashlib,os,sys
from pathlib import Path
from collections import Counter
def propose(runs,policy):
    base=policy.get('threshold',1.25)
    cut=int(len(runs)*.7)
    def samples(group):
        return [s for r in group for s in r['steps'] if s.get('hit') and s.get('estimatedRead') is not None and s.get('estimatedBuild',0) and s.get('ms',0)>0]
    dev,hold=samples(runs[:cut]),samples(runs[cut:])
    if len(dev)<12 or len(hold)<6:return dict(passed=False,message='可用样本不足。请多次运行相同任务，至少需要开发段 12 个、验证段 6 个已有历史耗时的命中节点。',development=len(dev),validation=len(hold))
    def loss(data,threshold):
        return sum(s['estimatedBuild'] if s['estimatedRead']>threshold*s['estimatedBuild']+.2 else s['ms'] for s in data)
    new=min([base,1.05,1.15,1.5,2.0],key=lambda x:loss(dev,x))
    before=loss(hold,base);after=loss(hold,new)
    passed=after<before*.98 and new!=base
    return dict(passed=passed,message='留出集估算通过，等待人工核验' if passed else '留出集预计降幅未超过 2%，保留当前版本',development=len(dev),validation=len(hold),threshold=new,previous=base,before_ms=before,after_ms=after)
def strategy(c,d,pol,cfg):
    from supply import uid,enc,log
    op=d['op']
    if op=='propose':
        blocked={x[0] for x in c.execute('SELECT k FROM blocked')}
        rejected={x[0] for x in c.execute("SELECT tid FROM event WHERE kind='feedback' AND json_array_length(detail,'$.keys')>0")}
        runs=[json.loads(x[0]) for x in c.execute('SELECT manifest FROM runs ORDER BY rowid DESC LIMIT 1000')][::-1]
        usable=[r for r in runs if r['id'] not in rejected and not any(s['key'] in blocked for s in r['steps'])]
        res=propose(usable,cfg)
        if res['passed']:
            v='auto-'+uid()[:10];res['candidate']=v
            c.execute('INSERT INTO policy VALUES(?,?,?)',(v,enc(dict(cfg,threshold=res['threshold'],parent=pol['ver'])),'estimated'))
        log(c,'policy','estimate',res)
        return res
    if op=='publish':
        v=d['version']
        row=c.execute("SELECT settings FROM policy WHERE ver=? AND status='estimated'",(v,)).fetchone()
        if not row or json.loads(row[0]).get('parent')!=pol['ver']:raise ValueError('请重新评估')
    elif op=='rollback':
        v=cfg.get('parent')
        if not c.execute("SELECT 1 FROM policy WHERE ver=? AND status='archived'",(v,)).fetchone():raise ValueError('无上一版本')
    else:raise ValueError('不支持的操作')
    c.execute("UPDATE policy SET status='archived' WHERE status='active'")
    c.execute("UPDATE policy SET status='active' WHERE ver=?",(v,))
    log(c,'policy',op,dict(target=v,previous=pol['ver']))
    return dict(message='当前版本 '+v,passed=False)
def features(q):
    return [math.log1p(len(q)),math.log1p(sum(x.isdigit() for x in q)),math.log1p(q.count('？')+q.count('?')),int(any(x in q for x in ('证明','详细','推导','解释')))]
def estimate(q,version):
    if not version.startswith('knn-') or not version.replace('-','').isalnum():raise ValueError('请配置 knn 估计器或自定义 adapters.py')
    raw=(Path(__file__).parent/'records'/(version+'.json')).read_bytes()
    if 'knn-'+hashlib.sha256(raw).hexdigest()[:16]!=version:raise ValueError('估计器版本校验失败')
    x=features(q)
    return int(statistics.median(b for _,b in sorted((math.dist(x,z),b) for z,b in json.loads(raw))[:5]))
def train(items):
    rows=[]
    for x in items:
        b=x['b0'];first=x['initial'];low=x.get('reduced',[])
        if type(b)!=int or b<=0 or len(first)!=3:raise ValueError('初始预算或采样数量不符')
        if not any(r['ok'] is True for r in first):continue
        if len(low)!=5 or len({r['budget'] for r in low})!=5 or not all(type(r['budget'])==int and 0<r['budget']<b for r in low):raise ValueError('需要 5 档较低预算')
        valid=[(r['output_tokens'],r['budget']) for r in low if r['ok'] is True]
        if any(type(n)!=int or n<=0 for n,_ in valid):raise ValueError('输出长度无效')
        rows.append([features(x['question']),min(valid)[1] if valid else b])
    if len(rows)<5:raise ValueError('至少需要 5 个有成功轨迹的训练样本')
    raw=json.dumps(rows).encode();v='knn-'+hashlib.sha256(raw).hexdigest()[:16]
    p=Path(__file__).parent/'records';p.mkdir(exist_ok=True)
    (p/(v+'.json')).write_bytes(raw)
    return v
if __name__=='__main__':print(train(json.loads(Path(sys.argv[1]).read_text('utf-8-sig'))))
