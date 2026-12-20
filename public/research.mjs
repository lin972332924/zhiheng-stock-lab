import { enrich, evaluate, checkRules, metrics } from './engine.mjs'
import { quantile, calibrate } from './analysis.mjs'

const signalDate = '2026-11-20'
const entryDate = '2026-11-23'
const exitDate = '2026-12-18'
const finite = Number.isFinite
const positive = n => finite(n) && n > 0
const scales = new Map([['元', 1], ['千元', 1000], ['万元', 10000], ['百万元', 1e6], ['亿元', 1e8]])
const decimal = new Intl.NumberFormat('en-US', { useGrouping: false, maximumFractionDigits: 2 })

function accounting(row) {
  const { raw, quality, missingNotes } = row
  const scale = scales.get(quality.unit) / scales.get(raw?.unit)
  const convert = n => finite(n) && positive(scale) ? n * scale : null
  const p23 = convert(quality.profit23), p24 = raw?.profit2024, p25 = raw?.profit2025
  const flow24 = convert(quality.cf24), flow25 = convert(quality.cf25)
  const financial = /银行|保险|证券/.test(row.industry)
  const cash24 = !financial && positive(p24) && finite(flow24) ? 100 * flow24 / p24 : null
  const cash = !financial && positive(p25) && finite(flow25) ? 100 * flow25 / p25 : null
  const cashDelta = finite(cash) && finite(cash24) ? cash - cash24 : null
  const growth24 = positive(p23) && positive(p24) ? (p24 - p23) * 100 / p23 : null
  const growth2 = finite(growth24) && finite(row.profit) ? Math.min(growth24, row.profit) : null
  const unitIssue = !positive(scale) ? '金额单位缺失或不可换算。' : ''
  if (growth2 === null) missingNotes.growth2 = unitIssue ||
    '两年同比需要 2025 年披露增速及 2024、2023 年正的可比归母净利润。'
  const restriction = financial ? '银行、保险、证券的经营现金流与一般企业不可直接比较。' : unitIssue
  if (cash === null) missingNotes.cash = restriction ||
    '缺少 2025 年经营现金流净额，或当年归母净利润缺失、非正。'
  if (cashDelta === null) missingNotes.cashDelta = restriction ||
    '计算覆盖率变化需要两年的经营现金流净额，且两年归母净利润均为正。'
  Object.assign(row, { cash, cash24, cashDelta, growth2, growth24 })
}

function eventCount(count, details, dates, earlier) {
  if (!Number.isInteger(count) || count < 0 || count > 20 ||
      !Array.isArray(details) || details.length !== count) return null
  const seen = new Set()
  for (const event of details) {
    const { date, volume, mean5, change } = event ?? {}
    const inWindow = Array.isArray(dates) ? dates.slice(-20).includes(date)
      : earlier ? date > '2026-10-23' && date <= signalDate : date >= entryDate && date <= exitDate
    if (!inWindow || seen.has(date) || !finite(change) || change > -2 || change <= -100 ||
        !positive(volume) || !positive(mean5) || volume < 1.5 * mean5) return null
    seen.add(date)
  }
  return count
}

// First compute all stock-level facts, then form a fixed industry reference
// over the source pool. A user's subsequent scope filter must not change peers.
export function enrichUniverse(source, prior = false) {
  const groups = new Map()
  const rows = source.rows.map(input => {
    const p = input.prior ?? {}, quality = input.quality ?? {}
    const snapshot = { ...input, quality, prior: p, missingNotes: {} }
    if (prior) {
      // In particular, do not fall through to a later close or risk statistic.
      delete snapshot.closes
      Object.assign(snapshot, { price: p.price, vol: p.vol, drawdown: p.drawdown,
        stats: p.stats, priceUrl: p.priceUrl })
      if (Array.isArray(p.closes)) snapshot.closes = p.closes
    }
    const row = enrich(snapshot)
    accounting(row)
    const rank = prior ? p.priorRankCount : p.rankCount
    row.hist = positive(row.price) && Number.isInteger(rank) && rank >= 1 && rank <= 41
      ? 100 * rank / 41 : null
    row.events = prior
      ? eventCount(p.priorEvents, p.priorVolumeEvents, source.priorDates, true)
      : eventCount(p.events, p.volumeEvents, source.dates, false)
    const asOf = prior ? signalDate : source.asOf
    if (row.hist === null) row.missingNotes.hist = `${asOf} 缺少有效的 41 日收盘价排名。`
    if (row.events === null) row.missingNotes.events = `${asOf} 的放量下跌统计缺失或与事件明细不符。`
    if (row.industry && positive(row.pe)) {
      if (!groups.has(row.industry)) groups.set(row.industry, [])
      groups.get(row.industry).push(row.pe)
    }
    return row
  })
  for (const row of rows) {
    const peers = groups.get(row.industry) ?? []
    row.peerN = peers.length
    row.peerMedian = row.peerN >= 3 ? quantile(peers, 0.5) : null
    row.peer = positive(row.pe) && positive(row.peerMedian)
      ? (row.pe - row.peerMedian) * 100 / row.peerMedian : null
    if (row.peer === null) row.missingNotes.peer = !positive(row.pe)
      ? '自身缺少有效的正静态市盈率。'
      : `样本内${row.industry}仅 ${row.peerN} 只有效正市盈率，至少需要 3 只（含自身）。`
  }
  return rows
}

function replayRules(rules, pool) {
  return rules.map(rule => {
    // Both automatic percentiles and explicitly chosen percentile menus use
    // the historical cross-section. User-entered absolute thresholds are fixed.
    const match = (rule.basis ?? '').match(/P(100|\d{1,2})\s*$/i)
    if (!match) return rule.implicit && !rule.basis ? calibrate([rule], pool)[0] : { ...rule }
    const cutoff = quantile(pool.map(row => row[rule.field]), Number(match[1]) / 100)
    if (cutoff === null) throw new Error(`${metrics[rule.field].label}缺少可用的信号日样本。`)
    if (rule.field === 'events' && !Number.isInteger(cutoff)) {
      // A fractional quantile is valid even though the event count is discrete.
      // Convert to an exactly equivalent integer comparison, never round to nearest.
      if (rule.op === '=') throw new Error('放量下跌次数的信号日分位值不是整数，等号条件无法匹配。')
      const floor = rule.op === '<=' || rule.op === '>'
      return { ...rule, value: floor ? Math.floor(cutoff) : Math.ceil(cutoff) }
    }
    return { ...rule, value: Number(decimal.format(cutoff)) }
  })
}

function ensureComplete(rows, rules, lookup) {
  const problems = []
  for (const row of rows) {
    const missing = new Set()
    if (!row.reportDate || row.reportDate >= signalDate) missing.add('年报披露晚于信号可用时点')
    if (!positive(row.price)) missing.add('信号日收盘价')
    if (!positive(row.prior.open23)) missing.add('11月23日开盘价')
    if (!positive(lookup.get(row.code).price)) missing.add('12月18日收盘价')
    if (!row.prior.priceUrl) missing.add('历史行情来源')
    for (const rule of rules) {
      if (!finite(row[rule.field])) missing.add(metrics[rule.field].label)
    }
    if (missing.size) problems.push(`${row.name}（${row.code}）缺少或不适用：${[...missing].join('、')}`)
  }
  if (problems.length) throw new Error('回放样本不完整，未剔除缺项股票或填入后续数据。' + problems.join('。'))
}

// Each equal-weight allocation pays the entry cost from available cash.
// At exit, proceeds are reduced by the same proportional fee. Values returned
// to the view are percentages, while "cost" and "excess" are percentage points.
export function replay(source, rules, codes, costBps = 10) {
  if (!finite(costBps) || costBps < 0 || costBps >= 10000)
    throw new Error('单边成本须为 0 至 10000 之间的有限基点数，不含 10000。')
  if (source?.asOf !== exitDate || source.period !== '2025' || !Array.isArray(source.rows) ||
      !Array.isArray(source.dates) || source.dates[0] !== signalDate ||
      source.dates[1] !== entryDate || source.dates.at(-1) !== exitDate ||
      (source.priorDates && (!Array.isArray(source.priorDates) || source.priorDates.at(-1) !== signalDate)))
    throw new Error('回放需要 2025 年报以及 2026-11-20、11-23、12-18 对应的历史快照。')
  const errors = checkRules(rules)
  if (errors.length) throw new Error(errors.join(' '))
  const lookup = new Map(source.rows.map(row => [row.code, row]))
  if (lookup.size !== source.rows.length) throw new Error('股票池存在重复代码，回放已停止。')
  const requested = codes == null ? [...lookup.keys()] : Array.from(codes)
  const scope = new Set(requested)
  if (!scope.size || scope.size !== requested.length || requested.some(code => !lookup.has(code)))
    throw new Error('回放范围为空、重复或含样本外股票。')
  const historical = enrichUniverse(source, true)
  const pool = historical.filter(row => scope.has(row.code))
  ensureComplete(pool, rules, lookup)
  if (rules.some(rule => rule.field === 'peer')) {
    const industries = new Set(pool.map(row => row.industry))
    const unavailable = historical.filter(row => industries.has(row.industry) &&
      (!row.reportDate || row.reportDate >= signalDate || !positive(row.price) || !finite(row.eps)))
    if (unavailable.length) throw new Error('信号日同行数据不完整，无法计算行业中位数。' +
      unavailable.map(r => r.name + '（' + r.code + '）').join('、'))
  }
  const thresholds = replayRules(rules, pool)
  const results = evaluate(pool, thresholds)
  const selected = new Set(results.filter(r => r.status === 'in').map(r => r.code))
  if (!selected.size) throw new Error('信号日没有股票满足全部条件，未产生模拟成交或策略收益。')
  const c = costBps / 10000
  const universe = pool.map(row => {
    const { code, name, prior } = row
    const end = lookup.get(code), entry = prior.open23, exit = end.price
    const gross = (exit / entry - 1) * 100
    const net = (exit / entry * (1 - c) / (1 + c) - 1) * 100
    if (!finite(gross) || !finite(net)) throw new Error(name + ' 价格比异常，停止回放。')
    return { code, name, signalPrice: row.price, entry, exit, gross, net, cost: gross - net,
      priceUrl: prior.priceUrl, exitUrl: end.priceUrl, dividend: end.dividend ?? null }
  })
  const trades = universe.filter(r => selected.has(r.code))
  const mean = (list, field) => list.reduce((sum, r) => sum + r[field], 0) / list.length
  const gross = mean(trades, 'gross'), net = mean(trades, 'net')
  const benchmarkGross = mean(universe, 'gross'), benchmarkNet = mean(universe, 'net')
  const warnings = [
    '信号日重算同行估值和样本分位。股票范围、指标选择和手动阈值可能来自事后观察，存在后验偏差。',
    '基准为同范围全部样本等权组合。两组均按次日开盘价建仓、期末收盘价退出，假设可按价格足额成交，未模拟整手、涨跌停或流动性限制。',
    '采用未复权价格，不计现金红利。除息可能低估持有期总回报。单窗口结果仅供核验，不能外推。'
  ]
  return { signalDate, entryDate, exitDate, costBps, rules: thresholds, results, trades, universe,
    gross, net, benchmarkGross, benchmarkNet, excess: net - benchmarkNet, warnings }
}
