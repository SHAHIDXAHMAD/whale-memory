// 评测工具的 search 排序（tools/lib/eval-search.mjs）。取行、筛行、投影照抄自 packages/core/lib/memory-search.js，
// 这里拿 searchMemory 的实际交付对照：maxChars 不限、limit 20 时它交出前 20 组的全部经历，组、经历、分数、名次都得一样。
// 数据全是虚构的，只写进系统临时目录。
import test from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { searchMemory } from '../packages/core/lib/memory-search.js'
import { episodeDocOf, searchDocRanking, searchRank, singleRowDocOf } from '../tools/lib/eval-search.mjs'
import { iso, rec, tmp, writeStore } from './_memory-search-helpers.mjs'

const ep = (id, text, episode, min, extra = {}) => rec(id, text, { min, then: { state: { at: iso(min), episode } }, ...extra })
const own = (id, text, min) => rec(id, text, { min, then: { state: { at: iso(min) } } })

const hashes = (dir) => Object.fromEntries(fs.readdirSync(dir).sort().map((name) =>
  [name, crypto.createHash('sha256').update(fs.readFileSync(path.join(dir, name))).digest('hex')]))

test('评测 search 排序跟 searchMemory 交付的组、经历、分数、名次一致；进不了 searchMemory 的行这里也不进', (t) => {
  const dir = writeStore(tmp(t, 'whale-eval-search-'), { exp: [
    ep('a1', '灯塔 鲸歌 一', 'ep-a', 0),
    ep('a2', '鲸歌 二', 'ep-a', 1),
    ep('b1', '灯塔 三', 'ep-b', 2),
    own('c1', '鲸歌 鲸歌 四', 3),
    ep('d1', '灯塔 五', 'ep-d', 4, { later: [{ at: iso(5), thought: '鲸歌 后来想的' }, { at: iso(6), thought: '（想象）鲸歌' }] }),
    ep('e1', '鲸歌 换了会话', 'ep-a', 7, { chatKey: 'local:x' }),
    rec('k', '鲸歌 灯塔 会话键不是字符串', { min: 8, chatKey: 0 }),
    rec('h', '鲸歌 灯塔 带旧别名', { min: 9, formerId: 'hOld' }),
    rec('i', '（想象）鲸歌 灯塔', { min: 10 }),
    { id: 'old1', at: iso(-50), text: '鲸歌 灯塔 旧格式', thought: '鲸歌' }
  ] })
  const before = hashes(dir)
  let compared = 0
  for (const query of ['鲸歌', '灯塔', '灯塔 鲸歌', 'zzzz']) {
    const { rows, rank } = searchRank(dir, query)
    const mine = rank.ranking.slice(0, 20).map((index) => {
      const group = rank.groups[index]
      return { score: group.score, episode: group.episode, ids: group.rowIndexes.map((i) => rows[i].id) }
    })
    const theirs = searchMemory(dir, query, { allows: () => true, limit: 20, maxChars: null })
    const delivered = [...theirs.items].sort((a, b) => a.rank - b.rank)
      .map((item) => ({ score: item.score, episode: item.episode, ids: item.records.map((record) => record.id) }))
    assert.deepEqual(mine, delivered, `查「${query}」`)
    for (const id of ['k', 'h', 'i', 'old1']) assert.ok(!rows.some((row) => row.id === id), `${id} 不该进评测的行`)
    compared += mine.length
  }
  assert.ok(compared >= 8, '阳性对照：确实比到了多组')
  const { rank } = searchRank(dir, '鲸歌')
  assert.deepEqual(rank.ranking.map((index) => rank.groups[index].episode).sort(), ['ep-a', 'ep-a', 'ep-d', null].sort(),
    '同名 episode、不同会话键分成两组；没有 episode 的自成一组')
  assert.deepEqual(hashes(dir), before, '只读：库文件一字不改')
})

test('评测 search 映射：同一篇只记第一次；对不上会话序号或写库清单就报错', (t) => {
  const dir = writeStore(tmp(t, 'whale-eval-search-map-'), { exp: [own('x1', '鲸歌 鲸歌', 0), own('x2', '鲸歌', 1), own('x3', '灯塔', 2)] })
  const idToDoc = new Map([['x1', 0], ['x2', 0], ['x3', 1]])
  const { rank } = searchRank(dir, '鲸歌 灯塔')
  assert.equal(rank.ranking.length, 3, '三组都是正分')
  // 灯塔只在一组里出现，IDF 高，排第一；x1、x2 两组都落在第 0 篇
  assert.deepEqual(searchDocRanking(dir, '鲸歌 灯塔', singleRowDocOf(idToDoc)), [1, 0], '两组落在同一篇只占一个名次')
  assert.deepEqual(searchDocRanking(dir, 'zzzz', singleRowDocOf(idToDoc)), [])
  assert.deepEqual(searchDocRanking(path.join(dir, 'missing'), '鲸歌', singleRowDocOf(idToDoc)), [], '目录不存在也是空排名')

  const single = singleRowDocOf(new Map([['a', 0]]))
  assert.equal(single({ episode: null, rowIndexes: [0] }, [{ id: 'a' }]), 0)
  assert.throws(() => single({ episode: 'ep', rowIndexes: [0] }, [{ id: 'a' }]), /只有一条经历、没有 episode/)
  assert.throws(() => single({ episode: null, rowIndexes: [0, 1] }, [{ id: 'a' }, { id: 'a' }]), /只有一条经历/)
  assert.throws(() => single({ episode: null, rowIndexes: [0] }, [{ id: 'x' }]), /未知经历 id/)

  const byEpisode = episodeDocOf(new Map([['s001', 1]]), new Map([['a', 1], ['b', 2]]))
  assert.equal(byEpisode({ episode: 's001', rowIndexes: [0] }, [{ id: 'a' }]), 1)
  assert.throws(() => byEpisode({ episode: 's002', rowIndexes: [0] }, [{ id: 'a' }]), /会话序号/)
  assert.throws(() => byEpisode({ episode: null, rowIndexes: [0] }, [{ id: 'a' }]), /会话序号/)
  assert.throws(() => byEpisode({ episode: 's001', rowIndexes: [0, 1] }, [{ id: 'a' }, { id: 'b' }]), /不属于这篇会话/)
})
