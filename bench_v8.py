"""在独立临时库复现教学实验。仅向标准输出打印统计，绝不写入正式实验库。"""
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
import json
import v8
from recursive import DEFAULT
from budget import REV, MODEL, VERSION


def benchmark():
    h=v8.handle
    with TemporaryDirectory() as folder, patch.object(v8,'ROOT',Path(folder)), \
            patch('supply.gateway',side_effect=AssertionError('离线实验禁止外发')) as gate:
        second,first=[x['id'] for x in h('state',{})['datasets']]
        ref=h('learn',dict(batch=first))
        study=h('detail',dict(**ref,kind='study'))
        if study['reason']:
            raise ValueError(study['reason'])
        h('publish',dict(**ref,current='P0',confirmed=True))
        ref=h('transfer',dict(batch=second))
        window=h('detail',dict(**ref,kind='transfer'))
        job=h('start',dict(batch=second,split='dev',reps=3))
        while job['done']<job['total']:
            job=h('tick',dict(id=job['id'],cursor=job['done']))
        evaluation=h('detail',dict(id=job['id'],kind='job'))
        next_round=h('learn',dict(batch=second))
        p2=h('detail',dict(**next_round,kind='study'))
        gate.assert_not_called()
        return dict(notice='教学合成数据与模拟生成，单位为离线代理长度。仅支持机制验证。',
                    revision=REV,model=MODEL,version=VERSION,config=DEFAULT,batches=[first,second],
                    training=dict(attempts=study['report']['before'],labels=study['report']['after'],
                                  reasons=study['report']['reasons'],cost=study['cost']),
                    validation={k:study['validation'][k] for k in ('old','new','reason')},
                    transfer={k:window[k] for k in ('old','new','net','payback','reason')},
                    net_after_discovery=window['net']-study['cost'],
                    split=job['split'],seeds=[1,2,3],metrics=evaluation['metrics'],
                    next_status=p2['reason'] or '待人工审批')


if __name__=='__main__':
    print(json.dumps(benchmark(),ensure_ascii=False,indent=2))
