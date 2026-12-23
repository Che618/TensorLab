// 页面组织与证据展示。算法沿用既有执行、训练和验证流程。
export function overview({hero,panel,link,tag,metrics,S,fmt}){
 return hero('科学数据供给与持续优化','承接上游优质数据，组织资源并按需供给，利用执行反馈研究质量约束下的成本优化。',
  link('#evolve','查看反馈驱动策略优化','primary')+link('tools.html#science','演示数据供给'))+
 '<section class="evolutionSpotlight"><div><span>核心研究 · 反馈驱动策略优化</span><h2>让执行反馈成为下一轮策略的依据</h2><p>记录成功与失败，筛选可靠经验，更新预算策略，独立验证后用于后续任务。</p></div>'+link('#evolve','进入核心研究 →','lightAction')+'</section>'+
 panel('从数据到供给','<div class="workflowCards">'+[
  ['tools.html#receive','01','数据接收','记录上游来源、版本和审核依据'],
  ['tools.html#library','02','张量资源','保存原件、表示与依赖关系'],
  ['tools.html#science','03','检索与供给','按需求取用片段并生成交付清单'],
  ['tools.html#history','04','使用与反馈','追溯接收、执行和供给记录']
 ].map(([url,n,title,desc])=>'<a href="'+url+'"><i>'+n+'</i><b>'+title+'</b><span>'+desc+'</span></a>').join('')+'</div>')+
 panel('资源供给与研究验证','<div class="scopeCards"><div><h3>资源供给链路</h3><p>三领域合成记录支持接收、表示、检索、交付、复用和异常反馈。专业处理与质量审核由上游承担。</p>'+link('tools.html#science','查看供给示例','text')+'</div><div><h3>反馈优化机制</h3><p>水温教学任务已运行逐轮预算调整、经验筛选、估计器训练、验证、批准和回滚。三领域任务反馈接入预算策略仍待完成。</p>'+link('#evolve','查看反馈如何更新策略','text')+'</div></div>',tag('当前实现范围'))+
 metrics([['研究策略',S.active,'预算预测器版本'],['已执行更新',fmt(S.studies.length),'包括未通过的候选'],['单题执行记录',fmt(S.singles.length),'独立教学任务'],['跨批对照',fmt(S.transfers.length),'检验后续任务收益']])
}
export function evolution({hero,panel,link,metrics,note,table,fmt,pct,esc,explain,S,study,transfer,model,learnAction}){
 const r=study?.report
 const attempts=study?.runs?.flatMap(x=>x.attempts)||[]
 const failures=attempts.filter(x=>!x.success).length
 const stages=[
  ['#one','任务执行',attempts.length?'已采集 '+attempts.length+' 次训练调用':'先观察一次预算调整'],
  ['tab:3','质量反馈',attempts.length?failures+' 次失败保留在记录中':'核验答案完整性、数值与单位'],
  ['tab:6','经验筛选',r?r.after+' 条稳定预算样本':'从重复执行中筛选可靠样本'],
  ['tab:7','策略更新',study?study.parent+' → '+study.version:'训练新的预算预测方案'],
  ['#models','独立验证',study?(study.reason?'未通过，保留当前策略':S.active===study.version?'验证通过，本版当前生效':'验证通过，发布需人工批准'):'检查质量与全过程成本'],
  ['#history','后续任务',transfer?transfer.version+' 已验证 '+transfer.new.n+' 题':'换新批次检验经验是否有效']
 ]
 return hero('反馈驱动策略优化','通过反复执行、反馈筛选与独立验证，持续改进预算决策，并计入探索与更新成本。',
  link('#one','观察一次任务')+learnAction)+
 '<section class="evolutionSpotlight"><div><span>研究目标</span><h2>质量保持，后续任务减少无效探索</h2><p>单任务内调整预算，跨批次积累经验。更新通过检查后才允许用于后续执行。</p></div><div class="evolutionVersion"><small>当前生效</small><strong>'+S.active+'</strong><span>'+(model?'历史经验预算预测':'预设规则')+'</span></div></section>'+
 panel('执行 → 反馈 → 更新 → 再验证','<div class="evolutionStages">'+stages.map(([target,title,desc],i)=>{
  const body='<i>0'+(i+1)+'</i><b>'+title+'</b><small>'+esc(desc)+'</small>'
  return target.startsWith('#')?'<a href="'+target+'">'+body+'</a>':'<button data-op="'+target+'">'+body+'</button>'
 }).join('')+'</div><p>新一轮执行产生新的证据，再进入经验筛选与策略验证。单次失败只作为风险参考，更新不通过时沿用已批准策略。</p>')+
 metrics([['训练执行',r?fmt(r.before):'—','本次报告的全部尝试'],['筛选样本',r?fmt(r.after):'—','重复核验后的训练标签'],['更新成本',study?fmt(study.cost):'—','含采集、选优和验证'],['后续总用量差',transfer?fmt(transfer.new.net):'—',transfer?transfer.parent+' → '+transfer.version+' · 历史对照':'等待新批次对照']])+
 panel('两类反馈如何发挥作用','<div class="scopeCards"><div><h3>预算执行反馈 · 已实现机制验证</h3><p>失败原因影响候选顺序，可靠成功结果用于预算训练，新旧策略在独立题目上比较。</p>'+link('#loop','检查反馈与训练','text')+'</div><div><h3>资源使用反馈 · 已实现复用与隔离</h3><p>资源链路记录来源、交付和异常，支持兼容复用及受影响结果的隔离。接入预算训练的跨领域任务适配仍待完成。</p>'+link('tools.html#history','查看资源反馈记录','text')+'</div></div>')+
 (study?panel('当前查看的策略迭代',table(['上一版本','候选版本','当前生效','验证结果','下一步'],[[study.parent,study.version,S.active,explain(study.reason||'通过独立验证'),link('#models','查看策略版本','text')]])+
 note(study.reason?'本轮候选未通过，不能用于后续任务。':(S.active===study.version?'本版已批准并生效。':'通过验证后仍需人工批准。')+'更新的是预算预测策略，目标回答模型保持冻结。',!!study.reason)):
 panel('开始机制验证','<p>先用单任务理解反馈，再运行当前教学批次。重复执行、样本筛选、训练和验证均会保存记录，每个批次只能训练一次。</p>'+link('#one','先运行任务试验','primary')))+
 (transfer?panel('后续验证 · '+transfer.parent+' → '+transfer.version,table(['对照范围','首轮合格','最终合格','全过程用量','全过程节省率'],[['旧策略',transfer.old.first+'/'+transfer.old.n,transfer.old.success+'/'+transfer.old.n,fmt(transfer.old.total),'—'],['新策略',transfer.new.first+'/'+transfer.new.n,transfer.new.success+'/'+transfer.new.n,fmt(transfer.new.total),pct(transfer.new.saving)]])+
 note('单版发现成本 '+fmt(transfer.discovery)+'，本次跨批差额 '+fmt(transfer.new.net)+'。还需累计后续收益，才能判断是否收回更新成本。')):'')+
 note('当前反馈优化机制由独立水温教学任务与规则回答验证，用量为离线估算。三领域资源供给尚未自动驱动这套预算更新，也未证明真实模型 Token 收益。')
}
