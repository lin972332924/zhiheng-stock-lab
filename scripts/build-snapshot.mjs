// Offline build of this particular historical sample. Keep the two inputs
// outside public/ and the repository. Publish only the allowlisted fields.
import assert from 'node:assert/strict'
import { readFile, rename, writeFile } from 'node:fs/promises'
import { enrich, validateSnapshot } from '../public/engine.mjs'

const asOf = '2026-12-18'
const period = '2025'
const dates = [
  '2026-11-20', '2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26',
  '2026-11-27', '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03',
  '2026-12-04', '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10',
  '2026-12-11', '2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18'
]
const universe = [
  '600519', '000858', '000333', '000651', '600036', '601398', '601318', '600900',
  '601088', '600030', '600276', '601899', '600887', '002594', '300750', '600309',
  '000001', '601857', '601166', '600019', '600028', '600690', '002415', '000725'
]
const input = async path => JSON.parse((await readFile(path, 'utf8')).replace(/^\uFEFF/, ''))

function byCode(rows, kind) {
  assert.ok(Array.isArray(rows) && rows.length === universe.length, kind + '样本数量与清单不符')
  const index = new Map(rows.map(row => [row.code, row]))
  assert.ok(universe.every(code => index.has(code)), kind + '样本代码重复或缺失')
  return index
}

function join(report, quote) {
  const { code, name, industry, profit, revenue, eps, roe, raw, reportDate, source, url, extraUrl, note } = report
  const { closes, source: priceSource, url: priceUrl, verifyUrl, dividend } = quote
  assert.ok(quote.dates === undefined || JSON.stringify(quote.dates) === JSON.stringify(dates), code + ' 行情日期错位')
  assert.ok(Array.isArray(closes), code + ' 需提供原始收盘价序列')
  assert.ok(!note || typeof note === 'string', code + ' 备注须为文字')
  assert.ok(['元', '千元', '百万元'].includes(raw?.unit), code + ' 原始财报单位缺失')
  const { profit2025, profit2024, revenue2025, revenue2024, unit } = raw
  for (const n of [profit2025, profit2024, revenue2025, revenue2024])
    assert.ok(Number.isFinite(n), code + ' 缺少年报原始金额')
  const row = {
    code, name, industry, profit, revenue, eps, roe,
    raw: { profit2025, profit2024, revenue2025, revenue2024, unit },
    reportDate, source, url, extraUrl, note, priceSource, priceUrl, verifyUrl, closes
  }
  if (dividend) {
    const { date, cash, url } = dividend
    assert.ok(dates.includes(date) && Number.isFinite(cash) && cash > 0 && typeof url === 'string',
      code + ' 分红事件缺少有效的日期、每股金额或公告')
    row.dividend = { date, cash, url }
  }
  return row
}

// A separate pass computes sufficient statistics directly from decimal closes.
// Peak must be reached before the trough. Equal maxima keep the earliest pair.
function summarize(row) {
  const { closes, ...fields } = row
  const { price, vol, drawdown } = enrich(row)
  const summary = { ...fields, price, vol, drawdown }
  if (closes.includes(null)) return summary
  let sum = 0, squares = 0
  let peakIndex = 0, bestPeak = 0, troughIndex = 0, maxDrop = 0
  for (let i = 1; i < closes.length; i++) {
    const r = closes[i] / closes[i - 1] - 1
    sum += r
    squares += r * r
    if (closes[i] > closes[peakIndex]) peakIndex = i
    const drop = 1 - closes[i] / closes[peakIndex]
    if (drop > maxDrop) {
      bestPeak = peakIndex
      troughIndex = i
      maxDrop = drop
    }
  }
  summary.stats = {
    n: closes.length - 1, sum, squares,
    peak: closes[bestPeak], trough: closes[troughIndex],
    peakDate: dates[bestPeak], troughDate: dates[troughIndex]
  }
  return summary
}

const [financialFile, pricesFile] = process.argv.slice(2)
assert.ok(financialFile && pricesFile, '用法 node scripts/build-snapshot.mjs <finance.json> <prices.json>')
const finance = byCode(await input(financialFile), '年报')
const prices = await input(pricesFile)
assert.deepEqual(prices.dates, dates, '价格日期必须与本期快照的 21 个交易日完全一致')
const quotes = byCode(prices.rows, '行情')
const rows = universe.map(code => join(finance.get(code), quotes.get(code)))
assert.deepEqual(validateSnapshot({ asOf, period, dates, rows }), [], '原始输入校验失败')
const publication = JSON.stringify({ asOf, period, dates, rows: rows.map(summarize) }, null, 2) + '\n'
const snapshot = JSON.parse(publication)
assert.deepEqual(validateSnapshot(snapshot), [], '汇总统计与原始计算不一致')
assert.ok(!publication.includes('"closes"'), '禁止公开完整序列')
for (const [i, row] of snapshot.rows.entries()) {
  const original = enrich(rows[i]), replay = enrich(row)
  for (const field of ['price', 'pe', 'vol', 'drawdown'])
    assert.equal(replay[field], original[field], row.code + ' 重放结果不一致')
}
const dest = new URL('../public/snapshot.json', import.meta.url)
const tmp = new URL('../public/snapshot.json.tmp', import.meta.url)
await writeFile(tmp, publication, 'utf8')
await rename(tmp, dest)
console.log(`已校验并生成 ${period} 年报、${asOf} 行情快照，${rows.length} 只证券，${dates.length} 个交易日。`)
