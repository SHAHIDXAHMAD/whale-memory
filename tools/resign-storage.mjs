import { resignStorage } from './lib/resign-storage.mjs'

const args = process.argv.slice(2)
const dir = args.find((arg) => !arg.startsWith('--'))
if (!dir) {
  console.error('用法：node tools/resign-storage.mjs <memory-dir> [--write]')
  process.exit(2)
}
try {
  const got = await resignStorage(dir, { write: args.includes('--write') })
  console.log(JSON.stringify(got))
} catch (error) {
  console.error(String(error?.message || error))
  process.exit(1)
}
