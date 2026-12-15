// 新建回执丢失的页面回归。使用全新临时宿主，只写合成标题与正文。
// usage: node retry-verify.mjs "<Playwright 入口>" "<Edge 程序>" ["<宿主内核 app 目录>"]
import assert from 'node:assert/strict'
import path from 'node:path'
import {pathToFileURL} from 'node:url'
import {randomUUID} from 'node:crypto'
const [pw,edge,...extra] = process.argv.slice(2)
if(!pw||!edge)throw Error('usage: node retry-verify.mjs "<Playwright 入口>" "<Edge 程序>" ["<宿主内核 app 目录>"]')
const url = name => pathToFileURL(path.resolve(name)).href
const {chromium} = await import(pathToFileURL(path.resolve(pw)).href)
const {startHost,makeTempRoot,removeRoot,waitFor,hostAppPath} = await import(url('test-harness.mjs'))
const kernel = extra[0] && !extra[0].startsWith('--') ? path.resolve(extra[0]) : hostAppPath(process.argv)
const browser = await chromium.launch({executablePath:edge,headless:true,
  args:['--disable-background-networking','--disable-sync','--no-first-run','--disable-component-update']})
async function trial(rollover,edit=false) {
  const root=makeTempRoot('desk-codex-ui-')
  let host,context
  try {
    host=await startHost({root,hostApp:kernel})
    await host.admin('open',{options:{}})
    context=await browser.newContext({timezoneId:'Asia/Shanghai',serviceWorkers:'block'})
    const page=await context.newPage()
    page.setDefaultTimeout(10000)
    const file=url('留白书桌.html')
    await page.route('**/*',r=>r.request().url()===file?r.continue():r.abort())
    const ids=[], sequence=[]
    let attached
    await page.exposeFunction('deskInvoke',async(name,args)=>{
      attached??=await host.page('attach')
      const r=await host.page('invoke',{handle:attached.handle,name,args})
      if (name==='workspace_create') {
        if(!ids.includes(args.operationId)) ids.push(args.operationId)
        sequence.push({attempt:sequence.length+1,key:ids.indexOf(args.operationId)+1,response:r.code??'ok'})
      }
      return r
    })
    await page.addInitScript(()=>{
      window.blankDeskBridge={openSession:()=>({invoke:(name,args={})=>window.deskInvoke(name,args),close(){}})}
    })
    await page.goto(file)
    const {handle}=await host.page('attach')
    const call=(name,args={})=>host.page('invoke',{handle,name,args})
    const until=state=>waitFor(async()=>(await call('time_read')).state===state)
    async function book(duration) {
      const {version}=await call('time_read')
      const startMs=Date.now()+700
      const result=await call('time_set',{baseVersion:version,startMs,endMs:startMs+duration,operationId:randomUUID()})
      assert.ok(result.ok,result.code)
      await until('offered')
    }
    const waitEdit=()=>page.waitForFunction(()=>!document.querySelector('#text').readOnly)
    const save=async()=>{
      const before=sequence.length
      await page.click('#save')
      await waitFor(()=>sequence.length>before)
      await waitEdit()
    }
    await book(rollover?5000:30000)
    await page.click('#shelf')
    await page.waitForSelector('#empty')
    await page.click('#another')
    await page.fill('#title','SYNTHETIC')
    await page.fill('#text','SYNTHETIC_TEXT')
    assert.equal((await host.admin('armDropNextWrite')).armed,true)
    await save()
    const initial=await page.innerText('#toast')
    assert.equal(sequence[0].response,'storage_error')
    const before=(await call('workspace_list')).items.length
    assert.equal(before,1)
    if(rollover){await until('closed');await book(30000)}
    if(edit){
      await page.fill('#text','SYNTHETIC_TEXT_CHANGED')
      await page.click('#save')
      await waitEdit()
    }else await save()
    const firstRetry=await page.innerText('#toast')
    const retryEnabled=await page.isEnabled('#save')
    if(retryEnabled&&!edit)await save()
    const draftPreserved=await page.inputValue('#text')===(edit?'SYNTHETIC_TEXT_CHANGED':'SYNTHETIC_TEXT')
    const hint=await page.innerText('#draft')
    if(!retryEnabled&&rollover){
      await page.keyboard.press('Control+s')
      await page.click('#libraryFromEditor')
      await page.waitForSelector('#warning[open]')
      await page.click('#stay')
      await waitEdit()
      assert.equal(await page.inputValue('#text'),'SYNTHETIC_TEXT')
    }
    const final=await page.innerText('#toast')
    const items=(await call('workspace_list')).items
    const rows=[]
    for(const {itemId} of items)rows.push(await call('workspace_read',{itemId}))
    const equalContent=rows.every(r=>r.ok&&r.title==='SYNTHETIC'&&r.text==='SYNTHETIC_TEXT')
    const {version}=await call('time_read')
    assert.ok((await call('time_cancel',{baseVersion:version,operationId:randomUUID()})).ok)
    await until('closed')
    const v=await host.admin('verify')
    return {rollover,edit,draftPreserved,hint,sequence,initial,firstRetry,retryEnabled,final,before,after:items.length,
      distinctIds:new Set(items.map(x=>x.itemId)).size,equalContent,finalSlotVerify:v.verdict,
      result:items.length!==1?'DUPLICATE':
        !equalContent||!draftPreserved||v.verdict!=='match'?'FAIL':
        (edit?sequence.length===1:rollover?sequence.every(a=>a.key===1):
        sequence.length===2&&sequence[1].key===1&&sequence[1].response==='ok')?'PASS':'FAIL'}
  }finally{
    await context?.close()
    await host?.stop()
    removeRoot(root)
  }
}
try {
  const cases=[await trial(false),await trial(true),await trial(false,true)]
  console.log(JSON.stringify({node:process.version,edge:browser.version(),cases},null,2))
  if(cases.some(c=>c.result!=='PASS'))process.exitCode=1
}finally{await browser.close()}
