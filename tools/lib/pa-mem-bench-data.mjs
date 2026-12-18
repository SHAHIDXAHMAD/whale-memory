// pa-mem-bench 顶层 JSON 的流式读取。内存里只保留当前值；事实库由调用方按需收集。
// 不依赖第三方 JSON 解析器，非法 UTF-8、残缺 JSON 和多余分隔符都会报错。
import fs from 'node:fs'
import { once } from 'node:events'

const SPACE = new Set([' ', '\t', '\n', '\r'])

class JsonStream {
  constructor(file) {
    this.file = file
    this.stream = fs.createReadStream(file)
    this.iterator = this.stream[Symbol.asyncIterator]()
    this.decoder = new TextDecoder('utf-8', { fatal: true })
    this.chunk = ''
    this.index = 0
    this.eof = false
    this.flushed = false
    this.peeked = false
    this.peekValue = null
    this.offset = 0
  }

  fail(message) {
    throw new Error(`${this.file}: JSON 字符 ${this.offset}：${message}`)
  }

  async next() {
    if (this.peeked) {
      this.peeked = false
      return this.peekValue
    }
    while (this.index >= this.chunk.length) {
      if (this.eof) return null
      const { value, done } = await this.iterator.next()
      if (done) {
        this.eof = true
        if (!this.flushed) {
          this.flushed = true
          try { this.chunk = this.decoder.decode() }
          catch { this.fail('输入不是合法 UTF-8') }
          this.index = 0
          if (this.chunk.length) continue
        }
        return null
      }
      try { this.chunk = this.decoder.decode(value, { stream: true }) }
      catch { this.fail('输入不是合法 UTF-8') }
      this.index = 0
    }
    this.offset++
    return this.chunk[this.index++]
  }

  async peek() {
    if (!this.peeked) {
      this.peekValue = await this.next()
      this.peeked = true
    }
    return this.peekValue
  }

  async space() {
    while (SPACE.has(await this.peek())) await this.next()
  }

  async expect(expected) {
    const actual = await this.next()
    if (actual !== expected) this.fail(`应为 ${JSON.stringify(expected)}，实际为 ${JSON.stringify(actual)}`)
  }

  async readString() {
    await this.expect('"')
    let raw = '"'
    let escaped = false
    while (true) {
      const c = await this.next()
      if (c === null) this.fail('字符串没有结束')
      raw += c
      if (escaped) escaped = false
      else if (c === '\\') escaped = true
      else if (c === '"') {
        try { return JSON.parse(raw) }
        catch (error) { this.fail(`字符串不合法：${error.message}`) }
      }
    }
  }

  async readPrimitive() {
    let raw = ''
    while (true) {
      const c = await this.peek()
      if (c === null || SPACE.has(c) || c === ',' || c === ']' || c === '}') break
      raw += await this.next()
    }
    if (!raw) this.fail('缺少 JSON 值')
    try { return JSON.parse(raw) }
    catch (error) { this.fail(` primitive 不合法：${error.message}`) }
  }

  async readValue(skip = false) {
    await this.space()
    const c = await this.peek()
    if (c === '"') return this.readString()
    if (c === '{') {
      await this.next()
      const out = {}
      await this.space()
      if (await this.peek() === '}') { await this.next(); return out }
      while (true) {
        await this.space()
        const key = await this.readString()
        await this.space()
        await this.expect(':')
        const value = await this.readValue(skip)
        if (!skip) Object.defineProperty(out, key, { value, enumerable: true, writable: true, configurable: true })
        await this.space()
        const separator = await this.next()
        if (separator === '}') return out
        if (separator !== ',') this.fail('对象字段之间应有逗号')
      }
    }
    if (c === '[') {
      await this.next()
      const out = []
      await this.space()
      if (await this.peek() === ']') { await this.next(); return out }
      while (true) {
        const value = await this.readValue(skip)
        if (!skip) out.push(value)
        await this.space()
        const separator = await this.next()
        if (separator === ']') return out
        if (separator !== ',') this.fail('数组元素之间应有逗号')
      }
    }
    return this.readPrimitive()
  }

  async *readArrayItems() {
    await this.space()
    await this.expect('[')
    await this.space()
    if (await this.peek() === ']') { await this.next(); return }
    while (true) {
      yield await this.readValue(false)
      await this.space()
      const separator = await this.next()
      if (separator === ']') return
      if (separator !== ',') this.fail('数组元素之间应有逗号')
    }
  }

  async close() {
    if (this.iterator.return) await this.iterator.return().catch(() => {})
    if (!this.stream.closed) {
      const closed = once(this.stream, 'close').catch(() => {})
      this.stream.destroy()
      await closed
    }
  }
}

// 只把指定顶层数组的元素逐个交出去。调用方提前 break 时，finally 会等文件句柄关闭。
export async function* streamDatasetArray(file, wanted) {
  const input = new JsonStream(file)
  try {
    await input.space()
    await input.expect('{')
    await input.space()
    if (await input.peek() === '}') { await input.next(); return }
    let seen = false
    while (true) {
      await input.space()
      const key = await input.readString()
      await input.space()
      await input.expect(':')
      if (key === wanted) {
        if (seen) input.fail(`顶层字段 ${wanted} 重复`)
        seen = true
        yield* input.readArrayItems()
      } else {
        await input.readValue(true)
      }
      await input.space()
      const separator = await input.next()
      if (separator === '}') break
      if (separator !== ',') input.fail('顶层字段之间应有逗号')
    }
    await input.space()
    if (await input.next() !== null) input.fail('顶层对象结束后还有多余内容')
  } finally {
    await input.close()
  }
}

export async function readDatasetMetadata(file) {
  const input = new JsonStream(file)
  const out = { hasSeedFacts: false, hasCases: false, seedFactsRef: null }
  try {
    await input.space()
    await input.expect('{')
    await input.space()
    if (await input.peek() === '}') { await input.next(); return out }
    const seen = new Set()
    while (true) {
      await input.space()
      const key = await input.readString()
      if (['seedFacts', 'cases', 'seedFactsRef'].includes(key)) {
        if (seen.has(key)) input.fail(`顶层字段 ${key} 重复`)
        seen.add(key)
      }
      await input.space()
      await input.expect(':')
      if (key === 'seedFactsRef') {
        const value = await input.readValue(false)
        if (typeof value !== 'string' || !value.trim()) input.fail('seedFactsRef 必须是非空字符串')
        out.seedFactsRef = value
      } else {
        if (key === 'seedFacts') out.hasSeedFacts = true
        if (key === 'cases') out.hasCases = true
        await input.readValue(true)
      }
      await input.space()
      const separator = await input.next()
      if (separator === '}') break
      if (separator !== ',') input.fail('顶层字段之间应有逗号')
    }
    await input.space()
    if (await input.next() !== null) input.fail('顶层对象结束后还有多余内容')
    return out
  } finally {
    await input.close()
  }
}

function location(file, kind, value, index) {
  const id = value && (typeof value.id === 'string' || typeof value.id === 'number') ? String(value.id) : `第 ${index + 1} 条`
  return `${file}：${kind} ID ${id}`
}

export function validateFact(fact, file, index = 0) {
  const at = location(file, '事实', fact, index)
  const fail = message => { throw new Error(`${at}：${message}`) }
  if (!fact || typeof fact !== 'object' || Array.isArray(fact)) fail('必须是对象')
  for (const key of ['id', 'text', 'validAt', 'invalidAt', 'provenance', 'entities', 'tags']) {
    if (!Object.hasOwn(fact, key)) fail(`${key} 必须是对象自身字段`)
  }
  if (typeof fact.id !== 'string' || !fact.id.trim()) fail('id 必须是非空字符串')
  if (typeof fact.text !== 'string' || !fact.text.trim()) fail('text 必须是非空字符串')
  if (fact.text.length > 2000) fail('text 超过公开写入接口的 2000 个 UTF-16 code unit 上限')
  if (typeof fact.validAt !== 'string' || !fact.validAt.trim()) fail('validAt 必须是非空字符串')
  if (fact.invalidAt !== null && typeof fact.invalidAt !== 'string') fail('invalidAt 必须是字符串或 null')
  if (!fact.provenance || typeof fact.provenance !== 'object' || Array.isArray(fact.provenance)) fail('provenance 必须是对象')
  for (const key of ['entities', 'tags']) {
    if (!Array.isArray(fact[key]) || fact[key].some(value => typeof value !== 'string')) fail(`${key} 必须是字符串数组`)
  }
  if (Object.hasOwn(fact, 'kind') && (typeof fact.kind !== 'string' || !fact.kind.trim())) fail('kind 如果提供，必须是非空字符串')
  if (Object.hasOwn(fact, 'kind') && fact.kind.length > 20) fail('kind 不能超过 20 个 UTF-16 code unit')
}

export async function readSeedFacts(file) {
  const facts = []
  const ids = new Set()
  let index = 0
  for await (const fact of streamDatasetArray(file, 'seedFacts')) {
    validateFact(fact, file, index)
    if (ids.has(fact.id)) throw new Error(`${location(file, '事实', fact, index)}：id 重复`)
    ids.add(fact.id)
    facts.push(fact)
    index++
  }
  return facts
}

const NON_RETRIEVAL_MODES = new Set([
  'digest_correction', 'dreaming_anti_echo', 'cross_session_dreaming',
  'cross_session_supersede_dreaming', 'security_prompt_injection', 'security_recall_sanitize'
])

export function nonRetrievalReason(testCase) {
  if (NON_RETRIEVAL_MODES.has(testCase?.mode) && !Object.hasOwn(testCase, 'query') && !Object.hasOwn(testCase, 'expectedFactIds')) {
    return `mode=${testCase.mode} 是写入/Dreaming/安全协议，没有 query 与 expectedFactIds`
  }
  return null
}

export function isStagingCase(testCase) {
  return testCase?.mode === 'staging_same_day' && !Object.hasOwn(testCase, 'expectedFactIds')
}

export function validateCase(testCase, file, index = 0, factIds = null) {
  const at = location(file, '用例', testCase, index)
  const fail = message => { throw new Error(`${at}：${message}`) }
  if (!testCase || typeof testCase !== 'object' || Array.isArray(testCase)) fail('必须是对象')
  for (const key of ['id', 'category']) if (!Object.hasOwn(testCase, key)) fail(`${key} 必须是对象自身字段`)
  if (typeof testCase.id !== 'string' || !testCase.id.trim()) fail('id 必须是非空字符串')
  if (typeof testCase.category !== 'string' || !testCase.category.trim()) fail('category 必须是非空字符串')
  // hard-multi-direction-30 没有 split；提供时仍必须有效。split 不参与本轮过滤或指标。
  if (Object.hasOwn(testCase, 'split') && (typeof testCase.split !== 'string' || !testCase.split.trim())) fail('split 如果提供，必须是非空字符串')
  if (nonRetrievalReason(testCase)) return
  if (isStagingCase(testCase)) {
    if (!Object.hasOwn(testCase, 'query') || typeof testCase.query !== 'string' || !testCase.query.trim()) fail('staging_same_day 的 query 必须是非空字符串')
    if (!Object.hasOwn(testCase, 'stagingNotes') || !Array.isArray(testCase.stagingNotes) || !testCase.stagingNotes.length || testCase.stagingNotes.some(note => typeof note?.text !== 'string' || !note.text.trim() || note.text.length > 2000)) {
      fail('staging_same_day 的 stagingNotes 必须至少有一条有效 text，且不超过 2000 个 UTF-16 code unit')
    }
    if (testCase.mustNotHitStaging !== true && (!Object.hasOwn(testCase, 'expectedStagingTexts') || !Array.isArray(testCase.expectedStagingTexts) || !testCase.expectedStagingTexts.length || testCase.expectedStagingTexts.some(text => typeof text !== 'string' || !text.trim()))) {
      fail('staging_same_day 正例必须有非空 expectedStagingTexts；同会话负例用 mustNotHitStaging=true')
    }
    return
  }
  if (!Object.hasOwn(testCase, 'query') || typeof testCase.query !== 'string' || !testCase.query.trim()) fail('query 必须是非空字符串')
  if (!Object.hasOwn(testCase, 'expectedFactIds') || !Array.isArray(testCase.expectedFactIds) || testCase.expectedFactIds.some(id => typeof id !== 'string' || !id.trim())) {
    fail('expectedFactIds 必须是非空字符串组成的数组；没有期望事实时用空数组')
  }
  if (new Set(testCase.expectedFactIds).size !== testCase.expectedFactIds.length) fail('expectedFactIds 不能重复')
  if (factIds) {
    for (const id of testCase.expectedFactIds) if (!factIds.has(id)) fail(`expectedFactIds 引用了不存在的事实 ${id}`)
  }
}

export async function* readCases(file, factIds = null) {
  const ids = new Set()
  let index = 0
  for await (const testCase of streamDatasetArray(file, 'cases')) {
    validateCase(testCase, file, index, factIds)
    if (ids.has(testCase.id)) throw new Error(`${location(file, '用例', testCase, index)}：id 重复`)
    ids.add(testCase.id)
    yield testCase
    index++
  }
}
