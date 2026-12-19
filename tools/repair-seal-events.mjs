import { repairSealTail } from './lib/seal-maintenance.mjs'

const args = process.argv.slice(2)
const dir = args.find((arg) => !arg.startsWith('--'))
if (!dir) {
  console.error('用法：node tools/repair-seal-events.mjs <memory-dir> [--write]')
  process.exit(2)
}
try {
  const got = repairSealTail(dir, { write: args.includes('--write') })
  console.log(JSON.stringify(got))
} catch (error) {
  console.error(String(error?.message || error))
  process.exit(1)
}
