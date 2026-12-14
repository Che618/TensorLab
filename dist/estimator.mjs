// Synthetic successful output lengths. Each point stores the input feature,
// three v2.0 contracts and three v1.0 contracts. These are not benchmark data.
export const traces = {
 image:[
  [10,125,154,95,117,148,85],
  [14,154,181,103,122,164,89],
  [18,159,190,112,147,176,102],
  [22,177,195,121,155,174,111],
  [26,195,211,139,186,203,135],
  [30,212,248,154,183,225,134],
  [34,229,269,162,205,242,142],
  [36,243,286,171,222,255,151],
  [39,274,304,191,239,276,167],
  [43,301,339,215,257,310,174],
  [49,323,381,227,280,334,184]
 ],
 text:[
  [72,89,111,64,85,99,58],
  [84,105,124,69,100,116,65],
  [94,112,130,76,108,123,72],
  [101,119,139,82,113,132,77],
  [105,126,150,87,119,140,81],
  [109,133,157,93,126,150,85],
  [112,140,167,98,136,156,89],
  [115,149,175,104,141,168,98],
  [120,162,192,114,152,179,103],
  [125,173,208,126,165,193,112],
  [138,188,223,138,178,207,126]
 ]
}
// Feature extracted from the input pixels, before detection. Per 1024x512
// frame, take a 128x64 grayscale thumbnail and count horizontal differences
// above 20, as a percentage of the 127*64 adjacent pixel pairs.
const edgeDensity=[34.1,37.3,17.0]
export const modes={model:'模型建议',rule:'规则基线',manual:'手动指定'}
export function estimate(c,s,bank=traces){
 const feature=c.mode==='image'?edgeDensity[s.index]:s.lines.join('\n').length
 if(!Number.isFinite(feature)||![0,1].includes(c.v)||![0,1,2].includes(c.k))return null
 const column=1+c.v*3+c.k
 const data=(bank?.[c.mode]||[]).filter(r=>Number.isFinite(r[0])&&Number.isFinite(r[column])&&r[column]>0)
 if(data.length<5||feature<Math.min(...data.map(r=>r[0]))||feature>Math.max(...data.map(r=>r[0])))return null
 const neighbors=data.map(r=>({x:r[0],y:r[column]}))
  .sort((a,b)=>Math.abs(a.x-feature)-Math.abs(b.x-feature)||a.x-b.x).slice(0,5)
 const lengths=neighbors.map(x=>x.y).sort((a,b)=>a-b)
 return {model:'KNN-P80-demo-v1',feature,neighbors,output:lengths[Math.ceil(.8*lengths.length)-1]}
}
export function propose(c,s,b,choice,bank=traces){
 const policy=modes[c.policy]?c.policy:'model'
 const cap=c.budget
 const core={policy,cap,input:b.input,prompt:b.prompt,rule:b.tokens}
 if(choice==='unknown')return {...core,source:'unknown',requested:null,granted:0}
 if(choice==='hit'||choice==='convert')return {...core,source:'reuse',requested:0,granted:0}
 const model=policy==='model'?estimate(c,s,bank):null
 const source=policy==='model'&&!model?'fallback':policy
 const overhead=b.input+b.prompt
 const requested=source==='manual'?c.manual??1536:model?Math.ceil((overhead+model.output)/16)*16:b.tokens
 const invalid=!Number.isInteger(requested)||requested<=overhead||!Number.isInteger(cap)||cap<0||cap>4096
 const granted=invalid||requested>cap?0:requested
 return {...core,source,model,requested,granted,invalid,output:Math.max(0,requested-overhead)}
}
