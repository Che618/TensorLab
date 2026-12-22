import assert from 'node:assert/strict'
import {receive,makeDelivery} from './dist/collection.mjs'
import {scienceCases,scienceText} from './dist/science.mjs'
import {digest,defaults,execute,search} from './dist/pipeline.mjs'

for(const s of scienceCases){
 const text=scienceText(s),src={hash:await digest(text),name:s.title+'.txt',mode:'text',sample:3}
 const fields={domain:s.domain,project:'上游示例',provider:'教学数据',version:'demo-1',quality_ref:'合成审核说明',scope:'本地演示'}
 assert.throws(()=>receive(src,fields,false))
 assert.throws(()=>receive(src,{...fields,quality_ref:''},true))
 const receipt=receive(src,fields,true)
 assert.equal(receipt.nature,'synthetic')
 const cache=new Map()
 const executed=await execute(src,{...defaults('text'),size:192,split:'paragraph'},cache,{decode:async()=>({data:text,dtype:'文本'})})
 const {run,outputs}=executed
 const args={source:src,receipt,run,index:cache.get(run.steps[5].key),feature:cache.get(run.steps[4].key),
  query:s.query,hits:search(outputs[5],outputs[4],s.query),reviewed:true}
 assert.throws(()=>makeDelivery({...args,receipt:null}))
 assert.throws(()=>makeDelivery({...args,reviewed:false}))
 assert.throws(()=>makeDelivery({...args,receipt:{...receipt,source_hash:'other'}}))
 assert.throws(()=>makeDelivery({...args,hits:[]}))
 assert.throws(()=>makeDelivery({...args,run:{...run,quarantined:true}}))
 assert.throws(()=>makeDelivery({...args,index:{...args.index,key:'stale'}}))
 assert.throws(()=>makeDelivery({...args,hits:[{...args.hits[0],source:'错误原文'}]}))
 const delivery=makeDelivery(args)
 assert.equal(delivery.execution.run_id,run.id)
 assert.equal(delivery.source.hash,src.hash)
 assert.equal(delivery.source.receipt.id,receipt.id)
 assert.equal(delivery.fragments.length,args.hits.length)
 assert.equal(delivery.metering.llm_calls,0)
 assert.equal(delivery.metering.llm_tokens,null)
 assert.equal(JSON.parse(JSON.stringify(delivery)).source.receipt.version,'demo-1')
 receipt.version='demo-2'
 assert.equal(delivery.source.receipt.version,'demo-1')
 console.log('PASS',s.domain,'接收、片段供给、索引一致性、审核阻断与历史快照')
}
