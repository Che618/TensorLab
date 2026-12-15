import {propose} from './estimator.mjs'
export const names = {image:'图像目标检测',text:'文本结构化抽取'}
export const classes = ['','汽车','公交车','行人','骑行者','货车']
export const samples = {
  image:[
    {id:'IMG-001',name:'城市街口',index:0,ref:[[104,311,404,464,.98,1],[702,247,1018,383,.96,2],[24,285,86,405,.94,3],[494,310,589,377,.92,1]]},
    {id:'IMG-002',name:'斑马线',index:1,ref:[[102,248,221,454,.97,3],[314,238,435,440,.96,3],[554,247,650,453,.95,3],[820,250,973,411,.89,4]]},
    {id:'IMG-003',name:'滨海公路',index:2,ref:[[85,52,250,198,.96,5],[340,213,524,325,.95,1],[680,306,917,464,.93,1]]}
  ],
  text:[
    {id:'TXT-001',name:'温室监测',title:'一号温室环境监测记录',date:'2026-05-12',times:['08:00','10:00','12:00'],ref:[[22.4,68,100.8],[24.6,63,100.9],[26.1,58,101.2]]},
    {id:'TXT-002',name:'机房巡检',title:'数据中心 A 区巡检记录',date:'2026-06-08',times:['09:30','13:30','17:30'],ref:[[20.5,47,99.6],[21.8,43,99.5],[21.2,45,99.7]]},
    {id:'TXT-003',name:'缺失记录',title:'气象站 B 区观测记录',date:'2026-07-15',times:['06:00','08:00','10:00'],ref:[[17.6,72,98.6],[19.3,69,null],[22.5,61,98.7]]}
  ]
}
for (const s of samples.text) s.lines=s.ref.map(([t,h,p],i)=>s.times[i]+'　温度 '+t+' °C，湿度 '+h+'%，'+(i===2?'大气压':'气压')+(p==null?'未记录':' '+p+' kPa')+'。')
export const contracts = {
 image: [
  {name:'完整检测框 · XYXY',key:'det.full/1',cols:['x₁','y₁','x₂','y₂','score','class_id'],units:['px','px','px','px','0–1','ID'],desc:'原点在左上角，x 向右、y 向下。每行依次记录左上角、右下角、置信度和类别编号。'},
  {name:'归一化框 · CXCYWH',key:'det.norm/1',cols:['cx','cy','w','h','score','class_id'],units:['比例','比例','比例','比例','0–1','ID'],desc:'中心点和宽高按图像宽 1024、高 512 归一化，后两列保留置信度和类别编号。'},
  {name:'仅坐标 · XYXY',key:'det.box/1',cols:['x₁','y₁','x₂','y₂'],units:['px','px','px','px'],desc:'仅保留左上角和右下角的像素坐标，原点在左上角。该契约会丢弃类别与置信度。'}
 ],
 text:[
  {name:'完整指标 · 温湿压',key:'env.full/1',cols:['温度','湿度','气压'],units:['°C','%','kPa'],desc:'每行对应一条定时观测。三列依次为摄氏温度、相对湿度和气压。'},
  {name:'单位转换 · K / Pa',key:'env.si/1',cols:['温度','湿度','气压'],units:['K','%','Pa'],desc:'温度加 273.15 转为开尔文，气压乘 1000 转为帕斯卡，相对湿度保留百分数。'},
  {name:'基础指标 · 温湿度',key:'env.basic/1',cols:['温度','湿度'],units:['°C','%'],desc:'只投影温度与相对湿度两列。气压不属于该契约，也不参与质量评价。'}
 ]
}
export const versions=['标准版 v2.0','轻量版 v1.0','旧版 · 缺少版本凭据']
export const initConfig=mode=>({mode,s:0,k:0,v:0,budget:2048,policy:'model',manual:1536,threshold:90,direct:false})
export const source=c=>samples[c.mode][c.s]
export const schema=c=>contracts[c.mode][c.k]
export const qualityName=c=>c.mode==='image'?(c.k===2?'定位 F1':'检测 F1'):'字段正确率'
export const num=n=>n.toLocaleString('en-US')
export const pct=n=>n==null?'—':+(n*100).toFixed(1)+'%'
export const money=n=>'¥'+n.toFixed(4)
export const round=(n,dp=4)=>Number(n.toFixed(dp))
export const recordId=(prefix,n)=>prefix+'-'+String(n).padStart(4,'0')
function stamp(c) {
 const s=source(c)
 return [s.id,c.mode==='image'?'5432f9ed4204#'+s.index:s.lines.join(''),versions[c.v],'demo-private'].join('|')
}
export function project(c,rows) {
 return rows.map(row=>{
  const [a,b,d,e,f,g]=row
  if(!c.k)return [...row]
  if(c.k===2)return row.slice(0,c.mode==='image'?4:2)
  return c.mode==='image'?[(a+d)/2048,(b+e)/1024,(d-a)/1024,(e-b)/512,f,g]:[a===null?null:round(a+273.15,2),b,d===null?null:Math.round(d*1000)]
 })
}
const f32=rows=>rows.map(r=>r.map(x=>x===null?null:Math.fround(x)))
function generate(c) {
 const s=source(c)
 if(c.mode==='image'){
  // A deterministic simulated detector. An older processor misses the last example.
  const rows=s.ref.slice(0,s.ref.length-(c.v===1?1:0)).map(([x,y,x2,y2,p,id],i)=>[x+2,y+1,x2-1,y2-(i%2),round(p-.01*c.v,2),id])
  return f32(project(c,rows))
 }
 const rows=s.lines.map(line=>[/温度\s*([\d.]+)/,/湿度\s*([\d.]+)/,c.v===1?/，气压\s*([\d.]+)/:/气压\s*([\d.]+)/].map(re=>{
  const m=line.match(re)
  return m?Number(m[1]):null
 }))
 return f32(project(c,rows))
}
function rect(c,row){
 if(c.k!==1)return row.slice(0,4)
 const [x,y,w,h]=row
 return [(x-w/2)*1024,(y-h/2)*512,(x+w/2)*1024,(y+h/2)*512]
}
export const pixels=rect
function iou(a,b){
 const area=p=>Math.max(0,p[2]-p[0])*Math.max(0,p[3]-p[1])
 const inter=area([Math.max(a[0],b[0]),Math.max(a[1],b[1]),Math.min(a[2],b[2]),Math.min(a[3],b[3])])
 return inter/(area(a)+area(b)-inter)
}
export function evaluate(c,rows){
 const expected=project(c,source(c).ref)
 const format=rows.length>0&&rows.every(row=>row.length===schema(c).cols.length&&row.every(v=>Number.isFinite(v)||(v===null&&c.mode==='text')))
 let correct=0,score=0,note=''
 if(c.mode==='image'){
  const taken=new Set()
  for(const row of rows){
   let best=-1,max=.499999
   expected.forEach((target,i)=>{
    if(taken.has(i)||(c.k!==2&&row[5]!==target[5]))return
    const overlap=iou(rect(c,row),rect(c,target))
    if(overlap>max){best=i;max=overlap}
   })
   if(best>=0){correct++;taken.add(best)}
  }
  score=2*correct/(rows.length+expected.length)
  note='匹配 '+correct+' 个，漏检 '+(expected.length-correct)+' 个，误检 '+(rows.length-correct)+' 个。'+(c.k===2?'仅比较位置。':'同时核对类别。')
 }else{
  expected.forEach((row,i)=>row.forEach((v,j)=>{const x=rows[i]?.[j];if(v!==null&&x!=null&&Math.abs(x-v)<.01)correct++}))
  const total=expected.length*schema(c).cols.length
  score=correct/total
  note='共 '+total+' 个必需字段，正确 '+correct+' 个，缺失或不符 '+(total-correct)+' 个。'
 }
 return {format,score,note,pass:format&&score*100>=c.threshold}
}
export function budget(c,rowCount){
 const s=source(c)
 const input=c.mode==='image'?2*384:Math.ceil(s.lines.join('\n').length*1.2)
 const prompt=c.v===1?96:192
 const output=(rowCount??(c.mode==='image'?4:s.lines.length))*schema(c).cols.length*(c.mode==='image'?8:12)
 const tokens=32*Math.ceil((input+prompt+output)/32)
 return {input,prompt,output,tokens,cost:round(.003+tokens*.00002)}
}
export function plan(c,db) {
 const base=budget(c),id=source(c).id
 const same=db.artifacts.filter(a=>a.source===id)
 const eligible=same.filter(a=>a.key===stamp(c)&&!a.flagged)
 const exact=eligible.find(a=>a.c.k===c.k)
 const blockedSource=same.filter(a=>a.flagged&&a.c.k===c.k).map(a=>a.parent)
 const parent=exact||eligible.find(a=>a.c.k===0&&!blockedSource.includes(a.id))
 let match='miss',why='资源目录中没有该输入的合格张量。'
 if(c.v===2){match='unknown';why='缺少可核验的处理版本，无法判断产物是否兼容。请选用已登记的版本。'}
 else if(parent){
  match=exact?'hit':'convert'
  why=exact?'输入快照、处理版本、输出契约和访问范围一致，读取已有张量并重新校验质量。':(c.k===2?'已有完整张量包含需要的列，可以直接投影。':c.mode==='image'?'已有像素框可按图像尺寸转换为归一化中心点和宽高。':'已有温湿压记录可按单位换算规则转换为 K、% 和 Pa。')
 } else if(same.some(a=>a.key===stamp(c)&&a.c.k===c.k&&a.flagged))why='对应产物已进入待复核状态，本次跳过它及相同的转换路径。'
 else if(eligible.length)why='当前版本已有的张量无法按已登记规则转换到该契约，缺失的字段需要重新生成。'

 else if(same.length)why='同一输入的已有产物与当前处理版本不一致，不能跨版本读取。'
 const choice=match==='unknown'?match:c.direct?'direct':match
 const reuse=match==='hit'||match==='convert'
 const alt={tokens:reuse?0:base.tokens,cost:match==='hit'?.003:match==='convert'?.0042:base.cost}
 const allocation=propose(c,source(c),base,choice)
 const demand=c.direct?base:alt
 const blocked=choice==='unknown'?'unknown':allocation.invalid||allocation.requested>allocation.cap?'budget':null
 return {base,alt,match,choice,why,parent:parent?.id||null,demand,blocked,allocation}
}
export const storeVersion=5
export function run(c,db,seed=false){
 const s=source(c),p=plan(c,db),key=stamp(c)
 const r={id:recordId('RUN',db.next++),time:seed?null:new Date().toISOString(),c:{...c},p,seed,rows:null,check:null,artifact:null,feedback:null,usage:{tokens:0,cost:0},status:p.blocked||'ok'}
 if(!db.inputs.some(x=>x.id===s.id))db.inputs.unshift({id:s.id,mode:c.mode,s:c.s,first:r.id})
 if(!p.blocked) {
  const a=db.artifacts.find(x=>x.id===p.parent)
  const viaCache=p.choice==='hit'||p.choice==='convert'
  const rows=viaCache?(p.choice==='hit'?structuredClone(a.rows):f32(project(c,a.rows))):generate(c)
  const simulated=budget(c,rows.length)
  p.base=simulated
  if(p.match==='miss')p.alt={tokens:simulated.tokens,cost:simulated.cost}
  p.demand=c.direct?simulated:p.alt
  if(!viaCache&&simulated.tokens>p.allocation.granted){
   const tokens=p.allocation.granted
   r.usage={tokens,cost:round(.003+tokens*.00002)}
   r.status='exhausted'
   db.logs.unshift(r)
   return r
  }
  r.rows=rows
  r.check=evaluate(c,rows)
  // Keep the generation-time reference for each supported projection.
  // Reusing a tensor never calls the generator to compute the comparison.
  const baseline=viaCache?a.baseline:{[c.k]:r.check.score}
  if(!viaCache&&!c.k)for(const k of [1,2]){
   const target={...c,k}
   baseline[k]=evaluate(target,f32(project(target,rows))).score
  }
  const alternate=c.direct&&a?evaluate(c,p.match==='convert'?f32(project(c,a.rows)):a.rows):r.check
  r.quality={direct:baseline[c.k],reuse:alternate.score}
  r.usage={cost:p.demand.cost,tokens:p.demand.tokens}
  if(!r.check.pass)r.status='quality'
  else if(p.choice==='hit')r.artifact=p.parent
  else {
   r.artifact=recordId('T',db.assetNext++)
   db.artifacts.unshift({id:r.artifact,c:{...c},key,source:s.id,run:r.id,rows,baseline,score:r.check.score,parent:p.choice==='convert'?p.parent:null,flagged:false,seed})
  }
 }
 db.logs.unshift(r)
 return r
}
export function feedback(db,r,kind,note){
 if(r.feedback)return false
 r.feedback={kind,note:note.trim(),time:new Date().toISOString()}
 if(kind==='结果有误'&&r.artifact){
  const bad=new Set([r.artifact])
  for(const a of [...db.artifacts].reverse()){
   if(bad.has(a.id)||bad.has(a.parent)){a.flagged=true;bad.add(a.id)}
  }
 }
 return true
}
export function initial(){
 const db={version:storeVersion,artifacts:[],inputs:[],logs:[],next:1,assetNext:1,last:{},mode:'image'}
 for(const mode of ['image','text']){
  const c=initConfig(mode)
  run(c,db,true)
  db.last[mode]=run(c,db,true).id
 }
 return db
}
