import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const criteria = ['C1a', 'C1b', 'C1c', 'C2a', 'C2b', 'C2c', 'C3', 'C4', 'C5', 'C6', 'C7', 'C8', 'C9']
// 固定 TAP reporter：逐项和汇总都按同一种完整格式解析，不依赖 Node 版本的默认 reporter。
const command = ['--test', '--test-reporter=tap', '--test-concurrency=2', 'tests/contract-consistency.test.mjs']
const run = spawnSync(process.execPath, command, {
  cwd: root,
  encoding: 'utf8',
  env: { ...process.env, FORCE_COLOR: '0', NO_COLOR: '1' },
  maxBuffer: 32 * 1024 * 1024,
  windowsHide: true
})
if (run.error) throw run.error
const output = String(run.stdout || '')
const found = new Map(criteria.map(id => [id, { todo: [], passedTodo: [], failed: [], passed: 0, seen: 0 }]))
const todoFailures = []
const idPattern = 'C(?:1a|1b|1c|2a|2b|2c|3|4|5|6|7|8|9)'
const leafPattern = new RegExp(`^\\s*(not\\s+)?ok\\s+\\d+\\s+-\\s+(${idPattern})\\s+\\|\\s+(.+?)(?:\\s+#\\s*(.*))?$`)

function failureMessage(lines, start) {
  for (let i = start + 1; i < lines.length; i++) {
    if (leafPattern.test(lines[i]) || /^\s*\d+\.\.\d+\s*$/.test(lines[i])) break
    const match = /^\s+error:\s*(.*)$/.exec(lines[i])
    if (!match) continue
    if (!/^[|>][+-]?$/.test(match[1].trim())) return match[1]
    const block = []
    for (let j = i + 1; j < lines.length; j++) {
      if (/^\s{6,}\S/.test(lines[j])) block.push(lines[j].trim())
      else break
    }
    return block.join('\n')
  }
  return ''
}

function record(id, name, kind, reason = '', failure = '') {
  if (!found.has(id)) return false
  const item = found.get(id)
  const value = `${name}${reason ? `：${reason.replace(/^基线：/, '')}` : ''}`
  item.seen++
  if (kind === 'todo') {
    item.todo.push(value)
    todoFailures.push({ id, name, failure })
  } else if (kind === 'passedTodo') item.passedTodo.push(value)
  else if (kind === 'failed') item.failed.push(value)
  else item.passed++
  return true
}

const outputLines = output.split(/\r?\n/)
for (const [index, line] of outputLines.entries()) {
  // 只接受带判据前缀的叶子测试；describe 的汇总行不会进入这里。
  const m = leafPattern.exec(line)
  if (!m) continue
  const [, notOk, id, rawName, note = ''] = m
  const todo = /(?:^|\s)TODO(?:\s|$)/i.test(note)
  const reason = note.replace(/^TODO\s*/i, '')
  if (notOk && todo) record(id, rawName.trim(), 'todo', reason, failureMessage(outputLines, index))
  else if (!notOk && todo) record(id, rawName.trim(), 'passedTodo', reason)
  else if (notOk) record(id, rawName.trim(), 'failed')
  else record(id, rawName.trim(), 'passed')
}

function number(name) {
  // TAP 1..N 是计划数；真正的统计以 # tests / # pass 等汇总为准。
  const m = new RegExp(`^#\\s+${name}\\s+(\\d+(?:\\.\\d+)?)\\s*$`, 'm').exec(output)
  if (!m) throw new Error(`TAP 测试汇总缺少 ${name}；保留已有报告`)
  return Number(m[1])
}
function verifyComplete(summary) {
  const parsed = [...found.values()].reduce((n, x) => n + x.seen, 0)
  const failed = [...found.values()].reduce((n, x) => n + x.failed.length, 0)
  const todo = [...found.values()].reduce((n, x) => n + x.todo.length + x.passedTodo.length, 0)
  const passed = [...found.values()].reduce((n, x) => n + x.passed, 0)
  const missing = criteria.filter(id => found.get(id).seen === 0)
  const errors = []
  if (missing.length) errors.push(`缺少判据：${missing.join(', ')}`)
  if (parsed !== summary.tests) errors.push(`逐项 ${parsed} 与 tests ${summary.tests} 不一致`)
  if (failed !== summary.fail) errors.push(`普通失败 ${failed} 与 fail ${summary.fail} 不一致`)
  if (todo !== summary.todo) errors.push(`todo ${todo} 与汇总 ${summary.todo} 不一致`)
  if (passed !== summary.pass) errors.push(`普通通过 ${passed} 与 pass ${summary.pass} 不一致`)
  if (parsed !== passed + failed + todo) errors.push('逐项状态不能完整相加')
  if (errors.length) throw new Error(`基线解析不完整，未覆盖已有报告：${errors.join('；')}`)
  return { parsed, failed, todo, passed }
}
function verifyTodoAttribution() {
  // 设计方 12-18 补正：只认失败消息第一行（去掉 TAP 的引号）以「【契约】」开头，不认「哪里包含」。
  const firstLine = s => String(s || '').split('\n')[0].trim().replace(/^['"]/, '')
  const invalid = todoFailures.filter(row => !firstLine(row.failure).startsWith('【契约】'))
  if (invalid.length) {
    const list = invalid.map(row => `${row.id} | ${row.name}（读到的 error：${row.failure.slice(0, 100) || '空'}）`).join('；')
    throw new Error(`测试本身没走到：${invalid.length} 个 todo 的失败消息不带【契约】：${list}；不写报告`)
  }
}

let summary, counts
try {
  summary = {
    tests: number('tests'), pass: number('pass'), fail: number('fail'),
    todo: number('todo'), duration_ms: number('duration_ms')
  }
  counts = verifyComplete(summary)
  verifyTodoAttribution()
} catch (error) {
  process.stderr.write(String(error.message || error) + '\n')
  process.stderr.write(output.split(/\r?\n/).slice(-30).join('\n') + '\n')
  process.exitCode = 1
  throw error
}

function category(id, name) {
  if (id === 'C4' && /injection\.surface 把调用方 now/.test(name)) return '时间参数一致性'
  if (id === 'C2c' && /book\.renderBook/.test(name)) return '契约升级'
  if (/hybridRecall\.|graphExpand\.|unfinishedEvents\.latestRows|linkEvents\.linksRows|evidenceFromExperience\./.test(name)) return '纯函数的调用前提'
  if (id === 'C1a' || id === 'C1b' || id === 'C1c' || id === 'C9') return '新提的底线'
  if (id === 'C7') return '新提的底线'
  if (id === 'C5' && /节选|窗口|similar|addExperienceChecked|指路摘要/.test(name)) return '新提的底线'
  if (id === 'C2a' || id === 'C2b' || id === 'C2c' || id === 'C3') {
    if (/loadAll|readTimeline|iterate|page|currentView|unfinishedEvents\.readAll|unfinishedEvents\.latestByExp|linkEvents\.readAll|linkEvents\.linksByExp/.test(name)) return '新提的底线'
    return '实际展示路径泄漏'
  }
  if (id === 'C8' && /addExperience/.test(name)) return '新提的底线'
  return '实际展示路径泄漏'
}
function details(id, rows) {
  return rows.map(value => {
    const split = value.indexOf('：')
    const name = split < 0 ? value : value.slice(0, split)
    return `【${category(id, name)}】${value}`
  }).join('<br>')
}

const knownGaps = [
  '第 5 条：C1b 的 injection.surface 和预算渲染没有用「早先复核潮位」查询；这两个入口的较早后记通过结论未证明。',
  '第 6 条：C2 的间接命中与恢复判定仍可能只认 id 或其他字段；C2a、C2b、C2c 仍有假通过空间。',
  '第 7 条：C3 对安全空结果的要求及其他记录泄漏检查不完整；C3 可能假不通过、假通过，纯函数归因也可能落在上游。',
  '第 8 条：factKey.readAll 分类未统一，四个支持 until 的事件入口未登记；C2a、C2c 覆盖不完整。',
  '第 9 条：C6 前置要求与修复后的 C2 过滤可能冲突，1100 条正文没有独立真值；C6 的保存完整性结论仍有缺口。',
  '第 10 条：C8 双路召回未检查模型和嵌入输入，activeMemory 群聊分支替身不完整，抽屉未查正文；C8 过滤生效未完全证明。',
  '第 11 条：C4 未逐事件核对 audit.recall、readRecord 和 confirm 的追加次数与内容；审计副作用和幂等结论不完整。',
  '第 12 条：C7 事实卡第二步会被第一步失败遮住，部分写操作结果与事件目标断言过宽；C7 覆盖不完整。',
  '第 13 条：addExperienceChecked 的封存与坏行负例没有独立旧正文标记和健康正对照；similar 不泄漏结论未完全证明。',
  '第 15 条：未固定测试时区，冻结 Date.now 也可能影响锁等待超时；非当前时区稳定性和锁异常归因拿不准。',
  '第 16 条：第二条后记的想法与感受仍共用标记，唯一性检查有漏洞；部分 C1、C2 命中可能归因不准。',
  '第 17 条：C1 部分入口没有模型可见文字，modelText 还扫描模型名等非消息字段；部分通过项不适用，环境变量可能误伤。'
]
const lines = [
  '# 记忆库契约一致性基线', '',
  '这组检查针对同一份虚构记忆。展示和召回按严格口径检查；整库备份与纯计数不要求过滤封存。',
  '失败分为「新提的底线」「实际展示路径泄漏」「纯函数的调用前提」「时间参数一致性」「契约升级」。普通失败与已知 todo 分开列出。', '',
  '| 判据 | 结果 | 不通过的入口、类别与原因 |', '| --- | --- | --- |'
]
for (const id of criteria) {
  const result = found.get(id)
  const parts = []
  if (result.failed.length) parts.push(`普通失败：<br>${details(id, result.failed)}`)
  if (result.todo.length) parts.push(`已知 todo：<br>${details(id, result.todo)}`)
  if (result.passedTodo.length) parts.push(`已通过的 todo，应移除标记：<br>${details(id, result.passedTodo)}`)
  let status = '通过'
  if (result.failed.length && result.todo.length) status = '不通过（普通失败 + todo）'
  else if (result.failed.length) status = '不通过（普通失败）'
  else if (result.todo.length) status = '不通过（todo）'
  lines.push(`| ${id} | ${status} | ${parts.join('<br><br>') || '—'} |`)
}
lines.push(
  '', '## 指路摘要，不算违规', '',
  '被引用、被联想的经历在注入或预算渲染里只带一句指路摘要时，不按完整展示截断记违规。摘要必须是原文开头切片，截断时以「…」结尾，省略号之前的正文不超过 24 字。完整正文也允许；其他片段形态仍算违规。当前实现若因 24 字再加省略号而达到 25 字，会在 C5 单列 todo。',
  '', '## 测试自身的已知缺口', '',
  ...knownGaps.map(row => `- ${row}`),
  '', '## 本次测试汇总', '',
  `测试 ${summary.tests} 项；通过 ${summary.pass} 项；普通失败 ${summary.fail} 项；todo ${summary.todo} 项。`,
  `逐项解析 ${counts.parsed} 项，与 TAP 汇总一致；耗时 ${summary.duration_ms} ms。`, '',
  '每个 todo 都有同名「前置」普通测试。工具逐条读取真实 TAP error；失败消息不带「【契约】」时判定测试本身没走到，非零退出且不写报告。', '',
  '命令：`node --test --test-reporter=tap --test-concurrency=2 tests/contract-consistency.test.mjs`。', ''
)
const report = path.join(root, 'reports', 'contract-baseline.md')
fs.mkdirSync(path.dirname(report), { recursive: true })
fs.writeFileSync(report, lines.join('\n'), 'utf8')
process.stdout.write(`已写入 reports/contract-baseline.md\n测试 ${summary.tests}；通过 ${summary.pass}；普通失败 ${summary.fail}；todo ${summary.todo}；耗时 ${summary.duration_ms} ms。\n`)
if (run.status !== 0 || summary.fail !== 0 || [...found.values()].some(x => x.passedTodo.length)) process.exitCode = 1
