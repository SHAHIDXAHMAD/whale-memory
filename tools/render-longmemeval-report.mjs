#!/usr/bin/env node
// 报告中的结果表只从完整精度 JSON 渲染，避免手抄和中间舍入。
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const MAIN = ['recall_all@5', 'ndcg_any@5', 'recall_all@10', 'ndcg_any@10']
const fixed = (value, digits = 4) => value === null || value === undefined ? 'N/A' : value.toFixed(digits)
const seconds = value => fixed(value / 1000, 3)
const bytes = value => value.toLocaleString('en-US')
const mib = value => fixed(value / 1048576, 1)

// 排序名单和先后照结果 JSON 的 config.rankers；声明了却没有结果就报错
function rankersOf(result) {
  const rankers = result?.config?.rankers
  if (!Array.isArray(rankers) || !rankers.length) throw new Error('结果 JSON 的 config.rankers 必须是非空数组')
  const seen = new Set()
  for (const ranker of rankers) {
    if (typeof ranker !== 'string' || !ranker || seen.has(ranker)) throw new Error('结果 JSON 的 config.rankers 含有空值或重复项')
    seen.add(ranker)
    if (!result.rankers || !result.rankers[ranker] || typeof result.rankers[ranker] !== 'object') {
      throw new Error(`结果 JSON 缺少 config.rankers 声明的排序结果：${ranker}`)
    }
  }
  return rankers
}

function replaceBlock(markdown, name, table) {
  const begin = `<!-- generated:${name} -->`
  const end = `<!-- /generated:${name} -->`
  const start = markdown.indexOf(begin)
  const stop = markdown.indexOf(end)
  if (start < 0 || stop < start) throw new Error(`报告缺少生成标记：${name}`)
  const newline = markdown.includes('\r\n') ? '\r\n' : '\n'
  const block = table.replace(/\n/g, newline)
  return markdown.slice(0, start + begin.length) + newline + block + newline + markdown.slice(stop)
}

function mainTable(result) {
  const lines = [
    '| 排序 | recall_all@5 | ndcg_any@5 | recall_all@10 | ndcg_any@10 |',
    '| --- | ---: | ---: | ---: | ---: |'
  ]
  for (const ranker of rankersOf(result)) {
    const m = result.rankers[ranker]
    lines.push(`| \`${ranker}\` | ${MAIN.map(key => `${fixed(m[key])} (n=${m.n})`).join(' | ')} |`)
  }
  return lines.join('\n')
}

function byTypeTable(result) {
  const lines = [
    '| 排序 | question_type | n | recall_all@5 | ndcg_any@5 | recall_all@10 | ndcg_any@10 |',
    '| --- | --- | ---: | ---: | ---: | ---: | ---: |'
  ]
  for (const ranker of rankersOf(result)) {
    const m = result.rankers[ranker]
    for (const [type, bucket] of Object.entries(m.byType)) {
      lines.push(`| \`${ranker}\` | ${type} | ${bucket.n} | ${MAIN.map(key => `${fixed(bucket[key])} (n=${bucket.n})`).join(' | ')} |`)
    }
    lines.push(`| \`${ranker}\` | **总平均** | **${m.n}** | ${MAIN.map(key => `**${fixed(m[key])} (n=${m.n})**`).join(' | ')} |`)
  }
  return lines.join('\n')
}

function emptyTable(result) {
  const lines = [
    '| 排序 | 非拒答空返回率（越低越好） | 拒答空返回率（越高越好） |',
    '| --- | ---: | ---: |'
  ]
  for (const ranker of rankersOf(result)) {
    const empty = result.rankers[ranker].emptyReturn
    if (!empty) continue
    const cells = [empty.nonAbstention, empty.abstention].map(x => `${x.empty}/${x.n} = ${fixed(x.emptyRate)}`)
    lines.push(`| \`${ranker}\` | ${cells.join(' | ')} |`)
  }
  return lines.join('\n')
}

function firstWrongTable(result) {
  const lines = [
    '| 排序 | question_type | 非空返回 n | 首位错 | 首位错率 |',
    '| --- | --- | ---: | ---: | ---: |'
  ]
  for (const ranker of rankersOf(result)) {
    const first = result.rankers[ranker].firstWrong
    if (!first) continue
    for (const [type, bucket] of Object.entries(first.byType || {})) {
      lines.push(`| \`${ranker}\` | ${type} | ${bucket.n} | ${bucket.wrong} | ${fixed(bucket.wrongRate)} |`)
    }
    lines.push(`| \`${ranker}\` | **全部** | **${first.n}** | **${first.wrong}** | **${fixed(first.wrongRate)}** |`)
  }
  return lines.join('\n')
}

function allKTable(result) {
  const lines = [
    '| 排序 | 指标 | @1 | @3 | @5 | @10 | @30 | @50 |',
    '| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |'
  ]
  for (const ranker of rankersOf(result)) {
    for (const metric of ['recall_any', 'recall_all', 'ndcg_any']) {
      const values = [1, 3, 5, 10, 30, 50].map(k => fixed(result.rankers[ranker][`${metric}@${k}`]))
      lines.push(`| \`${ranker}\` | ${metric} | ${values.join(' | ')} |`)
    }
  }
  return lines.join('\n')
}

function dataTable(s, oracle) {
  if (s.data.sha256 === oracle.data.sha256) throw new Error('S 集和 oracle 结果的 SHA-256 相同，可能误传了同一份数据')
  return [
    '| 文件 | 说明 | 字节数 | SHA-256 |',
    '| --- | --- | ---: | --- |',
    `| \`${s.data.path}\` | 主评测集，S 版 2025-09 cleaned | ${s.data.bytes} | \`${s.data.sha256}\` |`,
    `| \`${oracle.data.path}\` | oracle 通路检查 | ${oracle.data.bytes} | \`${oracle.data.sha256}\` |`
  ].join('\n')
}

function scopeTable(s, oracle) {
  const rows = [
    ['选中题数', s.questions.selected, oracle.questions.selected],
    ['排除拒答', s.questions.excludedAbstention, oracle.questions.excludedAbstention],
    ['排除非拒答且无正确文档', s.questions.excludedNoCorrect, oracle.questions.excludedNoCorrect],
    ['含拒答在内无正确文档', s.questions.noCorrectIncludingAbstention, oracle.questions.noCorrectIncludingAbstention],
    ['召回指标分母', s.questions.metricDenominator, oracle.questions.metricDenominator]
  ]
  return ['| 项目 | S 集 | oracle |', '| --- | ---: | ---: |',
    ...rows.map(([name, a, b]) => `| ${name} | ${a} | ${b} |`)].join('\n')
}

function runtimeTable(s, oracle) {
  return [
    '| 项目 | S 集 | oracle |',
    '| --- | ---: | ---: |',
    `| 总耗时（秒） | ${seconds(s.runtime.totalMs)} | ${seconds(oracle.runtime.totalMs)} |`,
    `| 采样 RSS 峰值（字节） | ${bytes(s.runtime.peakRssBytes)} | ${bytes(oracle.runtime.peakRssBytes)} |`,
    `| 采样 RSS 峰值（MiB） | ${mib(s.runtime.peakRssBytes)} | ${mib(oracle.runtime.peakRssBytes)} |`,
    `| Node | ${s.runtime.node} | ${oracle.runtime.node} |`,
    `| 平台 | ${s.runtime.platform} | ${oracle.runtime.platform} |`
  ].join('\n')
}

function rankerMsTable(result) {
  return ['| 排序 | 排序函数累计耗时（秒） |', '| --- | ---: |',
    ...rankersOf(result).map(ranker => `| \`${ranker}\` | ${seconds(result.rankers[ranker].recallMs)} |`)].join('\n')
}

function runSource(s, oracle) {
  const sText = s.aggregation
    ? 'S 集为分组合并结果：由互斥的 dev、holdout 两次运行合并覆盖全部题目。结果 JSON 的 `aggregation` 字段记录来源：计数相加，指标按各桶 n 加权，总耗时相加，RSS 取两次峰值的最大值。'
    : 'S 集为单次运行结果，结果 JSON 没有 `aggregation` 字段。'
  const oracleText = oracle.aggregation
    ? 'oracle 也是分组合并结果，来源和合并规则见其结果 JSON 的 `aggregation` 字段。'
    : 'oracle 一次跑完。'
  return `${sText}${oracleText}所有命令均使用 \`--max-old-space-size=1536\`。总耗时包含数据哈希、JSONL 读取、临时库写入与删除以及召回。RSS 是题间采样峰值，不是逐指令峰值。`
}

function reproduceBlock(result, oracleResult) {
  const cont = ' ' + String.fromCharCode(92)
  return [
    '```sh',
    'node --max-old-space-size=1536 tools/eval-longmemeval.mjs' + cont,
    '  --data ../data/s.jsonl' + cont,
    `  --rankers ${rankersOf(result).join(',')}` + cont,
    '  --out docs/reports/longmemeval-s-results.json',
    '',
    'node --max-old-space-size=1536 tools/eval-longmemeval.mjs' + cont,
    '  --data ../data/oracle.jsonl' + cont,
    `  --rankers ${rankersOf(oracleResult).join(',')}` + cont,
    '  --out docs/reports/longmemeval-oracle-results.json',
    '',
    'node tools/render-longmemeval-report.mjs',
    'node tools/render-longmemeval-report.mjs --check',
    '```'
  ].join('\n')
}

export function renderLongmemevalReport(result, markdown, oracleResult) {
  if (!oracleResult) throw new Error('渲染报告必须同时提供 S 集和 oracle 结果 JSON')
  let out = markdown
  for (const [name, table] of [
    ['main', mainTable(result)], ['scope', scopeTable(result, oracleResult)],
    ['data', dataTable(result, oracleResult)], ['by-type', byTypeTable(result)],
    ['empty', emptyTable(result)], ['first-wrong', firstWrongTable(result)],
    ['all-k', allKTable(result)], ['run-source', runSource(result, oracleResult)],
    ['runtime', runtimeTable(result, oracleResult)],
    ['ranker-ms', rankerMsTable(result)], ['oracle-main', mainTable(oracleResult)],
    ['reproduce', reproduceBlock(result, oracleResult)]
  ]) out = replaceBlock(out, name, table)
  return out
}

const invoked = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (invoked) {
  const root = fileURLToPath(new URL('../', import.meta.url))
  const resultPath = path.join(root, 'docs/reports/longmemeval-s-results.json')
  const oraclePath = path.join(root, 'docs/reports/longmemeval-oracle-results.json')
  const reportPath = path.join(root, 'docs/reports/longmemeval-zh.md')
  const result = JSON.parse(fs.readFileSync(resultPath, 'utf8'))
  const oracle = JSON.parse(fs.readFileSync(oraclePath, 'utf8'))
  const original = fs.readFileSync(reportPath, 'utf8')
  const rendered = renderLongmemevalReport(result, original, oracle)
  if (process.argv.includes('--check')) {
    if (rendered !== original) {
      console.error('报告与结果 JSON 不一致；运行 node tools/render-longmemeval-report.mjs')
      process.exitCode = 1
    }
  } else {
    fs.writeFileSync(reportPath, rendered, 'utf8')
  }
}
