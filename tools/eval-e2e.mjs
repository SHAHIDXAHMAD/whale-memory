#!/usr/bin/env node
// 端到端问答评测：作答材料 → 模型作答 → 模型判卷 → 计分。复现 README「实测与边界」那张表（LongMemEval-S 留出集）
// 和 CHANGELOG 0.44.0 的 LoCoMo 第 5 类数字。说明和完整命令见 docs/reports/e2e-qa-zh.md。
//
// 子命令：
//   materials  生成作答材料（主动查询档渲染文本，或 BM25 前 k 段会话）。不调模型。
//   run        作答 + 判卷，一个目录放一个配置的一遍；断了重跑同一条命令会接着跑。--dry-run 只算请求和估计。
//   verify     拿已有作答、判卷目录，重算请求哈希，核对跟这套脚本生成的请求是否相同。不调模型。
//   score      从作答、判卷目录重算答对率、分题型、平均作答输入 token。不调模型。
//
// 模型接口（OpenAI 兼容 chat completions）只从环境变量读：
//   WHALE_E2E_BASE_URL（如 https://api.deepseek.com，会拼上 /chat/completions）、WHALE_E2E_API_KEY、
//   WHALE_E2E_ANSWER_MODEL、WHALE_E2E_JUDGE_MODEL（也可用 --answer-model、--judge-model 给）、
//   WHALE_E2E_THINKING（disabled：请求带 thinking: {type: disabled}，默认；omit：不带）。
// 单价（美元 / 百万 token，只用来估算和设花费上限）：--price-input、--price-cached-input、--price-output，
//   或 WHALE_E2E_PRICE_INPUT、WHALE_E2E_PRICE_CACHED_INPUT、WHALE_E2E_PRICE_OUTPUT。
// 退出码：0 完成；2 参数不对或拒绝真跑（比如没有密钥）；3 还有题没跑完；4 拒绝续跑（配置或请求变了）；1 其他错误。
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { SEARCH_DEFAULTS, loadQuestions, writeMaterials } from './lib/e2e-materials.mjs'
import { jsonText, readMaterials, runQa, scoreArms, verifyRun } from './lib/e2e-qa.mjs'

const USAGE = `用法：
  node tools/eval-e2e.mjs materials --dataset=longmemeval|locomo --data=<文件> --split=<集> --arm=search|bm25 --out=<材料.jsonl>
      [--stores=<建库目录>] [--k=10] [--limit=10] [--max-chars=32000] [--note=A|N1] [--packing=top1whole|v2]
  node tools/eval-e2e.mjs run --dataset=… --data=<文件> --materials=<材料.jsonl> --out=<目录> --name=<配置名> --repeat=<第几遍>
      [--dry-run] [--answer-only] [--concurrency=6] [--max-usd=<美元>] [--chars-per-token=4] [--blind]
  node tools/eval-e2e.mjs verify --dataset=… --data=<文件> --materials=<材料.jsonl> --answers=<目录>[::<判卷目录>]
  node tools/eval-e2e.mjs score --dataset=… [--data=<文件>] --arm=<名字>=<目录>[::<判卷目录>],… [--arm=…] [--out=<结果.json>]`

function parseArgs(argv) {
  const args = { arm: [] }
  for (const a of argv) {
    const m = /^--([a-z][a-z-]*)(?:=(.*))?$/s.exec(a)
    if (!m) throw usageError(`看不懂的参数：${a}`)
    if (m[1] === 'arm') args.arm.push(m[2] ?? '')
    else args[m[1]] = m[2] ?? true
  }
  return args
}
function usageError(message) { return Object.assign(new Error(message), { exitCode: 2 }) }
function need(args, names) { for (const n of names) if (args[n] === undefined || args[n] === true || args[n] === '') throw usageError(`缺 --${n}\n${USAGE}`) }
function num(value, name) {
  if (value === undefined || value === null || value === '') return null
  const n = Number(value)
  if (!Number.isFinite(n) || n < 0) throw usageError(`--${name} 要是非负数`)
  return n
}
function prices(args, env) {
  const input = num(args['price-input'] ?? env.WHALE_E2E_PRICE_INPUT, 'price-input')
  const output = num(args['price-output'] ?? env.WHALE_E2E_PRICE_OUTPUT, 'price-output')
  const cachedInput = num(args['price-cached-input'] ?? env.WHALE_E2E_PRICE_CACHED_INPUT, 'price-cached-input')
  if (input === null && output === null && cachedInput === null) return null
  if (input === null || output === null) throw usageError('单价要同时给输入和输出（--price-input、--price-output）')
  return { input, output, cachedInput: cachedInput ?? input }
}
function sha256File(file) {
  const h = createHash('sha256')
  const fd = fs.openSync(file, 'r')
  const buf = Buffer.alloc(1 << 20)
  try { for (let n; (n = fs.readSync(fd, buf, 0, buf.length, null)) > 0;) h.update(buf.subarray(0, n)) } finally { fs.closeSync(fd) }
  return h.digest('hex')
}
const splitDirs = (spec) => {
  const [answersDir, judgedDir] = spec.split('::')
  return { answersDir, judgedDir: judgedDir || answersDir, label: path.basename(answersDir) + (judgedDir ? '::' + path.basename(judgedDir) : '') }
}
async function questionsFor(dataset, data, materialsFile) {
  const ids = new Set([...readMaterials(materialsFile).map.values()].map((m) => String(m.question_id)))
  const list = await loadQuestions(dataset, data, { wanted: (id) => ids.has(String(id)) })
  return new Map(list.map((q) => [String(q.question_id), q]))
}

export async function main(argv = process.argv.slice(2), env = process.env, { fetchImpl = fetch, log = console.log } = {}) {
  const [cmd, ...rest] = argv
  const args = parseArgs(rest)
  if (cmd === 'materials') {
    need(args, ['dataset', 'data', 'out'])
    if (args.arm.length !== 1) throw usageError('materials 要一个 --arm=search 或 --arm=bm25')
    const arm = args.arm[0]
    const r = await writeMaterials({
      dataset: args.dataset, data: args.data, split: args.split || 'all', arm, out: args.out, stores: args.stores || null,
      k: num(args.k, 'k') ?? 10, limit: num(args.limit, 'limit') ?? SEARCH_DEFAULTS.limit,
      maxChars: args['max-chars'] === 'null' ? null : num(args['max-chars'], 'max-chars') ?? SEARCH_DEFAULTS.maxChars,
      note: args.note || SEARCH_DEFAULTS.note, packing: args.packing || SEARCH_DEFAULTS.packing, log
    })
    log(`材料 ${r.questions} 题${arm === 'search' ? `（新建库 ${r.built} 个）` : ''}；sha256 ${r.sha256}${r.normalizedSha256 ? `；去掉经历 id 后缀后 ${r.normalizedSha256}` : ''}`)
    return 0
  }
  if (cmd === 'run') {
    need(args, ['dataset', 'data', 'materials', 'out', 'name', 'repeat'])
    const thinking = args.thinking || env.WHALE_E2E_THINKING || 'disabled'
    if (thinking !== 'disabled' && thinking !== 'omit') throw usageError('--thinking 只能是 disabled 或 omit')
    const dryRun = args['dry-run'] === true
    const apiKey = env.WHALE_E2E_API_KEY || null
    // 先挡住不能真跑的情况，再读数据
    if (!dryRun && !apiKey) throw usageError('没有密钥（环境变量 WHALE_E2E_API_KEY），拒绝真跑；只看请求和估计请加 --dry-run')
    const r = await runQa({
      dataset: args.dataset, out: args.out, name: args.name, repeat: args.repeat, materialsFile: args.materials,
      questions: await questionsFor(args.dataset, args.data, args.materials), dataSha256: sha256File(args.data),
      answerModel: args['answer-model'] || env.WHALE_E2E_ANSWER_MODEL || null, judgeModel: args['judge-model'] || env.WHALE_E2E_JUDGE_MODEL || null,
      thinking, answerOnly: args['answer-only'] === true, dryRun, concurrency: num(args.concurrency, 'concurrency') ?? 6,
      maxUsd: num(args['max-usd'], 'max-usd'), prices: prices(args, env), charsPerToken: num(args['chars-per-token'], 'chars-per-token') ?? 4,
      baseUrl: env.WHALE_E2E_BASE_URL || null, apiKey, fetchImpl, blind: args.blind === true, log
    })
    return r.exitCode
  }
  if (cmd === 'verify') {
    need(args, ['dataset', 'data', 'materials', 'answers'])
    const thinking = args.thinking || env.WHALE_E2E_THINKING || 'disabled'
    const questions = await questionsFor(args.dataset, args.data, args.materials)
    let ok = true
    for (const spec of String(args.answers).split(',')) {
      const { answersDir, judgedDir, label } = splitDirs(spec)
      const r = verifyRun({ dataset: args.dataset, questions, materialsFile: args.materials, answersDir, judgedDir,
        answerModel: args['answer-model'] || env.WHALE_E2E_ANSWER_MODEL || null, judgeModel: args['judge-model'] || env.WHALE_E2E_JUDGE_MODEL || null, thinking })
      log(`${label}：作答请求哈希相同 ${r.answers.same}/${r.answers.n}；判卷请求哈希相同 ${r.judged.same}/${r.judged.n}（${Object.entries(r.judged.by).map(([k, v]) => `${k} ${v}`).join('，') || '没有判卷'}）`)
      if (r.answers.differ.length || r.judged.differ.length) { ok = false; log(`  不同的题：${[...r.answers.differ, ...r.judged.differ].slice(0, 10).join(', ')}`) }
    }
    return ok ? 0 : 1
  }
  if (cmd === 'score') {
    need(args, ['dataset'])
    if (!args.arm.length) throw usageError(`缺 --arm\n${USAGE}`)
    const arms = args.arm.map((spec) => {
      const i = spec.indexOf('=')
      if (i <= 0) throw usageError(`--arm 要写成 名字=目录,目录：${spec}`)
      return { name: spec.slice(0, i), runs: spec.slice(i + 1).split(',').filter(Boolean).map(splitDirs) }
    })
    let questionsById = null
    if (args.data) questionsById = new Map((await loadQuestions(args.dataset, args.data)).map((q) => [String(q.question_id), q]))
    const result = scoreArms({ arms, questionsById, prices: prices(args, env) })
    const body = jsonText(result, 1) + '\n'
    if (args.out) fs.writeFileSync(args.out, body)
    for (const a of result.arms) log(`${a.name}：${a.score}/${a.n}（${a.accuracyPct.toFixed(2)}%，${a.runs} 遍平均）；平均作答输入 ${a.meanAnswerPromptTokens.toFixed(1)} token${a.estUsd === undefined ? '' : `；按给的单价约 $${a.estUsd.toFixed(4)}`}`)
    if (result.compare) log(`${result.compare.of}：${result.compare.diff.toFixed(2)} 题（${result.compare.diffPct.toFixed(2)} 个百分点）；按题 好 ${result.compare.wins}、差 ${result.compare.losses}、平 ${result.compare.ties}`)
    if (!args.out) log(body)
    return 0
  }
  throw usageError(USAGE)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then((code) => { process.exitCode = code }, (e) => {
    console.error(String(e.message).replace(/sk-[A-Za-z0-9_-]{8,}/g, 'sk-***'))
    process.exitCode = e.exitCode ?? 1
  })
}
