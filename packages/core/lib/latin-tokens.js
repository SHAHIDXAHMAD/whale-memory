// 拉丁词原文扫描器。偏移在折叠和小写之前记录，证据展示不使用匹配键回查。
import { equivalentKeys } from './english-stem.js'

const LATIN_WORD = /(?=\p{Script=Latin})(?:\p{Letter}|\p{General_Category=Letter_Number})(?:\p{M}|(?=\p{Script=Latin})(?:\p{Letter}|\p{General_Category=Letter_Number}))*(?:['’＇](?=\p{Script=Latin})(?:\p{Letter}|\p{General_Category=Letter_Number})(?:\p{M}|(?=\p{Script=Latin})(?:\p{Letter}|\p{General_Category=Letter_Number}))*)*/gu
const CLITIC = /^(.*?)(['’])(re|ve|ll|d|m|s)$/i
// n 是否定缩写的一部分；不能把任何 "'t" 都当成 n't。
const NEGATIVE_CONTRACTION = /^(.*n)(['’])t$/i

function asciiOnly(s) {
  for (let i = 0; i < s.length; i++) if (s.charCodeAt(i) > 127) return false
  return true
}

function foldedForm(surface, asciiSurface = asciiOnly(surface)) {
  // 纯 ASCII 是热路径：不做 NFKD，也不创建正则替换结果。
  if (asciiSurface) return surface.toLowerCase()
  return surface.normalize('NFKD').replace(/\p{M}+/gu, '').toLowerCase()
}

function appendLegacyAsciiFragments(keys, surface, cache) {
  for (const fragment of surface.toLowerCase().match(/[a-z]+/g) || []) {
    for (const equivalent of equivalentKeys(fragment, cache?.stems)) keys.add(equivalent)
  }
}

function makeToken(surface, start, end, cache, asciiSurface = asciiOnly(surface)) {
  if (asciiSurface) {
    const key = surface.toLowerCase()
    const keys = cache?.stems.get(key) || equivalentKeys(key, cache?.stems)
    return { key, surface, start, end, kind: 'ascii', keys, wholeKeys: keys, fragments: new Set([key]) }
  }

  // Unicode 原词保留附加符号：键是原词的 NFC 小写，不再用去重音键冒充原词键。
  const key = surface.toLowerCase().normalize('NFC')
  const wholeKeys = new Set([key])
  const folded = foldedForm(surface, false)
  const compatibility = /^[a-z]+$/i.test(surface.normalize('NFKC')) && surface.normalize('NFKC').toLowerCase() === folded
  // 全角词只登记折叠后的键，不能让原形和折叠形同时进 BM25。重音词仍保留原文键。
  if (compatibility && /^[a-z]+$/.test(folded)) wholeKeys.clear()
  // 英文折叠等价键和旧片段分开登记。完整词匹配只看 wholeKeys，旧片段不能替整词作证。
  if (/^[a-z]+$/.test(folded)) for (const equivalent of equivalentKeys(folded, cache?.stems)) wholeKeys.add(equivalent)
  const keys = new Set(wholeKeys)
  const fragments = new Set()
  for (const fragment of surface.toLowerCase().match(/[a-z]+/g) || []) {
    fragments.add(fragment)
    for (const equivalent of equivalentKeys(fragment, cache?.stems)) keys.add(equivalent)
  }
  return { key, surface, start, end, kind: 'unicode', keys, wholeKeys, fragments, folded, compatibility }
}

// 常见中文、日文、谚文可以直接判定不含拉丁字母；其它非 ASCII 交给 Unicode 全表判断。
// 这样纯中文无需跑带前瞻的词法正则，同时不遗漏全角、重音、罗马数字等拉丁字符。
export function hasLatinLetters(value) {
  const text = String(value ?? '')
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    if ((code >= 65 && code <= 90) || (code >= 97 && code <= 122)) return true
    if (code < 128 || (code >= 0x2e80 && code <= 0x9fff) || (code >= 0xac00 && code <= 0xd7af) || (code >= 0xf900 && code <= 0xfaff)) continue
    if (code >= 0xff01 && code <= 0xffef) {
      if ((code >= 0xff21 && code <= 0xff3a) || (code >= 0xff41 && code <= 0xff5a)) return true
      continue
    }
    return /\p{Script=Latin}/u.test(text)
  }
  return false
}

function setNegativeBase(token, base, cache) {
  token.key = base
  token.wholeKeys = new Set(equivalentKeys(base, cache?.stems))
  token.keys = token.wholeKeys
  token.fragments = new Set([base])
  token.normalized = 'negative-base'
}

function appendScannedToken(out, surface, start, end, cache) {
  let contracted = false
  // 连续附着用循环剥离，超长输入不消耗调用栈。后缀按折叠形识别，位置仍切原文。
  while (true) {
    const folded = foldedForm(surface)
    const clitic = /['’]/.test(folded) ? CLITIC.exec(folded) : null
    if (!clitic) break
    surface = surface.slice(0, surface.length - clitic[3].length - 1)
    end = start + surface.length
    contracted = true
  }
  const folded = foldedForm(surface)
  const negative = /['’]/.test(folded) ? NEGATIVE_CONTRACTION.exec(folded) : null
  if (negative) {
    // n't 固定占原文最后三个 UTF-16 code unit；前面的重音折叠不会改变这里的切点。
    const rawBase = surface.slice(0, -2)
    const foldedBase = foldedForm(rawBase)
    // won't 和 can't 是历史拼写，不能把 won 交给 Porter2 误归成 win。
    const base = foldedBase === 'won' ? 'will' : foldedBase === 'can' ? 'can' : foldedBase.endsWith('n') ? foldedBase.slice(0, -1) : foldedBase
    if (base) {
      const target = makeToken(rawBase, start, start + rawBase.length, cache)
      setNegativeBase(target, base, cache)
      target.normalized = 'negative-base'
      target.contracted = true
      out.push(target)
    }
    const notStart = start + rawBase.length - 1
    const target = makeToken(surface.slice(notStart - start), notStart, end, cache)
    // not 是限定词，不做词干；其 surface 仍是原文中的 n't / n’t。
    target.key = 'not'
    target.kind = 'ascii'
    target.keys = new Set(['not'])
    target.wholeKeys = target.keys
    target.fragments = new Set(['not'])
    target.normalized = 'negative'
    target.contracted = true
    out.push(target)
    return
  }
  const target = makeToken(surface, start, end, cache)
  if (contracted) target.contracted = true
  out.push(target)
}

function asciiLetter(code) {
  return (code >= 65 && code <= 90) || (code >= 97 && code <= 122)
}

// 纯 ASCII 不需要 Unicode 正则、NFKD 或逐词 ASCII 检查。遇到非 ASCII 就放弃本次扫描并走原路径。
function scanAsciiTokens(text, cache) {
  const out = []
  let i = 0
  while (i < text.length) {
    if (!asciiLetter(text.charCodeAt(i))) {
      if (text.charCodeAt(i) >= 128) return null
      i++
      continue
    }
    const start = i++
    while (i < text.length) {
      const code = text.charCodeAt(i)
      if (asciiLetter(code)) {
        i++
        continue
      }
      if (code === 39 && i + 1 < text.length && asciiLetter(text.charCodeAt(i + 1))) {
        i += 2
        continue
      }
      if (code >= 128) return null
      break
    }
    const end = i
    appendScannedToken(out, text.slice(start, end), start, end, cache)
  }
  return out
}

/**
 * 扫描拉丁字母、其后的组合符和词内撇号。
 * 每个返回值都有原文 surface/start/end；keys 是全部兼容键，wholeKeys 只供完整词匹配。
 * precheck=false 会同时关闭 ASCII 快扫和 Latin 预判断，供独立完整扫描对照使用。
 */
export function scanLatinTokens(value, cache, precheck = true) {
  const text = String(value ?? '')
  if (!text) return []
  if (precheck) {
    const ascii = scanAsciiTokens(text, cache)
    if (ascii) return ascii
    if (!hasLatinLetters(text)) return []
  }
  const out = []
  for (const match of text.matchAll(LATIN_WORD)) {
    const surface = match[0]
    const start = match.index
    appendScannedToken(out, surface, start, start + surface.length, cache)
  }
  return out
}

export function foldLatinWord(value) {
  return makeToken(String(value ?? ''), 0, String(value ?? '').length).key
}
