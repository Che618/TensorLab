"""python ocr_bench.py dataset.zip > my-report.csv"""
import sys,io,zipfile,base64,json,re,collections,time,csv,tempfile
from pathlib import Path
import resources
def words(s):
    return collections.Counter(re.findall(r'[a-z0-9]+',s.lower()))
def main():
    with tempfile.TemporaryDirectory() as d,zipfile.ZipFile(sys.argv[1]) as z:
        resources.root=Path(d)
        out=csv.writer(sys.stdout)
        out.writerow(['id','gold','pred','matched','recognition_ms','cached_ms','identical'])
        paths=sorted(x for x in z.namelist() if x.startswith('dataset/testing_data/images/') and x.endswith('.png'))
        if not paths:raise ValueError('需要官方 FUNSD 数据包')
        for k in paths:
            payload=dict(file=base64.b64encode(z.read(k)),name=k)
            ann=json.loads(z.read(k.replace('/images/','/annotations/').replace('.png','.json')))
            gold=words(' '.join(w['text'] for g in ann['form'] for w in g['words']))
            t=time.perf_counter();a=resources.handle('ocr',payload)
            u=time.perf_counter();b=resources.handle('ocr',payload);v=time.perf_counter()
            pred=words(' '.join(w['text'] for w in a['form'][0]['words']))
            out.writerow([k.split('/')[-1],sum(gold.values()),sum(pred.values()),sum((gold&pred).values()),round(1000*(u-t),2),round(1000*(v-u),2),b['hit'] and a['form']==b['form']])
if __name__=='__main__':main()
