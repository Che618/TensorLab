"""V8 的任务契约、生成前特征与可序列化预算估计器。仅依赖标准库。"""
import math
import statistics as stats
from decimal import Decimal
from abc import ABC, abstractmethod
import re
from rsi import digest, check, dump

REV = 'series-8.1'
SPLITS = ('train', 'dev', 'val', 'test')
KINDS = ('读数', '温差', '极差')
FIXED = [96, 56, 32, 16]
MODEL = '水温规则模拟器'
VERSION = 'sim-1'
LIMIT = 512


def length(text):
    """演示代理长度，非模型分词。"""
    return len(re.findall(r'[a-zA-Z]+|\d{1,3}|[^\s]', text))


def clamp(n):
    return max(8, min(384, round(n)))


def template(batch):
    # 两批不同记录、同一任务族，刻意不伪装成跨来源实证。
    out = {}
    n = batch * 200
    for split, count in zip(SPLITS, (18, 6, 9, 9)):
        rows = []
        for j in range(count):
            n += 1
            kind = KINDS[j % 3]
            size = 2 + (j * 7 + batch) % 8
            site = f'A{n}'
            unit = 'K' if j % 5 == 1 else '°C'
            values = [100 + (n * 13 + k * 17) % 150 + (2731 if unit == 'K' else 0) for k in range(size)]
            target = [values[-1], values[-1]-values[0], max(values)-min(values)][j % 3]
            text = '\n'.join(f'{site} {i+8:02}:00 水温 {v/10:.1f} {unit}' for i, v in enumerate(values))
            rows.append(dict(source=f'教学-{n}', task_type=kind, text=text,
                             reference=[str(target/10), unit], verified=True))
        out[split] = rows
    return out


def admit(raw):
    check(isinstance(raw, dict) and raw.get('verified') is True, '需要来源审核声明')
    src, kind, text = (raw.get(k) for k in ('source','task_type','text'))
    check(isinstance(src, str) and 2 <= len(src.strip()) <= 100, '请核对来源编号')
    check(kind in KINDS and isinstance(text, str) and len(text) <= 3500, '任务或文本无效')
    lines = text.strip().splitlines()
    check(2 <= len(lines) <= 24, '每个任务需 2–24 行同站读数')
    parsed = []
    for line in lines:
        m = re.fullmatch(r'([A-Z][A-Z0-9-]{1,15})\s+((?:[01]\d|2[0-3]):[0-5]\d)\s+水温\s+([+-]?\d{1,5}(?:\.\d{1,4})?)\s*(K|°C)', line.strip())
        check(m, '请按示例逐行输入站号、时分、水温、读数和单位')
        parsed.append(m.groups())
    sites, times, values, units = zip(*parsed)
    check(len(set(sites)) == len(set(units)) == 1 and list(times) == sorted(set(times)), '站号与单位需一致，时间须严格递增')
    ref = raw.get('reference')
    check(type(ref) == list and len(ref)==2 and ref[1]==units[0] and
          re.fullmatch(r'[+-]?\d{1,6}(?:\.\d{1,4})?', str(ref[0])), '参考答案为 [数值,单位]')
    # 准入只核对契约。参考值独立存储，永不传给预测器和执行器。
    norm = '\n'.join(f'{s} {t} 水温 {v} {u}' for s,t,v,u in parsed)
    key = digest([REV, norm, kind])
    return dict(task_id=key[:20], source=src.strip(), task_type=kind, text=norm,
                reference=[str(ref[0]),ref[1]], verified=True)


def dataset(raw):
    check(isinstance(raw,dict) and set(raw)==set(SPLITS), '需要 train、dev、val、test 四个集合')
    out, used = {}, set()
    for split in SPLITS:
        items = raw[split]
        check(isinstance(items,list) and 1 <= len(items) <= 150, '每个划分需 1–150 条任务')
        out[split] = []
        for raw_item in items:
            t = admit(raw_item)
            keys = identity(t)
            check(not used.intersection(keys), '来源或原文重复，请按来源划分')
            used.update(keys)
            out[split].append(t)
    return out


def identity(t):
    return {digest(t['source'].casefold()),digest(t['text'])}


def public(task):
    return {k: task[k] for k in ('task_id','task_type','text','source')}


def features(t, model=MODEL, version=VERSION):
    text = t['text']
    n = len(text.splitlines())
    k = KINDS.index(t['task_type'])
    complexity = (1, 2, n)[k]
    return dict(input_proxy=length(text), chars=len(text), lines=n, fields=2,
                modality='审核文本', format='JSON', task_type=t['task_type'],
                spread=0 if not k else n-1, complexity=complexity,
                model_id=model, model_version=version, contract=REV)


def vector(x):
    return [1, x['lines']/12, x['input_proxy']/160, x['chars']/260,
            x['complexity']/12, x['spread']/12,
            float(x['task_type']=='温差'),float(x['task_type']=='极差')]


def similarity(x, y):
    if any(x[k]!=y[k] for k in ('contract','model_id','model_version','format','task_type')):
        return 0
    return 1/(1+math.dist(vector(x),vector(y)))


def nearest(x, rows, limit=5):
    pairs = [(similarity(x, r['features']),r) for r in rows]
    return [dict(r, similarity=round(s,4)) for s,r in sorted(pairs,key=lambda v:-v[0])[:limit] if s>0]


def rule(x):
    return clamp(65 + x['input_proxy']*.22 + x['complexity']*4 + x['spread']*1.4)


class BudgetEstimator(ABC):
    @abstractmethod
    def predict(self, x, neighbors, policy, config):
        """返回建议值、理由。所有参数均来自本次调用之前。"""


class Fixed(BudgetEstimator):
    def predict(self,x,neighbors,policy,config):
        return config['fixed'], '固定软提示，硬上限不变'


class Rule(BudgetEstimator):
    def predict(self,x,neighbors,policy,config):
        return rule(x), '由上下文代理长度、运算复杂度与证据跨度计算'


class KNN(BudgetEstimator):
    def predict(self,x,neighbors,policy,config):
        if not neighbors:
            return rule(x), '无同任务历史，退回规则'
        w = [r['similarity']**2 for r in neighbors]
        return clamp(sum(a*r['label'] for a,r in zip(w,neighbors))/sum(w)), '同契约近邻稳定预算的相似度加权均值'


class Ridge(BudgetEstimator):
    @staticmethod
    def train(rows, penalty):
        # 带 L2 惩罚的最小二乘。按任务类型均衡权重，截距不正则化。
        data = [(vector(r['features']),r['label'],r['features']['task_type']) for r in rows]
        size = len(data[0][0])
        freq = {k:sum(t==k for _,_,t in data) for k in KINDS}
        a = [[0.]*(size+1) for _ in range(size)]
        for v, y, k in data:
            for i in range(size):
                for j,b in enumerate(v+[y]):
                    a[i][j] += v[i]*b*len(rows)/freq[k]
        for i in range(1,size):
            a[i][i] += penalty
        for i in range(size):
            h = a[i][i]
            a[i] = [z/h for z in a[i]]
            for j in range(size):
                if i != j:
                    a[j] = [p-a[j][i]*q for p,q in zip(a[j],a[i])]
        return [v[-1] for v in a]

    def predict(self,x,neighbors,policy,config):
        if not policy.get('weights') or not neighbors:
            return rule(x), '尚无该任务的合格模型，退回规则'
        b = sum(v*w for v,w in zip(vector(x),policy['weights']))
        return clamp(b), '已训练的岭回归 · '+policy['id']


class ETT(BudgetEstimator):
    def predict(self,x,neighbors,policy,config):
        raise NotImplementedError('ETT-Z/O 需外部估计器权重、提示模板及独立验证')

    @staticmethod
    def training_record(item):
        """将已采样的外部 ETT 轨迹校验并转为问题与标签，保留原始轨迹用于审计。"""
        b0=item['b0']
        first=item['initial']
        check(type(b0)==int and b0>0 and len(first)==3 and item['question'].strip(),'初始轨迹不完整')
        def passed(r):
            check(type(r['ok'])==type(r['complete'])==bool,'请显式标注正确与完整')
            check(type(r['output_tokens'])==int and r['output_tokens']>=0,'输出用量无效')
            return r['complete'] and r['ok'] and r['output_tokens']>0
        lengths=[r['output_tokens'] for r in first if passed(r)]
        if not lengths:
            return None
        reduced=item['reduced']
        levels=[r['budget'] for r in reduced]
        check(len(levels)==len(set(levels))==5 and all(type(k)==int and 0<k<b0 for k in levels),
              '需五个不同的较低预算')
        good=[(r['output_tokens'],r['budget']) for r in reduced if passed(r)]
        return dict(question=item['question'],label=min(good)[1] if good else b0,
                    initial_lengths=lengths,trajectory=item)


ESTIMATORS = {'fixed':Fixed(),'rule':Rule(),'knn':KNN(),'ridge':Ridge(),'ETT-Z':ETT(),'ETT-O':ETT()}


def predict(name, x, policy, cfg):
    near = nearest(x,policy['rows'])
    b, why = ESTIMATORS[name].predict(x,near,policy,cfg)
    spread = stats.pstdev([r['label'] for r in near]) if near else 0
    uncertainty = min(1, (1-near[0]['similarity']+spread/max(1,b)) if near else 1)
    return dict(budget=b, why=why, neighbors=near, uncertainty=round(uncertainty,3),
                estimator=name, historical_cost=stats.mean(r['cost'] for r in near) if near else None)
