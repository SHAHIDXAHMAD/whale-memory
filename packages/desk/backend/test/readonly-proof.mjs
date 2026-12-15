// 只读核验无写入证明：在独立核验子进程前后对整个隔离根做文件集合/内容摘要对比。
import { createHash } from 'node:crypto'
import { createEnvironment, runOpportunity, buildOperations, verify } from '../harness.mjs'
import { snapshotTree } from '../read-only.mjs'

const env = createEnvironment()
try {
  const script = [
    { id: 'c1', action: 'workspace_create', args: { title: '只读证明', text: 'SYN_READONLY_PROOF_1' } },
    { id: 'n1', action: 'noop' },
  ]
  const out = await runOpportunity(env, {
    grantRef: env.issueGrant(), window: { from: env.now() + 1000, until: env.now() + 61_000 }, script,
  })
  const ops = buildOperations(env, script, out.run.effects)
  const before = snapshotTree(env.base)
  const v = await verify(env, { before: out.before, operations: ops })
  const after = snapshotTree(env.base)
  const digest = (t) => createHash('sha256').update(JSON.stringify(t)).digest('hex')
  console.log(JSON.stringify({
    verdict: v.verdict, categories: v.categories, counts: v.counts,
    filesStable: v.filesStable, treeStable: v.treeStable,
    filesBefore: Object.keys(before).length, filesAfter: Object.keys(after).length,
    treeDigestBefore: digest(before), treeDigestAfter: digest(after),
    identical: JSON.stringify(before) === JSON.stringify(after),
  }, null, 2))
} finally {
  env.close()
}
