"""Optional, billed collection. Run yourself with a reviewed request export and a new output path."""
import sys,os,json,argparse
from pathlib import Path
import rsi,supply
def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('plan',type=Path)
    parser.add_argument('output',type=Path)
    parser.add_argument('model')
    parser.add_argument('--allow-paid',type=int,default=0,help='Explicit maximum number of additional billed requests')
    a=parser.parse_args()
    rows=json.loads(a.plan.read_text('utf-8-sig'))
    out=json.loads(a.output.read_text('utf-8-sig')) if a.output.exists() else []
    if not rows or a.plan.resolve()==a.output.resolve():sys.exit('计划为空或路径冲突')
    for i,x in enumerate(rows):
        p=x['payload']
        if set(p)!={'messages','max_tokens','temperature'} or p['max_tokens']!=512 or p['temperature']!=0 or x['key']!=rsi.digest([x['task'],x['action'],p]):sys.exit('计划已修改')
        if i<len(out) and (out[i]['key']!=x['key'] or out[i].get('requested')!=a.model):sys.exit('已有记录不匹配')
    total=len(rows)-len(out)
    print('Remaining calls:',total,' / Model:',a.model)
    if total<=0:return
    if total>a.allow_paid:sys.exit('仅预检，未发请求。请先核对授权、输出文件和费用上限。')
    if not os.getenv('LINGMOU_URL'):sys.exit('缺少 LINGMOU_URL')
    for x in rows[len(out):]:
        req=dict(x['payload'],model=a.model)
        for k in ('device','project'):
            if os.getenv('LINGMOU_'+k.upper()+'_ID'):req[k+'_id']=os.environ['LINGMOU_'+k.upper()+'_ID']
        response=supply.gateway(req)
        out.append(dict(key=x['key'],requested=a.model,response={k:response.get(k) for k in ('model','choices','id','usage')}))
        tmp=a.output.with_suffix(a.output.suffix+'.tmp')
        tmp.write_text(rsi.dump(out),'utf-8');tmp.replace(a.output)
        print(len(out),'/',len(rows),flush=True)
        if not response.get('usage'):sys.exit('用量缺失，停止。请核对网关。')
if __name__=='__main__':main()
