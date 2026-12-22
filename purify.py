"""跨任务轨迹净化、模型选择、独立验证与成本核算。"""
from collections import defaultdict, Counter
from statistics import mean
import time
from budget import Ridge, KINDS
from recursive import optimize


def avg(values):
    v=[n for n in values if n is not None]
    return round(mean(v),3) if v else None


def ratio(a,b):
    return round(a/b,5) if b else None


def summarize(runs):
    calls=[c for r in runs for c in r['attempts']]
    known=all(c['total_cost'] is not None for c in calls) and all(r['total'] is not None for r in runs)
    def total(key, predicate=lambda c:True):
        return sum(c[key] for c in calls if predicate(c)) if known else None
    s=sum(r['success'] for r in runs)
    n=len(runs)
    optional=[c['reasoning_tokens'] for c in calls]
    soft=[c for c in calls if c['candidate_budget'] is not None and c['actual_output_tokens'] is not None]
    initial=[c for c in soft if not c['round']]
    options=[o for r in runs for c in r['attempts'][:-1] for o in c['options']]
    deferred=[o for o in options if o['defer']]
    # 只用延后后又实际试到的条件估计误剪；其余没有反事实标签。
    checked=[]
    for r in runs:
        for c in r['attempts'][:-1]:
            for o in c['options']:
                if o['defer']:
                    checked.extend(a['success'] for a in r['attempts'] if a['round']>c['round']
                                   and a['candidate_budget']==o['budget'])
    cost=total('total_cost')
    first=sum(bool(r['attempts'] and r['attempts'][0]['success']) or r['reused'] for r in runs)
    extra=total('total_cost',lambda c:c['round']>0)
    return dict(n=n,success=s,rate=ratio(s,n),first=first,first_rate=ratio(first,n),
        quality=avg(r['quality'] for r in runs),input=total('actual_input_tokens'),
        output=total('actual_output_tokens'),reasoning=sum(optional) if optional and None not in optional else None,
        reasoning_known=sum(i is not None for i in optional),missing=sum(c['total_cost'] is None for c in calls),
        total=cost,mean=ratio(cost,n) if known else None,per_success=ratio(cost,s) if known else None,
        selected=sum(r['final_cost'] for r in runs) if s==n and known else None,
        calls=len(calls),iterations=ratio(len(calls),n),extra=extra,
        failed=total('total_cost',lambda c:not c['success']),retries=sum(c['retry'] for c in calls),
        retry_cost=total('total_cost',lambda c:c['retry']),fallback=ratio(sum(any(c['fallback'] for c in r['attempts']) for r in runs),n),
        prediction_mae=avg(abs(c['actual_output_tokens']-c['candidate_budget']) for c in initial),
        over=ratio(sum(c['actual_output_tokens']>c['candidate_budget'] for c in soft),len(soft)),
        wasted=ratio(sum(1 for c in calls if c['round'] and not c['better']),sum(c['round']>0 for c in calls)),
        deferred=len(deferred),prune=ratio(len(deferred),len(options)),audited=len(checked),
        evidence_stops=sum(bool(r['attempts'] and r['stop']=='预期摊销收益低于下一轮开销'
                           and (r['attempts'][-1].get('next') or {}).get('evidence')) for r in runs),
        false_prune=ratio(sum(checked),len(checked)),neighbors=sum(bool(r['prediction']['neighbors']) for r in runs),
        validation_cost=0,prediction_cost=0,local_train_tokens=0,
        initial_budget=avg(r['initial_budget'] for r in runs),final_budget=avg(r['final_budget'] for r in runs),
        stops=dict(Counter(r['stop'] for r in runs)))


def compare(baseline, runs):
    a,b=summarize(baseline),summarize(runs)
    same=bool(baseline) and [(r['task_id'],r['seed'],r['model_id'],r['model_version'],r['provider']) for r in baseline]==[
        (r['task_id'],r['seed'],r['model_id'],r['model_version'],r['provider']) for r in runs]
    common=sum(x['success'] and y['success'] for x,y in zip(baseline,runs))
    comparable=same and all(r['attempts'] or r['reused'] for r in baseline+runs)
    net=a['total']-b['total'] if comparable and a['total'] is not None and b['total'] is not None else None
    b.update(net=net,saving=ratio(net,a['total']) if net is not None else None,
             retention=ratio(common,a['success']) if same else None,
             final_saving=ratio(a['selected']-b['selected'],a['selected']) if same and a['selected'] and b['selected'] else None)
    return b


def clean(runs, batch):
    groups=defaultdict(list)
    reasons=Counter()
    evidence=[]
    labels=[]
    seen=set()
    for r in runs:
        for c in r['attempts']:
            key=(c['task_id'],c['candidate_budget'],c['seed'])
            if c['provider']!='offline' or c['fault'] or c['total_cost'] is None or not c['candidate_budget']:
                reasons['异常或非训练路径']+=1
            elif key in seen:
                reasons['重复轨迹']+=1
            else:
                groups[key[:2]].append(c)
                seen.add(key)
    by_task=defaultdict(list)
    for (tid,b),calls in groups.items():
        c=calls[0]
        good=[i for i in calls if i['success'] and i['quality_score']==1]
        fails=[i for i in calls if not i['success']]
        for part in (good, fails):
            if not part:
                continue
            reason=Counter(i['failure_reason'] for i in part).most_common(1)[0][0]
            evidence.append(dict(task_id=tid,features=c['input_features'],budget=b,timestamp=c['timestamp'],
                confidence=min(1,len(part)/2)*len(part)/len(calls),reason=reason,count=len(part),batch=batch))
        reasons['失败转入风险证据']+=len(fails)
        if len(good)<2 or fails:
            reasons['重复不足或结果不稳定']+=len(good)
        elif max(i['actual_output_tokens'] for i in good)>1.1*b:
            reasons['明显超出建议']+=len(good)
        else:
            by_task[tid].append(dict(task_id=tid,label=b,features=c['input_features'],batch=batch,
                cost=avg(i['total_cost'] for i in good),samples=len(good),reason='重复合格、未明显超额且平均成本最低'))
    for rows in by_task.values():
        rows.sort(key=lambda row:(row['cost'],row['label']))
        labels.append(rows[0])
        reasons['稳定保留']+=rows[0]['samples']
        reasons['同题存在更省或同成本低预算']+=sum(r['samples'] for r in rows[1:])
    stats=summarize(runs)
    return dict(labels=labels,evidence=evidence,reasons=dict(reasons),
                before=stats['calls'],before_quality=avg(c['quality_score'] for r in runs for c in r['attempts']),
                after_quality=1 if labels else None,after=len(labels),train=stats)


def gate(old, new):
    if not old or len(old)!=len(new):
        return '缺少配对验证数据'
    a,b=summarize(old),compare(old,new)
    if b['net'] is None or any(not r['attempts'] for r in old+new):
        return '计量不全或对照条件不匹配'
    if b['success']!=len(new) or b['quality']<a['quality']:
        return '最终质量不达标'
    if any(x['attempts'][0]['success'] and not y['attempts'][0]['success'] for x,y in zip(old,new)):
        return '新增首轮错误'
    if b['net']<=0:
        return '含探索的总成本未下降'
    return ''


def pair_eval(ds, old, new, cfg, seed, now):
    a,b=[[optimize(t,'H',p,cfg,seed,now) for t in ds] for p in [old,new]]
    return dict(old=summarize(a),new=compare(a,b),reason=gate(a,b),details=[a,b])


def update(ds,batch,old,version,cfg,seed,now,archive=None):
    start=time.perf_counter()
    # 已采集的同模型、同配置、同种子训练题直接复用，不重复算作新增调用。
    archive=archive or {}
    runs=[archive.get((t['task_id'],i)) or optimize(t,'H',old,cfg,i,now)
          for t in ds['train'] for i in (seed,seed+1)]
    report=clean(runs,batch)
    report['history_hits']=len(archive)
    report['history_cost']=sum(r['total'] for r in archive.values())
    # 候选只从训练数据构造，开发集用于选择正则强度与保守余量。
    rows={r['task_id']:r for r in old['rows']+report['labels']}
    data=list(rows.values())
    if len(report['labels'])<5:
        return dict(report=report,runs=runs,reason='本批少于 5 条稳定标签，未建模',candidates=[]),None
    evidence=[e for e in old['evidence'] if e['batch']!=batch and now-e['timestamp']<30*86400]+report['evidence']
    candidates=[]
    dev_calls=[]
    fit_ms=0
    for lam,margin in ((.05,1),(.5,1.12),(2,1.25)):
        clock=time.perf_counter()
        weights=Ridge.train(data,lam)
        p=dict(id=version,parent=old['id'],rows=data,evidence=evidence,
               weights=[v*margin for v in weights],penalty=lam,margin=margin)
        fit_ms+=1000*(time.perf_counter()-clock)
        trials=[optimize(t,'H',p,cfg,seed+2,now) for t in ds['dev']]
        dev_calls.append(trials)
        candidates.append(dict(stats=summarize(trials),penalty=lam,margin=margin,weights=p['weights']))
    chosen=max(range(len(candidates)),key=lambda i:tuple(candidates[i]['stats'][k] for k in ('success','first'))+
               (-candidates[i]['stats']['total'],))
    winner=candidates[chosen]
    p.update({k:winner[k] for k in ('penalty','margin','weights')})
    # 验证集不参与拟合和调参，验证失败的快照保留供审计。
    val=pair_eval(ds['val'],old,p,cfg,seed+3,now)
    overhead=report['train']['total']+sum(c['stats']['total'] for c in candidates)+val['old']['total']+val['new']['total']
    return dict(report=report,runs=runs,candidates=candidates,chosen=chosen,dev_calls=dev_calls,
                validation=val,reason=val['reason'],update_cost=overhead,fit_ms=round(fit_ms,3),
                elapsed_ms=round(1000*(time.perf_counter()-start),2)),p
