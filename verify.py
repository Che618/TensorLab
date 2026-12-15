import app,supply,policy,os,tempfile,io,base64
from contextlib import closing
from PIL import Image
from pathlib import Path
def call(path,**kw):return supply.handle(path,kw,app.process)
def run(**kw):return call('execute',**call('tasks',**kw))
old=os.getcwd()
with tempfile.TemporaryDirectory() as temp:
 try:
    os.chdir(temp)
    buf=io.BytesIO();Image.new('RGB',(320,240),'blue').save(buf,'PNG')
    req=dict(name='a.png',file=base64.b64encode(buf.getvalue()).decode(),ocr=False)
    a=run(**req);b=run(**req);z=run(**req,size=32)
    assert a['id']==b['id'] and sum(x['hit'] for x in z['rows'])==1
    p=Path('data',a['rows'][0]['key']+'.npy');p.write_bytes(b'bad')
    repaired=run(**req)
    assert repaired['id']!=a['id'] and not repaired['rows'][0]['hit']
    call('feedback',task_id=repaired['supply']['task_id'],action='reject')
    assert not any(r['hit'] for r in run(**req)['rows'])
    q=dict(kind='generate',model='test-v1',text='抽取设备号')
    assert '待接入' in run(**q,mode='ETT-Z')['error']
    sent=[]
    def fake(d):
        sent.append(d)
        return dict(id='test',choices=[dict(message=dict(content='A17'),finish_reason='stop')],usage=dict(completion_tokens=3))
    supply.gateway=fake
    plan=call('tasks',**q)
    assert not sent
    a=call('execute',**plan)
    assert len(sent)==1 and not call('tasks',**q)['artifact']
    call('feedback',action='approve',task_id=plan['task_id'])
    assert run(**q)['id']==a['id'] and len(sent)==1
    supply.predict=lambda q,v:64
    os.environ['STOP_EXAMPLE']='TEST'
    run(**q,mode='ETT-O')
    assert '64' in sent[-1]['messages'][0]['content'] and sent[-1]['max_tokens']==2048
    assert supply.label('a',100,lambda q,n:('ok',n),lambda q,a:True,lambda lengths,b:[10,20,30,40,50])==10
    with closing(supply.connect()) as c,c:
        policy.manage(c,'propose','test',dict(reuse=False,estimator='test'))
        try:policy.manage(c,'publish','test')
        except ValueError:pass
        else:raise AssertionError()
        policy.manage(c,'evaluate','test',dict(version='test',development=True,validation=True,quality=True,cost=True,security=True))
        policy.manage(c,'publish','test');policy.manage(c,'rollback','v1')
    print('PASS: local image / cache integrity / feedback / simulated gateway / ETT contracts / policy lifecycle')
 finally:os.chdir(old)
