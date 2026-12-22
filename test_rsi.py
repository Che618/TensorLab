"""Run python test_rsi.py; no external requests."""
import copy,os,json,tempfile,unittest,io,base64
from pathlib import Path
from unittest.mock import patch
import rsi,counts,replay

class Tests(unittest.TestCase):
    def setUp(self):
        folder=tempfile.TemporaryDirectory();self.addCleanup(folder.cleanup)
        old=rsi.ROOT;self.addCleanup(setattr,rsi,'ROOT',old)
        rsi.ROOT=Path(folder.name)
        counts.MODE.set('cl100k_base')
        self.ds=rsi.builtin()
    def call(self,op,**kw):return rsi.handle('rsi-'+op,kw)
    def test_quality(self):
        d=rsi.template()['dev'][1]
        for override in [dict(text='风景照'),dict(verified=False),dict(value=99),dict(text=d['text']+'\n'+d['text']),dict(unit='K')]:
            with self.assertRaises(ValueError):rsi.admit(dict(d,**override))
        self.assertTrue(rsi.validate(['A','10:00',True,2,'°C'],['A','10:00','1','2','°C']))
        bad=rsi.template();bad['test'][0]=bad['dev'][0]
        with self.assertRaises(ValueError):rsi.pool(bad)
        self.assertEqual(rsi.pool(rsi.template()),self.ds)
    def test_images(self):
        try:from PIL import Image,ImageDraw
        except ImportError:self.skipTest('Pillow optional')
        d=rsi.template()['dev'][1]
        b=io.BytesIO();im=Image.new('L',(600,420),255)
        ImageDraw.Draw(im).text((20,20),'WATER REPORT A02 09:00',fill=0)
        im.save(b,format='PNG')
        d.update(kind='image',image=base64.b64encode(b.getvalue()).decode())
        with self.assertRaises(ValueError):rsi.admit(d)
        self.assertIn('imageHash',rsi.admit(dict(d,aligned=True)))
    def test_search(self):
        x=rsi.research(self.ds)
        self.assertEqual(x['policy'],[[2,2],[1,2]])
        for r in x['track']:
            self.assertLess(r['after']['total'],r['before']['total'])
            self.assertEqual(r['after']['ok'],8)
        rows=[q['stats'] for q in x['rows']]
        self.assertEqual(rows[0]['total'],2484)
        self.assertEqual(rows[-1]['total'],984)
        self.assertEqual(rows[3]['ok'],4)
        self.assertEqual(rows[4]['retry'],1224)
        self.assertEqual(rows[5]['over'],8)
        self.assertEqual(rows[5]['out'],rows[0]['out'])
        self.assertTrue(any(q['reason']=='首轮质量下降' for t in x['track'] for q in t['trials']))
        control=rsi.research(self.ds,use_memory=False)
        self.assertEqual(x['policy'],control['policy'])
        self.assertLess(x['screening'],control['screening'])
        self.assertGreater(x['avoided'],0)
        # Test examples must never determine the next candidate.
        x2=rsi.research(dict(self.ds,test=self.ds['test'][:1]))
        self.assertEqual(x['track'],x2['track'])
    def test_approval(self):
        a=self.call('state')
        with self.assertRaises(ValueError):self.call('release',version=0,step=7)
        x=self.call('release',version=0,step=7,confirmed=True)
        self.assertEqual(x['active'],7)
        with self.assertRaises(ValueError):self.call('undo',version=0)
        self.assertEqual(self.call('undo',version=1)['active'],0)
        self.call('release',version=2,step=7,confirmed=True)
        self.assertEqual(self.call('negative',version=3,reason='参考值错误')['active'],0)
        with self.assertRaises(ValueError):self.call('release',version=4,step=7,confirmed=True)
    def traces(self):
        lookup={x['id']:x for ds in self.ds.values() for x in ds}
        rows=[]
        for v in self.call('requests'):
            c=rsi.once(lookup[v['task']],v['action'])
            # Deliberately different from local measurements.
            body=c['body'] if v['action'][1]!=2 else '{}'
            rows.append(dict(key=v['key'],response=dict(id=v['key'],model='test-v1',usage=dict(prompt_tokens=c['input'],completion_tokens=c['output']),choices=[dict(message=dict(content=body),finish_reason='stop')])))
        return rows
    def test_observed(self):
        t=self.traces()
        self.assertEqual(len(t),364)
        with self.assertRaises(ValueError):self.call('import',responses=t[:-1])
        with self.assertRaises(ValueError):self.call('import',responses=t[:-1]+t[:1])
        a=self.call('import',responses=t)
        self.assertNotEqual(a['report']['policy'],[[2,2],[1,2]])
        self.assertEqual(a['report']['policy'],[[2,1],[1,1]])
        d=a['ds']['test'][0]
        r=self.call('trial',id=a['id'],action=[2,2],task=d['id'])
        self.assertFalse(r['attempt']['first']);self.assertTrue(r['attempt']['ok'])
        self.assertIsNone(replay.ACTIVE.get())
        del t[0]['response']['usage']
        with self.assertRaises(ValueError):self.call('import',responses=t)
    def test_missing_usage(self):
        d=self.ds['dev'][1]
        with patch('supply.gateway',return_value={'choices':[]}) as g:
            a=rsi.pair(d,[[2,2]]*2,'dummy')
            self.assertIsNone(a['delta']);self.assertIsNone(a['volume']);self.assertEqual(g.call_count,1)
    def test_live_fallback(self):
        d=self.ds['dev'][1]
        with patch('supply.gateway') as g:
            gold=rsi.once(d,[0,0])['body']
            def f(b):
                return dict(model='model-A',usage=dict(prompt_tokens=110,completion_tokens=70),choices=[dict(message=dict(content=b),finish_reason='stop')])
            g.side_effect=[f(gold),f('[]'),f(gold)]
            a=rsi.pair(d,[[2,2]]*2,'dummy')
            self.assertEqual(a['volume'],540);self.assertEqual(a['delta'],-180)
            self.assertEqual(g.call_count,3)
            self.assertNotIn('gold',g.call_args.args[0])
if __name__=='__main__':unittest.main(verbosity=2)
