import sqlite3,json,time,uuid,hashlib,base64,os,urllib.request
from pathlib import Path
from contextlib import closing
def enc(o):return json.dumps(o,ensure_ascii=False,sort_keys=True)
def sha(b):return hashlib.sha256(b).hexdigest()
def uid():return uuid.uuid4().hex
def connect():
    root=Path(__file__).resolve().parent/'records';root.mkdir(exist_ok=True)
    c=sqlite3.connect(root/'supply.db')
    c.row_factory=sqlite3.Row
    c.executescript("""
    CREATE TABLE IF NOT EXISTS runs(id PRIMARY KEY,manifest); CREATE TABLE IF NOT EXISTS blocked(k PRIMARY KEY); CREATE TABLE IF NOT EXISTS task(id PRIMARY KEY,k,spec,state,created);
    CREATE TABLE IF NOT EXISTS artifact(id PRIMARY KEY,k,tid,quality,body);
    CREATE TABLE IF NOT EXISTS tensor(k PRIMARY KEY,meta,checksum);
    CREATE TABLE IF NOT EXISTS dependency(child,parent,PRIMARY KEY(child,parent));
    CREATE TABLE IF NOT EXISTS event(seq INTEGER PRIMARY KEY,tid,kind,detail);
    CREATE TABLE IF NOT EXISTS policy(ver PRIMARY KEY,settings,status);
    INSERT OR IGNORE INTO policy VALUES('v1','{"reuse":true,"estimator":"unconfigured"}','active');
    """)
    return c
def log(c,t,k,v):c.execute('INSERT INTO event(tid,kind,detail) VALUES(?,?,?)',(t,k,enc(v)))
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
def rule_budget(q):
    detailed=any(w in q for w in ('逐步','详细','对比','分析','推导','解释'))
    length=len(q)
    value=256 if length<=300 else 512 if length<=1500 else 1024
    return min(1536,value*(2 if detailed else 1))
def generate(c,t,s,settings):
    q=s['text'];mode=s['mode'];budget=None
    msgs=[]
    if mode!='Baseline':
        budget=rule_budget(q) if mode=='Rule' else predict(q,settings['estimator'])
        if type(budget)!=int or budget<=0:raise ValueError('预算无效')
        msgs.append(dict(role='system',content=f'请尽量在 {budget} 个输出 Token 内完整作答。'))
        if mode=='ETT-O':
            if not os.getenv('STOP_EXAMPLE'):raise NotImplementedError('停止并作答示例待配置')
            msgs[0]['content']+='\n'+os.environ['STOP_EXAMPLE']
    if s.get('fields'):
        q+='\n请仅返回 JSON 对象，必填字段为 '+enc(s['fields'])
    msgs.append(dict(role='user',content=q))
    log(c,t,'budget',dict(mode=mode,predicted=budget,estimator='rule-v1' if mode=='Rule' else settings['estimator']))
    c.commit()
    payload=dict(model=s['model'],messages=msgs,max_tokens=2048)
    payload.update(s['context'])
    res=gateway(payload)
    usage=res.get('usage') or {}
    n=usage.get('completion_tokens')
    log(c,t,'execution',dict(request_id=res.get('request_id') or res.get('id'),usage=usage or None,
        deviation=n-budget if n is not None and budget is not None else None))
    choice=res['choices'][0]
    body=choice['message']['content']
    if not body.strip() or choice.get('finish_reason')!='stop':raise ValueError('生成不完整，禁止登记')
    if s.get('fields'):
        try:obj=json.loads(body)
        except ValueError:raise ValueError('输出不是有效 JSON，不允许登记复用')
        if not isinstance(obj,dict) or any(obj.get(k) is None or not str(obj[k]).strip() for k in s['fields']):
            raise ValueError('缺少有效的必填字段，不允许登记复用')
    return body
def eligible(c,spec):
    return not any(c.execute('SELECT 1 FROM blocked WHERE k=?',(x,)).fetchone() for x in spec['keys'])
def lookup(c,k):
    for a in c.execute("SELECT * FROM artifact WHERE k=? AND quality='pass' ORDER BY rowid DESC",(k,)):
        if sha((a['tid']+a['body']).encode())==a['id']:return a
def handle(path,d):
    with closing(connect()) as c,c:
        pol=c.execute("SELECT * FROM policy WHERE status='active'").fetchone()
        cfg=json.loads(pol['settings'])
        if path=='settings':return dict(version=pol['ver'],reuse=cfg['reuse'],threshold=cfg.get('threshold',1.25))
        if path=='published':return json.loads((Path(__file__).parent/'FUNSD-report.json').read_text('utf8'))
        if path=='strategy':
            from learning import strategy
            return strategy(c,d,pol,cfg)
        if path=='status':
            return dict(version=pol['ver'],reuse=cfg['reuse'],estimator=cfg['estimator'],gateway=bool(os.getenv('LINGMOU_URL')),
                records=[dict(x) for x in c.execute("SELECT seq,tid,kind,detail FROM event ORDER BY seq DESC LIMIT 25")])
        if path=='register':
            r=d['run']
            if c.execute('SELECT 1 FROM runs WHERE id=?',(r['id'],)).fetchone():return dict(saved=True)
            c.execute('INSERT OR REPLACE INTO runs VALUES(?,?)',(r['id'],enc(r)))
            for a in r['steps']:
                if a['hit'] and c.execute('SELECT 1 FROM tensor WHERE k=? AND checksum=?',(a['key'],a['checksum'])).fetchone():
                    continue
                c.execute('INSERT OR REPLACE INTO tensor VALUES(?,?,?)',(a['key'],enc(a),a['checksum']))
                for p in a['inputs']:c.execute('INSERT OR IGNORE INTO dependency VALUES(?,?)',(a['key'],p))
                if a.get('via'):c.execute('INSERT OR IGNORE INTO dependency VALUES(?,?)',(a['key'],a['via']))
                if not a['hit']:c.execute('DELETE FROM blocked WHERE k=?',(a['key'],))
            log(c,r['id'],'reuse',dict(hits=r['hits'],nodes=len(r['steps']),ms=r['ms']))
            return dict(saved=True)
        if path=='feedback':
            keys=d['keys']
            for key in keys:c.execute('INSERT OR IGNORE INTO blocked VALUES(?)',(key,))
            for a in c.execute("SELECT id,spec FROM task WHERE state IN ('done','planned')").fetchall():
                if set(keys).intersection(json.loads(a['spec'])['keys']):
                    c.execute("UPDATE task SET state='invalid' WHERE id=?",(a['id'],))
                    c.execute("UPDATE artifact SET quality='blocked' WHERE tid=?",(a['id'],))
            log(c,d['runId'],'feedback',d)
            return dict(saved=True)
        if path=='tasks':
            row=c.execute('SELECT manifest FROM runs WHERE id=?',(d['runId'],)).fetchone()
            if not row:raise ValueError('请在工作台重新执行一次任务')
            r=json.loads(row[0])
            s=dict(model=d['model'].strip(),text=d['text'].strip(),mode=d['mode'],policy=pol['ver'],
                context={k:os.environ[v] for k,v in [('device_id','LINGMOU_DEVICE_ID'),('project_id','LINGMOU_PROJECT_ID')] if os.getenv(v)},
                keys=[x['key'] for x in r['steps']],checksums=[x['checksum'] for x in r['steps']],
                source=r['src'],prompt='v1',scope='local',schema='text-v1',
                gateway=sha(os.getenv('LINGMOU_URL','').encode()),example=sha(os.getenv('STOP_EXAMPLE','').encode()))
            if not s['text'] or not s['model'] or s['mode'] not in ('Baseline','Rule','ETT-Z','ETT-O'):raise ValueError('请填写模型版本和问题')
            if s['mode']=='Rule':s['prompt']='rule-v1'
            fields=d.get('fields',[])
            if not isinstance(fields,list) or any(not isinstance(k,str) or not k.strip() for k in fields):raise ValueError('请提交有效的字段列表')
            if fields:s.update(fields=sorted(set(fields)),schema='json-v1')
            if not eligible(c,s):raise ValueError('关联资源已隔离')
            k=sha(enc(s).encode());t=uid()
            hit=lookup(c,k) if cfg['reuse'] else None
            c.execute('INSERT INTO task VALUES(?,?,?,?,?)',(t,k,enc(s),'planned',time.time()))
            plan=dict(task_id=t,runId=d['runId'],policy=pol['ver'],hit=bool(hit),mode=s['mode'],model=s['model'],nodes=len(s['keys']))
            if not hit and s['mode']=='Rule':plan['budget']=rule_budget(s['text'])
            log(c,t,'decision',plan)
            return plan
        t=d['task_id']
        row=c.execute('SELECT * FROM task WHERE id=?',(t,)).fetchone()
        if not row:raise ValueError('未知任务')
        if path=='answer':
            a=c.execute('SELECT * FROM artifact WHERE tid=?',(t,)).fetchone()
            if not a:raise ValueError('无生成产物')
            return dict(task_id=t,body=a['body'],quality=a['quality'])
        if path=='review':
            a=c.execute("SELECT * FROM artifact WHERE tid=? AND quality='review'",(t,)).fetchone()
            if not a:raise ValueError('没有待审核结果')
            status='pass' if d['approved'] is True else 'blocked'
            c.execute('UPDATE artifact SET quality=? WHERE tid=?',(status,t))
            log(c,t,'quality',status);return dict(status=status)
        if path!='execute' or row['state']!='planned':raise ValueError('请重新规划')
        s=json.loads(row['spec'])
        if s['policy']!=pol['ver'] or not eligible(c,s):raise ValueError('策略或依赖变化，请重新规划')
        hit=lookup(c,row['k']) if cfg['reuse'] else None
        if not hit and d.get('allow_call') is not True:raise ValueError('原结果失效，请重新规划')
        c.execute("UPDATE task SET state='running' WHERE id=?",(t,));c.commit()
        try:
            body=hit['body'] if hit else generate(c,t,s,cfg)
            if not hit:
                c.execute('INSERT INTO artifact VALUES(?,?,?,?,?)',(sha((t+body).encode()),row['k'],t,'review',body))
            c.execute("UPDATE task SET state='done' WHERE id=?",(t,))
            log(c,t,'result',dict(hit=bool(hit),origin=hit['tid'] if hit else t))
            return dict(body=body,hit=bool(hit),task_id=t)
        except Exception as e:
            c.execute("UPDATE task SET state='failed' WHERE id=?",(t,))
            log(c,t,'failure',str(e));return dict(error=str(e))
