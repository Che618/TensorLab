import {modes} from './estimator.mjs'
import {names,classes,samples,contracts,versions,initConfig,source,schema,qualityName,num,pct,money,round,pixels,plan,run,feedback,initial,storeVersion} from './engine.mjs'
import {ico,cubes} from './icons.mjs'
const $=sel=>document.querySelector(sel), all=sel=>Array.from(document.querySelectorAll(sel))
const app=$('#app'),modal=$('#modal'),key='tensorlab-supply-v5'
const esc=x=>String(x??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]))
const btn=(act,label,cl='link',extra='')=>'<button type="button" data-act="'+act+'" class="'+cl+'" '+extra+'>'+label+'</button>'
const iconBtn=(act,icon,label,extra='')=>btn(act,ico(icon,19),'iconBtn','aria-label="'+label+'" title="'+label+'" '+extra)
const h=(icon,title)=>'<h2>'+ico(icon,21)+title+'</h2>'
const badge=(str,cl='neutral')=>'<span class="badge '+cl+'">'+str+'</span>'
const info=(title,body)=>'<div class="pair"><span>'+title+'</span><div>'+body+'</div></div>'
const idAttr=id=>'data-id="'+id+'"'
const fmtTime=r=>r.seed?'初始示例':new Date(r.time).toLocaleString('zh-CN',{hour12:false})
const byId=id=>db.logs.find(x=>x.id===id)
let db,persistent=true
try{db=JSON.parse(localStorage.getItem(key))}catch{}
if(!db||db.version!==storeVersion||!db.last)db=initial()
function persist(){try{localStorage.setItem(key,JSON.stringify(db));persistent=true}catch{persistent=false}}
function session(mode){
 const saved=byId(db.last[mode])
 const config={...initConfig(mode),...saved?.c}
 // Older cache hits never needed a budget. Keep their original output visible.
 if(saved&&!saved.p.allocation&&['hit','convert'].includes(saved.p.choice)){
  saved.p.allocation={source:'reuse',requested:0,granted:0,cap:config.budget}
 }
 return {config,result:saved?.p.allocation?saved:null}
}
let sessions={image:session('image'),text:session('text')},mode=db.mode,page='home',filter='all',kind='artifacts',overlay=true,selected=-1,active=false,progress=0,noticeTimer,dialogRun=null
const curr=()=>sessions[mode],cfg=()=>curr().config,res=()=>curr().result
const resultPlan=()=>res()?.p||plan(cfg(),db)
function notice(msg){clearTimeout(noticeTimer);$('#toast').textContent=msg;$('#toast').classList.add('visible');noticeTimer=setTimeout(()=>$('#toast').classList.remove('visible'),2700)}
function header(){
 $('#top').innerHTML='<div class="wrap navWrap">'+'<a href="./" class="brand"><img src="./logo.svg" alt="">TensorLab</a>'+'<nav aria-label="主导航">'+[['home','grid','应用案例'],['assets','db','资源目录'],['history','history','运行记录']].map(([a,i,t])=>btn(a,ico(i,17)+t,'navBtn '+(page===a?'on':''),page===a?'aria-current="page"':'')).join('')+'</nav><div class="headTools"><a href="./tools.html">图文处理</a>'+btn('guide',ico('book',18)+'演示指南','plain')+'<i class="sep"></i>'+iconBtn('fullscreen',document.fullscreenElement?'shrink':'expand',document.fullscreenElement?'退出全屏':'全屏演示')+'</div></div>'
}
function pageTitle(title,actions){
 return '<div class="pageTitle"><div class="titleLeft"><h1>'+title+'</h1>'+btn('method',ico('flask',15)+'模拟数据','simtag','title="查看模拟口径"')+'</div><div class="actions">'+btn('reset',ico('reset',16)+'重置演示','plain')+actions+'</div></div>'
}
function select(key,list,value,icon,label){
 return '<label class="group"><span>'+label+'</span><span class="selectWrap">'+ico(icon,17)+'<select data-field="'+key+'" aria-label="'+label+'">'+list.map((v,i)=>'<option value="'+i+'" '+(value===i?'selected':'')+'>'+v+'</option>').join('')+'</select>'+ico('chevron',16)+'</span></label>'
}
const scene=i=>'background-image:url(./scenes.png);background-position:center '+i*50+'%;background-size:100% 300%'
function budgetBlock(){
 const c=cfg(),p=resultPlan(),a=p.allocation
 const value=a.requested==null?'暂停估算':num(a.requested)+' Token'
 const state=a.source==='reuse'?'复用免生成':a.source==='unknown'?'版本待核验':a.source==='fallback'?'已回退规则':a.invalid?'预算过低':p.blocked?'超出上限':'上限 '+num(c.budget)
 return '<div class="group budget"><div class="budgetLabel"><label for="policy">Token 预算</label><div class="policy">'+ico('chip',15)+'<select id="policy" aria-label="预算方式">'+Object.entries(modes).map(([k,t])=>'<option value="'+k+'" '+(c.policy===k?'selected':'')+'>'+t+'</option>').join('')+'</select>'+ico('chevron',14)+'</div></div>'+
 btn('budgetDetail','<b>'+value+'</b><span>'+state+'</span>'+ico('tune',16),'proposal'+(p.blocked?' warn':''),'title="查看预算依据与上限" aria-label="预算详情与设置，'+value+'，'+state+'"')+'</div>'
}
function budgetTrace(c,p,r=null){
 const a=p.allocation
 if(!a)return info('原规则预算','上限 '+num(c.budget)+' Token，按历史规则估算。')
 if(a.source==='unknown')return '<p class="note">版本凭据缺失，未启动估算，也未申请生成额度。</p>'
 if(a.source==='reuse')return '<p class="note">已找到'+(p.choice==='convert'?'可转换的':'匹配的')+'张量，跳过预算估计和生成。无需申请生成额度，本路径只计读取、校验和可能的转换成本。</p>'
 const m=a.model
 const label={...modes,fallback:'回退到规则基线'}[a.source]
 const invalid=a.invalid?'预算必须高于输入和提示合计的 '+num(a.input+a.prompt)+' Token。':a.requested>a.cap?'申请超出上限 '+num(a.requested-a.cap)+' Token，生成前拦截。':''
 const feature=c.mode==='image'?'图像边缘密度 '+m?.feature+'%':'文本长度 '+m?.feature+' 个字符'
 return '<div class="budgetSummary"><div><span>'+label+'</span><b>'+num(a.requested)+'</b></div><div><span>可用上限</span><b>'+num(a.cap)+'</b></div><div><span>'+(r?'获批额度':'可批额度')+'</span><b>'+num(a.granted)+'</b></div></div>'+
 (invalid?'<p class="alertText">'+invalid+'</p>':'')+
 (m?'<p>本地 KNN 预算模型选取同类任务中最相近的 5 条模拟样本，按输出长度的第 80 百分位估算。'+feature+'，契约为「'+schema(c).name+'」，处理版本为「'+versions[c.v]+'」。</p>'+
 info('相似样本',m.neighbors.map(n=>n.y).sort((x,y)=>x-y).join('、')+' Token')+
 info('输出建议','取第 4 个值，共 <b>'+num(m.output)+' Token</b>。')+
 info('建议总量','输入 '+num(a.input)+' + 提示 '+num(a.prompt)+' + 输出 '+num(m.output)+'，按 16 向上取整至 <b>'+num(a.requested)+' Token</b>。')+
 info('规则基线',num(a.rule)+' Token，仅作对照。'):
 a.source==='manual'?'<p>手动指定的是单次总预算，包含输入和提示。可用上限独立生效。</p>':'<p>'+(a.source==='fallback'?'相似样本不足或输入超出覆盖范围，已回退到规则基线。':'')+'输入 '+a.input+' + 提示 '+a.prompt+' + 规则输出 '+(c.mode==='image'?4*schema(c).cols.length*8:source(c).lines.length*schema(c).cols.length*12)+'，按 32 向上取整。</p>')+
 (r&&a.granted?info('预算核对',r.status==='exhausted'?'已耗尽 '+num(r.usage.tokens)+' Token，未生成完整张量。':'本次模拟消耗 '+num(r.usage.tokens)+' Token，剩余 '+num(a.granted-r.usage.tokens)+' Token 未计费。'):'')
}
function budgetDialog(){
 const c=cfg(),p=resultPlan(),a=p.allocation
 const reuse=a.source==='reuse'
 const test=reuse?btn('tryModel','试算直接执行','secondary'):''
 show('Token 预算与依据',budgetTrace(c,p,res())+
 (reuse?'<p>点击「试算直接执行」可查看从头生成时的模型建议。试算不会登记新产物。</p>':'')+
 '<div class="budgetInputs">'+(c.policy==='manual'?'<label>手动总预算<input type="number" min="1" max="4096" step="1" value="'+c.manual+'" id="manualTokens"></label>':'')+
 '<label>可用上限（0–4,096）<input id="budget" aria-label="可用上限" required type="number" min="0" max="4096" step="1" value="'+c.budget+'"></label></div><p id="capHint" class="hint" role="status"></p>'+
 '<p class="hint">预算单位为 Token。上限模拟平台可用额度，模型无法提高上限。估计器使用模拟样本，未调用大模型。ETT 拟接入。</p>',
 test+btn('close','取消','secondary')+btn('applyBudget','应用设置','primary'))
}
function readLimits(){
 const el=$('#budget'),m=$('#manualTokens')
 if(!el.checkValidity()||m&&(!m.value||!m.checkValidity()))return null
 return {budget:+el.value,...(m?{manual:+m.value}:{})}
}
function adjustBudget(test){
 const limits=readLimits()
 if(!limits){$('#capHint').textContent='请输入允许范围内的整数。手动总预算至少为 1。';return}
 modal.close()
 if(test)change({...limits,direct:true,policy:'model'})
 else if(limits.budget!==cfg().budget||limits.manual&&limits.manual!==cfg().manual)change(limits)
}

function config(){
 const c=cfg(),s=source(c)
 return '<div class="panel config"><div class="bar">'+h('tune','任务配置')+btn('gate',ico('shield',15)+'门槛 '+c.threshold+'%','gateBtn','title="设置质量门槛"')+'</div><div class="settings"><div class="tabs">'+['image','text'].map(m=>btn(m,ico(m,17)+(m==='image'?'图像检测':'文本抽取'),mode===m?'on':'','aria-pressed="'+(mode===m)+'" title="'+names[m]+'"')).join('')+'</div>'+
 '<div class="group"><div class="sampleLabel">输入样本<span>'+s.name+'</span></div><div class="samples">'+samples[mode].map((v,i)=>btn('sample',(mode==='text'?ico('text',17)+'<span>'+v.name+'</span>':'')+(c.s===i?'<i>'+ico('check',12)+'</i>':''),'sample '+mode+(c.s===i?' on':''),'title="'+v.name+' · '+v.id+'" aria-label="'+v.name+'" aria-pressed="'+(c.s===i)+'" data-val="'+i+'" style="'+(mode==='image'?scene(i):'')+'"')).join('')+'</div></div>'+
 select('k',contracts[mode].map(v=>v.name),c.k,'box','输出契约')+
 select('v',versions,c.v,'layers','处理版本')+
 budgetBlock()+
 '<div class="strategy"><span>执行策略</span><div>'+[false,true].map(d=>btn('strategy','<i></i>'+(d?'直接执行':'优先复用'),d===c.direct?'on':'','role="radio" aria-checked="'+(d===c.direct)+'" data-val="'+Number(d)+'"')).join('')+'</div></div>'+
 '<div class="runBox">'+btn('run',active?'<i class="spinner"></i>处理中…':ico('play',16)+'运行供给','primary run','id="run" '+(active?'disabled':''))+btn('method','模拟数据<span>·</span>ETT 拟接入'+ico('info',14),'baseline')+'</div></div></div>'
}
const tint=id=>['#395ed8','#1766f6','#008d76','#e67410','#7e43d7','#d65b1c'][id||0]
const formatVal=(n,c,i)=>n===null?'缺失':c.mode==='image'?(i===4?n.toFixed(2):c.k===1&&i<=3?n.toFixed(4):String(n)):String(round(n,2))
function graphic(c,rows,show=true,big=false){
 const s=source(c)
 if(c.mode==='image'){
  return '<div class="photo scene'+c.s+'" style="'+scene(s.index)+'" role="group" aria-label="'+s.name+'，模拟图像">'+(!show||!rows?'':rows.map((row,i)=>{
   const [x1,y1,x2,y2]=pixels(c,row),label=c.k===2?'框 '+(i+1):classes[row[5]]+' '+row[4].toFixed(2)
   return btn('selectRow','<span>'+label+'</span>','detection'+(selected===i?' focus':''),'data-row="'+i+'" aria-label="'+label+'，第 '+(i+1)+' 行" style="left:'+x1/10.24+'%;top:'+y1/5.12+'%;width:'+(x2-x1)/10.24+'%;height:'+(y2-y1)/5.12+'%;--tint:'+tint(row[5])+'"')
  }).join(''))+'</div>'
 }
 return '<div class="paper"><div class="paperTop">'+ico('text',22)+'<b>'+s.title+'</b><span>'+s.date+'</span></div><div class="paperLines">'+s.lines.map((line,i)=>{
  let text=line
  if(show&&rows){
   let col=0
   text=line.replace(/(温度 |湿度 |大?气压 )([\d.]+(?: °C|%| kPa))/g,(_,label,v)=>{let j=col++;return label+(j<rows[i].length&&rows[i][j]!=null?'<mark class="mark'+j+'">'+v+'</mark>':v)})
  }
  return btn('selectRow',text,'line'+(selected===i?' focus':''),'data-row="'+i+'" '+(!rows?'disabled':''))
 }).join('')+'</div></div>'
}
function matrix(c,rows,interactive=true){
 const sch=schema(c),img=c.mode==='image'
 const head=img?(c.k===2?['序号',...sch.cols]:['类别',...sch.cols.slice(0,4),'置信度']):['时间',...sch.cols.map((v,i)=>v+' ('+sch.units[i]+')')]
 return '<div class="matrixWrap"><table class="matrix '+(c.k===1&&img?'norm':'')+'"><thead><tr>'+head.map(v=>'<th>'+v+'</th>').join('')+'</tr></thead><tbody>'+(!rows?'':rows.map((row,i)=>{
  const first=img?(row.length===4?'#'+(i+1):'<i class="dot" style="background:'+tint(row[5])+'"></i>'+classes[row[5]]):source(c).times[i]
  return '<tr '+(interactive?'data-act="selectRow" data-row="'+i+'" tabindex="0" aria-label="第 '+(i+1)+' 行"':'')+' class="'+(interactive&&selected===i?'focus':'')+'"><td>'+first+'</td>'+row.slice(0,img?5:3).map((v,j)=>'<td class="'+(v===null?'missing':'')+'">'+formatVal(v,c,j)+'</td>').join('')+'</tr>'
 }).join(''))+'</tbody></table></div>'
}
function output(){
 const c=cfg(),r=res(),rows=r?.rows,s=source(c),img=mode==='image',sch=schema(c)
 const count=rows?.length,valid=!!count
 const guide=active?'供给流程执行中…':r?.status==='exhausted'?'生成预算已耗尽，未交付完整张量':r?.status==='budget'?'预算不足，未生成张量':r?.status==='unknown'?'版本凭据不完整，暂停供给':'运行供给后显示张量数值'
 return '<section class="panel result"><div class="bar">'+h(img?'scan':'text',img?'图像目标检测':'文本结构化抽取')+'<div class="resultTools">'+btn('overlay',(img?'显示标注':'字段高亮')+'<span class="switch '+(overlay&&valid?'on':'')+'"></span>','plain','role="switch" aria-checked="'+(overlay&&valid)+'" '+(!valid?'disabled':''))+'<i class="sep"></i>'+iconBtn('zoom','expand','放大样本')+'</div></div>'+
 '<div class="frame">'+graphic(c,rows,overlay)+'</div><div class="meta"><div>'+s.id+'<i>·</i>'+(img?'1024 × 512 px':s.lines.length+' 条观测')+'</div><span>'+(active?'运行中':r?.status==='quality'?'<b class="error">未通过 · 仅预览</b>':valid?(img?'检出 <b>'+count+'</b> 个目标':'提取 <b>'+rows.flat().filter(x=>x!=null).length+'</b> 个字段'):r?'未交付':'输入预览')+'</span></div>'+
 '<div class="tensorBar"><div><h3>输出张量</h3>'+badge('['+(count??'N')+', '+sch.cols.length+']','blue mono')+badge('float32','neutral mono')+'</div>'+btn('definition',ico('code',16)+'张量定义')+'</div>'+matrix(c,rows)+(!valid?'<div class="emptyResult">'+ico('box',26)+guide+'</div>':'')+'</section>'
}
const phrases={hit:'精确命中',convert:'转换复用',miss:'未命中',unknown:'证据不足',direct:'直接执行',budget:'预算不足',exhausted:'预算耗尽',quality:'门禁未通过'}
function status(r,p){
 const state=(r?.status!=='ok'&&r?.status)||p.blocked||p.choice
 const positive=['hit','convert'].includes(state)
 let title=({hit:'复用命中',miss:'按需生成',convert:'转换复用',budget:'预算不足',exhausted:'预算耗尽',unknown:'暂缓供给',direct:'直接执行',quality:'门禁未通过'})[state]
 const subtype={hit:'读取 '+p.parent+'，跳过生成',miss:'未命中可用张量，'+(r?'已生成 '+r.artifact:'需要重新生成'),convert:'基于 '+p.parent+' 转换，无需生成',budget:p.allocation?.invalid?'总预算不足以覆盖输入与提示':'申请 '+num(p.allocation?.requested??0)+' Token，超出上限',exhausted:'生成未完成，未交付张量',unknown:'缺少处理版本凭据',direct:'跳过复用，'+(r?'已生成 '+r.artifact:'重新生成张量'),quality:qualityName(cfg())+' '+pct(r?.check?.score)+'，低于 '+cfg().threshold+'%'}[state]
 return '<section class="panel decision '+(positive?'mint':['quality','budget','exhausted','unknown'].includes(state)?'warm':'sky')+'">'+cubes()+'<div class="decisionText"><div class="statusLine">'+ico(positive?'verified':['quality','budget','exhausted','unknown'].includes(state)?'alert':state==='convert'?'swap':'chip',25)+'<b>'+title+'</b>'+(!r?'<small>'+(active?'处理中':'待运行')+'</small>':'')+'</div><p>'+subtype+'</p>'+btn('reason','查看判定依据'+ico('info',15),'reason')+'</div></section>'
}
function compare(){
 const c=cfg(),r=res(),p=resultPlan(),base=p.base,alt=p.alt
 const pending=p.match==='unknown'
 const bar=(ratio,v,cl)=>'<div class="series '+cl+'"><div class="track"><i style="width:'+Math.max(0,100*ratio)+'%"></i></div><strong>'+v+'</strong></div>'
 function pair(label,a,b,format,quality=false){
  const ok=a!=null&&b!=null&&!pending
  const saving=ok&&a?1-b/a:0
  return '<div class="metric"><div class="metricTitle">'+label+(ok?(quality&&a!==b?badge('相差 '+pct(Math.abs(a-b)),'amber'):saving>0?badge(ico('trend',15)+'节省 '+pct(saving),'save'):badge(ico('equal',14)+(quality?'一致':'持平'),'neutral')):badge(pending?'凭据缺失':r?'未评估':'待评估'))+'</div>'+bar(ok?(quality?a:1):0,ok?format(a):'—','base')+bar(ok?(quality?b:b/a):0,ok?format(b):'—','alt')+'</div>'
 }
 const spend=r?'<div class="spend"><span>'+(r.status==='unknown'||r.status==='budget'?'未执行生成':c.direct?'本次直接执行':p.choice==='hit'?'本次读取':p.choice==='convert'?'本次转换':'本次生成')+'</span><b>'+num(r.usage.tokens)+' Token · '+money(r.usage.cost)+'</b></div>':'<div class="spend"><span>预算检查</span><b>'+(pending?'暂停估算':p.allocation.invalid?'总预算过低':p.blocked==='budget'?'超出上限 '+num(p.allocation.requested-c.budget)+' Token':'申请 '+num(p.allocation.requested)+' Token')+'</b></div>'
 return '<div class="rightcol">'+status(r,p)+'<section class="panel compare"><div class="bar">'+h('chart','策略对比')+btn('method','模拟估算'+ico('info',15),'faint')+'</div><div class="legend"><span><i></i>直接执行</span><span><i></i>复用策略</span></div><div class="metrics">'+pair('处理成本',base.cost,alt.cost,money)+pair(r?.check?'Token 消耗':'预计 Token 消耗',base.tokens,alt.tokens,num)+pair(qualityName(c),r?.quality?.direct,r?.quality?.reuse,pct,true)+'</div>'+spend+'</section></div>'
}
function steps(c,r,p){
 const done=!!r,aborted=['budget','unknown','exhausted'].includes(r?.status),outcome=p.choice
 return [
 ['db','资源登记',source(c).id,done?'ok':''],
 ['search','复用判定',!done?'待判定':outcome==='direct'?'已跳过':phrases[p.match],!done?'':outcome==='unknown'?'stop':'ok'],
 [outcome==='hit'?'layers':outcome==='convert'?'swap':'chip',outcome==='hit'?'命中供给':outcome==='convert'?'转换供给':outcome==='direct'?'直接执行':'按需生成',!done?'等待判定':aborted?r.status==='budget'?'预算不足':r.status==='exhausted'?'额度耗尽':'已暂停':r.artifact||(outcome==='hit'?p.parent:outcome==='convert'?'已转换':'已生成'),!done||r.status==='unknown'?'':aborted?'stop':'ok'],
 ['shield','质量门禁',!r?.check?(done?'未执行':'待校验'):(r.check.pass?'通过':'拦截')+' · '+pct(r.check.score),r?.check?r.check.pass?'ok':'stop':''],
 ['chat','反馈登记',r?.feedback?'已登记':done?'待反馈':'待运行',r?.feedback?'ok':'']
 ]
}
function flow(){
 const c=cfg(),r=res(),p=resultPlan()
 return '<section class="panel flow"><div class="bar"><div class="flowTitle">'+h('flow','供给流程')+(r?'<span>'+r.id+(r.seed?' · 初始示例':'')+'</span>':'')+'</div>'+btn('feedback',ico(r?.feedback?'verified':'chat',16)+(r?.feedback?'查看反馈':'登记反馈'),'secondary sm',!r?'disabled':'')+'</div><div class="steps">'+steps(c,r,p).map(([icon,title,label,cl],i)=>btn('step','<span class="stepIcon">'+ico(icon,21)+'</span><span><b>'+title+'</b><small>'+label+'</small></span>', 'step '+(active?(i<progress?'ok':i===progress?'doing':''):cl),'data-idx="'+i+'"')+(i===4?'':'<i class="connector '+(cl==='ok'?'ok':'')+'"></i>')).join('')+'</div></section>'
}
function home(){
 return pageTitle('张量库按需供给',btn('export',ico('download',17)+'导出结果','secondary',!res()?'disabled':''))+'<div class="layout">'+config()+output()+compare()+'</div>'+flow()
}
function render(){
 header()
 app.innerHTML=(page==='home'?home():records())+'<footer><span>'+ico('flask',14)+'样本、检测框与计费参数均为模拟数据，仅用于流程演示。</span><span>'+ico('db',14)+(persistent?'记录保存在当前浏览器':'存储不可用，记录仅在本页保留')+'</span></footer>'
}
function records(){
 const logs=page==='history',art=kind==='artifacts',set=logs?db.logs:db[kind]
 const list=set.filter(x=>filter==='all'||(x.c||x).mode===filter)
 const title=logs?'运行记录':'资源目录'
 const fields=logs?['运行编号','输入样本','输出契约','处理版本','执行结果','申请 / 消耗','模拟成本','质量','反馈','详情']:art?['张量编号','输入样本','输出契约','处理版本','形状','来源','质量','状态','操作']:['资源编号','输入样本','任务类型','输入规格','首次登记','数据来源','操作']
 const filters='<div class="filters">'+[['all','全部'],['image','图像'],['text','文本']].map(([v,t])=>btn('filter',t,filter===v?'on':'','data-val="'+v+'"')).join('')+'</div>'
 const table=list.map(x=>{
  const c=x.c||x,s=source(c),r=logs?x:byId(x.run||x.first),status=r.status==='ok'?r.p.choice:r.status
  const id=btn('detail',x.id,'link',idAttr(r.id))
  let cells
  if(logs)cells=[id,s.name,schema(c).name,versions[c.v],badge(r.status==='ok'?(status==='miss'?'未命中生成':phrases[status]):phrases[status],r.status==='ok'?status==='hit'?'save':'blue':'amber'),(r.p.allocation?.requested!=null?num(r.p.allocation.requested):'—')+' / '+num(r.usage.tokens),money(r.usage.cost),pct(r.check?.score),r.feedback?esc(r.feedback.kind):'待反馈',btn('detail','查看','link',idAttr(r.id))]
  else if(art)cells=[id,s.name,schema(c).name,versions[c.v],'['+x.rows.length+', '+schema(c).cols.length+']',x.parent||x.run,pct(x.score),badge(x.flagged?'待复核':'可复用',x.flagged?'amber':'save'),btn('load','载入配置','link',idAttr(r.id))]
  else cells=[x.id,s.name,names[c.mode],c.mode==='image'?'1024 × 512 × 3':s.lines.length+' 条文本',x.first,'模拟样本',btn('sampleLoad','使用样本','link',idAttr(r.id))]
  return '<tr>'+cells.map(y=>'<td>'+y+'</td>').join('')+'</tr>'
 }).join('')
 return pageTitle(title,btn('exportAll',ico('download',17)+'导出'+(logs?'记录':'目录'),'secondary'))+'<section class="panel records"><div class="bar"><div class="tools">'+(logs?h('history','全部运行'):'<div class="subnav">'+[['artifacts','张量产物'],['inputs','输入资源']].map(([v,t])=>btn('kind',t+' ('+db[v].length+')',kind===v?'on':'','data-val="'+v+'"')).join('')+'</div>')+'</div>'+filters+'</div><div class="matrixWrap"><table><thead><tr>'+fields.map(v=>'<th>'+v+'</th>').join('')+'</tr></thead><tbody>'+table+'</tbody></table></div><p class="hint">共 '+list.length+' 条。'+(logs?'RUN-0001 至 RUN-0004 为预置示例。点击运行编号查看当次的契约、预算、判定过程和反馈。':art?'仅展示通过质量门禁的张量。点击张量编号查看定义和生成记录。':'首次运行时登记输入资源，同一输入快照只登记一次。')+'</p></section>'
}
function show(title,content,actions='',cl=''){
 modal.className=cl
 modal.innerHTML='<div class="dialogHead"><h2 id="modal-title">'+title+'</h2>'+iconBtn('close','cross','关闭')+'</div><div class="dialogBody">'+content+'</div>'+(actions?'<div class="dialogFoot">'+actions+'</div>':'')
 if(!modal.open)modal.showModal()
 modal.querySelector('.dialogBody').scrollTop=0
}
function definition(c,rows){
 const s=source(c),sch=schema(c),img=c.mode==='image'
 return '<div class="intro">'+badge('['+(rows?.length||'N')+', '+sch.cols.length+']','blue mono')+badge('float32','neutral mono')+'<b>'+sch.name+'</b></div><p>'+sch.desc+'</p>'+
 info('契约标识','<code>'+sch.key+'</code>')+
 info('输入表示',img?'RGB 像素 · uint8 [512, 1024, 3]，轴为高度、宽度、通道。':'UTF-8 文本 · '+s.date+'，共 '+s.lines.length+' 条观测。')+
 info('轴 0',img?'目标实例 N，按置信度从高到低排列。':s.times.join(' / ')+'，按观测时间排序。')+
 info('轴 1',sch.cols.map((v,i)=>v+' ('+sch.units[i]+')').join('，'))+
 (img&&c.k!==2?info('类别编码',classes.slice(1).map((v,i)=>i+1+' = '+v).join('，')):'')+
 info('缺失掩码',img?'坐标不允许缺失，所有有效值的掩码为 1。':'有效为 1，缺失为 0。导出的 JSON 将缺失值标为 null。')+
 (rows?'<h3>数值矩阵</h3><pre>'+rows.map(row=>'[ '+row.map((v,i)=>formatVal(v,c,i)).join(', ')+' ]').join('\n')+'</pre><p class="hint">显示值已舍入，导出保留 float32 精度。'+(img&&c.k!==2?'工作台将最后一列类别编号解码为中文，显示在首列。':'')+'</p>':'<p class="hint">运行后可查看当前样本的数值矩阵。</p>')
}
function reason(r,c=r?.c||cfg()){
 const p=r?.p||plan(c,db)
 const desc=p.choice==='direct'?'选择了直接执行，本次跳过复用。对比栏仍按运行前的资源目录估算复用策略。':p.why
 return '<div class="intro">'+badge(p.choice==='unknown'?'UNKNOWN':p.choice==='direct'?'直接执行':p.choice==='miss'?'NO':'YES',p.choice==='unknown'?'amber':'blue')+'<b>'+phrases[p.choice]+'</b></div><p>'+desc+'</p>'+
 info('输入快照',source(c).id+' · '+source(c).name+' · 私有演示空间')+
 info('契约与版本',schema(c).name+' / '+versions[c.v])+
 info('可用来源',p.parent?btn('parent',p.parent+' · 查看来源','link',idAttr(p.parent)):'无匹配产物')+
 budgetTrace(c,p,r)+
 (r?info('本次模拟消耗',num(r.usage.tokens)+' Token · '+money(r.usage.cost))+info('交付状态',r.artifact?'已交付 '+r.artifact:'未交付 · '+phrases[r.status]):'')+
 (r?.check?gateData(r):'')+'<p class="hint">输入内容、处理版本和访问范围必须匹配。先查精确契约，再查允许的转换。缺少凭据时暂停自动供给。预算只限制生成，不改变复用键。</p>'
}
function gateData(r){
 return info('质量门禁',badge(r.check.pass?'通过':'未通过',r.check.pass?'save':'amber')+' '+qualityName(r.c)+' '+pct(r.check.score)+' / 门槛 '+r.c.threshold+'%')+info('校验结果',(r.check.format?'结构符合契约。':'格式不符。')+r.check.note)
}
function method(){
 show('模拟数据与计算口径','<p class="note">全部样本与计费参数用于演示。图像由 AI 生成，检测结果按预置标注模拟。文本由浏览器按规则抽取。未调用大模型或计费网关。</p>'+
 '<h3>模型建议与预算上限</h3><p>先查可复用张量。仅在未命中或选择直接执行时申请生成预算。默认使用本地 K 近邻回归，根据同一任务、契约和版本的 5 条相近模拟记录，取输出长度的第 80 百分位，加上输入与提示开销后按 16 向上取整。相似样本不足时使用规则基线。模型只提建议，系统检查上限，超出就不生成。</p>'+
 '<p>图像特征取 128 × 64 灰度缩略图中水平相邻像素亮度差大于 20 的比例，文本特征取字符数。样本来自预置模拟数据，未使用真实网关日志或目标检测答案。ETT 拟接入。</p>'+
 '<h3>规则基线与模拟消耗</h3><p>图像按 768 个输入 Token 和预计 4 行计算，文本按字符数的 1.2 倍向上取整和原文行数计算。标准版提示占 192 Token，轻量版占 96 Token。输出按行数 × 契约列数 × 单值开销计算，图像单值为 8，文本为 12。总量按 32 向上取整。运行后，以输出行数替换预计行数核算模拟消耗。若生成中额度耗尽，仅计已用额度，不交付不完整结果。</p>'+
 '<h3>处理成本与对比</h3><p>每次读取与校验计 ¥0.0030，转换另计 ¥0.0012。直接生成每 Token 另计 ¥0.00002。命中不产生生成 Token。执行前被拦截时，本次消耗为零。</p><p>两条柱形按运行前的资源状态对比两种路径。执行前按规则预计消耗，执行后按候选行数核算。申请额度可以高于消耗，未用额度不计费。只有选定的路径会执行。成本和 Token 相对直接执行绘制，质量按 0–100% 绘制。命中时，直接执行的质量取自该产物生成时保存的对应契约参考分，复用质量重新校验。直接执行时，若有可用历史产物，则单独计算其复用质量。未命中时两种策略共用同一次生成结果。流程动画不代表实际耗时。节省比例基于两条路径的差值，未计历史建库成本。</p>'+
 '<h3>质量门禁</h3><p>检测框与模拟参考框按 IoU ≥ 0.5 一对一匹配，含类别时还要类别相同。F1 为两倍匹配数除以预测数与参考数之和。字段正确率为满足单位与数值要求的字段数除以契约要求总数，缺失计为错误，数值容差为 0.01。质量数值仅反映模拟样本。</p>')
}
function guide(){
 const items=[['完整复用','同一图像与契约，预算为 0 也可以直接读取。'],['转换复用','将像素框转换为归一化坐标，保留类别和置信度。'],['模型自动建议','切换图像，点预算数字查看预测依据。运行两次，对比首次生成与复用。'],['预算不足','直接执行的可用上限设为 128，观察生成前拦截。'],['质量未通过','温室文本使用轻量版，观察漏提字段与质量门禁。'],['证据不足','处理版本无法验证时，暂停自动供给。']]
 show('演示指南','<p>默认采用「模型建议」。命中或转换时无需生成，预算为 0。切换到「直接执行」可查看模型建议。点选下方场景会载入参数，点击「运行供给」执行。每次运行只改变当前浏览器内的记录。</p><div class="presets">'+items.map(([title,text],i)=>btn('preset','<b>'+title+'</b><span>'+text+'</span>','preset','data-val="'+i+'"')).join('')+'</div><p class="hint">点击标注框或表格行可联动定位。查看「张量定义」了解轴语义，点击流程各节点可追溯判定过程。若已有同样的运行记录，可用「重置演示」恢复初始目录。</p>',btn('method','查看模拟口径','secondary')+btn('close','知道了','primary'))
}
function detail(r){
 dialogRun=r
 show('运行详情 · '+r.id,'<p class="hint">'+fmtTime(r)+'　'+names[r.c.mode]+'</p>'+reason(r)+(r.rows?'<hr>'+definition(r.c,r.rows):'')+info('人工反馈',r.feedback?esc(r.feedback.kind)+' '+esc(r.feedback.note):'待反馈'),btn('downloadRun',ico('download',16)+'导出','secondary')+btn('feedback',r.feedback?'查看反馈':'登记反馈','secondary',idAttr(r.id))+btn('load','载入配置','primary',idAttr(r.id)),'wide')
}
function feedbackDialog(r){
 dialogRun=r
 if(r.feedback){
  show('反馈记录 · '+r.id,info('评价',esc(r.feedback.kind))+info('说明',esc(r.feedback.note)||'无补充说明')+info('时间',new Date(r.feedback.time).toLocaleString('zh-CN'))+(r.feedback.kind==='结果有误'&&r.artifact?'<p>该产物与基于它转换的产物均已标为待复核，后续自动复用会跳过这些产物。</p>':''))
  return
 }
 show('登记反馈 · '+r.id,'<p>'+source(r.c).name+' · '+(r.artifact?'已交付 '+r.artifact:'未交付，'+phrases[r.status])+'</p><label class="group">评价<select id="rating">'+(r.artifact?'<option>结果正确</option><option>结果有误</option>':'<option>符合预期</option><option>异常拦截</option>')+'<option>其他意见</option></select></label><label class="group">补充说明（可选）<textarea id="remarks" maxlength="300" rows="4" placeholder="记录漏检、缺失字段或预算偏差等问题"></textarea></label><p class="hint">'+(r.artifact?'选择「结果有误」会将此产物及其衍生产物标记为待复核，暂停后续自动复用。':'拦截原因已随运行记录保存，人工反馈可补充判断依据。')+'</p>',btn('close','取消','secondary')+btn('submitFeedback','提交反馈','primary'))
}
function step(i){
 const r=res(),c=cfg()
 if(i===0)show('资源登记',info('资源编号',source(c).id)+info('样本名称',source(c).name)+info('资源状态',db.inputs.some(x=>x.id===source(c).id)?'已登记':'首次运行时登记')+info('来源',c.mode==='image'?'AI 合成图像 · 1024 × 512 px':'模拟环境监测文本')+info('访问范围','当前浏览器的私有演示空间')+info('快照依据',c.mode==='image'?'图像集 SHA-256 前缀 5432f9ed4204 · 分帧 '+(c.s+1):'样本编号和完整观测文本'))
 if(i===1||i===2)show(i===1?'复用判定依据':'执行与交付',reason(r),btn('method','查看模拟口径','secondary'))
 if(i===3)show('质量门禁',r?.check?gateData(r)+'<p>'+(r.check.pass?'本次张量可交付。':'仅保留候选供诊断，不作为新产物入库。')+'</p>':'<p>需要先获得候选张量，才能进行结构检查和质量评估。</p>',btn('gate','调整门槛','secondary')+btn('method','质量指标说明','secondary'))
 if(i===4)r?feedbackDialog(r):notice('运行供给后可登记反馈')
}
function loadConfig(c){
 mode=c.mode;db.mode=mode;sessions[mode]={config:{...initConfig(mode),...c},result:null};selected=-1;overlay=true;page='home';modal.close();render();window.scrollTo(0,0)
}
function preset(i){
 const c=initConfig(i===4?'text':'image')
 if(!i)c.budget=0
 if(i===1)c.k=1
 if(i===2){const alt=[1,2].find(s=>plan({...c,s},db).match==='miss');c.s=alt||1;if(!alt)notice('其他图像已登记，可重置演示后重试')}
 if(i===3){c.direct=true;c.budget=128}
 if(i===4)c.v=1
 if(i===5)c.v=2
 loadConfig(c)
}
function exportRun(r){
 const c=r.c,s=source(c),sch=schema(c)
 return {...r,task:names[c.mode],source:{id:s.id,name:s.name,lines:s.lines},processor:versions[c.v],contract:sch,tensor:r.rows?{shape:[r.rows.length,sch.cols.length],dtype:'float32',axis0:c.mode==='image'?'目标实例':s.times,axis1:sch.cols,mask:r.rows.map(a=>a.map(v=>Number(v!==null))),classMap:c.mode==='image'&&c.k!==2?classes:undefined,delivery:r.status==='ok'}:null}
}
function download(r){
 const item=r?exportRun(r):page==='history'?db.logs.map(exportRun):{artifacts:db.artifacts,inputs:db.inputs}
 const obj={notice:'模拟演示，非真实实验结果。本地 KNN 基于模拟样本估算，保留规则基线和手动预算。ETT 拟接入。只执行选定路径，另一策略为估算。',data:item}
 const url=URL.createObjectURL(new Blob([JSON.stringify(obj,null,2)],{type:'application/json'}))
 const a=document.createElement('a');a.download='TensorLab-'+(r?.id||page)+'.json';a.href=url;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),5000)
}
function change(patch){
 Object.assign(cfg(),patch);curr().result=null;selected=-1;overlay=true
 render()
}
async function execute(){
 if(active)return
 active=true;curr().result=null;selected=-1;overlay=true;progress=0
 const c=cfg(),p=plan(c,db)
 $('#toast').classList.remove('visible')
 render()
 document.querySelectorAll('.settings button,.settings input,.settings select').forEach(item=>item.disabled=true)
 const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches
 const wait=ms=>new Promise(resolve=>setTimeout(resolve,reduced?10:ms))
 for(let i=0;i<4;i++){
  progress=i;$('.flow').outerHTML=flow()
  await wait(i===2&&!p.blocked&&['direct','miss'].includes(p.choice)?430:85)
  if((i===1&&p.blocked==='unknown')||(i===2&&p.blocked==='budget'))break
 }
 const r=run(c,db)
 curr().result=r;db.last[mode]=r.id;db.mode=mode;persist();active=false;render()
 notice(r.status==='ok'?(p.choice==='hit'?'复用命中，已交付 ':p.choice==='convert'?'转换完成，已交付 ':'生成完成，已登记 ')+r.artifact:({exhausted:'生成预算耗尽，未生成完整张量',quality:'质量门禁未通过，候选张量未入库',budget:'Token 预算不足，未执行生成',unknown:'缺少版本凭据，已暂停供给'})[r.status])
 if(window.innerWidth<760)$('.result').scrollIntoView({behavior:reduced?'instant':'smooth',block:'start'})
}
document.addEventListener('input',e=>{
 if(!['budget','manualTokens'].includes(e.target.id))return
 const limits=readLimits()
 if(!limits){$('#capHint').textContent='请输入范围内的整数。';return}
 const p=plan({...cfg(),...limits},db),a=p.allocation
 $('#capHint').textContent=a.source==='reuse'?'复用无需生成额度。':a.source==='unknown'?'缺少版本凭据。':a.invalid?'总预算不足以覆盖输入和提示。':p.blocked?'申请超出上限 '+num(a.requested-a.cap)+' Token，执行前将拦截。':'调整后可批 '+num(a.granted)+' Token。'
})
document.addEventListener('change',e=>{
 if(active)return
 if(e.target.matches('select[data-field]'))change({[e.target.dataset.field]:Number(e.target.value)})
 if(e.target.id==='policy'){
  const policy=e.target.value
  change({policy})
  if(policy==='manual')budgetDialog()
 }
})
document.addEventListener('keydown',e=>{if((e.key==='Enter'||e.key===' ')&&e.target.matches('tr[data-row]')){e.preventDefault();e.target.click()}})
document.addEventListener('fullscreenchange',header)
modal.addEventListener('click',e=>{const b=modal.getBoundingClientRect();if(e.target===modal&&(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom))modal.close()})
document.addEventListener('click',async e=>{
 const el=e.target.closest('[data-act]')
 if(!el||active||el.disabled)return
 const {act,val,id,row,idx}=el.dataset
 const r=id?byId(id):res()
 switch(act){
 case 'home':case 'assets':case 'history':page=act;filter='all';kind='artifacts';render();window.scrollTo(0,0);break
 case 'image':case 'text':mode=act;db.mode=mode;selected=-1;overlay=true;render();break
 case 'sample':if(cfg().s!==+val)change({s:+val});break
 case 'strategy':if(cfg().direct!==!!+val)change({direct:!!+val});break
 case 'overlay':overlay=!overlay;selected=-1;$('.result').outerHTML=output();break
 case 'selectRow':
  if(!res()?.rows)break
  selected=selected===+row?-1:+row
  if(!overlay){overlay=true;$('.result').outerHTML=output()}
  all('[data-row]').forEach(item=>item.classList.toggle('focus',Number(item.dataset.row)===selected));break
 case 'budgetDetail':budgetDialog();break
 case 'applyBudget':adjustBudget(false);break
 case 'tryModel':adjustBudget(true);break
 case 'run':await execute();break
 case 'zoom':show(source(cfg()).name+' · '+source(cfg()).id,graphic(cfg(),res()?.rows,overlay,true)+(res()?.rows?matrix(cfg(),res().rows):''),'','zoom');break
 case 'definition':show('张量定义',definition(cfg(),res()?.rows),'','wide');break
 case 'reason':step(1);break
 case 'step':step(+idx);break
 case 'guide':guide();break
 case 'preset':preset(+val);break
 case 'method':method();break
 case 'gate':show('质量门槛','<p>格式必须符合输出契约，且'+qualityName(cfg())+'达到设定比例。所有复用结果都会重新校验。</p><label class="group">最低通过标准<select id="threshold">'+[80,90,95,100].map(v=>'<option value="'+v+'" '+(cfg().threshold===v?'selected':'')+'>'+v+'%</option>').join('')+'</select></label>',btn('close','取消','secondary')+btn('applyGate','应用','primary'));break
 case 'applyGate':{const threshold=+$('#threshold').value;modal.close();if(cfg().threshold!==threshold)change({threshold});break}
 case 'feedback':feedbackDialog(r);break
 case 'submitFeedback':feedback(db,dialogRun,$('#rating').value,$('#remarks').value);persist();modal.close();render();notice('反馈已登记到 '+dialogRun.id);break
 case 'filter':filter=val;render();break
 case 'kind':kind=val;render();break
 case 'detail':detail(r);break
 case 'parent':detail(byId(db.artifacts.find(a=>a.id===id).run));break
 case 'load':loadConfig({...r.c,direct:page==='assets'?false:r.c.direct});break
 case 'sampleLoad':loadConfig({...initConfig(r.c.mode),s:r.c.s});break
 case 'downloadRun':download(dialogRun);break
 case 'export':download(res());break
 case 'exportAll':download();break
 case 'reset':show('重置演示','<p>将删除当前浏览器中的自定义运行、产物与反馈，恢复两组初始示例。需要保留的记录请先导出。</p>',btn('close','取消','secondary')+btn('confirm','确认重置','primary'));break
 case 'confirm':db=initial();persist();mode='image';sessions={image:session('image'),text:session('text')};page='home';selected=-1;overlay=true;modal.close();render();notice('已恢复初始示例');break
 case 'close':modal.close();break
 case 'fullscreen':
  try{if(!document.fullscreenElement)await document.documentElement.requestFullscreen();else await document.exitFullscreen()}
  catch{notice('当前窗口不支持全屏，可尝试使用浏览器全屏模式')}
 }
})
render()
