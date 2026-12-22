import {defaults,compare,execute,digest} from './pipeline.mjs'
import {source,io} from './io.mjs'
import {unzipSync} from './vendor/fflate.mjs'
export function mapWords(form,w,h,grid){
 const words=[],bad=[]
 for(const group of form){
  for(const item of group.words||[]){
   const b=item.box,t=String(item.text||'').trim()
   if(!t)continue
   if(!Array.isArray(b)||b.length!==4||!b.every(Number.isFinite)||b[0]<0||b[1]<0||b[2]>w||b[3]>h||b[0]>=b[2]||b[1]>=b[3]){bad.push(item);continue}
   const col=Math.floor((b[0]+b[2])*grid/(2*w)),row=Math.floor((b[1]+b[3])*grid/(2*h))
   words.push({text:t,box:b,patch:row*grid+col,score:item.score})
  }
 }
 return {words,invalid:bad.length,width:w,height:h,grid}
}
export async function dataset(file){
 const bytes=new Uint8Array(await file.arrayBuffer())
 let total=0
 const entries=unzipSync(bytes,{filter:e=>{
  if(!/(^|\/)testing_data\/(images\/[^/]+\.png|annotations\/[^/]+\.json)$/i.test(e.name)||e.name.includes('__MACOSX')||e.name.includes('/.'))return false
  if((total+=e.originalSize)>200000000)throw Error('解压内容超过 200 MB')
  return true
 }})
 const ids=Object.keys(entries).filter(x=>x.endsWith('.png')).sort()
 if(!ids.length)throw Error('需要包含 testing_data/images 与 annotations 的 FUNSD ZIP')
 return {sha:await digest(bytes),ids,async get(i){
   const k=ids[i],name=k.split('/').pop(),key=k.replace('/images/','/annotations/').replace('.png','.json')
   if(!entries[key])throw Error('缺少同名标注 '+name)
   const src=await source(new File([entries[k]],name,{type:'image/png'}))
   const img=await createImageBitmap(src.file)
   const mapped=mapWords(JSON.parse(new TextDecoder().decode(entries[key])).form,img.width,img.height,4)
   img.close()
   return {src,mapped}
 }}
}
export const labels=['全量','仅文件','依赖','完整配置','成本感知']
export async function replay(ds,limit,onPage,stop){
 const rows=[],errors=[],pages=[]
 for(let i=0;i<Math.min(limit,ds.ids.length);i++){
  if(stop())break
  try{
   const {src,mapped}=await ds.get(i)
   pages.push({id:src.name,words:mapped.words.length,invalid:mapped.invalid})
   for(const scene of ['repeat','params','model']){
    const r=await compare(src,defaults('image'),scene,io)
    r.rows.forEach((s,k)=>rows.push({id:src.name,scene,method:labels[k],hits:s.hits,wrong:s.wrong,match:s.match,ms:s.ms,work:s.work,calibration:k===4?r.calibration:0}))
   }
  }catch(e){errors.push({id:ds.ids[i],error:e.message})}
  onPage(i+1);await new Promise(r=>setTimeout(r,0))
 }
 const summary=[]
 for(const scene of ['repeat','params','model'])for(const method of labels){
  const part=rows.filter(x=>x.scene===scene&&x.method===method)
  if(!part.length)continue
  const quant=(key,p)=>part.map(x=>x[key]).sort((a,b)=>a-b)[Math.ceil(part.length*p)-1]
  summary.push({scene,method,n:part.length,correct:part.filter(x=>x.match).length,wrong:part.reduce((s,x)=>s+x.wrong,0),p50:quant('ms',.5),p95:quant('ms',.95),calibration:quant('calibration',.5)})
 }
 return {dataset:ds.sha,platform:navigator.userAgent,config:defaults('image'),pages,errors,summary,rows}
}
