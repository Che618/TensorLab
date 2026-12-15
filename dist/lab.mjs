import {api,screen,mount} from './supply.mjs'
import {ico} from './icons.mjs'
import {defaults,change,model,execute,invalidate,search,compare,plan,uid,compatible,summarize} from './pipeline.mjs'
import {sample,source,io,npy,openDB,save,pictures,examples} from './io.mjs'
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
const strategies=['全量重新加工','文件 Hash 缓存','依赖感知复用']
let rounds=3
let page='home',src,c,run,outputs,tab=0,query='',timer,busy=false,persistent=true,full=false,preview=null,err='',report,filter='all',sort='created',needle='',limit=36
const cache=new Map(),sources=new Map(),tasks=[],reports=[]
const image=()=>src.mode==='image'
const result=r=>r.failed?'加工失败':r.quarantined?'产物已隔离':r.hits===r.steps.length?'直接复用':r.hits?'局部重建':'全量加工'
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
 $('#top').innerHTML=`<div class="wrap navWrap"><a class="brand" href="./"><img src="./logo.svg" alt="">TensorLab</a>
 <nav aria-label="主导航">${[['home','grid','加工工作台'],['library','db','张量资源库'],['bench','flask','对比实验'],['history','history','任务记录'],['supply','layers','算法供给']].map(([k,i,t])=>btn('nav:'+k,ico(i,17)+t,'navBtn '+(page===k?'on':''),page===k?'aria-current="page"':'')).join('')}</nav>
 <div class="headTools"><a class="plain" href="./cases.html">${ico('layers',17)}应用案例</a><i class="sep"></i>${btn('guide',ico('book',17)+'演示指南','plain')}${btn('screen',ico(document.fullscreenElement?'shrink':'expand',18),'iconBtn','aria-label="切换全屏"')}</div></div>`
}
function pick(label,k,opts,disabled=false){
 return `<label class="group">${label}<span class="selectWrap"><select aria-label="${label}" data-config="${k}" ${disabled?'disabled':''}>${opts.map(([v,n])=>`<option value="${v}" ${c[k]===v?'selected':''}>${n}</option>`).join('')}</select>${ico('chevron',16)}</span></label>`
}
function controls(){
 const im=image(),names=im?pictures:examples.map(x=>x[0])
 return `<section class="panel settingsPanel">${title('tune','任务配置',btn('reset',ico('reset',14)+'重置','gateBtn'))}
 <div class="inputForm">
 <div class="tabs">${['image','text'].map((v,i)=>btn('mode:'+v,ico(v,16)+['图像处理','文本处理'][i],src.mode===v?'on':'')).join('')}</div>
 <div class="group"><div class="sampleLabel">输入样本${src.sample!=null?'<span>合成示例</span>':btn('src','已导入 · 查看')}</div>
 <div class="samples">${names.map((n,i)=>btn('sample:'+i,(im?'':ico('text',19)+n.slice(0,4))+(src.sample===i?'<i>'+ico('check',11)+'</i>':''),'sample '+src.mode+(src.sample===i?' on':''),`aria-label="${n}" title="${n}" ${im?'style="background:url(./scenes.png) center '+i*50+'%"':''}`)).join('')}</div>
 <div class="drop">${btn('upload',ico('plus',16)+'导入文件','uploadBtn','title="可拖放 PDF、DOCX、TXT、JPG、PNG 或 TIFF"')}${btn('paste','粘贴文本','pasteBtn')}</div>
 </div>
 ${im?`<div class="pairCols">${pick('目标宽度','width',[256,512,768,1024].map(n=>[n,n+' px']))}${pick('区域切分','grid',[2,4,8].map(n=>[n,n+' × '+n]))}</div>${pick('裁剪方式','fit',[['keep','保留全图 · 高度对齐'],['center','中心正方形裁剪']])}`:`<div class="pairCols">${pick('分块长度','size',[48,96,192,384,768].map(n=>[n,n+' 字']))}${pick('切分策略','split',[['fixed','等长'],['paragraph','按段落']])}</div>${pick('Tokenizer 编码','token',[['unicode','Unicode 码点'],['utf8','UTF-8 字节']])}`}
 ${pick('特征模型','feature',(im?[32,64,36]:[1,2,3]).map(f=>[f,model(src.mode,f)]),c.end===4)}
 ${pick('输出契约','end',[[6,'特征向量 + 检索索引'],[5,'仅到特征向量'],[4,im?'仅到像素张量':'仅到 Token ID 张量']])}
 <div class="doRun"><label><input type="checkbox" id="force" ${full?'checked':''}>强制全量加工</label>${btn('run',ico('play',16)+'运行任务','primary')}</div>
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
 return heading('张量按需供给',quick(),tag('<i></i>浏览器实算','green'))+
 `<div class="workGrid">${controls()}<section class="panel outputPanel">${title('layers','加工产物',btn('src',escape(src.name)+ico('info',14),'filename'))}
 ${ready?viewer():pendingView()}</section>
 <section class="panel route">${title('flow','加工路径',btn('dag',ico('flow',15)+'依赖图'))}${decision(ready)}</section></div>
 <div class="under">${run?.demo&&ready?'<span>'+ico('info',15)+' 首次示范已实际执行两次，视觉特征由 32 维改为 64 维。</span>':ready&&run.previous?'<span>'+ico('history',15)+' 同一文件上次用时 '+ms(run.previous.ms)+'，本次 '+ms(run.ms)+'。'+btn('trace','查看详情')+'</span>':'<span>'+ico('shield',15)+' 文件和产物保存在当前浏览器，切换设备不会同步。</span>'}${btn('nav:bench','比较三种复用策略 '+ico('chart',16))}</div>`
}
function pendingView(){
 const prev=run?.src===src.hash&&!run.failed
 return `<div class="waiting">${ico(err?'alert':'layers',40)}<h3>${err?'本次加工已停止':'等待运行'}</h3><p>${escape(err||describe(src.mode,c))}</p>
 ${run?.quarantined?'<p>已隔离异常产物及其下游版本。再次运行将补齐缺失节点。</p>':prev&&!err?'<p>右侧为可用产物的匹配结果，运行后显示新张量。</p>':err?'<p>请检查文件和配置。失败任务不会登记为可复用产物。</p>':'<p>运行即可登记所选文件并生成对应的张量。</p>'}
 ${btn('run','运行当前配置','primary')}</div>`
}
function decision(ready){
 const steps=ready?run.steps:preview||[]
 const hits=steps.filter(s=>s.hit).length,count=steps.length
 const summary=ready?result(run):err?'质量拦截':'预计复用'
 return `<div class="summaryBlock"><div class="donut" style="--portion:${count?hits/count*360:0}deg"><strong>${hits}<small>/${count}</small></strong></div><div><b>${summary}</b><span>${err?'未交付 · 请查看失败原因':hits+' 项复用 · '+(count-hits)+' 项'+(hits?'重建':'计算')}</span></div></div>
 <div class="timing"><span>${ready?'任务用时':'待执行'} <b>${ready?ms(run.ms):'—'}</b></span>${ready?btn('quality',ico('verified',15)+'门禁通过','pass'):'<span>配置预检</span>'}</div>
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
 `<div class="docList">${patch.data.map((v,i)=>i<45||Math.abs(i-tab)<=1?btn('block:'+i,'<b>#'+(i+1)+'</b><span>'+escape(v)+'</span>',i===tab?'chosen':''):'').join('')}</div>`}
 <div class="viewMeta"><span>${im?w+' × '+h+' px　'+n+' 个图块':outputs[1].data.length+' 字符　'+n+' 个文本块'}</span>${btn('blockSelect','已选 #'+(tab+1)+' '+ico('chevron',14))}</div></div>
 <div class="featureTitle"><h3>${outputs[4]?(im?'视觉特征':'文本特征'):(im?'像素张量':'Token ID 张量')}</h3><code>${shape(a)}</code><span class="quiet">${a.dtype}</span>${btn('node:'+(outputs[4]?4:3),'查看张量 '+ico('expand',14))}</div>
 <div class="heat"><canvas id="heatmap" aria-label="张量数值热力图"></canvas></div>
 <div class="heatCaption"><span id="hoverVal"></span><span class="scale">低<i></i>高</span></div>
 ${outputs[5]?`<div class="retrieval"><div class="lineHead"><b>${ico('search',16)}${im?'相似图块':'文内检索'}</b><span>余弦相似度 · Top 3</span></div>
 ${im?'':`<form id="queryForm"><input id="query" placeholder="输入本篇关键词" aria-label="检索词" value="${escape(query)}">${btn('search','检索','secondary sm')}</form>`}<div id="matches"></div></div>`:`<div class="cutoff">已按输出契约停止，跳过后续 ${6-c.end} 个节点。${btn('extend','继续建立索引')}</div>`}`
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
 if(!o)return show(s.name,info(fields)+'<p>运行后可查看产物数值与质量记录。</p>')
 const isTensor=!!o.shape
 let example
 if(isTensor){
  const n=o.data.length/o.shape[0],row=key?0:Math.min(tab,o.shape[0]-1)
  example=`<h3>第 ${row+1} 行 · 展平查看前 ${Math.min(n,80)} 项</h3><pre>${Array.from(o.data.slice(row*n,row*n+80>row*n+n?row*n+n:row*n+80),v=>+v.toFixed(6)).join(', ')}</pre>`
  if(o.vocab&&!o.basis)example+='<p>前 20 维词表　'+escape(o.vocab.slice(0,20).join(' ｜ '))+'</p>'
 }else example='<pre>'+escape(typeof o.data==='string'?o.data.slice(0,1200):JSON.stringify(o.data.slice(0,5),null,2).slice(0,1600))+'</pre>'
 show(s.name+' · 产物详情',`<p>${key?'':tag(s.hit?'复用':'计算',s.hit?'green':'blue')+' '+escape(s.reason||'')} ${tag('门禁通过','green')}</p><p>${o.description}</p>`+
 info([['文件',escape(sources.get(a.source)?.name)],...(isTensor?[['Shape','<b>'+shape(o)+'</b>'],['轴语义',o.axes.map(escape).join('　/　')],['数据类型',o.dtype+' · '+size(o.data.byteLength)]]:[['资源类型',o.dtype+' · 普通产物']]),...fields,['生成任务',a.task+' · '+time(a.created)],['使用记录','原加工 '+ms(a.build)+' · 累计复用 '+a.hits+' 次'],['输出校验','SHA-256 · '+short(a.checksum)]])+example,
 btn('meta:'+s.key,'元数据 JSON','secondary')+btn('export:'+s.key,ico('download',16)+(isTensor?'下载 NPY':'下载 JSON'),'primary'))
}
function trace(r){
 show('任务 '+r.id,info([['文件',escape(r.name)],['时间',time(r.started)],['配置',describe(r.mode,r.c)],['执行结果',result(r)],['耗时',ms(r.ms)+' · 其中加工 '+ms(r.work)],...(r.previous?[['同源上次',ms(r.previous.ms)+' · '+r.previous.config+' · '+r.previous.id]]:[]),['反馈',escape(r.feedback||'未登记')],['模型调用','0 次 · 无大模型 Token 消耗']])+(r.failed?'<p>'+escape(r.failed)+'</p>':r.steps.map(s=>`<div class="traceRow">${tag(s.hit?'复用':'计算',s.hit?'green':'blue')}<b>${s.name}</b><span>${s.reason}</span><small>${ms(s.ms)}</small></div>`).join(''))+'<p class="hint">计时从已登记的源文件进入调度开始，到产物写入内存结束，含依赖判定与新产物校验。磁盘持久化和页面绘制另计。</p>',
 btn('json:'+r.id,ico('download',15)+'导出记录','secondary')+btn('rerun:'+r.id,'按此配置再跑','primary'))
}
function dag(){
 const steps=current()?run.steps:preview
 show('加工依赖图',`<p>${escape(src.name)}　·　SHA-256 ${short(src.hash)}</p><div class="dag">${steps.map((s,i)=>btn('node:'+i,`<span>0${i+1}　${s.name}</span>${tag(s.hit?'复用':'计算',s.hit?'green':'blue')}${s.parents.length>1?'<i class="edge edge'+s.i+'" aria-hidden="true"></i>':''}<small>依赖 ${s.parents.length?s.parents.map(j=>'0'+(j+1)).join(' + '):'原文件'}　·　${short(s.key)}</small>`)).join('')}</div><p class="hint">${image()?'像素编码同时读取预处理图与图块坐标。':''}索引依赖分块和向量两种产物。节点键由输入内容、算子、版本、参数和直接依赖生成。点击节点查看详情。</p>`)
}
function quality(){
 show('质量门禁与反馈',`<p>${tag('通过','green')} 本次交付的全部 ${run.steps.length} 个节点都有校验记录。</p>
 <p>新产物检查内容非空、张量维度与元素总数一致、浮点值有限，并计算 SHA-256。命中时沿用同一资源的校验记录并检查版本与依赖。语义正确性仍需人工判断。</p>
 <p>如果发现错误，可指定首个异常节点。系统会隔离该产物及依赖它的全部下游版本，再次运行时从缺失位置重建。</p>`,btn('feedback','登记反馈','primary'))
}
function feedback(){
 show('反馈登记',`<p>任务 ${run.id}　·　${escape(src.name)}</p><label>审核结论<select id="verdict"><option value="ok">确认可用</option>${run.steps.map((s,i)=>`<option value="${i}">异常 · 从${s.name}开始隔离</option>`).join('')}</select></label><h3>备注（可选）</h3><textarea id="comment" rows="3" placeholder="记录原因或观察结果" maxlength="600"></textarea><p class="hint" id="feedbackNote">反馈将保存在这条任务记录中。</p>`,btn('close','取消','secondary')+btn('submitFeedback','确认登记','primary'))
}
function guide(){
 show('演示指南',`<h3>1　先看同一份数据能复用多少</h3><p>首次进入会用合成街景运行 32 维和 64 维两次加工。点「重复提交」观察全部节点命中，点「改变尺寸」看缩放及后续节点如何变化。若新配置也曾运行，系统会直接复用对应版本。</p>
 <h3>2　换成自己的文件</h3><p>拖入或选择 JPG、PNG、TIFF、WebP、TXT、PDF、DOCX 等文件。导入会自动运行。PDF 仅读文字层，多页 TIFF 读首页。单文件上限 64 MB，图像 2000 万像素，正文 100 万字符。数据仅保存在本浏览器。</p>
 <h3>3　查看与取用产物</h3><p>点击图块或文本块定位特征行。点右侧节点检查实际值、维度、轴语义和生成任务。数值张量可下载为 NumPy 文件。改输出契约可以提前结束加工。</p>
 <h3>4　做一次可复现的对照</h3><p>进入「对比实验」，以当前文件独立运行三种策略。先看与全量参考的兼容性，再看耗时。切换参数后的文件缓存可能误用旧结果。</p>
 <h3>5　区分实算与模拟</h3><p>图像可选 PCA 或 HOG，分别描述局部颜色布局和边缘方向。PCA 仅在三张合成配图上拟合。文本可选 TF-IDF 或 LSA，分别按词项重叠或篇内潜在语义检索，短文档上效果有限。主流程没有调用大模型。「应用案例」保留模拟抽取、检测与预算演示。灵眸和 ETT 拟接入，反馈支持人工隔离，暂未自动训练策略。</p>`,btn('close','开始操作','primary'))
}
function library(){
 const n=[...cache.values()].filter(a=>!!a.output.shape).length
 return heading('张量资源库',btn('upload',ico('plus')+'导入文件','primary'))+
 `<section class="panel sectionGap">${title('db','数据来源',tag(sources.size+' 份文件 · '+n+' 个张量'))}<div class="sources">${[...sources.values()].reverse().map(s=>`<div class="sourceCard">${ico(s.mode,21)}<div><b title="${escape(s.name)}">${escape(s.name)}</b><small>${s.sample==null?'已导入':'合成'} · ${size(s.file.size)} · ${short(s.hash)}</small></div>${btn('use:'+s.hash,'调用')}${btn('delete:'+s.hash,'移除','gateBtn')}</div>`).join('')}</div></section>
 <section class="panel">${title('layers','加工产物',tag(cache.size+' 条记录','neutral'))}<div class="catalogTools">
 <input type="search" id="filter" placeholder="搜索文件、节点、模型或资源 ID" aria-label="搜索资源" value="${escape(needle)}"><select id="kind" aria-label="产物类型">${[['all','全部产物'],['tensor','数值张量'],['image','图像链路'],['text','文本链路'],['index','检索索引']].map(([k,n])=>`<option value="${k}" ${filter===k?'selected':''}>${n}</option>`).join('')}</select>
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
 return list.length?table(['产物 / ID','源文件','工具版本','形状与类型','生成耗时','复用次数','操作'],list.slice(0,limit).map(a=>[
 a.name+'<small>'+short(a.key)+'</small>',escape(sources.get(a.source)?.name),a.op+'<small>v'+a.version+'</small>',shape(a.output)+(a.output.shape?'<small>'+a.output.dtype+'</small>':''),ms(a.build),a.hits,btn('resource:'+a.key,'查看')+'　'+btn('export:'+a.key,'下载')]))+(list.length>limit?btn('more','继续加载','secondary sm'):''):'<p class="blank">没有符合条件的产物</p>'
}
function history(){
 return heading('任务记录',btn('alllogs',ico('download',16)+'导出记录','secondary'))+`<section class="panel">${title('history','历次加工',tag(tasks.length+' 条任务'))}
 ${table(['时间 / 任务 ID','输入与配置','供给结果','复用节点','加工耗时','任务用时','审核反馈','操作'],tasks.map(r=>[time(r.started)+'<small>'+r.id+(r.demo?' · 初始示例':'')+'</small>',escape(r.name)+'<small>'+describe(r.mode,r.c)+'</small>',tag(result(r),r.failed||r.quarantined?'orange':r.hits?'green':'blue'),r.failed?'—':r.hits+' / '+r.steps.length,ms(r.work),ms(r.ms),escape(r.feedback||'—'),btn('trace:'+r.id,'详情')+'　'+btn('rerun:'+r.id,'再跑')]))}</section>`
}
function bench(){
 return heading('对比实验',btn('protocol',ico('book',16)+'验证方案','secondary')+btn('metrics',ico('info',16)+'指标说明','secondary'))+
 `<section class="panel sectionGap"><div class="benchBar"><div><h2>${ico('flask',19)}三种策略对照</h2><p class="subtle">独立缓存 · 同一输入 · 每轮先预热一次 · 统一执行至索引</p></div><div class="batch"><select id="rounds" aria-label="计时轮数">${[1,3,5].map(n=>`<option value="${n}" ${rounds===n?'selected':''}>${n===1?'单轮计时':n+' 轮中位数'}</option>`).join('')}</select>${btn('benchmark',ico('play',15)+'运行三组实验','primary')}</div></div>
 <div class="sourceInfo">${ico(src.mode,18)}<b>${escape(src.name)}</b><span>${describe(src.mode,{...c,end:6})}</span>${btn('nav:home','切换输入或配置')}</div></section>
 ${reports.length?`<section class="panel sectionGap">${title('chart','实测结果',btn('reportJson',ico('download',16)+'导出 JSON','secondary sm'))}
 <select id="report" aria-label="查看实验批次">${reports.map(r=>`<option value="${r.id}" ${report.id===r.id?'selected':''}>${escape(r.name)} · ${time(r.time)} · ${r.id}</option>`).join('')}</select>
 <div class="subtle">${report.sample?'合成样例':'用户文件'} · 本机${report.rounds>1?report.rounds+' 轮耗时中位数':'单轮实测'}，受浏览器调度与计时精度影响。橙色标记表示不兼容，禁止供给。</div>
 ${report.tests.map((test,i)=>`<div class="test"><div class="testHead"><h3>0${i+1}　${scenes[test.scenario]}</h3><span>${describe(report.mode,test.c)}${i?' → '+describe(report.mode,test.target):' · 条件不变'}</span>${btn('diff:'+i,'逐节点核验')}</div>
 ${table(['方法','任务用时','加工耗时','节点复用率','有效命中率','复用准确率','错误复用率','计算减少率','与全量一致'],test.rows.map((row,k)=>[strategies[k],`<div class="timebar"><b style="width:${Math.max(1,row.ms/Math.max(...test.rows.map(x=>x.ms),.01)*100)}%;background:${['#91a4bf','#d99f3f','#2468ef'][k]}"></b></div> `+ms(row.ms),row.work?ms(row.work):'0 ms',row.hits+'/6 · '+pct(row.hits/6),pct(row.correct/6),pct(row.accuracy),pct(row.error),pct(row.saving),tag(row.match?'一致':'不兼容',row.match?'green':'orange')]))}</div>`).join('')}</section>`:
 `<section class="panel sectionGap"><div class="experiments">${Object.values(scenes).map((v,i)=>`<article>${ico(['reset','tune','swap'][i],24)}<h3>0${i+1}　${v}</h3><p>${['在相同的文件和配置下再次执行，检验直接复用。',image()?'只改目标宽度，检查解码产物能否保留。':'只改分块长度，检查解析和清洗产物能否保留。','更换特征配置，验证旧向量是否被错误供给。'][i]}</p></article>`).join('')}</div><p class="subtle">点击「运行三组实验」现场计算。结果单独保存，不改动工作台资源。</p></section>`}
 <section class="panel">${title('book','公开数据集验证计划',tag('尚未跑分','neutral'))}<div class="experiments">${[['FUNSD','表单图像预处理与分块，后续对接 OCR 和实体标注。'],['DocVQA','文档图像与问答关联，后续核验多任务共享产物。'],['BEIR-SciDocs','科学文献分块与检索，后续按官方相关性标注评测。']].map(([n,d])=>`<article><h3>${n}</h3><p>${d}</p></article>`).join('')}</div></section>`
}
function diff(i){
 const t=report.tests[i]
 show(scenes[t.scenario]+' · 逐节点核验',`<p>预热任务用时 ${ms(t.warm)}。逐项对照全量参考的节点键和输出校验值。文件缓存只做整份查找。</p>`+
 table(['节点','全量加工','文件 Hash 缓存','依赖感知复用'],t.rows[0].nodes.map((n,j)=>[n.name,...t.rows.map((r,k)=>tag(!r.valid[j]?'错误复用':r.nodes[j].hit?'正确复用':'重新加工',!r.valid[j]?'orange':r.nodes[j].hit?'green':'blue')+'<small>'+short(r.nodes[j].key)+' · '+(k===1?'整份读取':ms(r.nodes[j].ms))+'</small>')])),'','zoom')
}
function metrics(){
 show('指标说明',`<p>每组均有 6 个节点。先按原配置运行一次，再以新请求的全量加工结果为参考。文件缓存仅按文件 SHA-256 读取整套旧产物。依赖感知策略逐节点匹配。</p>${info([
 ['节点复用率','跳过加工的节点数 ÷ 6，含错误复用。'],
 ['有效命中率','正确复用的节点数 ÷ 6。每个节点输出一份资源。'],
 ['复用准确率','正确复用数 ÷ 总复用数。没有复用时记为 —。'],
 ['错误复用率','不兼容复用数 ÷ 总复用数。'],
 ['一致性','每个节点同时核对依赖键和输出摘要。配置不同但数值碰巧相同也按不兼容处理。'],
 ['加工耗时','本次新计算节点耗时之和，含校验。局部重建时即增量加工时间。'],
 ['计算减少率','1 − 本策略加工耗时 ÷ 全量加工耗时。结果可为负。'],
 ['任务用时','从已登记文件进入调度到内存中产物就绪的总时间，不含导入、持久化、页面绘制和离线对照。']
 ])}<p>计时低于显示精度时以 &lt;0.01 ms 表示。多轮模式以各策略耗时中位数计算减少率。任一轮不兼容则该节点不通过。导出 JSON 保留每轮结果。存在误用时，省下的计算无效。该实验不测语义准确率。</p>`)
}

function render(){
 header()
 app.innerHTML=({home,library,bench,history,supply:screen})[page]()+`<footer><span>${ico('db',15)}课题五 · 张量资源复用与按需供给　/　${persistent?'本地存储':'仅本次会话'} </span><span>V4 · 生成需单独执行　${btn('about','模型与数据说明','gateBtn')}</span></footer>`
 if(page==='supply')mount(run,outputs,current());else paint()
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
 if(src.sample===0)return '温度'
 const t=outputs[2].data[0]||''
 return t.match(/^[a-z0-9]+/i)?.[0]||Array.from(t).slice(0,2).join('')
}
async function start(demo=false){
 err='';tab=image()&&src.sample===0&&c.grid===4?9:0
 const t=performance.now()
 try{
  const prior=tasks.find(r=>r.src===src.hash&&!r.failed)
  const policy=await api('status')
  const res=await execute(src,c,cache,io,{full:full||!policy.reuse,prior})
  res.run.policy=policy.version
  res.run.forcedByPolicy=!policy.reuse
  res.run.full=full
  await api('register',{run:res.run})
  run=res.run;run.demo=demo;outputs=res.outputs
  if(prior)run.previous={ms:prior.ms,hits:prior.hits,id:prior.id,config:describe(prior.mode,prior.c)}
  query=defaultQuery()
  sources.set(src.hash,src);tasks.unshift(run)
  await persist({sources:[src],tasks:[run],nodes:[...res.pending.values()]})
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
 page=name;render();window.scrollTo({top:0})
}
function perform(fn=()=>{}){
 return operate('正在匹配与加工…',async()=>{
  await fn();await start();go('home')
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
 const [id,v]=a.split(':'),i=+v
 if(id==='close')return modal.close()
 if(id==='guide'||id==='about')return guide()
 if(id==='screen')return (document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen()).catch(()=>notify('当前窗口不支持全屏，请使用浏览器全屏模式。'))
 if(id==='nav'){modal.close();go(v);return}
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
  })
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
  notify(keys.length?'已隔离 '+keys.length+' 个产物，运行可重建':'已登记审核反馈');return
 }
 if(id==='delete')return show('移除该来源',`<p>将从当前浏览器移除「${escape(sources.get(v).name)}」及其全部加工产物、任务与实验记录。无法撤销。</p>`,btn('close','取消','secondary')+btn('confirmDelete:'+v,'确认移除','primary'))
 if(id==='confirmDelete'){modal.close();return removeSource(v)}
 if(id==='more'){limit+=36;$('#catalog').innerHTML=catalog();return}
 if(id==='metrics')return metrics()
 if(id==='protocol')return show('课题五 · 演示验证范围',`<p>当前对照覆盖方案第 3.5、4.3 和 4.4 节的三类变化与三种策略。默认样例是合成数据，也可以换成自己的文件。点「逐节点核验」检查错误复用发生的位置。</p><p>第 4.2 节的三个公开数据集列为验证计划。平台尚未下载全量数据、接入真实 OCR、图文问答或官方相关性标注。单文件加工记录不能作为公开数据集跑分。</p>`,btn('metrics','查看指标说明','primary'))
 if(id==='benchmark')return operate('正在独立运行三组对照…',async()=>{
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
  reports.unshift(report);await persist({experiments:[report]});render();notify('已完成三组对照与逐节点核验')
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
 if(k||t.id==='force'){
  if(k)c={...c,[k]:typeof c[k]==='number'?+t.value:t.value}
  else full=t.checked
  err='';await check();render()
 }else if(t.id==='upload')upload(t.files[0])
 else if(t.id==='rounds')rounds=+t.value
 else if(t.id==='report'){report=reports.find(r=>r.id===t.value);render()}
 else if(t.id==='kind'||t.id==='sort'){if(t.id==='kind')filter=t.value;else sort=t.value;limit=36;render()}
 else if(t.id==='verdict')$('#feedbackNote').textContent=t.value==='ok'?'反馈将保存在这条任务记录中。':'确认后将移除该节点与所有下游版本的产物。历史记录会保留，原文件不变。'
})
document.addEventListener('dragover',e=>{e.preventDefault();if(!modal.open)document.body.classList.add('drag')})
document.addEventListener('dragleave',e=>{if(!e.relatedTarget)document.body.classList.remove('drag')})
document.addEventListener('drop',e=>{e.preventDefault();document.body.classList.remove('drag');if(!modal.open)upload(e.dataTransfer.files[0])})
document.addEventListener('fullscreenchange',header)
async function init(){
 try{
  const [s,a,r,b]=await openDB()
  s.forEach(x=>sources.set(x.hash,x));a.forEach(x=>cache.set(x.key,x))
  tasks.push(...r.sort((x,y)=>y.started-x.started));reports.push(...b.sort((x,y)=>y.time-x.time))
  report=reports[0]
 }catch{persistent=false}
 if(tasks.length){restore(tasks[0]);await check()}
 else{
  src=await sample('image',0);c=defaults(src.mode)
  await start(true)
  if(!err){c={...c,feature:64};await start(true)}
 }
 render()
}
app.innerHTML='<div class="preparing"><img src="./logo.svg" width="46" alt="">正在准备张量工作台…</div>'
init().catch(e=>{app.innerHTML='<div class="preparing">初始化失败 · '+escape(e.message)+'<a href="./">刷新重试</a></div>'})

