"""TensorLab V8 本地服务。独立追加式实验记录，不迁移或写入 V7 数据库。"""
from contextlib import closing
from pathlib import Path
import json
import os
import sqlite3
import time
import uuid
import math
from budget import (MODEL, VERSION, REV, SPLITS, dataset, template, admit, identity,
                    features, predict, ESTIMATORS)
from recursive import (DEFAULT, BASE, METHODS, config, optimize, messages, LIMIT)
from purify import update, pair_eval, summarize, compare
from rsi import dump,digest,check

ROOT=Path(__file__).resolve().parent/'records'


def uid():
    return uuid.uuid4().hex[:16]


def connect():
    ROOT.mkdir(exist_ok=True)
    c=sqlite3.connect(ROOT/'v8.db')
    c.executescript("""
    CREATE TABLE IF NOT EXISTS objects(id TEXT PRIMARY KEY,kind TEXT,meta TEXT,body TEXT);
    CREATE INDEX IF NOT EXISTS catalog ON objects(kind);
    CREATE TABLE IF NOT EXISTS trials(job TEXT,seq INTEGER,body TEXT,PRIMARY KEY(job,seq));
    CREATE TABLE IF NOT EXISTS changes(seq INTEGER PRIMARY KEY,old TEXT,new TEXT,stamp REAL,reason TEXT);
    """)
    return c


def save(c,kind,key,meta,body):
    c.execute('INSERT INTO objects VALUES(?,?,?,?)',(key,kind,dump(meta),dump(body)))


def read(c,key,kind=None):
    r=c.execute('SELECT kind,body FROM objects WHERE id=?',(key,)).fetchone()
    check(r and (kind is None or kind==r[0]),'找不到对应版本或记录')
    return json.loads(r[1])


def listing(c,kind):
    return [dict(json.loads(row),id=k) for k,row in c.execute(
        'SELECT id,meta FROM objects WHERE kind=? ORDER BY rowid DESC',(kind,))]


def register(c,raw,name,synthetic=False):
    data=dataset(raw)
    key='D'+digest([REV,data])[:12]
    if c.execute('SELECT 1 FROM objects WHERE id=?',(key,)).fetchone():
        return key
    used=set()
    for d in listing(c,'data'):
        for tasks in read(c,d['id'],'data').values():
            for t in tasks:
                used.update(identity(t))
    for tasks in data.values():
        for t in tasks:
            check(not used.intersection(identity(t)), '与已有数据版本的来源或原文冲突，请隔离整份来源')
    save(c,'data',key,dict(name=name,counts={k:len(v) for k,v in data.items()},synthetic=synthetic,rev=REV),data)
    return key


def state(c):
    events=[dict(old=o,new=n,timestamp=t,reason=s) for o,n,t,s in c.execute(
        'SELECT old,new,stamp,reason FROM changes ORDER BY seq DESC')]
    active=events[0]['new'] if events else 'P0'
    return dict(active=active,events=events,datasets=listing(c,'data'),jobs=listing(c,'job'),
                studies=listing(c,'study'),singles=listing(c,'single'),models=listing(c,'model'),
                transfers=listing(c,'transfer'),defaults=DEFAULT,methods=METHODS,rev=REV,
                gateway=bool(os.getenv('LINGMOU_URL')),model=MODEL,version=VERSION)


def policy(c,k):
    return BASE if k=='P0' else read(c,k,'model')


def learning(c,d,data,active,cfg,seed):
    batch=d['batch']
    check(not any(x['batch']==batch for x in listing(c,'study')), '该版本已验证过候选。请换新批次，避免反复选择验证集')
    check(not any(x['batch']==batch and x['split']=='test' for x in listing(c,'job')), '该批已进入测试，不再用于模型选择')
    version='P'+str(len(listing(c,'study'))+1)
    archive={}
    allowed={t['task_id'] for t in data['train']}
    for meta in listing(c,'transfer'):
        if (meta['batch']==batch and meta['version']==active['id'] and meta['config']==cfg
                and meta['seed'] in (seed,seed+1)):
            for row in read(c,meta['id'],'transfer')['details'][1]:
                archive[(row['task_id'],row['seed'])]=row
    for item in listing(c,'single'):
        if (item['provider']=='offline' and not item['reused'] and item['batch']==batch
                and item['policy_version']==active['id'] and item['task_id'] in allowed):
            row=read(c,item['id'],'single')
            if (row['config']==cfg and row['seed'] in (seed,seed+1) and row['prediction']['estimator']=='ridge'
                    and row['model_version']==VERSION and row['attempts']):
                archive.setdefault((row['task_id'],row['seed']),row)
    a,p=update(data,batch,active,version,cfg,seed,time.time(),archive)
    if p:
        save(c,'model',version,dict(parent=active['id'],batch=batch,size=len(p['rows']),reason=a['reason']),p)
    base=dict(batch=batch,version=version,parent=active['id'],reason=a['reason'],seed=seed,
              config=cfg,timestamp=time.time(),before=a['report']['before'],after=a['report']['after'],
              cost=a.get('update_cost',a['report']['train']['total']),
              incremental=a.get('update_cost',a['report']['train']['total'])-a['report']['history_cost'],
              train_success=a['report']['train']['success'],train_tasks=a['report']['train']['n'])
    k=uid()
    save(c,'study',k,base,dict(**base,**{name:v for name,v in a.items() if name!='reason'}))
    return k


def transfer(c,batch,data,active,cfg,seed):
    check(active['id']!='P0','请先批准一个合格候选')
    check(not any(r['batch']==batch for r in active['rows']), '请选择未用于该策略训练的新批次')
    check(not any(r['batch']==batch for r in listing(c,'study')), '该批已参与更新，请选择未学习的新批次')
    k=uid()
    old=policy(c,active['parent'])
    window='|'.join([active['id'],batch])
    check(not any(r['window']==window for r in listing(c,'transfer')), '本窗口已有结果，请从历史查看')
    a=pair_eval(data['train'],old,active,cfg,seed,time.time())
    discovery=next(s['cost'] for s in listing(c,'study') if s['version']==active['id'])
    net=a['new']['net']
    passed=not a['reason']
    per=net/a['new']['n'] if net else 0
    meta=dict(window=window,batch=batch,version=active['id'],parent=old['id'],net=net,
              n=a['new']['n'],reason=a['reason'],discovery=discovery,seed=seed,config=cfg,
              payback=math.ceil(discovery/per) if passed and per>0 else None,timestamp=time.time())
    save(c,'transfer',k,meta,dict(**meta,old=a['old'],new=a['new'],details=a['details']))
    return k


def job_detail(c,k,full=True):
    j=read(c,k,'job')
    runs=[json.loads(x[0]) for x in c.execute('SELECT body FROM trials WHERE job=? ORDER BY seq',(k,))]
    groups={m:[r for r in runs if r['method']==m] for m in j['methods']}
    baseline=groups['A']
    results={m:compare(baseline,g) for m,g in groups.items() if g}
    return dict(**j,metrics=results,results=runs if full else [])


def experiment(c,d,op,active,cfg,seed):
    if op in ('start','repeat'):
        if op=='repeat':
            j=read(c,d['id'],'job')
        else:
            split=d.get('split','dev')
            check(split in ('dev','test'),'实验区仅可使用开发或测试集')
            if split=='test':
                check(d.get('confirmed') is True,'测试集只用于最后报告')
                check(not any(x['batch']==d['batch'] and x['split']=='test' for x in listing(c,'job')),
                      '测试版本已封存，请从历史记录按原配置复现')
            data=read(c,d['batch'],'data')
            reps=d.get('reps',1)
            check(type(reps)==int and 1<=reps<=10,'重复次数应为 1–10')
            j=dict(batch=d['batch'],split=split,seed=seed,config=cfg,version=active['id'],
                   reps=reps,methods=list(METHODS),total=len(data[split])*len(METHODS)*reps,
                   rev=REV,model_id=MODEL,model_version=VERSION)
        k=uid()
        j.update(id=k,done=0,status='暂停',timestamp=time.time(),asof=j.get('asof',time.time()))
        save(c,'job',k,j,j)
        return k
    k=d['id']
    j=read(c,k,'job')
    if j['done']>=j['total']:
        return k
    if op=='tick':
        check(d.get('cursor')==j['done'],'进度已变更，请刷新')
        tasks=read(c,j['batch'],'data')[j['split']]
        frozen=policy(c,j['version'])
        j['status']='运行中'
        # 一次事务最多处理一题的全部方法；网络断开后按已提交游标继续。
        for i in range(j['done'],min(j['done']+8,j['total'])):
            rep,idx=divmod(i//8,len(tasks))
            m=j['methods'][i%8]
            row=optimize(tasks[idx],m,frozen,j['config'],j['seed']+rep,j['asof'])
            row.update(split=j['split'],repeat=rep,batch=j['batch'])
            c.execute('INSERT INTO trials VALUES(?,?,?)',(k,i,dump(row)))
            j['done']+=1
        if j['done']==j['total']:
            j['status']='完成'
    else:
        j['status']='暂停'
    c.execute('UPDATE objects SET meta=?,body=? WHERE id=?',(dump(j),dump(j),k))
    return k


def import_trace(raw,t,model):
    check(isinstance(raw,list) and 0<len(raw)<=12,'回放需 1–12 条响应')
    trace={}
    ids=set()
    for item in raw:
        b=item['budget']
        check(type(b)==int and 8<=b<=384,'预算无效')
        payload=dict(model=model,messages=messages(t,b),max_tokens=LIMIT,temperature=0)
        check(item['key']==digest(payload),'模型、提示或请求指纹不一致')
        r=item['response']
        ident=r.get('id')
        check(r.get('model')==model and isinstance(ident,str) and ident and ident not in ids and
              (t['task_id'],b) not in trace,'模型或响应编号不符，或存在重复预算')
        ids.add(ident)
        trace[t['task_id'],b]=r
    return trace


def single(c,d,active,cfg,seed,data):
    batch=d['batch']
    task=next((t for t in data['train'] if t['task_id']==d.get('task')),None)
    if d.get('custom'):
        task=admit(d['custom'])
        for meta in listing(c,'data'):
            for split,rows in read(c,meta['id'],'data').items():
                check(not any(identity(task)&identity(r) for r in rows), '自定义任务不能重复已有数据，请直接选择训练题')
    check(task,'请选择训练题或提供自定义任务')
    mode=d.get('provider','offline')
    name=d.get('estimator','ridge')
    check(name in ESTIMATORS and mode in ('offline','live','replay'),'无效执行方式')
    model,version=MODEL,VERSION
    traces=None
    use=active
    if mode!='offline':
        model=d.get('model','').strip()
        version=d.get('model_version','').strip()
        check(0<len(model)<=180 and 0<len(version)<=100,'请输入实际模型标识及版本')
        use=BASE
        if mode=='live':
            check(os.getenv('LINGMOU_URL') and d.get('confirmed') is True and d.get('allowed')==cfg['rounds'],
                  '请配置网关并明确同意调用上限')
        else:
            traces=import_trace(d.get('responses'),task,model)
    x=features(task,model,version)
    pred=predict(name,x,use,cfg)
    replay_request=dict(model=model,messages=messages(task,pred['budget']),max_tokens=LIMIT,temperature=0)
    if d.get('preview'):
        return dict(prediction=pred,input_features=x,request=replay_request,key=digest(replay_request))
    cache=digest([REV,task['task_id'],task['reference'],model,version,mode,name,use['id'],cfg,seed])
    if mode=='offline' and d.get('reuse'):
        hit=next((i for i in listing(c,'single') if i.get('cache')==cache and i['success'] and not i['reused']),None)
        if hit:
            rec=read(c,hit['id'],'single')
            chosen=rec['attempts'][rec['best_round']]
            from recursive import grade
            if grade(chosen['body'],task['reference'])[0]==1:
                rec.update(reused=True,origin=hit['id'],resource=chosen,attempts=[],total=0,
                           final_cost=0,stop='精确命中，复核合格，未调用生成器',timestamp=time.time())
                return store_single(c,rec,cache,batch)
    if mode=='live':
        save(c,'intent',uid(),dict(timestamp=time.time()),dict(task=task['task_id'],model=model,allowed=cfg['rounds']))
        c.commit()
    if mode=='replay':
        check((task['task_id'],pred['budget']) in traces,'缺少预测初始档的回包，请核对模型与预算')
    rec=optimize(task,'H',use,cfg,seed,time.time(),mode,model,version,name,traces)
    rec.update(config=cfg,reference=task['reference'])
    return store_single(c,rec,cache,batch)


def store_single(c,rec,cache,batch):
    k=uid()
    keys=('source','provider','model_id','task_id','policy_version','timestamp','total','success',
          'initial_budget','final_budget','reused','quality')
    meta={name:rec[name] for name in keys}
    rec.update(id=k,batch=batch,metrics=summarize([rec]))
    if rec['provider']=='live':
        rec['replay_records']=[r['replay'] for r in rec['attempts'] if r.get('replay')]
    save(c,'single',k,dict(**meta,batch=batch,cache=cache,rounds=len(rec['attempts'])),rec)
    return dict(id=k)


def handle(op,d):
    with closing(connect()) as c,c:
        if not listing(c,'data'):
            for n in (1,2):
                register(c,template(n),f'教学合成 · 第 {n} 批',True)
        s=state(c)
        if op=='state':
            return s
        if op=='detail':
            kind=d.get('kind')
            check(kind in ('model','data','job','study','transfer','single'),'记录类型错误')
            if kind=='job':
                return job_detail(c,d['id'])
            obj=read(c,d['id'],kind)
            if kind=='data':
                return {k:[{a:b for a,b in t.items() if a!='reference'} for t in v] for k,v in obj.items() if k=='train'}
            return obj
        if op=='template':
            return template(3)
        if op=='import':
            name=d.get('name','').strip()
            check(1<=len(name)<=70,'请填写数据版本名称')
            return dict(id=register(c,d['data'],name))
        cfg=config(d.get('config',{}))
        seed=d.get('seed',1)
        check(type(seed)==int and 0<=seed<=1000000,'种子范围 0–1000000')
        if op=='config':
            return cfg
        active=policy(c,s['active'])
        if op in ('publish','rollback'):
            check(d.get('confirmed') is True and d.get('current')==s['active'],'需确认并核对当前版本')
            if op=='publish':
                study=read(c,d['id'],'study')
                check(study['parent']==s['active'] and not study['reason'] and study.get('validation')
                      and not study['validation']['reason'],'未通过验证或父版本已更新')
                target=study['version']
                check(not any(e['old']==target and e['reason']=='回滚' for e in s['events']),'已回滚版本需重新训练验证')
            else:
                target=active['parent']
                check(target,'已是基线')
            c.execute('INSERT INTO changes(old,new,stamp,reason) VALUES(?,?,?,?)',
                (active['id'],target,time.time(),'批准' if op=='publish' else '回滚'))
            return dict(active=target)
        if op in ('start','repeat','pause','tick'):
            k=experiment(c,d,op,active,cfg,seed)
            return read(c,k,'job')
        data=read(c,d['batch'],'data')
        if op=='single':
            return single(c,d,active,cfg,seed,data)
        if op=='learn':
            return dict(id=learning(c,d,data,active,cfg,seed))
        if op=='transfer':
            return dict(id=transfer(c,d['batch'],data,active,cfg,seed))
        raise ValueError('未知 V8 操作')
