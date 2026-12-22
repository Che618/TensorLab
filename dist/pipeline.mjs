// Browser / Node shared deterministic pipeline. Content and operator identities are separate.
import {extensions} from './extensions.mjs'
const enc = new TextEncoder()
export const uid=()=>crypto.randomUUID().split('-')[0].toUpperCase()
export const digest=async data=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',
 typeof data==='string'?enc.encode(data):data)),n=>n.toString(16).padStart(2,'0')).join('')
export const defaults=mode=>mode==='image'?{width:512,fit:'keep',grid:4,feature:32,end:6}:{size:96,split:'fixed',token:'unicode',feature:1,end:6}
export const change=(mode,c,scenario)=>{
 let d={...c}
 if(scenario==='params'){
   if(mode==='image')d.width=c.width===512?256:512
   else d.size=c.size===96?48:96
 }else if(scenario==='model')d.feature=mode==='image'?(c.feature===36?64:36):(c.feature===3?1:3)
 return d
}
export const model=(mode,f)=>mode==='image'?(f===36?'HOG · 36 维':'Patch PCA · '+f+' 维'):f===3?'LSA · 最多 16 维':f===1?'TF-IDF · 单字词':'TF-IDF · 字词与双词组'
export const stages=(mode,c)=>{
 const image=mode==='image'
 const spec=image?[
  ['图像解码','RGB 解码器','1.0',{},[]],
  ['图像预处理','双线性缩放','1.0',{width:c.width,fit:c.fit},[0]],
  ['区域切分','规则网格','1.0',{grid:c.grid},[1]],
  ['像素编码','RGB / 255','1.0',{},[1,2]],
  ['视觉特征提取',model(mode,c.feature),c.feature===36?'1.0':'1.0.32d63e52',{dimensions:c.feature},[3]],
  ['建立索引','区域余弦索引','1.0',{},[2,4]]
 ]:[
  ['文档解析','文本解析器','1.0',{},[]],
  ['文本清洗','NFKC 规范化','1.0',{},[0]],
  ['文本分块','字符分块','1.0',{size:c.size,split:c.split},[1]],
  ['文本编码',c.token==='unicode'?'Unicode 编码':'UTF-8 编码','1.0',{token:c.token},[2]],
  ['文本特征提取',model(mode,c.feature),c.feature===3?'2.0':'1.0',{order:c.feature===3?1:c.feature},[3]],
  ['建立索引','文本余弦索引','1.0',{},[2,4]]
 ]
 return spec.slice(0,c.end).map(([name,op,version,params,parents],i)=>{
   const plugin=extensions[mode]?.[i]
   if(plugin){
     if(!plugin.version||!plugin.name||typeof plugin.run!=='function')throw Error('扩展算子缺少名称、版本或执行方法')
     op=plugin.name;version=plugin.version;params={...params,extension:plugin.options||{}}
   }
   return {i,name,op,version,params,parents}
 })
}
export async function plan(src,c){
 const list=stages(src.mode,c)
 for(const s of list){
  s.inputs=s.parents.length?s.parents.map(j=>list[j].key):[src.hash]
  s.key=await digest(JSON.stringify([src.mode,s.op,s.version,s.params,s.inputs]))
 }
 return list
}
const tensor=(data,shape,axes,description,extra={})=>({data,shape,axes,description,dtype:data.constructor.name.replace('Array','').toLowerCase(),...extra})
const plain=(data,description)=>({data,description,dtype:'文本'})
function chunks(text,c){
 const out=[]
 for(const part of c.split==='paragraph'?text.split(/\n+/):[text]){
  const chars=Array.from(part)
  for(let i=0;i<chars.length;i+=c.size){
   const segment=chars.slice(i,i+c.size).join('').trim()
   if(segment)out.push(segment)
  }
 }
 if(out.length>10000)throw Error('分块超过 10,000 个。请增大块长或按章节导入。')
 return {data:out,dtype:'文本块',description:'保留原文顺序，按 Unicode 字符计数。每块最多 '+c.size+' 字。'}
}
function tokenIDs(blocks,token){
 const rows=blocks.map(t=>token==='unicode'?Array.from(t,v=>v.codePointAt(0)+1):Array.from(enc.encode(t),x=>x+1))
 const lengths=rows.map(x=>x.length),L=Math.max(...lengths)
 const a=new Uint32Array(rows.length*L)
 rows.forEach((r,i)=>a.set(r,i*L))
 return tensor(a,[rows.length,L],['B · 文本块','L · 序列位置'],(token==='unicode'?'Unicode 码点':'UTF-8 字节')+' 加 1。0 为右侧补齐，lengths 记录有效长度。仅用于本地编码，不计费。',{lengths,token})
}
function terms(text,order){
 const t=text.toLowerCase().match(/\p{Script=Han}|[a-z0-9]+|[^\s]/gu) || []
 return order===1?t:t.concat(t.slice(1).map((v,i)=>t[i]+'·'+v))
}
function unit(a){
 let ss=0
 for(const v of a)ss+=v*v
 if(ss)for(let i=0;i<a.length;i++)a[i]/=Math.sqrt(ss)
 return a
}
function vector(t,dict,idf){
 const a=new Float32Array(idf.length)
 for(const v of t){const i=dict.get(v);if(i!==undefined)a[i]++}
 for(let i=0;i<a.length;i++)if(a[i])a[i]=(1+Math.log(a[i]))*idf[i]
 return unit(a)
}
function textFeature(ids,c){
 const tokens=ids.lengths.map((l,i)=>{
  const seq=Array.from(ids.data.slice(i*ids.shape[1],i*ids.shape[1]+l),x=>x-1)
  return terms(ids.token==='unicode'?String.fromCodePoint(...seq):new TextDecoder().decode(new Uint8Array(seq)),c.feature)
 })
 const df=new Map()
 for(const row of tokens)for(const word of new Set(row))df.set(word,1+(df.get(word)||0))
 const vocab=[...df.keys()].sort((a,b)=>df.get(b)-df.get(a)).slice(0,1024)
 const D=vocab.length,B=tokens.length,dict=new Map(vocab.map((s,i)=>[s,i]))
 const idf=vocab.map(v=>Math.log((B+1)/(df.get(v)+1))+1)
 const a=new Float32Array(B*D)
 tokens.forEach((t,i)=>a.set(vector(t,dict,idf),i*D))
 return tensor(a,[B,D],['B · 文本块','D · 词表特征'],'在当前文档上拟合 TF-IDF。对数词频、平滑 IDF、L2 归一化。词表最多 1024 维，仅在本篇内比较。',{vocab,idf,order:c.feature})
}
export function pixels(data,h,w){
 return tensor(data,[h,w,3],['H · 高度','W · 宽度','C · 红绿蓝'],'8 位 RGB 像素，行优先，左上角为原点。透明区域合成到白色。')
}
function resize(src,c){
 const [h,w]=src.shape,W=c.width,H=c.fit==='center'?W:Math.max(64,Math.min(1536,Math.round(W*h/w/64)*64))
 const a=new Uint8Array(H*W*3),sw=c.fit==='center'?Math.min(h,w):w,sh=c.fit==='center'?sw:h
 for(let y=0;y<H;y++){
  const sy=Math.min(h-1,Math.max(0,(h-sh)/2+(y+.5)*sh/H-.5)),y0=Math.floor(sy),y1=Math.min(h-1,y0+1),dy=sy-y0
  for(let x=0;x<W;x++){
   const sx=Math.min(w-1,Math.max(0,(w-sw)/2+(x+.5)*sw/W-.5)),x0=Math.floor(sx),x1=Math.min(w-1,x0+1),dx=sx-x0
   for(let k=0;k<3;k++){
    const d=src.data
    a[(y*W+x)*3+k]=Math.round((1-dy)*((1-dx)*d[(y0*w+x0)*3+k]+dx*d[(y0*w+x1)*3+k])+dy*((1-dx)*d[(y1*w+x0)*3+k]+dx*d[(y1*w+x1)*3+k]))
   }
  }
 }
 const r=pixels(a,H,W)
 r.description=(c.fit==='center'?'居中裁剪为正方形':'保留全图，高度对齐到 64 的倍数，范围 64–1536 px')+'，双线性缩放。RGB 归一化在像素编码阶段完成。'
 return r
}
function patches(src,n){
 const h=src.shape[0]/n,w=src.shape[1]/n
 const a=new Int32Array(n*n*4)
 for(let j=0;j<n;j++)for(let i=0;i<n;i++)a.set([i*w,j*h,(i+1)*w,(j+1)*h],(j*n+i)*4)
 return tensor(a,[n*n,4],['P · 区域编号','4 · x₀, y₀, x₁, y₁'],'预处理图的像素坐标。左上角为原点，右下界不含端点。')
}
function encodeImage(src,p){
 const w=p.data[2],h=p.data[3],a=new Float32Array(src.data.length)
 let b=0
 for(let i=0;i<p.data.length;i+=4)for(let j=0;j<h;j++){
  const start=((p.data[i+1]+j)*src.shape[1]+p.data[i])*3
  for(let t=0;t<w*3;t++)a[b++]=src.data[start+t]/255
 }
 return tensor(a,[p.shape[0],h,w,3],['P · 区域','h · 块高','w · 块宽','C · RGB'],'像素值除以 255，范围 [0, 1]。每个图块作为一个输入样本，通道在末轴。')
}
function visualFeature(x,D,weights){
 if(!weights||weights.length!==65*192)throw Error('视觉模型参数不完整，请刷新后重新运行。')
 const [P,h,w]=x.shape,a=new Float32Array(P*D)
 for(let i=0;i<P;i++){
  const v=new Float64Array(192)
  let off=i*h*w*3
  for(let y=0;y<h;y++)for(let j=0;j<w;j++){
   const bin=(Math.floor(y*8/h)*8+Math.floor(j*8/w))*3
   for(let k=0;k<3;k++)v[bin+k]+=x.data[off++]
  }
  for(let k=0;k<192;k++)v[k]=v[k]*64/(h*w)-weights[k]
  for(let d=0;d<D;d++){
   let dot=0
   for(let k=0;k<192;k++)dot+=v[k]*weights[(d+1)*192+k]
   a[i*D+d]=dot
  }
  unit(a.subarray(i*D,(i+1)*D))
 }
 return tensor(a,[P,D],['P · 图像块','D · 主成分'],'每块提取 8 × 8 个 RGB 均值，中心化后投影至前 '+D+' 个主成分，再做 L2 归一化。权重只在三张合成配图上拟合，描述局部色彩与布局。')
}
function buildIndex(blocks,feature,mode){
 const n=feature.shape[0]
 return {dtype:'索引',description:'行号关联分块和特征矩阵。查询时按余弦相似度精确扫描。',data:Array.from({length:n},(_,row)=>({row,source:mode==='image'?Array.from(blocks.data.subarray(row*4,row*4+4)):blocks.data[row]}))}
}
export function search(index,f,query){
 const [n,D]=f.shape,isText=typeof query==='string'
 let q=isText?vector(terms(query.normalize('NFKC'),f.order),new Map(f.vocab.map((s,i)=>[s,i])),f.idf):f.data.subarray(query*D,(query+1)*D)
 if(f.basis)q=latentVector(q,f.basis)
 if(!q.some(Boolean))return []
 return index.data.map(({row,source})=>{
  let score=0
  for(let j=0;j<D;j++)score+=q[j]*f.data[row*D+j]
  return {row,source,score}
 }).filter(r=>isText?r.score>0:r.row!==query).sort((a,b)=>b.score-a.score).slice(0,3)
}
async function processNode(i,src,c,o,io){
 const plugin=extensions[src.mode]?.[i]
 if(plugin)return plugin.run(stages(src.mode,c)[i].parents.map(j=>o[j]),stages(src.mode,c)[i].params)
 if(!i)return io.decode(src)
 if(i===5)return buildIndex(o[2],o[4],src.mode)
 if(src.mode==='image'){
  if(i===1)return resize(o[0],c)
  if(i===2)return patches(o[1],c.grid)
  if(i===3)return encodeImage(o[1],o[2])
  if(c.feature===36)return gradients(o[3])
  return visualFeature(o[3],c.feature,await io.weights())
 }
 if(i===1)return plain(o[0].data.normalize('NFKC').replace(/\r\n?/g,'\n').replace(/[\u0000-\u0009\u000b-\u001f\u200b\ufeff]+/g,' ').replace(/[ \u00a0]+/g,' ').replace(/\n{3,}/g,'\n\n').trim(),'统一 Unicode 与换行，去除控制字符并合并多余空格。')
 if(i===2)return chunks(o[1].data,c)
 if(i===3)return tokenIDs(o[2].data,c.token)
 return c.feature===3?latent(textFeature(o[3],{...c,feature:1})):textFeature(o[3],c)
}
export function gate(out){
 if(!out?.data?.length||typeof out.data==='string'&&!out.data.trim())throw Error('未提取到有效内容。扫描件需要先做 OCR，或直接按图片导入。')
 if(out.shape){
  if(out.shape.some(n=>!Number.isInteger(n)||n<1)||out.data.length!==out.shape.reduce((a,b)=>a*b,1))throw Error('张量维度与数据长度不匹配。')
  if(out.dtype==='float32')for(const x of out.data)if(!Number.isFinite(x))throw Error('张量包含非有限值。')
 }
 return out
}
async function fingerprint(out){
 const {data,...meta}=out
 return digest(JSON.stringify(meta)+await digest(ArrayBuffer.isView(data)?data:JSON.stringify(data)))
}
export function invalidate(cache,key){
 const bad=new Set([key])
 let count=0
 do{
  count=bad.size
  for(const a of cache.values())if((bad.has(a.via)||a.inputs.some(k=>bad.has(k))))bad.add(a.key)
 }while(count!==bad.size)
 for(const k of bad)cache.delete(k)
 return bad
}
export function compatible(a,s){
 return !!(a?.validated&&a.output?.data?.length&&a.checksum?.length===64&&a.key===s.key&&a.version===s.version&&a.inputs?.length===s.inputs.length&&a.inputs.every((k,j)=>k===s.inputs[j]))
}
export async function execute(src,c,cache,io,{full=false,prior,onStep,adaptive=false,profile=new Map(),specification,threshold=1.25,convert=false}={}){
 const start=performance.now(),task=uid(),spec=specification??await plan(src,c)
 const steps=[],outputs=[],pending=new Map(),started=Date.now()
 for(const s of spec){
  const t=performance.now(),i=s.i
  const candidate=full?null:cache.get(s.key)
  const available=compatible(candidate,s)&&s.parents.every(j=>steps[j].trusted)
  const stats=profile.get(s.key)||{read:[],build:[]}
  const median=a=>a.length?[...a].sort((a,b)=>a-b)[Math.floor(a.length/2)]:null
  const read=median(stats.read),build=median(stats.build)??candidate?.build
  const cheaper=adaptive&&available&&stats.read.length>=3&&build>0&&read>threshold*build+.2
  const hit=available&&!cheaper&&await fingerprint(candidate.output)===candidate.checksum
  const prev=prior?.steps?.[i]
  let reason=cheaper?'历史校验开销高于重算，重新生成并比对摘要':hit?'依赖与内容摘要均通过':available?'缓存摘要不一致，已重建':full?'已选择重新执行全部步骤':prev&&prev.key===s.key?'缺失、隔离或上游已重建':s.parents.some(j=>!steps[j].trusted)?'上游产物已变更或缺失':prev&&prev.op!==s.op?'处理模型或工具已切换':prev?'工具参数变化':'未找到兼容产物'
  let a
  try{
   if(hit)a={...candidate,hits:candidate.hits+1}
   else{
    let converted=null
    if(convert&&!full&&!candidate&&i===3&&src.mode==='text'&&steps[2].trusted&&!extensions.text?.[3]){
     const alt={...c,end:4,token:c.token==='utf8'?'unicode':'utf8'}
     const spec=(await plan(src,alt))[3],old=cache.get(spec.key)
     if(compatible(old,spec)&&await fingerprint(old.output)===old.checksum){
      const o=old.output,values=o.lengths.map((n,j)=>{
       const seq=o.data.slice(j*o.shape[1],j*o.shape[1]+n).map(x=>x-1)
       return alt.token==='utf8'?new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(Uint8Array.from(seq)):String.fromCodePoint(...seq)
      })
      if(values.length===outputs[2].data.length&&values.every((v,j)=>v===outputs[2].data[j])){
       converted=tokenIDs(values,c.token);s.via=spec.key;reason='经原文逐块验证，从 '+alt.token+' 转换至 '+c.token
      }
     }
    }
    const output=gate(converted??await processNode(i,src,c,outputs,io))
    const checksum=await fingerprint(output)
    a={...s,output,checksum,validated:true,created:Date.now(),task,source:src.hash,hits:candidate?.hits||0,build:performance.now()-t}
   }
  }catch(e){e.stage=s.name;e.passed=i;throw e}
  outputs.push(a.output)
  pending.set(s.key,a)
  const elapsed=performance.now()-t
  const samples=hit?stats.read:stats.build
  samples.push(elapsed);if(samples.length>9)samples.shift()
  if(cheaper)stats.read=[]
  profile.set(s.key,stats)
  const trusted=hit||!!(cheaper&&candidate.checksum===a.checksum)
  steps.push({...s,checksum:a.checksum,ms:elapsed,hit,trusted,reason,estimatedRead:read,estimatedBuild:build,origin:a.task,shape:a.output.shape,dtype:a.output.dtype,build:a.build})
  onStep?.(i,hit)
 }
 for(const [k,a] of pending)cache.set(k,a)
 const run={id:task,started,src:src.hash,name:src.name,mode:src.mode,c:{...c},full,threshold,steps,hits:steps.filter(x=>x.hit).length,ms:performance.now()-start,work:steps.reduce((n,x)=>n+(x.hit?0:x.ms),0)}
 return {run,outputs,pending}
}
export function score(run,ref){
 const valid=run.steps.map((s,i)=>s.key===ref.steps[i].key&&s.checksum===ref.steps[i].checksum)
 const wrong=valid.filter((v,i)=>!v&&run.steps[i].hit).length
 const hits=run.hits
 return {ms:run.ms,work:run.work,hits,correct:hits-wrong,wrong,valid,match:valid.every(Boolean),steps:run.steps.length,accuracy:hits?(hits-wrong)/hits:null,error:hits?wrong/hits:null,saving:ref.work?1-run.work/ref.work:null}
}
export async function compare(src,config,scenario,io){
 const c={...config,end:6},target=change(src.mode,c,scenario)
 const mem=new Map()
 const first=await execute(src,c,mem,io),warm=first.run
 const ref=(await execute(src,target,new Map(),io,{full:true})).run
 const raw=new Map([[src.hash,first]])
 const t=performance.now(),bundle=raw.get(src.hash),old=bundle.run
 const simple={...old,outputs:bundle.outputs,hits:old.steps.length,work:0,steps:old.steps.map(s=>({...s,hit:true,ms:0}))}
 simple.ms=performance.now()-t
 const keyStart=performance.now()
 const exact=await plan(src,target)
 const same=exact.every((s,i)=>s.key===warm.steps[i].key)
 const whole=(await execute(src,target,new Map(mem),io,{full:!same,prior:warm,specification:exact})).run
 whole.ms=performance.now()-keyStart
 const ours=(await execute(src,target,new Map(mem),io,{prior:warm})).run
 const profile=new Map(),adaptiveCache=new Map(mem)
 const clock=performance.now()
 for(let k=0;k<3;k++)await execute(src,c,adaptiveCache,io,{profile})
 const calibration=performance.now()-clock
 const adaptive=(await execute(src,target,adaptiveCache,io,{adaptive:true,profile,prior:warm})).run
 return {scenario,c,target,calibration,warm:warm.ms,rows:[ref,simple,ours,whole,adaptive].map(r=>({...score(r,ref),nodes:r.steps.map(s=>({name:s.name,key:s.key,checksum:s.checksum,ms:s.ms,hit:s.hit,reason:s.reason}))}))}
}

// Truncated SVD by power iteration on X^T X, using sparse rows for the products.
function latent(base){
 const [B,D]=base.shape
 const rows=[]
 for(let i=0;i<B;i++){
  const row=[]
  for(let j=0;j<D;j++)if(base.data[i*D+j])row.push(j,base.data[i*D+j])
  rows.push(row)
 }
 const basis=[]
 const project=(v,b)=>{
  let t=0
  for(let j=0;j<D;j++)t+=v[j]*b[j]
  return t
 }
 for(let k=0;k<Math.min(16,B,D);k++){
  let v=Float64Array.from({length:D},(_,i)=>Math.sin((k+1)*(i+1)*1.34823))
  let ok=true
  for(let it=0;it<10;it++){
   const a=new Float64Array(D)
   for(const r of rows){
    let t=0
    for(let j=0;j<r.length;j+=2)t+=r[j+1]*v[r[j]]
    for(let j=0;j<r.length;j+=2)a[r[j]]+=r[j+1]*t
   }
   for(const b of basis){
    const t=project(a,b)
    for(let j=0;j<D;j++)a[j]-=t*b[j]
   }
   if(project(a,a)<1e-15){ok=false;break}
   v=unit(a)
  }
  if(!ok)break
  basis.push(Array.from(v))
 }
 if(!basis.length)throw Error('有效词项不足，无法拟合 LSA。请尝试更长的文档。')
 const K=basis.length,a=new Float32Array(B*K)
 for(let i=0;i<B;i++)a.set(latentVector(base.data.subarray(i*D,(i+1)*D),basis),i*K)
 return tensor(a,[B,K],['B · 文本块','D · 潜在语义维度'],'基于本篇 TF-IDF 矩阵，用幂迭代近似截断 SVD，最多 16 维。极短文档可能只有一维，检索区分度有限。',{basis,idf:base.idf,vocab:base.vocab,order:base.order})
}
function latentVector(data,basis){
 return unit(Float32Array.from(basis,b=>b.reduce((n,x,i)=>n+x*data[i],0)))
}
function gradients(x){
 const [P,h,w]=x.shape,a=new Float32Array(P*36),g=new Float32Array(h*w)
 for(let p=0;p<P;p++){
  for(let i=0;i<h*w;i++){
   const offset=(p*h*w+i)*3
   g[i]=.299*x.data[offset]+.587*x.data[offset+1]+.114*x.data[offset+2]
  }
  for(let y=1;y<h-1;y++)for(let j=1;j<w-1;j++){
   const i=y*w+j,dx=g[i+1]-g[i-1],dy=g[i+w]-g[i-w]
   const angle=Math.atan2(dy,dx)/Math.PI
   const bin=Math.floor(((angle+1)%1)*9)
   a[p*36+(Math.floor(2*y/h)*2+Math.floor(2*j/w))*9+bin]+=Math.hypot(dx,dy)
  }
  unit(a.subarray(p*36,p*36+36))
 }
 return tensor(a,[P,36],['P · 图像块','D · 区域与梯度方向'],'简化 HOG。每块分成 2 × 2 个单元，按梯度幅度统计 9 个无符号方向，整体做 L2 归一化。纯色图块可能为零向量。')
}

export function summarize(trials){
 const med=xs=>xs.sort((a,b)=>a-b)[Math.floor(xs.length/2)]
 const {scenario,c,target}=trials[0]
 const rows=trials[0].rows.map((row,k)=>{
  const set=trials.map(t=>t.rows[k])
  const valid=row.valid.map((_,j)=>set.every(x=>x.valid[j]))
  const hits=set.reduce((n,x)=>n+x.hits,0),correct=set.reduce((n,x)=>n+x.correct,0)
  return {...row,rounds:set.length,ms:med(set.map(x=>x.ms)),work:med(set.map(x=>x.work)),
   nodes:row.nodes.map((v,j)=>({...v,ms:med(set.map(x=>x.nodes[j].ms))})),
   match:valid.every(Boolean),valid,hits,correct,wrong:hits-correct,
   accuracy:hits?correct/hits:null,error:hits?(hits-correct)/hits:null}
 })
 for(const row of rows)row.saving=rows[0].work?1-row.work/rows[0].work:null
 return {scenario,c,target,warm:med(trials.map(t=>t.warm)),rows,trials}
}
