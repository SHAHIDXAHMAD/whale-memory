// 独立核验子进程：只读打开合成库，不继承正式配置或路径。
// 只把 verdict 与固定类别发回；不回传标题、正文、操作号、内容指纹或密钥。
import { verifySealed } from './verifier.mjs'
import { fileURLToPath } from 'node:url'

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.once('message', (handle) => {
    let out
    try {
      out = verifySealed(handle)
    } catch (e) {
      const n = Array.isArray(handle?.operations) ? handle.operations.length : 0
      out = {
        verdict: 'indeterminate',
        reasons: ['verifier_error:' + String((e && e.message) || e).slice(0, 40)],
        categories: new Array(n).fill('still_unknown'),
        counts: { confirmed: 0, staged: 0, discarded: 0, absent: 0, still_unknown: n },
        filesStable: false, operations: n,
      }
    }
    if (process.connected) process.send(out, () => { try { process.disconnect() } catch {}; process.exit(0) })
  })
}
