import { checkSealStorage } from '../packages/core/lib/seal-storage.js'

const dir = process.argv.slice(2).find((arg) => !arg.startsWith('--'))
if (!dir) {
  console.error('用法：node tools/check-seal-storage.mjs <memory-dir>')
  process.exit(2)
}
try {
  const got = checkSealStorage(dir, { useCache: false })
  console.log(JSON.stringify({ present: got.present, relation: got.relation, jsonl: got.jsonl.length, store: got.store.length, bad: got.bad || 0, storeBad: got.storeBad || 0 }))
  if (got.relation === 'jsonl-prefix' || got.relation === 'diverged' || got.bad || got.storeBad) process.exit(1)
} catch (error) {
  console.error(String(error?.message || error))
  process.exit(1)
}
