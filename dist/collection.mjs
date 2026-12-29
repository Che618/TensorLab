// 本地接收凭据和供给清单。只记录声明与引用，不代替上游专业审核。
import {uid} from './pipeline.mjs'
export function receive(source,fields,confirmed){
 if(!confirmed)throw Error('请确认上游审核、使用范围和来源材料已核对')
 const clean={}
 for(const key of ['domain','project','provider','version','quality_ref','scope']){
  const value=String(fields[key]||'').trim()
  if(!value||value.length>500)throw Error('请完整填写来源、版本、审核依据与使用范围，每项不超过 500 字')
  clean[key]=value
 }
 const upstream=String(fields.upstream_resource_ref||'').trim()
 if(upstream.length>256)throw Error('上游资源编号不能超过 256 字符')
 clean.upstream_resource_ref=upstream||null
 return {id:'RCV-'+uid(),schema:'tensorlab-receipt-1',timestamp:Date.now(),
  source_hash:source.hash,source_name:source.name,
  nature:source.sample!=null?'synthetic':'upstream-declared',...clean,
  verification:'来源与上游审核声明登记，未执行领域专业质检'}
}
export function makeDelivery({source,receipt,run,index,feature,query,hits,reviewed}){
 if(!receipt||receipt.source_hash!==source.hash)throw Error('请先完成本份数据的接收登记')
 if(!reviewed)throw Error('请先核对本次返回片段')
 if(!query?.trim()||!hits?.length)throw Error('请先输入关键词并获得检索结果')
 if(run.failed||run.quarantined||run.src!==source.hash||!index||!feature||
  !index.validated||!feature.validated||index.key!==run.steps[5]?.key||
  feature.key!==run.steps[4]?.key||index.source!==source.hash||feature.source!==source.hash)
  throw Error('当前索引不可供给，请重新准备资源')
 const keys=new Set()
 const fragments=hits.map(hit=>{
  if(!Number.isInteger(hit.row)||typeof hit.source!=='string'||keys.has(hit.row)||!Number.isFinite(hit.score)||
   index.output.data[hit.row]?.source!==hit.source)throw Error('检索结果与索引不一致，请重新检索')
  keys.add(hit.row)
  return {block_id:index.key+'#'+hit.row,row:hit.row,text:hit.source,score:hit.score}
 })
 return {id:'SUP-'+uid(),schema:'tensorlab-supply-1',timestamp:Date.now(),query:query.trim(),
  source:{name:source.name,hash:source.hash,receipt:{...receipt}},
  execution:{run_id:run.id,config:{...run.c},reused_steps:run.hits,steps:run.steps.length},
  representation:{index_key:index.key,feature_key:feature.key,shape:feature.output.shape,dtype:feature.output.dtype},
  fragments,review:'用户核对本次返回片段',metering:{returned_fragments:fragments.length,llm_calls:0,llm_tokens:null},
  location:'行号对应本次索引的文本块，不是原始文件的行号或物理坐标'}
}
