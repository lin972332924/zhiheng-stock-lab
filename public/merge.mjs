import { validateSnapshot } from './engine.mjs'

// This publication is a fixed 48-company study, not a rolling market feed.
const baseCodes = '600519 000858 000333 000651 600036 601398 601318 600900 601088 600030 600276 601899 600887 002594 300750 600309 000001 601857 601166 600019 600028 600690 002415 000725'.split(' ')
const moreCodes = '600809 000568 000596 002304 600104 601633 000625 601238 600886 600011 601985 600795 600585 000786 002271 600801 600660 601689 600741 002050 601668 601186 601390 601800'.split(' ')
const valid = (test, why) => { if (!test) throw new Error('快照合并失败。' + why) }
const positive = n => Number.isFinite(n) && n > 0
const sources = new Set(['stockanalysis.com', 'cn.investing.com', 'money.finance.sina.com.cn',
  'static.cninfo.com.cn', 'vip.stock.finance.sina.com.cn', 'file.finance.sina.com.cn',
  'hk.finance.yahoo.com', 'finance.yahoo.com', 'www.sohu.com', 'www.hkexnews.hk', 'www.laocaifu.com'])
// Older verification links and ex-dates cover the full prior 41-session rank window.
const rankDates = [
  '2026-09-17', '2026-09-18', '2026-09-21', '2026-09-22', '2026-09-23', '2026-09-24',
  '2026-09-28', '2026-09-29', '2026-09-30', '2026-10-08', '2026-10-09', '2026-10-12',
  '2026-10-13', '2026-10-14', '2026-10-15', '2026-10-16', '2026-10-19', '2026-10-20',
  '2026-10-21', '2026-10-22'
]

function indexRows(rows, ids, label) {
  valid(Array.isArray(rows) && rows.length === ids.length, label + '数量不符。')
  const lookup = new Map(rows.map(r => [r?.code, r]))
  valid(ids.every(id => lookup.has(id)), label + '股票代码重复、缺失或超出样本。')
  return lookup
}

// No exchange holidays inside either of these specific four-week windows.
function checkWindow(dates, first) {
  valid(Array.isArray(dates) && dates.length === 21, '行情日期数量不符。')
  const day = new Date(first + 'T00:00:00Z')
  for (const date of dates) {
    valid(date === day.toISOString().slice(0, 10), '行情日期不匹配，应为 ' + day.toISOString().slice(0, 10))
    day.setUTCDate(day.getUTCDate() + (day.getUTCDay() === 5 ? 3 : 1))
  }
}

function link(s, code) {
  let u
  try { u = new URL(s) } catch { valid(false, code + ' 来源链接无效。') }
  valid(typeof s === 'string' && u.protocol === 'https:' && !u.username && !u.password && !u.port &&
    !/[\s\\]/.test(s) && u.hostname.includes('.') && u.pathname.length > 1, code + ' 来源须为完整 HTTPS 链接。')
  if (u.searchParams.has('stockid')) valid(u.searchParams.get('stockid') === code, code + ' 公告代码不符。')
  valid(sources.has(u.hostname), code + ' 来源不属于本研究的公开数据站点。')
  if (u.hostname.endsWith('yahoo.com')) valid(u.pathname.includes('/' + code + '.'), code + ' 复核行情代码不符。')
  return u
}

function checkDividend(item, dates, code) {
  if (item === undefined) return
  valid(item && dates.includes(item.date) && positive(item.cash), code + ' 除息日期或每股金额无效。')
  link(item.url, code)
}

function checkEvents(count, list, dates, code) {
  valid(Array.isArray(list) && (count === null ? !list.length :
    Number.isInteger(count) && count === list.length && count <= 20), code + ' 放量下跌次数与明细不符。')
  const seen = new Set()
  for (const item of list) {
    const { date, volume, mean5, change } = item ?? {}
    valid(dates.indexOf(date) > 0 && !seen.has(date) && Number.isSafeInteger(volume) &&
      positive(mean5) && volume >= 1.5 * mean5 && Number.isFinite(change) &&
      change <= -2 && change > -100, code + ' 放量下跌事件重复、越界或不符合口径。')
    seen.add(date)
  }
}

function checkSummary(row, dates, code) {
  valid(!Object.hasOwn(row, 'closes') && positive(row.price) && Number.isFinite(row.vol) &&
    Number.isFinite(row.drawdown) && row.stats?.n === 20, code + ' 缺少可复算的行情汇总。')
  const price = link(row.priceUrl, code)
  const expected = '/quote/' + (code.startsWith('6') ? 'sha' : 'she') + '/' + code + '/history/'
  valid(price.hostname === 'stockanalysis.com' && price.pathname === expected, code + ' 历史行情来源与股票不匹配。')
  const { peak, trough, peakDate, troughDate } = row.stats
  valid((peakDate !== dates.at(-1) || peak === row.price) &&
    (troughDate !== dates.at(-1) || trough === row.price), code + ' 窗口末日价格与峰谷值冲突。')
}

function validateWindow(s) {
  const errors = validateSnapshot(s)
  valid(!errors.length, errors.slice(0, 3).join(' '))
}

export function mergeSnapshot(snapshot, extension) {
  valid(snapshot?.period === '2025' && snapshot.asOf === '2026-12-18', '年报所属期或行情截止日不符。')
  checkWindow(snapshot.dates, '2026-11-20')
  checkWindow(extension?.priorDates, '2026-10-23')
  const { priorDates } = extension
  indexRows(snapshot.rows, baseCodes, '基础样本')
  indexRows(extension.extra, moreCodes, '新增样本')
  const details = indexRows(extension.details, [...baseCodes, ...moreCodes], '历史明细')
  const all = [...snapshot.rows, ...extension.extra]
  validateWindow({ ...snapshot, rows: all })
  const previous = []
  const rows = all.map(row => {
    const { code, raw, reportDate } = row
    const { quality, prior } = details.get(code)
    valid(quality?.code === code && quality.qualityUrl === row.url && prior &&
      reportDate < priorDates.at(-1), code + ' 财报归属、来源或信号日不匹配。')
    valid(['元', '千元', '万元', '百万元'].includes(raw?.unit) && raw.unit === quality.unit,
      code + ' 原始金额单位不匹配。')
    valid([raw.profit2025, raw.profit2024, raw.revenue2025, raw.revenue2024].every(Number.isFinite),
      code + ' 年报原始金额不完整。')
    for (const n of [quality.cf25, quality.cf24, quality.profit23])
      valid(Number.isFinite(n) || (n === null && typeof quality.note === 'string' && quality.note.trim()),
        code + ' 财务补充字段无效或缺少缺失说明。')
    link(quality.qualityUrl, code)
    link(row.verifyUrl, code)
    if (row.extraUrl !== undefined) link(row.extraUrl, code)
    checkSummary(row, snapshot.dates, code)
    checkSummary(prior, priorDates, code)
    checkDividend(row.dividend, snapshot.dates, code)
    checkDividend(prior.priorDividend, [...rankDates, ...priorDates], code)
    const { peakDate, peak, troughDate, trough } = row.stats
    valid((peakDate !== snapshot.dates[0] || peak === prior.price) &&
      (troughDate !== snapshot.dates[0] || trough === prior.price), code + ' 共享日价格不一致。')
    valid(positive(prior.open23), code + ' 缺少次日开盘价。')
    for (const n of [prior.rankCount, prior.priorRankCount])
      valid(n === null || (Number.isInteger(n) && n >= 1 && n <= 41), code + ' 41 日分位计数不合法。')
    valid(Array.isArray(prior.priorRankUrls) && (prior.priorRankCount === null || prior.priorRankUrls.length > 0),
      code + ' 缺少历史分位来源。')
    for (const url of prior.priorRankUrls) link(url, code)
    checkEvents(prior.events, prior.volumeEvents, snapshot.dates, code)
    checkEvents(prior.priorEvents, prior.priorVolumeEvents, priorDates, code)
    previous.push({ ...row, price: prior.price, vol: prior.vol, drawdown: prior.drawdown,
      stats: prior.stats, priceUrl: prior.priceUrl, dividend: prior.priorDividend })
    return { ...row, quality, prior }
  })
  validateWindow({ asOf: priorDates.at(-1), period: snapshot.period, dates: priorDates, rows: previous })
  return { ...snapshot, priorDates, rows }
}
