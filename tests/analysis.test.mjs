import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { quantile, calibrate, stress, leaveOneOut } from '../public/analysis.mjs'
import { checkRules, enrich, evaluate, validateSnapshot } from '../public/engine.mjs'
import { parseIntent } from '../public/intent.mjs'

const rule = (field, op, value) => ({ field, op, value })
const fuzzy = (field, phrase) => ({ ...rule(field, '>=', 99), phrase, ambiguous: true, implicit: true })
const group = [10, 20, 20, 30, 40, null].map((n, i) => ({
  code: 'ABCDEF'[i], pe: n, profit: n, revenue: n, vol: n, drawdown: n, price: n, roe: n
}))

test('R-7 uses finite numbers, preserves tied weights and does not mutate the input', () => {
  const values = Object.freeze([30, null, 10, 20, Infinity, -Infinity, '0', 20, NaN, 40])
  assert.equal(quantile(values, 0), 10)
  assert.equal(quantile(values, 0.25), 20)
  assert.equal(quantile(values, 0.5), 20)
  assert.equal(quantile(values, 0.75), 30)
  assert.equal(quantile(values, 1), 40)
  assert.equal(quantile([1, 2, 3, 4], 0.75), 3.25)
  assert.equal(quantile([null, 9], 0.5), 9)
  assert.equal(quantile([null, NaN], 0.5), null)
  for (const q of [-0.01, 1.1, NaN, null]) assert.throws(() => quantile([1], q), RangeError)
})

test('all seven proxies use pool-level thresholds; cheaper valuation is stricter', () => {
  const prompts = [
    fuzzy('profit', '经营改善'), fuzzy('revenue', '营收增长'), fuzzy('pe', '估值合理'),
    fuzzy('pe', '便宜'), fuzzy('pe', '低估值'), fuzzy('price', '股价低'),
    fuzzy('drawdown', '回撤小'), fuzzy('vol', '稳定'), fuzzy('roe', '高ROE')
  ]
  const calibrated = calibrate(prompts, group)
  assert.deepEqual(calibrated.map(({ op, value, basis }) => [op, value, basis]), [
    ['>', 0, '正增长'], ['>', 0, '正增长'], ['<=', 30, 'P75'], ['<=', 20, 'P50'],
    ['<=', 20, 'P50'], ['<=', 20, 'P50'], ['<=', 20, 'P50'], ['<=', 20, 'P50'],
    ['>=', 30, 'P75']
  ])
  assert.ok(prompts.every(r => !r.basis && r.value === 99))
  assert.deepEqual(calibrate(calibrated, []), calibrated)
})

test('explicit numbers and earlier decisions survive recalibration and edits', () => {
  const explicit = { ...rule('pe', '<', 23.456), ambiguous: true, phrase: 'PE 23.456' }
  const previous = { ...fuzzy('roe', '高ROE'), basis: '用户确认', value: 14 }
  const rounded = fuzzy('vol', '波动小')
  const result = calibrate([explicit, previous, rounded], [{ vol: 1.005 }])
  assert.deepEqual(result[0], { ...explicit, basis: '用户输入' })
  assert.deepEqual(result[1], previous)
  assert.equal(result[2].value, 1.01)
  const missing = calibrate([rounded], [{ vol: null }])
  assert.equal(missing[0].value, null)
  assert.equal(missing[0].basis, '样本不足')
  assert.ok(checkRules(missing).length)
})

test('open and closed cuts between observations move by one distinct group, including ties', () => {
  for (const [op, expected] of [
    ['<=', [25, 10, 30]], ['<', [25, 20, 40]],
    ['>=', [25, 40, 20]], ['>', [25, 30, 10]], ['=', [25]]
  ]) {
    const result = stress(group, [rule('pe', op, 25)])
    assert.deepEqual(result.variants, [{ field: 'pe', values: expected }])
    assert.equal(result.total, expected.length)
    assert.equal(result.dropped, 0)
    assert.equal(result.passes.F, 0)
    assert.equal(result.passes.B, result.passes.C)
    const sets = expected.map(v => evaluate(group, [rule('pe', op, v)])
      .filter(row => row.status === 'in').map(row => row.code).join())
    assert.equal(new Set(sets).size, expected.length)
  }
})

test('at a pool edge no unobserved threshold is invented; null-only columns remain unknown', () => {
  for (const [op, value, expected] of [
    ['<=', 10, [10, 20]], ['<', 40, [40, 30]], ['>', 40, [40, 30]],
    ['>=', 10, [10, 20]], ['<', 50, [50, 40]], ['<=', 5, [5, 10]]
  ]) {
    assert.deepEqual(stress(group, [rule('pe', op, value)]).variants[0].values, expected)
  }
  const missing = stress([group[5]], [rule('pe', '<=', 25)])
  assert.equal(missing.total, 1)
  assert.deepEqual(missing.core, [])
  assert.equal(missing.passes.F, 0)
})

test('inconsistent joint intervals are excluded from the denominator and counted separately', () => {
  const bounds = [rule('pe', '>=', 20), rule('pe', '<=', 20)]
  const result = stress(group, bounds)
  assert.equal(result.total, 6)
  assert.equal(result.dropped, 3)
  assert.deepEqual(result.passes, { A: 3, B: 4, C: 4, D: 3, E: 0, F: 0 })
  assert.deepEqual(result.core, [])
  assert.throws(() => stress(group, [rule('pe', '>', 20), bounds[1]]), /冲突/)
})

test('full six-dimensional grid includes all 729 combinations and rejects seven rules', () => {
  const rules = ['pe', 'profit', 'revenue', 'price', 'vol', 'roe'].map(field => rule(field, '<=', 25))
  const result = stress(group, rules)
  assert.equal(result.total, 729)
  assert.equal(result.passes.B, 2 ** 6)
  assert.equal(result.passes.D, 1)
  assert.deepEqual(result.core, ['A'])
  assert.throws(() => stress(group, [...rules, rule('drawdown', '<=', 25)]), /最多支持 6/)
})

test('leave-one-out restores unknowns only when all remaining conditions pass', () => {
  const rows = [{ code: 'A', profit: 9, pe: null }, { code: 'B', profit: -1, pe: 12 },
    { code: 'C', profit: 2, pe: 20 }, { code: 'D', profit: null, pe: null }]
  const rules = [rule('profit', '>', 0), rule('pe', '<=', 20)]
  assert.deepEqual(leaveOneOut(rows, rules), [
    { added: ['B'], removed: [] }, { added: ['A'], removed: [] }
  ])
  assert.deepEqual(leaveOneOut(rows, [rules[1]]), [{ added: ['A', 'D'], removed: [] }])
})

test('published example matches an independent engine replay of every joint scenario', async () => {
  const snapshot = JSON.parse(await readFile(new URL('../public/snapshot.json', import.meta.url), 'utf8'))
  assert.deepEqual(validateSnapshot(snapshot), [])
  const rows = snapshot.rows.map(enrich)
  const query = parseIntent('经营改善、估值合理、走势相对稳定')
  assert.deepEqual(query.issues, [])
  const rules = calibrate(query.rules, rows)
  assert.deepEqual(rules.map(r => r.value), [0, 21.6, 24.12])
  assert.equal(evaluate(rows, rules).filter(r => r.status === 'in').length, 7)
  const result = stress(rows, rules)
  assert.equal(result.total, 27)
  assert.equal(result.dropped, 0)
  assert.deepEqual(result.core, ['000333', '600036', '601398', '601318', '600019'])
  assert.deepEqual(leaveOneOut(rows, rules).map(change => change.added.length), [4, 0, 5])
  const counts = Object.fromEntries(rows.map(row => [row.code, 0]))
  const [profit, pe, vol] = result.variants
  for (const p of profit.values) for (const e of pe.values) for (const v of vol.values) {
    const run = evaluate(rows, [rule('profit', '>', p), rule('pe', '<=', e), rule('vol', '<=', v)])
    for (const row of run) if (row.status === 'in') counts[row.code]++
  }
  assert.deepEqual(result.passes, counts)
})
