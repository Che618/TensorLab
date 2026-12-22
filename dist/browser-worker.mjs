import {loadPyodide} from './vendor/pyodide/pyodide.mjs'

let runtime
const sync=(python,read)=>new Promise((resolve,reject)=>python.FS.syncfs(read,e=>e?reject(e):resolve()))
async function initialize(){
 const python=await loadPyodide({indexURL:new URL('./vendor/pyodide/',import.meta.url).href})
 await python.loadPackage('pillow')
 const appDir='/tensorlab'+new URL('./',import.meta.url).pathname.replace(/\/$/,'')
 python.FS.mkdirTree(appDir+'/records')
 python.FS.mount(python.FS.filesystems.IDBFS,{},appDir+'/records')
 await sync(python,true)
 const manifest=await (await fetch(new URL('./python/manifest.json',import.meta.url))).json()
 if(manifest.protocol!=='tensorlab-browser-1')throw Error('浏览器源码版本不匹配，请刷新页面')
 await Promise.all(manifest.files.map(async name=>{
  if(!/^[\w-]+\.(py|json)$/.test(name))throw Error('无效源码清单')
  const response=await fetch(new URL('./python/'+name,import.meta.url))
  if(!response.ok)throw Error('缺少浏览器算法文件 '+name)
  python.FS.writeFile(appDir+'/'+name,new Uint8Array(await response.arrayBuffer()))
 }))
 python.globals.set('APP_ROOT',appDir)
 python.runPython(`
import sys,os,json
sys.path.insert(0,APP_ROOT)
os.chdir(APP_ROOT)
import v8,rsi,supply,resources
def _no_gateway(*args,**kwargs):
    raise ValueError('线上离线演示不发出模型请求，真实调用请使用本地服务')
supply.gateway=_no_gateway
def _browser_dispatch(route,raw):
    try:
        data=json.loads(raw)
        if route in ('ocr','embeddings'):
            raise ValueError('此扩展需要本地模型服务，线上可导入标注、回放或查看内置特征')
        if route.startswith('v8-'):
            if data.get('provider')=='live':
                raise ValueError('线上不发送付费模型请求，可使用离线模拟或导入回放')
            result=v8.handle(route[3:],data)
        elif route.startswith('rsi-'):
            if route=='rsi-live':
                raise ValueError('真实网关调用需使用本地服务')
            result=rsi.handle(route,data)
        elif route in ('assets','archive','restore'):
            result=resources.handle(route,data)
        else:
            result=supply.handle(route,data)
        return json.dumps(result,ensure_ascii=False,allow_nan=False)
    except Exception as error:
        return json.dumps({'error':str(error)},ensure_ascii=False)
`)
 return python
}
let queue=Promise.resolve()
self.onmessage=({data:{id,path,args}})=>{
 queue=queue.catch(()=>{}).then(async()=>{
  try{
   runtime??=initialize().catch(e=>{runtime=null;throw e})
   const python=await runtime
   await sync(python,true)
   const fn=python.globals.get('_browser_dispatch')
   let result
   try{result=JSON.parse(fn(path,JSON.stringify(args)))}finally{fn.destroy()}
   await sync(python,false)
   self.postMessage({id,result})
  }catch(error){self.postMessage({id,error:'浏览器实验引擎未完成保存或运行。'+error.message})}
 })
}
