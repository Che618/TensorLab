"""单任务优化。执行器、验证器和搜索器之间只交换显式数据。"""
import json
import math
import statistics as stats
import time
from decimal import Decimal, InvalidOperation
import os
import supply
from budget import MODEL, VERSION, KINDS, LIMIT, public, features, predict, similarity, clamp, length
from rsi import dump, check, digest

DEFAULT = dict(fixed=96, rounds=6, cap=5000, patience=2, gain=2, horizon=20, audit=10)
METHODS = dict(A='无预算提示', B='固定预算', C='规则预算', D='历史近邻',
               E='动态搜索', F='动态 + 失败记忆', G='动态 + 学习', H='完整 RSI')
# 受控消融，两项因素为失败记忆与初始预测器。搜索规则完全共享。
BASE = dict(id='P0', rows=[], weights=[], evidence=[], parent=None)


def config(raw):
    out = {}
    for k, (lo, hi) in zip(DEFAULT, [(8,384),(1,12),(50,100000),(1,8),(1,100),(0,500),(0,100)]):
        v = raw.get(k, DEFAULT[k])
        check(type(v)==int and lo<=v<=hi, f'{k} 必须在 {lo} 至 {hi} 之间')
        out[k]=v
    return out


def messages(t,b):
    goal = ['最后一次读数','末次减首次的温差','最高温与最低温的差'][KINDS.index(t['task_type'])]
    sys = '读取水温记录。求'+goal+'，沿用记录单位。仅返回 JSON 对象，结果键为[数值,单位]，依据键为简要说明。'
    if b is not None:
        sys += f'尽量在 {b} 个输出 Token 内完成。'
    return [dict(role='system',content=sys),dict(role='user',content=t['text'])]


def simulate(t,b,seed):
    # 受控合成响应面。预算不足时更易漏项；偶发格式错使单次结果非单调。
    lines = [s.split() for s in t['text'].splitlines()]
    v = [Decimal(s[3]) for s in lines]
    kind = KINDS.index(t['task_type'])
    result = [v[-1],v[-1]-v[0],max(v)-min(v)][kind]
    rng = int(digest([t['task_id'],seed,b])[:10],16)
    need = (25,38,45)[kind] + (0,1,3)[kind]*len(lines) + rng%7
    available = b if b is not None else 170
    detail = ['记录共'+str(len(lines))+'行，取末行。','末行减首行。','比较全部读数。'][kind]
    for row in lines:
        fact = row[1]+'读数'+row[3]+'。'
        if length(detail+fact)+20 > available:
            break
        detail += fact
    if available < need:
        return dump({'结果':[str(result),None],'依据':''})
    if rng%47==0:
        return '格式异常'
    return dump({'结果':[str(result),lines[-1][4]],'依据':detail})


def grade(body, ref):
    try:
        def strict(items):
            if len(items)!=len(dict(items)):
                raise ValueError()
            return dict(items)
        obj = json.loads(body,object_pairs_hook=strict)
        assertive = isinstance(obj,dict) and set(obj)=={'结果','依据'} and type(obj['结果']) is list
        if not assertive or len(obj['结果'])!=2:
            return 0, '格式错误'
        v,u = obj['结果']
        if u is None or not isinstance(obj['依据'],str) or not obj['依据'].strip():
            return 0, '缺项'
        if u!=ref[1]:
            return .5, '单位错误'
        if Decimal(str(v))!=Decimal(ref[0]):
            return .5, '数值错误'
        return 1, ''
    except (InvalidOperation,ValueError,TypeError,RecursionError):
        return 0, '格式错误'


def read_response(resp, expected):
    usage = resp.get('usage') or {}
    a,b = usage.get('prompt_tokens'),usage.get('completion_tokens')
    reason = (usage.get('completion_tokens_details') or {}).get('reasoning_tokens',usage.get('reasoning_tokens'))
    if type(reason)!=int or type(b)!=int or not 0<=reason<=b:
        reason = None
    ok = (type(a)==type(b)==int and a>0 and b>=0 and usage.get('total_tokens',a+b)==a+b)
    choice = (resp.get('choices') or [{}])[0]
    body = (choice.get('message') or {}).get('content')
    if body and b==0:
        ok=False
    fault = ('计量缺失或冲突' if not ok else '模型不一致' if resp.get('model')!=expected
             else '生成截断' if choice.get('finish_reason')!='stop' else '')
    return body if isinstance(body,str) else '', a if ok else None, b if ok else None, reason if ok else None, fault


def execute(t, b, seed, model, provider, remaining, traces=None):
    msgs = messages(t,b)
    proxy = sum(length(x['content']) for x in msgs)
    request = dict(model=model,messages=msgs,max_tokens=LIMIT,temperature=0)
    start = time.perf_counter()
    resp = {}
    if provider=='offline':
        body = simulate(t,b,seed)
        a,o,reason,fault = proxy,length(body),None,''
        if a+o>remaining:
            return None
    else:
        # 网关的聊天模板未知，发送前按正文 UTF-8 字节及封装余量保守预留。
        if provider=='live' and remaining < LIMIT+128+sum(len(x['content'].encode()) for x in msgs):
            return None
        try:
            if provider=='live':
                for name in ('device','project'):
                    key = 'LINGMOU_'+name.upper()+'_ID'
                    if os.getenv(key):
                        request[name+'_id']=os.environ[key]
                resp=supply.gateway(request)
            else:
                resp=traces[(t['task_id'],b)]
            body,a,o,reason,fault=read_response(resp,model)
        except Exception as exc:
            body,a,o,reason,fault='',None,None,None,'执行异常 '+type(exc).__name__
    replay=None
    if provider=='live' and isinstance(resp,dict) and resp:
        # 仅保留白名单响应字段，复放指纹不含账户和设备标识。
        standard={k:request[k] for k in ('model','messages','temperature','max_tokens')}
        replay=dict(budget=b,key=digest(standard),
                    response={k:resp.get(k) for k in ('id','model','choices','usage')})
    return dict(body=body,actual_input_tokens=a,actual_output_tokens=o,reasoning_tokens=reason,replay=replay,
                raw_usage=resp.get('usage') if isinstance(resp,dict) else None,
                total_cost=a+o if a is not None else None, fault=fault, request=request,
                request_id=resp.get('id') if isinstance(resp,dict) else None,
                returned_model=resp.get('model') if isinstance(resp,dict) else None,
                elapsed_ms=round(1000*(time.perf_counter()-start),3))


def risk(x,b,evidence,now):
    # 只比较近预算和同契约；成功反证抵消负证据。相似记录最多延后一次。
    used=[]
    for e in evidence:
        age=(now-e['timestamp'])/86400
        sim=similarity(x,e['features'])
        if not 0<=age<30 or sim<.65 or abs(e['budget']-b)>max(4,.16*b):
            continue
        w=sim*(1-age/30)*e['confidence']/(1+abs(e['budget']-b)/8)
        used.append(dict(task=e['task_id'],budget=e['budget'],reason=e['reason'],weight=round(w,3)))
    good=sum(r['weight'] for r in used if not r['reason'])
    bad=sum(r['weight'] for r in used if r['reason'])
    return round((bad+0.5)/(1+good+bad),3),used


def proposals(history, pred, cfg, remaining, x, evidence, seed, now, deferred):
    last=history[-1]
    b=last['candidate_budget']
    wins=[r for r in history if r['success']]
    fails=[r['candidate_budget'] for r in history if not r['success']]
    ok=min((r['candidate_budget'] for r in wins),default=None)
    u=pred['uncertainty']
    opts=[]
    def add(v,why):
        k=clamp(v)
        if k not in [r['candidate_budget'] for r in history] and not any(c['budget']==k for c in opts):
            opts.append(dict(budget=k, reason=why))
    if not last['success']:
        upper=min((r['candidate_budget'] for r in wins if r['candidate_budget']>b),default=None)
        if upper:
            add((upper+b)/2,'失败后上调，复查较高成功点与失败点之间的预算')
        elif not wins:
            add(b*(1.35+.32*u)+x['complexity'],'尚无合格结果，扩大预算并回退')
            add(max(128,b+48),'尝试宽松预算')
        else:
            add(b*.8,'已有更低的成功点，检查非单调响应')
    if wins:
        low=max([v for v in fails if v<ok] or [0])
        if low:
            add((low+ok)/2,'在成功和失败点之间缩小步长')
        add(ok*(.75-.18*u),'尝试减少宽裕预算，步长由估计不确定性决定')
        add(ok*.87,'保守降档，限制首次错误风险')
    if pred['estimator'] in ('ridge','knn') and pred['neighbors']:
        add(stats.median(t['label'] for t in pred['neighbors']),'复查近邻稳定预算')
    if not opts:
        return [],None
    for c in opts:
        k=c['budget']
        risk_score,used=risk(x,k,evidence,now)
        revisit=bool(used and int(digest([x,seed,k])[:8],16)%100<cfg['audit'])
        delay=bool(risk_score>=.65 and used and not revisit and k not in deferred)
        c.update(risk=risk_score,evidence=used[:5],audit=revisit,defer=delay)
    # 只在有替代方案时降优先级；所有候选都有风险仍会尝试。
    pick=next((c for c in opts if not c['defer']),opts[0])
    for c in opts:
        c['defer']=c['defer'] and opts.index(c)<opts.index(pick)
        if c['defer']:
            deferred.add(c['budget'])
    k=pick['budget']
    mean_in=stats.mean(r['actual_input_tokens'] for r in history)
    expected_out=stats.mean(r['actual_output_tokens'] for r in history)
    cost=math.ceil(mean_in+min(k,expected_out))
    best=min((r['total_cost'] for r in wins),default=0)
    # 用已见用量和提示变化估算潜在节省。仅作启发式排序，非真实收益。
    likely=max(0,best-mean_in-min(expected_out, k)) if wins else 0
    if wins and ok>k:
        likely=max(likely,(ok-k)*min(1,expected_out/ok)*.65)
    if wins and not last['success'] and k<ok:
        likely=max(likely,(ok-k)*.5)
    p=1-pick['risk'] if pick['evidence'] else .7
    pick.update(expected_cost=cost,expected_gain=round(cfg['horizon']*p*likely,2),
                remaining=remaining)
    return opts,pick


def optimize(task, method, policy, cfg, seed, now, provider='offline', model=MODEL,
             version=VERSION, estimator=None, traces=None):
    check(method in METHODS,'未知对照方法')
    t=public(task)
    x=features(t,model,version)
    learned=method in ('D','G','H')
    memory=method in ('F','H')
    name=estimator or dict(A='fixed',B='fixed',D='knn',G='ridge',H='ridge').get(method,'rule')
    pred=predict(name,x,policy if learned or estimator else BASE,cfg)
    if method=='A':
        pred.update(budget=None,why='不在提示中提供预算',estimator='none')
    hist=[]
    deferred=set()
    total=0
    best=None
    stale=0
    stop='达到迭代上限'
    b=pred['budget']
    limit=cfg['rounds'] if method in 'EFGH' else 1
    why=pred['why']
    evidence=policy['evidence'] if memory else []
    # 成败分布只从冻结的记忆快照获得，不读取本任务的参考答案。
    nearby=[e for e in evidence if 0 <= now-e['timestamp'] < 30*86400
            and similarity(x,e['features'])>=.65]
    low=[e for e in nearby if b is not None and e['budget']<b]
    def failure_rate(items):
        n=sum(e['count'] for e in items)
        return sum(e['count'] for e in items if e['reason'])/n if n else None
    pred.update(historical_failure=failure_rate(nearby),low_budget_failure=failure_rate(low))
    task_meta=dict(**t,input_features=x,model_id=model,model_version=version,
                   policy_version=policy['id'],method=method,provider=provider,seed=seed,
                   initial_budget=b,max_tokens=LIMIT,timestamp=now)
    for step in range(limit):
        if provider=='replay' and (t['task_id'],b) not in traces:
            stop='缺少下一动作回包，停止重放，未观测动作不计为失败'
            break
        call=execute(t,b,seed,model,provider,cfg['cap']-total,traces)
        if call is None:
            stop='剩余额度不足，未发出下一次请求'
            break
        score,error=grade(call['body'],task['reference']) if not call['fault'] else (0,call['fault'])
        cost=call['total_cost']
        if cost is not None:
            total+=cost
        improvement=(best['total_cost']-cost if best and not error else 0)
        better=not error and (not best or improvement>0)
        row=dict(**task_meta,**call,candidate_budget=b,quality_score=score,success=not error,
                 failure_reason=error,retry_count=sum(not r['success'] for r in hist),
                 retry=bool(hist and not hist[-1]['success']),fallback=bool(hist and not hist[-1]['success']
                 and b>hist[-1]['candidate_budget']),round=step,why=why,better=better,
                 cumulative=total if cost is not None else None,options=[],next=None)
        hist.append(row)
        row['attempt_id']=digest([t['task_id'],now,seed,method,step,policy['id'],b,provider])[:24]
        if better:
            stale=0 if best is None or improvement>=cfg['gain'] else stale+1
            best=row
        elif best:
            stale+=1
        if cost is None or call['fault']=='模型不一致':
            total=None if cost is None else total
            stop=error+'，停止比较'
            break
        if total>cfg['cap']:
            stop='实报用量超过预留额度，停止后续调用'
            break
        if step+1==limit:
            if method in 'ABCD':
                stop='单次对照结束'
            break
        if stale>=cfg['patience']:
            stop='连续未达最小改进幅度'
            break
        opts,pick=proposals(hist,pred,cfg,cfg['cap']-total,x,evidence,seed,now,deferred)
        row.update(options=opts,next=pick)
        if not pick:
            stop='无未试过的可行预算'
            break
        if total+pick['expected_cost']>cfg['cap']:
            stop='预计新增成本超过剩余额度'
            break
        if best and pick['expected_gain']<pick['expected_cost']:
            stop='预期摊销收益低于下一轮开销'
            break
        why,b=pick['reason'],pick['budget']
    return dict(**task_meta,prediction=pred,attempts=hist,stop=stop,total=total,
                final_budget=best['candidate_budget'] if best else None,
                final_cost=best['total_cost'] if best else None,
                best_round=best['round'] if best else None,success=best is not None,
                reused=False, quality=max((r['quality_score'] for r in hist),default=0))
