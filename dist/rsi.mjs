import {api} from './supply.mjs'
import {ico} from './icons.mjs'
const $=q=>document.querySelector(q), main=$('main')
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const n=x=>x==null?'—':x.toLocaleString('zh-CN'),rate=(x,b)=>b?((1-x/b)*100).toFixed(1)+'%':'—'
const tag=(s,c='')=>`<span class="pill ${c}">${esc(s)}</span>`
const btn=(action,label,cls='',off=false)=>`<button class="${cls}" data-do="${action}" ${off?'disabled':''}>${label}</button>`
const link=(page,label,cls='primary')=>`<a href="#${page}" class="button ${cls}">${label}</a>`
const card=(title,body,extra='')=>`<section class="panel"><div class="spread"><h2>${title}</h2>${extra}</div>${body}</section>`
const pre=x=>`<pre>${esc(typeof x==='string'?x:JSON.stringify(x,null,2))}</pre>`
const details=(label,body)=>`<details><summary>${label}</summary>${body}</details>`
const info=(s,w=false)=>`<div class="notice ${w?'warn':''}">${s}</div>`
const table=(titles,rows)=>`<div class="scroll"><table><thead><tr>${titles.map(x=>`<th>${x}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${r.map(v=>`<td>${v}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`
const metric=(s,v,t,c='')=>`<div class="metric ${c}"><span>${s}</span><strong>${v}</strong><small>${t}</small></div>`
const select=(id,items,cur)=>`<select id="${id}" aria-label="${id}">${items.map(([v,k])=>`<option value="${esc(v)}" ${v==cur?'selected':''}>${esc(k)}</option>`).join('')}</select>`
const pages=[
 ['home','算法总览','grid'],['trial','预算试验','tune'],['loop','反馈驱动策略优化','flow'],['compare','对照与消融','chart'],['review','反馈与发布','shield'],['live','网关实测','chip'],['data','数据准入','verified'],['tools','数据张量','layers']]
let state,report,rows,ds,chosen,action=[2,2],k=1,timer,waiting=false,photo='',draft={}
const base=[[0,0],[0,0]]
const policy=i=>i?report.track[i-1].policy:base
const plan=a=>state.scopes[a[0]]+' · '+state.budgets[a[1]]
const page=()=>pages.some(x=>x[0]===location.hash.slice(1))?location.hash.slice(1):'home'
function note(t){$('#toast').textContent=t;$('#toast').hidden=false;clearTimeout(timer);timer=setTimeout(()=>$('#toast').hidden=true,5200)}
function modal(s){$('#modal').innerHTML=s;$('#popup').showModal()}
function save(name,x){
 const a=document.createElement('a');a.download=name+'.json';a.href=URL.createObjectURL(new Blob([JSON.stringify(x,null,2)],{type:'application/json'}));a.click();setTimeout(()=>URL.revokeObjectURL(a.href),10000)
}
const call=(op,args={})=>api('rsi-'+op,{id:state?.id,version:state?.version,...args})
function set(x){
 if(state?.id!==x.id){chosen=null;k=1;draft={};photo=''}
 state=x;report=x.report;rows=report.rows;ds=[...x.custom,...x.ds.test,...x.ds.val,...x.ds.dev]
 chosen=ds.find(t=>t.id===chosen?.id)||ds[1]
 $('#batch').innerHTML=x.batches.map(b=>`<option value="${b.id}" ${b.id===x.id?'selected':''}>${esc(b.name)} · ${b.id.slice(0,4)}</option>`).join('')
 $('#connection').textContent=x.connected?'已配置网关 · 未自动调用':'本地运行 · 网关未配置'
 sessionStorage.setItem('rsi.batch',x.id)
}
const hero=(t,desc,extra='')=>`<div class="hero"><div class="spread"><div><div class="eyebrow">算法供给　 /　 RSI 预算实验室</div><h1>${t}</h1></div>${extra}</div><p>${desc}</p></div>`
const observed=()=>state.unit==='usage'
const unitLabel=()=>observed()?'回放 Token':state.unit==='proxy'?'代理单位':'文本 Token'
const proxy=()=>observed()?info('导入回包 · '+esc(state.model)+'。原始全网格用量 '+n(state.observed)+' Token。各策略按相同回包离线重放，回退复用基线响应并再次计入成本，不等于新增账单。'):state.unit==='cl100k_base'?info('<b>离线分词实验 · cl100k_base</b>　仅统计提示文本和规则生成的 JSON。无模型调用，不含网关封装及推理消耗。'):info('<b>离线规则实验</b>　按汉字、英文词、数字片段和标点计代理单位。无模型调用，不能换算为实际 Token 节省率。')
const stack=(items)=>{
 const m=Math.max(...items.map(x=>x[1].total),1)
 return items.map(([name,s])=>`<div class="spread"><b>${name}</b><b>${n(s.total)}</b></div><div class="track" title="输入 ${s.inp}，输出 ${s.out}，其中重试 ${s.retry}"><i style="width:${100*s.inp/m}%"></i><i style="width:${100*s.out/m}%"></i></div>`).join('')
}
const legend='<span class="legend"><span><i class="dot" style="background:#2255cd"></i>输入</span><span><i class="dot" style="background:#22a68c"></i>输出</span></span>'
function chart(i){
 const pts=[report.val,...report.track.map(t=>t.after)].map(s=>s.total),hi=pts[0],lo=Math.min(...pts)
 const x=j=>45+492*j/Math.max(1,pts.length-1),y=v=>40+112*(hi-v)/Math.max(1,hi-lo)
 const line=pts.map((v,j)=>x(j)+','+y(v)).join(' ')
 return `<svg viewBox="0 0 580 206" class="chart" role="img" aria-label="验证集逐轮总用量 ${pts.join('，')}">
 <defs><linearGradient id="fill" x2="0" y2="1"><stop stop-color="#4b85f5" stop-opacity=".2"/><stop offset="1" stop-color="#4b85f5" stop-opacity=".01"/></linearGradient></defs>
 ${[40,75,110,145,178].map(v=>`<path d="M16 ${v}H561" stroke="#d9e3ef" stroke-dasharray="4 4"/>`).join('')}
 <polygon points="45,178 ${line} ${x(pts.length-1)},178" fill="url(#fill)"/><polyline points="${line}" fill="none" stroke="#2a62d2" stroke-width="3" stroke-linejoin="round"/>
 ${pts.map((v,j)=>`<g data-do="round:${j}" style="cursor:pointer"><circle cx="${x(j)}" cy="${y(v)}" r="5" fill="${j===i?'#00876e':'white'}" stroke="#2553cc" stroke-width="2"/><text text-anchor="middle" x="${x(j)}" y="${y(v)-13}" class="num">${v}</text><text text-anchor="middle" x="${x(j)}" y="199">R${j}</text></g>`).join('')}</svg>`
}
function routes(p){
 return p.map((a,i)=>`<div class="step">${tag('0'+(i+1))}<div><h3>${state.names[i]}</h3>${state.scopes[a[0]]}<br><small>输出建议 ${state.budgets[a[1]]} Token · ${['完整键名','短键名','有序数组','有序数组'][a[1]]}</small></div></div>`).join('')
}
function home(){
 const a=rows[0].stats,b=rows.at(-1).stats,l=report.track.length
 return hero('在质量达标的前提下，能省多少 Token？','从水温观测记录提取 5 个字段。比较输入裁剪、输出压缩与失败回退对总用量的影响。',link('loop','逐轮查看决策 →'))+
 proxy()+`<div class="metrics">${metric('基线 · '+unitLabel(),n(a.total),a.n+' 条留出测试记录')+metric('联合策略 · '+unitLabel(),n(b.total),'含回退 '+b.retry+' 单位')+metric(observed()?'回放降幅':'离线长度降幅',a.ok===a.n&&b.ok===b.n?rate(b.total,a.total):'不可比','相对全文基线的降幅','green')+metric('五字段全部正确',b.ok+' / '+b.n,'首次通过 '+b.first+' 条 · 按记录核验')}</div>
 <div class="cols">${card('逐轮预算变化',`<p>验证集 · 输入与输出合计，含重试。点击折点查看候选。</p>${chart(l)}<div class="spread">${tag('R0 全文基线')}<small>${l} 次接受 · ${report.stop.length} 个末轮候选未采用</small></div>`,tag(unitLabel()))}
 ${card('最终候选策略',routes(report.policy)+`<hr><div class="spread">${tag(state.active?'本地已启用 R'+state.active:state.blocked.length?'已隔离':'基线生效中',state.active?'ok':'warn')}${link('review','审核策略','text')}</div>`)}</div>`+
 card('研究路径',`<div class="flow">${[['data','限定研究输入','检查来源、证据与参考值'],['trial','试一次压缩','观察丢失单位后的重试'],['loop','递归更新策略','从上一轮保留策略继续搜索'],['compare','验证节省来源','对照输入、输出与回退开销']].map(([t,v,w],j)=>`<a href="#${t}"><i>0${j+1}　→</i><b>${v}</b><small>${w}</small></a>`).join('')}</div>`)+
 card('为什么不能只看输出长度？',`<p>温度单位只出现在表头时，单独截取目标行会缺字段。即使第二次请求修复了答案，也要把第一次失败的开销计入总量。</p>${btn('example','试一次丢失单位的请求','text')}`)
}
function pick(){
 const part=d=>state.custom.includes(d)?'单条':state.ds.dev.includes(d)?'开发':state.ds.val.includes(d)?'验证':'测试'
 return `<label>当前记录${select('record',ds.map(d=>[d.id,part(d)+' · '+d.source+' / '+state.names[d.group]]),chosen.id)}</label>`
}
function showCall(c,j){
 return `<div class="step">${tag(j?'回退':'首轮',c.ok?'ok':'warn')}<div><b>${state.scopes[c.scope]} · 建议 ${c.budget}</b>
 <div>${esc(c.fault||c.note||(c.ok?'五字段全部正确':'不合格字段 · '+c.errors.join('、')))}</div>
 <small>输入 ${n(c.input)}　输出 ${n(c.output)} ${c.output>c.budget?'　超过建议值':''}</small></div></div>
 ${pre(c.body||'无可用输出')}${details('查看完整输入',pre(c.messages.map(x=>x.content).join('\n\n')))}`
}
function pairView(r,real=false){
 const b=r.baseline,a=r.attempt
 const total=v=>v?.known?v.inp+v.out:null
 const unit=real?'网关 Token':r.unit==='usage'?'回放 Token':r.unit==='proxy'?'代理单位':'文本 Token'
 return `<div class="metrics">${metric('基线',n(total(b)),unit)+metric('本次策略',n(total(a)),unit+' · 含重试')+metric('回退用量',n(a?.retry),unit+' · 已含在总量中')+metric('净节省',r.comparable?n(r.delta):'不可比',r.comparable?(r.delta<0?'比基线更贵':unit):'核对质量与计量',r.comparable&&r.delta>=0?'green':'')}</div>`+
 `<div class="cols equal">${card('全文基线',b.calls.map(showCall).join(''))}${card('本次策略',a?a.calls.map(showCall).join(''):'基线计量异常，未继续执行。')}</div>`+
 (real?info('本次对照合计 '+n(r.volume)+' Token（含基线、候选及回退）。计量缺失时显示 —，不按零计费。'):info((r.unit==='usage'?'按导入的 usage 重放。':r.unit==='proxy'?'当前按规则代理计数。可运行 install-rsi.bat 扩展分词。':'按 cl100k_base 统计离线文本。')+'对照执行使用同一份参考答案核验。若首次缺字段，最多回退一次。参考答案只用于评分，不拼入提示。'))
}
function trial(){
 const sel=(id,t,items,v)=>`<label>${t}${select(id,items.map((s,i)=>[i,s]),v)}</label>`
 return hero('单次预算试验','选择要保留的证据与输出形式，核对一次压缩究竟省了多少。',link('loop','查看递归搜索 →'))+
 `<div class="cols equal">${card('已准入材料',pick()+pre(chosen.text)+details('参考答案 · 仅用于验收',pre(Object.fromEntries(state.fields.map((f,i)=>[f,chosen.gold[i]])))))}${
 card('试验条件',`<p>抽取 <b>${esc(chosen.site)}　${esc(chosen.clock)}</b> 的观测数据。</p><div class="form">${sel('scope','保留范围',state.scopes,action[0])}${sel('level','输出建议与格式',['96 · 完整键名','56 · 短键名','32 · 有序数组','16 · 有序数组'],action[1])}</div>
 <div class="row">${btn('try','运行本地对照','primary')}${btn('best','试最终候选','')}${btn('use','试已启用策略')}</div>
 <p>单位来自表头时，请先尝试“仅目标行”，再试“最终候选”。</p><small>离线试验 · 建议值不截断输出。16 和 32 档使用相同格式，可检查压低建议后长度是否真的改变。</small>`)}</div><div id="result" aria-live="polite"></div>`
}
function trials(t){
 return table(['单步修改','开发用量','首轮正确','重试用量','超预算','决策'],t.map(x=>[esc(x.name),n(x.dev?.total),x.dev?x.dev.first+'/'+x.dev.n:'跳过',n(x.dev?.retry),n(x.dev?.over),tag(x.reason||'保留，进入下一轮',x.reason?'warn':'ok')]))
}
function loop(){
 const l=report.track.length,stop=k===l+1,t=report.track[Math.min(k,l)-1],s=t?.after||report.val
 return hero('反馈驱动策略优化','离线回放。上一轮保留的策略成为下一轮起点。逐次减少输入或降低输出建议，淘汰会引起错误、过度回退或无收益的改动。',link('compare','查看消融对照 →'))+
 `<div class="cols">${card('选择一轮',`<div class="steps">${Array.from({length:l+2},(_,i)=>btn('round:'+i,i===l+1?'停止':'R'+i,i===k?'selected':'')).join('')}</div>${chart(Math.min(l,k))}
 <div class="spread">${btn('round:'+(k-1),'← 上一轮','',!k)}<small>验证集 · ${unitLabel()}</small>${btn('round:'+(k+1),'下一轮 →','primary',stop)}</div>`)}
 ${card(stop?'停止搜索':k?'本轮保留的修改':'初始化基线',`<p>${stop?'没有候选同时满足所有约束。':t?esc(t.name):'两种记录均使用全文和完整键名。'}</p><b class="amount">${t&&!stop?n(t.before.total)+' → ':''}${n(s.total)} 单位</b><br><small>验证集首轮正确 ${s.first}/${s.n}　回退用量 ${s.retry}</small>${routes(policy(Math.min(k,l)))}`)}</div>`+
 (k?card('候选淘汰记录',trials(stop?report.stop:t.trials)+`<p>按开发集总用量从低到高验证。首个通过者被保留，其余可行方案不再进验证集。</p>`):card('第一轮怎么选？','<p>分别尝试缩短两类记录的上下文，或降低一档输出预算。每次只改一类记录的一项设置。</p>'))+
 card('失败证据与剪枝',`<p>同批次内，若同一组记录在相同输入范围和输出档位下已出现错误，就不因另一组调整而重复评估。点记录可重放该动作。</p>`+
 table(['首次发现','来源','范围与建议值','拦截证据','重放'],report.witnesses.filter(w=>w.at<=k).map(w=>['R'+w.at,esc(w.source),plan(w.action),w.errors.length?'未通过 · '+w.errors.join('、'):'输出 '+w.output+' > '+w.budget,btn('proof:'+report.witnesses.indexOf(w),'查看记录','text')])),tag('完整搜索跳过 '+report.avoided+' 个候选'))+
 info('准入条件　每条最终五字段正确，不能新增首轮错误或超预算记录，含重试的总用量严格下降。开发集和验证集均需通过。停止时冻结候选，再用测试分组评估。')+
 details('算法范围与限制',`<p>这是离线贪心搜索，递归更新策略参数，不更新模型权重。输出建议与格式绑定，不能单独归因给预算提示。规则解析只验证响应格式与证据保留，并不模拟大模型思考。重复使用验证集会造成选择偏差，需另做外部盲测。</p>`)
}

function compare(){
 const a=rows[0].stats,b=rows.at(-1).stats
 return hero('对照与消融','测试分组只在候选冻结后统计。按每份记录的五个字段全部匹配计为一次成功。',btn('csv','导出 CSV'))+
 card('同一组任务，七种策略',table(['策略','首轮正确','最终正确','输入','输出','超预算条数','其中重试','总用量','每成功一条','质量达标降幅'],rows.map(({name,stats:s})=>[name,s.first+'/'+s.n,s.ok+'/'+s.n,n(s.inp),n(s.out),s.over,n(s.retry),n(s.total),n(s.per),s.ok===s.n&&a.ok===a.n?tag(rate(s.total,a.total),s.total<a.total?'ok':''):tag('不达标','warn')]))+
 `<p>单位为${unitLabel()}。总用量 = 所有请求的输入 + 输出，重试已计入。每成功一条 = 总用量 ÷ 最终合格条数。</p>`,tag('留出 '+a.n+' 条'))+
 `<div class="cols equal">${card('节省来自哪里？',stack(rows.filter((_,i)=>[0,1,2,6].includes(i)).map(x=>[x.name,x.stats])),legend)}${
 card('省略表头的代价',`<p>统一仅保留目标行，首轮 ${rows[3].stats.n-rows[3].stats.ok} 条不合格。回退花费 ${n(rows[4].stats.retry)} 单位。</p>${stack(rows.filter((_,i)=>[3,4,6].includes(i)).map(x=>[x.name,x.stats]))}${btn('example','打开一个反例 →','text')}`)}</div>`+
 card('复用失败证据能省多少搜索开销？',table(['搜索方式','候选评估长度','跳过候选','最终策略'],[
 ['不复用失败证据',n(report.control.screening),0,'参考'],
 ['复用失败证据',n(report.screening),report.avoided,JSON.stringify(report.policy)===JSON.stringify(report.control.policy)?'相同':'不同']
 ])+`<p>按同一批次固定结果累计候选提示和响应的长度，含失败回退。该对照衡量重复评估规模，不是在线调用节省额。</p>`,tag('评估长度降幅 '+rate(report.screening,report.control.screening),'ok'))+
 card('离线搜索也有成本',`<p>累计评估开发和验证候选的响应及提示共 <b>${n(report.screening)}</b> ${unitLabel()}。此数只用于看搜索规模，未计入测试集单次供给。本次离线回放不产生额外付费调用。</p><p>输出压缩同时改变了格式说明和返回结构。要验证单独降低预算建议的作用，可在同一格式下比较 32 和 16 两档。</p>`)+proxy()
}
function review(){
 const l=report.track.length,a=state.active,blocked=state.blocked.length
 return hero('反馈与发布','本地批准仅影响本批次的策略试验和手动网关对照。出现质量问题，可立即回到基线。')+
 `<div class="cols equal">${card('已启用 · R'+a,routes(policy(a))+
 `<hr>${btn('undo','回滚到上一版','',!a)}<div class="form"><label class="full">错误案例或复核意见<textarea id="reason" rows="2" placeholder="记录编号、错误字段和原因"></textarea></label></div>${btn('negative','隔离策略并回到基线','danger',!a)}`,tag('本地版本 '+state.version))}
 ${card('待审候选 · R'+l,routes(report.policy)+`<hr>${state.holdReason?info('留出评估未通过 · '+state.holdReason+'，保留基线。',true):blocked?info('该策略已隔离。请修订样本、增加失败案例，用新批次重新搜索。',true):a?info('已批准。可对一条已准入记录执行真实对照。'):'<p>已通过本批次开发与验证检查。发布前请复核逐轮记录、字段映射和失败样本。</p>'}
 <div class="row tight">${btn('release','人工批准本地策略','primary',!!a||!!blocked||!l||!!state.holdReason)}${link('live','网关实测','')}</div>`,tag(blocked?'已隔离':a?'已批准':l?'待复核':'无改进',blocked?'warn':'ok'))}</div>`+
 card('审计记录',state.events.map(x=>`<div class="step"><div><b>${esc(x.kind)}</b>　${x.new!=null?'R'+x.old+' → R'+x.new:''} ${esc(x.reason||x.source||x.model)}<small>　${esc(x.time)}</small>${x.pair?details('调用详情',pre(x.pair)):''}</div></div>`).join('')||'<p>本批次还没有发布或反馈记录。</p>',tag('最近 80 条'))+
 info('系统不会根据单次耗用自动更新权重。负反馈会阻止该批次的同一候选再次发布。将确认过的失败样本补入新批次开发组，再独立验证。')
}
function live(){
 const history=state.events.filter(e=>e.pair),ready=state.connected&&state.active>0
 return hero('灵眸网关 · Token 实测','用同一个模型分别跑全文基线和已批准策略。只有收到完整 usage 且双方质量通过时才比较净节省。',tag(state.connected?'已配置地址，未检测连通性':'未配置网关',state.connected?'ok':'warn'))+
 `<div class="cols equal">${card('同题配对',pick()+`<label class="tight">模型名与版本<input id="model" placeholder="填写网关支持的模型 ID"></label>${pre(chosen.text)}
 <label><input id="allow" type="checkbox"> 我确认发送以上已授权材料，接受最多 3 次调用的费用。</label><div class="row tight">${btn('live','执行付费对照','primary',!ready)}${link('review','审核策略','text')}</div>`)}
 ${card('当前条件 · R'+state.active,`<p>全文基线与候选使用相同模型、temperature 0 和 512 的统一输出上限。预算通过提示引导。候选未通过时允许一次全文回退。</p>${routes(policy(state.active))}
 <p>系统只发送任务说明和选取的文本，不发送图片或独立参考答案。含输入正文中的原始读数。</p>
 ${!state.connected?info('启动前在本机设置 LINGMOU_URL 与 LINGMOU_KEY 环境变量，再重启。无需把密钥粘贴到页面。',true):''}${!state.active?info('请先在反馈与发布中批准本地候选。'):''}`)}</div>`+
 card('批量回包驱动递归搜索',observed()?proxy():`<p>先导出当前批次的完整提示清单。离线采集后，导入与请求指纹匹配的同模型回包。系统会用返回的内容重新评分，按实报 usage 替代离线分词计数，并生成独立的递归策略版本。</p><div class="row">${btn('requests','导出请求清单')}${btn('ingest','导入回包重新搜索','primary')}<input hidden type=file id="traces" accept=".json"></div><p>本批次共 ${13*(state.ds.dev.length+state.ds.val.length+state.ds.test.length)} 个请求。导出不会调用模型。采集方法与费用提示见随包说明。</p>`)+
 card('网关用量记录',history.map((x,i)=>`<details ${i?'':'open'}><summary>${esc(x.time)}　${esc(x.model)} · ${esc(x.pair.source)} · R${x.step}</summary>${pairView(x.pair,true)}</details>`).join('')||'<p>尚无真实网关回包。此处不会用本地规则计数代替 Token。</p>')+
 info('只比较同次配对。若缺失 usage 或两次返回的模型标识不同，则不输出节省值。请求失败也可能产生费用，请以网关账单为准。')
}
function data(){
 const input=(k,t,v='')=>`<label>${t}<input name="${k}" value="${esc(draft[k]??v)}"></label>`
 return hero('数据准入','研究限定为有来源、可核验的单站单时刻水温记录抽取。原始采集与专业质检由上游负责。',btn('fill','填入示例'))+
 `<div class="cols equal">${card('接受哪些文本？','<p>已脱敏的监测表、仪器记录转写或实验日志。目标行同时含站号、HH:MM、水深（米）、水温，单位写在行内或唯一表头。有人工复核值，目标时刻唯一。</p><small>不接收通用问答、无标注散文、多个冲突读数或缺少单位的记录。</small>')}
 ${card('接受哪些图像？','<p>清晰的观测表截图或扫描页，需附人工核对的转录和参考值。PNG / JPEG，短边 ≥ 360 px，≤ 1200 万像素且 ≤ 5 MiB。图像用于来源核查，模型只读转录。</p><small>自然照片、无读数的曲线图、模糊或未校对的图片不进入研究。人工确认内容一致，自动检查尺寸、灰度跨度和字段。</small>')}</div>`+
 `<div class="cols">${card('登记一份评测材料',`<form id="entry">
 <div class="form"><label>材料类型${select('kind',[['text','观测文本'],['image','记录图 + 已校对转录']],draft.kind||'text')}</label>${input('source','来源编号')}
 <div id="imgarea" class="full" ${draft.kind==='image'?'':'hidden'}><label>记录图<input type="file" id="photo" accept="image/png,image/jpeg"></label>
 <img class="thumb" id="thumb" alt="" src="${photo||'data:,'}"><label><input name="aligned" type="checkbox"> 已逐项核对图片与转录</label></div>
 <label class="full">记录原文或已核对转录　<input id="txt" type="file" accept=".txt"><textarea rows="5" name="text" placeholder="A03 09:00 水深 5 米 水温 18.6 °C">${esc(draft.text)}</textarea></label>
 ${input('site','站号')+input('clock','目标时间')+input('depth','参考水深（米）')+input('value','参考水温')}
 <label>参考单位${select('unit',[['°C','°C'],['K','K']],draft.unit)}</label></div>
 <label><input type="checkbox" name="verified"> 已确认来源授权、脱敏、记录清晰且参考值经过复核</label></form>
 <div class="row tight">${btn('inspect','只检查')}${btn('save','登记并试验','primary')}</div><div id="receipt" role="status"></div>`)}
 ${card('整批重新搜索',`<p>单条登记只用于试验。自有图片需 Pillow，运行 install-rsi.bat 可安装图片依赖及分词器。未扩展时，自有材料以代理单位计数。要改变策略，请上传分好开发、验证和测试组的 JSON。每组 4–100 条，两类单位位置各至少 2 条。按来源分组，避免原文重复。</p>
 <div class="row">${btn('template','下载 JSON 示例')}${btn('load','检查并搜索','primary')}</div><input id="file" type="file" accept=".json" hidden>
 <hr><h3>当前批次 · ${esc(state.name)}</h3>
 ${table(['分组','行内','表头'],[['dev','开发'],['val','验证'],['test','测试']].map(([v,name])=>[name,...[0,1].map(g=>state.ds[v].filter(d=>d.group===g).length)]))}
 <p>单条另存 ${state.custom.length} 条。默认示例为教学合成，未用于证明真实模型效果。</p>
 <small>原文、参考值与实验日志存在本机 records/rsi.db。记录图只留摘要和尺寸。导出实验含原文和最近审计记录，请妥善保存。</small>
 ${info('已有识别稿？可在下方“数据张量”使用图文工具辅助转写，人工校对后再准入。')}`)}</div>`
}
function tools(){
 return hero('数据张量','配置图像或文本处理任务，生成张量与检索索引，查看结果复用和执行记录。工具区样本不会自动进入预算评测。',`<a class="button" href="./tools.html#science">进入数据张量 ↗</a>`)+
 card('数据张量工作区',`<p>选择要查看的内容，科学场景演示与通用表示配置各有独立页面。</p><div class="flow">${[['science','科学数据示例','海洋、天文与生命科学的输入、结果和复用效果'],['library','张量资源','查看已有张量、来源和版本'],['home','表示配置','导入文件，配置库内编码与索引'],['bench','复用实验','比较五种复用策略'],['history','运行记录','查看执行配置、耗时及复用过程']].map(([p,t,v])=>`<a href="./tools.html#${p}"><b>${t}</b><small>${v}</small></a>`).join('')}</div>`)+
 info('工具复用实验记录运行耗时，单位为毫秒。预算实验单独统计输入、输出、重试和答案质量。')+
 card('研究任务入口','<p>请将复核过的转录与参考值交给数据准入模块，逐条检验，或按组导入评测集。</p>'+link('data','进入数据准入'))
}

function render(){
 const p=page()
 $('nav').innerHTML=pages.filter(([v])=>v!=='review'&&v!=='live').map(([v,t,i])=>
  (v==='home'?'<small>算法供给</small>':v==='data'?'<small>数据支撑</small>':'')+
  `<a href="#${v}" class="${v===p?'active':''}" ${v===p?'aria-current="page"':''}>${ico(i,18)}${t}</a>`).join('')
 $('#crumb').textContent='课题五　 /　 '+pages.find(x=>x[0]===p)[1]
 main.innerHTML=((observed()&&['trial','loop','review'].includes(p))?proxy()+'<br>':'')+({home,trial,loop,compare,review,live,data,tools})[p]()
 const f=$('#entry')
 if(f)f.onsubmit=e=>e.preventDefault()
}
function entry(){
 const f=new FormData($('#entry'))
 return {...Object.fromEntries(f),verified:f.has('verified'),aligned:f.has('aligned'),kind:$('#kind').value,unit:$('#unit').value,image:photo.split(',')[1]||''}
}
async function run(a){
 const [op,v]=a.split(':')
 if(op==='round'){k=Number(v);location.hash='loop';render();return}
 if(op==='proof'){
  const w=report.witnesses[Number(v)]
  chosen=ds.find(x=>x.id===w.id);action=w.action;location.hash='trial';render();return run('try')
 }
 if(op==='example'){
  chosen=state.ds.test.find(x=>x.group===1);action=[2,2];location.hash='trial';render()
  return run('try')
 }
 if(['try','best','use'].includes(op)){
  if(op==='try')action=[+$('#scope').value,+$('#level').value]
  else action=(op==='best'?report.policy:policy(state.active))[chosen.group]
  $('#scope').value=action[0];$('#level').value=action[1]
  const pair=await call('trial',{task:chosen.id,action})
  if($('#result')){$('#result').innerHTML=pairView(pair);$('#result').scrollIntoView({behavior:'smooth',block:'nearest'})}
  return
 }
 if(op==='release'||op==='undo'||op==='negative'){
  const reason=$('#reason').value
  if(!confirm(({release:'批准此候选为本地使用策略？不会触发网关。',undo:'回到本批次发布前的策略？',negative:'隔离该候选并恢复基线？本批次将不能重新批准。'})[op]))return
  set(await call(op,{reason,confirmed:true,step:report.track.length}));render();return
 }
 if(op==='live'){
  if(!$('#allow').checked||!$('#model').value.trim())throw Error('请填写模型版本并确认费用。')
  const model=$('#model').value.trim()
  if(!confirm('发送所选记录的文本至已配置的网关，最多 3 次请求。确认执行？'))return
  note('正在执行配对，请勿重复提交。')
  set(await call('live',{model,confirmed:true,task:chosen.id}));render();note('已写入真实请求记录');return
 }
 if(op==='requests'){save('requests',await call('requests'));return}
 if(op==='ingest'){$('#traces').click();return}
 if(op==='template'){save('water-batch',await call('template'));return}
 if(op==='load'){$('#file').click();return}
 if(op==='fill'){draft=(await call('template')).dev[1];photo='';render();return}
 if(op==='inspect'||op==='save'){
  const record=entry()
  try{
   const x=await call(op,{record})
   if(op==='inspect'){
    $('#receipt').innerHTML=info('结构检查通过 · '+esc(x.source)+' · '+state.names[x.group]+' · '+x.id)
   }else{
    set(x);chosen=state.custom[0];draft={};photo='';location.hash='trial';note('单条已准入，不参与原批次策略搜索。')
   }
  }catch(e){if($('#receipt'))$('#receipt').innerHTML=info(esc(e.message),true);throw e}
 }
 if(op==='csv'){
  const a=document.createElement('a')
  a.download='ablation-'+state.id+'.csv';a.href=URL.createObjectURL(new Blob(['\uFEFFstrategy,unit,n,first,final,input,output,retry_included,total,per_success\n'+rows.map(({name,stats:s})=>[name,state.unit,s.n,s.first,s.ok,s.inp,s.out,s.retry,s.total,s.per].join(',')).join('\n')]))
  a.click();setTimeout(()=>URL.revokeObjectURL(a.href),10000)
 }
}
async function safe(fn){
 if(waiting)return
 waiting=true;document.body.classList.add('busy')
 try{await fn()}catch(e){note(e.message)}
 finally{waiting=false;document.body.classList.remove('busy')}
}
document.addEventListener('click',e=>{
 const b=e.target.closest('[data-do]')
 if(b)safe(()=>run(b.dataset.do))
})
document.addEventListener('input',e=>{
 if(e.target.closest('#entry')&&$('#receipt')){ $('#receipt').innerHTML='';if(e.target.name!=='verified'&&e.target.name!=='aligned')$('[name=verified]').checked=false }
})
document.addEventListener('change',e=>safe(async()=>{
 const t=e.target,f=t.files?.[0]
 if(t.id==='batch'){set(await call('state',{id:t.value}));location.hash='home';render()}
 if(t.id==='record'){chosen=ds.find(x=>x.id===t.value);render()}
 if(['scope','level'].includes(t.id))$('#result').innerHTML=''
 if(t.id==='kind')$('#imgarea').hidden=t.value!=='image'
 if(t.id==='txt'&&f){
  if(f.size>40000)throw Error('请选择一段 8000 字符以内的已校对材料。')
  $('#entry textarea').value=await f.text()
 }
 if(t.id==='photo'){
  $('[name=aligned]').checked=false
  photo='';$('#thumb').removeAttribute('src')
  if(!f)return
  if(!['image/jpeg','image/png'].includes(f.type)||f.size>5*1024**2)throw Error('请选择 5 MiB 以内的 PNG / JPEG。')
  photo=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(f)})
  $('#thumb').src=photo
 }
 if(t.id==='traces'&&f){
  t.value=''
  if(f.size>9400000)throw Error('仅接受 9 MB 以内的回包文件。')
  set(await call('import',{responses:JSON.parse((await f.text()).replace(/^\uFEFF/,''))}))
  location.hash='loop';render()
 }
 if(t.id==='file'&&f){
  t.value=''
  if(f.size>9400000)throw Error('请压缩到 9 MB 以内。')
  const batch=JSON.parse((await f.text()).replace(/^\uFEFF/,''))
  if(!confirm('确认整批来源已授权、已脱敏并复核？将执行离线搜索，不会调用模型。'))return
  set(await call('batch',{batch}));location.hash='loop';render()
 }
}))
window.addEventListener('hashchange',()=>{if(state){render();window.scrollTo(0,0)}})
$('#download').onclick=()=>{if(state&&confirm('导出包含原文、参考值和近期审计记录的 JSON 到本机？'))save('experiment-'+state.id,{...state,eventsUnit:'gateway_usage'})}
try{
 let x
 try{x=await call('state',{id:sessionStorage.getItem('rsi.batch')})}catch{x=await call('state')}
 set(x);render()
}catch(e){main.innerHTML=info('请通过 start.bat 或 python start.py 启动本机服务。'+esc(e.message),true)}
