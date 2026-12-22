let worker,counter=0
const pending=new Map()
function status(text){
 let el=document.getElementById('browser-runtime-status')
 if(!el){
  el=document.createElement('div');el.id='browser-runtime-status';el.role='status'
  el.style.cssText='position:fixed;bottom:10px;right:12px;z-index:80;max-width:85vw;padding:8px 12px;border:1px solid #ccd9e8;border-radius:8px;background:#f5f9ff;color:#365071;font:12px/1.5 system-ui'
  document.body.append(el)
 }
 el.textContent=text
}
function initialize(){
 status('正在启动浏览器实验引擎，首次加载约 14 MB…')
 worker=new Worker(new URL('./browser-worker.mjs',import.meta.url),{type:'module'})
 worker.onmessage=({data})=>{
  const item=pending.get(data.id)
  if(!item)return
  pending.delete(data.id)
  status(data.error?'浏览器运行未完成，可刷新后重试':'浏览器离线演示 · 数据保存于本浏览器')
  if(data.error)item.reject(Error(data.error))
  else item.resolve(data.result)
 }
 worker.onerror=e=>{
  for(const p of pending.values())p.reject(Error('浏览器引擎加载失败，请刷新重试。'+e.message))
  pending.clear();worker.terminate();worker=null
  status('浏览器引擎加载失败，请刷新重试')
 }
}
export async function browserCall(path,args={}){
 const request=()=>new Promise((resolve,reject)=>{
  if(!worker)initialize()
  const id=++counter
  pending.set(id,{resolve,reject})
  worker.postMessage({id,path,args})
 })
 return navigator.locks?navigator.locks.request('tensorlab-browser-python-records-1:'+new URL('./',import.meta.url).pathname,request):request()
}
