import { enrichUniverse, replay } from './research.mjs'
import { metrics, checkRules } from './engine.mjs'
import { esc, icon, fmt, label, sym } from './explain.mjs'

const finite = Number.isFinite
const positive = n => finite(n) && n > 0
const percent = n => (n > 0 ? '+' : '') + fmt(n) + '%'
const table = (columns, body) => `<div class="scroll"><table class="mini"><thead><tr>${columns.map(x => `<th scope="col">${x}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table></div>`
const link = (url, text) => {
  if (!/^https?:\/\//i.test(url)) return esc(text)
  return `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(text)} ${icon('external-link', 13)}</a>`
}

function controls(costBps, dirty) {
  const choices = [0, 5, 10, 20, 50].map(bps =>
    `<option value="${bps}" ${bps === costBps ? 'selected' : ''}>${bps} bp</option>`).join('')
  return `<div class="row"><b>2026 年</b><span class="muted">11 月 20 日收盘筛选 · 11 月 23 日开盘建仓 · 12 月 18 日收盘退出</span>
    <span class="spacer"></span><label for="replayCost">单边成本</label>
    <span class="select"><select id="replayCost" style="height:34px">${choices}</select>${icon('chevron-down', 14)}</span></div>
    ${dirty ? '<p class="warning">此处按当前草稿试算，尚未确认筛选条件。</p>' : ''}`
}

// Only structural inapplicability can be removed with consent. A missing
// quote, missing filing or incomplete history blocks the entire run, even
// when this same stock is ineligible for an independent reason.
function partition(ctx) {
  const historical = enrichUniverse(ctx.source, true)
  const index = new Map(historical.map(row => [row.code, row]))
  const end = new Map(ctx.source.rows.map(row => [row.code, row]))
  const fields = new Set(ctx.rules.map(rule => rule.field))
  const eligibleCodes = [], excluded = [], blocked = []
  const missingPeerInput = r => !positive(r.price) || !finite(r.eps) ||
    !r.reportDate || r.reportDate >= '2026-11-20'
  for (const { code } of ctx.rows) {
    const row = index.get(code)
    if (!row) throw new Error('当前样本包含快照外代码 ' + code)
    const missing = new Set(), reasons = new Set()
    const { prior, quality, raw, industry } = row
    const financial = /银行|保险|证券/.test(industry)
    if (!positive(row.price)) missing.add('信号日收盘价')
    if (!positive(prior.open23)) missing.add('次日开盘价')
    if (!positive(end.get(code).price)) missing.add('期末收盘价')
    if (!prior.priceUrl || !end.get(code).priceUrl) missing.add('行情出处')
    if (!row.reportDate || row.reportDate >= '2026-11-20') missing.add('信号前已披露的年报')
    if (fields.has('peer') && historical.some(p => p.industry === industry && missingPeerInput(p)))
      missing.add('完整的同行市场与盈利数据')
    for (const field of fields) {
      if (finite(row[field])) continue
      if ((field === 'pe' || field === 'peer') && finite(row.eps) && row.eps <= 0)
        reasons.add(`基本每股收益为 ${row.eps} 元，无法比较正市盈率`)
      else if (field === 'peer' && row.peerN < 3 && industry)
        reasons.add(`${industry}仅 ${row.peerN} 只有效正市盈率，少于 3 只`)
      else if (field === 'cash' || field === 'cashDelta') {
        if (financial) reasons.add(`${industry}不适用经营现金流覆盖率`)
        else {
          const data = [raw?.profit2025, quality.cf25]
          if (field === 'cashDelta') data.push(raw?.profit2024, quality.cf24)
          if (!data.every(finite) || !raw?.unit || !quality.unit) missing.add('经营现金流、净利润或其单位')
          else if (raw.profit2025 <= 0 || (field === 'cashDelta' && raw.profit2024 <= 0))
            reasons.add('覆盖率分母为非正归母净利润')
          else missing.add(metrics[field].label)
        }
      } else if (field === 'growth2' && finite(quality.profit23) && finite(raw?.profit2024) &&
        (quality.profit23 <= 0 || raw.profit2024 <= 0)) {
        reasons.add('两年利润增速存在非正基数')
      } else missing.add(metrics[field].label)
    }
    if (missing.size) blocked.push({ row, reason: [...missing].join('、') })
    else if (reasons.size) excluded.push({ row, reason: [...reasons].join('、') })
    else eligibleCodes.push(code)
  }
  return { eligibleCodes, excluded, blocked }
}

function exclusions(items) {
  return table(['股票', '原因'], items.map(({ row, reason }) =>
    `<tr><td>${esc(row.name)} <small>${esc(row.code)}</small></td><td>${esc(reason)}</td></tr>`).join(''))
}

function thresholdTable(ctx, run) {
  const bound = rule => esc(sym(rule.op) + ' ' + rule.value + metrics[rule.field].unit)
  return table(['指标', '阈值来源', '12 月 18 日条件', '11 月 20 日执行'], run.rules.map((r, i) =>
    `<tr><td>${esc(metrics[r.field].label)}</td><td>${esc(r.basis || '固定阈值')}</td><td>${bound(ctx.rules[i])}</td><td><b>${bound(r)}</b></td></tr>`).join(''))
}

function portfolioTable(run) {
  const line = (title, n, gross, net) =>
    `<tr><td>${title}</td><td>${n} 只</td><td>${percent(gross)}</td><td>${fmt(gross - net, 3)}</td><td><b>${percent(net)}</b></td></tr>`
  return table(['等权组合', '数量', '毛收益率', '成本拖累（百分点）', '净收益率'],
    line('策略', run.trades.length, run.gross, run.net) +
    line('同范围基准', run.universe.length, run.benchmarkGross, run.benchmarkNet))
}

// Verified ordinary A-share distributions. No inference from ticker or ex-date alone.
// record date, ex-date (also payment date for these four announcements), pre-tax CNY, evidence
const cashFacts = new Map([
  ['000333', ['2026-11-27', '2026-11-30', 0.50, 'https://www.hkexnews.hk/listedco/listconews/sehk/2026/1123/2026112301326_c.pdf#page=2']],
  ['600801', ['2026-12-02', '2026-12-03', 0.50, 'https://money.finance.sina.com.cn/corp/view/vCB_AllBulletinDetail.php?id=12723700&stockid=600801']],
  ['600887', ['2026-12-15', '2026-12-16', 0.42, 'https://static.cninfo.com.cn/finalpage/2026-12-10/1225716614.PDF#page=1']],
  ['600519', ['2026-12-17', '2026-12-18', 25.60, 'https://static.cninfo.com.cn/finalpage/2026-12-12/1225720858.PDF#page=1']]
])

export function dividendScenario(run) {
  const selected = new Set(run.trades.map(t => t.code))
  const events = []
  const unavailable = reason => ({ events: [], reason, net: null, benchmarkNet: null, excess: null })
  if (!run.universe.length || !selected.size || selected.size !== run.trades.length ||
      !finite(run.costBps) || run.costBps < 0 || run.costBps >= 10000 ||
      !finite(run.net) || !finite(run.benchmarkNet) || !(run.entryDate < run.exitDate))
    return unavailable('回放参数不完整。')
  const seen = new Set()
  for (const t of run.universe) {
    if (seen.has(t.code)) return unavailable('基准中有重复证券。')
    seen.add(t.code)
    const fact = cashFacts.get(t.code)
    if (!fact && !t.dividend) continue
    if (!fact) return unavailable(t.name + ' 有未核验的分红记录。')
    const [record, exDate, cash, url] = fact
    const paid = exDate
    if (run.entryDate > record || run.exitDate <= record || paid > run.exitDate) continue
    const d = t.dividend
    if (!d || d.date !== exDate || d.cash !== cash || d.url !== url || !positive(t.entry))
      return unavailable(t.name + ' 的分红记录与核验清单不符或缺少开盘价。')
    const points = 100 * cash / (t.entry * (1 + run.costBps / 10000))
    events.push({ code: t.code, name: t.name, record, exDate, paid, cash, url, entry: t.entry,
      points, strategy: selected.has(t.code) })
  }
  if ([...selected].some(code => !seen.has(code))) return unavailable('组合与基准范围不一致。')
  if (!events.length) return unavailable('当前范围缺少满足登记和派发日期的已核验股息。')
  events.sort((a, b) => a.record.localeCompare(b.record))
  const delta = (list, n) => list.length ? list.reduce((s, e) => s + e.points, 0) / n : null
  const strategyDelta = delta(events.filter(e => e.strategy), selected.size)
  const benchmarkDelta = delta(events, run.universe.length)
  const net = strategyDelta == null ? null : run.net + strategyDelta
  const benchmarkNet = run.benchmarkNet + benchmarkDelta
  return { events, strategyDelta, benchmarkDelta, net, benchmarkNet,
    excess: net == null ? null : net - benchmarkNet }
}

function cashView(run, scenario) {
  const { events, reason, strategyDelta, benchmarkDelta, net, benchmarkNet, excess } = scenario
  const title = '<h3>只加回已核验的税前股息，会差多少？</h3>'
  if (reason) return title + '<p class="warning">' + esc(reason) + ' 暂不试算，缺失不等于零。</p>'
  const line = (name, price, add, after) =>
    `<tr><td>${name}</td><td>${fmt(price, 4)}%</td><td>${add == null ? '无核实记录' : '+' + fmt(add, 4)}</td>
    <td><b>${after == null ? '待核实' : fmt(after, 4) + '%'}</b></td></tr>`
  return title + table(['原组合', '价格净回报', '股息影响（百分点）', '加回后'],
    line('策略', run.net, strategyDelta, net) + line('基准', run.benchmarkNet, benchmarkDelta, benchmarkNet)) +
    `<p>${excess == null ? '策略缺少已核验股息，暂不计算两组差值。' :
      '策略减基准由 ' + fmt(run.excess, 4) + ' 变为 ' + fmt(excess, 4) + ' 个百分点。'}</p>
    <p class="muted">沿用原持仓和交易成本。仅计下列已核验税前现金，不计再投资。未核实的分红不作零值认定，本项不能代替完整总回报。</p>
    <details><summary>核对 ${events.length} 笔股息、登记与派发日</summary>
      ${table(['证券 / 公告', '计入范围', '登记日', '除息及派发日', '元 / 股', '个股增量（百分点）'],
        events.map(e => `<tr><td>${link(e.url, e.name)}<br><small>${esc(e.code)}</small></td>
        <td>${e.strategy ? '策略及基准' : '仅基准'}</td><td>${e.record}</td><td>${e.paid}</td>
        <td>${fmt(e.cash)}</td><td>+${fmt(e.points, 6)}</td></tr>`).join(''))}
      <p class="math">个股增量（百分点）= 100 × 税前每股现金 ÷ [建仓开盘价 × (1 + 单边成本率)]。组合增量按原组合总只数等权分摊。只计登记日收盘时持有、截至退出日已派发的现金。</p>
    </details>`
}

function tradeTable(list) {
  return table(['证券 / 行情', '信号收盘', '次日开盘', '期末收盘', '毛收益率', '净收益率'],
    list.map(t => `<tr><td>${link(t.priceUrl, t.name)}<br><small>${esc(t.code)}${t.dividend ? ' · 除息' : ''}</small></td>
     <td>${fmt(t.signalPrice)}</td><td>${fmt(t.entry)}</td><td>${fmt(t.exit)}</td>
     <td>${percent(t.gross)}</td><td><b>${percent(t.net)}</b></td></tr>`).join(''))
}

function auditTable(run) {
  return table(['证券', '2025 年报披露日', '11 月 20 日判定依据'], run.results.map(r =>
    `<tr><td>${esc(r.name)}<br><span class="badge ${r.status}">${r.status === 'in' ? '入选' : '排除'}</span></td>
     <td>${link(r.url, r.reportDate)}</td>
     <td>${r.checks.map(c => esc(c.reason)).join('<br>')}</td></tr>`).join(''))
}

// All rows are local and use the exact same simulation instance as the view.
function download(run, excluded, scenario) {
  const picked = new Set(run.trades.map(t => t.code))
  const data = [
    ['历史回放', '未复权价格，不含现金红利，单窗口结果仅供核验'],
    ['筛选日', '建仓日', '退出日', '单边成本（bp）', '策略净收益率（%）', '基准净收益率（%）', '超额（百分点）'],
    [run.signalDate, run.entryDate, run.exitDate, run.costBps, run.net, run.benchmarkNet, run.excess],
    ['信号日条件', ...run.rules.map(label)], [],
    ['代码', '证券', '组合', '信号日收盘（元）', '建仓开盘（元）', '期末收盘（元）', '毛收益率（%）',
      '成本拖累（百分点）', '净收益率（%）', '年报披露日', '年报', '行情', '信号日判定'],
    ...run.universe.map((t, i) => {
      const r = run.results[i]
      return [t.code, t.name, picked.has(t.code) ? '策略及基准' : '仅基准', t.signalPrice, t.entry, t.exit,
        t.gross, t.cost, t.net, r.reportDate, r.url, t.priceUrl, r.checks.map(c => c.reason).join(' ')]
    }),
    ...excluded.map(({ row, reason }) => [row.code, row.name, '不纳入两组', reason]),
    [], ['已核验税前现金敏感性', scenario.reason || '沿用原组合，未核实分红不作零值认定，不代表完整总回报'],
    ['策略情景（%）','基准情景（%）','情景差额（百分点）'],
    [scenario.net, scenario.benchmarkNet, scenario.excess],
    ['代码','证券','范围','股权登记日','除息日','派发日','税前元/股','个股增量（百分点）','实施公告'],
    ...scenario.events.map(e => [e.code,e.name,e.strategy ? '策略及基准' : '仅基准',
      e.record,e.exDate,e.paid,e.cash,e.points,e.url])
  ]
  function cell(val) {
    const safe = typeof val === 'string' && /^\s*[=+@-]/.test(val) ? "'" + val : String(val ?? '')
    return '"' + safe.replaceAll('"', '""') + '"'
  }
  const csv = data.map(line => line.map(cell).join(',')).join('\r\n')
  const uri = 'data:text/csv;charset=utf-8,%EF%BB%BF' + encodeURIComponent(csv)
  return `<a class="action" href="${uri}" download="zhiheng-20261120-20261218-${run.costBps}bp.csv">${icon('download', 15)} 导出本次明细</a>`
}

function summary(ctx, run, excluded) {
  const n = run.trades.length
  const relative = run.excess === 0 ? '与基准持平'
    : `比基准${run.excess > 0 ? '高' : '低'} ${fmt(Math.abs(run.excess))} 个百分点`
  const scenario = dividendScenario(run)
  const dates = run.results.map(r => r.reportDate).sort()
  return `<div class="callout" style="margin-top:14px">
    <b>策略净收益率 ${percent(run.net)}，${relative}</b>
    <p>信号日从 ${run.universe.length} 只中选出 ${n} 只。按当时的条件等权持有至窗口结束，不计现金红利。</p>
    </div>
    ${portfolioTable(run)}
    <div class="row"><span class="muted">两组均扣除双边成本 · 单次历史模拟，不能外推</span>
    <span class="spacer"></span>${download(run, excluded, scenario)}</div>
    ${cashView(run, scenario)}
    ${excluded.length ? `<details open><summary>已按确认范围缩小两组样本，排除 ${excluded.length} 只</summary>${exclusions(excluded)}</details>` : ''}
    <h3>信号日实际使用了哪些条件？</h3>
    <p class="muted">按 11 月 20 日的可比样本重算分位数。同行中位数取当时样本池的同行，手动设置的数值沿用原值。</p>
    ${thresholdTable(ctx, run)}
    <p class="warning">${esc(run.warnings[0])}</p>
    <h3>策略模拟成交 · ${n} 只</h3>
    <p class="muted">每只分配初始资金的 ${fmt(100 / n)}%。股价单位为元，证券名称链接到历史行情。</p>
    ${tradeTable(run.trades)}
    <div class="stack">
      <details><summary>核对同范围等权基准 · ${run.universe.length} 只</summary>${tradeTable(run.universe)}</details>
      <details><summary>查看年报与逐股判定 · ${dates[0]} 至 ${dates.at(-1)} 披露</summary>${auditTable(run)}</details>
      <details><summary>成本和收益如何计算？</summary>
       <div class="math"><p>单边成本率 c = ${run.costBps} ÷ 10,000 = ${fmt(run.costBps / 100)}%。</p>
       <p>毛收益率 = 期末价 ÷ 建仓价 − 1</p>
       <p>净收益率 = 期末价 ÷ 建仓价 × (1 − c) ÷ (1 + c) − 1</p>
       <p>两组分别取各自成分收益率的算术平均。超额为策略净收益率减基准净收益率。计算保留原精度，表格显示值经过舍入。</p></div>
       <p class="muted">${esc(run.warnings[1])}${esc(run.warnings[2])}</p></details>
    </div>`
}

export function playbackBody(ctx, costBps = 10, eligible = false) {
  const top = controls(costBps, ctx.dirty)
  try {
    const problems = checkRules(ctx.rules)
    if (problems.length) throw new Error(problems.join(' '))
    const { eligibleCodes, excluded, blocked } = partition(ctx)
    if (blocked.length) return `${top}<h3>回放暂停 · ${blocked.length} 只缺少必要数据</h3>
      <p class="warning">无法核实下列股票的信号或成交数据。为避免改变结果，未跳过缺失记录，也未用后续行情补值。</p>
      ${exclusions(blocked)}`
    if (excluded.length && (!eligible || !eligibleCodes.length)) {
      return `${top}<h3>${ctx.rows.length} 只中有 ${excluded.length} 只不适用当前指标</h3>
      <p>完整范围暂不能回放。下列记录的财务或同行口径不具可比性。</p>
      ${eligibleCodes.length ? `<div class="box">
        <p>若继续，将同时从策略和基准中移除这 ${excluded.length} 只，按剩余 ${eligibleCodes.length} 只重算信号日分位数。原筛选条件和股票池保持不变。</p>
        <button type="button" class="primary" data-act="eligible">同意用 ${eligibleCodes.length} 只可比样本回放</button></div>`
        : '<p class="warning">没有可比较的样本，请调整指标或范围。</p>'}
      ${exclusions(excluded)}`
    }
    const run = replay(ctx.source, ctx.rules, eligibleCodes, costBps)
    return top + summary(ctx, run, excluded)
  } catch (error) {
    return `${top}<h3>本次未生成回放结果</h3><p class="warning">${esc(error.message)}</p>`
  }
}
