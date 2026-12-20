// All decisions are numeric, use a field allowlist, and run without model calls.
import { researchFields } from './definitions.mjs'
export const metrics = Object.freeze({
  ...researchFields,
  profit:   { label: '归母净利润同比', unit: '%', formula: '年报披露的归属于上市公司股东的净利润同比增幅。上年基数不可比时留空。' },
  revenue:  { label: '营收同比', unit: '%', formula: '年报披露的营业收入相对上年同期的增幅。' },
  pe:       { label: '静态市盈率', unit: '倍', formula: '截止日收盘价 ÷ 年报基本每股收益（元/股）。每股收益非正时不参与估值比较。' },
  vol:      { label: '20日年化波动率', unit: '%', formula: '用 21 个收盘价计算 20 个简单日收益率（当日收盘价 ÷ 前收盘价 − 1），取样本标准差（分母 19）× √252 × 100%。' },
  drawdown: { label: '20日最大回撤', unit: '%', formula: '在含期初的 21 个收盘价中，逐日计算（截至该日最高收盘价 − 当日收盘价）÷ 截至该日最高收盘价，取最大值，以正幅度表示。' },
  price:    { label: '收盘价', unit: '元', formula: '行情截止日该证券的每股收盘价，不以前一日价格补缺。' },
  roe:      { label: '加权 ROE', unit: '%', formula: '年报披露的加权平均净资产收益率。' }
})
for (const item of Object.values(metrics)) Object.freeze(item)

const ops = {
  '>':  (a, b) => a > b,
  '>=': (a, b) => a >= b,
  '<':  (a, b) => a < b,
  '<=': (a, b) => a <= b,
  '=':  (a, b) => a === b
}
const symbols = { '>=': '≥', '<=': '≤' }
const finite = Number.isFinite
const positive = n => finite(n) && n > 0

// Intersect open or closed bounds. Equality tightens both at once.
export function checkRules(rules) {
  if (!Array.isArray(rules) || !rules.length) return ['请至少设置一项筛选条件。']
  const ranges = new Map()
  const errors = []
  for (const [i, rule] of rules.entries()) {
    const { field, op, value } = rule ?? {}
    if (typeof field !== 'string' || !Object.hasOwn(metrics, field) ||
        typeof op !== 'string' || !Object.hasOwn(ops, op)) {
      errors.push(`第 ${i + 1} 项的指标或比较方式不受支持。`)
      continue
    }
    const { label } = metrics[field]
    if (!finite(value) || Math.abs(value) > 1_000_000) {
      errors.push(`${label}需输入绝对值不超过 100 万的有限数值。`)
      continue
    }
    const positiveOnly = ['price','pe','hist'].includes(field)
    const nonNegative = ['vol','drawdown','events'].includes(field)
    if ((positiveOnly || nonNegative) && value < 0) {
      errors.push(`${label}的阈值不能为负数。`)
      continue
    }
    if (field === 'drawdown' && value > 100) {
      errors.push('最大回撤幅度的阈值不能超过 100%。')
      continue
    }
    if ((field === 'events' && (!Number.isInteger(value) || value > 20)) || (field === 'hist' && value > 100) || (field === 'peer' && value < -100)) {
      errors.push(label + '超出定义范围。次数须为 0 到 20 的整数，分位上限为 100%，同行溢价下限为 −100%。')
      continue
    }
    const range = ranges.get(field) ?? {
      lo: positiveOnly || nonNegative ? 0 : field === 'peer' ? -100 : -Infinity, loOpen: positiveOnly || field === 'peer',
      hi: ['drawdown','hist'].includes(field) ? 100 : field === 'events' ? 20 : Infinity, hiOpen: field === 'drawdown'
    }
    if (op === '=' || op.startsWith('>')) {
      if (value > range.lo) { range.lo = value; range.loOpen = op === '>' }
      else if (value === range.lo && op === '>') range.loOpen = true
    }
    if (op === '=' || op.startsWith('<')) {
      if (value < range.hi) { range.hi = value; range.hiOpen = op === '<' }
      else if (value === range.hi && op === '<') range.hiOpen = true
    }
    ranges.set(field, range)
  }
  for (const [field, { lo, hi, loOpen, hiOpen }] of ranges) {
    if (lo > hi || (lo === hi && (loOpen || hiOpen)) || (field === 'events' && lo + Number(loOpen) > hi - Number(hiOpen))) {
      const { label, unit } = metrics[field]
      errors.push(`${label}条件冲突，${loOpen ? '>' : '≥'} ${lo}${unit} 与 ${hiOpen ? '<' : '≤'} ${hi}${unit} 无法同时成立。请修改或移除其中一项。`)
    }
  }
  return [...new Set(errors)]
}

// Use common decimal ticks where they round-trip exactly. For instance,
// 1.75 / 0.07 and (11 - 9.9) / 11 can otherwise miss inclusive boundaries.
function ticks(values) {
  const strings = values.map(String)
  if (strings.some(s => s.includes('e'))) return values
  const places = Math.max(...strings.map(s => s.split('.')[1]?.length ?? 0))
  const scale = 10 ** places
  const ints = values.map(n => Math.round(n * scale))
  return ints.every((v, i) => Number.isSafeInteger(v * 100) && v / scale === values[i]) ? ints : values
}

export function enrich(row) {
  const { eps, closes } = row
  const aggregate = !Object.hasOwn(row, 'closes')
  const validSize = Array.isArray(closes) && closes.length === 21
  const close = aggregate ? row.price : validSize ? closes[20] : null
  const price = positive(close) ? close : null
  let pe = null, vol = null, drawdown = null
  if (price !== null && positive(eps)) {
    const [p, e] = ticks([price, eps])
    if (positive(p / e)) pe = p / e
  }
  // Published aggregates are cross-checked by validateSnapshot before use.
  // Even if the sufficient statistics exist, a null field stays unavailable.
  if (aggregate) {
    if (finite(row.vol) && row.vol >= 0) vol = row.vol
    if (finite(row.drawdown) && row.drawdown >= 0 && row.drawdown < 100) drawdown = row.drawdown
  } else if (validSize && Array.from(closes).every(positive)) {
    const prices = ticks(closes)
    const returns = []
    let peak = prices[0]
    drawdown = 0
    for (let i = 1; i < prices.length; i++) {
      peak = Math.max(peak, prices[i])
      drawdown = Math.max(drawdown, (peak - prices[i]) * 100 / peak)
      returns.push((prices[i] - prices[i - 1]) / prices[i - 1])
    }
    const mean = returns.reduce((sum, n) => sum + n, 0) / returns.length
    const variance = returns.reduce((sum, n) => sum + (n - mean) ** 2, 0) / (returns.length - 1)
    const annual = Math.sqrt(variance * 252) * 100
    vol = finite(annual) ? annual : null
    if (!finite(drawdown)) drawdown = null
  }
  return { ...row, price, pe, vol, drawdown }
}

function missingReason(row, field) {
  if (row.missingNotes?.[field]) return row.missingNotes[field]
  if (field === 'pe') {
    if (!finite(row.eps)) return '年报基本每股收益缺失，无法计算静态市盈率。'
    if (row.eps <= 0) return '基本每股收益非正，静态市盈率不适用于本次比较。'
    if (!positive(row.price)) return '截止日收盘价缺失，无法计算静态市盈率。'
  }
  if ((field === 'vol' || field === 'drawdown') && Array.isArray(row.closes)) {
    const n = Array.isArray(row.closes) ? row.closes.filter(positive).length : 0
    return `${metrics[field].label}需要 21 个连续收盘价，当前有 ${n} 个有效值，未补缺。`
  }
  return `${metrics[field].label}数据缺失，无法判定。`
}

function compare(row, { field, op, value }) {
  const actual = row[field]
  if (!finite(actual)) {
    return { field, op, value, actual: null, state: 'missing', reason: missingReason(row, field) }
  }
  const { label, unit } = metrics[field]
  const passed = ops[op](actual, value)
  const short = Number(actual.toFixed(2))
  // Never show an apparent equality or a different outcome due to formatting.
  const display = short !== actual && (short === value || ops[op](short, value) !== passed)
    ? String(actual) : (short !== actual ? '约 ' : '') + String(short)
  const reason = `${label} ${display}${unit}，${passed ? '满足' : '不满足'} ${symbols[op] ?? op} ${value}${unit}。`
  return { field, op, value, actual, state: passed ? 'pass' : 'fail', reason }
}

export function evaluate(rows, rules) {
  const errors = checkRules(rules)
  if (errors.length) throw new Error(errors.join(' '))
  return rows.map(row => {
    const checks = rules.map(rule => compare(row, rule))
    // In a conjunction a known failure is definitive, even when other fields are absent.
    const status = checks.some(c => c.state === 'fail') ? 'out'
      : checks.some(c => c.state === 'missing') ? 'unknown' : 'in'
    return { ...row, status, checks }
  })
}

export function diff(before, after) {
  const selected = rows => new Set(rows.filter(r => r.status === 'in').map(r => r.code))
  const oldSet = selected(before), newSet = selected(after)
  return {
    added: [...newSet].filter(code => !oldSet.has(code)),
    removed: [...oldSet].filter(code => !newSet.has(code))
  }
}

function validDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const day = new Date(s + 'T00:00:00Z')
  return finite(day.getTime()) && day.toISOString().slice(0, 10) === s
}
function publicLink(s) {
  try {
    const u = new URL(s)
    return typeof s === 'string' && ['http:', 'https:'].includes(u.protocol) && !u.username && !u.password
  } catch { return false }
}
const text = s => typeof s === 'string' && !!s.trim()
const record = obj => obj !== null && typeof obj === 'object' && !Array.isArray(obj)

function checkAggregates(row, dates) {
  const { code, price, vol, drawdown, stats } = row
  const errors = []
  if (price !== null && !positive(price)) errors.push(`${code} 收盘价须为正数或 null。`)
  if (vol !== null) {
    const { n, sum, squares } = stats ?? {}
    const residual = squares - sum ** 2 / 20
    const estimate = Math.sqrt(Math.max(0, residual) / 19 * 252) * 100
    if (!finite(vol) || vol < 0 || n !== 20 || !finite(sum) || !finite(squares) || squares < 0 ||
        residual < -1e-12 || !finite(estimate) || Math.abs(estimate - vol) > 1e-6)
      errors.push(`${code} 波动率与 20 个日收益率的统计量不符。`)
  }
  if (drawdown !== null) {
    const { peak, trough, peakDate, troughDate } = stats ?? {}
    if (!finite(drawdown) || drawdown < 0 || drawdown >= 100 ||
        !positive(peak) || !positive(trough) || peak < trough ||
        !Array.isArray(dates) || !dates.includes(peakDate) || !dates.includes(troughDate) ||
        peakDate > troughDate || (peak > trough && peakDate === troughDate) ||
        Math.abs((1 - trough / peak) * 100 - drawdown) > 1e-6)
      errors.push(`${code} 最大回撤与峰谷价格或日期不符。`)
  }
  return errors
}

function checkFinancialChange(row, period, field) {
  // Most annual reports disclose YoY to either 1 or 2 decimal places.
  const current = row.raw?.[field + period]
  const previous = row.raw?.[field + (Number(period) - 1)]
  if (row[field] === null || (current === undefined && previous === undefined)) return true
  return finite(current) && positive(previous) &&
    Math.abs((current / previous - 1) * 100 - row[field]) <= 0.05 + 1e-10
}

export function validateSnapshot(snapshot) {
  if (!record(snapshot)) return ['数据快照格式错误。']
  const { asOf, period, dates, rows } = snapshot
  const errors = []
  if (!validDate(asOf)) errors.push('快照截止日格式错误。')
  if (typeof period !== 'string' || !/^\d{4}$/.test(period) || period + '-12-31' >= asOf)
    errors.push('年报所属期无效或晚于行情时点。')
  if (!Array.isArray(dates) || dates.length !== 21 ||
      !Array.from(dates).every((d, i) => validDate(d) && (!i || dates[i - 1] < d)) ||
      dates.at(-1) !== asOf) {
    errors.push('需提供 21 个严格递增的行情日期，最后一天必须是快照截止日。')
  }
  if (!Array.isArray(rows) || !rows.length) return [...errors, '股票样本为空，无法执行筛选。']
  const seen = new Set()
  for (const [i, row] of rows.entries()) {
    if (!record(row) || typeof row.code !== 'string' || !/^\d{6}$/.test(row.code)) {
      errors.push(`第 ${i + 1} 条股票记录或代码格式错误。`)
      continue
    }
    const { code, name, industry, source, url, reportDate, closes, priceSource, priceUrl } = row
    if (seen.has(code)) errors.push(`${code} 记录重复，需核对来源。`)
    seen.add(code)
    if (!text(name) || !text(industry)) errors.push(`${code} 缺少名称或行业。`)
    if (!text(source) || !publicLink(url) || !text(priceSource) || !publicLink(priceUrl) ||
        [row.extraUrl, row.verifyUrl, row.dividend?.url].some(link => link != null && !publicLink(link)))
      errors.push(`${code} 财务或行情来源不完整。`)
    if (!validDate(reportDate) || reportDate <= period + '-12-31' || reportDate > asOf)
      errors.push(`${code} 年报披露日期无效或超出快照截止日。`)
    for (const field of ['profit', 'revenue', 'eps', 'roe']) {
      if (row[field] !== null && !finite(row[field]))
        errors.push(`${code} ${metrics[field]?.label ?? '基本每股收益'}必须为数值或明确标记为缺失。`)
    }
    for (const field of ['profit', 'revenue']) {
      if (!checkFinancialChange(row, period, field))
        errors.push(`${code} ${metrics[field].label}与年报原始数额不符。`)
    }
    if (!Object.hasOwn(row, 'closes')) {
      errors.push(...checkAggregates(row, dates))
    } else if (!Array.isArray(closes) || closes.length !== 21 ||
               !Array.from(closes).every(n => n === null || positive(n))) {
      errors.push(`${code} 需逐日对齐 21 个正收盘价，缺失请显式使用 null。`)
    }
  }
  return errors
}

export async function loadSnapshot(url, fetcher = fetch) {
  let response, snapshot
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 12_000)
  try {
    response = await fetcher(url, { signal: controller.signal, cache: 'no-store' })
    if (response?.ok) snapshot = await response.json()
  } catch {
    if (controller.signal.aborted) throw new Error('数据请求超时。请检查网络后重试。')
    throw new Error(response ? '数据响应无法解析，已停止筛选。' : '数据请求失败，请检查网络后重试。')
  } finally {
    clearTimeout(timer)
  }
  if (!response?.ok) throw new Error(`数据接口不可用（HTTP ${response?.status ?? '未知'}），已停止筛选。`)
  const errors = validateSnapshot(snapshot)
  if (errors.length) throw new Error(`快照校验失败。${errors.slice(0, 3).join(' ')}`)
  return snapshot
}
