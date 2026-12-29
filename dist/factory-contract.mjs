// Token 工厂交换层：只负责契约校验和本地结果封装，不直接发起网络请求或计算账单。
export const FACTORY_PACKAGE_SCHEMA='tensorlab-factory-package-1'
export const FACTORY_INPUT_SCHEMA='token-factory-run-input-1'
// UI mode follows the host protocol from 工具接入-有界面.md.
export const FACTORY_BRIDGE='sci-tool-bridge-v1'
export const FACTORY_OPEN_PATHS=Object.freeze({tools:'/tools',runs:'/tool-runs',inputs:'/tool-runs/{run_no}/inputs',
 progress:'/tool-runs/{run_no}/progress',output:'/tool-runs/{run_no}/output',fail:'/tool-runs/{run_no}/fail',status:'/tool-runs/{run_no}'})

export class ToolFactoryError extends Error{
 constructor(message,{status=0,code=null,errorKey=null}={}){super(message);this.name='ToolFactoryError';this.status=status;this.code=code;this.errorKey=errorKey}
}

const object=(v,label)=>{
 if(!v||typeof v!=='object'||Array.isArray(v))throw Error(label+' 必须是 JSON 对象')
 return v
}
const text=(v,label,max=500)=>{
 if(typeof v!=='string'||!v.trim()||v.length>max)throw Error(label+' 必须是 1–'+max+' 个字符的非空文本')
 return v.trim()
}
const jsonSize=v=>new TextEncoder().encode(JSON.stringify(v)).length

// Normalize the envelope a future host should provide. Credentials stay outside params and exports.
export function validateFactoryInput(input){
 object(input,'运行输入')
 if(input.schema!==FACTORY_INPUT_SCHEMA)throw Error('不支持的 Token 工厂输入契约版本')
 const run_no=text(input.run_no,'run_no',128),task_no=text(input.task_no,'task_no',128)
 const params=object(input.params===undefined?{}:input.params,'params')
 if(jsonSize(params)>65536)throw Error('params 超过 64 KiB')
 const datasets=input.datasets
 if(!Array.isArray(datasets)||datasets.length<1||datasets.length>20)throw Error('datasets 数量必须为 1–20')
 const ids=new Set()
 const clean=datasets.map((item,i)=>{
  object(item,'datasets['+i+']')
  const id=text(item.dataset_id,'dataset_id',128)
  if(ids.has(id))throw Error('输入数据集 ID 重复：'+id)
  ids.add(id)
  const version=text(item.version,'version',128)
  const hash=text(item.sha256,'sha256',64).toLowerCase()
  if(!/^[a-f0-9]{64}$/.test(hash))throw Error('输入 SHA-256 格式错误：'+id)
  if(item.files!==undefined&&!Array.isArray(item.files))throw Error('files 必须是数组：'+id)
  return {dataset_id:id,version,sha256:hash,source_ref:item.source_ref==null?null:text(item.source_ref,'source_ref',256),
   files:Array.isArray(item.files)?item.files.map((f,j)=>{
    object(f,'files['+j+']')
    return {file_name:text(f.file_name,'file_name',255),size_bytes:Number.isSafeInteger(f.size_bytes)&&f.size_bytes>=0?f.size_bytes:null,
     sha256:f.sha256==null?null:(()=>{const h=text(f.sha256,'file sha256',64).toLowerCase();if(!/^[a-f0-9]{64}$/.test(h))throw Error('文件 SHA-256 格式错误：'+f.file_name);return h})(),
     download_ref:f.download_ref==null?null:text(f.download_ref,'download_ref',2048)}
   }):[]}
 })
 return {schema:FACTORY_INPUT_SCHEMA,run_no,task_no,params,datasets:clean}
}

// Validate the callback envelope used by the documented external-run mode.
export function validateToolRunContext(run){
 object(run,'运行回调')
 const run_no=text(run.run_no,'run_no',128),run_token=text(run.run_token,'run_token',512)
 const task_no=text(run.task_no,'task_no',128),api_base=text(run.api_base,'api_base',2048)
 let base
 try{base=new URL(api_base)}catch{throw Error('api_base 必须是合法 URL')}
 if(!['http:','https:'].includes(base.protocol)||base.username||base.password)throw Error('api_base 协议或凭据不合法')
 const inputs_path=text(run.inputs_path,'inputs_path',2048)
 if(!inputs_path.startsWith('/')||inputs_path.startsWith('//'))throw Error('inputs_path 必须是平台返回的同源绝对路径')
 const params=object(run.params===undefined?{}:run.params,'params')
 if(jsonSize(params)>65536)throw Error('params 超过 64 KiB')
 return {run_no,task_no,run_token,api_base:base.href.replace(/\/$/,''),inputs_path,params,
  timeout_sec:Number.isSafeInteger(run.timeout_sec)&&run.timeout_sec>0?run.timeout_sec:null}
}

// Normalize the documented inputs response for transient processing. Callers must not persist or export download URLs.
export function normalizeToolInputsEnvelope(response,context){
 object(response,'inputs 响应')
 if(response.code!==0)throw Error('Token 工厂 inputs 返回业务错误：'+String(response.message||response.code))
 const data=object(response.data,'inputs.data')
 if(data.task_closed)throw Error('运行对应的输入任务已关闭')
 if(data.run_no!==context.run_no)throw Error('inputs 响应 run_no 与本次运行不匹配')
 if(!Array.isArray(data.datasets)||data.datasets.length<1||data.datasets.length>20)throw Error('inputs.datasets 数量必须为 1–20')
 const seen=new Set()
 const datasets=data.datasets.map((entry,i)=>{
  object(entry,'datasets['+i+']');const ds=object(entry.dataset,'datasets['+i+'].dataset')
  const id=String(ds.id??'').trim();if(!id||id.length>128||seen.has(id))throw Error('输入数据集 ID 缺失、过长或重复')
  seen.add(id)
  const files=entry.files??[];if(!Array.isArray(files))throw Error('输入文件列表必须是数组：'+id)
  return {dataset_id:id,catalog_no:ds.catalog_no==null?null:String(ds.catalog_no),title:String(ds.title||''),
   format:ds.format==null?null:String(ds.format),version:ds.version==null?null:String(ds.version),source_ref:ds.source_ref==null?(ds.catalog_no==null?null:String(ds.catalog_no)):String(ds.source_ref),
   files:files.map((f,j)=>{
    object(f,'datasets['+i+'].files['+j+']')
    const size=Number(f.size_bytes)
    const sha=f.sha256==null?null:text(f.sha256,'sha256',64).toLowerCase()
    if(sha!==null&&!/^[a-f0-9]{64}$/.test(sha))throw Error('文件 SHA-256 格式错误')
    const download_url=text(f.download_url,'download_url',4096)
    let url;try{url=new URL(download_url)}catch{throw Error('下载地址必须是绝对 URL')}
    if(!['http:','https:'].includes(url.protocol)||url.username||url.password)throw Error('下载地址协议或凭据不合法')
    return {file_id:f.id==null?null:String(f.id),file_name:text(f.file_name,'file_name',255),
     size_bytes:Number.isSafeInteger(size)&&size>=0?size:null,sha256:sha,download_url:url.href}
   })}
 })
 return {schema:FACTORY_INPUT_SCHEMA,run_no:context.run_no,task_no:context.task_no,params:context.params,datasets}
}

export function validateToolUiSubmit(payload){
 object(payload,'submit payload')
 const ids=payload.input_dataset_ids
 if(!Array.isArray(ids)||ids.length<1||ids.length>20||ids.some(id=>!Number.isSafeInteger(id)||id<1)||new Set(ids).size!==ids.length)
  throw Error('input_dataset_ids 必须是 1–20 个不重复的正整数')
 const params=object(payload.params===undefined?{}:payload.params,'params')
 if(jsonSize(params)>65536)throw Error('params 超过 64 KiB')
 if(payload.job_name!=null&&(typeof payload.job_name!=='string'||Array.from(payload.job_name).length>128))throw Error('job_name 最多 128 个 Unicode 字符')
 return {input_dataset_ids:[...ids],params,job_name:payload.job_name??''}
}

// Build the JSON + Base64 form described by the open API. Large outputs must use its multipart form.
export function makeToolOutputRequest(pkg,{inlineLimit=5*1024*1024}={}){
 object(pkg,'TensorLab 交换包')
 if(pkg.schema!==FACTORY_PACKAGE_SCHEMA)throw Error('TensorLab 交换包版本不受支持')
 const bytes=new TextEncoder().encode(JSON.stringify(pkg))
 if(bytes.length>inlineLimit)throw Error('交换包超过 JSON 内联安全上限；请使用 Token 工厂 multipart 文件上传方式')
 let binary='';for(let i=0;i<bytes.length;i+=0x8000)binary+=String.fromCharCode(...bytes.subarray(i,i+0x8000))
 const content_base64=globalThis.btoa(binary)
 return {meta:{title:'TensorLab 张量处理结果 '+(pkg.manifest?.package_id||''),
  summary:'张量产物、来源映射、处理计量与评估状态；金额由 Token 工厂核算',format:'json',modality:'tensor'},
  source:{type:'files',files:[{name:'tensorlab-output.json',content_base64}]}}
}

// API client for the documented sci-tool open protocol. It is opt-in and never called by the static UI.
export class SciToolClient{
 constructor({apiBase,fetchImpl=globalThis.fetch,openKey='',downloadOrigins=[]}={}){
  if(typeof fetchImpl!=='function')throw Error('当前环境没有 fetch 实现')
  let base;try{base=new URL(text(apiBase,'apiBase',2048))}catch(e){throw Error('apiBase 必须是合法 URL')}
  if(!['http:','https:'].includes(base.protocol)||base.username||base.password)throw Error('apiBase 协议或凭据不合法')
  this.base=base.href.replace(/\/$/,'');this.origin=base.origin;this.fetch=fetchImpl;this.openKey=openKey||''
  this.downloadOrigins=new Set(downloadOrigins)
 }
 url(path){
  const clean=String(path).replace(/^\/+/,'')
  const url=new URL(clean,this.base+'/')
  if(url.origin!==this.origin||!url.pathname.startsWith(new URL(this.base).pathname.replace(/\/$/,'')+'/'))
   throw Error('接口路径必须位于配置的开放 API 基址下')
  return url
 }
 async request(method,path,{runToken,body,idempotencyKey,signal}={}){
  const headers={Accept:'application/json'}
  if(body!==undefined)headers['Content-Type']='application/json'
  if(runToken)headers['X-Run-Token']=runToken
  else if(this.openKey)headers['X-Open-Key']=this.openKey
  if(idempotencyKey)headers['Idempotency-Key']=idempotencyKey
  let response
  try{response=await this.fetch(this.url(path),{method,headers,body:body===undefined?undefined:JSON.stringify(body),signal,redirect:'error'})}
  catch(e){throw new ToolFactoryError('Token 工厂请求失败：'+(e?.message||'网络错误'))}
  let data=null;try{data=await response.json()}catch{}
  if(!response.ok||!data||data.code!==0){
   const message=data?.message||('HTTP '+response.status+'，响应不是成功 JSON 信封')
   throw new ToolFactoryError(message,{status:response.status,code:data?.code??null,errorKey:data?.error_key??null})
  }
  return data.data??{}
 }
 createRun({tool_code,tool_id,input_dataset_ids,job_name,params={}}){
  if(!tool_code&&!tool_id)throw Error('创建运行需要 tool_code 或 tool_id')
  const clean=validateToolUiSubmit({input_dataset_ids,params,job_name})
  return this.request('POST','tool-runs',{body:{...(tool_code?{tool_code}:{}),...(tool_id?{tool_id}:{}),
   input_dataset_ids:clean.input_dataset_ids,job_name:clean.job_name,params:clean.params}})
 }
 async inputs(context){
  const run=validateToolRunContext(context)
  const data=await this.request('GET',run.inputs_path,{runToken:run.run_token})
  const wrapped={code:0,data:{...data,run_no:data.run_no||run.run_no}}
  return normalizeToolInputsEnvelope(wrapped,run)
 }
 progress(runNo,runToken,progress,message=''){
  if(!Number.isInteger(progress)||progress<0||progress>100)throw Error('progress 必须是 0–100 的整数')
  if(Array.from(String(message)).length>255)throw Error('progress message 超过 255 字符')
  return this.request('POST',`tool-runs/${encodeURIComponent(runNo)}/progress`,{runToken,body:{progress,message:String(message)}})
 }
 fail(runNo,runToken,code,message){
  if(Array.from(String(code||'TOOL_REPORTED')).length>32||Array.from(String(message||'')).length>1000)throw Error('失败 code/message 超过接口长度上限')
  return this.request('POST',`tool-runs/${encodeURIComponent(runNo)}/fail`,{runToken,body:{code:code||'TOOL_REPORTED',message:String(message||'')}})
 }
 status(runNo,runToken){return this.request('GET',`tool-runs/${encodeURIComponent(runNo)}`,{runToken})}
 output(runNo,runToken,pkg,idempotencyKey){
  if(!idempotencyKey||Array.from(idempotencyKey).length>128)throw Error('Idempotency-Key 必须为 1–128 字符')
  return this.request('POST',`tool-runs/${encodeURIComponent(runNo)}/output`,{runToken,idempotencyKey,body:makeToolOutputRequest(pkg)})
 }
 async downloadInput(file,runToken){
  const url=new URL(text(file.download_url,'download_url',4096))
  if(!['http:','https:'].includes(url.protocol)||url.username||url.password)throw Error('下载地址协议或凭据不合法')
  const sameOrigin=url.origin===this.origin
  if(!sameOrigin&&!this.downloadOrigins.has(url.origin))throw Error('下载地址来自未配置的文件域名，已阻止发送运行令牌')
  const headers=sameOrigin&&runToken?{'X-Run-Token':runToken}:{}
  let response
  try{response=await this.fetch(url,{headers,redirect:'error'})}catch(e){throw new ToolFactoryError('输入文件下载失败：'+(e?.message||'网络错误'))}
  if(!response.ok)throw new ToolFactoryError('输入文件下载失败：HTTP '+response.status,{status:response.status})
  const disposition=(response.headers.get('Content-Disposition')||'').toLowerCase()
  const serverHash=response.headers.get('X-Content-SHA256')
  const contentType=(response.headers.get('Content-Type')||'').toLowerCase()
  if(!serverHash&&!disposition.includes('attachment')&&contentType.includes('json')){
   const copy=response.clone();try{const j=await copy.json();if(Number(j?.code)!==0&&j?.message)throw new ToolFactoryError(String(j.message),{status:response.status,code:j.code,errorKey:j.error_key})}catch(e){if(e instanceof ToolFactoryError)throw e}
  }
  const bytes=new Uint8Array(await response.arrayBuffer())
  if(file.size_bytes!=null&&bytes.length!==file.size_bytes)throw Error('输入文件字节数不一致：'+file.file_name)
  const expected=file.sha256||serverHash
  if(expected){
   const digest=await globalThis.crypto.subtle.digest('SHA-256',bytes)
   const actual=Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('')
   if(actual.toLowerCase()!==String(expected).toLowerCase())throw Error('输入文件 SHA-256 校验失败：'+file.file_name)
  }
  return bytes
 }
}

function plainData(data){
 if(ArrayBuffer.isView(data))return Array.from(data)
 if(Array.isArray(data))return data.map(v=>ArrayBuffer.isView(v)?Array.from(v):v)
 return data
}
function nodeFile(node,name){
 if(!node?.validated||!node.output?.data)throw Error('张量节点未通过结构校验，不能导出：'+name)
 return {name,dtype:node.output.dtype||null,shape:node.output.shape||null,axes:node.output.axes||null,
  description:node.output.description||'',data:plainData(node.output.data),metadata:Object.fromEntries(Object.entries(node.output).filter(([k])=>!['data'].includes(k)&&!['shape','dtype','axes','description'].includes(k)))}
}

export function makeFactoryPackage({delivery,run,feature,tokenNode=null,meteringProfile=null}){
 object(delivery,'供给清单');object(run,'运行记录')
 if(delivery.schema!=='tensorlab-supply-1')throw Error('供给清单版本不受支持')
 if(delivery.execution?.run_id!==run.id)throw Error('运行记录与供给清单不匹配')
 if(!feature||feature.key!==delivery.representation?.feature_key||feature.source!==delivery.source?.hash)
  throw Error('特征张量与供给清单不匹配或已失效')
 const files=[nodeFile(feature,'feature-tensor.json')]
 if(tokenNode){
  if(tokenNode.source!==delivery.source.hash)throw Error('编码张量来源与供给清单不匹配')
  files.push(nodeFile(tokenNode,'encoded-tensor.json'))
 }
 const tokenLengths=tokenNode?.output?.lengths
 const tokenUnits=Array.isArray(tokenLengths)?tokenLengths.reduce((sum,n)=>{
  if(!Number.isSafeInteger(n)||n<0)throw Error('Token ID 张量有效长度无效')
  return sum+n
 },0):null
 const tokenCapacity=Number.isSafeInteger(tokenNode?.output?.data?.length)?tokenNode.output.data.length:null
 const tokenType=tokenNode?.output?.token
 const dataTokenization=tokenUnits!==null?{
  status:'measured',method:tokenType==='utf8'?'utf8_byte_ids':'unicode_codepoint_ids',version:'tensorlab-token-id-1',
  input_units:tokenUnits,output_units:tokenUnits,padding_units:tokenCapacity===null?null:tokenCapacity-tokenUnits,
  unit:tokenType==='utf8'?'utf8_byte':'unicode_codepoint',billing_mapping:'not_assigned_by_tensorlab'
 }:{status:'not_applicable',method:null,version:null,input_units:null,output_units:null,padding_units:null,unit:null,
  reason:tokenNode?'token node has no verifiable lengths':'no text token-id node supplied',billing_mapping:'not_assigned_by_tensorlab'}
 const receipt=delivery.source.receipt
 const fragments=delivery.fragments.map(f=>({block_id:f.block_id,row:f.row,source_text:f.text,score:f.score,
  location_note:delivery.location}))
 const manifest={schema:FACTORY_PACKAGE_SCHEMA,package_id:'TLP-'+delivery.id,created_at:delivery.timestamp,
  integration_status:'local_export_adapter',run:{run_id:run.id,started_at:run.started,source_hash:run.src,
   operation:'tensor_prepare_and_supply',config:run.c,steps:run.steps.map(s=>({name:s.name,operator:s.op,version:s.version,
    key:s.key,checksum:s.checksum,reused:!!s.hit,validated:!!s.trusted,elapsed_ms:s.ms}))},
  inputs:[{source_name:delivery.source.name,source_hash:delivery.source.hash,receipt_id:receipt.id,
   upstream_resource_ref:receipt.upstream_resource_ref||null,project:receipt.project,provider:receipt.provider,
   declared_version:receipt.version,quality_ref:receipt.quality_ref,scope:receipt.scope,nature:receipt.nature,
   verification:receipt.verification}],
  outputs:[{resource_id:delivery.representation.feature_key,kind:'feature_tensor',file:'feature-tensor.json',
   shape:feature.output.shape||null,dtype:feature.output.dtype||null,node_key:feature.key,node_checksum:feature.checksum},
   ...(tokenNode?[{resource_id:tokenNode.key,kind:'encoded_tensor',file:'encoded-tensor.json',shape:tokenNode.output.shape||null,
    dtype:tokenNode.output.dtype||null,node_key:tokenNode.key,node_checksum:tokenNode.checksum}]:[])],
  supply:{delivery_id:delivery.id,query:delivery.query,review:delivery.review,fragments},
  lineage:{source_hash:delivery.source.hash,receipt_id:receipt.id,run_id:run.id,
   representation_keys:run.steps.map(s=>s.key),fragment_ids:fragments.map(f=>f.block_id)},
  metering:{schema:'tensorlab-metering-1',profile:meteringProfile,status:'partial',
   data_tokenization:dataTokenization,
   model_usage:{status:'not_called_by_tensorlab_local_pipeline',llm_calls:0,input_tokens:null,output_tokens:null,reasoning_tokens:null,source:'not_applicable'},
   processing:{input_bytes:null,output_bytes:null,tensor_elements:feature.output.data?.length??null,
    generated_resources:run.steps.filter(s=>!s.hit).length,reused_resources:run.steps.filter(s=>s.hit).length,
    wall_ms:Number.isFinite(run.ms)?run.ms:null,work_ms_proxy:Number.isFinite(run.work)?run.work:null,
    duration_source:'browser_performance_proxy'},
   billing:{status:'pending_token_factory',price_schedule_id:null,currency:null,amount:null},
   contribution_refs:[{party_ref:receipt.provider,role:'upstream_provider',basis:'source_receipt_declaration',verified:false},
    {party_ref:'TensorLab',role:'tensor_processor',basis:'run_and_representation_lineage',verified:false}]},
  evaluation:{status:'structural_checks_passed',scientific_quality:'not_evaluated',task_quality:'not_evaluated',
   independent_scorer:null,notes:'供给片段经本地核对；未据此验证科学正确性或下游任务质量。'}}
 return {schema:FACTORY_PACKAGE_SCHEMA,manifest,files}
}

export const bridgeMessage=(type,payload={})=>({source:FACTORY_BRIDGE,type,payload})
export function isFactoryBridgeMessage(value,allowedTypes){
 return !!value&&typeof value==='object'&&value.source===FACTORY_BRIDGE&&typeof value.type==='string'&&
  (!allowedTypes||allowedTypes.includes(value.type))&&!!value.payload&&typeof value.payload==='object'&&!Array.isArray(value.payload)
}
