import io,os,json,base64,hashlib,functools,sqlite3,zipfile,time
from pathlib import Path
from contextlib import closing
root=Path(__file__).resolve().parent/'records'
def key(b):return hashlib.sha256(b).hexdigest()
@functools.lru_cache
def ocr_engine():
    from rapidocr_onnxruntime import RapidOCR
    return RapidOCR(intra_op_num_threads=2,inter_op_num_threads=2)
def decode(raw):
    from PIL import Image,ImageOps
    im=Image.open(io.BytesIO(raw))
    if im.width*im.height>20000000:raise ValueError('请缩小到 2000 万像素以内')
    return ImageOps.exif_transpose(im).convert('RGB')
@functools.lru_cache(maxsize=2)
def encoder(path):
    from sentence_transformers import SentenceTransformer
    return SentenceTransformer(path,local_files_only=True)
def handle(path,d):
    root.mkdir(exist_ok=True)
    with closing(sqlite3.connect(root/'assets.db')) as c,c:
        c.execute('CREATE TABLE IF NOT EXISTS assets(id PRIMARY KEY,name,kind,stamp,meta,blob)')
        if path=='assets':
            return [dict(id=i,name=n,kind=k,size=s,meta=json.loads(m)) for i,n,k,s,m in c.execute('SELECT id,name,kind,length(blob),meta FROM assets WHERE instr(lower(name),lower(?))>0 ORDER BY stamp DESC LIMIT 200',(d.get('search',''),))]
        if path=='restore':
            row=c.execute("SELECT blob FROM assets WHERE id=? AND kind='bundle'",(d['id'],)).fetchone()
            if not row or key(row[0])!=d['id']:raise ValueError('归档缺失或校验失败')
            return dict(file=base64.b64encode(row[0]).decode())
        if path=='embeddings':
            import numpy as np
            mode=d['mode']
            folder=os.environ.get('TENSORLAB_TEXT_MODEL' if mode=='text' else 'TENSORLAB_IMAGE_MODEL')
            if not folder or not Path(folder).is_dir():raise ValueError('未配置本地模型目录，请参考接入说明')
            inputs=d['inputs']
            if not 1<=len(inputs)<=128:raise ValueError('一次最多 128 个样本')
            if mode=='image':inputs=[decode(base64.b64decode(x)) for x in inputs]
            arr=np.asarray(encoder(folder).encode(inputs,normalize_embeddings=True),dtype=np.float32)
            if arr.ndim!=2 or not np.isfinite(arr).all():raise ValueError('无效模型输出')
            return dict(shape=arr.shape,values=arr.tolist(),model=Path(folder).name)
        raw=base64.b64decode(d['file'],validate=True)
        if path=='archive':
            ident=key(raw)
            with zipfile.ZipFile(io.BytesIO(raw)) as z:
                item=z.getinfo('manifest.json')
                if item.file_size>2000000:raise ValueError('清单过大')
                r=json.loads(z.read(item))
                if 'source.bin' not in z.namelist():raise ValueError('原件缺失')
                meta=dict(task=r['id'],source=r['src'],nodes=len(r['steps']))
            c.execute("INSERT OR IGNORE INTO assets VALUES(?,?,?,?,?,?)",(ident,r['name'],'bundle',time.time(),json.dumps(meta),raw))
            return dict(id=ident)
        if path!='ocr':raise ValueError('未知操作')
        ident=key(b'rapidocr-1.4.4:'+raw)
        row=c.execute('SELECT blob FROM assets WHERE id=?',(ident,)).fetchone()
        if row:return dict(**json.loads(row[0]),hit=True)
        try:
            import numpy as np
            im=decode(raw)
            lines,_=ocr_engine()(np.asarray(im)[:,:,::-1].copy())
        except ImportError as e:raise ValueError('请先运行 install-ocr.bat，然后重启服务。'+str(e))
        words=[]
        for pts,text,score in lines or []:
            a=np.asarray(pts)
            box=np.rint(np.r_[a.min(0),a.max(0)]).astype(int)
            box=np.clip(box,0,[im.width,im.height]*2)
            words.append(dict(text=text,box=box.tolist(),score=float(score)))
        result=dict(width=im.width,height=im.height,form=[dict(words=words)])
        c.execute('INSERT OR IGNORE INTO assets VALUES(?,?,?,?,?,?)',(ident,d['name'],'ocr',time.time(),json.dumps(dict(lines=len(words))),json.dumps(result).encode()))
        return dict(**result,hit=False)
