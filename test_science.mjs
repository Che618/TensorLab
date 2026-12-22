// 三领域合成样例复用回归，不访问网关或持久化实验库。
import assert from 'node:assert/strict'
import {scienceCases,scienceText} from './dist/science.mjs'
import {defaults,execute,digest,search} from './dist/pipeline.mjs'

for(const scenario of scienceCases){
 const text=scienceText(scenario)
 const src={hash:await digest(text),name:scenario.title+'.txt',mode:'text'}
 const io={decode:async()=>({data:text,description:'合成科学记录',dtype:'文本'})}
 const cache=new Map()
 let c={...defaults('text'),size:192,split:'paragraph'}
 const first=await execute(src,c,cache,io)
 assert.equal(first.run.hits,0)
 assert.equal(first.run.steps.length,6)
 assert.ok(search(first.outputs[5],first.outputs[4],scenario.query).length)
 const repeated=await execute(src,c,cache,io)
 assert.equal(repeated.run.hits,6)
 assert.deepEqual(repeated.outputs.map(x=>x.data),first.outputs.map(x=>x.data))
 c={...c,size:96}
 const partitioned=await execute(src,c,cache,io)
 assert.equal(partitioned.run.hits,2)
 c={...c,feature:3}
 const changed=await execute(src,c,cache,io)
 assert.equal(changed.run.hits,4)
 const full=await execute(src,c,new Map(),io,{full:true})
 assert.deepEqual(changed.outputs.map(x=>x.data),full.outputs.map(x=>x.data))
 const limited=await execute(src,{...c,end:4},cache,io)
 assert.equal(limited.run.steps.length,4)
 assert.equal(limited.outputs.length,4)
 assert.ok(limited.outputs[3].shape)
 console.log('PASS',scenario.domain,'重复复用 6/6，改分块 2/6，改特征 4/6，按需执行 4 步')
}
