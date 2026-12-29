import assert from 'node:assert/strict'
import {receive,makeDelivery} from './dist/collection.mjs'
import {scienceCases,scienceText} from './dist/science.mjs'
import {digest,defaults,execute,search} from './dist/pipeline.mjs'
import {makeFactoryPackage,makeToolOutputRequest,validateFactoryInput,validateToolRunContext,normalizeToolInputsEnvelope,validateToolUiSubmit,
 bridgeMessage,isFactoryBridgeMessage,SciToolClient,FACTORY_BRIDGE,FACTORY_PACKAGE_SCHEMA} from './dist/factory-contract.mjs'

for(const s of scienceCases){
 const text=scienceText(s),src={hash:await digest(text),name:s.title+'.txt',mode:'text',sample:3}
 const fields={domain:s.domain,project:'上游示例',provider:'教学数据',version:'demo-1',quality_ref:'合成审核说明',scope:'本地演示',upstream_resource_ref:'UP-'+s.id}
 assert.throws(()=>receive(src,fields,false))
 assert.throws(()=>receive(src,{...fields,quality_ref:''},true))
 const receipt=receive(src,fields,true)
 assert.equal(receipt.nature,'synthetic')
 assert.equal(receipt.upstream_resource_ref,'UP-'+s.id)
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
 const pkg=makeFactoryPackage({delivery,run,feature:args.feature,tokenNode:cache.get(run.steps[3].key),meteringProfile:'factory-profile-pending'})
 assert.equal(pkg.schema,FACTORY_PACKAGE_SCHEMA)
 assert.equal(pkg.manifest.run.run_id,run.id)
 assert.equal(pkg.manifest.inputs[0].receipt_id,receipt.id)
 assert.equal(pkg.manifest.inputs[0].upstream_resource_ref,receipt.upstream_resource_ref)
 assert.equal(pkg.manifest.outputs.length,2)
 assert.equal(pkg.files[0].data.length,args.feature.output.data.length)
 assert.equal(pkg.manifest.metering.data_tokenization.status,'measured')
 assert.equal(pkg.manifest.metering.data_tokenization.unit,'unicode_codepoint')
 assert.equal(pkg.manifest.metering.data_tokenization.output_units,cache.get(run.steps[3].key).output.lengths.reduce((a,b)=>a+b,0))
 assert.equal(pkg.manifest.metering.data_tokenization.billing_mapping,'not_assigned_by_tensorlab')
 assert.equal(pkg.manifest.metering.model_usage.llm_calls,0)
 assert.equal(pkg.manifest.metering.billing.status,'pending_token_factory')
 const outputRequest=makeToolOutputRequest(pkg)
 assert.equal(outputRequest.source.type,'files')
 assert.equal(JSON.parse(Buffer.from(outputRequest.source.files[0].content_base64,'base64').toString('utf8')).schema,FACTORY_PACKAGE_SCHEMA)
 assert.throws(()=>makeToolOutputRequest(pkg,{inlineLimit:10}))
 const noTokenPkg=makeFactoryPackage({delivery,run,feature:args.feature})
 assert.equal(noTokenPkg.manifest.metering.data_tokenization.status,'not_applicable')
 assert.throws(()=>makeFactoryPackage({delivery,run,feature:{...args.feature,key:'other'}}))
 assert.throws(()=>makeFactoryPackage({delivery,run:{...run,id:'other'},feature:args.feature}))
 const inbound={schema:'token-factory-run-input-1',run_no:'RUN-1',task_no:'TASK-1',params:{operation:'prepare'},
  datasets:[{dataset_id:'DS-1',version:'v1',sha256:'a'.repeat(64),source_ref:'upstream:1',files:[{file_name:'x.csv',size_bytes:12}]}]}
 assert.equal(validateFactoryInput(inbound).datasets[0].dataset_id,'DS-1')
 assert.throws(()=>validateFactoryInput({...inbound,datasets:[...inbound.datasets,inbound.datasets[0]]}))
 assert.throws(()=>validateFactoryInput({...inbound,datasets:[{...inbound.datasets[0],sha256:'bad'}]}))
 assert.throws(()=>validateFactoryInput({...inbound,params:null}))
 assert.throws(()=>validateFactoryInput({...inbound,datasets:[{...inbound.datasets[0],files:{}}]}))
 const context=validateToolRunContext({run_no:'RUN-1',task_no:'TASK-1',run_token:'test-token',api_base:'https://factory.example/sci/api/v1/open',
  inputs_path:'/tool-runs/RUN-1/inputs',params:{operation:'prepare'},timeout_sec:120})
 const normalized=normalizeToolInputsEnvelope({code:0,data:{run_no:'RUN-1',task_closed:false,params:{operation:'prepare'},datasets:[{
  dataset:{id:1,catalog_no:'CAT-1',title:'Data',format:'csv'},files:[{id:2,file_name:'data.csv',size_bytes:12,sha256:'b'.repeat(64),download_url:'https://factory.example/file?sig=x'}]}]}},context)
 assert.equal(normalized.datasets[0].files[0].download_url,'https://factory.example/file?sig=x')
 assert.equal(normalized.datasets[0].version,null)
 assert.throws(()=>normalizeToolInputsEnvelope({code:0,data:{run_no:'RUN-1',task_closed:true,datasets:[]}},context))
 const httpCalls=[]
 const mockFetch=async(url,init={})=>{
  httpCalls.push({url:String(url),init})
  if(String(url).endsWith('/tool-runs/RUN-1/inputs'))return new Response(JSON.stringify({code:0,data:{run_no:'RUN-1',task_closed:false,params:{operation:'prepare'},datasets:[{
   dataset:{id:1,catalog_no:'CAT-1',title:'Data',format:'csv'},files:[{id:2,file_name:'data.csv',size_bytes:12,download_url:'https://factory.example/sci/api/v1/open/file'}]}]}}),{status:200,headers:{'Content-Type':'application/json'}})
  if(String(url).endsWith('/open/file'))return new Response('hello world!',{status:200,headers:{'Content-Type':'text/plain','Content-Disposition':'attachment; filename="data.csv"'}})
  return new Response(JSON.stringify({code:0,data:{accepted:true}}),{status:200,headers:{'Content-Type':'application/json'}})
 }
 const client=new SciToolClient({apiBase:context.api_base,fetchImpl:mockFetch})
 assert.equal((await client.createRun({tool_code:'TENSORLAB',input_dataset_ids:[1],params:{operation:'prepare'}})).accepted,true)
 const liveInputs=await client.inputs(context)
 assert.equal(liveInputs.datasets.length,1)
 const downloaded=await client.downloadInput(liveInputs.datasets[0].files[0],context.run_token)
 assert.equal(new TextDecoder().decode(downloaded),'hello world!')
 const uploadAck=await client.output(context.run_no,context.run_token,pkg,'tensorlab-test-key')
 assert.equal(uploadAck.accepted,true)
 assert.equal(httpCalls.at(-1).init.headers['X-Run-Token'],context.run_token)
 assert.equal(httpCalls.at(-1).init.headers['Idempotency-Key'],'tensorlab-test-key')
 assert.match(httpCalls.at(-1).url,/\/tool-runs\/RUN-1\/output$/)
 await client.progress(context.run_no,context.run_token,40,'处理张量')
 assert.equal(httpCalls.at(-1).init.headers['X-Run-Token'],context.run_token)
 await client.fail(context.run_no,context.run_token,'TEST_FAIL','模拟失败')
 await client.status(context.run_no,context.run_token)
 assert.match(httpCalls.at(-1).url,/\/tool-runs\/RUN-1$/)
 assert.deepEqual(validateToolUiSubmit({input_dataset_ids:[1,2],params:{operation:'prepare'},job_name:'张量任务'}).input_dataset_ids,[1,2])
 assert.throws(()=>validateToolUiSubmit({input_dataset_ids:['1'],params:{}}))
 assert.equal(FACTORY_BRIDGE,'sci-tool-bridge-v1')
 assert.equal(isFactoryBridgeMessage(bridgeMessage('ready'),['ready']),true)
 assert.equal(isFactoryBridgeMessage({source:'other',type:'ready',payload:{}},['ready']),false)
 receipt.version='demo-2'
 assert.equal(delivery.source.receipt.version,'demo-1')
 console.log('PASS',s.domain,'接收、片段供给、索引一致性、审核阻断与历史快照')
}
