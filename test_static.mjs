// 只提供静态文件，验证 GitHub Pages 子路径中的浏览器计算与持久化。
import {createServer} from 'node:http'
import {readFile,stat} from 'node:fs/promises'
import {resolve,extname,sep} from 'node:path'
import {createRequire} from 'node:module'
import assert from 'node:assert/strict'
const require=createRequire(import.meta.url)
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright')
const root=resolve(process.env.STATIC_SITE||'_site')
const mime={'.mjs':'text/javascript','.js':'text/javascript','.html':'text/html','.json':'application/json','.css':'text/css','.wasm':'application/wasm','.png':'image/png','.svg':'image/svg+xml'}
let apiRequests=0
const server=createServer(async(req,res)=>{
 try{
  const pathname=decodeURIComponent(new URL(req.url,'http://localhost').pathname)
  if(pathname.includes('/api/'))apiRequests++
  if(!pathname.startsWith('/TensorLab/'))throw Error('not found')
  let file=resolve(root,pathname.slice('/TensorLab/'.length)||'index.html')
  if(!file.startsWith(root+sep))throw Error('outside site')
  if((await stat(file)).isDirectory())file=resolve(file,'index.html')
  res.setHeader('Content-Type',mime[extname(file)]||'application/octet-stream')
  res.end(await readFile(file))
 }catch{res.writeHead(404);res.end('not found')}
})
await new Promise(done=>server.listen(0,'127.0.0.1',done))
const url='http://127.0.0.1:'+server.address().port+'/TensorLab/'
let browser
try{
 browser=await chromium.launch({headless:true,...(process.env.PLAYWRIGHT_CHANNEL?{channel:process.env.PLAYWRIGHT_CHANNEL}:{})})
 const context=await browser.newContext({viewport:{width:1440,height:1000}})
 const p=await context.newPage(),errors=[]
 p.setDefaultTimeout(90000)
 p.on('dialog',d=>d.accept())
 p.on('pageerror',e=>errors.push(e.message))
 await context.route('**/*',route=>new URL(route.request().url()).origin===new URL(url).origin?route.continue():route.abort())
 const op=x=>p.locator('[data-op="'+x+'"]').first().click()
 const act=async x=>{
  const dialog=p.locator('dialog[open] [data-action="'+x+'"]')
  await (await dialog.count()?dialog.first():p.locator('[data-action="'+x+'"]').first()).click()
  if(x.startsWith('nav:'))await p.waitForSelector('#app[data-page="'+x.slice(4)+'"]')
  await p.waitForFunction(()=>!document.querySelector('.processing'))
 }
 const ready=()=>p.waitForSelector('.scienceCase.selected')
 await p.goto(url);await p.waitForSelector('nav a')
 await p.locator('nav a[href="#evolve"]').click();await p.locator('.researchTabs a[href="#one"]').click();await op('run')
 await p.waitForSelector('#oneResult table')
 assert.match(await p.locator('#oneResult').innerText(),/563/)
 await p.locator('.researchTabs a[href="#loop"]').click();await op('learn')
 await p.waitForSelector('[data-op="trainRow:0"]')
 await p.locator('.researchTabs a[href="#models"]').click();await p.locator('[data-op^="publish:"]').first().click()
 await p.waitForFunction(()=>document.querySelector('#version').innerText.includes('P1'))
 await p.reload();await p.waitForSelector('nav a')
 assert.match(await p.locator('#version').innerText(),/P1/)
 await p.selectOption('#batch',{index:1})
 await p.locator('.researchTabs a[href="#history"]').click();await op('transfer')
 await p.waitForSelector('[data-op="json:transfer"]')
 assert.match(await p.locator('main').innerText(),/5,028/)
 await p.locator('.researchTabs a[href="#lab"]').click();await op('start')
 await p.waitForFunction(()=>document.querySelector('[data-op="resume"]')?.disabled&&document.querySelector('main table')?.querySelectorAll('tbody tr').length===8)
 await p.locator('.researchTabs a[href="#loop"]').click();await op('learn')
 await p.waitForFunction(()=>document.querySelector('[data-op="trainRow:0"]')&&document.querySelector('main').innerText.includes('P2'))
 await p.locator('.researchTabs a[href="#models"]').click()
 assert.match(await p.locator('#version').innerText(),/P1/)
 assert.equal(await p.locator('[data-op^="publish:"]').first().isDisabled(),true)
 await p.locator('aside a[href="#evolve"]').click()
 await p.waitForSelector('.researchTabs a.selected[href="#evolve"]')
 assert.match(await p.locator('main h1').innerText(),/反馈驱动策略优化/)
 assert.match(await p.locator('main').innerText(),/本轮候选未通过/)
 for(const width of [900,390]){
  await p.setViewportSize({width,height:950})
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false)
 }
 await p.setViewportSize({width:1440,height:1000})
 await p.locator('aside a[href="tools.html#receive"]').click()
 await p.waitForSelector('#app[data-page="receive"]')
 assert.match(await p.locator('#app').innerText(),/优质数据接收/)
 for(const width of [900,390]){
  await p.setViewportSize({width,height:950})
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false)
 }
 await p.setViewportSize({width:1440,height:1000})
 console.log('PASS 浏览器预算计算、训练、发布、跨批对照、八种实验、退化拒绝')

 for(const id of ['ocean','astro','life']){
  await p.goto(url+'tools.html#science-'+id)
  await p.locator('[data-action="science:'+id+'"].selected').waitFor()
  await act('receive');await p.locator('#receiveConfirm').check();await act('receiveSave')
  assert.match(await p.locator('.collectionFlow').innerText(),/来源已登记/)
  await act('supplyPreview');await p.locator('#supplyConfirm').check()
  const download=p.waitForEvent('download');await act('supplyExport')
  const data=JSON.parse(await readFile(await (await download).path(),'utf8'))
  assert.equal(data.source.receipt.nature,'synthetic')
  assert.ok(data.fragments.length>0)
  await p.reload();await ready()
  assert.match(await p.locator('.collectionFlow').innerText(),/来源已登记/)
  await act('nav:history');assert.equal(await p.locator('[data-action="deliveryInfo:'+data.id+'"]').count(),1)
  await act('nav:science');await act('quick:repeat')
  assert.match(await p.locator('.scienceFacts').innerText(),/复用 6 \/ 6/)
  await act('scienceOutput');assert.match(await p.locator('.scienceFacts').innerText(),/跳过后续 2/)
  await act('scienceOutput')
  for(const width of [900,390]){
   await p.setViewportSize({width,height:950})
   assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false)
  }
  await p.setViewportSize({width:1440,height:1000})
  console.log('PASS',id,'静态接收、供给、刷新恢复、复用和响应式布局')
 }
 await p.locator('.extraTools summary').click();await act('nav:hub')
 assert.equal(await p.locator('#hocr').isDisabled(),true)
 assert.equal(await p.locator('#hembed').isDisabled(),true)
 await p.locator('#harchive').click()
 await p.waitForFunction(()=>document.querySelector('#hmsg').innerText.includes('已按当前任务归档'))
 await p.reload();await p.waitForSelector('#hfind');await p.locator('#hfind').click()
 await p.waitForFunction(()=>/找到 [1-9]/.test(document.querySelector('#hlist').innerText))
 await p.goto(url+'v7.html');await p.waitForSelector('nav a')
 for(const key of ['trial','loop','compare','data','tools']){
  await p.locator('nav a[href="#'+key+'"]').click();await p.waitForSelector('nav a.active[href="#'+key+'"]')
 }
 assert.equal(apiRequests,0)
 assert.deepEqual(errors,[])
 console.log('PASS 静态归档、旧版入口、无后端请求、无外站请求')
}finally{
 await browser?.close()
 server.closeAllConnections()
 await new Promise(done=>server.close(done))
}
