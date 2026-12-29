import {hub,openHub} from './hub.mjs'
import {api,screen,mount} from './supply.mjs'
import {ico} from './icons.mjs'
import {defaults,change,model,execute,invalidate,search,compare,plan,uid,compatible,summarize} from './pipeline.mjs'
import {sample,source,io,npy,openDB,save,pictures,examples} from './io.mjs'
import {scienceCases,scienceText,scienceIndex} from './science.mjs'
import {scienceView} from './science-view.mjs'
import {receive,makeDelivery} from './collection.mjs'
import {makeFactoryPackage,makeToolOutputRequest,FACTORY_INPUT_SCHEMA,FACTORY_PACKAGE_SCHEMA,FACTORY_BRIDGE} from './factory-contract.mjs'
const $=s=>document.querySelector(s),app=$('#app'),modal=$('#modal')
const escape=s=>String(s??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]))
const btn=(a,t,cl='link',attrs='')=>`<button class="${cl}" data-action="${a}" ${attrs}>${t}</button>`
const title=(icon,name,right='')=>`<div class="bar"><h2>${ico(icon,20)}${name}</h2>${right}</div>`
const ms=n=>n<.005?'&lt;0.01 ms':n.toFixed(n<10?2:1)+' ms'
const pct=n=>n==null?'—':(100*n).toFixed(1).replace('.0','')+'%'
const size=n=>n<1024?n+' B':n<1048576?(n/1024).toFixed(1)+' KB':(n/1048576).toFixed(1)+' MB'
const shape=a=>a.shape?'['+a.shape.join(', ')+']':a.dtype
const short=k=>k.slice(0,10)
const tag=(v,c='blue')=>`<span class="flag ${c}">${v}</span>`
const time=t=>new Date(t).toLocaleString('zh-CN',{hour12:false})
const info=rows=>`<dl class="facts">${rows.map(([l,v])=>`<dt>${l}</dt><dd>${v}</dd>`).join('')}</dl>`
const scenes={repeat:'重复提交',params:'修改参数',model:'更换特征模型'}
const strategies=['全部重新计算','文件 Hash 缓存','依赖感知复用','整任务配置缓存','成本感知复用']
let rounds=3
let adaptive=true
const profile=new Map()
function timings(r){
 if(!r?.phase)return ''
 const p=r.phase
 return `<section class="panel sectionGap" style="padding:18px;margin-top:16px">
 <div class="bar"><h2>本次耗时 · ${r.forcedByPolicy||r.full?'全部重新计算':r.adaptive?'成本感知':'依赖感知'}</h2>${btn('timelog','导出本次记录','secondary sm')}</div>
 <div style="display:flex;flex-wrap:wrap;gap:12px;margin:12px 0">${[['准备输入',p.input],['策略查询',p.policy],['执行与校验',r.ms],['服务登记',p.register],['浏览器保存',p.save],['提交至显示',p.total]].map(([name,v])=>'<div style="background:#eef4ff;flex:1;min-width:115px;border-radius:10px;padding:12px">'+name+'<br><b style="font-size:18px">'+(v==null?'—':ms(v))+'</b></div>').join('')}</div>
 <p class="subtle">本次写入 ${p.writes} 个张量节点。总时间还包括调度、预检和页面刷新，自动示例不统计提交至显示。</p>
 <details><summary style="cursor:pointer">查看各步骤为什么复用或重算</summary>
 ${table(['执行步骤','历史命中耗时','历史重算耗时','本次耗时','决策依据'],r.steps.map(s=>[escape(s.name),s.estimatedRead==null?'—':ms(s.estimatedRead),s.estimatedBuild==null?'—':ms(s.estimatedBuild),ms(s.ms),stepReason(s.reason)]))}
 <p>同一节点至少采集三次命中样本后，若校验中位数超过重算估计的 ${r.threshold??1.25} 倍再加 0.2 ms，则尝试重算。仅估计当前会话的算子耗时，未计写盘。</p></details></section>`
}
let page=location.hash.startsWith('#science')?'science':['receive','home','library','bench','history','factory','hub','supply'].includes(location.hash.slice(1))?location.hash.slice(1):'home',src,c,run,outputs,tab=0,query='',timer,busy=false,persistent=true,full=false,preview=null,err='',report,filter='all',sort='created',needle='',limit=36
const cache=new Map(),sources=new Map(),tasks=[],reports=[]
const image=()=>src.mode==='image'
const scientific=()=>scienceCases.find(s=>s.id===src.scienceCase)
const scienceConfig=()=>({...defaults('text'),size:192,split:'paragraph'})
const receiptOf=s=>(sources.get(s.hash)?.receipts||s.receipts||[]).at(-1)
const deliveries=()=>tasks.flatMap(t=>t.deliveries||[]).sort((a,b)=>b.timestamp-a.timestamp)
let supplyDraft
function collectionRecords(){
 const receipts=[...sources.values()].flatMap(s=>(s.receipts||[]).map(r=>[time(r.timestamp),escape(s.name),escape(r.domain),escape(r.provider),escape(r.version),escape(r.upstream_resource_ref||'未提供'),escape(r.quality_ref),r.nature==='synthetic'?'合成演示':'上游审核声明',btn('receiptInfo:'+r.id,'查看')]))
 return '<section class="panel sectionGap">'+title('verified','接收登记',tag(receipts.length+' 条凭据'))+table(['时间','来源','领域','提供方','版本','上游资源编号','审核依据','性质','凭据'],receipts)+'</section>'+
 '<section class="panel sectionGap">'+title('layers','供给清单记录',tag(deliveries().length+' 次生成'))+table(['时间','文件','请求','返回片段','来源凭据','操作'],deliveries().map(d=>[time(d.timestamp),escape(d.source.name),escape(d.query),d.fragments.length,escape(d.source.receipt.id),btn('deliveryInfo:'+d.id,'追溯')+' '+btn('deliveryExport:'+d.id,'清单')+' '+btn('factoryExport:'+d.id,'工厂交换包')]))+'</section>'
}
function collectionFlow(){
 const r=receiptOf(src)
 const supplied=deliveries().filter(d=>d.source.hash===src.hash).length
 return '<section class="panel collectionFlow"><div class="bar"><div><h2>Token 工厂 → 张量处理 → Token 工厂</h2><p class="subtle">处理结果以版本化交换包交回；线上 API 尚未连接。</p></div>'+tag('本地导出适配', 'blue')+'</div><div class="collectionSteps">'+[
  ['receive','1　接收工厂资源',r?r.provider+' · '+r.version:'登记来源、版本与上游资源编号'],
  ['dag','2　处理与复用','生成张量表示和检索索引'],
  ['supplyPreview','3　形成供给结果','确认片段及来源映射'],
  ['nav:history','4　导出交换包',supplied?supplied+' 份可追溯记录':'包含张量、计量和评估状态']
 ].map(([op,t,d])=>btn(op,'<b>'+t+'</b><small>'+escape(d)+'</small>','collectionStep')).join('')+
 '</div><div class="factoryFlowFoot"><span>'+(r?'当前来源已登记':'当前来源待登记')+' · 浏览器可导出本地交换包</span>'+btn('nav:factory','查看接口与运营字段','secondary sm')+'</div><p class="subtle">上游负责专业质检和科学数据处理；TensorLab 负责表示、索引、复用与计量证据。计价和贡献结算由 Token 工厂确定。</p></section>'
}
// 兼容旧任务记录，仅调整界面中的步骤说明。
const stepReason=value=>escape((value||'').replace('指定全量加工','已选择重新执行全部步骤').replace('加工参数变化','工具参数变化'))
const result=r=>r.failed?'运行失败':r.quarantined?'结果已隔离':r.hits===r.steps.length?'直接复用':r.hits?'局部重建':'全部执行'
const current=()=>run&&run.src===src.hash&&!run.failed&&!run.quarantined&&JSON.stringify(run.c)===JSON.stringify(c)&&run.full===full&&run.steps.every(s=>cache.has(s.key))
const describe=(m,k)=>(m==='image'?k.width+' px · '+k.grid+'×'+k.grid:k.size+' 字 · '+(k.token==='unicode'?'Unicode':'UTF-8'))+' · '+(k.end===4?'编码':model(m,k.feature))
function notify(s){
 clearTimeout(timer);$('#toast').innerText=s;$('#toast').className='visible'
 timer=setTimeout(()=>$('#toast').className='',3100)
}
function show(name,body,actions='',cl='wide'){
 modal.className=cl
 modal.innerHTML=`<div class="dialogHead"><h2 id="modal-title">${name}</h2>${btn('close',ico('cross',21),'iconBtn','aria-label="关闭"')}</div><div class="dialogBody">${body}</div>${actions?'<div class="dialogFoot">'+actions+'</div>':''}`
 if(!modal.open)modal.showModal()
 modal.querySelector('.dialogBody').scrollTop=0
}
function download(filename,blob){
 const a=document.createElement('a')
 a.href=URL.createObjectURL(blob);a.download=filename;a.click()
 setTimeout(()=>URL.revokeObjectURL(a.href),15000)
}
const json=(name,obj)=>download(name+'.json',new Blob([JSON.stringify(obj,null,2)],{type:'application/json'}))
async function persist(records){
 try{await save(records)}catch{persistent=false;notify('本次变更仅在内存保留，请检查浏览器存储空间。')}
}
function header(){
 $('#top').innerHTML=`<div class="wrap navWrap"><a class="brand" href="#science" data-action="nav:science"><img src="./logo.svg" alt="">数据张量</a>
 <nav aria-label="主导航">${[['receive','verified','数据接收'],['library','db','张量资源'],['science','layers','检索与供给'],['home','grid','表示配置'],['bench','flask','复用实验'],['history','history','运行记录']].map(([k,i,t])=>btn('nav:'+k,ico(i,17)+t,'navBtn '+(page===k?'on':''),page===k?'aria-current="page"':'')).join('')}</nav>
 <div class="headTools"><a class="evolutionEntry" href="./index.html#evolve">反馈驱动策略优化</a><a class="plain" href="./">系统概览</a><details class="extraTools"><summary>更多工具</summary><div>${btn('nav:factory','Token 工厂对接','plain')}${btn('nav:hub','图文实验室','plain')}${btn('nav:supply','单次供给','plain')}<a href="./cases.html">模拟案例</a>${btn('guide','演示指南','plain')}${btn('screen','切换全屏','plain')}</div></details></div></div>`
}
function pick(label,k,opts,disabled=false){
 return `<label class="group">${label}<span class="selectWrap"><select aria-label="${label}" data-config="${k}" ${disabled?'disabled':''}>${opts.map(([v,n])=>`<option value="${v}" ${c[k]===v?'selected':''}>${n}</option>`).join('')}</select>${ico('chevron',16)}</span></label>`
}
function controls(){
 const im=image(),names=im?pictures:examples.slice(0,3).map(x=>x[0])
 return `<section class="panel settingsPanel">${title('tune','任务配置',btn('reset',ico('reset',14)+'重置','gateBtn'))}
 <div class="inputForm">
 <div class="tabs">${['image','text'].map((v,i)=>btn('mode:'+v,ico(v,16)+['图像处理','文本处理'][i],src.mode===v?'on':'')).join('')}</div>
 <div class="group"><div class="sampleLabel">输入样本${src.sample!=null?'<span>合成示例</span>':btn('src','已导入 · 查看')}</div>
 <div class="samples">${names.map((n,i)=>btn('sample:'+i,(im?'':ico('text',19)+n.slice(0,4))+(src.sample===i?'<i>'+ico('check',11)+'</i>':''),'sample '+src.mode+(src.sample===i?' on':''),`aria-label="${n}" title="${n}" ${im?'style="background:url(./scenes.png) center '+i*50+'%"':''}`)).join('')}</div>
 <div class="drop">${btn('upload',ico('plus',16)+'导入文件','uploadBtn','title="可拖放 PDF、DOCX、TXT、JPG、PNG 或 TIFF"')}${btn('paste','粘贴文本','pasteBtn')}</div>
 </div>
 ${im?`<div class="pairCols">${pick('目标宽度','width',[256,512,768,1024].map(n=>[n,n+' px']))}${pick('区域切分','grid',[2,4,8].map(n=>[n,n+' × '+n]))}</div>${pick('裁剪方式','fit',[['keep','保留全图 · 高度对齐'],['center','中心正方形裁剪']])}`:`<div class="pairCols">${pick('分块长度','size',[48,96,192,384,768].map(n=>[n,n+' 字']))}${pick('切分策略','split',[['fixed','等长'],['paragraph','按段落']])}</div>${pick('Tokenizer 编码','token',[['unicode','Unicode 码点'],['utf8','UTF-8 字节']])}`}
 ${pick('特征模型','feature',(im?[32,64,36]:[1,2,3]).map(f=>[f,model(src.mode,f)]),c.end===4)}
 ${pick('输出内容','end',[[6,'特征向量 + 检索索引'],[5,'仅到特征向量'],[4,im?'仅到像素张量':'仅到 Token ID 张量']])}
 <div class="doRun"><label><input type="checkbox" id="force" ${full?'checked':''}>重新执行全部步骤</label><label><input type="checkbox" id="adaptive" ${adaptive?'checked':''}>按耗时选择复用</label>${btn('run',ico('play',16)+'运行任务','primary')}</div>
 </div></section>`
}
function heading(name,right,sub=''){
 return `<div class="pageTitle"><div class="titleLeft"><h1>${name}</h1>${sub}</div><div class="actions">${right}</div></div>`
}
function quick(){
 return `<span class="quiet">快捷演示</span>${btn('quick:repeat',ico('reset',15)+'重复提交','secondary sm')}${btn('quick:params',ico('tune',16)+(image()?'改变尺寸':'改变块长'),'secondary sm')}${btn('quick:model',ico('swap',16)+'更换模型','secondary sm')}`
}
function home(){
 const ready=current()
 return heading('数据表示与复用',quick(),tag('<i></i>浏览器实算','green'))+collectionFlow()+
 `<div class="workGrid">${controls()}<section class="panel outputPanel">${title('layers','表示结果',btn('src',escape(src.name)+ico('info',14),'filename'))}
 ${ready?viewer():pendingView()}</section>
 <section class="panel route">${title('flow','执行流程',btn('dag',ico('flow',15)+'依赖图'))}${decision(ready)}</section></div>
 <div class="under">${run?.demo&&ready&&image()?'<span>'+ico('info',15)+' 首次示范已实际执行两次，视觉特征由 32 维改为 64 维。</span>':ready&&run.previous?'<span>'+ico('history',15)+' 同一文件上次用时 '+ms(run.previous.ms)+'，本次 '+ms(run.ms)+'。'+btn('trace','查看详情')+'</span>':'<span>'+ico('shield',15)+' 文件和结果保存在当前浏览器，切换设备不会同步。</span>'}${btn('nav:bench','比较五种策略 '+ico('chart',16))}</div><div id="latency5">${ready?timings(run):""}</div>`
}
function science(){
 return scienceView({selected:scientific(),ready:current(),run,config:c,output:outputs?.[4]||outputs?.[3],heading,btn,tag,escape,ms,shape,viewer,pending:pendingView,decision,table,flow:collectionFlow()})
}
function reception(){
 const rows=[...sources.values()].reverse().map(s=>{
  const r=receiptOf(s)
  return [escape(s.name),s.sample!=null?'合成示例':'用户导入',r?escape(r.domain):'待登记',r?escape(r.provider):'待登记',r?escape(r.version):'—',r?escape(r.upstream_resource_ref||'未提供'):'—',r?escape(r.quality_ref):'尚未登记上游审核依据',
   btn('receive:'+s.hash,r?'查看或追加登记':'登记来源','secondary sm')+' '+btn('use:'+s.hash,'查看表示','gateBtn')]
 })
 return heading('优质数据接收',btn('upload','导入已审核文件','primary')+btn('nav:science','使用三领域示例','secondary'))+
 '<section class="panel"><h2>承接上游数据，保留来源与审核依据</h2><p>上游负责专业处理与科学质量审核。这里登记来源、提供方、版本和使用范围，保存原文件，再准备可检索与复用的表示。</p><p>导入后可预览表示。生成文本供给清单前，需要完成来源登记。教学数据保持合成标识。</p></section>'+
 '<section class="panel sectionGap">'+title('verified','已收集的来源',tag(sources.size+' 份文件'))+table(['来源文件','性质','领域','提供方','版本','上游资源编号','审核依据','操作'],rows)+'</section>'+
 '<section class="panel sectionGap"><h2>登记后继续</h2><div class="scienceActions">'+btn('nav:library','查看张量资源','secondary')+btn('nav:science','检索与供给','primary')+btn('nav:history','查看接收记录','secondary')+'</div></section>'
}
function factoryIntegration(){
 const receipts=[...sources.values()].flatMap(s=>s.receipts||[]),all=deliveries()
 const latest=all[0],ready=!!latest&&tasks.some(t=>t.id===latest.execution?.run_id)
 const latestRun=ready?tasks.find(t=>t.id===latest.execution.run_id):null
 const tokenNode=latestRun?.mode==='text'?cache.get(latestRun.steps[3]?.key):null
 const tokenUnits=Array.isArray(tokenNode?.output?.lengths)?tokenNode.output.lengths.reduce((n,v)=>n+v,0):null
 const tokenUnit=tokenNode?.output?.token==='utf8'?'UTF-8 字节':'Unicode 码点'
 const sample={run_no:'RUN-由 Token 工厂分配',task_no:'TASK-由 Token 工厂分配',run_token:'平台安全下发的运行令牌',api_base:'{TOKEN_FACTORY_OPEN_BASE}',
  inputs_path:'/tool-runs/{run_no}/inputs',params:{operation:'prepare_and_index',representation_contract:'tensorlab-representation-1'}}
 const collaboration=`<section class="panel sectionGap"><div class="bar"><h2>课题五协同分工</h2>${tag('统一平台主记录','blue')}</div><div class="collabRoles">${[
  ['北航','Token 化工具','数据集 → Token 化 → Token 工厂','负责 Token 化；已可直接使用的数据可绕过该步骤'],
  ['TensorLab','张量数据处理与优化','Token 工厂 → 张量处理 → Token 工厂','负责表示、索引、复用、供给、计量和反馈驱动策略优化'],
  ['东华','数据接口与结果消费','东华接口 ↔ TensorLab','提供授权数据，并可通过结果查询接口读取产物'],
  ['Token 工厂','统一运营与调度','创建任务 · 托管输出 · 计费核算','作为运行、数据集、结果和运营记录的主平台']
 ].map(([name,role,flow,desc])=>`<article><div class="collabRoleHead"><b>${name}</b>${tag(role,'neutral')}</div><code>${flow}</code><p>${desc}</p></article>`).join('')}</div></section>`+
 `<section class="panel sectionGap"><div class="bar"><h2>统一平台运行链路</h2>${tag('本地适配已具备','blue')}</div><div class="collabChain">${[
  ['01','Token 工厂','创建运行、下发资源和参数','待真实联调'],['02','TensorLab','校验来源、调用东华、处理张量','本地适配已完成'],['03','张量优化','索引、复用、按需供给、反馈记录','平台可演示'],['04','结果回传','张量、来源链、计量和评估','交换包已完成'],['05','Token 工厂','统一托管、计费和贡献核算','规则待确认']
 ].map(([n,name,desc,state],i)=>`<article><i>${n}</i><b>${name}</b><span>${desc}</span><em class="${i===1||i===2||i===3?'local':'pending'}">${state}</em></article>`).join('')}</div></section>`+
 `<section class="panel sectionGap"><div class="bar"><h2>RSI 反馈驱动策略优化</h2>${tag('质量约束下优化','green')}</div><div class="rsiLoop">${[
  ['执行','按任务选择证据、预算和张量资源'],['反馈','记录质量、用量、失败、重试、缓存和耗时'],['筛选','按失败原因和证据可靠性保留经验'],['更新','生成候选供给/预算策略'],['验证','在独立任务上检查质量与全过程成本'],['发布','通过则批准，失败则保留旧版本']
 ].map(([name,desc],i)=>`<article><span>${i+1}</span><b>${name}</b><p>${desc}</p></article>`).join('')}</div><p class="subtle">目标是在任务质量不下降的前提下减少无效探索、重复计算和后续 Token 预算。三领域供给与预算研究的统一反馈闭环仍待真实任务验证。</p></section>`+
 `<section class="panel sectionGap"><div class="bar"><h2>课题四表征接入计划</h2>${tag('等待真实样本','orange')}</div><div class="collabPlan"><article><b>课题四提供</b><span>向量、数据集版本、模型版本、维度、dtype、归一化、距离度量和原始证据映射。</span></article><article><b>TensorLab 接入</b><span>登记外部表征契约，检查空间兼容性，建立检索、复用和 lineage。</span></article><article><b>共同验证</b><span>用明确下游任务比较直接使用、复用和重算，记录质量、耗时、usage 和失败原因。</span></article><article><b>下一步</b><span>将真实任务反馈接入 RSI 跨批验证，判断收益能否覆盖探索、训练和验证开销。</span></article></div></section>`
 return heading('协同集成与 Token 工厂对接',tag('本地适配已完成 · 真实联调待推进','orange')+btn('factoryContractSample','导出输入契约样例','secondary'))+
 `<section class="factoryHero"><div><span class="factoryEyebrow">TENSORLAB EXCHANGE ADAPTER</span><h2>输入资源，处理张量，回传可核算的过程证据</h2><p>运行输入按契约校验；处理结果包括张量文件、来源与版本、资源复用轨迹、计量状态和评估边界。当前通过浏览器导出 JSON 交换包。</p></div><div class="factoryState"><b>本地模式</b><span>未配置 Token 工厂 API</span><small>${FACTORY_BRIDGE}<br>没有真实上游向量数据</small></div></section>`+
 collaboration+
 `<section class="factoryStats">${[['来源凭据',receipts.length,'已登记或演示'],['供给记录',all.length,'本地历史快照'],['可导出交换包',all.filter(d=>tasks.some(t=>t.id===d.execution?.run_id)).length,'含张量数据'],['数据编码单位',tokenUnits==null?'—':tokenUnits.toLocaleString('zh-CN'),tokenUnits==null?'无文本 Token ID 计量':tokenUnit+' · 未映射价格'],['模型 usage','未知/未调用','与数据编码计量分开'],['计费状态','待确认','金额由工厂核算']].map(([name,value,hint])=>`<article><small>${name}</small><b>${value}</b><span>${hint}</span></article>`).join('')}</section>`+
 `<section class="panel sectionGap"><div class="bar"><h2>运行链路</h2>${tag('按工具接入协议适配','neutral')}</div><div class="factoryPipeline">${[['01','Token 工厂','资源 ID · 版本 · 文件摘要'],['02','TensorLab 接收','契约校验 · 来源凭据'],['03','张量处理','生成/复用 · 质量结构检查'],['04','结果回传','张量 · 来源链 · 计量记录'],['05','Token 工厂运营','计费 · 贡献认定 · 结算']].map(([n,name,desc],i)=>`<article><i>${n}</i><b>${name}</b><span>${desc}</span>${i===0||i===4?'<em>待平台联调</em>':i===3?'<em class="local">本地交换</em>':'<em class="ready">现有能力</em>'}</article>`).join('')}</div></section>`+
 `<div class="factoryColumns"><section class="panel"><div class="bar"><h2>无界面运行上下文</h2><code>GET /tool-runs/{run_no}/inputs</code></div><p>按外部运行回调收到运行令牌和平台基址，再获取并校验数据集及文件；短期下载 URL 仅供本次运行暂存，不写入历史记录或交换包。字段在 TensorLab 内规范化为 <code>${FACTORY_INPUT_SCHEMA}</code>。</p><pre>${escape(JSON.stringify(sample,null,2))}</pre></section>`+
 `<section class="panel"><div class="bar"><h2>输出交换包</h2><code>${FACTORY_PACKAGE_SCHEMA}</code></div><ul class="factoryList"><li><b>张量数据</b><span>实际数值、shape、dtype 和节点摘要</span></li><li><b>来源链路</b><span>接收凭据、原资源引用、文件哈希和片段位置</span></li><li><b>处理记录</b><span>工具配置、步骤版本、缓存命中和耗时</span></li><li><b>运营计量</b><span>数据 Token 化、模型 usage、张量元素、处理耗时分别记录</span></li><li><b>贡献引用</b><span>记录提供方与处理方声明，等待工厂核验</span></li><li><b>评估边界</b><span>结构检查与任务质量分开；未知字段不填 0</span></li></ul>${latest&&ready?btn('factoryExport:'+latest.id,'导出最近交换包','primary'):'<p class="factoryEmpty">完成一次文本供给后，可从运行记录导出对应交换包。</p>'}</section></div>`+
 `<section class="panel sectionGap"><div class="bar"><h2>连接前待对齐</h2>${tag('不发送外部请求','orange')}</div><div class="factoryChecklist">${[['API 基址与 TLS','尚未提供','确定真实服务地址、证书及环境隔离'],['身份和权限','尚未提供','运行令牌、短期下载授权与撤销方式'],['Token 化口径','待双方定义','Tokenizer/表征版本、单位、输入与输出范围'],['价格与贡献规则','由工厂确定','价格表版本、贡献主体 ID、失败和重复消费规则'],['课题四资源','真实样本未提供','向量空间、原始证据映射与数据使用授权']].map(([a,b,c])=>`<article><b>${a}</b>${tag(b,'orange')}<span>${c}</span></article>`).join('')}</div><div class="scienceActions">${btn('nav:receive','登记或导入资源','secondary')}${btn('nav:history','查看供给与导出记录','primary')}</div></section>`
}
function pendingView(){
 const prev=run?.src===src.hash&&!run.failed
 return `<div class="waiting">${ico(err?'alert':'layers',40)}<h3>${err?'本次运行已停止':'等待运行'}</h3><p>${escape(err||describe(src.mode,c))}</p>
 ${run?.quarantined?'<p>已隔离异常结果及其下游版本。再次运行将补齐缺失节点。</p>':prev&&!err?'<p>右侧显示各步骤可复用的结果，运行后可查看新张量。</p>':err?'<p>请检查文件和配置。失败任务不会登记为可复用结果。</p>':'<p>运行即可登记所选文件并生成对应的张量。</p>'}
 ${btn('run','运行当前配置','primary')}</div>`
}
function decision(ready){
 const steps=ready?run.steps:preview||[]
 const hits=steps.filter(s=>s.hit).length,count=steps.length
 const summary=ready?result(run):err?'质量拦截':'预计复用'
 return `<div class="summaryBlock"><div class="donut" style="--portion:${count?hits/count*360:0}deg"><strong>${hits}<small>/${count}</small></strong></div><div><b>${summary}</b><span>${err?'未交付 · 请查看失败原因':hits+' 项复用 · '+(count-hits)+' 项'+(hits?'重建':'计算')}</span></div></div>
 <div class="timing"><span>${ready?'流程用时':'待执行'} <b>${ready?ms(run.ms):'—'}</b></span>${ready?btn('quality',ico('verified',15)+'校验通过','pass'):'<span>配置预检</span>'}</div>
 <div class="flowList">${steps.map((s,i)=>btn('node:'+i,`<span class="disc">${s.hit?ico('check',14):'0'+(i+1)}</span><span class="opName"><b>${s.name}</b><small>${ready?(s.shape?shape(s):s.op):s.op}</small></span>
 <span class="opEnd">${tag(s.hit?'复用':hits?'重建':'计算',s.hit?'green':'blue')}<small>${ready?ms(s.ms):s.hit?'可用':'待执行'}</small></span>`,'routeStep '+(s.hit?'isHit':''))).join('')}</div>
 <div class="routeEnd">${ready?btn('trace',ico('history',16)+'任务详情','secondary sm')+btn('feedback',ico('chat',15)+'反馈登记','secondary sm'):btn('guide','如何判断哪些步骤要重算？')}</div>`
}
function viewer(){
 const im=image(),img=outputs[1],patch=outputs[2],n=im?patch.shape[0]:patch.data.length,a=outputs[4]||outputs[3]
 tab=Math.min(tab,n-1)
 const [h,w]=im?img.shape:[1,1]
 return `<div class="previewBox">${im?`<div class="imageFrame"><div class="imgInner" style="--ratio:${w/h}"><canvas id="rgb" width="${w}" height="${h}"></canvas>
 <div class="patchGrid" style="--count:${c.grid}">${Array.from({length:n},(_,i)=>btn('block:'+i,tab===i?'<em>#'+(i+1)+'</em>':'',tab===i?'chosen':'',`title="图块 ${i+1}" aria-label="图块 ${i+1}"`)).join('')}</div></div></div>`:
 `${page==='science'?'<details class="scienceBlocks"><summary>查看分块后的文本表示</summary>':''}<div class="docList">${patch.data.map((v,i)=>i<45||Math.abs(i-tab)<=1?btn('block:'+i,'<b>#'+(i+1)+'</b><span>'+escape(v)+'</span>',i===tab?'chosen':''):'').join('')}</div>${page==='science'?'</details>':''}`}
 <div class="viewMeta"><span>${im?w+' × '+h+' px　'+n+' 个图块':outputs[1].data.length+' 字符　'+n+' 个文本块'}</span>${btn('blockSelect','已选 #'+(tab+1)+' '+ico('chevron',14))}</div></div>
 <div class="featureTitle"><h3>${outputs[4]?(im?'视觉特征':'文本特征'):(im?'像素张量':'Token ID 张量')}</h3><code>${shape(a)}</code><span class="quiet">${a.dtype}</span>${btn('node:'+(outputs[4]?4:3),'查看张量 '+ico('expand',14))}</div>
 <div class="heat"><canvas id="heatmap" aria-label="张量数值热力图"></canvas></div>
 <div class="heatCaption"><span id="hoverVal"></span><span class="scale">低<i></i>高</span></div>
 ${outputs[5]?`<div class="retrieval"><div class="lineHead"><b>${ico('search',16)}${im?'相似图块':'文内检索'}</b><span>余弦相似度 · Top 3</span></div>
 ${im?'':`<form id="queryForm"><input id="query" placeholder="输入本篇关键词" aria-label="检索词" value="${escape(query)}">${btn('search','检索','secondary sm')}</form>`}<div id="matches"></div>${im?'':'<div class="supplyActions">'+btn('supplyPreview','核对并导出供给包','primary sm')+'<small>保留来源凭据、片段、索引版本和执行编号。</small></div>'}</div>`:`<div class="cutoff">已按输出内容停止，跳过后续 ${6-c.end} 个节点。${btn('extend','继续建立索引')}</div>`}`
}
function paintRGB(canvas,out){
 const [h,w]=out.shape,ctx=canvas.getContext('2d'),p=ctx.createImageData(w,h)
 for(let j=0,i=0;i<out.data.length;){for(let k=0;k<3;k++)p.data[j++]=out.data[i++];p.data[j++]=255}
 ctx.putImageData(p,0,0)
}
function paintHeat(a){
 const can=$('#heatmap'),ctx=can.getContext('2d')
 const stride=a.data.length/a.shape[0],cols=Math.min(96,stride),rows=Math.min(16,a.shape[0]),start=Math.min(Math.max(0,tab-7),a.shape[0]-rows)
 const cw=16,ch=14
 can.width=cols*cw;can.height=rows*ch
 let min=Infinity,max=-Infinity
 for(let i=start;i<start+rows;i++)for(let j=0;j<cols;j++){
  const v=a.data[i*stride+j];min=Math.min(min,v);max=Math.max(max,v)
 }
 for(let y=0;y<rows;y++)for(let x=0;x<cols;x++){
  const value=a.data[(y+start)*stride+x]
  const t=(value-min)/(max-min||1)
  ctx.fillStyle=`hsl(${193+40*t} 78% ${95-t*55}%)`
  ctx.fillRect(x*cw,y*ch,cw-1,ch-1)
 }
 ctx.strokeStyle='#073ba6';ctx.lineWidth=2;ctx.strokeRect(1,(tab-start)*ch+1,cols*cw-2,ch-2)
 const reset=()=>$('#hoverVal').textContent='第 '+(start+1)+'–'+(start+rows)+' 行 · 前 '+cols+' 列'+(a.shape.length>2?'（展平）':'')+' · 悬停看数值'
 can.onmouseleave=reset;reset()
 can.onmousemove=e=>{
  const i=Math.min(rows-1,Math.floor(e.offsetY/can.clientHeight*rows))+start,j=Math.min(cols-1,Math.floor(e.offsetX/can.clientWidth*cols))
  $('#hoverVal').textContent='['+i+', '+j+'] '+Number(a.data[i*stride+j].toFixed(6))+(a.vocab&&!a.basis?'　'+a.vocab[j]:'')
 }
}
function matches(){
 if(!$('#matches'))return
 const found=search(outputs[5],outputs[4],image()?tab:query)
 $('#matches').innerHTML=found.length?found.map(x=>btn('block:'+x.row,`${image()?'<canvas width="80" height="64" data-crop="'+x.row+'"></canvas>':''}<span>#${x.row+1}</span>${image()?'':'<em>'+escape(x.source.slice(0,18))+'</em>'}<b>${x.score.toFixed(3)}</b>`,'match')).join(''):'<small>未找到匹配项。请尝试其他图块或原文关键词。</small>'
 document.querySelectorAll('[data-crop]').forEach(can=>{
  const [x,y,u,v]=outputs[5].data[+can.dataset.crop].source
  can.getContext('2d').drawImage($('#rgb'),x,y,u-x,v-y,0,0,80,64)
 })
}
function paint(){
 if(!$('#heatmap'))return
 if(image())paintRGB($('#rgb'),outputs[1])
 else{const list=$('.docList');list.scrollTop=Math.max(0,list.querySelector('.chosen').offsetTop-8)}
 paintHeat(outputs[4]||outputs[3]);matches()
}

function nodeInfo(i,key){
 const s=key?cache.get(key):(current()?run.steps:preview)[i],a=cache.get(s.key),o=a?.output
 const parent=s.parents.length?s.parents.map((j,t)=>'第 '+(j+1)+' 步 · '+short(s.inputs[t])).join('，'):'原文件 · '+short(s.inputs[0])
 const fields=[['处理工具',s.op+'　v'+s.version],['节点参数',Object.entries(s.params).map(([k,v])=>escape(k+' = '+v)).join('　')||'使用固定规则'],['直接依赖',parent],['资源标识','<code>'+s.key+'</code>']]
 if(!o)return show(s.name,info(fields)+'<p>运行后可查看结果数值与质量记录。</p>')
 const isTensor=!!o.shape
 let example
 if(isTensor){
  const n=o.data.length/o.shape[0],row=key?0:Math.min(tab,o.shape[0]-1)
  example=`<h3>第 ${row+1} 行 · 展平查看前 ${Math.min(n,80)} 项</h3><pre>${Array.from(o.data.slice(row*n,row*n+80>row*n+n?row*n+n:row*n+80),v=>+v.toFixed(6)).join(', ')}</pre>`
  if(o.vocab&&!o.basis)example+='<p>前 20 维词表　'+escape(o.vocab.slice(0,20).join(' ｜ '))+'</p>'
 }else example='<pre>'+escape(typeof o.data==='string'?o.data.slice(0,1200):JSON.stringify(o.data.slice(0,5),null,2).slice(0,1600))+'</pre>'
 show(s.name+' · 结果详情',`<p>${key?'':tag(s.hit?'复用':'计算',s.hit?'green':'blue')+' '+stepReason(s.reason)} ${tag('校验通过','green')}</p><p>${o.description}</p>`+
 info([['文件',escape(sources.get(a.source)?.name)],...(isTensor?[['Shape','<b>'+shape(o)+'</b>'],['轴语义',o.axes.map(escape).join('　/　')],['数据类型',o.dtype+' · '+size(o.data.byteLength)]]:[['资源类型',o.dtype+' · 普通结果']]),...fields,['生成任务',a.task+' · '+time(a.created)],['使用记录','首次计算 '+ms(a.build)+' · 累计复用 '+a.hits+' 次'],['输出校验','SHA-256 · '+short(a.checksum)]])+example,
 btn('meta:'+s.key,'元数据 JSON','secondary')+btn('export:'+s.key,ico('download',16)+(isTensor?'下载 NPY':'下载 JSON'),'primary'))
}
function trace(r){
 show('任务 '+r.id,info([['文件',escape(r.name)],['时间',time(r.started)],['配置',describe(r.mode,r.c)],['执行结果',result(r)],['耗时',ms(r.ms)+' · 其中计算 '+ms(r.work)],...(r.previous?[['同源上次',ms(r.previous.ms)+' · '+r.previous.config+' · '+r.previous.id]]:[]),['反馈',escape(r.feedback||'未登记')],['模型调用','0 次 · 无大模型 Token 消耗']])+(r.failed?'<p>'+escape(r.failed)+'</p>':r.steps.map(s=>`<div class="traceRow">${tag(s.hit?'复用':'计算',s.hit?'green':'blue')}<b>${s.name}</b><span>${stepReason(s.reason)}</span><small>${ms(s.ms)}</small></div>`).join(''))+'<p class="hint">计时从已登记的源文件进入调度开始，到结果写入内存结束，含依赖判定与新结果校验。磁盘持久化和页面绘制另计。</p>',
 btn('json:'+r.id,ico('download',15)+'导出记录','secondary')+btn('rerun:'+r.id,'按此配置再跑','primary'))
}
function dag(){
 const steps=current()?run.steps:preview
 show('步骤依赖关系',`<p>${escape(src.name)}　·　SHA-256 ${short(src.hash)}</p><div class="dag">${steps.map((s,i)=>btn('node:'+i,`<span>0${i+1}　${s.name}</span>${tag(s.hit?'复用':'计算',s.hit?'green':'blue')}${s.parents.length>1?'<i class="edge edge'+s.i+'" aria-hidden="true"></i>':''}<small>依赖 ${s.parents.length?s.parents.map(j=>'0'+(j+1)).join(' + '):'原文件'}　·　${short(s.key)}</small>`)).join('')}</div><p class="hint">${image()?'像素编码同时读取预处理图与图块坐标。':''}索引依赖分块和向量两种结果。节点键由输入内容、算子、版本、参数和直接依赖生成。点击节点查看详情。</p>`)
}
function quality(){
 show('质量检查与反馈',`<p>${tag('通过','green')} 本次交付的全部 ${run.steps.length} 个节点都有校验记录。</p>
 <p>新结果检查内容非空、张量维度与元素总数一致、浮点值有限，并计算 SHA-256。命中时沿用同一资源的校验记录并检查版本与依赖。语义正确性仍需人工判断。</p>
 <p>如果发现错误，可指定首个异常节点。系统会隔离该结果及依赖它的全部下游版本，再次运行时从缺失位置重建。</p>`,btn('feedback','登记反馈','primary'))
}
function feedback(){
 show('反馈登记',`<p>任务 ${run.id}　·　${escape(src.name)}</p><label>审核结论<select id="verdict"><option value="ok">确认可用</option>${run.steps.map((s,i)=>`<option value="${i}">异常 · 从${s.name}开始隔离</option>`).join('')}</select></label><h3>备注（可选）</h3><textarea id="comment" rows="3" placeholder="记录原因或观察结果" maxlength="600"></textarea><p class="hint" id="feedbackNote">反馈将保存在这条任务记录中。</p>`,btn('close','取消','secondary')+btn('submitFeedback','确认登记','primary'))
}
function guide(){
 show('数据张量演示指南','<h3>1　接收上游优质数据</h3><p>从“科学数据示例”选择一个领域，查看原始记录。点击“接收登记”，记录提供方、来源版本、上游审核依据和使用范围。教学样例始终标为合成演示。</p>'+
 '<h3>2　准备可取用的表示</h3><p>查看文本块、编码张量、特征和索引。原文件保持保存，库内派生表示用于检索与复用。示例选择后会自动生成本地预览，登记后可进入供给流程。</p>'+
 '<h3>3　按需求检索供给</h3><p>在当前资源内输入关键词，核对返回片段，点击“核对并导出供给包”。确认后生成包含接收凭据、片段、索引和执行编号的 JSON 清单，并追加供给记录。</p>'+
 '<h3>4　验证复用与按需输出</h3><p>重复请求观察已验证结果的复用，修改分块或特征方法观察受影响步骤的更新。只需编码张量时可跳过后续步骤。五种策略对比位于“复用实验”。</p>'+
 '<h3>5　追溯与反馈</h3><p>在“张量资源”查看依赖和来源，在“运行记录”核对接收凭据、执行和供给清单。质量检查验证结构与数值有效性，专业质量由上游负责。异常反馈可隔离相关结果及其下游版本。</p>'+
 '<p>“表示配置”用于已有图像与文本的通用表示设置。OCR、FUNSD 和单次供给放在“更多工具”。当前数据保存于本浏览器，归档可另存至本机。预算研究使用独立水温任务。</p>',btn('close','开始演示','primary'))
}
function library(){
 const n=[...cache.values()].filter(a=>!!a.output.shape).length
 return heading('张量资源库',btn('upload',ico('plus')+'导入文件','primary'))+
 `<section class="panel sectionGap">${title('db','数据来源',tag(sources.size+' 份文件 · '+n+' 个张量'))}<div class="sources">${[...sources.values()].reverse().map(s=>`<div class="sourceCard">${ico(s.mode,21)}<div><b title="${escape(s.name)}">${escape(s.name)}</b><small>${s.sample==null?'已导入':'合成'} · ${receiptOf(s)?'来源已登记':'来源待登记'} · ${size(s.file.size)} · ${short(s.hash)}</small></div>${btn('receive:'+s.hash,'来源登记','gateBtn')}${btn('use:'+s.hash,'调用')}${btn('delete:'+s.hash,'移除','gateBtn')}</div>`).join('')}</div></section>
 <section class="panel">${title('layers','张量资源',tag(cache.size+' 条记录','neutral'))}<div class="catalogTools">
 <input type="search" id="filter" placeholder="搜索文件、节点、模型或资源 ID" aria-label="搜索资源" value="${escape(needle)}"><select id="kind" aria-label="结果类型">${[['all','全部结果'],['tensor','数值张量'],['image','图像链路'],['text','文本链路'],['index','检索索引']].map(([k,n])=>`<option value="${k}" ${filter===k?'selected':''}>${n}</option>`).join('')}</select>
 <select id="sort" aria-label="资源排序"><option value="created">最近生成</option><option value="hits" ${sort==='hits'?'selected':''}>复用次数优先</option><option value="build" ${sort==='build'?'selected':''}>生成耗时优先</option></select></div><div id="catalog">${catalog()}</div></section>`
}
function table(cols,rows){
 return `<div class="scrolltable"><table><thead><tr>${cols.map(t=>'<th>'+t+'</th>').join('')}</tr></thead><tbody>${rows.map(r=>'<tr>'+r.map(t=>'<td>'+t+'</td>').join('')+'</tr>').join('')}</tbody></table></div>`
}
function catalog(){
 const list=[...cache.values()].filter(a=>{
  const s=sources.get(a.source)
  return (filter==='all'||filter===s?.mode||filter==='tensor'&&a.output.shape||filter==='index'&&a.i===5)&&[a.key,a.op,a.name,s?.name,a.output.dtype].join(' ').toLowerCase().includes(needle.toLowerCase())
 }).sort((a,b)=>b[sort]-a[sort]||b.created-a.created)
 return list.length?table(['结果 / ID','源文件','工具版本','形状与类型','生成耗时','复用次数','操作'],list.slice(0,limit).map(a=>[
 a.name+'<small>'+short(a.key)+'</small>',escape(sources.get(a.source)?.name),a.op+'<small>v'+a.version+'</small>',shape(a.output)+(a.output.shape?'<small>'+a.output.dtype+'</small>':''),ms(a.build),a.hits,btn('resource:'+a.key,'查看')+'　'+btn('export:'+a.key,'下载')]))+(list.length>limit?btn('more','继续加载','secondary sm'):''):'<p class="blank">没有符合条件的结果</p>'
}
function history(){
 return heading('运行与供给记录',btn('alllogs',ico('download',16)+'导出记录','secondary'))+collectionRecords()+`<section class="panel">${title('history','运行历史',tag(tasks.length+' 条任务'))}
 ${table(['时间 / 任务 ID','输入与配置','执行结果','复用节点','计算耗时','流程用时','审核反馈','操作'],tasks.map(r=>[time(r.started)+'<small>'+r.id+(r.demo?' · 初始示例':'')+'</small>',escape(r.name)+'<small>'+describe(r.mode,r.c)+'</small>',tag(result(r),r.failed||r.quarantined?'orange':r.hits?'green':'blue'),r.failed?'—':r.hits+' / '+r.steps.length,ms(r.work),ms(r.ms),escape(r.feedback||'—'),btn('trace:'+r.id,'详情')+'　'+btn('rerun:'+r.id,'再跑')]))}</section>`
}
function bench(){
 return heading('对比实验',btn('protocol',ico('book',16)+'验证方案','secondary')+btn('metrics',ico('info',16)+'指标说明','secondary'))+
 `<section class="panel sectionGap"><div class="benchBar"><div><h2>${ico('flask',19)}五种策略对照</h2><p class="subtle">同一输入 · 独立缓存 · 统一执行至索引。成本策略额外校准 3 次，校准耗时单列。</p></div><div class="batch"><select id="rounds" aria-label="计时轮数">${[1,3,5].map(n=>`<option value="${n}" ${rounds===n?'selected':''}>${n===1?'单轮计时':n+' 轮中位数'}</option>`).join('')}</select>${btn('benchmark',ico('play',15)+'运行五组实验','primary')}</div></div>
 <div class="sourceInfo">${ico(src.mode,18)}<b>${escape(src.name)}</b><span>${describe(src.mode,{...c,end:6})}</span>${btn('nav:home','切换输入或配置')}</div></section>
 ${reports.length?`<section class="panel sectionGap">${title('chart','实测结果',btn('reportJson',ico('download',16)+'导出 JSON','secondary sm'))}
 <select id="report" aria-label="查看实验批次">${reports.map(r=>`<option value="${r.id}" ${report.id===r.id?'selected':''}>${escape(r.name)} · ${time(r.time)} · ${r.id}</option>`).join('')}</select>
 <div class="subtle">${report.sample?'合成样例':'用户文件'} · 本机${report.rounds>1?report.rounds+' 轮耗时中位数':'单轮实测'}，受浏览器调度与计时精度影响。橙色标记表示不兼容，禁止供给。</div>
 ${report.tests.map((test,i)=>`<div class="test"><div class="testHead"><h3>0${i+1}　${scenes[test.scenario]}</h3><span>${describe(report.mode,test.c)}${i?' → '+describe(report.mode,test.target):' · 条件不变'}</span>${btn('diff:'+i,'逐节点核验')}</div>
 ${test.trials?.[0]?.calibration!=null?'<p class="subtle">成本策略校准均值 '+ms(test.trials.reduce((s,t)=>s+t.calibration,0)/test.trials.length)+'，未计入单次流程用时。节点命中数跨轮累计。</p>':''}
 ${table(['方法','流程用时','计算耗时','节点复用率','有效命中率','复用准确率','错误复用率','计算减少率','与全量一致'],test.rows.map((row,k)=>[strategies[k],`<div class="timebar"><b style="width:${Math.max(1,row.ms/Math.max(...test.rows.map(x=>x.ms),.01)*100)}%;background:${['#91a4bf','#d99f3f','#2468ef','#638396','#008578'][k]}"></b></div> `+ms(row.ms),row.work?ms(row.work):'0 ms',row.hits+'/'+(6*(row.rounds||1))+' · '+pct(row.hits/(6*(row.rounds||1))),pct(row.correct/(6*(row.rounds||1))),pct(row.accuracy),pct(row.error),pct(row.saving),tag(row.match?'一致':'不兼容',row.match?'green':'orange')]))}</div>`).join('')}</section>`:
 `<section class="panel sectionGap"><div class="experiments">${Object.values(scenes).map((v,i)=>`<article>${ico(['reset','tune','swap'][i],24)}<h3>0${i+1}　${v}</h3><p>${['在相同的文件和配置下再次执行，检验直接复用。',image()?'只改目标宽度，检查解码结果能否保留。':'只改分块长度，检查解析和清洗结果能否保留。','更换特征配置，验证旧向量是否被错误供给。'][i]}</p></article>`).join('')}</div><p class="subtle">点击「运行五组实验」现场计算。结果单独保存，不改动工作台资源。</p></section>`}
 <section class="panel">${title('book','公开数据集验证计划',tag('FUNSD 已回放','neutral'))}<div class="experiments">${[['FUNSD','50 页公开测试集已回放，详见图文实验室。'],['DocVQA','文档图像与问答关联，后续核验多任务共享结果。'],['BEIR-SciDocs','科学文献分块与检索，后续按官方相关性标注评测。']].map(([n,d])=>`<article><h3>${n}</h3><p>${d}</p></article>`).join('')}</div></section>`
}
function diff(i){
 const t=report.tests[i]
 show(scenes[t.scenario]+' · 逐节点核验',`<p>预热流程用时 ${ms(t.warm)}，节点明细显示首轮决策与多轮耗时中位数。逐项对照全量参考的节点键和输出校验值。文件缓存只做整份查找。</p>`+
 table(['节点',...strategies.slice(0,t.rows.length)],t.rows[0].nodes.map((n,j)=>[n.name,...t.rows.map((r,k)=>tag(!r.valid[j]?'错误复用':r.nodes[j].hit?'正确复用':'重新计算',!r.valid[j]?'orange':r.nodes[j].hit?'green':'blue')+'<small>'+short(r.nodes[j].key)+' · '+(k===1?'整份读取':ms(r.nodes[j].ms))+'</small>')])),'','zoom')
}
function metrics(){
 show('指标说明',`<p>每组均有 6 个节点。先按原配置运行一次，再按新请求重新执行全部步骤，作为对照。文件缓存仅按文件 SHA-256 读取整套旧结果。依赖感知策略逐节点匹配。</p>${info([
 ['节点复用率','跳过计算的节点数 ÷ 6，含错误复用。'],
 ['有效命中率','正确复用的节点数 ÷ 6。每个节点输出一份资源。'],
 ['复用准确率','正确复用数 ÷ 总复用数。没有复用时记为 —。'],
 ['错误复用率','不兼容复用数 ÷ 总复用数。'],
 ['一致性','每个节点同时核对依赖键和输出摘要。配置不同但数值碰巧相同也按不兼容处理。'],
 ['计算耗时','本次新计算节点耗时之和，含校验。局部重建时即新增计算时间。'],
 ['计算减少率','1 − 本策略计算耗时 ÷ 全部步骤的计算耗时。结果可为负。'],
 ['流程用时','从已登记文件进入调度到内存中结果就绪的总时间，不含导入、持久化、页面绘制和离线对照。']
 ])}<p>计时低于显示精度时以 &lt;0.01 ms 表示。多轮模式以各策略耗时中位数计算减少率。任一轮不兼容则该节点不通过。导出 JSON 保留每轮结果。存在误用时，省下的计算无效。该实验不测语义准确率。</p>`)
}

function render(){
 header()
 app.dataset.page=page
 app.innerHTML=({home,science,receive:reception,library,bench,history,factory:factoryIntegration,hub,supply:screen})[page]()+`<footer><span>${ico('db',15)}课题五 · 张量资源处理与可追溯供给　/　${persistent?'本地存储':'仅本次会话'} </span><span>本地演示　${btn('about','模型与数据说明','gateBtn')}</span></footer>`
 if(page==='hub')openHub({run,src,cache,tasks,upload,go,ready:current()})
 else if(page==='supply')mount(run,outputs,current());else paint()
 if(page==='science'&&$('#latency5')&&current())$('#latency5').innerHTML=timings(run)
}
async function check(){
 const p=await plan(src,c)
 for(const s of p)s.hit=!full&&compatible(cache.get(s.key),s)&&s.parents.every(j=>p[j].hit)
 preview=p
}
function restore(r){
 src=sources.get(r.src);c={...r.c};run=r;full=r.full;tab=0;err=r.failed||''
 outputs=r.steps.map(s=>cache.get(s.key)?.output)
 query=defaultQuery()
}
function defaultQuery(){
 if(image()||!outputs[2])return ''
 if(scientific())return scientific().query
 if(src.sample===0)return '温度'
 const t=outputs[2].data[0]||''
 return t.match(/^[a-z0-9]+/i)?.[0]||Array.from(t).slice(0,2).join('')
}
async function start(demo=false,input=0){
 const known=sources.get(src.hash)
 if(known?.receipts)src={...src,receipts:known.receipts}
 err='';tab=image()&&src.sample===0&&c.grid===4?9:0
 const t=performance.now()
 try{
  const prior=tasks.find(r=>r.src===src.hash&&!r.failed)
  const policy=await api('settings')
  const phase={input,policy:performance.now()-t}
  const res=await execute(src,c,cache,io,{full:full||!policy.reuse,prior,adaptive,profile,threshold:policy.threshold,convert:true})
  res.run.adaptive=adaptive
  res.run.policy=policy.version
  res.run.forcedByPolicy=!policy.reuse
  res.run.full=full
  const reg=performance.now()
  await api('register',{run:res.run})
  phase.register=performance.now()-reg
  run=res.run;run.demo=demo;outputs=res.outputs
  if(prior)run.previous={ms:prior.ms,hits:prior.hits,id:prior.id,config:describe(prior.mode,prior.c)}
  query=defaultQuery()
  const fresh=!sources.has(src.hash)
  sources.set(src.hash,src);tasks.unshift(run)
  const changed=run.steps.filter(s=>!s.hit).map(s=>res.pending.get(s.key))
  phase.writes=changed.length
  const saveStart=performance.now()
  await persist({sources:fresh?[src]:[],tasks:[run],nodes:changed})
  phase.save=performance.now()-saveStart
  run.phase=phase
 }catch(e){
  err=(e.stage?e.stage+' · ':'')+e.message
  run={id:uid(),started:Date.now(),name:src.name,src:src.hash,c:{...c},mode:src.mode,full,steps:[],failed:err,work:performance.now()-t,ms:performance.now()-t}
  sources.set(src.hash,src);tasks.unshift(run)
  await persist({sources:[src],tasks:[run]})
 }
 await check()
}
async function operate(message,fn){
 if(busy)return
 busy=true
 const banner=document.createElement('div');banner.className='processing';banner.role='status';banner.innerHTML='<div><i></i>'+message+'</div>'
 document.body.append(banner)
 try{
  await new Promise(resolve=>requestAnimationFrame(()=>setTimeout(resolve,0)))
  await fn()
 }catch(e){
  show('未能完成操作','<p>'+escape(e.message)+'</p>',btn('close','知道了','secondary'))
 }finally{busy=false;banner.remove()}
}
function go(name){
 page=name;window.history.replaceState(null,'',name==='science'?'#science-'+(scientific()?.id||'ocean'):'#'+name);render();window.scrollTo({top:0})
}
function perform(fn=()=>{},destination=page==='science'?'science':'home'){
 const begin=performance.now()
 return operate('正在检查可复用结果并调用工具…',async()=>{
  const prep=performance.now()
  await fn();await start(false,performance.now()-prep);go(destination==='science'&&!scientific()?'home':destination)
  if(!err&&run.phase){
   const item=run
   await new Promise(resolve=>requestAnimationFrame(resolve))
   item.phase.total=performance.now()-begin
   const slot=$('#latency5');if(slot)slot.innerHTML=timings(item)
   void persist({tasks:[item]})
  }
  if(!err)notify(result(run)+' · '+run.hits+' / '+run.steps.length+' 节点复用')
 })
}
function upload(file){
 if(!file)return
 return perform(async()=>{
  const s=await source(file)
  if(src.mode!==s.mode)c=defaults(s.mode)
  src=s;full=false
 })
}
async function removeSource(k){
 const drop=[...cache.values()].filter(a=>a.source===k).map(a=>a.key)
 const deletedTasks=tasks.filter(r=>r.src===k).map(r=>r.id),deletedTests=reports.filter(r=>r.src===k).map(r=>r.id)
 for(const key of drop)cache.delete(key)
 sources.delete(k)
 for(const arr of [tasks,reports])for(let i=arr.length-1;i>=0;i--)if(arr[i].src===k)arr.splice(i,1)
 await persist({deleteSource:k,drop,deleteTasks:deletedTasks,deleteExperiments:deletedTests})
 report=reports[0]
 if(src.hash===k){
  if(tasks.length)restore(tasks[0])
  else{src=await sample('text',0);c=defaults('text');full=false;run=null;err='';outputs=null}
  await check()
 }
 render()
}
async function action(a){
 if(a==='timelog')return json('trace-'+run.id,run)
 const [id,v]=a.split(':'),i=+v
 if(id==='receive'){
  const target=sources.get(v||src.hash),s=scienceCases.find(x=>x.id===target?.scienceCase)
  if(!target)throw Error('来源文件不存在，请重新载入')
  const previous=receiptOf(target)
  const fields=[['domain','科学领域',s?.domain||''],['project','来源课题或数据集',s?'上游科学数据场景演示':''],['provider','数据提供方',s?'教学合成示例':''],['version','来源版本',s?'demo-1':''],['quality_ref','上游审核依据',s?'合成记录，用于模拟已审核数据接收':''],['scope','允许的使用范围',s?'本地教学与系统演示':''],['upstream_resource_ref','上游资源编号（可选）',previous?.upstream_resource_ref||target.upstream_resource_ref||'']]
  return show('优质数据接收登记','<p>'+escape(target.name)+' · '+short(target.hash)+'</p><p>填写上游提供的来源和审核依据。此处登记声明，不执行领域专业质检。</p><input type="hidden" id="receiveHash" value="'+target.hash+'">'+fields.map(([k,label,value])=>'<label class="group">'+label+'<input id="rc-'+k+'" maxlength="500" value="'+escape(previous?.[k]||value)+'"></label>').join('')+
   '<label><input type="checkbox" id="receiveConfirm"> 已核对上游审核说明、来源版本和使用范围。合成示例仅登记为演示。</label>',btn('receiveSave','确认接收并登记','primary'))
 }
 if(id==='receiveSave'){
  for(const el of [...modal.querySelectorAll('[id^="rc-"]:not(#rc-upstream_resource_ref)'),$('#receiveConfirm')]){
   el.required=true
   if(!el.reportValidity())return
  }
  $('#rc-upstream_resource_ref').setCustomValidity('')
  if($('#rc-upstream_resource_ref').value.length>256){$('#rc-upstream_resource_ref').setCustomValidity('上游资源编号不能超过 256 字符');$('#rc-upstream_resource_ref').reportValidity();return}
  const target=sources.get($('#receiveHash').value)
  const fields=Object.fromEntries(['domain','project','provider','version','quality_ref','scope'].map(k=>[k,$('#rc-'+k).value]))
  const receipt=receive(target,fields,$('#receiveConfirm').checked)
  const updated={...target,receipts:[...(target.receipts||[]),receipt]}
  return operate('正在保存接收凭据…',async()=>{
  await save({sources:[updated]})
  sources.set(target.hash,updated)
  if(src.hash===target.hash)src=updated
  modal.close();render();return notify('来源与上游审核依据已登记')
  })
 }
 if(id==='receiptInfo'){
  const receipt=[...sources.values()].flatMap(s=>s.receipts||[]).find(r=>r.id===v)
  return show('接收凭据','<pre>'+escape(JSON.stringify(receipt,null,2))+'</pre>')
 }
 if(id==='supplyPreview'){
  if(current()&&image()){
   const step=run.steps[4]||run.steps[3]
   return show('图像张量取用','<p>当前图像可按节点下载张量，并在资源详情中核对形状、来源和依赖。供给清单的片段核对流程当前适用于文本资源。</p>',btn('resource:'+step.key,'查看张量与来源','secondary')+btn('export:'+step.key,'下载 NPY 张量','primary'))
  }
  if(!current()||!outputs[5])return show('准备可检索资源','<p>请先准备文本特征与索引，再按关键词取用片段。</p>',btn(c.end<6?'extend':'run','准备资源','primary'))
  if(!receiptOf(src))return show('先完成来源登记','<p>检索预览已准备。生成供给清单前，需要登记本份数据的提供方、版本、上游审核依据和使用范围。</p>',btn('receive','登记来源','primary'))
  query=($('#query')?.value||query).trim()
  const hits=search(outputs[5],outputs[4],query)
  if(!hits.length)throw Error('本次没有匹配片段，请修改关键词后重新检索')
  supplyDraft={source:src.hash,run:run.id,receipt:receiptOf(src).id,query,hits}
  return show('核对本次供给片段','<p>当前文件内检索 · '+escape(query)+' · '+hits.length+' 个片段</p>'+table(['索引块号','相似度','返回内容'],hits.map(h=>[h.row+1,h.score.toFixed(4),escape(h.source)]))+
   '<p>相似度用于排序，需核对片段是否满足任务。块号对应本次索引，不代表原始文件行号。</p><label><input type="checkbox" id="supplyConfirm"> 已核对本次返回片段适合任务，且使用范围允许本次供给</label>',btn('supplyExport','生成记录并下载供给包','primary'))
 }
 if(id==='supplyExport'){
  $('#supplyConfirm').required=true
  if(!$('#supplyConfirm').reportValidity())return
  if(!current()||supplyDraft?.source!==src.hash||supplyDraft.run!==run.id||supplyDraft.receipt!==receiptOf(src)?.id)throw Error('来源或配置已改变，请重新核对检索结果')
  const delivery=makeDelivery({source:src,receipt:receiptOf(src),run,index:cache.get(run.steps[5]?.key),feature:cache.get(run.steps[4]?.key),query:supplyDraft.query,hits:supplyDraft.hits,reviewed:$('#supplyConfirm').checked})
  const updated={...run,deliveries:[...(run.deliveries||[]),delivery]}
  return operate('正在保存供给清单…',async()=>{
  await save({tasks:[updated]})
  tasks[tasks.findIndex(t=>t.id===run.id)]=updated;run=updated
  supplyDraft=null;modal.close();render()
  json(delivery.id,delivery);return notify('供给清单已生成，可在运行记录中追溯')
  })
 }
 if(id==='factoryExport'){
  const d=deliveries().find(x=>x.id===v),owner=tasks.find(t=>t.id===d?.execution?.run_id)
  if(!d||!owner)throw Error('找不到对应的供给或运行记录')
  const feature=cache.get(d.representation.feature_key)
  const tokenNode=owner.mode==='text'?cache.get(owner.steps[3]?.key):null
  const pkg=makeFactoryPackage({delivery:d,run:owner,feature,tokenNode})
  json(d.id+'-tensorlab-factory-package',pkg)
  return notify('已导出 TensorLab 工厂交换包；计费状态与 Token 化单位仍为待确认/未测量。')
 }
 if(id==='factoryRequestExport'){
  const d=deliveries().find(x=>x.id===v),owner=tasks.find(t=>t.id===d?.execution?.run_id)
  if(!d||!owner)throw Error('找不到对应的供给或运行记录')
  const feature=cache.get(d.representation.feature_key),tokenNode=owner.mode==='text'?cache.get(owner.steps[3]?.key):null
  const pkg=makeFactoryPackage({delivery:d,run:owner,feature,tokenNode})
  json(d.id+'-tool-output-request-body',makeToolOutputRequest(pkg))
  return notify('已导出符合 /tool-runs/{run_no}/output 的 JSON 请求体；未发送请求。')
 }
 if(id==='factoryContractSample'){
  const demo={schema:FACTORY_INPUT_SCHEMA,run_no:'由 Token 工厂分配',task_no:'由 Token 工厂分配',params:{operation:'prepare_and_index',representation_contract:'tensorlab-representation-1'},
   datasets:[{dataset_id:'工厂资源 ID',version:'资源版本',sha256:'64 位 SHA-256',source_ref:'上游资源引用',files:[{file_name:'输入文件名',size_bytes:0,sha256:'文件摘要',download_ref:'短期下载引用'}]}],
   note:'字段示意，不可作为真实任务提交；凭据应由宿主安全通道传递，不进入 params。'}
  json('tensorlab-factory-input-contract-example',demo);return notify('已导出接口字段样例，示例值不代表真实平台数据。')
 }
 if(id==='deliveryInfo'||id==='deliveryExport'){
  const d=deliveries().find(x=>x.id===v)
  if(id==='deliveryExport')return json(d.id,d)
  return show('供给追溯','<p>以下为生成时的来源与索引快照。回传请求体只构造不发送，较大结果需按工厂说明改用 multipart。</p><pre>'+escape(JSON.stringify(d,null,2))+'</pre>',btn('deliveryExport:'+v,'导出供给清单','secondary')+btn('factoryExport:'+v,'导出 TensorLab 交换包','secondary')+btn('factoryRequestExport:'+v,'导出工厂 output 请求体','primary'))
 }
 if(id==='science'){
  const s=scienceCases.find(x=>x.id===v)
  if(!s)return
  window.history.replaceState(null,'','#science-'+s.id)
  return perform(async()=>{src=await sample('text',scienceIndex(s));c=scienceConfig();full=false},'science')
 }
 if(id==='scienceData'){
  const s=scientific()
  if(s)show(s.title+' · 合成输入记录',`<p>领域与字段参考 Vector 演示，数值为本地构造。来源文件 ${escape(src.name)}。</p><pre>${escape(scienceText(s))}</pre>`,btn('scienceDownload','下载示例 JSON','primary'))
  return
 }
 if(id==='scienceDownload'){
  const s=scientific()
  if(s)json('TensorLab-'+s.id+'-synthetic',{source:'合成演示',domain:s.domain,version:'science-demo-1',records:s.rows})
  return
 }
 if(id==='scienceOutput')return perform(()=>{c={...c,end:c.end===4?6:4};full=false})
 if(id==='close')return modal.close()
 if(id==='guide'||id==='about')return guide()
 if(id==='screen')return (document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen()).catch(()=>notify('当前窗口不支持全屏，请使用浏览器全屏模式。'))
 if(id==='scienceSettings')return show('示例参数',pick('分块长度','size',[48,96,192,384,768].map(n=>[n,n+' 字']))+pick('切分策略','split',[['fixed','等长'],['paragraph','按段落']])+pick('特征模型','feature',[1,2,3].map(n=>[n,model('text',n)]),c.end===4),btn('scienceApply','应用并运行','primary'))
 if(id==='scienceApply'){modal.close();return perform()}
 if(id==='nav'){
  modal.close()
  if(v==='science'&&!scientific()){
   const previous=tasks.find(t=>sources.get(t.src)?.scienceCase)
   if(previous){restore(previous);await check()}
   else return action('science:ocean')
  }
  if(v==='home'&&scientific()){
   const previous=tasks.find(t=>!sources.get(t.src)?.scienceCase)
   if(previous){restore(previous);await check()}
   else return perform(async()=>{src=await sample('image',0);c=defaults('image');full=false},'home')
  }
  go(v);return
 }
 if(id==='mode')return src.mode===v?null:perform(async()=>{src=await sample(v,0);c=defaults(v);full=false})
 if(id==='sample')return perform(async()=>{src=await sample(src.mode,i)})
 if(id==='reset')return perform(()=>{c=defaults(src.mode);full=false})
 if(id==='run')return perform()
 if(id==='quick')return perform(async()=>{
  full=false
  if(v==='model'&&c.end<5)c.end=6
  if(!current())await start()
  if(err)throw Error(err)
  c=change(src.mode,c,v)
 })
 if(id==='upload'){$('#upload').value='';$('#upload').click();return}
 if(id==='paste')return show('粘贴文本','<textarea rows="9" id="pasted" aria-label="输入文本" placeholder="粘贴论文摘要、实验说明或其他文本…"></textarea>',btn('close','取消','secondary')+btn('accept','导入并运行','primary'))
 if(id==='accept'){
  const text=$('#pasted').value
  if(!text.trim()){$('#pasted').setCustomValidity('请输入有效的文本内容');$('#pasted').reportValidity();return}
  modal.close();return upload(new File([text],'粘贴文本-'+uid().slice(0,4)+'.txt',{type:'text/plain'}))
 }
 if(id==='src')return show('源文件',info([['文件名',escape(src.name)],['数据来源',src.sample==null?'本地导入':'内置合成样例'],['类型',escape(src.type.toUpperCase())],['大小',size(src.file.size)],['SHA-256','<code>'+src.hash+'</code>'],['存储位置','当前浏览器的本地数据库']]),btn('downloadSrc','下载原文件','primary'))
 if(id==='downloadSrc')return download(src.name,src.file)
 if(id==='dag')return dag()
 if(id==='node')return nodeInfo(i)
 if(id==='resource')return nodeInfo(0,v)
 if(id==='meta'){
  const {output,...a}=cache.get(v),{data,...fields}=output
  return json(short(v)+'-meta',{...a,...fields})
 }
 if(id==='export'){
  const o=cache.get(v).output
  return o.shape?download(short(v)+'.npy',npy(o)):json(short(v),o)
 }
 if(id==='block'){
  modal.close();tab=i;const y=window.scrollY;render();window.scrollTo(0,y);return
 }
 if(id==='blockSelect'){
  const n=image()?outputs[2].shape[0]:outputs[2].data.length
  return show('选择分块',`<label>编号 1 至 ${n}<input id="selectBlock" type="number" min="1" max="${n}" value="${tab+1}" required></label>`,btn('gotoBlock','定位','primary'))
 }
 if(id==='gotoBlock'){if($('#selectBlock').reportValidity())return action('block:'+ (+$('#selectBlock').value-1));return}
 if(id==='extend')return perform(()=>{c={...c,end:6};full=false})
 if(id==='search'){query=$('#query').value.trim();matches();return}
 if(id==='trace')return trace(v?tasks.find(t=>t.id===v):run)
 if(id==='json')return json('task-'+v,tasks.find(t=>t.id===v))
 if(id==='alllogs')return json('tensor-runs',tasks)
 if(id==='rerun'||id==='use'){
  modal.close()
  return perform(()=>{
   const r=tasks.find(r=>id==='use'?r.src===v:r.id===v)
   restore(r);if(id==='use')full=false
  },sources.get(id==='use'?v:tasks.find(t=>t.id===v)?.src)?.scienceCase?'science':'home')
 }
 if(id==='quality')return quality()
 if(id==='feedback')return feedback()
 if(id==='submitFeedback'){
  const bad=$('#verdict').value,note=$('#comment').value.trim()
  const keys=bad==='ok'?[]:[...invalidate(cache,run.steps[+bad].key)]
  run.feedback=(bad==='ok'?'确认可用':run.steps[+bad].name+'异常')+(note?' · '+note:'')
  await api('feedback',{runId:run.id,keys,note:run.feedback})
  const affected=tasks.filter(r=>r.steps.some(s=>keys.includes(s.key)))
  for(const r of affected)r.quarantined=true
  modal.close()
  await persist({drop:keys,tasks:[...affected,run]});await check();render()
  notify(keys.length?'已隔离 '+keys.length+' 个结果，运行可重建':'已登记审核反馈');return
 }
 if(id==='delete')return show('移除该来源',`<p>将从当前浏览器移除「${escape(sources.get(v).name)}」及其全部运行结果、任务与实验记录。无法撤销。</p>`,btn('close','取消','secondary')+btn('confirmDelete:'+v,'确认移除','primary'))
 if(id==='confirmDelete'){modal.close();return removeSource(v)}
 if(id==='more'){limit+=36;$('#catalog').innerHTML=catalog();return}
 if(id==='metrics')return metrics()
 if(id==='protocol')return show('课题五 · 演示验证范围',`<p>当前对照覆盖方案第 3.5、4.3 和 4.4 节的三类变化与五种策略。默认样例是合成数据，也可以换成自己的文件。点「逐节点核验」检查错误复用发生的位置。</p><p>第 4.2 节的三个公开数据集列为验证计划。图文实验室另提供 FUNSD 测试集回放及可选 OCR。单个文件的运行记录不能作为公开数据集跑分。</p>`,btn('metrics','查看指标说明','primary'))
 if(id==='benchmark')return operate('正在独立运行五组对照…',async()=>{
  const tests=[]
  for(const scene of Object.keys(scenes)){
   const trials=[]
   for(let k=0;k<rounds;k++){
    $('.processing>div').innerHTML='<i></i>'+scenes[scene]+' · 第 '+(k+1)+' / '+rounds+' 轮'
    await new Promise(resolve=>requestAnimationFrame(()=>setTimeout(resolve,0)))
    trials.push(await compare(src,c,scene,io))
   }
   tests.push(summarize(trials))
  }
  report={rounds,src:src.hash,name:src.name,sample:src.sample!=null,mode:src.mode,tests,id:uid(),time:Date.now(),strategies}
  reports.unshift(report);await persist({experiments:[report]});render();notify('已完成五组对照与逐节点核验')
 })
 if(id==='reportJson')return json('experiment-'+report.id,report)
 if(id==='diff')return diff(i)
}
document.addEventListener('click',e=>{
 const b=e.target.closest('[data-action]')
 if(b){e.preventDefault();if(!busy)action(b.dataset.action).catch(e=>show('操作失败','<p>'+escape(e.message)+'</p>'))}
})
document.addEventListener('submit',e=>{if(e.target.id==='queryForm'){e.preventDefault();action('search')}})
document.addEventListener('input',e=>{
 if(e.target.id==='filter'){needle=e.target.value;limit=36;$('#catalog').innerHTML=catalog()}
 if(e.target.id==='pasted')e.target.setCustomValidity('')
})
document.addEventListener('change',async e=>{
 const t=e.target,k=t.dataset.config
 if(t.id==='adaptive'){adaptive=t.checked;return}
 if(k||t.id==='force'){
  if(k)c={...c,[k]:typeof c[k]==='number'?+t.value:t.value}
  else full=t.checked
  err='';await check();render()
 }else if(t.id==='upload')upload(t.files[0])
 else if(t.id==='rounds')rounds=+t.value
 else if(t.id==='report'){report=reports.find(r=>r.id===t.value);render()}
 else if(t.id==='kind'||t.id==='sort'){if(t.id==='kind')filter=t.value;else sort=t.value;limit=36;render()}
 else if(t.id==='verdict')$('#feedbackNote').textContent=t.value==='ok'?'反馈将保存在这条任务记录中。':'确认后将移除该节点与所有下游版本的结果。历史记录会保留，原文件不变。'
})
document.addEventListener('dragover',e=>{e.preventDefault();if(!modal.open)document.body.classList.add('drag')})
document.addEventListener('dragleave',e=>{if(!e.relatedTarget)document.body.classList.remove('drag')})
document.addEventListener('drop',e=>{e.preventDefault();document.body.classList.remove('drag');if(!modal.open)upload(e.dataTransfer.files[0])})
document.addEventListener('fullscreenchange',header)
window.addEventListener('hashchange',()=>{
 const s=scienceCases.find(x=>location.hash==='#science-'+x.id)
 if(s&&src&&!busy&&(scientific()!==s||page!=='science')){
  action('science:'+s.id).catch(e=>show('操作失败','<p>'+escape(e.message)+'</p>'))
 }else if(src&&!busy&&['receive','science','home','library','bench','history','factory','hub','supply'].includes(location.hash.slice(1))){
  action('nav:'+location.hash.slice(1)).catch(e=>show('操作失败','<p>'+escape(e.message)+'</p>'))
 }
})
async function init(){
 try{
  const [s,a,r,b]=await openDB()
  s.forEach(x=>sources.set(x.hash,x));a.forEach(x=>cache.set(x.key,x))
  tasks.push(...r.sort((x,y)=>y.started-x.started));reports.push(...b.sort((x,y)=>y.time-x.time))
  const hitCounts=new Map()
  for(const task of tasks)for(const step of task.steps)if(step.hit)hitCounts.set(step.key,(hitCounts.get(step.key)||0)+1)
  for(const node of cache.values())node.hits=hitCounts.get(node.key)||0
  report=reports[0]
 }catch{persistent=false}
 const selected=(page==='science'||page==='receive'&&!tasks.length)?(scienceCases.find(s=>location.hash==='#science-'+s.id)||scienceCases[0]):null
 if(selected){
  src=await sample('text',scienceIndex(selected));c=scienceConfig();full=false
  await start()
 }
 else if(tasks.some(r=>page!=='home'||!sources.get(r.src)?.scienceCase)){restore(tasks.find(r=>page!=='home'||!sources.get(r.src)?.scienceCase));await check()}
 else{
  src=await sample('image',0);c=defaults(src.mode)
  await start(true)
  if(!err){c={...c,feature:64};await start(true)}
 }
 render()
}
app.innerHTML='<div class="preparing"><img src="./logo.svg" width="46" alt="">正在加载工具…</div>'
init().catch(e=>{app.innerHTML='<div class="preparing">初始化失败 · '+escape(e.message)+'<a href="./">刷新重试</a></div>'})

