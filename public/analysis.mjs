import { checkRules, diff, evaluate } from './engine.mjs'

// Hyndman–Fan type 7 (R default). Ties retain their full sample weight.
export function quantile(values, q) {
  if (!Number.isFinite(q) || q < 0 || q > 1) throw new RangeError('分位参数必须在 0 与 1 之间。')
  const x = values.filter(Number.isFinite).sort((a, b) => a - b)
  if (x.length === 0) return null
  const h = (x.length - 1) * q, low = Math.floor(h), fraction = h - low
  return fraction === 0 ? x[low] : x[low] * (1 - fraction) + x[low + 1] * fraction
}

const twoPlaces = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2, useGrouping: false })

// Calibrate once on the entire selected universe, never on its current winners.
// An explicit threshold can still be ambiguous about the comparison operator.
export function calibrate(rules, rows) {
  return rules.map(rule => {
    if (rule.basis) return { ...rule }
    if (rule.implicit !== true) return { ...rule, basis: '用户输入' }
    const { field, phrase } = rule
    const meanings={
      cash:['>=',100,'营现覆盖'],cashDelta:['>',0,'覆盖率改善'],growth2:['>',0,'连续正增'],
      peer:['<',0,'同行中位'],events:['=',0,'近20日'],hist:['<=',50,'近41日']
    }
    if (meanings[field]) {
      const [op,value,basis]=meanings[field]
      return {...rule,op,value,basis}
    }
    if (field === 'profit' || field === 'revenue')
      return { ...rule, op: '>', value: 0, basis: '正增长' }
    if (!['pe', 'price', 'vol', 'drawdown', 'roe'].includes(field))
      throw new Error('当前指标不支持分位校准。')
    const q = field === 'roe' || (field === 'pe' && !/低|便宜/.test(phrase)) ? 0.75 : 0.5
    const threshold = quantile(rows.map(row => row[field]), q)
    const op = field === 'roe' ? '>=' : '<='
    if (threshold === null) return { ...rule, op, value: null, basis: '样本不足' }
    return { ...rule, op, value: Number(twoPlaces.format(threshold)), basis: 'P' + q * 100 }
  })
}

function validate(rules) {
  const errors = checkRules(rules)
  if (errors.length) throw new Error(errors.join(' '))
}

// Sort distinct observed levels from easiest-to-pass stock to hardest.
// If k levels pass, a closed threshold sits at level k, an open one at k+1
// (one-based). Target k−1 and k+1 groups. Never extrapolate beyond the data.
function neighbors(rows, rule) {
  const { field, op, value } = rule
  const values = [value]
  if (op === '=') return { field, values }
  const direction = op.startsWith('<') ? 1 : -1
  const levels = [...new Set(rows.map(row => row[field]).filter(Number.isFinite))]
    .sort((a, b) => direction * (a - b))
  const passing = evaluate(levels.map(x => ({ [field]: x })), [rule])
    .filter(entry => entry.status === 'in').length
  const closed = op.endsWith('=')
  for (const target of [passing - 1, passing + 1]) {
    const index = closed ? target - 1 : target
    if (index >= 0 && index < levels.length) values.push(levels[index])
  }
  return { field, values }
}

export function stress(rows, rules) {
  if (rules?.length > 6) throw new RangeError('联合敏感性分析最多支持 6 项条件，请减少条件后重试。')
  validate(rules)
  const variants = rules.map(rule => neighbors(rows, rule))
  const passes = Object.fromEntries(rows.map(row => [row.code, 0]))
  // Precompute at most 18 single-condition truth tables with the actual engine.
  // Only "in" contributes. Hidden or missing evidence is never a passing vote.
  const tables = variants.map(({ values }, i) => values.map(value => {
    const rule = { ...rules[i], value }
    const selected = checkRules([rule]).length ? [] : evaluate(rows, [rule]).map(r => r.status === 'in')
    return { rule, selected }
  }))
  let total = 0, dropped = 0
  const combination = []
  function visit(i) {
    if (i < tables.length) {
      for (const option of tables[i]) {
        combination[i] = option
        visit(i + 1)
      }
      return
    }
    if (checkRules(combination.map(c => c.rule)).length) {
      dropped++
      return
    }
    total++
    rows.forEach(({ code }, index) => {
      if (combination.every(c => c.selected[index])) passes[code]++
    })
  }
  visit(0)
  const core = rows.filter(({ code }) => passes[code] === total).map(row => row.code)
  return { total, passes, core, variants, dropped }
}

// For a conjunction, a row with k failures leaves at the first one encountered.
// Under a uniformly random order, each of those k predicates is first with
// probability 1/k. This is the exact Shapley value of the exclusion count.
export function explainExclusions(results) {
  const shares = (results[0]?.checks || []).map(() => ({only:0, shared:0, credit:0}))
  for (const row of results) {
    const k = row.checks.filter(c => c.state === 'fail').length
    if (!k) continue
    row.checks.forEach((c, i) => {
      if (c.state !== 'fail') return
      shares[i][k === 1 ? 'only' : 'shared']++
      shares[i].credit += 1 / k
    })
  }
  return shares
}

// "No predicates" is only meaningful as this counterfactual, never as an
// instruction to the live screener. Removing a condition also removes its missingness.
export function leaveOneOut(rows, rules) {
  const before = evaluate(rows, rules)
  return rules.map((_, i) => {
    const rest = rules.filter((_, j) => j !== i)
    const after = rest.length ? evaluate(rows, rest) : rows.map(({ code }) => ({ code, status: 'in' }))
    return diff(before, after)
  })
}
