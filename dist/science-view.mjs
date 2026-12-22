import {scienceCases} from './science.mjs'

// 场景演示只负责呈现，计算、资源和执行记录由现有工作台提供。
export function scienceView({selected,ready,run,config,output,heading,btn,tag,escape,ms,shape,viewer,pending,decision,table,flow}){
 const s=selected
 const cards=`<div class="scienceCases">${scienceCases.map(x=>btn('science:'+x.id,`<small>${x.domain}</small><b>${x.title}</b><span>${x.input}</span>`,'scienceCase '+(s===x?'selected':''),'aria-pressed="'+(s===x)+'"')).join('')}</div>`
 const intro=heading('科学数据示例',btn('nav:library','查看张量资源','secondary'),tag('合成记录 · 本地实算','green'))
 if(!s)return intro+`<section class="panel">${cards}<p>选择一个方向，查看输入、处理结果及复用效果。</p></section>`
 const fields=Object.keys(s.rows[0])
 const facts=ready?`<div class="scienceFacts"><span>复用 <b>${run.hits} / ${run.steps.length}</b> 步</span><span>重算 <b>${run.steps.length-run.hits}</b> 步</span><span>流程用时 <b>${ms(run.ms)}</b></span><span>${config.end===4?'编码张量':'文本特征'} <b>${shape(output)}</b></span><span>跳过后续 <b>${6-run.steps.length}</b> 步</span></div>`:''
 return intro+flow+`<section class="panel sciencePanel">${cards}<div class="scienceContext"><div><h2>${s.domain} · ${s.title}</h2><p>${s.purpose}</p><p><b>本场景可展示的优势</b>　${s.advantage}</p></div><div class="scienceActions">
 ${btn('quick:repeat','重复请求，查看复用','secondary sm')}${btn('quick:params','调整分块，查看重算','secondary sm')}${btn('quick:model','切换特征方法','secondary sm')}${btn('scienceOutput',config.end===4?'生成特征与索引':'仅生成编码张量','secondary sm')}</div></div>${facts}
 <p class="scienceNote">合成记录用于演示文本表示、检索和资源复用。下方显示本次运行结果，耗时不能折算为大模型 Token 节省。</p></section>
 <div class="scienceWorkspace"><section class="panel scienceInput"><div class="bar"><h2>输入记录</h2>${btn('scienceDownload','下载示例 JSON','secondary sm')}</div><p class="subtle">${s.rows.length} 条记录 · ${escape(s.fields)}</p>${table(fields,s.rows.map(r=>fields.map(k=>escape(r[k]))))}
 <details><summary>查看完整输入与当前设置</summary><p>${escape(run?.name||s.title)} · ${config.size} 字分块 · ${config.split==='paragraph'?'按段落':'等长切分'}</p>${btn('scienceData','查看输入全文','secondary sm')}</details></section>
 <section class="panel scienceResult"><div class="bar"><h2>张量与检索结果</h2>${btn('scienceSettings','调整参数','gateBtn')}</div>${ready?viewer():pending()}</section>
 <section class="panel scienceExecution"><div class="bar"><h2>执行与复用</h2>${btn('dag','步骤依赖','gateBtn')}</div>${decision(ready)}</section></div>
 <details class="panel scienceDetail"><summary>查看详细用量与执行依据</summary><div id="latency5"></div>${ready?table(['步骤','本次方式','耗时'],run.steps.map(x=>[escape(x.name),x.hit?'复用':'计算',ms(x.ms)])):''}</details>`
}
