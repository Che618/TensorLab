// 祖先闭包约束。在单份数据的不同目标前缀之间选择。
export function allocate(tasks,cache,limit){
 if(!Number.isFinite(limit)||limit<0)throw Error('请输入非负容量')
 const groups=new Map(),unit=Math.max(1,Math.ceil(limit/2048))
 for(const r of tasks){
  if(r.failed||r.quarantined)continue
  if(!groups.has(r.src))groups.set(r.src,new Map())
  const items=groups.get(r.src),keys=[]
  let bytes=0,gain=0
  for(const s of r.steps){
   const a=cache.get(s.key)
   if(!a||a.checksum!==s.checksum)break
   keys.push(s.key)
   bytes+=a.output.data.byteLength??new TextEncoder().encode(JSON.stringify(a.output.data)).length
   gain+=Math.max(0,(a.build||0)-(s.estimatedRead||0))
   const item=items.get(s.key)||{name:r.name,end:s.name,keys:[...keys],bytes,value:0}
   item.value+=gain
   items.set(s.key,item)
  }
 }
 let states=new Map([[0,{value:0,bytes:0,picks:[]}]])
 for(const options of groups.values()){
  const next=new Map(states)
  for(const [k,state] of states)for(const item of options.values()){
   const idx=k+Math.ceil(item.bytes/unit)
   if(idx*unit<=limit&&state.value+item.value>(next.get(idx)?.value??0))
     next.set(idx,{value:item.value+state.value,bytes:item.bytes+state.bytes,picks:[...state.picks,item]})
  }
  states=next
 }
 return [...states.values()].sort((a,b)=>b.value-a.value||a.bytes-b.bytes)[0]
}
