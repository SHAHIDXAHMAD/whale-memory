// 预约/改约/撤回回执丢失的进程内回收回归：只使用合成时间、合成作品库与全新临时目录。
// usage: node time-orphan-verify.mjs
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {makeTempRoot,removeRoot,sleep} from './test-harness.mjs'
import {createHostEnvironment} from './backend/host-environment.mjs'
import {createInteractiveFixture} from './interactive-host.mjs'

const blockPlanUpdates = db => db.exec(
  "CREATE TRIGGER test_block_plan BEFORE UPDATE ON plan BEGIN SELECT RAISE(FAIL, 'SYNTHETIC_PLAN_FAILURE'); END"
)
const slotsOf = env => env.scheduler.list(env.cfg.scope)

async function sameTokenRetry() {
  const base=makeTempRoot('desk-time-retry-')
  let fixture
  try{
    const env=createHostEnvironment({base})
    fixture=createInteractiveFixture({env,options:{}})
    const handle=(await fixture.adapter.attach()).handle
    blockPlanUpdates(fixture._db)
    const args={baseVersion:0,startMs:Date.now()+10000,endMs:Date.now()+14000,operationId:randomUUID()}
    const first=await fixture.adapter.invoke(handle,'time_set',args)
    assert.equal(first.code,'storage_error')
    assert.equal(slotsOf(env).length,1)
    fixture._db.exec('DROP TRIGGER test_block_plan')
    const retry=await fixture.adapter.invoke(handle,'time_set',args)
    assert.equal(retry.ok,true,JSON.stringify(retry))
    assert.equal(retry.version,1)
    const slots=slotsOf(env)
    assert.equal(slots.length,1)
    assert.equal(slots[0].state,'scheduled')
    const plan=fixture._db.prepare('SELECT slot_ref FROM plan WHERE id=1').get()
    assert.equal(plan.slot_ref,slots[0].id)
    const token=fixture._db.prepare('SELECT state FROM tokens WHERE token=?').get(args.operationId)
    assert.equal(token.state,'done')
    return {first:first.code,retry:retry.ok,slots:slots.length,planVersion:retry.version,token:token.state,result:'PASS'}
  }finally{
    try{await fixture?.close()}catch{}
    removeRoot(base)
  }
}

async function changedTokenDiscardsOrphan() {
  const base=makeTempRoot('desk-time-orphan-')
  let fixture
  try{
    const env=createHostEnvironment({base})
    fixture=createInteractiveFixture({env,options:{}})
    const handle=(await fixture.adapter.attach()).handle
    blockPlanUpdates(fixture._db)
    const oldStart=Date.now()+700
    const oldArgs={baseVersion:0,startMs:oldStart,endMs:oldStart+4000,operationId:randomUUID()}
    const first=await fixture.adapter.invoke(handle,'time_set',oldArgs)
    assert.equal(first.code,'storage_error')
    const oldSlot=slotsOf(env)[0]
    assert.equal(oldSlot.state,'scheduled')
    fixture._db.exec('DROP TRIGGER test_block_plan')
    const newStart=Date.now()+10000
    const second=await fixture.adapter.invoke(handle,'time_set',{
      baseVersion:0,startMs:newStart,endMs:newStart+4000,operationId:randomUUID()
    })
    assert.equal(second.ok,true,JSON.stringify(second))
    const afterSecond=slotsOf(env)
    const oldAfter=afterSecond.find(s=>s.id===oldSlot.id)
    const newAfter=afterSecond.find(s=>s.starts===newStart)
    assert.equal(oldAfter.state,'cancelled')
    assert.equal(oldAfter.reason,'orphan_cleanup')
    assert.equal(newAfter.state,'scheduled')
    const plan=fixture._db.prepare('SELECT version,slot_ref FROM plan WHERE id=1').get()
    assert.equal(plan.version,1)
    assert.equal(plan.slot_ref,newAfter.id)
    const oldToken=fixture._db.prepare('SELECT state FROM tokens WHERE token=?').get(oldArgs.operationId)
    assert.equal(oldToken.state,'abandoned')
    const oldReplay=await fixture.adapter.invoke(handle,'time_set',oldArgs)
    assert.equal(oldReplay.code,'operation_conflict')
    await sleep(900)
    env.scheduler.tick()
    const afterTick=slotsOf(env)
    assert.equal(afterTick.find(s=>s.id===oldSlot.id).state,'cancelled')
    assert.equal(afterTick.filter(s=>['scheduled','offered','active','closing'].includes(s.state)).length,1)
    assert.equal(afterTick.filter(s=>s.state==='offered').length,0)
    const page=await fixture.adapter.invoke(handle,'time_read',{})
    assert.equal(page.slot.startMs,newStart)
    return {oldSlot:oldAfter.state,oldReason:oldAfter.reason,oldToken:oldToken.state,
      oldReplay:oldReplay.code,newSlot:newAfter.state,activeSlots:1,offeredAfterTick:0,result:'PASS'}
  }finally{
    try{await fixture?.close()}catch{}
    removeRoot(base)
  }
}

async function failedCleanupFailsClosed() {
  const base=makeTempRoot('desk-time-cleanup-fail-')
  let fixture
  try{
    const env=createHostEnvironment({base})
    fixture=createInteractiveFixture({env,options:{}})
    const handle=(await fixture.adapter.attach()).handle
    blockPlanUpdates(fixture._db)
    const oldStart=Date.now()+700
    const oldArgs={baseVersion:0,startMs:oldStart,endMs:oldStart+4000,operationId:randomUUID()}
    const first=await fixture.adapter.invoke(handle,'time_set',oldArgs)
    assert.equal(first.code,'storage_error')
    fixture._db.exec('DROP TRIGGER test_block_plan')
    const originalStop=env.scheduler.stop
    env.scheduler.stop=()=>({ok:false,code:'closed'})
    const newStart=Date.now()+10000
    const nextArgs={baseVersion:0,startMs:newStart,endMs:newStart+4000,operationId:randomUUID()}
    let blocked
    try{blocked=await fixture.adapter.invoke(handle,'time_set',nextArgs)}
    finally{env.scheduler.stop=originalStop}
    assert.equal(blocked.code,'storage_error')
    assert.equal(slotsOf(env).filter(s=>s.state==='scheduled').length,1)
    assert.equal(fixture._db.prepare('SELECT version FROM plan WHERE id=1').get().version,0)
    const oldToken=fixture._db.prepare('SELECT state FROM tokens WHERE token=?').get(oldArgs.operationId)
    assert.equal(oldToken.state,'pending')
    const retry=await fixture.adapter.invoke(handle,'time_set',nextArgs)
    assert.equal(retry.ok,true,JSON.stringify(retry))
    assert.equal(slotsOf(env).filter(s=>s.state==='scheduled').length,1)
    const oldAfter=slotsOf(env).find(s=>s.starts===oldStart)
    assert.equal(oldAfter.state,'cancelled')
    assert.equal(fixture._db.prepare('SELECT state FROM tokens WHERE token=?').get(oldArgs.operationId).state,'abandoned')
    return {first:first.code,blocked:blocked.code,retry:retry.ok,activeScheduled:1,result:'PASS'}
  }finally{
    try{await fixture?.close()}catch{}
    removeRoot(base)
  }
}

async function reviseSameTokenRetry() {
  const base=makeTempRoot('desk-time-revise-retry-')
  let fixture
  try{
    const env=createHostEnvironment({base})
    fixture=createInteractiveFixture({env,options:{}})
    const handle=(await fixture.adapter.attach()).handle
    const initialStart=Date.now()+30000
    const initial=await fixture.adapter.invoke(handle,'time_set',{
      baseVersion:0,startMs:initialStart,endMs:initialStart+4000,operationId:randomUUID()
    })
    assert.equal(initial.ok,true,JSON.stringify(initial))
    blockPlanUpdates(fixture._db)
    const revisedStart=Date.now()+700
    const reviseArgs={baseVersion:initial.version,startMs:revisedStart,endMs:revisedStart+4000,operationId:randomUUID()}
    const first=await fixture.adapter.invoke(handle,'time_set',reviseArgs)
    assert.equal(first.code,'storage_error')
    const pendingSlots=slotsOf(env)
    assert.equal(pendingSlots.find(s=>s.starts===initialStart).state,'cancelled')
    assert.equal(pendingSlots.find(s=>s.starts===revisedStart).state,'scheduled')
    fixture._db.exec('DROP TRIGGER test_block_plan')
    const retry=await fixture.adapter.invoke(handle,'time_set',reviseArgs)
    assert.equal(retry.ok,true,JSON.stringify(retry))
    assert.equal(retry.version,initial.version+1)
    const revised=slotsOf(env).find(s=>s.starts===revisedStart)
    const plan=fixture._db.prepare('SELECT slot_ref FROM plan WHERE id=1').get()
    assert.equal(plan.slot_ref,revised.id)
    assert.equal(revised.state,'scheduled')
    const token=fixture._db.prepare('SELECT state FROM tokens WHERE token=?').get(reviseArgs.operationId)
    assert.equal(token.state,'done')
    return {first:first.code,retry:retry.ok,retryVersion:retry.version,token:token.state,result:'PASS'}
  }finally{
    try{await fixture?.close()}catch{}
    removeRoot(base)
  }
}

async function reviseChangedTokenDiscardsOrphan() {
  const base=makeTempRoot('desk-time-revise-orphan-')
  let fixture
  try{
    const env=createHostEnvironment({base})
    fixture=createInteractiveFixture({env,options:{}})
    const handle=(await fixture.adapter.attach()).handle
    const initialStart=Date.now()+30000
    const initial=await fixture.adapter.invoke(handle,'time_set',{
      baseVersion:0,startMs:initialStart,endMs:initialStart+4000,operationId:randomUUID()
    })
    assert.equal(initial.ok,true,JSON.stringify(initial))
    blockPlanUpdates(fixture._db)
    const revisedStart=Date.now()+700
    const reviseArgs={baseVersion:initial.version,startMs:revisedStart,endMs:revisedStart+4000,operationId:randomUUID()}
    const first=await fixture.adapter.invoke(handle,'time_set',reviseArgs)
    assert.equal(first.code,'storage_error')
    fixture._db.exec('DROP TRIGGER test_block_plan')
    const orphan=slotsOf(env).find(s=>s.starts===revisedStart)
    assert.equal(orphan.state,'scheduled')
    const newStart=Date.now()+10000
    const second=await fixture.adapter.invoke(handle,'time_set',{
      baseVersion:initial.version,startMs:newStart,endMs:newStart+4000,operationId:randomUUID()
    })
    assert.equal(second.ok,true,JSON.stringify(second))
    assert.equal(second.version,initial.version+1)
    const afterSecond=slotsOf(env)
    assert.equal(afterSecond.find(s=>s.starts===revisedStart).state,'cancelled')
    assert.equal(afterSecond.find(s=>s.starts===initialStart).state,'cancelled')
    assert.equal(afterSecond.find(s=>s.starts===newStart).state,'scheduled')
    const plan=fixture._db.prepare('SELECT slot_ref FROM plan WHERE id=1').get()
    assert.equal(plan.slot_ref,afterSecond.find(s=>s.starts===newStart).id)
    const oldToken=fixture._db.prepare('SELECT state FROM tokens WHERE token=?').get(reviseArgs.operationId)
    assert.equal(oldToken.state,'abandoned')
    await sleep(900)
    env.scheduler.tick()
    const afterTick=slotsOf(env)
    assert.equal(afterTick.filter(s=>s.state==='offered').length,0)
    const page=await fixture.adapter.invoke(handle,'time_read',{})
    assert.equal(page.slot.startMs,newStart)
    return {first:first.code,second:second.ok,orphan:orphan.state,oldToken:oldToken.state,
      offeredAfterTick:0,result:'PASS'}
  }finally{
    try{await fixture?.close()}catch{}
    removeRoot(base)
  }
}

async function cancelSameTokenRetry() {
  const base=makeTempRoot('desk-time-cancel-retry-')
  let fixture
  try{
    const env=createHostEnvironment({base})
    fixture=createInteractiveFixture({env,options:{}})
    const handle=(await fixture.adapter.attach()).handle
    const start=Date.now()+30000
    const initial=await fixture.adapter.invoke(handle,'time_set',{
      baseVersion:0,startMs:start,endMs:start+4000,operationId:randomUUID()
    })
    assert.equal(initial.ok,true,JSON.stringify(initial))
    blockPlanUpdates(fixture._db)
    const cancelArgs={baseVersion:initial.version,operationId:randomUUID()}
    const first=await fixture.adapter.invoke(handle,'time_cancel',cancelArgs)
    assert.equal(first.code,'storage_error')
    assert.equal(slotsOf(env)[0].state,'cancelled')
    fixture._db.exec('DROP TRIGGER test_block_plan')
    const retry=await fixture.adapter.invoke(handle,'time_cancel',cancelArgs)
    assert.equal(retry.ok,true,JSON.stringify(retry))
    assert.equal(retry.version,initial.version+1)
    assert.equal(retry.state,'cancelled')
    const token=fixture._db.prepare('SELECT state FROM tokens WHERE token=?').get(cancelArgs.operationId)
    assert.equal(token.state,'done')
    return {first:first.code,retry:retry.ok,retryVersion:retry.version,state:retry.state,token:token.state,result:'PASS'}
  }finally{
    try{await fixture?.close()}catch{}
    removeRoot(base)
  }
}

async function cancelChangedTokenDiscardsOrphan() {
  const base=makeTempRoot('desk-time-cancel-orphan-')
  let fixture
  try{
    const env=createHostEnvironment({base})
    fixture=createInteractiveFixture({env,options:{}})
    const handle=(await fixture.adapter.attach()).handle
    const oldStart=Date.now()+30000
    const initial=await fixture.adapter.invoke(handle,'time_set',{
      baseVersion:0,startMs:oldStart,endMs:oldStart+4000,operationId:randomUUID()
    })
    assert.equal(initial.ok,true,JSON.stringify(initial))
    blockPlanUpdates(fixture._db)
    const cancelArgs={baseVersion:initial.version,operationId:randomUUID()}
    const first=await fixture.adapter.invoke(handle,'time_cancel',cancelArgs)
    assert.equal(first.code,'storage_error')
    assert.equal(slotsOf(env)[0].state,'cancelled')
    fixture._db.exec('DROP TRIGGER test_block_plan')
    const newStart=Date.now()+10000
    const second=await fixture.adapter.invoke(handle,'time_set',{
      baseVersion:initial.version,startMs:newStart,endMs:newStart+4000,operationId:randomUUID()
    })
    assert.equal(second.ok,true,JSON.stringify(second))
    assert.equal(second.version,initial.version+1)
    const afterSecond=slotsOf(env)
    assert.equal(afterSecond.find(s=>s.starts===oldStart).state,'cancelled')
    assert.equal(afterSecond.find(s=>s.starts===newStart).state,'scheduled')
    const oldToken=fixture._db.prepare('SELECT state FROM tokens WHERE token=?').get(cancelArgs.operationId)
    assert.equal(oldToken.state,'abandoned')
    env.scheduler.tick()
    assert.equal(slotsOf(env).filter(s=>s.state==='offered').length,0)
    return {first:first.code,second:second.ok,oldToken:oldToken.state,offeredAfterTick:0,result:'PASS'}
  }finally{
    try{await fixture?.close()}catch{}
    removeRoot(base)
  }
}

const cases={
  sameTokenRetry:await sameTokenRetry(),
  changedTokenDiscardsOrphan:await changedTokenDiscardsOrphan(),
  failedCleanupFailsClosed:await failedCleanupFailsClosed(),
  reviseSameTokenRetry:await reviseSameTokenRetry(),
  reviseChangedTokenDiscardsOrphan:await reviseChangedTokenDiscardsOrphan(),
  cancelSameTokenRetry:await cancelSameTokenRetry(),
  cancelChangedTokenDiscardsOrphan:await cancelChangedTokenDiscardsOrphan(),
}
console.log(JSON.stringify({node:process.version,cases},null,2))
