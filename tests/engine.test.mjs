import test from 'node:test'
import assert from 'node:assert/strict'
import { checkRules, diff, enrich, evaluate, loadSnapshot, metrics, validateSnapshot } from '../public/engine.mjs'

// Synthetic fixtures only. The single 10% loss has a known analytical variance.
const rule = (field, op, value) => ({ field, op, value })
const dates = Array.from({ length: 21 }, (_, i) =>
  new Date(Date.UTC(2025, 5, 2 + i + 2 * Math.floor(i / 5))).toISOString().slice(0, 10)
)
const series = [...Array(20).fill(11), 9.9]
const expectedVol = 100 * Math.sqrt((0.01 - 0.1 ** 2 / 20) / 19 * 252)
function fixture(aggregate = false) {
  const fields = aggregate
    ? { price: 9.9, vol: expectedVol, drawdown: 10,
        stats: { n: 20, sum: -0.1, squares: 0.01, peak: 11, trough: 9.9,
          peakDate: dates[0], troughDate: dates.at(-1) } }
    : { closes: [...series] }
  return {
    period: '2024', dates: [...dates], asOf: dates.at(-1),
    rows: [{
      name: '测试样本', code: '000001', industry: '测试行业', reportDate: '2025-04-22',
      profit: 5, revenue: 8, roe: 12.3, eps: 0.9,
      source: '示例财报', url: 'https://example.org/report',
      priceSource: '示例行情', priceUrl: 'https://example.org/quotes',
      ...fields
    }]
  }
}
const baseline = [rule('profit', '>=', 5), rule('pe', '<=', 25), rule('vol', '<=', 40)]
const screen = (row, rules = baseline) => evaluate([enrich(row)], rules)[0]

test('schema defines exactly thirteen measurable fields and denies inherited keys', () => {
  assert.deepEqual(Object.keys(metrics).sort(), ['cash','cashDelta','drawdown','events','growth2','hist','pe','peer', 'price', 'profit', 'revenue', 'roe', 'vol'])
  for (const { label, unit, formula } of Object.values(metrics)) assert.ok(label && unit && formula)
  for (const bad of [null, [], [null], [rule('__proto__', '>', 1)], [rule('roe', 'toString', 1)],
    [rule('pe', '>=', '5')], [rule('pe', '<', NaN)], [rule('vol', '=', Infinity)],
    [rule('roe', '>', 1e20)], [rule('price', '>=', null)]]) {
    assert.ok(checkRules(bad).length > 0)
    assert.throws(() => evaluate([], bad))
  }
})

test('strict and inclusive intervals, equality, domain bounds and order independence', () => {
  const pe = (op, n) => rule('pe', op, n)
  for (const conflict of [
    [pe('>=', 30), pe('<=', 15)], [pe('>', 15), pe('<=', 15)],
    [pe('=', 20), pe('<', 20)], [pe('=', 7), pe('=', 10)],
    [pe('>', 15), pe('>=', 15), pe('=', 15)], [pe('<=', 0)],
    [rule('price', '=', 0)], [rule('vol', '<', 0)],
    [rule('drawdown', '>=', 100)], [rule('drawdown', '<', 110)]
  ]) {
    assert.ok(checkRules(conflict).length > 0)
    assert.ok(checkRules([...conflict].reverse()).length > 0)
  }
  assert.deepEqual(checkRules([pe('>=', 25), pe('<=', 25), pe('=', 25), pe('>', 0)]), [])
  assert.deepEqual(checkRules([rule('profit', '>=', -10), rule('roe', '<', -20), rule('vol', '=', 0)]), [])
})

test('raw returns use 20 simple returns, n−1 and √252; no input mutations', () => {
  const row = fixture().rows[0]
  const prior = structuredClone(row)
  const result = screen(row)
  assert.equal(result.status, 'in')
  assert.equal(result.price, 9.9)
  assert.equal(result.pe, 11)
  assert.equal(result.drawdown, 10)
  assert.ok(Math.abs(result.vol - expectedVol) < 1e-10)
  assert.deepEqual(result.checks.map(c => c.state), ['pass', 'pass', 'pass'])
  assert.deepEqual(row, prior)
})

test('drawdown requires a prior peak; a flat series is valid zero risk on that window', () => {
  const row = fixture().rows[0]
  row.closes = [1, 2, 4, 3, ...Array(17).fill(5)]
  assert.equal(enrich(row).drawdown, 25)
  row.closes.fill(5)
  assert.equal(enrich(row).drawdown, 0)
  assert.equal(enrich(row).vol, 0)
  assert.equal(screen(row, [rule('vol', '=', 0)]).status, 'in')
})

test('decimal boundaries retain exact quotient without display rounding or tolerance', () => {
  const row = fixture().rows[0]
  row.eps = 0.07
  row.closes.fill(1.75)
  assert.equal(enrich(row).pe, 25)
  assert.equal(screen(row, [rule('pe', '<', 25)]).status, 'out')
  assert.equal(screen(row, [rule('pe', '=', 25)]).status, 'in')
  const [entry] = evaluate([{ pe: 25.000001 }], [rule('pe', '<=', 25)])
  assert.equal(entry.status, 'out')
  assert.match(entry.checks[0].reason, /25\.000001/)
})

test('missing, zero and negative EPS cannot pass a cheap-valuation filter', () => {
  for (const eps of [null, 0, -2]) {
    const result = screen({ ...fixture().rows[0], eps })
    assert.equal(result.status, 'unknown')
    assert.equal(result.pe, null)
    assert.equal(result.checks[1].actual, null)
    assert.match(result.checks[1].reason, /每股收益/)
  }
})

test('missing data never turns into zero; a definitive fail retains missing evidence', () => {
  const s = fixture(), row = s.rows[0]
  row.closes[4] = null
  row.roe = null
  assert.deepEqual(validateSnapshot(s), [])
  const result = screen(row)
  assert.equal(result.status, 'unknown')
  assert.equal(result.price, 9.9)
  assert.equal(result.vol, null)
  assert.equal(result.drawdown, null)
  assert.equal(screen(row, [rule('pe', '<=', 11)]).status, 'in')
  row.profit = 0
  row.closes[20] = null
  const excluded = screen(row)
  assert.equal(excluded.price, null)
  assert.equal(excluded.status, 'out')
  assert.deepEqual(excluded.checks.map(c => c.state), ['fail', 'missing', 'missing'])
  assert.ok(excluded.checks.every(c => c.reason))
})

test('diff uses security identities, including changes between unknown and selected', () => {
  const rows = [{ code: 'A', profit: 2 }, { code: 'B', profit: 6 }, { code: 'C', profit: null }]
  const before = evaluate(rows, [rule('profit', '>=', 5)])
  const after = evaluate([{ code: 'C', profit: 3 }, ...rows.slice(0, 2)], [rule('profit', '<', 5)])
  assert.deepEqual(diff(before, after), { added: ['C', 'A'], removed: ['B'] })
  assert.deepEqual(diff(before, [...before].reverse()), { added: [], removed: [] })
})

test('snapshot validation rejects invalid dates, future reports, duplicated identities and unsafe links', () => {
  for (const corrupt of [
    s => { s.rows = [] }, s => { s.rows.push({ ...s.rows[0] }) },
    s => { s.rows[0].code = 1 }, s => { s.rows[0].profit = '5' },
    s => { s.rows[0].roe = undefined }, s => { s.rows[0].url = 'javascript:alert(1)' },
    s => { s.rows[0].priceUrl = 'data:text/html,hi' }, s => { s.rows[0].priceSource = '' },
    s => { s.rows[0].reportDate = '2025-07-01' }, s => { s.rows[0].reportDate = '2025-02-29' },
    s => { s.asOf = '2025-06-28' }, s => { s.period = '2025' },
    s => { s.dates[0] = s.dates[1] }, s => { s.dates.pop() },
    s => { s.rows[0].closes[0] = 0 }, s => { s.rows[0].closes = [2] },
    s => { s.rows[0].closes[0] = Infinity }, s => { delete s.rows[0].closes[5] }
  ]) {
    const s = fixture()
    corrupt(s)
    assert.ok(validateSnapshot(s).length > 0, String(corrupt))
  }
  for (const s of [[], undefined, null, {}, { rows: [null] }]) assert.ok(validateSnapshot(s).length > 0)
})

test('cross-check reported growth with source amounts at one-decimal reporting precision', () => {
  const s = fixture()
  s.rows[0].raw = { profit2024: 100, profit2023: 95.28, revenue2024: 108, revenue2023: 100 }
  assert.deepEqual(validateSnapshot(s), [])
  s.rows[0].raw.profit2024 = 120
  assert.match(validateSnapshot(s).join(), /原始数额不符/)
})

test('a public aggregate reproduces the raw-series decision, with no field backfill', () => {
  const s = fixture(true), row = s.rows[0]
  assert.deepEqual(validateSnapshot(s), [])
  const result = screen(row)
  assert.equal(result.status, screen(fixture().rows[0]).status)
  assert.equal(result.pe, 11)
  assert.equal(result.vol, expectedVol)
  assert.equal(result.drawdown, 10)
  row.vol = null
  assert.equal(screen(row).status, 'unknown')
  assert.equal(screen(row).vol, null)
  row.price = row.drawdown = null
  delete row.stats
  assert.deepEqual(validateSnapshot(s), [])
  assert.equal(screen(row).pe, null)
  assert.equal(screen(row).drawdown, null)
})

test('aggregate validation rejects inconsistent moments, peak/trough inversion and dates outside the window', () => {
  for (const corrupt of [
    r => { r.stats.n = 19 }, r => { r.stats.sum = 0.2 }, r => { r.stats.squares = 0 },
    r => { r.vol += 0.001 }, r => { r.drawdown -= 0.01 }, r => { r.stats.peak = 0 },
    r => { r.stats.peakDate = '2024-01-10' }, r => { r.stats.troughDate = dates[0] },
    r => { r.stats.peakDate = dates[9]; r.stats.troughDate = dates[8] },
    r => { delete r.stats }, r => { delete r.price }, r => { r.price = -100 }
  ]) {
    const s = fixture(true)
    corrupt(s.rows[0])
    assert.ok(validateSnapshot(s).length > 0, String(corrupt))
  }
})

test('loading a valid snapshot returns raw records, bypasses cache and supports injected transports', async () => {
  const sample = fixture(true)
  const loaded = await loadSnapshot('sample.json', async (url, options) => {
    assert.equal(url, 'sample.json')
    assert.equal(options.cache, 'no-store')
    assert.ok(options.signal instanceof AbortSignal)
    return Response.json(sample)
  })
  assert.deepEqual(loaded, sample)
  assert.equal(loaded.rows[0].pe, undefined)
})

test('network error, HTTP 503, invalid JSON and bad payload stop the entire screen', async () => {
  await assert.rejects(loadSnapshot('/', async () => { throw new Error('offline') }), /请求失败/)
  await assert.rejects(loadSnapshot('/', async () => new Response('error', { status: 503 })), /HTTP 503/)
  await assert.rejects(loadSnapshot('/', async () => new Response('<html>')), /无法解析/)
  await assert.rejects(loadSnapshot('/', async () => Response.json({ rows: [] })), /校验失败/)
})
