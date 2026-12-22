import {api,browserMode} from './supply.mjs'
import {dataset,replay,mapWords} from './dataset.mjs'
import {allocate} from './planner.mjs'
import {io,npy} from './io.mjs'
import {digest,execute,defaults} from './pipeline.mjs'
import {zipSync,unzipSync} from './vendor/fflate.mjs'
const $=s=>document.getElementById('h'+s)
const encode=s=>new TextEncoder().encode(JSON.stringify(s,null,2))
const b64=b=>new Promise((ok,no)=>{const f=new FileReader();f.onload=()=>ok(f.result.split(',')[1]);f.onerror=no;f.readAsDataURL(b)})
function save(name,data){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([data]));a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000)}
export const hub=()=>`<section class="panel sectionGap" id="hpanel">
<div class="bar"><h2>图文实验室</h2><button id="hback">返回工作台</button></div>
<p id="hsource"></p><div role="status" id="hmsg">${browserMode?'请先选择操作，数据在当前浏览器保存与计算。':'请先选择操作。数据仅在浏览器和本机服务间传递。'}</div>
<div class="hcols">
<article><h3>文档识别与图文对齐</h3>
<p>当前图片可用本地 OCR，也可从右侧载入官方标注。图块使用原图 4 × 4 相对坐标。</p>
<button id="hocr" ${browserMode?'disabled title="需要本地 OCR 服务"':''}>识别当前图片${browserMode?' · 需本地服务':''}</button> <button id="hpair">导入同名 JSON</button><input hidden type=file id="hjson" accept=".json">
<canvas id="hcanvas" hidden></canvas><textarea rows=5 id="htext" placeholder="识别后可校对，也可粘贴文本"></textarea>
<button id="huse">使用文本工具</button> <button id="hexport">导出坐标与张量</button>
<p id="hdesc"></p></article>
<article><h3>FUNSD 公开数据回放</h3>
<p>选择官方 dataset.zip，直接读取测试集。标注只用于定位与对齐，五组对照使用原始图像。</p>
<input type=file id="hzip" accept=".zip"><p><select id="hpage"></select> <button id="hpreview">预览标注</button> <button id="himage">使用图像工具</button></p>
<select id="hlimit"><option value=5>前 5 页</option><option value=50>全部 50 页</option></select>
<button id="hbench">运行五组实验</button> <button id="hstop">停止</button>
<p><button id="hreport">查看随包实测</button> <button id="hdownload">下载明细</button></p>
<p>每页执行重复、修改尺寸、更换模型。每种情况测一次，展示跨页分位数。</p></article>
</div><div id="hresults"></div>
<div class="hcols"><article><h3>${browserMode?'浏览器归档与导出':'跨浏览器归档'}</h3>
<p>${browserMode?'把当前原件、任务清单和各节点结果打包保存在本浏览器，可查询、恢复或下载 ZIP。浏览器之间不自动同步。':'把工作台当前原件、任务清单和各节点产物打包保存到本机服务。可搜索并恢复原件，或下载独立 ZIP。'}</p>
<button id="harchive">归档当前任务</button> <button id="hlocal">下载当前包</button>
<p><input id="hquery" placeholder="文件名关键词"> <button id="hfind">查找</button></p><div id="hlist"></div></article>
<article><h3>存储预算下的保留建议</h3>
<p>按当前浏览器的任务历史，为每份来源最多选取一条工具调用流程，按步骤从头保留结果，优先保留累计计算收益较高的中间结果。不会删除已有文件。</p>
<input type=number min="0" step="0.1" value="10" id="hmb"> MiB <button id="hchoose">计算方案</button>
<p id="hbudget"></p><button id="hplan">导出方案</button> <button id="hpack">下载建议张量</button></article></div>
<article><h3>本地模型特征导出</h3><p>按工作台文本块或图片区域生成向量。需要已配置的本地 Sentence Transformers 文本或视觉模型，默认不下载权重。线上演示可在张量资源中导出内置编码器产生的 NPY。</p><button id="hembed" ${browserMode?'disabled title="需要本地模型服务"':''}>生成并导出 NPY${browserMode?' · 需本地服务':''}</button></article>
<article><h3>缓存耗时调优（独立于 RSI）</h3><p>按时间划分历史任务，统计命中节点的校验成本和首次计算耗时。仅对证据充分且留出集估算通过的候选开放发布。发布后重新执行工作台任务生效。</p>
<button id="hpropose">生成并评估候选</button> <button id="hpublish" disabled>人工发布</button> <button id="hrollback">回滚上一版</button><pre id="heval"></pre></article></section>`
export function openHub({run,src,cache,tasks,upload,go,ready}){
 let ds,doc,report,stop=false,plan,candidate,busy=false
 const say=s=>{if($('msg'))$('msg').textContent=s}
 const bind=(id,fn)=>$(id).onclick=async()=>{if(busy)return say('正在执行，请等待或停止回放')
 busy=true;try{await fn()}catch(e){say(e.message)}finally{busy=false}}
 $('source').textContent='工作台来源 · '+src.name+'　'+(ready?'任务 '+run.id:'当前配置未运行')
 $('back').onclick=()=>go('home')
 $('stop').onclick=()=>{stop=true}
 bind('embed',async()=>{
  if(!ready)throw Error('请先在图文处理页面运行任务')
  const output=i=>cache.get(run.steps[i].key).output
  const inputs=[]
  if(src.mode==='text')inputs.push(...output(2).data)
  else{
   const {data,shape:[n,h,w]}=output(3),canvas=document.createElement('canvas')
   canvas.width=w;canvas.height=h
   const ctx=canvas.getContext('2d')
   for(let k=0;k<n;k++){
    const frame=ctx.createImageData(w,h)
    for(let j=0;j<h*w;j++){
     for(let t=0;t<3;t++)frame.data[j*4+t]=data[(k*w*h+j)*3+t]*255
     frame.data[4*j+3]=255
    }
    ctx.putImageData(frame,0,0);inputs.push(canvas.toDataURL().split(',')[1])
   }
  }
  let values=[],model
  for(let j=0;j<inputs.length;j+=32){
   say('本地模型编码 '+(j+1)+' / '+inputs.length)
   const r=await api('embeddings',{mode:src.mode,inputs:inputs.slice(j,j+32)})
   model=r.model;values.push(...r.values)
  }
  const shape=[values.length,values[0].length]
  save('embeddings.zip',zipSync({'features.npy':new Uint8Array(await npy({shape,dtype:'float32',data:Float32Array.from(values.flat())}).arrayBuffer()),'manifest.json':encode({model,shape,run})}))
  say('已导出 '+shape.join(' × ')+' 特征')
 })
 function draw(file,img,mapped,origin){
  doc={file,mapped,origin};const c=$('canvas'),g=c.getContext('2d')
  c.hidden=false;c.width=img.width;c.height=img.height;g.drawImage(img,0,0)
  g.strokeStyle='#1462ddaa';g.lineWidth=Math.max(1,c.width/650)
  for(const w of mapped.words){let [x,y,r,b]=w.box;g.strokeRect(x,y,r-x,b-y)}
  g.strokeStyle='#ef9414';for(let i=0;i<4;i++)for(let j=0;j<4;j++)g.strokeRect(c.width*i/4,c.height*j/4,c.width/4,c.height/4)
  $('text').value=mapped.words.map(w=>w.text).join(' ')
  $('desc').textContent=origin+' · '+file.name+' · '+mapped.words.length+' 个框，忽略 '+mapped.invalid+' 个非法框。修改正文不改变原始坐标。'
  img.close();say('已载入 '+file.name)
 }
 async function showPage(){if(!ds)throw Error('请先导入 ZIP')
 const {src:s,mapped}=await ds.get(+$('page').value);draw(s.file,await createImageBitmap(s.file),mapped,'FUNSD 标注')}
 $('zip').onchange=async()=>{try{ds=null;ds=await dataset($('zip').files[0]);$('page').replaceChildren(...ds.ids.map((k,i)=>new Option(k.split('/').pop(),i)));await showPage()}catch(e){say(e.message)}}
 bind('preview',showPage)
 bind('image',async()=>{if(!ds)throw Error('请先载入数据集');await upload((await ds.get(+$('page').value)).src.file)})
 $('ocr').disabled=$('pair').disabled=src.mode!=='image'
 bind('ocr',async()=>{
 say('正在本地识别，首次会加载模型…')
 const r=await api('ocr',{name:src.name,file:await b64(src.file)})
 const im=await createImageBitmap(src.file)
 draw(src.file,im,mapWords(r.form,im.width,im.height,4),r.hit?'OCR 复用':'OCR 新识别')})
 $('pair').onclick=()=>$('json').click()
 $('json').onchange=async()=>{try{let f=$('json').files[0]
 if(f.name.split('.').slice(0,-1).join('.')!==src.name.split('.').slice(0,-1).join('.'))throw Error('标注名和图片名不匹配')
 const im=await createImageBitmap(src.file);draw(src.file,im,mapWords(JSON.parse(await f.text()).form,im.width,im.height,4),'手工导入')}catch(e){say(e.message)}}
 bind('use',()=>{if(!$('text').value.trim())throw Error('请先提供文字');return upload(new File([$('text').value],(doc?.file.name||'校对')+'.txt',{type:'text/plain'}))})
 bind('export',async()=>{
 if(!doc?.mapped.words.length)throw Error('当前没有有效坐标')
 let w=doc.mapped.words,files={'mapping.json':encode({...doc.mapped,origin:doc.origin,file:doc.file.name,source:await digest(await doc.file.arrayBuffer())}),'edited.txt':new TextEncoder().encode($('text').value)}
 for(const [key,n,data] of [['boxes',4,w.flatMap(x=>x.box)],['links',2,w.flatMap((x,i)=>[i,x.patch])]])
 files[key+'.npy']=new Uint8Array(await npy({dtype:'int32',shape:[w.length,n],data:Int32Array.from(data)}).arrayBuffer())
 save('alignment.zip',zipSync(files))})
 function render(r){
 report=r
 const box=$('results');box.replaceChildren()
 const h=document.createElement('p');h.textContent=r.pages.length+' 页 · '+r.errors.length+' 个错误 · '+r.rows.length+' 条测量，单位 ms。校准单列。';box.append(h)
 const t=document.createElement('table');box.append(t)
 for(const row of [['变化','方法','一致页数','错误命中','P50','P95','校准 P50'],...r.summary.map(s=>[({repeat:'重复',params:'尺寸',model:'模型'})[s.scene],s.method,s.correct+'/'+s.n,s.wrong,...[s.p50,s.p95,s.calibration].map(v=>v.toFixed(2))])]){
 const tr=t.insertRow();for(const value of row)tr.insertCell().textContent=value}
 say(h.textContent)}
 bind('bench',async()=>{if(!ds)throw Error('先选择官方 ZIP 文件')
 stop=false;render(await replay(ds,+$('limit').value,i=>say('已回放 '+i+' 页'),()=>stop||!$('panel')))})
 bind('report',async()=>render(await api('published')))
 bind('download',()=>{if(!report)throw Error('请先运行或打开实测记录');save('benchmark.json',encode(report))})
 async function pack(keys,extra){
 for(const key of keys){const a=cache.get(key)
 if(!a)throw Error('张量已失效，请重新运行任务')
 const o=a.output;extra[key+(o.shape?'.npy':'.json')]=o.shape?new Uint8Array(await npy(o).arrayBuffer()):encode(o.data)}
 return zipSync(extra,{level:1})}
 async function bundle(){
 if(!ready)throw Error('请在工作台运行当前配置')
 return pack(run.steps.map(x=>x.key),{'manifest.json':encode(run),'source.bin':new Uint8Array(await src.file.arrayBuffer())})}
 bind('local',async()=>save('task.zip',await bundle()))
 bind('archive',async()=>{let bytes=await bundle();if(bytes.length>67000000)throw Error('归档较大，请改用本地下载')
 await api('archive',{file:await b64(new Blob([bytes]))});say('已按当前任务归档');await list()})
 async function list(){let a=(await api('assets',{search:$('query').value})).filter(x=>x.kind==='bundle')
 const box=$('list');box.textContent='找到 '+a.length+' 份归档'
 for(let x of a){let p=document.createElement('p');p.textContent=x.name+' · '+x.meta.task+' '
 for(const label of ['恢复原件','下载']){const b=document.createElement('button');b.textContent=label;b.onclick=async()=>{try{
 let bytes=Uint8Array.from(atob((await api('restore',{id:x.id})).file),v=>v.charCodeAt(0))
 if(label==='下载')return save('archive.zip',bytes)
 const raw=unzipSync(bytes,{filter:e=>e.name==='source.bin'&&e.originalSize<=67108864})['source.bin']
 if(!raw||await digest(raw)!==x.meta.source)throw Error('原件校验失败')
 await upload(new File([raw],x.name))
 }catch(e){say(e.message)}};p.append(b)}box.append(p)}}
 bind('find',list)
 bind('choose',()=>{plan=allocate(tasks,cache,Number($('mb').value)*1048576)
 $('budget').textContent='预计数据体 '+(plan.bytes/1048576).toFixed(3)+' MiB，历史加权收益 '+plan.value.toFixed(2)+' ms。'+plan.picks.map(x=>x.name+' → '+x.end).join('，')})
 bind('plan',()=>{if(!plan)throw Error('请先计算方案');save('allocation.json',encode(plan))})
 bind('pack',async()=>{if(!plan)throw Error('请先计算方案');save('selected.zip',await pack(plan.picks.flatMap(x=>x.keys),{'plan.json':encode(plan)}))})
 for(const id of ['propose','publish','rollback'])bind(id,async()=>{
 if(id!=='propose'&&!confirm('确认变更本机策略？'))return
 let r=await api('strategy',{op:id,version:candidate})
 candidate=r.candidate;$('publish').disabled=!r.passed;$('eval').textContent=JSON.stringify(r,null,2);say(r.message)})
}
