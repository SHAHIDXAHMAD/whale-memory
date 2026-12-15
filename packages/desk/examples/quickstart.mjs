#!/usr/bin/env node
import assert from 'node:assert/strict'
import {
  createEnvironment, runOpportunity, buildOperations, verify,
} from 'whale-desk'

const env = createEnvironment({ scope: 'public-fiction-demo' })
try {
  const grantRef = env.issueGrant()
  const first = await runOpportunity(env, {
    grantRef,
    window: { from: env.now() + 1000, until: env.now() + 61_000 },
    script: [
      { id: 'create', action: 'workspace_create', args: { title: '虚构的灯塔笔记', text: '第一版：守灯人给晚归的船留灯。' } },
      { id: 'rest', action: 'noop' },
    ],
  })
  assert.equal(first.run.end.finish, 'ended')

  const script = [
    { id: 'list', action: 'workspace_list', args: {} },
    { id: 'read', action: 'workspace_read', args: { handle: 'h1_1' } },
    { id: 'save', action: 'workspace_save', args: { handle: 'h1_1', text: '第二版：她决定今天只留一盏灯，不写结局。' } },
    { id: 'rest', action: 'noop' },
  ]
  const second = await runOpportunity(env, {
    grantRef,
    window: { from: env.now() + 1000, until: env.now() + 61_000 },
    script,
  })
  const saved = second.run.effects.find((effect) => effect.action === 'workspace_save' && effect.ok)
  assert.equal(saved.revision, 2)
  const operations = buildOperations(env, script, second.run.effects)
  const checked = await verify(env, { before: second.before, operations })
  assert.equal(checked.verdict, 'match')
  console.log(JSON.stringify({
    example: 'create → return → revise → verify',
    revision: saved.revision,
    verdict: checked.verdict,
    fictionOnly: true,
    cleanup: 'temporary directory removed',
  }, null, 2))
} finally {
  env.close()
}
