import test from 'node:test'
import assert from 'node:assert/strict'
import { enrichUniverse, replay } from '../public/research.mjs'
import { evaluate } from '../public/engine.mjs'

// Artificial data. Dates and gaps mirror the two observation windows.
const tradingDays = start => {
  const result = [], d = new Date(start + 'T00:00:00Z')
  while (result.length < 21) {
    if (d.getUTCDay() % 6 !== 0) result.push(d.toISOString().slice(0, 10))
    d.setUTCDate(d.getUTCDate() + 1)
  }
  return result
}
const rule = (field, op, value, basis = '用户输入') => ({ field, op, value, basis })
const near = (x, y) => assert.ok(Math.abs(x - y) < 1e-9, x + ' ≠ ' + y)
function sample() {
  const dates = tradingDays('2026-11-20'), priorDates = tradingDays('2026-10-23')
  const rows = [10, 20, 30, 40].map((price, i) => ({
    code: '00000' + (i + 1), name: '样本' + (i + 1), industry: '家电', reportDate: '2026-04-01',
    raw: { profit2025: 126.5, profit2024: 110, unit: '千元' },
    quality: { cf25: 151800, cf24: 110000, profit23: 100000, unit: '元', qualityUrl: 'https://example.org/report' },
    profit: 15, revenue: 3, eps: 1, roe: 13, priceUrl: 'https://example.org/end',
    price: [14, 22, 31, 48][i], vol: 5, drawdown: 12,
    prior: {
      price, vol: 10 * i, drawdown: 3, open23: [12, 25, 36, 40][i], priceUrl: 'https://example.org/start',
      events: 1, volumeEvents: [{ date: dates[1], change: -2, mean5: 1000, volume: 1500 }],
      priorEvents: 0, priorVolumeEvents: [], rankCount: 41, priorRankCount: 4
    }
  }))
  return { rows, period: '2025', asOf: dates.at(-1), dates, priorDates }
}

test('growth compares both years, and coverage and its change respect monetary units', () => {
  const source = sample(), copy = structuredClone(source)
  const [row] = enrichUniverse(source)
  near(row.growth2, 10)
  near(row.cash, 120)
  near(row.cash24, 100)
  near(row.cashDelta, 20)
  assert.deepEqual(source, copy)
  source.rows[0].profit = -12
  source.rows[0].quality.cf24 = -55000
  const [decline] = enrichUniverse(source)
  near(decline.growth2, -12)
  near(decline.cashDelta, 170)
})

test('financial companies, nonpositive bases and incompatible units are unavailable, never zero', () => {
  const source = sample()
  ;['银行', '保险', '证券'].forEach((industry, i) => { source.rows[i].industry = industry })
  source.rows[3].raw.profit2025 = 0
  for (const row of enrichUniverse(source)) {
    assert.equal(row.cash, null)
    assert.equal(row.cashDelta, null)
    assert.ok(row.missingNotes.cash)
  }
  source.rows[0].quality.profit23 = 0
  source.rows[3].quality.unit = '未知'
  const changed = enrichUniverse(source)
  assert.equal(changed[0].growth2, null)
  assert.equal(changed[3].growth2, null)
  source.rows[3].quality = undefined
  assert.equal(enrichUniverse(source)[3].cash, null)
})

test('industry reference includes self, excludes negative PE and requires three observations', () => {
  const source = sample()
  source.rows[3].eps = -1
  const rows = enrichUniverse(source, true)
  assert.equal(rows[0].peerN, 3)
  assert.equal(rows[1].peerMedian, 20)
  assert.deepEqual(rows.map(r => r.peer), [-50, 0, 50, null])
  source.rows[2].industry = '其他'
  const [thin] = enrichUniverse(source, true)
  assert.equal(thin.peer, null)
  assert.match(thin.missingNotes.peer, /至少需要 3/)
})

test('41-day rank and 20-day volume events use the correct window and inclusive boundaries', () => {
  const source = sample()
  const [now] = enrichUniverse(source), [then] = enrichUniverse(source, true)
  assert.equal(now.hist, 100)
  near(then.hist, 400 / 41)
  assert.equal(now.events, 1)
  assert.equal(then.events, 0)
  const p = source.rows[0].prior
  p.rankCount = 42
  p.volumeEvents[0].volume = 1499
  assert.equal(enrichUniverse(source)[0].hist, null)
  assert.equal(enrichUniverse(source)[0].events, null)
  p.volumeEvents[0].volume = 1500
  p.volumeEvents[0].change = -1.999
  assert.equal(enrichUniverse(source)[0].events, null)
  p.volumeEvents[0].change = -2
  p.volumeEvents[0].date = source.priorDates[1]
  assert.equal(enrichUniverse(source)[0].events, null)
})

test('percentile replay recalibrates the selected pool, fixes manual thresholds, and ignores later signals', () => {
  const source = sample(), rules = [rule('pe', '<=', 999, 'P50'), rule('vol', '<=', 11, '手动调整')]
  const result = replay(source, rules)
  assert.deepEqual(result.rules.map(r => r.value), [25, 11])
  assert.equal(rules[0].value, 999)
  assert.deepEqual(result.trades.map(r => r.code), ['000001', '000002'])
  assert.deepEqual([result.signalDate, result.entryDate, result.exitDate], ['2026-11-20', '2026-11-23', '2026-12-18'])
  assert.equal(result.trades[0].signalPrice, 10)
  assert.equal(result.trades[0].entry, 12)
  assert.equal(result.trades[0].exit, 14)
  source.rows[0].price = 99
  source.rows[0].vol = 43
  source.rows[0].closes = Array(21).fill(99)
  const second = replay(source, rules)
  assert.deepEqual(second.rules, result.rules)
  assert.deepEqual(second.trades.map(r => r.code), result.trades.map(r => r.code))
  assert.notEqual(second.net, result.net)
  const filtered = replay(source, rules, new Set(['000001', '000002']))
  assert.equal(filtered.rules[0].value, 15)
  assert.equal(filtered.trades.length, 1)
})

test('peer replay recomputes the signal-day industry median before user filtering', () => {
  const source = sample()
  const result = replay(source, [rule('peer', '<', 0)], ['000002', '000003'])
  assert.equal(result.results[0].peerN, 4)
  assert.equal(result.results[0].peerMedian, 25)
  assert.deepEqual(result.trades.map(r => r.code), ['000002'])
  source.rows[3].prior.price = null
  assert.throws(() => replay(source, [rule('peer', '<', 0)], ['000001']), /样本4/)
})

test('costs are applied on both legs, with identical conventions for the equal-weight benchmark', () => {
  const source = sample()
  const rules = [rule('price', '<=', 20)]
  const result = replay(source, rules)
  const ratios = [14 / 12, 22 / 25, 31 / 36, 48 / 40]
  const mean = ratios => ratios.reduce((a, b) => a + b) / ratios.length
  const net = values => (mean(values) * 999 / 1001 - 1) * 100
  near(result.gross, (mean(ratios.slice(0, 2)) - 1) * 100)
  near(result.net, net(ratios.slice(0, 2)))
  near(result.benchmarkGross, (mean(ratios) - 1) * 100)
  near(result.benchmarkNet, net(ratios))
  near(result.excess, result.net - result.benchmarkNet)
  assert.ok(result.trades.every(t => t.cost > 0 && t.cost === t.gross - t.net))
  const noFees = replay(source, rules, null, 0)
  near(noFees.net, noFees.gross)
  near(noFees.benchmarkNet, noFees.benchmarkGross)
  source.rows[0].dividend = { cash: 10 }
  near(replay(source, rules).net, result.net)
  assert.match(result.warnings.join(), /现金红利/)
  assert.match(result.warnings.join(), /后验/)
})

test('no future rank or volume shortcuts when historical observations are incomplete', () => {
  const source = sample()
  const filters = [rule('hist', '<=', 50), rule('events', '=', 0)]
  assert.equal(replay(source, filters).trades.length, 4)
  source.rows[0].prior.priorRankCount = null
  source.rows[1].prior.priorVolumeEvents = null
  assert.throws(() => replay(source, filters), /样本1.*样本2/)
  const results = evaluate(enrichUniverse(source, true), filters)
  assert.equal(results[0].status, 'unknown')
  assert.equal(results[1].status, 'unknown')
})

test('future contamination test: in a three-stock peer group reverse all later prices, ranks and volume events', () => {
  const source = sample()
  source.rows.pop()
  const controls = [rule('peer', '<=', 0), rule('hist', '<=', 100, 'P75'), rule('events', '=', 0)]
  for (const [i, row] of source.rows.entries()) {
    row.prior.priorRankCount = 4 * (i + 1)
    row.prior.priorEvents = i === 1 ? 1 : 0
    row.prior.priorVolumeEvents = i === 1
      ? [{ date: source.priorDates[8], change: -3, volume: 1800, mean5: 1000 }] : []
  }
  const signal = run => ({
    thresholds: run.rules.map(r => r.value),
    decisions: run.results.map(r => [r.code, r.status, r.peerMedian, r.peer, r.hist, r.events]),
    selected: run.trades.map(t => t.code)
  })
  const before = replay(source, controls)
  assert.deepEqual(signal(before).thresholds, [0, 24.39, 0])
  assert.deepEqual(signal(before).selected, ['000001'])
  assert.deepEqual(before.results.map(r => r.peer), [-50, 0, 50])
  const contaminated = structuredClone(source)
  for (const [i, r] of contaminated.rows.entries()) {
    r.price = [49, 25, 15][i]
    r.vol = 500 - 100 * i
    r.drawdown = 90 - 10 * i
    r.prior.open23 = [20, 16, 25][i]
    r.prior.rankCount = [41, 3, 1][i]
    r.prior.events = i === 0 ? 1 : 0
    r.prior.volumeEvents = i === 0
      ? [{ date: source.dates[10], change: -8, volume: 2100, mean5: 1000 }] : []
    // Even stale derived fields accidentally injected by a client must be overwritten.
    Object.assign(r, { peer: 555, peerMedian: 556, hist: 100, events: 19 })
  }
  // Positive control: using the contaminated data at the later date really
  // would change the selected stocks, so identical prior decisions are informative.
  const now = evaluate(enrichUniverse(contaminated), before.rules)
  assert.deepEqual(now.filter(r => r.status === 'in').map(r => r.code), ['000002', '000003'])
  const after = replay(contaminated, controls)
  assert.deepEqual(signal(after), signal(before))
  assert.notEqual(after.net, before.net)
  contaminated.rows.pop()
  assert.throws(() => replay(contaminated, controls), /同行估值/)
})

test('fractional event-count percentiles preserve open and closed integer cuts in replay', () => {
  const source = sample()
  for (const row of source.rows.slice(2)) {
    row.prior.priorEvents = 1
    row.prior.priorVolumeEvents = [{ date: source.priorDates[5], change: -3, volume: 2222, mean5: 1000 }]
  }
  for (const [op, cutoff, first] of [['<=', 0, '000001'], ['<', 1, '000001'], ['>', 0, '000003'], ['>=', 1, '000003']]) {
    const result = replay(source, [rule('events', op, 1, 'P50')])
    assert.equal(result.rules[0].value, cutoff)
    assert.equal(result.trades.length, 2)
    assert.equal(result.trades[0].code, first)
  }
  assert.throws(() => replay(source, [rule('events', '=', 1, 'P50')]), /不是整数/)
})

test('missing transaction prices, incomplete benchmarks and look-ahead reports block results by name', () => {
  const rules = [rule('price', '<=', 10)]
  for (const corrupt of [
    r => { r.prior.open23 = null }, r => { r.price = 0 }, r => { r.prior.price = null },
    r => { r.reportDate = '2026-11-24' }, r => { r.prior.priceUrl = null }
  ]) {
    const source = sample()
    corrupt(source.rows[3])
    assert.throws(() => replay(source, rules), /样本4/)
  }
})

test('zero-match screens, incorrect dates, invalid costs and malformed scopes are explicit failures', () => {
  const source = sample(), rules = [rule('price', '<=', 20)]
  assert.throws(() => replay(source, [rule('price', '>', 1000)]), /没有股票/)
  for (const codes of [[], ['999999'], ['000001', '000001']]) assert.throws(() => replay(source, rules, codes), /范围/)
  for (const cost of [-1, 10000, NaN, '10']) assert.throws(() => replay(source, rules, null, cost), /成本/)
  source.dates[1] = '2026-11-24'
  assert.throws(() => replay(source, rules), /历史快照/)
})
