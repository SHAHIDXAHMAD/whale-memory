import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'

// 只封装字符串；密钥由调用方保管，本模块不落盘、不缓存。
const FORMAT = 'bdseal.v1'
const PREFIX = `${FORMAT}.`
const KEY_BYTES = 32
const NONCE_BYTES = 12
const TAG_BYTES = 16
const HEAD_BYTES = NONCE_BYTES + TAG_BYTES

function checkKey(key) {
  if (!Buffer.isBuffer(key) || key.length !== KEY_BYTES) {
    throw new TypeError('key 必须是 32 字节 Buffer')
  }
}

function checkScope(scope) {
  if (typeof scope !== 'string' || scope.length === 0) throw new TypeError('scope 必填')
}

// 认证数据绑定格式与作用域：换作用域或换格式都无法通过校验。
const aad = (scope) => Buffer.from(JSON.stringify([FORMAT, scope]), 'utf8')

export function seal(text, key, scope) {
  if (typeof text !== 'string') throw new TypeError('text 必须是字符串')
  checkKey(key)
  checkScope(scope)
  const nonce = randomBytes(NONCE_BYTES)
  const cipher = createCipheriv('aes-256-gcm', key, nonce)
  cipher.setAAD(aad(scope))
  const body = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()])
  const packed = Buffer.concat([nonce, cipher.getAuthTag(), body])
  return `${PREFIX}${packed.toString('base64url')}`
}

export function unseal(raw, key, scope) {
  if (typeof raw !== 'string') throw new TypeError('密文必须是字符串')
  checkKey(key)
  checkScope(scope)
  if (!raw.startsWith(PREFIX)) throw new Error('密文格式不符')
  const encoded = raw.slice(PREFIX.length)
  // 严格 base64url：拒绝夹带字符与非规范编码，避免把坏文本当密文。
  if (!/^[A-Za-z0-9_-]+$/.test(encoded)) throw new Error('密文编码非法')
  const packed = Buffer.from(encoded, 'base64url')
  if (packed.toString('base64url') !== encoded) throw new Error('密文编码非规范')
  if (packed.length < HEAD_BYTES) throw new Error('密文过短')
  const nonce = packed.subarray(0, NONCE_BYTES)
  const tag = packed.subarray(NONCE_BYTES, HEAD_BYTES)
  const body = packed.subarray(HEAD_BYTES)
  const decipher = createDecipheriv('aes-256-gcm', key, nonce)
  decipher.setAAD(aad(scope))
  decipher.setAuthTag(tag)
  return Buffer.concat([decipher.update(body), decipher.final()]).toString('utf8')
}
