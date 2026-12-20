import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { mergeSnapshot } from '../public/merge.mjs'
import { enrichUniverse } from '../public/research.mjs'

const read = name => JSON.parse(readFileSync(new URL('../public/' + name, import.meta.url), 'utf8'))
const base = read('snapshot.json')
const ext = read('extension.json')
const find = (rows, code) => rows.find(r => r.code === code)

test('按证券代码合并，明细顺序无关，不更改原快照或公开完整序列', () => {
  const data = mergeSnapshot(base, { ...ext, details: [...ext.details].reverse() })
  assert.equal(data.rows.length, 48)
  assert.equal(new Set(data.rows.map(r => r.code)).size, 48)
  assert.equal(data.dates[0], data.priorDates.at(-1))
  assert.equal(base.rows.length, 24)
  assert.equal(base.rows[0].prior, undefined)
  assert.equal(JSON.stringify(data).includes('"closes"'), false)
  const m = find(data.rows, '600519')
  assert.equal(m.quality.cf25, 61522204989.35)
  assert.equal(m.prior.price, 1485.75)
  assert.equal(m.prior.open23, 1475.35)
  assert.equal(m.prior.rankCount, 35)
  assert.equal(m.prior.priorRankCount, 41)
  assert.equal(find(data.rows, '601398').prior.priorDividend.date, '2026-10-21')
  assert.equal(find(data.rows, '600801').dividend.cash, 0.5)
})

test('双期指标独立，亏损估值和金融业现金覆盖率不适用', () => {
  const data = mergeSnapshot(base, ext)
  const now = enrichUniverse(data), then = enrichUniverse(data, true)
  assert.equal(find(now, '601238').pe, null)
  assert.equal(find(now, '601398').cash, null)
  assert.equal(find(now, '601633').quality.unit, '万元')
  assert.equal(find(now, '600519').hist, 100 * 35 / 41)
  assert.equal(find(then, '600519').hist, 100)
  assert.equal(find(now, '000858').events, 0)
  assert.equal(find(then, '000858').events, 1)
})

test('显式缺失不补零，也不回填现期或前期数据', () => {
  const ext2 = structuredClone(ext)
  const { quality, prior } = find(ext2.details, '600519')
  Object.assign(quality, { cf25: null, note: '测试缺失' })
  Object.assign(prior, { events: null, priorRankCount: null, priorRankUrls: [] })
  const data = mergeSnapshot(base, ext2)
  const m = find(enrichUniverse(data), '600519')
  assert.equal(m.events, null)
  assert.equal(m.cash, null)
  assert.equal(find(enrichUniverse(data, true), '600519').hist, null)
  assert.notEqual(m.hist, null)
})

const damage = [
  ['旧版缺少新增股票', e => e.extra.pop()],
  ['重复证券', e => { e.details[0] = e.details[1] }],
  ['财报错配', e => { e.details[0].quality = e.details[1].quality }],
  ['年报单位混用', e => { e.details[0].quality.unit = '千元' }],
  ['缺失但无说明', e => { e.details[0].quality.cf25 = null }],
  ['不可用公告链接', e => { e.extra[0].url = 'javascript:bad' }],
  ['历史行情代码错位', e => { e.details[0].prior.priceUrl = e.details[1].prior.priceUrl }],
  ['历史排名缺少依据', e => { e.details[0].prior.priorRankUrls = [] }],
  ['假期除息日期', e => { find(e.details, '601398').prior.priorDividend.date = '2026-10-01' }],
  ['混入非交易日', e => { e.priorDates[1] = '2026-10-25' }],
  ['财报晚于信号日', e => { e.extra[0].reportDate = '2026-11-30' }],
  ['现期波动与统计量冲突', e => { e.extra[0].stats.sum += 10 }],
  ['前期峰谷日期错位', e => { e.details[0].prior.stats.peakDate = '2026-12-03' }],
  ['前期回撤数值不符', e => { e.details[0].prior.drawdown += 1 }],
  ['次日开盘价缺失', e => { e.details[0].prior.open23 = null }],
  ['排名越界', e => { e.details[0].prior.rankCount = 42 }],
  ['放量下跌计数不符', e => { e.details[0].prior.events = 1 }],
  ['放量未达阈值', e => { find(e.details, '000333').prior.volumeEvents[0].volume = 1 }],
  ['前期事件跨窗', e => { find(e.details, '000858').prior.priorVolumeEvents[0].date = '2026-12-01' }],
  ['前期事件涨跌幅不符', e => { find(e.details, '000858').prior.priorVolumeEvents[0].change = -1 }],
  ['重复的事件日期', e => {
    const list = find(e.details, '601899').prior.priorVolumeEvents
    list[1].date = list[0].date
  }]
]
for (const [name, change] of damage) {
  test('拒绝合并 · ' + name, () => {
    const invalid = structuredClone(ext)
    change(invalid)
    assert.throws(() => mergeSnapshot(base, invalid), /快照合并失败/)
  })
}
