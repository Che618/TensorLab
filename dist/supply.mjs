export const browserMode=globalThis.document?.querySelector('meta[name="tensorlab-runtime"]')?.content==='browser'
export async function api(path,data={}){
 if(browserMode){
  const {browserCall}=await import('./browser-api.mjs')
  const result=await browserCall(path,data)
  if(result.error)throw Error(result.error)
  return result
 }
 const response=await fetch('/api/task-supply/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})
 if(!response.ok)throw Error('请使用 TensorLab V7 的 start.py 启动服务')
 const value=await response.json()
 if(value.error)throw Error(value.error)
 return value
}
export const screen=()=>`<section class="panel supply4">
<h2>任务供给 · 算法与执行记录</h2>
<p id="contract"></p><div id="summary4"></div>
<div class="cols4"><div>
<h3>01　检查复用条件</h3><p id="resource4"></p><div id="nodes4"></div>
<h3>02　生成预算</h3>
<p>仅在需要生成新答案时使用。发送内容以文本框为准，图片只关联工具运行记录，不发送像素。</p>
<input id="model4" placeholder="目标模型名或版本（与网关一致）">
<input id="fields4" placeholder="选填 JSON 必填字段，例如 设备号,温度,单位">
<select id="mode4"><option>Baseline</option><option value="Rule">规则预算 · 无需训练</option><option>ETT-Z</option><option>ETT-O</option></select>
<small>规则预算根据问题字数和分析类关键词给出输出建议，仅供对照。检查计划不会调用模型。</small>
<textarea id="q4" rows="6" placeholder="输入问题，可附加当前文档内容"></textarea>
<button id="insert4" class="secondary sm">附加当前正文</button>
<button id="plan4" class="primary sm">检查供给计划</button>
<p role="status" id="status4"></p>
<button id="go4" disabled class="secondary sm">执行计划</button>
<pre id="answer4"></pre>
<div id="review4" hidden><button class="primary sm" id="ok4">审核通过</button> <button class="secondary sm" id="no4">拒绝复用</button></div>
</div><div><h3>03　反馈与策略</h3>
<p>工作台的异常反馈会隔离关联结果。候选策略由管理员评估、发布或回滚。</p>
<button id="reload4" class="secondary sm">刷新最近 25 条记录</button>
<div id="events4"></div></div></div></section>`
export function mount(run,outputs,ready){
 const el=k=>document.getElementById(k+'4')
 const status=t=>el('status').textContent=t
 let plan,result
 async function refresh(){
   const v=await api('status')
   if(!el('summary'))return
   el('summary').textContent='当前策略 '+v.version+'　·　复用 '+(v.reuse?'开启':'关闭')+'　·　估计器 '+(v.estimator==='unconfigured'?'待接入':v.estimator)+'　·　灵眸 '+(v.gateway?'已配置地址':'待接入')
   el('events').replaceChildren()
   const titles={reuse:'结果复用',decision:'供给计划',result:'结果登记',feedback:'质量反馈',quality:'人工审核',failure:'未执行成功',execution:'实际用量',budget:'预算提示'}
   for(const r of v.records){
    const item=document.createElement('details'),title=document.createElement('summary'),block=document.createElement('pre')
    title.textContent='#'+r.seq+'　'+(titles[r.kind]||r.kind)+'　'+r.tid.slice(0,8)
    block.textContent=JSON.stringify(JSON.parse(r.detail),null,2)
    item.append(title,block)
    if(r.kind==='result'&&!JSON.parse(r.detail).hit){
      let show=document.createElement('button')
      show.className='secondary sm';show.textContent='查看答案与审核状态'
      show.onclick=()=>safe(async()=>{const data=await api('answer',{task_id:r.tid});result=data;el('answer').textContent=data.body;el('review').hidden=data.quality!=='review';status('任务 '+data.task_id.slice(0,8)+' · '+data.quality)})
      item.append(show)
    }
    el('events').append(item)
   }
 }
 const safe=async fn=>{try{await fn()}catch(e){if(el('status'))status(e.message)}}
 el('resource').textContent=ready?run.name+' · '+run.id+' · 复用 '+run.hits+'/'+run.steps.length:'请先返回工作台，执行当前配置。'
 for(const s of ready?run.steps:[]){
  const p=document.createElement('p');p.textContent=(s.hit?'✓ 复用　':'＋ 计算　')+s.name+' · '+s.reason;el('nodes').append(p)
 }
 el('plan').disabled=!ready
 el('insert').disabled=!ready||run.mode!=='text'
 el('insert').onclick=()=>{el('q').value+='\n'+(outputs[1]||outputs[0]).data;reset()}
 function reset(){plan=null;el('go').disabled=true;status('')}
 for(let key of ['model','q','mode','fields'])el(key).oninput=reset
 el('plan').onclick=()=>safe(async()=>{
   reset();el('review').hidden=true;el('answer').textContent=''
   const req=()=>({runId:run.id,model:el('model').value,text:el('q').value,mode:el('mode').value,fields:el('fields').value.split(/[,，]/).map(x=>x.trim()).filter(Boolean)})
   const d=req();await api('register',{run})
   const p=await api('tasks',d)
   if(JSON.stringify(req())!==JSON.stringify(d))return reset()
   plan=p;status(p.hit?'命中已审核答案，无需调用模型。':(p.budget?'规则建议 '+p.budget+' 个输出 Token。':'')+'未命中。执行时将按所选模式尝试调用网关，可能产生费用。')
   el('go').disabled=false;el('go').textContent=p.hit?'读取历史答案':'执行生成';await refresh()
 })
 el('go').onclick=()=>safe(async()=>{
   el('go').disabled=true
   try{result=await api('execute',{task_id:plan.task_id,allow_call:!plan.hit})
   el('answer').textContent=result.body;el('review').hidden=result.hit;status(result.hit?'已复用':'请审核答案后开放复用')}
   finally{await refresh()}
 })
 for(const key of ['ok','no'])el(key).onclick=()=>safe(async()=>{
   await api('review',{task_id:result.task_id,approved:key==='ok'})
   el('review').hidden=true;status('已登记审核结果');await refresh()
 })
 el('reload').onclick=()=>safe(refresh);safe(refresh)
}
