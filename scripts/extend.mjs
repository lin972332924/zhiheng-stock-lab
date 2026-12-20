// Offline only. Usage: node scripts/extend.mjs [directory containing the private inputs]
// Public output contains aggregates and dated exceptional events, never a price series.
import assert from 'node:assert/strict'
import { readFile, writeFile, rename } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { enrich } from '../public/engine.mjs'
import { mergeSnapshot } from '../public/merge.mjs'

const inputs = process.argv[2] ?? fileURLToPath(new URL('../../lens_work/', import.meta.url))
const read = async file => JSON.parse((await readFile(file, 'utf8')).replace(/^\uFEFF/, ''))
const base = await read(new URL('../public/snapshot.json', import.meta.url))
const [prices, prior, quality, finance2, quality2, prices2, prior2] =
  await Promise.all(['prices', 'prior', 'quality', 'finance2', 'quality2', 'prices2', 'prior2']
    .map(name => read(join(inputs, name + '.json'))))
const priorDates = prior.dates
assert.deepEqual(prices.dates, base.dates)
assert.deepEqual(prices2.dates, base.dates)
assert.deepEqual(prior2.dates, priorDates)
assert.equal(priorDates.at(-1), base.dates[0])

function keyed(rows, reference) {
  const byCode = new Map(rows.map(row => [row.code, row]))
  assert.equal(byCode.size, 24, '输入应有 24 只证券')
  assert.equal(rows.length, 24, '重复证券代码')
  for (const { code } of reference) assert(byCode.has(code), '缺少证券 ' + code)
  return byCode
}

function aggregate(quote, dates) {
  const { code, closes } = quote
  if (quote.dates) assert.deepEqual(quote.dates, dates, code + ' 逐行日期错位')
  assert(Array.isArray(closes) && closes.length === 21 &&
    closes.every(n => Number.isFinite(n) && n > 0), code + ' 需要 21 个连续的正收盘价')
  const { price, vol, drawdown } = enrich({ closes })
  let sum = 0, squares = 0, peak = 0, best = 0, low = 0, max = 0
  for (let i = 1; i < closes.length; i++) {
    const r = closes[i] / closes[i - 1] - 1
    sum += r
    squares += r * r
    if (closes[i] > closes[peak]) peak = i
    const drop = 1 - closes[i] / closes[peak]
    if (drop > max) { best = peak; low = i; max = drop }
  }
  return { price, vol, drawdown, stats: {
    n: closes.length - 1, sum, squares, peak: closes[best], trough: closes[low],
    peakDate: dates[best], troughDate: dates[low]
  } }
}

function dividend({ date, cash, url }) { return { date, cash, url } }

function buildStock(f, quote) {
  const { code, name, industry, profit, revenue, eps, roe, raw, reportDate, source, url, extraUrl, note } = f
  const { profit2025, profit2024, revenue2025, revenue2024, unit } = raw
  const { source: priceSource, url: priceUrl, verifyUrl } = quote
  return { code, name, industry, profit, revenue, eps, roe,
    raw: { profit2025, profit2024, revenue2025, revenue2024, unit }, reportDate, source, url,
    extraUrl, note, priceSource, priceUrl, verifyUrl,
    ...(quote.dividend ? { dividend: dividend(quote.dividend) } : {}),
    ...aggregate(quote, base.dates) }
}

// The private source supplies threshold hits, not all volume observations.
// Check each reported change independently against the aligned unadjusted closes.
function events(list, quote, dates) {
  if (list === null) return []
  assert(Array.isArray(list), quote.code + ' 事件明细应为数组或显式 null')
  return list.map(({ date, volume, mean5, change }) => {
    const i = dates.indexOf(date)
    assert(i > 0, quote.code + ' 事件日期不在对应窗口')
    const actual = (quote.closes[i] / quote.closes[i - 1] - 1) * 100
    assert(Math.abs(change - actual) < 1e-8, quote.code + ' 事件涨跌幅与收盘价不符')
    return { date, volume, mean5, change }
  })
}

function joinPeriod(reports, quotes, signals, flows, existing) {
  const current = keyed(quotes.rows, reports)
  const previous = keyed(signals.rows, reports)
  const accounts = keyed(flows, reports)
  return reports.map(f => {
    const { code } = f, q = current.get(code), p = previous.get(code)
    const row = existing ? f : buildStock(f, q)
    if (existing) {
      const check = aggregate(q, base.dates)
      for (const key of Object.keys(check)) assert.deepEqual(check[key], row[key], code + ' 与基础快照不符')
      assert.equal(q.url, row.priceUrl)
      assert.deepEqual(q.dividend, row.dividend)
    }
    const signal = aggregate(p, priorDates)
    assert.equal(signal.price, q.closes[0], code + ' 两期共用收盘价不符')
    const history = [...p.closes.slice(0, -1), ...q.closes]
    const rankCount = history.filter(n => n <= row.price).length
    const volumeEvents = events(p.volumeEvents, q, base.dates)
    const priorVolumeEvents = events(p.priorVolumeEvents, p, priorDates)
    const { open23, priceUrl, priorRankCount, priorRankUrls, priorDividend } = p
    const { cf25, cf24, profit23, unit, qualityUrl, note } = accounts.get(code)
    const detail = {
      code, quality: { code, cf25, cf24, profit23, unit, qualityUrl, note },
      prior: {
        ...signal, open23, priceUrl, rankCount,
        events: p.volumeEvents === null ? null : volumeEvents.length, volumeEvents,
        priorRankCount, priorRankUrls,
        priorEvents: p.priorVolumeEvents === null ? null : priorVolumeEvents.length, priorVolumeEvents,
        ...(priorDividend ? { priorDividend: dividend(priorDividend) } : {})
      }
    }
    return { row, detail }
  })
}

const first = joinPeriod(base.rows, prices, prior, quality, true)
const second = joinPeriod(finance2, prices2, prior2, quality2, false)
const output = { priorDates, extra: second.map(x => x.row), details: [...first, ...second].map(x => x.detail) }
const serialized = JSON.stringify(output, null, 2) + '\n'
assert(!serialized.includes('"closes"'))
const merged = mergeSnapshot(base, JSON.parse(serialized))
const dest = new URL('../public/extension.json', import.meta.url)
const temp = new URL('../public/extension.json.tmp', import.meta.url)
await writeFile(temp, serialized, 'utf8')
await rename(temp, dest)
console.log('已生成 ' + merged.rows.length + ' 只证券的双期汇总，截止 ' + merged.asOf)
