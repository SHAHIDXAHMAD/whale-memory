// 阶段 A 施工：授权记录与入口凭据。
// 两者都只在受信进程里生成和核验；凭据由明确标记的 fixture_enter 签发，不注册为模型工具。
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { stableStringify, digestJSON } from './contracts.mjs'

const sign = (secret, fields) => createHmac('sha256', secret).update(stableStringify(fields)).digest()

export function createGrantRegistry() {
  const grants = new Map()
  function issue(record) {
    if (!record || typeof record !== 'object' || Array.isArray(record)) throw new TypeError('grant required')
    const ref = 'grant-' + randomBytes(16).toString('hex')
    const frozen = Object.freeze({
      ...record,
      environment: Object.freeze({ ...record.environment }),
      route: Object.freeze({ ...record.route }),
      budget: Object.freeze({ ...record.budget }),
      window: Object.freeze({ ...record.window }),
      revoked: false,
    })
    grants.set(ref, frozen)
    return ref
  }
  return Object.freeze({
    issue,
    get(ref) { return typeof ref === 'string' ? grants.get(ref) ?? null : null },
    revoke(ref) {
      const g = grants.get(ref)
      if (!g) return false
      grants.set(ref, Object.freeze({ ...g, revoked: true }))
      return true
    },
    size() { return grants.size },
    quiesce(fn) { return fn() },
  })
}

export function createEntryAuthority(secret = randomBytes(32)) {
  if (!Buffer.isBuffer(secret) || secret.length < 16) throw new TypeError('secret required')
  const used = new Set()
  function issue({ scope, environment, slotId, generation, subject, turnId, notBefore, notAfter, nonce }) {
    if (![scope, environment, slotId, generation, subject, turnId].every((x) => typeof x === 'string' && x.length)) {
      throw new TypeError('proof fields required')
    }
    if (!Number.isSafeInteger(notBefore) || !Number.isSafeInteger(notAfter) || notAfter <= notBefore) {
      throw new TypeError('proof validity required')
    }
    const n = typeof nonce === 'string' && nonce.length ? nonce : randomBytes(16).toString('hex')
    const fields = {
      kind: 'fixture_enter', scope, environment, slotId, generation, subject, turnId,
      notBefore, notAfter, nonce: n,
    }
    return Object.freeze({ ...fields, sig: sign(secret, fields).toString('hex') })
  }
  function verify(proof) {
    if (!proof || typeof proof !== 'object' || proof.kind !== 'fixture_enter') return { ok: false, reason: 'proof' }
    const { sig, ...fields } = proof
    if (typeof sig !== 'string' || !/^[a-f0-9]{64}$/.test(sig)) return { ok: false, reason: 'proof' }
    const expected = sign(secret, fields)
    let given
    try { given = Buffer.from(sig, 'hex') } catch { return { ok: false, reason: 'proof' } }
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return { ok: false, reason: 'proof' }
    return { ok: true, fields }
  }
  return Object.freeze({
    kind: 'fixture_enter',
    issue,
    verify,
    hasNonce(nonce) { return used.has(nonce) },
    consumeNonce(nonce) { used.add(nonce) },
  })
}

export function environmentDigest(grant) {
  return digestJSON(grant.environment)
}

export function grantDigest(grant) {
  return digestJSON({
    scope: grant.scope,
    environment: grant.environment,
    subject: grant.subject,
    authGeneration: grant.authGeneration,
    route: grant.route,
    budget: grant.budget,
    disclosureVersion: grant.disclosureVersion,
  })
}
