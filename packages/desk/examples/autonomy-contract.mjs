import assert from 'node:assert/strict'
import fs from 'node:fs'
import {
  createEnvironment, scheduleSlot, offerSlot, runOpportunity, snapshotState,
} from 'whale-desk'

const results = []
async function scenario(name, fn) {
  const env = createEnvironment({ scope: 'public-autonomy-contract' })
  try {
    await fn(env)
    results.push({ name, result: 'PASS' })
  } finally {
    env.close()
  }
}

await scenario('offered time does not start a writer or require entry', async (env) => {
  const grantRef = env.issueGrant()
  const slotRef = scheduleSlot(env, grantRef, { from: env.now() + 1000, until: env.now() + 61_000 })
  assert.equal(offerSlot(env, slotRef).result, 'offered')
  assert.equal(env.activeChildren.size, 0)
  assert.equal(fs.existsSync(env.opsEvidence), false)
  const state = snapshotState(env)
  assert.deepEqual(state.items, {})
})

await scenario('noop is a complete result with no output obligation', async (env) => {
  const out = await runOpportunity(env, {
    grantRef: env.issueGrant(),
    window: { from: env.now() + 1000, until: env.now() + 61_000 },
    script: [{ id: 'rest', action: 'noop' }],
  })
  assert.equal(out.run.end.finish, 'ended')
  assert.deepEqual(snapshotState(env).items, {})
})

await scenario('withdrawal prevents a later entry', async (env) => {
  const grantRef = env.issueGrant()
  const window = { from: env.now() + 1000, until: env.now() + 61_000 }
  const slotRef = scheduleSlot(env, grantRef, window)
  const seq = env.scheduler.get(slotRef).seq
  assert.equal(env.scheduler.stop(slotRef, 'revoked', 'autonomy-withdraw').ok, true)
  assert.equal(offerSlot(env, slotRef).result, 'stale')
  env.advanceTo(window.from)
  assert.notEqual(env.scheduler.offer(slotRef, seq).result, 'offered')
  assert.equal(env.activeChildren.size, 0)
})

console.log(JSON.stringify({ contract: 'autonomy', passed: results.length, results }, null, 2))
