// 重开清理失败与重试回归：只使用合成时间、合成库和全新临时目录。
// usage: node restart-cleanup-verify.mjs
import assert from 'node:assert/strict'
import path from 'node:path'
import {randomUUID} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import {makeTempRoot,removeRoot,sleep} from './test-harness.mjs'
import {openFrontFixture} from './interactive-host.mjs'
import {Scheduler} from './backend/scheduler.mjs'

function makeContext(storageDir) {
  let everyCalls=0
  const timers=new Set()
  return {
    context: {
      bundled: false,
      storage: {dir: storageDir},
      scheduler: {
        every(ms, fn) {
          everyCalls+=1
          const timer=setInterval(fn, ms)
          if (typeof timer.unref==='function') timer.unref()
          timers.add(timer)
          return {stop(){clearInterval(timer);timers.delete(timer)}}
        },
      },
    },
    get everyCalls(){return everyCalls},
    stopAll(){for(const timer of timers)clearInterval(timer);timers.clear()},
  }
}

function readOne(file, sql, ...params) {
  const db=new DatabaseSync(file)
  try{return db.prepare(sql).get(...params)}finally{db.close()}
}

function readSlots(base) {
  const db=new DatabaseSync(path.join(base,'sched','slots.sqlite'))
  try{return db.prepare('SELECT id,starts,ends,state,reason,offered_at FROM slots').all()}
  finally{db.close()}
}

const blockPlanUpdates = db => db.exec(
  "CREATE TRIGGER test_block_plan BEFORE UPDATE ON plan BEGIN SELECT RAISE(FAIL, 'SYNTHETIC_PLAN_FAILURE'); END"
)

async function rejectAndRetryAfterWallClock() {
  const storageDir=makeTempRoot('desk-restart-cleanup-')
  const ctx=makeContext(storageDir)
  let first,third
  try{
    first=openFrontFixture({context:ctx.context,options:{}})
    const handle=(await first.adapter.attach()).handle
    blockPlanUpdates(first._db)
    const oldStart=Date.now()+3000
    const oldArgs={baseVersion:0,startMs:oldStart,endMs:oldStart+4000,operationId:randomUUID()}
    const failed=await first.adapter.invoke(handle,'time_set',oldArgs)
    assert.equal(failed.code,'storage_error')
    const oldSlot=first.env.scheduler.list(first.env.cfg.scope)[0]
    first._db.exec('DROP TRIGGER test_block_plan')
    const base=first.base
    await first.close()
    first=null
    assert.equal(ctx.everyCalls,1)

    const originalStop=Scheduler.prototype.stop
    let rejected
    Scheduler.prototype.stop=()=>({ok:false,code:'closed'})
    try{
      openFrontFixture({context:ctx.context,restoreBase:base,options:{}})
    }catch(error){rejected=error}
    finally{Scheduler.prototype.stop=originalStop}
    assert.equal(rejected?.code,'cleanup_unconfirmed')
    assert.equal(ctx.everyCalls,1)
    const timersAfterFailure=ctx.everyCalls

    await sleep(3200)
    const tokenBefore=readOne(
      path.join(base,'front-desk','adapter.sqlite'),
      'SELECT state FROM tokens WHERE token=?',oldArgs.operationId
    )
    assert.equal(tokenBefore.state,'pending')
    const persistedSlots=readSlots(base)
    assert.equal(persistedSlots.length,1)
    const slotBefore=persistedSlots.find(slot=>slot.id===oldSlot.id)
    assert.equal(slotBefore.state,'scheduled')
    assert.equal(slotBefore.offered_at,null)
    assert.equal(ctx.everyCalls,1)

    third=openFrontFixture({context:ctx.context,restoreBase:base,options:{}})
    assert.equal(ctx.everyCalls,2)
    assert.equal(third.env.scheduler.get(oldSlot.id).state,'cancelled')
    assert.equal(third._db.prepare('SELECT state FROM tokens WHERE token=?').get(oldArgs.operationId).state,'abandoned')
    const resumed=third.adapter.attach()
    const newHandle=(await resumed).handle
    const newStart=Date.now()+10000
    const normal=await third.adapter.invoke(newHandle,'time_set',{
      baseVersion:0,startMs:newStart,endMs:newStart+4000,operationId:randomUUID()
    })
    assert.equal(normal.ok,true,JSON.stringify(normal))
    assert.equal(normal.version,1)
    const scheduled=third.env.scheduler.list(third.env.cfg.scope).filter(slot=>slot.state==='scheduled')
    assert.equal(scheduled.length,1)
    assert.equal(third.env.scheduler.list(third.env.cfg.scope).filter(slot=>slot.state==='offered').length,0)
    return {rejected:rejected.code,timersAfterFailure,timersAfterRetry:ctx.everyCalls,
      slotsAfterFailure:persistedSlots.length,offeredAfterWallClock:0,pendingPreserved:true,
      cleanupRetried:true,normalSchedule:true,result:'PASS'}
  }finally{
    ctx.stopAll()
    try{await first?.close()}catch{}
    try{await third?.close()}catch{}
    removeRoot(storageDir)
  }
}

async function partialCleanupRetriesWithoutDuplicates() {
  const storageDir=makeTempRoot('desk-restart-partial-')
  const ctx=makeContext(storageDir)
  let first,third
  try{
    first=openFrontFixture({context:ctx.context,options:{}})
    const handle=(await first.adapter.attach()).handle
    blockPlanUpdates(first._db)
    const firstStart=Date.now()+30000
    const oldArgs={baseVersion:0,startMs:firstStart,endMs:firstStart+4000,operationId:randomUUID()}
    const failed=await first.adapter.invoke(handle,'time_set',oldArgs)
    assert.equal(failed.code,'storage_error')
    const grantRef=first._db.prepare('SELECT grant_ref FROM plan WHERE id=1').get().grant_ref
    const extraStart=Date.now()+40000
    const extra=first.env.scheduler.schedule(
      grantRef,{from:extraStart,until:extraStart+4000},'test.extra.'+randomUUID()
    )
    assert.equal(extra.ok,true,JSON.stringify(extra))
    assert.equal(first.env.scheduler.list(first.env.cfg.scope).length,2)
    first._db.exec('DROP TRIGGER test_block_plan')
    const base=first.base
    await first.close()
    first=null
    assert.equal(ctx.everyCalls,1)

    const originalStop=Scheduler.prototype.stop
    let stopCalls=0
    Scheduler.prototype.stop=function(target,reason,key){
      stopCalls+=1
      if(stopCalls===1)return originalStop.call(this,target,reason,key)
      return {ok:false,code:'closed'}
    }
    let rejected
    try{
      openFrontFixture({context:ctx.context,restoreBase:base,options:{}})
    }catch(error){rejected=error}
    finally{Scheduler.prototype.stop=originalStop}
    assert.equal(rejected?.code,'cleanup_unconfirmed')
    assert.equal(stopCalls,2)
    assert.equal(ctx.everyCalls,1)
    const timersAfterFailure=ctx.everyCalls
    const tokenBefore=readOne(
      path.join(base,'front-desk','adapter.sqlite'),
      'SELECT state FROM tokens WHERE token=?',oldArgs.operationId
    )
    assert.equal(tokenBefore.state,'pending')
    const partial=readSlots(base)
    assert.equal(partial.filter(slot=>slot.state==='cancelled').length,1)
    assert.equal(partial.filter(slot=>slot.state==='scheduled').length,1)
    assert.equal(partial.filter(slot=>slot.state==='offered').length,0)

    third=openFrontFixture({context:ctx.context,restoreBase:base,options:{}})
    assert.equal(ctx.everyCalls,2)
    assert.equal(third.env.scheduler.list(third.env.cfg.scope).filter(slot=>slot.state==='scheduled').length,0)
    assert.equal(third.env.scheduler.list(third.env.cfg.scope).filter(slot=>slot.state==='offered').length,0)
    assert.equal(third._db.prepare('SELECT state FROM tokens WHERE token=?').get(oldArgs.operationId).state,'abandoned')
    const newHandle=(await third.adapter.attach()).handle
    const newStart=Date.now()+10000
    const normal=await third.adapter.invoke(newHandle,'time_set',{
      baseVersion:0,startMs:newStart,endMs:newStart+4000,operationId:randomUUID()
    })
    assert.equal(normal.ok,true,JSON.stringify(normal))
    assert.equal(normal.version,1)
    const finalSlots=third.env.scheduler.list(third.env.cfg.scope)
    assert.equal(finalSlots.length,3)
    assert.equal(finalSlots.filter(slot=>slot.state==='scheduled').length,1)
    assert.equal(finalSlots.filter(slot=>slot.state==='cancelled').length,2)
    assert.equal(finalSlots.filter(slot=>slot.state==='offered').length,0)
    return {rejected:rejected.code,partialStops:stopCalls,timersAfterFailure,
      timersAfterRetry:ctx.everyCalls,cancelledAfterRetry:2,newOrphansAfterRetry:0,
      pendingPreserved:true,result:'PASS'}
  }finally{
    ctx.stopAll()
    try{await first?.close()}catch{}
    try{await third?.close()}catch{}
    removeRoot(storageDir)
  }
}

const cases={
  rejectAndRetryAfterWallClock:await rejectAndRetryAfterWallClock(),
  partialCleanupRetriesWithoutDuplicates:await partialCleanupRetriesWithoutDuplicates(),
}
console.log(JSON.stringify({node:process.version,cases},null,2))
