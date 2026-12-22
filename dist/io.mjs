import {pixels,digest} from './pipeline.mjs'
import {scienceCases,scienceText} from './science.mjs'
export const pictures=['城市主干道','路口行人','滨海公路']
export const examples=[
 ['海洋温盐观测','研究团队沿大陆架布设了十二个观测站，记录海水温度、盐度和采样深度。每个站位均保留原始传感器读数，以便与校准后的温盐剖面逐层对照。\n\n温度传感器在航次开始和结束时分别进行校准。深层海水的温度变化较小，近岸浅层温度则受太阳辐射与潮汐的共同影响。清洗时保留质量标志和仪器编号。\n\n盐度由电导率、温度和压力计算得到。研究人员将观测剖面插值到统一的深度网格，标记缺测值，并比较不同水团之间的盐度差异。\n\n海洋分层结构与季节有关。研究团队根据密度梯度识别混合层边界，并使用相邻站位的温盐剖面核查异常。原始记录与派生变量按航次、站位和时间关联。\n\n本段为合成的科学观测说明，供文档解析与检索演示使用。'],
 ['遥感影像处理','研究区覆盖沿海湿地与城市交界区域，采集两个季节的多光谱遥感影像。先将影像配准到统一坐标系，再使用云掩码排除受遮挡的像元。\n\n在相同空间分辨率下提取红光、近红外和短波红外波段信息。为便于跨时相比较，保留每幅影像的传感器编号、观测时间与校准系数。\n\n湿地变化分析使用归一化植被指数和水体指数。对存在缺测或云覆盖的区域保留缺失掩码，待后续补充影像后再重建受影响的网格。'],
 ['材料热导实验','样品按不同制备温度分组，每组记录材料成分、厚度、质量和表面状态。实验前将样品置于恒温环境，等待温度稳定后开始测量。\n\n热导率由热扩散系数、密度和比热容计算。每次重复测量均保存原始温度曲线，以便定位仪器漂移并重新拟合。\n\n研究人员对比不同批次的拟合残差和置信区间，检查孔隙率与热导率之间的关系。若更新拟合算法，仅根据原始温度曲线重新计算热扩散系数与下游热导率。']
]
// 追加示例，保留原有三个样例的编号和历史来源。
examples.push(...scienceCases.map(s=>[s.title,scienceText(s)]))
let sprite,weights,samples={}
export async function sample(mode,i){
 const id=mode+i
 if(samples[id])return samples[id]
 let file
 if(mode==='image'){
  if(!sprite)sprite=await createImageBitmap(await (await fetch('./scenes.png')).blob())
  const c=document.createElement('canvas')
  c.width=1024;c.height=512
  c.getContext('2d').drawImage(sprite,0,i*512,1024,512,0,0,1024,512)
  file=new File([await new Promise(resolve=>c.toBlob(resolve))],pictures[i]+'.png',{type:'image/png'})
 }else file=new File([examples[i][1]],examples[i][0]+'.txt',{type:'text/plain'})
 return samples[id]={...await source(file),sample:i,...(mode==='text'&&i>=3?{scienceCase:scienceCases[i-3].id}:{})}
}
export async function source(file){
 if(!file?.size)throw Error('文件为空，请换一个包含内容的文件。')
 if(file.size>64*1024*1024)throw Error('单文件超过 64 MB。为保护浏览器内存，请按章节或图像区域分别导入。')
 const bytes=new Uint8Array(await file.arrayBuffer())
 const sig=Array.from(bytes.slice(0,4),x=>x.toString(16).padStart(2,'0')).join('')
 let type=file.name.split('.').pop().toLowerCase()
 const map={'89504e47':'png','49492a00':'tif','4d4d002a':'tif','25504446':'pdf','504b0304':'docx'}
 type=map[sig]||(sig.startsWith('ffd8ff')?'jpg':type)
 const image=['jpg','jpeg','png','tif','tiff','webp','bmp'].includes(type)
 if(!image&&!['txt','md','log','csv','json','jsonl','tsv','docx','pdf','text'].includes(type)&&!file.type.startsWith('text/'))throw Error('请导入文档、纯文本或常用图片。旧版 .doc 请先另存为 .docx。')
 return {name:file.name,file,type,mode:image?'image':'text',hash:await digest(bytes),added:Date.now()}
}
function check(w,h){
 if(!w||!h||w*h>20000000)throw Error('图像尺寸无效或超过 2000 万像素，请先缩小图像。')
}
async function readImage(src){
 let w,h,rgba
 if(src.type.startsWith('tif')){
  await import('./vendor/pako.js');await import('./vendor/utif.js')
  const buf=await src.file.arrayBuffer()
  const pages=UTIF.decode(buf),first=pages[0]
  w=first.t256[0];h=first.t257[0];check(w,h)
  UTIF.decodeImage(buf,first,pages)
  rgba=UTIF.toRGBA8(first)
 }else{
  const bitmap=await createImageBitmap(src.file).catch(()=>{throw Error('无法解码图片，请检查文件内容或转换为 PNG。')})
  w=bitmap.width;h=bitmap.height;check(w,h)
  const canvas=document.createElement('canvas')
  canvas.width=w;canvas.height=h
  const ctx=canvas.getContext('2d')
  ctx.drawImage(bitmap,0,0);bitmap.close()
  rgba=ctx.getImageData(0,0,w,h).data
 }
 const data=new Uint8Array(w*h*3)
 for(let j=0,i=0;j<rgba.length;j+=4){
  const alpha=rgba[j+3]/255
  for(let k=0;k<3;k++)data[i++]=Math.round(rgba[j+k]*alpha+255*(1-alpha))
 }
 const r=pixels(data,h,w)
 if(src.type.startsWith('tif'))r.description+=' 多页 TIFF 仅读取首页。'
 return r
}
async function readText(src){
 const bytes=new Uint8Array(await src.file.arrayBuffer())
 let data='',description='解码文件正文，保留原始换行。'
 if(src.type==='pdf'){
  const pdf=await import('./vendor/pdf.min.mjs')
  pdf.GlobalWorkerOptions.workerSrc=new URL('./vendor/pdf.worker.min.mjs',import.meta.url).href
  const task=pdf.getDocument({data:bytes,cMapUrl:new URL('./vendor/cmaps/',import.meta.url).href,cMapPacked:true,isEvalSupported:false,useSystemFonts:true})
  try{
   const doc=await task.promise
   for(let i=1;i<=doc.numPages;i++){
    const page=await doc.getPage(i),content=await page.getTextContent()
    data+=content.items.map(v=>(v.str||'')+(v.hasEOL?'\n':'')).join('')+'\n'
    page.cleanup()
    if(data.length>1000000)break
   }
   description='已提取 '+doc.numPages+' 页的文字层，不包含图片 OCR。'
  }catch{throw Error('PDF 无法读取，请使用未加密且包含文字层的 PDF。')}finally{await task.destroy()}
 }else if(src.type==='docx'){
  const {unzipSync}=await import('./vendor/fflate.mjs')
  const entry='word/document.xml'
  const xml=unzipSync(bytes,{filter:e=>e.name===entry&&e.originalSize<35000000})[entry]
  if(!xml)throw Error('缺少 DOCX 正文，或解压后正文过大。请尝试导出为 TXT。')
  const tree=new DOMParser().parseFromString(new TextDecoder().decode(xml),'application/xml')
  data=Array.from(tree.getElementsByTagNameNS('*','p'),p=>Array.from(p.getElementsByTagNameNS('*','t'),n=>n.textContent).join('')).join('\n')
  description='读取 DOCX 正文及表格中的段落，忽略嵌入图片。'
 }else{
  const codec=bytes[0]===255&&bytes[1]===254?'utf-16le':bytes[0]===254&&bytes[1]===255?'utf-16be':'utf-8'
  try{data=new TextDecoder(codec,{fatal:true}).decode(bytes)}catch{data=new TextDecoder('gb18030').decode(bytes)}
 }
 if(data.length>1000000)throw Error('正文超过 100 万字符，请分章导入。')
 return {data,description,dtype:'文本'}
}
export const io={
 decode:src=>src.mode==='image'?readImage(src):readText(src),
 async weights(){
  if(!weights){
   const buf=await (await fetch('./models/patch-pca.f32')).arrayBuffer()
   if(await digest(buf)!=='32d63e527213ce14a4d72629dd5a6268fc4c9b818b94d8d6bf026a445889cbd5')throw Error('视觉权重校验失败，请刷新后重试。')
   weights=new Float32Array(buf)
  }
  return weights
 }
}
export function npy(out){
 const fmt={uint8:'|u1',uint32:'<u4',float32:'<f4',int32:'<i4'}
 const header="{'descr': '"+fmt[out.dtype]+"', 'fortran_order': False, 'shape': ("+out.shape.join(', ')+",), }"
 const n=Math.ceil((header.length+11)/64)*64-10
 return new Blob([new Uint8Array([147,78,85,77,80,89,1,0,n%256,n>>8]),header.padEnd(n-1)+'\n',out.data],{type:'application/octet-stream'})
}
let db
const tables=['sources','nodes','tasks','experiments']
export async function openDB(){
 db=await new Promise((resolve,reject)=>{
  const req=indexedDB.open('tensor-supply-workbench-3',1)
  req.onupgradeneeded=()=>tables.forEach(n=>req.result.createObjectStore(n))
  req.onsuccess=()=>resolve(req.result)
  req.onerror=()=>reject(req.error)
 })
 return Promise.all(tables.map(t=>new Promise((resolve,reject)=>{
  const r=db.transaction(t).objectStore(t).getAll()
  r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)
 })))
}
export function save({sources=[],nodes=[],tasks=[],experiments=[],drop=[],deleteSource,deleteTasks=[],deleteExperiments=[]}){
 if(!db)return Promise.reject(Error('当前浏览器无法持久化。'))
 return new Promise((resolve,reject)=>{
  const tx=db.transaction(tables,'readwrite')
  const table=n=>tx.objectStore(n)
  drop.forEach(k=>table('nodes').delete(k))
  if(deleteSource)table('sources').delete(deleteSource)
  deleteTasks.forEach(k=>table('tasks').delete(k))
  deleteExperiments.forEach(k=>table('experiments').delete(k))
  sources.forEach(s=>table('sources').put(s,s.hash))
  nodes.forEach(a=>table('nodes').put(a,a.key))
  tasks.forEach(r=>table('tasks').put(r,r.id))
  experiments.forEach(b=>table('experiments').put(b,b.id))
  tx.oncomplete=()=>resolve()
  tx.onabort=tx.onerror=()=>reject(tx.error)
 })
}
