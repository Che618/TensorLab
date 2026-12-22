"""离线合约测试，无网络调用。"""
import supply,policy,tempfile,os
from pathlib import Path
def check():
    sent=[]
    def fake(req):
        sent.append(req)
        return dict(id='fake',usage={'completion_tokens':8},choices=[dict(finish_reason='stop',message=dict(content='测试结果'))])
    supply.gateway=fake
    call=supply.handle
    run=dict(id='test',src='source',steps=[dict(key='node',checksum='sha',inputs=['source'],hit=False)],hits=0,ms=1)
    call('register',dict(run=run))
    args=dict(runId='test',mode='Baseline',text='摘要',model='test-v1')
    a=call('tasks',args)
    assert not sent and not a['hit']
    answer=call('execute',dict(a,allow_call=True))
    assert not call('tasks',args)['hit']
    call('review',dict(a,approved=True))
    hit=call('tasks',args)
    assert hit['hit'] and call('execute',hit)['body']==answer['body'] and len(sent)==1
    rule=call('tasks',dict(args,mode='Rule',text='请详细分析'))
    assert rule['budget']==512 and len(sent)==1
    call('execute',dict(rule,allow_call=True))
    assert '512' in sent[-1]['messages'][0]['content'] and sent[-1]['max_tokens']==2048
    args['mode']='ETT-Z'
    assert '待接入' in call('execute',dict(call('tasks',args),allow_call=True))['error']
    supply.predict=lambda q,v:32
    os.environ['STOP_EXAMPLE']='example'
    for mode in ['ETT-Z','ETT-O']:
        args['mode']=mode
        call('execute',dict(call('tasks',args),allow_call=True))
        assert '32' in sent[-1]['messages'][0]['content'] and sent[-1]['max_tokens']==2048
    assert 'example' in sent[-1]['messages'][0]['content']
    call('feedback',dict(runId='test',keys=['node']))
    call('register',dict(run=run))
    try:call('tasks',args)
    except ValueError:pass
    else:raise AssertionError()
    assert supply.label('q',100,lambda q,b:('ok',b),lambda q,a:True,lambda lengths,b:[10,20,30,40,50])==10
    with supply.connect() as c:
        policy.manage(c,'propose','test',dict(reuse=False,estimator='test'))
        try:policy.manage(c,'publish','test')
        except ValueError:pass
        else:raise AssertionError()
        policy.manage(c,'evaluate','test',dict(version='test',development=True,validation=True,quality=True,cost=True,security=True))
        policy.manage(c,'publish','test')
        policy.manage(c,'rollback','v1')
    print('PASS: planning / approval / reuse / quarantine / simulated budgets / policy gates')
if __name__=='__main__':
    with tempfile.TemporaryDirectory() as d:
        supply.__file__=str(Path(d)/'supply.py')
        check()
