import tempfile,os
from pathlib import Path
import supply,learning,verify
def main():
    with tempfile.TemporaryDirectory() as d:
        supply.__file__=learning.__file__=str(Path(d)/'test.py')
        verify.check()
        row=dict(question='测试',b0=100,initial=[{'ok':True}]*3,reduced=[dict(ok=True,budget=n,output_tokens=120-n) for n in range(10,60,10)])
        v=learning.train([row]*5)
        assert learning.estimate('测试',v)==50
        call=supply.handle
        for i in range(12):
            call('register',dict(run=dict(id='r'+str(i),src='x',ms=4,hits=6,steps=[dict(key='k'+str(j),checksum=str(j),inputs=['x'],hit=True,estimatedRead=1.4,estimatedBuild=1,ms=2) for j in range(6)])))
        a=call('strategy',dict(op='propose'))
        assert a['passed']
        call('strategy',dict(op='publish',version=a['candidate']))
        assert call('settings',{})['threshold']<1.25
        call('strategy',dict(op='rollback'))
        assert call('settings',{})['threshold']==1.25
        args=dict(runId='r1',text='问题',model='TEST',mode='Baseline',fields=['温度'])
        p=call('tasks',args)
        assert 'JSON' in call('execute',dict(p,allow_call=True))['error']
        supply.gateway=lambda req:dict(choices=[dict(finish_reason='stop',message=dict(content='{"温度":0}'))])
        p=call('tasks',args)
        assert call('execute',dict(p,allow_call=True))['body']=='{"温度":0}'
        call('review',dict(p,approved=True))
        assert call('tasks',args)['hit'] and not call('tasks',dict(args,fields=['单位']))['hit']
        print('PASS: estimator, policy replay, JSON gate and contract invalidation (synthetic)')
if __name__=='__main__':main()
