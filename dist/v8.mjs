import {api,browserMode} from './supply.mjs'
import {ico} from './icons.mjs'
import {experimentCSV} from './export-v8.mjs'
const $=s=>document.querySelector(s), main=$('main')
const esc=x=>String(x??'—').replace(/[&<>'"]/g,k=>({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[k]))
const fmt=n=>n==null?'—':typeof n==='number'?n.toLocaleString('zh-CN'):esc(n)
const pct=x=>x==null?'—':(x*100).toFixed(1)+'%'
const date=x=>new Date(x*1000).toLocaleString('zh-CN',{hour12:false})
const btn=(op,title,cl='',off=false)=>`<button data-op="${op}" class="${cl}" ${off?'disabled':''}>${title}</button>`
const link=(href,title,cl='')=>`<a href="${href}" class="button ${cl}">${title}</a>`
const tag=(s,cl='')=>`<span class="pill ${cl}">${esc(s)}</span>`
const panel=(title,body,action='')=>`<section class="panel"><div class="spread"><h2>${title}</h2>${action}</div>${body}</section>`
const hero=(title,sub,action='')=>`<div class="hero spread"><div><div class="eyebrow">科学数据　 /　 预算实验台</div><h1>${title}</h1><p>${sub}</p></div><div class="row">${action}</div></div>`
const metrics=rows=>`<div class="metrics">${rows.map(([a,b,c])=>`<div class="metric"><span>${a}</span><strong>${b}</strong><small>${c||''}</small></div>`).join('')}</div>`
const note=(s,w=false)=>`<div class="notice ${w?'warn':''}">${s}</div>`
const pre=x=>`<pre>${esc(typeof x==='string'?x:JSON.stringify(x,null,2))}</pre>`
const details=(s,h)=>`<details><summary>${s}</summary>${h}</details>`
const table=(heads,rows)=>rows.length?`<div class="scroll"><table><thead><tr>${heads.map(x=>`<th>${x}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${r.map(x=>`<td>${x}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`:'<p class="empty">暂无相应记录</p>'
const select=(id,items,current)=>`<select id="${id}">${items.map(([v,t,off])=>`<option value="${esc(v)}" ${v===current?'selected':''} ${off?'disabled':''}>${esc(t)}</option>`).join('')}</select>`
const pages=[['home','实验概览','grid'],['one','单题预算试验','tune'],['loop','批量预算优化','flow'],['history','历史记录与对比','layers'],['models','策略审核与发布','chip'],['lab','方法效果对比','chart'],['data','数据张量','verified']]
const tabs=['批量试验','逐轮用量','预算调整依据','答案核验','失败记录','尝试顺序','训练样本筛选','方案筛选','新旧策略对比']
// 只转换界面说明，原始实验记录和导出文件沿用采集时的内容。
const methodNames={
 A:'不提示预算',B:'固定预算',C:'按题目特征估算',D:'参考相似题目',
 E:'按规则估算并逐轮调整',F:'按规则调整并参考失败记录',
 G:'按历史预测并逐轮调整',H:'按历史预测、逐轮调整并参考失败记录'
}
const explanations=new Map([
 ['固定软提示，硬上限不变','使用固定建议值，输出上限不变'],
 ['由上下文代理长度、运算复杂度与证据跨度计算','根据文本长度、计算难度和所需记录的间距估算'],
 ['同契约近邻稳定预算的相似度加权均值','参考同类题目的合格预算，题目越相似影响越大'],
 ['失败后上调，复查较高成功点与失败点之间的预算','本轮未通过，调高预算至本轮与上次较高合格预算之间'],
 ['尚无合格结果，扩大预算并回退','尚无合格答案，调高预算重试'],
 ['已有更低的成功点，检查非单调响应','较低预算曾通过，再试一次较低预算'],
 ['在成功和失败点之间缩小步长','取合格与不合格预算的中间值'],
 ['尝试减少宽裕预算，步长由估计不确定性决定','根据预测的可靠程度调整预算降幅'],
 ['保守降档，限制首次错误风险','小幅降低预算，减少出错风险'],
 ['复查近邻稳定预算','尝试相似题目合格预算的中位数'],
 ['预期摊销收益低于下一轮开销','预计同类任务节省的总用量不足以抵消下一轮消耗'],
 ['达到迭代上限','已达到最多尝试次数'],
 ['连续未达最小改进幅度','连续多轮未达到最低节省量'],
 ['精确命中，复核合格，未调用生成器','已复用通过核验的相同结果，无需重新生成'],
 ['失败转入风险证据','记录失败原因，供后续调整尝试顺序'],
 ['重复轨迹','重复记录'],
 ['同题存在更省或同成本低预算','同题有用量更少或用量相同但预算更低的方案'],
 ['本批少于 5 条稳定标签，未建模','本批合格样本不足 5 条，未训练新策略'],
 ['含探索的总成本未下降','计入全部尝试后，总用量未减少'],
 ['回滚','恢复上一版本']
])
const explain=value=>esc(explanations.get(value)??value?.replace(/^已训练的岭回归 · /,'根据历史记录预测 · '))
const splitName=key=>({dev:'开发集',test:'测试集'})[key]??esc(key)
const parameters={fixed:'固定预算',rounds:'最大调用次数',cap:'单题总量上限',patience:'连续未改善次数上限',gain:'最低节省量',horizon:'预计同类任务量',audit:'随机复查比例 %',seed:'随机种子（用于复现）'}
const sourceLabel={offline:'离线模拟 · 估算用量',live:'在线模型 · 网关报告用量',replay:'导入结果 · 文件记录用量'}
let S,batch,data,study,trial,transfer,job,cfg,model,tab=0,round=0,running=false,paused=false,timer
const route=()=>pages.find(p=>p[0]===location.hash.slice(1))||pages[0]
const call=(op,args={})=>api('v8-'+op,{batch,config:cfg,seed:cfg?.seed,...args})
const detail=(kind,id)=>id?call('detail',{kind,id}):null
const nameOf=id=>esc(S.datasets.find(x=>x.id===id)?.name)
const popup=h=>{$('#modal').innerHTML=h;$('#popup').showModal()}
const toast=s=>{clearTimeout(timer);$('#toast').textContent=s;$('#toast').hidden=false;timer=setTimeout(()=>$('#toast').hidden=true,4800)}
const useTrial=r=>{trial=r;round=0}
function save(filename,obj){
 const a=document.createElement('a')
 a.download=filename
 a.href=URL.createObjectURL(new Blob([typeof obj==='string'?obj:JSON.stringify(obj,null,2)],{type:typeof obj==='string'?'text/csv;charset=utf-8':'application/json'}))
 a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1500)
}
async function read(id){
 const f=$(id).files[0]
 if(!f||f.size>9000000)throw Error('请选择 9 MB 以内的 JSON 文件')
 return JSON.parse((await f.text()).replace(/^\uFEFF/,''))
}
async function refresh(load=false){
 S=await call('state')
 if(!cfg)cfg={...S.defaults,seed:1}
 if(!batch)batch=S.datasets.at(-1).id
 $('#batch').innerHTML=S.datasets.slice().reverse().map(x=>`<option value="${x.id}" ${x.id===batch?'selected':''}>${esc(x.name)} · ${x.id.slice(0,5)}</option>`).join('')
 $('#version').textContent='生效策略 '+S.active
 data=await detail('data',batch)
 model=S.active==='P0'?null:await detail('model',S.active)
 if(load){
  study=await detail('study',S.studies[0]?.id)
  transfer=await detail('transfer',S.transfers[0]?.id)
  job=await detail('job',S.jobs[0]?.id)
  useTrial(await detail('single',S.singles[0]?.id)||transfer?.details[1][0]||study?.runs[0])
 }
}
const sum=(items,key)=>items.reduce((s,x)=>s+x[key],0)
function chart(vals,labels,color='#2056cb',quality=false){
 if(!vals.length||vals.some(x=>x==null))return '<p class="empty">无完整计量</p>'
 const max=quality?1:Math.max(1,...vals)*1.12
 const x=i=>36+448*(vals.length===1?.5:i/(vals.length-1)),y=v=>160-v/max*121
 const points=vals.map((v,i)=>`${x(i)},${y(v)}`).join(' ')
 return `<svg class="plot" viewBox="0 0 520 198" role="img" aria-label="${esc(vals.join('，'))}">
 ${[38,79,120,161].map(h=>`<path d="M19 ${h}H500" stroke="#e1e9f3" stroke-dasharray="4 4"/>`).join('')}
 <polygon points="${x(0)},161 ${points} ${x(vals.length-1)},161" fill="${color}" opacity=".06"/>
 <polyline points="${points}" stroke="${color}" stroke-width="3" fill="none"/>
 ${vals.map((v,i)=>`<g><circle cx="${x(i)}" cy="${y(v)}" r="4.5" fill="white" stroke="${color}" stroke-width="2.5"/><text x="${x(i)}" y="${y(v)-13}">${quality?pct(v):fmt(v)}</text><text x="${x(i)}" y="185">${esc(labels[i])}</text></g>`).join('')}</svg>`
}
function comparison(pair,title){
 if(!pair)return note('完成训练后查看独立验证明细。')
 const a=pair.old,b=pair.new
 return panel(title,table(['策略','首轮正确','最终正确','总成本','每道成功题的成本','首轮后用量','平均轮次','参考历史的题数'],[a,b].map((m,i)=>[i?'新策略':'旧策略',`${m.first}/${m.n}`,`${m.success}/${m.n}`,...[m.total,m.per_success,m.extra,m.iterations,m.neighbors].map(fmt)]))+
 note(`节省量（旧版减新版） ${fmt(b.net)}　·　对比检查 ${explain(pair.reason||'通过')}　·　全过程节省率 ${pct(b.saving)}　·　质量保持率 ${pct(b.retention)}`,!!pair.reason)+
 table(['策略','选中答案的用量合计','输出超预算比例','重试成本','失败成本','额外调用','首轮预算与输出的平均绝对差'],[a,b].map((m,i)=>[i?'新策略':'旧策略',fmt(m.selected),pct(m.over),fmt(m.retry_cost),fmt(m.failed),m.calls-m.n,fmt(m.prediction_mae)]))+
 details('逐题对比',table(['来源','旧策略初始预算','新策略初始预算','旧总量','新总量','新策略详情'],pair.details[0].map((r,i)=>{
 const y=pair.details[1][i];return [esc(r.source),r.initial_budget,y.initial_budget,fmt(r.total),fmt(y.total),btn(`pair:${pair===transfer?'transfer':'study'}:${i}`,'查看','text')]}))))
}
function home(){
 const m=transfer?.new||study?.validation?.new
 const prev=transfer?.old||study?.validation?.old
 const live=S.transfers.filter(x=>x.version===S.active)
 const net=live.length?sum(live,'net')-live[0].discovery:null
 const latest=transfer||study
 const title=transfer?'最近一次新批次对比':study?'最近独立验证':'尚无训练记录'
 const tasks=S.studies.reduce((n,s)=>n+S.datasets.find(d=>d.id===s.batch).counts.train,0)
 return hero('任务质量与用量概览','对比新旧策略的成功率和总用量，查看节省的用量能否抵消策略更新成本。',link('#one','单题预算试验')+btn('tab:0','查看批量优化 →','primary'))+
 panel('课题五 · 科学数据按需供给',`<p>接收上游已审核的优质数据，登记来源与版本，组织张量和检索索引，再按任务提供可追溯的片段与资源。</p><div class="flow">${[['接收登记','提供方、版本与审核依据'],['资源组织','编码、索引与依赖'],['检索供给','核对片段并导出清单'],['复用追溯','查看复用及供给记录']].map(([a,b])=>`<div><b>${a}</b><small>${b}</small></div>`).join('')}</div><div class="row">${link('tools.html#science','进入数据张量','primary')}${link('#one','进入预算试验')}</div><p>下方为独立的预算研究结果。三领域资源示例与水温预算实验分别验证。</p>`)+
 `<section class="banner"><div><span>当前预算方式　/　${S.active}</span><h2>${model?'根据历史记录预测':'按预设规则估算'}</h2><p>${model?.rows.length||0} 条合格训练样本　·　${S.studies.length} 轮更新　·　${tasks} 个训练任务　·　${S.singles.length} 次单题试验</p></div><div><span>当前版本累计净节省量 · 离线估算</span><strong>${fmt(net)}</strong><small>${live.length?`新批次节省量 ${fmt(sum(live,'net'))} − 更新成本 ${fmt(live[0].discovery)}`:'批准新策略并在新批次对比后计算'}</small></div></section>`+
 metrics([['平均预算 · 首轮 → 选中答案',m?`${fmt(m.initial_budget)} → ${fmt(m.final_budget)}`:'—',title],['总用量 · 含全部尝试',m?`${fmt(prev.total)} → ${fmt(m.total)}`:'—','旧策略 → 新策略'],['成功率',m?`${pct(prev.rate)} → ${pct(m.rate)}`:'—',`新策略首轮 ${pct(m?.first_rate)}`],['平均调用次数',fmt(m?.iterations),`使用历史的任务 ${fmt(m?.neighbors)}`]])+
 panel('预算优化流程',`<div class="flow">${[['one','试验单题预算','查看每轮用量与答案'],['loop','批量优化预算','重复试验并筛选训练样本'],['models','审核新策略','检查验证结果并批准发布'],['history','对比新旧策略','在新批次检查节省效果']].map(([p,t,s],i)=>`<a href="#${p}"><i>0${i+1}</i><b>${t}</b><small>${s}</small></a>`).join('')}</div>`,tag('本地训练 · 模拟回答'))+
 note('教学数据和离线回答均为模拟。用量按输入和输出的文本长度估算，不能据此计算真实模型的 Token 节省率。')+
 (latest?comparison(transfer||study.validation,`${title} · ${nameOf(latest.batch)}　${latest.parent} → ${latest.version}`):panel('开始第一轮',`<p>系统会记录每次尝试，用一组题筛选方案，再用另一组题检查质量和用量。此操作不访问外部模型。</p>`+btn('learn','开始批量优化','primary')))
}
function one(){
 return hero('单题预算试验','选择一道题，设置建议输出长度，逐轮检查答案和实际用量。模型可以超出建议长度，实际输出仍受上限约束。',btn('tab:0','查看批量优化'))+
 panel('选择题目与预算方式',`<div class="form">
 <label>训练题 ${select('task',data.train.map(t=>[t.task_id,t.source+' · '+t.task_type]))}</label>
 <label>初始预算方式 ${select('est',[['ridge','使用当前策略'],['knn','参考相似题目'],['rule','按题目特征估算'],['fixed','固定预算'],['ETT-Z','外部预算提示 · 未接入'],['ETT-O','外部预算提示与示例 · 未接入']])}</label>
 <label>执行环境 ${select('provider',Object.entries(sourceLabel).map(([k,v])=>[k,k==='live'&&browserMode?'在线模型 · 需本地服务':v,k==='live'&&browserMode]))}</label>
 <label>复用已有结果<br><input type="checkbox" id="reuse"> 题目和设置相同且复核通过时跳过生成</label></div>
 <div id="remote" hidden><div class="form"><label>模型标识<input id="model"></label><label>固定版本<input id="modelVersion"></label></div>
 <p>在线模型不使用离线模拟的训练结果。网关状态为${S.gateway?'已配置地址，未检查连通性':'未配置'}。每次最多输出 512 个 Token，采样温度为 0。实际费用以账单为准。</p>
 <label id="replayFile">模型响应文件（JSON 数组）<input id="traces" type="file" accept=".json"></label>
 <label id="paid"><input type="checkbox" id="allow"> 我已审核原文及外发权限，同意真实请求并承担最多 ${cfg.rounds} 次调用费用</label></div>
 <details id="custom"><summary>使用自定义审核记录</summary><p>展开时使用下方 JSON。更换来源编号和数据，填写独立参考答案。</p><textarea class="wide" rows="9" id="raw">${esc(JSON.stringify({...data.train[0],reference:['','°C'],verified:false},null,2))}</textarea></details>
 <div id="context">${pre(data.train[0].text)}</div>
 <div class="row">${btn('preview','预览请求与预算')}${btn('run','运行优化','primary')}<small>最多 ${cfg.rounds} 轮 · 单题限额 ${cfg.cap}</small></div><div id="preview"></div>`)+'<div id="oneResult">'+(trial?trajectory(trial):'')+'</div>'
}
function trajectory(r){
 const a=r.attempts
 return panel(`最近查看 · ${esc(r.source)}　${tag(sourceLabel[r.provider])}`,`<p>${explain(r.stop)} · 策略 ${r.policy_version} · ${esc(r.model_id)} · ${esc(r.model_version)}</p>`+
 metrics([['初始预算',fmt(r.initial_budget),explain(r.prediction.why)],['选中答案的预算',fmt(r.final_budget),r.success?'通过参考值验证':'无合格结果'],['选中答案的用量',fmt(r.final_cost),'含输入和输出'],['全过程成本',fmt(r.total),`${a.length} 次生成`]])+
 (r.reused?pre(r.resource.body):attempts(a))+
 details('查看原文、题目特征与相似题目',pre(r.text)+pre(r.input_features)+pre(r.prediction))+
 (r.replay_records?.length?btn('json:replay','导出模型响应'):'')+
 `<div class="row">${btn('json:trial','导出试验记录 JSON')}${btn('tab:1','查看逐轮用量','primary')}</div>`)
}
const attempts=a=>table(['轮次','建议预算','输入','输出','其中推理','核验结果','累计用量','调整依据','响应'],a.map(c=>['R'+c.round,fmt(c.candidate_budget),fmt(c.actual_input_tokens),fmt(c.actual_output_tokens),fmt(c.reasoning_tokens),tag(c.failure_reason||'合格',c.success?'ok':'warn'),fmt(c.cumulative),explain(c.why),btn('attempt:'+c.round,'查看','text')]))


function learnPanel(){
 const r=study?.report
 return panel('批量试验与策略训练',`<p>当前选择 ${nameOf(batch)}。每道训练题运行两次。系统从稳定合格的回答中选出低成本预算，训练并比较三种方案，再用独立题目验证。每批只能训练一次，发布前需人工审核。</p><div class="row">${btn('learn','开始批量优化','primary')}${link('#models','策略审核')}${btn('settings','设置试验限制')}</div>`,tag('离线模拟 · 本地训练'))+
 (r?panel(`训练报告 ${study.version} · ${nameOf(study.batch)}`,metrics([['尝试次数',r.before,'含失败与重试'],['训练样本',r.after,`筛选前平均得分 ${pct(r.before_quality)}`],['失败记录',r.evidence.filter(e=>e.reason).length,'同题同预算合并'],['策略更新成本',fmt(study.cost),'含采集、方案筛选与验证']])+
 note(`复用已有训练记录 ${r.history_hits||0} 条，本轮新增成本 ${fmt(study.incremental)}。训练首轮建议与实际输出的平均绝对误差为 ${fmt(r.train.prediction_mae)}。`)+
 table(['来源','初始预算','选中预算','尝试次数','成功 / 失败','总成本','查看'],study.runs.map((x,i)=>[esc(x.source),x.initial_budget,fmt(x.final_budget),x.attempts.length,`${x.attempts.filter(a=>a.success).length} / ${x.attempts.filter(a=>!a.success).length}`,fmt(x.total),btn('trainRow:'+i,'逐轮查看','text')]))):'')
}
function roundPanel(){
 const rows=trial?.attempts
 if(!rows?.length)return note('请先运行单题预算试验，或在“批量试验”中选择一条记录。直接复用结果时没有新增调用。')
 const c=rows[round],labels=rows.map(x=>'R'+x.round)
 const head=panel(`${esc(trial.source)} · ${sourceLabel[trial.provider]}　${trial.policy_version}`,`<div class="steps">${rows.map((x,i)=>btn('round:'+i,'R'+i,i===round?'selected':'')).join('')}</div>`+
 note(`R${round} · ${explain(c.why)}　建议 ${fmt(c.candidate_budget)}，实际输出 ${fmt(c.actual_output_tokens)}　${esc(c.failure_reason||'质量合格')}`,!c.success)+
 `<p>${round===rows.length-1?'停止原因　'+explain(trial.stop):'下一步　'+explain(rows[round+1].why)}</p>`)
 const pairPlots=`<div class="cols equal">${panel('单轮总用量 · 含输入和输出',chart(rows.map(x=>x.total_cost),labels))}${panel('质量得分',chart(rows.map(x=>x.quality_score),labels,'#047760',true))}</div>`
 if(tab===1){
  const ordered=[...rows].sort((a,b)=>a.candidate_budget-b.candidate_budget)
  return head+pairPlots+`<div class="cols equal">${panel('每轮建议预算',chart(rows.map(x=>x.candidate_budget),labels))}${panel('预算与质量 · 横轴为建议值',chart(ordered.map(x=>x.quality_score),ordered.map(x=>fmt(x.candidate_budget)),'#047760',true))}</div>`+panel('全部调用',attempts(rows))
 }
 if(tab===2)return head+panel('下一轮可选预算',table(['预算','依据','失败风险','延后','选择'],c.options.map(o=>[o.budget,explain(o.reason),pct(o.risk),o.defer?'是':'否',o.budget===c.next?.budget?'优先':'备选']))+
 (c.next?note(`剩余额度 ${fmt(c.next.remaining)}　·　预计下一次 ${fmt(c.next.expected_cost)}　·　预计同类任务合计节省量 ${fmt(c.next.expected_gain)}。估算值仅用于决定是否继续尝试。`):'<p>本轮没有新的可选预算。</p>')+details('初始预算依据',pre(trial.prediction)))
 if(tab===3)return head+panel('回答与参考答案核验',pre(c.body)+note(`得分 ${pct(c.quality_score)}　·　${c.better?'成为当时最低成本的合格答案':c.success?'未降低成本':'未通过核验'}　·　最终保留 ${trial.best_round==null?'无':'R'+trial.best_round}`)+details('原始请求与计量',pre(c)))+pairPlots
 return head+panel('预算尝试顺序',table(['预算','风险','相似记录数（最多 5 条）','动作'],c.options.map(o=>[o.budget,pct(o.risk),o.evidence.length,o.defer?'本轮延后':o.audit?'随机复查':'按原顺序尝试']))+
 note('相似题目曾经失败时，系统可能推迟尝试该预算。成功记录可降低估计风险。没有其他选择时，仍会尝试该预算。')+details('查看相关记录',pre(c.options)))
}
function evidence(){
 const r=study?.report
 if(!r)return note('暂无训练记录。请先在“批量试验”中开始批量优化。')
 if(tab===4)return panel(`失败记录 · ${study.version}`,`<p>系统参考任务类型、模型版本、作答要求相同且预算相近的记录。记录越早，影响越小，30 天后不再使用。策略批准前，记录仅供审核。</p>`+
 table(['任务','类型','建议','失败原因','次数','可信度','采集时间'],r.evidence.filter(e=>e.reason).map(e=>[e.task_id,e.features.task_type,e.budget,esc(e.reason),e.count,pct(e.confidence),date(e.timestamp)])))
 if(tab===6)return panel('训练样本筛选结果',note('相同预算至少两次通过核验、结果一致，且每次输出不超过建议预算的 110%，才可入选。每题保留平均用量最低的合格预算。')+metrics([['调用数',r.before],['平均质量',pct(r.before_quality)],['保留题数',r.after],['保留质量',pct(r.after_quality)]])+
 table(['去向','调用数'],Object.entries(r.reasons).map(([k,v])=>[explain(k),v]))+
 table(['任务','类型','选中预算','平均成本','重复数','保留依据'],r.labels.map(z=>[z.task_id,z.features.task_type,z.label,fmt(z.cost),z.samples,z.reason])),btn('json:labels','导出训练样本'))
 if(tab===7)return panel('各批次训练结果',table(['版本','训练批次','成功题次','失败题次','合格样本','新增开销','去向'],S.studies.slice().reverse().map(s=>[s.version,nameOf(s.batch),s.train_success,s.train_tasks-s.train_success,s.after,fmt(s.incremental),explain(s.reason||'通过验证')])))+
 panel(`训练方案对比 · ${study.parent} → ${study.version}`,table(['方案','模型约束强度','预算倍率','首轮成功','最终成功','筛选用量','结果'],study.candidates.map((z,i)=>[i+1,z.penalty,z.margin,pct(z.stats.first_rate),pct(z.stats.rate),fmt(z.stats.total),i===study.chosen?'送独立验证':'未选']))+
 note(explain(study.reason||'独立验证通过，需人工审核。'),!!study.reason)+`<p>模型训练耗时 ${fmt(study.fit_ms)} 毫秒 · 训练、选择与验证共 ${fmt(study.elapsed_ms)} 毫秒</p>`+link('#models','审核与发布策略'))
 return comparison(study.validation,`独立验证 · ${study.parent} → ${study.version}`)+(transfer?comparison(transfer,`新批次验证 · ${nameOf(transfer.batch)}`):'')
}
function loop(){
 return hero('批量预算优化','批量尝试不同的输出预算，核验答案并筛选训练样本，再比较新旧策略的质量和用量。')+
 `<div class="steps sub">${tabs.map((t,i)=>btn('tab:'+i,t,i===tab?'selected':'')).join('')}</div>`+
 (tab===0?learnPanel():[1,2,3,5].includes(tab)?roundPanel():evidence())
}
function history(){
 const live=S.transfers.filter(x=>x.version===S.active)
 return hero('历史记录与对比','在未参与训练的新批次上，用相同题目比较当前策略与上一版策略。',btn('transfer','对比当前批次','primary',S.active==='P0'))+
 (transfer?comparison(transfer,`对比结果 · ${nameOf(transfer.batch)}　${transfer.parent} → ${transfer.version}`)+
 note(`本版更新成本 ${fmt(transfer.discovery)}　·　预计需 ${fmt(transfer.payback)} 题抵消更新成本。按本批平均每题节省量推算，检查未通过时不预测。`)+btn('json:transfer','导出对比结果'):note('批准首批策略后，在顶部选择新批次，再点击“对比当前批次”。'))+
 panel('批次对比记录',table(['新批次','版本','题数','总成本差','质量与成本','操作'],S.transfers.map(x=>[nameOf(x.batch),x.version,x.n,fmt(x.net),explain(x.reason||'通过'),btn('transferView:'+x.id,'查看','text')])),tag(`当前版 ${live.length} 次对比`))+
 panel('单题试验记录',table(['来源','环境','策略','初始 → 最终','结果','总量','时间','操作'],S.singles.map(x=>[esc(x.source),sourceLabel[x.provider],x.policy_version,`${fmt(x.initial_budget)} → ${fmt(x.final_budget)}`,x.reused?'复用':x.success?'成功':'失败',fmt(x.total),date(x.timestamp),btn('view:'+x.id,'查看','text')])))+
 panel('批量训练记录',table(['批次','策略版本','生成次数','样本数','结果','记录'],S.studies.map(x=>[nameOf(x.batch),x.version,x.before,x.after,explain(x.reason||'通过验证'),btn('study:'+x.id,'查看记录','text')])))+
 (study?panel('训练明细',`<div class="row">${btn('tab:4','失败样本')}${btn('tab:6','合格样本')}${btn('tab:0','全部训练记录')}</div>`):'')
}
function models(){
 return hero('策略审核与发布','审核新策略的验证结果。批准后，仅更新本地预算预测方式，在线模型不受影响。',btn('learn','开始批量优化','primary')+btn('rollback','恢复上一版本','danger',S.active==='P0'))+
 panel(`生效版本 · ${S.active}`,`<p>${model?`已加载 ${model.rows.length} 条合格训练样本及 ${model.evidence.length} 条成功与失败记录。`:'当前按预设规则估算预算。训练并批准新策略后，可根据历史记录预测。'} 网关${S.gateway?'已配置地址，尚未检测':'未配置'}。外部预算预测服务尚未接入。</p>`+
 `<div class="row">${link('#one','设置单题预算方式')}${btn('settings','试验参数')}${model?btn('json:model','导出当前模型'):''}</div>`)+
 panel('版本审核',table(['版本','上一版本','训练批次','训练样本','验证结果','操作'],S.studies.map(x=>[x.version,x.parent,nameOf(x.batch),x.after,explain(x.reason||'验证通过'),btn('inspect:'+x.id,'报告','text')+' '+btn('publish:'+x.id,'批准发布','',!!x.reason||x.parent!==S.active||S.events.some(e=>e.old===x.version&&e.reason==='回滚'))])))+
 (study?comparison(study.validation,`已选报告 · ${study.version}`)+panel('训练与评测归档',`<div class="row">${btn('json:study','导出完整报告')}${btn('json:labels','导出训练样本')}${btn('tab:7','查看方案筛选')}</div><p>训练样本、验证明细、试验参数与失败案例保存在本机。完整报告含原文。</p>`):'')+
 panel('版本变更记录',table(['时间','动作','版本变化'],S.events.map(e=>[date(e.timestamp),explain(e.reason),e.old+' → '+e.new])))
}
function experiments(){
 const j=job
 return hero('方法效果对比','在相同题目和设置下，比较八种预算方法的成功率、调用次数和总用量。',tag('离线模拟 · 估算用量'))+
 panel('新建方法对比实验',`<div class="form"><label>评测范围${select('split',[['dev','开发集 · 调试'],['test','测试集 · 最终报告']])}</label><label>重复次数<input id="reps" type="number" min="1" max="10" value="1"></label></div><div class="row">${btn('start','新建并运行','primary',running)}${btn('settings','查看实验参数')}<small>策略 ${S.active} · 种子 ${cfg.seed}</small></div>`+
 note('A 至 D 每题只尝试一次。E 至 H 可根据回答调整预算，其中 F 和 H 还会参考失败记录。没有可用的训练记录时，预测方法改用预设规则。实验结果不用于训练。'))+
 (j?panel(`实验 ${j.id.slice(0,6)} · ${nameOf(j.batch)} · ${j.version} · ${splitName(j.split)}`,`<div class="track"><i style="width:${100*j.done/j.total}%"></i></div><div class="spread"><b id="progress">${j.done} / ${j.total} · ${j.status}</b><div class="row">${btn('resume','继续','',running||j.done===j.total)}${btn('pause','暂停','',!running)}${btn('repeat','复现实验','',running)}</div></div>`+
 table(['方法','题数','首轮成功率','最终成功率','调用次数','总用量','全过程节省率','选中答案节省率','节省量','每道成功题的成本','首轮后用量','延后次数'],Object.entries(j.metrics||{}).map(([k,m])=>[`${k} · ${methodNames[k]??esc(S.methods[k])}`,m.n,pct(m.first_rate),pct(m.rate),fmt(m.calls),fmt(m.total),pct(m.saving),pct(m.final_saving),fmt(m.net),fmt(m.per_success),fmt(m.extra),m.deferred]))+
 `<p>节省均相对 A，正值表示成本下降。成功率下降或质量不达标时不可宣称有效节省。未知用量显示为“—”。</p><div class="row">${btn('json:job','导出 JSON')}${btn('csv','导出 CSV')}</div>`+
 details('推迟尝试、失败与预算偏差',table(['方法','失败开销','重试次数','失败后调高预算比例','追加尝试未改善比例','推迟尝试比例','推迟后复查合格比例','参考历史后因收益不足停止次数','输出超预算比例','首轮预算与输出的平均绝对差'],Object.entries(j.metrics||{}).map(([k,m])=>[k,fmt(m.failed),m.retries,pct(m.fallback),pct(m.wasted),pct(m.prune),pct(m.false_prune),m.evidence_stops,pct(m.over),fmt(m.prediction_mae)])))+
 details('完整参数和指标',pre(j.config)+pre(j.metrics))+
 details('逐题执行明细',table(['重复','来源','方法','初始预算','选中预算','首轮','总量','明细'],(j.results||[]).map((r,i)=>[r.repeat+1,esc(r.source),r.method,fmt(r.initial_budget),fmt(r.final_budget),r.attempts[0]?.success?'成功':'未通过',fmt(r.total),btn('sample:'+i,'查看','text')])))):'')+
 panel('实验历史',table(['时间','数据','版本','重复','进度','操作'],S.jobs.map(x=>[date(x.timestamp),nameOf(x.batch)+' · '+splitName(x.split),x.version,x.reps,`${x.done}/${x.total}`,btn('job:'+x.id,'加载','text',running)])))
}
function resources(){
 return hero('数据张量','接收上游优质数据，登记来源、准备表示、检索供给并追溯使用。下方另列预算研究的任务数据。')+
 panel('数据张量',`<p>科学场景演示、通用图文处理和资源管理分别进入对应页面。</p><div class="flow">${[['science','科学数据示例','海洋、天文与生命科学的输入和效果'],['library','张量资源','来源、版本与张量详情'],['home','表示配置','文件导入与表示参数'],['bench','复用实验','比较不同复用策略'],['history','运行记录','执行过程与复用记录']].map(([p,t,d])=>`<a href="tools.html#${p}"><b>${t}</b><small>${d}</small></a>`).join('')}</div>`)+
 panel('预算实验批次',table(['来源','版本','训练','开发','验证','测试'],S.datasets.map(x=>[nameOf(x.id),x.id,...['train','dev','val','test'].map(k=>x.counts[k])])))+
 panel('导入预算实验任务',`<p>JSON 文件须分为训练、开发、验证和测试四组，题目不能重复。每题 2–24 行，时间递增、单位一致，参考值为数值与单位。已有来源和规范化原文不能重复。导入前还需按记录模板和时间检查各组是否独立。</p><div class="form"><label>版本名<input id="datasetName" maxlength="70"></label><label>任务文件<input id="datasetFile" type="file" accept=".json"></label></div><label><input id="consent" type="checkbox"> 已确认授权、脱敏、参考值及分区复核</label><div class="row tight">${btn('template','下载 JSON 示例')}${btn('import','校验并导入','primary')}</div>`)+
 panel('可选辅助工具',`<p>文字识别、图文对齐与归档位于数据张量的“更多工具”。演示主流程从上游已审核记录开始。</p><div class="row">${link('tools.html#hub','文字识别与归档 ↗')}</div>`)
}


function render(){
 const [p,t]=route()
 $('nav').innerHTML=pages.map(([k,s,i],j)=>(j===0?'<small>预算试验</small>':j===3?'<small>记录与管理</small>':'')+`<a href="#${k}" class="${p===k?'active':''}">${ico(i)}${s}</a>`).join('')
 $('#crumb').textContent='课题五　 /　 '+t
 main.innerHTML=({home,one,loop,history,models,lab:experiments,data:resources})[p]()
}
function go(p){if(route()[0]!==p)location.hash=p;render();window.scrollTo(0,0)}
async function runJob(j){
 running=true;paused=false;job=j
 try{
  if(route()[0]==='lab')render()
  while(!paused&&j.done<j.total){
   j=await call('tick',{id:j.id,cursor:j.done})
   job=j
   if($('#progress')){
    $('#progress').textContent=`${j.done} / ${j.total} · ${j.status}`
    $('.track i').style.width=100*j.done/j.total+'%'
   }
   await new Promise(r=>setTimeout(r,130))
  }
  if(j.done<j.total)await call('pause',{id:j.id})
 }finally{
  running=false;job=await detail('job',j.id);await refresh();render()
 }
}
async function act(action){
 const [op,k,n]=action.split(':')
 if(op==='settings')return popup(`<h2>本地实验参数</h2><div class="form">${Object.entries(parameters).map(([v,label])=>`<label>${label}<input type="number" id="p-${v}" value="${cfg[v]}"></label>`).join('')}</div><p>仅影响新实验。历史实验使用保存的参数。预算是建议输出长度，每次最多输出 512 个 Token。固定预算可填 96、56、32、16。</p>${btn('apply','保存参数','primary')}`)
 if(op==='apply'){
  const a=Object.fromEntries(Object.keys(parameters).map(v=>[v,Number($('#p-'+v).value)]))
  await call('config',{config:a,seed:a.seed});cfg=a;$('#popup').close();render();return toast('参数已应用于当前会话')
 }
 if(op==='json'){
  const obj=({labels:study?.report.labels,model,study,job,trial,replay:trial?.replay_records,transfer})[k]
  if(obj)save(`TensorLab-${k}-${obj.id||obj.version||Date.now()}.json`,obj)
  return
 }
 if(op==='csv'){
  return save(job.id+'.csv',experimentCSV(job))
 }
 if(op==='template')return save('V8-example.json',await call('template'))
 if(op==='import'){
  if(!$('#consent').checked)throw Error('请先确认材料授权与复核')
  batch=(await call('import',{data:await read('#datasetFile'),name:$('#datasetName').value})).id
  await refresh();render();return toast('已保存独立数据版本')
 }
 if(op==='preview'||op==='run'){
  const provider=$('#provider').value
  const args={provider,model:$('#model').value,model_version:$('#modelVersion').value,estimator:$('#est').value,task:$('#task').value,reuse:$('#reuse').checked,preview:op==='preview'}
  if($('#custom').open)args.custom=JSON.parse($('#raw').value)
  if(args.preview){
   const preview=await call('single',args)
   $('#preview').innerHTML=panel('请求预览',note(`建议输出预算 ${fmt(preview.prediction.budget)} · ${explain(preview.prediction.why)}`)+
    pre(preview.request.messages.map(m=>m.content).join('\n'))+details('查看完整请求与预测信息',pre(preview)))
   return
  }
  if(provider==='live'){
   if(!$('#allow').checked||!confirm(`确认外发当前记录并承担最多 ${cfg.rounds} 次真实请求费用？`))return
   args.confirmed=true;args.allowed=cfg.rounds
  }
  if(provider==='replay')args.responses=await read('#traces')
  const r=await call('single',args)
  useTrial(await detail('single',r.id));await refresh()
  if($('#oneResult')){$('#oneResult').innerHTML=trajectory(trial);$('#oneResult').scrollIntoView()}
  return
 }
 if(op==='attempt')return popup(pre(trial.attempts[+k]))
 if(op==='tab'){tab=+k;return go('loop')}
 if(op==='round'){round=+k;return render()}
 if(['trainRow','view','pair','sample'].includes(op)){
  useTrial(op==='trainRow'?study.runs[k]:op==='view'?await detail('single',k):op==='sample'?job.results[k]:(k==='transfer'?transfer:study.validation).details[1][n])
  tab=1;return go('loop')
 }
 if(op==='study'||op==='inspect'||op==='learn'){
  if(op==='learn'&&!confirm('确认使用当前批次训练、筛选并验证新策略？每批只能训练一次。此操作不会调用在线模型。'))return
  const id=op==='learn'?(await call('learn')).id:k
  study=await detail('study',id)
  await refresh();useTrial(study.runs[0]);tab=0
  return go(op==='inspect'?'models':'loop')
 }
 if(op==='transfer'||op==='transferView'){
  transfer=await detail('transfer',op==='transfer'?(await call('transfer')).id:k)
  useTrial(transfer.details[1][0]);await refresh();return go('history')
 }
 if(op==='publish'||op==='rollback'){
  if(!confirm(op==='publish'?'批准此策略用于后续本地试验？':'恢复上一版策略？当前版本将停用。'))return
  await call(op,{id:k,current:S.active,confirmed:true});await refresh();render()
  return toast('生效策略已切换为 '+S.active)
 }
 if(op==='job'){job=await detail('job',k);return render()}
 if(op==='start'){
  const split=$('#split').value
  if(split==='test'&&!confirm('测试仅用于最终报告。该批次之后不能再训练，确认已完成策略调整？'))return
  return runJob(await call('start',{split,reps:+$('#reps').value,confirmed:true}))
 }
 if(op==='resume'||op==='repeat')return runJob(op==='resume'?job:await call('repeat',{id:job.id}))
}
let busy=false
document.addEventListener('click',async e=>{
 const op=e.target.closest('[data-op]')?.dataset.op
 if(!op){
  if(e.target.closest('a[href="#loop"]')&&!e.ctrlKey&&!e.metaKey&&!e.shiftKey){
   e.preventDefault()
   tab=0
   go('loop')
  }
  return
 }
 if(op==='pause'){paused=true;return}
 if(busy)return toast('操作执行中，请等待完成或暂停实验')
 busy=true
 try{await act(op)}catch(err){if($('#popup').open)$('#popup').close();toast(err.message)}
 finally{busy=false}
})
document.addEventListener('change',async e=>{
 const t=e.target
 try{
  if(t.id==='batch'){
   if(busy){t.value=batch;return toast('请先暂停实验')}
   batch=t.value;await refresh();render()
  }
  if(t.id==='task')$('#context').innerHTML=pre(data.train.find(x=>x.task_id===t.value).text)
  if(t.id==='provider'){
   $('#remote').hidden=t.value==='offline';$('#paid').hidden=t.value!=='live'
   $('#allow').checked=false;$('#replayFile').hidden=t.value!=='replay'
  }
  if($('#preview'))$('#preview').innerHTML=''
 }catch(err){toast(err.message)}
})
window.addEventListener('hashchange',()=>{if(data)render()})
try{await refresh(true);render()}catch(err){main.innerHTML=note('请使用 python start.py 启动 V8。'+esc(err.message),true)}
