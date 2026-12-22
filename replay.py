"""Join a complete grid of user-supplied /chat/completions responses to fixed prompts.
Usage denotes declared model usage. Input files are not trusted proof of billing.
"""
from contextvars import ContextVar
import rsi
ACTIVE=ContextVar('responses',default=None)
def requests(ds):
    for phase,group in ds.items():
        for row in group:
            for s in range(3):
                for b in range(5 if not s else 4):
                    a=[s,b]
                    p=dict(messages=rsi.prompt(row,a),max_tokens=512,temperature=0)
                    yield dict(phase=phase,task=row['id'],action=a,key=rsi.digest([row['id'],a,p]),payload=p)
def validate(ds,entries):
    expected={v['key']:(v['task'],*v['action']) for v in requests(ds)}
    rsi.check(type(entries)==list and len(entries)==len(expected),f'本批次需要完整 {len(expected)} 条回包，不能排除失败样本。')
    out={};models=set();ids=set();cost=0
    for i,v in enumerate(entries):
        try:
            key=expected.pop(v['key'])
            resp=v['response']
            u=resp['usage']
            p,c=u['prompt_tokens'],u['completion_tokens']
            choice=resp['choices'][0]
            rsi.check(type(p)==type(c)==int and p>0 and c>=0 and u.get('total_tokens',p+c)==p+c,'usage 不全或不一致')
            rsi.check(isinstance(resp['model'],str) and resp['model'].strip(),'模型标识缺失')
            rsi.check(isinstance(resp['id'],str) and resp['id'].strip() and resp['id'] not in ids,'缺失或重复调用编号')
            rsi.check(choice.get('finish_reason') and 'content' in choice['message'],'缺失响应正文或停止原因')
            rsi.check(not choice['message']['content'] or c>0,'正文非空但输出用量为零')
            models.add(resp['model']);ids.add(resp['id'])
            cost+=p+c;out[key]=resp
        except Exception as e:
            raise ValueError(f'第 {i+1} 条无效，请核对请求指纹、响应结构和 usage。'+str(e))
    rsi.check(len(models)==1,'每批只能包含同一固定模型的回包。')
    return out,models.pop(),cost

