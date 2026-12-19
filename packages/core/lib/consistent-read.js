// 默认展示读取的一致读外壳。只有无副作用的计算会重试；提交函数在核验通过后至多跑一次。
import path from 'node:path'
import { AsyncLocalStorage } from 'node:async_hooks'
import { fileVersion, isAppendOnly } from './file-version.js'

export const MEMORY_FILES = Object.freeze({
  experience: 'self-experience.jsonl',
  tombstones: 'tombstones.jsonl',
  seals: 'seal-events.jsonl'
})

function readVersion(file, kind) {
  try { return fileVersion(file) } catch (cause) {
    // 外壳不能抢掉原读取路径的领域错误。尤其封存日志是目录/不可读时，仍按原口径 fail closed。
    const message = kind === 'seals'
      ? '封存日志读不出来：'
      : kind === 'experience'
        ? '经历文件读不出来（self-experience.jsonl）：'
        : '事件日志读不出来：tombstones.jsonl：'
    const error = new Error(message + String(cause && cause.message ? cause.message : cause))
    error.code = kind === 'seals' ? 'SEAL_EVENTS_UNREADABLE' : kind === 'experience' ? 'EXPERIENCE_UNREADABLE' : 'EVENTS_UNREADABLE'
    error.cause = cause
    throw error
  }
}

export function memoryVersions(dir) {
  return {
    experience: readVersion(path.join(dir, MEMORY_FILES.experience), 'experience'),
    tombstones: readVersion(path.join(dir, MEMORY_FILES.tombstones), 'tombstones'),
    seals: readVersion(path.join(dir, MEMORY_FILES.seals), 'seals')
  }
}

export function versionsCompatible(before, after, { appendOnly = true } = {}) {
  if (!before || !after) return false
  const experience = appendOnly
    ? isAppendOnly(before.experience, after.experience)
    : before.experience === after.experience
  return experience && before.tombstones === after.tombstones && before.seals === after.seals
}

export function memoryChanged() {
  const error = new Error('记忆在读取期间发生变化，没法拼出一致结果；请从头重试。（MEMORY_CHANGED）')
  error.code = 'MEMORY_CHANGED'
  return error
}

// 测试钩子只负责在计算之后、第二次取版本键之前制造真实文件变化。
export const internals = { beforeVerify: null }

function verifyHook(dir, attempt) {
  if (typeof internals.beforeVerify === 'function') internals.beforeVerify(dir, attempt)
}

const readContext = new AsyncLocalStorage()

/** 同步读取：变化就整次重算一次；再变化抛 MEMORY_CHANGED。 */
export function withConsistentRead(dir, compute, { commit = null } = {}) {
  // loadAll / currentView / readTimeline 会嵌套；最外层已经覆盖整段计算。
  if (readContext.getStore()?.dir === dir) return compute()
  return readContext.run({ dir }, () => {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const before = memoryVersions(dir)
      const value = compute(attempt, before)
      verifyHook(dir, attempt)
      const after = memoryVersions(dir)
      if (!versionsCompatible(before, after)) {
        if (attempt === 0) continue
        throw memoryChanged()
      }
      return typeof commit === 'function' ? commit(value) : value
    }
  })
}

/** 异步分页 / 逐条读的建立阶段。异步调用之间不共享重入状态。 */
export async function withConsistentReadAsync(dir, compute, { commit = null, appendOnly = true, retry = true } = {}) {
  if (readContext.getStore()?.dir === dir) return compute(0, memoryVersions(dir))
  return readContext.run({ dir }, async () => {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const before = memoryVersions(dir)
      const value = await compute(attempt, before)
      verifyHook(dir, attempt)
      const after = memoryVersions(dir)
      if (!versionsCompatible(before, after, { appendOnly })) {
        // 模型请求、审计、频控等有副作用的计算不自动重试；变化就放弃本次提交。
        if (retry && attempt === 0) continue
        throw memoryChanged()
      }
      return typeof commit === 'function' ? commit(value) : value
    }
  })
}

export function assertVersionsUnchanged(before, dir) {
  if (!versionsCompatible(before, memoryVersions(dir))) throw memoryChanged()
}
