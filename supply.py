import sqlite3,json,time,uuid,hashlib,base64,os,urllib.request
from pathlib import Path
from contextlib import closing
def enc(o):return json.dumps(o,ensure_ascii=False,sort_keys=True)
def sha(b):return hashlib.sha256(b).hexdigest()
def uid():return uuid.uuid4().hex
def connect():
    Path('data').mkdir(exist_ok=True)
    c=sqlite3.connect('data/supply.db')
    c.row_factory=sqlite3.Row
    c.executescript("""
    CREATE TABLE IF NOT EXISTS task(id PRIMARY KEY,k,spec,state,created);
    CREATE TABLE IF NOT EXISTS artifact(id PRIMARY KEY,k,tid,quality,checksum);
    CREATE TABLE IF NOT EXISTS tensor(k PRIMARY KEY,meta,checksum);
    CREATE TABLE IF NOT EXISTS dependency(child,parent,PRIMARY KEY(child,parent));
    CREATE TABLE IF NOT EXISTS event(seq INTEGER PRIMARY KEY,tid,kind,detail);
    CREATE TABLE IF NOT EXISTS policy(ver PRIMARY KEY,settings,status);
    INSERT OR IGNORE INTO policy VALUES('v1','{"reuse":true,"estimator":"unconfigured"}','active');
    """)
    return c
def log(c,t,k,v):c.execute('INSERT INTO event(tid,kind,detail) VALUES(?,?,?)',(t,k,enc(v)))
def valid(c,r):
    p=Path('data',r['id']+'.json')
    if not p.exists() or sha(p.read_bytes())!=r['checksum']:return False
    for a in json.loads(p.read_bytes())['rows']:
        if a['dtype']=='JSON':continue
        file=Path('data',a['key']+'.npy')
        if not file.exists() or sha(file.read_bytes())!=a['sha']:return False
    return True
def lookup(c,k):
    for a in c.execute("SELECT * FROM artifact WHERE k=? AND quality='pass' ORDER BY rowid DESC",(k,)):
        if valid(c,a):return a['id']
    return None
def label(question,b0,rollout,verify,levels):
    # rollout returns (answer, actual_output_tokens)
    good=[]
    for _ in range(3):
        ans,n=rollout(question,b0)
        if verify(question,ans):good.append(n)
    if not good:return None
    budgets=list(levels(good,b0))
    if len(set(budgets))!=5 or len(budgets)!=5 or not all(0<b<b0 for b in budgets):raise ValueError('需要五档不同的低预算')
    wins=[]
    for b in budgets:
        ans,n=rollout(question,b)
        if verify(question,ans):wins.append((n,b))
    return min(wins)[1] if wins else b0
def predict(question,version):
    if version=='unconfigured':raise NotImplementedError('ETT 估计器待接入')
    from adapters import estimate
    return estimate(question,version)
def gateway(payload):
    url=os.environ.get('LINGMOU_URL')
    if not url:raise NotImplementedError('灵眸网关待接入')
    headers={'Content-Type':'application/json'}
    if os.getenv('LINGMOU_KEY'):headers['Authorization']='Bearer '+os.environ['LINGMOU_KEY']
    req=urllib.request.Request(url.rstrip('/')+'/v1/chat/completions',enc(payload).encode(),headers)
    with urllib.request.urlopen(req,timeout=90) as f:return json.load(f)
def generate(c,t,s,settings):
    q=s['text'];mode=s['mode'];budget=None
    msgs=[]
    if mode!='Baseline':
        budget=predict(q,settings['estimator'])
        if type(budget)!=int or budget<=0:raise ValueError('预算无效')
        msgs.append(dict(role='system',content=f'请尽量在 {budget} 个输出 Token 内完整作答。'))
        if mode=='ETT-O':
            if not os.getenv('STOP_EXAMPLE'):raise NotImplementedError('停止并作答示例待配置')
            msgs[0]['content']+='\n'+os.environ['STOP_EXAMPLE']
    msgs.append(dict(role='user',content=q))
    log(c,t,'budget',dict(mode=mode,predicted=budget,estimator=settings['estimator']))
    c.commit()
    res=gateway(dict(model=s['model'],messages=msgs,max_tokens=2048))
    usage=res.get('usage') or {}
    n=usage.get('completion_tokens')
    log(c,t,'execution',dict(request_id=res.get('request_id') or res.get('id'),usage=usage or None,
        deviation=n-budget if n is not None and budget is not None else None))
    choice=res['choices'][0]
    body=choice['message']['content']
    if not body.strip() or choice.get('finish_reason')!='stop':raise ValueError('生成不完整，禁止登记')
    return dict(id=uid(),name=s['name'],body=body,thumb='',words=[],rows=[],mode=s['mode'],full=False,
        created=time.strftime('%m-%d %H:%M:%S'),ms=0,warnings=['待人工确认，未开放复用'])
def handle(path,d,processor):
    with closing(connect()) as c,c:
        pol=c.execute("SELECT * FROM policy WHERE status='active'").fetchone()
        settings=json.loads(pol['settings'])
        if path=='catalog':
            return dict(policy=dict(pol),items=[dict(x) for x in c.execute('SELECT artifact.*,task.created FROM artifact JOIN task ON task.id=artifact.tid ORDER BY artifact.rowid DESC LIMIT 100')])
        if path=='tasks':
            raw=base64.b64decode(d.get('file',''),validate=True)
            kind=d.get('kind','process')
            if kind not in ('generate','process'):raise ValueError('任务类型错误')
            spec=dict(name=Path(d.get('name','文字')).name,text=d.get('text',''),full=bool(d.get('full',True)),
                size=int(d.get('size',16)),ocr=bool(d.get('ocr',True)),kind=kind,scope='local-single-user',
                schema='v1',tool='studio-4.0',policy=pol['ver'],source=sha(raw))
            if spec['size'] not in (16,32):raise ValueError('图块尺寸错误')
            spec['versions']=[os.getenv(x) for x in ('TEXT_ENCODER_VERSION','VISION_ENCODER_VERSION')]
            if kind=='generate':
                if raw or not spec['text'].strip():raise ValueError('生成入口需要文字问题')
                spec.update(mode=d.get('mode','Baseline'),model=d.get('model',''),prompt='v1',example=sha(os.getenv('STOP_EXAMPLE','').encode()))
                if spec['mode'] not in ('Baseline','ETT-Z','ETT-O') or not spec['model']:raise ValueError('请指定模型和模式')
            if raw:
                p=Path('data',spec['source']+'.input')
                if not p.exists() or sha(p.read_bytes())!=spec['source']:p.write_bytes(raw)
            k=sha(enc(spec).encode());t=uid()
            hit=lookup(c,k) if settings['reuse'] else None
            plan=dict(task_id=t,artifact=hit,decision='完全复用' if hit else '待预算与生成' if kind=='generate' else '执行时逐节点核对',
                      reason='契约、质量和文件校验通过' if hit else '无合格的完整产物或策略关闭复用',policy=pol['ver'])
            c.execute('INSERT INTO task VALUES(?,?,?,?,?)',(t,k,enc(spec),'planned',time.time()))
            log(c,t,'decision',plan)
            return plan
        t=d['task_id']
        row=c.execute('SELECT * FROM task WHERE id=?',(t,)).fetchone()
        if not row:raise ValueError('未找到任务')
        if path=='trace':return [dict(kind=r['kind'],detail=json.loads(r['detail'])) for r in c.execute('SELECT * FROM event WHERE tid=? ORDER BY seq',(t,))]
        if path=='feedback':
            a=c.execute('SELECT * FROM artifact WHERE tid=?',(t,)).fetchone()
            if not a:raise ValueError('请对原始产物任务反馈')
            if d['action']=='reject':
                c.execute("UPDATE artifact SET quality='blocked' WHERE k=?",(a['k'],))
                result=json.loads(Path('data',a['id']+'.json').read_text('utf8'))
                bad={x['key'] for x in result['rows']}
                for x in result['rows']:
                    Path('data',x['key']+('.proof' if x['dtype']=='JSON' else '.sha')).write_text('blocked')
                for other in c.execute("SELECT id FROM artifact WHERE quality!='blocked'").fetchall():
                    p=Path('data',other['id']+'.json')
                    if p.exists() and any(x['key'] in bad for x in json.loads(p.read_bytes())['rows']):
                        c.execute("UPDATE artifact SET quality='blocked' WHERE id=?",(other['id'],))
            elif d['action']=='approve' and a['quality']=='review' and valid(c,a):
                c.execute("UPDATE artifact SET quality='pass' WHERE tid=?",(t,))
            else:raise ValueError('状态不允许')
            log(c,t,'feedback',d);return dict(saved=True)
        if path!='execute' or row['state']!='planned':raise ValueError('请重新创建任务')
        s=json.loads(row['spec'])
        if s['policy']!=pol['ver']:raise ValueError('策略已变化，请重新规划')
        start=time.perf_counter()
        c.execute("UPDATE task SET state='running' WHERE id=?",(t,));c.commit()
        try:
            hit=lookup(c,row['k']) if settings['reuse'] else None
            if hit:
                r=json.loads(Path('data',hit+'.json').read_bytes())
                for x in r['rows']:x['hit']=True
                decision='完全复用'
            else:
                if s['kind']=='generate':r=generate(c,t,s,settings)
                else:
                    raw=Path('data',s['source']+'.input').read_bytes() if s['source']!=sha(b'') else b''
                    if sha(raw)!=s['source']:raise ValueError('原始输入损坏')
                    r=processor(dict(s,file=base64.b64encode(raw).decode(),force=not settings['reuse']))
                hits=sum(x['hit'] for x in r['rows'])
                decision='部分复用' if hits and hits<len(r['rows']) else '节点全部复用' if hits else '新计算'
                quality='review' if r['warnings'] or s['kind']=='generate' else 'pass'
                p=Path('data',r['id']+'.json')
                p.write_text(enc(r),'utf8')
                c.execute('INSERT INTO artifact VALUES(?,?,?,?,?)',(r['id'],row['k'],t,quality,sha(p.read_bytes())))
                for a in r['rows']:
                    c.execute('INSERT OR REPLACE INTO tensor VALUES(?,?,?)',(a['key'],enc(a),a.get('sha')))
                    for parent in a.get('inputs',[]):c.execute('INSERT OR IGNORE INTO dependency VALUES(?,?)',(a['key'],str(parent)))
                log(c,t,'quality',quality)
            r['ms']=round((time.perf_counter()-start)*1000,2)
            r['supply']=dict(task_id=t,decision=decision,artifact=r['id'],ms=r['ms'])
            log(c,t,'result',r['supply'])
            c.execute("UPDATE task SET state='done' WHERE id=?",(t,))
            return r
        except Exception as e:
            c.execute("UPDATE task SET state='failed' WHERE id=?",(t,))
            log(c,t,'failure',str(e));return dict(error=str(e),task_id=t)
