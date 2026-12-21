import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { dcg, evaluateRetrieval, ndcgAny } from '../tools/lib/longmemeval-metrics.mjs'
import { buildCorpus, experienceTexts, isAbstention } from '../tools/lib/longmemeval-corpus.mjs'
import { renderLongmemevalReport } from '../tools/render-longmemeval-report.mjs'
import {
  bm25Ranking, fusionRanking, readJsonl, recallRanking, searchRanking, splitOf, writeQuestionStore
} from '../tools/eval-longmemeval.mjs'
import { SEARCH_STORE_OPTIONS } from '../tools/lib/eval-search.mjs'
import { safeRemove, tmpDir } from './_safety.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-12, `${actual} != ${expected}`)

test('LongMemEval 指标：手算两篇正确文档、首位不折扣、k 大于语料', () => {
  const corpus = ['a', 'b', 'c', 'd']
  const correct = ['b', 'd']
  const ranking = [0, 2, 1, 3] // 正确文档在第 3、4 位
  const at1 = evaluateRetrieval(ranking, correct, corpus, 1)
  assert.equal(at1['recall_any@1'], 0)
  assert.equal(at1['recall_all@1'], 0)
  assert.equal(at1['ndcg_any@1'], 0)
  const at3 = evaluateRetrieval(ranking, correct, corpus, 3)
  assert.equal(at3['recall_any@3'], 1)
  assert.equal(at3['recall_all@3'], 0)
  close(at3['ndcg_any@3'], (1 / Math.log2(3)) / 2)
  const at4 = evaluateRetrieval(ranking, correct, corpus, 4)
  assert.equal(at4['recall_any@4'], 1)
  assert.equal(at4['recall_all@4'], 1)
  close(at4['ndcg_any@4'], (1 / Math.log2(3) + 1 / Math.log2(4)) / 2)
  // k=50 与实际语料末尾相同；理想排序 [1,1] 的 DCG=1+1/log2(2)=2。
  close(evaluateRetrieval(ranking, correct, corpus, 50)['ndcg_any@50'], at4['ndcg_any@4'])
  close(dcg([1, 1, 1], 3), 1 + 1 + 1 / Math.log2(3))
})

test('LongMemEval 指标：ideal 用全语料并截断 k，不被实际返回列表带偏', () => {
  // 实际返回只有正确文档 a，但全语料有 a、b 两篇正确文档，ideal@5=2。
  close(evaluateRetrieval([0], ['a', 'b'], ['a', 'b'], 5)['ndcg_any@5'], 0.5)
  // 全语料 ideal 也必须截断到 k=1，不能算成 2。
  close(evaluateRetrieval([0, 1], ['a', 'b'], ['a', 'b'], 1)['ndcg_any@1'], 1)
})

test('LongMemEval 指标：理想 DCG 为 0 时返回 0，召回空集不算命中', () => {
  const corpus = ['a', 'b']
  assert.equal(ndcgAny([0, 1], ['missing'], corpus, 10), 0)
  const result = evaluateRetrieval([], ['a'], corpus, 5)
  assert.equal(result['recall_any@5'], 0)
  assert.equal(result['recall_all@5'], 0)
  assert.equal(result['ndcg_any@5'], 0)
  assert.equal(dcg([], 5), 0)
})

test('LongMemEval 语料：只取 user 轮，无答案 user 轮的 answer 改 noans', () => {
  const question = {
    question_id: 'invented-corpus',
    haystack_session_ids: ['s_answer_1', 's_answer_2', 'plain'],
    haystack_dates: ['2026-01-01', '2026-01-02', '2026-01-03'],
    haystack_sessions: [
      [{ role: 'user', content: '第一段', has_answer: false }, { role: 'assistant', content: '不能进语料', has_answer: true }, { role: 'user', content: 'second part', has_answer: true }],
      [{ role: 'user', content: '只是提到', has_answer: false }],
      [{ role: 'assistant', content: 'assistant only', has_answer: true }]
    ]
  }
  const corpus = buildCorpus(question)
  assert.deepEqual(corpus.docs.map(doc => doc.text), ['第一段 second part', '只是提到', ''])
  assert.deepEqual(corpus.docs.map(doc => doc.id), ['s_answer_1', 's_noans_2', 'plain'])
  assert.deepEqual(corpus.correctDocs, ['s_answer_1'])
  assert.deepEqual(corpus.docs.map(doc => doc.date), question.haystack_dates)

  const repeated = buildCorpus({
    question_id: 'invented-repeated', haystack_session_ids: ['answer_answer'], haystack_dates: ['2026-01-01'],
    haystack_sessions: [[{ role: 'user', content: '无答案', has_answer: false }]]
  })
  assert.equal(repeated.docs[0].id, 'noans_noans', '与 Python replace 一样替换全部 answer')
  assert.deepEqual(repeated.correctDocs, [])
})

test('LongMemEval 排除：_abs 和没有正确文档分别识别', () => {
  assert.equal(isAbstention('invented_abs'), true)
  assert.equal(isAbstention('invented'), false)
  const noTarget = buildCorpus({
    question_id: 'invented-no-target', haystack_session_ids: ['s_answer_1'], haystack_dates: ['2026-01-01'],
    haystack_sessions: [[{ role: 'user', content: '没有答案', has_answer: false }]]
  })
  assert.deepEqual(noTarget.correctDocs, [])
  assert.equal(noTarget.docs[0].id, 's_noans_1')
})

test('LongMemEval 写入分段：保留中英文正文且每段不超过公开上限', () => {
  const doc = {
    text: '蓝色 台灯',
    userTurns: [{ content: '蓝色'.repeat(1200) }, { content: '台灯' }],
    date: '2026-01-01'
  }
  const chunks = experienceTexts(doc)
  assert.ok(chunks.length >= 2)
  assert.ok(chunks.every(chunk => chunk.length <= 2000 && chunk.trim()))
  assert.ok(chunks.at(-1).endsWith('台灯'))

  const whitespace = experienceTexts({ text: '', userTurns: [{ content: ' '.repeat(2000) + 'x' }] })
  assert.deepEqual(whitespace, ['x'], '长文本切出的纯空白段不能送进公开写入口')

  const pair = 'x' + '😀'.repeat(1000)
  const paired = experienceTexts({ text: pair, userTurns: [{ content: pair }] })
  assert.ok(paired.every(chunk => chunk.length <= 2000))
  assert.ok(paired.every(chunk => !/[\uD800-\uDBFF]$/.test(chunk) && !/^[\uDC00-\uDFFF]/.test(chunk)), '不切开代理对')
  assert.equal(paired.join(''), pair, '除纯空白段外正文完整且顺序不变')
})

// 全部内容都是本测试虚构的，不依赖也不复制 data/ 中的真实 LongMemEval 题。
const fixture = [
  {
    question_id: 'invented-en', question_type: 'single-session-user', question: 'What color is my bicycle?', answer: 'red', question_date: '2026-02-01',
    haystack_dates: ['2026-01-01', '2026-01-02'], haystack_session_ids: ['bike_answer_1', 'museum_2'],
    haystack_sessions: [
      [{ role: 'user', content: 'I bought a bright red bicycle last week.', has_answer: true }, { role: 'assistant', content: 'That sounds nice.', has_answer: false }],
      [{ role: 'user', content: 'I visited a quiet museum on Sunday.', has_answer: false }]
    ], answer_session_ids: ['bike_answer_1']
  },
  {
    question_id: 'invented-zh', question_type: 'multi-session', question: '我的台灯是什么？', answer: '蓝色', question_date: '2026-02-02',
    haystack_dates: ['2026-01-03', '2026-01-04'], haystack_session_ids: ['lamp_answer_1', 'garden_2'],
    haystack_sessions: [
      [{ role: 'user', content: '我买了一盏蓝色的台灯。', has_answer: true }],
      [{ role: 'user', content: '窗台上种了一盆薄荷。', has_answer: false }]
    ], answer_session_ids: ['lamp_answer_1']
  },
  {
    question_id: 'invented-missing_abs', question_type: 'single-session-user', question: 'What is the name of my spaceship?', answer: '', question_date: '2026-02-03',
    haystack_dates: ['2026-01-05'], haystack_session_ids: ['space_answer_1'],
    haystack_sessions: [[{ role: 'user', content: 'I have never owned a spaceship.', has_answer: true }]], answer_session_ids: ['space_answer_1']
  },
  {
    question_id: 'invented-no-target', question_type: 'knowledge-update', question: '我今天做了什么？', answer: '未知', question_date: '2026-02-04',
    haystack_dates: ['2026-01-06'], haystack_session_ids: ['note_only'],
    haystack_sessions: [[{ role: 'user', content: '今天整理了书桌。', has_answer: false }]], answer_session_ids: []
  }
]

test('LongMemEval 命令行：虚构中英文小集端到端 --json，结果可复现', (t) => {
  const dir = tmpDir('whale-longmemeval-test-')
  t.after(() => safeRemove(dir))
  const input = path.join(dir, 'invented.jsonl')
  const out = path.join(dir, 'result.json')
  fs.writeFileSync(input, fixture.map(row => JSON.stringify(row)).join('\n') + '\n')
  const script = path.join(root, 'tools/eval-longmemeval.mjs')
  const argv = [script, '--data', input, '--rankers', 'bm25,fusion,literal,hybrid', '--out', out, '--json']
  const run = () => {
    const res = spawnSync(process.execPath, argv, { encoding: 'utf8', timeout: 60000, maxBuffer: 4 * 1024 * 1024 })
    assert.equal(res.status, 0, (res.stdout || '') + (res.stderr || ''))
    return JSON.parse(res.stdout)
  }
  const first = run()
  const second = run()
  assert.equal(first.questions.selected, 4)
  assert.equal(first.questions.excludedAbstention, 1)
  assert.equal(first.questions.excludedNoCorrect, 1)
  assert.equal(first.questions.metricDenominator, 2)
  for (const ranker of ['bm25', 'fusion', 'literal', 'hybrid']) {
    assert.equal(first.rankers[ranker].n, 2)
    for (const k of [1, 3, 5, 10, 30, 50]) {
      for (const name of ['recall_any', 'recall_all', 'ndcg_any']) {
        assert.equal(typeof first.rankers[ranker][`${name}@${k}`], 'number')
      }
    }
    // 时间不是排序结果；其它指标、题型和空返回计数必须逐字段一致。
    delete first.rankers[ranker].recallMs
    delete second.rankers[ranker].recallMs
  }
  assert.deepEqual(first.rankers, second.rankers)
  assert.equal(first.data.path, 'invented.jsonl', '结果只记录输入文件名，不泄露本机目录')
  assert.ok(!path.posix.isAbsolute(first.data.path) && !path.win32.isAbsolute(first.data.path))
  assert.doesNotMatch(JSON.stringify(first), /[A-Za-z]:[\\\\/]/)
  assert.doesNotMatch(JSON.stringify(first), /"path"\s*:\s*"\//)
  // 不是只查“数值是 number”：两题的正确会话都应在 BM25/fusion 第一位。
  for (const ranker of ['bm25', 'fusion']) {
    assert.equal(first.rankers[ranker]['recall_all@1'], 1)
    assert.equal(first.rankers[ranker]['ndcg_any@1'], 1)
  }
  // 英文旧门禁缺 color，中文台灯明确命中；这同时验证默认召回确实有空有非空。
  for (const ranker of ['literal', 'hybrid']) {
    assert.equal(first.rankers[ranker]['recall_all@1'], 0.5)
    assert.equal(first.rankers[ranker].emptyReturn.nonAbstention.empty, 2)
    assert.equal(first.rankers[ranker].firstWrong.n, 1)
    assert.equal(first.rankers[ranker].firstWrong.wrong, 0)
  }
  assert.equal(first.rankers.literal.emptyReturn.abstention.n, 1)
  assert.equal(first.rankers.hybrid.emptyReturn.nonAbstention.n, 3)
  const written = JSON.parse(fs.readFileSync(out, 'utf8'))
  for (const ranker of Object.keys(written.rankers)) delete written.rankers[ranker].recallMs
  assert.deepEqual(written.rankers, first.rankers)
})

test('LongMemEval 报告：全部结果表从完整精度 JSON 生成，LF/CRLF 都幂等', () => {
  const result = JSON.parse(fs.readFileSync(path.join(root, 'docs/reports/longmemeval-s-results.json'), 'utf8'))
  const oracle = JSON.parse(fs.readFileSync(path.join(root, 'docs/reports/longmemeval-oracle-results.json'), 'utf8'))
  const report = fs.readFileSync(path.join(root, 'docs/reports/longmemeval-zh.md'), 'utf8')
  const render = (value, markdown) => renderLongmemevalReport(value, markdown, oracle)
  assert.equal(render(result, report), report, '磁盘表格与两份结果 JSON 一致')
  assert.equal(render(result, render(result, report)), render(result, report), '重复生成不漂移')
  // 先统一成 LF，再构造两种检出格式；已经是 CRLF 时也不能造出 \r\r\n。
  const lf = report.replace(/\r\n/g, '\n')
  const crlf = lf.replace(/\n/g, '\r\n')
  for (const text of [lf, crlf]) {
    assert.equal(render(result, text), text, 'LF/CRLF 文件逐字幂等')
    assert.equal(render(result, render(result, text)), text)
  }

  const changed = structuredClone(result)
  changed.rankers.bm25['recall_all@5'] = 0.123456789
  const rendered = render(changed, report)
  assert.notEqual(rendered, report)
  assert.ok(rendered.includes(`| \`bm25\` | ${changed.rankers.bm25['recall_all@5'].toFixed(4)} (n=${changed.rankers.bm25.n}) |`))
})

test('LongMemEval 报告：带 aggregation 时自动写分组合并说明', () => {
  const result = JSON.parse(fs.readFileSync(path.join(root, 'docs/reports/longmemeval-s-results.json'), 'utf8'))
  const oracle = JSON.parse(fs.readFileSync(path.join(root, 'docs/reports/longmemeval-oracle-results.json'), 'utf8'))
  const report = fs.readFileSync(path.join(root, 'docs/reports/longmemeval-zh.md'), 'utf8')
  // 不依赖仓库里那份结果是怎么跑出来的：自己造一份带 aggregation 的结果
  result.aggregation = { method: '测试用：两次互斥运行合并', runs: [{ split: 'dev' }, { split: 'holdout' }] }
  const rendered = renderLongmemevalReport(result, report, oracle)
  assert.match(rendered, /S 集为分组合并结果/)
  assert.match(rendered, /dev、holdout 两次运行/)
  assert.doesNotMatch(rendered, /S 集为单次运行结果/)
  assert.equal(renderLongmemevalReport(result, rendered, oracle), rendered, '重复生成不漂移')
})

test('LongMemEval 报告：去掉 aggregation 后改成单次运行说明且重复生成一致', () => {
  const result = JSON.parse(fs.readFileSync(path.join(root, 'docs/reports/longmemeval-s-results.json'), 'utf8'))
  const oracle = JSON.parse(fs.readFileSync(path.join(root, 'docs/reports/longmemeval-oracle-results.json'), 'utf8'))
  const report = fs.readFileSync(path.join(root, 'docs/reports/longmemeval-zh.md'), 'utf8')
  // 先造出一份写着「分组合并」的报告，再去掉 aggregation，从这份合并报告出发重新生成：
  // 这样才真正测到「合并 → 单次」的切换，而不只是「单次 → 单次」。
  result.aggregation = { method: '测试用：两次互斥运行合并', runs: [{ split: 'dev' }, { split: 'holdout' }] }
  const merged = renderLongmemevalReport(result, report, oracle)
  assert.match(merged, /S 集为分组合并结果/)
  delete result.aggregation
  const once = renderLongmemevalReport(result, merged, oracle)
  const twice = renderLongmemevalReport(result, once, oracle)
  assert.match(once, /S 集为单次运行结果/)
  assert.doesNotMatch(once, /S 集为分组合并结果|dev、holdout 两次运行/)
  assert.equal(twice, once)
})

test('LongMemEval 报告：数据行读取结果 JSON，并拒绝 S 与 oracle 同哈希', () => {
  const result = JSON.parse(fs.readFileSync(path.join(root, 'docs/reports/longmemeval-s-results.json'), 'utf8'))
  const oracle = JSON.parse(fs.readFileSync(path.join(root, 'docs/reports/longmemeval-oracle-results.json'), 'utf8'))
  const report = fs.readFileSync(path.join(root, 'docs/reports/longmemeval-zh.md'), 'utf8')
  result.data.path = 'renamed-s.jsonl'
  const rendered = renderLongmemevalReport(result, report, oracle)
  assert.match(rendered, /`renamed-s\.jsonl`/)
  assert.doesNotMatch(rendered, /`s\.jsonl` \| 主评测集/)
  assert.throws(() => renderLongmemevalReport(result, report, result), /SHA-256 相同/)
})

test('LongMemEval 报告：开发集与留出集对照从两份分组 JSON 生成，并核对与全集一致', () => {
  const read = name => JSON.parse(fs.readFileSync(path.join(root, `docs/reports/${name}`), 'utf8'))
  const result = read('longmemeval-s-results.json')
  const oracle = read('longmemeval-oracle-results.json')
  const splits = { dev: read('longmemeval-s-dev-results.json'), holdout: read('longmemeval-s-holdout-results.json') }
  const report = fs.readFileSync(path.join(root, 'docs/reports/longmemeval-zh.md'), 'utf8')
  assert.equal(renderLongmemevalReport(result, report, oracle, splits), report, '磁盘上的分组表与分组 JSON 一致')
  assert.equal(renderLongmemevalReport(result, report, oracle), report, '不传分组结果时不碰分组表')

  const changed = structuredClone(splits)
  changed.holdout.rankers.search['recall_all@5'] = 0.123456789
  assert.match(renderLongmemevalReport(result, report, oracle, changed), /\| 留出集（holdout） \| `search` \| \d+ \| 0\.1235 \|/)

  const wrongSplit = structuredClone(splits)
  wrongSplit.dev.config.split = 'holdout'
  assert.throws(() => renderLongmemevalReport(result, report, oracle, wrongSplit), /config\.split 应为 dev/)
  const wrongData = structuredClone(splits)
  wrongData.holdout.data.sha256 = '0'.repeat(64)
  assert.throws(() => renderLongmemevalReport(result, report, oracle, wrongData), /SHA-256 不同/)
  const wrongCount = structuredClone(splits)
  wrongCount.dev.rankers.bm25.n += 1
  assert.throws(() => renderLongmemevalReport(result, report, oracle, wrongCount), /题数相加不等于/)
})

function runEval(input, extra = []) {
  const res = spawnSync(process.execPath, [path.join(root, 'tools/eval-longmemeval.mjs'), '--data', input, ...extra], {
    encoding: 'utf8', timeout: 60000, maxBuffer: 4 * 1024 * 1024
  })
  return res
}

function writeJsonl(file, rows) {
  fs.writeFileSync(file, rows.map(row => JSON.stringify(row)).join('\n') + '\n')
}

function inventedQuestion(id, docs, type = 'single-session-user') {
  return {
    question_id: id, question_type: type, question: 'bicycle', answer: 'red', question_date: '2026-02-01',
    haystack_dates: docs.map((_, i) => `2026-01-0${i + 1}`),
    haystack_session_ids: docs.map((doc, i) => doc.id || `doc_${i}`),
    haystack_sessions: docs.map(doc => [{ role: 'user', content: doc.text, has_answer: Boolean(doc.answer) }]),
    answer_session_ids: docs.filter(doc => doc.answer).map(doc => doc.id)
  }
}

test('LongMemEval 命令行：重复 --data 立即报错，两个输入文件都保持原样', (t) => {
  const dir = tmpDir('whale-longmemeval-duplicate-data-')
  t.after(() => safeRemove(dir))
  const first = path.join(dir, 'first.jsonl')
  const second = path.join(dir, 'second.jsonl')
  writeJsonl(first, [fixture[0]])
  writeJsonl(second, [fixture[1]])
  const beforeFirst = fs.readFileSync(first, 'utf8')
  const beforeSecond = fs.readFileSync(second, 'utf8')
  const script = path.join(root, 'tools/eval-longmemeval.mjs')
  for (const args of [
    ['--data', first, '--data', second],
    [`--data=${first}`, `--data=${second}`],
    ['--data', first, `--data=${second}`],
    [`--data=${first}`, '--data', second]
  ]) {
    const res = spawnSync(process.execPath, [script, ...args, '--out', first, '--rankers', 'bm25'], { encoding: 'utf8', timeout: 30000 })
    assert.notEqual(res.status, 0)
    assert.match(res.stderr, /--data 只能指定一次/)
    assert.equal(fs.readFileSync(first, 'utf8'), beforeFirst)
    assert.equal(fs.readFileSync(second, 'utf8'), beforeSecond)
  }
})

test('LongMemEval 命令行：拒绝覆盖输入，包括规范化路径、符号链接和硬链接', (t) => {
  const dir = tmpDir('whale-longmemeval-path-')
  t.after(() => safeRemove(dir))
  const input = path.join(dir, 'input.jsonl')
  writeJsonl(input, [fixture[0]])
  const original = fs.readFileSync(input, 'utf8')
  const targets = [input, path.join(dir, '.', 'input.jsonl')]
  const hard = path.join(dir, 'hard.jsonl')
  fs.linkSync(input, hard)
  targets.push(hard)
  const link = path.join(dir, 'link.jsonl')
  try {
    fs.symlinkSync(input, link)
    targets.push(link)
  } catch (error) {
    if (!['EPERM', 'EACCES'].includes(error.code)) throw error
  }
  for (const out of targets) {
    const res = runEval(input, ['--rankers', 'bm25', '--out', out, '--json'])
    assert.notEqual(res.status, 0)
    assert.match(res.stderr, /--out 不能覆盖 --data/)
    assert.equal(fs.readFileSync(input, 'utf8'), original)
  }
})

test('LongMemEval 命令行：零指标分母在普通输出显示 N/A，JSON 保留 null', (t) => {
  const dir = tmpDir('whale-longmemeval-zero-')
  t.after(() => safeRemove(dir))
  const input = path.join(dir, 'zero.jsonl')
  writeJsonl(input, [fixture[2]])
  const plain = runEval(input, ['--rankers', 'literal'])
  assert.equal(plain.status, 0, plain.stderr)
  assert.match(plain.stdout, /recall_all@5=N\/A/)
  assert.doesNotMatch(plain.stderr, /toFixed/)
  const json = runEval(input, ['--rankers', 'literal', '--json'])
  assert.equal(json.status, 0, json.stderr)
  const result = JSON.parse(json.stdout)
  assert.equal(result.questions.metricDenominator, 0)
  assert.equal(result.rankers.literal['recall_all@5'], null)
  assert.equal(result.rankers.literal.firstWrong.wrongRate, null)
})

test('LongMemEval 命令行：--limit 1 不读取解析第二题，提前停止和解析失败都销毁流', async (t) => {
  const dir = tmpDir('whale-longmemeval-limit-')
  // Windows 上文件句柄释放有延迟，删目录给几次重试
  t.after(() => safeRemove(dir, { maxRetries: 5, retryDelay: 100 }))
  const input = path.join(dir, 'limit.jsonl')
  fs.writeFileSync(input, JSON.stringify(fixture[0]) + '\n{bad\n')
  const res = runEval(input, ['--rankers', 'bm25', '--limit', '1', '--json'])
  assert.equal(res.status, 0, res.stderr)
  assert.equal(JSON.parse(res.stdout).questions.selected, 1)

  const originalCreate = fs.createReadStream
  let stream
  fs.createReadStream = (...args) => {
    stream = originalCreate(...args)
    return stream
  }
  try {
    for await (const row of readJsonl(input)) {
      assert.ok(row)
      break
    }
  } finally {
    fs.createReadStream = originalCreate
  }
  assert.equal(stream.destroyed, true, '提前停止后底层 ReadStream 已销毁')
  assert.equal(stream.closed, true, '提前停止后文件句柄已真正关闭')

  fs.createReadStream = (...args) => {
    stream = originalCreate(...args)
    return stream
  }
  try {
    await assert.rejects(async () => {
      for await (const row of readJsonl(input)) assert.ok(row)
    }, /JSON 解析失败/)
  } finally {
    fs.createReadStream = originalCreate
  }
  assert.equal(stream.destroyed, true, '解析失败后底层 ReadStream 已销毁')
  assert.equal(stream.closed, true, '解析失败后文件句柄已真正关闭')
})

test('LongMemEval 分组：question_id 哈希首位分 dev/holdout，all 不丢题', (t) => {
  assert.equal(splitOf('7'), 'dev', 'sha256 首位是 7')
  assert.equal(splitOf('14'), 'holdout', 'sha256 首位是 8')
  const dir = tmpDir('whale-longmemeval-split-')
  t.after(() => safeRemove(dir))
  const input = path.join(dir, 'split.jsonl')
  const rows = ['a', 'b', 'c', 'd'].map(id => ({ ...fixture[0], question_id: id }))
  writeJsonl(input, rows)
  const results = {}
  for (const split of ['dev', 'holdout', 'all']) {
    const res = runEval(input, ['--rankers', 'bm25', '--split', split, '--json'])
    assert.equal(res.status, 0, res.stderr)
    results[split] = JSON.parse(res.stdout)
    assert.equal(results[split].config.split, split)
  }
  assert.equal(results.all.questions.selected, 4)
  assert.equal(results.dev.questions.selected + results.holdout.questions.selected, 4)
  assert.ok(results.dev.questions.selected > 0 && results.holdout.questions.selected > 0, '固定虚构 id 应覆盖两组')
})

test('LongMemEval 抽样：小题型耗尽后由其它题型补足，不承诺各型最多差 1', (t) => {
  const dir = tmpDir('whale-longmemeval-sample-')
  t.after(() => safeRemove(dir))
  const input = path.join(dir, 'sample.jsonl')
  const rows = Array.from({ length: 6 }, (_, i) => ({
    ...fixture[0], question_id: `sample-${i}`, question_type: i ? 'large' : 'small'
  }))
  writeJsonl(input, rows)
  const res = runEval(input, ['--rankers', 'bm25', '--sample', '5', '--json'])
  assert.equal(res.status, 0, res.stderr)
  const result = JSON.parse(res.stdout)
  assert.equal(result.questions.selected, 5)
  assert.deepEqual(result.questions.selectedByType, { large: 4, small: 1 })
  assert.match(result.config.sampling, /耗尽后由剩余题型继续补足/)
})

test('LongMemEval 抽样：先按 split 过滤，再在组内抽足数量', (t) => {
  const dir = tmpDir('whale-longmemeval-sample-split-')
  t.after(() => safeRemove(dir))
  const input = path.join(dir, 'sample-split.jsonl')
  // a=holdout，b/c/d=dev。旧逻辑默认种子先抽 a、d，再过滤只剩一题。
  const rows = ['a', 'b', 'c', 'd'].map(id => ({ ...fixture[0], question_id: id }))
  writeJsonl(input, rows)
  const res = runEval(input, ['--rankers', 'bm25', '--sample', '2', '--split', 'dev', '--json'])
  assert.equal(res.status, 0, res.stderr)
  const result = JSON.parse(res.stdout)
  assert.equal(result.questions.selected, 2)
  assert.equal(result.config.split, 'dev')
  assert.equal(result.config.sample, 2)
})

function oneQuestionResult(t, name, question, rankers = 'bm25,fusion,literal,hybrid') {
  const dir = tmpDir(`whale-longmemeval-${name}-`)
  t.after(() => safeRemove(dir))
  const input = path.join(dir, 'input.jsonl')
  writeJsonl(input, [question])
  const res = runEval(input, ['--rankers', rankers, '--json'])
  assert.equal(res.status, 0, res.stderr)
  return JSON.parse(res.stdout)
}

test('LongMemEval 输入校验：缺 question 时四种排序都非零退出并报告位置', (t) => {
  const dir = tmpDir('whale-longmemeval-required-')
  t.after(() => safeRemove(dir))
  const input = path.join(dir, 'missing-question.jsonl')
  const broken = { ...fixture[0], question_id: 7 }
  delete broken.question
  writeJsonl(input, [broken])
  for (const ranker of ['bm25', 'fusion', 'literal', 'hybrid']) {
    const res = runEval(input, ['--rankers', ranker, '--json'])
    assert.notEqual(res.status, 0, `${ranker} 不应接受缺少 question 的输入`)
    assert.ok(res.stderr.includes(input), '错误包含输入文件路径')
    assert.match(res.stderr, /:1 题目 ID 7：question 必须是非空字符串/)
  }
})

test('LongMemEval 题型统计：constructor 不与对象原型冲突', (t) => {
  const question = inventedQuestion('constructor-type', [
    { id: 'correct_answer', text: 'bicycle', answer: true }
  ], 'constructor')
  const result = oneQuestionResult(t, 'constructor', question, 'literal')
  assert.deepEqual(result.questions.selectedByType, { constructor: 1 })
  assert.deepEqual(result.rankers.literal.firstWrong.byType, {
    constructor: { n: 1, wrong: 0, wrongRate: 0 }
  })
})

test('LongMemEval 帮助：--limit 明确目标分组和完整文件哈希口径', () => {
  const res = runEval('', ['--help'])
  assert.equal(res.status, 0, res.stderr)
  assert.match(res.stdout, /只评测目标分组里的前 N 题；输入 SHA-256 仍按完整文件计算/)
})

test('LongMemEval 数据转换：大数组转 JSONL，跨块字符串与 U+2028/U+2029 不断行', (t) => {
  const dir = tmpDir('whale-longmemeval-convert-')
  t.after(() => safeRemove(dir))
  const input = path.join(dir, 'official.json')
  const output = path.join(dir, 'questions.jsonl')
  const rows = [
    {
      question_id: 'invented-json-1', question_type: 'constructor', question: '左\u2028右\u2029尾',
      nested: { text: '括号 ] } 和转义 \\ " 仍在字符串里' }, padding: 'x'.repeat((1 << 20) + 37)
    },
    { question_id: 2, question_type: 'multi-session', question: '第二题', haystack_sessions: [] }
  ]
  fs.writeFileSync(input, JSON.stringify(rows, null, 2))
  const script = path.join(root, 'tools/longmemeval-to-jsonl.mjs')
  const res = spawnSync(process.execPath, [script, input, output], { encoding: 'utf8', timeout: 60000 })
  assert.equal(res.status, 0, res.stderr)
  assert.match(res.stdout, /转换 2 题/)
  const jsonl = fs.readFileSync(output, 'utf8')
  assert.doesNotMatch(jsonl, /[\u2028\u2029]/, '输出转义两个 Unicode 行分隔符')
  const lines = jsonl.trimEnd().split('\n')
  assert.equal(lines.length, 2)
  assert.deepEqual(lines.map(line => JSON.parse(line)), rows)
})

function runConvert(input, output) {
  return spawnSync(process.execPath, [path.join(root, 'tools/longmemeval-to-jsonl.mjs'), input, output], {
    encoding: 'utf8', timeout: 30000
  })
}

function leftoverTemps(dir) {
  return fs.readdirSync(dir).filter(name => name.endsWith('.tmp'))
}

test('LongMemEval 数据转换：顶层数组按 JSON 语法严格检查，坏输入非零退出', (t) => {
  const dir = tmpDir('whale-longmemeval-convert-bad-')
  t.after(() => safeRemove(dir))
  const nbsp = String.fromCharCode(0xa0)
  const bad = ['[{}{}]', '[,{}]', '[{},]', '[{},,{}]', '[,]', '[[]]', `[{}${nbsp}]`, '{"a":1}', '[{}] x', '[{"a":1}', '']
  for (const [i, text] of bad.entries()) {
    const input = path.join(dir, `bad-${i}.json`)
    const output = path.join(dir, `bad-${i}.jsonl`)
    fs.writeFileSync(input, text)
    const res = runConvert(input, output)
    assert.notEqual(res.status, 0, `应拒绝：${JSON.stringify(text)}`)
    assert.equal(fs.existsSync(output), false, `失败时不产生输出：${JSON.stringify(text)}`)
  }
  const good = [['[]', 0], ['[ {"a":1} ,\n\t{"b":[1,{"c":"]"}]}\r\n]', 2]]
  for (const [i, [text, n]] of good.entries()) {
    const input = path.join(dir, `good-${i}.json`)
    const output = path.join(dir, `good-${i}.jsonl`)
    fs.writeFileSync(input, text)
    const res = runConvert(input, output)
    assert.equal(res.status, 0, res.stderr)
    assert.match(res.stdout, new RegExp(`转换 ${n} 题`))
    assert.equal(fs.readFileSync(output, 'utf8').split('\n').filter(Boolean).length, n)
  }
  assert.deepEqual(leftoverTemps(dir), [])
})

test('LongMemEval 数据转换：失败时目标文件保持原样，不留临时文件', (t) => {
  const dir = tmpDir('whale-longmemeval-convert-keep-')
  t.after(() => safeRemove(dir))
  const output = path.join(dir, 'questions.jsonl')
  fs.writeFileSync(output, 'OLD\n')
  const truncated = path.join(dir, 'truncated.json')
  fs.writeFileSync(truncated, '[{"question":"a"},{"question":')
  assert.notEqual(runConvert(truncated, output).status, 0)
  assert.equal(fs.readFileSync(output, 'utf8'), 'OLD\n', '中途失败不碰已有输出')
  assert.notEqual(runConvert(path.join(dir, 'missing.json'), output).status, 0)
  assert.equal(fs.readFileSync(output, 'utf8'), 'OLD\n', '输入不存在也不碰已有输出')
  const badUtf8 = path.join(dir, 'bad-utf8.json')
  fs.writeFileSync(badUtf8, Buffer.concat([Buffer.from('[{"question":"'), Buffer.from([0xff]), Buffer.from('"}]')]))
  const res = runConvert(badUtf8, output)
  assert.notEqual(res.status, 0)
  assert.match(res.stderr, /UTF-8/)
  assert.equal(fs.readFileSync(output, 'utf8'), 'OLD\n')
  assert.deepEqual(leftoverTemps(dir), [])
})

test('LongMemEval 数据转换：输入输出是同一个文件时拒绝，输入不变', (t) => {
  const dir = tmpDir('whale-longmemeval-convert-same-')
  t.after(() => safeRemove(dir))
  const input = path.join(dir, 'official.json')
  fs.writeFileSync(input, '[{"question":"a"}]')
  const original = fs.readFileSync(input)
  const aliases = [input, path.join(dir, '.', 'official.json')]
  const hard = path.join(dir, 'hard-link.json')
  fs.linkSync(input, hard)
  aliases.push(hard)
  if (process.platform === 'win32') aliases.push(path.join(dir, 'OFFICIAL.JSON'))
  for (const alias of aliases) {
    const res = runConvert(input, alias)
    assert.notEqual(res.status, 0, `应拒绝：${alias}`)
    assert.match(res.stderr, /同一个文件/)
    assert.deepEqual(fs.readFileSync(input), original, '输入保持不变')
  }
})

test('LongMemEval 数据转换：临时文件重名时报错，不删别人的同名文件', async (t) => {
  const dir = tmpDir('whale-longmemeval-convert-temp-')
  t.after(() => safeRemove(dir))
  const input = path.join(dir, 'official.json')
  fs.writeFileSync(input, '[{"question":"a"}]')
  const output = path.join(dir, 'questions.jsonl')
  const occupied = path.join(dir, 'occupied.tmp')
  fs.writeFileSync(occupied, 'KEEP')
  const { convertJsonArrayToJsonl } = await import('../tools/longmemeval-to-jsonl.mjs')
  await assert.rejects(convertJsonArrayToJsonl(input, output, { tempPath: occupied }), /EEXIST/)
  assert.equal(fs.readFileSync(occupied, 'utf8'), 'KEEP', '重名的那个文件不是这次建的，不能删')
  assert.equal(fs.existsSync(output), false)
})

test('LongMemEval 数据转换：输出目录不存在时报错退出，不挂住', (t) => {
  const dir = tmpDir('whale-longmemeval-convert-nodir-')
  t.after(() => safeRemove(dir))
  const input = path.join(dir, 'official.json')
  fs.writeFileSync(input, '[{"question":"a"}]')
  const res = runConvert(input, path.join(dir, 'missing-dir', 'out.jsonl'))
  assert.equal(res.error, undefined, '进程在时限内结束')
  assert.notEqual(res.status, 0)
  assert.match(res.stderr, /转换失败/)
})

test('LongMemEval 输入校验：has_answer 带了就必须是布尔值', (t) => {
  const dir = tmpDir('whale-longmemeval-has-answer-')
  t.after(() => safeRemove(dir))
  const input = path.join(dir, 'bad.jsonl')
  const question = inventedQuestion('7', [{ id: 'x_answer', text: 'bicycle', answer: true }])
  question.haystack_sessions[0][0].has_answer = 'true'
  writeJsonl(input, [question])
  const res = runEval(input, ['--rankers', 'bm25'])
  assert.notEqual(res.status, 0)
  assert.match(res.stderr, /has_answer/)
  // 缺 has_answer（官方数据里的非证据会话就是这样）照常接受
  delete question.haystack_sessions[0][0].has_answer
  writeJsonl(input, [question])
  assert.equal(runEval(input, ['--rankers', 'bm25']).status, 0)
})

test('LongMemEval 排序：fusion 同分按语料下标，保留与 core Map 顺序不同的反例', (t) => {
  const question = {
    ...inventedQuestion('rrf-tie', [
      { id: 'correct_answer', text: 'apple pear', answer: true },
      { id: 'other', text: 'bird apple bird' }
    ]), question: 'pear bird'
  }
  const result = oneQuestionResult(t, 'rrf', question, 'bm25,fusion')
  assert.equal(result.rankers.bm25['recall_any@1'], 0, 'BM25 顺序 [1,0]')
  assert.equal(result.rankers.fusion['recall_any@1'], 1, 'RRF 同分按语料下标得到 [0,1]')
})

test('LongMemEval 排序：全部零分仍按完整语料顺序返回，正确文档在末尾也不丢', async (t) => {
  const question = {
    ...inventedQuestion('all-zero', [
      { id: 'zero_0', text: 'apple' }, { id: 'zero_1', text: 'pear' },
      { id: 'correct_answer', text: 'plum', answer: true }
    ]), question: 'zzzz'
  }
  const corpus = buildCorpus(question)
  assert.deepEqual(bm25Ranking(corpus.docs, question.question), [0, 1, 2])
  assert.deepEqual(await fusionRanking(corpus.docs, question.question), [0, 1, 2])
  const result = oneQuestionResult(t, 'zero-order', question, 'bm25,fusion')
  for (const ranker of ['bm25', 'fusion']) {
    assert.equal(result.rankers[ranker]['recall_any@1'], 0)
    assert.equal(result.rankers[ranker]['recall_any@50'], 1, '完整排序末尾仍含正确会话')
  }
})

test('LongMemEval 默认召回：递增写入时钟让同文同分顺序确定', (t) => {
  const question = inventedQuestion('fixed-clock', [
    { id: 'correct_answer', text: 'bicycle', answer: true }, { id: 'other', text: 'bicycle' }
  ])
  const result = oneQuestionResult(t, 'clock', question, 'literal,hybrid')
  assert.equal(result.config.writeClock, '2026-01-01T00:00:00.000Z')
  for (const ranker of ['literal', 'hybrid']) {
    assert.equal(result.rankers[ranker]['recall_all@1'], 0, '后写入的同分记录排在前面，正确会话在第二位')
    assert.equal(result.rankers[ranker]['recall_all@3'], 1)
    assert.equal(result.rankers[ranker].firstWrong.n, 1)
    assert.equal(result.rankers[ranker].firstWrong.wrong, 1)
    assert.equal(result.rankers[ranker].firstWrong.wrongRate, 1)
  }
})

test('LongMemEval 写入：随机后缀相同也靠递增时钟避免碰撞，真重复立即报错', (t) => {
  const question = inventedQuestion('forced-id-collision', [
    { id: 'correct_answer', text: 'bicycle', answer: true }, { id: 'other', text: 'museum' }
  ])
  const docs = buildCorpus(question).docs
  const originalRandom = Math.random
  const NativeDate = globalThis.Date
  const random = 0.123456789
  Math.random = () => random
  try {
    const dir = tmpDir('whale-longmemeval-id-unique-')
    t.after(() => safeRemove(dir))
    const store = writeQuestionStore(question, docs, dir)
    assert.equal(globalThis.Date, NativeDate, '正常写入后立即恢复调用前的 Date')
    const ids = [...store.idToDoc.keys()]
    assert.equal(store.experiences, 2)
    assert.equal(ids.length, 2, '相同随机后缀不能覆盖会话映射')
    const suffix = random.toString(36).slice(2, 6)
    const stamps = ids.map(id => Number.parseInt(id.slice(4, -suffix.length), 36))
    assert.equal(stamps[1] - stamps[0], 1, '每次写入只递增一毫秒')
    assert.deepEqual([...store.idToDoc.values()], [0, 1])

    // 再让基准时钟也卡住，独立验证映射前的重复 ID 防线。
    class StuckDate extends NativeDate {
      constructor() { super('2026-01-01T00:00:00.000Z') }
    }
    globalThis.Date = StuckDate
    const stuckDir = tmpDir('whale-longmemeval-id-duplicate-')
    t.after(() => safeRemove(stuckDir))
    // 统一身份 ①（12-19）：库在写入前做新 id 占用检查，卡住的时钟会先被库拒绝；工具自己的重复检查是第二道
    assert.throws(() => writeQuestionStore(question, docs, stuckDir), /经历 ID 重复|新经历 id 一直撞上已有身份/)
    assert.equal(globalThis.Date, StuckDate, '重复 ID 抛错后恢复外层 StuckDate，而不是泄漏 FixedDate')
  } finally {
    globalThis.Date = NativeDate
    Math.random = originalRandom
  }
})

test('LongMemEval 默认召回：长会话多段只算一次，literal 与 hybrid 不共用排序分支', (t) => {
  const long = inventedQuestion('multi-part', [
    { id: 'correct_answer', text: ('bicycle '.repeat(300) + 'red').trim(), answer: true },
    { id: 'other', text: 'museum' }
  ])
  const corpus = buildCorpus(long)
  const dir = tmpDir('whale-longmemeval-dedup-')
  t.after(() => safeRemove(dir))
  const store = writeQuestionStore(long, corpus.docs, dir)
  assert.ok(store.experiences > corpus.docs.length, '第一篇会话确实拆成多段')
  assert.deepEqual(recallRanking(long, corpus.docs, store, 'literal'), [0], '重复经历不能重复占排名')
  assert.deepEqual(recallRanking(long, corpus.docs, store, 'hybrid'), [0], '重复经历不能重复占排名')

  const result = oneQuestionResult(t, 'parts', long, 'literal,hybrid')
  for (const ranker of ['literal', 'hybrid']) {
    assert.equal(result.rankers[ranker]['recall_all@1'], 1)
    assert.equal(result.rankers[ranker]['recall_all@50'], 1)
  }

  const synonym = {
    ...inventedQuestion('separate-branches', [
      { id: 'correct_answer', text: '我晚上听电台。', answer: true }, { id: 'other', text: '窗台上有薄荷。' }
    ]), question: '我的收音机在哪里？'
  }
  const branches = oneQuestionResult(t, 'branches', synonym, 'literal,hybrid')
  assert.equal(branches.rankers.literal['recall_all@10'], 0)
  assert.equal(branches.rankers.hybrid['recall_all@10'], 1)
})

// search 臂：全部是虚构数据。会话 0 只有 assistant 轮（不写库但占 s000），会话 1 的 answer 会被改成 noans，
// 会话 3 超过写入上限、拆成两条经历
const searchQuestion = {
  question_id: 'invented-search-map', question_type: 'multi-session', question: 'bicycle museum', answer: 'red', question_date: '2026-02-01',
  haystack_dates: ['2024/01/01 (Mon) 10:00', '2024/01/02 (Tue) 10:00', '2024/01/03 (Wed) 10:00', '2024/01/04 (Thu) 10:00'],
  haystack_session_ids: ['empty_0', 'museum_answer_1', 'plain_2', 'bike_answer_3'],
  haystack_sessions: [
    [{ role: 'assistant', content: 'Only the assistant spoke here about a bicycle.' }],
    [{ role: 'user', content: 'I visited the museum on Sunday.', has_answer: false }],
    [{ role: 'user', content: 'Nothing relevant here.' }],
    [{ role: 'user', content: 'bicycle '.repeat(300).trim(), has_answer: true }, { role: 'assistant', content: 'ok' }, { role: 'user', content: 'red' }]
  ],
  answer_session_ids: ['bike_answer_3']
}

test('LongMemEval search：组按 episode 序号对回会话，空会话占号、多段只算一次、noans 会话照样对得上', (t) => {
  const corpus = buildCorpus(searchQuestion)
  assert.deepEqual(corpus.docs.map(doc => doc.id), ['empty_0', 'museum_noans_1', 'plain_2', 'bike_answer_3'])
  const dir = tmpDir('whale-longmemeval-search-map-')
  t.after(() => safeRemove(dir))
  const store = writeQuestionStore(searchQuestion, corpus.docs, dir, SEARCH_STORE_OPTIONS)
  const rows = fs.readFileSync(path.join(store.memoryDir, 'self-experience.jsonl'), 'utf8').trim().split('\n').map(JSON.parse)
  assert.deepEqual(rows.map(row => row.then.state.episode), ['s001', 's002', 's003', 's003'], '会话 0 不写库但占 s000')
  assert.equal(rows[0].then.state.at, '2024-01-02T10:00:00Z', 'search 的库开了 isoDates')
  const rank = question => searchRanking({ ...searchQuestion, question }, corpus.docs, store)
  assert.deepEqual(rank('museum'), [1], 's001 对回下标 1，不是组的先后，也不看改过名的 id')
  assert.deepEqual(rank('bicycle'), [3], '两条经历同一组，只占一个名次')
  assert.deepEqual(rank('bicycle museum'), [3, 1], '只含正分组，按分数排')
  assert.deepEqual(rank('zzzz'), [], '没有正分组就是空排名，不补零分会话')
})

test('LongMemEval search：库没开 episode、写库清单对不上都直接报错，不悄悄算错', (t) => {
  const corpus = buildCorpus(searchQuestion)
  const plainDir = tmpDir('whale-longmemeval-search-plain-')
  t.after(() => safeRemove(plainDir))
  const plain = writeQuestionStore(searchQuestion, corpus.docs, plainDir)
  assert.throws(() => searchRanking({ ...searchQuestion, question: 'museum' }, corpus.docs, plain), /会话序号/)
  const dir = tmpDir('whale-longmemeval-search-mismatch-')
  t.after(() => safeRemove(dir))
  const store = writeQuestionStore(searchQuestion, corpus.docs, dir, SEARCH_STORE_OPTIONS)
  const shifted = { ...store, idToDoc: new Map([...store.idToDoc].map(([id, doc]) => [id, doc === 1 ? 2 : doc])) }
  assert.throws(() => searchRanking({ ...searchQuestion, question: 'museum' }, corpus.docs, shifted), /不属于这篇会话/)
})

test('LongMemEval search：空库返回空排名，命令行如实记空返回', (t) => {
  const empty = {
    ...inventedQuestion('search-empty-store', [{ id: 'x_answer_1', text: 'bicycle', answer: true }]),
    haystack_sessions: [[{ role: 'assistant', content: 'bicycle', has_answer: true }]]
  }
  const corpus = buildCorpus(empty)
  const dir = tmpDir('whale-longmemeval-search-empty-')
  t.after(() => safeRemove(dir))
  const store = writeQuestionStore(empty, corpus.docs, dir, SEARCH_STORE_OPTIONS)
  assert.equal(store.experiences, 0)
  assert.deepEqual(searchRanking(empty, corpus.docs, store), [])
  const result = oneQuestionResult(t, 'search-empty', empty, 'search')
  assert.deepEqual(result.rankers.search.emptyReturn.nonAbstention, { n: 1, empty: 1, emptyRate: 1 })
  assert.equal(result.rankers.search.firstWrong.n, 0)
})

test('LongMemEval search 命令行：指标、空返回、首位错照现有口径；加 search 不改 literal 的结果', (t) => {
  const dir = tmpDir('whale-longmemeval-search-cli-')
  t.after(() => safeRemove(dir))
  const input = path.join(dir, 'invented.jsonl')
  writeJsonl(input, [...fixture, searchQuestion])
  const run = rankers => {
    const res = runEval(input, ['--rankers', rankers, '--json'])
    assert.equal(res.status, 0, res.stderr)
    const result = JSON.parse(res.stdout)
    for (const ranker of Object.keys(result.rankers)) delete result.rankers[ranker].recallMs
    return result
  }
  const both = run('literal,search')
  assert.deepEqual(both.rankers.literal, run('literal').rankers.literal, 'search 另建库，literal 用的库和结果不变')
  assert.match(both.config.searchRule, /isoDates、episode/)
  const m = both.rankers.search
  assert.equal(m.n, 3)
  assert.equal(m['recall_all@1'], 1, '三道能答题的正确会话都排第一')
  assert.equal(m['recall_any@50'], 1)
  assert.deepEqual(m.emptyReturn, {
    nonAbstention: { n: 4, empty: 1, emptyRate: 0.25 },
    abstention: { n: 1, empty: 0, emptyRate: 0 }
  }, '只有没有正确会话的那题空手；拒答题命中了 spaceship')
  assert.equal(m.firstWrong.n, 3)
  assert.equal(m.firstWrong.wrong, 0)
  assert.ok(!('searchRule' in run('bm25').config), '没选 search 时 config 不多字段')
})

test('LongMemEval 报告：结果里有 search 时各表都带上它，声明了却没有结果就报错', () => {
  const result = JSON.parse(fs.readFileSync(path.join(root, 'docs/reports/longmemeval-s-results.json'), 'utf8'))
  const oracle = JSON.parse(fs.readFileSync(path.join(root, 'docs/reports/longmemeval-oracle-results.json'), 'utf8'))
  const report = fs.readFileSync(path.join(root, 'docs/reports/longmemeval-zh.md'), 'utf8')
  // 仓库里的结果可能已经带 search；先去掉再用 literal 造一份，不依赖结果是怎么跑出来的
  result.config.rankers = [...result.config.rankers.filter(ranker => ranker !== 'search'), 'search']
  result.rankers.search = structuredClone(result.rankers.literal)
  result.rankers.search['recall_all@5'] = 0.987654321
  const rendered = renderLongmemevalReport(result, report, oracle)
  const block = name => rendered.slice(rendered.indexOf(`<!-- generated:${name} -->`), rendered.indexOf(`<!-- /generated:${name} -->`))
  assert.ok(block('main').includes(`| \`search\` | 0.9877 (n=${result.rankers.search.n}) |`))
  for (const name of ['by-type', 'empty', 'first-wrong', 'all-k', 'ranker-ms']) assert.match(block(name), /\| `search` \|/, `${name} 表带上 search`)
  assert.doesNotMatch(block('empty'), /\| `bm25` \|/, '没有空返回统计的排序不进空返回表')
  assert.equal(renderLongmemevalReport(result, rendered, oracle), rendered, '重复生成不漂移')
  const missing = structuredClone(result)
  delete missing.rankers.search
  assert.throws(() => renderLongmemevalReport(missing, report, oracle), /缺少 config\.rankers 声明的排序结果：search/)
})

test('LongMemEval 报告：S 集和 oracle 分别生成复现命令，空返回和首位错按各自统计列渲染', () => {
  const result = JSON.parse(fs.readFileSync(path.join(root, 'docs/reports/longmemeval-s-results.json'), 'utf8'))
  const oracle = JSON.parse(fs.readFileSync(path.join(root, 'docs/reports/longmemeval-oracle-results.json'), 'utf8'))
  const report = fs.readFileSync(path.join(root, 'docs/reports/longmemeval-zh.md'), 'utf8')
  result.config.rankers = ['search']
  result.rankers = { search: result.rankers.literal }
  oracle.config.rankers = ['hybrid', 'bm25']
  for (const missing of ['firstWrong', 'emptyReturn']) {
    const partial = structuredClone(result)
    delete partial.rankers.search[missing]
    const rendered = renderLongmemevalReport(partial, report, oracle)
    assert.deepEqual(rendered.match(/--rankers \S+/g), ['--rankers search', '--rankers hybrid,bm25'])
    assert.match(rendered, /S 集.*使用 `search`。/)
    assert.match(rendered, /oracle.*使用 `hybrid`、`bm25`。/)
    assert.doesNotMatch(rendered, /四种排序/)
    for (const [name, key] of [['empty', 'emptyReturn'], ['first-wrong', 'firstWrong']]) {
      const block = rendered.split(`<!-- generated:${name} -->`)[1].split(`<!-- /generated:${name} -->`)[0]
      assert.equal(block.includes('| `search` |'), key !== missing, `缺 ${missing} 时检查 ${name} 表`)
    }
    assert.equal(renderLongmemevalReport(partial, rendered, oracle), rendered)
  }
})

test('LongMemEval 报告：分组、抽样和截取范围跟随各自的结果', () => {
  const report = fs.readFileSync(path.join(root, 'docs/reports/longmemeval-zh.md'), 'utf8')
  const result = JSON.parse(fs.readFileSync(path.join(root, 'docs/reports/longmemeval-s-results.json'), 'utf8'))
  const oracle = JSON.parse(fs.readFileSync(path.join(root, 'docs/reports/longmemeval-oracle-results.json'), 'utf8'))
  Object.assign(result.config, { split: 'dev', sample: 12, seed: 'seed a' })
  result.questions.selected = 12
  oracle.config.limit = 5
  oracle.questions.selected = 5
  const rendered = renderLongmemevalReport(result, report, oracle)
  assert.match(rendered, /S 集的 `dev` 分组（抽样 12 题，实际选中 12 题）/)
  assert.match(rendered, /oracle（取前 5 题，实际选中 5 题）/)
  assert.match(rendered, /--split dev .*\r?\n +--sample 12 --seed 'seed a'/)
  assert.match(rendered, /--limit 5 /)
})
