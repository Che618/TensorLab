"""Rebuild an auditable lookup for demo texts only. Does not store API credentials."""
import os,json,hashlib,functools
from pathlib import Path
from contextvars import ContextVar
ROOT=Path(__file__).resolve().parent
FILE=ROOT/'demo-counts.json'
MODE=ContextVar('counter',default='cl100k_base')
@functools.lru_cache
def data():
    return json.loads(FILE.read_text('utf-8'))['lengths'] if FILE.exists() else {}
def key(s):
    return hashlib.sha256(s.encode('utf-8')).hexdigest()
def ready():
    return (ROOT/'records'/'tokens.ready').exists()
@functools.lru_cache
def tokenizer():
    import tiktoken
    os.environ['TIKTOKEN_CACHE_DIR']=str(ROOT/'records'/'token-cache')
    return tiktoken.get_encoding('cl100k_base')
def length(s):
    if MODE.get()=='build':
        t=len(tokenizer().encode_ordinary(s));data()[key(s)]=t;return t
    v=data().get(key(s))
    if v is not None:return v
    if not ready():raise ValueError('未安装扩展分词器，请执行 python counts.py install 后重启。')
    return len(tokenizer().encode_ordinary(s))
if __name__=='__main__':
    import sys
    sys.modules["counts"]=sys.modules[__name__]
    (ROOT/'records').mkdir(exist_ok=True)
    tk=tokenizer()
    (ROOT/'records'/'tokens.ready').write_text('cl100k_base')
    if sys.argv[1:]==['build']:
        import rsi
        data().clear()
        MODE.set('build')
        for group in rsi.builtin().values():
            for x in group:
                for i in range(3):
                    for b in range(5):
                        rsi.once(x,[i,b])
        FILE.write_text(json.dumps(dict(encoding=tk.name,lengths=data()),sort_keys=True,indent=1),'utf-8')
        print('Unique strings:',len(data()))
    print('Tokenizer ready:',tk.name)

