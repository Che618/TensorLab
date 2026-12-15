from core import *
from http.server import HTTPServer,BaseHTTPRequestHandler
import base64,webbrowser,time,uuid,zipfile,re,functools
os.chdir(Path(__file__).parent)
db=Path('data')
db.mkdir(exist_ok=True)
def b64(b):return base64.b64encode(b).decode()
@functools.lru_cache
def engine():
    from rapidocr_onnxruntime import RapidOCR
    return RapidOCR(intra_op_num_threads=2,inter_op_num_threads=2)
def process(d):
    t=time.perf_counter()
    name=d['name']
    ext=name.split('.')[-1].lower()
    raw=base64.b64decode(d.get('file',''))
    src=d.get('text','').strip()
    image=b''
    preview=''
    words=[]
    note=[]
    step=None
    full=d['full']
    if raw:
        if ext in ('txt','json','csv','md'):
            try: src=raw.decode('utf-8-sig')
            except UnicodeError:src=raw.decode('gb18030')
        elif ext=='docx':
            import docx
            doc=docx.Document(io.BytesIO(raw))
            src='\n'.join([p.text for p in doc.paragraphs]+['\t'.join(c.text for c in r.cells) for table in doc.tables for r in table.rows])
        elif ext=='pdf':
            import fitz
            with fitz.open(stream=raw,filetype='pdf') as pdf:
                pages=[p.get_text() for p in pdf]
                if any(not p.strip() for p in pages):note.append('部分 PDF 页没有文本层，请将扫描页转成图片识别')
                src='\n'.join(pages)
        else:
            image=raw
            im=ImageOps.exif_transpose(Image.open(io.BytesIO(raw))).convert('RGB')
            thumb=im.copy();thumb.thumbnail((900,1000))
            buf=io.BytesIO();thumb.save(buf,'JPEG',quality=87);preview=b64(buf.getvalue())
            if not src and (d['ocr'] or not full):
                key=digest(raw+b'rapidocr1.4.4v1')
                path=db/(key+'.ocr')
                hit=path.exists() and not d.get('force') and path.with_suffix('.proof').exists() and digest(path.read_bytes())==path.with_suffix('.proof').read_text()
                try:
                    if hit:words=json.loads(path.read_text('utf8'))
                    else:
                        res,_=engine()(np.asarray(im)[:,:,::-1].copy())
                        for pts,txt,score in res or []:
                            a=np.array(pts)
                            box=np.rint(np.r_[a.min(0),a.max(0)]).astype(int).tolist()
                            words.append(dict(text=txt,box=box,score=float(score)))
                        path.write_text(json.dumps(words),'utf8')
                        path.with_suffix('.proof').write_text(digest(path.read_bytes()))
                    if words:
                        src=json.dumps(dict(form=[dict(words=words)]),ensure_ascii=False)
                        step=dict(name='文字识别',hit=hit,key=key,shape=[len(words)],dtype='JSON')
                    else:note.append('没有识别到文字，可用更清晰的原图或补录文字')
                except Exception as e:note.append('OCR 未完成，可手动补录文字。'+str(e))
    if not image and not src.strip():raise ValueError('未读到正文，请粘贴文字或将扫描页转成图片')
    if not full and not src.strip():raise ValueError(' '.join(note) or '没有可提取的文字')
    result=dict(rows=[],warnings=[],mode='提取文字',size=d['size'])
    if full:
        result=run(image,src,d['size'],db,force=d.get('force',False))
        if image:
            def tensor(label):
                key=next(a['key'] for a in result['rows'] if a['name']==label)
                return np.load(db/(key+'.npy'),allow_pickle=False)
            result['colors']=np.rint(tensor('分块均色')*255).astype(int).tolist()
            out=io.BytesIO()
            Image.fromarray(np.rint(tensor('图像像素').transpose(1,2,0)*255).astype('uint8')).save(out,'PNG')
            result['standard']=b64(out.getvalue())
        body='\n'.join(result.pop('preview'))
    else:body=src
    if words:body='\n'.join(w['text'] for w in words)
    if step:result['rows'].insert(0,step)
    result['warnings']+=note
    result.update(id=uuid.uuid4().hex,name=name,body=body,thumb=preview,words=words,full=full,
        created=time.strftime('%m-%d %H:%M:%S'),ms=round((time.perf_counter()-t)*1000,1),inputHash=digest(raw))
    (db/(result['id']+'.json')).write_text(json.dumps(result,ensure_ascii=False),'utf8')
    return result
def export(r):
    buf=io.BytesIO()
    with zipfile.ZipFile(buf,'w',zipfile.ZIP_DEFLATED) as z:
        z.writestr('manifest.json',json.dumps({k:v for k,v in r.items() if k!='thumb'},ensure_ascii=False,indent=2))
        if r['body']:z.writestr('text.txt',r['body'])
        for i,row in enumerate(r['rows']):
            if row['dtype']=='JSON':continue
            p=db/(row['key']+'.npy')
            if digest(p.read_bytes())!=row['sha']:raise ValueError('文件校验失败，请重新生成')
            z.write(p,str(i+1)+'_'+row['name']+'.npy')
    return buf.getvalue()
class Handler(BaseHTTPRequestHandler):
    def send(self,b,mime='application/json',code=200):
        if not isinstance(b,bytes):b=json.dumps(b).encode()
        self.send_response(code);self.send_header('Content-Type',mime);self.send_header('Cache-Control','no-store')
        self.end_headers();self.wfile.write(b)
    def do_GET(self):
        if self.path=='/':return self.send(Path('index.html').read_bytes(),'text/html;charset=utf-8')
        if self.path=='/history':
            items=[]
            for p in sorted(db.glob('*.json'),key=lambda p:-p.stat().st_mtime)[:100]:
                r=json.loads(p.read_text('utf8'))
                items.append({k:r[k] for k in ['id','name','created','mode']})
            return self.send(items)
        if re.fullmatch('/[a-f0-9]{32}(.zip)?',self.path):
            p=db/(self.path[1:33]+'.json')
            if p.exists():
                if self.path.endswith('.zip'):return self.send(export(json.loads(p.read_text('utf8'))),'application/zip')
                return self.send(p.read_bytes())
        self.send_error(404)
    def do_POST(self):
        if self.headers.get('Origin')!=url or not self.path.startswith('/api/task-supply/'):return self.send_error(403)
        try:
            n=int(self.headers['Content-Length'])
            if n>50000000:raise ValueError('文件过大，请拆分至 32 MB 以下')
            from supply import handle
            self.send(handle(self.path.split('/')[-1],json.loads(self.rfile.read(n)),process))
        except Exception as e:self.send(dict(error='请检查文件格式或内容。'+str(e)),code=400)
if __name__=='__main__':
    server=HTTPServer(('127.0.0.1',0),Handler)
    url='http://127.0.0.1:'+str(server.server_port)
    print(url,flush=True)
    webbrowser.open(url)
    server.serve_forever()
