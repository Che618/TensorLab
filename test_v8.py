"""V8 离线回归。数据库只建在临时目录，真实调用一律拦截。"""
import copy
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import threading
from urllib import request
import budget as b
import recursive as r
import purify as p
import v8
import start
import rsi


class V8(unittest.TestCase):
    def setUp(self):
        d=tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        root=patch.object(v8,'ROOT',Path(d.name))
        root.start()
        self.addCleanup(root.stop)
        block=patch('supply.gateway',side_effect=AssertionError('禁止外发'))
        self.mock=block.start()
        self.addCleanup(block.stop)
        self.a,self.b=[x['id'] for x in reversed(self.h('state')['datasets'])]
        self.data=b.dataset(b.template(1))
        self.t=self.data['train'][0]

    def h(self,op,**kw):
        return v8.handle(op,kw)

    def get(self,k,kind):
        return self.h('detail',id=k,kind=kind)

    def learn(self,seed=1):
        return self.h('learn',batch=self.a,seed=seed)['id']

    def approve(self,k):
        return self.h('publish',current='P0',id=k,confirmed=True)

    def test_contract_and_no_gold(self):
        d=rsi.template()['dev'][1]
        d.update(site='K01',unit='K',text=d['text'].replace(d['site'],'K01').replace('°C','K'))
        self.assertEqual(rsi.admit(d)['group'],1)
        d['text']=d['text'].replace('温度单位为 K','观测记录')
        with self.assertRaises(ValueError):
            rsi.admit(d)
        t=dict(self.t,reference=['999','K'])
        self.assertEqual(b.features(self.t),b.features(t))
        self.assertEqual(r.messages(t,56),r.messages(self.t,56))
        self.assertNotIn('reference',b.public(t))
        self.assertNotIn('Token',r.messages(t,None)[0]['content'])
        self.assertEqual(r.grade('{"结果":[0,"K"],"依据":"a","依据":"b"}',['0','K'])[0],0)

    def test_admission_and_versions(self):
        d=self.h('template')
        new=self.h('import',data=d,name='第三批')['id']
        self.assertEqual(self.h('import',data=d,name='重复')['id'],new)
        d['test'][0]=d['dev'][0]
        with self.assertRaises(ValueError):
            self.h('import',data=d,name='交叉污染')
        d=self.h('template')
        d['dev'][0]['source']='不同编号'
        with self.assertRaises(ValueError):
            self.h('import',data=d,name='历史重叠')
        self.assertEqual(list(self.get(self.a,'data')),['train'])

    def test_search_cost_stop(self):
        a=r.optimize(self.t,'H',r.BASE,r.DEFAULT,1,0)
        calls=a['attempts']
        self.assertEqual([i['candidate_budget'] for i in calls],[77,44,25,34])
        self.assertFalse(calls[2]['success'])
        self.assertTrue(calls[3]['fallback'])
        self.assertEqual(a['total'],sum(x['actual_input_tokens']+x['actual_output_tokens'] for x in calls))
        self.assertEqual(a['final_cost'],min(x['total_cost'] for x in calls if x['success']))
        self.assertGreater(a['total'],a['final_cost'])
        for cap in (50,180,300):
            x=r.optimize(self.t,'E',r.BASE,dict(r.DEFAULT,cap=cap),1,0)
            self.assertLessEqual(x['total'],cap)
        self.assertEqual(len(r.optimize(self.t,'E',r.BASE,dict(r.DEFAULT,horizon=0),1,0)['attempts']),1)
        for bad in ({'rounds':0},{'cap':False},{'horizon':-1}):
            with self.assertRaises(ValueError):
                r.config(bad)

    def test_failure_expiry_conflict(self):
        x=b.features(self.t)
        e=dict(features=x,task_id='abc',timestamp=0,confidence=1,budget=25,reason='缺项')
        self.assertGreater(r.risk(x,25,[e],1)[0],.65)
        self.assertEqual(r.risk(x,25,[e,dict(e,reason='')],1)[0],.5)
        self.assertFalse(r.risk(x,25,[e],31*86400)[1])
        self.assertFalse(r.risk(dict(x,model_version='new'),25,[e],1)[1])
        self.assertFalse(r.risk(dict(x,contract='new'),25,[e],1)[1])

    def test_clean_and_gate(self):
        a=r.optimize(self.t,'E',r.BASE,r.DEFAULT,1,0)
        c=p.clean([a,a],self.a)
        self.assertEqual(c['after'],0)
        self.assertTrue(c['reasons']['重复轨迹'])
        self.assertTrue(p.gate([a],[a]))
        y=copy.deepcopy(a)
        y['attempts'][0]['success']=False
        self.assertIn('首轮',p.gate([a],[y]))

    def test_full_flow(self):
        args=dict(batch=self.a,task=self.t['task_id'])
        self.h('single',**args)
        k=self.learn()
        study=self.get(k,'study')
        self.assertFalse(study['reason'])
        self.assertEqual(study['report']['history_hits'],1)
        self.assertEqual(study['report']['after'],18)
        self.assertEqual(study['report']['before'],sum(study['report']['reasons'].values()))
        self.assertEqual(self.h('state')['active'],'P0')
        self.approve(k)
        self.assertEqual(self.h('state')['active'],'P1')
        with self.assertRaises(ValueError):
            self.h('transfer',batch=self.a)
        transfer=self.get(self.h('transfer',batch=self.b)['id'],'transfer')
        self.assertEqual(transfer['new']['neighbors'],18)
        self.assertGreater(transfer['discovery'],transfer['net'])
        self.assertTrue(any(x['initial_budget']!=y['initial_budget'] for x,y in zip(*transfer['details'])))
        self.assertEqual(set(z['task_id'] for z in self.get('P1','model')['rows']),
                         set(t['task_id'] for t in self.data['train']))
        k2=self.h('learn',batch=self.b)['id']
        self.assertEqual(self.get(k2,'study')['report']['history_hits'],18)
        self.assertEqual(self.h('rollback',current='P1',confirmed=True)['active'],'P0')
        with self.assertRaises(ValueError):
            self.approve(k)

    def test_regression_blocks_publish(self):
        k=self.learn(4)
        self.assertIn('首轮',self.get(k,'study')['reason'])
        with self.assertRaises(ValueError):
            self.approve(k)
        with self.assertRaises(ValueError):
            self.learn()
        self.assertEqual(self.h('state')['active'],'P0')

    def test_exact_reuse(self):
        d=dict(batch=self.a,task=self.t['task_id'],reuse=True)
        one=self.h('single',**d)
        two=self.get(self.h('single',**d)['id'],'single')
        self.assertEqual(two['origin'],one['id'])
        self.assertEqual(two['total'],0)
        other=self.get(self.h('single',**d,seed=2)['id'],'single')
        self.assertFalse(other['reused'])

    def test_gateway_disabled(self):
        with self.assertRaises(ValueError):
            self.h('single',batch=self.a,task=self.t['task_id'],model='dummy',model_version='1',provider='live')
        self.mock.assert_not_called()

    def test_ett_record(self):
        row=dict(complete=True,ok=True,output_tokens=90)
        t=dict(question='测量值是多少？',b0=100,initial=[row]*3,
               reduced=[dict(row,budget=k,output_tokens=70-k) for k in (10,20,30,40,50)])
        self.assertEqual(b.ETT.training_record(t)['label'],50)
        for r0 in t['reduced']:
            r0['complete']=False
        self.assertEqual(b.ETT.training_record(t)['label'],100)
        row['ok']=False
        self.assertIsNone(b.ETT.training_record(t))

    def test_exports(self):
        import shutil,subprocess
        if not shutil.which('node'):
            self.skipTest('导出模块测试需要 Node')
        j=self.h('start',batch=self.a)
        self.h('tick',id=j['id'],cursor=0)
        data=self.get(j['id'],'job')
        command="""import {experimentCSV} from './dist/export-v8.mjs'
        import {readFileSync} from 'node:fs'
        const job=JSON.parse(readFileSync(0,'utf8'))
        const csv=experimentCSV(job)
        if(csv.trim().split('\\n').length!==9 || !csv.includes(job.results[0].task_id))
          throw Error('导出行数或任务编号不符')
        """
        subprocess.run(['node','--input-type=module','-e',command],input=json.dumps(data).encode(),
                       cwd=Path(__file__).parent,check=True)

    def test_live_and_replay_mock_only(self):
        d=dict(batch=self.a,task=self.t['task_id'],provider='live',model='dummy',model_version='1',
               confirmed=True,allowed=1,config={'rounds':1})
        resp=dict(id='x',model='dummy',choices=[dict(finish_reason='stop',message=dict(content=r.simulate(self.t,100,1)))],
                  usage=dict(prompt_tokens=50,completion_tokens=42,total_tokens=92,
                             completion_tokens_details=dict(reasoning_tokens=13)))
        self.mock.side_effect=[resp,dict(resp,usage=None)]
        with patch.dict(os.environ,{'LINGMOU_URL':'https://test.invalid'}):
            a=self.get(self.h('single',**d)['id'],'single')
            missing=self.get(self.h('single',**d)['id'],'single')
        self.assertEqual(a['metrics']['reasoning'],13)
        self.assertEqual(a['total'],92)
        self.assertIsNone(missing['total'])
        self.assertIsNone(missing['metrics']['total'])
        self.assertEqual(self.mock.call_args.args[0]['max_tokens'],512)
        replay=dict(d,provider='replay',responses=a['replay_records'])
        self.assertEqual(self.get(self.h('single',**replay)['id'],'single')['total'],92)
        replay['responses'][0]['key']='bad'
        with self.assertRaises(ValueError):
            self.h('single',**replay)
        self.assertEqual(self.mock.call_count,2)

    def test_persisted_experiment(self):
        j=self.h('start',batch=self.a,reps=2)
        k=j['id']
        self.h('tick',id=k,cursor=0)
        j=self.h('pause',id=k)
        self.assertEqual(j['done'],8)
        with self.assertRaises(ValueError):
            self.h('tick',id=k,cursor=0)
        def finish(j):
            while j['done']<j['total']:
                j=self.h('tick',id=j['id'],cursor=j['done'])
            return self.get(j['id'],'job')
        a=finish(j)
        f=finish(self.h('repeat',id=k))
        self.assertEqual(a['metrics'],f['metrics'])
        self.assertEqual(len(a['results']),96)
        self.assertEqual(set(a['metrics']),set('ABCDEFGH'))
        self.assertEqual(len(set(x['seed'] for x in a['results'])),2)
        self.assertTrue(all(x['split']=='dev' for x in a['results']))

    def test_test_set_lock(self):
        self.h('start',batch=self.a,split='test',confirmed=True)
        with self.assertRaises(ValueError):
            self.learn()
        with self.assertRaises(ValueError):
            self.h('start',batch=self.a,split='test',seed=3,confirmed=True)

    def test_http(self):
        class Handler(start.Static):
            def log_message(self,*a):
                pass
        with start.ThreadingHTTPServer(('127.0.0.1',0),Handler) as server:
            url='http://127.0.0.1:%d/'%server.server_port
            with patch.object(start,'url',url,create=True):
                th=threading.Thread(target=server.serve_forever,daemon=True)
                th.start()
                try:
                    def call(op,**d):
                        req=request.Request(url+'api/task-supply/v8-'+op,json.dumps(d).encode(),
                            {'Origin':url.rstrip('/'),'Content-Type':'application/json'})
                        with request.build_opener(request.ProxyHandler({})).open(req,timeout=10) as f:
                            result=json.load(f)
                            self.assertNotIn('error',result)
                            return result
                    self.assertEqual(call('state')['active'],'P0')
                    self.assertEqual(call('config',config={'fixed':56})['fixed'],56)
                    sample=call('template')
                    batch=call('import',data=sample,name='示范')['id']
                    trial=call('single',batch=batch,task=b.admit(sample['train'][0])['task_id'])
                    self.assertGreater(call('detail',kind='single',**trial)['total'],0)
                finally:
                    server.shutdown()
                    th.join()


if __name__=='__main__':
    unittest.main(verbosity=2)
