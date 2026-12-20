// Optional local-only expansion. No scheduled updates or writes to public/ or dist/.
import { lstat, mkdir, writeFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { parseIntent } from '../public/intent.mjs'
import { calibrate } from '../public/analysis.mjs'
import { metrics, checkRules, enrich, evaluate } from '../public/engine.mjs'

const api = 'https://fuyao.aicubes.cn/api/'
const endpoints = {
  calendar: 'a-share/calendar/trading-days',
  all: 'meta/tickers/list',
  index: 'a-share-index/constituents/ths-stock-list',
  quotes: 'a-share/prices/historical-batch',
  income: 'a-share/financials/income-statements-batch',
}
const ticker = /^\d{6}\.(SH|SZ|BJ)$/
const day = 86400000
const shanghai = ms => Number.isSafeInteger(ms) && ms > 0 && ms < 8640000000000000 - day
  ? new Date(ms + 8 * 3600000).toISOString().slice(0, 10) : null
const start = iso => Date.parse(iso + 'T00:00:00+08:00')
const compact = iso => iso.replaceAll('-', '')
const requireThat = (condition, reason) => { if (!condition) throw new Error(reason) }
const maxPool = 10000
const example = '经营改善、估值合理、走势相对稳定'
const usage = [
  'node scripts/universe.mjs --as-of YYYY-MM-DD (--codes 600519.SH,000333.SZ | --index 000300.SH | --all)',
  '  [--year YYYY] [--intent "经营改善、估值合理、走势相对稳定"] [--limit 10]',
  '  [--run --max-calls 3]',
  '默认仅预览预算。授权取数必须同时给出 --run、--max-calls 和环境变量 FUYAO_API_KEY。',
].join('\n')

function plan(args, now) {
  const options = new Map()
  for (let i = 0; i < args.length; i++) {
    const flag = args[i]
    requireThat(['--as-of', '--year', '--codes', '--index', '--all', '--intent', '--limit', '--run', '--max-calls'].includes(flag)
      && !options.has(flag), '未知或重复的命令参数。\n' + usage)
    const val = ['--run', '--all'].includes(flag) ? true : args[++i]
    requireThat(val === true || (val && !val.startsWith('--')), '缺少参数值。\n' + usage)
    options.set(flag, val)
  }
  const asOf = options.get('--as-of')
  requireThat(/^\d{4}-\d\d-\d\d$/.test(asOf) && shanghai(start(asOf)) === asOf && asOf < shanghai(now),
    '请指定北京时间今天之前的有效交易日 --as-of YYYY-MM-DD。')
  const year = options.get('--year') ?? String(Number(asOf.slice(0, 4)) - 1)
  requireThat(/^\d{4}$/.test(year) && +year >= 1990 && +year < +asOf.slice(0, 4), '年报所属年须在截止日年份之前。')
  const pools = ['codes', 'index', 'all'].filter(k => options.has('--' + k))
  requireThat(pools.length === 1, '请指定且仅指定一个证券池。\n' + usage)
  const pool = pools[0]
  const index = options.get('--index')?.toUpperCase()
  if (index) requireThat(/^\d{6}\.(SH|SZ|TI)$/.test(index), '指数代码需含交易所或同花顺后缀。')
  const codes = options.get('--codes')?.toUpperCase().split(',').map(c => c.trim())
  if (codes) requireThat(codes.every(c => ticker.test(c)) && new Set(codes).size === codes.length
    && codes.length <= maxPool && !options.has('--limit'), '显式代码须是无重复的完整 A 股代码，不能再用 --limit。')
  const integer = (key, max) => {
    const n = options.get(key)
    requireThat(/^[1-9]\d*$/.test(n) && +n <= max, key + ' 需为 1 至 ' + max + ' 之间的整数。')
    return +n
  }
  const limit = options.has('--limit') ? integer('--limit', maxPool) : null
  const run = options.has('--run')
  const budget = options.has('--max-calls') ? integer('--max-calls', 2002) : null
  requireThat(!run || budget, '实际调用需要显式指定 --max-calls 请求上限。')
  const intent = options.get('--intent') ?? example
  const parsed = parseIntent(intent)
  requireThat(!parsed.blocked && !parsed.issues.length && parsed.mode === 'replace',
    '意图不支持或需要澄清，请给出独立、可核验且无交易指令的完整筛选条件。')
  const rules = parsed.rules
  requireThat(!rules.some(r => r.field === 'roe'), '本地批量模式不支持加权 ROE，未发起请求。')
  requireThat(!rules.some(r => r.ambiguous && !r.implicit), '数值方向不清，请写明比较符。')
  const explicit = rules.filter(r => !r.implicit)
  if (explicit.length) requireThat(!checkRules(explicit).length, checkRules(explicit).join(' '))
  const quotes = rules.some(r => ['price', 'pe', 'vol', 'drawdown'].includes(r.field))
  const income = rules.some(r => ['profit', 'revenue', 'pe'].includes(r.field))
  const calls = n => 1 + Number(!codes) + Math.ceil(n / 10) * (Number(quotes) + Number(income))
  const minimum = calls(codes?.length ?? 1)
  const maximum = calls(codes?.length ?? limit ?? maxPool)
  requireThat(!run || budget >= minimum, '预算不足，至少需要 ' + minimum + ' 次请求，未发起请求。')
  return { asOf, year, codes, index, pool, limit, run, budget, intent, rules, quotes, income, minimum, maximum, calls }
}

function transport(fetcher, key, budget, trace) {
  return async (kind, params) => {
    requireThat(trace.length < budget, '请求数已达上限。')
    const endpoint = api + endpoints[kind]
    let res, json
    try {
      res = await fetcher(endpoint + '?' + new URLSearchParams(params), {
        headers: { 'X-api-key': key }, signal: AbortSignal.timeout(15000), redirect: 'error',
      })
      json = await res.json()
    } catch {
      // Never forward exception messages, headers or upstream error bodies.
      throw new Error(kind + (Number.isInteger(res?.status) ? ' HTTP ' + res.status + ' 响应无法解析。' : ' 请求失败或超时。'))
    }
    const id = json?.request_id
    const safe = typeof id === 'string' && /^[a-zA-Z0-9._:-]{1,128}$/.test(id) && !id.includes(key)
    const detail = kind + ' request_id=' + (safe ? id : '未知')
    requireThat(res.ok, detail + ' HTTP ' + res.status)
    requireThat(Number.isInteger(json?.code) && json.code === 0, detail + ' 业务错误 ' + (Number.isInteger(json?.code) ? json.code : '未知'))
    requireThat(safe && Array.isArray(json.data?.item), detail + ' 返回结构无效。')
    trace.push({ endpoint, params, requestId: id })
    return json.data
  }
}

async function getPool(p, get, now) {
  if (p.codes) return { securities: p.codes.map(code => ({ code })), total: p.codes.length }
  const data = await get(p.pool, p.index ? { thscode: p.index } : { asset_type: 'a-share', limit: maxPool, offset: 0 })
  requireThat(data.item.length > 0 && data.item.length <= maxPool && (p.index || data.item.length < maxPool),
    '成分为空或代码表达到分页上限，无法确认清单完整性。')
  const date = shanghai(data.timestamp)
  requireThat(date && date <= shanghai(now), '当前证券池时间戳无效。')
  const seen = new Set()
  const list = data.item.map(r => {
    const code = r?.thscode
    requireThat(typeof code === 'string' && ticker.test(code) && !seen.has(code) && r.ticker === code.slice(0, 6)
      && (p.index || (r.asset_type === 'a-share' && r.currency === 'CNY')), '证券池存在冲突、非法代码或非 A 股。')
    seen.add(code)
    return { code, name: typeof r.name === 'string' ? r.name : null }
  })
  return { securities: list.slice(0, p.limit ?? list.length), total: list.length, timestamp: data.timestamp,
    warning: '按当前证券池回看，非历史成分。证券池数据日期 ' + date + '，可能有幸存者偏差。' }
}

async function calendar(asOf, get) {
  const since = shanghai(start(asOf) - 90 * day)
  const data = await get('calendar', { start_date: compact(since), end_date: compact(asOf) })
  const dates = data.item.map(r => {
    const date = shanghai(r?.date_ms)
    requireThat(date && r.date === compact(date) && start(date) === r.date_ms && date >= since && date <= asOf,
      '交易日历日期与时间戳不符。')
    return date
  })
  requireThat(dates.length >= 21 && dates.at(-1) === asOf && dates.every((d, i) => !i || d > dates[i-1]),
    '截止日非交易日、日历过期、乱序或不足 21 日。')
  return dates.slice(-21)
}

function groups(data, codes) {
  const result = new Map()
  for (const row of data.item) {
    requireThat(codes.includes(row?.thscode) && !result.has(row.thscode) && Array.isArray(row.item),
      '批量返回存在多余代码、重复代码或无效分组。')
    result.set(row.thscode, row)
  }
  return result
}

function quoteSeries(group, dates, notes) {
  const byDate = new Map()
  for (const bar of group?.item ?? []) {
    const date = shanghai(bar?.date_ms)
    requireThat(dates.includes(date) && !byDate.has(date), 'K 线日期冲突或不在交易日历内。')
    const price = bar.close_price
    requireThat(price == null || (Number.isFinite(price) && price > 0), '收盘价异常。')
    byDate.set(date, price ?? null)
  }
  if (byDate.size) requireThat(shanghai(group.timestamp) === [...byDate.keys()].sort().at(-1), 'K 线最新日期与分组时间戳冲突。')
  const missing = dates.filter(d => byDate.get(d) == null)
  if (missing.length) notes.push('未取得有效收盘价，未补值。缺失日期 ' + missing.join('、'))
  return dates.map(d => byDate.get(d) ?? null)
}

function financials(code, group, p, notes) {
  const annual = {}
  const seen = new Set()
  for (const item of group?.item ?? []) {
    const y = item?.fiscal_year
    requireThat([+p.year, +p.year-1].includes(y) && !seen.has(y) && item.thscode === code
      && item.ticker === code.slice(0,6) && item.period === 'annual' && ['FY', 'Q4'].includes(item.fiscal_period)
      && item.currency === 'CNY' && item.period_end_ms === start(y + '-12-31'), '年报年份、币种、证券或期末日期冲突。')
    seen.add(y)
    const disclosed = shanghai(item.report_date_ms)
    if (!disclosed || disclosed < y + '-12-31' || disclosed >= p.asOf) {
      notes.push(y + ' 年报披露日缺失、异常或未早于截止日，已排除该期数据。')
      continue
    }
    const rec = { disclosed }
    for (const field of ['operating_income', 'parent_holder_net_profit', 'basic_eps']) {
      requireThat(item[field] == null || Number.isFinite(item[field]), '年报字段格式异常。')
      rec[field] = item[field] ?? null
    }
    annual[y] = rec
  }
  if (seen.size) requireThat(group.timestamp === start(Math.max(...seen) + '-12-31'), '年报期末与分组时间戳冲突。')
  const year = +p.year
  for (const y of [year, year-1]) if (!seen.has(y)) notes.push('缺少 ' + y + ' 年报。')
  function growth(field) {
    const cur = annual[year]?.[field], prev = annual[year-1]?.[field]
    if (Number.isFinite(cur) && prev > 0 && Number.isFinite((cur-prev)*100/prev)) return (cur-prev)*100/prev
    notes.push(field + ' 本期缺失、上期缺失或基数不可比。')
    return null
  }
  return { annual, profit: growth('parent_holder_net_profit'), revenue: growth('operating_income'), eps: annual[year]?.basic_eps ?? null }
}

export async function screenUniverse(args, { fetcher = fetch, apiKey = process.env.FUYAO_API_KEY, now = Date.now(), onPlan } = {}) {
  const p = plan(args, now)
  const { minimum, maximum, budget, quotes, income, asOf, year, intent, pool, index, limit } = p
  const summary = { pool, index, limit, asOf, year, quotes, income, minimum, maximum, budget }
  onPlan?.(summary)
  if (!p.run) return { dryRun: true, ...summary }
  const key = apiKey?.trim()
  requireThat(key, '未配置 FUYAO_API_KEY，未发起请求。')
  const trace = []
  const get = transport(fetcher, key, budget, trace)
  const { securities, ...universe } = await getPool(p, get, now)
  const required = p.calls(securities.length)
  requireThat(required <= budget, '实际证券池需 ' + required + ' 次请求，超过上限。已使用 1 次查询证券池，未取行情或财务。')
  const dates = await calendar(asOf, get)
  const rows = []
  for (let i = 0; i < securities.length; i += 10) {
    const batch = securities.slice(i, i + 10)
    const codes = batch.map(s => s.code), thscodes = codes.join(',')
    const requests = {}
    let prices, reports
    if (quotes) {
      const data = await get('quotes', { thscodes, interval: '1d', adjust: 'none', start: start(dates[0]), end: start(asOf) + day - 1 })
      requireThat(data.adjust === 'none' && data.interval === '1d', '复权方式或日线周期错误。')
      prices = groups(data, codes)
      requests.quotes = trace.at(-1).requestId
    }
    if (income) {
      const data = await get('income', { thscodes, period: 'annual',
        start: start((+year - 1) + '-12-31'), end: start(year + '-12-31') + day - 1 })
      reports = groups(data, codes)
      requests.income = trace.at(-1).requestId
    }
    for (const security of batch) {
      const { code } = security, notes = []
      const f = reports ? financials(code, reports.get(code), p, notes) : {}
      const closes = prices ? quoteSeries(prices.get(code), dates, notes) : []
      const { price, pe, vol, drawdown } = enrich({ closes, eps: f.eps })
      rows.push({ ...security, ...f, price, pe, vol, drawdown, notes, requests })
    }
  }
  const rules = calibrate(p.rules, rows)
  requireThat(rules.every(r => Number.isFinite(r.value)), '样本缺少有效数值，无法校准模糊条件。请核对可用数据。')
  const results = evaluate(rows, rules)
  const counts = Object.fromEntries(['in', 'out', 'unknown'].map(k => [k, results.filter(r => r.status === k).length]))
  const result = { ...summary, universe, dates, intent, rules, counts, results, trace, source: '同花顺扶摇',
    capturedAt: new Date(now).toISOString(), logic: 'AND',
    units: '年报原始金额为人民币元，基本每股收益和收盘价为元/股。日线不复权。同比按两期年报各自披露的本期金额计算。',
    limitations: '缺失值不补零。历史回看可能含后续重述和除权除息影响，非历史成分回测，不提供交易建议。' }
  requireThat(!JSON.stringify(result).includes(key), '输出中存在敏感信息，已中止写入。')
  return result
}

async function cli(args) {
  if (!args.length || args.includes('--help')) return console.log(usage)
  const r = await screenUniverse(args, { onPlan: p => console.log(
    '计划请求 ' + p.minimum + ' 至 ' + p.maximum + ' 次。' +
    (p.budget ? '硬上限 ' + p.budget + ' 次。' : '未授权调用。')) })
  if (r.dryRun) return console.log('仅预览，未联网。')
  const dir = new URL('../private/', import.meta.url)
  await mkdir(dir, { recursive: true, mode: 0o700 })
  requireThat((await lstat(dir)).isDirectory(), '本地输出目录必须为真实目录。')
  const name = 'universe-' + r.asOf + '-' + Date.now() + '.json'
  await writeFile(new URL(name, dir), JSON.stringify(r, null, 2), { flag: 'wx', mode: 0o600 })
  if (r.universe.warning) console.log(r.universe.warning)
  console.log('年报 ' + r.year + ' · 截至 ' + r.asOf + ' · ' + r.trace.length + ' 次请求')
  console.log(r.rules.map(a => metrics[a.field].label + ' ' + a.op + ' ' + a.value + metrics[a.field].unit).join(' 且 '))
  console.log('处理 ' + r.results.length + ' / ' + r.universe.total + ' 只。入选 ' + r.counts.in +
    '，排除 ' + r.counts.out + '，待核实 ' + r.counts.unknown + '。')
  console.log('逐项判断保存在 private/' + name + '，仅供本地授权使用，请勿公开。')
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  cli(process.argv.slice(2)).catch(e => {
    const key = process.env.FUYAO_API_KEY?.trim()
    console.error('未完成筛选。' + (key ? e.message.replaceAll(key, '[已隐藏]') : e.message))
    process.exitCode = 2
  })
}
