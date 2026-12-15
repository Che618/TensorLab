import hashlib,json,io,os,tempfile
from pathlib import Path
import numpy as np
from PIL import Image,ImageOps
def digest(b):return hashlib.sha256(b).hexdigest()
def run(raw,source,size=16,root='cache',force=False):
    assert size in (16,32)
    root=Path(root);root.mkdir(exist_ok=True)
    rows=[]
    def node(name,deps,fn):
        key=digest(json.dumps([name,'v1',deps,np.__version__,Image.__version__]).encode())
        path=root/(key+'.npy')
        proof=path.with_suffix('.sha')
        hit=not force and path.exists() and proof.exists() and digest(path.read_bytes())==proof.read_text()
        if not hit:
            a=np.asarray(fn())
            if not a.size or not np.isfinite(a).all():raise ValueError('空张量或非法数值')
            with tempfile.NamedTemporaryFile(dir=root,delete=False) as f:np.save(f,a,allow_pickle=False)
            os.replace(f.name,path)
            proof.write_text(digest(path.read_bytes()))
        a=np.load(path,allow_pickle=False)
        rows.append(dict(name=name,key=key,inputs=deps,shape=list(a.shape),dtype=str(a.dtype),hit=hit,sha=digest(path.read_bytes()),sample=a.flatten()[:6].tolist()))
        return a,key
    warnings=[]
    if not raw and not source.strip():raise ValueError('请提供图片或文字')
    if raw:
        im=Image.open(io.BytesIO(raw))
        im=ImageOps.exif_transpose(im)
        w,h=im.size
    boxes=None
    source=source.strip()
    lines=[l.strip() for l in source.splitlines() if l.strip()]
    if source.startswith(('{','[')):
        try: obj=json.loads(source)
        except ValueError:
            warnings.append('JSON 无法解析，按普通文本处理')
        else:
            if isinstance(obj,dict) and isinstance(obj.get('form'),list):
                words=[v for e in obj['form'] if isinstance(e,dict) for v in (e.get('words') or [e]) if isinstance(v,dict) and str(v.get('text','')).strip()]
                lines=[str(v['text']).strip() for v in words]
                if not lines:raise ValueError('标注没有可用文字，请检查 form 或改用纯文本')
                if raw:
                    try:
                        boxes=[v['box'] for v in words]
                        if not all(0<=x<r<=w and 0<=y<b<=h for x,y,r,b in boxes):raise ValueError()
                    except (TypeError,KeyError,ValueError):
                        boxes=None
                        warnings.append('坐标缺失或越界，保留文字，跳过图文对齐')
            else:warnings.append('普通 JSON 按原文编码，不使用位置框')
    chunks=[]
    for line in lines:
        part='';length=0
        for ch in line:
            k=len(ch.encode())
            if length+k>512:
                chunks.append(part);part='';length=0
            part+=ch;length+=k
        if part:chunks.append(part)
    if len(chunks)!=len(lines):
        warnings.append('长行已自动切分，分块后不做坐标对齐')
        boxes=None
    lines=chunks
    if len(lines)>30000:raise ValueError('超过 30000 个文本块，请分批导入')
    data=[list(l.encode()) for l in lines]

    if lines:
        ids,ik=node('文本字节',[digest(json.dumps(lines).encode())],lambda:np.array([l+[256]*(512-len(l)) for l in data],np.int32))
        mask,mk=node('有效位',[ik],lambda:(ids!=256).astype('uint8'))
        freq,fk=node('字节频率',[ik,mk],lambda:np.array([np.bincount(row,minlength=257)[:256]/m.sum() for row,m in zip(ids,mask)],'float32'))
    if raw:
        pix,pk=node('图像像素',[digest(raw)],lambda:np.asarray(im.convert('RGB').resize((224,224),Image.Resampling.BILINEAR),dtype='float32').transpose(2,0,1)/255)
        n=224//size
        patches,ak=node('图像分块',[pk,size],lambda:pix.reshape(3,n,size,n,size).transpose(1,3,0,2,4).reshape(n*n,3,size,size))
        rgb,rk=node('分块均色',[ak],lambda:patches.mean((2,3)))
    import adapters
    tv=os.getenv('TEXT_ENCODER_VERSION')
    vv=os.getenv('VISION_ENCODER_VERSION')
    if tv and lines:
        pair,tk=node('模型编码',[ik,tv],lambda:np.stack(adapters.tokenize(lines,tv)))
        node('文本嵌入',[tk,tv],lambda:adapters.text_embedding(pair[0],pair[1],tv))
    if vv and raw:
        node('视觉嵌入',[ak,vv],lambda:adapters.vision_embedding(patches,vv))
    if boxes:
        box,bk=node('位置框',[digest(json.dumps(boxes).encode()),w,h],lambda:np.rint(np.array(boxes)*1000/[w,h,w,h]).astype('int32'))
        node('词与图块索引',[fk,bk,rk],lambda:np.array([[i,min(n-1,(y+b)*n//2000)*n+min(n-1,(x+r)*n//2000)] for i,(x,y,r,b) in enumerate(box)],'int32'))
    result=dict(image=digest(raw),source=digest(source.encode()),size=size,rows=rows,preview=lines,mode='词框对齐' if boxes else ('双路独立' if lines and raw else '仅图片' if raw else '仅文本'),warnings=warnings,version='v1')
    with (root/'runs.jsonl').open('a',encoding='utf8') as log:print(json.dumps(dict(result,preview=[]),ensure_ascii=False),file=log)
    return result
