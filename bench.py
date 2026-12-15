"""离线比对三种策略，同一文件按 16、16、32、32 回放。"""
from core import *
import sys,time,csv
def bench(path):
    raw=path.read_bytes() if path.suffix.lower() not in ('.txt','.md') else b''
    src='' if raw else path.read_text('utf-8-sig')
    with tempfile.TemporaryDirectory() as tmp:
        refs=[];whole={}
        for mode in ['full','file+config','dependency']:
            for i,s in enumerate([16,16,32,32]):
                start=time.perf_counter()
                key=(digest(raw or src.encode()),s)
                if mode=='file+config' and key in whole:
                    hashes=[digest(p.read_bytes()) for p in whole[key]]
                    hits=len(hashes)
                else:
                    folder=Path(tmp)/mode
                    rows=run(raw,src,s,folder,mode!='dependency')['rows']
                    hashes=[r['sha'] for r in rows];hits=sum(r['hit'] for r in rows)
                    if mode=='file+config':whole[key]=[folder/(r['key']+'.npy') for r in rows]
                elapsed=round((time.perf_counter()-start)*1000,3)
                if mode=='full':refs.append(hashes)
                yield [path.name,mode,i+1,s,hits,len(hashes),len(hashes)-hits,elapsed,hashes==refs[i]]
if __name__=='__main__':
    out=csv.writer(sys.stdout)
    out.writerow(['file','method','round','patch','hits','nodes','computed','ms','equal'])
    for arg in sys.argv[1:]:
        p=Path(arg)
        for f in sorted(p.iterdir()) if p.is_dir() else [p]:
            if f.suffix.lower() in ('.png','.jpg','.jpeg','.webp','.txt','.md','.tif','.tiff'):out.writerows(bench(f))
